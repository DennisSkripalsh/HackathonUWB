//
//  VoiceAIDetector.swift
//  Hestia
//
//  Public entry point for AI-voice detection. Layers stacked inside `analyze`:
//
//    Layer 1 — ElevenLabs AI Speech Classifier (network, no auth required —
//              hits the same public endpoint the web tool uses)
//    Layer 2 — On-device spectral fingerprint        [TODO]
//    Layer 3 — On-device Core ML neural classifier   (CreateML-trained
//              SoundAnalysis model, see VoiceAuthenticityClassifier)
//

import Foundation

public enum RiskLevel: String {
    case safe
    case suspicious
    case dangerous
}

public struct DetectionResult {
    public let riskScore: Double
    public let riskLevel: RiskLevel
    public let reasons: [String]
    public let latencyMs: Int
}

public final class AudioDetector {

    private static let dangerousThreshold = 0.7
    private static let suspiciousThreshold = 0.4

    private let classifier: ElevenLabsClassifierClient
    private let mlClassifier: VoiceAuthenticityClassifier

    public init() {
        self.classifier = ElevenLabsClassifierClient()
        self.mlClassifier = VoiceAuthenticityClassifier()
    }

    public func analyze(pcm: [Float], sampleRate: Int) async -> DetectionResult {
        let start = Date()

        // Run network and on-device layers concurrently — total latency is
        // bounded by the slower of the two (usually Layer 1's network call).
        async let layer1 = runLayer1(pcm: pcm, sampleRate: sampleRate)
        async let layer3 = runLayer3(pcm: pcm, sampleRate: sampleRate)
        let (l1, l3) = await (layer1, layer3)

        var reasons: [String] = [l1.reason, l3.reason]

        // Combine: take the strongest signal across layers (any layer claiming
        // "AI" with high confidence escalates the call).
        var riskScore: Double = 0.0
        if let s = l1.score { riskScore = max(riskScore, s) }
        if let s = l3.score { riskScore = max(riskScore, s) }

        let level: RiskLevel
        if riskScore >= Self.dangerousThreshold {
            level = .dangerous
        } else if riskScore >= Self.suspiciousThreshold {
            level = .suspicious
        } else {
            level = .safe
        }

        if l1.score == nil && l3.score == nil {
            reasons.append("No detection layer produced a score this window.")
        }

        return DetectionResult(
            riskScore: riskScore,
            riskLevel: level,
            reasons: reasons,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }

    public func reset() {
        // No internal state yet — placeholder for streaming-buffer detectors.
    }

    private func runLayer1(pcm: [Float], sampleRate: Int) async -> (score: Double?, reason: String) {
        let wav = PCMWAVEncoder.encodeFloat32ToInt16WAV(pcm: pcm, sampleRate: sampleRate)
        do {
            let r = try await classifier.classify(wavData: wav)
            let pct = Int((r.probability * 100).rounded())
            return (r.probability, "ElevenLabs: \(pct)% AI (\(r.latencyMs)ms)")
        } catch {
            return (nil, "ElevenLabs unavailable: \(error.localizedDescription)")
        }
    }

    private func runLayer3(pcm: [Float], sampleRate: Int) async -> (score: Double?, reason: String) {
        do {
            let r = try await mlClassifier.score(pcm: pcm, sampleRate: sampleRate)
            let pct = Int((r.aiProbability * 100).rounded())
            return (r.aiProbability, "CoreML: \(pct)% AI (top=\(r.topLabel), windows=\(r.windowCount), \(r.latencyMs)ms)")
        } catch {
            return (nil, "CoreML unavailable: \(error.localizedDescription)")
        }
    }
}
