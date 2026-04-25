/**
 * Shared call session contract (Phase 1).
 * String enum values MUST stay in sync with ios/CallSession.swift raw values.
 */

export const CallDirection = {
  Incoming: 'incoming',
  Outgoing: 'outgoing',
} as const;

export type CallDirection = (typeof CallDirection)[keyof typeof CallDirection];

export const CallState = {
  Idle: 'idle',
  Incoming: 'incoming',
  Ringing: 'ringing',
  Connecting: 'connecting',
  Connected: 'connected',
  Reconnecting: 'reconnecting',
  Ending: 'ending',
  Ended: 'ended',
  Failed: 'failed',
} as const;

export type CallState = (typeof CallState)[keyof typeof CallState];

export const AnalysisState = {
  Idle: 'idle',
  Active: 'active',
} as const;

export type AnalysisState = (typeof AnalysisState)[keyof typeof AnalysisState];

export const CallKitNativeEventName = {
  SessionUpdated: 'onCallSessionUpdated',
  WebRtcLocalSignaling: 'onWebRTCLocalSignaling',
  VoipPushTokenUpdated: 'onVoipPushTokenUpdated',
  VoipPushInvite: 'onVoipPushInvite',
  CallEvidenceReady: 'onCallEvidenceReady',
} as const;

export type CallKitNativeEventName =
  (typeof CallKitNativeEventName)[keyof typeof CallKitNativeEventName];

export const CallSessionBridgeKeys = {
  callId: 'callId',
  direction: 'direction',
  peerId: 'peerId',
  state: 'state',
  hasConnectedMedia: 'hasConnectedMedia',
  isMuted: 'isMuted',
  isSpeakerOn: 'isSpeakerOn',
  startedAt: 'startedAt',
  endedAt: 'endedAt',
  analysisState: 'analysisState',
  analysisScore: 'analysisScore',
  analysisThreshold: 'analysisThreshold',
  alertTriggered: 'alertTriggered',
  lastTranscriptSnippet: 'lastTranscriptSnippet',
  textAiProb: 'textAiProb',
  textFraudProb: 'textFraudProb',
  textRiskPoints: 'textRiskPoints',
  textRuleHits: 'textRuleHits',
} as const;

export interface CallSessionSnapshot {
  callId: string;
  direction: CallDirection;
  peerId: string;
  state: CallState;
  hasConnectedMedia: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  startedAt: number | null;
  endedAt: number | null;
  analysisState: AnalysisState;
  analysisScore: number;
  analysisThreshold: number;
  alertTriggered: boolean;
  lastTranscriptSnippet: string;
  textAiProb: number;
  textFraudProb: number;
  textRiskPoints: number;
  textRuleHits: string[];
}

export interface CallEvidenceSegment {
  startMs: number;
  endMs: number;
  text: string;
  asrConfidence: number;
  tokenCount: number;
}

export interface CallEvidenceTextRiskEvent {
  timestampMs: number;
  aiTextProb: number;
  fraudProb: number;
  ruleHits: string[];
  reasonText: string;
  confidence: number;
  modelId: string;
  modelLatencyMs: number;
  awardedPoints: number;
}

export interface CallEvidencePayload {
  schemaVersion: number;
  callId: string;
  endedAtMs: number;
  segments: CallEvidenceSegment[];
  textRiskEvents: CallEvidenceTextRiskEvent[];
  aiTextMaxProb: number;
  fraudMaxProb: number;
  textModelId: string;
  textModelLatencyMsP95Hint: number;
  finalTextPoints: number;
}

export const CallEvidenceBridgeKeys = {
  schemaVersion: 'schemaVersion',
  callId: 'callId',
  endedAtMs: 'endedAtMs',
  segments: 'segments',
  textRiskEvents: 'textRiskEvents',
  aiTextMaxProb: 'aiTextMaxProb',
  fraudMaxProb: 'fraudMaxProb',
  textModelId: 'textModelId',
  textModelLatencyMsP95Hint: 'textModelLatencyMsP95Hint',
  finalTextPoints: 'finalTextPoints',
} as const;

export function createIdleCallSessionSnapshot(
  overrides: Partial<Pick<CallSessionSnapshot, 'callId' | 'peerId'>> = {},
): CallSessionSnapshot {
  return {
    callId: overrides.callId ?? '',
    peerId: overrides.peerId ?? '',
    direction: CallDirection.Incoming,
    state: CallState.Idle,
    hasConnectedMedia: false,
    isMuted: false,
    isSpeakerOn: false,
    startedAt: null,
    endedAt: null,
    analysisState: AnalysisState.Idle,
    analysisScore: 0,
    analysisThreshold: 24,
    alertTriggered: false,
    lastTranscriptSnippet: '',
    textAiProb: 0,
    textFraudProb: 0,
    textRiskPoints: 0,
    textRuleHits: [],
  };
}

