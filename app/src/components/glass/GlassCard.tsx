/**
 * GlassCard — BlurSurface + padding + drop shadow.
 * Use for any "raised" surface (forms, panels, banners).
 */
import React, { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { elevation, spacing } from '../../theme';
import { BlurIntensity, BlurSurface } from './BlurSurface';

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: BlurIntensity;
  padding?: keyof typeof spacing;
  radius?: 'sm' | 'md' | 'lg' | 'xl';
  elevated?: boolean;
};

export function GlassCard({
  children,
  style,
  intensity = 'medium',
  padding = 'xl',
  radius = 'lg',
  elevated = true,
}: Props) {
  return (
    <View style={[elevated && elevation.md, style]}>
      <BlurSurface intensity={intensity} radius={radius}>
        <View style={{ padding: spacing[padding] }}>{children}</View>
      </BlurSurface>
    </View>
  );
}
