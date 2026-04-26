-- Layer 0 — caller blocklist (peer-id based).
--
-- Each row represents "blocker_peer_id has blocked blocked_peer_id".
-- For demo, peer_id values are arbitrary device strings (e.g. "device-a").
-- Future: replace peer_id with phone number / E.164 once integrated.
--
-- Run this in the Supabase SQL editor (or psql) once per environment.

create table if not exists public.blocked_peers (
  id uuid primary key default gen_random_uuid(),
  blocker_peer_id text not null,
  blocked_peer_id text not null,
  reason text,
  blocked_at timestamptz not null default now(),
  unique (blocker_peer_id, blocked_peer_id)
);

create index if not exists blocked_peers_blocked_idx
  on public.blocked_peers (blocked_peer_id);
create index if not exists blocked_peers_blocker_idx
  on public.blocked_peers (blocker_peer_id);

-- Demo-only RLS: anon role can read/write any row.
-- Production: replace with policies scoped to the authenticated user.
alter table public.blocked_peers enable row level security;

drop policy if exists "blocked_peers anon all (demo)" on public.blocked_peers;
create policy "blocked_peers anon all (demo)" on public.blocked_peers
  for all using (true) with check (true);
