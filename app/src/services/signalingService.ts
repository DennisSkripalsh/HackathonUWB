import type { RealtimeChannel } from '@supabase/supabase-js';

import { createSupabaseFailure, getSupabaseClient } from './supabaseClient';
import {
  isSignalingMessage,
  SIGNALING_BROADCAST_EVENT,
  type CallAcceptedPayload,
  type CallEndPayload,
  type CallInvitePayload,
  type CallRejectPayload,
  type CallRoomMetadata,
  type IceCandidatePayload,
  type SignalingMessage,
  type SdpAnswerPayload,
  type SdpOfferPayload,
} from '../types/signaling';

export type SignalingHandler = (message: SignalingMessage) => void;

type RoomEntry = {
  channel: RealtimeChannel;
  listeners: Set<SignalingHandler>;
  refCount: number;
};

const rooms = new Map<string, RoomEntry>();

function channelNameForCall(callId: string): string {
  return `call:${callId}`;
}

function parsePayload(raw: unknown): SignalingMessage | null {
  if (!isSignalingMessage(raw)) {
    return null;
  }
  return raw;
}

export async function joinCallRoom(
  callId: string,
  onMessage?: SignalingHandler,
): Promise<() => void> {
  const supabase = getSupabaseClient();
  let entry = rooms.get(callId);

  if (!entry) {
    const channel = supabase.channel(channelNameForCall(callId), {
      config: { broadcast: { self: true } },
    });

    entry = { channel, listeners: new Set(), refCount: 0 };

    channel.on('broadcast', { event: SIGNALING_BROADCAST_EVENT }, (envelope) => {
      const payload =
        envelope &&
        typeof envelope === 'object' &&
        'payload' in envelope
          ? (envelope as { payload?: unknown }).payload
          : envelope;
      const msg = parsePayload(payload);
      if (msg == null) {
        return;
      }
      const dispatchTo = entry!.listeners;
      dispatchTo.forEach((fn) => {
        fn(msg);
      });
    });

    await new Promise<void>((resolve, reject) => {
      channel.subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          resolve();
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          reject(
            createSupabaseFailure(
              'REALTIME_SUBSCRIBE_FAILED',
              `Call room subscribe failed: ${status}`,
              'Unable to connect to Supabase call channel.',
              err,
            ),
          );
        }
      });
    });

    rooms.set(callId, entry);
  }

  entry.refCount += 1;
  if (onMessage) {
    entry.listeners.add(onMessage);
  }

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const current = rooms.get(callId);
    if (!current) {
      return;
    }
    if (onMessage) {
      current.listeners.delete(onMessage);
    }
    current.refCount -= 1;
    if (current.refCount <= 0) {
      void current.channel.unsubscribe();
      rooms.delete(callId);
    }
  };
}

export function isInCallRoom(callId: string): boolean {
  return rooms.has(callId);
}

export async function publishSignaling(
  callId: string,
  message: SignalingMessage,
): Promise<void> {
  const entry = rooms.get(callId);
  if (!entry) {
    throw new Error(
      `Not subscribed to call room "${callId}". Await joinCallRoom(callId) before publishing.`,
    );
  }
  const result = await entry.channel.send({
    type: 'broadcast',
    event: SIGNALING_BROADCAST_EVENT,
    payload: message,
  });
  if (result === 'error') {
    throw createSupabaseFailure(
      'REALTIME_SEND_FAILED',
      'Realtime broadcast send returned error',
      'Could not send signaling message.',
    );
  }
}

export async function publishOffer(callId: string, sdp: string): Promise<void> {
  const message: SdpOfferPayload = { kind: 'sdp.offer', callId, type: 'offer', sdp };
  await publishSignaling(callId, message);
}

export async function publishAnswer(callId: string, sdp: string): Promise<void> {
  const message: SdpAnswerPayload = { kind: 'sdp.answer', callId, type: 'answer', sdp };
  await publishSignaling(callId, message);
}

