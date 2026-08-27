import { StyleSheet } from 'react-native';

/** Design tokens — Scan Matcher dark theme. */
export const colors = {
  // Surfaces
  bg: '#0B1220',
  surface: '#111A2C',
  surfaceHigh: '#182342',
  surfaceHigher: '#1F2C4F',
  border: '#22304E',
  borderStrong: '#2E3F63',

  // Text
  text: '#F1F5F9',
  textDim: '#A8B3C7',
  textMuted: '#6B7A96',

  // Brand
  accent: '#38BDF8',
  accentDeep: '#0EA5E9',
  accentSoft: 'rgba(56,189,248,0.14)',
  accentBorder: 'rgba(56,189,248,0.4)',

  // Status
  success: '#34D399',
  successSoft: 'rgba(52,211,153,0.13)',
  successBorder: 'rgba(52,211,153,0.42)',
  danger: '#F87171',
  dangerSoft: 'rgba(248,113,113,0.12)',
  dangerBorder: 'rgba(248,113,113,0.4)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251,191,36,0.12)',

  white: '#FFFFFF',
  onAccent: '#06283B',
} as const;

/** 4pt spacing scale. */
export const sp = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Corner radii. */
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

/** Type scale. */
export const type = {
  display: { fontSize: 28, fontWeight: '800', lineHeight: 34 } as const,
  title: { fontSize: 20, fontWeight: '700', lineHeight: 26 } as const,
  heading: { fontSize: 16, fontWeight: '700', lineHeight: 22 } as const,
  body: { fontSize: 15, fontWeight: '400', lineHeight: 21 } as const,
  label: { fontSize: 13, fontWeight: '600', lineHeight: 18 } as const,
  caption: { fontSize: 12, fontWeight: '500', lineHeight: 16 } as const,
  micro: { fontSize: 11, fontWeight: '700', lineHeight: 14, letterSpacing: 0.6 } as const,
} as const;

/**
 * Shared, reusable styles. Deliberately free of shadows/elevation and focus-
 * driven style swaps — those caused Android IME/focus jank on this app.
 */
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: sp.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  gapSm: { gap: sp.sm },
  gapMd: { gap: sp.md },
  gapLg: { gap: sp.lg },
  muted: { color: colors.textMuted },
  dim: { color: colors.textDim },
  mono: { fontFamily: 'monospace', letterSpacing: 0.4 },

  /** Primary text input used on the Scan screen (auto-advance flow). */
  input: {
    backgroundColor: colors.surfaceHigh,
    borderColor: colors.borderStrong,
    borderWidth: 1.5,
    borderRadius: radius.md,
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
    fontFamily: 'monospace',
    letterSpacing: 0.5,
    paddingHorizontal: sp.md,
    paddingVertical: 12,
  },
  /** Input with an inline label above it. */
  inputLabel: {
    ...type.label,
    color: colors.textDim,
    marginBottom: 6,
  },
});