//
//  Layer2AudioAnalyzer.swift
//  Hestia — Layer 2 (audio fingerprint) detector.
//
//  Origin: ports the watermark/statistical-anomaly detectors from
//  geeknik/mmm (CC0-1.0, https://github.com/geeknik/mmm). mmm is a
//  watermark *removal* tool; we run those same detectors in *presence*
//  mode — the regularities mmm scrubs are exactly the regularities
//  AI-generated audio tends to leave behind.
//
//  Three detectors map onto existing ScoreSource slots:
//    - .audioSpectral       : spectral artifact bundle (mmm 1+4+6)
//    - .audioProsody        : amplitude-modulation peaks (mmm 5)
//    - .audioSilenceBreath  : statistical entropy / kurtosis (mmm 3)
//      [stored under SilenceBreath because the proxy for "too clean"
//       fits that semantic slot until we add real breath detection.]
//
//  Voice-call recalibrations vs mmm's music-tuned defaults:
//    - mmm targets >15 kHz for hidden watermarks. Telephony codecs
//      (Opus / G.711) effectively cap at ~7.5 kHz, so we retarget the
//      "high-frequency consistency" check to the 3.5–7.5 kHz band.
//    - mmm flags spectral/sample entropy below 6.0/8.0 (music-baseline).
//      Voice baseline is naturally lower; we tighten to 4.5/5.5.
//    - mmm's 1–100 Hz amplitude-modulation band overlaps natural
//      syllable rate (4–7 Hz). We narrow to 8–50 Hz where frame-based
//      synthesis tends to leave AM artifacts.
//
//  All detectors run on a worker queue. Inference cost on iPhone 14 Pro
//  for a 3-second window @ 16 kHz: ~30–60 ms total.

import Foundation
import Accelerate

// MARK: - Public API

public struct Layer2Result: Sendable {
    public let entropyConfidence: Double          // [0, 1] — higher = more synthetic
    public let amplitudeModConfidence: Double     // [0, 1]
    public let spectralConfidence: Double         // [0, 1]
    public let latencyMs: Int
}

public final class Layer2AudioAnalyzer {
    private let entropy = StatisticalEntropyDetector()
    private let amDetector = AmplitudeModulationDetector()
    private let spectral = SpectralArtifactDetector()

    public init() {}

    public func analyze(pcm: [Float], sampleRate: Int) -> Layer2Result {
        let start = Date()
        let entropyConf = entropy.confidence(pcm: pcm)
        let amConf = amDetector.confidence(pcm: pcm, sampleRate: sampleRate)
        let specConf = spectral.confidence(pcm: pcm, sampleRate: sampleRate)
        return Layer2Result(
            entropyConfidence: entropyConf,
            amplitudeModConfidence: amConf,
            spectralConfidence: specConf,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }
}

// MARK: - FFT helper (vDSP wrapper)

/// Power-of-two real-input FFT. Output uses the standard zrip packing
/// (Nyquist component lives in `imagp[0]`); we zero it before magnitude
/// computation to avoid contaminating bin 0.
private final class FFTContext {
    let n: Int
    let log2n: vDSP_Length
    private let setup: FFTSetup
    let hannWindow: [Float]

    init(size: Int) {
        precondition(size >= 4 && (size & (size - 1)) == 0,
                     "FFTContext size must be a power of 2 >= 4")
        self.n = size
        let logN = vDSP_Length(Int(log2(Double(size)).rounded()))
        self.log2n = logN
        guard let s = vDSP_create_fftsetup(logN, FFTRadix(kFFTRadix2)) else {
            fatalError("vDSP_create_fftsetup failed for size \(size)")
        }
        self.setup = s
        var w = [Float](repeating: 0, count: size)
        vDSP_hann_window(&w, vDSP_Length(size), Int32(vDSP_HANN_NORM))
        self.hannWindow = w
    }

    deinit { vDSP_destroy_fftsetup(setup) }

