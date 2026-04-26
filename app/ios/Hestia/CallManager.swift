import AVFoundation
import CallKit
import Foundation

#if canImport(WebRTC)
import WebRTC
#endif

/// Receives canonical `CallSessionSnapshot` updates for forwarding to React Native (or tests).
public protocol CallKitEventSink: AnyObject {
    func sendCallSessionUpdated(_ snapshot: CallSessionSnapshot)
    /// Local WebRTC SDP / ICE to publish on `call:{callId}` via JS (`onWebRTCLocalSignaling`).
    func sendWebRTCSignalingEnvelope(_ payload: [String: Any])
}

public extension CallKitEventSink {
    func sendWebRTCSignalingEnvelope(_ payload: [String: Any]) {
        _ = payload
    }
}

/// **CallKit** = native call presentation + audio session callbacks. **WebRTC** = media shell lifecycle coordinated here (activate on answer/connected, teardown on end). SDP/ICE/signaling live outside this type per `CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md` (JS + `WebRTCManager`).
public final class CallManager: NSObject, CXProviderDelegate, WebRTCManagerDelegate, AudioAnalyzerDelegate {
    public static let shared = CallManager()

    public weak var eventSink: CallKitEventSink?

    private let provider: CXProvider
    private let callController = CXCallController()

    private var session = CallSessionSnapshot.idle
    private var activeCallUUID: UUID?

    /// Avoids double-building the peer connection for the same `callId` when both `didActivate` and answer fire.
    private var mediaShellBoundCallId: String?
    private var audioRouteObserver: NSObjectProtocol?
    private var isAudioSessionActive = false
    private var preferredSpeakerOn = false
    private var hasExplicitSpeakerPreference = false
    private var lastRouteLogSignature: String?
    /// Outgoing offerer flow is gated until remote publishes `call.accepted`.
    private var outgoingPeerAccepted = false
    /// Deferred cleanup prevents terminal snapshots from lingering between call cycles.
    private var terminalResetWorkItem: DispatchWorkItem?
    private let evidenceStore = CallEvidenceStore.shared
    private var emittedEvidenceCallIds = Set<String>()

