/**
 * Icon — simple View-based icons for a polished look without dependencies.
 * Each icon is drawn with basic Views/borders so they render crisp on iOS.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

type Props = {
  name: IconName;
  size?: number;
  color?: string;
};

export type IconName =
  | 'shield'
  | 'archive'
  | 'settings'
  | 'phone'
  | 'phone-end'
  | 'mic-off'
  | 'keypad'
  | 'speaker'
  | 'person'
  | 'video'
  | 'plus'
  | 'chevron-left'
  | 'close';

export function Icon({ name, size = 24, color = '#000' }: Props) {
  switch (name) {
    case 'shield':
      return <ShieldIcon size={size} color={color} />;
    case 'archive':
      return <ArchiveIcon size={size} color={color} />;
    case 'settings':
      return <SettingsIcon size={size} color={color} />;
    case 'phone':
      return <PhoneIcon size={size} color={color} />;
    case 'phone-end':
      return <PhoneEndIcon size={size} color={color} />;
    case 'mic-off':
      return <MicOffIcon size={size} color={color} />;
    case 'keypad':
      return <KeypadIcon size={size} color={color} />;
    case 'speaker':
      return <SpeakerIcon size={size} color={color} />;
    case 'person':
      return <PersonIcon size={size} color={color} />;
    case 'video':
      return <VideoIcon size={size} color={color} />;
    case 'plus':
      return <PlusIcon size={size} color={color} />;
    case 'chevron-left':
      return <ChevronLeftIcon size={size} color={color} />;
    case 'close':
      return <CloseIcon size={size} color={color} />;
    default:
      return null;
  }
}

type IconProps = { size: number; color: string };

function ShieldIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.7,
          height: s * 0.8,
          borderWidth: 2,
          borderColor: color,
          borderRadius: s * 0.12,
          borderBottomLeftRadius: s * 0.35,
          borderBottomRightRadius: s * 0.35,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: s * 0.18,
            height: s * 0.18,
            borderRadius: s * 0.09,
            backgroundColor: color,
          }}
        />
      </View>
    </View>
  );
}

function ArchiveIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.7,
          height: s * 0.2,
          backgroundColor: color,
          borderRadius: s * 0.06,
          marginBottom: s * 0.04,
        }}
      />
      <View
        style={{
          width: s * 0.58,
          height: s * 0.42,
          borderWidth: 2,
          borderColor: color,
          borderTopWidth: 0,
          borderBottomLeftRadius: s * 0.08,
          borderBottomRightRadius: s * 0.08,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: s * 0.22,
            height: 2,
            backgroundColor: color,
            borderRadius: 1,
          }}
        />
      </View>
    </View>
  );
}

function SettingsIcon({ size, color }: IconProps) {
  const s = size;
  const barH = 2;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center', gap: s * 0.14 }}>
      {[0.35, 0.6, 0.45].map((pos, i) => (
        <View key={i} style={{ width: s * 0.65, height: barH, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: pos, height: barH, backgroundColor: color, borderRadius: 1 }} />
          <View
            style={{
              width: s * 0.2,
              height: s * 0.2,
              borderRadius: s * 0.1,
              borderWidth: 2,
              borderColor: color,
              marginHorizontal: -s * 0.02,
            }}
          />
          <View style={{ flex: 1 - pos, height: barH, backgroundColor: color, borderRadius: 1 }} />
        </View>
      ))}
    </View>
  );
}

function PhoneIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.6,
          height: s * 0.24,
          backgroundColor: color,
          borderRadius: s * 0.12,
          transform: [{ rotate: '135deg' }],
        }}
      />
    </View>
  );
}

function PhoneEndIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.6,
          height: s * 0.24,
          backgroundColor: color,
          borderRadius: s * 0.12,
          transform: [{ rotate: '0deg' }],
        }}
      />
    </View>
  );
}

function MicOffIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.28,
          height: s * 0.45,
          borderWidth: 2,
          borderColor: color,
          borderRadius: s * 0.14,
        }}
      />
      <View
        style={{
          width: s * 0.42,
          height: s * 0.25,
          borderWidth: 2,
          borderColor: color,
          borderTopWidth: 0,
          borderBottomLeftRadius: s * 0.21,
          borderBottomRightRadius: s * 0.21,
          marginTop: -s * 0.1,
        }}
      />
      {/* Slash line */}
      <View
        style={{
          position: 'absolute',
          width: 2,
          height: s * 0.75,
          backgroundColor: color,
          borderRadius: 1,
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
}

function KeypadIcon({ size, color }: IconProps) {
  const s = size;
  const dotSize = s * 0.14;
  const gap = s * 0.09;
  return (
    <View
      style={{
        width: s,
        height: s,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: dotSize * 3 + gap * 2, gap }}>
        {Array.from({ length: 9 }).map((_, i) => (
          <View
            key={i}
            style={{
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: color,
            }}
          />
        ))}
      </View>
    </View>
  );
}

function SpeakerIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}>
      <View
        style={{
          width: s * 0.16,
          height: s * 0.26,
          backgroundColor: color,
          borderRadius: 1,
        }}
      />
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: s * 0.18,
          borderTopWidth: s * 0.2,
          borderBottomWidth: s * 0.2,
          borderLeftColor: color,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
        }}
      />
      <View style={{ marginLeft: s * 0.06, gap: s * 0.02 }}>
        {[s * 0.26, s * 0.4].map((h, i) => (
          <View
            key={i}
            style={{
              position: 'absolute',
              width: s * 0.08,
              height: h,
              borderWidth: 1.5,
              borderColor: color,
              borderLeftWidth: 0,
              borderTopRightRadius: h,
              borderBottomRightRadius: h,
              top: -(h / 2),
              left: i * s * 0.1,
            }}
          />
        ))}
      </View>
    </View>
  );
}

function PersonIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.3,
          height: s * 0.3,
          borderRadius: s * 0.15,
          backgroundColor: color,
          marginBottom: s * 0.06,
        }}
      />
      <View
        style={{
          width: s * 0.5,
          height: s * 0.24,
          backgroundColor: color,
          borderTopLeftRadius: s * 0.25,
          borderTopRightRadius: s * 0.25,
        }}
      />
    </View>
  );
}

function VideoIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}>
      <View
        style={{
          width: s * 0.42,
          height: s * 0.34,
          borderWidth: 2,
          borderColor: color,
          borderRadius: s * 0.06,
        }}
      />
      <View
        style={{
          width: 0,
          height: 0,
          marginLeft: s * 0.02,
          borderLeftWidth: s * 0.16,
          borderTopWidth: s * 0.1,
          borderBottomWidth: s * 0.1,
          borderLeftColor: color,
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
        }}
      />
    </View>
  );
}

function PlusIcon({ size, color }: IconProps) {
  const s = size;
  const thick = 2.5;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: s * 0.5, height: thick, backgroundColor: color, borderRadius: 1, position: 'absolute' }} />
      <View style={{ width: thick, height: s * 0.5, backgroundColor: color, borderRadius: 1, position: 'absolute' }} />
    </View>
  );
}

function ChevronLeftIcon({ size, color }: IconProps) {
  const s = size;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: s * 0.32,
          height: s * 0.32,
          borderLeftWidth: 2.5,
          borderBottomWidth: 2.5,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
          marginLeft: s * 0.1,
        }}
      />
    </View>
  );
}

function CloseIcon({ size, color }: IconProps) {
  const s = size;
  const thick = 2.5;
  const len = s * 0.45;
  return (
    <View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: len,
          height: thick,
          backgroundColor: color,
          borderRadius: 1,
          position: 'absolute',
          transform: [{ rotate: '45deg' }],
        }}
      />
      <View
        style={{
          width: len,
          height: thick,
          backgroundColor: color,
          borderRadius: 1,
          position: 'absolute',
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
}
