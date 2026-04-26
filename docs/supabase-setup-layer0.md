# Supabase setup — Layer 0 (caller blocklist)

This document is **everything the Supabase project owner needs to apply** for the new Layer 0 caller-blocklist feature. It can be sent stand-alone (Slack, email, ticket); no other context required.

## TL;DR

- **What's new**: a single table `public.blocked_peers` and one permissive RLS policy.
- **Why**: the iOS app (Hestia) now silently rejects inbound calls from peers the receiver has marked as blocked, before CallKit rings.
- **Auth model right now**: demo / anon-key only — no user accounts. The RLS policy below grants full access to the `anon` role. If you want this scoped to authenticated users later, swap the policy at the bottom of this doc.
- **Time to apply**: ~1 minute (one SQL block, run once).

## Project

| | |
|---|---|
| Supabase project URL | `https://pummgziabdgoxyhjiybg.supabase.co` |
| Project ref | `pummgziabdgoxyhjiybg` |
| Used by | iOS app at this repo (`app/ios/Hestia` target) |
| Existing tables touched by this app | **None** — this is the first one. Realtime signaling channels are unaffected. |

## Step 1 — Apply the schema

Open the project's [SQL Editor](https://supabase.com/dashboard/project/pummgziabdgoxyhjiybg/sql/new), paste the block below, run it.

```sql
-- Layer 0 — caller blocklist (peer-id based).
-- Each row: blocker_peer_id has blocked blocked_peer_id.
-- For demo, peer_id values are arbitrary device strings (e.g. "device-a").
-- Future: replace peer_id with phone number / E.164 once integrated.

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
```

The same DDL is committed at [`db/migrations/001_blocked_peers.sql`](../db/migrations/001_blocked_peers.sql) — running it from there, the SQL editor, or `psql` are equivalent.

## Step 2 — Verify the table is reachable from the app

After running step 1, paste this into the SQL editor to confirm everything is in place:

```sql
-- 2a. Schema check — should return one row
select table_name
from information_schema.tables
where table_schema = 'public' and table_name = 'blocked_peers';

-- 2b. RLS / policy check — should return one row with permissive=PERMISSIVE
select schemaname, tablename, policyname, cmd, permissive
from pg_policies
where tablename = 'blocked_peers';

-- 2c. Index check — should return both indexes
select indexname
from pg_indexes
where tablename = 'blocked_peers' and schemaname = 'public';

-- 2d. Anon role can write (this simulates what the app does)
insert into public.blocked_peers (blocker_peer_id, blocked_peer_id, reason)
values ('owner-smoke-test', 'spam-peer-1', 'doc smoke test')
on conflict (blocker_peer_id, blocked_peer_id) do nothing;

-- 2e. Anon role can read it back
select * from public.blocked_peers where blocker_peer_id = 'owner-smoke-test';

-- 2f. Cleanup the smoke-test row
delete from public.blocked_peers where blocker_peer_id = 'owner-smoke-test';
```

Expected:
- 2a returns 1 row.
- 2b returns 1 policy named `blocked_peers anon all (demo)` with `cmd = ALL`.
- 2c returns `blocked_peers_blocked_idx` and `blocked_peers_blocker_idx`.
- 2d, 2e, 2f all succeed without error.

## Step 3 — Anon key

The app already has the anon key embedded ([`app/src/services/supabaseClient.ts`](../app/src/services/supabaseClient.ts)). **No key rotation is required for this change.** If you do rotate the anon key for unrelated reasons, that file is the only place to update on the client side.

## Step 4 — How the app uses the table

For reference (no action needed):

