# AI Voice Detection - VoIP Call Analyzer

## Project Overview

A React Native iOS app that detects AI-generated voices during VoIP calls in real-time. The app uses WebRTC for call handling and audio access, CallKit for native iOS call UI, and runs three on-device audio analysis algorithms to produce a cumulative AI-likelihood score. When the score exceeds a threshold, a local push notification alerts the call receiver.

This is a hackathon demo app — no App Store submission, no auth, full functionality. Signed via paid Xcode developer account. Target device: iPhone 14 Pro.

## Demo Setup

The demo uses two components:
- **Phone** (iPhone 14 Pro) — runs the React Native app, receives calls, detects AI
- **Bot Caller** (laptop) — a Node.js script that calls the phone via WebRTC and streams pre-generated AI audio

Both connect to a hardcoded Supabase Realtime channel (`call:demo`). No room codes, no accounts, no phone numbers.

### Demo Flow

1. Phone app is open, subscribed to `call:demo` channel
2. Run the bot script on laptop: `node bot-caller.js`
3. Bot sends SDP offer through Supabase → phone receives incoming call via CallKit
4. User answers → WebRTC connects → bot streams AI audio file
5. Detection algorithms analyze the audio in real-time
6. Score crosses threshold → local notification: "Caller may be AI"

### Bot Caller (Node.js)

```
bot/
  bot-caller.js              — Main script: connects to Supabase, creates WebRTC peer, streams audio
  package.json               — Dependencies: wrtc, @supabase/supabase-js
  audio/
    ai-voice-sample-1.wav    — Pre-generated AI audio (ElevenLabs, OpenAI TTS, etc.)
    ai-voice-sample-2.wav
    human-voice-sample-1.wav — Real human audio (control test)
```

The bot:
1. Loads a WAV audio file
2. Creates a WebRTC peer connection (using `wrtc` npm package)
3. Adds the audio as a media track
4. Connects to Supabase Realtime channel `call:demo`
5. Sends SDP offer + ICE candidates
6. Receives SDP answer from the phone
7. WebRTC connects peer-to-peer, audio streams to the phone

## Architecture

### High-Level Flow

```
Bot (Laptop)                   Supabase Realtime              Phone (iPhone 14 Pro)
    |                                |                              |
    |  Node.js script starts         |                              |
    |  Loads AI audio file           |                              |
    |  Creates WebRTC peer           |                              |
    |                                |                              |
    |-- SDP offer + ICE ------------>|                              |
    |                                |----> incoming call --------->|
    |                                |                     CallKit rings
    |                                |                     User answers
    |                                |<---- SDP answer + ICE ------|
    |<-- SDP answer + ICE -----------|                              |
    |                                                               |
    |<=============== WebRTC peer-to-peer ========================>|
    |                                                               |
    |  Streams AI audio file          Receives remote audio track   |
    |                                 Chunks -> 3 algorithms -> score
    |                                 Score crosses threshold       |
    |                                 Local notification: "AI detected"
```

### Tech Stack

- **React Native** (bare / not Expo — needed for native module access)
- **Swift** native modules bridged to RN for:
  - Audio DSP / detection algorithms
  - CallKit integration
  - WebRTC audio stream tapping
- **WebRTC** (`react-native-webrtc` or similar) for VoIP call handling
- **CallKit** for native iOS call UI (incoming call screen, in-call controls)
- **Supabase Realtime** — used as the signaling server for WebRTC (exchanging SDP offers/answers and ICE candidates between peers). Also available for call history persistence if needed
- **No additional backend** — detection runs on-device, Supabase handles signaling

### Detection Algorithms

All three run on-device in Swift, processing chunked audio buffers from the WebRTC remote audio stream.

#### 1. Spectral Artifact Analysis
Detects unnatural spectral patterns common in AI-generated speech:
- Unusual harmonic structures or missing harmonics
- Spectral smoothness anomalies (AI voice tends to be "too clean")
- Artifacts from vocoder/neural synthesis (e.g., metallic ringing, bandwidth cutoffs)
- Uses FFT on audio chunks to analyze frequency spectrum

