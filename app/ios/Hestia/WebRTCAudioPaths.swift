import AVFoundation
import Foundation

#if canImport(WebRTC)
import WebRTC

// NOTE: Renderer hooks vary slightly by WebRTC pod. If `RTCAudioTrack.addRenderer` / `RTCAudioRenderer`
// fails to compile, align with your framework headers (some builds use different sink/renderer names).

// MARK: - Local microphone → encode → peer (Phase 4 outbound)

/**
 * Owns the **local send** leg only: `RTCAudioSource` + `RTCAudioTrack` attached to the peer connection.
 * Mic capture is performed by WebRTC’s audio device module; this type does **not** implement analysis.
 */
final class WebRTCLocalAudioSendPath {

    private(set) var audioSource: RTCAudioSource?
    private(set) var audioTrack: RTCAudioTrack?

    func build(factory: RTCPeerConnectionFactory, trackId: String) {
        let audioConstraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        let source = factory.audioSource(with: audioConstraints)
        let track = factory.audioTrack(with: source, trackId: trackId)
        audioSource = source
        audioTrack = track

        // Local send path: A/D → WebRTC audio pipeline → encoder → RTP to peer (after signaling completes).
        // TODO(Phase5): Optional **local mic PCM** tap for debugging (plan “secondary strategy”) requires a supported
        // audio processor / custom ADM hook in your WebRTC build — not the system CallKit speaker tap.
    }

    func attach(to peerConnection: RTCPeerConnection, streamId: String) {
        guard let track = audioTrack else { return }
        peerConnection.add(track, streamIds: [streamId])
    }

    func teardown() {
        audioTrack?.isEnabled = false
        audioTrack = nil
        audioSource = nil
    }
}

// MARK: - Remote peer → decode → PCM tap → playout (Phase 4 inbound + Phase 5 tap)

/**
 * Owns the **remote receive** leg: first remote `RTCAudioTrack`, playout renderer, and the **PCM tap extension point**.
 * Order per plan: receive decoded frames → **tap for analysis** (here / renderer) → render for listening.
 */
final class WebRTCRemoteAudioReceivePath: NSObject {

    private var remoteAudioTrack: RTCAudioTrack?
    private var remoteAudioTrackId: String?
    private let analysisTapSink = WebRTCRemoteAudioRendererSink()

    /// Manual playout — WebRTC's ADM won't output audio, so we play it ourselves.
    private var audioEngine: AVAudioEngine?
    private var playerNode: AVAudioPlayerNode?
    private var resolvedPlayoutFormat: AVAudioFormat?
    private let playoutQueue = DispatchQueue(label: "com.hackathon.webrtc.playout")
    private var scheduledBufferCount = 0
    private var warmupFramesRemaining = 0
    private let startupWarmupSeconds: Double = 0.25
    private var sourceRmsLogCount = 0
    private let periodicPlayoutLogEveryBuffers = 120

    func attachRemoteAudioTrack(_ track: RTCAudioTrack, streamId: String) {
        let incomingTrackId = track.trackId
        if let currentTrack = remoteAudioTrack, currentTrack === track {
            analysisTapSink.updateStreamId(streamId)
            currentTrack.isEnabled = true
            return
        }
        if let existingTrackId = remoteAudioTrackId,
           !existingTrackId.isEmpty,
           existingTrackId == incomingTrackId {
            analysisTapSink.updateStreamId(streamId)
            remoteAudioTrack?.isEnabled = true
            NSLog(
                "[WebRTCAudioPaths] duplicate remote audio track ignored streamId=%@ trackId=%@",
                streamId,
                existingTrackId
            )
            return
        }
        if let currentTrack = remoteAudioTrack {
            currentTrack.remove(analysisTapSink)
        }
        remoteAudioTrack = track
        remoteAudioTrackId = incomingTrackId.isEmpty ? nil : incomingTrackId
        analysisTapSink.updateStreamId(streamId)
        // Fallback playout path: if WebRTC ADM remains silent on some
        // CallKit routes, play tapped remote PCM via AVAudioEngine.
        analysisTapSink.onPCMBuffer = { [weak self] buffer in
            self?.scheduleForPlayout(buffer)
        }
        track.isEnabled = true
        track.add(analysisTapSink)
        NSLog(
            "[WebRTCAudioPaths] attached remote audio track streamId=%@ trackId=%@",
            streamId,
            incomingTrackId
        )
    }

