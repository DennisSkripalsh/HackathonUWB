import {
  NativeEventEmitter,
  NativeModules,
  Platform,
  type EmitterSubscription,
} from 'react-native';

import {
  CallKitNativeEventName,
  callSessionSnapshotToBridge,
  callSessionSnapshotFromBridge,
  type CallSessionSnapshot,
} from '../types/callSession';

type BridgeCallSessionPayload = ReturnType<typeof callSessionSnapshotToBridge>;

export interface NativeCallBridgeModule {
  reportIncomingCall(
    callId: string | null | undefined,
    handle: string,
    peerId: string,
  ): Promise<void>;
  startOutgoingCall(
    callId: string | null | undefined,
    handle: string,
    peerId: string,
  ): Promise<void>;
  answerCall(): Promise<void>;
  declineCall(): Promise<void>;
  endCall(): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  setSpeakerOn(on: boolean): Promise<void>;
  getCallSession(): Promise<BridgeCallSessionPayload>;
  forwardSignalingPayloadJson?: (json: string) => Promise<void>;
  registerVoipPushes?: () => Promise<string | null>;
  getVoipPushToken?: () => Promise<string | null>;
}

function getNativeModule(): NativeCallBridgeModule {
  if (Platform.OS !== 'ios') {
    throw new Error('NativeCallBridge is only available on iOS');
  }
  const mod = NativeModules.NativeBridge as NativeCallBridgeModule | undefined;
  if (mod == null) {
    throw new Error(
      'Native NativeBridge module is not linked. Add NativeBridge.swift and NativeBridge.m to the iOS target.',
    );
  }
  return mod;
}

function createEventEmitter(): NativeEventEmitter | null {
  if (Platform.OS !== 'ios') return null;
  const mod = NativeModules.NativeBridge as
    | NativeCallBridgeModule
    | undefined;
  if (mod == null) return null;
  return new NativeEventEmitter(mod as object);
}

let cachedEmitter: NativeEventEmitter | null | undefined;

function getOrCreateEmitter(): NativeEventEmitter | null {
  if (cachedEmitter === undefined) {
    cachedEmitter = createEventEmitter();
  }
  return cachedEmitter;
}

export function isNativeCallBridgeAvailable(): boolean {
  return (
    Platform.OS === 'ios' &&
    NativeModules.NativeBridge != null
  );
}

export function reportIncomingCall(
  callId: string | null | undefined,
  handle: string,
  peerId: string,
): Promise<void> {
  return getNativeModule().reportIncomingCall(callId ?? null, handle, peerId);
}

export function startOutgoingCall(
  callId: string | null | undefined,
  handle: string,
  peerId: string,
): Promise<void> {
  return getNativeModule().startOutgoingCall(callId ?? null, handle, peerId);
}

export function answerCall(): Promise<void> {
  return getNativeModule().answerCall();
}

export function declineCall(): Promise<void> {
  return getNativeModule().declineCall();
}

export function endCall(): Promise<void> {
  return getNativeModule().endCall();
}

export function setMuted(muted: boolean): Promise<void> {
  return getNativeModule().setMuted(muted);
}

export function setSpeakerOn(on: boolean): Promise<void> {
  return getNativeModule().setSpeakerOn(on);
}

export function forwardSignalingPayloadJson(json: string): Promise<void> {
  if (!isNativeCallBridgeAvailable()) {
    return Promise.resolve();
  }
  const mod = NativeModules.NativeBridge as NativeCallBridgeModule | undefined;
  if (mod?.forwardSignalingPayloadJson) {
    return mod.forwardSignalingPayloadJson(json);
  }
  return Promise.resolve();
}

export function registerVoipPushes(): Promise<string | null> {
  if (!isNativeCallBridgeAvailable()) {
    return Promise.resolve(null);
  }
  const mod = NativeModules.NativeBridge as NativeCallBridgeModule | undefined;
  if (mod?.registerVoipPushes) {
    return mod.registerVoipPushes();
  }
  return Promise.resolve(null);
}

export function getVoipPushToken(): Promise<string | null> {
  if (!isNativeCallBridgeAvailable()) {
    return Promise.resolve(null);
  }
  const mod = NativeModules.NativeBridge as NativeCallBridgeModule | undefined;
  if (mod?.getVoipPushToken) {
    return mod.getVoipPushToken();
  }
  return Promise.resolve(null);
}

export async function getCallSession(): Promise<CallSessionSnapshot> {
  const raw = await getNativeModule().getCallSession();
  return callSessionSnapshotFromBridge(raw as Record<string, unknown>);
}

export type CallSessionListener = (snapshot: CallSessionSnapshot) => void;

export function addCallSessionListener(
  listener: CallSessionListener,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  const emitter = getOrCreateEmitter();
  if (emitter == null) {
    return () => {};
  }
  const sub: EmitterSubscription = emitter.addListener(
    CallKitNativeEventName.SessionUpdated,
    (payload: unknown) => {
      if (payload != null && typeof payload === 'object') {
        listener(
          callSessionSnapshotFromBridge(payload as Record<string, unknown>),
        );
      }
    },
  );
  return () => sub.remove();
}

