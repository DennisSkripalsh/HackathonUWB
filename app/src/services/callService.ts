import {
  addCallEvidenceReadyListener,
  addCallSessionListener,
  addVoipPushInviteListener,
  addVoipPushTokenListener,
  addWebRtcLocalSignalingListener,
  answerCall as nativeAnswerCall,
  declineCall as nativeDeclineCall,
  endCall as nativeEndCall,
  registerVoipPushes,
  setMuted as nativeSetMuted,
  setSpeakerOn as nativeSetSpeakerOn,
  getCallSession,
  forwardSignalingPayloadJson,
  isNativeCallBridgeAvailable,
  reportIncomingCall as nativeReportIncomingCall,
  startOutgoingCall as nativeStartOutgoingCall,
} from '../bridge/nativeCallBridge';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import {
  CallState,
  type CallEvidencePayload as BridgeCallEvidencePayload,
  createIdleCallSessionSnapshot,
  type CallSessionSnapshot,
} from '../types/callSession';
import {
  isCallInvitePayload,
  isSignalingMessage,
  type CallInvitePayload,
  type SignalingMessage,
} from '../types/signaling';
import {
  joinCallRoom,
  joinInviteInbox,
  publishCallAccepted,
  publishCallInviteToInbox,
  publishEnd,
  publishReject,
  publishSignaling,
} from './signalingService';
import { getSupabaseUserMessage } from './supabaseClient';
import { evaluateBlock } from './blocklistService';
import { recordInviteAndCheckRateLimit } from './inviteRateLimiter';

let canonicalSession: CallSessionSnapshot = createIdleCallSessionSnapshot();
const subscribers = new Set<(session: CallSessionSnapshot) => void>();
let nativeUnsubscribe: (() => void) | null = null;
let started = false;

let localPeerId: string | null = null;

let inviteInboxUnsub: (() => void) | null = null;
let callRoomUnsub: (() => void) | null = null;
let webRtcLocalUnsub: (() => void) | null = null;
let voipPushInviteUnsub: (() => void) | null = null;
let voipPushTokenUnsub: (() => void) | null = null;
let callEvidenceUnsub: (() => void) | null = null;
let activeCallId: string | null = null;
let activeCallTerminalHandled = false;
const consumedEvidenceCallIds = new Set<string>();
const consumedEvidenceCallIdOrder: string[] = [];
const maxConsumedEvidenceCallIds = 64;
const supportedEvidenceSchemaMin = 1;
const supportedEvidenceSchemaMax = 2;
let lastSignalingIssue: string | null = null;
const signalingIssueSubscribers = new Set<(issue: string | null) => void>();
export type CallEvidencePayload = BridgeCallEvidencePayload;
let lastCallEvidence: CallEvidencePayload | null = null;
const callEvidenceSubscribers = new Set<(evidence: CallEvidencePayload) => void>();
let appStateSubscription: { remove(): void } | null = null;

function notifySignalingIssueSubscribers(): void {
  const current = lastSignalingIssue;
  signalingIssueSubscribers.forEach((fn) => {
    fn(current);
  });
}

function setSignalingIssue(issue: string | null): void {
  if (lastSignalingIssue === issue) {
    return;
  }
  lastSignalingIssue = issue;
  notifySignalingIssueSubscribers();
}

function publishCallEvidence(evidence: CallEvidencePayload): void {
  lastCallEvidence = evidence;
  callEvidenceSubscribers.forEach((fn) => {
    fn(evidence);
  });
}

function markEvidenceCallIdConsumed(callId: string): void {
  if (!callId || consumedEvidenceCallIds.has(callId)) {
    return;
  }
  consumedEvidenceCallIds.add(callId);
  consumedEvidenceCallIdOrder.push(callId);
  if (consumedEvidenceCallIdOrder.length > maxConsumedEvidenceCallIds) {
    const evicted = consumedEvidenceCallIdOrder.shift();
    if (evicted) {
      consumedEvidenceCallIds.delete(evicted);
    }
  }
}

function clearConsumedEvidenceCallId(callId: string): void {
  if (!callId || !consumedEvidenceCallIds.delete(callId)) {
    return;
  }
  const idx = consumedEvidenceCallIdOrder.indexOf(callId);
  if (idx >= 0) {
    consumedEvidenceCallIdOrder.splice(idx, 1);
  }
}

