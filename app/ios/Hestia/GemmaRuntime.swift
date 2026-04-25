import Foundation

#if canImport(LlamaSwift)
import LlamaSwift
#endif

public struct GemmaModelSpec: Sendable, Equatable {
    public let id: String
    public let displayName: String
    public let modelFileName: String
    public let tokenizerFileName: String
}

public enum GemmaRuntimeState: Sendable, Equatable {
    case idle
    case ready(model: GemmaModelSpec)
    case modelMissing(expectedIn: String, attemptedModels: [String], attemptedTokenizers: [String])
    case runtimeMissing(model: GemmaModelSpec)
    case runtimeInitFailed(model: GemmaModelSpec, reason: String)
}

/// Minimal, demo-safe wrapper around a future on-device Gemma runtime.
///
/// Contract:
/// - If runtime/model is unavailable, always fails gracefully (returns nil) and logs once.
/// - Never blocks the audio/render path; caller must use async queueing.
public final class GemmaRuntime {
    private let queue = DispatchQueue(label: "com.hackathon.gemma.runtime", qos: .utility)
    private(set) var state: GemmaRuntimeState = .idle
    private var loggedKeys = Set<String>()

    private let isLinked: Bool = {
        #if canImport(LlamaSwift)
        return true
        #else
        return false
        #endif
    }()

    #if canImport(LlamaSwift)
    private var backendInitialized = false
    private var loadedModelPath: String?
    private var model: OpaquePointer?
    private var context: OpaquePointer?
    #endif

    public init() {}

    public func bootstrapIfNeeded(spec: GemmaModelSpec) {
        queue.async {
            self.bootstrapOnQueueIfNeeded(spec: spec)
        }
    }

    /// Executes a single prompt->text generation. Returns nil on any failure.
    public func generateJson(prompt: String, spec: GemmaModelSpec) -> String? {
        queue.sync {
            // IMPORTANT: only one sync boundary; avoid nested queue.sync deadlocks.
            bootstrapOnQueueIfNeeded(spec: spec)

            switch state {
            case .ready:
                #if canImport(LlamaSwift)
                let start = DispatchTime.now().uptimeNanoseconds
                let json = runInferenceJsonOnQueue(prompt: prompt, modelSpec: spec)
                let end = DispatchTime.now().uptimeNanoseconds
                let latencyMs = (end - start) / 1_000_000
                if json != nil {
                    logOnce(key: "inference_ok", message: "[GemmaRuntime] Inference OK (latencyMs=\(latencyMs)).")
                } else {
                    logOnce(key: "inference_failed", message: "[GemmaRuntime] Inference FAILED (latencyMs=\(latencyMs)). Falling back.")
                }
                return json
                #else
                logOnce(key: "runtime_missing_compile", message: "[GemmaRuntime] LlamaSwift not linked; falling back.")
                _ = prompt
                return nil
                #endif
            case .modelMissing, .runtimeMissing, .runtimeInitFailed:
                return nil
            case .idle:
                return nil
            }
        }
    }

    /// Must be called only while executing on `queue`.
    private func bootstrapOnQueueIfNeeded(spec: GemmaModelSpec) {
        guard case .idle = state else { return }

        let modelsDir = expectedModelsDirectoryPath()
        let modelURL = Bundle.main.url(forResource: spec.modelFileName, withExtension: nil, subdirectory: "Models")
        let tokenizerURL = Bundle.main.url(forResource: spec.tokenizerFileName, withExtension: nil, subdirectory: "Models")

        if modelURL == nil {
            logOnce(
                key: "model_missing_file",
                message: "[GemmaRuntime] Model file missing. Expected \(spec.modelFileName) under \(modelsDir)."
            )
        }
        if tokenizerURL == nil {
            logOnce(
                key: "tokenizer_missing_file",
                message: "[GemmaRuntime] Tokenizer missing. Expected \(spec.tokenizerFileName) under \(modelsDir)."
            )
        }

        guard modelURL != nil, tokenizerURL != nil else {
            state = .modelMissing(
                expectedIn: modelsDir,
                attemptedModels: [spec.modelFileName],
                attemptedTokenizers: [spec.tokenizerFileName]
            )
            logOnce(
                key: "assets_missing",
                message:
                    "[GemmaRuntime] Required Gemma assets missing. " +
                    "Need model=\(spec.modelFileName), tokenizer=\(spec.tokenizerFileName)."
            )
            return
        }

        // Runtime linkage is optional; absence is a supported fallback mode.
        if !isLinked {
            state = .runtimeMissing(model: spec)
            logOnce(
                key: "runtime_missing",
                message:
                    "[GemmaRuntime] Runtime NOT linked for model=\(spec.displayName). " +
                    "Falling back to heuristic/CoreML-safe mode."
            )
            return
        }

        // If/when linked, init failures should still be non-fatal.
        state = .ready(model: spec)
        logOnce(
            key: "runtime_ready",
            message: "[GemmaRuntime] Runtime ready for model=\(spec.displayName)."
        )
    }

