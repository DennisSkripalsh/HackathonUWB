/**
 * AlgorithmGallery — section component showing Kenji's algorithm
 * reliability charts as tappable thumbnails. Tapping a thumbnail
 * opens a full-screen modal with the image; tapping the backdrop or
 * the X dismisses. Used inside SafetyScreen.
 *
 * Images are bundled by Metro via require(), so they ship with the
 * app and don't need network fetch. PNGs are pre-rendered chart
 * exports — we just display them as-is.
 */
import React, { useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GlassCard } from './glass';
import { palette, radii, spacing, typography } from '../theme';

type ChartEntry = {
  key: string;
  title: string;
  caption: string;
  source: ReturnType<typeof require>;
};

const VOICE_CHARTS: ChartEntry[] = [
  {
    key: 'voice_headline_numbers',
    title: 'Headline numbers',
    caption: 'Top-line accuracy + recall on the AI-voice classifier.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_headline_numbers.png'),
  },
  {
    key: 'voice_baseline_vs_v2',
    title: 'Baseline vs v2',
    caption: 'New voice classifier compared to the previous baseline.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_baseline_vs_v2.png'),
  },
  {
    key: 'voice_confusion',
    title: 'Confusion matrix',
    caption: 'Where the voice classifier hits and where it confuses real for AI.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_confusion.png'),
  },
  {
    key: 'voice_score_distribution',
    title: 'Score distribution',
    caption: 'Output score histogram \u2014 the further apart the curves, the cleaner the separation.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_score_distribution.png'),
  },
  {
    key: 'voice_latency',
    title: 'Latency',
    caption: 'Inference latency distribution \u2014 how fast a verdict comes back.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_latency.png'),
  },
  {
    key: 'voice_demo_masonscam_timeline',
    title: 'Demo timeline',
    caption: 'Voice score over time on the AIMasonScam recording \u2014 the demo case.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/voice_demo_masonscam_timeline.png'),
  },
];

const TEXT_CHARTS: ChartEntry[] = [
  {
    key: 'text_accuracy',
    title: 'Text classifier accuracy',
    caption: 'Headline accuracy of the text-side scam intent classifier.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/text_accuracy.png'),
  },
  {
    key: 'text_model_advantage',
    title: 'Model advantage',
    caption: 'Margin over a naive baseline on held-out data.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/text_model_advantage.png'),
  },
  {
    key: 'text_data_composition',
    title: 'Data composition',
    caption: 'Breakdown of the training dataset \u2014 scam vs benign mix.',
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    source: require('../assets/algorithms/text_data_composition.png'),
  },
];

export function AlgorithmGallery() {
  const [openChart, setOpenChart] = useState<ChartEntry | null>(null);

  return (
    <View>
      <Text style={styles.sectionLabel}>Voice classifier performance</Text>
      <ChartGrid charts={VOICE_CHARTS} onOpen={setOpenChart} />

      <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>
        Text classifier performance
      </Text>
      <ChartGrid charts={TEXT_CHARTS} onOpen={setOpenChart} />

      <ChartLightbox chart={openChart} onClose={() => setOpenChart(null)} />
    </View>
  );
}

function ChartGrid({
  charts,
  onOpen,
}: {
  charts: ChartEntry[];
  onOpen: (c: ChartEntry) => void;
}) {
  return (
    <View style={styles.grid}>
      {charts.map(c => (
        <ChartTile key={c.key} chart={c} onPress={() => onOpen(c)} />
      ))}
    </View>
  );
}

function ChartTile({
  chart,
  onPress,
}: {
  chart: ChartEntry;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tileWrap,
        { opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <GlassCard intensity="soft" padding="md" radius="md">
        <Image
          source={chart.source}
          style={styles.thumb}
          resizeMode="contain"
        />
        <Text style={styles.tileTitle} numberOfLines={1}>
          {chart.title}
        </Text>
        <Text style={styles.tileCaption} numberOfLines={2}>
          {chart.caption}
        </Text>
      </GlassCard>
    </Pressable>
  );
}

function ChartLightbox({
  chart,
  onClose,
}: {
  chart: ChartEntry | null;
  onClose: () => void;
}) {
  const { width, height } = Dimensions.get('window');
  return (
    <Modal
      visible={chart != null}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {chart != null ? (
        <Pressable style={styles.lightboxBackdrop} onPress={onClose}>
          {/* Inner pressable swallows touches so tapping the image doesn't dismiss. */}
          <Pressable onPress={() => {}} style={styles.lightboxContent}>
            <Image
              source={chart.source}
              style={{
                width: width - spacing.xl * 2,
                height: height - spacing.xxxl * 2,
              }}
              resizeMode="contain"
            />
            <Text style={styles.lightboxTitle}>{chart.title}</Text>
            <Text style={styles.lightboxCaption}>{chart.caption}</Text>
          </Pressable>

          <Pressable
            onPress={onClose}
            hitSlop={16}
            style={styles.lightboxClose}
          >
            <Text style={styles.lightboxCloseGlyph}>{'\u2715'}</Text>
          </Pressable>
        </Pressable>
      ) : null}
    </Modal>
  );
}

const TILE_GAP = spacing.sm;

const styles = StyleSheet.create({
  sectionLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  sectionLabelSpaced: {
    marginTop: spacing.xl,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -TILE_GAP / 2,
  },
  tileWrap: {
    width: '50%',
    paddingHorizontal: TILE_GAP / 2,
    paddingVertical: TILE_GAP / 2,
  },
  thumb: {
    width: '100%',
    height: 110,
    borderRadius: radii.sm,
    backgroundColor: palette.surface[2],
    marginBottom: spacing.sm,
  },
  tileTitle: {
    ...typography.bodyStrong,
    color: palette.text[0],
    fontSize: 14,
  },
  tileCaption: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 2,
    minHeight: 28,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 12, 24, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  lightboxContent: {
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  lightboxTitle: {
    ...typography.heading,
    color: '#FFFFFF',
    marginTop: spacing.lg,
    textAlign: 'center',
  },
  lightboxCaption: {
    ...typography.caption,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: spacing.xs,
    textAlign: 'center',
    maxWidth: 360,
  },
  lightboxClose: {
    position: 'absolute',
    top: spacing.xxl,
    right: spacing.xl,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxCloseGlyph: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
  },
});