function recordSignalingIssue(error: unknown): void {
  const message = getSupabaseUserMessage(error);
  setSignalingIssue(message);
}

function createCallId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const n = (Math.random() * 16) | 0;
    return (ch === 'x' ? n : (n & 0x3) | 0x8).toString(16);
  });
}

function notifySubscribers(): void {
  const snap = canonicalSession;
  subscribers.forEach((fn) => {
    fn(snap);
  });
}

function replaceSession(next: CallSessionSnapshot): void {
  canonicalSession = next;
  notifySubscribers();
}

function maybeClearSignalingForEndedCall(snapshot: CallSessionSnapshot): void {
  if (
    snapshot.state === CallState.Ended ||
    snapshot.state === CallState.Failed ||
    (snapshot.state === CallState.Idle && !snapshot.callId)
  ) {
    cleanupCallRoomSubscription();
    clearActiveCall();
  }
}

function syncSnapshotFromNative(): void {
  if (!isNativeCallBridgeAvailable()) {
    return;
  }
  getCallSession()
    .then((snapshot) => {
      replaceSession(snapshot);
      maybeClearSignalingForEndedCall(snapshot);
    })
    .catch(() => {});
}

function cleanupCallRoomSubscription(): void {
  callRoomUnsub?.();
  callRoomUnsub = null;
}

function setActiveCall(callId: string): void {
  activeCallId = callId;
  activeCallTerminalHandled = false;
  clearConsumedEvidenceCallId(callId);
}

function clearActiveCall(): void {
  activeCallId = null;
  activeCallTerminalHandled = false;
}

function forwardSignalingToNative(msg: SignalingMessage): void {
  if (
    msg.kind === 'call.accepted' ||
    msg.kind === 'sdp.offer' ||
    msg.kind === 'sdp.answer' ||
    msg.kind === 'ice.candidate'
  ) {
    void forwardSignalingPayloadJson(JSON.stringify(msg));
  }
}

function handleNativeWebRtcSignaling(raw: Record<string, unknown>): void {
  if (!isSignalingMessage(raw)) {
    return;
  }
  const rawCallId = typeof raw.callId === 'string' ? raw.callId.toLowerCase() : '';
  const activeId = activeCallId?.toLowerCase() ?? '';
  if (!activeId || rawCallId !== activeId) {
    console.log('[callService] native WebRTC signaling dropped: callId mismatch', rawCallId, activeId);
    return;
  }
  // Publish using the activeCallId (lowercase) so it matches the Supabase room name
  const publishId = activeCallId ?? raw.callId;
  const payload = { ...raw, callId: publishId };
  console.log('[callService] publishing native WebRTC signaling:', (raw as any).kind);
  void publishSignaling(publishId as string, payload as any).catch((e) => {
    console.warn('[callService] publish native WebRTC signaling failed', e);
    recordSignalingIssue(e);
  });
}

function attachWebRtcLocalPublisher(): void {
  if (webRtcLocalUnsub != null || !isNativeCallBridgeAvailable()) {
    return;
  }
  webRtcLocalUnsub = addWebRtcLocalSignalingListener(handleNativeWebRtcSignaling);
}

function onCallRoomMessage(msg: SignalingMessage): void {
  if (activeCallId == null || msg.callId !== activeCallId) {
    return;
  }
  switch (msg.kind) {
    case 'call.invite':
      break;
    case 'call.end':
    case 'call.reject':
      if (activeCallTerminalHandled) {
        return;
      }
      activeCallTerminalHandled = true;
      void nativeEndCall().catch((e) => {
        console.warn('[callService] nativeEndCall failed after remote termination', e);
      });
      cleanupCallRoomSubscription();
      clearActiveCall();
      break;
    case 'call.accepted':
      forwardSignalingToNative(msg);
      break;
    default:
      forwardSignalingToNative(msg);
  }
}

function handleInboundInvite(invite: CallInvitePayload): void {
  void handleInboundInviteAsync(invite);
}

