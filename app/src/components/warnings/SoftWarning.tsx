/**
 * Tier 1 — slide-down glass banner.
 * Shows when a call's score crosses the SOFT threshold.
 *
 * Now uses the corrected BlurSurface (Android-safe), so we don't need the
 * extra solidLayer hack. Background is opaque enough that text is always
 * crisply readable over busy underlying content.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { elevation, palette, radii, spacing, typography } from '../../theme';
import { BlurSurface } from '../glass';
import { haptics } from '../../lib';

type Props = {
  visible: boolean;
  onDismiss?: () => void;
};

export function SoftWarning({ visible, onDismiss }: Props) {
  const slide = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      haptics.pulse();
      Animated.parallel([
        Animated.timing(slide, {
          toValue: 0,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      slide.setValue(-120);
      opacity.setValue(0);
    }
  }, [visible, slide, opacity]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.wrap,
        { transform: [{ translateY: slide }], opacity },
      ]}
      pointerEvents="box-none"
    >
      <BlurSurface
        intensity="heavy"
        radius="lg"
        tone="light"
        fallbackColor="rgba(255, 255, 255, 0.97)"
        style={[styles.surface, elevation.md]}
      >
        <View style={styles.row}>
          <View style={styles.bullet} />
          <View style={styles.body}>
            <Text style={styles.title}>Possible AI voice detected</Text>
            <Text style={styles.subtitle}>
              This call shows signs of synthetic speech. Don't share money,
              codes, or personal details.
            </Text>
          </View>
          <Pressable hitSlop={12} onPress={onDismiss}>
            <Text style={styles.dismiss}>Dismiss</Text>
          </Pressable>
        </View>
      </BlurSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: spacing.lg,
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 50,
  },
  surface: {
    borderColor: palette.warn.soft,
    borderWidth: 1.5,
    borderRadius: radii.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.lg,
  },
  bullet: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 6,
    backgroundColor: palette.warn.soft,
  },
  body: {
    flex: 1,
  },
  title: {
    ...typography.bodyStrong,
    color: palette.text[0],
    marginBottom: 2,
  },
  subtitle: {
    ...typography.caption,
    color: palette.text[1],
  },
  dismiss: {
    ...typography.caption,
    color: palette.warn.soft,
    fontWeight: '700',
  },
});
