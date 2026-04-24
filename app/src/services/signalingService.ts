import { supabase } from './supabaseClient';
import type { RealtimeChannel } from '@supabase/supabase-js';

const CHANNEL_NAME = 'call:demo';

export type SignalingMessage =
  | { type: 'sdp-offer'; sdp: string }
  | { type: 'sdp-answer'; sdp: string }
  | { type: 'ice-candidate'; candidate: string }
  | { type: 'hang-up' };

type SignalingCallback = (message: SignalingMessage) => void;

let channel: RealtimeChannel | null = null;

export const signalingService = {
  subscribe(onMessage: SignalingCallback): RealtimeChannel {
    channel = supabase
      .channel(CHANNEL_NAME)
      .on('broadcast', { event: 'signaling' }, ({ payload }) => {
        onMessage(payload as SignalingMessage);
      })
      .subscribe();

    return channel;
  },

  async send(message: SignalingMessage): Promise<void> {
    if (!channel) {
      throw new Error('Not subscribed to signaling channel');
    }
    await channel.send({
      type: 'broadcast',
      event: 'signaling',
      payload: message,
    });
  },

  unsubscribe(): void {
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
  },
};
