import CryptoKit
import Foundation

public final class CallEvidenceStore {
    public static let shared = CallEvidenceStore()
    public static let evidenceSchemaVersion = 2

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
        let reasonText: String
        let modelConfidence: Double
        let modelId: String
        let modelLatencyMs: UInt64
        let awardedPoints: Int
    }

    private struct CallEvidenceState: Sendable {
        let callId: String
        var segments: [TranscriptSegmentEvidence] = []
        var textRiskEvents: [TextRiskEventEvidence] = []
        var aiTextMaxProb: Double = 0
        var fraudMaxProb: Double = 0
        var modelId: String = ""
        var modelLatencyMsP95Hint: UInt64 = 0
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
        modelConfidence: Double,
        modelId: String,
        modelLatencyMs: UInt64,
        reasonText: String,
        textRiskPoints: Int,
        ruleHits: [String],
        awardedDelta: Int
    ) {
        guard !callId.isEmpty else { return }
        queue.sync {
            var state = calls[callId] ?? CallEvidenceState(callId: callId)
            let clampedAiProb = max(0, min(1, aiTextProb))
            let clampedFraudProb = max(0, min(1, fraudProb))
            let clampedModelConfidence = max(0, min(1, modelConfidence))
            let normalizedAsrConfidence = max(0, min(1, asrConfidence))
            let normalizedTokenCount = max(0, tokenCount)
            let normalizedAwardedDelta = max(0, awardedDelta)
            let normalizedReasonText = reasonText.trimmingCharacters(in: .whitespacesAndNewlines)
            let normalizedModelId = modelId.trimmingCharacters(in: .whitespacesAndNewlines)

            state.aiTextMaxProb = max(state.aiTextMaxProb, clampedAiProb)
            state.fraudMaxProb = max(state.fraudMaxProb, clampedFraudProb)
            state.finalTextPoints = max(state.finalTextPoints, textRiskPoints)
            if !normalizedModelId.isEmpty {
                state.modelId = normalizedModelId
            }
            state.modelLatencyMsP95Hint = max(state.modelLatencyMsP95Hint, modelLatencyMs)

            let normalizedSnippet = snippetText.trimmingCharacters(in: .whitespacesAndNewlines)
            if !normalizedSnippet.isEmpty,
               let startMs = snippetStartMs,
               let endMs = snippetEndMs {
                let normalizedStartMs = startMs
                let normalizedEndMs = max(endMs, startMs)
                let snippetHash = stableHash("\(startMs)|\(endMs)|\(normalizedSnippet)")
                if !state.segmentHashes.contains(snippetHash) {
                    state.segmentHashes.insert(snippetHash)
                    state.segments.append(
                        TranscriptSegmentEvidence(
                            startMs: normalizedStartMs,
                            endMs: normalizedEndMs,
                            text: normalizedSnippet,
                            asrConfidence: normalizedAsrConfidence,
                            tokenCount: normalizedTokenCount
                        )
                    )
                    if state.segments.count > maxSegments {
                        state.segments.removeFirst(state.segments.count - maxSegments)
                    }
                }
            }

            if let endMs = snippetEndMs {
                let normalizedHits = Array(Set(ruleHits)).sorted()
                let eventHash = stableHash("\(endMs)|\(normalizedAwardedDelta)|\(normalizedHits.joined(separator: ","))|\(normalizedModelId)")
                if !state.eventHashes.contains(eventHash) {
                    state.eventHashes.insert(eventHash)
                    state.textRiskEvents.append(
                        TextRiskEventEvidence(
                            timestampMs: endMs,
                            aiTextProb: clampedAiProb,
                            fraudProb: clampedFraudProb,
                            ruleHits: normalizedHits,
                            reasonText: normalizedReasonText,
                            modelConfidence: clampedModelConfidence,
                            modelId: normalizedModelId,
                            modelLatencyMs: modelLatencyMs,
                            awardedPoints: normalizedAwardedDelta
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
                    "reasonText": event.reasonText,
                    "confidence": event.modelConfidence,
                    "modelId": event.modelId,
                    "modelLatencyMs": event.modelLatencyMs,
                    "awardedPoints": event.awardedPoints,
                ] as [String: Any]
            }

            return [
                "schemaVersion": Self.evidenceSchemaVersion,
                "callId": state.callId,
                "endedAtMs": endedAtMs,
                "segments": segments,
                "textRiskEvents": events,
                "aiTextMaxProb": state.aiTextMaxProb,
                "fraudMaxProb": state.fraudMaxProb,
                "textModelId": state.modelId,
                "textModelLatencyMsP95Hint": state.modelLatencyMsP95Hint,
                "finalTextPoints": state.finalTextPoints,
            ]
        }
    }

    private func stableHash(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
