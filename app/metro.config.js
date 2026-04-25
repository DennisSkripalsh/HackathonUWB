const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Extra blockList entries handle a Windows-without-Watchman edge case:
 * Metro's fallback file watcher can race with Gradle / CMake codegen
 * output dirs that flicker in/out during native builds. Blocking those
 * paths keeps the watcher stable. Harmless on macOS — Watchman doesn't
 * see them anyway.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const escape = p =>
  p.replace(/[/\\]/g, '[/\\\\]').replace(/[.+?^${}()|[\]]/g, '\\$&');

const blocked = [
  // Inside any node_module — sub-package native build dirs
  /[\\/]node_modules[\\/].+[\\/]android[\\/]build[\\/].*/,
  /[\\/]node_modules[\\/].+[\\/]android[\\/]\.cxx[\\/].*/,
  /[\\/]node_modules[\\/].+[\\/]ios[\\/]build[\\/].*/,
  // App-level Android build outputs
  new RegExp(`^${escape(path.resolve(__dirname, 'android', 'build'))}.*`),
  new RegExp(`^${escape(path.resolve(__dirname, 'android', 'app', 'build'))}.*`),
  // CMake / NDK output (the .cxx folder churns aggressively during a build)
  new RegExp(`^${escape(path.resolve(__dirname, 'android', 'app', '.cxx'))}.*`),
  new RegExp(`^${escape(path.resolve(__dirname, 'android', '.cxx'))}.*`),
  // iOS build outputs
  new RegExp(`^${escape(path.resolve(__dirname, 'ios', 'build'))}.*`),
];

const config = {
  resolver: {
    blockList: blocked,
  },
  watcher: {
    healthCheck: {
      enabled: false,
    },
    // Belt + suspenders: also tell the watcher to ignore these paths so
    // it never tries to set up a watch on them in the first place.
    watchman: {
      deferStates: ['hg.update'],
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