    func attachFirstRemoteAudio(from stream: RTCMediaStream) {
        guard let track = stream.audioTracks.first else { return }
        attachRemoteAudioTrack(track, streamId: stream.streamId)
    }

    func teardown() {
        if let track = remoteAudioTrack { track.remove(analysisTapSink) }
        remoteAudioTrack = nil
        remoteAudioTrackId = nil
        analysisTapSink.onPCMBuffer = nil
        analysisTapSink.detach()
        stopPlayout()
    }

    // MARK: - AVAudioEngine playout

    private func ensurePlayout() {
        if audioEngine != nil { return }

        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        engine.attach(player)
        let hwFormat = engine.outputNode.outputFormat(forBus: 0)
        let preferredMonoFormat = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: hwFormat.sampleRate,
            channels: 1,
            interleaved: false
        )
        NSLog(
            "[WebRTCAudioPaths] hardware output format: sr=%.0f ch=%u fmt=%u",
            hwFormat.sampleRate,
            hwFormat.channelCount,
            hwFormat.commonFormat.rawValue
        )
        // Prefer mixer graph: player -> mainMixer -> output.
        // Direct-to-output can behave inconsistently during CallKit route churn.
        engine.connect(player, to: engine.mainMixerNode, format: preferredMonoFormat)
        player.volume = 1.0
        engine.mainMixerNode.outputVolume = 1.0

