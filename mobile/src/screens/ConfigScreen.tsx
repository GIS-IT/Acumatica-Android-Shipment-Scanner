import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Settings } from '../types';
import { AcumaticaODataClient, describeAcumaticaError } from '../api/odataClient';
import { testServer } from '../api/logClient';
import { shortId } from '../storage';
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
import { AuthSession } from '../types';

interface Props {
  initial: Settings;
  deviceId: string;
  session: AuthSession | null;
  onSignOut: () => void;
  onSave: (settings: Settings) => Promise<void>;
}

type TestState = { kind: 'idle' | 'busy' | 'ok' | 'error'; message?: string };

function TestResult({ state }: { state: TestState }) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'busy') {
    return (
      <View style={{ marginTop: sp.md }}>
        <StatusChip tone="busy" label="Testing…" />
      </View>
    );
  }
  if (state.kind === 'ok') {
    return (
      <View style={{ marginTop: sp.md }}>
        <StatusChip tone="ok" label={state.message ?? 'Connected'} />
      </View>
    );
  }
  return (
    <View style={{ marginTop: sp.md }}>
      <StatusChip tone="err" label="Connection failed" />
      <Text style={[type.caption, { color: colors.danger, marginTop: 6, lineHeight: 17 }]}>
        {state.message}
      </Text>
    </View>
  );
}

