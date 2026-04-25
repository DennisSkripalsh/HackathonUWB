/**
 * Shadow / elevation tokens. Tuned softer for the light theme so glass
 * surfaces feel weightless rather than heavy.
 */
import { Platform, ViewStyle } from 'react-native';

const shadow = (
  iosOffset: { width: number; height: number },
  iosRadius: number,
  iosOpacity: number,
  androidElevation: number,
  shadowColor: string = '#1A2444',
): ViewStyle =>
  Platform.select<ViewStyle>({
    ios: {
      shadowColor,
      shadowOffset: iosOffset,
      shadowRadius: iosRadius,
      shadowOpacity: iosOpacity,
    },
    android: {
      elevation: androidElevation,
    },
    default: {},
  })!;

export const elevation = {
  none: shadow({ width: 0, height: 0 }, 0, 0, 0),
  sm: shadow({ width: 0, height: 4 }, 12, 0.08, 2),
  md: shadow({ width: 0, height: 8 }, 22, 0.12, 6),
  lg: shadow({ width: 0, height: 16 }, 36, 0.16, 14),
} as const;

export type Elevation = typeof elevation;
