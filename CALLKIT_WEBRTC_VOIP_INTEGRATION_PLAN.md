# CallKit + WebRTC VoIP Integration Plan

## Purpose

This document is a planning artifact for the hackathon demo app. It focuses on how we will:

- show a real iPhone call experience with `CallKit`
- establish a VoIP call with `WebRTC`
- capture and send microphone audio
- receive and analyze remote audio as raw PCM
- present a minimal but convincing phone-call UI in React Native

This plan does **not** implement the system. It defines the integration path, responsibilities, state flow, and checkpoints required to make the demo believable and technically aligned with iOS constraints.

## Core Principle

`CallKit` is the system-facing call experience layer, not the media transport layer.

`WebRTC` is the actual media and connection layer. It is the only practical path here because it gives us application-controlled audio streams that can be tapped for DSP / ML analysis.

`AVAudioEngine` or custom Swift DSP should only operate on audio that is already inside our app-controlled pipeline. It cannot be used to capture cellular call audio or system-owned phone-call audio.

## Demo Goal

By the end of this integration, the demo should let two devices:

1. initiate and receive a call that feels like a native iPhone call
2. answer or decline from `CallKit`
3. exchange live two-way audio over `WebRTC`
4. expose the remote call audio to the app as PCM buffers for analysis
5. optionally expose local mic audio as PCM for debugging or future features
6. show in-app call state, timer, mute/hangup controls, and live AI-detection status

## Success Criteria

The integration is successful when all of the following are true:

- An incoming call appears through `CallKit` even when the app is backgrounded.
- Answering in `CallKit` starts the `WebRTC` connection and audio flow.
- Declining or ending the call from either `CallKit` or the app tears down the same session cleanly.
- The local microphone is sent to the peer through `WebRTC`.
- The remote voice arrives in an app-controlled audio path that can be chunked into PCM buffers.
- The analyzer receives those buffers in near real time.
- The React Native UI mirrors the same call state that `CallKit` and `WebRTC` are using.

## Scope

### In Scope

- iOS only
- one-to-one VoIP calls
- `CallKit` incoming and active-call system UX
- `WebRTC` signaling, audio tracks, ICE, and peer connection lifecycle
- native audio tap for remote audio analysis
- minimal in-app call UI
- sync between native call state and React Native state

### Out of Scope

- PSTN / cellular integration
- recording system calls
- App Store hardening
- multi-party conferencing
- advanced contact management
- cross-platform Android parity during the hackathon

## Proposed Architecture

```text
React Native UI
    |
    v
callService.ts / signalingService.ts
    |
    +--------------------------+
    |                          |
    v                          v
NativeBridge.swift         Supabase Realtime
    |                          |
    v                          v
CallManager.swift <----> WebRTCManager.swift
    |                          |
    |                          +--> local mic track -> send to peer
    |                          +--> remote audio track -> PCM tap -> analyzer
    v
CallKit / CXProvider / CXCallController
```

## Ownership Boundaries

### `CallKit` layer

Responsible for:

- incoming call presentation
- answer / decline / end actions
- system call state updates
- audio session activation handoff
- user expectations of a "real phone call"

Not responsible for:

- transporting media
- generating or decoding audio
- exposing raw call audio for analysis

### `WebRTC` layer

Responsible for:

- creating offers / answers
- ICE candidate exchange
- microphone capture
- remote audio playback path
- access to local and remote audio streams
- exposing audio frames into our app pipeline

### Native DSP layer

Responsible for:

- receiving PCM chunks
- running spectral / watermark / temporal analysis
- returning score updates

### React Native UI layer

Responsible for:

- dialing flow
- call status display
- in-app controls
- live score and alert presentation
- fallback UI when the app is foregrounded

## Recommended Build Order

## Phase 1: Establish the call session model

Define one shared call model used by native and JS:

- `callId`
- `direction` (`incoming` / `outgoing`)
- `peerId`
- `state`
- `hasConnectedMedia`
- `isMuted`
- `isSpeakerOn`
- `startedAt`
- `endedAt`
- `analysisState`
- `alertTriggered`

