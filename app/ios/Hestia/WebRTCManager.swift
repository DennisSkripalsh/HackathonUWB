import Foundation

#if canImport(WebRTC)
import WebRTC
#endif

// MARK: - Bridge-friendly signaling DTOs (no WebRTC types in public API)

public struct WebRTCSessionDescriptionInit: Sendable {
    public let type: String
    public let sdp: String

    public init(type: String, sdp: String) {
        self.type = type
        self.sdp = sdp
    }
}

public struct WebRTCIceCandidateInit: Sendable {
    public let candidate: String?
    public let sdpMid: String?
    public let sdpMLineIndex: Int32?

    public init(candidate: String?, sdpMid: String?, sdpMLineIndex: Int32?) {
        self.candidate = candidate
        self.sdpMid = sdpMid
        self.sdpMLineIndex = sdpMLineIndex
    }
}

public enum WebRTCPipelineState: String, Sendable {
    case idle
    case factoryReady
    case peerCreated
    case negotiating
    case reconnecting
    case connected
    case closing
    case closed
    case failed
}

/// Full ICE server config including optional TURN credentials.
/// STUN servers omit username/credential; TURN servers require both.
public struct IceServerConfig: Sendable {
    public let urls: [String]
    public let username: String?
    public let credential: String?

    public init(urls: [String], username: String? = nil, credential: String? = nil) {
        self.urls = urls
        self.username = username
        self.credential = credential
    }
}

// MARK: - Delegate (app / NativeBridge wires signaling publication here)

public protocol WebRTCManagerDelegate: AnyObject {
    func webRTCManager(_ manager: WebRTCManager, didTransitionTo state: WebRTCPipelineState)
    func webRTCManager(_ manager: WebRTCManager, didGenerateIceCandidate candidate: WebRTCIceCandidateInit)
    /// Local SDP after `setLocalDescription` (offer or answer) — publish via signaling (default: no-op).
    func webRTCManager(_ manager: WebRTCManager, didProduceLocalSessionDescription description: WebRTCSessionDescriptionInit)
    /// Remote audio is available for playback / future PCM tap (Phase 5).
    func webRTCManager(_ manager: WebRTCManager, didAttachRemoteAudio isAttached: Bool)
}

public extension WebRTCManagerDelegate {
    func webRTCManager(_ manager: WebRTCManager, didAttachRemoteAudio isAttached: Bool) {}
    func webRTCManager(
        _ manager: WebRTCManager,
        didProduceLocalSessionDescription description: WebRTCSessionDescriptionInit
    ) {}
}

// MARK: - WebRTCManager

/// `CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md` Phase 4/5: peer connection lifecycle, **separate** local-send vs remote-receive paths, teardown.
/// PCM hooks live in `WebRTCAudioPaths` + `AudioAnalyzer` placeholders only (no DSP). Not linked to CallKit directly — `CallManager` coordinates lifecycle.
/// When `WebRTC` is not linked, public APIs surface `webRtcModuleNotLinked` / idle transitions (no fake media).
public final class WebRTCManager: NSObject {

    public static let shared = WebRTCManager()

    /// Returned from SDP/ICE APIs when the WebRTC module is not linked (see `#else` branches in this file).
    public static let webRtcModuleNotLinked = NSError(
        domain: "WebRTCManager",
        code: -1,
        userInfo: [NSLocalizedDescriptionKey: "WebRTC is not linked. Add react-native-webrtc / WebRTC via CocoaPods and enable `import WebRTC`."]
    )

    public weak var delegate: WebRTCManagerDelegate?

    public private(set) var pipelineState: WebRTCPipelineState = .idle

    /// STUN/TURN URLs (e.g. `stun:stun.l.google.com:19302`). Populated by `configure(iceServerUrls:)`.
    public private(set) var configuredIceServerUrls: [String] = []

    /// Richer ICE config including TURN credentials. Populated by `configure(iceServers:)`.
    /// When non-empty, this REPLACES `configuredIceServerUrls` for peer-connection setup.
    public private(set) var configuredIceServers: [IceServerConfig] = []

