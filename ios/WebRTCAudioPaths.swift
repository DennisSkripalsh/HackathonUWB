import AVFoundation
import CoreMedia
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
    private let playbackAndAnalysisTapSink = WebRTCRemoteAudioRendererSink()

    func attachFirstRemoteAudio(from stream: RTCMediaStream) {
        guard let track = stream.audioTracks.first else { return }
        remoteAudioTrack = track
        playbackAndAnalysisTapSink.updateStreamId(stream.streamId)

        // Remote receive path: RTP → decode → `RTCAudioTrack` → renderer(s).
        // Plan order: receive → **PCM tap / analysis fork** (this renderer) → playout (same or second renderer).
        // TODO(Phase5): Add a dedicated playout renderer if you split “tap only” vs speaker path per pod capabilities.
        track.addRenderer(playbackAndAnalysisTapSink)
    }

    func teardown() {
        if let track = remoteAudioTrack {
            track.removeRenderer(playbackAndAnalysisTapSink)
        }
        remoteAudioTrack = nil
        playbackAndAnalysisTapSink.detach()
    }
}

/// Renderer / sink object that owns the **remote PCM → AudioAnalyzer** bridge (Phase 5).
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

    func renderSampleBuffer(_ sampleBuffer: CMSampleBuffer) {
        processingQueue.async {
            self.handleRemoteSampleBuffer(sampleBuffer)
        }
    }

    func detach() {
        processingQueue.async {
            // Drop partial tail (< 20 ms) so analyzer always sees fixed-size windows.
            self.pendingSamples.removeAll(keepingCapacity: false)
            self.nextChunkTimestampMs = nil
            self.converter = nil
            self.converterInputSignature = nil
        }
    }
}

private extension WebRTCRemoteAudioRendererSink {
    func handleRemoteSampleBuffer(_ sampleBuffer: CMSampleBuffer) {
        guard let convertedSamples = convertToMono16kInt16Samples(sampleBuffer) else {
            return
        }
        guard !convertedSamples.isEmpty else {
            return
        }

        if nextChunkTimestampMs == nil {
            nextChunkTimestampMs = sampleBufferTimestampMs(sampleBuffer) ?? nowMs()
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
        }
    }

    func convertToMono16kInt16Samples(_ sampleBuffer: CMSampleBuffer) -> [Int16]? {
        guard let sourceBuffer = makePCMBuffer(from: sampleBuffer),
              sourceBuffer.frameLength > 0 else {
            return nil
        }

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

    func makePCMBuffer(from sampleBuffer: CMSampleBuffer) -> AVAudioPCMBuffer? {
        guard let formatDescription = CMSampleBufferGetFormatDescription(sampleBuffer),
              let format = AVAudioFormat(cmAudioFormatDescription: formatDescription) else {
            return nil
        }

        let frameCount = AVAudioFrameCount(CMSampleBufferGetNumSamples(sampleBuffer))
        if frameCount == 0 {
            return nil
        }

        guard let pcmBuffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount) else {
            return nil
        }

        let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(
            sampleBuffer,
            at: 0,
            frameCount: Int32(frameCount),
            into: pcmBuffer.mutableAudioBufferList
        )
        guard status == noErr else { return nil }
        pcmBuffer.frameLength = frameCount
        return pcmBuffer
    }

    func sampleBufferTimestampMs(_ sampleBuffer: CMSampleBuffer) -> UInt64? {
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        if pts.isValid, !pts.isIndefinite {
            let seconds = CMTimeGetSeconds(pts)
            if seconds.isFinite, seconds >= 0 {
                return UInt64(seconds * 1_000.0)
            }
        }
        return nil
    }

    func formatSignature(_ format: AVAudioFormat) -> String {
        "\(format.sampleRate)|\(format.channelCount)|\(format.commonFormat.rawValue)|\(format.isInterleaved)"
    }

    func nowMs() -> UInt64 {
        UInt64(Date().timeIntervalSince1970 * 1_000.0)
    }
}

#endif
