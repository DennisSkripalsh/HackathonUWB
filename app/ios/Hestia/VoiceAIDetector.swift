//
//  VoiceAIDetector.swift
//  Hestia
//
//  Raw per-layer score collector. This file used to host the cascaded
//  fusion logic for L1+L3+L5; that's been moved into `EnsembleFusion.swift`
//  so the 5-layer ensemble (L1 + L2 + L3 + L4 + L5) is decided in one place.
//
//  AudioDetector now just runs the three voice-classifier layers
//  concurrently and returns each layer's raw probability — `AudioAnalyzer`
//  combines those with Layer 2's mmm-derived DSP signals via
//  `EnsembleFusion.combine`.
//
//  Layers covered here:
//
//    Layer 1 — ElevenLabs AI Speech Classifier (network, no auth required —
//              hits the same public endpoint the web tool uses)
//    Layer 3 — On-device Core ML neural classifier (CreateML-trained
//              SoundAnalysis model, see VoiceAuthenticityClassifier).
//              Resource: GeminiVoiceClassifier.mlmodel.
//              Trained on direct-from-TTS audio (no codec / no air path).
//              99.7% accuracy on held-out direct AI; collapses on through-air.
//    Layer 5 — On-device Core ML neural classifier (same architecture as
//              Layer 3 but trained on AI played through a speaker and
//              re-recorded by a microphone, plus a balanced corpus of real
//              human-through-air recordings).
//              Resource: AirThroughAIClassifier.mlmodel.
//              Specifically catches the through-air replay attack that
//              defeats Layer 1 and Layer 3 individually.
//
//  Layer 2 (mmm-derived DSP fingerprint detector) lives in
//  `Layer2AudioAnalyzer.swift` and is invoked in parallel from
//  `AudioAnalyzer.flushDetectorBufferIfReady`.
//
//  Layer 4 — AASIST-L raw-waveform classifier — is reserved as a Phase 2
//  slot in `EnsembleFusion`. PyTorch → Core ML conversion is pending; on
//  our data distribution AASIST-L false-alarms on human-in-noisy-room
//  recordings, so we hold it out until we can fine-tune on our corpus.
//

import Foundation

public enum RiskLevel: String {
    case safe
    case suspicious
    case dangerous
}

/// Raw per-layer scores collected by `AudioDetector`. Fusion is no longer
/// done here — `EnsembleFusion.combine` is the single decision point.
public struct DetectionResult: Sendable {
    public let layer1: Double?           // ElevenLabs (network)
    public let layer3: Double?           // CoreML direct (GeminiVoiceClassifier)
    public let layer5: Double?           // CoreML through-air (AirThroughAIClassifier)
    public let reasons: [String]         // per-layer human-readable strings
    public let latencyMs: Int
}

public final class AudioDetector {

    private let classifier: ElevenLabsClassifierClient
    private let mlClassifier: VoiceAuthenticityClassifier         // Layer 3
    private let mlClassifierAir: VoiceAuthenticityClassifier      // Layer 5

    public init() {
        self.classifier = ElevenLabsClassifierClient()
        self.mlClassifier = VoiceAuthenticityClassifier(
            modelResourceName: "GeminiVoiceClassifier"
        )
        self.mlClassifierAir = VoiceAuthenticityClassifier(
            modelResourceName: "AirThroughAIClassifier"
        )
    }

    /// Run Layer 1 / Layer 3 / Layer 5 concurrently and return the raw
    /// per-layer scores. The caller (`AudioAnalyzer` → `EnsembleFusion`) is
    /// responsible for fusing them into a single ensemble decision.
    public func analyze(pcm: [Float], sampleRate: Int) async -> DetectionResult {
        let start = Date()

        async let layer1 = runLayer1(pcm: pcm, sampleRate: sampleRate)
        async let layer3 = runLayer3(pcm: pcm, sampleRate: sampleRate)
        async let layer5 = runLayer5(pcm: pcm, sampleRate: sampleRate)
        let (l1, l3, l5) = await (layer1, layer3, layer5)

        var reasons: [String] = [l1.reason, l3.reason, l5.reason]
        if l1.score == nil && l3.score == nil && l5.score == nil {
            reasons.append("No detection layer produced a score this window.")
        }

        return DetectionResult(
            layer1: l1.score,
            layer3: l3.score,
            layer5: l5.score,
            reasons: reasons,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }

    public func reset() {
        // No internal state yet — placeholder for streaming-buffer detectors.
    }

    // MARK: - Layer wrappers

    private func runLayer1(pcm: [Float], sampleRate: Int) async -> (score: Double?, reason: String) {
        let wav = PCMWAVEncoder.encodeFloat32ToInt16WAV(pcm: pcm, sampleRate: sampleRate)
        do {
            let r = try await classifier.classify(wavData: wav)
            let pct = Int((r.probability * 100).rounded())
            return (r.probability, "L1 ElevenLabs: \(pct)% AI (\(r.latencyMs)ms)")
        } catch {
            return (nil, "L1 ElevenLabs unavailable: \(error.localizedDescription)")
        }
    }

    private func runLayer3(pcm: [Float], sampleRate: Int) async -> (score: Double?, reason: String) {
        do {
            let r = try await mlClassifier.score(pcm: pcm, sampleRate: sampleRate)
            let pct = Int((r.aiProbability * 100).rounded())
            return (r.aiProbability, "L3 CoreML voice: \(pct)% AI (top=\(r.topLabel), windows=\(r.windowCount), \(r.latencyMs)ms)")
        } catch {
            return (nil, "L3 CoreML voice unavailable: \(error.localizedDescription)")
        }
    }

    private func runLayer5(pcm: [Float], sampleRate: Int) async -> (score: Double?, reason: String) {
        do {
            let r = try await mlClassifierAir.score(pcm: pcm, sampleRate: sampleRate)
            let pct = Int((r.aiProbability * 100).rounded())
            return (r.aiProbability, "L5 through-air: \(pct)% AI (top=\(r.topLabel), windows=\(r.windowCount), \(r.latencyMs)ms)")
        } catch {
            // Graceful degrade — if AirThroughAIClassifier.mlmodel isn't
            // bundled yet, the ensemble still works on Layer 1 + Layer 3 + Layer 2.
            return (nil, "L5 through-air unavailable: \(error.localizedDescription)")
        }
    }
}
