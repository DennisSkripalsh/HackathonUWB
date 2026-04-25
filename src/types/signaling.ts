/**
 * Phase 2 signaling contract: Supabase Realtime broadcast payloads on `call:{callId}`.
 * No database schema required — envelopes are opaque JSON in broadcast events.
 */

/** Single broadcast event name on each call channel (payload is a `SignalingMessage`). */
export const SIGNALING_BROADCAST_EVENT = 'signaling' as const;

/** Room / invite metadata (required for session lifecycle in the plan). */
export type CallRoomMetadata = {
  callId: string;
  callerId: string;
  receiverId: string;
  /** ISO-8601 timestamp when the call session was created. */
  createdAt: string;
};

export type SdpOfferPayload = {
  kind: 'sdp.offer';
  callId: string;
  type: 'offer';
  sdp: string;
};

export type SdpAnswerPayload = {
  kind: 'sdp.answer';
  callId: string;
  type: 'answer';
  sdp: string;
};

/** Mirrors RTCIceCandidateInit fields needed for `addIceCandidate`. */
export type IceCandidatePayload = {
  kind: 'ice.candidate';
  callId: string;
  candidate: string | null;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
};

export type CallRejectPayload = {
  kind: 'call.reject';
  callId: string;
  /** Optional human/debug reason; not shown to users in this skeleton. */
  reason?: string;
};

export type CallEndPayload = {
  kind: 'call.end';
  callId: string;
  reason?: string;
};

/** Callee answered (CallKit); peers can start SDP exchange (orchestration only here). */
export type CallAcceptedPayload = {
  kind: 'call.accepted';
  callId: string;
  byPeerId: string;
};

/** Announces a call room so the callee can join `call:{callId}` and receive SDP/ICE. */
export type CallInvitePayload = {
  kind: 'call.invite';
} & CallRoomMetadata;

export type SignalingMessage =
  | CallInvitePayload
  | CallAcceptedPayload
  | SdpOfferPayload
  | SdpAnswerPayload
  | IceCandidatePayload
  | CallRejectPayload
  | CallEndPayload;

export type SignalingMessageKind = SignalingMessage['kind'];

export function isCallInvitePayload(value: unknown): value is CallInvitePayload {
  if (value == null || typeof value !== 'object') return false;
  const o = value as Record<string, unknown>;
  return (
    o.kind === 'call.invite' &&
    typeof o.callId === 'string' &&
    typeof o.callerId === 'string' &&
    typeof o.receiverId === 'string' &&
    typeof o.createdAt === 'string'
  );
}

export function isSignalingMessage(value: unknown): value is SignalingMessage {
  if (value == null || typeof value !== 'object') return false;
  const o = value as Record<string, unknown>;
  const kind = o.kind;
  if (typeof kind !== 'string') return false;
  switch (kind) {
    case 'call.invite':
      return (
        typeof o.callId === 'string' &&
        typeof o.callerId === 'string' &&
        typeof o.receiverId === 'string' &&
        typeof o.createdAt === 'string'
      );
    case 'call.accepted':
      return typeof o.callId === 'string' && typeof o.byPeerId === 'string';
    case 'sdp.offer':
      return (
        typeof o.callId === 'string' &&
        o.type === 'offer' &&
        typeof o.sdp === 'string'
      );
    case 'sdp.answer':
      return (
        typeof o.callId === 'string' &&
        o.type === 'answer' &&
        typeof o.sdp === 'string'
      );
    case 'ice.candidate':
      return (
        typeof o.callId === 'string' &&
        ('candidate' in o) &&
        (o.candidate === null || typeof o.candidate === 'string')
      );
    case 'call.reject':
      return typeof o.callId === 'string';
    case 'call.end':
      return typeof o.callId === 'string';
    default:
      return false;
  }
}
