Drop model assets in this directory:

- `app/ios/Hestia/Models/`

Ensure files are included in `Hestia` target Copy Bundle Resources so they ship under:

- `<App>.app/Models/`

This repo already includes a Whisper tiny model at the repo root:

- `ggml-tiny.en.bin`

Copy it into this folder before building:

- `app/ios/Hestia/Models/ggml-tiny.en.bin`

Whisper runtime file candidates (`WhisperTranscriber`, first match wins):

- `tiny.en`:
  - `ggml-tiny.en.bin`
  - `tiny.en.bin`
  - `tiny.en.gguf`
- `base.en`:
  - `ggml-base.en.bin`
  - `base.en.bin`
  - `base.en.gguf`

Pod/runtime integration for whisper.cpp (`app/ios/Podfile`):

- default local runtime path: `app/vendor/whisper.cpp`
- optional override: `WHISPER_CPP_LOCAL_PATH=<path>`
- fail-fast mode: `WHISPER_CPP_REQUIRED=1` (pod install fails if runtime is missing)
- force-off mode: `WHISPER_CPP_DISABLED=1` (always fallback, even if vendor exists)

Enable vs disabled states:

- ENABLED: local podspec found and not force-disabled -> local whisper runtime linked.
- DISABLED (missing vendor): podspec not found -> safe fallback/no transcript output.
- DISABLED (forced): `WHISPER_CPP_DISABLED=1` -> safe fallback/no transcript output.

Enable path (PowerShell example):

1. `cd app/ios`
2. `$env:WHISPER_CPP_REQUIRED='1'`
3. Optional custom path: `$env:WHISPER_CPP_LOCAL_PATH='E:\path\to\whisper.cpp'`
4. `pod install`
5. Confirm output includes: `[Whisper] Runtime ENABLED via local pod: ...`

Disabled path (PowerShell example):

1. `cd app/ios`
2. `$env:WHISPER_CPP_DISABLED='1'`
3. `pod install`
4. Confirm output includes: `[Whisper] Runtime NOT linked (...)`

Expected Whisper logs:

- model found: resolved absolute model path
- runtime ready: `whisper.cpp` + thread count
- first successful decode: `Real decode path ACTIVE ...`

Fallback logs (no crash, returns `nil` transcript segments):

- model missing: expected directory + attempted filenames
- runtime missing: pod/module not linked in build
- runtime init failed: init reason + model path

Core ML runtime bundle candidates (`TextRiskClassifier`, first match wins):

- AI text risk model:
  - `TextRiskAIClassifier.mlmodelc`
  - `TextAiStyleClassifier.mlmodelc`
  - `AITextRiskClassifier.mlmodelc`
- Fraud intent model:
  - `FraudIntentClassifier.mlmodelc`
  - `TextFraudIntentClassifier.mlmodelc`
  - `FraudTextClassifier.mlmodelc`

If you only have `.mlmodel` files, compile them first:

- `xcrun coremlcompiler compile <path>.mlmodel app/ios/Hestia/Models`

## Gemma-first text-risk assets (preferred)

Text-risk inference is **Gemma-first** when Gemma assets + runtime are available, with safe fallbacks when missing.

Required bundle assets (drop-in names expected by runtime/validator):

- Gemma model (pick one):
  - `gemma-4-q4.gguf` (preferred if latency acceptable on iPhone 14 Pro)
  - `gemma-2b-q4.gguf` (fallback)
  - `gemma-2b-it-q4.gguf` (fallback)
- Tokenizer (pick one):
  - `tokenizer.model`
  - `gemma-tokenizer.model`

Runtime behavior when Gemma is missing:

- No crash. The system falls back to conservative heuristic/CoreML-safe scoring.
- Evidence still persists, but `textModelId` will be `heuristic`/`coreml` and tags may be empty.

## Demo runbook (exact commands)

1) Place model assets in:
- `app/ios/Hestia/Models/`

2) Validate iOS assets (from repo root):
- `node app/scripts/validate-model-assets.js`

3) Validate calibration clips (required WAVs):
- `bot/audio/ai-neutral.wav`
- `bot/audio/ai-scam.wav`
- `bot/audio/human-neutral.wav`
- `bot/audio/human-scam.wav`

Then run:
- `cd bot && npm run calibrate:preflight`

4) Run the 12-call sweep + evaluator:
- `cd bot && npm run calibrate:sweep`
- `cd bot && npm run calibrate:evaluate-latest`
