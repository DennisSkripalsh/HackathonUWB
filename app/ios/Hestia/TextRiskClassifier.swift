import Foundation

public struct TextRiskModelOutput: Sendable {
    public let aiTextProb: Double
    public let fraudProb: Double
}

/// Phase 2 local text-risk classifier scaffold.
/// Keeps API compatible with a future Core ML-backed implementation.
public final class TextRiskClassifier {
    private let queue = DispatchQueue(label: "com.hackathon.text-risk.classifier", qos: .utility)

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

    public init() {}

    public func classify(
        text: String,
        completion: @escaping @Sendable (TextRiskModelOutput) -> Void
    ) {
        queue.async {
            let lowered = text.lowercased()
            let words = lowered.split { $0.isWhitespace }
            let tokenCount = words.count
            let averageWordLength: Double = {
                guard tokenCount > 0 else { return 0 }
                let total = words.reduce(0) { $0 + $1.count }
                return Double(total) / Double(tokenCount)
            }()

            var aiScore = 0.08
            var fraudScore = 0.05

            for phrase in self.aiStylePhrases where lowered.contains(phrase) {
                aiScore += 0.16
            }

            for (keyword, weight) in self.fraudKeywords where lowered.contains(keyword) {
                fraudScore += weight
            }

            // Lightweight linguistic priors until Core ML models are dropped in.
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

            let aiProb = min(0.99, max(0.01, aiScore))
            let fraudProb = min(0.99, max(0.01, fraudScore))
            completion(TextRiskModelOutput(aiTextProb: aiProb, fraudProb: fraudProb))
        }
    }
}
