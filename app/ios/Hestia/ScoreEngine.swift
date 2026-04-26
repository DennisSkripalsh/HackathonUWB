import Foundation

public enum ScoreSource: String, CaseIterable, Sendable {
    case audioSpectral
    case audioProsody
    case audioSilenceBreath
    case voiceClassifier
    case textAiStyle
    case textFraud
    case ensembleAI
    case unattributed
}

public struct ScoreEngineSnapshot: Sendable {
    public let rollingScore: Int
    public let threshold: Int
    public let didCrossThreshold: Bool
    public let alertTriggered: Bool
}

public struct ScoreEngineDebugSnapshot: Sendable {
    public let rollingScore: Int
    public let threshold: Int
    public let alertTriggered: Bool
    public let sampleCount: Int
    public let perSourceScores: [ScoreSource: Int]
    public let perSourceSampleCounts: [ScoreSource: Int]
}

public struct ScoreContributionDebugEntry: Sendable {
    public let source: ScoreSource
    public let score: Int
    public let samples: Int
}

/// Rolling score accumulator used by the analyzer pipeline.
///
/// Behavior:
/// - Stores timestamped score deltas inside a rolling window.
/// - Trims expired entries on every mutation/read.
/// - Fires threshold crossing once per call (`one-alert-per-call`).
/// - Resets fully on call teardown.
public final class ScoreEngine {

    private struct Sample: Sendable {
        let wallClockMs: UInt64
        let delta: Int
        let source: ScoreSource
    }

    private var samples: [Sample] = []
    private var rollingScore = 0
    private var alertTriggered = false
    private var perSourceScores: [ScoreSource: Int] = [:]
    private var perSourceSampleCounts: [ScoreSource: Int] = [:]

    public let threshold: Int
    public let windowMs: UInt64

    public init(threshold: Int = 24, windowMs: UInt64 = 30_000) {
        self.threshold = max(1, threshold)
        self.windowMs = max(1_000, windowMs)
    }

    public func reset() {
        samples.removeAll(keepingCapacity: true)
        rollingScore = 0
        alertTriggered = false
        perSourceScores.removeAll(keepingCapacity: true)
        perSourceSampleCounts.removeAll(keepingCapacity: true)
    }

    @discardableResult
    public func ingest(delta: Int, wallClockMs: UInt64) -> ScoreEngineSnapshot {
        ingest(delta: delta, source: .unattributed, wallClockMs: wallClockMs)
    }

    @discardableResult
    public func ingest(delta: Int, source: ScoreSource, wallClockMs: UInt64) -> ScoreEngineSnapshot {
        trimExpired(nowMs: wallClockMs)

        if delta != 0 {
            samples.append(Sample(wallClockMs: wallClockMs, delta: delta, source: source))
            rollingScore = max(0, rollingScore + delta)
            perSourceScores[source, default: 0] += delta
            perSourceSampleCounts[source, default: 0] += 1
        }

        let crossed = !alertTriggered && rollingScore >= threshold
        if crossed {
            alertTriggered = true
        }

        return ScoreEngineSnapshot(
            rollingScore: rollingScore,
            threshold: threshold,
            didCrossThreshold: crossed,
            alertTriggered: alertTriggered
        )
    }

    public func currentSnapshot(nowMs: UInt64) -> ScoreEngineSnapshot {
        trimExpired(nowMs: nowMs)
        return ScoreEngineSnapshot(
            rollingScore: rollingScore,
            threshold: threshold,
            didCrossThreshold: false,
            alertTriggered: alertTriggered
        )
    }

    public func currentDebugSnapshot(nowMs: UInt64) -> ScoreEngineDebugSnapshot {
        trimExpired(nowMs: nowMs)
        return ScoreEngineDebugSnapshot(
            rollingScore: rollingScore,
            threshold: threshold,
            alertTriggered: alertTriggered,
            sampleCount: samples.count,
            perSourceScores: compactedScores(),
            perSourceSampleCounts: compactedCounts()
        )
    }

    public func scoreContributionEntries(nowMs: UInt64) -> [ScoreContributionDebugEntry] {
        trimExpired(nowMs: nowMs)
        var entries: [ScoreContributionDebugEntry] = []
        for source in ScoreSource.allCases {
            let score = perSourceScores[source] ?? 0
            let samples = perSourceSampleCounts[source] ?? 0
            guard score != 0 || samples > 0 else { continue }
            entries.append(
                ScoreContributionDebugEntry(
                    source: source,
                    score: score,
                    samples: samples
                )
            )
        }
        return entries.sorted { lhs, rhs in
            if lhs.score == rhs.score {
                return lhs.source.rawValue < rhs.source.rawValue
            }
            return lhs.score > rhs.score
        }
    }

    public func rollingScore(for sources: [ScoreSource], nowMs: UInt64) -> Int {
        trimExpired(nowMs: nowMs)
        var total = 0
        for source in sources {
            total += perSourceScores[source] ?? 0
        }
        return max(0, total)
    }

    public func remainingBudget(
        for sources: [ScoreSource],
        maxShareOfThreshold: Double,
        nowMs: UInt64
    ) -> Int {
        let clampedShare = min(1.0, max(0.0, maxShareOfThreshold))
        let maxBudget = Int((Double(threshold) * clampedShare).rounded(.down))
        let used = rollingScore(for: sources, nowMs: nowMs)
        return max(0, maxBudget - used)
    }

    private func trimExpired(nowMs: UInt64) {
        guard !samples.isEmpty else { return }
        let minTime = nowMs > windowMs ? (nowMs - windowMs) : 0
        var trimCount = 0
        var trimDelta = 0
        var trimPerSource: [ScoreSource: Int] = [:]
        var trimCountPerSource: [ScoreSource: Int] = [:]
        for sample in samples {
            if sample.wallClockMs < minTime {
                trimCount += 1
                trimDelta += sample.delta
                trimPerSource[sample.source, default: 0] += sample.delta
                trimCountPerSource[sample.source, default: 0] += 1
            } else {
                break
            }
        }
        if trimCount > 0 {
            samples.removeFirst(trimCount)
            rollingScore = max(0, rollingScore - trimDelta)
            for (source, delta) in trimPerSource {
                let updated = (perSourceScores[source] ?? 0) - delta
                if updated == 0 {
                    perSourceScores.removeValue(forKey: source)
                } else {
                    perSourceScores[source] = updated
                }
            }
            for (source, count) in trimCountPerSource {
                let updated = (perSourceSampleCounts[source] ?? 0) - count
                if updated <= 0 {
                    perSourceSampleCounts.removeValue(forKey: source)
                } else {
                    perSourceSampleCounts[source] = updated
                }
            }
        }
    }

    private func compactedScores() -> [ScoreSource: Int] {
        var output: [ScoreSource: Int] = [:]
        for source in ScoreSource.allCases {
            let value = perSourceScores[source] ?? 0
            if value != 0 {
                output[source] = value
            }
        }
        return output
    }

    private func compactedCounts() -> [ScoreSource: Int] {
        var output: [ScoreSource: Int] = [:]
        for source in ScoreSource.allCases {
            let value = perSourceSampleCounts[source] ?? 0
            if value > 0 {
                output[source] = value
            }
        }
        return output
    }
}
