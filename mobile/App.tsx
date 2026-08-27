import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthSession, Settings } from './src/types';
import {
  loadSession,
  loadSettings,
  clearSession,
  saveSession,
  saveSettings,
  StoredSettings,
} from './src/storage';
import { logoutUser, validateSession } from './src/api/authClient';
import ScanScreen from './src/screens/ScanScreen';
import ConfigScreen from './src/screens/ConfigScreen';
import LoginScreen from './src/screens/LoginScreen';
import { colors, radius, sp, type } from './src/theme';

type Tab = 'scan' | 'config';

function App() {
  const [tab, setTab] = useState<Tab>('scan');
  const [settings, setSettings] = useState<StoredSettings | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [loadedSettings, loadedSession] = await Promise.all([loadSettings(), loadSession()]);
      if (!mounted) return;
      setSettings(loadedSettings);

      if (loadedSession && loadedSettings.serverUrl) {
        // Re-validate the stored session against the server.
        const valid = await validateSession(loadedSettings.serverUrl, loadedSession);
        if (mounted) {
          if (valid) setSession(loadedSession);
          else await clearSession();
        }
      } else if (loadedSession) {
        // Server not configured; keep the session but it can't be validated yet.
        setSession(loadedSession);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSave = useCallback(async (next: Settings) => {
    await saveSettings(next);
    setSettings(await loadSettings());
  }, []);

  const handleSaveServerUrl = useCallback(async (url: string) => {
    if (!settings) return;
    await saveSettings({ ...settings, serverUrl: url });
    setSettings(await loadSettings());
  }, [settings]);

  const handleAuthenticated = useCallback(async (auth: AuthSession) => {
    await saveSession(auth);
    setSession(auth);
    setTab('scan');
  }, []);

  const handleSignOut = useCallback(async () => {
    if (settings && session) {
      await logoutUser(settings.serverUrl, session);
    }
    await clearSession();
    setSession(null);
    setTab('scan');
  }, [settings, session]);

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.root}>
        <View style={styles.content}>
          {tab === 'config' ? (
            <ConfigScreen
              initial={settings ?? ({} as Settings)}
              deviceId={settings?.deviceId ?? ''}
              onSave={handleSave}
              session={session}
              onSignOut={handleSignOut}
            />
          ) : session ? (
            <ScanScreen
              settings={settings}
              username={session.username}
              onSignOut={handleSignOut}
              onOpenConfig={() => setTab('config')}
            />
          ) : (
            <LoginScreen
              serverUrl={settings?.serverUrl ?? ''}
              onAuthenticated={handleAuthenticated}
              onSaveServerUrl={handleSaveServerUrl}
            />
          )}
        </View>
        <View style={styles.tabBar}>
          <TabButton label="Scan" active={tab === 'scan'} onPress={() => setTab('scan')} />
          <TabButton label="Config" active={tab === 'config'} onPress={() => setTab('config')} />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function TabButton({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.tab} onPress={onPress} activeOpacity={0.7} focusable={false}>
      <View style={[styles.pill, active ? styles.pillActive : styles.pillInactive]}>
        <View style={[styles.tabDot, active && styles.tabDotActive]} />
        <Text style={[type.label, { color: active ? colors.onAccent : colors.textMuted }]}>
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingTop: sp.sm,
    paddingBottom: sp.sm,
    paddingHorizontal: sp.lg,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // The pill is ALWAYS rendered with an opaque background and overflow hidden.
  // On Android, switching between "no background" and "colored background" (or a
  // translucent one) makes the borderRadius stop clipping after a re-render,
  // turning the pill into a rectangle. Keeping both states opaque + clipping
  // avoids that rendering bug entirely.
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: sp.sm,
    paddingVertical: 9,
    paddingHorizontal: sp.xl,
    minHeight: 38,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  pillInactive: {
    backgroundColor: colors.surfaceHigh,
  },
  pillActive: {
    backgroundColor: colors.accent,
  },
  tabDot: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.textMuted,
  },
  tabDotActive: { backgroundColor: colors.onAccent },
});

export default App;