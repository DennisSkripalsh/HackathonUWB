import CryptoKit
import Foundation

public final class CallEvidenceStore {
    public static let shared = CallEvidenceStore()

    private struct TranscriptSegmentEvidence: Sendable {
        let startMs: UInt64
        let endMs: UInt64
        let text: String
        let asrConfidence: Double
        let tokenCount: Int
    }

    private struct TextRiskEventEvidence: Sendable {
        let timestampMs: UInt64
        let aiTextProb: Double
        let fraudProb: Double
        let ruleHits: [String]
        let awardedPoints: Int
    }

    private struct CallEvidenceState: Sendable {
        let callId: String
        var segments: [TranscriptSegmentEvidence] = []
        var textRiskEvents: [TextRiskEventEvidence] = []
        var aiTextMaxProb: Double = 0
        var fraudMaxProb: Double = 0
        var finalTextPoints: Int = 0
        var segmentHashes = Set<String>()
        var eventHashes = Set<String>()
    }

    private let queue = DispatchQueue(label: "com.hackathon.call-evidence.store")
    private var calls: [String: CallEvidenceState] = [:]
    private let maxSegments = 8
    private let maxEvents = 12

    private init() {}

    public func beginCall(callId: String) {
        guard !callId.isEmpty else { return }
        queue.sync {
            calls[callId] = CallEvidenceState(callId: callId)
        }
    }

    public func recordAnalysisUpdate(
        callId: String,
        snippetText: String,
        snippetStartMs: UInt64?,
        snippetEndMs: UInt64?,
        asrConfidence: Double,
        tokenCount: Int,
        aiTextProb: Double,
        fraudProb: Double,
        textRiskPoints: Int,
        ruleHits: [String],
        awardedDelta: Int
    ) {
        guard !callId.isEmpty else { return }
        queue.sync {
            var state = calls[callId] ?? CallEvidenceState(callId: callId)
            state.aiTextMaxProb = max(state.aiTextMaxProb, aiTextProb)
            state.fraudMaxProb = max(state.fraudMaxProb, fraudProb)
            state.finalTextPoints = max(state.finalTextPoints, textRiskPoints)

            let normalizedSnippet = snippetText.trimmingCharacters(in: .whitespacesAndNewlines)
            if !normalizedSnippet.isEmpty,
               let startMs = snippetStartMs,
               let endMs = snippetEndMs {
                let snippetHash = stableHash("\(startMs)|\(endMs)|\(normalizedSnippet)")
                if !state.segmentHashes.contains(snippetHash) {
                    state.segmentHashes.insert(snippetHash)
                    state.segments.append(
                        TranscriptSegmentEvidence(
                            startMs: startMs,
                            endMs: endMs,
                            text: normalizedSnippet,
                            asrConfidence: asrConfidence,
                            tokenCount: tokenCount
                        )
                    )
                    if state.segments.count > maxSegments {
                        state.segments.removeFirst(state.segments.count - maxSegments)
                    }
                }
            }

            if let endMs = snippetEndMs {
                let normalizedHits = ruleHits.sorted()
                let eventHash = stableHash("\(endMs)|\(awardedDelta)|\(normalizedHits.joined(separator: ","))")
                if !state.eventHashes.contains(eventHash) {
                    state.eventHashes.insert(eventHash)
                    state.textRiskEvents.append(
                        TextRiskEventEvidence(
                            timestampMs: endMs,
                            aiTextProb: aiTextProb,
                            fraudProb: fraudProb,
                            ruleHits: normalizedHits,
                            awardedPoints: awardedDelta
                        )
                    )
                    if state.textRiskEvents.count > maxEvents {
                        state.textRiskEvents.removeFirst(state.textRiskEvents.count - maxEvents)
                    }
                }
            }

            calls[callId] = state
        }
    }

    public func consumeEvidencePayload(callId: String, endedAtMs: UInt64) -> [String: Any]? {
        guard !callId.isEmpty else { return nil }
        return queue.sync {
            guard let state = calls.removeValue(forKey: callId) else {
                return nil
            }

            let segments = state.segments.map { seg in
                [
                    "startMs": seg.startMs,
                    "endMs": seg.endMs,
                    "text": seg.text,
                    "asrConfidence": seg.asrConfidence,
                    "tokenCount": seg.tokenCount,
                ] as [String: Any]
            }

            let events = state.textRiskEvents.map { event in
                [
                    "timestampMs": event.timestampMs,
                    "aiTextProb": event.aiTextProb,
                    "fraudProb": event.fraudProb,
                    "ruleHits": event.ruleHits,
                    "awardedPoints": event.awardedPoints,
                ] as [String: Any]
            }

            return [
                "callId": state.callId,
                "endedAtMs": endedAtMs,
                "segments": segments,
                "textRiskEvents": events,
                "aiTextMaxProb": state.aiTextMaxProb,
                "fraudMaxProb": state.fraudMaxProb,
                "finalTextPoints": state.finalTextPoints,
            ]
        }
    }

    private func stableHash(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