| Operation | Where | Frequency |
|---|---|---|
| `select id from blocked_peers where blocker_peer_id=? and blocked_peer_id=? limit 1` | Personal-block check on every inbound invite, before CallKit rings ([`callService.ts`](../app/src/services/callService.ts)) | 1 query per inbound call |
| `select count(*) from blocked_peers where blocked_peer_id=?` | Community-threshold check on every inbound invite (auto-reject if ≥ 3 distinct receivers have blocked the peer) | 1 query per inbound call (parallel with the personal check) |
| `upsert` on `(blocker_peer_id, blocked_peer_id)` | When the user taps "Block" in the app | rare (user action) |
| `delete where blocker_peer_id=? and blocked_peer_id=?` | When the user taps "Unblock" | rare (user action) |
| `select blocked_peer_id, reason, blocked_at where blocker_peer_id=? order by blocked_at desc` | When the user opens the home screen | once per app launch + on edit |

Worst-case load is bounded by inbound call volume, which for this demo is single-digits per second peak. The two indexes cover both lookup directions and the community-count aggregation.

The lookup is **fail-open**: if the query fails (network, DB outage), the call is allowed through rather than dropped. Lost availability of the blocklist is preferable to dropped legitimate calls.

### Community threshold

Because `(blocker_peer_id, blocked_peer_id)` is `UNIQUE`, each row represents one distinct receiver having blocked one peer. The app reads `count(*)` filtered by `blocked_peer_id` and applies a hardcoded threshold of **3 distinct blockers** (see `COMMUNITY_BLOCK_THRESHOLD` in [`blocklistService.ts`](../app/src/services/blocklistService.ts)) to decide whether to auto-reject for *any* receiver, not just the one who personally blocked. No schema change is needed to support this; just keep `UNIQUE(blocker_peer_id, blocked_peer_id)` intact.

If you want to inspect the current "most reported" peers from the SQL editor:

```sql
select blocked_peer_id, count(*) as report_count
from public.blocked_peers
group by blocked_peer_id
having count(*) >= 3
order by report_count desc
limit 50;
```

## Step 5 — (Optional) Seed test rows

If you want to verify end-to-end with the actual demo bot, you can pre-seed a block:

```sql
insert into public.blocked_peers (blocker_peer_id, blocked_peer_id, reason)
values ('device-a', 'device-bot', 'demo: known scam bot')
on conflict (blocker_peer_id, blocked_peer_id) do nothing;
```

After this, when the bot (running with `device-bot` as its peer id) calls `device-a`, the receiver's CallKit will not ring.

## Rollback plan

If anything goes sideways, this single block undoes everything from step 1:

```sql
drop policy if exists "blocked_peers anon all (demo)" on public.blocked_peers;
drop index if exists public.blocked_peers_blocker_idx;
drop index if exists public.blocked_peers_blocked_idx;
drop table if exists public.blocked_peers;
```

The app fails open — without the table, every inbound call simply behaves as before this change (no silent rejections, no errors surfaced to the user beyond a `[blocklist] lookup failed` console line).

## Production hardening (later, not now)

When this app moves off anon-only access, replace the RLS policy with auth-scoped versions. Sketch:

```sql
-- Drop the permissive demo policy first
drop policy if exists "blocked_peers anon all (demo)" on public.blocked_peers;

-- Each user can only see / manage their own blocks.
-- Assumes blocker_peer_id has been populated with the authenticated user's stable id
-- (e.g. auth.uid()::text or a profile.peer_id mapped from auth.uid()).
create policy "blocked_peers select own"
  on public.blocked_peers for select
  using (blocker_peer_id = auth.uid()::text);

create policy "blocked_peers insert own"
  on public.blocked_peers for insert
  with check (blocker_peer_id = auth.uid()::text);

create policy "blocked_peers delete own"
  on public.blocked_peers for delete
  using (blocker_peer_id = auth.uid()::text);
```

For the community-block follow-up (Layer 0.7 — auto-block when N independent users block the same peer), aggregate views over `blocked_peers` are sufficient; no schema changes required.

## Contact / questions

If anything in step 2's verification fails, the most likely cause is the RLS policy not landing — re-run the `create policy` line on its own. If that still fails, ping the change author with the error from the SQL editor and they'll iterate.

---

*Generated for repo `DennisSkripalsh/HackathonUWB`. Lives at `docs/supabase-setup-layer0.md` in the same repo.*
