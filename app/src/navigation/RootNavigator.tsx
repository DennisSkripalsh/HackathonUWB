/**
 * Root navigator: conditional Auth vs Main, with modal routes for the
 * incoming call + in-call screens, the Scan modal, and the archive
 * subroutes pushed from the Archives hub.
 */
import React, { useEffect, useRef } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  NavigationContainer,
  NavigationContainerRef,
  StackActions,
  Theme,
} from '@react-navigation/native';
import { useSession } from '../state';
import { useCall } from '../state/call';
import {
  ArchiveCallsScreen,
  ArchiveDetailScreen,
  ArchiveImagesScreen,
  ArchiveVideosScreen,
  ArchiveWebsitesScreen,
  InCallScreen,
  IncomingCallScreen,
  LoginScreen,
  ScanScreenStub,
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
    const route = nav.getCurrentRoute();
    const cur = route?.name;

    if (callState === 'ringing') {
      // Don't push duplicate IncomingCall on top of itself.
      if (cur !== 'IncomingCall') {
        nav.navigate('IncomingCall');
      }
    } else if (callState === 'in_call') {
      // Replace IncomingCall in place — never stack InCall ON TOP of it.
      // Without replace, hang-up later only pops one modal and we get the
      // "home reappears under the call" / "call sits behind home" race.
      if (cur === 'IncomingCall') {
        nav.dispatch(StackActions.replace('InCall'));
      } else if (cur !== 'InCall') {
        nav.navigate('InCall');
      }
    } else if (callState === 'idle') {
      // Pop ALL call-lifecycle modals. navigate('Main') leaves the modals
      // mounted on top, which is what was producing the broken hang-up.
      if (cur === 'IncomingCall' || cur === 'InCall') {
        nav.dispatch(StackActions.popToTop());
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

            {/* Call lifecycle modals */}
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

            {/* Archive subroutes pushed from the Archives hub */}
            <Stack.Screen
              name="ArchiveVideos"
              component={ArchiveVideosScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ArchiveImages"
              component={ArchiveImagesScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ArchiveWebsites"
              component={ArchiveWebsitesScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ArchiveCalls"
              component={ArchiveCallsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ArchiveDetail"
              component={ArchiveDetailScreen}
              options={{
                presentation: 'card',
                animation: 'slide_from_right',
              }}
            />

            {/* Scan modal — opened from the elevated center tab button. */}
            <Stack.Screen
              name="Scan"
              component={ScanScreenStub}
              options={{
                presentation: 'fullScreenModal',
                animation: 'slide_from_bottom',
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
