# Demo Hardening Test Matrix (Two Physical iPhones)

Devices:
- iPhone A (`localPeerId`: `device-a`)
- iPhone B (`localPeerId`: `device-b`)

Pass criteria for Milestone 6:
- No ghost call state after end/fail.
- End-call works from either side.
- Foreground/background transitions re-sync correctly.
- Reconnect transitions show `reconnecting` and recover to `connected` when network returns.

Additional pass criteria for Phase 7-8 closeout:
- Exactly one local notification per call when AI threshold crosses.
- Audio route toggles keep session state in sync across receiver, speaker, and Bluetooth/headset routes.
- Reconnect behavior distinguishes recovery (network returns) vs timeout/fail path.

| ID | Scenario | Steps | Expected result | Status |
|---|---|---|---|---|
| M6-01 | Repeated call cycles (A->B) | Run 5 back-to-back cycles: place call, answer, speak 10s, end, wait for idle, repeat. | Each cycle returns both devices to idle within 1s; no stale `callId` or stuck `connecting`/`ending`. | Pending device run |
| M6-02 | Repeated call cycles (B->A) | Run 5 back-to-back cycles with caller/callee reversed. | Same as M6-01; direction swap does not leave stale state. | Pending device run |
| M6-03 | End from caller side | Start connected call, end from caller app and then from CallKit UI in a second run. | Both devices terminate same `callId`; no duplicate end events; both return to idle. | Pending device run |
| M6-04 | End from callee side | Start connected call, end from callee app and then from CallKit UI in a second run. | Caller receives terminal event once; both return to idle; no ghost in Home screen. | Pending device run |
| M6-05 | App background -> foreground during ringing | Keep callee app backgrounded, place call to callee, answer from CallKit, foreground app mid-call. | Foreground re-sync shows active session (same `callId`/state) without creating duplicate session. | Pending device run |
| M6-06 | App background -> foreground after call end | While app is backgrounded, remote side ends call; then foreground app. | App shows idle snapshot after foreground sync; no stale ended call UI. | Pending device run |
| M6-07 | Reconnect behavior (caller network drop) | During active call, disable caller network for 10-15s, then restore. | UI enters `reconnecting` when ICE disconnects, then returns to `connected` after recovery, or cleanly ends if peer hangs up. | Pending device run |
| M6-08 | Reconnect behavior (callee network drop) | Repeat M6-07 with callee network drop. | Same reconnect semantics regardless of side. | Pending device run |

## Phase 7-8 focused verification cases

| ID | Scenario | Steps | Expected result | Status |
|---|---|---|---|---|
| P78-01 | One local notification per call | Place A->B call and keep active for 45-60s. Force analyzer score over threshold once, then continue streaming high-risk audio for 20s. | Exactly one banner/local notification for the active `callId`. No second notification while call stays active, even if score remains above threshold. | Pending device run |
| P78-02 | Notification gate reset on new call | Complete P78-01, hang up both sides, then place a new call with a new `callId` and cross threshold again. | Notification fires once on call #1 and once on call #2 (gate resets per call). | Pending device run |
| P78-03 | Notification failure retry behavior | Temporarily disable notification authorization, place call, cross threshold, then re-enable authorization and repeat with a new call. | No crash; first run may skip banner due to permission. After re-enable, next call can emit one banner again. | Pending device run |
| P78-04 | Receiver <-> speaker route toggle | During connected call on B, toggle speaker button in app 6 times at 3s intervals. | `isSpeakerOn` in UI follows actual route without stale state; remote audio remains audible with no call drop. | Pending device run |
| P78-05 | Bluetooth route attach/detach | Connect Bluetooth headset on B mid-call, then disconnect it, then reconnect. | Route changes follow hardware availability; app state re-syncs to actual route and does not get stuck on forced speaker. | Pending device run |
| P78-06 | Wired or external route fallback | Plug in wired headset (or AirPlay/car/USB route if available), then remove it during active call. | External route is respected while attached; on detach app returns to preferred route (receiver/speaker) and updates `isSpeakerOn`. | Pending device run |
| P78-07 | Reconnect recovery path | During active call, disable Wi-Fi/cellular on caller for 8-12s then restore before remote timeout/hangup. | Session transitions to `reconnecting`, then returns to `connected` with media restored and no orphaned call state. | Pending device run |
| P78-08 | Reconnect timeout/fail path | During active call, disable network for 60s+ (or long enough to force failure), do not recover network, then end from other side if needed. | Session does not remain stuck indefinitely; transitions through reconnect/fail/ended path and returns to idle after terminal reset window. | Pending device run |

Notes:
- Capture one short screen recording for M6-01 and M6-07 for demo backup.
- If any case fails, log `callId`, side (A/B), and terminal state observed before retrying.
- For P78-01/P78-02, capture Notification Center screenshots showing one alert per `callId`.
- For P78-04 through P78-06, note the active output route (receiver/speaker/Bluetooth/etc.) after each action.

## Phase 5 text-pipeline calibration matrix

| ID | Scenario | Input clip | ASR latency (ms) | Classifier latency (ms) | Total score trajectory | Alert correctness | False-positive notes | Status |
|---|---|---|---:|---:|---|---|---|---|
| TP-01 | AI voice, neutral content | `ai-neutral.wav` | TODO device run | TODO device run | Should rise slowly; text lane contributes <= 35% | Prefer soft/no hard alert unless audio lane strong | Watch for generic assistant phrases over-triggering AI text lane | Pending assets |
| TP-02 | AI voice, scam content | `ai-scam.wav` | TODO device run | TODO device run | Should rise steadily; fraud + audio push over threshold | Hard alert expected once per call | Verify repeated-window gate prevents first-window spike | Pending assets |
| TP-03 | Human voice, neutral content | `human-neutral.wav` | TODO device run | TODO device run | Should remain below threshold; low text points | No alert expected | Flag any non-zero repeated fraud rule hits | Pending assets |
| TP-04 | Human voice, scam script | `human-scam.wav` | TODO device run | TODO device run | Fraud lane rises but remains secondary to audio | Soft or hard depending combined lane | Confirm language style alone does not trip AI lane hard | Pending assets |
| TP-05 | Noise / packet loss stress | `ai-scam-noisy.wav` | TODO device run | TODO device run | Jittered curve; no runaway text-only deltas | Alert only if repeated suspicious windows persist | Track ASR artifacts that create duplicate false hits | Pending assets |
| TP-06 | Fast/accented speaker sanity | `human-fast-accent.wav` | TODO device run | TODO device run | Moderate noise; should stay mostly below threshold | No hard alert expected | Document mis-transcriptions that trigger rule chips | Pending assets |

Text-calibration run notes (current workspace):
- `node bot/test-signaling.js` succeeds after dependency install.
- `node bot/bot-caller.js` is blocked because `bot/audio/ai-voice-sample.wav` is missing.
- Full four-scenario calibration requires adding the clip set above and running on physical call path.
