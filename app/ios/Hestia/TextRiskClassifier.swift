import Foundation
import CoreML

public struct TextRiskModelOutput: Sendable {
    public let aiTextProb: Double
    public let fraudProb: Double
    public let confidence: Double
    public let reasonTags: [String]
    public let reasonText: String
    public let modelId: String
    public let modelLatencyMs: UInt64
}

/// Text-risk classifier compatibility wrapper.
/// Gemma-first when available; falls back safely to CoreML/heuristics.
public final class TextRiskClassifier {
    private let queue = DispatchQueue(label: "com.hackathon.text-risk.classifier", qos: .utility)
    private let modelRuntime: ModelRuntime
    private let gemmaEngine = GemmaRiskEngine()
    private var emittedLogKeys = Set<String>()

    private let aiStylePhrases = [
        "as an ai",
        "i understand your concern",
        "certainly",
        "let me assist you",
        "i can help with that",
    ]

    private let fraudKeywords: [String: Double] = [
        "gift card": 0.30,
        "wire transfer": 0.28,
        "bank account": 0.20,
        "routing number": 0.22,
        "verify your account": 0.24,
        "social security": 0.22,
        "one time passcode": 0.26,
        "otp": 0.22,
        "urgent": 0.14,
        "immediately": 0.12,
    ]

    private struct ModelRuntime {
        let aiModel: MLModel?
        let fraudModel: MLModel?
        let aiModelName: String?
        let fraudModelName: String?
    }

    private struct HeuristicScores {
        let ai: Double
        let fraud: Double
    }

    private let aiPositiveLabels: Set<String> = [
        "ai",
        "ai_text",
        "ai-style",
        "synthetic",
        "generated",
        "bot",
        "scam",
        "fraud"
    ]

    private let aiNegativeLabels: Set<String> = [
        "human",
        "real",
        "legit",
        "benign",
        "safe",
        "negative",
        "ham",
        "0",
        "false"
    ]

    private let fraudPositiveLabels: Set<String> = [
        "fraud",
        "scam",
        "malicious",
        "risky",
        "intent_fraud",
        "fraud_intent",
        "positive",
        "1",
        "true"
    ]

    private let fraudNegativeLabels: Set<String> = [
        "legit",
        "benign",
        "safe",
        "negative",
        "ham",
        "non_fraud",
        "0",
        "false"
    ]

    private let preferredInputNames = [
        "text",
        "input",
        "sentence",
        "utterance",
        "transcript"
    ]

    private let preferredProbabilityFeatureNames = [
        "classLabelProbs",
        "labelProbability",
        "labelProbabilities",
        "probabilities",
        "classProbability",
        "confidence"
    ]

    private let preferredScalarNames = [
        "probability",
        "score",
        "aiProbability",
        "fraudProbability",
        "aiTextProb",
        "fraudProb",
        "positive",
        "prediction"
    ]

    private let preferredLabelNames = [
        "label",
        "classLabel",
        "target",
        "predictedLabel"
    ]

    public init() {
        self.modelRuntime = Self.loadModels()
        logModelAvailability()
    }