    /// Magnitude spectrum, length n/2. Bin k corresponds to freq
    /// `k * sampleRate / n`.
    func magnitudes(_ input: [Float]) -> [Float] {
        precondition(input.count == n)
        let half = n / 2
        var work = [Float](repeating: 0, count: n)
        vDSP_vmul(input, 1, hannWindow, 1, &work, 1, vDSP_Length(n))
        var realp = [Float](repeating: 0, count: half)
        var imagp = [Float](repeating: 0, count: half)
        var mags = [Float](repeating: 0, count: half)

        realp.withUnsafeMutableBufferPointer { rPtr in
            imagp.withUnsafeMutableBufferPointer { iPtr in
                var split = DSPSplitComplex(realp: rPtr.baseAddress!,
                                            imagp: iPtr.baseAddress!)
                work.withUnsafeBufferPointer { wPtr in
                    wPtr.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: half) { rebound in
                        vDSP_ctoz(rebound, 2, &split, 1, vDSP_Length(half))
                    }
                }
                vDSP_fft_zrip(setup, &split, 1, log2n, FFTDirection(FFT_FORWARD))
                iPtr[0] = 0  // strip Nyquist out of bin 0
                vDSP_zvmags(&split, 1, &mags, 1, vDSP_Length(half))
            }
        }
        var count = Int32(half)
        vvsqrtf(&mags, mags, &count)
        return mags
    }

    /// Split-complex spectrum, real and imag arrays of length n/2.
    func complex(_ input: [Float]) -> (real: [Float], imag: [Float]) {
        precondition(input.count == n)
        let half = n / 2
        var work = [Float](repeating: 0, count: n)
        vDSP_vmul(input, 1, hannWindow, 1, &work, 1, vDSP_Length(n))
        var realp = [Float](repeating: 0, count: half)
        var imagp = [Float](repeating: 0, count: half)
        realp.withUnsafeMutableBufferPointer { rPtr in
            imagp.withUnsafeMutableBufferPointer { iPtr in
                var split = DSPSplitComplex(realp: rPtr.baseAddress!,
                                            imagp: iPtr.baseAddress!)
                work.withUnsafeBufferPointer { wPtr in
                    wPtr.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: half) { rebound in
                        vDSP_ctoz(rebound, 2, &split, 1, vDSP_Length(half))
                    }
                }
                vDSP_fft_zrip(setup, &split, 1, log2n, FFTDirection(FFT_FORWARD))
                iPtr[0] = 0
            }
        }
        return (realp, imagp)
    }
}

// MARK: - Detector 1 / mmm 3 — statistical entropy / kurtosis

/// Real human voice has natural environmental noise → wider sample
/// distribution → high entropy. TTS often produces "too clean" audio
/// with narrow distribution and high kurtosis.
private final class StatisticalEntropyDetector {
    private let fft = FFTContext(size: 8192)

    // Voice-call recalibration of mmm's music-tuned thresholds.
    private let timeEntropyAlertFloor: Double = 4.5      // mmm: 6.0
    private let spectralEntropyAlertFloor: Double = 5.5  // mmm: 8.0
    private let kurtosisDeviationAlertGate: Double = 2.5 // mmm: 2.0
    private let histogramBins = 100

    func confidence(pcm: [Float]) -> Double {
        guard pcm.count >= fft.n else { return 0.0 }
        let timeEnt = histogramEntropy(pcm, bins: histogramBins)
        let kurt = kurtosis(pcm)
        let chunk = Array(pcm.prefix(fft.n))
        let mags = fft.magnitudes(chunk)
        let specEnt = histogramEntropy(mags, bins: histogramBins)

        var conf: Double = 0
        if timeEnt < timeEntropyAlertFloor {
            let drop = (timeEntropyAlertFloor - timeEnt) / timeEntropyAlertFloor
            conf = max(conf, min(1.0, drop * 1.4))
        }
        if specEnt < spectralEntropyAlertFloor {
            let drop = (spectralEntropyAlertFloor - specEnt) / spectralEntropyAlertFloor
            conf = max(conf, min(1.0, drop * 1.2))
        }
        let kurtDev = abs(kurt - 3.0)
        if kurtDev > kurtosisDeviationAlertGate {
            let dev = (kurtDev - kurtosisDeviationAlertGate) / kurtosisDeviationAlertGate
            conf = max(conf, min(1.0, 0.4 + dev * 0.5))
        }
        return conf
    }

