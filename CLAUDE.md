# AI Voice Detection - VoIP Call Analyzer

## Project Overview

A React Native iOS app that detects AI-generated voices during VoIP calls in real-time. The app uses WebRTC for call handling and audio access, CallKit for native iOS call UI, and runs three on-device audio analysis algorithms to produce a cumulative AI-likelihood score. When the score exceeds a threshold, a local push notification alerts the call receiver.

This is a hackathon demo app — no App Store submission, no auth, full functionality. Signed via paid Xcode developer account. Target device: iPhone 14 Pro.

## Architecture

### High-Level Flow

```
Incoming VoIP Call (WebRTC)
    |
    v
CallKit (native call UI - answer/decline/hold)
    |
    v
WebRTC Remote Audio Stream (caller audio only)
    |
    v
Audio Buffer Extraction (chunked, real-time)
    |
    v
+--------------------------------------------+
|  On-Device Detection Engine (Swift)        |
|                                            |
|  1. Spectral Artifact Analysis             |
|  2. Prosodic & Temporal Metrics            |
|  3. Frequency-Domain Watermarking          |
|                                            |
|  Each algorithm outputs a sub-score        |
+--------------------------------------------+
    |
    v
Cumulative Score Counter
    |
    v (threshold exceeded)
Local Push Notification: "Caller may be AI"
(one alert per call max)
```

### Tech Stack

- **React Native** (bare / not Expo — needed for native module access)
- **Swift** native modules bridged to RN for:
  - Audio DSP / detection algorithms
  - CallKit integration
  - WebRTC audio stream tapping
- **WebRTC** (`react-native-webrtc` or similar) for VoIP call handling
- **CallKit** for native iOS call UI (incoming call screen, in-call controls)
- **No backend required for core functionality** — all detection runs on-device
- **Supabase** — only if a database is needed later (e.g., call history persistence)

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

#### 3. Frequency-Domain Watermarking Detection
Checks for hidden watermarks that AI voice generators embed:
- Scans for known watermarking patterns in the frequency domain
- Detects periodic spectral insertions or phase-based watermarks
- Targets common TTS/voice cloning tool signatures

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
  WatermarkDetection.swift   — Algorithm 3: frequency-domain watermark scanning
  ScoreEngine.swift          — Cumulative scoring + threshold logic
  NativeBridge.swift         — RN bridge exposing events/methods to JS

src/
  screens/
    HomeScreen.tsx           — Current call status, live score
    CallHistoryScreen.tsx    — Past calls with scores
    SettingsScreen.tsx       — Threshold config
  services/
    callService.ts           — JS-side call management
    notificationService.ts   — Local notification triggers
  App.tsx                    — Navigation setup
```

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
- **No Supabase unless explicitly needed** — default to on-device/local storage
- **Target device**: iPhone 14 Pro, iOS 16+
