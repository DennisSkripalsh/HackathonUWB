import Foundation

public struct AnalysisUpdate: Sendable {
    public let state: AnalysisState
    public let score: Int
    public let threshold: Int
    public let alertTriggered: Bool
    public let didTriggerAlertNow: Bool
    public let droppedChunks: Int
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
        let scoreThreshold: Int
        let scoreWindowMs: UInt64
        let emitEveryNChunks: Int
        let detectorWindowSeconds: Double
        let detectorMaxBufferedSamples: Int
        let detectorScoreScale: Double
    }

    private let config = Config(
        maxQueueDepth: 256,
        maxWorkers: 2,
        scoreThreshold: 24,
        scoreWindowMs: 30_000,
        emitEveryNChunks: 8,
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
    private var processedChunks = 0
    private var scoreEngine: ScoreEngine
    private var analysisState: AnalysisState = .idle

    // Layer 1 detector (ElevenLabs classifier). Buffers remote audio, flushes
    // ~detectorWindowSeconds at a time, feeds a delta into the same ScoreEngine.
    private let detector = AudioDetector()
    private var detectorBuffer: [Float] = []
    private var detectorBufferSampleRate: Int = 0
    private var detectorInFlight = false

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
            self.processedChunks = 0
            self.analysisState = .idle
            self.detectorBuffer.removeAll(keepingCapacity: false)
            self.detectorBufferSampleRate = 0
            self.detectorInFlight = false
            self.scoreEngine.reset()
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
                self.detectorBuffer.removeAll(keepingCapacity: false)
                self.analysisState = .idle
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
        // Placeholder scoring until DSP algorithms are landed: keep deterministic and lightweight.
        let baseSignal = (chunk.timestampMs / 250) % 2 == 0 ? 1 : 0
        let sourceWeight = (chunk.source == .remote) ? 2 : 1
        let delta = Int(baseSignal) * sourceWeight

        stateQueue.async {
            guard entry.generation == self.generation else { return }
            let scoreSnapshot = self.scoreEngine.ingest(delta: delta, wallClockMs: chunk.timestampMs)
            self.processedChunks += 1
            let shouldEmit = scoreSnapshot.didCrossThreshold || self.processedChunks % self.config.emitEveryNChunks == 0
            if shouldEmit {
                self.emitUpdate(
                    rollingScore: scoreSnapshot.rollingScore,
                    threshold: scoreSnapshot.threshold,
                    alertTriggered: scoreSnapshot.alertTriggered,
                    didTriggerAlertNow: scoreSnapshot.didCrossThreshold
                )
            }

            self.appendToDetectorBuffer(chunk: chunk)
            self.flushDetectorBufferIfReady(generation: entry.generation)
        }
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
    }

    private func handleDetectorResult(_ result: DetectionResult, generation: Int) {
        stateQueue.async {
            self.detectorInFlight = false
            guard generation == self.generation else { return }

            let scaled = (result.riskScore * self.config.detectorScoreScale).rounded()
            let delta = max(0, Int(scaled))
            guard delta > 0 else { return }

            let nowMs = UInt64(Date().timeIntervalSince1970 * 1000)
            let snapshot = self.scoreEngine.ingest(delta: delta, wallClockMs: nowMs)
            self.emitUpdate(
                rollingScore: snapshot.rollingScore,
                threshold: snapshot.threshold,
                alertTriggered: snapshot.alertTriggered,
                didTriggerAlertNow: snapshot.didCrossThreshold
            )
        }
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
            droppedChunks: droppedChunks
        )
        delegate?.audioAnalyzer(self, didUpdate: update)
    }
}
