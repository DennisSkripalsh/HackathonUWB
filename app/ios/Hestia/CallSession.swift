import Foundation

// MARK: - Bridge contract (Phase 1)
// String raw values MUST stay in sync with src/types/callSession.ts

public enum CallDirection: String, Codable, CaseIterable, Sendable {
    case incoming
    case outgoing
}

public enum CallState: String, Codable, CaseIterable, Sendable {
    case idle
    case incoming
    case ringing
    case connecting
    case connected
    case reconnecting
    case ending
    case ended
    case failed
}

/// Analyzer subsystem lifecycle; orthogonal to `CallState` until analysis is wired.
public enum AnalysisState: String, Codable, CaseIterable, Sendable {
    case idle
    case active
}

/// Keys for React Native `NSDictionary` / `ReadableMap` payloads.
public enum CallSessionBridgeKeys {
    public static let callId = "callId"
    public static let direction = "direction"
    public static let peerId = "peerId"
    public static let state = "state"
    public static let hasConnectedMedia = "hasConnectedMedia"
    public static let isMuted = "isMuted"
    public static let isSpeakerOn = "isSpeakerOn"
    public static let startedAt = "startedAt"
    public static let endedAt = "endedAt"
    public static let analysisState = "analysisState"
    public static let analysisScore = "analysisScore"
    public static let analysisThreshold = "analysisThreshold"
    public static let alertTriggered = "alertTriggered"
    public static let lastTranscriptSnippet = "lastTranscriptSnippet"
    public static let textAiProb = "textAiProb"
    public static let textFraudProb = "textFraudProb"
    public static let textRiskPoints = "textRiskPoints"
    public static let textRuleHits = "textRuleHits"
}

/// Canonical session snapshot shared with JS. Timestamps are Unix epoch milliseconds.
public struct CallSessionSnapshot: Codable, Equatable, Sendable {
    public var callId: String
    public var direction: CallDirection
    public var peerId: String
    public var state: CallState
    public var hasConnectedMedia: Bool
    public var isMuted: Bool
    public var isSpeakerOn: Bool
    public var startedAt: Double?
    public var endedAt: Double?
    public var analysisState: AnalysisState
    public var analysisScore: Int
    public var analysisThreshold: Int
    public var alertTriggered: Bool
    public var lastTranscriptSnippet: String
    public var textAiProb: Double
    public var textFraudProb: Double
    public var textRiskPoints: Int
    public var textRuleHits: [String]

    public init(
        callId: String = "",
        direction: CallDirection = .incoming,
        peerId: String = "",
        state: CallState = .idle,
        hasConnectedMedia: Bool = false,
        isMuted: Bool = false,
        isSpeakerOn: Bool = false,
        startedAt: Double? = nil,
        endedAt: Double? = nil,
        analysisState: AnalysisState = .idle,
        analysisScore: Int = 0,
        analysisThreshold: Int = 24,
        alertTriggered: Bool = false,
        lastTranscriptSnippet: String = "",
        textAiProb: Double = 0,
        textFraudProb: Double = 0,
        textRiskPoints: Int = 0,
        textRuleHits: [String] = []
    ) {
        self.callId = callId
        self.direction = direction
        self.peerId = peerId
        self.state = state
        self.hasConnectedMedia = hasConnectedMedia
        self.isMuted = isMuted
        self.isSpeakerOn = isSpeakerOn
        self.startedAt = startedAt
        self.endedAt = endedAt
        self.analysisState = analysisState
        self.analysisScore = analysisScore
        self.analysisThreshold = analysisThreshold
        self.alertTriggered = alertTriggered
        self.lastTranscriptSnippet = lastTranscriptSnippet
        self.textAiProb = textAiProb
        self.textFraudProb = textFraudProb
        self.textRiskPoints = textRiskPoints
        self.textRuleHits = textRuleHits
    }

    public static var idle: CallSessionSnapshot { CallSessionSnapshot() }
}

// MARK: - Bridge encoding / decoding

