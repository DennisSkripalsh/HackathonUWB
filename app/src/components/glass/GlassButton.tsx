/**
 * GlassButton — every variant is translucent, sitting over a BlurSurface.
 *
 *   primary   — accent-tinted glass (royal blue)
 *   secondary — clear glass with neutral text
 *   danger    — warn-red-tinted glass
 *   glass     — pure transparent glass, low-priority
 */
import React from 'react';
import {
  Animated,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { elevation, palette, radii, spacing, typography } from '../../theme';
import { BlurSurface } from './BlurSurface';

type Variant = 'primary' | 'secondary' | 'glass' | 'danger';
type Size = 'md' | 'lg';

type Props = {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  variant?: Variant;
  size?: Size;
  style?: StyleProp<ViewStyle>;
  fullWidth?: boolean;
};

const variantConfig = (variant: Variant) => {
  switch (variant) {
    case 'primary':
      return {
        overlayColor: 'rgba(14, 70, 163, 0.78)',
        pressedColor: 'rgba(6, 47, 117, 0.88)',
        textColor: '#FFFFFF',
        borderColor: 'rgba(255, 255, 255, 0.32)',
      };
    case 'danger':
      return {
        overlayColor: 'rgba(208, 74, 63, 0.78)',
        pressedColor: 'rgba(176, 56, 47, 0.88)',
        textColor: '#FFFFFF',
        borderColor: 'rgba(255, 255, 255, 0.30)',
      };
    case 'secondary':
      return {
        overlayColor: 'rgba(255, 255, 255, 0.30)',
        pressedColor: 'rgba(255, 255, 255, 0.55)',
        textColor: palette.text[0],
        borderColor: palette.hairline,
      };
    case 'glass':
    default:
      return {
        overlayColor: 'rgba(255, 255, 255, 0.18)',
        pressedColor: 'rgba(255, 255, 255, 0.40)',
        textColor: palette.text[0],
        borderColor: palette.glassEdge,
      };
  }
};

export function GlassButton({
  label,
  onPress,
  disabled,
  variant = 'primary',
  size = 'md',
  style,
  fullWidth = true,
}: Props) {
  const sizeStyle = size === 'lg' ? styles.sizeLg : styles.sizeMd;
  const cfg = variantConfig(variant);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        { opacity: disabled ? 0.45 : 1 },
        fullWidth && styles.fullWidth,
        elevation.sm,
        style,
      ]}
    >
      {({ pressed }) => (
        <View style={styles.shell}>
          <BlurSurface
            intensity="soft"
            radius="md"
            bordered={false}
            style={{ borderColor: cfg.borderColor, borderWidth: 1, borderRadius: radii.md }}
          >
            <Animated.View
              style={[
                styles.overlay,
                sizeStyle,
                {
                  backgroundColor: pressed ? cfg.pressedColor : cfg.overlayColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.label,
                  size === 'lg' && styles.labelLg,
                  { color: cfg.textColor },
                ]}
              >
                {label}
              </Text>
            </Animated.View>
          </BlurSurface>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeMd: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  sizeLg: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  label: {
    ...typography.bodyStrong,
    letterSpacing: 0.2,
  },
  labelLg: {
    fontSize: 17,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
});