        do {
            engine.prepare()
            try engine.start()
            player.play()
            audioEngine = engine
            playerNode = player
            resolvedPlayoutFormat = preferredMonoFormat ?? engine.mainMixerNode.outputFormat(forBus: 0)
            scheduledBufferCount = 0
            let sr = resolvedPlayoutFormat?.sampleRate ?? hwFormat.sampleRate
            warmupFramesRemaining = Int(sr * startupWarmupSeconds)
            NSLog(
                "[WebRTCAudioPaths] playout warmup enabled: dropping first %d frames (~%.0f ms)",
                warmupFramesRemaining,
                startupWarmupSeconds * 1_000
            )
            // Keep volume fully open. We suppress startup artifacts by dropping
            // initial warmup frames instead of ramping volume on a busy queue.
            player.volume = 1.0
            let session = AVAudioSession.sharedInstance()
            NSLog(
                "[WebRTCAudioPaths] AVAudioEngine started for fallback playout. outputs=%@ hwSr=%.0f dstSr=%.0f dstCh=%u dstFmt=%u",
                session.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: ","),
                session.sampleRate,
                resolvedPlayoutFormat?.sampleRate ?? -1,
                resolvedPlayoutFormat?.channelCount ?? 0,
                UInt32(resolvedPlayoutFormat?.commonFormat.rawValue ?? 0)
            )
        } catch {
            NSLog("[WebRTCAudioPaths] AVAudioEngine start FAILED: %@", error.localizedDescription)
        }
    }

    private func stopPlayout() {
        playerNode?.stop()
        audioEngine?.stop()
        playerNode = nil
        audioEngine = nil
        resolvedPlayoutFormat = nil
        warmupFramesRemaining = 0
        sourceRmsLogCount = 0
        NSLog("[WebRTCAudioPaths] AVAudioEngine stopped. Scheduled %d buffers total.", scheduledBufferCount)
    }

    private func scheduleForPlayout(_ buffer: AVAudioPCMBuffer) {
        playoutQueue.async { [weak self] in
            guard let self else { return }
            self.ensurePlayout()
            guard let player = self.playerNode,
                  let engine = self.audioEngine,
                  let targetFmt = self.resolvedPlayoutFormat else { return }
            if !engine.isRunning {
                do {
                    try engine.start()
                    NSLog("[WebRTCAudioPaths] AVAudioEngine restarted after stop.")
                } catch {
                    NSLog("[WebRTCAudioPaths] AVAudioEngine restart FAILED: %@", error.localizedDescription)
                    return
                }
            }
            if !player.isPlaying {
                player.play()
            }
            if let converted = self.convertBuffer(buffer, to: targetFmt) {
                if self.warmupFramesRemaining > 0 {
                    self.warmupFramesRemaining = max(0, self.warmupFramesRemaining - Int(converted.frameLength))
                    if self.warmupFramesRemaining == 0 {
                        player.volume = 1.0
                        NSLog("[WebRTCAudioPaths] playout warmup complete; volume=%.2f", player.volume)
                    }
                    return
                }
                player.scheduleBuffer(converted)
                self.scheduledBufferCount += 1
                if self.scheduledBufferCount == 1 {
                    let srcRmsDb = self.rmsDb(buffer: buffer).map { String(format: "%.1f", $0) } ?? "n/a"
                    let dstRmsDb = self.rmsDb(buffer: converted).map { String(format: "%.1f", $0) } ?? "n/a"
                    NSLog("[WebRTCAudioPaths] first buffer scheduled! src: sr=%.0f ch=%u fmt=%u -> dst: sr=%.0f ch=%u fmt=%u frames=%u",
                          buffer.format.sampleRate, buffer.format.channelCount, buffer.format.commonFormat.rawValue,
                          targetFmt.sampleRate, targetFmt.channelCount, targetFmt.commonFormat.rawValue,
                          converted.frameLength)
                    NSLog("[WebRTCAudioPaths] first buffer RMS src=%@ dBFS dst=%@ dBFS", srcRmsDb, dstRmsDb)
                } else if self.scheduledBufferCount % self.periodicPlayoutLogEveryBuffers == 0 {
                    let srcRmsDb = self.rmsDb(buffer: buffer).map { String(format: "%.1f", $0) } ?? "n/a"
                    let dstRmsDb = self.rmsDb(buffer: converted).map { String(format: "%.1f", $0) } ?? "n/a"
                    var playheadSec = -1.0
                    if let nodeTime = player.lastRenderTime,
                       let playerTime = player.playerTime(forNodeTime: nodeTime) {
                        playheadSec = Double(playerTime.sampleTime) / playerTime.sampleRate
                    }
                    NSLog(
                        "[WebRTCAudioPaths] scheduled buffers=%d playhead=%.3fs srcRMS=%@ dBFS dstRMS=%@ dBFS",
                        self.scheduledBufferCount,
                        playheadSec,
                        srcRmsDb,
                        dstRmsDb
                    )
                }
            } else if self.scheduledBufferCount == 0 {
                NSLog("[WebRTCAudioPaths] buffer conversion FAILED! src: sr=%.0f ch=%u fmt=%u",
                      buffer.format.sampleRate, buffer.format.channelCount, buffer.format.commonFormat.rawValue)
            }
        }
    }

    private func convertBuffer(_ source: AVAudioPCMBuffer, to targetFmt: AVAudioFormat) -> AVAudioPCMBuffer? {
        let srcFmt = source.format
        if srcFmt.sampleRate == targetFmt.sampleRate &&
           srcFmt.channelCount == targetFmt.channelCount &&
           srcFmt.commonFormat == targetFmt.commonFormat {
            return source
        }
        if let manual = manualConvertInt16ToFloat(source, targetFmt: targetFmt) {
            if sourceRmsLogCount < 4 {
                sourceRmsLogCount += 1
                let srcRmsDb = rmsDb(buffer: source).map { String(format: "%.1f", $0) } ?? "n/a"
                let dstRmsDb = rmsDb(buffer: manual).map { String(format: "%.1f", $0) } ?? "n/a"
                NSLog(
                    "[WebRTCAudioPaths] manual Int16->Float conversion used src=%@ dBFS dst=%@ dBFS srcFrames=%u dstFrames=%u",
                    srcRmsDb,
                    dstRmsDb,
                    source.frameLength,
                    manual.frameLength
                )
            }
            return manual
        }
        guard let converter = AVAudioConverter(from: srcFmt, to: targetFmt) else { return nil }
        let ratio = targetFmt.sampleRate / max(1, srcFmt.sampleRate)
        let cap = max(1, AVAudioFrameCount(Double(source.frameLength) * ratio + 1))
        guard let out = AVAudioPCMBuffer(pcmFormat: targetFmt, frameCapacity: cap) else { return nil }
        var provided = false
        var err: NSError?
        let status = converter.convert(to: out, error: &err) { _, outStatus in
            if provided { outStatus.pointee = .noDataNow; return nil }
            provided = true
            outStatus.pointee = .haveData
            return source
        }
        guard err == nil, (status == .haveData || status == .inputRanDry), out.frameLength > 0 else { return nil }
        return out
    }

    private func manualConvertInt16ToFloat(_ source: AVAudioPCMBuffer, targetFmt: AVAudioFormat) -> AVAudioPCMBuffer? {
        let srcFmt = source.format
        guard srcFmt.sampleRate == targetFmt.sampleRate else { return nil }
        guard srcFmt.commonFormat == .pcmFormatInt16, targetFmt.commonFormat == .pcmFormatFloat32 else { return nil }
        guard let srcChannels = source.int16ChannelData, let dstBuffer = AVAudioPCMBuffer(pcmFormat: targetFmt, frameCapacity: source.frameLength), let dstChannels = dstBuffer.floatChannelData else {
            return nil
        }
        let srcChannelCount = Int(srcFmt.channelCount)
        let dstChannelCount = Int(targetFmt.channelCount)
        guard srcChannelCount > 0, dstChannelCount > 0 else { return nil }
        let frameCount = Int(source.frameLength)
        dstBuffer.frameLength = source.frameLength

        for dstChannelIndex in 0..<dstChannelCount {
            let srcChannelIndex = min(dstChannelIndex, srcChannelCount - 1)
            let src = srcChannels[srcChannelIndex]
            let dst = dstChannels[dstChannelIndex]
            for frameIndex in 0..<frameCount {
                dst[frameIndex] = Float(src[frameIndex]) / 32768.0
            }
        }
        return dstBuffer
    }

    private func rmsDb(buffer: AVAudioPCMBuffer) -> Double? {
        let frameCount = Int(buffer.frameLength)
        if frameCount == 0 { return nil }
        let channelCount = Int(buffer.format.channelCount)
        if channelCount == 0 { return nil }

        var sumSquares: Double = 0
        var sampleCount: Int = 0

        switch buffer.format.commonFormat {
        case .pcmFormatFloat32:
            guard let channels = buffer.floatChannelData else { return nil }
            for channelIndex in 0..<channelCount {
                let data = channels[channelIndex]
                for frameIndex in 0..<frameCount {
                    let v = Double(data[frameIndex])
                    sumSquares += v * v
                }
                sampleCount += frameCount
            }
        case .pcmFormatInt16:
            guard let channels = buffer.int16ChannelData else { return nil }
            for channelIndex in 0..<channelCount {
                let data = channels[channelIndex]
                for frameIndex in 0..<frameCount {
                    let v = Double(data[frameIndex]) / 32768.0
                    sumSquares += v * v
                }
                sampleCount += frameCount
            }
        default:
            return nil
        }

        guard sampleCount > 0 else { return nil }
        let meanSquare = sumSquares / Double(sampleCount)
        if meanSquare <= 0 { return -120.0 }
        return 10.0 * log10(meanSquare)
    }
}

