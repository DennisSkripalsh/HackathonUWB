//
//  VoiceAiDetector.swift
//  testProject
//
//  Created by 畑中健司 on 2026/04/24.
//
//  Public entry point for AI-voice detection. Layers stacked inside `analyze`:
//
//    Layer 1 — ElevenLabs AI Speech Classifier (network, no auth required —
//              hits the same public endpoint the web tool uses)
//    Layer 2 — On-device spectral fingerprint        [TODO]
//    Layer 3 — On-device Core ML neural classifier   [TODO]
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

    public init() {
        self.classifier = ElevenLabsClassifierClient()
    }

    public func analyze(pcm: [Float], sampleRate: Int) async -> DetectionResult {
        let start = Date()
        var reasons: [String] = []
        var elevenLabsScore: Double = 0.0
        var elevenLabsRan = false

        let wav = PCMWAVEncoder.encodeFloat32ToInt16WAV(pcm: pcm, sampleRate: sampleRate)
        do {
            let result = try await classifier.classify(wavData: wav)
            elevenLabsScore = result.probability
            elevenLabsRan = true
            let pct = Int((result.probability * 100).rounded())
            reasons.append("ElevenLabs classifier: \(pct)% probability AI-generated (\(result.latencyMs)ms)")
        } catch {
            reasons.append("ElevenLabs classifier unavailable: \(error.localizedDescription)")
        }

        let riskScore: Double = elevenLabsRan ? elevenLabsScore : 0.0

        let level: RiskLevel
        if riskScore >= Self.dangerousThreshold {
            level = .dangerous
        } else if riskScore >= Self.suspiciousThreshold {
            level = .suspicious
        } else {
            level = .safe
        }

        return DetectionResult(
            riskScore: riskScore,
            riskLevel: level,
            reasons: reasons,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }

    public func reset() {
        // No internal state yet — placeholder for Layer 2/3 streaming buffers.
    }
}
