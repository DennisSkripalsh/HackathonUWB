type WhisperVariant = 'tiny.en' | 'base.en';

export const textPipelineDefaults = {
  textPipelineEnabled: true,
  whisperModelVariant: 'tiny.en' as WhisperVariant,
  textAiWeight: 0.3,
  textFraudWeight: 0.45,
  maxTextLaneContributionPct: 35,
  minVisibleTextRiskProb: 0.2,
  elevatedTextRiskProb: 0.45,
  highTextRiskProb: 0.7,
};

function readEnv(name: string): string | undefined {
  const raw = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env?.[name];
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function readBool(
  names: string[],
  fallback: boolean,
): { value: boolean; source: string } {
  for (const name of names) {
    const raw = readEnv(name);
    if (!raw) continue;
    if (raw === '1' || raw.toLowerCase() === 'true') {
      return { value: true, source: name };
    }
    if (raw === '0' || raw.toLowerCase() === 'false') {
      return { value: false, source: name };
    }
  }
  return { value: fallback, source: 'default' };
}

function readNumber(
  names: string[],
  fallback: number,
): { value: number; source: string } {
  for (const name of names) {
    const raw = readEnv(name);
    if (!raw) continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return { value: parsed, source: name };
    }
  }
  return { value: fallback, source: 'default' };
}

function readVariant(
  names: string[],
  fallback: WhisperVariant,
): { value: WhisperVariant; source: string } {
  for (const name of names) {
    const raw = readEnv(name);
    if (!raw) continue;
    if (raw === 'tiny.en' || raw === 'base.en') {
      return { value: raw, source: name };
    }
  }
  return { value: fallback, source: 'default' };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const enabled = readBool(
  ['TEXT_PIPELINE_ENABLED', 'EXPO_PUBLIC_TEXT_PIPELINE_ENABLED'],
  textPipelineDefaults.textPipelineEnabled,
);
const whisperModel = readVariant(
  ['WHISPER_MODEL_VARIANT', 'EXPO_PUBLIC_WHISPER_MODEL_VARIANT'],
  textPipelineDefaults.whisperModelVariant,
);
const aiWeight = readNumber(
  ['TEXT_AI_WEIGHT', 'EXPO_PUBLIC_TEXT_AI_WEIGHT'],
  textPipelineDefaults.textAiWeight,
);
const fraudWeight = readNumber(
  ['TEXT_FRAUD_WEIGHT', 'EXPO_PUBLIC_TEXT_FRAUD_WEIGHT'],
  textPipelineDefaults.textFraudWeight,
);
const maxLanePct = readNumber(
  ['MAX_TEXT_LANE_CONTRIBUTION_PCT', 'EXPO_PUBLIC_MAX_TEXT_LANE_CONTRIBUTION_PCT'],
  textPipelineDefaults.maxTextLaneContributionPct,
);

const resolvedAiWeight = clamp(aiWeight.value, 0, 1);
const resolvedFraudWeight = clamp(fraudWeight.value, 0, 1);
const resolvedMaxLanePct = clamp(maxLanePct.value, 0, 100);

export const textPipelineConfig = {
  textPipelineEnabled: enabled.value,
  whisperModelVariant: whisperModel.value,
  textAiWeight: resolvedAiWeight,
  textFraudWeight: resolvedFraudWeight,
  // Keep text lane secondary for demo reliability.
  maxTextLaneContributionPct: resolvedMaxLanePct,
  defaults: textPipelineDefaults,
  ui: {
    minVisibleTextRiskProb: textPipelineDefaults.minVisibleTextRiskProb,
    elevatedTextRiskProb: textPipelineDefaults.elevatedTextRiskProb,
    highTextRiskProb: textPipelineDefaults.highTextRiskProb,
  },
  runtimeSource: {
    textPipelineEnabled: enabled.source,
    whisperModelVariant: whisperModel.source,
    textAiWeight: aiWeight.source,
    textFraudWeight: fraudWeight.source,
    maxTextLaneContributionPct: maxLanePct.source,
  },
};

export function clampProbability(prob: number): number {
  return clamp(Number.isFinite(prob) ? prob : 0, 0, 1);
}

export function toRiskPercent(prob: number): number {
  return Math.round(clampProbability(prob) * 100);
}

export function getTextRiskBand(prob: number): 'low' | 'elevated' | 'high' {
  const p = clampProbability(prob);
  if (p >= textPipelineConfig.ui.highTextRiskProb) return 'high';
  if (p >= textPipelineConfig.ui.elevatedTextRiskProb) return 'elevated';
  return 'low';
}
