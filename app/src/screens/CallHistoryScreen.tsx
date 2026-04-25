import React from 'react';
import { View, Text, FlatList, StyleSheet } from 'react-native';

export type CallHistoryEntry = {
  callId: string;
  peerId: string;
  direction: string;
  finalScore: number;
  alertTriggered: boolean;
  endedAt: number;
};

type Props = {
  history: CallHistoryEntry[];
};

export function CallHistoryScreen({ history }: Props): React.ReactElement {
  const renderItem = ({ item }: { item: CallHistoryEntry }) => (
    <View style={styles.row}>
      <View style={styles.rowLeft}>
        <Text style={styles.callerName}>{item.peerId || 'Unknown'}</Text>
        <Text style={styles.timestamp}>
          {new Date(item.endedAt).toLocaleTimeString()}
        </Text>
        <Text style={styles.direction}>{item.direction}</Text>
      </View>
      <View style={styles.rowRight}>
        <Text
          style={[styles.score, item.alertTriggered && styles.scoreAlert]}>
          {item.finalScore}
        </Text>
        {item.alertTriggered && <Text style={styles.aiTag}>AI</Text>}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Call History</Text>
      {history.length === 0 ? (
        <Text style={styles.empty}>No calls yet</Text>
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item) => item.callId}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
        />
      )}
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
  list: {
    gap: 8,
  },
  row: {
    backgroundColor: '#1a1a1a',
    borderRadius: 10,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLeft: {},
  rowRight: {
    alignItems: 'flex-end',
  },
  callerName: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '500',
  },
  timestamp: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  direction: {
    fontSize: 11,
    color: '#666',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  score: {
    fontSize: 20,
    fontWeight: '600',
    color: '#fff',
  },
  scoreAlert: {
    color: '#ef4444',
  },
  aiTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ef4444',
    backgroundColor: '#2a1010',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
    overflow: 'hidden',
  },
  empty: {
    fontSize: 16,
    color: '#555',
    textAlign: 'center',
    marginTop: 60,
  },
});
