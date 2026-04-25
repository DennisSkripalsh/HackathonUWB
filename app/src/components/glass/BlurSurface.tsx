/**
 * BlurSurface — foundational Liquid Glass building block.
 *
 * iOS: wraps @react-native-community/blur for a true Liquid Glass effect.
 * Android: skips BlurView (its fallback paints polygon-shaped backgrounds
 * that ignore parent clipping) and uses a solid translucent background
 * instead. The visual result is virtually identical at common opacities,
 * and the rendering is rock-solid.
 */
import React, { ReactNode } from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { palette, radii } from '../../theme';

export type BlurIntensity = 'soft' | 'medium' | 'heavy';
export type BlurTone = 'light' | 'dark' | 'xlight';

const intensityToAmount: Record<BlurIntensity, number> = {
  soft: 16,
  medium: 28,
  heavy: 44,
};

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: BlurIntensity;
  /**
   * A token from `radii`, OR a raw number for custom shapes (circles, etc.).
   * Numeric value applies to both the outer wrap and the inner blur layer
   * so they stay in sync.
   */
  radius?: keyof typeof radii | number;
  bordered?: boolean;
  tone?: BlurTone;
  /**
   * Solid fallback color when blur is unsupported.
   * Defaults match the chosen tone.
   */
  fallbackColor?: string;
};

const fallbackForTone = (tone: BlurTone): string => {
  switch (tone) {
    case 'dark':
      return 'rgba(20, 24, 40, 0.78)';
    case 'xlight':
      return 'rgba(255, 255, 255, 0.92)';
    case 'light':
    default:
      return palette.glassDeep;
  }
};

const isIOS = Platform.OS === 'ios';

export function BlurSurface({
  children,
  style,
  intensity = 'medium',
  radius = 'lg',
  bordered = true,
  tone = 'light',
  fallbackColor,
}: Props) {
  const borderRadius = typeof radius === 'number' ? radius : radii[radius];
  const fallback = fallbackColor ?? fallbackForTone(tone);

  return (
    <View
      style={[
        styles.wrap,
        { borderRadius },
        bordered && {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.glassEdge,
        },
        // On Android, paint the translucent fill directly on the wrap.
        // On iOS, BlurView handles it (we leave wrap transparent).
        !isIOS && { backgroundColor: fallback },
        style,
      ]}
    >
      {isIOS && (
        <BlurView
          style={[StyleSheet.absoluteFillObject, { borderRadius }]}
          blurType={tone}
          blurAmount={intensityToAmount[intensity]}
          reducedTransparencyFallbackColor={fallback}
        />
      )}
      <View style={styles.contentLayer}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  contentLayer: {
    flex: 1,
  },
});
