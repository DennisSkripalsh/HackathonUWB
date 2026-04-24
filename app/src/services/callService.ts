import { signalingService, type SignalingMessage } from './signalingService';
import { notificationService } from './notificationService';
import {
  NativeCallKit,
  NativeWebRTC,
  NativeAudioAnalyzer,
  CallKitEvents,
  WebRTCEvents,
  AudioAnalyzerEvents,
} from '../native';

type Dispatch = (action: any) => void;

let dispatch: Dispatch | null = null;
let subscriptions: Array<{ remove(): void }> = [];

export const callService = {
  init(dispatchFn: Dispatch): void {
    dispatch = dispatchFn;
    notificationService.init();

    // Listen for signaling messages (SDP offers from bot)
    signalingService.subscribe(handleSignalingMessage);

    // Listen for native CallKit events
    subscriptions.push(
      CallKitEvents.addListener('onCallAnswered', handleCallAnswered),
      CallKitEvents.addListener('onCallEnded', handleCallEnded),
    );

    // Listen for WebRTC events
    subscriptions.push(
      WebRTCEvents.addListener('onIceCandidate', ({ candidate }) => {
        signalingService.send({ type: 'ice-candidate', candidate });
      }),
    );

    // Listen for audio analysis events
    subscriptions.push(
      AudioAnalyzerEvents.addListener('onScoreUpdate', (data) => {
        dispatch?.({
          type: 'SCORE_UPDATE',
          score: data.score,
          breakdown: {
            spectral: data.spectral,
            prosodic: data.prosodic,
            silence: data.silence,
          },
        });
      }),
      AudioAnalyzerEvents.addListener('onAIDetected', ({ score }) => {
        dispatch?.({ type: 'AI_DETECTED' });
        notificationService.notifyAIDetected(score);
      }),
    );
  },

  teardown(): void {
    subscriptions.forEach((s) => s.remove());
    subscriptions = [];
    signalingService.unsubscribe();
    dispatch = null;
  },
};

async function handleSignalingMessage(message: SignalingMessage) {
  switch (message.type) {
    case 'sdp-offer': {
      const callId = `call-${Date.now()}`;
      dispatch?.({ type: 'INCOMING_CALL', callId, callerName: 'Bot Caller' });
      notificationService.resetForNewCall();

      // Show native incoming call UI
      await NativeCallKit.reportIncomingCall(callId, 'Bot Caller');

      // Prepare WebRTC
      await NativeWebRTC.createPeerConnection();
      await NativeWebRTC.setRemoteDescription(message.sdp, 'offer');
      break;
    }
    case 'ice-candidate': {
      await NativeWebRTC.addIceCandidate(message.candidate);
      break;
    }
    case 'hang-up': {
      dispatch?.({ type: 'CALL_ENDED' });
      await NativeAudioAnalyzer.stopAnalysis();
      await NativeWebRTC.closePeerConnection();
      break;
    }
  }
}

async function handleCallAnswered({ callId }: { callId: string }) {
  dispatch?.({ type: 'CALL_CONNECTED' });

  // Create and send SDP answer
  const sdpAnswer = await NativeWebRTC.createAnswer();
  await signalingService.send({ type: 'sdp-answer', sdp: sdpAnswer });

  // Mark call as connected in CallKit
  await NativeCallKit.setCallConnected(callId);

  // Start audio analysis
  await NativeAudioAnalyzer.resetScore();
  await NativeAudioAnalyzer.startAnalysis();
}

async function handleCallEnded({ callId }: { callId: string }) {
  dispatch?.({ type: 'CALL_ENDED' });
  await NativeAudioAnalyzer.stopAnalysis();
  await NativeWebRTC.closePeerConnection();
  await NativeCallKit.endCall(callId);
  signalingService.send({ type: 'hang-up' });
}
