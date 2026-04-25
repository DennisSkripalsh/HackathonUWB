//
//  PCMWAVEncoder.swift
//  testProject2
//
//  Encodes mono Float32 PCM samples into a 16-bit PCM WAV blob suitable for
//  multipart upload to the ElevenLabs classifier.
//

import Foundation

enum PCMWAVEncoder {
    static func encodeFloat32ToInt16WAV(pcm: [Float], sampleRate: Int) -> Data {
        let bitsPerSample: UInt16 = 16
        let channels: UInt16 = 1
        let blockAlign: UInt16 = channels * (bitsPerSample / 8)
        let byteRate: UInt32 = UInt32(sampleRate) * UInt32(blockAlign)
        let dataSize: UInt32 = UInt32(pcm.count) * UInt32(blockAlign)
        let chunkSize: UInt32 = 36 + dataSize

        var data = Data()
        data.reserveCapacity(44 + Int(dataSize))

        data.append("RIFF".data(using: .ascii)!)
        data.appendLE(chunkSize)
        data.append("WAVE".data(using: .ascii)!)
        data.append("fmt ".data(using: .ascii)!)
        data.appendLE(UInt32(16))      // fmt sub-chunk size
        data.appendLE(UInt16(1))       // PCM format
        data.appendLE(channels)
        data.appendLE(UInt32(sampleRate))
        data.appendLE(byteRate)
        data.appendLE(blockAlign)
        data.appendLE(bitsPerSample)
        data.append("data".data(using: .ascii)!)
        data.appendLE(dataSize)

        for sample in pcm {
            let clamped = max(-1.0, min(1.0, sample))
            let s = Int16((clamped * 32767.0).rounded())
            data.appendLE(s)
        }

        return data
    }
}

private extension Data {
    mutating func appendLE<T: FixedWidthInteger>(_ value: T) {
        var v = value.littleEndian
        Swift.withUnsafeBytes(of: &v) { self.append(contentsOf: $0) }
    }
}
