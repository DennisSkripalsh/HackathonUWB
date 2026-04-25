import {
  NativeEventEmitter,
  type NativeModule,
  NativeModules,
  Platform,
  type EmitterSubscription,
} from 'react-native';

import {
  CallKitNativeEventName,
  callEvidencePayloadFromBridge,
  callSessionSnapshotToBridge,
  callSessionSnapshotFromBridge,
  type CallEvidencePayload,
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
  return new NativeEventEmitter(mod as unknown as NativeModule);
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
export type CallEvidenceReadyListener = (payload: CallEvidencePayload) => void;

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
        try {
          listener(
            callEvidencePayloadFromBridge(payload as Record<string, unknown>),
          );
        } catch (error) {
          console.warn(
            '[nativeCallBridge] dropping malformed call evidence payload',
            error,
          );
        }
      } else {
        console.warn('[nativeCallBridge] dropping non-object call evidence payload');
      }
    },
  );
  return () => sub.remove();
}
