# HackathonUWB

## Source of Truth

All active implementation work lands in `app/`. Root-level duplicate trees (`src/`, `ios/`) are not modified for active feature delivery.

VoIP integration work is driven by **`CALLKIT_WEBRTC_VOIP_INTEGRATION_PLAN.md`** (CallKit presentation, WebRTC media, RN UI mirroring).

**Status:** [`CALLKIT_WEBRTC_STATUS.md`](./CALLKIT_WEBRTC_STATUS.md) — what is implemented vs stubbed.

VoIP push setup + payload contract: [`IOS_VOIP_PUSH_SETUP.md`](./IOS_VOIP_PUSH_SETUP.md).

Device verification checklist (including local notifications + routing/reconnect hardening): [`DEMO_HARDENING_TEST_MATRIX.md`](./DEMO_HARDENING_TEST_MATRIX.md).

Calibration and threshold-lock workflow for Whisper + text classification: [`WHISPER_TEXT_CLASSIFIER_IMPLEMENTATION_PLAN.md`](./WHISPER_TEXT_CLASSIFIER_IMPLEMENTATION_PLAN.md).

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

## Demo calibration quick start

1. Add required clips in `bot/audio/` (`ai-neutral.wav`, `ai-scam.wav`, `human-neutral.wav`, `human-scam.wav`).
2. Ensure `.env.local` has `SUPABASE_URL` and `SUPABASE_ANON_KEY` for bot signaling scripts.
3. Run:
   - `cd bot`
   - `npm install`
   - `npm run test-signaling`
   - `npm run calibrate:sweep`
   - `node evaluate-calibration.js calibration-runs/<latest-sweep-file>.csv`
4. Execute/fill the fixed 12-call checklist and closure tables in `DEMO_HARDENING_TEST_MATRIX.md`.
5. Only after scenario + global gates pass, lock constants in the "Final tuned constants" section and copy into runtime config.

## Model Assets Setup

Place all model assets at:

- `app/ios/Hestia/Models/`

This repo already includes a Whisper tiny model at:

- `ggml-tiny.en.bin` (repo root)

For iOS bundling, copy it into:

- `app/ios/Hestia/Models/ggml-tiny.en.bin`

Validate local assets before iOS build:

- From repo root: `node app/scripts/validate-model-assets.js`
- Script exits `0` on success and `1` with actionable remediation on missing assets.

Gemma-first text-risk requires (in `app/ios/Hestia/Models/`):

- One Gemma model: `gemma-4-q4.gguf` (preferred) or `gemma-2b-q4.gguf` / `gemma-2b-it-q4.gguf`
- One tokenizer: `tokenizer.model` (or `gemma-tokenizer.model`)

Example pass output:

```text
[model-assets] PASS
Models directory: .../app/ios/Hestia/Models
Whisper: tiny=tiny.en.bin; base=(not present)
AI classifier: TextRiskAIClassifier.mlmodelc
Fraud classifier: FraudIntentClassifier.mlmodelc
```

Example fail output:

```text
[model-assets] FAIL
Missing Whisper model. Add at least one accepted tiny/base filename to app/ios/Hestia/Models/:
- ggml-tiny.en.bin
- tiny.en.bin
- tiny.en.gguf
- ggml-base.en.bin
- base.en.bin
- base.en.gguf
```

Xcode packaging status (already wired):

- `app/ios/Hestia.xcodeproj/project.pbxproj` contains `Models` as a folder reference (`Hestia/Models`).
- `Models` is included in target `Hestia` -> `Resources` build phase (`Models in Resources`).

Required Whisper model files (pick one variant):

- `ggml-tiny.en.bin` (or `tiny.en.bin` / `tiny.en.gguf`)
- `ggml-base.en.bin` (or `base.en.bin` / `base.en.gguf`)

Required Core ML compiled bundles (drop-in names expected by runtime):

- `TextRiskAIClassifier.mlmodelc` (or `TextAiStyleClassifier.mlmodelc` / `AITextRiskClassifier.mlmodelc`)
- `FraudIntentClassifier.mlmodelc` (or `TextFraudIntentClassifier.mlmodelc` / `FraudTextClassifier.mlmodelc`)

If you only have `.mlmodel` files, compile them before drop-in:

- `xcrun coremlcompiler compile <path-to-model>.mlmodel app/ios/Hestia/Models`

Log verification after build/run (Xcode device console):

1. Confirm Whisper model is bundled and discovered by looking for:
   - `[WhisperTranscriber] tiny.en model ready at .../Hestia.app/Models/...`
   - or `[WhisperTranscriber] base.en model ready at .../Hestia.app/Models/...`
2. If missing, you should see:
   - `[WhisperTranscriber] <variant> model missing. Expected under .../Hestia.app/Models`
3. Optional LLDB console verification for Core ML bundles:
   - `po Bundle.main.urls(forResourcesWithExtension: "mlmodelc", subdirectory: nil)`
   - `po Bundle.main.urls(forResourcesWithExtension: "bin", subdirectory: "Models")`

## Whisper vendor path modes

`app/ios/Podfile` supports three explicit states:

- **Enabled (vendor found)**: links local `whisper.cpp` pod and native decode can run.
- **Disabled fallback (default when vendor missing)**: app still builds; ASR returns safe no-output segments.
- **Disabled by override**: `WHISPER_CPP_DISABLED=1` forces fallback even if vendor exists.

Environment variables:

- `WHISPER_CPP_LOCAL_PATH` (optional) -> custom local `whisper.cpp` checkout path.
- `WHISPER_CPP_REQUIRED=1` -> fail `pod install` if runtime cannot be linked.
- `WHISPER_CPP_DISABLED=1` -> force runtime off.

Enable path (exact commands):

1. Ensure local checkout exists with podspec at `app/vendor/whisper.cpp/whisper.cpp.podspec` (or set `WHISPER_CPP_LOCAL_PATH`).
2. From repo root: `cd app/ios`
3. Optional strict mode: `set WHISPER_CPP_REQUIRED=1` (PowerShell: `$env:WHISPER_CPP_REQUIRED='1'`)
4. Optional custom path: `set WHISPER_CPP_LOCAL_PATH=E:\path\to\whisper.cpp` (PowerShell: `$env:WHISPER_CPP_LOCAL_PATH='E:\path\to\whisper.cpp'`)
5. Install pods: `pod install`

Disable path (exact command):

- From `app/ios`: set `WHISPER_CPP_DISABLED=1` then run `pod install`.

Verification commands/checks:

1. Pod install output contains one of:
   - Enabled: `[Whisper] Runtime ENABLED via local pod: ...`
   - Disabled: `[Whisper] Runtime NOT linked (...)`
2. Open workspace and run on device:
   - `open Hestia.xcworkspace`
3. In Xcode device logs, confirm model discovery:
   - `[WhisperTranscriber] tiny.en model ready at ...` or `base.en model ready at ...`
4. If intentionally disabled/missing runtime, confirm fallback behavior:
   - runtime not linked / init-failed fallback log appears
   - app remains stable with no crash

## Local notifications (demo)

- The app uses local notifications for "AI voice risk detected" alerts during active calls.
- Grant iOS notification permission for the app before demo runs.
- For consistent presentation, set notification style to banners in iOS Settings.
