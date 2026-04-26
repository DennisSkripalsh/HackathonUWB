import Foundation
import PushKit

public protocol PushKitEventSink: AnyObject {
    func sendVoipPushTokenUpdated(_ payload: [String: Any])
    func sendVoipPushInvite(_ payload: [String: Any])
}

public final class PushKitManager: NSObject, PKPushRegistryDelegate {
    public static let shared = PushKitManager()

    public weak var eventSink: PushKitEventSink?

    private var registry: PKPushRegistry?
    private var hasStarted = false
    private var voipToken: String?

    private override init() {
        super.init()
    }

    public func startIfNeeded() {
        guard !hasStarted else {
            if let token = voipToken {
                NSLog("[PushKit] VoIP push token (cached): %@", token)
            }
            emitCurrentTokenIfKnown()
            return
        }
        hasStarted = true

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let registry = PKPushRegistry(queue: .main)
            registry.delegate = self
            registry.desiredPushTypes = [.voIP]
            self.registry = registry
            // Check if token was already available from a prior registration
            if let existing = registry.pushToken(for: .voIP) {
                let token = existing.map { String(format: "%02x", $0) }.joined()
                self.voipToken = token
                NSLog("[PushKit] VoIP push token (existing): %@", token)
                self.emitCurrentTokenIfKnown()
            }
        }
    }

    public func currentVoipToken() -> String? {
        voipToken
    }

    // MARK: - PKPushRegistryDelegate

    public func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }
        let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        voipToken = token
        NSLog("[PushKit] VoIP push token: %@", token)
        emitCurrentTokenIfKnown()
    }

    public func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        guard type == .voIP else { return }
        voipToken = nil
        eventSink?.sendVoipPushTokenUpdated([
            "token": NSNull(),
            "type": "voip",
        ])
    }

    public func pushRegistry(
        _ registry: PKPushRegistry,
        didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType,
        completion: @escaping () -> Void
    ) {
        handleIncomingPush(payload: payload, type: type)
        completion()
    }

    public func pushRegistry(
        _ registry: PKPushRegistry,
        didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType
    ) {
        handleIncomingPush(payload: payload, type: type)
    }

    // MARK: - Internals

    private struct VoipInviteEnvelope {
        let callId: String
        let callerId: String
        let receiverId: String
        let handle: String
        let createdAt: String

        func bridgeDictionary() -> [String: Any] {
            [
                "kind": "call.invite",
                "callId": callId,
                "callerId": callerId,
                "receiverId": receiverId,
                "createdAt": createdAt,
                "handle": handle,
                "source": "pushkit",
            ]
        }
    }

    private func handleIncomingPush(payload: PKPushPayload, type: PKPushType) {
        guard type == .voIP else { return }
        guard let invite = parseInvite(payload.dictionaryPayload) else { return }

        // Report to CallKit immediately so incoming UI appears even when backgrounded.
        CallManager.shared.reportIncomingCall(
            callId: invite.callId,
            handle: invite.handle,
            peerId: invite.callerId
        )
        eventSink?.sendVoipPushInvite(invite.bridgeDictionary())
    }

    private func parseInvite(_ raw: [AnyHashable: Any]) -> VoipInviteEnvelope? {
        var topLevel: [String: Any] = [:]
        for (key, value) in raw {
            if let stringKey = key as? String {
                topLevel[stringKey] = value
            }
        }
        let payload = (topLevel["voip"] as? [String: Any]) ?? topLevel

        guard let kind = payload["kind"] as? String, kind == "call.invite" else { return nil }
        guard let callId = payload["callId"] as? String, UUID(uuidString: callId) != nil else { return nil }
        guard let callerId = payload["callerId"] as? String, !callerId.isEmpty else { return nil }
        guard let receiverId = payload["receiverId"] as? String, !receiverId.isEmpty else { return nil }
        let createdAt = (payload["createdAt"] as? String) ?? Self.nowIso8601()
        let handle = (payload["handle"] as? String) ?? callerId

        return VoipInviteEnvelope(
            callId: callId,
            callerId: callerId,
            receiverId: receiverId,
            handle: handle,
            createdAt: createdAt
        )
    }

    private func emitCurrentTokenIfKnown() {
        guard eventSink != nil else { return }
        eventSink?.sendVoipPushTokenUpdated([
            "token": voipToken ?? NSNull(),
            "type": "voip",
        ])
    }

    private static func nowIso8601() -> String {
        ISO8601DateFormatter().string(from: Date())
    }
}