Target states:

- `idle`
- `incoming`
- `ringing`
- `connecting`
- `connected`
- `reconnecting`
- `ending`
- `ended`
- `failed`

Why this comes first:

- `CallKit`, `WebRTC`, and the React Native UI all need to reference the same lifecycle
- most integration bugs come from state drift between native and JS

## Phase 2: Wire signaling before `CallKit` polish

Implement the signaling contract with Supabase Realtime:

- create call room
- publish offer
- publish answer
- publish ICE candidates
- publish call end / reject events
- subscribe to incoming call events

Required payloads:

- call metadata: `callId`, caller, receiver, created timestamp
- SDP payloads
- ICE candidate payloads
- session status events

Acceptance checkpoint:

- two devices can exchange signaling messages reliably
- without audio analysis or polished UI, we can at least move a call from "start" to "connected"

## Phase 3: Add `CallKit` as the call presentation shell

Implement `CallManager.swift` to own:

- `CXProvider`
- `CXProviderDelegate`
- `CXCallController`
- call reporting to the system
- mapping `CallKit` actions to the app session

### Incoming call flow

1. App receives a Supabase incoming-call event.
2. Native layer creates or looks up a `callId`.
3. `CallManager` reports a new incoming call to `CallKit`.
4. iOS shows the native incoming call screen.
5. User answers or declines.
6. Native callback forwards action to the shared call session and JS bridge.

### Outgoing call flow

1. User taps call in the app UI.
2. JS asks native to start an outgoing call session.
3. Native reports the outgoing call to `CallKit`.
4. `WebRTC` offer creation starts.
5. Once peer connection and media are ready, `CallKit` is updated to connected.

### `CallKit` integration rules

- `CallKit` should never be the source of truth for signaling state.
- It should reflect the session managed by the app.
- Answer action should trigger or resume `WebRTC` setup.
- End action should always tear down both signaling and media.
- Audio session activation from `CallKit` should be the moment when the app enables the `WebRTC` audio path.

Acceptance checkpoint:

- the call can be answered, declined, and ended through the native iPhone call UI
- the app receives those actions and stays in sync

## Phase 4: Stand up the `WebRTC` audio pipeline

Implement `WebRTCManager.swift` plus JS call control to handle:

- peer connection factory setup
- STUN/TURN configuration
- local audio track creation
- peer connection creation
- offer / answer lifecycle
- ICE candidate ingestion and publication
- remote track attachment
- teardown and reconnection handling

### Audio responsibilities

Local audio:

- capture microphone input
- route it into the local `WebRTC` audio track
- send to the remote peer

Remote audio:

- receive remote peer audio
- render it for listening
- tap it for analysis before or alongside playback

Acceptance checkpoint:

- both devices can hear each other over the `WebRTC` session
- mute and hangup work without breaking state

## Phase 5: Expose remote and local audio as PCM

This phase is the most important for the demo thesis.

### Required outcome

We must be able to obtain raw or near-raw PCM frames from the app-controlled `WebRTC` media pipeline.

### Preferred strategy

Add a native audio tap or sink in the iOS `WebRTC` path that:

- receives remote audio frames
- converts them into a stable PCM format such as `Float32` or `Int16`
- chunks them into analyzer-ready windows, for example 20 ms to 100 ms
- forwards them to `AudioAnalyzer.swift`

### Secondary strategy

Also expose local microphone PCM frames for:

- debugging latency and gain issues
- validating bidirectional transport
- future speaker-vs-listener comparisons

### PCM contract

Standardize one analysis input format:

- mono if possible for analysis simplicity
- fixed sample rate, ideally `16 kHz` or `48 kHz`
- deterministic chunk sizes
- timestamps per chunk
- call-scoped stream identifiers

### Important constraint

Do not design this around capturing audio from the system speaker output or from `AVAudioEngine` attached to the system call stack. The PCM must come from the `WebRTC` stream we own.

