import { NativeModules, NativeEventEmitter } from 'react-native';

// Swift module: WebRTCManager.swift will implement this
// This file defines the JS-side interface only

interface WebRTCModule {
  createPeerConnection(): Promise<void>;
  setRemoteDescription(sdp: string, type: string): Promise<void>;
  createAnswer(): Promise<string>; // returns SDP answer
  addIceCandidate(candidate: string): Promise<void>;
  closePeerConnection(): Promise<void>;
}

const { WebRTCManager } = NativeModules;

export const NativeWebRTC = WebRTCManager as WebRTCModule;

// Events emitted from Swift:
// - "onIceCandidate" { candidate: string }
// - "onConnectionStateChanged" { state: string }
// - "onRemoteTrackAdded" {}
export const WebRTCEvents = new NativeEventEmitter(WebRTCManager);