    private var localMicrophoneMuted = false

#if canImport(WebRTC)
    private var rtcFactory: RTCPeerConnectionFactory?
    private var peerConnection: RTCPeerConnection?
    /// Mic → encoder → RTP (outbound only).
    private var localAudioSendPath: WebRTCLocalAudioSendPath?
    /// RTP → decode → PCM tap site → playout (inbound only).
    private var remoteAudioReceivePath: WebRTCRemoteAudioReceivePath?

    private enum NegotiationRole {
        case offerer
        case answerer
    }

    /// Set by `prepareSignalingSide` before `createPeerConnectionAndLocalAudio`.
    private var pendingOffererRole = false
    private var negotiationRole: NegotiationRole?
    /// Trickle ICE from signaling before `remoteDescription` is set.
    private var pendingRemoteIceUntilDescription: [WebRTCIceCandidateInit] = []
    /// SDP/ICE received while `peerConnection` was still nil (e.g. offer before callee answers).
    private var deferredRemoteSignaling: [(kind: String, payload: [String: Any])] = []
    private let reconnectGraceTimeout: TimeInterval = 15
    private var reconnectTimeoutWorkItem: DispatchWorkItem?
    private var localIceGeneratedCount = 0
    private var remoteIceQueuedCount = 0
    private var remoteIceAppliedCount = 0
    private var signalingEventCount = 0
#endif

    private override init() {
        super.init()
    }

    // MARK: - Configuration

    /// Store ICE servers for the next peer connection. Does not start networking until `bootstrapPeerFactoryIfNeeded`.
    public func configure(iceServerUrls: [String]) {
        configuredIceServerUrls = iceServerUrls
        NSLog(
            "[WebRTCManager] configure(iceServerUrls:) count=%d urls=%@",
            iceServerUrls.count,
            iceServerUrls.joined(separator: ",")
        )
    }

    /// Store full ICE server configs (including TURN username/credential).
    /// Use this for cross-network calls — STUN alone fails behind symmetric NAT.
    public func configure(iceServers: [IceServerConfig]) {
        configuredIceServers = iceServers
        let summary = iceServers.map { server in
            let auth = (server.username != nil && server.credential != nil) ? "auth" : "noauth"
            return "\(server.urls.joined(separator: "|"))[\(auth)]"
        }.joined(separator: ",")
        NSLog(
            "[WebRTCManager] configure(iceServers:) count=%d summary=%@",
            iceServers.count,
            summary
        )
    }

    /// Creates encoder/decoder factories and `RTCPeerConnectionFactory` when WebRTC is linked.
    public func bootstrapPeerFactoryIfNeeded() {
        #if canImport(WebRTC)
        bootstrapPeerFactoryIfNeededImpl()
        #else
        // TODO(WebRTC): Add `react-native-webrtc` (or `GoogleWebRTC` / CocoaPods) so `import WebRTC` succeeds, then enable the implementation block in this file.
        transition(to: .idle)
        #endif
    }

    /// Builds `RTCPeerConnection` and the local microphone audio track when WebRTC is linked.
    public func createPeerConnectionAndLocalAudio() {
        #if canImport(WebRTC)
        createPeerConnectionAndLocalAudioImpl()
        #else
        // TODO(WebRTC): After linking WebRTC, create `RTCPeerConnection` + `RTCAudioTrack` and attach the audio sender.
        #endif
    }

    /// Applies a remote SDP (`offer` or `answer`).
    public func setRemoteDescription(
        _ description: WebRTCSessionDescriptionInit,
        completion: @escaping (Error?) -> Void
    ) {
        #if canImport(WebRTC)
        setRemoteDescriptionImpl(description, completion: completion)
        #else
        // TODO(WebRTC): `peerConnection.setRemoteDescription(RTCSessionDescription(...), completionHandler:)`
        completion(Self.webRtcModuleNotLinked)
        #endif
    }

    /// Applies a local SDP after `createOffer` / `createAnswer`.
    public func setLocalDescription(
        _ description: WebRTCSessionDescriptionInit,
        completion: @escaping (Error?) -> Void
    ) {
        #if canImport(WebRTC)
        setLocalDescriptionImpl(description, completion: completion)
        #else
        // TODO(WebRTC): `peerConnection.setLocalDescription(...)`
        _ = description
        completion(Self.webRtcModuleNotLinked)
        #endif
    }

