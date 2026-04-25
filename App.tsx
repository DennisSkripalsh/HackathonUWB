import React, { useEffect, useState } from 'react';
import { SafeAreaView, StatusBar, StyleSheet } from 'react-native';

import { ActiveCallScreen } from './src/screens/ActiveCallScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import {
  configureCallSignaling,
  getCallSessionSnapshot,
  isCallSessionActiveForUi,
  startCallService,
  stopCallService,
  subscribeToCallSession,
} from './src/services/callService';
import type { CallSessionSnapshot } from './src/types/callSession';

export default function App(): React.ReactElement {
  const [session, setSession] = useState<CallSessionSnapshot>(() =>
    getCallSessionSnapshot(),
  );

  useEffect(() => {
    configureCallSignaling({ localPeerId: 'device-a', remotePeerId: 'device-b' });
    startCallService();
    const unsub = subscribeToCallSession(setSession);
    return () => {
      unsub();
      stopCallService();
    };
  }, []);

  const inCallUi = isCallSessionActiveForUi(session);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      {inCallUi ? (
        <ActiveCallScreen session={session} />
      ) : (
        <HomeScreen session={session} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0f0f0f',
  },
});
