/**
 * Avatar — shows caller initials in a colored circle.
 * Falls back to a person silhouette for unknown callers.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { palette, typography } from '../theme';
import { Icon } from './Icon';

type Props = {
  name?: string;
  size?: number;
  borderColor?: string;
};

function getInitials(name?: string): string | null {
  if (!name) return null;
  const cleaned = name.replace(/[^a-zA-Z\s]/g, '').trim();
  if (!cleaned) return null;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return parts[0].substring(0, 2).toUpperCase();
}

export function Avatar({ name, size = 44, borderColor }: Props) {
  const initials = getInitials(name);
  const fontSize = size * 0.36;
  const borderW = size >= 60 ? 2 : 1.5;

  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: borderColor ?? palette.surface[3],
          borderWidth: borderW,
        },
      ]}
    >
      {initials ? (
        <Text
          style={[
            styles.initials,
            { fontSize, lineHeight: fontSize * 1.2 },
          ]}
        >
          {initials}
        </Text>
      ) : (
        <Icon name="person" size={size * 0.48} color={palette.text[2]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    backgroundColor: palette.surface[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    ...typography.bodyStrong,
    color: palette.text[1],
    letterSpacing: 0.5,
  },
});