    public func createOffer(completion: @escaping (WebRTCSessionDescriptionInit?, Error?) -> Void) {
        #if canImport(WebRTC)
        createOfferImpl(completion: completion)
        #else
        // TODO(WebRTC): `peerConnection.offer(for:constraints, completionHandler:)`
        completion(nil, Self.webRtcModuleNotLinked)
        #endif
    }

    public func createAnswer(completion: @escaping (WebRTCSessionDescriptionInit?, Error?) -> Void) {
        #if canImport(WebRTC)
        createAnswerImpl(completion: completion)
        #else
        // TODO(WebRTC): `peerConnection.answer(for:constraints, completionHandler:)`
        completion(nil, Self.webRtcModuleNotLinked)
        #endif
    }

    /// Ingest a remote ICE candidate from signaling.
    public func addIceCandidate(_ candidate: WebRTCIceCandidateInit) {
        #if canImport(WebRTC)
        DispatchQueue.main.async {
            guard self.peerConnection != nil else {
                self.deferredRemoteSignaling.append((
                    "ice.candidate",
                    [
                        "kind": "ice.candidate",
                        "candidate": candidate.candidate as Any,
                        "sdpMid": candidate.sdpMid as Any,
                        "sdpMLineIndex": candidate.sdpMLineIndex as Any,
                    ]
                ))
                return
            }
            self.enqueueOrApplyRemoteIce(candidate)
        }
        #else
        // TODO(WebRTC): `peerConnection.add(RTCIceCandidate(...))`
        _ = candidate
        #endif
    }

    /// Stops tracks, closes the peer connection, and clears WebRTC references.
    public func teardown() {
        #if canImport(WebRTC)
        teardownImpl()
        #else
        transition(to: .closed)
        #endif
    }

    /// Next `createPeerConnectionAndLocalAudio` builds as **offerer** (outgoing) or **answerer** (incoming).
    public func prepareSignalingSide(isOfferer: Bool) {
        #if canImport(WebRTC)
        pendingOffererRole = isOfferer
        #else
        _ = isOfferer
        #endif
    }

    /// Canonical local-mic mute control used by CallKit callbacks and app actions.
    public func setLocalMicrophoneMuted(_ muted: Bool) {
        localMicrophoneMuted = muted
        #if canImport(WebRTC)
        DispatchQueue.main.async {
            self.localAudioSendPath?.audioTrack?.isEnabled = !muted
        }
        #endif
    }

    /// JS `SignalingMessage` JSON routed from `NativeBridge` — SDP offer/answer and trickle ICE.
    public func forwardSignalingPayload(kind: String, payload: [String: Any]) {
        #if canImport(WebRTC)
        DispatchQueue.main.async {
            self.enqueueOrApplyRemoteSignaling(kind: kind, payload: payload)
        }
        #else
        _ = (kind, payload)
        #endif
    }
}

// MARK: - Internal state helpers (always compiled)

extension WebRTCManager {
    fileprivate func transition(to newState: WebRTCPipelineState) {
        if pipelineState == newState {
            return
        }
        pipelineState = newState
        delegate?.webRTCManager(self, didTransitionTo: newState)
    }
}

#if canImport(WebRTC)
extension WebRTCManager: RTCPeerConnectionDelegate {

    fileprivate func bootstrapPeerFactoryIfNeededImpl() {
        if rtcFactory != nil {
            NSLog("[WebRTCManager] bootstrapPeerFactoryIfNeededImpl reuse existing factory")
            transition(to: .factoryReady)
            return
        }
        RTCInitializeSSL()
        // Let WebRTC own its audio device module playout path.
        // Manual mode was causing "decode works but inaudible playout" on device.
        let rtcAudioSession = RTCAudioSession.sharedInstance()
        rtcAudioSession.useManualAudio = false
        rtcAudioSession.isAudioEnabled = true
        NSLog(
            "[WebRTCManager] bootstrapPeerFactoryIfNeededImpl init SSL + factory (manualAudio=%@ audioEnabled=%@)",
            rtcAudioSession.useManualAudio ? "true" : "false",
            rtcAudioSession.isAudioEnabled ? "true" : "false"
        )
        rtcFactory = RTCPeerConnectionFactory()
        transition(to: .factoryReady)
    }

    /// Called by CallManager when CallKit activates/deactivates the audio session.
    public func setAudioEnabled(_ enabled: Bool) {
        let rtcAudioSession = RTCAudioSession.sharedInstance()
        rtcAudioSession.isAudioEnabled = enabled
        NSLog("[WebRTCManager] RTCAudioSession.isAudioEnabled = %@", enabled ? "true" : "false")
    }

