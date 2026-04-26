/**
 * HomeScreen — protection status + recent flagged preview + a visible
 * Call button that opens the call sheet (handle-based routing for the
 * 4 teammates). Demo controls still live in the Settings tab.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { GlassCard } from '../../components/glass';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { useArchive, useSession } from '../../state';
import { elevation, palette, radii, spacing, typography } from '../../theme';
import type { RootStackParamList } from '../../navigation/types';
import type { FlaggedCall } from '../../state';
import { PlaceCallSheet } from './PlaceCallSheet';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function HomeScreen() {
  const handle = useSession(s => s.handle);
  const calls = useArchive(s => s.flaggedCalls);
  const flaggedCount = calls.length;
  const navigation = useNavigation<Nav>();
  const [callSheetOpen, setCallSheetOpen] = useState(false);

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

  const recentCalls = calls.slice(0, 3);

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

          <GlassCard intensity="medium" padding="xl" radius="lg">
            <View style={styles.heroContent}>
              <View style={styles.dotContainer}>
                <Animated.View
                  style={[
                    styles.statusHalo,
                    { opacity: haloOpacity },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.statusDot,
                    { transform: [{ scale: dotScale }] },
                  ]}
                />
              </View>
              <Text style={styles.statusTitle}>Hestia is protecting you</Text>
              <Text style={styles.statusBody}>
                Every incoming call is screened in real time for AI voice and
                scam patterns.
              </Text>

              <View style={styles.statusListening}>
                <View style={styles.listeningDot} />
                <Text style={styles.statusListeningText}>
                  Listening on @{handle ?? '—'}
                </Text>
              </View>

              <View style={styles.statusStats}>
                <Stat label="Flagged" value={flaggedCount} />
                <View style={styles.statDivider} />
                <Stat
                  label="Status"
                  value="Active"
                  valueColor={palette.accent[500]}
                />
              </View>
            </View>
          </GlassCard>

          {/* Visible call button — handle-based routing through Supabase
              signaling. Tapping opens PlaceCallSheet which resolves the
              receiver to a teammate handle (alef / dennis / mason / kenji)
              and routes via callActions.place(). */}
          <Pressable
            onPress={() => setCallSheetOpen(true)}
            style={({ pressed }) => [
              styles.callBtn,
              elevation.md,
              pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
            ]}
          >
            <View style={styles.callBtnIcon}>
              <Icon name="phone" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.callBtnLabel}>Place a call</Text>
              <Text style={styles.callBtnHint}>
                Call a teammate by @handle
              </Text>
            </View>
            <Text style={styles.callBtnChevron}>›</Text>
          </Pressable>

          <Text style={styles.sectionLabel}>Recent flagged</Text>
          {recentCalls.length === 0 ? (
            <GlassCard intensity="soft" padding="lg" radius="lg">
              <Text style={styles.emptyText}>
                No flagged calls yet. You're protected.
              </Text>
            </GlassCard>
          ) : (
            <View style={styles.recentList}>
              {recentCalls.map(call => (
                <Pressable
                  key={call.id}
                  onPress={() =>
                    navigation.navigate('ArchiveDetail', { id: call.id })
                  }
                  style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
                >
                  <RecentRow item={call} />
                </Pressable>
              ))}
            </View>
          )}

          <Text style={styles.demoHint}>
            Tap the Scan button to check content. Demo controls live in
            Settings.
          </Text>
        </ScrollView>
      </SafeAreaView>

      <PlaceCallSheet
        visible={callSheetOpen}
        onClose={() => setCallSheetOpen(false)}
      />
    </View>
  );
}

function RecentRow({ item }: { item: FlaggedCall }) {
  const tierColor =
    item.tier === 'hard' ? palette.warn.hard : palette.warn.soft;
  return (
    <GlassCard intensity="soft" padding="md" radius="md">
      <View style={recentStyles.row}>
        <Avatar
          name={item.caller.displayName}
          size={36}
          borderColor={tierColor}
        />
        <View style={recentStyles.body}>
          <Text style={recentStyles.caller} numberOfLines={1}>
            {item.caller.displayName}
          </Text>
          <Text style={recentStyles.meta} numberOfLines={1}>
            {item.date}
          </Text>
        </View>
        <View style={[recentStyles.pill, { borderColor: tierColor }]}>
          <Text style={[recentStyles.pillLabel, { color: tierColor }]}>
            {item.tier === 'hard' ? 'Scam' : 'Caution'}
          </Text>
        </View>
      </View>
    </GlassCard>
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
    paddingBottom: 200,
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
  heroContent: {
    alignItems: 'center',
  },
  dotContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 72,
    height: 72,
    marginBottom: spacing.sm,
  },
  statusHalo: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: palette.accent[50],
  },
  statusDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: palette.accent[500],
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
  statusListening: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: palette.accent[50],
    borderRadius: radii.pill,
  },
  listeningDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.accent[500],
  },
  statusListeningText: {
    ...typography.micro,
    color: palette.accent[500],
    fontWeight: '600',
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
    marginTop: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  emptyText: {
    ...typography.body,
    color: palette.text[2],
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
  recentList: {
    gap: spacing.sm,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: palette.accent[500],
  },
  callBtnIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callBtnLabel: {
    ...typography.bodyStrong,
    color: '#FFFFFF',
  },
  callBtnHint: {
    ...typography.micro,
    color: 'rgba(255, 255, 255, 0.78)',
    marginTop: 2,
  },
  callBtnChevron: {
    fontSize: 22,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  demoHint: {
    ...typography.micro,
    color: palette.text[3],
    textAlign: 'center',
    marginTop: spacing.lg,
  },
});

const statStyles = StyleSheet.create({
  col: { alignItems: 'center' },
  label: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
  },
  value: {
    ...typography.title,
    color: palette.text[0],
    fontVariant: ['tabular-nums'],
  },
});

const recentStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  body: { flex: 1 },
  caller: {
    ...typography.bodyStrong,
    color: palette.text[0],
  },
  meta: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 2,
  },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  pillLabel: {
    ...typography.micro,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
});
