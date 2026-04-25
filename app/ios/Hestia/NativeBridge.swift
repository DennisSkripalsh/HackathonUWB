import Foundation
import React

/// JS boundary for **CallKit + shared call session** (`CallManager`). WebRTC / SDP / ICE stay native or other modules until explicitly bridged here.
@objc(NativeBridge)
class NativeBridge: RCTEventEmitter, CallKitEventSink, PushKitEventSink {
    private static let eventSessionUpdated = "onCallSessionUpdated"
    private static let eventWebRtcLocalSignaling = "onWebRTCLocalSignaling"
    private static let eventVoipPushTokenUpdated = "onVoipPushTokenUpdated"
    private static let eventVoipPushInvite = "onVoipPushInvite"
    private static let eventCallEvidenceReady = "onCallEvidenceReady"

    override static func requiresMainQueueSetup() -> Bool {
        true
    }

    override func supportedEvents() -> [String]! {
        [
            Self.eventSessionUpdated,
            Self.eventWebRtcLocalSignaling,
            Self.eventVoipPushTokenUpdated,
            Self.eventVoipPushInvite,
            Self.eventCallEvidenceReady,
        ]
    }

    override init() {
        super.init()
        CallManager.shared.eventSink = self
        PushKitManager.shared.eventSink = self
        PushKitManager.shared.startIfNeeded()
    }

    func sendCallSessionUpdated(_ snapshot: CallSessionSnapshot) {
        // Bridge payload includes canonical session fields, including text-risk additions.
        let payload = snapshot.bridgeDictionary()
        sendEvent(withName: Self.eventSessionUpdated, body: payload)
        emitCallEvidenceIfNeeded(snapshot)
    }

    func sendWebRTCSignalingEnvelope(_ payload: [String: Any]) {
        sendEvent(withName: Self.eventWebRtcLocalSignaling, body: payload)
    }

    func sendVoipPushTokenUpdated(_ payload: [String: Any]) {
        sendEvent(withName: Self.eventVoipPushTokenUpdated, body: payload)
    }

    func sendVoipPushInvite(_ payload: [String: Any]) {
        sendEvent(withName: Self.eventVoipPushInvite, body: payload)
    }

    private func emitCallEvidenceIfNeeded(_ snapshot: CallSessionSnapshot) {
        let callId = snapshot.callId
        guard !callId.isEmpty else {
            return
        }
        let terminal = snapshot.state == .ended || snapshot.state == .failed
        guard terminal else {
            return
        }
        // Mark-first avoids duplicate emits when multiple terminal snapshots arrive
        // (e.g. ended + failed transitions or bridge listener churn).
        guard CallManager.shared.markEvidenceReadyEmitted(callId: callId) else {
            return
        }

        let endedAtMs = UInt64(max(0, snapshot.endedAt ?? Date().timeIntervalSince1970 * 1_000))
        let payload =
            CallManager.shared.consumeEvidencePayloadForCallEnd(callId: callId, endedAtMs: endedAtMs) ??
            [
                "schemaVersion": CallEvidenceStore.evidenceSchemaVersion,
                "callId": callId,
                "endedAtMs": endedAtMs,
                "segments": [],
                "textRiskEvents": [],
                "aiTextMaxProb": snapshot.textAiProb,
                "fraudMaxProb": snapshot.textFraudProb,
                "textModelId": "",
                "textModelLatencyMsP95Hint": 0,
                "finalTextPoints": snapshot.textRiskPoints,
            ] as [String: Any]
        sendEvent(withName: Self.eventCallEvidenceReady, body: payload)
    }

    // MARK: - JS API (thin wrappers around `CallManager`)

    @objc(reportIncomingCall:handle:peerId:resolve:reject:)
    func reportIncomingCall(
        _ callId: NSString?,
        handle: NSString,
        peerId: NSString,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        let id = callId as String?
        CallManager.shared.reportIncomingCall(
            callId: id,
            handle: handle as String,
            peerId: peerId as String
        )
        resolve(nil)
    }

    @objc(startOutgoingCall:handle:peerId:resolve:reject:)
    func startOutgoingCall(
        _ callId: NSString?,
        handle: NSString,
        peerId: NSString,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        let id = callId as String?
        CallManager.shared.startOutgoingCall(
            callId: id,
            handle: handle as String,
            peerId: peerId as String
        )
        resolve(nil)
    }

    @objc(answerCall:reject:)
    func answerCall(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        CallManager.shared.answerCall()
        resolve(nil)
    }

    @objc(declineCall:reject:)
    func declineCall(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        CallManager.shared.declineCall()
        resolve(nil)
    }

    @objc(endCall:reject:)
    func endCall(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        CallManager.shared.endCall()
        resolve(nil)
    }

    @objc(setMuted:resolve:reject:)
    func setMuted(
        _ muted: NSNumber,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        CallManager.shared.setMuted(muted.boolValue)
        resolve(nil)
    }

    @objc(setSpeakerOn:resolve:reject:)
    func setSpeakerOn(
        _ on: NSNumber,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        CallManager.shared.setSpeakerOn(on.boolValue)
        resolve(nil)
    }

    @objc(getCallSession:reject:)
    func getCallSession(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        // Keep JS parser contract in sync with `CallSessionBridgeKeys`.
        resolve(CallManager.shared.currentSessionSnapshot().bridgeDictionary())
    }

    @objc(forwardSignalingPayloadJson:resolve:reject:)
    func forwardSignalingPayloadJson(
        _ json: NSString?,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        guard
            let json = json as String?,
            let data = json.data(using: .utf8),
            let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            resolve(nil)
            return
        }
        CallManager.shared.handleForwardedSignalingPayload(obj)
        resolve(nil)
    }

    @objc(registerVoipPushes:reject:)
    func registerVoipPushes(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        PushKitManager.shared.startIfNeeded()
        resolve(PushKitManager.shared.currentVoipToken() ?? NSNull())
    }

    @objc(getVoipPushToken:reject:)
    func getVoipPushToken(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        resolve(PushKitManager.shared.currentVoipToken() ?? NSNull())
    }
}
