import React, { useEffect } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Text } from 'react-native';

import { CallProvider, useCall } from './src/context/CallContext';
import { HomeScreen } from './src/screens/HomeScreen';
import { CallHistoryScreen } from './src/screens/CallHistoryScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { callService } from './src/services/callService';

const Tab = createBottomTabNavigator();

function AppContent() {
  const isDarkMode = useColorScheme() === 'dark';
  const { dispatch } = useCall();

  useEffect(() => {
    callService.init(dispatch);
    return () => callService.teardown();
  }, [dispatch]);

  return (
    <>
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
            component={HomeScreen}
            options={{
              tabBarIcon: ({ color }) => (
                <Text style={{ color, fontSize: 20 }}>~</Text>
              ),
            }}
          />
          <Tab.Screen
            name="History"
            component={CallHistoryScreen}
            options={{
              tabBarIcon: ({ color }) => (
                <Text style={{ color, fontSize: 20 }}>+</Text>
              ),
            }}
          />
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
    </>
  );
}

function App() {
  return (
    <SafeAreaProvider>
      <CallProvider>
        <AppContent />
      </CallProvider>
    </SafeAreaProvider>
  );
}

export default App;