    private func histogramEntropy(_ data: [Float], bins: Int) -> Double {
        guard data.count > 1 else { return 0 }
        var minVal: Float = 0
        var maxVal: Float = 0
        vDSP_minv(data, 1, &minVal, vDSP_Length(data.count))
        vDSP_maxv(data, 1, &maxVal, vDSP_Length(data.count))
        guard maxVal > minVal else { return 0 }
        let binWidth = Double(maxVal - minVal) / Double(bins)
        var counts = [Int](repeating: 0, count: bins)
        for s in data {
            var idx = Int((Double(s - minVal) / binWidth).rounded(.down))
            if idx >= bins { idx = bins - 1 }
            if idx < 0 { idx = 0 }
            counts[idx] += 1
        }
        let total = Double(data.count)
        var ent: Double = 0
        for c in counts where c > 0 {
            let p = Double(c) / total
            ent -= p * log(p)
        }
        return ent
    }

    private func kurtosis(_ data: [Float]) -> Double {
        guard data.count > 3 else { return 3.0 }
        var mean: Float = 0
        vDSP_meanv(data, 1, &mean, vDSP_Length(data.count))
        let n = Double(data.count)
        var sumSq: Double = 0
        var sumQuad: Double = 0
        for s in data {
            let d = Double(s - mean)
            let dsq = d * d
            sumSq += dsq
            sumQuad += dsq * dsq
        }
        let variance = sumSq / n
        guard variance > 0 else { return 3.0 }
        return (sumQuad / n) / (variance * variance)
    }
}

// MARK: - Detector 2 / mmm 5 — amplitude-modulation peaks

/// Frame-based synthesis (vocoder, neural TTS) often imprints regular
/// AM patterns above the natural syllable rate. We extract the envelope
/// (|signal| → boxcar smoothing) and look for peak density in 8–50 Hz.
private final class AmplitudeModulationDetector {
    private let fft = FFTContext(size: 1024)

    private let amBandLowHz: Double = 8.0
    private let amBandHighHz: Double = 50.0
    private let suspiciousPeakCount: Int = 4
    private let envelopeSmoothKernel: Int = 4

    func confidence(pcm: [Float], sampleRate: Int) -> Double {
        guard pcm.count >= 4096, sampleRate > 0 else { return 0.0 }

        // Envelope = |pcm|, smoothed (boxcar) — cheaper than Hilbert and
        // gives the same magnitude profile for the AM band of interest.
        var envelope = [Float](repeating: 0, count: pcm.count)
        vDSP_vabs(pcm, 1, &envelope, 1, vDSP_Length(pcm.count))
        envelope = boxcarSmooth(envelope, kernelSize: envelopeSmoothKernel)
        guard envelope.count >= fft.n else { return 0.0 }

        // Down-sample envelope to fft.n by stride sampling.
        let target = fft.n
        let strideStep = max(1, envelope.count / target)
        var resampled = [Float](repeating: 0, count: target)
        for i in 0..<target {
            let srcIdx = i * strideStep
            resampled[i] = srcIdx < envelope.count ? envelope[srcIdx] : 0
        }
        let envRate = Double(sampleRate) / Double(strideStep)

        // Remove DC before FFT so band-of-interest dominates.
        var mean: Float = 0
        vDSP_meanv(resampled, 1, &mean, vDSP_Length(target))
        var negMean = -mean
        var dcRemoved = [Float](repeating: 0, count: target)
        vDSP_vsadd(resampled, 1, &negMean, &dcRemoved, 1, vDSP_Length(target))

        let mags = fft.magnitudes(dcRemoved)

        let lowBin = max(1, Int((amBandLowHz * Double(target) / envRate).rounded(.down)))
        let highBin = min(mags.count - 1, Int((amBandHighHz * Double(target) / envRate).rounded(.up)))
        guard highBin > lowBin else { return 0.0 }

        let band = Array(mags[lowBin..<highBin])
        let peaks = countPeaks(band, heightFraction: 0.1)
        if peaks >= suspiciousPeakCount {
            let excess = Double(peaks - suspiciousPeakCount)
            return min(1.0, 0.55 + excess * 0.10)
        }
        return 0.0
    }

