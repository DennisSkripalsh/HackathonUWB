/**
 * Haptics — safe wrapper around RN's Vibration API.
 * Never crashes the app if the vibrator service is missing or
 * the permission is denied. Each helper has a named intent so
 * we can swap to expo-haptics or react-native-haptic-feedback
 * later without touching call sites.
 */
import { Platform, Vibration } from 'react-native';

const safe = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    // Vibrator service can be missing on some emulators / web.
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.debug('[haptics] suppressed:', e);
    }
  }
};

/** Light tap — for menu selections, dismissals, value changes. */
export const tap = () => safe(() => Vibration.vibrate(20));

/** Medium pulse — for soft warnings, info confirmations. */
export const pulse = () => safe(() => Vibration.vibrate(40));

/** Two-step alert — for hard warnings and high-stakes confirmations. */
export const alert = () => safe(() => Vibration.vibrate([0, 80, 80, 200]));

/** Triple tick — for incoming call ringing pulse. */
export const ring = () => safe(() => Vibration.vibrate([0, 60, 60, 60, 60, 60]));

/** Cancel any in-flight vibration pattern. */
export const cancel = () => safe(() => Vibration.cancel());

/** Whether the platform supports tactile feedback at all. */
export const supported = Platform.OS === 'ios' || Platform.OS === 'android';
