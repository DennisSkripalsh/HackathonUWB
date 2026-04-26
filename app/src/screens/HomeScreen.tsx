import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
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
import {
  type BlockedPeerEntry,
  blockPeer,
  listBlockedPeers,
  unblockPeer,
} from '../services/blocklistService';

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
  const [blockedList, setBlockedList] = useState<BlockedPeerEntry[]>([]);
  const [blockTarget, setBlockTarget] = useState('');
  const [blocklistBusy, setBlocklistBusy] = useState(false);
  const [blocklistError, setBlocklistError] = useState<string | null>(null);

  useEffect(() => subscribeToSignalingIssue(setSignalingIssue), []);

  useEffect(() => {
    const local = localPeerId.trim();
    const remote = remotePeerId.trim();
    if (local.length === 0 || remote.length === 0) {
      return;
    }
    configureCallSignaling({ localPeerId: local, remotePeerId: remote });
  }, [localPeerId, remotePeerId]);

  const refreshBlockedList = useCallback(async (peerId: string) => {
    if (peerId.trim().length === 0) {
      setBlockedList([]);
      return;
    }
    try {
      const entries = await listBlockedPeers(peerId.trim());
      setBlockedList(entries);
      setBlocklistError(null);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to load blocklist.';
      setBlocklistError(message);
    }
  }, []);

  useEffect(() => {
    void refreshBlockedList(localPeerId);
  }, [localPeerId, refreshBlockedList]);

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

  const onBlock = useCallback(async () => {
    const blocker = localPeerId.trim();
    const target = blockTarget.trim();
    if (blocker.length === 0 || target.length === 0) {
      return;
    }
    if (target === blocker) {
      setBlocklistError("Can't block your own device id.");
      return;
    }
    setBlocklistBusy(true);
    try {
      await blockPeer(blocker, target);
      setBlockTarget('');
      await refreshBlockedList(blocker);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to block peer.';
      setBlocklistError(message);
    } finally {
      setBlocklistBusy(false);
    }
  }, [blockTarget, localPeerId, refreshBlockedList]);

  const onUnblock = useCallback(
    async (peerId: string) => {
      const blocker = localPeerId.trim();
      if (blocker.length === 0) {
        return;
      }
      setBlocklistBusy(true);
      try {
        await unblockPeer(blocker, peerId);
        await refreshBlockedList(blocker);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to unblock peer.';
        setBlocklistError(message);
      } finally {
        setBlocklistBusy(false);
      }
    },
    [localPeerId, refreshBlockedList],
  );

  const statusLine =
    session.state === CallState.Idle && !session.callId
      ? 'No active call'
      : `Status: ${session.state}`;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      keyboardShouldPersistTaps="handled"
    >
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

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Blocked callers (Layer 0)</Text>
        <Text style={styles.sectionHint}>
          Calls are silently rejected before CallKit rings if (a) you've blocked the peer,
          (b) 3+ users have independently blocked the peer, or (c) the same peer keeps
          retrying within a 60-second window.
        </Text>
        {blocklistError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{blocklistError}</Text>
          </View>
        ) : null}
        {blockedList.length === 0 ? (
          <Text style={styles.emptyHint}>No blocked peers yet.</Text>
        ) : (
          blockedList.map((entry) => (
            <View key={entry.peerId} style={styles.blockedRow}>
              <Text style={styles.blockedPeerId} numberOfLines={1}>
                {entry.peerId}
              </Text>
              <Pressable
                style={[
                  styles.unblockBtn,
                  blocklistBusy && styles.unblockBtnDisabled,
                ]}
                onPress={() => void onUnblock(entry.peerId)}
                disabled={blocklistBusy}
              >
                <Text style={styles.unblockBtnText}>Unblock</Text>
              </Pressable>
            </View>
          ))
        )}
        <View style={styles.blockRow}>
          <TextInput
            value={blockTarget}
            onChangeText={setBlockTarget}
            placeholder="device id to block"
            placeholderTextColor="#525252"
            style={[styles.input, styles.blockInput]}
            autoCapitalize="none"
            editable={!blocklistBusy}
          />
          <Pressable
            style={[
              styles.blockBtn,
              (blocklistBusy || blockTarget.trim().length === 0) &&
                styles.blockBtnDisabled,
            ]}
            onPress={() => void onBlock()}
            disabled={blocklistBusy || blockTarget.trim().length === 0}
          >
            {blocklistBusy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.blockBtnText}>Block</Text>
            )}
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  contentContainer: {
    padding: 24,
    paddingBottom: 48,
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
  section: {
    marginTop: 32,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#262626',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fafafa',
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 12,
    color: '#737373',
    marginBottom: 12,
  },
  emptyHint: {
    fontSize: 13,
    color: '#525252',
    fontStyle: 'italic',
    marginBottom: 12,
  },
  blockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#1f1f1f',
  },
  blockedPeerId: {
    flex: 1,
    color: '#e5e5e5',
    fontFamily: 'Menlo',
    fontSize: 13,
  },
  unblockBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#404040',
  },
  unblockBtnDisabled: {
    opacity: 0.5,
  },
  unblockBtnText: {
    color: '#fafafa',
    fontSize: 12,
    fontWeight: '600',
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 12,
    gap: 8,
  },
  blockInput: {
    flex: 1,
    marginBottom: 0,
  },
  blockBtn: {
    backgroundColor: '#dc2626',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockBtnDisabled: {
    opacity: 0.5,
  },
  blockBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});
