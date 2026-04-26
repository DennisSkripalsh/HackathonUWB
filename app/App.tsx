/**
 * Hestia — root app component.
 *
 * Wraps the navigator in SafeAreaProvider + GestureHandlerRootView
 * and mounts the callBridge so teammates' callService stays running
 * for the entire signed-in session and feeds CallSessionSnapshot
 * updates into our zustand stores.
 */
import React from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from './src/navigation';
import { useCallBridge } from './src/state';
import { HiddenDemoAudioPlayer } from './src/components/HiddenDemoAudioPlayer';
import { palette } from './src/theme';

function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
        <CallBridgeMount />
        <HiddenDemoAudioPlayer />
        <RootNavigator />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Tiny invisible mount-point so the bridge hook lives inside the tree
 * (and inside SafeAreaProvider) without polluting RootNavigator with
 * cross-cutting service plumbing.
 */
function CallBridgeMount() {
  useCallBridge();
  return null;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.surface[0],
  },
});

export default App;
