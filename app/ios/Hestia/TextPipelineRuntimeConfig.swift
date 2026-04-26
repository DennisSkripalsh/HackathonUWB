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
    public static let textAiWeight: Double = 0.30
    public static let textFraudWeight: Double = 0.45
    public static let maxTextScoreShareOfThreshold: Double = 0.35
    public static let maxTextScoreShareUnderLoad: Double = 0.20
    /// Gemma-first inference is optional; if assets/runtime are missing, system falls back safely.
    public static let gemmaEnabled: Bool = true
    /// If true, stores raw Gemma JSON in debug evidence (never required for demo).
    public static let debugGemmaRawJson: Bool = false
    public static let analyzerMaxQueueDepth: Int = 256
    public static let analyzerMaxWorkers: Int = 2
    public static let analyzerMaxInFlightTextWindows: Int = 16
    public static let analyzerEmitEveryNChunks: Int = 8
    public static let analyzerOverloadQueueShare: Double = 0.75
    public static let analyzerOverloadTextWindowShare: Double = 0.75
    public static let analyzerOverloadDropCount: Int = 12
    public static let debugScoreSnapshotsEnabled: Bool = true
    public static let debugScoreSnapshotEveryNEmits: Int = 4
    public static let minRiskEvidenceProbability: Double = 0.45
    public static let highRiskEvidenceProbability: Double = 0.65
}