    private override init() {
        let configuration = CXProviderConfiguration(localizedName: "VoIP")
        configuration.supportsVideo = false
        configuration.maximumCallsPerCallGroup = 1
        configuration.maximumCallGroups = 1
        configuration.supportedHandleTypes = [.generic, .phoneNumber]

        provider = CXProvider(configuration: configuration)
        super.init()
        provider.setDelegate(self, queue: .main)
        WebRTCManager.shared.delegate = self
        AudioAnalyzer.shared.delegate = self
        audioRouteObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] notification in
            self?.handleAudioRouteDidChange(notification)
        }
    }

    deinit {
        if let observer = audioRouteObserver {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    // MARK: - Public session readout

    public func currentSessionSnapshot() -> CallSessionSnapshot {
        session
    }

    /// Drives `CallSessionSnapshot.hasConnectedMedia` from the WebRTC pipeline / teardown path.
    public func updateHasConnectedMedia(_ connected: Bool) {
        var next = session
        next.hasConnectedMedia = connected
        apply(next)
    }

    public func updateSpeakerOn(_ on: Bool) {
        var next = session
        next.isSpeakerOn = on
        apply(next)
    }

    /// Native-authoritative analysis update path (used by analyzer/score engine integration).
    public func updateAnalysis(
        score: Int,
        threshold: Int,
        analysisState: AnalysisState,
        alertTriggered: Bool,
        lastTranscriptSnippet: String = "",
        textAiProb: Double = 0,
        textFraudProb: Double = 0,
        textRiskPoints: Int = 0,
        textModelConfidence: Double = 0,
        textModelId: String = "",
        textModelLatencyMs: UInt64 = 0,
        textReasonText: String = "",
        snippetStartMs: UInt64? = nil,
        snippetEndMs: UInt64? = nil,
        asrConfidence: Double = 0,
        tokenCount: Int = 0,
        ruleHits: [String] = [],
        awardedTextDelta: Int = 0
    ) {
        // Analyzer callbacks can arrive slightly after end/fail teardown.
        // Ignore late updates so terminal evidence does not get recreated post-emit.
        guard !session.callId.isEmpty else { return }
        guard session.state != .ended && session.state != .failed else { return }

        let previousAlertTriggered = session.alertTriggered
        var next = session
        next.analysisScore = max(0, score)
        next.analysisThreshold = max(1, threshold)
        next.analysisState = analysisState
        next.alertTriggered = alertTriggered
        next.lastTranscriptSnippet = lastTranscriptSnippet
        next.textAiProb = max(0, min(1, textAiProb))
        next.textFraudProb = max(0, min(1, textFraudProb))
        next.textRiskPoints = max(0, textRiskPoints)
        next.textRuleHits = ruleHits
        apply(next)
        evidenceStore.recordAnalysisUpdate(
            callId: next.callId,
            snippetText: lastTranscriptSnippet,
            snippetStartMs: snippetStartMs,
            snippetEndMs: snippetEndMs,
            asrConfidence: asrConfidence,
            tokenCount: tokenCount,
            aiTextProb: next.textAiProb,
            fraudProb: next.textFraudProb,
            modelConfidence: textModelConfidence,
            modelId: textModelId,
            modelLatencyMs: textModelLatencyMs,
            reasonText: textReasonText,
            textRiskPoints: next.textRiskPoints,
            ruleHits: ruleHits,
            awardedDelta: awardedTextDelta
        )
        if !previousAlertTriggered && alertTriggered && !next.callId.isEmpty {
            let peerLabel = next.peerId.isEmpty ? "unknown peer" : next.peerId
            NotificationManager.shared.notifyThresholdCrossedIfNeeded(
                callId: next.callId,
                peerLabel: peerLabel,
                score: next.analysisScore,
                threshold: next.analysisThreshold
            )
        }
    }

    // MARK: - Incoming / outgoing entry points

    /// Report a new incoming call to the system (native incoming UI).
    public func reportIncomingCall(callId: String?, handle: String, peerId: String) {
        // Prevent double-reporting: if we already have an active call with this callId, skip.
        if let callId, let existing = UUID(uuidString: callId),
           existing == activeCallUUID, session.state != .idle, session.state != .ended, session.state != .failed {
            NSLog("[CallManager] reportIncomingCall skipped: already active for %@", callId)
            return
        }
        cancelPendingTerminalReset()
        let uuid = uuidForNewCall(callId)
        activeCallUUID = uuid
        outgoingPeerAccepted = false
        preferredSpeakerOn = true
        hasExplicitSpeakerPreference = false
        NotificationManager.shared.beginCall(callId: uuid.uuidString)
        NotificationManager.shared.requestAuthorizationIfNeeded()

        var next = CallSessionSnapshot.idle
        next.callId = uuid.uuidString
        next.direction = .incoming
        next.peerId = peerId
        next.state = .incoming
        next.analysisScore = 0
        next.analysisThreshold = 24
        next.alertTriggered = false
        next.lastTranscriptSnippet = ""
        next.textAiProb = 0
        next.textFraudProb = 0
        next.textRiskPoints = 0
        next.textRuleHits = []
        apply(next)
        emittedEvidenceCallIds.remove(next.callId)
        evidenceStore.beginCall(callId: next.callId)

        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: handle)
        update.localizedCallerName = handle
        update.hasVideo = false

        provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.failSession(message: error.localizedDescription)
                } else {
                    self.applyState(.ringing)
                }
            }
        }
    }

    /// Start an outgoing call via CallKit (requests `CXStartCallAction`).
    public func startOutgoingCall(callId: String?, handle: String, peerId: String) {
        cancelPendingTerminalReset()
        let uuid = uuidForNewCall(callId)
        activeCallUUID = uuid
        outgoingPeerAccepted = false
        preferredSpeakerOn = true
        hasExplicitSpeakerPreference = false
        NotificationManager.shared.beginCall(callId: uuid.uuidString)
        NotificationManager.shared.requestAuthorizationIfNeeded()

        var next = CallSessionSnapshot.idle
        next.callId = uuid.uuidString
        next.direction = .outgoing
        next.peerId = peerId
        next.state = .connecting
        next.analysisScore = 0
        next.analysisThreshold = 24
        next.alertTriggered = false
        next.lastTranscriptSnippet = ""
        next.textAiProb = 0
        next.textFraudProb = 0
        next.textRiskPoints = 0
        next.textRuleHits = []
        apply(next)
        emittedEvidenceCallIds.remove(next.callId)
        evidenceStore.beginCall(callId: next.callId)

        let action = CXStartCallAction(call: uuid, handle: CXHandle(type: .generic, value: handle))
        action.isVideo = false
        requestTransaction(action)
    }

    /// Answer the current incoming call from app UI (mirrors answering in CallKit UI).
    public func answerCall() {
        guard let uuid = activeCallUUID else { return }
        requestTransaction(CXAnswerCallAction(call: uuid))
    }

    /// Decline an incoming call or end an active call from app UI.
    public func declineCall() {
        endCall()
    }

    public func endCall() {
        guard let uuid = activeCallUUID else { return }
        applyState(.ending)
        requestTransaction(CXEndCallAction(call: uuid))
    }

    /// Request mute change through CallKit so native/system state remains canonical.
    public func setMuted(_ muted: Bool) {
        guard let uuid = activeCallUUID else { return }
        if session.isMuted == muted {
            WebRTCManager.shared.setLocalMicrophoneMuted(muted)
            return
        }
        requestTransaction(CXSetMutedCallAction(call: uuid, muted: muted))
    }

    /// Updates audio route and emits session snapshots for JS.
    public func setSpeakerOn(_ on: Bool) {
        hasExplicitSpeakerPreference = true
        preferredSpeakerOn = on
        logRouteDebug("speaker intent updated to \(on ? "ON" : "OFF")", reason: nil)
        applyPreferredOutputRouteIfPossible()
        syncSpeakerStateFromAudioRoute()
    }

    /// Signaling payload forwarded from JS (`forwardSignalingPayloadJson`).
    public func handleForwardedSignalingPayload(_ payload: [String: Any]) {
        guard let kind = payload["kind"] as? String else {
            NSLog("[CallManager] forwarded payload missing 'kind'")
            return
        }
        guard let callId = payload["callId"] as? String, callId.lowercased() == session.callId.lowercased() else {
            let incoming = payload["callId"] as? String ?? "nil"
            NSLog("[CallManager] forwarded payload callId mismatch: %@ vs session %@", incoming, session.callId)
            return
        }
        NSLog("[CallManager] forwarded signaling: %@ mediaShell=%@ state=%@", kind, mediaShellBoundCallId ?? "nil", session.state.rawValue)
        if kind == "call.accepted" {
            guard session.direction == .outgoing else { return }
            outgoingPeerAccepted = true
            activateMediaShellFromCallKitIfReady()
            return
        }
        WebRTCManager.shared.forwardSignalingPayload(kind: kind, payload: payload)
    }

    // MARK: - CXProviderDelegate

    public func providerDidReset(_ provider: CXProvider) {
        cancelPendingTerminalReset()
        isAudioSessionActive = false
        preferredSpeakerOn = true
        hasExplicitSpeakerPreference = false
        tearDownMediaShellForCallEnd()
        NotificationManager.shared.resetForCallEnd()
        activeCallUUID = nil
        emittedEvidenceCallIds.removeAll(keepingCapacity: true)
        apply(CallSessionSnapshot.idle)
    }

    public func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        activeCallUUID = action.callUUID
        syncIdentity(from: action.callUUID)
        applyState(.connecting)
        action.fulfill(withDateStarted: Date())
        applyOutgoingConnectedIfNeeded()
        activateMediaShellFromCallKitIfReady()
    }

    public func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        action.fulfill()
        var next = session
        next.state = .connected
        next.startedAt = next.startedAt ?? Self.nowMillis()
        next.analysisState = .active
        apply(next)
        activateMediaShellFromCallKitIfReady()
    }

    public func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        action.fulfill()
        finalizeEndedCall()
    }

    public func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
        action.fulfill()
    }

    public func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        var next = session
        next.isMuted = action.isMuted
        apply(next)
        WebRTCManager.shared.setLocalMicrophoneMuted(action.isMuted)
        action.fulfill()
    }

    public func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
        failSession(message: "CallKit action timed out")
    }

    public func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        isAudioSessionActive = true

        // Configure category/mode WITHOUT touching activation — CallKit
        // already activated the session before calling us.
        configureRTCAudioSessionCategoryOnly()

        // === DIAGNOSTIC PASS #1: state at moment CallKit hands us session ===
        NSLog("[CallManager][AudioDiag] didActivate ENTER — session.sampleRate=%.0f preferredSampleRate=%.0f ioBufferDuration=%.4f outputs=[%@] preferredSpeakerOn=%@",
              audioSession.sampleRate,
              audioSession.preferredSampleRate,
              audioSession.ioBufferDuration,
              audioSession.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: ","),
              preferredSpeakerOn ? "true" : "false")

        // For a hackathon demo, ALWAYS default to loudspeaker — phones sit
        // on tables, people listen from across the room. The "default" of
        // routing to the receiver/earpiece (overrideOutputAudioPort(.none)
        // under .voiceChat) means audio plays into a 1cm hole at the top
        // of the phone and is inaudible unless held to the ear.
        if !hasExplicitSpeakerPreference {
            preferredSpeakerOn = true
        }

        // Apply the route override BEFORE starting the ADM AudioUnit, so
        // the AU initializes against the final route. Changing route
        // after AU start can leave the AU bound to the old port.
        applyPreferredOutputRouteIfPossible()

        #if canImport(WebRTC)
        // CRITICAL: forward the activated session to the WebRTC ADM so it
        // binds to the system audio session CallKit just handed us.
        // Without this, the ADM's AudioUnit fails to configure its stream
        // format (kAudioUnitProperty_StreamFormat → Code=-50 paramErr) and
        // no audio plays out the speaker even though PCM is decoded.
        let rtcSession = RTCAudioSession.sharedInstance()
        rtcSession.audioSessionDidActivate(audioSession)

        // === DIAGNOSTIC PASS #2: confirm route was set BEFORE ADM start ===
        NSLog("[CallManager][AudioDiag] post-route + post-didActivate — RTCAudioSession.isActive=%@ outputs=[%@]",
              rtcSession.isActive ? "true" : "false",
              audioSession.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: ","))
        #endif

        // Now start the ADM audio unit. With useManualAudio=true, this is
        // what actually flips the AU into the running state.
        WebRTCManager.shared.setAudioEnabled(true)

        #if canImport(WebRTC)
        // === DIAGNOSTIC PASS #3: confirm AU started cleanly ===
        NSLog("[CallManager][AudioDiag] post-setAudioEnabled — RTCAudioSession.isAudioEnabled=%@ system.outputVolume=%.2f isOtherAudioPlaying=%@",
              rtcSession.isAudioEnabled ? "true" : "false",
              audioSession.outputVolume,
              audioSession.isOtherAudioPlaying ? "true" : "false")
        #endif

        syncSpeakerStateFromAudioRoute()
        logRouteDebug("didActivate applied", reason: nil)
        activateMediaShellFromCallKitIfReady()
    }

    public func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        isAudioSessionActive = false

        // Disable audio first, then notify the ADM the session is going
        // away. Reverse order from didActivate.
        WebRTCManager.shared.setAudioEnabled(false)

        #if canImport(WebRTC)
        // Mirror of audioSessionDidActivate — release the ADM's binding
        // to the system session so the next call can rebuild cleanly.
        RTCAudioSession.sharedInstance().audioSessionDidDeactivate(audioSession)
        #endif

        updateSpeakerOn(false)
        logRouteDebug("didDeactivate", reason: nil)
    }

    // MARK: - WebRTCManagerDelegate

    public func webRTCManager(_ manager: WebRTCManager, didTransitionTo state: WebRTCPipelineState) {
        switch state {
        case .connected:
            updateHasConnectedMedia(true)
            applyPreferredOutputRouteIfPossible()
            syncSpeakerStateFromAudioRoute()
            if session.state == .reconnecting || session.state == .connecting {
                var next = session
                next.state = .connected
                next.startedAt = next.startedAt ?? Self.nowMillis()
                apply(next)
            }
        case .reconnecting:
            updateHasConnectedMedia(false)
            if session.state == .connected || session.state == .connecting {
                applyState(.reconnecting)
            }
        case .failed:
            updateHasConnectedMedia(false)
            if session.state == .connected || session.state == .connecting || session.state == .reconnecting {
                failSession(message: "WebRTC media connection failed")
            }
        case .closed:
            updateHasConnectedMedia(false)
            if session.state == .connected || session.state == .connecting || session.state == .reconnecting {
                failSession(message: "WebRTC media transport closed unexpectedly")
            }
        default:
            break
        }
    }

    public func webRTCManager(_ manager: WebRTCManager, didGenerateIceCandidate candidate: WebRTCIceCandidateInit) {
        guard !session.callId.isEmpty else { return }
        if candidate.candidate == nil || candidate.candidate?.isEmpty == true {
            return
        }
        var payload: [String: Any] = [
            "kind": "ice.candidate",
            "callId": session.callId,
            "candidate": candidate.candidate as Any,
            "sdpMid": candidate.sdpMid as Any,
            "sdpMLineIndex": candidate.sdpMLineIndex as Any,
        ]
        eventSink?.sendWebRTCSignalingEnvelope(payload)
    }

    public func webRTCManager(
        _ manager: WebRTCManager,
        didProduceLocalSessionDescription description: WebRTCSessionDescriptionInit
    ) {
        guard !session.callId.isEmpty else { return }
        let kind = description.type.lowercased() == "offer" ? "sdp.offer" : "sdp.answer"
        let payload: [String: Any] = [
            "kind": kind,
            "callId": session.callId,
            "type": description.type,
            "sdp": description.sdp,
        ]
        eventSink?.sendWebRTCSignalingEnvelope(payload)
    }

    public func audioAnalyzer(_ analyzer: AudioAnalyzer, didUpdate update: AnalysisUpdate) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard !self.session.callId.isEmpty else { return }
            self.updateAnalysis(
                score: update.score,
                threshold: update.threshold,
                analysisState: update.state,
                alertTriggered: update.alertTriggered,
                lastTranscriptSnippet: update.lastTranscriptSnippet,
                textAiProb: update.textAiProb,
                textFraudProb: update.textFraudProb,
                textRiskPoints: update.textRiskPoints,
                textModelConfidence: update.textModelConfidence,
                textModelId: update.textModelId,
                textModelLatencyMs: update.textModelLatencyMs,
                textReasonText: update.textReasonText,
                snippetStartMs: update.lastSnippetStartMs,
                snippetEndMs: update.lastSnippetEndMs,
                asrConfidence: update.lastAsrConfidence,
                tokenCount: update.lastTokenCount,
                ruleHits: update.lastRuleHits,
                awardedTextDelta: update.lastAwardedTextDelta
            )
        }
    }

    public func consumeEvidencePayloadForCallEnd(callId: String, endedAtMs: UInt64) -> [String: Any]? {
        evidenceStore.consumeEvidencePayload(callId: callId, endedAtMs: endedAtMs)
    }

    /// Guarantees one evidence emission per terminal call, independent of bridge lifecycle.
    public func markEvidenceReadyEmitted(callId: String) -> Bool {
        guard !callId.isEmpty else { return false }
        if emittedEvidenceCallIds.contains(callId) {
            return false
        }
        emittedEvidenceCallIds.insert(callId)
        return true
    }

    // MARK: - Internals

    private static let defaultIceServerUrls: [String] = ["stun:stun.l.google.com:19302"]

    /// Full ICE config with TURN credentials. Preferred over defaultIceServerUrls
    /// when non-empty. Edit this to add your Metered.ca / Twilio / Open Relay
    /// credentials so cross-network calls work behind symmetric NAT.
    ///
    /// To enable Metered.ca free tier:
    ///   1. Sign up at https://www.metered.ca/tools/openrelay/
    ///   2. Copy your TURN credentials from the dashboard
    ///   3. Replace the empty array below with entries like:
    ///        IceServerConfig(
    ///            urls: ["turn:openrelay.metered.ca:80"],
    ///            username: "YOUR_USERNAME",
    ///            credential: "YOUR_PASSWORD"
    ///        )
    private static let defaultIceServers: [IceServerConfig] = [
        IceServerConfig(urls: ["stun:stun.l.google.com:19302"]),
        // TURN servers go here — see comment above. Empty until credentials
        // are added; STUN-only fallback works on same-network calls.
    ]
    private static let routeLogsEnabled: Bool = {
        #if DEBUG
        ProcessInfo.processInfo.environment["CALL_ROUTE_DEBUG"] != "0"
        #else
        ProcessInfo.processInfo.environment["CALL_ROUTE_DEBUG"] == "1"
        #endif
    }()

    private func activateMediaShellFromCallKitIfReady() {
        NSLog("[CallManager] activateMediaShell check: state=%@ callId=%@ bound=%@", session.state.rawValue, session.callId, mediaShellBoundCallId ?? "nil")
        guard session.state == .connected else { return }
        let cid = session.callId
        guard !cid.isEmpty else { return }
        if mediaShellBoundCallId == cid { return }
        if session.direction == .outgoing && !outgoingPeerAccepted {
            return
        }

        // Use the credentialed config (TURN-capable) when populated; otherwise
        // fall back to the legacy STUN-only URL list for backward compat.
        if !Self.defaultIceServers.isEmpty {
            WebRTCManager.shared.configure(iceServers: Self.defaultIceServers)
        } else {
            WebRTCManager.shared.configure(iceServerUrls: Self.defaultIceServerUrls)
        }
        WebRTCManager.shared.bootstrapPeerFactoryIfNeeded()
        WebRTCManager.shared.setLocalMicrophoneMuted(session.isMuted)
        WebRTCManager.shared.prepareSignalingSide(isOfferer: session.direction == .outgoing)
        WebRTCManager.shared.createPeerConnectionAndLocalAudio()
        mediaShellBoundCallId = cid
    }

    /// Stops WebRTC and clears binding so a later call can rebuild the shell.
    private func tearDownMediaShellForCallEnd() {
        isAudioSessionActive = false
        WebRTCManager.shared.teardown()
        mediaShellBoundCallId = nil
        outgoingPeerAccepted = false
        updateHasConnectedMedia(false)
    }

    private func uuidForNewCall(_ callId: String?) -> UUID {
        if let callId, let existing = UUID(uuidString: callId) {
            return existing
        }
        return UUID()
    }

    private func syncIdentity(from uuid: UUID) {
        var next = session
        next.callId = uuid.uuidString
        apply(next)
    }

    private func applyOutgoingConnectedIfNeeded() {
        var next = session
        guard next.direction == .outgoing else { return }
        next.state = .connected
        next.startedAt = next.startedAt ?? Self.nowMillis()
        next.analysisState = .active
        apply(next)
    }

    private func applyState(_ state: CallState) {
        var next = session
        next.state = state
        apply(next)
    }

    private func apply(_ snapshot: CallSessionSnapshot) {
        session = snapshot
        eventSink?.sendCallSessionUpdated(session)
    }

    private func failSession(message: String) {
        tearDownMediaShellForCallEnd()
        NotificationManager.shared.resetForCallEnd()
        preferredSpeakerOn = true
        hasExplicitSpeakerPreference = false
        var next = session
        next.state = .failed
        next.isSpeakerOn = false
        next.analysisState = .idle
        next.analysisScore = 0
        next.analysisThreshold = 24
        next.alertTriggered = false
        next.lastTranscriptSnippet = ""
        next.textAiProb = 0
        next.textFraudProb = 0
        next.textRiskPoints = 0
        next.textRuleHits = []
        next.endedAt = Self.nowMillis()
        apply(next)
        activeCallUUID = nil
        scheduleTerminalReset(forCallId: next.callId)
        _ = message
    }

    private func finalizeEndedCall() {
        tearDownMediaShellForCallEnd()
        NotificationManager.shared.resetForCallEnd()
        preferredSpeakerOn = true
        hasExplicitSpeakerPreference = false
        var next = session
        next.state = .ended
        next.endedAt = Self.nowMillis()
        next.hasConnectedMedia = false
        next.isSpeakerOn = false
        next.analysisState = .idle
        next.analysisScore = 0
        next.analysisThreshold = 24
        next.alertTriggered = false
        next.lastTranscriptSnippet = ""
        next.textAiProb = 0
        next.textFraudProb = 0
        next.textRiskPoints = 0
        next.textRuleHits = []
        apply(next)
        activeCallUUID = nil
        scheduleTerminalReset(forCallId: next.callId)
    }

    private func scheduleTerminalReset(forCallId callId: String) {
        guard !callId.isEmpty else {
            NotificationManager.shared.resetForCallEnd()
            emittedEvidenceCallIds.removeAll(keepingCapacity: true)
            apply(CallSessionSnapshot.idle)
            return
        }
        cancelPendingTerminalReset()
        let workItem = DispatchWorkItem { [weak self] in
            guard let self else { return }
            guard (self.session.state == .ended || self.session.state == .failed) else { return }
            guard self.session.callId == callId else { return }
            NotificationManager.shared.resetForCallEnd()
            // Reset the once-only fence only after this terminal call has been
            // fully drained to idle; this avoids duplicate emits while ended/failed.
            self.emittedEvidenceCallIds.remove(callId)
            self.apply(CallSessionSnapshot.idle)
        }
        terminalResetWorkItem = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: workItem)
    }

    private func cancelPendingTerminalReset() {
        terminalResetWorkItem?.cancel()
        terminalResetWorkItem = nil
    }

    private func syncSpeakerStateFromAudioRoute() {
        let route = AVAudioSession.sharedInstance().currentRoute
        let outputs = route.outputs
        let isSpeaker = outputs.contains(where: { $0.portType == .builtInSpeaker })
        if session.isSpeakerOn == isSpeaker {
            return
        }
        var next = session
        next.isSpeakerOn = isSpeaker
        apply(next)
        logRouteDebug("snapshot isSpeakerOn -> \(isSpeaker)", reason: nil, route: route)
    }

    private func handleAudioRouteDidChange(_ notification: Notification) {
        let audioSession = AVAudioSession.sharedInstance()
        let reasonValue = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
        let reason = reasonValue.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
        logRouteDebug("route change observed", reason: reason, route: audioSession.currentRoute)

        switch reason {
        case .newDeviceAvailable:
            // External routes take priority; keep speaker preference for later fallback.
            applyPreferredOutputRouteIfPossible()
            syncSpeakerStateFromAudioRoute()
        case .oldDeviceUnavailable:
            applyPreferredOutputRouteIfPossible()
            syncSpeakerStateFromAudioRoute()
        case .categoryChange, .routeConfigurationChange, .noSuitableRouteForCategory:
            if isAudioSessionActive {
                // When WebRTC is linked, RTCAudioSession manages the audio session —
                // do NOT reconfigure AVAudioSession directly on route changes.
                #if !canImport(WebRTC)
                configureVoipAudioSession(audioSession)
                #endif
                applyPreferredOutputRouteIfPossible()
            }
            syncSpeakerStateFromAudioRoute()
        case .override, .unknown, nil:
            syncSpeakerStateFromAudioRoute()
        @unknown default:
            applyPreferredOutputRouteIfPossible()
            syncSpeakerStateFromAudioRoute()
        }
    }

    /// Configure category + mode only. Does NOT activate the session —
    /// CallKit owns activation via `provider(_:didActivate:)`. Calling
    /// `setActive(true)` here was the cause of the kAudioUnitProperty_StreamFormat
    /// (Code=-50) failure: WebRTC's ADM and CallKit were both trying to
    /// own the audio session at the same time.
    private func configureRTCAudioSessionCategoryOnly() {
        #if canImport(WebRTC)
        let rtcSession = RTCAudioSession.sharedInstance()
        rtcSession.lockForConfiguration()
        do {
            try rtcSession.setCategory(.playAndRecord,
                                       with: [.allowBluetooth, .allowBluetoothA2DP, .defaultToSpeaker])
            try rtcSession.setMode(.voiceChat)
            // INTENTIONALLY NO setActive(true) — CallKit already did, and
            // calling it here causes route conflicts.
            NSLog("[CallManager] RTCAudioSession category=playAndRecord mode=voiceChat (no manual activate)")
        } catch {
            NSLog("[CallManager] RTCAudioSession configure failed: %@", error.localizedDescription)
        }
        rtcSession.unlockForConfiguration()
        #endif
    }

    /// Legacy alias kept for any other call sites that still reference the
    /// old name. Routes to the new no-activate configurator.
    private func configureRTCAudioSessionForCallKit() {
        configureRTCAudioSessionCategoryOnly()
    }

    private func configureVoipAudioSession(_ audioSession: AVAudioSession) {
        do {
            try audioSession.setCategory(
                .playAndRecord,
                mode: .voiceChat,
                options: [.allowBluetooth, .allowBluetoothA2DP, .allowAirPlay]
            )
            try audioSession.setPreferredIOBufferDuration(0.01)
            try audioSession.setPreferredSampleRate(48_000)
            try audioSession.setActive(true, options: [])
            logRouteDebug("audio session configured", reason: nil, route: audioSession.currentRoute)
        } catch {
            logRouteDebug("audio session configure failed: \(error.localizedDescription)", reason: nil)
        }
    }

    private func applyPreferredOutputRouteIfPossible() {
        guard isAudioSessionActive else { return }
        let audioSession = AVAudioSession.sharedInstance()
        let route = audioSession.currentRoute
        let shouldUseSpeaker = hasExplicitSpeakerPreference ? preferredSpeakerOn : true
        if Self.routeHasExternalOutput(route) {
            do {
                try audioSession.overrideOutputAudioPort(.none)
            } catch {
                logRouteDebug("clear override for external route failed: \(error.localizedDescription)", reason: nil, route: route)
            }
            logRouteDebug("external output active; preserved speaker intent=\(preferredSpeakerOn)", reason: nil, route: route)
            return
        }
        let isSpeakerRoute = route.outputs.contains(where: { $0.portType == .builtInSpeaker })
        if shouldUseSpeaker && isSpeakerRoute {
            logRouteDebug("speaker already active; skipping override", reason: nil, route: route)
            return
        }
        if !shouldUseSpeaker && !isSpeakerRoute {
            logRouteDebug("receiver already active; skipping override", reason: nil, route: route)
            return
        }
        do {
            try audioSession.overrideOutputAudioPort(shouldUseSpeaker ? .speaker : .none)
            logRouteDebug("applied preferred speaker=\(shouldUseSpeaker)", reason: nil, route: audioSession.currentRoute)
        } catch {
            logRouteDebug("overrideOutputAudioPort failed: \(error.localizedDescription)", reason: nil, route: route)
        }
    }

    private static func routeHasExternalOutput(_ route: AVAudioSessionRouteDescription) -> Bool {
        route.outputs.contains(where: { (output: AVAudioSessionPortDescription) in
            switch output.portType {
            case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .headphones, .airPlay, .carAudio, .usbAudio, .lineOut, .displayPort:
                return true
            default:
                return false
            }
        })
    }

    private func logRouteDebug(
        _ message: String,
        reason: AVAudioSession.RouteChangeReason?,
        route: AVAudioSessionRouteDescription? = nil
    ) {
        guard Self.routeLogsEnabled else { return }
        let activeRoute = route ?? AVAudioSession.sharedInstance().currentRoute
        let reasonText = reason.map(Self.routeReasonText) ?? "none"
        let outputs = activeRoute.outputs.map { $0.portType.rawValue }.joined(separator: ",")
        let signature = "\(message)|reason=\(reasonText)|outputs=\(outputs)|pref=\(preferredSpeakerOn)|active=\(isAudioSessionActive)"
        if signature == lastRouteLogSignature {
            return
        }
        lastRouteLogSignature = signature
        print("[CallManager][Route] \(message) reason=\(reasonText) outputs=[\(outputs)] preferredSpeaker=\(preferredSpeakerOn) sessionSpeaker=\(session.isSpeakerOn)")
    }

    private static func routeReasonText(_ reason: AVAudioSession.RouteChangeReason) -> String {
        switch reason {
        case .unknown:
            return "unknown"
        case .newDeviceAvailable:
            return "newDeviceAvailable"
        case .oldDeviceUnavailable:
            return "oldDeviceUnavailable"
        case .categoryChange:
            return "categoryChange"
        case .override:
            return "override"
        case .wakeFromSleep:
            return "wakeFromSleep"
        case .noSuitableRouteForCategory:
            return "noSuitableRouteForCategory"
        case .routeConfigurationChange:
            return "routeConfigurationChange"
        @unknown default:
            return "unhandled"
        }
    }

    private func requestTransaction(_ action: CXAction) {
        let transaction = CXTransaction(action: action)
        callController.request(transaction) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.failSession(message: error.localizedDescription)
                }
            }
        }
    }

    private static func nowMillis() -> Double {
        Date().timeIntervalSince1970 * 1000
    }
}