const CALL_DIRECTION_SET = new Set<string>(Object.values(CallDirection));
const CALL_STATE_SET = new Set<string>(Object.values(CallState));
const ANALYSIS_STATE_SET = new Set<string>(Object.values(AnalysisState));

function readOptionalMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function readFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((it): it is string => typeof it === 'string')
    : [];
}

const MAX_EVIDENCE_SEGMENTS = 64;
const MAX_EVIDENCE_EVENTS = 96;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function readNonNegativeFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = readFiniteNumber(value, fallback);
  return parsed >= 0 ? parsed : fallback;
}

function readUnitInterval(value: unknown): number {
  const parsed = readFiniteNumber(value, 0);
  return Math.max(0, Math.min(1, parsed));
}

export function callSessionSnapshotFromBridge(
  raw: Record<string, unknown>,
): CallSessionSnapshot {
  const callId =
    typeof raw[CallSessionBridgeKeys.callId] === 'string'
      ? (raw[CallSessionBridgeKeys.callId] as string)
      : '';
  const peerId =
    typeof raw[CallSessionBridgeKeys.peerId] === 'string'
      ? (raw[CallSessionBridgeKeys.peerId] as string)
      : '';
  const directionRaw = raw[CallSessionBridgeKeys.direction];
  const direction =
    typeof directionRaw === 'string' && CALL_DIRECTION_SET.has(directionRaw)
      ? (directionRaw as CallDirection)
      : CallDirection.Incoming;

  const stateRaw = raw[CallSessionBridgeKeys.state];
  const state =
    typeof stateRaw === 'string' && CALL_STATE_SET.has(stateRaw)
      ? (stateRaw as CallState)
      : CallState.Idle;

  const analysisRaw = raw[CallSessionBridgeKeys.analysisState];
  const analysisState =
    typeof analysisRaw === 'string' && ANALYSIS_STATE_SET.has(analysisRaw)
      ? (analysisRaw as AnalysisState)
      : AnalysisState.Idle;

  return {
    callId,
    peerId,
    direction,
    state,
    hasConnectedMedia: Boolean(raw[CallSessionBridgeKeys.hasConnectedMedia]),
    isMuted: Boolean(raw[CallSessionBridgeKeys.isMuted]),
    isSpeakerOn: Boolean(raw[CallSessionBridgeKeys.isSpeakerOn]),
    startedAt: readOptionalMillis(raw[CallSessionBridgeKeys.startedAt]),
    endedAt: readOptionalMillis(raw[CallSessionBridgeKeys.endedAt]),
    analysisState,
    analysisScore: readFiniteNumber(raw[CallSessionBridgeKeys.analysisScore]),
    analysisThreshold: readFiniteNumber(
      raw[CallSessionBridgeKeys.analysisThreshold],
      24,
    ),
    alertTriggered: Boolean(raw[CallSessionBridgeKeys.alertTriggered]),
    lastTranscriptSnippet:
      typeof raw[CallSessionBridgeKeys.lastTranscriptSnippet] === 'string'
        ? (raw[CallSessionBridgeKeys.lastTranscriptSnippet] as string)
        : '',
    textAiProb: readUnitInterval(raw[CallSessionBridgeKeys.textAiProb]),
    textFraudProb: readUnitInterval(raw[CallSessionBridgeKeys.textFraudProb]),
    textRiskPoints: readNonNegativeFiniteNumber(
      raw[CallSessionBridgeKeys.textRiskPoints],
      0,
    ),
    textRuleHits: readStringArray(raw[CallSessionBridgeKeys.textRuleHits]),
  };
}

