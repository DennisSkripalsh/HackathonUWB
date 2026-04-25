/**
 * SettingsScreen — Demo controls + text-pipeline debug + sign out.
 *
 * Demo controls live here (not on Home) so the call-active surface stays
 * uncluttered. Text-pipeline defaults card surfaces Kenji's pipeline knobs.
 *
 * Future: notification toggles, trusted contacts, sensitivity tuning, theme.
 */
import React from 'react';
import {
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassButton, GlassCard } from '../../components/glass';
import { textPipelineConfig } from '../../config/textPipeline';
import { useCall, useSession } from '../../state';
import { palette, spacing, typography } from '../../theme';

export function SettingsScreen() {
  const handle = useSession(s => s.handle);
  const signOut = useSession(s => s.signOut);

  const ring = useCall(s => s.ring);
  const triggerSoft = useCall(s => s.triggerSoft);
  const triggerHard = useCall(s => s.triggerHard);
  const startDemoFlow = useCall(s => s.startDemoFlow);
  const reset = useCall(s => s.reset);

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Account</Text>
          <Text style={styles.title}>Settings</Text>
          {handle ? (
            <Text style={styles.handleLine}>signed in as @{handle}</Text>
          ) : null}
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sectionLabel}>Demo controls</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <Text style={styles.devCaption}>
              Use these to rehearse the demo without a real call. Backend
              syncing pauses while a scripted demo is running so the demo
              path stays clean.
            </Text>

            <View style={styles.devActions}>
              <GlassButton
                label="▶  Run full scripted demo"
                variant="primary"
                size="lg"
                onPress={startDemoFlow}
              />
              <Text style={styles.devHint}>
                Triggers ringing → answer → score climbs through soft warning
                (~6s) and hard warning (~12s) automatically.
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.devActions}>
              <GlassButton
                label="Simulate incoming call"
                variant="glass"
                size="md"
                onPress={() =>
                  ring({
                    handle: 'unknown',
                    displayName: 'Unknown caller',
                    number: '+1 (415) 555-0114',
                  })
                }
              />
              <GlassButton
                label="Trigger soft warning"
                variant="glass"
                size="md"
                onPress={triggerSoft}
              />
              <GlassButton
                label="Trigger hard warning"
                variant="danger"
                size="md"
                onPress={triggerHard}
              />
              <GlassButton
                label="Reset call state"
                variant="secondary"
                size="md"
                onPress={reset}
              />
            </View>
          </GlassCard>

          <Text style={styles.sectionLabel}>Text pipeline defaults</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <Text style={styles.placeholderBody}>
              textPipelineEnabled:{' '}
              {String(textPipelineConfig.textPipelineEnabled)}
              {'\n'}
              whisperModelVariant: {textPipelineConfig.whisperModelVariant}
              {'\n'}
              textAiWeight: {textPipelineConfig.textAiWeight.toFixed(2)}
              {'\n'}
              textFraudWeight: {textPipelineConfig.textFraudWeight.toFixed(2)}
            </Text>
            <Text style={[styles.placeholderBody, styles.placeholderHint]}>
              Demo-safe preset: text lane is secondary to audio scoring and
              should indicate a possible scam only when repeated suspicious
              windows are present.
            </Text>
          </GlassCard>

          <View style={styles.signOutWrap}>
            <GlassButton
              label="Sign out"
              variant="secondary"
              size="md"
              onPress={signOut}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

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
  handleLine: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.xs,
  },
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 200,
    gap: spacing.lg,
  },
  sectionLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginTop: spacing.sm,
    marginBottom: -spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  devCaption: {
    ...typography.caption,
    color: palette.text[2],
    marginBottom: spacing.lg,
  },
  devHint: {
    ...typography.micro,
    color: palette.text[3],
    marginTop: spacing.xs,
  },
  devActions: {
    gap: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: palette.hairline,
    marginVertical: spacing.lg,
  },
  placeholderBody: {
    ...typography.body,
    color: palette.text[1],
  },
  placeholderHint: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.md,
  },
  signOutWrap: {
    marginTop: spacing.lg,
  },
});
