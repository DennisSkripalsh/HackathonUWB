/**
 * ArchiveWebsitesScreen — list of flagged URLs.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { GlassCard } from '../../components/glass';
import { useArchive, type FlaggedWebsite } from '../../state';
import { palette, radii, spacing, typography } from '../../theme';

export function ArchiveWebsitesScreen() {
  const sites = useArchive(s => s.flaggedWebsites);
  const nav = useNavigation();

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={16} style={styles.backBtn}>
            <Text style={styles.backGlyph}>‹</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>Archive · Websites</Text>
            <Text style={styles.title}>Websites</Text>
            <Text style={styles.summary}>{sites.length} flagged URLs</Text>
          </View>
          <Text style={styles.headerGlyph}>⌘</Text>
        </View>

        <FlatList
          data={sites}
          keyExtractor={s => s.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          renderItem={({ item, index }) => <Row item={item} delay={index * 50} />}
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
    </View>
  );
}

function Row({ item, delay }: { item: FlaggedWebsite; delay: number }) {
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 360,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, delay]);

  const opacity = enter;
  const translateX = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 0],
  });

  const tierColor =
    item.tier === 'hard' ? palette.warn.hard : palette.warn.soft;

  return (
    <Animated.View style={{ opacity, transform: [{ translateX }] }}>
      <GlassCard intensity="soft" padding="lg" radius="lg">
        <View style={styles.row}>
          <View style={[styles.faviconBubble, { backgroundColor: `${tierColor}1F`, borderColor: tierColor }]}>
            <Text style={[styles.faviconGlyph, { color: tierColor }]}>!</Text>
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.domain} numberOfLines={1}>
              {item.domain}
            </Text>
            <Text style={styles.url} numberOfLines={1}>
              {item.url}
            </Text>
            <Text style={styles.reason} numberOfLines={2}>
              {item.reason}
            </Text>
            <Text style={styles.date}>{item.date}</Text>
          </View>
          <View style={[styles.tierPill, { borderColor: tierColor }]}>
            <Text style={[styles.tierLabel, { color: tierColor }]}>
              {Math.round(item.riskProb * 100)}%
            </Text>
          </View>
        </View>
      </GlassCard>
    </Animated.View>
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
  headerGlyph: {
    fontSize: 26,
    color: palette.accent[500],
    marginTop: spacing.sm,
  },
  list: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 200,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  faviconBubble: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  faviconGlyph: {
    fontSize: 22,
    fontWeight: '900',
  },
  rowBody: { flex: 1 },
  domain: {
    ...typography.bodyStrong,
    color: palette.text[0],
  },
  url: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 2,
  },
  reason: {
    ...typography.caption,
    color: palette.text[1],
    marginTop: 6,
  },
  date: {
    ...typography.micro,
    color: palette.text[3],
    marginTop: 4,
  },
  tierPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  tierLabel: {
    ...typography.micro,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