    public func classify(
        text: String,
        completion: @escaping @Sendable (TextRiskModelOutput) -> Void
    ) {
        queue.async {
            let lowered = text.lowercased()
            let heuristic = self.heuristicScores(for: lowered)

            if TextPipelineRuntimeConfig.gemmaEnabled {
                self.gemmaEngine.infer(text: text) { result in
                    if let gemmaResult = result {
                        self.logOnce(
                            key: "gemma_used",
                            message: "[TextRiskClassifier] Using Gemma-first scoring (model=\(gemmaResult.modelDisplayName), latencyMs=\(gemmaResult.latencyMs))."
                        )
                        completion(
                            TextRiskModelOutput(
                                aiTextProb: gemmaResult.output.aiStyleProb,
                                fraudProb: gemmaResult.output.fraudIntentProb,
                                confidence: gemmaResult.output.confidence,
                                reasonTags: gemmaResult.output.reasonTags,
                                reasonText: gemmaResult.output.reasonText,
                                modelId: gemmaResult.modelId,
                                modelLatencyMs: gemmaResult.latencyMs
                            )
                        )
                        return
                    }

                    // Gemma unavailable; fall back to CoreML/heuristics on the classifier queue.
                    self.queue.async {
                        let aiModelProb = self.inferProbability(
                            model: self.modelRuntime.aiModel,
                            text: text,
                            positiveLabels: self.aiPositiveLabels,
                            negativeLabels: self.aiNegativeLabels
                        )
                        let fraudModelProb = self.inferProbability(
                            model: self.modelRuntime.fraudModel,
                            text: text,
                            positiveLabels: self.fraudPositiveLabels,
                            negativeLabels: self.fraudNegativeLabels
                        )
                        let aiProb = aiModelProb ?? heuristic.ai
                        let fraudProb = fraudModelProb ?? heuristic.fraud

                        if aiModelProb != nil || fraudModelProb != nil {
                            self.logOnce(key: "coreml_used", message: "[TextRiskClassifier] Gemma unavailable; using Core ML fallback.")
                        } else {
                            self.logOnce(key: "heuristic_used", message: "[TextRiskClassifier] Gemma/CoreML unavailable; using heuristic fallback.")
                        }

                        completion(
                            TextRiskModelOutput(
                                aiTextProb: aiProb,
                                fraudProb: fraudProb,
                                confidence: aiModelProb != nil || fraudModelProb != nil ? 0.55 : 0.45,
                                reasonTags: [],
                                reasonText: "",
                                modelId: aiModelProb != nil || fraudModelProb != nil ? "coreml" : "heuristic",
                                modelLatencyMs: 0
                            )
                        )
                    }
                }
                return
            }

            let aiModelProb = self.inferProbability(
                model: self.modelRuntime.aiModel,
                text: text,
                positiveLabels: self.aiPositiveLabels,
                negativeLabels: self.aiNegativeLabels
            )
            let fraudModelProb = self.inferProbability(
                model: self.modelRuntime.fraudModel,
                text: text,
                positiveLabels: self.fraudPositiveLabels,
                negativeLabels: self.fraudNegativeLabels
            )
            let aiProb = aiModelProb ?? heuristic.ai
            let fraudProb = fraudModelProb ?? heuristic.fraud

            if aiModelProb != nil || fraudModelProb != nil {
                self.logOnce(key: "coreml_used", message: "[TextRiskClassifier] Gemma unavailable; using Core ML fallback.")
            } else {
                self.logOnce(key: "heuristic_used", message: "[TextRiskClassifier] Gemma/CoreML unavailable; using heuristic fallback.")
            }

            completion(
                TextRiskModelOutput(
                    aiTextProb: aiProb,
                    fraudProb: fraudProb,
                    confidence: aiModelProb != nil || fraudModelProb != nil ? 0.55 : 0.45,
                    reasonTags: [],
                    reasonText: "",
                    modelId: aiModelProb != nil || fraudModelProb != nil ? "coreml" : "heuristic",
                    modelLatencyMs: 0
                )
            )
        }
    }

    private func heuristicScores(for lowered: String) -> HeuristicScores {
        let words = lowered.split { $0.isWhitespace }
        let tokenCount = words.count
        let averageWordLength: Double = {
            guard tokenCount > 0 else { return 0 }
            let total = words.reduce(0) { $0 + $1.count }
            return Double(total) / Double(tokenCount)
        }()

        var aiScore = 0.08
        var fraudScore = 0.05

        for phrase in aiStylePhrases where lowered.contains(phrase) {
            aiScore += 0.16
        }

        for (keyword, weight) in fraudKeywords where lowered.contains(keyword) {
            fraudScore += weight
        }

        // Lightweight linguistic priors remain as fallback if ML models are unavailable.
        if averageWordLength >= 5.8 {
            aiScore += 0.08
        }
        if lowered.contains("please do not hang up") {
            fraudScore += 0.25
        }
        if lowered.contains("keep this confidential") {
            fraudScore += 0.24
        }
        if lowered.contains("kindly") {
            aiScore += 0.10
        }

        return HeuristicScores(
            ai: clampProbability(aiScore),
            fraud: clampProbability(fraudScore)
        )
    }

