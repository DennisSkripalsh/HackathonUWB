import CryptoKit
import Foundation

public struct TextRiskFusionInput: Sendable {
    public let text: String
    public let tokenCount: Int
    public let asrConfidence: Double
    public let aiTextProb: Double
    public let fraudProb: Double
    public let modelConfidence: Double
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
        let minTokens = 10
        let minAsrConfidence = 0.60
        let minModelConfidence = 0.40
        let mediumAsrConfidence = 0.75
        let repeatedSuspiciousWindowsRequired = 2
        let maxDeltaPerWindow = 6
        let minRiskEvidenceProbability = TextPipelineRuntimeConfig.minRiskEvidenceProbability
        let highRiskEvidenceProbability = TextPipelineRuntimeConfig.highRiskEvidenceProbability
        let corroborationModelFloor = 0.65
    }

    private let config = Config()
    private var seenWindowHashes = Set<String>()
    private var suspiciousWindowsSeen = 0
    private let strongRuleIds: Set<String> = [
        "credential_request",
        "payment_ask",
        "banking_request",
        "authority_impersonation",
        "secrecy_pressure"
    ]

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
            let normalizedAiProb = clampProbability(input.aiTextProb)
            let normalizedFraudProb = clampProbability(input.fraudProb)
            let normalizedRuleHits = normalizedRuleIds(input.ruleHits)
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
            if input.modelConfidence < config.minModelConfidence {
                gateFailures.append("model_confidence")
            }
            if isDuplicate {
                gateFailures.append("dedupe")
            }

            let suspicious = isSuspicious(
                aiTextProb: normalizedAiProb,
                fraudProb: normalizedFraudProb,
                ruleHits: normalizedRuleHits
            )
            if !suspicious {
                gateFailures.append("model_rule_corroboration")
            }
            if suspicious && gateFailures.isEmpty {
                suspiciousWindowsSeen += 1
            }

            let baseDelta = computeBaseDelta(
                aiTextProb: normalizedAiProb,
                fraudProb: normalizedFraudProb,
                ruleHits: normalizedRuleHits
            )
            let confidenceScaledDelta = scaledByConfidence(
                baseDelta: baseDelta,
                aiTextProb: normalizedAiProb,
                fraudProb: normalizedFraudProb,
                asrConfidence: input.asrConfidence
            )
            let awarded: Int
            if suspicious && gateFailures.isEmpty {
                if suspiciousWindowsSeen < config.repeatedSuspiciousWindowsRequired {
                    // Require repeated suspicious windows before allowing full contribution.
                    awarded = min(1, confidenceScaledDelta)
                } else {
                    awarded = confidenceScaledDelta
                }
            } else {
                awarded = 0
            }

            return TextRiskWindowResult(
                aiTextProb: normalizedAiProb,
                fraudProb: normalizedFraudProb,
                ruleHits: normalizedRuleHits,
                awardedTextDelta: awarded,
                tokenCount: input.tokenCount,
                asrConfidence: input.asrConfidence,
                isDuplicateWindow: isDuplicate,
                suspiciousWindowsSeen: suspiciousWindowsSeen,
                gateFailures: gateFailures
            )
        }
    }

    private func isSuspicious(
        aiTextProb: Double,
        fraudProb: Double,
        ruleHits: [String]
    ) -> Bool {
        let strongRuleEvidence = ruleHits.contains { strongRuleIds.contains($0) }
        let strongRuleCount = ruleHits.filter { strongRuleIds.contains($0) }.count
        let topModelProb = max(aiTextProb, fraudProb)
        let dualModelEvidence =
            aiTextProb >= config.corroborationModelFloor &&
            fraudProb >= config.corroborationModelFloor

        if topModelProb >= config.highRiskEvidenceProbability {
            return true
        }
        if topModelProb >= config.minRiskEvidenceProbability {
            return dualModelEvidence || strongRuleEvidence
        }
        if strongRuleCount >= 2 {
            return true
        }
        if strongRuleEvidence && fraudProb >= 0.60 {
            return true
        }
        return dualModelEvidence && strongRuleCount >= 1
    }

    private func computeBaseDelta(
        aiTextProb: Double,
        fraudProb: Double,
        ruleHits: [String]
    ) -> Int {
        let aiPoints: Int
        if aiTextProb >= 0.90 {
            aiPoints = 4
        } else if aiTextProb >= 0.78 {
            aiPoints = 3
        } else if aiTextProb >= 0.72 {
            aiPoints = 2
        } else {
            aiPoints = 0
        }

        let fraudPoints: Int
        if fraudProb >= 0.90 {
            fraudPoints = 4
        } else if fraudProb >= 0.75 {
            fraudPoints = 3
        } else if fraudProb >= 0.60 {
            fraudPoints = 2
        } else {
            fraudPoints = 0
        }

        let strongRuleCount = ruleHits.filter { strongRuleIds.contains($0) }.count
        let ruleBoost = min(2, strongRuleCount)
        let base = aiPoints + fraudPoints + ruleBoost

        // Rule-only or weak-model windows should contribute conservatively.
        let topModelProb = max(aiTextProb, fraudProb)
        if topModelProb < config.minRiskEvidenceProbability {
            return min(2, base)
        }
        return min(config.maxDeltaPerWindow, base)
    }

    private func scaledByConfidence(
        baseDelta: Int,
        aiTextProb: Double,
        fraudProb: Double,
        asrConfidence: Double
    ) -> Int {
        guard baseDelta > 0 else { return 0 }

        let topModelProb = max(aiTextProb, fraudProb)
        let asrMultiplier: Double
        if asrConfidence >= config.mediumAsrConfidence {
            asrMultiplier = 1.0
        } else {
            asrMultiplier = 0.50
        }

        let modelMultiplier: Double
        if topModelProb >= config.highRiskEvidenceProbability {
            modelMultiplier = 1.0
        } else {
            modelMultiplier = 0.65
        }

        return max(0, Int((Double(baseDelta) * asrMultiplier * modelMultiplier).rounded(.down)))
    }

    private func normalizedRuleIds(_ rawRuleHits: [String]) -> [String] {
        var seen = Set<String>()
        var normalized: [String] = []
        for raw in rawRuleHits {
            let id = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard !id.isEmpty else { continue }
            if !seen.contains(id) {
                seen.insert(id)
                normalized.append(id)
            }
        }
        return normalized
    }

    private func clampProbability(_ value: Double) -> Double {
        if value.isNaN || value.isInfinite {
            return 0
        }
        return min(0.999, max(0.0, value))
    }

    private func stableHash(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
