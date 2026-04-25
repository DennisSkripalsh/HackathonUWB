# Whisper Local Transcription + Text AI/Fraud Classification Plan

## Purpose

Add a fully on-device text analysis lane to the existing iOS call analyzer:

1. Transcribe remote caller audio with local Whisper.
2. Classify transcript windows for:
   - AI-authorship style risk
   - Scam/fraud intent risk
3. Feed those text signals into the same call score engine with lower weight than audio detectors.
4. Save explainable evidence (transcript snippets + text risk reasons) for post-call review.

This plan is intentionally hackathon-first: reliable demo behavior, low integration risk, and clear fallback paths.

## Repo Reality and Source of Truth

The repository currently contains duplicated trees (`/src`, `/ios`) and an app project under `/app`.

For implementation, treat `/app` as canonical because it has:

- React Native app config and scripts: `app/package.json`
- iOS target and Podfile: `app/ios/Hestia`, `app/ios/Podfile`
- Active UI/state architecture: `app/src/state`, `app/src/ui`, `app/src/navigation`

Action for team alignment before coding:

- Agree that all new work lands under `app/`.
- Keep root-level duplicate files read-only or retire them after hackathon.

## Current Baseline (from repo)

Already present:

- WebRTC remote audio tap to fixed PCM chunks: `app/ios/Hestia/WebRTCAudioPaths.swift`
- Async analyzer queue and rolling score skeleton: `app/ios/Hestia/AudioAnalyzer.swift`, `app/ios/Hestia/ScoreEngine.swift`
- Call session sync to RN bridge: `app/ios/Hestia/CallManager.swift`, `app/ios/Hestia/NativeBridge.swift`, `app/src/types/callSession.ts`
- UI/state currently driven by `useCallBridge` and stores: `app/src/state/*`
- Archive detail screen already has transcript and "why flagged" sections (mocked): `app/src/ui/screens/ArchiveDetailScreen.tsx`

Gap to fill:

- No local ASR yet.
- No text classifier pipeline yet.
- No persisted real transcript evidence yet.

## Product Requirements for This Lane

1. On-device only (no cloud transcription/classification).
2. Real-time enough for active-call warning contribution.
3. Text signals are secondary weight (audio remains primary).
4. One-notification-per-call behavior remains unchanged.
5. Evidence saved per flagged call for demo replay.

## Architecture Overview

```text
Remote WebRTC PCM (16 kHz mono Int16)
  -> AudioAnalyzer queue
  -> TranscriptionEngine (Whisper local)
  -> TextFeatureEngine
      -> AITextClassifier (prob_ai_text)
      -> FraudIntentClassifier (prob_fraud)
      -> FraudRuleEngine (deterministic reasons)
  -> TextRiskFusion (weighted points, confidence-gated)
  -> ScoreEngine ingest(delta)
  -> CallManager updates CallSessionSnapshot
  -> RN bridge/UI + archive persistence
```

## Core Technical Decisions

### 1) Local ASR choice

Use `whisper.cpp` in iOS native layer with a small English model first.

- Start model: `tiny.en` (or quantized equivalent) for low latency.
- Upgrade to `base.en` only if needed after profiling on iPhone 14 Pro.
- Keep ASR in Swift-facing wrapper so model backend can be swapped later.

### 2) Text classification approach

Use a hybrid classifier stack:

- `AITextClassifier` (Core ML text classifier model): probability text is AI-authored/refined.
- `FraudIntentClassifier` (Core ML text classifier model): probability transcript indicates scam/fraud intent.
- `FraudRuleEngine` (rules/regex/keyword patterns): deterministic explainability and low-data fallback.

Why hybrid for hackathon:

- Better demo stability when ASR is noisy.
- Explainable reasons for archive screen.
- Works even if ML model confidence is weak.

### 3) Score contribution policy

Text remains lower weight than acoustic pipeline.

- Audio lane (existing + future native audio detectors): high weight.
- Text AI style lane: low weight.
- Text fraud lane: medium-low weight.

Proposed point budget per 30s rolling window:

- Audio detectors: up to +20
- External/aux voice classifier lane: up to +8
- Text AI style lane: up to +4
- Text fraud lane: up to +6