export function callSessionSnapshotToBridge(
  snapshot: CallSessionSnapshot,
): Record<string, string | number | boolean | null | string[]> {
  return {
    [CallSessionBridgeKeys.callId]: snapshot.callId,
    [CallSessionBridgeKeys.direction]: snapshot.direction,
    [CallSessionBridgeKeys.peerId]: snapshot.peerId,
    [CallSessionBridgeKeys.state]: snapshot.state,
    [CallSessionBridgeKeys.hasConnectedMedia]: snapshot.hasConnectedMedia,
    [CallSessionBridgeKeys.isMuted]: snapshot.isMuted,
    [CallSessionBridgeKeys.isSpeakerOn]: snapshot.isSpeakerOn,
    [CallSessionBridgeKeys.startedAt]: snapshot.startedAt,
    [CallSessionBridgeKeys.endedAt]: snapshot.endedAt,
    [CallSessionBridgeKeys.analysisState]: snapshot.analysisState,
    [CallSessionBridgeKeys.analysisScore]: snapshot.analysisScore,
    [CallSessionBridgeKeys.analysisThreshold]: snapshot.analysisThreshold,
    [CallSessionBridgeKeys.alertTriggered]: snapshot.alertTriggered,
    [CallSessionBridgeKeys.lastTranscriptSnippet]: snapshot.lastTranscriptSnippet,
    [CallSessionBridgeKeys.textAiProb]: snapshot.textAiProb,
    [CallSessionBridgeKeys.textFraudProb]: snapshot.textFraudProb,
    [CallSessionBridgeKeys.textRiskPoints]: snapshot.textRiskPoints,
    [CallSessionBridgeKeys.textRuleHits]: snapshot.textRuleHits,
  };
}

export function callEvidencePayloadFromBridge(
  raw: Record<string, unknown>,
): CallEvidencePayload {
  const callIdRaw = raw[CallEvidenceBridgeKeys.callId];
  if (typeof callIdRaw !== 'string' || callIdRaw.trim().length === 0) {
    throw new Error('Missing callId in call evidence payload');
  }
  const callId = callIdRaw.trim();

  const schemaVersion = readNonNegativeFiniteNumber(
    raw[CallEvidenceBridgeKeys.schemaVersion],
    0,
  );
  if (schemaVersion < 1) {
    throw new Error(`Unsupported call evidence schema version: ${schemaVersion}`);
  }

  const segments: CallEvidenceSegment[] = Array.isArray(
    raw[CallEvidenceBridgeKeys.segments],
  )
    ? (raw[CallEvidenceBridgeKeys.segments] as unknown[])
        .slice(0, MAX_EVIDENCE_SEGMENTS)
        .filter(isRecord)
        .map((segment) => {
          const startMs = readNonNegativeFiniteNumber(segment.startMs, 0);
          const endMs = readNonNegativeFiniteNumber(segment.endMs, startMs);
          return {
            startMs,
            endMs: endMs >= startMs ? endMs : startMs,
            text: typeof segment.text === 'string' ? segment.text : '',
            asrConfidence: readUnitInterval(segment.asrConfidence),
            tokenCount: readNonNegativeFiniteNumber(segment.tokenCount, 0),
          };
        })
    : [];

  const textRiskEvents: CallEvidenceTextRiskEvent[] = Array.isArray(
    raw[CallEvidenceBridgeKeys.textRiskEvents],
  )
    ? (raw[CallEvidenceBridgeKeys.textRiskEvents] as unknown[])
        .slice(0, MAX_EVIDENCE_EVENTS)
        .filter(isRecord)
        .map((event) => ({
          timestampMs: readNonNegativeFiniteNumber(event.timestampMs, 0),
          aiTextProb: readUnitInterval(event.aiTextProb),
          fraudProb: readUnitInterval(event.fraudProb),
          ruleHits: readStringArray(event.ruleHits),
          reasonText: typeof event.reasonText === 'string' ? event.reasonText : '',
          confidence: readUnitInterval(event.confidence),
          modelId: typeof event.modelId === 'string' ? event.modelId : '',
          modelLatencyMs: readNonNegativeFiniteNumber(event.modelLatencyMs, 0),
          awardedPoints: readNonNegativeFiniteNumber(event.awardedPoints, 0),
        }))
    : [];

  return {
    schemaVersion,
    callId,
    endedAtMs: readNonNegativeFiniteNumber(
      raw[CallEvidenceBridgeKeys.endedAtMs],
      Date.now(),
    ),
    segments,
    textRiskEvents,
    aiTextMaxProb: readUnitInterval(raw[CallEvidenceBridgeKeys.aiTextMaxProb]),
    fraudMaxProb: readUnitInterval(raw[CallEvidenceBridgeKeys.fraudMaxProb]),
    textModelId:
      typeof raw[CallEvidenceBridgeKeys.textModelId] === 'string'
        ? (raw[CallEvidenceBridgeKeys.textModelId] as string)
        : '',
    textModelLatencyMsP95Hint: readNonNegativeFiniteNumber(
      raw[CallEvidenceBridgeKeys.textModelLatencyMsP95Hint],
      0,
    ),
    finalTextPoints: readNonNegativeFiniteNumber(
      raw[CallEvidenceBridgeKeys.finalTextPoints],
      0,
    ),
  };
}