async function handleInboundInviteAsync(invite: CallInvitePayload): Promise<void> {
  console.log('[callService] handleInboundInviteAsync:', invite.callId, 'localPeerId:', localPeerId, 'activeCallId:', activeCallId);
  if (localPeerId == null || invite.receiverId !== localPeerId) {
    console.log('[callService] inbox invite skipped: localPeerId mismatch or null');
    return;
  }
  if (activeCallId != null && activeCallId.toLowerCase() !== invite.callId.toLowerCase()) {
    console.log('[callService] inbox invite skipped: different active call');
    return;
  }
  // Layer 0.5 — per-peer rate limiter (in-memory, fast). Silently rejects
  // predictive-dialer-style retries before we even hit Supabase.
  const rateDecision = recordInviteAndCheckRateLimit(invite.callerId);
  if (rateDecision.kind === 'rate_limited') {
    console.log(
      '[Layer0.5] rate-limited inbox invite from',
      invite.callerId,
      `(${rateDecision.recentCount} invites in last ${rateDecision.windowMs}ms)`,
    );
    return;
  }
  // Layer 0 — peer-id blocklist (Supabase). Personal block OR community
  // threshold both result in silent rejection: don't ring CallKit, don't
  // join the call room, don't emit a `call.reject` (so the caller can't
  // distinguish "blocked" from "unreachable"). Fail-open on lookup errors.
  const blockDecision = await evaluateBlock(localPeerId, invite.callerId);
  if (blockDecision.kind !== 'allow') {
    const why =
      blockDecision.kind === 'personal'
        ? 'personal block'
        : `community block (${blockDecision.reportCount} reports)`;
    console.log(
      '[Layer0] silently rejecting inbox invite from',
      invite.callerId,
      `[${why}] callId:`,
      invite.callId,
    );
    return;
  }
  try {
    setActiveCall(invite.callId);
    // Only join if not already joined by the push handler
    if (callRoomUnsub == null) {
      console.log('[callService] inbox invite: joining call room...');
      callRoomUnsub = await joinCallRoom(invite.callId, onCallRoomMessage);
      console.log('[callService] inbox invite: call room joined OK');
    } else {
      console.log('[callService] inbox invite: call room already joined');
    }
    setSignalingIssue(null);
    const alreadyReportedByNative =
      canonicalSession.callId.toLowerCase() === invite.callId.toLowerCase() &&
      canonicalSession.state !== CallState.Idle &&
      canonicalSession.state !== CallState.Ended &&
      canonicalSession.state !== CallState.Failed;
    if (!alreadyReportedByNative) {
      await nativeReportIncomingCall(
        invite.callId,
        invite.callerId,
        invite.callerId,
      );
    } else {
      console.log('[callService] inbox invite: already reported by native, skipping');
    }
  } catch (e) {
    console.warn('[callService] inbound invite handling failed', e);
    recordSignalingIssue(e);
    clearActiveCall();
    cleanupCallRoomSubscription();
  }
}

function handleVoipPushInvite(raw: Record<string, unknown>): void {
  if (!isCallInvitePayload(raw)) {
    return;
  }
  void handleInboundInviteFromPushAsync(raw);
}

