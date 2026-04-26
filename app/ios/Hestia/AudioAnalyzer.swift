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
    public let textModelConfidence: Double
    public let textModelId: String
    public let textModelLatencyMs: UInt64
    public let textReasonText: String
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
    private static let textScoreSources: [ScoreSource] = [.textAiStyle, .textFraud]

    public weak var delegate: AudioAnalyzerDelegate?

    private struct Config {
        let maxQueueDepth: Int
        let maxWorkers: Int
        let maxInFlightTextWindows: Int
        let scoreThreshold: Int
        let scoreWindowMs: UInt64
        let emitEveryNChunks: Int
        let overloadQueueShare: Double
        let overloadTextWindowShare: Double
        let overloadDropCount: Int
        let debugScoreSnapshotsEnabled: Bool
        let debugScoreSnapshotEveryNEmits: Int
        let detectorWindowSeconds: Double
        let detectorMaxBufferedSamples: Int
        let detectorScoreScale: Double
    }

    private let config = Config(
        maxQueueDepth: max(32, TextPipelineRuntimeConfig.analyzerMaxQueueDepth),
        maxWorkers: max(1, TextPipelineRuntimeConfig.analyzerMaxWorkers),
        maxInFlightTextWindows: max(1, TextPipelineRuntimeConfig.analyzerMaxInFlightTextWindows),
        scoreThreshold: 24,
        scoreWindowMs: 30_000,
        emitEveryNChunks: max(1, TextPipelineRuntimeConfig.analyzerEmitEveryNChunks),
        overloadQueueShare: min(1, max(0, TextPipelineRuntimeConfig.analyzerOverloadQueueShare)),
        overloadTextWindowShare: min(1, max(0, TextPipelineRuntimeConfig.analyzerOverloadTextWindowShare)),
        overloadDropCount: max(0, TextPipelineRuntimeConfig.analyzerOverloadDropCount),
        debugScoreSnapshotsEnabled: TextPipelineRuntimeConfig.debugScoreSnapshotsEnabled,
        debugScoreSnapshotEveryNEmits: max(1, TextPipelineRuntimeConfig.debugScoreSnapshotEveryNEmits),
        detectorWindowSeconds: 3.0,
        detectorMaxBufferedSamples: 16_000 * 6,
        detectorScoreScale: 10.0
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
    private var lastTextModelConfidence: Double = 0
    private var lastTextModelId: String = ""
    private var lastTextModelLatencyMs: UInt64 = 0
    private var lastTextReasonText: String = ""
    private var lastSnippetStartMs: UInt64?
    private var lastSnippetEndMs: UInt64?
    private var lastAsrConfidence: Double = 0
    private var lastTokenCount: Int = 0
    private var lastRuleHits: [String] = []
    private var lastAwardedTextDelta: Int = 0
    private var emitCount = 0
    private let transcriptionBuffer = TranscriptionBuffer()
    private let whisperTranscriber = WhisperTranscriber()
    private let textRiskClassifier = TextRiskClassifier()
    private let fraudRuleEngine = FraudRuleEngine()
    private let textRiskFusion = TextRiskFusion()

    // Layer 3 — on-device Core ML neural classifier (audio). Buffers the
    // remote PCM stream, periodically flushes ~detectorWindowSeconds windows
    // to AudioDetector.analyze, and posts the resulting risk back into
    // ScoreEngine under `.voiceClassifier`.
    private let detector = AudioDetector()
    private var detectorBuffer: [Float] = []
    private var detectorBufferSampleRate: Int = 0
    private var detectorInFlight = false

    // Layer 2 — on-device DSP fingerprint detector (mmm-derived). Reads the
    // same PCM window Layer 3 does, runs three statistical/spectral checks,
    // and posts deltas to .audioSpectral / .audioProsody / .audioSilenceBreath.
    private let layer2 = Layer2AudioAnalyzer()
    private var layer2InFlight = false
    private static let layer2EntropyMaxDelta = 5
    private static let layer2AmplitudeMaxDelta = 5
    private static let layer2SpectralMaxDelta = 6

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
            self.lastTextModelConfidence = 0
            self.lastTextModelId = ""
            self.lastTextModelLatencyMs = 0
            self.lastTextReasonText = ""
            self.lastSnippetStartMs = nil
            self.lastSnippetEndMs = nil
            self.lastAsrConfidence = 0
            self.lastTokenCount = 0
            self.lastRuleHits = []
            self.lastAwardedTextDelta = 0
            self.emitCount = 0
            self.scoreEngine.reset()
            self.transcriptionBuffer.reset()
            self.whisperTranscriber.resetForCallEnd()
            self.textRiskFusion.resetForCallEnd()
            self.detectorBuffer.removeAll(keepingCapacity: false)
            self.detectorBufferSampleRate = 0
            self.detectorInFlight = false
            self.layer2InFlight = false
            self.detector.reset()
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
                self.lastTextModelConfidence = 0
                self.lastTextModelId = ""
                self.lastTextModelLatencyMs = 0
                self.lastTextReasonText = ""
                self.lastSnippetStartMs = nil
                self.lastSnippetEndMs = nil
                self.lastAsrConfidence = 0
                self.lastTokenCount = 0
                self.lastRuleHits = []
                self.lastAwardedTextDelta = 0
                self.emitCount = 0
                self.detectorBuffer.removeAll(keepingCapacity: false)
                self.detectorInFlight = false
                self.layer2InFlight = false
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

            self.appendToDetectorBuffer(chunk: chunk)
            self.flushDetectorBufferIfReady(generation: entry.generation)
        }
    }

    private func processTranscription(_ chunk: AnalysisPCMChunk, generation: Int) {
        guard TextPipelineRuntimeConfig.textPipelineEnabled else {
            return
        }
        guard chunk.source == .remote else {
            return
        }
        // Keep text-window ingestion serialized; worker queue is concurrent.
        let windows = stateQueue.sync {
            self.transcriptionBuffer.append(chunk: chunk)
        }
        guard !windows.isEmpty else {
            return
        }
        let admittedWindowCount = admitTextWindows(requested: windows.count, generation: generation)
        guard admittedWindowCount > 0 else {
            return
        }

        for window in windows.prefix(admittedWindowCount) {
            whisperTranscriber.transcribe(window: window) { [weak self] segment in
                guard let self else { return }
                guard let segment else {
                    self.releaseTextWindowSlot(generation: generation)
                    return
                }
                self.textRiskClassifier.classify(text: segment.text) { [weak self] modelOutput in
                    guard let self else { return }
                    let ruleHits = self.fraudRuleEngine.evaluate(text: segment.text)
                    let combinedReasonTags = Array(Set(ruleHits + modelOutput.reasonTags)).sorted()
                    let tokenCount = Self.tokenCount(for: segment.text)
                    let fused = self.textRiskFusion.evaluate(
                        input: TextRiskFusionInput(
                            text: segment.text,
                            tokenCount: tokenCount,
                            asrConfidence: segment.confidence,
                            aiTextProb: modelOutput.aiTextProb,
                            fraudProb: modelOutput.fraudProb,
                            modelConfidence: modelOutput.confidence,
                            ruleHits: combinedReasonTags
                        )
                    )

                    self.stateQueue.async {
                        defer { self.releaseTextWindowSlotOnStateQueue(generation: generation) }
                        guard generation == self.generation else { return }
                        var didTriggerAlertNow = false
                        var latestSnapshot = self.scoreEngine.currentSnapshot(nowMs: segment.endMs)
                        let fusedAwardedDelta = max(0, fused.awardedTextDelta)
                        self.lastTranscriptSnippet = segment.text
                        self.lastTextAiProb = fused.aiTextProb
                        self.lastTextFraudProb = fused.fraudProb
                        self.lastTextModelConfidence = max(0, min(1, modelOutput.confidence))
                        self.lastTextModelId = modelOutput.modelId
                        self.lastTextModelLatencyMs = modelOutput.modelLatencyMs
                        self.lastTextReasonText = modelOutput.reasonText
                        self.lastSnippetStartMs = segment.startMs
                        self.lastSnippetEndMs = segment.endMs
                        self.lastAsrConfidence = segment.confidence
                        self.lastTokenCount = tokenCount
                        self.lastRuleHits = fused.ruleHits
                        self.lastAwardedTextDelta = 0
                        if fusedAwardedDelta > 0 {
                            let aiWeight = max(0, fused.aiTextProb)
                            let fraudWeight = max(0, fused.fraudProb)
                            let totalWeight = aiWeight + fraudWeight
                            let splitAiDelta: Int
                            if totalWeight > 0 {
                                splitAiDelta = min(
                                    fusedAwardedDelta,
                                    Int((Double(fusedAwardedDelta) * (aiWeight / totalWeight)).rounded())
                                )
                            } else {
                                splitAiDelta = fusedAwardedDelta / 2
                            }
                            let splitFraudDelta = max(0, fusedAwardedDelta - splitAiDelta)
                            let proposedAiDelta = max(
                                0,
                                Int((Double(splitAiDelta) * TextPipelineRuntimeConfig.textAiWeight).rounded())
                            )
                            let proposedFraudDelta = max(
                                0,
                                Int((Double(splitFraudDelta) * TextPipelineRuntimeConfig.textFraudWeight).rounded())
                            )
                            var remainingTextBudget = self.scoreEngine.remainingBudget(
                                for: Self.textScoreSources,
                                maxShareOfThreshold: self.effectiveMaxTextShareOnStateQueue(),
                                nowMs: segment.endMs
                            )
                            func takeBudget(_ proposed: Int) -> Int {
                                guard proposed > 0, remainingTextBudget > 0 else { return 0 }
                                let granted = min(proposed, remainingTextBudget)
                                remainingTextBudget -= granted
                                return granted
                            }
                            let awardedAiDelta = takeBudget(proposedAiDelta)
                            let awardedFraudDelta = takeBudget(proposedFraudDelta)

                            if awardedAiDelta > 0 {
                                let aiSnapshot = self.scoreEngine.ingest(
                                    delta: awardedAiDelta,
                                    source: .textAiStyle,
                                    wallClockMs: segment.endMs
                                )
                                latestSnapshot = aiSnapshot
                                didTriggerAlertNow = didTriggerAlertNow || aiSnapshot.didCrossThreshold
                            }
                            if awardedFraudDelta > 0 {
                                let fraudSnapshot = self.scoreEngine.ingest(
                                    delta: awardedFraudDelta,
                                    source: .textFraud,
                                    wallClockMs: segment.endMs
                                )
                                latestSnapshot = fraudSnapshot
                                didTriggerAlertNow = didTriggerAlertNow || fraudSnapshot.didCrossThreshold
                            }
                            let awardedTotal = awardedAiDelta + awardedFraudDelta
                            self.lastAwardedTextDelta = awardedTotal
                            self.cumulativeTextRiskPoints += awardedTotal
                        }

                        let shouldEmit =
                            didTriggerAlertNow ||
                            self.lastAwardedTextDelta > 0 ||
                            self.processedChunks % self.config.emitEveryNChunks == 0
                        if shouldEmit {
                            self.emitUpdate(
                                rollingScore: latestSnapshot.rollingScore,
                                threshold: latestSnapshot.threshold,
                                alertTriggered: latestSnapshot.alertTriggered,
                                didTriggerAlertNow: didTriggerAlertNow
                            )
                        }
                    }
                }
            }
        }
    }

    private static func tokenCount(for text: String) -> Int {
        text.split { $0.isWhitespace }.count
    }

    private func admitTextWindows(requested: Int, generation: Int) -> Int {
        stateQueue.sync {
            guard generation == self.generation else {
                return 0
            }
            guard requested > 0 else { return 0 }
            let available = max(0, self.config.maxInFlightTextWindows - self.inFlightTextWindows)
            let admitted = min(requested, available)
            let dropped = max(0, requested - admitted)
            if dropped > 0 {
                self.droppedTextWindows += dropped
            }
            self.inFlightTextWindows += admitted
            return admitted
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

    private func effectiveMaxTextShareOnStateQueue() -> Double {
        let queuePressure = Double(pendingChunks.count) / Double(max(1, config.maxQueueDepth))
        let textPressure = Double(inFlightTextWindows) / Double(max(1, config.maxInFlightTextWindows))
        let dropPressure = droppedChunks + droppedTextWindows
        let overloaded =
            queuePressure >= config.overloadQueueShare ||
            textPressure >= config.overloadTextWindowShare ||
            dropPressure >= config.overloadDropCount

        let baseShare = TextPipelineRuntimeConfig.maxTextScoreShareOfThreshold
        if overloaded {
            return min(baseShare, TextPipelineRuntimeConfig.maxTextScoreShareUnderLoad)
        }
        return baseShare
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
            textModelConfidence: lastTextModelConfidence,
            textModelId: lastTextModelId,
            textModelLatencyMs: lastTextModelLatencyMs,
            textReasonText: lastTextReasonText,
            lastSnippetStartMs: lastSnippetStartMs,
            lastSnippetEndMs: lastSnippetEndMs,
            lastAsrConfidence: lastAsrConfidence,
            lastTokenCount: lastTokenCount,
            lastRuleHits: lastRuleHits,
            lastAwardedTextDelta: lastAwardedTextDelta
        )
        delegate?.audioAnalyzer(self, didUpdate: update)
        emitCount += 1
        maybePrintScoreDebugSnapshot(update: update, nowMs: nowMs)
    }

    private func maybePrintScoreDebugSnapshot(update: AnalysisUpdate, nowMs: UInt64) {
        guard config.debugScoreSnapshotsEnabled else { return }
        let shouldPrint =
            update.didTriggerAlertNow ||
            update.lastAwardedTextDelta > 0 ||
            emitCount % config.debugScoreSnapshotEveryNEmits == 0
        guard shouldPrint else { return }

        let contributions = scoreEngine
            .scoreContributionEntries(nowMs: nowMs)
            .map { "\($0.source.rawValue):\($0.score)/\($0.samples)" }
            .joined(separator: ",")
        let queueDepth = pendingChunks.count
        let textShareCap = effectiveMaxTextShareOnStateQueue()
        let textUsed = scoreEngine.rollingScore(for: Self.textScoreSources, nowMs: nowMs)
        print(
            "[AnalyzerDebug] score=\(update.score)/\(update.threshold) alert=\(update.alertTriggered) " +
                "delta.text=\(update.lastAwardedTextDelta) text.used=\(textUsed) text.cap.share=\(String(format: "%.2f", textShareCap)) " +
                "q.depth=\(queueDepth)/\(config.maxQueueDepth) workers=\(activeWorkers)/\(config.maxWorkers) " +
                "text.inflight=\(inFlightTextWindows)/\(config.maxInFlightTextWindows) dropped=\(droppedChunks + droppedTextWindows) " +
                "sources=[\(contributions)]"
        )
    }

    /// Caller must already be on `stateQueue`. Only remote audio is accumulated —
    /// the local mic path is skipped per CLAUDE.md (caller's voice is the target).
    private func appendToDetectorBuffer(chunk: AnalysisPCMChunk) {
        guard chunk.source == .remote else { return }
        guard chunk.sampleRateHz > 0 else { return }

        if detectorBufferSampleRate != chunk.sampleRateHz {
            detectorBuffer.removeAll(keepingCapacity: true)
            detectorBufferSampleRate = chunk.sampleRateHz
        }

        detectorBuffer.reserveCapacity(detectorBuffer.count + chunk.samples.count)
        for sample in chunk.samples {
            detectorBuffer.append(Float(sample) / 32767.0)
        }

        if detectorBuffer.count > config.detectorMaxBufferedSamples {
            let overflow = detectorBuffer.count - config.detectorMaxBufferedSamples
            detectorBuffer.removeFirst(overflow)
        }
    }

    /// Caller must already be on `stateQueue`.
    private func flushDetectorBufferIfReady(generation: Int) {
        guard !detectorInFlight else { return }
        guard detectorBufferSampleRate > 0 else { return }

        let needed = Int(Double(detectorBufferSampleRate) * config.detectorWindowSeconds)
        guard needed > 0, detectorBuffer.count >= needed else { return }

        let pcm = Array(detectorBuffer.prefix(needed))
        detectorBuffer.removeFirst(needed)
        let sampleRate = detectorBufferSampleRate
        detectorInFlight = true

        Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            let result = await self.detector.analyze(pcm: pcm, sampleRate: sampleRate)
            self.handleDetectorResult(result, generation: generation)
        }

        // Layer 2 runs in parallel on the same PCM window. Independently
        // gated by its own in-flight flag so Layer 2 latency never blocks
        // Layer 3 (and vice versa).
        if !layer2InFlight {
            layer2InFlight = true
            let layer2Pcm = pcm
            let layer2SampleRate = sampleRate
            Task.detached(priority: .utility) { [weak self] in
                guard let self else { return }
                let result = self.layer2.analyze(pcm: layer2Pcm, sampleRate: layer2SampleRate)
                self.handleLayer2Result(result, generation: generation)
            }
        }
    }

    private func handleDetectorResult(_ result: DetectionResult, generation: Int) {
        stateQueue.async {
            self.detectorInFlight = false
            guard generation == self.generation else { return }

            let scaled = (result.riskScore * self.config.detectorScoreScale).rounded()
            let delta = max(0, Int(scaled))
            guard delta > 0 else { return }

            let nowMs = UInt64(Date().timeIntervalSince1970 * 1000)
            let snapshot = self.scoreEngine.ingest(
                delta: delta,
                source: .voiceClassifier,
                wallClockMs: nowMs
            )
            self.emitUpdate(
                rollingScore: snapshot.rollingScore,
                threshold: snapshot.threshold,
                alertTriggered: snapshot.alertTriggered,
                didTriggerAlertNow: snapshot.didCrossThreshold
            )
        }
    }

    private func handleLayer2Result(_ result: Layer2Result, generation: Int) {
        stateQueue.async {
            self.layer2InFlight = false
            guard generation == self.generation else { return }

            let entropyDelta = min(
                Self.layer2EntropyMaxDelta,
                Int((result.entropyConfidence * Double(Self.layer2EntropyMaxDelta)).rounded())
            )
            let amDelta = min(
                Self.layer2AmplitudeMaxDelta,
                Int((result.amplitudeModConfidence * Double(Self.layer2AmplitudeMaxDelta)).rounded())
            )
            let specDelta = min(
                Self.layer2SpectralMaxDelta,
                Int((result.spectralConfidence * Double(Self.layer2SpectralMaxDelta)).rounded())
            )

            let nowMs = UInt64(Date().timeIntervalSince1970 * 1000)
            var latest: ScoreEngineSnapshot?
            var triggered = false

            if specDelta > 0 {
                let snap = self.scoreEngine.ingest(
                    delta: specDelta,
                    source: .audioSpectral,
                    wallClockMs: nowMs
                )
                latest = snap
                triggered = triggered || snap.didCrossThreshold
            }
            if amDelta > 0 {
                let snap = self.scoreEngine.ingest(
                    delta: amDelta,
                    source: .audioProsody,
                    wallClockMs: nowMs
                )
                latest = snap
                triggered = triggered || snap.didCrossThreshold
            }
            if entropyDelta > 0 {
                let snap = self.scoreEngine.ingest(
                    delta: entropyDelta,
                    source: .audioSilenceBreath,
                    wallClockMs: nowMs
                )
                latest = snap
                triggered = triggered || snap.didCrossThreshold
            }

            print(String(
                format: "[Layer2] entropy=%.2f am=%.2f spec=%.2f deltas={ent:%d am:%d spec:%d} latency=%dms",
                result.entropyConfidence,
                result.amplitudeModConfidence,
                result.spectralConfidence,
                entropyDelta, amDelta, specDelta,
                result.latencyMs
            ))

            if let snap = latest {
                self.emitUpdate(
                    rollingScore: snap.rollingScore,
                    threshold: snap.threshold,
                    alertTriggered: snap.alertTriggered,
                    didTriggerAlertNow: triggered
                )
            }
        }
    }
}
