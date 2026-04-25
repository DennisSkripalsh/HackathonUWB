/**
 * @format
 */

// Polyfill global URL with a spec-compliant implementation BEFORE anything
// else runs — Supabase's RealtimeClient mutates URL.protocol, which RN's
// built-in URL exposes only as a getter and would otherwise throw.
import 'react-native-url-polyfill/auto';
import { TextDecoder, TextEncoder } from 'text-encoding';
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = TextDecoder;
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = TextEncoder;

// Must be very early — sets up gesture handler native module bindings.
import 'react-native-gesture-handler';

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
