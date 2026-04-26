/**
 * callBridge — wires teammates' callService into our zustand call store.
 *
 * Backend ownership stays exactly as their docs describe:
 *   - callService.ts owns Supabase signaling lifecycle + native bridge orchestration
 *   - CallSessionSnapshot is the canonical state object emitted by native CallKit / WebRTC
 *   - Text-pipeline evidence is a separate evidence stream; we mirror it
 *     into the archive entry on call end + cache it per call id.
 *
 * This module:
 *   1. Installs the service (`startCallService`) when a session handle exists
 *   2. Subscribes to CallSessionSnapshot updates and mirrors them into our
 *      lighter-weight `useCall` store so all our UI components keep working
 *   3. Maps their detailed CallState machine + score/threshold/alertTriggered
 *      into our simpler { state, warningTier } shape
 *   4. Subscribes to call-evidence updates from the text pipeline and
 *      caches them per call id so they can be attached to the archive on end
 *   5. Auto-logs flagged calls into our archive store when a real call ends
 *   6. Adds an Android receive fallback so the IncomingCallScreen UI is
 *      rehearsable on Android dev (no native CallKit module there)
 *   7. Provides `callActions` — the single place the UI dispatches from.
 *      It routes to the backend during real calls and to our local zustand
 *      logic during scripted demos so both code paths share the same screens.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  answerCall as svcAnswer,
  declineCall as svcDecline,
  endCall as svcEnd,
  configureCallSignaling,
  getLastCallEvidence,
  placeOutgoingSignaledCall,
  setMuted as svcSetMuted,
  setSpeakerOn as svcSetSpeakerOn,
  startCallService,
  stopCallService,
  subscribeToCallEvidence,
  subscribeToCallSession,
  subscribeToSignalingIssue,
  type CallEvidencePayload,
} from '../services/callService';
import { joinInviteInbox } from '../services/signalingService';
import { isNativeCallBridgeAvailable } from '../bridge/nativeCallBridge';
import {
  CallState as TheirCallState,
  type CallSessionSnapshot,
} from '../types/callSession';
import { useArchive } from './archive';
import { useCall, type CallState as OurCallState, type WarningTier } from './call';
import { useSession } from './session';

const MAX_EVIDENCE_SEGMENTS = 12;

function toDisplayRuleHits(ruleHits: string[]): string[] {
  return Array.from(
    new Set(
      ruleHits
        .map((rule) => rule.trim())
        .filter((rule) => rule.length > 0)
        .map((rule) => rule.replace(/_/g, ' ')),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

function mapState(theirs: TheirCallState): OurCallState {
  switch (theirs) {
    case TheirCallState.Incoming:
    case TheirCallState.Ringing:
      return 'ringing';
    case TheirCallState.Connecting:
    case TheirCallState.Connected:
    case TheirCallState.Reconnecting:
      return 'in_call';
    default:
      return 'idle';
  }
}

function mapWarningTier(
  score: number,
  threshold: number,
  alertTriggered: boolean,
): WarningTier {
  if (alertTriggered || score >= threshold) return 'hard';
  if (score >= threshold * 0.5) return 'soft';
  return 'none';
}

/**
 * Mount this hook once near the root (we put it in App.tsx) to keep the
 * service running while a user is signed in.
 */
