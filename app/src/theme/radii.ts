/**
 * Border radii. Hestia leans heavily rounded per spec.
 */
export const radii = {
  none: 0,
  sm: 12,
  md: 20,
  lg: 28,
  xl: 36,
  pill: 999,
} as const;

export type Radii = typeof radii;
