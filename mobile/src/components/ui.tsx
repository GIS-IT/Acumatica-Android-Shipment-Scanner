import React, { useState } from 'react';
import type { ComponentRef } from 'react';
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { colors, radius, sp, type, s as base } from '../theme';

/* ---------------------------------- Card ---------------------------------- */

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[base.card, style]}>{children}</View>;
}

/* ------------------------------ Section header ----------------------------- */

export function SectionHeader({
  title,
  subtitle,
  badge,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
}) {
  return (
    <View style={{ marginBottom: sp.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: sp.sm }}>
        <Text style={[type.heading, { color: colors.text }]}>{title}</Text>
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
      {subtitle ? (
        <Text style={[type.caption, { color: colors.textMuted, marginTop: 3, lineHeight: 17 }]}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

/* ---------------------------------- Field --------------------------------- */

interface FieldProps extends TextInputProps {
  label: string;
  mono?: boolean;
}

/**
 * Text input with a label. Static border (no focus-driven style swaps) so the
 * focused input is never re-rendered on Android — that caused IME/keyboard
 * jank. Selection color provides the focus affordance.
 */
export const Field = React.forwardRef<ComponentRef<typeof TextInput>, FieldProps>(
  function Field({ label, mono, style, ...rest }, ref) {
    return (
      <View style={{ marginBottom: sp.md }}>
        <Text style={[type.label, { color: colors.textDim, marginBottom: 6 }]}>{label}</Text>
        <TextInput
          ref={ref}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          style={[
            styles.input,
            mono && styles.inputMono,
            style as StyleProp<ViewStyle>,
          ]}
          {...rest}
        />
      </View>
    );
  },
);

/** Password / secret field with a show-hide toggle (static, no focus re-render). */
export function SecretField({ label, mono, style, ...rest }: FieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ marginBottom: sp.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <Text style={[type.label, { color: colors.textDim }]}>{label}</Text>
        <TouchableOpacity
          onPress={() => setVisible(v => !v)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={[type.caption, { color: colors.accent, fontWeight: '700' }]}>
            {visible ? 'Hide' : 'Show'}
          </Text>
        </TouchableOpacity>
      </View>
      <TextInput
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accent}
        secureTextEntry={!visible}
        style={[styles.input, mono && styles.inputMono, style as StyleProp<ViewStyle>]}
        {...rest}
      />
    </View>
  );
}

/* --------------------------------- Buttons -------------------------------- */

export function PrimaryButton({
  title,
  onPress,
  disabled,
  busy,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || busy}
      activeOpacity={0.85}
      focusable={false}
      style={[
        styles.primaryBtn,
        (disabled || busy) && styles.primaryBtnDisabled,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.onAccent} />
      ) : (
        <Text style={styles.primaryBtnText}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

export function GhostButton({
  title,
  onPress,
  busy,
  style,
  danger,
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  danger?: boolean;
}) {
  const accent = danger ? colors.danger : colors.accent;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.7}
      focusable={false}
      style={[styles.ghostBtn, { borderColor: accent }, style]}
    >
      {busy ? (
        <ActivityIndicator color={accent} size="small" />
      ) : (
        <Text style={[styles.ghostBtnText, { color: accent }]}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

/* --------------------------------- Status --------------------------------- */

export function StatusChip({
  tone,
  label,
}: {
  tone: 'ok' | 'err' | 'warn' | 'idle' | 'busy';
  label: string;
}) {
  const palette = {
    ok: { bg: colors.successSoft, border: colors.successBorder, dot: colors.success },
    err: { bg: colors.dangerSoft, border: colors.dangerBorder, dot: colors.danger },
    warn: { bg: colors.warningSoft, border: 'rgba(251,191,36,0.4)', dot: colors.warning },
    idle: { bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.3)', dot: colors.textMuted },
    busy: { bg: colors.accentSoft, border: colors.accentBorder, dot: colors.accent },
  }[tone];
  return (
    <View style={[styles.chip, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      {tone === 'busy' ? (
        <ActivityIndicator size={10} color={palette.dot} />
      ) : (
        <View style={[styles.chipDot, { backgroundColor: palette.dot }]} />
      )}
      <Text style={[type.caption, { color: palette.dot, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

/** Small connectivity pill used in the scan header. */
export function ConnectionPill({ connected, label }: { connected: boolean; label: string }) {
  const palette = connected
    ? { bg: colors.successSoft, border: colors.successBorder, dot: colors.success, text: colors.success }
    : { bg: colors.warningSoft, border: 'rgba(251,191,36,0.4)', dot: colors.warning, text: colors.warning };
  return (
    <View style={[styles.chip, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <View style={[styles.chipDot, { backgroundColor: palette.dot }]} />
      <Text style={[type.caption, { color: palette.text, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

/** Text-based pass/fail mark (a circled ✓ or ✕) — safe to render everywhere. */
export function ResultMark({ ok }: { ok: boolean }) {
  return (
    <View
      style={[
        styles.mark,
        ok
          ? { backgroundColor: colors.successSoft, borderColor: colors.successBorder }
          : { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
      ]}
    >
      <Text
        style={[
          { fontSize: 24, fontWeight: '800', lineHeight: 28, color: ok ? colors.success : colors.danger },
        ]}
      >
        {ok ? '✓' : '✕'}
      </Text>
    </View>
  );
}

/* ---------------------------------- Styles --------------------------------- */

const styles = StyleSheet.create({
  badge: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    borderRadius: radius.pill,
    paddingHorizontal: sp.sm,
    paddingVertical: 2,
  },
  badgeText: { color: colors.accent, fontSize: 11, fontWeight: '700' },
  input: {
    backgroundColor: colors.surfaceHigh,
    borderColor: colors.borderStrong,
    borderWidth: 1.5,
    borderRadius: radius.md,
    color: colors.text,
    fontSize: 15,
    fontWeight: '500',
    paddingHorizontal: sp.md,
    paddingVertical: 12,
  },
  inputMono: { fontFamily: 'monospace', fontSize: 16, letterSpacing: 0.5, fontWeight: '600' },
  primaryBtn: {
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: sp.xl,
  },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryBtnText: { color: colors.onAccent, fontSize: 16, fontWeight: '800', letterSpacing: 0.2 },
  ghostBtn: {
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: sp.lg,
  },
  ghostBtnText: { fontSize: 14, fontWeight: '700' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: sp.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipDot: { width: 7, height: 7, borderRadius: radius.pill },
  mark: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});