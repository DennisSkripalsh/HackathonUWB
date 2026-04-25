//
//  ElevenLabsClassifierClient.swift
//  testProject2
//
//  Layer 1 — calls ElevenLabs' AI Speech Classifier endpoint.
//  Endpoint: POST https://api.elevenlabs.io/v1/moderation/ai-speech-classification
//
//  This is the same unauthenticated endpoint the public web tool at
//  elevenlabs.io/ai-speech-classifier hits. It accepts a multipart/form-data
//  POST with a single `file` field, with Origin/Referer set to elevenlabs.io.
//  Response shape: {"probability": Double}  (0.0 = human, 1.0 = AI-generated)
//

import Foundation

public struct ElevenLabsClassifierResult {
    public let probability: Double
    public let latencyMs: Int
}

public enum ElevenLabsClassifierError: Error, LocalizedError {
    case invalidResponse
    case httpError(statusCode: Int, body: String)
    case decodeError(body: String)

    public var errorDescription: String? {
        switch self {
        case .invalidResponse:
            return "Non-HTTP response from ElevenLabs"
        case .httpError(let code, let body):
            return "ElevenLabs HTTP \(code): \(body)"
        case .decodeError(let body):
            return "Failed to decode ElevenLabs response: \(body)"
        }
    }
}

public final class ElevenLabsClassifierClient {
    public static let endpoint = URL(string: "https://api.elevenlabs.io/v1/moderation/ai-speech-classification")!

    private let session: URLSession

    public init(timeout: TimeInterval = 8.0) {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout * 2
        self.session = URLSession(configuration: config)
    }

    public func classify(
        wavData: Data,
        filename: String = "audio.wav",
        contentType: String = "audio/wav"
    ) async throws -> ElevenLabsClassifierResult {
        let start = Date()
        let boundary = "----WebKitFormBoundary" + Self.randomBoundarySuffix()

        var request = URLRequest(url: Self.endpoint)
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.setValue("https://elevenlabs.io", forHTTPHeaderField: "Origin")
        request.setValue("https://elevenlabs.io/", forHTTPHeaderField: "Referer")
        request.setValue("*/*", forHTTPHeaderField: "Accept")

        var body = Data()
        body.append("--\(boundary)\r\n")
        body.append("Content-Disposition: form-data; name=\"file\"; filename=\"\(filename)\"\r\n")
        body.append("Content-Type: \(contentType)\r\n\r\n")
        body.append(wavData)
        body.append("\r\n--\(boundary)--\r\n")
        request.httpBody = body

        let (data, response) = try await session.data(for: request)

        guard let http = response as? HTTPURLResponse else {
            throw ElevenLabsClassifierError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw ElevenLabsClassifierError.httpError(
                statusCode: http.statusCode,
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }

        struct Wire: Decodable { let probability: Double }
        guard let decoded = try? JSONDecoder().decode(Wire.self, from: data) else {
            throw ElevenLabsClassifierError.decodeError(
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }

        return ElevenLabsClassifierResult(
            probability: decoded.probability,
            latencyMs: Int(Date().timeIntervalSince(start) * 1000)
        )
    }

    private static func randomBoundarySuffix() -> String {
        let alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        return String((0..<16).map { _ in alphabet.randomElement()! })
    }
}

private extension Data {
    mutating func append(_ string: String) {
        if let data = string.data(using: .utf8) {
            append(data)
        }
    }
}
