/**
 * GlassCircle — large circular Liquid Glass surface.
 *
 * Structure (outer → inner):
 *   1. Outer expanding pulse ring (ambient animation)
 *   2. Soft glow halo (subtle accent-color bloom)
 *   3. Shadow + breath wrapper (drop shadow + breathing scale)
 *   4. Hard circular clip — overflow:hidden + borderRadius:size/2.
 *      A solid translucent fill on Android, real BlurView on iOS.
 *      Either way, rendering bounded to a perfect circle.
 *   5. Children (the soundwave + readouts)
 *   6. Border ring overlay drawn OUTSIDE the clip — keeps the stroke
 *      perfectly round (Android sometimes polygonalizes thick borders
 *      on heavily-rounded views, so we draw it as a separate element).
 */
import React, { ReactNode, useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { elevation, palette } from '../../theme';

const isIOS = Platform.OS === 'ios';

type Props = {
  size: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Hex / rgba accent color for the pulse ring + glow. */
  glowColor?: string;
  /** Whether the disk subtly breathes. Default: true. */
  pulse?: boolean;
};

export function GlassCircle({
  size,
  children,
  style,
  glowColor = palette.accent[500],
  pulse = true,
}: Props) {
  const breath = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!pulse) return;
    const breathLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    const ringLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(ring, {
          toValue: 1,
          duration: 2800,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(ring, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    breathLoop.start();
    ringLoop.start();
    return () => {
      breathLoop.stop();
      ringLoop.stop();
    };
  }, [breath, ring, pulse]);

  const breathScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.025],
  });
  const ringScale = ring.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.18],
  });
  const ringOpacity = ring.interpolate({
    inputRange: [0, 1],
    outputRange: [0.4, 0],
  });

  const halfSize = size / 2;
  const fillColor = 'rgba(255, 255, 255, 0.88)';

  return (
    <View style={[styles.wrap, { width: size, height: size }, style]}>
      {/* 1. Outer expanding pulse ring */}
      <Animated.View
        style={[
          styles.pulseRing,
          {
            width: size,
            height: size,
            borderRadius: halfSize,
            borderColor: glowColor,
            transform: [{ scale: ringScale }],
            opacity: ringOpacity,
          },
        ]}
      />

      {/* 2. Soft accent glow halo */}
      <View
        style={[
          styles.glow,
          {
            width: size * 1.06,
            height: size * 1.06,
            borderRadius: (size * 1.06) / 2,
            backgroundColor: glowColor,
          },
        ]}
      />

      {/* 3. Shadow + breath wrapper */}
      <Animated.View
        style={[
          styles.diskWrap,
          {
            width: size,
            height: size,
            borderRadius: halfSize,
            transform: [{ scale: breathScale }],
            ...elevation.lg,
          },
        ]}
      >
        {/* 4. Hard circular clip with solid fill */}
        <View
          style={{
            width: size,
            height: size,
            borderRadius: halfSize,
            overflow: 'hidden',
            backgroundColor: fillColor,
          }}
        >
          {/* iOS gets the real BlurView on top of the fill */}
          {isIOS && (
            <BlurView
              style={[StyleSheet.absoluteFillObject, { borderRadius: halfSize }]}
              blurType="light"
              blurAmount={50}
              reducedTransparencyFallbackColor={fillColor}
            />
          )}
          {/* 5. Children */}
          <View style={styles.contentLayer}>{children}</View>
        </View>

        {/* 6. Border ring drawn OUTSIDE the clip so the stroke stays round */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: halfSize,
            borderWidth: 1.5,
            borderColor: 'rgba(255, 255, 255, 0.65)',
          }}
        />
        {/* Subtle inner accent ring for extra glassy depth */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 6,
            left: 6,
            width: size - 12,
            height: size - 12,
            borderRadius: (size - 12) / 2,
            borderWidth: 1,
            borderColor: 'rgba(14, 70, 163, 0.10)',
          }}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  glow: {
    position: 'absolute',
    opacity: 0.06,
  },
  diskWrap: {
    position: 'absolute',
  },
  contentLayer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