/// Renderer / sink object that owns the **remote PCM → AudioAnalyzer** bridge (Phase 5).
/// Conforms to `RTCAudioRenderer` from WebRTC-SDK which delivers `AVAudioPCMBuffer` (not CMSampleBuffer).
@objcMembers
final class WebRTCRemoteAudioRendererSink: NSObject, RTCAudioRenderer {

    private let processingQueue = DispatchQueue(label: "com.hackathon.webrtc.remote-audio-pcm")
    private let targetSampleRateHz: Int = 16_000
    private let chunkDurationMs: UInt64 = 20
    private lazy var framesPerChunk: Int = Int((targetSampleRateHz * Int(chunkDurationMs)) / 1_000)

    private var streamId: String = "remote_stream"
    private var converter: AVAudioConverter?
    private var converterInputSignature: String?
    private var pendingSamples: [Int16] = []
    private var nextChunkTimestampMs: UInt64?
    private var hasLoggedFirstPCMBuffer = false
    private var renderCallbackCount = 0
    private var analysisChunkCount = 0
    private var conversionMissCount = 0
    private let periodicRenderLogEveryCallbacks = 150
    private let periodicChunkLogEvery = 80

    /// Use 16 kHz mono Int16 to keep chunk payloads compact and cadence stable at 20 ms.
    private lazy var targetPCMFormat: AVAudioFormat = {
        AVAudioFormat(
            commonFormat: .pcmFormatInt16,
            sampleRate: Double(targetSampleRateHz),
            channels: 1,
            interleaved: false
        )!
    }()