Total threshold stays near current `24`, then calibrated after rehearsal.

### 4) Confidence gates (mandatory)

Do not score text window unless:

- Minimum tokens: >= 8
- Whisper confidence above threshold (example >= 0.60)
- Not duplicate window text hash
- At least 2 suspicious windows before max text points are awarded

This is key to avoid false positives from ASR artifacts.

## New Native Modules (iOS)

Create under `app/ios/Hestia/`:

1. `WhisperTranscriber.swift`
   - Owns model load/unload.
   - Accepts PCM chunk stream.
   - Emits transcript segments with timestamps and confidence.

2. `TranscriptionBuffer.swift`
   - Sliding window assembly (for example 3 to 5 seconds speech windows).
   - Optional simple VAD/energy gate to skip silence.

3. `TextRiskClassifier.swift`
   - Loads Core ML text models.
   - Runs both AI-style and fraud-intent classification.

4. `FraudRuleEngine.swift`
   - Regex + keyword + phrase templates.
   - Outputs deterministic reasons and severity bumps.

5. `TextRiskFusion.swift`
   - Combines model probabilities + rule score + ASR confidence.
   - Returns normalized text deltas for `ScoreEngine`.

6. `CallEvidenceStore.swift`
   - Call-scoped transcript windows and reasons.
   - Produces summary payload for JS archive UI.

## Data Contracts

### Native call-level evidence struct

Add a call-scoped evidence model:

- `callId: String`
- `segments: [TranscriptSegment]`
- `textRiskEvents: [TextRiskEvent]`
- `aiTextMaxProb: Double`
- `fraudMaxProb: Double`
- `finalTextPoints: Int`

### Transcript segment shape

- `startMs: UInt64`
- `endMs: UInt64`
- `text: String`
- `asrConfidence: Double`
- `tokenCount: Int`

### Text risk event shape

- `timestampMs: UInt64`
- `aiTextProb: Double`
- `fraudProb: Double`
- `ruleHits: [String]`
- `awardedPoints: Int`

## Score Engine Changes

File: `app/ios/Hestia/ScoreEngine.swift`

Extend to support source-tagged deltas (keep backwards compatibility):

- Existing: `ingest(delta: Int, wallClockMs: UInt64)`
- New optional API:
  - `ingest(delta: Int, source: ScoreSource, wallClockMs: UInt64)`

Add `ScoreSource` enum:

- `audioSpectral`
- `audioProsody`
- `audioSilenceBreath`
- `voiceClassifier`
- `textAiStyle`
- `textFraud`

Reason:

- Better debug and calibration by source.
- Easy UI/archive explanation later.

## Audio Analyzer Integration

File: `app/ios/Hestia/AudioAnalyzer.swift`

Current behavior is placeholder delta scoring. Replace with staged pipeline:

1. Keep existing bounded queue and worker model.
2. For remote chunks:
   - Feed current audio detectors (existing lane).
   - Feed `WhisperTranscriber` stream buffer.
3. On transcript segment output:
   - Run `TextRiskClassifier` + `FraudRuleEngine`.
   - Fuse score with confidence gates.
   - Ingest text delta to `ScoreEngine`.
4. Emit enriched updates back via `CallManager`.

Non-blocking requirement:

- Text pipeline runs async and must never block WebRTC render callback.

## Bridge and Session Contract Updates

### Swift bridge/session

Files:

- `app/ios/Hestia/CallSession.swift`
- `app/ios/Hestia/CallManager.swift`
- `app/ios/Hestia/NativeBridge.swift`

Add optional fields to call snapshot:

- `lastTranscriptSnippet: String`
- `textAiProb: Double`
- `textFraudProb: Double`
- `textRiskPoints: Int`

Add new event channel for archive/evidence (optional but recommended):

- `onCallEvidenceReady` emitted when call ends.

### TypeScript mirror

Files:

- `app/src/types/callSession.ts`
- `app/src/bridge/nativeCallBridge.ts`
- `app/src/services/callService.ts`

Update TS types and parser to include new fields.

## Persistence and UI Plan

### Store real evidence in archive

