#!/usr/bin/env swift
//
//  train_voice_classifier.swift
//  Hestia — Layer 3 model training (Mac-only, uses CreateML)
//
//  Reads:  bot/audio/training/{ai,human}/*.wav
//  Writes: GeminiVoiceClassifier.mlmodel
//
//  Run from repo root:
//      swift bot/scripts/train_voice_classifier.swift
//
//  Or override paths:
//      swift bot/scripts/train_voice_classifier.swift <trainingDir> <outputModelPath>
//
//  After training, drag the .mlmodel into Xcode under the Hestia target.
//  VoiceAuthenticityClassifier.swift looks for it by resource name
//  "GeminiVoiceClassifier".
//

import Foundation
#if canImport(CreateML)
import CreateML
#else
#error("CreateML is macOS-only. Run this script on a Mac.")
#endif

let cwd = FileManager.default.currentDirectoryPath
let defaultTraining = "\(cwd)/bot/audio/training"
let defaultOutput   = "\(cwd)/GeminiVoiceClassifier.mlmodel"

let args = CommandLine.arguments
let trainingPath = args.count > 1 ? args[1] : defaultTraining
let outputPath   = args.count > 2 ? args[2] : defaultOutput

let trainingURL = URL(fileURLWithPath: trainingPath)
let outputURL   = URL(fileURLWithPath: outputPath)

print("Training data: \(trainingURL.path)")
print("Output model:  \(outputURL.path)")
print("")

guard FileManager.default.fileExists(atPath: trainingURL.path) else {
    fputs("ERROR: training directory not found: \(trainingURL.path)\n", stderr)
    exit(1)
}

// Validate dataset shape (subfolders per class, with .wav files).
let fm = FileManager.default
let classDirs: [URL]
do {
    classDirs = try fm.contentsOfDirectory(
        at: trainingURL,
        includingPropertiesForKeys: [.isDirectoryKey]
    )
    .filter { url in
        (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
    }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }
} catch {
    fputs("ERROR: cannot read training directory: \(error)\n", stderr)
    exit(1)
}

guard classDirs.count >= 2 else {
    fputs("ERROR: need at least 2 class subfolders in \(trainingURL.path); found \(classDirs.count)\n", stderr)
    exit(1)
}

print("Class folders detected:")
for dir in classDirs {
    let count = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? [])
        .filter { $0.lowercased().hasSuffix(".wav") }
        .count
    print("  • \(dir.lastPathComponent): \(count) wav files")
}
print("")

print("Training MLSoundClassifier — this may take several minutes…")
print("")

do {
    let classifier = try MLSoundClassifier(
        trainingData: .labeledDirectories(at: trainingURL)
    )

    let trainingErr = classifier.trainingMetrics.classificationError
    let validationErr = classifier.validationMetrics.classificationError
    print(String(format: "Training error:    %.4f  (accuracy %.2f%%)", trainingErr, (1.0 - trainingErr) * 100))
    print(String(format: "Validation error:  %.4f  (accuracy %.2f%%)", validationErr, (1.0 - validationErr) * 100))
    print("")

    let metadata = MLModelMetadata(
        author: "Hestia",
        shortDescription: "Layer 3 — human vs AI voice (CreateML Sound Classifier)",
        version: "1.0"
    )
    try classifier.write(to: outputURL, metadata: metadata)
    print("Wrote \(outputURL.path)")
    print("")
    print("Next: drag GeminiVoiceClassifier.mlmodel into Xcode under the Hestia target.")
} catch {
    fputs("ERROR: training failed: \(error)\n", stderr)
    exit(1)
}