    fileprivate func createPeerConnectionAndLocalAudioImpl() {
        bootstrapPeerFactoryIfNeededImpl()
        guard let factory = rtcFactory else {
            NSLog("[WebRTCManager] createPeerConnectionAndLocalAudioImpl FAILED: factory missing")
            transition(to: .failed)
            return
        }

        NSLog(
            "[WebRTCManager] createPeerConnectionAndLocalAudioImpl begin role=%@ configuredIceServers=%d configuredIceUrls=%d",
            pendingOffererRole ? "offerer" : "answerer",
            configuredIceServers.count,
            configuredIceServerUrls.count
        )
        closePeerConnectionAndTracks()

        let config = RTCConfiguration()

        // Prefer the richer credentialed config when set (covers TURN); fall
        // back to plain URL list (covers STUN-only legacy callers).
        if !configuredIceServers.isEmpty {
            config.iceServers = configuredIceServers.map { server in
                if let user = server.username, let cred = server.credential {
                    return RTCIceServer(
                        urlStrings: server.urls,
                        username: user,
                        credential: cred
                    )
                }
                return RTCIceServer(urlStrings: server.urls)
            }
        } else {
            config.iceServers = configuredIceServerUrls.map {
                RTCIceServer(urlStrings: [$0])
            }
        }
        if config.iceServers.isEmpty {
            config.iceServers = [RTCIceServer(urlStrings: ["stun:stun.l.google.com:19302"])]
        }
        config.sdpSemantics = .unifiedPlan
        let iceSummary = config.iceServers.map { server in
            server.urlStrings.joined(separator: "|")
        }.joined(separator: ",")
        NSLog(
            "[WebRTCManager] peer config prepared iceServers=%d summary=%@ sdpSemantics=%@",
            config.iceServers.count,
            iceSummary,
            String(describing: config.sdpSemantics.rawValue)
        )

        let constraints = RTCMediaConstraints(
            mandatoryConstraints: nil,
            optionalConstraints: ["DtlsSrtpKeyAgreement": kRTCMediaConstraintsValueTrue]
        )

        guard let pc = factory.peerConnection(with: config, constraints: constraints, delegate: self) else {
            NSLog("[WebRTCManager] createPeerConnectionAndLocalAudioImpl FAILED: peerConnection alloc returned nil")
            transition(to: .failed)
            return
        }
        peerConnection = pc
        localIceGeneratedCount = 0
        remoteIceQueuedCount = 0
        remoteIceAppliedCount = 0
        signalingEventCount = 0

        let sendPath = WebRTCLocalAudioSendPath()
        sendPath.build(factory: factory, trackId: "local_audio_0")
        sendPath.attach(to: pc, streamId: "local_stream")
        sendPath.audioTrack?.isEnabled = !localMicrophoneMuted
        localAudioSendPath = sendPath
        NSLog(
            "[WebRTCManager] local send path attached streamId=local_stream micMuted=%@",
            localMicrophoneMuted ? "true" : "false"
        )

        remoteAudioReceivePath = WebRTCRemoteAudioReceivePath()
        NSLog("[WebRTCManager] remote receive path instantiated")

        negotiationRole = pendingOffererRole ? .offerer : .answerer
        cancelReconnectTimeout()
        transition(to: .peerCreated)
        NSLog("[WebRTCManager] transition -> peerCreated role=%@", negotiationRole == .offerer ? "offerer" : "answerer")

        processDeferredSignalingChain { [weak self] in
            guard let self, let pc = self.peerConnection else { return }
            if self.negotiationRole == .offerer, pc.localDescription == nil {
                self.runCreateOfferAndSetLocal()
            }
        }
    }

    fileprivate func createOfferImpl(completion: @escaping (WebRTCSessionDescriptionInit?, Error?) -> Void) {
        guard let pc = peerConnection else {
            completion(nil, WebRTCManagerImplError.peerConnectionMissing)
            return
        }
        transition(to: .negotiating)
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        pc.offer(for: constraints) { sessionDescription, error in
            if let error {
                completion(nil, error)
                return
            }
            guard let sessionDescription else {
                completion(nil, WebRTCManagerImplError.sessionDescriptionMissing)
                return
            }
            completion(
                WebRTCSessionDescriptionInit(
                    type: Self.sdpTypeString(for: sessionDescription.type),
                    sdp: sessionDescription.sdp
                ),
                nil
            )
        }
    }