export type WebRtcLocalSignalingListener = (
  payload: Record<string, unknown>,
) => void;

export type VoipPushTokenListener = (payload: {
  token: string | null;
  type?: string;
}) => void;

export type VoipPushInviteListener = (payload: Record<string, unknown>) => void;
export type CallEvidenceReadyListener = (
  payload: {
    callId: string;
    endedAtMs: number;
    segments: Array<{
      startMs: number;
      endMs: number;
      text: string;
      asrConfidence: number;
      tokenCount: number;
    }>;
    textRiskEvents: Array<{
      timestampMs: number;
      aiTextProb: number;
      fraudProb: number;
      ruleHits: string[];
      awardedPoints: number;
    }>;
    aiTextMaxProb: number;
    fraudMaxProb: number;
    finalTextPoints: number;
  },
) => void;

export function addWebRtcLocalSignalingListener(
  listener: WebRtcLocalSignalingListener,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  const emitter = getOrCreateEmitter();
  if (emitter == null) {
    return () => {};
  }
  const sub: EmitterSubscription = emitter.addListener(
    CallKitNativeEventName.WebRtcLocalSignaling,
    (payload: unknown) => {
      if (payload != null && typeof payload === 'object') {
        listener(payload as Record<string, unknown>);
      }
    },
  );
  return () => sub.remove();
}

export function addVoipPushTokenListener(
  listener: VoipPushTokenListener,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  const emitter = getOrCreateEmitter();
  if (emitter == null) {
    return () => {};
  }
  const sub: EmitterSubscription = emitter.addListener(
    CallKitNativeEventName.VoipPushTokenUpdated,
    (payload: unknown) => {
      if (payload != null && typeof payload === 'object') {
        const raw = payload as Record<string, unknown>;
        listener({
          token: typeof raw.token === 'string' ? raw.token : null,
          type: typeof raw.type === 'string' ? raw.type : undefined,
        });
      }
    },
  );
  return () => sub.remove();
}

export function addVoipPushInviteListener(
  listener: VoipPushInviteListener,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  const emitter = getOrCreateEmitter();
  if (emitter == null) {
    return () => {};
  }
  const sub: EmitterSubscription = emitter.addListener(
    CallKitNativeEventName.VoipPushInvite,
    (payload: unknown) => {
      if (payload != null && typeof payload === 'object') {
        listener(payload as Record<string, unknown>);
      }
    },
  );
  return () => sub.remove();
}

export function addCallEvidenceReadyListener(
  listener: CallEvidenceReadyListener,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  const emitter = getOrCreateEmitter();
  if (emitter == null) {
    return () => {};
  }
  const sub: EmitterSubscription = emitter.addListener(
    CallKitNativeEventName.CallEvidenceReady,
    (payload: unknown) => {
      if (payload != null && typeof payload === 'object') {
        const raw = payload as Record<string, unknown>;
        listener({
          callId: typeof raw.callId === 'string' ? raw.callId : '',
          endedAtMs: typeof raw.endedAtMs === 'number' ? raw.endedAtMs : Date.now(),
          segments: Array.isArray(raw.segments)
            ? (raw.segments as Array<Record<string, unknown>>).map((segment) => ({
                startMs:
                  typeof segment.startMs === 'number' ? segment.startMs : 0,
                endMs: typeof segment.endMs === 'number' ? segment.endMs : 0,
                text: typeof segment.text === 'string' ? segment.text : '',
                asrConfidence:
                  typeof segment.asrConfidence === 'number'
                    ? segment.asrConfidence
                    : 0,
                tokenCount:
                  typeof segment.tokenCount === 'number' ? segment.tokenCount : 0,
              }))
            : [],
          textRiskEvents: Array.isArray(raw.textRiskEvents)
            ? (raw.textRiskEvents as Array<Record<string, unknown>>).map((event) => ({
                timestampMs:
                  typeof event.timestampMs === 'number' ? event.timestampMs : 0,
                aiTextProb:
                  typeof event.aiTextProb === 'number' ? event.aiTextProb : 0,
                fraudProb:
                  typeof event.fraudProb === 'number' ? event.fraudProb : 0,
                ruleHits: Array.isArray(event.ruleHits)
                  ? event.ruleHits.filter((it): it is string => typeof it === 'string')
                  : [],
                awardedPoints:
                  typeof event.awardedPoints === 'number' ? event.awardedPoints : 0,
              }))
            : [],
          aiTextMaxProb:
            typeof raw.aiTextMaxProb === 'number' ? raw.aiTextMaxProb : 0,
          fraudMaxProb:
            typeof raw.fraudMaxProb === 'number' ? raw.fraudMaxProb : 0,
          finalTextPoints:
            typeof raw.finalTextPoints === 'number' ? raw.finalTextPoints : 0,
        });
      }
    },
  );
  return () => sub.remove();
}