async function handleInboundInviteFromPushAsync(
  invite: CallInvitePayload,
): Promise<void> {
  // When woken from background by VoIP push, localPeerId may not be set yet.
  // Accept the invite if receiverId matches OR if localPeerId is still null (not configured yet).
  if (localPeerId != null && invite.receiverId !== localPeerId) {
    console.log('[callService] push invite ignored: receiverId mismatch', invite.receiverId, localPeerId);
    return;
  }
  if (activeCallId != null && activeCallId.toLowerCase() !== invite.callId.toLowerCase()) {
    console.log('[callService] push invite ignored: different active call');
    return;
  }
  // Layer 0.5 — rate limit also on push path (CallKit will already be on
  // screen due to PushKit policy; we tear it down via nativeEndCall).
  const pushRateDecision = recordInviteAndCheckRateLimit(invite.callerId);
  if (pushRateDecision.kind === 'rate_limited') {
    console.log(
      '[Layer0.5] rate-limited push invite from',
      invite.callerId,
      `(${pushRateDecision.recentCount} invites in last ${pushRateDecision.windowMs}ms)`,
    );
    try {
      await nativeEndCall();
    } catch (e) {
      console.warn('[Layer0.5] nativeEndCall after rate limit failed', e);
    }
    return;
  }
  // Layer 0 — peer-id blocklist on the push wakeup path. CallKit may already
  // be visible (PushKit policy requires reportIncomingCall before the push
  // handler returns), so we tear it down with nativeEndCall instead of just
  // bailing out from JS.
  const pushBlockerId = localPeerId ?? invite.receiverId;
  const pushBlockDecision = await evaluateBlock(pushBlockerId, invite.callerId);
  if (pushBlockDecision.kind !== 'allow') {
    const why =
      pushBlockDecision.kind === 'personal'
        ? 'personal block'
        : `community block (${pushBlockDecision.reportCount} reports)`;
    console.log(
      '[Layer0] silently rejecting push invite from',
      invite.callerId,
      `[${why}] callId:`,
      invite.callId,
    );
    try {
      await nativeEndCall();
    } catch (e) {
      console.warn('[Layer0] nativeEndCall after block failed', e);
    }
    return;
  }
  try {
    console.log('[callService] push invite: joining call room for', invite.callId);
    setActiveCall(invite.callId);
    // Only join if not already joined by the inbox handler
    if (callRoomUnsub == null) {
      callRoomUnsub = await joinCallRoom(invite.callId, onCallRoomMessage);
      console.log('[callService] push invite: call room joined OK');
    } else {
      console.log('[callService] push invite: call room already joined');
    }
    setSignalingIssue(null);
  } catch (e) {
    console.warn('[callService] push invite room join failed', e);
    recordSignalingIssue(e);
    clearActiveCall();
    cleanupCallRoomSubscription();
  }
}

async function ensureInviteInbox(): Promise<void> {
  console.log(`[callService] ensureInviteInbox: inviteInboxUnsub=${inviteInboxUnsub != null}, localPeerId=${localPeerId}, started=${started}`);
  if (inviteInboxUnsub != null || localPeerId == null || !started) {
    console.log('[callService] ensureInviteInbox: skipped (precondition not met)');
    return;
  }
  try {
    console.log(`[callService] joining inbox for peer: ${localPeerId}`);
    inviteInboxUnsub = await joinInviteInbox(localPeerId, handleInboundInvite);
    console.log('[callService] inbox subscribed OK');
    // (Debug Alert removed for demo — success path is silent. Re-enable
    // by uncommenting if you need the toast back.)
    // Alert.alert('Inbox OK', `Subscribed to inbox:${localPeerId}`);
    setSignalingIssue(null);
  } catch (e) {
    console.warn('[callService] joinInviteInbox failed', e);
    // Failure surfaces via the HomeScreen signaling-issue banner instead
    // of a blocking Alert — much less alarming during a demo.
    // Alert.alert('Inbox FAILED', String(e));
    recordSignalingIssue(e);
  }
}

export function configureCallSignaling(config: {
  localPeerId: string;
  remotePeerId: string;
}): void {
  const nextLocal = config.localPeerId.trim();
  if (nextLocal !== localPeerId) {
    inviteInboxUnsub?.();
    inviteInboxUnsub = null;
  }
  localPeerId = nextLocal;
  void config.remotePeerId;
  void ensureInviteInbox();
}

export function subscribeToCallSession(
  listener: (session: CallSessionSnapshot) => void,
): () => void {
  subscribers.add(listener);
  listener(canonicalSession);
  return () => {
    subscribers.delete(listener);
  };
}

export function getCallSessionSnapshot(): CallSessionSnapshot {
  return canonicalSession;
}

export function getCurrentTextRiskMetrics(): {
  lastTranscriptSnippet: string;
  textAiProb: number;
  textFraudProb: number;
  textRiskPoints: number;
  textRuleHits: string[];
} {
  return {
    lastTranscriptSnippet: canonicalSession.lastTranscriptSnippet,
    textAiProb: canonicalSession.textAiProb,
    textFraudProb: canonicalSession.textFraudProb,
    textRiskPoints: canonicalSession.textRiskPoints,
    textRuleHits: canonicalSession.textRuleHits,
  };
}

export function getLastCallEvidence(): CallEvidencePayload | null {
  return lastCallEvidence;
}

