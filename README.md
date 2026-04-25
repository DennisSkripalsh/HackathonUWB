# HackathonUWB

## Source of Truth

All active implementation work lands in `app/`. Root-level duplicate trees (`src/`, `ios/`) are not modified for active feature delivery.

VoIP integration work is driven by **`CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md`** (CallKit presentation, WebRTC media, RN UI mirroring).

**Status:** [`CALLKIT_WEBRTC_STATUS.md`](./CALLKIT_WEBRTC_STATUS.md) — what is implemented vs stubbed.

VoIP push setup + payload contract: [`IOS_VOIP_PUSH_SETUP.md`](./IOS_VOIP_PUSH_SETUP.md).

Device verification checklist (including local notifications + routing/reconnect hardening): [`DEMO_HARDENING_TEST_MATRIX.md`](./DEMO_HARDENING_TEST_MATRIX.md).

Broader hackathon product context (detection algorithms, notifications, etc.) lives in **`CLAUDE.md`** and is **out of scope** for the CallKit/WebRTC integration checklist unless explicitly pulled into the plan.

## Setup (Supabase signaling)

1. Copy env template:
   - `cp .env.example .env.local`
2. Fill `.env.local` with your project values:
   - `SUPABASE_URL` (full URL, e.g. `https://xyzcompany.supabase.co`)
   - `SUPABASE_ANON_KEY` (anon/public key)
3. Ensure your React Native env pipeline exposes these on `process.env`.
4. Restart Metro after changing env values.

If env values are missing/invalid, the home screen shows a red signaling error banner with an actionable message and call signaling will not subscribe.

## Local notifications (demo)

- The app uses local notifications for "AI voice risk detected" alerts during active calls.
- Grant iOS notification permission for the app before demo runs.
- For consistent presentation, set notification style to banners in iOS Settings.
