/**
 * Typography scale. SF-aligned by default — Android uses system fallback.
 */
import { Platform, TextStyle } from 'react-native';

const fontFamily = Platform.select({
  ios: 'SF Pro Text',
  android: 'sans-serif',
  default: 'System',
});

export const typography = {
  display: {
    fontFamily,
    fontSize: 36,
    lineHeight: 44,
    fontWeight: '700',
    letterSpacing: -0.5,
  } satisfies TextStyle,
  title: {
    fontFamily,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.3,
  } satisfies TextStyle,
  heading: {
    fontFamily,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
  } satisfies TextStyle,
  body: {
    fontFamily,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '400',
  } satisfies TextStyle,
  bodyStrong: {
    fontFamily,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  } satisfies TextStyle,
  caption: {
    fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  } satisfies TextStyle,
  micro: {
    fontFamily,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.4,
  } satisfies TextStyle,
} as const;

export type Typography = typeof typography;