    fileprivate func createAnswerImpl(completion: @escaping (WebRTCSessionDescriptionInit?, Error?) -> Void) {
        guard let pc = peerConnection else {
            completion(nil, WebRTCManagerImplError.peerConnectionMissing)
            return
        }
        transition(to: .negotiating)
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        pc.answer(for: constraints) { sessionDescription, error in
            if let error {
                completion(nil, error)
                return
            }
            guard let sessionDescription else {
                completion(nil, WebRTCManagerImplError.sessionDescriptionMissing)
                return
            }
            completion(
                WebRTCSessionDescriptionInit(
                    type: Self.sdpTypeString(for: sessionDescription.type),
                    sdp: sessionDescription.sdp
                ),
                nil
            )
        }
    }

    fileprivate func setLocalDescriptionImpl(
        _ description: WebRTCSessionDescriptionInit,
        completion: @escaping (Error?) -> Void
    ) {
        guard let pc = peerConnection else {
            completion(WebRTCManagerImplError.peerConnectionMissing)
            return
        }
        guard let type = Self.rtcSdpType(from: description.type) else {
            completion(WebRTCManagerImplError.invalidSdpType(description.type))
            return
        }
        NSLog(
            "[WebRTCManager] setLocalDescription start type=%@ sdpLen=%lu",
            description.type,
            UInt(description.sdp.utf8.count)
        )
        let sdp = RTCSessionDescription(type: type, sdp: description.sdp)
        pc.setLocalDescription(sdp) { err in
            if let err {
                NSLog("[WebRTCManager] setLocalDescription completion ERROR: %@", err.localizedDescription)
            } else {
                NSLog("[WebRTCManager] setLocalDescription completion OK type=%@", description.type)
            }
            completion(err)
        }
    }

    fileprivate func setRemoteDescriptionImpl(
        _ description: WebRTCSessionDescriptionInit,
        completion: @escaping (Error?) -> Void
    ) {
        guard let pc = peerConnection else {
            completion(WebRTCManagerImplError.peerConnectionMissing)
            return
        }
        guard let type = Self.rtcSdpType(from: description.type) else {
            completion(WebRTCManagerImplError.invalidSdpType(description.type))
            return
        }
        NSLog(
            "[WebRTCManager] setRemoteDescription start type=%@ sdpLen=%lu pendingRemoteIce=%d",
            description.type,
            UInt(description.sdp.utf8.count),
            pendingRemoteIceUntilDescription.count
        )
        let sdp = RTCSessionDescription(type: type, sdp: description.sdp)
        pc.setRemoteDescription(sdp) { err in
            if err == nil {
                NSLog("[WebRTCManager] setRemoteDescription completion OK type=%@ -> draining pending ICE count=%d", description.type, self.pendingRemoteIceUntilDescription.count)
                self.drainPendingRemoteIce()
            } else {
                NSLog("[WebRTCManager] setRemoteDescription completion ERROR: %@", err?.localizedDescription ?? "unknown")
            }
            completion(err)
        }
    }

    fileprivate func applyIceCandidateNow(_ candidate: WebRTCIceCandidateInit) {
        guard let pc = peerConnection else { return }
        let ice = RTCIceCandidate(
            sdp: candidate.candidate ?? "",
            sdpMLineIndex: candidate.sdpMLineIndex ?? 0,
            sdpMid: candidate.sdpMid
        )
        pc.add(ice)
        remoteIceAppliedCount += 1
        if remoteIceAppliedCount <= 10 || remoteIceAppliedCount % 50 == 0 {
            NSLog(
                "[WebRTCManager] applied remote ICE #%d mid=%@ mLine=%d candLen=%d",
                remoteIceAppliedCount,
                candidate.sdpMid ?? "nil",
                candidate.sdpMLineIndex ?? -1,
                candidate.candidate?.count ?? 0
            )
        }
    }

