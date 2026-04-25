import Foundation

public struct GemmaPromptContext: Sendable {
    public let transcriptWindowText: String
}

public enum GemmaPromptBuilder {
    /// Builds a strict "JSON-only" prompt. The runtime must return a single JSON object with exact keys.
    public static func buildRiskPrompt(context: GemmaPromptContext) -> String {
        let text = context.transcriptWindowText.trimmingCharacters(in: .whitespacesAndNewlines)

        // Keep prompt deterministic and short to control latency.
        // Force JSON-only to avoid parsing ambiguity.
        return """
        You are a risk classifier for phone-call transcripts. Analyze the text and respond with ONLY strict JSON.

        Output MUST be exactly one JSON object with these keys:
        {
          "ai_style_prob": 0..1,
          "fraud_intent_prob": 0..1,
          "confidence": 0..1,
          "reason_tags": [string],
          "reason_text": string
        }

        Rules:
        - Return JSON ONLY. No markdown. No extra keys. No trailing commentary.
        - Probabilities must be numbers between 0 and 1.
        - confidence is your confidence in these probabilities.
        - reason_tags should be short snake_case tags (e.g. "credential_request", "payment_ask", "urgency").
        - reason_text is one concise sentence. Use cautious wording ("possible") and avoid absolute claims.

        Transcript text:
        \(text)
        """
    }
}