    private func inferProbability(
        model: MLModel?,
        text: String,
        positiveLabels: Set<String>,
        negativeLabels: Set<String>
    ) -> Double? {
        guard let model else {
            return nil
        }
        guard let inputName = resolveStringInputName(for: model) else {
            return nil
        }
        guard
            let input = try? MLDictionaryFeatureProvider(dictionary: [inputName: text]),
            let output = try? model.prediction(from: input)
        else {
            return nil
        }

        if let probability = probabilityFromDictionaryOutput(
            output: output,
            positiveLabels: positiveLabels,
            negativeLabels: negativeLabels
        ) {
            return probability
        }
        if let probability = probabilityFromScalarOutput(output: output) {
            return probability
        }
        if let probability = probabilityFromMultiArrayOutput(
            output: output,
            model: model,
            positiveLabels: positiveLabels,
            negativeLabels: negativeLabels
        ) {
            return probability
        }
        if let probability = probabilityFromClassLabel(
            output: output,
            positiveLabels: positiveLabels,
            negativeLabels: negativeLabels
        ) {
            return probability
        }
        return nil
    }

    private func resolveStringInputName(for model: MLModel) -> String? {
        for name in preferredInputNames {
            if model.modelDescription.inputDescriptionsByName[name]?.type == .string {
                return name
            }
        }
        return model.modelDescription.inputDescriptionsByName.first(where: { $0.value.type == .string })?.key
    }

    private func probabilityFromDictionaryOutput(
        output: MLFeatureProvider,
        positiveLabels: Set<String>,
        negativeLabels: Set<String>
    ) -> Double? {
        let orderedFeatures = dictionaryFeatureCandidates(output.featureNames)
        for featureName in orderedFeatures {
            guard let rawDictionary = output.featureValue(for: featureName)?.dictionaryValue else {
                continue
            }
            var probabilityByLabel: [String: Double] = [:]
            for (key, value) in rawDictionary {
                let label = canonicalLabel(String(describing: key))
                probabilityByLabel[label] = normalizeRawProbability(value.doubleValue)
            }
            guard !probabilityByLabel.isEmpty else { continue }

            if let labeledProbability = probabilityForPositiveLabel(
                probabilitiesByLabel: probabilityByLabel,
                positiveLabels: positiveLabels,
                negativeLabels: negativeLabels
            ) {
                return clampProbability(labeledProbability)
            }
        }
        return nil
    }

    private func probabilityFromScalarOutput(output: MLFeatureProvider) -> Double? {
        let orderedFeatures = scalarFeatureCandidates(output)
        for name in orderedFeatures {
            guard let value = output.featureValue(for: name) else { continue }
            if value.type == .double {
                return clampProbability(normalizeRawProbability(value.doubleValue))
            }
            if value.type == .int64 {
                return clampProbability(normalizeRawProbability(Double(value.int64Value)))
            }
        }
        return nil
    }

    private func probabilityFromMultiArrayOutput(
        output: MLFeatureProvider,
        model: MLModel,
        positiveLabels: Set<String>,
        negativeLabels: Set<String>
    ) -> Double? {
        let labels = labelsFromModelDescription(model).map(canonicalLabel)
        for name in output.featureNames.sorted() {
            guard let value = output.featureValue(for: name), value.type == .multiArray else { continue }
            let multi = value.multiArrayValue
            let count = multi?.count ?? 0
            guard let multi, count > 0 else { continue }
            guard count <= 8 else { continue }

            var rawValues: [Double] = []
            var values: [Double] = []
            values.reserveCapacity(count)
            rawValues.reserveCapacity(count)
            for index in 0..<count {
                let raw = multi[index].doubleValue
                rawValues.append(raw)
                values.append(normalizeRawProbability(raw))
            }
            guard !values.isEmpty else { continue }

            if labels.count == values.count {
                var probabilityByLabel: [String: Double] = [:]
                for (idx, label) in labels.enumerated() {
                    probabilityByLabel[label] = values[idx]
                }
                if let parsed = probabilityForPositiveLabel(
                    probabilitiesByLabel: probabilityByLabel,
                    positiveLabels: positiveLabels,
                    negativeLabels: negativeLabels
                ) {
                    return clampProbability(parsed)
                }
            }

            if values.count == 2 {
                let positiveProb = binaryPositiveProbability(rawValues: rawValues, normalizedValues: values)
                if let positiveProb {
                    return clampProbability(positiveProb)
                }
                return nil
            }

            if values.count == 1 {
                return clampProbability(values[0])
            }

            // Multi-class arrays without label mapping are ambiguous; prefer deterministic fallback.
            return nil
        }
        return nil
    }

