import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  answerCall,
  declineCall,
  endCall,
  setMuted,
  setSpeakerOn,
} from '../services/callService';
import { CallDirection, CallState, type CallSessionSnapshot } from '../types/callSession';

type Props = {
  session: CallSessionSnapshot;
};

/** Timer placeholder; shows —:— until `startedAt`, then a simple mm:ss elapsed clock. */
function TimerPlaceholder({ startedAt }: { startedAt: number | null }): React.ReactElement {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (startedAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  if (startedAt == null) {
    return (
      <View style={styles.timerBlock}>
        <Text style={styles.timerValue}>—:—</Text>
        <Text style={styles.timerHint}>(timer)</Text>
      </View>
    );
  }
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = Math.floor(elapsedSec / 60);
  const s = elapsedSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return (
    <View style={styles.timerBlock}>
      <Text style={styles.timerValue}>
        {mm}:{ss}
      </Text>
      <Text style={styles.timerHint}>(timer)</Text>
    </View>
  );
}

export function ActiveCallScreen({ session }: Props): React.ReactElement {
  const [controlsBusy, setControlsBusy] = useState(false);
  const label =
    session.direction === CallDirection.Incoming ? 'Caller' : 'Callee';
  const showIncomingActions =
    session.state === CallState.Incoming ||
    session.state === CallState.Ringing;

  const onAnswer = useCallback(() => {
    void answerCall();
  }, []);
  const onDecline = useCallback(() => {
    void declineCall();
  }, []);
  const onEnd = useCallback(() => {
    void endCall();
  }, []);
  const onToggleMute = useCallback(() => {
    if (controlsBusy) return;
    setControlsBusy(true);
    void setMuted(!session.isMuted).finally(() => setControlsBusy(false));
  }, [controlsBusy, session.isMuted]);
  const onToggleSpeaker = useCallback(() => {
    if (controlsBusy) return;
    setControlsBusy(true);
    void setSpeakerOn(!session.isSpeakerOn).finally(() => setControlsBusy(false));
  }, [controlsBusy, session.isSpeakerOn]);

  return (
    <View style={styles.container}>
      <Text style={styles.labelRole}>{label}</Text>
      <Text style={styles.peer} numberOfLines={1}>
        {session.peerId || 'Unknown'}
      </Text>
      <Text style={styles.state}>{session.state}</Text>

      <TimerPlaceholder startedAt={session.startedAt} />

      <View style={styles.detectionBlock}>
        <Text style={styles.detectionScore}>
          AI score: {session.analysisScore}/{session.analysisThreshold}
        </Text>
        <Text style={styles.detectionHint}>
          Analysis: {session.analysisState}
        </Text>
      </View>
      {session.alertTriggered ? (
        <View style={styles.alertBanner}>
          <Text style={styles.alertBannerText}>Alert: caller may be AI</Text>
        </View>
      ) : null}

      {showIncomingActions ? (
        <View style={styles.row}>
          <Pressable style={styles.declineBtn} onPress={onDecline}>
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
          <Pressable style={styles.answerBtn} onPress={onAnswer}>
            <Text style={styles.answerText}>Answer</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.controls}>
        <Pressable
          style={[styles.roundBtn, session.isMuted && styles.roundBtnActive]}
          onPress={onToggleMute}
          disabled={controlsBusy}
          accessibilityRole="button"
          accessibilityLabel={session.isMuted ? 'Unmute' : 'Mute'}
        >
          <Text style={styles.roundBtnText}>
            {session.isMuted ? 'Unmute' : 'Mute'}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.roundBtn, session.isSpeakerOn && styles.roundBtnActive]}
          onPress={onToggleSpeaker}
          disabled={controlsBusy}
          accessibilityRole="button"
          accessibilityLabel={session.isSpeakerOn ? 'Speaker off' : 'Speaker on'}
        >
          <Text style={styles.roundBtnText}>Speaker</Text>
        </Pressable>
      </View>

      <Pressable style={styles.endBtn} onPress={onEnd}>
        <Text style={styles.endBtnText}>End call</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0f0f0f',
  },
  labelRole: {
    fontSize: 14,
    color: '#a3a3a3',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  peer: {
    fontSize: 26,
    fontWeight: '600',
    color: '#fafafa',
    marginTop: 8,
    maxWidth: '100%',
  },
  state: {
    marginTop: 12,
    fontSize: 16,
    color: '#d4d4d4',
    textTransform: 'capitalize',
  },
  timerBlock: {
    marginTop: 28,
    alignItems: 'center',
  },
  timerValue: {
    fontSize: 40,
    fontVariant: ['tabular-nums'],
    color: '#fafafa',
  },
  timerHint: {
    marginTop: 4,
    fontSize: 12,
    color: '#737373',
  },
  detectionBlock: {
    marginTop: 20,
    alignItems: 'center',
  },
  detectionScore: {
    fontSize: 18,
    color: '#dbeafe',
    fontWeight: '600',
  },
  detectionHint: {
    marginTop: 6,
    fontSize: 13,
    color: '#9ca3af',
    textTransform: 'capitalize',
  },
  alertBanner: {
    marginTop: 12,
    backgroundColor: '#7f1d1d',
    borderColor: '#b91c1c',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  alertBannerText: {
    color: '#fecaca',
    fontWeight: '600',
    fontSize: 13,
  },
  row: {
    flexDirection: 'row',
    marginTop: 32,
  },
  declineBtn: {
    marginRight: 8,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 999,
    backgroundColor: '#450a0a',
  },
  declineText: {
    color: '#fecaca',
    fontWeight: '600',
  },
  answerBtn: {
    marginLeft: 8,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 999,
    backgroundColor: '#14532d',
  },
  answerText: {
    color: '#bbf7d0',
    fontWeight: '600',
  },
  controls: {
    flexDirection: 'row',
    marginTop: 40,
  },
  roundBtn: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#262626',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#404040',
    marginHorizontal: 12,
  },
  roundBtnActive: {
    backgroundColor: '#1e3a5f',
    borderColor: '#3b82f6',
  },
  roundBtnText: {
    color: '#e5e5e5',
    fontSize: 14,
    fontWeight: '500',
  },
  endBtn: {
    marginTop: 36,
    paddingVertical: 14,
    paddingHorizontal: 48,
    borderRadius: 12,
    backgroundColor: '#b91c1c',
  },
  endBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});
