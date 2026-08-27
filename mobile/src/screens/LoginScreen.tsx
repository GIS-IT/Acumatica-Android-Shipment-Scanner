import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AuthSession } from '../types';
import { AuthError, loginUser, registerUser } from '../api/authClient';
import { Card, Field, GhostButton, PrimaryButton, SecretField, StatusChip } from '../components/ui';
import { colors, radius, sp, s as base, type } from '../theme';

interface Props {
  serverUrl: string;
  onAuthenticated: (session: AuthSession) => void;
  onOpenConfig: () => void;
}

type Mode = 'login' | 'register';

export default function LoginScreen({ serverUrl, onAuthenticated, onOpenConfig }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const noServer = !serverUrl;

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  const submit = async () => {
    if (noServer) return;
    const uname = username.trim();
    if (!uname) {
      setError('Enter your username');
      return;
    }
    if (!password) {
      setError('Enter your password');
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session =
        mode === 'register'
          ? await registerUser(serverUrl, uname, password)
          : await loginUser(serverUrl, uname, password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'Unexpected error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Text style={[type.title, { color: colors.accent }]}>⌂</Text>
          </View>
          <View>
            <Text style={[type.title, { color: colors.text }]}>Scan Matcher</Text>
            <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
              Sign in to start verifying shipments
            </Text>
          </View>
        </View>

        {noServer ? (
          <Card style={{ marginTop: sp.xl, alignItems: 'center', paddingVertical: sp.xxl }}>
            <Text style={[type.heading, { color: colors.text, textAlign: 'center' }]}>
              Logging server not configured
            </Text>
            <Text style={[type.body, { color: colors.textDim, textAlign: 'center', marginTop: sp.sm, lineHeight: 21 }]}>
              Set the logging server URL in Settings first so you can create your account.
            </Text>
            <PrimaryButton title="Open Settings" onPress={onOpenConfig} style={{ marginTop: sp.xl, alignSelf: 'stretch' }} />
          </Card>
        ) : (
          <Card style={{ marginTop: sp.xl }}>
            {/* Mode switch */}
            <View style={styles.seg}>
              <SegButton label="Sign in" active={mode === 'login'} onPress={() => switchMode('login')} />
              <SegButton label="Create account" active={mode === 'register'} onPress={() => switchMode('register')} />
            </View>

            <View style={{ height: sp.lg }} />

            <Field
              label="Username"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="e.g. joe.smith"
              onSubmitEditing={submit}
              returnKeyType="next"
            />

            <SecretField
              label="Password"
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={mode === 'register' ? 'At least 6 characters' : 'Your password'}
            />

            {mode === 'register' && (
              <SecretField
                label="Confirm password"
                value={confirm}
                onChangeText={setConfirm}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Re-enter your password"
              />
            )}

            <PrimaryButton
              title={busy ? 'Please wait…' : mode === 'register' ? 'Create account & sign in' : 'Sign in'}
              onPress={submit}
              busy={busy}
              style={{ marginTop: sp.sm }}
            />

            {error && (
              <View style={{ marginTop: sp.md }}>
                <StatusChip tone="err" label="Could not sign in" />
                <Text style={[type.caption, { color: colors.danger, marginTop: 6, lineHeight: 17 }]}>
                  {error}
                </Text>
              </View>
            )}
          </Card>
        )}

        <Text style={[type.caption, styles.footnote, { color: colors.textMuted }]}>
          Your username and password are stored securely on the logging server.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SegButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <GhostButton
      title={label}
      onPress={onPress}
      style={[styles.segBtn, active && styles.segBtnActive]}
    />
  );
}

const styles = StyleSheet.create({
  body: { padding: sp.lg, paddingBottom: sp.xxxl, flexGrow: 1, justifyContent: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: sp.md, justifyContent: 'center' },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seg: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceHigh,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, minHeight: 40, borderColor: 'transparent', backgroundColor: 'transparent' },
  segBtnActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSoft,
  },
  footnote: { textAlign: 'center', marginTop: sp.lg },
});