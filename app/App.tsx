import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Text } from 'react-native';

import { HomeScreen } from './src/screens/HomeScreen';
import { ActiveCallScreen } from './src/screens/ActiveCallScreen';
import {
  CallHistoryScreen,
  type CallHistoryEntry,
} from './src/screens/CallHistoryScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import {
  configureCallSignaling,
  getCallSessionSnapshot,
  isCallSessionActiveForUi,
  startCallService,
  stopCallService,
  subscribeToCallSession,
} from './src/services/callService';
import { CallState, type CallSessionSnapshot } from './src/types/callSession';

const Tab = createBottomTabNavigator();

function HomeTab({ session }: { session: CallSessionSnapshot }) {
  return <HomeScreen session={session} />;
}

function HistoryTab({ history }: { history: CallHistoryEntry[] }) {
  return <CallHistoryScreen history={history} />;
}

export default function App(): React.ReactElement {
  const [session, setSession] = useState<CallSessionSnapshot>(() =>
    getCallSessionSnapshot(),
  );
  const [callHistory, setCallHistory] = useState<CallHistoryEntry[]>([]);
  const prevSessionRef = useRef(session);

  useEffect(() => {
    configureCallSignaling({
      localPeerId: 'device-a',
      remotePeerId: 'device-b',
    });
    startCallService();
    const unsub = subscribeToCallSession(setSession);
    return () => {
      unsub();
      stopCallService();
    };
  }, []);

  // Track call endings to build history
  useEffect(() => {
    const prev = prevSessionRef.current;
    prevSessionRef.current = session;

    const wasActive =
      prev.state === CallState.Connected ||
      prev.state === CallState.Connecting ||
      prev.state === CallState.Ringing ||
      prev.state === CallState.Reconnecting;
    const isTerminal =
      session.state === CallState.Ended || session.state === CallState.Failed;

    if (wasActive && isTerminal && prev.callId) {
      setCallHistory((h) => [
        {
          callId: prev.callId,
          peerId: prev.peerId,
          direction: prev.direction,
          finalScore: prev.analysisScore,
          alertTriggered: prev.alertTriggered,
          endedAt: Date.now(),
        },
        ...h,
      ]);
    }
  }, [session]);

  const inCallUi = isCallSessionActiveForUi(session);

  if (inCallUi) {
    return (
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" />
        <ActiveCallScreen session={session} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <NavigationContainer>
        <Tab.Navigator
          screenOptions={{
            headerShown: false,
            tabBarStyle: {
              backgroundColor: '#111',
              borderTopColor: '#222',
            },
            tabBarActiveTintColor: '#4ade80',
            tabBarInactiveTintColor: '#666',
          }}>
          <Tab.Screen
            name="Home"
            options={{
              tabBarIcon: ({ color }) => (
                <Text style={{ color, fontSize: 20 }}>~</Text>
              ),
            }}>
            {() => <HomeTab session={session} />}
          </Tab.Screen>
          <Tab.Screen
            name="History"
            options={{
              tabBarIcon: ({ color }) => (
                <Text style={{ color, fontSize: 20 }}>+</Text>
              ),
            }}>
            {() => <HistoryTab history={callHistory} />}
          </Tab.Screen>
          <Tab.Screen
            name="Settings"
            component={SettingsScreen}
            options={{
              tabBarIcon: ({ color }) => (
                <Text style={{ color, fontSize: 20 }}>*</Text>
              ),
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