extension CallSessionSnapshot {
    /// NSDictionary-friendly payload for RN (`RCTBridge`).
    public func bridgeDictionary() -> [String: Any] {
        var dict: [String: Any] = [
            CallSessionBridgeKeys.callId: callId,
            CallSessionBridgeKeys.direction: direction.rawValue,
            CallSessionBridgeKeys.peerId: peerId,
            CallSessionBridgeKeys.state: state.rawValue,
            CallSessionBridgeKeys.hasConnectedMedia: hasConnectedMedia,
            CallSessionBridgeKeys.isMuted: isMuted,
            CallSessionBridgeKeys.isSpeakerOn: isSpeakerOn,
            CallSessionBridgeKeys.analysisState: analysisState.rawValue,
            CallSessionBridgeKeys.analysisScore: analysisScore,
            CallSessionBridgeKeys.analysisThreshold: analysisThreshold,
            CallSessionBridgeKeys.alertTriggered: alertTriggered,
            CallSessionBridgeKeys.lastTranscriptSnippet: lastTranscriptSnippet,
            CallSessionBridgeKeys.textAiProb: textAiProb,
            CallSessionBridgeKeys.textFraudProb: textFraudProb,
            CallSessionBridgeKeys.textRiskPoints: textRiskPoints,
            CallSessionBridgeKeys.textRuleHits: textRuleHits,
        ]
        dict[CallSessionBridgeKeys.startedAt] = startedAt.map { $0 } ?? NSNull()
        dict[CallSessionBridgeKeys.endedAt] = endedAt.map { $0 } ?? NSNull()
        return dict
    }

    /// Parse JS/native bridge dictionary; invalid strings fall back to safe defaults.
    public init(bridgeDictionary raw: [String: Any]) {
        callId = raw[CallSessionBridgeKeys.callId] as? String ?? ""
        peerId = raw[CallSessionBridgeKeys.peerId] as? String ?? ""

        if let dir = raw[CallSessionBridgeKeys.direction] as? String,
           let parsed = CallDirection(rawValue: dir) {
            direction = parsed
        } else {
            direction = .incoming
        }

        if let st = raw[CallSessionBridgeKeys.state] as? String,
           let parsed = CallState(rawValue: st) {
            state = parsed
        } else {
            state = .idle
        }

        if let a = raw[CallSessionBridgeKeys.analysisState] as? String,
           let parsed = AnalysisState(rawValue: a) {
            analysisState = parsed
        } else {
            analysisState = .idle
        }

        hasConnectedMedia = raw[CallSessionBridgeKeys.hasConnectedMedia] as? Bool ?? false
        isMuted = raw[CallSessionBridgeKeys.isMuted] as? Bool ?? false
        isSpeakerOn = raw[CallSessionBridgeKeys.isSpeakerOn] as? Bool ?? false
        analysisScore = Self.intValue(from: raw[CallSessionBridgeKeys.analysisScore])
        analysisThreshold = Self.intValue(from: raw[CallSessionBridgeKeys.analysisThreshold], fallback: 24)
        alertTriggered = raw[CallSessionBridgeKeys.alertTriggered] as? Bool ?? false
        lastTranscriptSnippet = raw[CallSessionBridgeKeys.lastTranscriptSnippet] as? String ?? ""
        textAiProb = Self.doubleValue(from: raw[CallSessionBridgeKeys.textAiProb], fallback: 0)
        textFraudProb = Self.doubleValue(from: raw[CallSessionBridgeKeys.textFraudProb], fallback: 0)
        textRiskPoints = Self.intValue(from: raw[CallSessionBridgeKeys.textRiskPoints], fallback: 0)
        textRuleHits = Self.stringArrayValue(from: raw[CallSessionBridgeKeys.textRuleHits])

        startedAt = Self.optionalMillis(from: raw[CallSessionBridgeKeys.startedAt])
        endedAt = Self.optionalMillis(from: raw[CallSessionBridgeKeys.endedAt])
    }

    private static func optionalMillis(from value: Any?) -> Double? {
        guard let value, !(value is NSNull) else { return nil }
        if let d = value as? Double { return d }
        if let n = value as? NSNumber { return n.doubleValue }
        return nil
    }

    private static func intValue(from value: Any?, fallback: Int = 0) -> Int {
        if let i = value as? Int { return i }
        if let n = value as? NSNumber { return n.intValue }
        return fallback
    }

    private static func doubleValue(from value: Any?, fallback: Double = 0) -> Double {
        if let d = value as? Double { return d }
        if let n = value as? NSNumber { return n.doubleValue }
        return fallback
    }

    private static func stringArrayValue(from value: Any?) -> [String] {
        guard let arr = value as? [Any] else { return [] }
        return arr.compactMap { $0 as? String }
    }
}