    func updateStreamId(_ streamId: String) {
        processingQueue.async {
            self.streamId = streamId.isEmpty ? "remote_stream" : streamId
        }
    }

    /// Closure for routing decoded PCM to manual AVAudioEngine playout.
    var onPCMBuffer: ((AVAudioPCMBuffer) -> Void)?

    /// RTCAudioRenderer protocol method — WebRTC-SDK delivers decoded remote audio as AVAudioPCMBuffer.
    public func render(pcmBuffer: AVAudioPCMBuffer) {
        // Route to AVAudioEngine playout
        if let onPCM = onPCMBuffer, let playBuf = clonePCMBuffer(pcmBuffer) {
            onPCM(playBuf)
        }
        // Route to analysis pipeline
        guard let ownedBuffer = clonePCMBuffer(pcmBuffer) else { return }
        processingQueue.async {
            self.renderCallbackCount += 1
            if self.renderCallbackCount <= 3 || self.renderCallbackCount % self.periodicRenderLogEveryCallbacks == 0 {
                let rmsText = self.rmsDb(buffer: ownedBuffer).map { String(format: "%.1f", $0) } ?? "n/a"
                NSLog(
                    "[WebRTCAudioPaths] render callback #%d streamId=%@ sr=%.0f ch=%u fmt=%u frames=%u rms=%@ dBFS",
                    self.renderCallbackCount,
                    self.streamId,
                    ownedBuffer.format.sampleRate,
                    ownedBuffer.format.channelCount,
                    ownedBuffer.format.commonFormat.rawValue,
                    ownedBuffer.frameLength,
                    rmsText
                )
            }
            self.handleRemotePCMBuffer(ownedBuffer)
        }
    }

    func detach() {
        processingQueue.async {
            self.pendingSamples.removeAll(keepingCapacity: false)
            self.nextChunkTimestampMs = nil
            self.converter = nil
            self.converterInputSignature = nil
            self.hasLoggedFirstPCMBuffer = false
            self.renderCallbackCount = 0
            self.analysisChunkCount = 0
            self.conversionMissCount = 0
        }
    }
}