export function subscribeToCallEvidence(
  listener: (evidence: CallEvidencePayload) => void,
): () => void {
  callEvidenceSubscribers.add(listener);
  return () => {
    callEvidenceSubscribers.delete(listener);
  };
}

export function subscribeToSignalingIssue(
  listener: (issue: string | null) => void,
): () => void {
  signalingIssueSubscribers.add(listener);
  listener(lastSignalingIssue);
  return () => {
    signalingIssueSubscribers.delete(listener);
  };
}

export function getSignalingIssue(): string | null {
  return lastSignalingIssue;
}

export function startCallService(): void {
  if (started) {
    return;
  }
  started = true;

  let acceptedPublishedForCallId: string | null = null;

  nativeUnsubscribe = addCallSessionListener((snapshot) => {
    console.log('[callService] session update: state=' + snapshot.state + ' callId=' + snapshot.callId);
    replaceSession(snapshot);
    maybeClearSignalingForEndedCall(snapshot);

    // When CallKit answers natively (e.g. from lock screen / VoIP push),
    // the JS answerCall() is never called. Detect the connected transition
    // and publish call.accepted so the bot/caller knows we answered.
    if (
      snapshot.state === CallState.Connected &&
      snapshot.callId &&
      snapshot.callId !== acceptedPublishedForCallId
    ) {
      acceptedPublishedForCallId = snapshot.callId;
      // Use activeCallId (lowercase, from invite) for Supabase room matching,
      // since CallKit uppercases the UUID but the room was joined with lowercase.
      const callId = activeCallId ?? snapshot.callId.toLowerCase();
      const peerId = localPeerId ?? 'device-a';

      (async () => {
        try {
          if (activeCallId == null) {
            setActiveCall(callId);
          }
          if (callRoomUnsub == null) {
            callRoomUnsub = await joinCallRoom(callId, onCallRoomMessage);
          }
          await publishCallAccepted(callId, peerId);
          console.log('[callService] auto-published call.accepted for', callId);
          setSignalingIssue(null);
        } catch (e) {
          console.warn('[callService] auto-publish call.accepted failed', e);
          recordSignalingIssue(e);
        }
      })();
    }
  });

  syncSnapshotFromNative();
  appStateSubscription = AppState.addEventListener(
    'change',
    (nextStatus: AppStateStatus) => {
      if (nextStatus === 'active') {
        syncSnapshotFromNative();
      }
    },
  );

  void ensureInviteInbox();
  attachWebRtcLocalPublisher();
  if (isNativeCallBridgeAvailable()) {
    void registerVoipPushes().catch((e) => {
      console.warn('[callService] registerVoipPushes failed', e);
      recordSignalingIssue(e);
    });
    voipPushTokenUnsub = addVoipPushTokenListener(({ token }) => {
      if (token) {
        console.log('[callService] VoIP push token available');
      }
    });
    voipPushInviteUnsub = addVoipPushInviteListener(handleVoipPushInvite);
    callEvidenceUnsub = addCallEvidenceReadyListener((payload) => {
      if (
        payload.schemaVersion < supportedEvidenceSchemaMin ||
        payload.schemaVersion > supportedEvidenceSchemaMax
      ) {
        console.warn(
          `[callService] dropping unsupported call evidence schema v${payload.schemaVersion}`,
        );
        return;
      }
      if (!payload.callId || consumedEvidenceCallIds.has(payload.callId)) {
        return;
      }
      // Keep JS-side dedupe even though native also fences emission.
      // This protects against listener reattach/replay races during app lifecycle churn.
      markEvidenceCallIdConsumed(payload.callId);
      publishCallEvidence(payload);
    });
  }
}

export function stopCallService(): void {
  if (!started) {
    return;
  }
  nativeUnsubscribe?.();
  nativeUnsubscribe = null;
  webRtcLocalUnsub?.();
  webRtcLocalUnsub = null;
  inviteInboxUnsub?.();
  inviteInboxUnsub = null;
  voipPushInviteUnsub?.();
  voipPushInviteUnsub = null;
  voipPushTokenUnsub?.();
  voipPushTokenUnsub = null;
  callEvidenceUnsub?.();
  callEvidenceUnsub = null;
  appStateSubscription?.remove();
  appStateSubscription = null;
  cleanupCallRoomSubscription();
  started = false;
  clearActiveCall();
  localPeerId = null;
  setSignalingIssue(null);
  lastCallEvidence = null;
  consumedEvidenceCallIds.clear();
  consumedEvidenceCallIdOrder.length = 0;
  replaceSession(createIdleCallSessionSnapshot());
}