    fileprivate func enqueueOrApplyRemoteIce(_ candidate: WebRTCIceCandidateInit) {
        guard let pc = peerConnection else { return }
        if pc.remoteDescription == nil {
            pendingRemoteIceUntilDescription.append(candidate)
            remoteIceQueuedCount += 1
            if remoteIceQueuedCount <= 10 || remoteIceQueuedCount % 50 == 0 {
                NSLog(
                    "[WebRTCManager] queued remote ICE #%d (remoteDescription not set yet) queueDepth=%d",
                    remoteIceQueuedCount,
                    pendingRemoteIceUntilDescription.count
                )
            }
            return
        }
        applyIceCandidateNow(candidate)
    }

    fileprivate func drainPendingRemoteIce() {
        let batch = pendingRemoteIceUntilDescription
        pendingRemoteIceUntilDescription.removeAll()
        if !batch.isEmpty {
            NSLog("[WebRTCManager] draining pending remote ICE batch count=%d", batch.count)
        }
        for c in batch {
            applyIceCandidateNow(c)
        }
    }

    fileprivate func enqueueOrApplyRemoteSignaling(kind: String, payload: [String: Any]) {
        guard ["sdp.offer", "sdp.answer", "ice.candidate"].contains(kind) else { return }
        signalingEventCount += 1
        if signalingEventCount <= 20 || signalingEventCount % 50 == 0 {
            NSLog(
                "[WebRTCManager] inbound signaling #%d kind=%@ deferredDepth=%d hasPC=%@",
                signalingEventCount,
                kind,
                deferredRemoteSignaling.count,
                peerConnection == nil ? "false" : "true"
            )
        }
        guard peerConnection != nil else {
            deferredRemoteSignaling.append((kind, payload))
            NSLog(
                "[WebRTCManager] signaling deferred kind=%@ newDeferredDepth=%d",
                kind,
                deferredRemoteSignaling.count
            )
            return
        }
        applyRemoteSignalingEntry(kind: kind, payload: payload) {}
    }

    /// Serializes deferred SDP/ICE so an answer is created only after `setRemoteDescription(offer)` finishes.
    fileprivate func processDeferredSignalingChain(completion: (() -> Void)? = nil) {
        guard !deferredRemoteSignaling.isEmpty else {
            completion?()
            return
        }
        let entry = deferredRemoteSignaling.removeFirst()
        NSLog(
            "[WebRTCManager] processing deferred signaling kind=%@ remaining=%d",
            entry.kind,
            deferredRemoteSignaling.count
        )
        applyRemoteSignalingEntry(kind: entry.kind, payload: entry.payload) { [weak self] in
            self?.processDeferredSignalingChain(completion: completion)
        }
    }

    fileprivate func applyRemoteSignalingEntry(
        kind: String,
        payload: [String: Any],
        done: @escaping () -> Void
    ) {
        guard peerConnection != nil else {
            done()
            return
        }
        switch kind {
        case "ice.candidate":
            guard let parsed = Self.parseIceCandidate(from: payload) else {
                NSLog("[WebRTCManager] ice.candidate payload parse failed keys=%@", payload.keys.sorted().joined(separator: ","))
                done()
                return
            }
            enqueueOrApplyRemoteIce(parsed)
            done()
        case "sdp.offer":
            NSLog("[WebRTCManager] sdp.offer received, role=%@, pc=%@", String(describing: negotiationRole), peerConnection == nil ? "nil" : "exists")
            guard negotiationRole == .answerer else {
                NSLog("[WebRTCManager] sdp.offer ignored: not answerer")
                done()
                return
            }
            guard let sdpText = payload["sdp"] as? String, let typeStr = payload["type"] as? String else {
                NSLog("[WebRTCManager] sdp.offer missing sdp/type fields")
                done()
                return
            }
            let remote = WebRTCSessionDescriptionInit(type: typeStr, sdp: sdpText)
            setRemoteDescriptionImpl(remote) { [weak self] err in
                guard let self, err == nil else {
                    NSLog("[WebRTCManager] setRemoteDescription failed: %@", err?.localizedDescription ?? "unknown")
                    done()
                    return
                }
                NSLog("[WebRTCManager] setRemoteDescription OK, creating answer...")
                self.createAnswerImpl { answer, ansErr in
                    guard let answer, ansErr == nil else {
                        NSLog("[WebRTCManager] createAnswer failed: %@", ansErr?.localizedDescription ?? "unknown")
                        done()
                        return
                    }
                    NSLog("[WebRTCManager] answer created, setting local description...")
                    self.setLocalDescriptionImpl(answer) { locErr in
                        if locErr == nil {
                            NSLog("[WebRTCManager] local description set, emitting answer")
                            self.delegate?.webRTCManager(self, didProduceLocalSessionDescription: answer)
                        } else {
                            NSLog("[WebRTCManager] setLocalDescription failed: %@", locErr?.localizedDescription ?? "unknown")
                        }
                        done()
                    }
                }
            }
        case "sdp.answer":
            guard negotiationRole == .offerer else {
                done()
                return
            }
            guard let sdpText = payload["sdp"] as? String, let typeStr = payload["type"] as? String else {
                done()
                return
            }
            let remote = WebRTCSessionDescriptionInit(type: typeStr, sdp: sdpText)
            setRemoteDescriptionImpl(remote) { _ in
                done()
            }
        default:
            done()
        }
    }

