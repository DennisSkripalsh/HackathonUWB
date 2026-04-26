/**
 * HiddenDemoAudioPlayer — invisible audio player for the scripted demo.
 *
 * Mounted once at the App root. Subscribes to the demoAudio service's
 * play flag and toggles a react-native-video <Video> component (with
 * 0×0 size so nothing renders). react-native-video supports new arch /
 * Fabric, unlike the older react-native-sound which we tried first.
 *
 * The MP3 is bundled by Metro via require() — see app/src/assets/.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Video from 'react-native-video';
import { subscribeToDemoAudio } from '../services/demoAudio';

// Bundled by Metro. Path is relative to THIS file.
// AIMasonScam = grandparent / family-emergency scam recording. Pairs
// with the script in src/state/call.ts which times caller "Mason"'s
// emotional escalation against the score progression.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SCAM_DEMO_MP3 = require('../assets/AIMasonScam.mp3');

export function HiddenDemoAudioPlayer() {
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const unsub = subscribeToDemoAudio(next => {
      console.log(`[HiddenDemoAudioPlayer] play flag → ${next}`);
      setPlaying(next);
    });
    return unsub;
  }, []);

  return (
    <Video
      source={SCAM_DEMO_MP3}
      paused={!playing}
      muted={false}
      volume={1.0}
      repeat={false}
      style={styles.hidden}
      // Audio-only hint to the native player so it doesn't allocate a
      // video surface.
      audioOutput="speaker"
      onError={e => {
        console.warn('[HiddenDemoAudioPlayer] error:', JSON.stringify(e));
      }}
      onLoad={meta => {
        console.log(
          `[HiddenDemoAudioPlayer] loaded: duration=${meta?.duration}s`,
        );
      }}
      onEnd={() => {
        console.log('[HiddenDemoAudioPlayer] playback ended');
      }}
    />
  );
}

const styles = StyleSheet.create({
  hidden: {
    width: 0,
    height: 0,
    position: 'absolute',
    opacity: 0,
  },
});
