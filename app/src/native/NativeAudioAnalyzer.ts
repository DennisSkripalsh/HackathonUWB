import { NativeModules, NativeEventEmitter } from 'react-native';

// Swift module: AudioAnalyzer.swift + ScoreEngine.swift will implement this
// This file defines the JS-side interface only

interface AudioAnalyzerModule {
  startAnalysis(): Promise<void>;
  stopAnalysis(): Promise<void>;
  resetScore(): Promise<void>;
  setThreshold(threshold: number): Promise<void>;
  getCurrentScore(): Promise<number>;
}

const { AudioAnalyzer } = NativeModules;

export const NativeAudioAnalyzer = AudioAnalyzer as AudioAnalyzerModule;

// Events emitted from Swift:
// - "onScoreUpdate" { score: number, spectral: number, prosodic: number, silence: number }
// - "onAIDetected" { score: number, threshold: number }
export const AudioAnalyzerEvents = new NativeEventEmitter(AudioAnalyzer);