    #if canImport(LlamaSwift)
    private func runInferenceJsonOnQueue(prompt: String, modelSpec: GemmaModelSpec) -> String? {
        guard let modelUrl = Bundle.main.url(forResource: modelSpec.modelFileName, withExtension: nil, subdirectory: "Models") else {
            logOnce(key: "infer_missing_model_url", message: "[GemmaRuntime] Inference blocked: model URL missing.")
            return nil
        }
        let modelPath = modelUrl.path

        if !backendInitialized {
            llama_backend_init()
            backendInitialized = true
            logOnce(key: "backend_init", message: "[GemmaRuntime] llama backend initialized.")
        }

        if loadedModelPath != modelPath || model == nil || context == nil {
            if let ctx = context { llama_free(ctx); context = nil }
            if let m = model { llama_model_free(m); model = nil }

            let params = llama_model_default_params()
            guard let m = modelPath.withCString({ llama_model_load_from_file($0, params) }) else {
                logOnce(key: "model_load_failed", message: "[GemmaRuntime] llama_model_load_from_file failed.")
                state = .runtimeInitFailed(model: modelSpec, reason: "model_load_failed")
                return nil
            }
            model = m
            loadedModelPath = modelPath

            var ctxParams = llama_context_default_params()
            ctxParams.n_ctx = 2048
            ctxParams.n_batch = 512
            guard let ctx = llama_init_from_model(m, ctxParams) else {
                logOnce(key: "ctx_init_failed", message: "[GemmaRuntime] llama_init_from_model failed.")
                state = .runtimeInitFailed(model: modelSpec, reason: "context_init_failed")
                return nil
            }
            context = ctx
            logOnce(key: "model_loaded", message: "[GemmaRuntime] Model loaded: \(modelSpec.modelFileName)")
        }

        guard let model, let context else { return nil }
        let vocab = llama_model_get_vocab(model)

        let utf8Count = prompt.utf8.count
        let maxTokenCount = max(8, utf8Count + 8)
        var tokens = [llama_token](repeating: 0, count: maxTokenCount)
        let tokenCount = llama_tokenize(
            vocab,
            prompt,
            Int32(utf8Count),
            &tokens,
            Int32(maxTokenCount),
            true,
            true
        )
        guard tokenCount > 0 else {
            logOnce(key: "tokenize_failed", message: "[GemmaRuntime] Tokenization failed.")
            return nil
        }
        let promptTokens = Array(tokens.prefix(Int(tokenCount)))

        var batch = llama_batch_init(512, 0, 1)
        defer { llama_batch_free(batch) }

        batch.n_tokens = Int32(promptTokens.count)
        for i in 0..<promptTokens.count {
            batch.token[i] = promptTokens[i]
            batch.pos[i] = Int32(i)
            batch.n_seq_id[i] = 1
            if let seqIds = batch.seq_id, let seqId = seqIds[i] { seqId[0] = 0 }
            batch.logits[i] = 0
        }
        if batch.n_tokens > 0 {
            batch.logits[Int(batch.n_tokens) - 1] = 1
        }

        guard llama_decode(context, batch) == 0 else {
            logOnce(key: "decode_failed", message: "[GemmaRuntime] llama_decode failed.")
            return nil
        }

        var output = ""
        var nCur = batch.n_tokens
        let maxGen = 256

        var sawOpen = false
        var balance = 0

        for _ in 0..<maxGen {
            guard let logits = llama_get_logits_ith(context, batch.n_tokens - 1) else { return nil }
            let vocabSize = Int(llama_vocab_n_tokens(vocab))
            var maxLogit = logits[0]
            var next: llama_token = 0
            if vocabSize > 1 {
                for i in 1..<vocabSize {
                    if logits[i] > maxLogit {
                        maxLogit = logits[i]
                        next = llama_token(i)
                    }
                }
            }
            if next == llama_vocab_eos(vocab) { break }

            var buffer = [CChar](repeating: 0, count: 128)
            let length = llama_token_to_piece(vocab, next, &buffer, Int32(buffer.count), 0, false)
            if length > 0 {
                let piece = String(cString: buffer)
                output += piece

                for ch in piece {
                    if ch == "{" { sawOpen = true; balance += 1 }
                    if ch == "}" { balance = max(0, balance - 1) }
                }
                if sawOpen && balance == 0 && output.contains("}") {
                    break
                }
            }

            batch.n_tokens = 1
            batch.token[0] = next
            batch.pos[0] = nCur
            batch.n_seq_id[0] = 1
            if let seqIds = batch.seq_id, let seqId = seqIds[0] { seqId[0] = 0 }
            batch.logits[0] = 1
            nCur += 1

            if llama_decode(context, batch) != 0 { return nil }
        }

        guard let start = output.firstIndex(of: "{"), let end = output.lastIndex(of: "}") else {
            return nil
        }
        let json = String(output[start...end]).trimmingCharacters(in: .whitespacesAndNewlines)
        return json.isEmpty ? nil : json
    }
    #endif

    private func expectedModelsDirectoryPath() -> String {
        (Bundle.main.resourceURL?
            .appendingPathComponent("Models", isDirectory: true).path)
            ?? "Bundle/Models"
    }

    private func logOnce(key: String, message: String) {
        if loggedKeys.insert(key).inserted {
            print(message)
        }
    }
}

