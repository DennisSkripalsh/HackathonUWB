import Foundation
import UserNotifications

/// Local in-call alert notification coordinator.
///
/// Behavior:
/// - Requests notification authorization once (best-effort, non-blocking).
/// - Emits at most one alert notification per active call.
/// - Gate resets on call start/end/fail/idle reset.
public final class NotificationManager {
    public static let shared = NotificationManager()

    private let center = UNUserNotificationCenter.current()
    private let stateQueue = DispatchQueue(label: "com.hackathon.notificationmanager.state")
    private let categoryIdentifier = "ai-voice-alert"

    private var didRequestAuthorization = false
    private var authorizationGranted = false
    private var activeCallId: String?
    private var hasSentForActiveCall = false

    private init() {}

    /// Called on call begin; resets one-alert gate for the new call id.
    public func beginCall(callId: String) {
        guard !callId.isEmpty else { return }
        stateQueue.async {
            self.activeCallId = callId
            self.hasSentForActiveCall = false
        }
    }

    /// Called on call teardown/failure/idle reset.
    public func resetForCallEnd() {
        stateQueue.async {
            self.activeCallId = nil
            self.hasSentForActiveCall = false
        }
    }

    public func requestAuthorizationIfNeeded() {
        stateQueue.async {
            if self.didRequestAuthorization {
                return
            }
            self.didRequestAuthorization = true
            self.center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                self.stateQueue.async {
                    self.authorizationGranted = granted
                }
            }
        }
    }

    /// Emit local alert exactly once for the active call when threshold crossing is observed.
    public func notifyThresholdCrossedIfNeeded(
        callId: String,
        peerLabel: String,
        score: Int,
        threshold: Int
    ) {
        guard !callId.isEmpty else { return }
        stateQueue.async {
            self.requestAuthorizationIfNeeded()

            if self.activeCallId != callId {
                self.activeCallId = callId
                self.hasSentForActiveCall = false
            }
            guard self.activeCallId == callId else { return }
            guard !self.hasSentForActiveCall else { return }
            guard self.authorizationGranted else { return }

            self.hasSentForActiveCall = true
            let content = UNMutableNotificationContent()
            content.title = "AI voice risk detected"
            content.body = "Call \(callId) with \(peerLabel): score \(score) crossed threshold \(threshold)."
            content.sound = .default
            content.categoryIdentifier = self.categoryIdentifier

            let request = UNNotificationRequest(
                identifier: "ai-alert-\(callId)",
                content: content,
                trigger: nil
            )
            self.center.add(request) { error in
                if error != nil {
                    self.stateQueue.async {
                        // Allow retry only if scheduling failed.
                        self.hasSentForActiveCall = false
                    }
                }
            }
        }
    }
}
