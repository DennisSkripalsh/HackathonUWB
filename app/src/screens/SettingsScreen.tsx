import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Slider from '@react-native-community/slider';
import { useCall } from '../context/CallContext';
import { NativeAudioAnalyzer } from '../native';

export function SettingsScreen() {
  const { threshold, dispatch } = useCall();

  const handleThresholdChange = (value: number) => {
    const rounded = Math.round(value);
    dispatch({ type: 'SET_THRESHOLD', threshold: rounded });
    NativeAudioAnalyzer.setThreshold(rounded);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Settings</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Detection Threshold</Text>
        <Text style={styles.value}>{threshold}</Text>
        <Slider
          style={styles.slider}
          minimumValue={5}
          maximumValue={50}
          step={1}
          value={threshold}
          onSlidingComplete={handleThresholdChange}
          minimumTrackTintColor="#4ade80"
          maximumTrackTintColor="#333"
          thumbTintColor="#4ade80"
        />
        <View style={styles.sliderLabels}>
          <Text style={styles.sliderLabel}>Sensitive (5)</Text>
          <Text style={styles.sliderLabel}>Conservative (50)</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>About</Text>
        <Text style={styles.description}>
          Hestia analyzes incoming VoIP audio in real-time using three
          on-device algorithms: spectral artifact analysis, prosodic metrics,
          and silence/breath detection.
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
  slider: {
    width: '100%',
    height: 40,
    marginTop: 8,
  },
  sliderLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sliderLabel: {
    fontSize: 10,
    color: '#555',
  },
  description: {
    fontSize: 14,
    color: '#aaa',
    lineHeight: 20,
  },
});
