import Foundation

public struct GemmaRiskOutput: Sendable, Equatable {
    public let aiStyleProb: Double
    public let fraudIntentProb: Double
    public let confidence: Double
    public let reasonTags: [String]
    public let reasonText: String
}

public enum GemmaRiskParser {
    public enum ParseError: Error, Equatable {
        case empty
        case invalidJson
        case missingFields([String])
    }

    /// Strict parser for the JSON-only contract.
    ///
    /// - Accepts only a single JSON object.
    /// - Validates required keys exist.
    /// - Clamps all probabilities to [0,1].
    /// - Normalizes tags (lowercase, trim, dedupe, <= 16 items).
    public static func parseStrictJson(_ raw: String) throws -> GemmaRiskOutput {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw ParseError.empty }

        guard let data = trimmed.data(using: .utf8) else {
            throw ParseError.invalidJson
        }
        let obj = try? JSONSerialization.jsonObject(with: data, options: [])
        guard let dict = obj as? [String: Any] else {
            throw ParseError.invalidJson
        }

        let required = ["ai_style_prob", "fraud_intent_prob", "confidence", "reason_tags", "reason_text"]
        let missing = required.filter { dict[$0] == nil }
        if !missing.isEmpty {
            throw ParseError.missingFields(missing)
        }

        let ai = clampUnit(readDouble(dict["ai_style_prob"]))
        let fraud = clampUnit(readDouble(dict["fraud_intent_prob"]))
        let confidence = clampUnit(readDouble(dict["confidence"]))
        let reasonText = (dict["reason_text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

        let tagsRaw = dict["reason_tags"]
        let tags = normalizeTags(tagsRaw)

        return GemmaRiskOutput(
            aiStyleProb: ai,
            fraudIntentProb: fraud,
            confidence: confidence,
            reasonTags: tags,
            reasonText: reasonText
        )
    }

    private static func readDouble(_ value: Any?) -> Double {
        if let d = value as? Double { return d }
        if let n = value as? NSNumber { return n.doubleValue }
        if let s = value as? String, let parsed = Double(s) { return parsed }
        return 0
    }

    private static func clampUnit(_ value: Double) -> Double {
        if value.isNaN || value.isInfinite { return 0 }
        return min(1.0, max(0.0, value))
    }

    private static func normalizeTags(_ value: Any?) -> [String] {
        let arr: [Any]
        if let typed = value as? [Any] {
            arr = typed
        } else {
            arr = []
        }
        var seen = Set<String>()
        var out: [String] = []
        for item in arr {
            guard let s = item as? String else { continue }
            let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard !trimmed.isEmpty else { continue }
            if seen.insert(trimmed).inserted {
                out.append(trimmed)
            }
            if out.count >= 16 { break }
        }
        return out
    }
}

