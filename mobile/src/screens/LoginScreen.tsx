import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AuthSession } from '../types';
import { AuthError, loginUser, registerUser } from '../api/authClient';
import {
  Card,
  Field,
  GhostButton,
  PrimaryButton,
  SecretField,
  SectionHeader,
  StatusChip,
} from '../components/ui';
import { colors, radius, sp, s as base, type } from '../theme';

interface Props {
  serverUrl: string;
  onAuthenticated: (session: AuthSession) => void;
  onSaveServerUrl: (url: string) => Promise<void>;
}

type Mode = 'login' | 'register';

export default function LoginScreen({ serverUrl, onAuthenticated, onSaveServerUrl }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [url, setUrl] = useState(serverUrl);
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlSaved, setUrlSaved] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const hasServerUrl = !!serverUrl;

  useEffect(() => {
    setUrl(serverUrl);
    setUrlSaved(false);
    setUrlError(null);
  }, [serverUrl]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  const saveServerUrl = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setUrlError('Enter the logging server URL');
      return;
    }
    setSavingUrl(true);
    setUrlError(null);
    try {
      await onSaveServerUrl(trimmed);
      setUrlSaved(true);
    } catch {
      setUrlError('Could not save the server URL');
    } finally {
      setSavingUrl(false);
    }
  };

  const submit = async () => {
    if (!hasServerUrl) return;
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

        {/* Logging server (bootstrap before sign-in) */}
        <Card style={{ marginTop: sp.xl }}>
          <SectionHeader
            title="Logging server"
            subtitle="Where your scans are recorded and your account lives"
          />
          <Field
            label="Server URL"
            value={url}
            onChangeText={t => {
              setUrl(t);
              setUrlSaved(false);
              setUrlError(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="http://192.168.1.50:3000"
          />
          <GhostButton title="Save server URL" onPress={saveServerUrl} busy={savingUrl} style={styles.testBtn} />
          {urlSaved && (
            <View style={{ marginTop: sp.md }}>
              <StatusChip tone="ok" label="Server URL saved" />
            </View>
          )}
          {urlError && (
            <Text style={[type.caption, { color: colors.danger, marginTop: sp.md, lineHeight: 17 }]}>
              {urlError}
            </Text>
          )}
          {hasServerUrl && (
            <Text style={[type.caption, { color: colors.textMuted, marginTop: sp.md }]}>
              Using: <Text style={styles.mono}>{serverUrl}</Text>
            </Text>
          )}
        </Card>

        {hasServerUrl ? (
          <Card style={{ marginTop: sp.lg }}>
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
        ) : (
          <Text style={[type.caption, styles.hint, { color: colors.textMuted }]}>
            Save the server URL above to create your account and sign in.
          </Text>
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
  testBtn: { alignSelf: 'flex-start', marginTop: sp.xs },
  mono: { fontFamily: 'monospace', color: colors.accent },
  hint: { textAlign: 'center', marginTop: sp.lg },
  footnote: { textAlign: 'center', marginTop: sp.lg },
});