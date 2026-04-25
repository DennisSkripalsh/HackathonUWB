/**
 * Bottom tab navigator — Home, Archives, Settings.
 * Centered floating "island" tab bar with strong glass + heavy radius.
 */
import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { elevation, palette, spacing, typography } from '../theme';
import { BlurSurface } from '../components/glass';
import { Icon, type IconName } from '../components/Icon';
import {
  ArchivesScreen,
  HomeScreen,
  SettingsScreen,
} from '../ui/screens';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

const TAB_ICONS: Record<keyof MainTabParamList, IconName> = {
  Home: 'shield',
  Archives: 'archive',
  Settings: 'settings',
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
  // TODO(audit): React Navigation requires option callbacks here for route-aware
  // icons/background; keep as-is unless we move to a custom tabBar component.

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
          <Icon name={TAB_ICONS[route.name]} size={22} color={color} />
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
  label: {
    ...typography.micro,
    fontSize: 10,
    marginTop: 1,
  },
});
