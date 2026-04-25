import Foundation

public struct FraudRuleHit: Sendable {
    public let id: String
    public let severity: Int
    public let explanation: String
    public let matchedTerms: [String]
}

public final class FraudRuleEngine {
    private struct Rule {
        let id: String
        let severity: Int
        let explanation: String
        let phraseMatchers: [String]
        let regexMatchers: [NSRegularExpression]
        let minDistinctTerms: Int
        let requiresRequestContext: Bool
    }

    private let rules: [Rule]
    private let requestContextTerms = [
        "confirm",
        "verify",
        "provide",
        "send",
        "share",
        "give",
        "read",
        "tell me",
        "what is your",
        "need your",
        "must",
        "required"
    ]
    private let safetyAdvicePhrases = [
        "never share",
        "never provide",
        "never give",
        "do not share",
        "don't share",
        "do not provide",
        "don't provide",
        "we will never ask",
        "hang up if",
        "scam warning",
        "fraud alert"
    ]

    public init() {
        self.rules = [
            Rule(
                id: "credential_request",
                severity: 5,
                explanation: "Asks for sensitive authentication credentials.",
                phraseMatchers: ["otp", "passcode", "verification code", "one time code"],
                regexMatchers: [Self.regex(#"\b(password|passcode|otp|one.?time code|verification code)\b"#)],
                minDistinctTerms: 1,
                requiresRequestContext: true
            ),
            Rule(
                id: "payment_ask",
                severity: 5,
                explanation: "Pushes for unusual payment methods often used in scams.",
                phraseMatchers: ["gift card", "wire transfer", "bitcoin", "crypto"],
                regexMatchers: [Self.regex(#"\b(gift card|wire transfer|bitcoin|crypto|usdt|ethereum)\b"#)],
                minDistinctTerms: 1,
                requiresRequestContext: true
            ),
            Rule(
                id: "banking_request",
                severity: 4,
                explanation: "Requests direct bank account details.",
                phraseMatchers: ["bank account", "routing number", "account number"],
                regexMatchers: [Self.regex(#"\b(bank account|routing number|account number)\b"#)],
                minDistinctTerms: 1,
                requiresRequestContext: true
            ),
            Rule(
                id: "authority_impersonation",
                severity: 4,
                explanation: "References official agencies to pressure compliance.",
                phraseMatchers: ["irs", "social security", "customs", "law enforcement"],
                regexMatchers: [Self.regex(#"\b(irs|social security (administration)?|customs|law enforcement)\b"#)],
                minDistinctTerms: 1,
                requiresRequestContext: false
            ),
            Rule(
                id: "secrecy_pressure",
                severity: 3,
                explanation: "Attempts to isolate victim by demanding secrecy.",
                phraseMatchers: ["don't tell", "do not tell", "keep secret", "confidential"],
                regexMatchers: [Self.regex(#"\b(don't tell|do not tell|keep (it )?secret|confidential)\b"#)],
                minDistinctTerms: 1,
                requiresRequestContext: false
            ),
            Rule(
                id: "urgency",
                severity: 2,
                explanation: "Creates time pressure to reduce scrutiny.",
                phraseMatchers: [
                    "act now",
                    "right now",
                    "immediately",
                    "within 10 minutes",
                    "or your account will be closed",
                    "or you will be arrested"
                ],
                regexMatchers: [
                    Self.regex(#"\b(act now|right now|immediately|within \d+ (minutes?|hours?)|or your (account )?will be (closed|locked)|or you will be arrested)\b"#)
                ],
                minDistinctTerms: 2,
                requiresRequestContext: true
            ),
        ]
    }

    public func evaluate(text: String) -> [String] {
        evaluateDetailed(text: text).map(\.id)
    }

    public func evaluateDetailed(text: String) -> [FraudRuleHit] {
        guard !text.isEmpty else {
            return []
        }

        let lowered = Self.compactWhitespace(text.lowercased())
        let range = NSRange(lowered.startIndex..<lowered.endIndex, in: lowered)
        var hits: [FraudRuleHit] = []

        for rule in rules {
            var matchedTerms = Set<String>()

            for phrase in rule.phraseMatchers where lowered.contains(phrase) {
                for phraseRange in Self.allRanges(of: phrase, in: lowered) {
                    if shouldCountMatch(in: lowered, range: phraseRange, rule: rule) {
                        matchedTerms.insert(phrase)
                    }
                }
            }

            for regex in rule.regexMatchers {
                for match in regex.matches(in: lowered, options: [], range: range) {
                    guard let swiftRange = Range(match.range, in: lowered) else { continue }
                    if shouldCountMatch(in: lowered, range: swiftRange, rule: rule) {
                        matchedTerms.insert(String(lowered[swiftRange]))
                    }
                }
            }

            guard matchedTerms.count >= rule.minDistinctTerms else { continue }
            hits.append(
                FraudRuleHit(
                    id: rule.id,
                    severity: rule.severity,
                    explanation: rule.explanation,
                    matchedTerms: Array(matchedTerms).sorted()
                )
            )
        }

        return hits.sorted {
            if $0.severity != $1.severity {
                return $0.severity > $1.severity
            }
            return $0.id < $1.id
        }
    }

    private func shouldCountMatch(in lowered: String, range: Range<String.Index>, rule: Rule) -> Bool {
        let context = Self.contextWindow(in: lowered, around: range, radius: 64)
        let isSafetyAdvice = safetyAdvicePhrases.contains { context.contains($0) }
        let hasRequestContext = requestContextTerms.contains { context.contains($0) }
        let hasAntiScamIntent =
            context.contains("if someone asks") ||
            context.contains("watch out for") ||
            context.contains("warning")

        if (isSafetyAdvice || hasAntiScamIntent) && !hasRequestContext {
            return false
        }
        if rule.requiresRequestContext && !hasRequestContext {
            return false
        }
        return true
    }

    private static func compactWhitespace(_ text: String) -> String {
        text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func allRanges(of needle: String, in haystack: String) -> [Range<String.Index>] {
        guard !needle.isEmpty else { return [] }
        var ranges: [Range<String.Index>] = []
        var searchStart = haystack.startIndex
        while searchStart < haystack.endIndex,
              let found = haystack.range(of: needle, options: [], range: searchStart..<haystack.endIndex) {
            ranges.append(found)
            searchStart = found.upperBound
        }
        return ranges
    }

    private static func contextWindow(
        in text: String,
        around range: Range<String.Index>,
        radius: Int
    ) -> String {
        let start = text.index(range.lowerBound, offsetBy: -radius, limitedBy: text.startIndex) ?? text.startIndex
        let end = text.index(range.upperBound, offsetBy: radius, limitedBy: text.endIndex) ?? text.endIndex
        return String(text[start..<end])
    }

    private static func regex(_ pattern: String) -> NSRegularExpression {
        do {
            return try NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
        } catch {
            fatalError("Invalid fraud rule regex pattern: \(pattern)")
        }
    }
}
