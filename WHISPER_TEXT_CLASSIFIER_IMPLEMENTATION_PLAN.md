# Whisper + Gemma On-Device Text Risk Plan

## Purpose

Upgrade the current text analysis lane to use Gemma for bonus-point alignment while keeping the existing non-blocking call pipeline:

1. Transcribe remote caller audio with local Whisper.
2. Analyze transcript windows with a local Gemma model.
3. Produce two text-risk signals from Gemma output:
   - `ai_style_prob` (AI-authored / AI-refined style likelihood)
   - `fraud_intent_prob` (scam/fraud intent likelihood)
4. Fuse Gemma signals with deterministic fraud rules and feed the existing score engine.
5. Persist explainable evidence (snippets + reason tags + Gemma outputs) for archive review.

This plan is hackathon-first: high demo reliability, low regression risk, and clear fallback behavior.

## Repo Source Of Truth

Implementation scope is `app/` only.

- App runtime: `app/src/*`
- iOS native: `app/ios/Hestia/*`
- Calibration scripts: `bot/*`

Root-level duplicate trees (`src/`, `ios/`) are read-only for this effort.

## Current Baseline

Already implemented and reusable:

- WebRTC PCM tap and chunking: `app/ios/Hestia/WebRTCAudioPaths.swift`
- Non-blocking analyzer queue: `app/ios/Hestia/AudioAnalyzer.swift`
- Rolling score + source tagging: `app/ios/Hestia/ScoreEngine.swift`
- Evidence storage + bridge events: `app/ios/Hestia/CallEvidenceStore.swift`, `NativeBridge.swift`
- RN evidence/UI wiring: `app/src/state/*`, `app/src/ui/screens/*`
- Calibration scripts and matrix templates: `bot/*`, `DEMO_HARDENING_TEST_MATRIX.md`

## Architecture (Gemma Version)

```text
Remote WebRTC PCM (16 kHz mono Int16)
  -> AudioAnalyzer queue (bounded)
  -> WhisperTranscriber (on-device)
  -> Transcript window normalizer
  -> GemmaRiskEngine (on-device LLM inference)
      -> PromptBuilder (strict JSON schema)
      -> JSON parser + validation
      -> Risk extraction (ai_style_prob, fraud_intent_prob, reason tags)
  -> FraudRuleEngine (deterministic backup / boost)
  -> TextRiskFusion (confidence gates + budget limits)
  -> ScoreEngine ingest(source-tagged)
  -> CallManager snapshot updates
  -> NativeBridge -> RN UI + archive persistence
```

## Core Decisions

### 1) ASR lane remains Whisper

- Keep `WhisperTranscriber.swift` as ASR input.
- Continue using lightweight model defaults (`tiny.en`) unless accuracy requires upgrade.

### 2) Text understanding lane becomes Gemma

Target preference:

- `Gemma 4` if an on-device-compatible quantized package/runtime is available in your toolchain.
- If not feasible on iPhone 14 Pro memory/latency, use a smaller Gemma variant (for example `Gemma 3n` or `Gemma 2B` instruction-tuned quantized).

Practical rule:

- Choose the largest Gemma variant that keeps p95 text pipeline latency <= 2500 ms and no call-audio degradation.

### 3) Gemma output must be strict JSON

Gemma must return a JSON object only, parseable without heuristics:

- `ai_style_prob` (0..1)
- `fraud_intent_prob` (0..1)
- `reason_tags` (array of short machine tags)
- `reason_text` (short explanation)
- `confidence` (0..1)

Reject / downweight malformed outputs.

### 4) Text lane remains secondary

Maintain score budget controls:

- Text lane normal budget <= 35% of threshold
- Under load budget <= 20% of threshold
- Audio lane remains primary driver

## New/Updated Native Modules

### Keep and adapt

1. `WhisperTranscriber.swift`
2. `TranscriptionBuffer.swift`
3. `FraudRuleEngine.swift`
4. `TextRiskFusion.swift`
5. `AudioAnalyzer.swift`

### Replace classifier role with Gemma runtime modules

1. `GemmaRuntime.swift`
   - Loads local Gemma weights
   - Executes local inference
   - Manages lifecycle and thread safety

2. `GemmaPromptBuilder.swift`
   - Builds system + user prompt for transcript windows
   - Enforces strict JSON output contract

3. `GemmaRiskParser.swift`
   - Validates/parses JSON
   - Applies sanity clamps to probabilities

4. `GemmaRiskEngine.swift`
   - Orchestrates prompt -> inference -> parsing
   - Returns normalized risk object + latency metadata

5. `TextRiskClassifier.swift` (compatibility wrapper)
   - Keep public API stable
   - Internally call GemmaRiskEngine
   - Fallback to heuristic mode if Gemma unavailable

## Prompt Contract For Gemma

Use a deterministic instruction template (no free-form narrative):

- Input: transcript snippet + optional prior context
- Output: JSON only
- Max output tokens constrained
- Temperature low for stability

