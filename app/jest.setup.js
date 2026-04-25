// Jest setup for React Native native-module mocks.
// Keeps basic render tests from crashing in Node.

import 'react-native-gesture-handler/jestSetup';

/* global jest */

// react-native-screens is a native optimization; in tests we can safely stub it.
jest.mock('react-native-screens', () => ({
  enableScreens: jest.fn(),
}));

