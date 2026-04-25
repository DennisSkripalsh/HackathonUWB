import Foundation

public struct ScoreEngineSnapshot: Sendable {
    public let rollingScore: Int
    public let threshold: Int
    public let didCrossThreshold: Bool
    public let alertTriggered: Bool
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
    }

    private var samples: [Sample] = []
    private var rollingScore = 0
    private var alertTriggered = false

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
    }

    @discardableResult
    public func ingest(delta: Int, wallClockMs: UInt64) -> ScoreEngineSnapshot {
        trimExpired(nowMs: wallClockMs)

        if delta != 0 {
            samples.append(Sample(wallClockMs: wallClockMs, delta: delta))
            rollingScore = max(0, rollingScore + delta)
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

    private func trimExpired(nowMs: UInt64) {
        guard !samples.isEmpty else { return }
        let minTime = nowMs > windowMs ? (nowMs - windowMs) : 0
        var trimCount = 0
        var trimDelta = 0
        for sample in samples {
            if sample.wallClockMs < minTime {
                trimCount += 1
                trimDelta += sample.delta
            } else {
                break
            }
        }
        if trimCount > 0 {
            samples.removeFirst(trimCount)
            rollingScore = max(0, rollingScore - trimDelta)
        }
    }
}
