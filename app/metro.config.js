const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Extra blockList entries handle a Windows-without-Watchman edge case:
 * Metro's fallback file watcher can race with Gradle codegen output dirs
 * that flicker in/out during native builds. Blocking those paths keeps the
 * watcher stable. Harmless on macOS — Watchman doesn't see them anyway.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const escape = p =>
  p.replace(/[/\\]/g, '[/\\\\]').replace(/[.+?^${}()|[\]]/g, '\\$&');

const blocked = [
  /[\\/]node_modules[\\/].+[\\/]android[\\/]build[\\/].*/,
  /[\\/]node_modules[\\/].+[\\/]ios[\\/]build[\\/].*/,
  new RegExp(`^${escape(path.resolve(__dirname, 'android', 'build'))}.*`),
  new RegExp(`^${escape(path.resolve(__dirname, 'android', 'app', 'build'))}.*`),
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
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
