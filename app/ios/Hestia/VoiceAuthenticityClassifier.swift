//
//  VoiceAuthenticityClassifier.swift
//  Hestia
//
//  Layer 3 — on-device Core ML neural classifier.
//
//  Loads a CreateML-trained Sound Classification model from the app bundle
//  and runs it on a PCM buffer using SoundAnalysis (`SNAudioStreamAnalyzer` +
//  `SNClassifySoundRequest`). Returns the average probability of the "ai"
//  class across all analysis windows in the input buffer.
//
//  Model expectations (produced by CreateML's "Sound Classification" template):
//    - Resource name in app bundle: `GeminiVoiceClassifier.mlmodel`
//      (Xcode compiles this to `GeminiVoiceClassifier.mlmodelc` at build time)
//    - Class labels (folder names in the CreateML training data): `human`, `ai`
//
//  If the model is not bundled (e.g., before the user has trained it), this
//  layer fails gracefully — the caller catches the error and continues with
//  the other detection layers.
//

import Foundation
import AVFoundation
import CoreML
import SoundAnalysis

public struct VoiceAuthenticityResult: Sendable {
    public let aiProbability: Double      // 0..1, averaged across analysis windows
    public let topLabel: String           // most-confident class across all windows
    public let windowCount: Int           // number of SoundAnalysis result windows
    public let latencyMs: Int
}

public enum VoiceAuthenticityError: Error, LocalizedError {
    case modelNotBundled(String)
    case audioFormatUnavailable
    case bufferAllocationFailed
    case noResults

    public var errorDescription: String? {
        switch self {
        case .modelNotBundled(let name):
            return "Bundled Core ML model '\(name).mlmodelc' not found in app bundle"
        case .audioFormatUnavailable:
            return "Could not build AVAudioFormat for input PCM"
        case .bufferAllocationFailed:
            return "Could not allocate AVAudioPCMBuffer for inference"
        case .noResults:
            return "SoundAnalysis produced no classification results"
        }
    }
}

public final class VoiceAuthenticityClassifier {

    private let modelResourceName: String
    private let aiLabel: String
    private let humanLabel: String

    private let modelQueue = DispatchQueue(label: "com.hackathon.voiceauth.modelload")
    private var cachedModel: MLModel?
    private var cachedModelLoadError: Error?

    public init(
        modelResourceName: String = "GeminiVoiceClassifier",
        aiLabel: String = "ai",
        humanLabel: String = "human"
    ) {
        self.modelResourceName = modelResourceName
        self.aiLabel = aiLabel
        self.humanLabel = humanLabel
    }

    public func score(pcm: [Float], sampleRate: Int) async throws -> VoiceAuthenticityResult {
        let start = Date()
        let model = try loadModel()

        guard let format = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: Double(sampleRate),
            channels: 1,
            interleaved: false
        ) else {
            throw VoiceAuthenticityError.audioFormatUnavailable
        }

        guard let buffer = AVAudioPCMBuffer(
            pcmFormat: format,
            frameCapacity: AVAudioFrameCount(pcm.count)
        ) else {
            throw VoiceAuthenticityError.bufferAllocationFailed
        }
        buffer.frameLength = AVAudioFrameCount(pcm.count)
        if let channel = buffer.floatChannelData?[0] {
            pcm.withUnsafeBufferPointer { src in
                if let base = src.baseAddress {
                    channel.update(from: base, count: pcm.count)
                }
            }
        }

        let analyzer = SNAudioStreamAnalyzer(format: format)
        let request = try SNClassifySoundRequest(mlModel: model)

        let observer = ClassificationObserver()
        let results: [SNClassificationResult] = try await withCheckedThrowingContinuation { cont in
            observer.continuation = cont
            do {
                try analyzer.add(request, withObserver: observer)
                analyzer.analyze(buffer, atAudioFramePosition: 0)
                analyzer.completeAnalysis()
            } catch {
                observer.continuation = nil
                cont.resume(throwing: error)
            }
        }

        guard !results.isEmpty else {
            throw VoiceAuthenticityError.noResults
        }

        var aiSum = 0.0
        var topLabel = humanLabel
        var topConfidence = 0.0
        let aiKey = aiLabel.lowercased()
        for window in results {
            for c in window.classifications {
                if c.identifier.lowercased() == aiKey {
                    aiSum += c.confidence
                }
                if c.confidence > topConfidence {
                    topConfidence = c.confidence
                    topLabel = c.identifier
                }
            }
        }
        let aiProbability = aiSum / Double(results.count)

        return VoiceAuthenticityResult(
            aiProbability: aiProbability,
            topLabel: topLabel,
            windowCount: results.count,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }

    private func loadModel() throws -> MLModel {
        return try modelQueue.sync {
            if let m = cachedModel { return m }
            if let e = cachedModelLoadError { throw e }

            // Xcode compiles `.mlmodel` -> `.mlmodelc` at build time; check both
            // extensions so we work whether the model is shipped pre-compiled
            // or not.
            let url = Bundle.main.url(forResource: modelResourceName, withExtension: "mlmodelc")
                ?? Bundle.main.url(forResource: modelResourceName, withExtension: "mlmodel")

            guard let modelURL = url else {
                let err = VoiceAuthenticityError.modelNotBundled(modelResourceName)
                cachedModelLoadError = err
                throw err
            }

            do {
                let m = try MLModel(contentsOf: modelURL)
                cachedModel = m
                return m
            } catch {
                cachedModelLoadError = error
                throw error
            }
        }
    }
}

private final class ClassificationObserver: NSObject, SNResultsObserving {
    var results: [SNClassificationResult] = []
    var continuation: CheckedContinuation<[SNClassificationResult], Error>?

    func request(_ request: SNRequest, didProduce result: SNResult) {
        if let r = result as? SNClassificationResult {
            results.append(r)
        }
    }

    func request(_ request: SNRequest, didFailWithError error: Error) {
        continuation?.resume(throwing: error)
        continuation = nil
    }

    func requestDidComplete(_ request: SNRequest) {
        continuation?.resume(returning: results)
        continuation = nil
    }
}