#### 2. Prosodic & Temporal Metrics
Analyzes speech rhythm and timing patterns:
- Pitch (F0) variation — AI voices often have unnatural pitch contours
- Speaking rate consistency — AI tends to be unnaturally steady
- Pause patterns — AI may have mechanical pause timing
- Syllable timing regularity — human speech has natural variation

#### 3. Silence & Breath Analysis
Detects absence of natural human vocal artifacts:
- Breathing pattern detection — humans breathe between phrases, AI often doesn't
- Silence quality — AI-generated silence is unnaturally clean (no room noise, lip sounds, mouth clicks)
- Noise floor consistency — human calls have varying ambient noise, AI has flat/absent noise floor
- Inter-word gap analysis — checks for natural micro-sounds vs digital silence

### Scoring System

- Each algorithm contributes to a **cumulative integer counter**
- Per audio chunk, each algorithm can increment the score (e.g., +1 if anomaly detected)
- When cumulative score crosses a **configurable threshold**, trigger alert
- **One local notification per call** — once triggered, stop alerting for that call
- Score resets on new call

### Key Components

```
ios/
  CallManager.swift          — CallKit provider delegate, call lifecycle
  WebRTCManager.swift        — WebRTC peer connection, audio stream access
  AudioAnalyzer.swift        — Extracts audio buffers from WebRTC remote track
  SpectralAnalysis.swift     — Algorithm 1: FFT-based spectral artifact detection
  ProsodicAnalysis.swift     — Algorithm 2: pitch/timing/rhythm analysis
  SilenceBreathAnalysis.swift — Algorithm 3: breathing/silence/noise floor analysis
  ScoreEngine.swift          — Cumulative scoring + threshold logic
  NativeBridge.swift         — RN bridge exposing events/methods to JS

src/
  screens/
    HomeScreen.tsx           — Current call status, live score
    CallHistoryScreen.tsx    — Past calls with scores
    SettingsScreen.tsx       — Threshold config
  services/
    callService.ts           — JS-side call management
    signalingService.ts      — Supabase Realtime signaling (SDP/ICE exchange)
    notificationService.ts   — Local notification triggers
    supabaseClient.ts        — Supabase client init (anon key, no auth)
  App.tsx                    — Navigation setup
```

### Signaling via Supabase Realtime

WebRTC requires a signaling mechanism to establish peer connections. Supabase Realtime handles this:

- Both the bot and the phone subscribe to a **hardcoded channel**: `call:demo`
- **Bot** writes SDP offer and ICE candidates to the channel
- **Phone** receives the offer, triggers CallKit incoming call UI
- **Phone** writes SDP answer and ICE candidates back
- Once both sides have exchanged signaling data, WebRTC connects peer-to-peer
- Supabase is only used for signaling — actual audio flows directly between devices via WebRTC
- No rooms, no accounts, no discovery — single hardcoded channel for the demo

### WebRTC + CallKit Integration

- **CallKit** reports the call to iOS (shows native call UI, integrates with system)
- **WebRTC** manages the actual VoIP connection and media streams
- The app extracts the **remote audio track** from the WebRTC peer connection (caller's voice only, not the receiver's mic)
- Remote audio is fed in chunks to the detection engine via the native bridge

### Notifications

- Uses **local notifications** only (no remote push, no APNs server needed)
- Triggered from the Swift native module when score threshold is exceeded
- Displays as a banner notification even while on the call

## Development Guidelines

- **Check for existing libraries before building** — prefer battle-tested packages for WebRTC, CallKit, and audio processing
- **Bare React Native project** — no Expo, we need full native module access
- **Swift for all native modules** — no Objective-C unless required by a dependency
- **UI is not the priority** — another teammate handles design. Keep screens functional but minimal
- **No auth, no user accounts** — this is a demo
- **Supabase** is used for signaling only — keep it minimal, no complex schemas
- **Target device**: iPhone 14 Pro, iOS 16+