export function reportIncomingCall(
  callId: string | null | undefined,
  handle: string,
  peerId: string,
): Promise<void> {
  return nativeReportIncomingCall(callId, handle, peerId);
}

export async function placeOutgoingSignaledCall(
  handle: string,
  receiverId: string,
): Promise<void> {
  if (localPeerId == null) {
    const message = 'configureCallSignaling before placing a call';
    setSignalingIssue(message);
    throw new Error(message);
  }
  const callId = createCallId();
  setActiveCall(callId);
  try {
    cleanupCallRoomSubscription();
    callRoomUnsub = await joinCallRoom(callId, onCallRoomMessage);
    const meta = {
      callId,
      callerId: localPeerId,
      receiverId,
      createdAt: new Date().toISOString(),
    };
    await publishCallInviteToInbox(meta);
    await nativeStartOutgoingCall(callId, handle, receiverId);
    setSignalingIssue(null);
  } catch (error) {
    recordSignalingIssue(error);
    cleanupCallRoomSubscription();
    clearActiveCall();
    throw error;
  }
}

export function startOutgoingCall(
  callId: string | null | undefined,
  handle: string,
  peerId: string,
): Promise<void> {
  return nativeStartOutgoingCall(callId, handle, peerId);
}

export async function answerCall(): Promise<void> {
  // If answering a push-originated call, activeCallId may not be set yet.
  // Pull it from the native canonical session as a fallback.
  if (activeCallId == null) {
    try {
      const snap = await getCallSession();
      if (snap.callId) {
        console.log('[callService] answerCall: recovered activeCallId from native:', snap.callId);
        setActiveCall(snap.callId);
        if (callRoomUnsub == null) {
          callRoomUnsub = await joinCallRoom(snap.callId, onCallRoomMessage);
        }
      }
    } catch (e) {
      console.warn('[callService] answerCall: failed to recover call state', e);
    }
  }

  await nativeAnswerCall();

  const callId = activeCallId;
  const peerId = localPeerId ?? 'device-a';
  if (callId != null) {
    try {
      if (callRoomUnsub == null) {
        callRoomUnsub = await joinCallRoom(callId, onCallRoomMessage);
      }
      await publishCallAccepted(callId, peerId);
      console.log('[callService] publishCallAccepted OK for', callId);
      setSignalingIssue(null);
    } catch (e) {
      console.warn('[callService] publishCallAccepted failed', e);
      recordSignalingIssue(e);
    }
  } else {
    console.warn('[callService] answerCall: no activeCallId, cannot publish accepted');
  }
}

export async function declineCall(): Promise<void> {
  if (activeCallId != null) {
    try {
      await publishReject(activeCallId);
      setSignalingIssue(null);
    } catch (e) {
      console.warn('[callService] publishReject failed', e);
      recordSignalingIssue(e);
    }
  }
  cleanupCallRoomSubscription();
  clearActiveCall();
  await nativeDeclineCall();
}

export async function endCall(): Promise<void> {
  if (activeCallId != null) {
    try {
      await publishEnd(activeCallId);
      setSignalingIssue(null);
    } catch (e) {
      console.warn('[callService] publishEnd failed', e);
      recordSignalingIssue(e);
    }
  }
  cleanupCallRoomSubscription();
  clearActiveCall();
  await nativeEndCall();
}

export function setMuted(muted: boolean): Promise<void> {
  return nativeSetMuted(muted);
}

export function setSpeakerOn(on: boolean): Promise<void> {
  return nativeSetSpeakerOn(on);
}

export function isCallSessionActiveForUi(session: CallSessionSnapshot): boolean {
  switch (session.state) {
    case CallState.Idle:
    case CallState.Ended:
    case CallState.Failed:
      return false;
    default:
      return true;
  }
}