Acceptance checkpoint:

- analyzer logs confirm live PCM buffers are arriving from the remote speaker stream
- chunk timing is stable enough for FFT and watermark scanning

## Phase 6: Connect the analyzer without blocking the call path

The detection pipeline must be downstream from the audio transport, not in the critical path of sending audio.

### Integration rule

- call audio should continue even if analysis is slow or disabled
- analysis should run asynchronously on buffered chunks
- score updates should be event-driven back to the UI

### Native flow

`WebRTCManager` -> `AudioAnalyzer` -> algorithm modules -> `ScoreEngine` -> bridge event -> React Native UI

### Required safeguards

- bounded buffers
- no unbounded frame accumulation
- drop-policy for overload
- one notification max per call
- reset score cleanly on teardown

Acceptance checkpoint:

- the call remains usable while analysis runs
- UI receives live score changes during the call

## Phase 7: Build the phone-call UI

The user asked for both a real call experience and UI. We should support both:

1. `CallKit` native system UI for the actual answer / decline / active-call shell
2. React Native in-app screens for call context, controls, and live detection output

### Minimum React Native screens

#### Home screen

- place call
- show incoming-call handoff state if app is foregrounded
- show recent call status

#### Active call screen

- caller / callee label
- call timer
- current state: ringing, connecting, connected, reconnecting, ended
- mute button
- speaker toggle
- end call button
- live AI score
- alert banner if threshold exceeded

#### Optional post-call summary

- total duration
- final score
- whether threshold was crossed

### UI synchronization rules

- UI must subscribe to native call events, not infer state locally
- if the user answers in `CallKit`, the app screen should move into active-call mode automatically
- if the user ends in-app, `CallKit` should dismiss too

Acceptance checkpoint:

- app UI and `CallKit` always show the same state
- no ghost calls remain after hangup

## Phase 8: Audio session and route management

We need a clean rule for speaker, receiver, Bluetooth, and mute behavior.

### Plan

- let `CallKit` activate the `AVAudioSession`
- configure the session for VoIP behavior
- apply route changes through native call controls
- reflect route changes back into JS state

### Expected controls

- mute local mic
- speaker on / off
- handle headphones or Bluetooth if attached

### Risk area

Audio session conflicts are a common cause of "connected but silent" bugs. This phase needs explicit testing on physical devices, not just simulator assumptions.

## End-to-End Event Flows

## Incoming call sequence

```text
Caller app starts call
    ->
Supabase publishes incoming call event
    ->
Receiver app receives event
    ->
Receiver native layer reports call to CallKit
    ->
iPhone incoming call UI appears
    ->
User taps Answer
    ->
CallKit delegate notifies CallManager
    ->
CallManager activates audio session and signals WebRTCManager
    ->
Receiver creates/accepts WebRTC session
    ->
Offer/answer + ICE complete
    ->
Remote audio flows
    ->
PCM tap forwards chunks to analyzer
    ->
UI updates with timer and score
```

## Outgoing call sequence

```text
User taps Call in app
    ->
JS creates call session
    ->
Native reports outgoing call to CallKit
    ->
WebRTC local audio track is created
    ->
Offer is sent through Supabase
    ->
Receiver sees incoming CallKit UI
    ->
Receiver answers
    ->
Answer + ICE return
    ->
Bidirectional audio flows
    ->
Remote PCM is analyzed
```

## Call termination sequence

```text
User ends call from app or CallKit
    ->
Shared call session enters ending
    ->
WebRTC tracks stop
    ->
Peer connection closes
    ->
Supabase publishes end event
    ->
Analyzer buffers flush and score resets
    ->
CallKit call ends
    ->
UI returns to idle
```

## Files and Module Responsibilities

Based on the structure described in `CLAUDE.md`, these are the expected responsibilities:

- `ios/CallManager.swift`
  Manages `CallKit` provider, call actions, audio-session activation, and lifecycle callbacks.

- `ios/WebRTCManager.swift`
  Manages peer connection, local mic track, remote track, and audio frame access.

