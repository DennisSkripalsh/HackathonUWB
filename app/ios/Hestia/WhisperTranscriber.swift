import Foundation

#if canImport(whisper)
import whisper
#elseif canImport(whisper_cpp)
import whisper_cpp
#endif

public struct TranscriptSegment: Sendable {
    public let startMs: UInt64
    public let endMs: UInt64
    public let text: String
    public let confidence: Double
}

public final class WhisperTranscriber {
    public enum State: Equatable, Sendable {
        case idle
        case modelReady(path: String)
        case modelMissing(expectedIn: String, attemptedFilenames: [String])
        case runtimeMissing(modelPath: String)
        case runtimeInitFailed(modelPath: String, reason: String)
    }

    private let queue = DispatchQueue(label: "com.hackathon.whisper.transcriber", qos: .utility)
    private let modelCandidates: [(name: String, ext: String)]
    private let modelCandidateDisplayNames: [String]

    private var state: State = .idle
    private var modelURL: URL?
    private var hasLoggedRuntimeMissing = false
    private var hasLoggedRuntimeInitFailure = false
    private var hasLoggedModelMissing = false
    private var hasLoggedDecodeActive = false
    private var hasLoggedRuntimeReady = false

#if canImport(whisper) || canImport(whisper_cpp)
    private var runtime: WhisperCppRuntime?
#endif

    public init() {
        switch TextPipelineRuntimeConfig.whisperModelVariant {
        case .tinyEn:
            modelCandidates = [
                ("ggml-tiny.en", "bin"),
                ("tiny.en", "bin"),
                ("tiny.en", "gguf"),
            ]
        case .baseEn:
            modelCandidates = [
                ("ggml-base.en", "bin"),
                ("base.en", "bin"),
                ("base.en", "gguf"),
            ]
        }
        modelCandidateDisplayNames = modelCandidates.map { "\($0.name).\($0.ext)" }
        queue.sync {
            self.bootstrap(reason: "init")
        }
    }

    public func preloadTinyModelIfAvailable() {
        queue.async {
            self.bootstrap(reason: "preload")
        }
    }

    public func resetForCallEnd() {
        // Keep runtime context warm across calls for lower latency.
    }

    public func transcribe(
        window: TranscriptionWindow,
        completion: @escaping @Sendable (TranscriptSegment?) -> Void
    ) {
        queue.async {
            guard window.rmsEnergy >= 0.008 else {
                completion(nil)
                return
            }
            guard let modelURL = self.modelURL else {
                self.logModelMissingIfNeeded(force: true)
                completion(nil)
                return
            }

#if canImport(whisper) || canImport(whisper_cpp)
            self.ensureRuntimeInitialized(modelPath: modelURL.path, reason: "decode")
            guard let runtime = self.runtime else {
                completion(nil)
                return
            }
            let segment = runtime.decode(window: window)
            if segment != nil && !self.hasLoggedDecodeActive {
                self.hasLoggedDecodeActive = true
                print(
                    "[WhisperTranscriber] Real decode path ACTIVE (\(runtime.runtimeName), " +
                        "model=\(modelURL.lastPathComponent), variant=\(TextPipelineRuntimeConfig.whisperModelVariant.rawValue))."
                )
            }
            completion(segment)
#else
            self.logRuntimeMissingIfNeeded(modelPath: modelURL.path, reason: "decode")
            completion(nil)
#endif
        }
    }

    public func currentState(completion: @escaping @Sendable (State) -> Void) {
        queue.async {
            completion(self.state)
        }
    }

    private func bootstrap(reason: String) {
        if let url = resolveTinyModelURL() {
            modelURL = url
            state = .modelReady(path: url.path)
            hasLoggedModelMissing = false
            print(
                "[WhisperTranscriber] Model ready (\(TextPipelineRuntimeConfig.whisperModelVariant.rawValue)) " +
                    "at \(url.path)."
            )
#if canImport(whisper) || canImport(whisper_cpp)
            ensureRuntimeInitialized(modelPath: url.path, reason: reason)
#else
            state = .runtimeMissing(modelPath: url.path)
            logRuntimeMissingIfNeeded(modelPath: url.path, reason: reason)
#endif
            return
        }

        modelURL = nil
        let modelsPath = expectedModelsDirectoryPath()
        state = .modelMissing(expectedIn: modelsPath, attemptedFilenames: modelCandidateDisplayNames)
        logModelMissingIfNeeded(force: true)
    }

    private func resolveTinyModelURL() -> URL? {
        for candidate in modelCandidates {
            if let direct = Bundle.main.url(
                forResource: candidate.name,
                withExtension: candidate.ext,
                subdirectory: "Models"
            ) {
                return direct
            }
        }
        return nil
    }

