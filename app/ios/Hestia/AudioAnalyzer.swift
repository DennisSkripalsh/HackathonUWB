import Foundation

public struct AnalysisUpdate: Sendable {
    public let state: AnalysisState
    public let score: Int
    public let threshold: Int
    public let alertTriggered: Bool
    public let didTriggerAlertNow: Bool
    public let droppedChunks: Int
    public let lastTranscriptSnippet: String
    public let textAiProb: Double
    public let textFraudProb: Double
    public let textRiskPoints: Int
    public let lastSnippetStartMs: UInt64?
    public let lastSnippetEndMs: UInt64?
    public let lastAsrConfidence: Double
    public let lastTokenCount: Int
    public let lastRuleHits: [String]
    public let lastAwardedTextDelta: Int
}

public protocol AudioAnalyzerDelegate: AnyObject {
    func audioAnalyzer(_ analyzer: AudioAnalyzer, didUpdate update: AnalysisUpdate)
}

// MARK: - Phase 6 non-blocking analyzer contracts

public struct AnalysisPCMChunk: Sendable {
    public enum Source: String, Sendable {
        case remote
        case local
    }

    public let streamId: String
    public let source: Source
    public let sampleRateHz: Int
    public let frameCount: Int
    public let samples: [Int16]
    public let timestampMs: UInt64

    public init(
        streamId: String,
        source: Source,
        sampleRateHz: Int,
        frameCount: Int,
        samples: [Int16],
        timestampMs: UInt64
    ) {
        self.streamId = streamId
        self.source = source
        self.sampleRateHz = sampleRateHz
        self.frameCount = frameCount
        self.samples = samples
        self.timestampMs = timestampMs
    }
}

/**
 * Downstream of WebRTC media only (`CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md` Phase 6).
 *
 * Design goals:
 * - Never block media/render callbacks.
 * - Bound memory with drop-on-overflow queueing.
 * - Run analysis on worker queue(s).
 * - Surface rolling score + alert state to canonical call session.
 */
public final class AudioAnalyzer {

    public static let shared = AudioAnalyzer()

    public weak var delegate: AudioAnalyzerDelegate?

    private struct Config {
        let maxQueueDepth: Int
        let maxWorkers: Int
        let maxInFlightTextWindows: Int
        let scoreThreshold: Int
        let scoreWindowMs: UInt64
        let emitEveryNChunks: Int
    }

    private let config = Config(
        maxQueueDepth: 256,
        maxWorkers: 2,
        maxInFlightTextWindows: 16,
        scoreThreshold: 24,
        scoreWindowMs: 30_000,
        emitEveryNChunks: 8
    )

    private let stateQueue = DispatchQueue(label: "com.hackathon.audioanalyzer.state")
    private let workerQueue = DispatchQueue(
        label: "com.hackathon.audioanalyzer.worker",
        qos: .utility,
        attributes: .concurrent
    )

    private struct QueueEntry: Sendable {
        let chunk: AnalysisPCMChunk
        let generation: Int
    }

    private var enabled = true
    private var generation = 0
    private var pendingChunks: [QueueEntry] = []
    private var activeWorkers = 0
    private var droppedChunks = 0
    private var droppedTextWindows = 0
    private var inFlightTextWindows = 0
    private var processedChunks = 0
    private var scoreEngine: ScoreEngine
    private var analysisState: AnalysisState = .idle
    private var lastTranscriptSnippet: String = ""
    private var lastTextAiProb: Double = 0
    private var lastTextFraudProb: Double = 0
    private var cumulativeTextRiskPoints: Int = 0
    private var lastSnippetStartMs: UInt64?
    private var lastSnippetEndMs: UInt64?
    private var lastAsrConfidence: Double = 0
    private var lastTokenCount: Int = 0
    private var lastRuleHits: [String] = []
    private var lastAwardedTextDelta: Int = 0
    private let transcriptionBuffer = TranscriptionBuffer()
    private let whisperTranscriber = WhisperTranscriber()
    private let textRiskClassifier = TextRiskClassifier()
    private let fraudRuleEngine = FraudRuleEngine()
    private let textRiskFusion = TextRiskFusion()