Files:

- `app/src/state/archive.ts`
- `app/src/state/callBridge.ts`

Replace placeholder transcript with real snippets from native evidence payload.

Save per flagged call:

- Transcript snippets (limited, for example top 3 to 8 windows)
- Top fraud reasons (rule hits + model labels)
- Peak text probabilities
- Peak total score

### UI updates

Files:

- `app/src/ui/screens/ArchiveDetailScreen.tsx`
- `app/src/ui/screens/InCallScreen.tsx` (optional mini strip)

Use real fields:

- Show "AI text risk" and "fraud intent risk" percentages.
- Show rule evidence chips (for example: `urgency`, `credential_request`, `payment_ask`).
- Keep copy as "possible scam" not absolute statements.

## Model Assets and Build Integration

### iOS project

- Bundle Whisper model file(s) under `app/ios/Hestia/Models/`.
- Bundle Core ML models:
  - `AITextClassifier.mlmodel`
  - `FraudIntentClassifier.mlmodel`
- Add models to Xcode target membership in `Hestia.xcodeproj`.

### Pod integration

File: `app/ios/Podfile`

Add `whisper.cpp` pod or static source integration and run pod install.

### Runtime controls

Add feature flags (hardcoded config first, settings screen later):

- `textPipelineEnabled`
- `whisperModelVariant` (`tiny.en` or `base.en`)
- `textAiWeight`
- `textFraudWeight`

Current demo-safe defaults:

- `textPipelineEnabled = true`
- `whisperModelVariant = "tiny.en"`
- `textAiWeight = 0.45`
- `textFraudWeight = 0.65`
- Target behavior: text lane contributes <= 35% of total points in typical calls

## Privacy and Data Retention Rules

For hackathon-safe behavior:

1. Default to not saving raw PCM/audio.
2. Save only compact transcript snippets and derived scores.
3. Save only flagged call evidence unless debug mode enabled.
4. Add explicit "Demo only" note in settings/about screen.

## Implementation Phases

## Phase 0 - Alignment and cleanup (0.5 day)

- Freeze `app/` as source of truth.
- Decide whether to delete or ignore root duplicate `ios/src` trees.
- Add this plan doc to team task board.

Definition of done:

- Team agrees all changes land in `app/`.

## Phase 1 - Whisper native integration (1 day)

- Add Whisper dependency and model bundle.
- Implement `WhisperTranscriber.swift` with stream API.
- Validate local transcription from canned WAV and live call chunks.

Definition of done:

- Transcript segments are emitted during an active call.

## Phase 2 - Text classifiers and rule engine (1 day)

- Add Core ML classifiers and wrapper.
- Implement fraud rule engine for deterministic reasons.
- Implement confidence gates and dedupe logic.

Definition of done:

- For each transcript window, pipeline outputs:
  - `aiTextProb`
  - `fraudProb`
  - `ruleHits`
  - `textDelta`

## Phase 3 - Score fusion + bridge wiring (0.5 to 1 day)

- Extend `ScoreEngine` and `AudioAnalyzer` integration.
- Add new session fields and RN bridge event support.
- Update TS contracts and call service parsing.

Definition of done:

- In-call UI receives live text risk fields.

## Phase 4 - Archive persistence and UI evidence (0.5 to 1 day)

- Persist transcript snippets + reasons in archive store.
- Replace mocked transcript content in detail screen.
- Add risk breakdown section using real values.

Definition of done:

- End a flagged call and see real transcript/reasons in archive detail.

## Phase 5 - Calibration + demo hardening (1 day)

- Tune thresholds and weights using bot audio set.
- Validate one-alert-per-call behavior with mixed signals.
- Record final demo presets in settings constants.

Latest calibration pass notes:

- Signaling path check succeeded (`bot/test-signaling.js`).
- Full bot caller run is currently blocked because `bot/audio/ai-voice-sample.wav` is missing.
- Until the four scenario clips are added (`ai-neutral`, `ai-scam`, `human-neutral`, `human-scam`), keep conservative defaults above and treat text lane as auxiliary.

Definition of done:

- Stable repeatable demo: AI audio triggers warning, human control samples mostly do not.

