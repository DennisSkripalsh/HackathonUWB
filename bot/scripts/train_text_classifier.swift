#!/usr/bin/env swift
//
//  train_text_classifier.swift
//  Hestia — Text-risk model training (Mac-only, uses CreateML)
//
//  Trains two MLTextClassifier models from a curated synthetic corpus:
//    * TextRiskAIClassifier.mlmodel — labels: "ai" / "human"
//    * FraudIntentClassifier.mlmodel — labels: "fraud" / "legit"
//
//  Output models drop into TextRiskClassifier.swift's existing loader
//  without code changes. Input is raw String, output is a label
//  + labelProbabilities dict — exactly the format probabilityFromDictionaryOutput
//  / probabilityFromClassLabel already expects.
//
//  Run from repo root:
//      swift bot/scripts/train_text_classifier.swift
//
//  After training, compile to .mlmodelc and drop into the bundle:
//      xcrun coremlcompiler compile TextRiskAIClassifier.mlmodel app/ios/Hestia/Models
//      xcrun coremlcompiler compile FraudIntentClassifier.mlmodel app/ios/Hestia/Models
//

import Foundation
#if canImport(CreateML)
import CreateML
#else
#error("CreateML is macOS-only. Run this script on a Mac.")
#endif

// MARK: - Corpus loading
//
// Training data lives in plain text files under bot/scripts/training-data/,
// one example per line per label. See training-data/README.md for the format.

let scriptDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let dataDir = scriptDir.appendingPathComponent("training-data", isDirectory: true)

func loadSamples(labels: [String]) throws -> [(text: String, label: String)] {
    var samples: [(text: String, label: String)] = []
    for label in labels {
        let url = dataDir.appendingPathComponent("\(label).txt")
        let content = try String(contentsOf: url, encoding: .utf8)
        for rawLine in content.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            if trimmed.hasPrefix("#") { continue }
            samples.append((text: trimmed, label: label))
        }
    }
    return samples
}

let aiStyleSamples: [(text: String, label: String)] = {
    do {
        return try loadSamples(labels: ["ai", "human"])
    } catch {
        fputs("ERROR: failed to load ai/human corpus: \(error)\n", stderr)
        exit(1)
    }
}()

let fraudSamples: [(text: String, label: String)] = {
    do {
        return try loadSamples(labels: ["fraud", "legit"])
    } catch {
        fputs("ERROR: failed to load fraud/legit corpus: \(error)\n", stderr)
        exit(1)
    }
}()
// MARK: - Training pipeline

let cwd = FileManager.default.currentDirectoryPath
let aiOutputURL = URL(fileURLWithPath: "\(cwd)/TextRiskAIClassifier.mlmodel")
let fraudOutputURL = URL(fileURLWithPath: "\(cwd)/FraudIntentClassifier.mlmodel")

func train(
    name: String,
    samples: [(text: String, label: String)],
    output: URL
) throws {
    print("\n=== Training \(name) ===")
    print("  total samples: \(samples.count)")
    let counts = Dictionary(grouping: samples, by: { $0.label }).mapValues { $0.count }
    for (label, count) in counts.sorted(by: { $0.key < $1.key }) {
        print("    label '\(label)': \(count)")
    }

    let texts = samples.map { $0.text }
    let labels = samples.map { $0.label }
    let table = try MLDataTable(dictionary: ["text": texts, "label": labels])
    let (trainingTable, validationTable) = table.randomSplit(by: 0.85, seed: 42)

    let classifier = try MLTextClassifier(
        trainingData: trainingTable,
        textColumn: "text",
        labelColumn: "label"
    )
    print("  training error: \(String(format: "%.4f", classifier.trainingMetrics.classificationError))")
    print("  validation error: \(String(format: "%.4f", classifier.validationMetrics.classificationError))")

    let evaluation = classifier.evaluation(on: validationTable, textColumn: "text", labelColumn: "label")
    print("  evaluation error: \(String(format: "%.4f", evaluation.classificationError))")

    let metadata = MLModelMetadata(
        author: "Hestia",
        shortDescription: "\(name) — short utterance text classifier (CreateML, raw text input)",
        version: "1.0"
    )
    try classifier.write(to: output, metadata: metadata)
    print("  wrote: \(output.path)")
}

do {
    try train(name: "TextRiskAIClassifier", samples: aiStyleSamples, output: aiOutputURL)
    try train(name: "FraudIntentClassifier", samples: fraudSamples, output: fraudOutputURL)
    print("\n✅ Training complete.")
    print("\nNext: compile to .mlmodelc and drop into the bundle directory:")
    print("  xcrun coremlcompiler compile \(aiOutputURL.lastPathComponent) app/ios/Hestia/Models")
    print("  xcrun coremlcompiler compile \(fraudOutputURL.lastPathComponent) app/ios/Hestia/Models")
} catch {
    fputs("ERROR: \(error)\n", stderr)
    exit(1)
}
