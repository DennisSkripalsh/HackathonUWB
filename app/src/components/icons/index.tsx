/**
 * Tiny icon set drawn with View elements.
 * No new native deps. Each icon takes a `color` and a `size` (default 20).
 *
 * If we later install react-native-svg or vector-icons, swap the bodies
 * out — call sites stay the same.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

type IconProps = {
  color: string;
  size?: number;
};

const DEFAULT_SIZE = 20;

// ─── House ───
// A roof triangle on top + a square body underneath.
export function HouseIcon({ color, size = DEFAULT_SIZE }: IconProps) {
  const roofW = size;
  const roofH = size * 0.5;
  const bodyW = size * 0.78;
  const bodyH = size * 0.46;
  const doorW = size * 0.18;
  const doorH = size * 0.26;
  return (
    <View style={[styles.iconWrap, { width: size, height: size }]}>
      {/* Roof */}
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: roofW / 2,
          borderRightWidth: roofW / 2,
          borderBottomWidth: roofH,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderBottomColor: color,
        }}
      />
      {/* Body */}
      <View
        style={{
          width: bodyW,
          height: bodyH,
          backgroundColor: color,
          borderBottomLeftRadius: 1,
          borderBottomRightRadius: 1,
          alignItems: 'center',
          justifyContent: 'flex-end',
        }}
      >
        {/* Door cutout */}
        <View
          style={{
            width: doorW,
            height: doorH,
            backgroundColor: 'transparent',
            borderTopLeftRadius: doorW / 2,
            borderTopRightRadius: doorW / 2,
            borderTopWidth: doorH,
            borderTopColor: 'rgba(255,255,255,1)',
            opacity: 0.0001, // invisible — we use background trick instead
          }}
        />
      </View>
    </View>
  );
}

// ─── Folder (Archives) ───
export function FolderIcon({ color, size = DEFAULT_SIZE }: IconProps) {
  const w = size * 0.92;
  const tabW = size * 0.4;
  const tabH = size * 0.16;
  const bodyH = size * 0.6;
  return (
    <View style={[styles.iconWrap, { width: size, height: size }]}>
      <View style={{ width: w, alignItems: 'flex-start' }}>
        <View
          style={{
            width: tabW,
            height: tabH,
            backgroundColor: color,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 4,
          }}
        />
        <View
          style={{
            width: w,
            height: bodyH,
            backgroundColor: color,
            borderRadius: 3,
            borderTopLeftRadius: 0,
          }}
        />
      </View>
    </View>
  );
}

// ─── Plus (Scan) ───
export function PlusIcon({ color, size = DEFAULT_SIZE }: IconProps) {
  const arm = size * 0.7;
  const thickness = size * 0.14;
  return (
    <View style={[styles.iconWrap, { width: size, height: size }]}>
      <View
        style={{
          position: 'absolute',
          width: arm,
          height: thickness,
          backgroundColor: color,
          borderRadius: thickness / 2,
        }}
      />
      <View
        style={{
          position: 'absolute',
          width: thickness,
          height: arm,
          backgroundColor: color,
          borderRadius: thickness / 2,
        }}
      />
    </View>
  );
}

// ─── Shield (Safety) ───
export function ShieldIcon({ color, size = DEFAULT_SIZE }: IconProps) {
  return (
    <View style={[styles.iconWrap, { width: size, height: size }]}>
      <View
        style={{
          width: size * 0.78,
          height: size * 0.92,
          backgroundColor: color,
          borderTopLeftRadius: size * 0.18,
          borderTopRightRadius: size * 0.18,
          borderBottomLeftRadius: size * 0.5,
          borderBottomRightRadius: size * 0.5,
          // Slight pinch at the bottom point
          transform: [{ scaleY: 1 }],
        }}
      />
    </View>
  );
}

// ─── Gear (Settings) ───
export function GearIcon({ color, size = DEFAULT_SIZE }: IconProps) {
  // Approximation: a circle with eight small notches. We fake it with
  // a circle inside a rotated square crown.
  const ring = size * 0.74;
  const innerHole = size * 0.30;
  const tooth = size * 0.18;
  return (
    <View style={[styles.iconWrap, { width: size, height: size }]}>
      {/* Crown of teeth */}
      {[0, 45, 90, 135].map(angle => (
        <View
          key={angle}
          style={{
            position: 'absolute',
            width: size * 0.92,
            height: tooth,
            backgroundColor: color,
            borderRadius: 2,
            transform: [{ rotate: `${angle}deg` }],
          }}
        />
      ))}
      {/* Body */}
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          backgroundColor: color,
        }}
      />
      {/* Hole */}
      <View
        style={{
          position: 'absolute',
          width: innerHole,
          height: innerHole,
          borderRadius: innerHole / 2,
          backgroundColor: '#FFFFFF',
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