## Training and Calibration Plan for Text Models

## Dataset slices

1. Human conversational transcripts.
2. AI-generated/refined conversational transcripts.
3. Scam/fraud transcript corpus (bank, IRS, gift cards, OTP, urgency patterns).
4. ASR-noised variants to simulate Whisper errors.

## Output labels

- `ai_style`: `human`, `ai_refined`, `ai_generated`
- `fraud_intent`: `none`, `low`, `medium`, `high`

For runtime simplicity, map to probabilities:

- `prob_ai_text`
- `prob_fraud`

## Calibration

- Use temperature scaling or Platt scaling offline.
- Set conservative thresholds to minimize false hard alerts.
- Keep fraud rules as boost, not sole trigger.

## Testing Matrix Additions

Extend `DEMO_HARDENING_TEST_MATRIX.md` with new cases:

- Clean human speech, no scam content.
- Human speech with scam script.
- AI speech with neutral content.
- AI speech with scam content.
- Heavy noise and packet loss scenarios.
- Fast speaker and accented speaker sanity checks.

Track per case:

- ASR latency (window ingest to transcript)
- Text classifier latency
- Total score trajectory
- Alert/no-alert correctness

## Acceptance Targets (hackathon realistic)

1. End-to-end text pipeline latency <= 2.5s for 4 to 5 second windows.
2. No audio glitches caused by ASR/classifier load.
3. Text lane contributes < 35% of total points in most calls.
4. Fraud script calls are more likely to trigger than neutral AI voice alone.
5. Archive shows non-empty real transcript evidence on flagged calls.

## Risks and Mitigations

1. Risk: Whisper runtime too slow on-device.
   - Mitigation: Start with `tiny.en`, increase window size, lower decode beam size.

2. Risk: ASR errors create text false positives.
   - Mitigation: Confidence gates + repeated-window requirement + low text weight.

3. Risk: Duplicate code trees cause integration misses.
   - Mitigation: Only edit `app/` and enforce path checks in PR review.

4. Risk: Classifier training data quality is weak.
   - Mitigation: Keep rule engine as fallback and expose confidence in UI.

## File-by-File Change Map (planned)

Native iOS (`app/ios/Hestia`):

- `AudioAnalyzer.swift` (integrate Whisper + text pipeline)
- `ScoreEngine.swift` (source-tagged scoring)
- `CallManager.swift` (propagate new text fields)
- `CallSession.swift` (extend snapshot schema)
- `NativeBridge.swift` (optional evidence event)
- `WhisperTranscriber.swift` (new)
- `TranscriptionBuffer.swift` (new)
- `TextRiskClassifier.swift` (new)
- `FraudRuleEngine.swift` (new)
- `TextRiskFusion.swift` (new)
- `CallEvidenceStore.swift` (new)
- `Models/*` (new bundled assets)

iOS build config:

- `app/ios/Podfile` (Whisper dependency)
- `app/ios/Hestia.xcodeproj/project.pbxproj` (model/resource inclusion)

React Native (`app/src`):

- `types/callSession.ts`
- `bridge/nativeCallBridge.ts`
- `services/callService.ts`
- `state/callBridge.ts`
- `state/archive.ts`
- `ui/screens/InCallScreen.tsx` (optional live text risk strip)
- `ui/screens/ArchiveDetailScreen.tsx` (real transcript/evidence)
- `ui/screens/SettingsScreen.tsx` (weights/toggles if time)

## Suggested Execution Order for Team

1. Native/infra teammate: Whisper integration + text classifier wrappers.
2. Native scoring teammate: `AudioAnalyzer` and `ScoreEngine` fusion.
3. RN teammate: bridge type updates + archive UI wiring.
4. QA/demo teammate: run test matrix and tune thresholds.

## Final Recommendation

Implement local Whisper + hybrid text classifier as a secondary scoring lane now.

- Keep audio detectors as primary trust signal.
- Use text lane for extra context and fraud intent boost.
- Persist explainable text evidence for demo credibility.

This gives the strongest hackathon story: real-time on-device voice analysis plus semantic fraud awareness, without adding cloud dependencies.