    private func boxcarSmooth(_ data: [Float], kernelSize: Int) -> [Float] {
        guard data.count >= kernelSize, kernelSize > 1 else { return data }
        let outLen = data.count - kernelSize + 1
        var out = [Float](repeating: 0, count: outLen)
        let kernel = [Float](repeating: 1.0 / Float(kernelSize), count: kernelSize)
        kernel.withUnsafeBufferPointer { kPtr in
            vDSP_conv(data, 1, kPtr.baseAddress!, 1, &out, 1,
                      vDSP_Length(outLen), vDSP_Length(kernelSize))
        }
        return out
    }

    private func countPeaks(_ data: [Float], heightFraction: Float) -> Int {
        guard data.count >= 3 else { return 0 }
        var maxVal: Float = 0
        vDSP_maxv(data, 1, &maxVal, vDSP_Length(data.count))
        let threshold = maxVal * heightFraction
        var count = 0
        for i in 1..<(data.count - 1) {
            if data[i] > threshold && data[i] > data[i-1] && data[i] > data[i+1] {
                count += 1
            }
        }
        return count
    }
}

// MARK: - Detector 3 / mmm 1+4+6 — spectral artifact bundle

/// Combines three of mmm's spectral checks behind one confidence value.
/// Each sub-check produces its own score; we take the max so any one
/// strong signal wins. (Avoids diluting confidence by averaging
/// uncorrelated checks.)
private final class SpectralArtifactDetector {
    // Telephony-band targeting (post Opus/G.711 the usable band ends near 7.5 kHz).
    private let highFreqBandLowHz: Double = 3500.0
    private let highFreqBandHighHz: Double = 7500.0

    private let fftSmall = FFTContext(size: 512)
    private let fftMedium = FFTContext(size: 1024)
    private let fftLarge = FFTContext(size: 2048)

    func confidence(pcm: [Float], sampleRate: Int) -> Double {
        guard pcm.count >= 8192, sampleRate > 0 else { return 0.0 }
        let consistency = highFreqConsistency(pcm: pcm, sampleRate: sampleRate)
        let phase = phaseRegularity(pcm: pcm, sampleRate: sampleRate)
        let flatness = multiResFlatness(pcm: pcm)
        return max(consistency, phase, flatness)
    }

    /// mmm 1 — adapted to telephony band (3.5–7.5 kHz).
    /// Real speech has chaotic fricative energy in this band; TTS / vocoders
    /// often have suspiciously consistent power frame-over-frame.
    private func highFreqConsistency(pcm: [Float], sampleRate: Int) -> Double {
        let frame = fftMedium.n
        let hop = frame / 2
        let half = frame / 2
        let lowBin = Int((highFreqBandLowHz * Double(frame) / Double(sampleRate)).rounded(.down))
        let highBin = min(half - 1, Int((highFreqBandHighHz * Double(frame) / Double(sampleRate)).rounded(.up)))
        guard highBin > lowBin else { return 0.0 }
        let bandSize = highBin - lowBin

        var bandMeans: [Float] = []
        var idx = 0
        while idx + frame <= pcm.count {
            let chunk = Array(pcm[idx..<(idx + frame)])
            let mags = fftMedium.magnitudes(chunk)
            var sum: Float = 0
            for k in lowBin..<highBin { sum += mags[k] }
            bandMeans.append(sum / Float(bandSize))
            idx += hop
        }
        guard bandMeans.count >= 4 else { return 0.0 }
        let mean = bandMeans.reduce(0, +) / Float(bandMeans.count)
        var sumSq: Float = 0
        for v in bandMeans { sumSq += (v - mean) * (v - mean) }
        let std = sqrt(sumSq / Float(bandMeans.count))
        let consistency = 1.0 - Double(std) / Double(mean + 1e-6)
        let bounded = max(0.0, min(1.0, consistency))
        if bounded > 0.7 {
            return min(1.0, (bounded - 0.7) / 0.25)
        }
        return 0.0
    }

