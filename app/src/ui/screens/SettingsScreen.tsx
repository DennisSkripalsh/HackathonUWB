/**
 * SettingsScreen — placeholder (light theme).
 * Will get notification toggles, trusted-contact list, and theme later.
 */
import React from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '../../components/glass';
import { textPipelineConfig } from '../../config/textPipeline';
import { palette, spacing, typography } from '../../theme';

export function SettingsScreen() {
  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Account</Text>
          <Text style={styles.title}>Settings</Text>
        </View>
        <View style={styles.body}>
          <GlassCard intensity="soft" padding="xl" radius="lg">
            <Text style={styles.placeholderTitle}>Text pipeline defaults</Text>
            <Text style={styles.placeholderBody}>
              textPipelineEnabled: {String(textPipelineConfig.textPipelineEnabled)}
              {'\n'}
              whisperModelVariant: {textPipelineConfig.whisperModelVariant}
              {'\n'}
              textAiWeight: {textPipelineConfig.textAiWeight.toFixed(2)}
              {'\n'}
              textFraudWeight: {textPipelineConfig.textFraudWeight.toFixed(2)}
              {'\n\n'}
              Demo-safe preset: text lane is secondary to audio scoring and should
              indicate a possible scam only when repeated suspicious windows are
              present.
            </Text>
          </GlassCard>
        </View>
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
  body: {
    paddingHorizontal: spacing.xl,
  },
  placeholderTitle: {
    ...typography.heading,
    color: palette.text[0],
    marginBottom: spacing.sm,
  },
  placeholderBody: {
    ...typography.body,
    color: palette.text[1],
  },
});
