import Foundation

public struct TranscriptSegment: Sendable {
    public let startMs: UInt64
    public let endMs: UInt64
    public let text: String
    public let confidence: Double
}

/// Phase 1 scaffold for local Whisper transcription.
/// - Loads tiny.en model path from `Hestia/Models`.
/// - Keeps decode work off media/render callbacks.
/// - Emits debug transcript segments even before full whisper backend binding is finalized.
public final class WhisperTranscriber {
    public enum State: Equatable, Sendable {
        case idle
        case modelReady(path: String)
        case modelMissing(expectedIn: String)
    }

    private let queue = DispatchQueue(label: "com.hackathon.whisper.transcriber", qos: .utility)
    private let modelCandidates: [(name: String, ext: String)]

    private var state: State = .idle
    private var modelURL: URL?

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
        preloadTinyModelIfAvailable()
    }

    public func preloadTinyModelIfAvailable() {
        queue.async {
            if let url = self.resolveTinyModelURL() {
                self.modelURL = url
                self.state = .modelReady(path: url.path)
                print("[WhisperTranscriber] \(TextPipelineRuntimeConfig.whisperModelVariant.rawValue) model ready at \(url.path)")
            } else {
                let modelsPath = (Bundle.main.resourceURL?
                    .appendingPathComponent("Models", isDirectory: true).path)
                    ?? "Bundle/Models"
                self.modelURL = nil
                self.state = .modelMissing(expectedIn: modelsPath)
                print("[WhisperTranscriber] \(TextPipelineRuntimeConfig.whisperModelVariant.rawValue) model missing. Expected under \(modelsPath)")
            }
        }
    }

    public func resetForCallEnd() {
        // No call-scoped retained buffers yet; method reserved for parity with analyzer lifecycle.
    }

    public func transcribe(
        window: TranscriptionWindow,
        completion: @escaping @Sendable (TranscriptSegment?) -> Void
    ) {
        queue.async {
            let segment = self.makeDebugSegment(window: window)
            completion(segment)
        }
    }

    public func currentState(completion: @escaping @Sendable (State) -> Void) {
        queue.async {
            completion(self.state)
        }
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

    private func makeDebugSegment(window: TranscriptionWindow) -> TranscriptSegment? {
        guard window.rmsEnergy >= 0.008 else {
            return nil
        }
        let normalizedEnergy = min(1.0, max(0.0, Double(window.rmsEnergy) * 12.0))
        let text: String

        switch state {
        case .modelReady:
            // Minimal Phase 1 debug path until full whisper.cpp decode bridge is finalized.
            text = "[debug \(TextPipelineRuntimeConfig.whisperModelVariant.rawValue)] speech window captured"
        case .modelMissing:
            text = "[debug no-model] speech window captured"
        case .idle:
            text = "[debug loading] speech window captured"
        }

        return TranscriptSegment(
            startMs: window.startMs,
            endMs: window.endMs,
            text: text,
            confidence: normalizedEnergy
        )
    }
}
