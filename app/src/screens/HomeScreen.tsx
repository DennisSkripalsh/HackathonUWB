import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { CallSessionSnapshot } from '../types/callSession';
import { CallState } from '../types/callSession';
import {
  configureCallSignaling,
  getSignalingIssue,
  placeOutgoingSignaledCall,
  subscribeToSignalingIssue,
} from '../services/callService';
import { getSupabaseUserMessage } from '../services/supabaseClient';

type Props = {
  session: CallSessionSnapshot;
};

export function HomeScreen({ session }: Props): React.ReactElement {
  const [handle, setHandle] = useState('Demo Callee');
  const [localPeerId, setLocalPeerId] = useState('device-a');
  const [remotePeerId, setRemotePeerId] = useState('device-b');
  const [busy, setBusy] = useState(false);
  const [signalingIssue, setSignalingIssue] = useState<string | null>(() =>
    getSignalingIssue(),
  );

  useEffect(() => subscribeToSignalingIssue(setSignalingIssue), []);

  useEffect(() => {
    const local = localPeerId.trim();
    const remote = remotePeerId.trim();
    if (local.length === 0 || remote.length === 0) {
      return;
    }
    configureCallSignaling({ localPeerId: local, remotePeerId: remote });
  }, [localPeerId, remotePeerId]);

  const onPlaceCall = useCallback(async () => {
    setBusy(true);
    try {
      await placeOutgoingSignaledCall(
        handle.trim() || 'Callee',
        remotePeerId.trim() || 'device-b',
      );
      setSignalingIssue(null);
    } catch (error) {
      const message = getSupabaseUserMessage(error);
      setSignalingIssue(message);
    } finally {
      setBusy(false);
    }
  }, [handle, remotePeerId]);

  const statusLine =
    session.state === CallState.Idle && !session.callId
      ? 'No active call'
      : `Status: ${session.state}`;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Hestia</Text>
      <Text style={styles.subtitle}>AI Voice Detection</Text>
      <Text style={styles.status}>{statusLine}</Text>
      {signalingIssue ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{signalingIssue}</Text>
        </View>
      ) : null}
      {session.callId ? (
        <Text style={styles.meta} numberOfLines={1}>
          callId: {session.callId}
        </Text>
      ) : null}

      <Text style={styles.label}>My device id (inbox)</Text>
      <TextInput
        value={localPeerId}
        onChangeText={setLocalPeerId}
        style={styles.input}
        autoCapitalize="none"
        editable={!busy}
      />
      <Text style={styles.label}>Receiver device id (their inbox)</Text>
      <TextInput
        value={remotePeerId}
        onChangeText={setRemotePeerId}
        style={styles.input}
        autoCapitalize="none"
        editable={!busy}
      />
      <Text style={styles.label}>Display name (handle)</Text>
      <TextInput
        value={handle}
        onChangeText={setHandle}
        style={styles.input}
        autoCapitalize="words"
        editable={!busy}
      />

      <Pressable
        style={[styles.primaryBtn, busy && styles.primaryBtnDisabled]}
        onPress={onPlaceCall}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.primaryBtnText}>Place call</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    backgroundColor: '#0a0a0a',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#fafafa',
  },
  subtitle: {
    fontSize: 14,
    color: '#888',
    marginBottom: 16,
  },
  status: {
    fontSize: 16,
    color: '#a3a3a3',
    marginBottom: 4,
  },
  errorBanner: {
    backgroundColor: '#7f1d1d',
    borderWidth: 1,
    borderColor: '#b91c1c',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  errorBannerText: {
    color: '#fecaca',
    fontSize: 13,
  },
  meta: {
    fontSize: 12,
    color: '#737373',
    marginBottom: 24,
  },
  label: {
    fontSize: 13,
    color: '#a3a3a3',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#404040',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#fafafa',
    marginBottom: 16,
  },
  primaryBtn: {
    backgroundColor: '#2563eb',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
