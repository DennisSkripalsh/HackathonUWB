/**
 * SettingsScreen - Demo controls + text-pipeline debug + sign out.
 */
import React from 'react';
import { Alert, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassButton, GlassCard } from '../../components/glass';
import { textPipelineConfig } from '../../config/textPipeline';
import { diagnoseDemoAudio } from '../../services/demoAudio';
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
          style={styles.body}
          contentContainerStyle={styles.scrollBody}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sectionLabel}>Demo controls</Text>
          <GlassCard intensity="soft" padding="lg" radius="lg">
            <Text style={styles.devCaption}>
              Use these to rehearse the demo without a real call. Backend syncing pauses while a
              scripted demo is running so the demo path stays clean.
            </Text>

            <View style={styles.devActions}>
              <GlassButton
                label="Run full scripted demo"
                variant="primary"
                size="lg"
                onPress={startDemoFlow}
              />
              <Text style={styles.devHint}>
                Triggers ringing - answer - soft warning (~6s) - hard warning (~12s).
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.devActions}>
              <GlassButton
                label="Test demo audio"
                variant="glass"
                size="md"
                onPress={async () => {
                  const result = await diagnoseDemoAudio();
                  Alert.alert(
                    result.ok ? 'Audio diag: OK' : 'Audio diag: FAILED',
                    result.message,
                  );
                }}
              />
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
          <GlassCard intensity="soft" padding="xl" radius="lg">
            <Text style={styles.placeholderTitle}>Default values</Text>
            <SettingRow
              label="Pipeline enabled"
              value={String(textPipelineConfig.defaults.textPipelineEnabled)}
            />
            <SettingRow
              label="Whisper model"
              value={textPipelineConfig.defaults.whisperModelVariant}
            />
            <SettingRow
              label="AI-style weight"
              value={textPipelineConfig.defaults.textAiWeight.toFixed(2)}
            />
            <SettingRow
              label="Fraud-intent weight"
              value={textPipelineConfig.defaults.textFraudWeight.toFixed(2)}
            />
            <SettingRow
              label="Max text lane contribution"
              value={`${textPipelineConfig.defaults.maxTextLaneContributionPct.toFixed(0)}%`}
            />
          </GlassCard>

          <GlassCard intensity="soft" padding="xl" radius="lg">
            <Text style={styles.placeholderTitle}>Runtime values in use</Text>
            <SettingRow
              label="Pipeline enabled"
              value={`${String(textPipelineConfig.textPipelineEnabled)} (${textPipelineConfig.runtimeSource.textPipelineEnabled})`}
            />
            <SettingRow
              label="Whisper model"
              value={`${textPipelineConfig.whisperModelVariant} (${textPipelineConfig.runtimeSource.whisperModelVariant})`}
            />
            <SettingRow
              label="AI-style weight"
              value={`${textPipelineConfig.textAiWeight.toFixed(2)} (${textPipelineConfig.runtimeSource.textAiWeight})`}
            />
            <SettingRow
              label="Fraud-intent weight"
              value={`${textPipelineConfig.textFraudWeight.toFixed(2)} (${textPipelineConfig.runtimeSource.textFraudWeight})`}
            />
            <SettingRow
              label="Max text lane contribution"
              value={`${textPipelineConfig.maxTextLaneContributionPct.toFixed(0)}% (${textPipelineConfig.runtimeSource.maxTextLaneContributionPct})`}
            />
            <Text style={styles.cautiousNote}>
              Final demo preset: text evidence is secondary to audio scoring and should be interpreted
              as possible-risk guidance.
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

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.settingRow}>
      <Text style={styles.settingLabel}>{label}</Text>
      <Text style={styles.settingValue} numberOfLines={2} ellipsizeMode="middle">
        {value}
      </Text>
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
  body: { flex: 1 },
  scrollBody: {
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  sectionLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginTop: spacing.md,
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
  devActions: { gap: spacing.sm },
  divider: {
    height: 1,
    backgroundColor: palette.hairline,
    marginVertical: spacing.lg,
  },
  placeholderTitle: {
    ...typography.heading,
    color: palette.text[0],
    marginBottom: spacing.md,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.xxs,
  },
  settingLabel: {
    ...typography.caption,
    color: palette.text[2],
    flex: 1,
  },
  settingValue: {
    ...typography.bodyStrong,
    color: palette.text[1],
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '58%',
  },
  cautiousNote: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.md,
  },
  signOutWrap: {
    marginTop: spacing.lg,
  },
});
