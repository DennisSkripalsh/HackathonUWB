/**
 * ArchiveDetailScreen — drill-down for a single flagged call (light theme).
 */
import React from 'react';
import {
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { GlassCard } from '../../components/glass';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { useArchive } from '../../state';
import {
  palette,
  radii,
  spacing,
  typography,
} from '../../theme';
import type { RootStackParamList } from '../../navigation/types';
import type { ScoreSample } from '../../state';

type DetailRoute = RouteProp<RootStackParamList, 'ArchiveDetail'>;

export function ArchiveDetailScreen() {
  const navigation = useNavigation();
  const route = useRoute<DetailRoute>();
  const call = useArchive(s => s.getById(route.params.id));

  if (!call) {
    return (
      <View style={styles.bg}>
        <SafeAreaView style={styles.safe}>
          <Text style={styles.missing}>Call not found.</Text>
        </SafeAreaView>
      </View>
    );
  }

  const tierColor = call.tier === 'hard' ? palette.warn.hard : palette.warn.soft;
  const tierLabel = call.tier === 'hard' ? 'Possible scam' : 'Caution';
  const mm = String(Math.floor(call.durationSec / 60)).padStart(2, '0');
  const ss = String(call.durationSec % 60).padStart(2, '0');
  const aiRiskPct = Math.round((call.aiTextMaxProb ?? 0) * 100);
  const fraudRiskPct = Math.round((call.fraudMaxProb ?? 0) * 100);
  const mergedRuleHits = Array.from(
    new Set((call.textRiskEvents ?? []).flatMap((event) => event.ruleHits)),
  );

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={16}
            style={styles.backBtn}
          >
            <Icon name="chevron-left" size={28} color={palette.text[0]} />
          </Pressable>
          <Text style={styles.headerTitle}>Flagged call</Text>
          <View style={{ width: 32 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <GlassCard intensity="medium" padding="xl" radius="lg">
            <View style={styles.heroRow}>
              <Avatar
                name={call.caller.displayName}
                size={64}
                borderColor={tierColor}
              />
              <View style={styles.heroText}>
                <Text style={styles.callerName}>{call.caller.displayName}</Text>
                <Text style={styles.callerNumber}>{call.caller.number}</Text>
                <Text style={styles.meta}>
                  {call.date} \u00B7 {mm}:{ss}
                </Text>
              </View>
            </View>

            <View style={styles.tierStrip}>
              <View style={[styles.tierPill, { borderColor: tierColor }]}>
                <Text style={[styles.tierLabel, { color: tierColor }]}>
                  {tierLabel}
                </Text>
              </View>
              <Text style={styles.peakLabel}>
                Peak score{' '}
                <Text style={[styles.peakValue, { color: tierColor }]}>
                  {call.peakScore}
                </Text>
              </Text>
            </View>
          </GlassCard>

          <Text style={styles.sectionLabel}>Score over time</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <ScoreSparkline samples={call.timeline} tierColor={tierColor} />
          </GlassCard>

          <Text style={styles.sectionLabel}>Transcript snippets</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            {call.transcript.length > 0 ? (
              call.transcript.map((line, i) => (
                <View key={i} style={styles.transcriptRow}>
                  <Text style={styles.transcriptIndex}>{i + 1}</Text>
                  <Text style={styles.transcriptText}>{line}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.emptyTimeline}>No transcript evidence captured.</Text>
            )}
          </GlassCard>

          <Text style={styles.sectionLabel}>Text risk evidence</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <View style={styles.riskRow}>
              <RiskStat label="AI Risk" value={`${aiRiskPct}%`} color={aiRiskPct > 50 ? tierColor : palette.text[1]} />
              <View style={styles.riskDivider} />
              <RiskStat label="Fraud Risk" value={`${fraudRiskPct}%`} color={fraudRiskPct > 50 ? tierColor : palette.text[1]} />
              <View style={styles.riskDivider} />
              <RiskStat label="Points" value={String(call.finalTextPoints ?? 0)} color={palette.text[0]} />
            </View>
            {mergedRuleHits.length > 0 && (
              <View style={styles.chipWrap}>
                {mergedRuleHits.map(chip => (
                  <View key={chip} style={styles.ruleChip}>
                    <Text style={styles.ruleChipText}>{chip}</Text>
                  </View>
                ))}
              </View>
            )}
            {(call.textRiskEvents ?? []).slice(0, 6).map((event, i) => (
              <View key={`${event.timestampMs}-${i}`} style={styles.flagRow}>
                <View style={[styles.flagDot, { backgroundColor: tierColor }]} />
                <Text style={styles.flagName}>
                  t+{Math.max(0, Math.floor(event.timestampMs / 1000))}s \u00B7 ai{' '}
                  {Math.round(event.aiTextProb * 100)}% \u00B7 fraud{' '}
                  {Math.round(event.fraudProb * 100)}%
                </Text>
                <Text style={[styles.flagWeight, { color: tierColor }]}>
                  +{event.awardedPoints}
                </Text>
              </View>
            ))}
          </GlassCard>

          <View style={{ height: spacing.xxxl }} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function RiskStat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.riskStatCol}>
      <Text style={styles.riskStatLabel}>{label}</Text>
      <Text style={[styles.riskStatValue, { color }]}>{value}</Text>
    </View>
  );
}

function ScoreSparkline({
  samples,
  tierColor,
}: {
  samples: ScoreSample[];
  tierColor: string;
}) {
  if (samples.length === 0) {
    return <Text style={styles.emptyTimeline}>No score data captured.</Text>;
  }
  const maxScore = Math.max(100, ...samples.map(s => s.score));
  const maxT = Math.max(1, ...samples.map(s => s.t));

  return (
    <View style={styles.spark}>
      {samples.map((s, i) => {
        const heightPct = (s.score / maxScore) * 100;
        const xPct = (s.t / maxT) * 100;
        return (
          <View
            key={i}
            style={[
              styles.sparkPoint,
              {
                left: `${xPct}%`,
                bottom: `${heightPct}%`,
                backgroundColor: tierColor,
              },
            ]}
          />
        );
      })}
      <View style={[styles.threshold, { bottom: '40%' }]} />
      <View
        style={[
          styles.threshold,
          { bottom: '75%', borderColor: palette.warn.hard },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.heading,
    color: palette.text[0],
  },
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  heroText: { flex: 1 },
  callerName: {
    ...typography.heading,
    color: palette.text[0],
  },
  callerNumber: {
    ...typography.caption,
    color: palette.text[1],
    marginTop: 2,
  },
  meta: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 4,
  },
  tierStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: palette.hairline,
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
  peakLabel: {
    ...typography.caption,
    color: palette.text[2],
  },
  peakValue: {
    ...typography.bodyStrong,
    fontSize: 18,
  },
  sectionLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginTop: spacing.sm,
    marginBottom: -spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  spark: {
    height: 100,
    position: 'relative',
    backgroundColor: palette.surface[2],
    borderRadius: radii.sm,
  },
  sparkPoint: {
    position: 'absolute',
    width: 8,
    height: 8,
    marginLeft: -4,
    marginBottom: -4,
    borderRadius: 4,
  },
  threshold: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 0,
    borderTopWidth: 1,
    borderColor: palette.warn.soft,
    borderStyle: 'dashed',
  },
  emptyTimeline: {
    ...typography.caption,
    color: palette.text[2],
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  transcriptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: palette.hairline,
  },
  transcriptIndex: {
    ...typography.micro,
    color: palette.text[3],
    width: 16,
    marginTop: 2,
  },
  transcriptText: {
    ...typography.body,
    color: palette.text[1],
    flex: 1,
  },
  riskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingBottom: spacing.md,
    marginBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: palette.hairline,
  },
  riskDivider: {
    width: 1,
    height: 32,
    backgroundColor: palette.hairline,
  },
  riskStatCol: {
    alignItems: 'center',
    flex: 1,
  },
  riskStatLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.xxs,
  },
  riskStatValue: {
    ...typography.heading,
    fontVariant: ['tabular-nums'],
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  ruleChip: {
    borderWidth: 1,
    borderColor: palette.hairline,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: palette.surface[2],
  },
  ruleChipText: {
    ...typography.micro,
    color: palette.text[1],
  },
  flagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  flagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  flagName: {
    ...typography.body,
    color: palette.text[1],
    flex: 1,
  },
  flagWeight: {
    ...typography.bodyStrong,
    fontVariant: ['tabular-nums'],
  },
  missing: {
    ...typography.body,
    color: palette.text[1],
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
});