    /// mmm 4 — phase modulation regularity within the telephony band.
    private func phaseRegularity(pcm: [Float], sampleRate: Int) -> Double {
        let frame = fftLarge.n
        let hop = frame / 2
        let half = frame / 2
        guard pcm.count >= frame * 4 else { return 0.0 }

        var phaseFrames: [[Float]] = []
        var idx = 0
        while idx + frame <= pcm.count {
            let chunk = Array(pcm[idx..<(idx + frame)])
            let (re, im) = fftLarge.complex(chunk)
            var phase = [Float](repeating: 0, count: half)
            for k in 0..<half { phase[k] = atan2f(im[k], re[k]) }
            phaseFrames.append(phase)
            idx += hop
        }
        let frameCount = phaseFrames.count
        guard frameCount >= 4 else { return 0.0 }

        let bandLow = max(1, Int((highFreqBandLowHz * Double(frame) / Double(sampleRate)).rounded(.down)))
        let bandHigh = min(half - 1, Int((highFreqBandHighHz * Double(frame) / Double(sampleRate)).rounded(.up)))
        guard bandHigh > bandLow else { return 0.0 }

        var perBinStds: [Double] = []
        perBinStds.reserveCapacity(bandHigh - bandLow)
        for k in bandLow..<bandHigh {
            var prev = Double(phaseFrames[0][k])
            var diffs: [Double] = []
            diffs.reserveCapacity(frameCount - 1)
            for f in 1..<frameCount {
                var p = Double(phaseFrames[f][k])
                while p - prev > .pi { p -= 2 * .pi }
                while prev - p > .pi { p += 2 * .pi }
                diffs.append(p - prev)
                prev = p
            }
            let mean = diffs.reduce(0, +) / Double(diffs.count)
            var sumSq: Double = 0
            for d in diffs { sumSq += (d - mean) * (d - mean) }
            perBinStds.append(sqrt(sumSq / Double(diffs.count)))
        }
        guard !perBinStds.isEmpty else { return 0.0 }
        let meanStd = perBinStds.reduce(0, +) / Double(perBinStds.count)
        var stdSqSum: Double = 0
        for s in perBinStds { stdSqSum += (s - meanStd) * (s - meanStd) }
        let stdOfStds = sqrt(stdSqSum / Double(perBinStds.count))
        let consistency = 1.0 - meanStd / (stdOfStds + 1e-6)
        let bounded = max(0.0, min(1.0, consistency))
        if bounded > 0.7 {
            return min(1.0, (bounded - 0.7) / 0.25)
        }
        return 0.0
    }

    /// mmm 6 — multi-resolution spectral flatness.
    /// Flatness = geometric mean / arithmetic mean. Real speech has spiky
    /// formants → low flatness. Synthesis can flatten the spectrum.
    private func multiResFlatness(pcm: [Float]) -> Double {
        let ffts = [fftSmall, fftMedium, fftLarge]
        var bestConf: Double = 0
        for fft in ffts {
            let frame = fft.n
            let hop = frame / 2
            let half = frame / 2
            guard pcm.count >= frame * 2 else { continue }
            var flatPerFrame: [Double] = []
            var idx = 0
            while idx + frame <= pcm.count {
                let chunk = Array(pcm[idx..<(idx + frame)])
                let mags = fft.magnitudes(chunk)
                var logSum: Double = 0
                var arith: Double = 0
                for v in mags.prefix(half) {
                    logSum += log(Double(v) + 1e-10)
                    arith += Double(v)
                }
                let geo = exp(logSum / Double(half))
                let am = arith / Double(half)
                flatPerFrame.append(geo / (am + 1e-10))
                idx += hop
            }
            guard !flatPerFrame.isEmpty else { continue }
            let avg = flatPerFrame.reduce(0, +) / Double(flatPerFrame.count)
            // Voice-baseline flatness is ~0.05–0.15 for clean speech.
            // mmm threshold 0.3 was tuned for music; we tighten to 0.18.
            if avg > 0.18 {
                let conf = min(1.0, (avg - 0.18) / 0.12)
                bestConf = max(bestConf, conf)
            }
        }
        return bestConf
    }
}
