import Foundation

public struct TranscriptionWindow: Sendable {
    public let startMs: UInt64
    public let endMs: UInt64
    public let sampleRateHz: Int
    public let samples: [Float]
    public let rmsEnergy: Float
}

/// Sliding PCM window assembly for streaming transcription.
/// Keeps ingestion lightweight and deterministic for non-blocking analyzer paths.
public final class TranscriptionBuffer {
    private let queue = DispatchQueue(label: "com.hackathon.transcription.buffer")

    private let sampleRateHz: Int
    private let windowSamples: Int
    private let hopSamples: Int
    private let minimumRms: Float

    private var pendingSamples: [Float] = []
    private var nextWindowStartMs: UInt64?

    public init(
        sampleRateHz: Int = 16_000,
        windowMs: UInt64 = 4_000,
        hopMs: UInt64 = 2_000,
        minimumRms: Float = 0.008
    ) {
        self.sampleRateHz = sampleRateHz
        self.windowSamples = Int((UInt64(sampleRateHz) * windowMs) / 1_000)
        self.hopSamples = Int((UInt64(sampleRateHz) * hopMs) / 1_000)
        self.minimumRms = minimumRms
    }

    public func append(chunk: AnalysisPCMChunk) -> [TranscriptionWindow] {
        queue.sync {
            if nextWindowStartMs == nil {
                nextWindowStartMs = chunk.timestampMs
            }

            // Normalize Int16 PCM to [-1, 1] float samples for transcription backends.
            let floatSamples: [Float] = chunk.samples.map { sample in
                Float(sample) / Float(Int16.max)
            }
            pendingSamples.append(contentsOf: floatSamples)

            var ready: [TranscriptionWindow] = []
            while pendingSamples.count >= windowSamples {
                let windowSamplesArray = Array(pendingSamples.prefix(windowSamples))
                let rms = rootMeanSquare(windowSamplesArray)

                let startMs = nextWindowStartMs ?? chunk.timestampMs
                let endMs = startMs + UInt64((windowSamples * 1_000) / sampleRateHz)

                if rms >= minimumRms {
                    ready.append(
                        TranscriptionWindow(
                            startMs: startMs,
                            endMs: endMs,
                            sampleRateHz: sampleRateHz,
                            samples: windowSamplesArray,
                            rmsEnergy: rms
                        )
                    )
                }

                // Sliding hop keeps overlap while bounding memory growth.
                let dropCount = min(hopSamples, pendingSamples.count)
                pendingSamples.removeFirst(dropCount)
                nextWindowStartMs = startMs + UInt64((dropCount * 1_000) / sampleRateHz)
            }
            return ready
        }
    }

    public func reset() {
        queue.sync {
            pendingSamples.removeAll(keepingCapacity: false)
            nextWindowStartMs = nil
        }
    }

    private func rootMeanSquare(_ samples: [Float]) -> Float {
        guard !samples.isEmpty else {
            return 0
        }
        let sumSquares = samples.reduce(Float(0)) { partial, sample in
            partial + (sample * sample)
        }
        return sqrt(sumSquares / Float(samples.count))
    }
}