    private func probabilityFromClassLabel(
        output: MLFeatureProvider,
        positiveLabels: Set<String>,
        negativeLabels: Set<String>
    ) -> Double? {
        let orderedFeatures = labelFeatureCandidates(output)
        for name in orderedFeatures {
            guard let value = output.featureValue(for: name) else { continue }
            if value.type == .string {
                let label = canonicalLabel(value.stringValue)
                if labelMatches(label, aliases: positiveLabels) {
                    return 0.99
                }
                if labelMatches(label, aliases: negativeLabels) {
                    return 0.01
                }
            }
        }
        return nil
    }

    private func probabilityForPositiveLabel(
        probabilitiesByLabel: [String: Double],
        positiveLabels: Set<String>,
        negativeLabels: Set<String>
    ) -> Double? {
        if let match = bestProbabilityMatch(labels: positiveLabels, in: probabilitiesByLabel) {
            return match
        }
        if let negativeMatch = bestProbabilityMatch(labels: negativeLabels, in: probabilitiesByLabel) {
            return 1.0 - negativeMatch
        }
        if let one = probabilitiesByLabel[canonicalLabel("1")] {
            return one
        }
        if let zero = probabilitiesByLabel[canonicalLabel("0")] {
            return 1.0 - zero
        }
        return nil
    }

    private func bestProbabilityMatch(
        labels: Set<String>,
        in probabilitiesByLabel: [String: Double]
    ) -> Double? {
        var best: Double? = nil
        for alias in labels {
            let normalizedAlias = canonicalLabel(alias)
            for (label, probability) in probabilitiesByLabel {
                if labelMatchesAlias(label: label, alias: normalizedAlias) {
                    if let currentBest = best {
                        if probability > currentBest {
                            best = probability
                        }
                    } else {
                        best = probability
                    }
                }
            }
        }
        return best
    }

    private func labelsFromModelDescription(_ model: MLModel) -> [String] {
        // Many models do not expose class labels in metadata at runtime.
        // Return empty when unavailable and rely on dictionary/scalar/class label paths.
        guard let classLabels = model.modelDescription.classLabels else { return [] }
        return classLabels.compactMap { label in
            if let s = label as? String { return s }
            if let n = label as? Int64 { return String(n) }
            return nil
        }
    }

    private func normalizeRawProbability(_ value: Double) -> Double {
        if value.isNaN || value.isInfinite {
            return 0.5
        }
        if value >= 0.0 && value <= 1.0 {
            return value
        }
        // Treat out-of-range scalar outputs as logits.
        let bounded = max(-12.0, min(12.0, value))
        return 1.0 / (1.0 + exp(-bounded))
    }

    private func canonicalLabel(_ raw: String) -> String {
        let lowered = raw.lowercased()
        let filtered = lowered.filter { char in
            char.isLetter || char.isNumber
        }
        return filtered
    }

    private func labelMatches(_ label: String, aliases: Set<String>) -> Bool {
        for alias in aliases {
            let normalizedAlias = canonicalLabel(alias)
            if labelMatchesAlias(label: label, alias: normalizedAlias) {
                return true
            }
        }
        return false
    }

    private func labelMatchesAlias(label: String, alias: String) -> Bool {
        guard !alias.isEmpty else { return false }
        if label == alias { return true }
        if alias.count >= 5 {
            return label.hasPrefix(alias) || label.hasSuffix(alias)
        }
        return false
    }

    private func orderedFeatureNames(
        _ featureNames: Set<String>,
        preferred: [String]
    ) -> [String] {
        var ordered: [String] = []
        var seen = Set<String>()
        for name in preferred where featureNames.contains(name) {
            ordered.append(name)
            seen.insert(name)
        }
        for name in featureNames.sorted() where !seen.contains(name) {
            ordered.append(name)
        }
        return ordered
    }

    private func dictionaryFeatureCandidates(_ featureNames: Set<String>) -> [String] {
        let preferred = preferredProbabilityFeatureNames.filter { featureNames.contains($0) }
        if !preferred.isEmpty {
            return preferred
        }
        let dictionaryFeatures = featureNames
            .filter { name in
                name.lowercased().contains("prob") ||
                    name.lowercased().contains("confidence")
            }
            .sorted()
        if !dictionaryFeatures.isEmpty {
            return dictionaryFeatures
        }
        if featureNames.count == 1, let only = featureNames.first {
            return [only]
        }
        return []
    }