Example required schema:

```json
{
  "ai_style_prob": 0.0,
  "fraud_intent_prob": 0.0,
  "confidence": 0.0,
  "reason_tags": ["urgency", "payment_request"],
  "reason_text": "Short explanation"
}
```

If parse fails:

- set zero scores
- log parse failure reason
- do not block call path

## Data Contract Updates

### Call session / bridge fields

Retain current text fields and add Gemma metadata if needed:

- `textAiProb`
- `textFraudProb`
- `textRiskPoints`
- `textRuleHits`
- `lastTranscriptSnippet`
- optional: `textModelName` (e.g., `gemma-4-q4`)
- optional: `textModelLatencyMs`

### Evidence payload additions

Store per event:

- timestamp
- snippet
- `ai_style_prob`
- `fraud_intent_prob`
- reason tags
- awarded points
- model id
- inference latency

## Score Engine Mapping

Recommended source tags:

- `textGemmaAiStyle`
- `textGemmaFraudIntent`
- `textRules`

Keep existing source-tagged API compatibility.

## AudioAnalyzer Integration Rules

1. Never run Gemma on render callback threads.
2. Bound in-flight Gemma windows.
3. Drop old text windows under pressure (do not queue unbounded).
4. Apply existing confidence gates:
   - min token count
   - min ASR confidence
   - duplicate-window suppression
   - repeated-suspicion requirement
5. Emit periodic updates even without new Gemma output.

## Model Assets and Runtime Integration

### iOS model assets folder

Use:

- `app/ios/Hestia/Models/`

Expected assets:

- Whisper: `ggml-tiny.en.bin` (or accepted aliases)
- Gemma runtime weights (runtime-specific naming, documented in `Models/README.md`)

If Gemma runtime uses GGUF:

- place quantized Gemma `.gguf` in `Models/`
- ensure runtime loader accepts selected filename(s)

### Validation script

`app/scripts/validate-model-assets.js` must validate:

- Whisper presence
- Gemma presence
- clear PASS/FAIL output with missing file list

## Runtime Defaults (Demo-Safe)

Keep conservative defaults until calibration pass:

- `textPipelineEnabled = true`
- `whisperModelVariant = tiny.en`
- Gemma model preset = smallest viable quantized option first
- `textAiWeight` conservative
- `textFraudWeight` conservative
- `maxTextScoreShareOfThreshold = 0.35`
- `maxTextScoreShareUnderLoad = 0.20`

## Implementation Phases (Gemma Migration)

## Phase 0: Plan and ownership alignment

- Confirm `app/` only
- Confirm Gemma runtime choice and artifact format

Done when:

- Team agrees runtime stack and asset format

## Phase 1: Gemma runtime integration

- Add runtime module(s)
- Load model from `Models/`
- Implement safe fallback behavior

Done when:

- Gemma inference runs locally with test input

## Phase 2: Prompt + parser + classifier wrapper

- Implement strict prompt
- Implement JSON parser and clamps
- Route `TextRiskClassifier` through Gemma engine

Done when:

- Stable `ai_style_prob` and `fraud_intent_prob` are returned for transcript windows

## Phase 3: Fusion + scoring + bridge parity

- Integrate Gemma output into `AudioAnalyzer`
- Preserve budgets and gates
- Verify Swift/TS schema parity

Done when:

- In-call UI receives live Gemma-driven text risk fields

## Phase 4: Evidence + archive UX

- Persist reason tags and Gemma metadata
- Ensure archive shows real evidence for native calls

Done when:

- Ended flagged calls show transcript + reason tags + risk values

## Phase 5: Calibration + constant lock

- Run 12-call sweep
- Evaluate scenario and global gates
- Lock constants only when all gates pass

Done when:

- Matrix gates pass and constants are locked in config/docs

## Calibration Gates (unchanged intent)

- AI neutral: hard alert rare
- AI scam: hard alert reliable
- Human neutral: no hard alerts
- Human scam: fraud signal rises without AI-style dominance
- Global p95 text latency <= 2500 ms
- Duplicate alerts per call = 0
- Text share median <= 35%, p95 <= 45%

## Risks and Mitigations

1. Gemma model too heavy for device
- Mitigation: step down model size/quantization, reduce prompt/context length

2. JSON instability from LLM output
- Mitigation: strict prompt, low temperature, parser validation, clamp + fallback zeroing

3. Latency spikes under call load
- Mitigation: bounded in-flight queue, drop-old policy, load-based text budget throttle

4. False positives from ASR noise
- Mitigation: existing confidence gates + repeated-suspicion requirement + rules as secondary boost

## Final Recommendation

Migrate text-risk inference from Core ML classifiers to a Gemma-based on-device inference lane, while preserving your current non-blocking architecture and budgeted score fusion.

- Whisper stays as transcript source.
- Gemma becomes semantic reasoning layer.
- Rules remain deterministic guardrails.
- Audio detection remains primary trust signal.
