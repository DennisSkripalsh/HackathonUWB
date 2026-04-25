/**
 * Tier 2 — full-viewport scrim modal with scale-in pop.
 * Sticky once shown — user must explicitly dismiss or end the call.
 *
 * The whole underlying screen is blurred behind a darkened scrim so the
 * modal is unmistakably the focal point — no text from the call surface
 * bleeds through and competes for attention.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { elevation, palette, radii, spacing, typography } from '../../theme';
import { GlassCard } from '../glass';
import { haptics } from '../../lib';

type Props = {
  visible: boolean;
  onAcknowledge?: () => void;
  onEndCall?: () => void;
};

export function HardWarning({ visible, onAcknowledge, onEndCall }: Props) {
  const scale = useRef(new Animated.Value(0.85)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      haptics.alert();
      Animated.parallel([
        Animated.spring(scale, {
          toValue: 1,
          friction: 6,
          tension: 110,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      scale.setValue(0.85);
      opacity.setValue(0);
    }
  }, [visible, scale, opacity]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
    >
      {/* Strong blur backdrop so the underlying call surface
          becomes ambient — no text from below reads through. */}
      <BlurView
        style={StyleSheet.absoluteFillObject}
        blurType="dark"
        blurAmount={32}
        reducedTransparencyFallbackColor="rgba(10, 14, 28, 0.86)"
      />
      <View style={styles.scrim}>
        <Animated.View
          style={{
            opacity,
            transform: [{ scale }],
            alignSelf: 'stretch',
            alignItems: 'center',
          }}
        >
          <GlassCard
            intensity="heavy"
            padding="xxl"
            radius="lg"
            style={styles.card}
          >
            <View style={styles.iconWrap}>
              <View style={styles.exclamation}>
                <View style={styles.exclamationBar} />
                <View style={styles.exclamationDot} />
              </View>
            </View>
            <Text style={styles.title}>Suspected scam call</Text>
            <Text style={styles.body}>
              Hestia has flagged this call as likely AI-generated. Do not share
              money, credentials, codes, or personal details. We strongly
              recommend ending the call now.
            </Text>

            <View style={styles.actions}>
              <Pressable
                onPress={onEndCall}
                style={({ pressed }) => [
                  styles.primary,
                  pressed && styles.primaryPressed,
                  elevation.sm,
                ]}
              >
                <Text style={styles.primaryLabel}>End call</Text>
              </Pressable>
              <Pressable onPress={onAcknowledge} style={styles.secondary}>
                <Text style={styles.secondaryLabel}>I understand, keep listening</Text>
              </Pressable>
            </View>
          </GlassCard>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(10, 14, 28, 0.35)',
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderColor: palette.warn.hard,
    borderWidth: 2,
    alignItems: 'center',
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: palette.warn.hard,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  exclamation: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  exclamationBar: {
    width: 4,
    height: 22,
    backgroundColor: '#FFFFFF',
    borderRadius: 2,
  },
  exclamationDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  title: {
    ...typography.title,
    color: palette.text[0],
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  body: {
    ...typography.body,
    color: palette.text[1],
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  actions: {
    alignSelf: 'stretch',
    gap: spacing.md,
  },
  primary: {
    backgroundColor: palette.warn.hard,
    borderRadius: radii.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  primaryPressed: {
    backgroundColor: '#A8392F',
  },
  primaryLabel: {
    ...typography.bodyStrong,
    color: '#FFFFFF',
    fontSize: 17,
  },
  secondary: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  secondaryLabel: {
    ...typography.caption,
    color: palette.text[2],
  },
});
