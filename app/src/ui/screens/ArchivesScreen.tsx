/**
 * ArchivesScreen — hub. 2×2 card grid of submenus (Videos / Images /
 * Websites / Calls). Each card shows a glyph, the label, the count, and
 * the most-recent item's source as a preview line.
 */
import React, { useEffect, useRef } from 'react';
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
import { useArchive } from '../../state';
import { palette, radii, spacing, typography } from '../../theme';
import type { RootStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

type HubItem = {
  key: 'ArchiveVideos' | 'ArchiveImages' | 'ArchiveWebsites' | 'ArchiveCalls';
  label: string;
  glyph: string;
  count: number;
  preview: string;
  accent: string;
};

export function ArchivesScreen() {
  const nav = useNavigation<Nav>();
  const videos = useArchive(s => s.flaggedVideos);
  const images = useArchive(s => s.flaggedImages);
  const websites = useArchive(s => s.flaggedWebsites);
  const calls = useArchive(s => s.flaggedCalls);

  const items: HubItem[] = [
    {
      key: 'ArchiveVideos',
      label: 'Videos',
      glyph: '▶',
      count: videos.length,
      preview: videos[0]?.source ?? 'No items yet',
      accent: '#5C2D8C',
    },
    {
      key: 'ArchiveImages',
      label: 'Images',
      glyph: '◳',
      count: images.length,
      preview: images[0]?.source ?? 'No items yet',
      accent: '#0E46A3',
    },
    {
      key: 'ArchiveWebsites',
      label: 'Websites',
      glyph: '⌘',
      count: websites.length,
      preview: websites[0]?.domain ?? 'No items yet',
      accent: '#2D6E5C',
    },
    {
      key: 'ArchiveCalls',
      label: 'Calls',
      glyph: '☎',
      count: calls.length,
      preview: calls[0]?.caller.displayName ?? 'No items yet',
      accent: '#8C4A2D',
    },
  ];

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Archive</Text>
          <Text style={styles.title}>Flagged content</Text>
          <Text style={styles.summary}>
            {videos.length + images.length + websites.length + calls.length}{' '}
            items across 4 categories
          </Text>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.grid}>
            {items.map((item, idx) => (
              <HubCard
                key={item.key}
                item={item}
                onPress={() => nav.navigate(item.key)}
                delay={idx * 70}
              />
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function HubCard({
  item,
  onPress,
  delay,
}: {
  item: HubItem;
  onPress: () => void;
  delay: number;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 420,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, delay]);

  const opacity = enter;
  const translateY = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 0],
  });

  return (
    <Animated.View
      style={[
        styles.cardWrap,
        { opacity, transform: [{ translateY }, { scale: press }] },
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() =>
          Animated.spring(press, {
            toValue: 0.96,
            friction: 5,
            useNativeDriver: true,
          }).start()
        }
        onPressOut={() =>
          Animated.spring(press, {
            toValue: 1,
            friction: 5,
            useNativeDriver: true,
          }).start()
        }
      >
        <GlassCard intensity="medium" padding="lg" radius="lg">
          <View
            style={[styles.glyphBubble, { backgroundColor: `${item.accent}1F` }]}
          >
            <Text style={[styles.glyph, { color: item.accent }]}>
              {item.glyph}
            </Text>
          </View>
          <Text style={styles.cardLabel}>{item.label}</Text>
          <View style={styles.countRow}>
            <Text style={styles.count}>{item.count}</Text>
            <Text style={styles.countUnit}>flagged</Text>
          </View>
          <Text style={styles.preview} numberOfLines={1}>
            {item.preview}
          </Text>
        </GlassCard>
      </Pressable>
    </Animated.View>
  );
}

const CARD_GAP = spacing.md;

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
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
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 200,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: -CARD_GAP / 2,
  },
  cardWrap: {
    width: '50%',
    paddingHorizontal: CARD_GAP / 2,
    paddingVertical: CARD_GAP / 2,
  },
  glyphBubble: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  glyph: {
    fontSize: 22,
    fontWeight: '700',
  },
  cardLabel: {
    ...typography.heading,
    color: palette.text[0],
    fontSize: 18,
    marginBottom: spacing.xs,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  count: {
    ...typography.title,
    color: palette.text[0],
    fontVariant: ['tabular-nums'],
  },
  countUnit: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
  },
  preview: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.sm,
  },
});
