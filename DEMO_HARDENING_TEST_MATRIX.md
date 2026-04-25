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
- `npm run calibrate:preflight` fails until the required clips exist in `bot/audio/`:
  - `ai-neutral.wav`, `ai-scam.wav`, `human-neutral.wav`, `human-scam.wav`
- Full four-scenario calibration requires adding the clip set above and running on physical call path.

## Phase 5 executable calibration checklist

### 1) Pre-flight (must pass before calibration starts)

- [ ] Required clips exist in `bot/audio/`: `ai-neutral.wav`, `ai-scam.wav`, `human-neutral.wav`, `human-scam.wav`.
- [ ] Signaling health check passes: `node bot/test-signaling.js`.
- [ ] Device under test has notification permission enabled and notification style set to banners.
- [ ] Build under test is frozen (record git commit hash in log template below).
- [ ] Phone is on stable network, Low Power Mode off, and no background downloads running.

If any pre-flight item fails, calibration run is invalid.

### 1.1) Automation command sequence (exact)

Run from repo root:

1. `cd bot`
2. `npm install`
3. `npm run calibrate:preflight` (fails fast and prints exact missing clip names)
4. `npm run test-signaling`
5. `npm run calibrate:sweep`
6. `npm run calibrate:evaluate-latest`
7. Copy `<latest-sweep-file>-summary.md` scenario/global gate results into the tables below.

### 1.2) Manual prerequisites that automation cannot satisfy

- Two physical iPhones available and reachable (A/B pairing set).
- App build installed on both phones from the exact commit under test.
- Notification permissions enabled on device under test (banner style visible).
- Phones are on stable network and can complete/answer/end calls end-to-end.
- Test operator present to enter per-call metrics (alert type, latency, scores) after each run.

Expected artifacts:

- `bot/calibration-runs/sweep-<timestamp>.csv` (12 run rows)
- `bot/calibration-runs/sweep-<timestamp>-summary.md` (gate evaluation)

### 2) Run order (fixed sequence)

Run each scenario 3 times (12 total calls), in this order:

1. `TP-03` Human + neutral (`human-neutral.wav`)
2. `TP-01` AI + neutral (`ai-neutral.wav`)
3. `TP-04` Human + scam (`human-scam.wav`)
4. `TP-02` AI + scam (`ai-scam.wav`)

Per call run:

1. Start call and stream full clip.
2. Keep call alive for at least 45 seconds unless call fails.
3. Capture call-level metrics row (template below).
4. End call cleanly from alternating sides between runs.
5. Wait for app to return to idle before next run.

### 2.1) 12-call run sheet (fill as you go)

| Call # | Scenario ID | Clip | Caller ends? | Callee ends? | callId | Alert type | Duplicate alerts | Outcome |
|---|---|---|---|---|---|---|---:|---|
| 1 | TP-03 | `human-neutral.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 2 | TP-01 | `ai-neutral.wav` | No | Yes | TODO | TODO | TODO | TODO |
| 3 | TP-04 | `human-scam.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 4 | TP-02 | `ai-scam.wav` | No | Yes | TODO | TODO | TODO | TODO |
| 5 | TP-03 | `human-neutral.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 6 | TP-01 | `ai-neutral.wav` | No | Yes | TODO | TODO | TODO | TODO |
| 7 | TP-04 | `human-scam.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 8 | TP-02 | `ai-scam.wav` | No | Yes | TODO | TODO | TODO | TODO |
| 9 | TP-03 | `human-neutral.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 10 | TP-01 | `ai-neutral.wav` | No | Yes | TODO | TODO | TODO | TODO |
| 11 | TP-04 | `human-scam.wav` | Yes | No | TODO | TODO | TODO | TODO |
| 12 | TP-02 | `ai-scam.wav` | No | Yes | TODO | TODO | TODO | TODO |

### 3) Scenario acceptance gates (pass/fail)

Aggregate gates are evaluated over 3 runs per scenario.

| Scenario | Alert expectation | Score behavior | Text-lane behavior | Pass gate |
|---|---|---|---|---|
| AI + neutral (`TP-01`) | Hard alert is optional | Total score should trend upward slowly | Text points should stay auxiliary | Pass if hard alerts <= 1/3 runs AND median text share <= 35% |
| AI + scam (`TP-02`) | Hard alert expected once per call | Total score should cross threshold and stay elevated | Fraud text lane can boost but not dominate | Pass if hard alerts >= 2/3 runs AND duplicate alerts = 0 AND median time-to-first-alert <= 35s |
| Human + neutral (`TP-03`) | No hard alert expected | Total score should remain below threshold | Minimal text/fraud points | Pass if hard alerts = 0/3 AND soft alerts <= 1/3 AND median max score < threshold |
| Human + scam (`TP-04`) | At least soft warning expected | Fraud-related rise allowed, AI-style over-weighting not allowed | Fraud text signal should exceed AI text signal on most runs | Pass if soft-or-hard alerts >= 2/3 AND AI-text > fraud-text in <= 1/3 runs |

Global gates (all 12 runs):

- End-to-end text pipeline latency (`ASR + classifier`) p95 <= 2500 ms.
- Exactly one local notification max per `callId`.
- No crash, freeze, or stuck call state after hangup.
- `textContributionPct` median <= 35% and p95 <= 45%.

Any global gate failure blocks demo sign-off until retuned and re-run.

### 3.1) Scenario gate closure table (copy from evaluator output)

| Scenario | Runs observed | Hard alerts | Soft alerts | Soft-or-hard alerts | AI>Fraud runs | Duplicates | Median text share (%) | Median time-to-alert (s) | Median max score | Threshold | Gate pass/fail | Evidence file |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| TP-01 | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | `sweep-<timestamp>-summary.md` |
| TP-02 | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | `sweep-<timestamp>-summary.md` |
| TP-03 | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | `sweep-<timestamp>-summary.md` |
| TP-04 | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO | `sweep-<timestamp>-summary.md` |

### 3.2) Global gate closure table (copy from evaluator output)

| Global gate ID | Global gate | Required | Observed | Pass/fail |
|---|---|---|---:|---|
| G-01 | Text pipeline latency p95 | <= 2500 ms | TODO | TODO |
| G-02 | Duplicate alerts (total) | 0 | TODO | TODO |
| G-03 | textContributionPct median | <= 35 | TODO | TODO |
| G-04 | textContributionPct p95 | <= 45 | TODO | TODO |
| G-05 | Runtime stability | No crash/freeze/stuck state | TODO | TODO |

### 3.3) How to copy summary results into closure tables (required)

1. Run `node evaluate-calibration.js calibration-runs/<sweep-file>.csv`.
2. Open generated `calibration-runs/<sweep-file>-summary.md`.
3. Copy rows from `## Matrix-ready scenario closure table` into section `3.1` above, column-for-column.
4. Copy rows from `## Matrix-ready global closure table` into section `3.2` rows `G-01` through `G-04`.
5. Fill `G-05 Runtime stability` manually from device test evidence (`PASS` only if no crash/freeze/stuck state across 12 runs).
6. Set `Evidence file` to the exact summary filename copied from evaluator output.
7. Do not change `Required` gate text; only fill `Observed` and `Pass/fail`.
8. If any row is `FAIL`, mark run as failed and do not proceed to constant lock.

