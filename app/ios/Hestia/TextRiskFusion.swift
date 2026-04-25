import CryptoKit
import Foundation

public struct TextRiskFusionInput: Sendable {
    public let text: String
    public let tokenCount: Int
    public let asrConfidence: Double
    public let aiTextProb: Double
    public let fraudProb: Double
    public let ruleHits: [String]
}

public struct TextRiskWindowResult: Sendable {
    public let aiTextProb: Double
    public let fraudProb: Double
    public let ruleHits: [String]
    public let awardedTextDelta: Int
    public let tokenCount: Int
    public let asrConfidence: Double
    public let isDuplicateWindow: Bool
    public let suspiciousWindowsSeen: Int
    public let gateFailures: [String]
}

/// Combines model probabilities + deterministic rule hits with Phase 2 confidence gates.
public final class TextRiskFusion {
    private let queue = DispatchQueue(label: "com.hackathon.text-risk.fusion")

    private struct Config {
        let minTokens = 8
        let minAsrConfidence = 0.60
        let repeatedSuspiciousWindowsRequired = 2
        let maxDeltaPerWindow = 6
    }

    private let config = Config()
    private var seenWindowHashes = Set<String>()
    private var suspiciousWindowsSeen = 0

    public init() {}

    public func resetForCallEnd() {
        queue.sync {
            seenWindowHashes.removeAll(keepingCapacity: false)
            suspiciousWindowsSeen = 0
        }
    }

    public func evaluate(input: TextRiskFusionInput) -> TextRiskWindowResult {
        queue.sync {
            let normalizedText = input.text
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
            let textHash = stableHash(normalizedText)
            let isDuplicate = seenWindowHashes.contains(textHash)
            if !isDuplicate {
                seenWindowHashes.insert(textHash)
            }

            var gateFailures: [String] = []
            if input.tokenCount < config.minTokens {
                gateFailures.append("min_tokens")
            }
            if input.asrConfidence < config.minAsrConfidence {
                gateFailures.append("asr_confidence")
            }
            if isDuplicate {
                gateFailures.append("dedupe")
            }

            let suspicious = isSuspicious(input: input)
            if suspicious && gateFailures.isEmpty {
                suspiciousWindowsSeen += 1
            }

            let baseDelta = computeBaseDelta(input: input)
            let awarded: Int
            if suspicious && gateFailures.isEmpty {
                if suspiciousWindowsSeen < config.repeatedSuspiciousWindowsRequired {
                    // Require repeated suspicious windows before allowing full contribution.
                    awarded = min(1, baseDelta)
                } else {
                    awarded = baseDelta
                }
            } else {
                awarded = 0
            }

            return TextRiskWindowResult(
                aiTextProb: input.aiTextProb,
                fraudProb: input.fraudProb,
                ruleHits: input.ruleHits,
                awardedTextDelta: awarded,
                tokenCount: input.tokenCount,
                asrConfidence: input.asrConfidence,
                isDuplicateWindow: isDuplicate,
                suspiciousWindowsSeen: suspiciousWindowsSeen,
                gateFailures: gateFailures
            )
        }
    }

    private func isSuspicious(input: TextRiskFusionInput) -> Bool {
        input.aiTextProb >= 0.72 || input.fraudProb >= 0.60 || !input.ruleHits.isEmpty
    }

    private func computeBaseDelta(input: TextRiskFusionInput) -> Int {
        let aiPoints: Int
        if input.aiTextProb >= 0.90 {
            aiPoints = 4
        } else if input.aiTextProb >= 0.78 {
            aiPoints = 3
        } else if input.aiTextProb >= 0.72 {
            aiPoints = 2
        } else {
            aiPoints = 0
        }

        let fraudPoints: Int
        if input.fraudProb >= 0.90 {
            fraudPoints = 4
        } else if input.fraudProb >= 0.75 {
            fraudPoints = 3
        } else if input.fraudProb >= 0.60 {
            fraudPoints = 2
        } else {
            fraudPoints = 0
        }

        let ruleBoost = min(2, input.ruleHits.count)
        return min(config.maxDeltaPerWindow, aiPoints + fraudPoints + ruleBoost)
    }

    private func stableHash(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
