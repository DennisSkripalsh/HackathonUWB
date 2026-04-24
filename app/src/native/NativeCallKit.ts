import { NativeModules, NativeEventEmitter } from 'react-native';

// Swift module: CallManager.swift will implement this
// This file defines the JS-side interface only

interface CallKitModule {
  reportIncomingCall(callId: string, callerName: string): Promise<void>;
  endCall(callId: string): Promise<void>;
  setCallConnected(callId: string): Promise<void>;
}

const { CallKitManager } = NativeModules;

export const NativeCallKit = CallKitManager as CallKitModule;

// Events emitted from Swift:
// - "onCallAnswered" { callId: string }
// - "onCallEnded" { callId: string }
// - "onCallStarted" { callId: string }
export const CallKitEvents = new NativeEventEmitter(CallKitManager);
