/**
 * ArchiveCallsScreen — flat list of flagged calls.
 * (Used to live in ArchivesScreen before the hub refactor.)
 */
import React from 'react';
import {
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { GlassCard } from '../../components/glass';
import { palette, radii, spacing, typography } from '../../theme';
import { useArchive, type FlaggedCall } from '../../state';
import type { RootStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const formatDuration = (sec: number) => {
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

export function ArchiveCallsScreen() {
  const calls = useArchive(s => s.flaggedCalls);
  const nav = useNavigation<Nav>();

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Header title="Calls" subtitle={`${calls.length} flagged`} onBack={() => nav.goBack()} />

        {calls.length === 0 ? (
          <View style={styles.emptyWrap}>
            <GlassCard intensity="soft" padding="xl" radius="lg">
              <Text style={styles.emptyTitle}>You're protected</Text>
              <Text style={styles.emptyBody}>
                No flagged calls yet. Hestia is screening every incoming call.
              </Text>
            </GlassCard>
          </View>
        ) : (
          <FlatList
            data={calls}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.list}
            ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => nav.navigate('ArchiveDetail', { id: item.id })}
                style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
              >
                <ArchiveRow item={item} />
              </Pressable>
            )}
          />
        )}
      </SafeAreaView>
    </View>
  );
}

function Header({
  title,
  subtitle,
  onBack,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
}) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack} hitSlop={16} style={styles.backBtn}>
        <Text style={styles.backGlyph}>‹</Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={styles.eyebrow}>Archive · {title}</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.summary}>{subtitle}</Text>
      </View>
    </View>
  );
}

function ArchiveRow({ item }: { item: FlaggedCall }) {
  const tierColor =
    item.tier === 'hard' ? palette.warn.hard : palette.warn.soft;

  return (
    <GlassCard intensity="soft" padding="lg" radius="lg">
      <View style={styles.row}>
        <View style={[styles.avatar, { borderColor: tierColor }]}>
          <Text style={styles.avatarGlyph}>?</Text>
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.caller}>{item.caller.displayName}</Text>
          <Text style={styles.meta}>
            {item.caller.number} · {formatDuration(item.durationSec)}
          </Text>
          <Text style={styles.date}>{item.date}</Text>
        </View>
        <View style={[styles.tierPill, { borderColor: tierColor }]}>
          <Text style={[styles.tierLabel, { color: tierColor }]}>
            {item.tier === 'hard' ? 'Scam' : 'Caution'}
          </Text>
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
  },
  backGlyph: {
    fontSize: 32,
    color: palette.text[0],
    lineHeight: 32,
    marginTop: -4,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.xxs,
  },
  title: {
    ...typography.title,
    color: palette.text[0],
  },
  summary: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.xs,
  },
  list: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 200,
  },
  emptyWrap: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
  },
  emptyTitle: {
    ...typography.heading,
    color: palette.text[0],
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  emptyBody: {
    ...typography.body,
    color: palette.text[1],
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: palette.surface[2],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  avatarGlyph: {
    ...typography.bodyStrong,
    color: palette.text[1],
    fontSize: 18,
  },
  rowBody: { flex: 1 },
  caller: {
    ...typography.bodyStrong,
    color: palette.text[0],
  },
  meta: {
    ...typography.caption,
    color: palette.text[1],
  },
  date: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 2,
  },
  tierPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  tierLabel: {
    ...typography.micro,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
});
