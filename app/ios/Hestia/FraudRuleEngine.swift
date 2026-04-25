import Foundation

public final class FraudRuleEngine {
    private struct Rule {
        let id: String
        let regex: NSRegularExpression
    }

    private let rules: [Rule]

    public init() {
        self.rules = [
            Rule(id: "urgency", regex: Self.regex(#"\b(urgent|immediately|right now|act now)\b"#)),
            Rule(id: "credential_request", regex: Self.regex(#"\b(password|passcode|otp|one.?time code|verification code)\b"#)),
            Rule(id: "payment_ask", regex: Self.regex(#"\b(gift card|wire transfer|bitcoin|crypto|payment)\b"#)),
            Rule(id: "banking_request", regex: Self.regex(#"\b(bank account|routing number|account number)\b"#)),
            Rule(id: "secrecy_pressure", regex: Self.regex(#"\b(don't tell|do not tell|keep (it )?secret|confidential)\b"#)),
            Rule(id: "authority_impersonation", regex: Self.regex(#"\b(irs|social security|customs|law enforcement)\b"#)),
        ]
    }

    public func evaluate(text: String) -> [String] {
        guard !text.isEmpty else {
            return []
        }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        var hits: [String] = []
        for rule in rules {
            if rule.regex.firstMatch(in: text, options: [], range: range) != nil {
                hits.append(rule.id)
            }
        }
        return hits.sorted()
    }

    private static func regex(_ pattern: String) -> NSRegularExpression {
        do {
            return try NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
        } catch {
            fatalError("Invalid fraud rule regex pattern: \(pattern)")
        }
    }
}