    private func scalarFeatureCandidates(_ output: MLFeatureProvider) -> [String] {
        let preferred = preferredScalarNames.filter { output.featureNames.contains($0) }
        if !preferred.isEmpty {
            return preferred
        }
        let scalarNames = output.featureNames
            .filter { name in
                guard let value = output.featureValue(for: name) else { return false }
                return value.type == .double || value.type == .int64
            }
            .sorted()
        if scalarNames.count == 1 {
            return scalarNames
        }
        return []
    }

    private func labelFeatureCandidates(_ output: MLFeatureProvider) -> [String] {
        let preferred = preferredLabelNames.filter { output.featureNames.contains($0) }
        if !preferred.isEmpty {
            return preferred
        }
        let stringNames = output.featureNames
            .filter { name in
                output.featureValue(for: name)?.type == .string
            }
            .sorted()
        if stringNames.count == 1 {
            return stringNames
        }
        return []
    }

    private func binaryPositiveProbability(
        rawValues: [Double],
        normalizedValues: [Double]
    ) -> Double? {
        guard rawValues.count == 2, normalizedValues.count == 2 else {
            return nil
        }
        let firstRaw = rawValues[0]
        let secondRaw = rawValues[1]
        let positiveProb: Double

        if firstRaw >= 0, firstRaw <= 1, secondRaw >= 0, secondRaw <= 1 {
            let sum = firstRaw + secondRaw
            if abs(sum - 1.0) <= 0.20 {
                positiveProb = secondRaw
            } else {
                return nil
            }
        } else {
            let maxRaw = max(firstRaw, secondRaw)
            let expA = exp(firstRaw - maxRaw)
            let expB = exp(secondRaw - maxRaw)
            let denom = expA + expB
            guard denom > 0 else { return nil }
            positiveProb = expB / denom
        }

        let margin = abs(positiveProb - (1.0 - positiveProb))
        if margin < 0.10 {
            return nil
        }
        return positiveProb
    }

    private static func loadModels(bundle: Bundle = .main) -> ModelRuntime {
        let aiModelNames = [
            "TextRiskAIClassifier",
            "TextAiStyleClassifier",
            "AITextRiskClassifier"
        ]
        let fraudModelNames = [
            "FraudIntentClassifier",
            "TextFraudIntentClassifier",
            "FraudTextClassifier"
        ]

        let aiLoaded = loadFirstAvailableModel(named: aiModelNames, bundle: bundle)
        let fraudLoaded = loadFirstAvailableModel(named: fraudModelNames, bundle: bundle)
        return ModelRuntime(
            aiModel: aiLoaded.model,
            fraudModel: fraudLoaded.model,
            aiModelName: aiLoaded.name,
            fraudModelName: fraudLoaded.name
        )
    }

    private static func loadFirstAvailableModel(named candidates: [String], bundle: Bundle) -> (model: MLModel?, name: String?) {
        // Try `Models/` folder reference first (matches the WhisperTranscriber
        // bundling convention), then bundle root (legacy / Xcode auto-compiled
        // mlmodel-as-source). Compiled `.mlmodelc` is preferred; uncompiled
        // `.mlmodel` falls back, in case Xcode hasn't compiled in this build.
        let extensions = ["mlmodelc", "mlmodel"]
        for candidate in candidates {
            for ext in extensions {
                if let url = bundle.url(forResource: candidate, withExtension: ext, subdirectory: "Models"),
                   let model = try? MLModel(contentsOf: url) {
                    return (model, candidate)
                }
                if let url = bundle.url(forResource: candidate, withExtension: ext),
                   let model = try? MLModel(contentsOf: url) {
                    return (model, candidate)
                }
            }
        }
        return (nil, nil)
    }

    private func clampProbability(_ value: Double) -> Double {
        min(0.99, max(0.01, value))
    }

    private func logModelAvailability() {
        let aiStatus = modelRuntime.aiModelName ?? "none"
        let fraudStatus = modelRuntime.fraudModelName ?? "none"
        logOnce(
            key: "model_availability",
            message: "[TextRiskClassifier] Model availability ai=\(aiStatus) fraud=\(fraudStatus)"
        )
    }

    private func logOnce(key: String, message: String) {
        if emittedLogKeys.insert(key).inserted {
            print(message)
        }
    }
}