    fileprivate func runCreateOfferAndSetLocal() {
        NSLog("[WebRTCManager] creating local offer (offerer role)")
        createOfferImpl { [weak self] offer, err in
            guard let self, let offer, err == nil else { return }
            self.setLocalDescriptionImpl(offer) { err2 in
                guard err2 == nil else { return }
                NSLog("[WebRTCManager] local offer set; emitting to signaling")
                self.delegate?.webRTCManager(self, didProduceLocalSessionDescription: offer)
            }
        }
    }

    private static func parseIceCandidate(from payload: [String: Any]) -> WebRTCIceCandidateInit? {
        guard let cand = payload["candidate"] as? String, !cand.isEmpty else { return nil }
        let mid = payload["sdpMid"] as? String
        let idx = int32FromBridge(payload["sdpMLineIndex"]) ?? 0
        return WebRTCIceCandidateInit(candidate: cand, sdpMid: mid, sdpMLineIndex: idx)
    }

    private static func int32FromBridge(_ value: Any?) -> Int32? {
        switch value {
        case let v as Int32:
            return v
        case let v as Int:
            return Int32(exactly: v)
        case let n as NSNumber:
            return n.int32Value
        default:
            return nil
        }
    }

    /// Drops media senders without destroying the peer connection factory.
    fileprivate func closePeerConnectionAndTracks() {
        cancelReconnectTimeout()
        NSLog(
            "[WebRTCManager] closePeerConnectionAndTracks role=%@ pendingRemoteIce=%d deferredSignaling=%d",
            String(describing: negotiationRole),
            pendingRemoteIceUntilDescription.count,
            deferredRemoteSignaling.count
        )
        negotiationRole = nil
        pendingRemoteIceUntilDescription.removeAll()
        remoteAudioReceivePath?.teardown()
        remoteAudioReceivePath = nil
        localAudioSendPath?.teardown()
        localAudioSendPath = nil
        peerConnection?.close()
        peerConnection = nil
        AudioAnalyzer.shared.resetForCallEnd()
    }

    fileprivate func teardownImpl() {
        if pipelineState == .closed && peerConnection == nil && rtcFactory == nil {
            return
        }
        NSLog(
            "[WebRTCManager] teardownImpl start pipelineState=%@ hasPC=%@ hasFactory=%@",
            pipelineState.rawValue,
            peerConnection == nil ? "false" : "true",
            rtcFactory == nil ? "false" : "true"
        )
        cancelReconnectTimeout()
        transition(to: .closing)
        deferredRemoteSignaling.removeAll()
        closePeerConnectionAndTracks()
        rtcFactory = nil
        // TODO(WebRTC): Call `RTCShutdownSSL()` only on definitive app shutdown if your WebRTC pod requires paired init/shutdown.
        transition(to: .closed)
    }

    private func mappedPipelineState(from iceState: RTCIceConnectionState) -> WebRTCPipelineState? {
        switch iceState {
        case .checking, .disconnected:
            return .reconnecting
        case .connected, .completed:
            return .connected
        case .failed:
            return .failed
        case .closed:
            return .closed
        default:
            return nil
        }
    }