export default function ConfigScreen({ initial, deviceId, session, onSignOut, onSave }: Props) {
  const [form, setForm] = useState<Settings>(initial);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [acumTest, setAcumTest] = useState<TestState>({ kind: 'idle' });
  const [serverTest, setServerTest] = useState<TestState>({ kind: 'idle' });
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isAdmin = !!session && session.username.toLowerCase() === 'admin';

  useEffect(() => setForm(initial), [initial]);
  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);

  const set = (key: keyof Settings) => (value: string) => {
    setForm(f => ({ ...f, [key]: value }));
    setSaved(false);
    setSaveErr(null);
  };

  const setBool = (key: keyof Settings) => (value: boolean) => {
    setForm(f => ({ ...f, [key]: value }));
    setSaved(false);
    setSaveErr(null);
  };

  const save = async () => {
    try {
      await onSave(form);
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2600);
    } catch (err) {
      setSaveErr(String(err));
    }
  };

  const testAcumatica = async () => {
    setAcumTest({ kind: 'busy' });
    try {
      const client = new AcumaticaODataClient({
        baseUrl: form.acumaticaBase,
        odataEndpoint: form.odataEndpoint,
        clientId: form.clientId,
        clientSecret: form.clientSecret,
        scope: form.scope,
        username: form.username,
        password: form.password,
      });
      await client.testConnection();
      setAcumTest({ kind: 'ok', message: 'Connected to Acumatica' });
    } catch (err) {
      setAcumTest({ kind: 'error', message: describeAcumaticaError(err) });
    }
  };

  const testLogging = async () => {
    setServerTest({ kind: 'busy' });
    const r = await testServer(form.serverUrl);
    if (r.ok) {
      setServerTest({ kind: 'ok', message: 'Logging server reachable' });
    } else {
      setServerTest({ kind: 'error', message: r.error ?? 'Failed' });
    }
  };

  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={[type.title, { color: colors.text }]}>Settings</Text>
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
            Device · {shortId(deviceId)}
          </Text>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {/* Acumatica + Logging are admin-only */}
        {isAdmin ? (
          <>
            <Card>
              <SectionHeader
                title="Acumatica OData"
                subtitle="OAuth client + Generic Inquiry used to verify scans"
              />
              <Field label="Base URL" value={form.acumaticaBase} onChangeText={set('acumaticaBase')}
                autoCapitalize="none" autoCorrect={false} keyboardType="url"
                placeholder="https://graphicinformationsystems.acumatica.com" />
              <Field label="Client ID" value={form.clientId} onChangeText={set('clientId')}
                autoCapitalize="none" autoCorrect={false} placeholder="OAuth client id" />
              <SecretField label="Client secret" value={form.clientSecret} onChangeText={set('clientSecret')}
                autoCapitalize="none" autoCorrect={false} />
              <Field label="Scope" value={form.scope} onChangeText={set('scope')}
                autoCapitalize="none" autoCorrect={false} placeholder="api offline_access" />
              <Field label="OData endpoint" value={form.odataEndpoint} onChangeText={set('odataEndpoint')}
                autoCapitalize="none" autoCorrect={false}
                placeholder="/t/{Tenant}/api/odata/gi/{GI_Name}" />
              <Field label="Username" value={form.username} onChangeText={set('username')}
                autoCapitalize="none" autoCorrect={false} />
              <SecretField label="Password" value={form.password} onChangeText={set('password')}
                autoCapitalize="none" autoCorrect={false} />
              <GhostButton title="Test Acumatica connection" onPress={testAcumatica} busy={acumTest.kind === 'busy'} style={styles.testBtn} />
              <TestResult state={acumTest} />
            </Card>

            <Card style={styles.cardGap}>
              <SectionHeader
                title="Logging server"
                subtitle="Records every scan for the admin dashboard"
              />
              <Field label="Server URL" value={form.serverUrl} onChangeText={set('serverUrl')}
                autoCapitalize="none" autoCorrect={false} keyboardType="url"
                placeholder="http://192.168.1.50:3000" />
              <SecretField label="Write token" value={form.writeToken} onChangeText={set('writeToken')}
                autoCapitalize="none" autoCorrect={false} />
              <GhostButton title="Test logging server" onPress={testLogging} busy={serverTest.kind === 'busy'} style={styles.testBtn} />
              <TestResult state={serverTest} />
            </Card>
          </>
        ) : null}

        {/* Device */}
        <Card style={styles.cardGap}>
          <SectionHeader
            title="Device"
            subtitle="Friendly name shown in the admin log"
          />
          <Field label="Device name" value={form.deviceName} onChangeText={set('deviceName')}
            autoCapitalize="words" placeholder="Scan Gun 1" />

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: colors.text, fontWeight: '600' }]}>Scan sounds</Text>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 1, lineHeight: 17 }]}>
                Play a success or failure sound after each verification
              </Text>
            </View>
            <Switch
              value={form.soundEnabled !== false}
              onValueChange={setBool('soundEnabled')}
              trackColor={{ false: colors.borderStrong, true: colors.accent }}
              thumbColor={colors.white}
            />
          </View>
        </Card>

        {/* Account */}
        <Card style={styles.cardGap}>
          <SectionHeader
            title="Account"
            subtitle="Who is signed in on this device"
          />
          <View style={styles.accountRow}>
            <View style={styles.accountAvatar}>
              <Text style={[type.title, { color: colors.accent }]}>
                {session?.username ? session.username.slice(0, 1).toUpperCase() : '?'}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: sp.sm }}>
                <Text style={[type.body, { color: colors.text, fontWeight: '600' }]}>
                  {session?.username ?? 'Not signed in'}
                </Text>
                {isAdmin && (
                  <View style={styles.adminBadge}>
                    <Text style={styles.adminBadgeText}>Admin</Text>
                  </View>
                )}
              </View>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 1 }]}>
                {session ? 'Scanning as this user' : 'Sign in on the Scan tab to verify shipments'}
              </Text>
            </View>
          </View>
          {session && (
            <GhostButton title="Sign out" onPress={onSignOut} style={{ alignSelf: 'flex-start', marginTop: sp.md }} />
          )}
        </Card>

        <PrimaryButton title="Save settings" onPress={save} style={{ marginTop: sp.xl }} />
        {saved && (
          <View style={{ marginTop: sp.md, alignItems: 'center' }}>
            <StatusChip tone="ok" label="Saved" />
          </View>
        )}
        {saveErr && (
          <Text style={[type.caption, { color: colors.danger, marginTop: sp.md, textAlign: 'center' }]}>
            Save failed: {saveErr}
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: sp.lg,
    paddingTop: sp.md,
    paddingBottom: sp.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  body: { padding: sp.lg, paddingBottom: sp.xxxl },
  cardGap: { marginTop: sp.lg },
  testBtn: { alignSelf: 'flex-start', marginTop: sp.xs },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: sp.md },
  accountAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminBadge: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    borderRadius: radius.pill,
    paddingHorizontal: sp.sm,
    paddingVertical: 2,
  },
  adminBadgeText: { color: colors.accent, fontSize: 11, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp.md,
    marginTop: sp.md,
    paddingTop: sp.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});