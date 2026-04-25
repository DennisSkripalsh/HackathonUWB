import Foundation

public enum WhisperModelVariant: String, Sendable {
    case tinyEn = "tiny.en"
    case baseEn = "base.en"
}

/// Demo-safe defaults for text pipeline behavior.
/// Text lane remains secondary to core audio scoring.
public enum TextPipelineRuntimeConfig {
    public static let textPipelineEnabled: Bool = true
    public static let whisperModelVariant: WhisperModelVariant = .tinyEn
    public static let textAiWeight: Double = 0.45
    public static let textFraudWeight: Double = 0.65
}
