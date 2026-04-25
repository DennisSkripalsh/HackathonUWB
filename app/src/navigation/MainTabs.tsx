/**
 * Bottom tab navigator with a fully custom tab bar.
 *
 * 5 destinations in this order:
 *   Home · Archives · [Scan center button] · Safety · Settings
 *
 * The Scan slot is intercepted: tapping it doesn't switch tab — it opens
 * the Scan modal in the root stack.
 *
 * Swipe between non-Scan tabs is handled by a horizontal Pan gesture on
 * the tab bar wrapper.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
} from 'react-native-gesture-handler';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BlurSurface } from '../components/glass';
import {
  ArchivesScreen,
  HomeScreen,
  SafetyScreen,
  ScanScreenStub,
  SettingsScreen,
} from '../ui/screens';
import { elevation, palette, spacing, typography } from '../theme';
import {
  HouseIcon,
  FolderIcon,
  PlusIcon,
  ShieldIcon,
  GearIcon,
} from '../components/icons';
import { TAB_ORDER, type MainTabParamList, type RootStackParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

export function MainTabs() {
  return (
    <Tab.Navigator
      tabBar={props => <CustomTabBar {...props} />}
      screenOptions={{ headerShown: false }}
      initialRouteName="Home"
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Archives" component={ArchivesScreen} />
      <Tab.Screen name="Scan" component={ScanScreenStub} />
      <Tab.Screen name="Safety" component={SafetyScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Custom tab bar
// ─────────────────────────────────────────────────────────────────────────

const ISLAND_HEIGHT = 64;
const ISLAND_MAX_WIDTH = 360;
const ISLAND_SIDE_INSET = 16;
const SCAN_LIFT = 14;

function CustomTabBar({ state, navigation }: BottomTabBarProps) {
  const { width: screenWidth } = useWindowDimensions();
  const islandWidth = Math.min(
    ISLAND_MAX_WIDTH,
    screenWidth - ISLAND_SIDE_INSET * 2,
  );

  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const panGesture = Gesture.Pan()
    .activeOffsetX([-20, 20])
    .failOffsetY([-15, 15])
    .onEnd(e => {
      if (Math.abs(e.translationX) < 60) return;
      const swipeable: ReadonlyArray<keyof MainTabParamList> = [
        'Home',
        'Archives',
        'Safety',
        'Settings',
      ];
      const currentName = state.routes[state.index].name as keyof MainTabParamList;
      const idx = swipeable.indexOf(currentName);
      if (idx === -1) return;
      const next =
        e.translationX < 0
          ? swipeable[Math.min(idx + 1, swipeable.length - 1)]
          : swipeable[Math.max(idx - 1, 0)];
      if (next !== currentName) {
        navigation.navigate(next as never);
      }
    });

  return (
    <GestureDetector gesture={panGesture}>
      <View style={styles.barAnchor} pointerEvents="box-none">
        <View style={[styles.island, { width: islandWidth }, elevation.lg]}>
          <BlurSurface
            intensity="heavy"
            radius={ISLAND_HEIGHT / 2}
            tone="light"
            bordered
            style={[
              StyleSheet.absoluteFillObject,
              {
                borderRadius: ISLAND_HEIGHT / 2,
                borderColor: palette.glassEdge,
                borderWidth: 1,
              },
            ]}
          />
          <View style={styles.row}>
            {TAB_ORDER.map(name => {
              const routeIdx = state.routes.findIndex(r => r.name === name);
              const isFocused = state.index === routeIdx;

              if (name === 'Scan') {
                return (
                  <ScanCenterButton
                    key={name}
                    onPress={() => rootNav.navigate('Scan')}
                  />
                );
              }

              return (
                <TabItem
                  key={name}
                  name={name as Exclude<keyof MainTabParamList, 'Scan'>}
                  focused={isFocused}
                  onPress={() => {
                    const event = navigation.emit({
                      type: 'tabPress',
                      target: state.routes[routeIdx]?.key,
                      canPreventDefault: true,
                    });
                    if (!isFocused && !event.defaultPrevented) {
                      navigation.navigate(name as never);
                    }
                  }}
                />
              );
            })}
          </View>
        </View>
      </View>
    </GestureDetector>
  );
}

const TAB_LABELS: Record<Exclude<keyof MainTabParamList, 'Scan'>, string> = {
  Home: 'Home',
  Archives: 'Archives',
  Safety: 'Safety',
  Settings: 'Settings',
};

function TabItem({
  name,
  focused,
  onPress,
}: {
  name: Exclude<keyof MainTabParamList, 'Scan'>;
  focused: boolean;
  onPress: () => void;
}) {
  // Press-only animation (transform/opacity → safe with native driver on Fabric).
  // Active color is just plain conditional — no animated interpolation
  // because Fabric/Bridgeless rejects color tweens with useNativeDriver:false
  // ("cannot add a new property" on frozen Animated nodes).
  const pressAnim = useRef(new Animated.Value(1)).current;
  const color = focused ? palette.accent[500] : palette.text[2];

  const Icon =
    name === 'Home'
      ? HouseIcon
      : name === 'Archives'
        ? FolderIcon
        : name === 'Safety'
          ? ShieldIcon
          : GearIcon;

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() =>
        Animated.spring(pressAnim, {
          toValue: 0.88,
          friction: 5,
          useNativeDriver: true,
        }).start()
      }
      onPressOut={() =>
        Animated.spring(pressAnim, {
          toValue: 1,
          friction: 5,
          useNativeDriver: true,
        }).start()
      }
      style={styles.itemPressable}
      hitSlop={6}
    >
      <Animated.View
        style={[styles.itemInner, { transform: [{ scale: pressAnim }] }]}
      >
        <Icon color={color} size={20} />
        <Text style={[styles.itemLabel, { color }]}>{TAB_LABELS[name]}</Text>
      </Animated.View>
    </Pressable>
  );
}

function ScanCenterButton({ onPress }: { onPress: () => void }) {
  const pressAnim = useRef(new Animated.Value(1)).current;
  const breath = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breath]);

  const breathScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.04],
  });

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() =>
        Animated.spring(pressAnim, {
          toValue: 0.92,
          friction: 5,
          useNativeDriver: true,
        }).start()
      }
      onPressOut={() =>
        Animated.spring(pressAnim, {
          toValue: 1,
          friction: 5,
          useNativeDriver: true,
        }).start()
      }
      style={styles.scanWrap}
      hitSlop={10}
    >
      <Animated.View
        style={[
          styles.scanCircle,
          elevation.lg,
          { transform: [{ scale: pressAnim }, { scale: breathScale }] },
        ]}
      >
        <PlusIcon color="#FFFFFF" size={28} />
      </Animated.View>
      <Text style={styles.scanLabel}>Scan</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  barAnchor: {
    position: 'absolute',
    bottom: spacing.lg,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  island: {
    height: ISLAND_HEIGHT,
    borderRadius: ISLAND_HEIGHT / 2,
    paddingHorizontal: spacing.sm,
    overflow: 'visible',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  itemPressable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  itemInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  itemLabel: {
    ...typography.micro,
    fontSize: 10,
    fontWeight: '600',
  },
  scanWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette.accent[500],
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -SCAN_LIFT,
    borderWidth: 3,
    borderColor: palette.surface[0],
  },
  scanLabel: {
    ...typography.micro,
    fontSize: 10,
    fontWeight: '700',
    color: palette.accent[500],
    marginTop: 4,
  },
});