- `ios/AudioAnalyzer.swift`
  Receives PCM chunks and dispatches to DSP modules.

- `ios/ScoreEngine.swift`
  Maintains cumulative score and threshold state.

- `ios/NativeBridge.swift`
  Sends call-state and score events to React Native and receives JS commands.

- `src/services/callService.ts`
  JS orchestration for starting, answering, ending, muting, and screen transitions.

- `src/services/signalingService.ts`
  Supabase signaling subscription and message publication.

- `src/screens/HomeScreen.tsx`
  Entry point for starting or receiving calls while foregrounded.

- `src/screens/ActiveCallScreen.tsx`
  Mirrors live call state, controls, and AI-detection status.

## Milestone Plan

## Milestone 1: Signaling skeleton

Deliverable:

- call invite, offer, answer, ICE exchange working at the event level

Definition of done:

- two devices can identify the same `callId` and exchange session data

## Milestone 2: `CallKit` incoming and outgoing UX

Deliverable:

- native incoming and active call presentation

Definition of done:

- answer / decline / end actions round-trip into app state

## Milestone 3: Two-way audio over `WebRTC`

Deliverable:

- live mic send and remote audio playback

Definition of done:

- each device can hear the other on hardware

## Milestone 4: PCM tap for analysis

Deliverable:

- remote audio frames flowing into Swift analyzer

Definition of done:

- logs or debug UI confirm sample rate, chunk size, and frame cadence

## Milestone 5: In-app call UI sync

Deliverable:

- active-call screen with controls and live score

Definition of done:

- actions from app and `CallKit` stay synchronized

## Milestone 6: Demo hardening

Deliverable:

- stable teardown, no ghost state, no duplicate notifications

Definition of done:

- repeated call cycles work during live demo rehearsal

## Testing Plan

### Device testing

- test on two physical iPhones
- test app foregrounded, backgrounded, and reopened mid-call
- test answer from `CallKit`
- test answer while app is already open
- test end from both devices
- test mute and speaker toggles
- test network interruption and reconnect behavior if time allows

### Audio validation

- verify local mic is transmitted
- verify remote voice is audible
- verify remote PCM tap matches live call timing
- verify analyzer still receives chunks during long calls

### State validation

- no duplicate `callId` sessions
- no stuck `connecting` state after failure
- no active `CallKit` session after `WebRTC` teardown
- no lingering score after a call ends

## Risks and Watchouts

### Risk 1: React Native library abstraction may hide the audio tap

Mitigation:

- keep the PCM extraction path in native Swift / iOS integration territory
- treat JS wrappers as control surfaces, not the only place media logic can live

### Risk 2: `CallKit` and `WebRTC` state drift

Mitigation:

- one canonical call session model
- native emits authoritative events
- JS only mirrors and invokes actions

### Risk 3: Audio session routing bugs

Mitigation:

- test on real hardware early
- keep audio-session ownership in native code

### Risk 4: Analyzer backpressure affects call quality

Mitigation:

- asynchronous chunk processing
- bounded queues
- drop old chunks before blocking the media path

## Recommended Demo Narrative

For the hackathon, the cleanest story is:

1. one phone places a VoIP call
2. the second phone receives a native-looking `CallKit` incoming call
3. the user answers and hears live audio
4. the app shows the in-call UI with a live score
5. the analyzer flags suspicious audio and triggers the alert

That sequence makes it obvious that:

- the call experience is real
- the media transport is app-controlled
- the audio is accessible for analysis
- the AI-detection claim is grounded in the `WebRTC` pipeline rather than unsupported system call capture

## Final Recommendation

The team should build the demo around this division of responsibilities:

- `CallKit` for the native iPhone call shell
- `WebRTC` for all actual media transport
- native Swift for PCM tapping and DSP
- React Native for app navigation, controls, and live detection UI

If we keep those boundaries clean, we will be able to show the call, send audio, receive audio, analyze the stream, and present a believable phone-call interface without fighting iOS platform restrictions.
