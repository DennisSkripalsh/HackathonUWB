/**
 * demoAudio — pub/sub controller for the scripted demo's MP3.
 *
 * react-native-sound was incompatible with RN 0.85's New Architecture
 * (NativeModules.RNSound returns nothing under bridgeless), so we
 * switched to react-native-video which has Fabric/new-arch support.
 *
 * Design:
 *   - This module owns a single boolean "should-play" flag plus a
 *     subscriber list.
 *   - The actual playback happens in HiddenDemoAudioPlayer.tsx (a
 *     react-native-video component with width/height 0 mounted at the
 *     App root). It subscribes here and toggles its `paused` prop.
 *   - The call store calls startDemoAudio() / stopDemoAudio() exactly
 *     like before — no surface change.
 */
type Listener = (playing: boolean) => void;

const subscribers = new Set<Listener>();
let playing = false;

function broadcast(): void {
  subscribers.forEach(fn => {
    try {
      fn(playing);
    } catch (e) {
      console.warn('[demoAudio] listener threw:', e);
    }
  });
}

export function startDemoAudio(): void {
  console.log('[demoAudio] startDemoAudio() called — flipping flag on');
  playing = true;
  broadcast();
}

export function stopDemoAudio(): void {
  if (!playing) return;
  console.log('[demoAudio] stopDemoAudio() called — flipping flag off');
  playing = false;
  broadcast();
}

export function isDemoAudioPlaying(): boolean {
  return playing;
}

export function subscribeToDemoAudio(listener: Listener): () => void {
  subscribers.add(listener);
  // Immediately fire with current state so a late subscriber syncs.
  listener(playing);
  return () => {
    subscribers.delete(listener);
  };
}

export type AudioDiagResult = {
  ok: boolean;
  message: string;
};

/**
 * Diagnostic — toggles the play flag on for ~4s. The hidden player
 * picks it up and starts playback; if it doesn't, you'll see errors
 * from react-native-video's onError logged in adb logcat. The
 * Settings button shows this Alert.
 */
export async function diagnoseDemoAudio(): Promise<AudioDiagResult> {
  const subCount = subscribers.size;
  if (subCount === 0) {
    return {
      ok: false,
      message:
        'No HiddenDemoAudioPlayer is mounted (subscribers=0).\n\n' +
        'The hidden audio player should be mounted at the App root. ' +
        'Make sure App.tsx imports and renders <HiddenDemoAudioPlayer />.',
    };
  }
  startDemoAudio();
  setTimeout(() => stopDemoAudio(), 4000);
  return {
    ok: true,
    message:
      `Play flag flipped ON, ${subCount} subscriber(s) notified. ` +
      `Will auto-stop in 4s.\n\n` +
      `If you hear nothing: check media volume (volume rocker → MEDIA, ` +
      `not ringer). On emulator: Extended Controls → System UI → media ` +
      `volume slider. Watch adb logcat for [demoAudio] and ` +
      `[HiddenDemoAudioPlayer] entries.`,
  };
}
