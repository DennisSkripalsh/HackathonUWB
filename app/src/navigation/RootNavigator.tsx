/**
 * Root navigator: conditional Auth vs Main, with modal routes for the
 * incoming call + in-call screens. Light theme.
 */
import React, { useEffect, useRef } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  NavigationContainer,
  NavigationContainerRef,
  Theme,
} from '@react-navigation/native';
import { useSession } from '../state';
import { useCall } from '../state/call';
import {
  ArchiveDetailScreen,
  InCallScreen,
  IncomingCallScreen,
  LoginScreen,
} from '../ui/screens';
import { MainTabs } from './MainTabs';
import { palette } from '../theme';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  const handle = useSession(s => s.handle);
  const callState = useCall(s => s.state);
  const navRef = useRef<NavigationContainerRef<RootStackParamList>>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    if (callState === 'ringing') {
      nav.navigate('IncomingCall');
    } else if (callState === 'in_call') {
      nav.navigate('InCall');
    } else if (callState === 'idle') {
      const route = nav.getCurrentRoute();
      if (route?.name === 'IncomingCall' || route?.name === 'InCall') {
        nav.navigate('Main');
      }
    }
  }, [callState]);

  return (
    <NavigationContainer ref={navRef} theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {handle == null ? (
          <Stack.Screen
            name="Auth"
            component={LoginScreen}
            options={{ animation: 'fade' }}
          />
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen
              name="IncomingCall"
              component={IncomingCallScreen}
              options={{
                presentation: 'fullScreenModal',
                animation: 'slide_from_bottom',
              }}
            />
            <Stack.Screen
              name="InCall"
              component={InCallScreen}
              options={{
                presentation: 'fullScreenModal',
                animation: 'fade',
                gestureEnabled: false,
              }}
            />
            <Stack.Screen
              name="ArchiveDetail"
              component={ArchiveDetailScreen}
              options={{
                presentation: 'card',
                animation: 'slide_from_right',
              }}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const navTheme: Theme = {
  dark: false,
  colors: {
    primary: palette.accent[500],
    background: palette.surface[0],
    card: palette.surface[1],
    text: palette.text[0],
    border: palette.hairline,
    notification: palette.warn.hard,
  },
  fonts: {
    regular: { fontFamily: 'System', fontWeight: '400' },
    medium: { fontFamily: 'System', fontWeight: '500' },
    bold: { fontFamily: 'System', fontWeight: '700' },
    heavy: { fontFamily: 'System', fontWeight: '900' },
  },
};
