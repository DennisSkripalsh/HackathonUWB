/**
 * Hestia color tokens — light theme.
 * Royal-blue accent (#0E46A3). Warning tiers: amber (soft), red (hard).
 *
 * Naming convention:
 *   surface  — the paper underneath you (lightest = furthest back)
 *   text     — ink on the paper (darkest = highest contrast)
 *   accent   — the brand chromatic accent
 */

export const palette = {
  // Surfaces (light hierarchy)
  surface: {
    0: '#FAFAFC', // app background — barely-tinted near-white
    1: '#FFFFFF', // raised surface (cards)
    2: '#F2F4F8', // sunken surface (inputs, dividers area)
    3: '#E6E9F0', // subtle boundaries
  },
  // Text (dark hierarchy)
  text: {
    0: '#0A0F1F', // primary text
    1: '#2D344F', // secondary text
    2: '#5C6480', // tertiary text / labels
    3: '#9099B0', // disabled / placeholder
  },
  // Royal blue accent
  accent: {
    50: '#E5EDFA', // tint chips, ring backgrounds
    300: '#4F7BD2', // hover / lighter shade
    500: '#0E46A3', // primary
    700: '#062F75', // pressed / deepest
  },
  // Warning palette (call-screen friendly)
  warn: {
    soft: '#E4B04A', // tier 1 — caution amber
    hard: '#D04A3F', // tier 2 — danger red
    softTint: 'rgba(228, 176, 74, 0.18)',
    hardTint: 'rgba(208, 74, 63, 0.16)',
  },
  // Translucent overlays
  hairline: 'rgba(14, 70, 163, 0.10)', // subtle blue-tinted divider
  scrim: 'rgba(20, 30, 60, 0.45)', // modal backdrop
  glass: 'rgba(255, 255, 255, 0.62)', // generic glass panel
  glassDeep: 'rgba(255, 255, 255, 0.82)', // when contrast over rich content matters
  glassEdge: 'rgba(255, 255, 255, 0.55)', // inner highlight border on glass
} as const;

export type Palette = typeof palette;
