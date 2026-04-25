# CallKit + WebRTC plan — integration status

**Completion:** 100% (19/19 checklist items checked)

Authoritative spec: **`CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md`**. This file tracks how the repo matches that plan’s **ownership boundaries** (not the wider product notes in `CLAUDE.md`).

## Boundaries (verified)

| Layer | Role in repo | Notes |
|--------|----------------|--------|
| **CallKit** | `CallManager.swift` — `CXProvider` / `CXCallController`, incoming/outgoing reporting, mute, answer/end | Native call UI only; not media transport. |
| **WebRTC** | `WebRTCManager.swift` + `WebRTCAudioPaths.swift` — peer connection, local send path, remote receive + renderer tap site | Media transport + app-owned audio paths; no CallKit UI. |
| **JS / RN** | `callService.ts`, `nativeCallBridge.ts`, `App.tsx`, screens | UI + **mirroring** canonical `CallSessionSnapshot` from native events; does not own CallKit or WebRTC internals. |
| **Signaling** | `signalingService.ts`, `signaling` types, `supabaseClient.ts` | Realtime **broadcast** contract only; no DB schema / auth / persistence. |

## Checklist — plan phases vs repo

### Done (or substantially started)

- [x] **Phase 1** — Shared `CallSessionSnapshot` + enums in Swift + TS (`CallSession.swift`, `callSession.ts`).
- [x] **CallKit shell (plan § Phase 3)** — `CallManager` + `NativeBridge` events + RN bridge (`NativeBridge.swift` / `.m`, `nativeCallBridge.ts`).
- [x] **JS call orchestration (plan)** — `callService.ts` subscribes to native session updates; actions delegate to native.
- [x] **Minimal in-app UI (plan § Phase 7 subset)** — `HomeScreen` / `ActiveCallScreen` / `App.tsx` (status, controls, detection line as placeholder only).
- [x] **Phase 2 signaling skeleton** — Typed payloads + `joinCallRoom` / publish helpers (`signalingService.ts`); no full dial flow wired from UI.
- [x] **WebRTC manager skeleton (plan § Phase 4)** — Factory, PC, offer/answer/ICE APIs (`WebRTCManager.swift`); gated on `canImport(WebRTC)`.
- [x] **CallManager ↔ WebRTC lifecycle** — Answer / outgoing connected / `didActivate` → media shell; end / fail / reset → teardown + `hasConnectedMedia` sync.
- [x] **Phase 5 placeholders (structure only)** — Separate local send vs remote receive; `RTCAudioRenderer` tap site scaffolded to isolate analyzer work from CallKit/media ownership.
- [x] **Phase 5 real PCM** — `WebRTCAudioPaths` now converts remote `CMSampleBuffer` to **16 kHz mono Int16 PCM**, emits fixed 20 ms chunks (320 frames) with `streamId` + `timestampMs`, and sends analyzer payloads (`sampleRateHz`, `frameCount`, `samples`, `timestampMs`) through bounded ingest queues with drop-oldest overflow policy.
- [x] **Phase 6 analyzer pipeline + score engine (non-blocking)** — Added `ScoreEngine.swift` (rolling-window score + threshold crossing + one-alert-per-call + teardown reset), async `AudioAnalyzer` worker pipeline with bounded queues, and canonical session propagation for `analysisState`, `analysisScore`, `analysisThreshold`, and `alertTriggered`.

### Stubbed / incomplete vs plan

- [x] **Signaling ↔ CallKit orchestration (narrow)** — `callService` joins `inbox:{localPeerId}`, publishes `call.invite` to `inbox:{receiverId}`, joins `call:{callId}`, and round-trips `call.accepted` / `call.reject` / `call.end` with the same `callId` as CallKit. Home screen configures peer ids + `placeOutgoingSignaledCall`.
- [x] **Supabase env** — `.env.example` added; missing/invalid `SUPABASE_URL` or `SUPABASE_ANON_KEY` now surfaces actionable Home screen signaling errors.
- [x] **End-to-end WebRTC audio startup** — `forwardSignalingPayloadJson` now routes into `CallManager.handleForwardedSignalingPayload`, which forwards SDP/ICE into `WebRTCManager.forwardSignalingPayload`. No placeholder signaling handoff remains in this JS→native path.
- [x] **“Answering starts WebRTC connection” (full meaning)** — Caller offer generation is now gated until `call.accepted`; callee answering path creates peer shell as answerer and emits `sdp.answer` only after receiving remote `sdp.offer`.
- [x] **ICE trickle safety around SDP ordering** — Remote ICE is queued both before peer creation and before `remoteDescription`, then drained after SDP is applied.
- [x] **Deterministic `call.accepted` / reject / end handling in JS** — `callService` now requires exact active `callId` matches for room messages, forwards `call.accepted` to native, and handles terminal room events once per active call.
- [x] **Milestone 6 demo hardening (teardown/reconnect/state)** — Terminal call snapshots now auto-reset to idle after end/fail, app foreground transitions re-sync from native snapshot, and ICE `disconnected` transitions are surfaced as `reconnecting` before returning to `connected`.
- [x] **Phase 7–8** — Local notification trigger integration is wired (`NotificationManager` one-alert-per-call gate with per-call reset on teardown), audio routing is managed in `CallManager` (`setSpeakerOn`, route-change observer, Bluetooth/external route handling, preferred output fallback), and reconnect state transitions are surfaced (`connected` <-> `reconnecting` with terminal fail/idle reset path). Device verification cases are tracked in `DEMO_HARDENING_TEST_MATRIX.md` (P78-01 through P78-08).
- [x] **Background incoming + VoIP push** — `PushKitManager.swift` now registers VoIP token, validates incoming `call.invite` payloads, reports CallKit through `CallManager` with canonical UUID `callId`, and mirrors invite/token events to JS. Remaining app-target entitlement/plist capability wiring is documented in `IOS_VOIP_PUSH_SETUP.md`.

## Scope creep trimmed

- Repo comments/TODOs in `AudioAnalyzer` / audio paths no longer name the full **CLAUDE.md** detection product; they reference the **CallKit/WebRTC plan** only for phased work.
- `callService` docstring clarifies it does **not** own signaling/media.
- Two-device rehearsal checklist lives in `DEMO_HARDENING_TEST_MATRIX.md`.