export function useCallBridge(): {
  signalingIssue: string | null;
} {
  const handle = useSession(s => s.handle);
  const lastSnapshotRef = useRef<CallSessionSnapshot | null>(null);
  const evidenceByCallIdRef = useRef(new Map<string, CallEvidencePayload>());
  const issueRef = useRef<string | null>(null);
  const issueListenersRef = useRef(new Set<(v: string | null) => void>());
  const trigger = useTriggerSignalingRender(issueListenersRef);

  useEffect(() => {
    if (handle == null) return;

    // localPeerId = my @handle (used for inbox:{me} subscription so I can
    // be called by name). remotePeerId is the *default* receiver if the
    // call surface ever needs one without an explicit pick — in practice
    // every outgoing call goes through PlaceCallSheet which passes the
    // receiver explicitly, so this default is rarely hit. We point it at
    // @bot since bot is always reachable as a fallback.
    configureCallSignaling({
      localPeerId: handle,
      remotePeerId: 'bot',
    });
    startCallService();

    const unsubSession = subscribeToCallSession(snap => {
      const last = lastSnapshotRef.current;
      lastSnapshotRef.current = snap;

      // A real (native CallKit / WebRTC) call has a non-empty callId and
      // is in a non-idle state. When that arrives we always prefer it over
      // any stale demo state — otherwise a left-over `demoActive=true`
      // from a previous scripted run would silently drop every real
      // inbound update and the InCallScreen never mounts (black screen).
      const isRealCallActive =
        !!snap.callId && snap.state !== TheirCallState.Idle;
      const demoActive = useCall.getState().demoActive;
      if (demoActive && !isRealCallActive) {
        // Demo is driving and no real call is in flight — let the demo
        // own the store.
        return;
      }
      if (demoActive && isRealCallActive) {
        console.log(
          '[callBridge] real call detected while demoActive=true — clearing demo state',
        );
        // Stop the scripted demo immediately so it can't keep mutating
        // the score / transcript while a real call is live.
        useCall.getState().stopDemoFlow();
      }

      // Detect end-of-call → log to archive if it was ever flagged.
      const wasActive =
        last != null &&
        (last.state === TheirCallState.Connected ||
          last.state === TheirCallState.Connecting ||
          last.state === TheirCallState.Ringing ||
          last.state === TheirCallState.Reconnecting);
      const isTerminal =
        snap.state === TheirCallState.Ended ||
        snap.state === TheirCallState.Failed ||
        (snap.state === TheirCallState.Idle && !snap.callId);

      if (wasActive && isTerminal && last) {
        const wasFlagged =
          last.alertTriggered ||
          last.analysisScore >= Math.max(1, last.analysisThreshold * 0.5);
        if (wasFlagged) {
          const evidence = evidenceByCallIdRef.current.get(last.callId);
          const evidenceTranscript =
            evidence?.segments
              .map(segment => segment.text.trim())
              .filter(line => line.length > 0) ?? [];
          const transcript =
            evidenceTranscript.length > 0
              ? Array.from(new Set(evidenceTranscript)).slice(0, 8)
              : last.lastTranscriptSnippet
                ? [last.lastTranscriptSnippet]
                : [];
          const tier: 'soft' | 'hard' =
            last.alertTriggered || last.analysisScore >= last.analysisThreshold
              ? 'hard'
              : 'soft';
          const startedAt = last.startedAt ?? Date.now();
          const endedAt = last.endedAt ?? Date.now();
          const archive = useArchive.getState();
          archive.addFlaggedCall({
            callId: last.callId || undefined,
            source: 'native',
            caller: {
              handle: last.peerId || 'unknown',
              displayName: last.peerId || 'Unknown caller',
              number: last.peerId || '',
            },
            durationSec: Math.max(0, Math.floor((endedAt - startedAt) / 1000)),
            tier,
            peakScore: last.analysisScore,
            timeline: [{ t: 0, score: last.analysisScore }],
            transcript,
            transcriptSegments:
              evidence?.segments
                ?.filter((segment) => segment.text.trim().length > 0)
                .slice(0, MAX_EVIDENCE_SEGMENTS)
                .map((segment) => ({
                  startMs: segment.startMs,
                  endMs: segment.endMs,
                  text: segment.text.trim(),
                  asrConfidence: segment.asrConfidence,
                })) ?? [],
            textRiskEvents: evidence?.textRiskEvents ?? [],
            aiTextMaxProb: evidence?.aiTextMaxProb ?? last.textAiProb,
            fraudMaxProb: evidence?.fraudMaxProb ?? last.textFraudProb,
            finalTextPoints: evidence?.finalTextPoints ?? last.textRiskPoints,
          });
        }
      }

      const liveEvidence = snap.callId
        ? evidenceByCallIdRef.current.get(snap.callId)
        : undefined;
      const evidenceRuleHits = (liveEvidence?.textRiskEvents ?? []).flatMap(
        event => event.ruleHits,
      );
      const liveRuleHits = toDisplayRuleHits(
        evidenceRuleHits.length > 0
          ? evidenceRuleHits
          : snap.textRuleHits,
      );
      const evidenceSnippet =
        liveEvidence?.segments
          ?.slice()
          .reverse()
          .find((segment) => segment.text.trim().length > 0)
          ?.text.trim() ?? '';

      useCall.setState({
        state: mapState(snap.state),
        warningTier: mapWarningTier(
          snap.analysisScore,
          snap.analysisThreshold,
          snap.alertTriggered,
        ),
        caller: snap.peerId
          ? {
              handle: snap.peerId,
              displayName: snap.peerId,
              number: snap.peerId,
            }
          : null,
        score: snap.analysisScore,
        callStartedAt: snap.startedAt,
        textAiProb: Math.max(snap.textAiProb, liveEvidence?.aiTextMaxProb ?? 0),
        textFraudProb: Math.max(snap.textFraudProb, liveEvidence?.fraudMaxProb ?? 0),
        textRiskPoints: Math.max(
          snap.textRiskPoints,
          liveEvidence?.finalTextPoints ?? snap.textRiskPoints,
        ),
        lastTranscriptSnippet: evidenceSnippet || snap.lastTranscriptSnippet,
        textRuleHits: liveRuleHits,
      });
    });

    const unsubIssue = subscribeToSignalingIssue(issue => {
      issueRef.current = issue;
      trigger();
    });

    // Hydrate any pre-existing call evidence (covers the case where the
    // text pipeline emitted before the bridge mounted).
    const existingEvidence = getLastCallEvidence();
    if (existingEvidence?.callId) {
      evidenceByCallIdRef.current.set(existingEvidence.callId, existingEvidence);
    }
    const unsubEvidence = subscribeToCallEvidence(evidence => {
      evidenceByCallIdRef.current.set(evidence.callId, evidence);
      useArchive.getState().upsertEvidence(evidence.callId, evidence);
    });
    const evidenceByCallId = evidenceByCallIdRef.current;

    // ── Android (and any platform without the native CallKit/WebRTC
    //    bridge) receive fallback ──
    // Their callService also subscribes to the inbox and tries to call
    // nativeReportIncomingCall, which throws on Android. We attach a
    // parallel listener here that drops the invite straight into our
    // local zustand store so IncomingCallScreen can pop up regardless,
    // letting the receive UI be rehearsed end-to-end on Android dev.
    let inboxFallbackUnsub: (() => void) | null = null;
    const isNative = isNativeCallBridgeAvailable();
    console.log(
      `[callBridge] handle=${handle}, native bridge available=${isNative}, ` +
        `Android receive fallback ${isNative ? 'SKIPPED' : 'WILL ATTACH'}`,
    );
    if (!isNative) {
      void joinInviteInbox(handle, invite => {
        const cur = useCall.getState();
        console.log(
          `[callBridge] inbox invite received! callerId=${invite.callerId}, ` +
            `receiverId=${invite.receiverId}, current call state=${cur.state}`,
        );
        // Avoid double-firing if a real call session is already active.
        if (cur.state !== 'idle') {
          console.log('[callBridge] ignoring invite — already in a call');
          return;
        }
        useCall.getState().ring({
          handle: invite.callerId,
          displayName: invite.callerId,
          number: invite.callerId,
        });
      })
        .then(unsub => {
          console.log(`[callBridge] inbox subscription attached for @${handle}`);
          inboxFallbackUnsub = unsub;
        })
        .catch(e => {
          // Surface as a signaling issue so the user can see why receive
          // isn't working in dev (e.g., bad Supabase env).
          console.warn(
            `[callBridge] inbox subscribe FAILED for @${handle}:`,
            e?.message ?? e,
          );
          issueRef.current =
            e?.userMessage ?? e?.message ?? 'Inbox subscribe failed.';
          trigger();
        });
    }

    return () => {
      unsubSession();
      unsubIssue();
      unsubEvidence();
      inboxFallbackUnsub?.();
      evidenceByCallIdRef.current.clear();
      stopCallService();
    };
  }, [handle, trigger]);

  return { signalingIssue: issueRef.current };
}