    private func scheduleReconnectTimeoutIfNeeded() {
        guard reconnectTimeoutWorkItem == nil else { return }
        let timeout = DispatchWorkItem { [weak self] in
            guard let self else { return }
            guard let pc = self.peerConnection else { return }
            switch pc.iceConnectionState {
            case .checking, .disconnected:
                self.transition(to: .failed)
            default:
                break
            }
            self.reconnectTimeoutWorkItem = nil
        }
        reconnectTimeoutWorkItem = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + reconnectGraceTimeout, execute: timeout)
    }

    private func cancelReconnectTimeout() {
        reconnectTimeoutWorkItem?.cancel()
        reconnectTimeoutWorkItem = nil
    }

    private static func sdpTypeString(for type: RTCSdpType) -> String {
        switch type {
        case .offer: return "offer"
        case .prAnswer: return "pranswer"
        case .answer: return "answer"
        @unknown default: return "unknown"
        }
    }

    private static func rtcSdpType(from string: String) -> RTCSdpType? {
        switch string.lowercased() {
        case "offer": return .offer
        case "pranswer": return .prAnswer
        case "answer": return .answer
        default: return nil
        }
    }

    // MARK: RTCPeerConnectionDelegate

    public func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {
        NSLog("[WebRTCManager] signalingState changed -> %@", String(describing: stateChanged))
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {
        NSLog(
            "[WebRTCManager] didAdd stream id=%@ audioTracks=%d videoTracks=%d",
            stream.streamId,
            stream.audioTracks.count,
            stream.videoTracks.count
        )
        if stream.audioTracks.first != nil {
            remoteAudioReceivePath?.attachFirstRemoteAudio(from: stream)
            delegate?.webRTCManager(self, didAttachRemoteAudio: true)
        }
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {
        NSLog(
            "[WebRTCManager] didRemove stream id=%@ audioTracks=%d videoTracks=%d",
            stream.streamId,
            stream.audioTracks.count,
            stream.videoTracks.count
        )
        if stream.audioTracks.first != nil {
            remoteAudioReceivePath?.teardown()
            delegate?.webRTCManager(self, didAttachRemoteAudio: false)
        }
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        guard peerConnection === self.peerConnection else {
            return
        }
        NSLog(
            "[WebRTCManager] iceConnectionState changed -> %@ (pendingRemoteIce=%d deferred=%d)",
            String(describing: newState),
            pendingRemoteIceUntilDescription.count,
            deferredRemoteSignaling.count
        )
        guard let mappedState = mappedPipelineState(from: newState) else {
            return
        }
        switch mappedState {
        case .reconnecting:
            scheduleReconnectTimeoutIfNeeded()
        case .connected:
            cancelReconnectTimeout()
        case .failed, .closed:
            cancelReconnectTimeout()
        default:
            break
        }
        transition(to: mappedState)
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {
        NSLog("[WebRTCManager] iceGatheringState changed -> %@", String(describing: newState))
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
        let initValue = WebRTCIceCandidateInit(
            candidate: candidate.sdp,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex
        )
        localIceGeneratedCount += 1
        if localIceGeneratedCount <= 10 || localIceGeneratedCount % 50 == 0 {
            NSLog(
                "[WebRTCManager] generated local ICE #%d mid=%@ mLine=%d candLen=%d",
                localIceGeneratedCount,
                candidate.sdpMid ?? "nil",
                candidate.sdpMLineIndex,
                candidate.sdp.count
            )
        }
        delegate?.webRTCManager(self, didGenerateIceCandidate: initValue)
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {
        NSLog("[WebRTCManager] didRemove remote candidates count=%d", candidates.count)
    }

    public func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {
        NSLog(
            "[WebRTCManager] didOpen dataChannel label=%@ id=%@",
            dataChannel.label,
            String(describing: dataChannel.channelId)
        )
    }

    public func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {
        NSLog("[WebRTCManager] peerConnectionShouldNegotiate fired")
    }
}

private enum WebRTCManagerImplError: LocalizedError {
    case peerConnectionMissing
    case sessionDescriptionMissing
    case invalidSdpType(String)

    var errorDescription: String? {
        switch self {
        case .peerConnectionMissing:
            return "RTCPeerConnection is nil. Call createPeerConnectionAndLocalAudio first."
        case .sessionDescriptionMissing:
            return "SDP was nil from WebRTC completion handler."
        case .invalidSdpType(let t):
            return "Invalid SDP type: \(t)"
        }
    }
}

#endif
