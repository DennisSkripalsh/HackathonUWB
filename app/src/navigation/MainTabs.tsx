/**
 * Bottom tab navigator — Home, Archives, Settings.
 * Centered floating "island" tab bar with strong glass + heavy radius.
 *
 * Centering uses real runtime screen width so the bar sits exactly
 * centered regardless of device size and React Navigation's outer wrapper.
 */
import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { elevation, palette, radii, spacing, typography } from '../theme';
import { BlurSurface } from '../components/glass';
import {
  ArchivesScreen,
  HomeScreen,
  SettingsScreen,
} from '../ui/screens';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

const TAB_GLYPHS: Record<keyof MainTabParamList, string> = {
  Home: '◇',
  Archives: '☰',
  Settings: '⚙',
};

const ISLAND_HEIGHT = 64;
const ISLAND_MAX_WIDTH = 300;
const ISLAND_SIDE_INSET = 32;

export function MainTabs() {
  const { width: screenWidth } = useWindowDimensions();
  const islandWidth = Math.min(
    ISLAND_MAX_WIDTH,
    screenWidth - ISLAND_SIDE_INSET * 2,
  );
  const islandLeft = (screenWidth - islandWidth) / 2;

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarShowLabel: true,
        tabBarStyle: {
          position: 'absolute',
          bottom: spacing.xl,
          left: islandLeft,
          width: islandWidth,
          height: ISLAND_HEIGHT,
          borderRadius: ISLAND_HEIGHT / 2,
          borderTopWidth: 0,
          paddingHorizontal: spacing.sm,
          paddingTop: spacing.xs,
          paddingBottom: spacing.xs,
          backgroundColor: 'transparent',
          overflow: 'visible',
          ...elevation.lg,
        },
        tabBarItemStyle: styles.tabItem,
        tabBarBackground: () => (
          <View style={StyleSheet.absoluteFill}>
            <BlurSurface
              intensity="heavy"
              radius={ISLAND_HEIGHT / 2}
              tone="light"
              bordered
              style={[
                StyleSheet.absoluteFill,
                {
                  borderRadius: ISLAND_HEIGHT / 2,
                  borderColor: palette.glassEdge,
                  borderWidth: 1,
                },
              ]}
            />
          </View>
        ),
        tabBarActiveTintColor: palette.accent[500],
        tabBarInactiveTintColor: palette.text[2],
        tabBarLabelStyle: styles.label,
        tabBarIcon: ({ color }) => (
          <Text style={[styles.glyph, { color }]}>{TAB_GLYPHS[route.name]}</Text>
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Archives" component={ArchivesScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  tabItem: {
    height: '100%',
    paddingVertical: spacing.xs,
  },
  glyph: {
    fontSize: 22,
    lineHeight: 24,
  },
  label: {
    ...typography.micro,
    fontSize: 10,
    marginTop: 1,
  },
});