private extension WebRTCRemoteAudioRendererSink {
    func handleRemotePCMBuffer(_ sourceBuffer: AVAudioPCMBuffer) {
        guard sourceBuffer.frameLength > 0 else { return }
        if !hasLoggedFirstPCMBuffer {
            hasLoggedFirstPCMBuffer = true
            let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
                .map { $0.portType.rawValue }
                .joined(separator: ",")
            NSLog(
                "[WebRTCAudioPaths] first remote PCM buffer streamId=%@ sr=%.0f ch=%u frames=%u outputs=[%@]",
                streamId,
                sourceBuffer.format.sampleRate,
                sourceBuffer.format.channelCount,
                sourceBuffer.frameLength,
                outputs
            )
        }

        guard let convertedSamples = convertToMono16kInt16Samples(sourceBuffer) else {
            if conversionMissCount < 6 {
                conversionMissCount += 1
                NSLog(
                    "[WebRTCAudioPaths] convertToMono16kInt16Samples returned nil streamId=%@ sr=%.0f ch=%u fmt=%u frames=%u",
                    streamId,
                    sourceBuffer.format.sampleRate,
                    sourceBuffer.format.channelCount,
                    sourceBuffer.format.commonFormat.rawValue,
                    sourceBuffer.frameLength
                )
            }
            return
        }
        guard !convertedSamples.isEmpty else {
            if conversionMissCount < 6 {
                conversionMissCount += 1
                NSLog(
                    "[WebRTCAudioPaths] convertToMono16kInt16Samples produced empty output streamId=%@",
                    streamId
                )
            }
            return
        }

        if nextChunkTimestampMs == nil {
            nextChunkTimestampMs = nowMs()
        }
        pendingSamples.append(contentsOf: convertedSamples)

        while pendingSamples.count >= framesPerChunk {
            let window = Array(pendingSamples.prefix(framesPerChunk))
            pendingSamples.removeFirst(framesPerChunk)

            let chunkTimestamp = nextChunkTimestampMs ?? nowMs()
            nextChunkTimestampMs = chunkTimestamp + chunkDurationMs

            let chunk = AnalysisPCMChunk(
                streamId: streamId,
                source: .remote,
                sampleRateHz: targetSampleRateHz,
                frameCount: framesPerChunk,
                samples: window,
                timestampMs: chunkTimestamp
            )
            AudioAnalyzer.shared.enqueueRemoteAudioChunk(chunk)
            analysisChunkCount += 1
            if analysisChunkCount <= 3 || analysisChunkCount % periodicChunkLogEvery == 0 {
                let chunkRms = rmsDb(samples: window)
                let chunkRmsText = String(format: "%.1f", chunkRms)
                NSLog(
                    "[WebRTCAudioPaths] analysis chunk #%d streamId=%@ ts=%llu frames=%d rms=%@ dBFS qPending=%d",
                    analysisChunkCount,
                    streamId,
                    chunkTimestamp,
                    framesPerChunk,
                    chunkRmsText,
                    pendingSamples.count
                )
            }
        }
    }

    func convertToMono16kInt16Samples(_ sourceBuffer: AVAudioPCMBuffer) -> [Int16]? {
        let sourceFormat = sourceBuffer.format
        let signature = formatSignature(sourceFormat)
        if signature != converterInputSignature {
            converter = AVAudioConverter(from: sourceFormat, to: targetPCMFormat)
            converterInputSignature = signature
        }
        guard let converter else { return nil }

        let expectedFrameCount = max(
            1,
            Int(
                (Double(sourceBuffer.frameLength) * targetPCMFormat.sampleRate / sourceFormat.sampleRate)
                    .rounded(.up)
            )
        )
        guard let outputBuffer = AVAudioPCMBuffer(
            pcmFormat: targetPCMFormat,
            frameCapacity: AVAudioFrameCount(expectedFrameCount)
        ) else {
            return nil
        }

        var didProvideInput = false
        var conversionError: NSError?
        let status = converter.convert(to: outputBuffer, error: &conversionError) { _, outputStatus in
            if didProvideInput {
                outputStatus.pointee = .noDataNow
                return nil
            }
            didProvideInput = true
            outputStatus.pointee = .haveData
            return sourceBuffer
        }
        guard conversionError == nil else { return nil }
        guard status == .haveData || status == .inputRanDry else { return nil }
        guard outputBuffer.frameLength > 0,
              let channelData = outputBuffer.int16ChannelData?.pointee else {
            return nil
        }

        return Array(
            UnsafeBufferPointer(
                start: channelData,
                count: Int(outputBuffer.frameLength)
            )
        )
    }