export async function publishIceCandidate(
  callId: string,
  init: Pick<IceCandidatePayload, 'candidate' | 'sdpMid' | 'sdpMLineIndex' | 'usernameFragment'>,
): Promise<void> {
  const message: IceCandidatePayload = {
    kind: 'ice.candidate',
    callId,
    candidate: init.candidate ?? null,
    sdpMid: init.sdpMid ?? null,
    sdpMLineIndex: init.sdpMLineIndex ?? null,
    usernameFragment: init.usernameFragment,
  };
  await publishSignaling(callId, message);
}

export async function publishReject(callId: string, reason?: string): Promise<void> {
  const message: CallRejectPayload = { kind: 'call.reject', callId, reason };
  await publishSignaling(callId, message);
}

export async function publishEnd(callId: string, reason?: string): Promise<void> {
  const message: CallEndPayload = { kind: 'call.end', callId, reason };
  await publishSignaling(callId, message);
}

export async function publishCallAccepted(callId: string, byPeerId: string): Promise<void> {
  const message: CallAcceptedPayload = { kind: 'call.accepted', callId, byPeerId };
  await publishSignaling(callId, message);
}

// --- Inbox: deliver call.invite to receiverId ---

function inboxChannelName(userId: string): string {
  return `inbox:${userId}`;
}

type InboxEntry = {
  channel: RealtimeChannel;
  listeners: Set<(invite: CallInvitePayload) => void>;
  refCount: number;
};

const inboxRooms = new Map<string, InboxEntry>();

export async function joinInviteInbox(
  localUserId: string,
  onInvite: (invite: CallInvitePayload) => void,
): Promise<() => void> {
  const supabase = getSupabaseClient();
  let entry = inboxRooms.get(localUserId);

  if (!entry) {
    const channel = supabase.channel(inboxChannelName(localUserId), {
      config: { broadcast: { self: true } },
    });
    entry = { channel, listeners: new Set(), refCount: 0 };

    channel.on('broadcast', { event: SIGNALING_BROADCAST_EVENT }, (envelope) => {
      const raw =
        envelope &&
        typeof envelope === 'object' &&
        'payload' in envelope
          ? (envelope as { payload?: unknown }).payload
          : envelope;
      if (!isSignalingMessage(raw) || raw.kind !== 'call.invite') {
        return;
      }
      const invite = raw as CallInvitePayload;
      entry!.listeners.forEach((fn) => {
        fn(invite);
      });
    });

    await new Promise<void>((resolve, reject) => {
      console.log(`[signaling] subscribing to channel: ${inboxChannelName(localUserId)}`);
      channel.subscribe((status, err) => {
        console.log(`[signaling] inbox subscribe status: ${status}`, err ?? '');
        if (status === 'SUBSCRIBED') {
          resolve();
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          reject(
            createSupabaseFailure(
              'REALTIME_SUBSCRIBE_FAILED',
              `Inbox subscribe failed: ${status}`,
              'Unable to subscribe to incoming-call inbox.',
              err,
            ),
          );
        }
      });
    });

    console.log(`[signaling] inbox subscribed for ${localUserId}`);
    inboxRooms.set(localUserId, entry);
  }

  entry.refCount += 1;
  entry.listeners.add(onInvite);

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const current = inboxRooms.get(localUserId);
    if (!current) {
      return;
    }
    current.listeners.delete(onInvite);
    current.refCount -= 1;
    if (current.refCount <= 0) {
      void current.channel.unsubscribe();
      inboxRooms.delete(localUserId);
    }
  };
}

export async function publishCallInviteToInbox(meta: CallRoomMetadata): Promise<void> {
  const supabase = getSupabaseClient();
  const channel = supabase.channel(inboxChannelName(meta.receiverId), {
    config: { broadcast: { self: true } },
  });
  const payload: CallInvitePayload = { kind: 'call.invite', ...meta };
  const result = await channel.send({
    type: 'broadcast',
    event: SIGNALING_BROADCAST_EVENT,
    payload,
  });
  if (result === 'error') {
    throw createSupabaseFailure(
      'REALTIME_SEND_FAILED',
      'Inbox invite send failed',
      'Could not send call invite via Supabase.',
    );
  }
}