    private init() {
        self.scoreEngine = ScoreEngine(
            threshold: config.scoreThreshold,
            windowMs: config.scoreWindowMs
        )
    }

    /// Clear per-call state when the WebRTC shell tears down.
    public func resetForCallEnd() {
        stateQueue.async {
            self.generation += 1
            self.pendingChunks.removeAll(keepingCapacity: false)
            self.activeWorkers = 0
            self.droppedChunks = 0
            self.droppedTextWindows = 0
            self.inFlightTextWindows = 0
            self.processedChunks = 0
            self.analysisState = .idle
            self.lastTranscriptSnippet = ""
            self.lastTextAiProb = 0
            self.lastTextFraudProb = 0
            self.cumulativeTextRiskPoints = 0
            self.lastSnippetStartMs = nil
            self.lastSnippetEndMs = nil
            self.lastAsrConfidence = 0
            self.lastTokenCount = 0
            self.lastRuleHits = []
            self.lastAwardedTextDelta = 0
            self.scoreEngine.reset()
            self.transcriptionBuffer.reset()
            self.whisperTranscriber.resetForCallEnd()
            self.textRiskFusion.resetForCallEnd()
            self.emitUpdate(didTriggerAlertNow: false)
        }
    }

    public func setEnabled(_ value: Bool) {
        stateQueue.async {
            self.enabled = value
            if !value {
                self.generation += 1
                self.pendingChunks.removeAll(keepingCapacity: false)
                self.inFlightTextWindows = 0
                self.analysisState = .idle
                self.lastTranscriptSnippet = ""
                self.lastTextAiProb = 0
                self.lastTextFraudProb = 0
                self.cumulativeTextRiskPoints = 0
                self.lastSnippetStartMs = nil
                self.lastSnippetEndMs = nil
                self.lastAsrConfidence = 0
                self.lastTokenCount = 0
                self.lastRuleHits = []
                self.lastAwardedTextDelta = 0
            }
            self.emitUpdate(didTriggerAlertNow: false)
        }
    }

    /// Primary inlet: **remote** (caller) audio path only.
    public func enqueueRemoteAudioChunk(_ chunk: AnalysisPCMChunk) {
        enqueueChunk(chunk)
    }

    private func enqueueChunk(_ chunk: AnalysisPCMChunk) {
        stateQueue.async {
            guard self.enabled else { return }

            if self.pendingChunks.count >= self.config.maxQueueDepth {
                self.pendingChunks.removeFirst()
                self.droppedChunks += 1
            }
            self.pendingChunks.append(QueueEntry(chunk: chunk, generation: self.generation))
            if self.analysisState == .idle {
                self.analysisState = .active
                self.emitUpdate(didTriggerAlertNow: false)
            }
            self.scheduleWorkersIfNeeded()
        }
    }

    /// Secondary optional inlet: **local mic** PCM for debugging / transport parity (plan Phase 5).
    public func enqueueLocalMicChunk(_ chunk: AnalysisPCMChunk) {
        enqueueChunk(chunk)
    }

    private func scheduleWorkersIfNeeded() {
        guard activeWorkers < config.maxWorkers else { return }
        guard !pendingChunks.isEmpty else { return }
        activeWorkers += 1
        workerQueue.async { [weak self] in
            self?.workerLoop()
        }
    }

    private func workerLoop() {
        while true {
            let entry: QueueEntry? = stateQueue.sync {
                if self.pendingChunks.isEmpty {
                    self.activeWorkers = max(0, self.activeWorkers - 1)
                    return nil
                }
                return self.pendingChunks.removeFirst()
            }

            guard let entry else { return }
            analyzeChunk(entry)
        }
    }

