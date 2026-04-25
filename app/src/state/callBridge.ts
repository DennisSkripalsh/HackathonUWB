/**
 * callBridge — wires teammates' callService into our zustand call store.
 *
 * Backend ownership stays exactly as their docs describe:
 *   - callService.ts owns Supabase signaling lifecycle + native bridge orchestration
 *   - CallSessionSnapshot is the canonical state object emitted by native CallKit / WebRTC
 *
 * This module:
 *   1. Installs the service (`startCallService`) when a session handle exists
 *   2. Subscribes to CallSessionSnapshot updates and mirrors them into our
 *      lighter-weight `useCall` store so all our UI components keep working
 *   3. Maps their detailed CallState machine + score/threshold/alertTriggered
 *      into our simpler { state, warningTier } shape
 *   4. Auto-logs flagged calls into our archive store when a real call ends
 *   5. Provides `callActions` — the single place the UI dispatches from.
 *      It routes to the backend during real calls and to our local zustand
 *      logic during scripted demos so both code paths share the same screens.
 */
import { useEffect, useRef } from 'react';
import {
  answerCall as svcAnswer,
  declineCall as svcDecline,
  endCall as svcEnd,
  configureCallSignaling,
  placeOutgoingSignaledCall,
  setMuted as svcSetMuted,
  setSpeakerOn as svcSetSpeakerOn,
  startCallService,
  stopCallService,
  subscribeToCallSession,
  subscribeToSignalingIssue,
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
  const issueRef = useRef<string | null>(null);
  const issueListenersRef = useRef(new Set<(v: string | null) => void>());
  const trigger = useTriggerSignalingRender(issueListenersRef);

  useEffect(() => {
    if (handle == null) return;

    // For a hackathon two-device demo we hardcode a sibling peer id;
    // any real product flow would replace this with a contact picker.
    configureCallSignaling({
      localPeerId: handle,
      remotePeerId: handle === 'device-a' ? 'device-b' : 'device-a',
    });
    startCallService();

    const unsubSession = subscribeToCallSession(snap => {
      const last = lastSnapshotRef.current;
      lastSnapshotRef.current = snap;

      // Pause backend syncing while a scripted demo is driving local state.
      if (useCall.getState().demoActive) return;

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
          const tier: 'soft' | 'hard' =
            last.alertTriggered || last.analysisScore >= last.analysisThreshold
              ? 'hard'
              : 'soft';
          const startedAt = last.startedAt ?? Date.now();
          const endedAt = last.endedAt ?? Date.now();
          useArchive.getState().addFlaggedCall({
            caller: {
              handle: last.peerId || 'unknown',
              displayName: last.peerId || 'Unknown caller',
              number: last.peerId || '',
            },
            durationSec: Math.max(0, Math.floor((endedAt - startedAt) / 1000)),
            tier,
            peakScore: last.analysisScore,
            timeline: [{ t: 0, score: last.analysisScore }],
            transcript: [],
          });
        }
      }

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
      });
    });

    const unsubIssue = subscribeToSignalingIssue(issue => {
      issueRef.current = issue;
      trigger();
    });

    // ── Android (and any platform without the native CallKit/WebRTC
    //    bridge) receive fallback ──
    // Their callService also subscribes to the inbox and tries to call
    // nativeReportIncomingCall, which throws on Android. We attach a
    // parallel listener here that drops the invite straight into our
    // local zustand store so IncomingCallScreen can pop up regardless,
    // letting the receive UI be rehearsed end-to-end on Android dev.
    let inboxFallbackUnsub: (() => void) | null = null;
    if (!isNativeCallBridgeAvailable()) {
      void joinInviteInbox(handle, invite => {
        // Avoid double-firing if a real call session is already active.
        const cur = useCall.getState();
        if (cur.state !== 'idle') return;
        useCall.getState().ring({
          handle: invite.callerId,
          displayName: invite.callerId,
          number: invite.callerId,
        });
      })
        .then(unsub => {
          inboxFallbackUnsub = unsub;
        })
        .catch(e => {
          // Surface as a signaling issue so the user can see why receive
          // isn't working in dev (e.g., bad Supabase env).
          issueRef.current =
            e?.userMessage ?? e?.message ?? 'Inbox subscribe failed.';
          trigger();
        });
    }

    return () => {
      unsubSession();
      unsubIssue();
      inboxFallbackUnsub?.();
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

import { useState, useCallback } from 'react';

function useTriggerSignalingRender(
  _ref: React.MutableRefObject<Set<(v: string | null) => void>>,
): () => void {
  const [, setTick] = useState(0);
  return useCallback(() => setTick(t => t + 1), []);
}
