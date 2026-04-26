// Layer 0 — caller blocklist.
//
// Queries the `blocked_peers` Supabase table to decide whether an inbound
// invite should be silently rejected before CallKit / WebRTC engages.
//
// Two block paths:
//   1. Personal block: this receiver has blocked that peer themselves.
//   2. Community auto-block: COMMUNITY_BLOCK_THRESHOLD distinct receivers
//      have independently blocked that peer — we treat it as a community
//      consensus and reject for everyone, regardless of personal action.
//
// Schema lives in db/migrations/001_blocked_peers.sql.
//
// All lookups fail-open: if the DB is unreachable, the call is allowed
// through. We never want a transient network blip to drop a legit call.

import { getSupabaseClient } from './supabaseClient';

const TABLE = 'blocked_peers';

// Number of distinct blockers required before a peer is auto-blocked
// for everyone. Lower = stricter community signal, more false positives.
// Three is the typical "trusted minority" threshold (e.g. Hiya / RoboKiller
// reputation systems use similar small-N thresholds for early signal).
export const COMMUNITY_BLOCK_THRESHOLD = 3;

export type BlockedPeerEntry = {
  peerId: string;
  reason: string | null;
  blockedAt: string;
};

export type BlockReason =
  | { kind: 'personal' }
  | { kind: 'community'; reportCount: number }
  | { kind: 'allow' };

async function hasPersonalBlock(
  blockerPeerId: string,
  blockedPeerId: string,
): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseClient()
      .from(TABLE)
      .select('id')
      .eq('blocker_peer_id', blockerPeerId)
      .eq('blocked_peer_id', blockedPeerId)
      .limit(1)
      .maybeSingle();
    if (error) {
      console.warn(
        '[blocklist] personal lookup failed; defaulting to not-blocked:',
        error.message,
      );
      return false;
    }
    return data != null;
  } catch (e) {
    console.warn('[blocklist] personal lookup threw; defaulting to not-blocked:', e);
    return false;
  }
}

export async function getCommunityReportCount(
  blockedPeerId: string,
): Promise<number> {
  if (!blockedPeerId) {
    return 0;
  }
  try {
    // UNIQUE(blocker_peer_id, blocked_peer_id) means row count == distinct blockers.
    const { count, error } = await getSupabaseClient()
      .from(TABLE)
      .select('blocker_peer_id', { count: 'exact', head: true })
      .eq('blocked_peer_id', blockedPeerId);
    if (error) {
      console.warn(
        '[blocklist] community count failed; defaulting to 0:',
        error.message,
      );
      return 0;
    }
    return count ?? 0;
  } catch (e) {
    console.warn('[blocklist] community count threw; defaulting to 0:', e);
    return 0;
  }
}

export async function evaluateBlock(
  blockerPeerId: string,
  blockedPeerId: string,
): Promise<BlockReason> {
  if (!blockerPeerId || !blockedPeerId) {
    return { kind: 'allow' };
  }
  const [personal, communityCount] = await Promise.all([
    hasPersonalBlock(blockerPeerId, blockedPeerId),
    getCommunityReportCount(blockedPeerId),
  ]);
  if (personal) {
    return { kind: 'personal' };
  }
  if (communityCount >= COMMUNITY_BLOCK_THRESHOLD) {
    return { kind: 'community', reportCount: communityCount };
  }
  return { kind: 'allow' };
}

export async function isPeerBlocked(
  blockerPeerId: string,
  blockedPeerId: string,
): Promise<boolean> {
  const decision = await evaluateBlock(blockerPeerId, blockedPeerId);
  return decision.kind !== 'allow';
}

export async function blockPeer(
  blockerPeerId: string,
  blockedPeerId: string,
  reason?: string,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from(TABLE)
    .upsert(
      {
        blocker_peer_id: blockerPeerId,
        blocked_peer_id: blockedPeerId,
        reason: reason ?? null,
      },
      { onConflict: 'blocker_peer_id,blocked_peer_id' },
    );
  if (error) {
    throw new Error(`blockPeer failed: ${error.message}`);
  }
}

export async function unblockPeer(
  blockerPeerId: string,
  blockedPeerId: string,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from(TABLE)
    .delete()
    .eq('blocker_peer_id', blockerPeerId)
    .eq('blocked_peer_id', blockedPeerId);
  if (error) {
    throw new Error(`unblockPeer failed: ${error.message}`);
  }
}

export async function listBlockedPeers(
  blockerPeerId: string,
): Promise<BlockedPeerEntry[]> {
  if (!blockerPeerId) {
    return [];
  }
  const { data, error } = await getSupabaseClient()
    .from(TABLE)
    .select('blocked_peer_id, reason, blocked_at')
    .eq('blocker_peer_id', blockerPeerId)
    .order('blocked_at', { ascending: false });
  if (error) {
    throw new Error(`listBlockedPeers failed: ${error.message}`);
  }
  return (data ?? []).map((r: { blocked_peer_id: string; reason: string | null; blocked_at: string }) => ({
    peerId: r.blocked_peer_id,
    reason: r.reason,
    blockedAt: r.blocked_at,
  }));
}