    private func analyzeChunk(_ entry: QueueEntry) {
        let chunk = entry.chunk
        processTranscription(chunk, generation: entry.generation)
        // Keep periodic updates flowing even if no text window matures for this chunk.
        stateQueue.async {
            guard entry.generation == self.generation else { return }
            self.processedChunks += 1
            let shouldEmit = self.processedChunks % self.config.emitEveryNChunks == 0
            if shouldEmit {
                let scoreSnapshot = self.scoreEngine.currentSnapshot(nowMs: chunk.timestampMs)
                self.emitUpdate(
                    rollingScore: scoreSnapshot.rollingScore,
                    threshold: scoreSnapshot.threshold,
                    alertTriggered: scoreSnapshot.alertTriggered,
                    didTriggerAlertNow: false
                )
            }
        }
    }

    private func processTranscription(_ chunk: AnalysisPCMChunk, generation: Int) {
        guard TextPipelineRuntimeConfig.textPipelineEnabled else {
            return
        }
        guard chunk.source == .remote else {
            return
        }
        let windows = transcriptionBuffer.append(chunk: chunk)
        guard !windows.isEmpty else {
            return
        }
        for window in windows {
            guard reserveTextWindowSlot(generation: generation) else {
                continue
            }
            whisperTranscriber.transcribe(window: window) { [weak self] segment in
                guard let self else { return }
                guard let segment else {
                    self.releaseTextWindowSlot(generation: generation)
                    return
                }
                self.textRiskClassifier.classify(text: segment.text) { [weak self] modelOutput in
                    guard let self else { return }
                    let ruleHits = self.fraudRuleEngine.evaluate(text: segment.text)
                    let tokenCount = Self.tokenCount(for: segment.text)
                    let fused = self.textRiskFusion.evaluate(
                        input: TextRiskFusionInput(
                            text: segment.text,
                            tokenCount: tokenCount,
                            asrConfidence: segment.confidence,
                            aiTextProb: modelOutput.aiTextProb,
                            fraudProb: modelOutput.fraudProb,
                            ruleHits: ruleHits
                        )
                    )

                    self.stateQueue.async {
                        defer { self.releaseTextWindowSlotOnStateQueue(generation: generation) }
                        guard generation == self.generation else { return }
                        var didTriggerAlertNow = false
                        var latestSnapshot = self.scoreEngine.currentSnapshot(nowMs: segment.endMs)
                        let awardedDelta = max(0, fused.awardedTextDelta)
                        self.lastTranscriptSnippet = segment.text
                        self.lastTextAiProb = fused.aiTextProb
                        self.lastTextFraudProb = fused.fraudProb
                        self.lastSnippetStartMs = segment.startMs
                        self.lastSnippetEndMs = segment.endMs
                        self.lastAsrConfidence = segment.confidence
                        self.lastTokenCount = tokenCount
                        self.lastRuleHits = fused.ruleHits
                        self.lastAwardedTextDelta = awardedDelta
                        if awardedDelta > 0 {
                            let aiWeight = max(0, fused.aiTextProb)
                            let fraudWeight = max(0, fused.fraudProb)
                            let totalWeight = aiWeight + fraudWeight
                            let aiDelta: Int
                            if totalWeight > 0 {
                                aiDelta = min(
                                    awardedDelta,
                                    Int((Double(awardedDelta) * (aiWeight / totalWeight)).rounded())
                                )
                            } else {
                                aiDelta = awardedDelta / 2
                            }
                            let fraudDelta = max(0, awardedDelta - aiDelta)
                            let weightedAiDelta = max(
                                0,
                                Int((Double(aiDelta) * TextPipelineRuntimeConfig.textAiWeight).rounded())
                            )
                            let weightedFraudDelta = max(
                                0,
                                Int((Double(fraudDelta) * TextPipelineRuntimeConfig.textFraudWeight).rounded())
                            )

                            if weightedAiDelta > 0 {
                                let aiSnapshot = self.scoreEngine.ingest(
                                    delta: weightedAiDelta,
                                    source: .textAiStyle,
                                    wallClockMs: segment.endMs
                                )
                                latestSnapshot = aiSnapshot
                                didTriggerAlertNow = didTriggerAlertNow || aiSnapshot.didCrossThreshold
                            }
                            if weightedFraudDelta > 0 {
                                let fraudSnapshot = self.scoreEngine.ingest(
                                    delta: weightedFraudDelta,
                                    source: .textFraud,
                                    wallClockMs: segment.endMs
                                )
                                latestSnapshot = fraudSnapshot
                                didTriggerAlertNow = didTriggerAlertNow || fraudSnapshot.didCrossThreshold
                            }
                            self.cumulativeTextRiskPoints += weightedAiDelta + weightedFraudDelta
                        }

                        let shouldEmit =
                            didTriggerAlertNow ||
                            awardedDelta > 0 ||
                            self.processedChunks % self.config.emitEveryNChunks == 0
                        if shouldEmit {
                            self.emitUpdate(
                                rollingScore: latestSnapshot.rollingScore,
                                threshold: latestSnapshot.threshold,
                                alertTriggered: latestSnapshot.alertTriggered,
                                didTriggerAlertNow: didTriggerAlertNow
                            )
                        }

                        print(
                            "[WhisperTranscriber] segment callWindow=\(segment.startMs)-\(segment.endMs)ms " +
                                "confidence=\(String(format: "%.2f", segment.confidence)) text=\"\(segment.text)\""
                        )
                        print(
                            "[TextRisk] aiTextProb=\(String(format: "%.2f", fused.aiTextProb)) " +
                                "fraudProb=\(String(format: "%.2f", fused.fraudProb)) " +
                                "ruleHits=\(fused.ruleHits) awardedDelta=\(awardedDelta) " +
                                "gateFailures=\(fused.gateFailures) suspiciousWindowsSeen=\(fused.suspiciousWindowsSeen)"
                        )
                    }
                }
            }
        }
    }

