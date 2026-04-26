/**
 * InCallScreen - the demo's hero surface.
 */
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCircle } from '../../components/glass';
import { Soundwave } from '../../components';
import { Icon, type IconName } from '../../components/Icon';
import { HardWarning, SoftWarning } from '../../components/warnings';
import {
  getTextRiskBand,
  textPipelineConfig,
  toRiskPercent,
} from '../../config/textPipeline';
import { callActions, useCall } from '../../state';
import { elevation, palette, radii, spacing, typography } from '../../theme';

const CIRCLE_SIZE = 280;
const MIN_CIRCLE_SIZE = 220;
const MAX_RULE_CHIPS = 4;

export function InCallScreen() {
  const { width } = useWindowDimensions();
  const caller = useCall(s => s.caller);
  const warningTier = useCall(s => s.warningTier);
  const callStartedAt = useCall(s => s.callStartedAt);
  const score = useCall(s => s.score);
  const textAiProb = useCall(s => s.textAiProb);
  const textFraudProb = useCall(s => s.textFraudProb);
  const textRuleHits = useCall(s => s.textRuleHits);
  const textRiskPoints = useCall(s => s.textRiskPoints);
  const lastTranscriptSnippet = useCall(s => s.lastTranscriptSnippet);
  const end = () => {
    void callActions.end();
  };

  const [softDismissed, setSoftDismissed] = useState(false);
  const [hardAcknowledged, setHardAcknowledged] = useState(false);
  useEffect(() => {
    setSoftDismissed(false);
    setHardAcknowledged(false);
  }, [callStartedAt]);

  const [elapsed, setElapsed] = useState('00:00');
  useEffect(() => {
    if (!callStartedAt) return;
    const tick = () => {
      const sec = Math.floor((Date.now() - callStartedAt) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      setElapsed(`${mm}:${ss}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [callStartedAt]);

  const tierGlow =
    warningTier === 'hard'
      ? palette.warn.hard
      : warningTier === 'soft'
        ? palette.warn.soft
        : palette.accent[500];

  // Per-algorithm "live signals" — what each detector is producing right
  // now. Active = the detector has produced something this call. The
  // numeric value is the headline output Kenji wants visible.
  const transcriptChars = lastTranscriptSnippet.trim().length;
  const whisperActive = transcriptChars > 0;
  const gemmaActive = textRuleHits.length > 0 || textRiskPoints > 0;
  const aiActive = textAiProb > 0.05;
  const fraudActive = textFraudProb > 0.05;

  const tierLabel =
    warningTier === 'hard'
      ? 'Possible scam indicators (high)'
      : warningTier === 'soft'
        ? 'Possible scam indicators (elevated)'
        : 'No strong scam indicators';
  const horizontalPadding = width < 360 ? spacing.lg : spacing.xl;
  const compactLayout = width < 390;
  const circleSize = Math.min(
    CIRCLE_SIZE,
    Math.max(MIN_CIRCLE_SIZE, width - horizontalPadding * 2 - spacing.lg),
  );
  const waveformWidth = Math.max(136, circleSize - 88);
  const aiPct = toRiskPercent(textAiProb);
  const fraudPct = toRiskPercent(textFraudProb);
  const riskBand = getTextRiskBand(Math.max(textAiProb, textFraudProb));
  const hasSnippet = lastTranscriptSnippet.trim().length > 0;
  const hasMeaningfulTextSignal =
    textRiskPoints >= 2 ||
    textAiProb >= textPipelineConfig.ui.minVisibleTextRiskProb ||
    textFraudProb >= textPipelineConfig.ui.minVisibleTextRiskProb ||
    hasSnippet;
  const shownRuleHits = textRuleHits
    .map(chip => chip.trim())
    .filter(chip => chip.length > 0)
    .slice(0, compactLayout ? 2 : MAX_RULE_CHIPS);
  const riskSummary =
    riskBand === 'high'
      ? 'Text indicators: high (supporting signal)'
      : riskBand === 'elevated'
        ? 'Text indicators: elevated (supporting signal)'
        : 'Text indicators: low (supporting signal)';

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView
        style={[styles.safe, { paddingHorizontal: horizontalPadding }]}
        edges={['top', 'bottom']}
      >
        <SoftWarning
          visible={warningTier === 'soft' && !softDismissed}
          onDismiss={() => setSoftDismissed(true)}
        />

        <View style={styles.header}>
          <Text style={styles.eyebrow}>On a call - screened by Hestia</Text>
          <Text style={styles.callerName}>
            {caller?.displayName ?? 'Unknown caller'}
          </Text>
          <Text style={styles.callerNumber}>{caller?.number ?? ''}</Text>
          <View style={styles.metaRow}>
            <View style={[styles.dot, { backgroundColor: tierGlow }]} />
            <Text style={styles.elapsed}>{elapsed}</Text>
            <Text style={styles.scoreLabel}>- score {score}</Text>
          </View>

          {/* Live algorithm signals — at-a-glance proof each detector is
              actually producing output. Each pill shows: detector name,
              its current numeric output, and an active/idle dot. */}
          <View style={styles.algoStrip}>
            <AlgoPill
              name="Whisper"
              value={
                whisperActive
                  ? `${transcriptChars}ch`
                  : '—'
              }
              active={whisperActive}
            />
            <AlgoPill
              name="Gemma"
              value={
                gemmaActive
                  ? `${textRuleHits.length}r`
                  : '—'
              }
              active={gemmaActive}
            />
            <AlgoPill
              name="AI"
              value={`${aiPct}%`}
              active={aiActive}
            />
            <AlgoPill
              name="Fraud"
              value={`${fraudPct}%`}
              active={fraudActive}
            />
          </View>

          <View style={styles.textRiskWrap}>
            <Text style={styles.snippetLabel}>Live text risk</Text>
            <Text style={styles.textRiskLine}>{riskSummary}</Text>
            <Text style={styles.textRiskLine}>
              AI-style {aiPct}% - fraud-intent {fraudPct}% - text points +{textRiskPoints}
            </Text>
            <Text style={styles.textRiskHint}>
              Indicators are cautionary only and may include false positives.
            </Text>
            {hasMeaningfulTextSignal ? (
              <>
                <Text style={styles.snippetLabel}>Latest transcript snippet</Text>
                <Text
                  style={styles.snippetText}
                  numberOfLines={compactLayout ? 2 : 3}
                  ellipsizeMode="tail"
                >
                  {hasSnippet
                    ? `"${lastTranscriptSnippet.trim()}"`
                    : 'Listening for speech evidence...'}
                </Text>
                {shownRuleHits.length > 0 ? (
                  <View style={styles.ruleChipRow}>
                    {shownRuleHits.map(chip => (
                      <View key={chip} style={styles.ruleChip}>
                        <Text
                          style={styles.ruleChipText}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                        >
                          {chip.replace(/_/g, ' ')}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={styles.snippetText}>Listening for speech evidence...</Text>
            )}
          </View>
        </View>

        <View style={styles.demoWrap}>
          <GlassCircle size={circleSize} glowColor={tierGlow}>
            <View style={[styles.circleInner, { width: circleSize, height: circleSize }]}>
              <Text style={[styles.tierBadge, { color: tierGlow }]}>
                {tierLabel}
              </Text>
              <Soundwave
                tier={warningTier}
                height={110}
                width={waveformWidth}
                barCount={20}
              />
              <Text style={styles.scoreReadout}>{score}</Text>
              <Text style={styles.scoreHint}>SUSPICION</Text>
            </View>
          </GlassCircle>
        </View>

        <View style={styles.grid}>
          <ActionTile icon="mic-off" label="Mute" />
          <ActionTile icon="keypad" label="Keypad" />
          <ActionTile icon="speaker" label="Speaker" />
          <ActionTile icon="plus" label="Add" disabled />
          <ActionTile icon="video" label="FaceTime" disabled />
          <ActionTile icon="person" label="Contacts" disabled />
        </View>

        <Pressable
          onPress={end}
          style={({ pressed }) => [
            styles.endBtn,
            { opacity: pressed ? 0.85 : 1 },
            elevation.lg,
          ]}
        >
          <Icon name="phone-end" size={28} color="#FFFFFF" />
        </Pressable>
      </SafeAreaView>

      <HardWarning
        visible={warningTier === 'hard' && !hardAcknowledged}
        onAcknowledge={() => setHardAcknowledged(true)}
        onEndCall={end}
      />
    </View>
  );
}

function AlgoPill({
  name,
  value,
  active,
}: {
  name: string;
  value: string;
  active: boolean;
}) {
  return (
    <View
      style={[
        algoStyles.pill,
        active && algoStyles.pillActive,
      ]}
    >
      <View
        style={[
          algoStyles.dot,
          { backgroundColor: active ? palette.accent[500] : palette.text[3] },
        ]}
      />
      <Text style={algoStyles.name}>{name}</Text>
      <Text style={[algoStyles.value, active && algoStyles.valueActive]}>
        {value}
      </Text>
    </View>
  );
}

function ActionTile({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        tileStyles.tile,
        { opacity: disabled ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      <View style={tileStyles.circle}>
        <Icon name={icon} size={24} color={palette.text[0]} />
      </View>
      <Text style={tileStyles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  header: {
    alignItems: 'center',
    paddingTop: spacing.md,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    marginBottom: spacing.sm,
  },
  callerName: {
    ...typography.title,
    color: palette.text[0],
  },
  callerNumber: {
    ...typography.body,
    color: palette.text[1],
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  algoStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  elapsed: {
    ...typography.caption,
    color: palette.text[1],
    fontVariant: ['tabular-nums'],
  },
  scoreLabel: {
    ...typography.caption,
    color: palette.text[2],
    marginLeft: spacing.xs,
    fontVariant: ['tabular-nums'],
  },
  textRiskWrap: {
    marginTop: spacing.xs,
    alignItems: 'center',
    gap: 2,
    width: '100%',
  },
  textRiskLine: {
    ...typography.caption,
    color: palette.text[1],
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  textRiskHint: {
    ...typography.micro,
    color: palette.text[2],
    textAlign: 'center',
    maxWidth: 360,
  },
  snippetLabel: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: spacing.xs,
  },
  snippetText: {
    ...typography.caption,
    color: palette.text[1],
    textAlign: 'center',
    maxWidth: 360,
  },
  ruleChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  ruleChip: {
    borderWidth: 1,
    borderColor: palette.hairline,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: palette.surface[1],
    maxWidth: '92%',
  },
  ruleChipText: {
    ...typography.micro,
    color: palette.text[1],
  },
  demoWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleInner: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  tierBadge: {
    ...typography.micro,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: spacing.lg,
  },
  scoreReadout: {
    ...typography.display,
    color: palette.text[0],
    fontSize: 44,
    lineHeight: 50,
    marginTop: spacing.lg,
    fontVariant: ['tabular-nums'],
  },
  scoreHint: {
    ...typography.micro,
    color: palette.text[2],
    letterSpacing: 1.6,
    marginTop: spacing.xxs,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  endBtn: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: palette.warn.hard,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
});

const algoStyles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: palette.surface[1],
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  pillActive: {
    backgroundColor: palette.accent[50],
    borderColor: palette.accent[500],
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  name: {
    ...typography.micro,
    color: palette.text[2],
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  value: {
    ...typography.micro,
    color: palette.text[1],
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  valueActive: {
    color: palette.accent[500],
  },
});

const tileStyles = StyleSheet.create({
  tile: {
    width: '28%',
    alignItems: 'center',
    gap: spacing.xs,
  },
  circle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette.surface[1],
    borderWidth: 1,
    borderColor: palette.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typography.caption,
    color: palette.text[1],
  },
});
