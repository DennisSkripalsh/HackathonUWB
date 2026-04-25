export const textPipelineConfig = {
  textPipelineEnabled: true,
  whisperModelVariant: 'tiny.en' as 'tiny.en' | 'base.en',
  textAiWeight: 0.45,
  textFraudWeight: 0.65,
  // Keep text lane secondary for demo reliability.
  maxTextLaneContributionPct: 35,
} as const;