    private static func tokenCount(for text: String) -> Int {
        text.split { $0.isWhitespace }.count
    }

    private func reserveTextWindowSlot(generation: Int) -> Bool {
        stateQueue.sync {
            guard generation == self.generation else {
                return false
            }
            guard self.inFlightTextWindows < self.config.maxInFlightTextWindows else {
                self.droppedTextWindows += 1
                return false
            }
            self.inFlightTextWindows += 1
            return true
        }
    }

    private func releaseTextWindowSlot(generation: Int) {
        stateQueue.async {
            self.releaseTextWindowSlotOnStateQueue(generation: generation)
        }
    }

    private func releaseTextWindowSlotOnStateQueue(generation: Int) {
        guard generation == self.generation else { return }
        self.inFlightTextWindows = max(0, self.inFlightTextWindows - 1)
    }

    private func emitUpdate(
        rollingScore: Int? = nil,
        threshold: Int? = nil,
        alertTriggered: Bool? = nil,
        didTriggerAlertNow: Bool
    ) {
        let nowMs = UInt64(Date().timeIntervalSince1970 * 1000)
        let fallback = scoreEngine.currentSnapshot(nowMs: nowMs)
        let update = AnalysisUpdate(
            state: enabled ? analysisState : .idle,
            score: rollingScore ?? fallback.rollingScore,
            threshold: threshold ?? fallback.threshold,
            alertTriggered: alertTriggered ?? fallback.alertTriggered,
            didTriggerAlertNow: didTriggerAlertNow,
            droppedChunks: droppedChunks + droppedTextWindows,
            lastTranscriptSnippet: lastTranscriptSnippet,
            textAiProb: lastTextAiProb,
            textFraudProb: lastTextFraudProb,
            textRiskPoints: cumulativeTextRiskPoints,
            lastSnippetStartMs: lastSnippetStartMs,
            lastSnippetEndMs: lastSnippetEndMs,
            lastAsrConfidence: lastAsrConfidence,
            lastTokenCount: lastTokenCount,
            lastRuleHits: lastRuleHits,
            lastAwardedTextDelta: lastAwardedTextDelta
        )
        delegate?.audioAnalyzer(self, didUpdate: update)
    }
}
