/**
 * ArchiveGalleryScreen — Apple Photos-style 3-column grid for media.
 *
 * Used by both ArchiveVideosScreen and ArchiveImagesScreen — they share
 * everything except which collection of FlaggedMedia they pull and the
 * accent glyph they show.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { palette, radii, spacing, typography } from '../../theme';
import type { FlaggedMedia } from '../../state';

type Props = {
  title: string;
  subtitle: string;
  glyph: string;
  items: FlaggedMedia[];
  /** Show a small "▶" duration overlay if true (for videos). */
  isVideo?: boolean;
  onItemPress?: (item: FlaggedMedia) => void;
};

const COLUMNS = 3;
const GUTTER = 4;
const HORIZONTAL_PADDING = spacing.lg;

export function ArchiveGalleryScreen({
  title,
  subtitle,
  glyph,
  items,
  isVideo,
  onItemPress,
}: Props) {
  const nav = useNavigation();
  const { width } = useWindowDimensions();
  const cellSize =
    (width - HORIZONTAL_PADDING * 2 - GUTTER * (COLUMNS - 1)) / COLUMNS;

  // Group by date bucket (Today / Yesterday / Earlier).
  const sections = useMemo(() => bucketByDate(items), [items]);

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={16} style={styles.backBtn}>
            <Text style={styles.backGlyph}>‹</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>Archive · {title}</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.summary}>{subtitle}</Text>
          </View>
          <Text style={styles.headerGlyph}>{glyph}</Text>
        </View>

        <FlatList
          data={sections}
          keyExtractor={s => s.label}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item: section }) => (
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionLabel}>{section.label}</Text>
              <View style={styles.sectionGrid}>
                {section.items.map((media, idx) => (
                  <Cell
                    key={media.id}
                    media={media}
                    size={cellSize}
                    isLastInRow={(idx + 1) % COLUMNS === 0}
                    isVideo={isVideo}
                    delay={idx * 35}
                    onPress={() => onItemPress?.(media)}
                  />
                ))}
              </View>
            </View>
          )}
        />
      </SafeAreaView>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────

function Cell({
  media,
  size,
  isLastInRow,
  isVideo,
  delay,
  onPress,
}: {
  media: FlaggedMedia;
  size: number;
  isLastInRow: boolean;
  isVideo?: boolean;
  delay: number;
  onPress: () => void;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 320,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, delay]);

  const opacity = enter;
  const scale = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  const tierColor =
    media.tier === 'hard' ? palette.warn.hard : palette.warn.soft;

  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        marginRight: isLastInRow ? 0 : GUTTER,
        marginBottom: GUTTER,
        opacity,
        transform: [{ scale: Animated.multiply(scale, press) }],
      }}
    >
      <Pressable
        onPress={onPress}
        onPressIn={() =>
          Animated.spring(press, {
            toValue: 0.94,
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
        style={[styles.cell, { backgroundColor: media.swatch }]}
      >
        {/* Subtle gradient feel via stacked translucent layers */}
        <View style={[StyleSheet.absoluteFillObject, styles.cellTopHighlight]} />
        <View style={[StyleSheet.absoluteFillObject, styles.cellBottomShade]} />

        {/* Tier dot — Photos-style top-right */}
        <View
          style={[
            styles.tierDot,
            {
              backgroundColor: tierColor,
              shadowColor: tierColor,
            },
          ]}
        />

        {/* Bottom strip with title + (video) duration */}
        <View style={styles.cellBottomStrip}>
          <Text style={styles.cellLabel} numberOfLines={1}>
            {media.title}
          </Text>
          {isVideo ? (
            <Text style={styles.cellDuration}>
              ▶  {Math.floor((media.durationSec ?? 12) / 60)}:
              {String((media.durationSec ?? 12) % 60).padStart(2, '0')}
            </Text>
          ) : (
            <Text style={styles.cellDuration}>
              {Math.round(media.aiProb * 100)}% AI
            </Text>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

// ─────────────────────────────────────────────────────────────────────────

type Section = { label: string; items: FlaggedMedia[] };

function bucketByDate(items: FlaggedMedia[]): Section[] {
  const sorted = [...items].sort((a, b) => b.capturedAtMs - a.capturedAtMs);
  const dayMs = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const out: Section[] = [];
  const buckets = {
    today: [] as FlaggedMedia[],
    yesterday: [] as FlaggedMedia[],
    earlier: [] as FlaggedMedia[],
  };
  for (const item of sorted) {
    const age = now - item.capturedAtMs;
    if (age < dayMs) buckets.today.push(item);
    else if (age < dayMs * 2) buckets.yesterday.push(item);
    else buckets.earlier.push(item);
  }
  if (buckets.today.length) out.push({ label: 'Today', items: buckets.today });
  if (buckets.yesterday.length)
    out.push({ label: 'Yesterday', items: buckets.yesterday });
  if (buckets.earlier.length) out.push({ label: 'Earlier', items: buckets.earlier });
  return out;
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
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingBottom: 200,
  },
  sectionWrap: {
    marginBottom: spacing.lg,
  },
  sectionLabel: {
    ...typography.caption,
    color: palette.text[1],
    fontWeight: '700',
    marginBottom: spacing.sm,
    paddingLeft: spacing.xs,
  },
  sectionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    flex: 1,
    borderRadius: radii.sm,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  cellTopHighlight: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    height: '40%',
    bottom: undefined,
    top: 0,
  },
  cellBottomShade: {
    backgroundColor: 'rgba(0,0,0,0.18)',
    top: undefined,
    bottom: 0,
    height: '50%',
  },
  cellBottomStrip: {
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  cellLabel: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  cellDuration: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 9,
    fontWeight: '600',
    marginTop: 1,
  },
  tierDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 4,
  },
});
