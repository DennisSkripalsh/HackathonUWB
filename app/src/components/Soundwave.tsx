/**
 * Soundwave — vertical EQ-style live audio visualization.
 *
 * Three stacked layers (front sharp, mid soft, back ghost) of
 * center-mirrored bars. Tints by tier:
 *   none → accent blue
 *   soft → amber
 *   hard → red
 *
 * Today: driven by an internal random walk so it looks alive.
 * Day 2: replace the internal driver with amplitude samples streamed
 *        from the WebRTC remote audio track via the Swift bridge.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import { palette } from '../theme';
import type { WarningTier } from '../state';

type Props = {
  tier?: WarningTier;
  height?: number;
  width?: number;
  barCount?: number;
};

const tierColors = (tier: WarningTier) => {
  switch (tier) {
    case 'hard':
      return {
        front: palette.warn.hard,
        mid: 'rgba(208, 74, 63, 0.55)',
        back: 'rgba(208, 74, 63, 0.22)',
      };
    case 'soft':
      return {
        front: palette.warn.soft,
        mid: 'rgba(228, 176, 74, 0.55)',
        back: 'rgba(228, 176, 74, 0.20)',
      };
    default:
      return {
        front: palette.accent[500],
        mid: 'rgba(14, 70, 163, 0.40)',
        back: 'rgba(14, 70, 163, 0.16)',
      };
  }
};

export function Soundwave({
  tier = 'none',
  height = 64,
  width,
  barCount = 28,
}: Props) {
  // Center-mirrored amplitude profile (bell-curve so middle bars peak higher).
  const profile = useMemo(() => {
    const mid = (barCount - 1) / 2;
    return Array.from({ length: barCount }, (_, i) => {
      const dist = Math.abs(i - mid) / mid;
      return Math.max(0.18, 1 - Math.pow(dist, 1.2));
    });
  }, [barCount]);

  const animVals = useRef<Animated.Value[]>([]);
  // Re-create when bar count changes.
  if (animVals.current.length !== barCount) {
    animVals.current = Array.from(
      { length: barCount },
      () => new Animated.Value(0.3),
    );
  }

  useEffect(() => {
    const tickInterval = 90;
    const id = setInterval(() => {
      animVals.current.forEach((v, i) => {
        const target = Math.max(
          0.05,
          Math.min(1, profile[i] * (0.55 + Math.random() * 0.55)),
        );
        Animated.timing(v, {
          toValue: target,
          duration: tickInterval * 1.4,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }).start();
      });
    }, tickInterval);
    return () => clearInterval(id);
  }, [profile]);

  const colors = tierColors(tier);

  // Bar geometry — adapt to width if provided.
  const barWidth = 4;
  const barGap = 4;
  const computedWidth = width ?? barCount * (barWidth + barGap);

  return (
    <View style={[styles.wrap, { height, width: computedWidth }]}>
      <Layer
        animVals={animVals.current}
        color={colors.back}
        scale={1.0}
        maxHeight={height}
        barWidth={barWidth}
        barGap={barGap}
      />
      <Layer
        animVals={animVals.current}
        color={colors.mid}
        scale={0.78}
        maxHeight={height}
        barWidth={barWidth}
        barGap={barGap}
      />
      <Layer
        animVals={animVals.current}
        color={colors.front}
        scale={0.55}
        maxHeight={height}
        barWidth={barWidth}
        barGap={barGap}
      />
    </View>
  );
}

function Layer({
  animVals,
  color,
  scale,
  maxHeight,
  barWidth,
  barGap,
}: {
  animVals: Animated.Value[];
  color: string;
  scale: number;
  maxHeight: number;
  barWidth: number;
  barGap: number;
}) {
  return (
    <View style={styles.layer}>
      {animVals.map((v, i) => (
        <Animated.View
          key={i}
          style={{
            width: barWidth,
            marginHorizontal: barGap / 2,
            height: v.interpolate({
              inputRange: [0, 1],
              outputRange: [4, maxHeight * scale],
            }),
            backgroundColor: color,
            borderRadius: barWidth / 2,
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  layer: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
  },
});
