/**
 * InCallScreen — the demo's hero surface.
 *
 * Layout (top → bottom):
 *   - Caller header (avatar, name, number, elapsed + score)
 *   - BIG GLASS CIRCLE in the center, soundwave animating inside.
 *     Color shifts blue → amber → red driven by warningTier.
 *   - Action grid (mute, keypad, speaker, etc.)
 *   - End call (red).
 *
 * Soft warning slides in from the top as a banner.
 * Hard warning takes over with a centered modal.
 */
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCircle } from '../../components/glass';
import { Soundwave } from '../../components';
import { HardWarning, SoftWarning } from '../../components/warnings';
import { callActions, useCall } from '../../state';
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from '../../theme';

const CIRCLE_SIZE = 280;

export function InCallScreen() {
  const caller = useCall(s => s.caller);
  const warningTier = useCall(s => s.warningTier);
  const callStartedAt = useCall(s => s.callStartedAt);
  const score = useCall(s => s.score);
  const textAiProb = useCall(s => s.textAiProb);
  const textFraudProb = useCall(s => s.textFraudProb);
  const textRuleHits = useCall(s => s.textRuleHits);
  const textRiskPoints = useCall(s => s.textRiskPoints);
  const end = () => {
    void callActions.end();
  };

  const [softDismissed, setSoftDismissed] = useState(false);
  useEffect(() => {
    setSoftDismissed(false);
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

  const tierLabel =
    warningTier === 'hard'
      ? 'AI DETECTED'
      : warningTier === 'soft'
        ? 'AI SUSPECTED'
        : 'CLEAR';

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <SoftWarning
          visible={warningTier === 'soft' && !softDismissed}
          onDismiss={() => setSoftDismissed(true)}
        />

        {/* Caller header */}
        <View style={styles.header}>
          <Text style={styles.eyebrow}>On a call · screened by Hestia</Text>
          <Text style={styles.callerName}>
            {caller?.displayName ?? 'Unknown caller'}
          </Text>
          <Text style={styles.callerNumber}>{caller?.number ?? ''}</Text>
          <View style={styles.metaRow}>
            <View style={[styles.dot, { backgroundColor: tierGlow }]} />
            <Text style={styles.elapsed}>{elapsed}</Text>
            <Text style={styles.scoreLabel}>· score {score}</Text>
          </View>
          <View style={styles.textRiskWrap}>
            <Text style={styles.textRiskLine}>
              AI text risk {Math.round(textAiProb * 100)}% · fraud risk{' '}
              {Math.round(textFraudProb * 100)}% · points {textRiskPoints}
            </Text>
            <Text style={styles.textRiskHint}>
              Text indicators suggest a possible scam pattern.
            </Text>
            <View style={styles.ruleChipRow}>
              {(textRuleHits.length > 0 ? textRuleHits : ['no_rule_hits']).map(
                chip => (
                  <View key={chip} style={styles.ruleChip}>
                    <Text style={styles.ruleChipText}>{chip}</Text>
                  </View>
                ),
              )}
            </View>
          </View>
        </View>

        {/* The hero — big breathing glass circle with the soundwave inside */}
        <View style={styles.demoWrap}>
          <GlassCircle size={CIRCLE_SIZE} glowColor={tierGlow}>
            <View style={styles.circleInner}>
              <Text style={[styles.tierBadge, { color: tierGlow }]}>
                {tierLabel}
              </Text>
              <Soundwave
                tier={warningTier}
                height={110}
                width={CIRCLE_SIZE - 80}
                barCount={20}
              />
              <Text style={styles.scoreReadout}>{score}</Text>
              <Text style={styles.scoreHint}>SUSPICION</Text>
            </View>
          </GlassCircle>
        </View>

        {/* Action grid */}
        <View style={styles.grid}>
          <ActionTile glyph="🔇" label="Mute" />
          <ActionTile glyph="⌨" label="Keypad" />
          <ActionTile glyph="🔊" label="Speaker" />
          <ActionTile glyph="＋" label="Add" disabled />
          <ActionTile glyph="📹" label="FaceTime" disabled />
          <ActionTile glyph="👤" label="Contacts" disabled />
        </View>

        {/* End call */}
        <Pressable
          onPress={end}
          style={({ pressed }) => [
            styles.endBtn,
            { opacity: pressed ? 0.85 : 1 },
            elevation.lg,
          ]}
        >
          <Text style={styles.endGlyph}>✕</Text>
        </Pressable>
      </SafeAreaView>

      <HardWarning
        visible={warningTier === 'hard'}
        onAcknowledge={() => {}}
        onEndCall={end}
      />
    </View>
  );
}

function ActionTile({
  glyph,
  label,
  disabled,
  onPress,
}: {
  glyph: string;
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
        <Text style={tileStyles.glyph}>{glyph}</Text>
      </View>
      <Text style={tileStyles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1, paddingHorizontal: spacing.xl },
  header: {
    alignItems: 'center',
    paddingTop: spacing.xl,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    marginBottom: spacing.lg,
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
    marginTop: spacing.md,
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
    marginTop: spacing.sm,
    alignItems: 'center',
    gap: spacing.xxs,
  },
  textRiskLine: {
    ...typography.caption,
    color: palette.text[1],
    fontVariant: ['tabular-nums'],
  },
  textRiskHint: {
    ...typography.micro,
    color: palette.text[2],
    textAlign: 'center',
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
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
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
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  endBtn: {
    alignSelf: 'center',
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: palette.warn.hard,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  endGlyph: {
    fontSize: 32,
    color: '#FFFFFF',
    fontWeight: '700',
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
    borderRadius: radii.xl,
    backgroundColor: palette.surface[1],
    borderWidth: 1,
    borderColor: palette.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: {
    fontSize: 22,
    color: palette.text[0],
  },
  label: {
    ...typography.caption,
    color: palette.text[1],
  },
});
