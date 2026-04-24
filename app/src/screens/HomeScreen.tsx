import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useCall } from '../context/CallContext';

export function HomeScreen() {
  const { status, callerName, score, breakdown, aiDetected, threshold } =
    useCall();

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Hestia</Text>
      <Text style={styles.subtitle}>AI Voice Detection</Text>

      <View style={styles.statusCard}>
        <Text style={styles.statusLabel}>Status</Text>
        <Text style={styles.statusValue}>{status.toUpperCase()}</Text>
      </View>

      {status !== 'idle' && (
        <>
          <Text style={styles.caller}>{callerName}</Text>

          <View style={styles.scoreCard}>
            <Text style={styles.scoreLabel}>AI Score</Text>
            <Text
              style={[
                styles.scoreValue,
                aiDetected && styles.scoreValueAlert,
              ]}>
              {score}
            </Text>
            <Text style={styles.thresholdText}>Threshold: {threshold}</Text>
          </View>

          <View style={styles.breakdownRow}>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Spectral</Text>
              <Text style={styles.breakdownValue}>{breakdown.spectral}</Text>
            </View>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Prosodic</Text>
              <Text style={styles.breakdownValue}>{breakdown.prosodic}</Text>
            </View>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Silence</Text>
              <Text style={styles.breakdownValue}>{breakdown.silence}</Text>
            </View>
          </View>

          {aiDetected && (
            <View style={styles.alertBanner}>
              <Text style={styles.alertText}>AI VOICE DETECTED</Text>
            </View>
          )}
        </>
      )}

      {status === 'idle' && (
        <Text style={styles.waitingText}>Waiting for incoming call...</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#fff',
  },
  subtitle: {
    fontSize: 14,
    color: '#888',
    marginBottom: 40,
  },
  statusCard: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 20,
    width: '100%',
    alignItems: 'center',
    marginBottom: 20,
  },
  statusLabel: {
    fontSize: 12,
    color: '#888',
    textTransform: 'uppercase',
  },
  statusValue: {
    fontSize: 24,
    fontWeight: '600',
    color: '#4ade80',
    marginTop: 4,
  },
  caller: {
    fontSize: 18,
    color: '#fff',
    marginBottom: 20,
  },
  scoreCard: {
    backgroundColor: '#1a1a1a',
    borderRadius: 12,
    padding: 24,
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
  },
  scoreLabel: {
    fontSize: 12,
    color: '#888',
    textTransform: 'uppercase',
  },
  scoreValue: {
    fontSize: 48,
    fontWeight: '700',
    color: '#fff',
    marginTop: 4,
  },
  scoreValueAlert: {
    color: '#ef4444',
  },
  thresholdText: {
    fontSize: 12,
    color: '#555',
    marginTop: 4,
  },
  breakdownRow: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  breakdownItem: {
    flex: 1,
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    padding: 12,
    marginHorizontal: 4,
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: 10,
    color: '#888',
    textTransform: 'uppercase',
  },
  breakdownValue: {
    fontSize: 20,
    fontWeight: '600',
    color: '#fff',
    marginTop: 2,
  },
  alertBanner: {
    backgroundColor: '#ef4444',
    borderRadius: 8,
    padding: 16,
    width: '100%',
    alignItems: 'center',
  },
  alertText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
  },
  waitingText: {
    fontSize: 16,
    color: '#555',
    marginTop: 20,
  },
});
