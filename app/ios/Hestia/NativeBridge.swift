import Foundation
import React

/// JS boundary for **CallKit + shared call session** (`CallManager`). WebRTC / SDP / ICE stay native or other modules until explicitly bridged here.
@objc(NativeBridge)
class NativeBridge: RCTEventEmitter, CallKitEventSink, PushKitEventSink {
    private static let eventSessionUpdated = "onCallSessionUpdated"
    private static let eventWebRtcLocalSignaling = "onWebRTCLocalSignaling"
    private static let eventVoipPushTokenUpdated = "onVoipPushTokenUpdated"
    private static let eventVoipPushInvite = "onVoipPushInvite"

    override static func requiresMainQueueSetup() -> Bool {
        true
    }

    override func supportedEvents() -> [String]! {
        [
            Self.eventSessionUpdated,
            Self.eventWebRtcLocalSignaling,
            Self.eventVoipPushTokenUpdated,
            Self.eventVoipPushInvite,
        ]
    }

    override init() {
        super.init()
        CallManager.shared.eventSink = self
        PushKitManager.shared.eventSink = self
        PushKitManager.shared.startIfNeeded()
    }

    func sendCallSessionUpdated(_ snapshot: CallSessionSnapshot) {
        sendEvent(withName: Self.eventSessionUpdated, body: snapshot.bridgeDictionary())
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