    private func expectedModelsDirectoryPath() -> String {
        (Bundle.main.resourceURL?
            .appendingPathComponent("Models", isDirectory: true).path)
            ?? "Bundle/Models"
    }

#if canImport(whisper) || canImport(whisper_cpp)
    private func ensureRuntimeInitialized(modelPath: String, reason: String) {
        guard runtime == nil else { return }
        runtime = WhisperCppRuntime(modelPath: modelPath)
        if let runtime {
            state = .modelReady(path: modelPath)
            if !hasLoggedRuntimeReady {
                hasLoggedRuntimeReady = true
                print(
                    "[WhisperTranscriber] Runtime ready (\(runtime.runtimeName), threads=\(runtime.threadCount), " +
                        "reason=\(reason), model=\(modelPath))."
                )
            }
            return
        }

        state = .runtimeInitFailed(
            modelPath: modelPath,
            reason: "whisper_init_from_file returned nil"
        )
        if !hasLoggedRuntimeInitFailure {
            hasLoggedRuntimeInitFailure = true
            print(
                "[WhisperTranscriber] Runtime init FAILED (reason=\(reason), model=\(modelPath)). " +
                    "Falling back to no-transcript mode."
            )
        }
    }
#endif

    private func logModelMissingIfNeeded(force: Bool) {
        guard force || !hasLoggedModelMissing else { return }
        guard case .modelMissing(let expectedIn, let attempted) = state else {
            return
        }
        hasLoggedModelMissing = true
        print(
            "[WhisperTranscriber] Model missing for variant \(TextPipelineRuntimeConfig.whisperModelVariant.rawValue). " +
                "Expected under \(expectedIn). Tried: \(attempted.joined(separator: ", "))."
        )
    }

    private func logRuntimeMissingIfNeeded(modelPath: String, reason: String) {
        guard !hasLoggedRuntimeMissing else { return }
        hasLoggedRuntimeMissing = true
        print(
            "[WhisperTranscriber] Runtime NOT linked (reason=\(reason), model=\(modelPath)). " +
                "whisper.cpp module unavailable in this build; falling back to no-transcript mode."
        )
    }
}

#if canImport(whisper) || canImport(whisper_cpp)
private final class WhisperCppRuntime {
    private let context: OpaquePointer
    let threadCount: Int32
    let runtimeName = "whisper.cpp"

    init?(modelPath: String) {
        guard let created = modelPath.withCString({ whisper_init_from_file($0) }) else {
            return nil
        }
        context = created
        threadCount = Int32(max(1, min(4, ProcessInfo.processInfo.activeProcessorCount)))
    }

    deinit {
        whisper_free(context)
    }

    func decode(window: TranscriptionWindow) -> TranscriptSegment? {
        var fullResult: Int32 = -1
        var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
        params.print_realtime = false
        params.print_progress = false
        params.print_timestamps = false
        params.print_special = false
        params.translate = false
        params.n_threads = threadCount

        "en".withCString { languagePtr in
            params.language = languagePtr
            fullResult = window.samples.withUnsafeBufferPointer { ptr in
                guard let base = ptr.baseAddress else { return -1 }
                return Int32(whisper_full(context, params, base, Int32(ptr.count)))
            }
        }

        guard fullResult == 0 else {
            print("[WhisperTranscriber] whisper_full failed with code \(fullResult).")
            return nil
        }

        let segmentCount = Int(whisper_full_n_segments(context))
        guard segmentCount > 0 else {
            return nil
        }

        var transcriptParts: [String] = []
        var transcriptStartMs = window.startMs
        var transcriptEndMs = window.endMs

        for i in 0..<segmentCount {
            let idx = Int32(i)
            if let cString = whisper_full_get_segment_text(context, idx) {
                let text = String(cString: cString).trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty {
                    transcriptParts.append(text)
                }
            }
            let t0 = whisper_full_get_segment_t0(context, idx)
            let t1 = whisper_full_get_segment_t1(context, idx)
            let segStart = window.startMs + msFromWhisperTick(t0)
            let segEnd = window.startMs + msFromWhisperTick(t1)
            if i == 0 {
                transcriptStartMs = segStart
            }
            transcriptEndMs = max(transcriptEndMs, segEnd)
        }

        let transcript = transcriptParts.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !transcript.isEmpty else {
            return nil
        }

        let confidence = min(1.0, max(0.0, Double(window.rmsEnergy) * 12.0) + 0.08)
        return TranscriptSegment(
            startMs: transcriptStartMs,
            endMs: transcriptEndMs,
            text: transcript,
            confidence: confidence
        )
    }

    private func msFromWhisperTick(_ tick: Int64) -> UInt64 {
        guard tick > 0 else { return 0 }
        return UInt64(tick) * 10
    }
}
#endif
