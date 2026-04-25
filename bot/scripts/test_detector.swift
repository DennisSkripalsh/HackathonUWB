#!/usr/bin/env swift
//
//  test_detector.swift
//  Hestia — Mac CLI sanity check for the Layer 3 (Core ML) classifier.
//
//  Loads each WAV/M4A/MP3 passed as an argument, runs the same
//  `SNClassifySoundRequest` pipeline that VoiceAuthenticityClassifier uses
//  on iOS, and prints per-window probabilities + mean + verdict.
//
//  Run from repo root:
//      swift bot/scripts/test_detector.swift bot/audio/test_gemini_flash_tts.wav
//      swift bot/scripts/test_detector.swift file1.wav file2.wav ...
//
//  Default model: app/ios/Hestia/GeminiVoiceClassifier.mlmodel
//  Override:     TEST_DETECTOR_MODEL=/path/to/Other.mlmodel swift … <wavs>
//

import Foundation
import AVFoundation
import CoreML
import SoundAnalysis

// MARK: - Paths

let cwd = FileManager.default.currentDirectoryPath
let modelPath = ProcessInfo.processInfo.environment["TEST_DETECTOR_MODEL"]
    ?? "\(cwd)/app/ios/Hestia/GeminiVoiceClassifier.mlmodel"

guard CommandLine.arguments.count >= 2 else {
    fputs("usage: swift bot/scripts/test_detector.swift <audio-file> [<more>…]\n", stderr)
    fputs("       (audio: .wav, .m4a, .mp3 — anything AVAudioFile can read)\n", stderr)
    exit(1)
}

let modelURL = URL(fileURLWithPath: modelPath)
guard FileManager.default.fileExists(atPath: modelURL.path) else {
    fputs("ERROR: model not found at \(modelURL.path)\n", stderr)
    fputs("       (override with TEST_DETECTOR_MODEL=…)\n", stderr)
    exit(1)
}

// MARK: - Compile + load model

print("Compiling model: \(modelURL.path)")
let compiledURL: URL
do {
    compiledURL = try MLModel.compileModel(at: modelURL)
} catch {
    fputs("ERROR compiling model: \(error)\n", stderr)
    exit(1)
}
let model: MLModel
do {
    model = try MLModel(contentsOf: compiledURL)
} catch {
    fputs("ERROR loading compiled model: \(error)\n", stderr)
    exit(1)
}
print("Loaded.\n")

// MARK: - Observer for SoundAnalysis (synchronous via semaphore)

final class Observer: NSObject, SNResultsObserving {
    var results: [SNClassificationResult] = []
    var error: Error?
    let sem = DispatchSemaphore(value: 0)

    func request(_ request: SNRequest, didProduce result: SNResult) {
        if let r = result as? SNClassificationResult { results.append(r) }
    }
    func request(_ request: SNRequest, didFailWithError error: Error) {
        self.error = error
        sem.signal()
    }
    func requestDidComplete(_ request: SNRequest) {
        sem.signal()
    }
}

// MARK: - Per-file analysis

for arg in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: arg)

    let file: AVAudioFile
    do {
        file = try AVAudioFile(forReading: url)
    } catch {
        print("== \(url.lastPathComponent)")
        print("  ERROR opening: \(error)")
        print("")
        continue
    }

    let format = file.processingFormat
    let frames = AVAudioFrameCount(file.length)
    let durationSec = Double(file.length) / format.sampleRate

    print("== \(url.lastPathComponent) — \(Int(format.sampleRate)) Hz, \(format.channelCount) ch, \(String(format: "%.2f", durationSec))s")

    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else {
        print("  ERROR: could not allocate AVAudioPCMBuffer")
        print("")
        continue
    }
    do {
        try file.read(into: buffer)
    } catch {
        print("  ERROR reading frames: \(error)")
        print("")
        continue
    }

    let analyzer = SNAudioStreamAnalyzer(format: format)
    let request: SNClassifySoundRequest
    do {
        request = try SNClassifySoundRequest(mlModel: model)
    } catch {
        print("  ERROR building request: \(error)")
        print("")
        continue
    }

    let obs = Observer()
    do {
        try analyzer.add(request, withObserver: obs)
    } catch {
        print("  ERROR adding request: \(error)")
        print("")
        continue
    }
    analyzer.analyze(buffer, atAudioFramePosition: 0)
    analyzer.completeAnalysis()
    obs.sem.wait()

    if let err = obs.error {
        print("  ERROR analyzing: \(err)")
        print("")
        continue
    }
    if obs.results.isEmpty {
        print("  (no analysis windows produced — clip may be shorter than the model's window)")
        print("")
        continue
    }

    var aiSum = 0.0
    var humanSum = 0.0
    for (i, r) in obs.results.enumerated() {
        var ai = 0.0
        var human = 0.0
        for c in r.classifications {
            switch c.identifier.lowercased() {
            case "ai":    ai = c.confidence
            case "human": human = c.confidence
            default:      break
            }
        }
        aiSum += ai
        humanSum += human
        print(String(format: "  window %2d:  ai=%5.1f%%  human=%5.1f%%", i, ai * 100, human * 100))
    }
    let n = Double(obs.results.count)
    let aiMean = aiSum / n * 100
    let humanMean = humanSum / n * 100
    let verdict = aiMean > humanMean ? "AI" : "HUMAN"
    print(String(format: "  → mean: ai=%.1f%%  human=%.1f%%  verdict=%@", aiMean, humanMean, verdict))
    print("")
}
