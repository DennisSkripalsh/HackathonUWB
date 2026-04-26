// Layer 0.5 — per-peer inbound-invite rate limiter.
//
// Predictive-dialer scams typically retry the same destination several times
// in quick succession when the first attempt isn't answered. This module
// tracks invite arrival timestamps in memory and signals a silent reject
// when a peer crosses MAX_INVITES_PER_WINDOW within RATE_LIMIT_WINDOW_MS.
//
// In-memory only (resets on app cold start). For demo this is fine; for
// production a similar window persisted to AsyncStorage / Supabase would
// survive restarts, at the cost of a bit more wiring.

const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_INVITES_PER_WINDOW = 3;
const PEER_HISTORY_CAP = 8;

const peerInviteHistory = new Map<string, number[]>();

export type RateLimitDecision =
  | { kind: 'allow' }
  | { kind: 'rate_limited'; recentCount: number; windowMs: number };

/**
 * Records an inbound invite from `peerId` at the current time and returns
 * whether it should be silently rejected. Always pass the *callerId* of
 * the inbound invite (i.e. the remote peer), never the local peer id.
 */
export function recordInviteAndCheckRateLimit(
  peerId: string,
  nowMs: number = Date.now(),
): RateLimitDecision {
  if (!peerId) {
    return { kind: 'allow' };
  }
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const history = peerInviteHistory.get(peerId) ?? [];
  // Drop expired entries.
  const recent = history.filter((t) => t > cutoff);
  recent.push(nowMs);
  // Cap memory per peer in case a misbehaving caller spams indefinitely.
  while (recent.length > PEER_HISTORY_CAP) {
    recent.shift();
  }
  peerInviteHistory.set(peerId, recent);

  if (recent.length > MAX_INVITES_PER_WINDOW) {
    return {
      kind: 'rate_limited',
      recentCount: recent.length,
      windowMs: RATE_LIMIT_WINDOW_MS,
    };
  }
  return { kind: 'allow' };
}

/** For unit tests / explicit reset. Not used by the runtime. */
export function resetInviteRateLimiter(): void {
  peerInviteHistory.clear();
}

export const RATE_LIMITER_CONFIG = {
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxInvitesPerWindow: MAX_INVITES_PER_WINDOW,
};
