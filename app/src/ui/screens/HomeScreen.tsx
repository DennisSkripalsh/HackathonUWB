/**
 * HomeScreen — protection status + recent flagged calls + floating Place-call FAB.
 *
 * Demo controls live in the Settings tab.
 * Real outgoing calls are placed via a bottom-sheet modal launched from
 * the FAB at the bottom-right of the screen.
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
import { useArchive, useSession } from '../../state';
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from '../../theme';
import type { RootStackParamList } from '../../navigation/types';
import type { FlaggedCall } from '../../state';
import { PlaceCallSheet } from './PlaceCallSheet';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function HomeScreen() {
  const handle = useSession(s => s.handle);
  const calls = useArchive(s => s.flaggedCalls);
  const flaggedCount = calls.length;
  const navigation = useNavigation<Nav>();

  const [sheetOpen, setSheetOpen] = useState(false);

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

  // FAB intro
  const fabScale = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(fabScale, {
      toValue: 1,
      friction: 6,
      tension: 90,
      useNativeDriver: true,
    }).start();
  }, [fabScale]);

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
          </GlassCard>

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
            Demo controls live in the Settings tab.
          </Text>
        </ScrollView>
      </SafeAreaView>

      {/* Floating "📞 New call" pill — anchored bottom-right above the tab bar */}
      <View style={styles.fabAnchor} pointerEvents="box-none">
        <Animated.View style={{ transform: [{ scale: fabScale }] }}>
          <Pressable
            onPress={() => setSheetOpen(true)}
            style={({ pressed }) => [
              styles.fab,
              elevation.lg,
              { opacity: pressed ? 0.9 : 1 },
            ]}
            android_ripple={{ color: 'rgba(255,255,255,0.18)' }}
          >
            <Text style={styles.fabGlyph}>☎</Text>
            <Text style={styles.fabLabel}>New call</Text>
          </Pressable>
        </Animated.View>
      </View>

      <PlaceCallSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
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
        <View style={[recentStyles.avatar, { borderColor: tierColor }]}>
          <Text style={recentStyles.avatarGlyph}>?</Text>
        </View>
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
    paddingBottom: 220,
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
    marginTop: spacing.sm,
    marginBottom: -spacing.sm,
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
  demoHint: {
    ...typography.micro,
    color: palette.text[3],
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  fabAnchor: {
    position: 'absolute',
    right: spacing.xl,
    bottom: 96, // clears the floating tab bar (height 64 + bottom 24 = ~88)
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: palette.accent[500],
    overflow: 'hidden',
  },
  fabGlyph: {
    color: '#FFFFFF',
    fontSize: 18,
  },
  fabLabel: {
    ...typography.bodyStrong,
    color: '#FFFFFF',
    fontSize: 16,
    letterSpacing: 0.2,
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
    marginTop: spacing.xxs,
  },
});

const recentStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.surface[2],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  avatarGlyph: {
    color: palette.text[1],
    fontWeight: '300',
    fontSize: 15,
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
