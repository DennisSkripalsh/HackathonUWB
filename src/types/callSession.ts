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

/** Analyzer subsystem lifecycle; independent of CallState until media/analysis ship. */
export const AnalysisState = {
  Idle: 'idle',
  Active: 'active',
} as const;

export type AnalysisState = (typeof AnalysisState)[keyof typeof AnalysisState];

/**
 * Native → JS event names. Must match `NativeBridge.swift` (`onCallSessionUpdated`).
 * Payload is a `CallSessionSnapshot` bridge dictionary.
 */
export const CallKitNativeEventName = {
  SessionUpdated: 'onCallSessionUpdated',
  /** Local SDP / ICE from `WebRTCManager` → publish on `call:{callId}`. */
  WebRtcLocalSignaling: 'onWebRTCLocalSignaling',
  /** PushKit token updates from native registration lifecycle. */
  VoipPushTokenUpdated: 'onVoipPushTokenUpdated',
  /** Validated incoming VoIP push invite payload (`call.invite` envelope). */
  VoipPushInvite: 'onVoipPushInvite',
} as const;

export type CallKitNativeEventName =
  (typeof CallKitNativeEventName)[keyof typeof CallKitNativeEventName];

/** Keys sent on the RN native bridge (NSDictionary / ReadableMap). */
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
} as const;

/**
 * Canonical snapshot for UI + native parity.
 * Timestamps: Unix epoch milliseconds (number | null). Use null when not set.
 */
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
}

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

/**
 * Best-effort parse of a native bridge dictionary into a snapshot.
 * Invalid enum strings fall back to idle defaults rather than throwing.
 */
export function callSessionSnapshotFromBridge(
  raw: Record<string, unknown>,
): CallSessionSnapshot {
  const callId = typeof raw.callId === 'string' ? raw.callId : '';
  const peerId = typeof raw.peerId === 'string' ? raw.peerId : '';
  const directionRaw = raw.direction;
  const direction =
    typeof directionRaw === 'string' && CALL_DIRECTION_SET.has(directionRaw)
      ? (directionRaw as CallDirection)
      : CallDirection.Incoming;

  const stateRaw = raw.state;
  const state =
    typeof stateRaw === 'string' && CALL_STATE_SET.has(stateRaw)
      ? (stateRaw as CallState)
      : CallState.Idle;

  const analysisRaw = raw.analysisState;
  const analysisState =
    typeof analysisRaw === 'string' && ANALYSIS_STATE_SET.has(analysisRaw)
      ? (analysisRaw as AnalysisState)
      : AnalysisState.Idle;

  return {
    callId,
    peerId,
    direction,
    state,
    hasConnectedMedia: Boolean(raw.hasConnectedMedia),
    isMuted: Boolean(raw.isMuted),
    isSpeakerOn: Boolean(raw.isSpeakerOn),
    startedAt: readOptionalMillis(raw.startedAt),
    endedAt: readOptionalMillis(raw.endedAt),
    analysisState,
    analysisScore: readFiniteNumber(raw.analysisScore),
    analysisThreshold: readFiniteNumber(raw.analysisThreshold, 24),
    alertTriggered: Boolean(raw.alertTriggered),
  };
}

/** Serialize for sending to native (e.g. NativeModules). */
export function callSessionSnapshotToBridge(
  snapshot: CallSessionSnapshot,
): Record<string, string | number | boolean | null> {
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
  };
}