    func formatSignature(_ format: AVAudioFormat) -> String {
        "\(format.sampleRate)|\(format.channelCount)|\(format.commonFormat.rawValue)|\(format.isInterleaved)"
    }

    func rmsDb(buffer: AVAudioPCMBuffer) -> Double? {
        let frames = Int(buffer.frameLength)
        if frames == 0 { return nil }
        let channels = Int(buffer.format.channelCount)
        if channels == 0 { return nil }
        var sumSquares: Double = 0
        var sampleCount = 0
        switch buffer.format.commonFormat {
        case .pcmFormatFloat32:
            guard let data = buffer.floatChannelData else { return nil }
            for channel in 0..<channels {
                let ch = data[channel]
                for i in 0..<frames {
                    let v = Double(ch[i])
                    sumSquares += v * v
                }
                sampleCount += frames
            }
        case .pcmFormatInt16:
            guard let data = buffer.int16ChannelData else { return nil }
            for channel in 0..<channels {
                let ch = data[channel]
                for i in 0..<frames {
                    let v = Double(ch[i]) / 32768.0
                    sumSquares += v * v
                }
                sampleCount += frames
            }
        default:
            return nil
        }
        if sampleCount == 0 { return nil }
        let meanSquare = sumSquares / Double(sampleCount)
        if meanSquare <= 0 { return -120.0 }
        return 10.0 * log10(meanSquare)
    }

    func rmsDb(samples: [Int16]) -> Double {
        if samples.isEmpty { return -120.0 }
        var sumSquares: Double = 0
        for sample in samples {
            let v = Double(sample) / 32768.0
            sumSquares += v * v
        }
        let meanSquare = sumSquares / Double(samples.count)
        if meanSquare <= 0 { return -120.0 }
        return 10.0 * log10(meanSquare)
    }

    func clonePCMBuffer(_ sourceBuffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let clonedBuffer = AVAudioPCMBuffer(
            pcmFormat: sourceBuffer.format,
            frameCapacity: sourceBuffer.frameLength
        ) else {
            return nil
        }

        clonedBuffer.frameLength = sourceBuffer.frameLength
        let sourceBufferListPointer = UnsafeMutablePointer(mutating: sourceBuffer.audioBufferList)
        let sourceBuffers = UnsafeMutableAudioBufferListPointer(sourceBufferListPointer)
        let destinationBuffers = UnsafeMutableAudioBufferListPointer(clonedBuffer.mutableAudioBufferList)

        for index in 0..<min(sourceBuffers.count, destinationBuffers.count) {
            let sourceAudioBuffer = sourceBuffers[index]
            let byteCount = Int(sourceAudioBuffer.mDataByteSize)
            guard let sourceData = sourceAudioBuffer.mData,
                  let destinationData = destinationBuffers[index].mData else {
                continue
            }
            memcpy(destinationData, sourceData, byteCount)
            destinationBuffers[index].mDataByteSize = sourceAudioBuffer.mDataByteSize
        }

        return clonedBuffer
    }

    func nowMs() -> UInt64 {
        UInt64(Date().timeIntervalSince1970 * 1_000.0)
    }
}

#endif