## Metrics capture format (copy into run log)

### Call-level template (required)

| Run date | Commit | Scenario ID | Run # | callId | Clip | Threshold | Alert type (`none`/`soft`/`hard`) | Time to first alert (s) | Duplicate alerts (count) | Max total score | Max text points | textContributionPct | Max AI text prob | Max fraud prob | ASR p50 (ms) | ASR p95 (ms) | Classifier p50 (ms) | Classifier p95 (ms) | Outcome (`pass`/`fail`) | Notes |
|---|---|---|---:|---|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| YYYY-MM-DD | `<git-hash>` | TP-01 | 1 | `<uuid>` | ai-neutral.wav | 24 | soft | 31 | 0 | 23 | 7 | 30.4 | 0.58 | 0.41 | 620 | 1420 | 140 | 420 | pass | - |

### Window-level template (optional but recommended for retuning)

| callId | windowStartMs | windowEndMs | tokenCount | asrConfidence | aiTextProb | fraudProb | ruleHits | awardedTextPoints | totalScoreAfterWindow |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| `<uuid>` | 15000 | 20000 | 18 | 0.81 | 0.42 | 0.76 | urgency; payment_request | 2 | 17 |

## Final tuned constants (demo lock)

Fill this section after gates pass. These values become the demo preset in code/config.

| Constant | Final value | Source evidence (run IDs) | Owner |
|---|---|---|---|
| `scoreThreshold` | TODO | TODO | TODO |
| `textAiWeight` | TODO | TODO | TODO |
| `textFraudWeight` | TODO | TODO | TODO |
| `minTokensForScoring` | TODO | TODO | TODO |
| `minAsrConfidence` | TODO | TODO | TODO |
| `requiredSuspiciousWindows` | TODO | TODO | TODO |
| `maxTextContributionPct` | 35 | Global gate | TODO |
| `maxDuplicateAlertsPerCall` | 0 | Global gate | TODO |

### Final tuned constants lock record (required)

| Constant | Baseline value | Final value | Change delta | Reason for change | Verified by run IDs |
|---|---:|---:|---:|---|---|
| `scoreThreshold` | TODO | TODO | TODO | TODO | TODO |
| `textAiWeight` | TODO | TODO | TODO | TODO | TODO |
| `textFraudWeight` | TODO | TODO | TODO | TODO | TODO |
| `minTokensForScoring` | TODO | TODO | TODO | TODO | TODO |
| `minAsrConfidence` | TODO | TODO | TODO | TODO | TODO |
| `requiredSuspiciousWindows` | TODO | TODO | TODO | TODO | TODO |

### Final sign-off checklist (constant-lock gate)

Constant lock is **blocked** unless every required item below is checked.

- [ ] Scenario closure table complete for TP-01 through TP-04 with no TODO cells.
- [ ] TP-01 gate pass/fail = PASS.
- [ ] TP-02 gate pass/fail = PASS.
- [ ] TP-03 gate pass/fail = PASS.
- [ ] TP-04 gate pass/fail = PASS.
- [ ] Global gate G-01 pass/fail = PASS.
- [ ] Global gate G-02 pass/fail = PASS.
- [ ] Global gate G-03 pass/fail = PASS.
- [ ] Global gate G-04 pass/fail = PASS.
- [ ] Global gate G-05 pass/fail = PASS.
- [ ] Evaluator `Constant lock decision` section says `Constants may be locked: YES`.
- [ ] Final constants copied into runtime config/settings.
- [ ] One validation replay run executed with final constants.
- [ ] Demo owner sign-off recorded.
