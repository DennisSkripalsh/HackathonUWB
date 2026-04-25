import Foundation

public struct GemmaRiskEngineResult: Sendable, Equatable {
    public let output: GemmaRiskOutput
    public let modelId: String
    public let modelDisplayName: String
    public let latencyMs: UInt64
    public let rawJson: String?
}

/// Gemma-first risk inference engine.
///
/// - Handles model selection (prefer larger only if present; otherwise smaller).
/// - Enforces strict JSON parsing and safe fallbacks.
/// - Never throws; returns nil when Gemma is unavailable/unhealthy.
public final class GemmaRiskEngine {
    private let runtime = GemmaRuntime()
    private let queue = DispatchQueue(label: "com.hackathon.gemma.risk-engine", qos: .utility)
    private var loggedKeys = Set<String>()

    // Candidates ordered from "preferred quality" to "fast fallback".
    private let modelCandidates: [GemmaModelSpec] = [
        GemmaModelSpec(
            id: "gemma4",
            displayName: "Gemma 4 (quantized)",
            modelFileName: "gemma-4-q4.gguf",
            tokenizerFileName: "tokenizer.model"
        ),
        GemmaModelSpec(
            id: "gemma2b",
            displayName: "Gemma 2B (quantized)",
            modelFileName: "gemma-2b-q4.gguf",
            tokenizerFileName: "tokenizer.model"
        ),
        GemmaModelSpec(
            id: "gemma2b_it",
            displayName: "Gemma 2B-IT (quantized)",
            modelFileName: "gemma-2b-it-q4.gguf",
            tokenizerFileName: "tokenizer.model"
        ),
    ]

    public init() {
        logOnce(key: "init", message: "[GemmaRiskEngine] Initialized (Gemma-first text risk).")
    }

    public func infer(text: String, completion: @escaping @Sendable (GemmaRiskEngineResult?) -> Void) {
        queue.async {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else {
                completion(nil)
                return
            }

            guard let spec = self.selectFirstAvailableModelSpec() else {
                self.logOnce(
                    key: "assets_missing",
                    message: "[GemmaRiskEngine] No Gemma model assets discovered under Bundle/Models. Falling back."
                )
                completion(nil)
                return
            }

            let prompt = GemmaPromptBuilder.buildRiskPrompt(
                context: GemmaPromptContext(transcriptWindowText: trimmed)
            )
            let start = DispatchTime.now().uptimeNanoseconds
            let raw = self.runtime.generateJson(prompt: prompt, spec: spec)
            let end = DispatchTime.now().uptimeNanoseconds
            let latencyMs = UInt64((end - start) / 1_000_000)

            guard let raw else {
                completion(nil)
                return
            }

            do {
                let parsed = try GemmaRiskParser.parseStrictJson(raw)
                let result = GemmaRiskEngineResult(
                    output: parsed,
                    modelId: spec.id,
                    modelDisplayName: spec.displayName,
                    latencyMs: latencyMs,
                    rawJson: TextPipelineRuntimeConfig.debugGemmaRawJson ? raw : nil
                )
                completion(result)
            } catch {
                self.logOnce(
                    key: "parse_failed",
                    message: "[GemmaRiskEngine] Malformed JSON output; dropping to fallback. error=\(error)"
                )
                completion(nil)
            }
        }
    }

    private func selectFirstAvailableModelSpec(bundle: Bundle = .main) -> GemmaModelSpec? {
        for spec in modelCandidates {
            let hasModel = bundle.url(forResource: spec.modelFileName, withExtension: nil, subdirectory: "Models") != nil
            let hasTokenizer = bundle.url(forResource: spec.tokenizerFileName, withExtension: nil, subdirectory: "Models") != nil
            if hasModel && hasTokenizer {
                logOnce(
                    key: "selected_\(spec.id)",
                    message: "[GemmaRiskEngine] Selected model=\(spec.displayName) (\(spec.modelFileName))."
                )
                return spec
            }
        }
        return nil
    }

    private func logOnce(key: String, message: String) {
        if loggedKeys.insert(key).inserted {
            print(message)
        }
    }
}

