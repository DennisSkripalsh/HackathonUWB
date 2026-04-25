/**
 * HomeScreen — protection status + real-call dialer.
 *
 * Demo controls now live in the Settings tab so the Home surface stays
 * focused and easy to demo without scrolling.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassButton, GlassCard } from '../../components/glass';
import { callActions, useArchive, useSession } from '../../state';
import { palette, radii, spacing, typography } from '../../theme';

export function HomeScreen() {
  const handle = useSession(s => s.handle);
  const flaggedCount = useArchive(s => s.flaggedCalls.length);

  // Real call form
  const defaultRemote =
    handle === 'device-a' ? 'device-b' : handle === 'device-b' ? 'device-a' : 'device-b';
  const [remotePeerId, setRemotePeerId] = useState(defaultRemote);
  const [displayName, setDisplayName] = useState('Demo callee');
  const [placing, setPlacing] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  const onPlaceRealCall = async () => {
    setCallError(null);
    setPlacing(true);
    try {
      await callActions.place(displayName.trim() || 'Callee', remotePeerId.trim());
    } catch (e: any) {
      setCallError(e?.userMessage ?? e?.message ?? 'Could not place call.');
    } finally {
      setPlacing(false);
    }
  };

  // Breathing pulse on the status dot.
  const breath = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breath]);

  const dotScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.18],
  });
  const haloOpacity = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [0.18, 0.36],
  });

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.greetingRow}>
            <View>
              <Text style={styles.eyebrow}>Welcome back</Text>
              <Text style={styles.handle}>@{handle}</Text>
            </View>
          </View>

          <GlassCard intensity="medium" padding="xl" radius="lg" style={styles.hero}>
            <Animated.View
              style={[
                styles.statusDotWrap,
                { backgroundColor: palette.accent[50], opacity: haloOpacity },
              ]}
            />
            <Animated.View
              style={[
                styles.statusDot,
                { transform: [{ scale: dotScale }] },
              ]}
            />
            <Text style={styles.statusTitle}>Hestia is protecting you</Text>
            <Text style={styles.statusBody}>
              Every incoming call is screened in real time for AI voice and
              scam patterns.
            </Text>
            <View style={styles.statusStats}>
              <Stat label="Flagged" value={flaggedCount} />
              <View style={styles.statDivider} />
              <Stat label="Status" value="Active" valueColor={palette.accent[500]} />
            </View>
          </GlassCard>

          <Text style={styles.sectionLabel}>Place a call</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <Text style={styles.devCaption}>
              Calls a peer through Supabase signaling + native CallKit/WebRTC.
              Both devices must be signed in with their handle as the peer id.
            </Text>
            <Text style={styles.fieldLabel}>Receiver peer id</Text>
            <TextInput
              value={remotePeerId}
              onChangeText={setRemotePeerId}
              placeholder="device-b"
              placeholderTextColor={palette.text[3]}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!placing}
            />
            <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>
              Display name (CallKit handle)
            </Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Demo callee"
              placeholderTextColor={palette.text[3]}
              style={styles.input}
              editable={!placing}
            />
            <View style={{ marginTop: spacing.lg }}>
              <GlassButton
                label={placing ? 'Placing call…' : '☎  Place call'}
                variant="primary"
                size="lg"
                onPress={onPlaceRealCall}
                disabled={placing || remotePeerId.trim().length === 0}
              />
            </View>
            {callError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{callError}</Text>
              </View>
            ) : null}
          </GlassCard>

          <Text style={styles.demoHint}>
            Demo controls live in the Settings tab.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function Stat({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: number | string;
  valueColor?: string;
}) {
  return (
    <View style={statStyles.col}>
      <Text style={statStyles.label}>{label}</Text>
      <Text style={[statStyles.value, valueColor && { color: valueColor }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: 160,
    gap: spacing.lg,
  },
  greetingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.xxs,
  },
  handle: {
    ...typography.heading,
    color: palette.text[0],
  },
  hero: {
    alignItems: 'center',
    overflow: 'visible',
  },
  statusDotWrap: {
    position: 'absolute',
    top: spacing.xl,
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  statusDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: palette.accent[500],
    marginBottom: spacing.lg,
    marginTop: spacing.sm,
  },
  statusTitle: {
    ...typography.heading,
    color: palette.text[0],
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  statusBody: {
    ...typography.body,
    color: palette.text[1],
    textAlign: 'center',
  },
  statusStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: palette.hairline,
    alignSelf: 'stretch',
    justifyContent: 'space-around',
  },
  statDivider: {
    width: 1,
    height: 32,
    backgroundColor: palette.hairline,
  },
  sectionLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginTop: spacing.sm,
    marginBottom: -spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  devCaption: {
    ...typography.caption,
    color: palette.text[2],
    marginBottom: spacing.lg,
  },
  fieldLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  input: {
    ...typography.body,
    color: palette.text[0],
    backgroundColor: palette.surface[2],
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  errorBanner: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: 'rgba(208, 74, 63, 0.10)',
    borderColor: palette.warn.hard,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  errorBannerText: {
    ...typography.caption,
    color: palette.warn.hard,
  },
  demoHint: {
    ...typography.micro,
    color: palette.text[3],
    textAlign: 'center',
    marginTop: spacing.lg,
  },
});

const statStyles = StyleSheet.create({
  col: {
    alignItems: 'center',
  },
  label: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
  },
  value: {
    ...typography.title,
    color: palette.text[0],
    fontVariant: ['tabular-nums'],
    marginTop: spacing.xxs,
  },
});
