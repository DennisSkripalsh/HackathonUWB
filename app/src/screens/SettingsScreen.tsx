import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export function SettingsScreen(): React.ReactElement {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Settings</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Detection Threshold</Text>
        <Text style={styles.value}>24</Text>
        <Text style={styles.hint}>
          Configured natively in AudioAnalyzer (default: 24)
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>About</Text>
        <Text style={styles.description}>
          Hestia analyzes incoming VoIP audio in real-time using three
          on-device algorithms: spectral artifact analysis, prosodic metrics,
          and silence/breath detection. Score and alert state are driven
          entirely by the native AudioAnalyzer pipeline.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 20,
  },
  card: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    color: '#888',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  value: {
    fontSize: 36,
    fontWeight: '700',
    color: '#4ade80',
    textAlign: 'center',
  },
  hint: {
    fontSize: 12,
    color: '#555',
    textAlign: 'center',
    marginTop: 8,
  },
  description: {
    fontSize: 14,
    color: '#aaa',
    lineHeight: 20,
  },
});