// ---- Actions: single dispatch point shared by demo + real flows ----

export const callActions = {
  /** Outgoing call via Supabase signaling + native CallKit. */
  async place(displayName: string, receiverId: string): Promise<void> {
    await placeOutgoingSignaledCall(displayName, receiverId);
  },

  /** Answer current call. Routes to demo state if a scripted demo is active. */
  async answer(): Promise<void> {
    if (useCall.getState().demoActive) {
      useCall.getState().answer();
      return;
    }
    await svcAnswer();
  },

  async decline(): Promise<void> {
    if (useCall.getState().demoActive) {
      useCall.getState().decline();
      return;
    }
    await svcDecline();
  },

  async end(): Promise<void> {
    if (useCall.getState().demoActive) {
      useCall.getState().end();
      return;
    }
    await svcEnd();
  },

  setMuted(muted: boolean): Promise<void> {
    if (useCall.getState().demoActive) {
      return Promise.resolve();
    }
    return svcSetMuted(muted);
  },

  setSpeakerOn(on: boolean): Promise<void> {
    if (useCall.getState().demoActive) {
      return Promise.resolve();
    }
    return svcSetSpeakerOn(on);
  },
};

// ---- internal: tiny re-render trigger for the signaling-issue ref ----

function useTriggerSignalingRender(
  _ref: React.MutableRefObject<Set<(v: string | null) => void>>,
): () => void {
  const [, setTick] = useState(0);
  return useCallback(() => setTick(t => t + 1), []);
}
