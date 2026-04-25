# iOS VoIP Push + CallKit Setup

This project now includes native PushKit handling in `ios/PushKitManager.swift` and immediate CallKit reporting through `CallManager`.

## Required iOS app configuration

These are required in the iOS target configuration (Xcode), not in JS code:

- Enable **Push Notifications** capability.
- Enable **Background Modes** capability with:
  - `Voice over IP`
  - `Remote notifications` (recommended for reliability of wake/resume paths)
- Ensure the app has an `aps-environment` entitlement (`development`/`production`) in the active signing profile.

## Required Info.plist keys

Ensure these keys exist in the app target `Info.plist`:

- `UIBackgroundModes` includes `voip`.
- `NSMicrophoneUsageDescription` (required for the call media path).

If these are missing, PushKit delivery and/or in-call media activation may fail even though bridge code compiles.

## Local notification setup notes

The in-call AI alert is a local notification scheduled by `NotificationManager.swift` when threshold crossing is detected.

- No extra entitlement is required for local notifications.
- The app must obtain user notification permission (`alert`, `sound`, `badge`).
- First permission request occurs during call start (`CallManager.reportIncomingCall` / `startOutgoingCall`).
- For reliable demo visibility, set iOS Notifications style for the app to **Banners** and keep sounds enabled.

Verification guidance:

- Test at least two calls with unique `callId` values.
- Confirm at most one alert appears per call.
- Confirm alert gate resets on the next call.

## Incoming VoIP payload schema

`PushKitManager` accepts either:

- top-level invite fields, or
- a nested `voip` object containing invite fields.

Required fields (validated before CallKit report):

- `kind`: must be `call.invite`
- `callId`: UUID string (must match plan call/session contract)
- `callerId`: caller peer id string
- `receiverId`: receiver peer id string

Optional fields:

- `createdAt`: ISO-8601 timestamp (defaults to current time if missing)
- `handle`: display handle for incoming CallKit UI (defaults to `callerId`)

Example payload:

```json
{
  "aps": {
    "content-available": 1
  },
  "voip": {
    "kind": "call.invite",
    "callId": "b22efc53-d368-46e4-8ce6-a7de2bdd7c98",
    "callerId": "peer-caller",
    "receiverId": "peer-receiver",
    "createdAt": "2026-04-24T23:10:00.000Z",
    "handle": "peer-caller"
  }
}
```

## Runtime behavior in this repo

- Native PushKit delegate validates payload and calls:
  - `CallManager.shared.reportIncomingCall(callId:handle:peerId:)`
- Native bridge emits:
  - `onVoipPushTokenUpdated` (token lifecycle)
  - `onVoipPushInvite` (validated invite envelope)
- JS `callService` listens to `onVoipPushInvite` and joins `call:{callId}` via existing signaling flow (`joinCallRoom`), keeping call lifecycle consistent with inbox-based invite handling.

## Known integration boundary

The repository currently does not include committed iOS target files for entitlements / plist changes. If background delivery is not observed on device, apply the capability/entitlement/plist items above in Xcode for the app target.
