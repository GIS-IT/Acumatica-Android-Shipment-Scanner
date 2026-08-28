import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { AuthSession, Settings } from './types';

const SETTINGS_KEY = 'scanmatcher:settings:v1';
const DEVICE_ID_KEY = 'scanmatcher:deviceId';
const SESSION_KEY = 'scanmatcher:session:v1';
const CRED_SERVICE = 'scanmatcher.acumatica'; // username/password
const OAUTH_SERVICE = 'scanmatcher.oauth'; // clientId/clientSecret

const DEFAULTS: Settings = {
  serverUrl: '',
  writeToken: '',
  acumaticaBase: 'https://graphicinformationsystems.acumatica.com',
  clientId: '',
  clientSecret: '',
  scope: 'api offline_access',
  odataEndpoint: '/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-ShipmentLines',
  username: '',
  password: '',
  deviceName: '',
  soundEnabled: true,
};

function newUuid(): string {
  // Hermes has no crypto.randomUUID; this is fine for a device identifier.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface StoredSettings extends Settings {
  deviceId: string;
}

export async function loadSettings(): Promise<StoredSettings> {
  const [raw, deviceId, creds, oauth] = await Promise.all([
    AsyncStorage.getItem(SETTINGS_KEY),
    AsyncStorage.getItem(DEVICE_ID_KEY),
    Keychain.getGenericPassword({ service: CRED_SERVICE }),
    Keychain.getGenericPassword({ service: OAUTH_SERVICE }),
  ]);
  const parsed = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  if (creds && creds.username) {
    parsed.username = creds.username;
    parsed.password = creds.password;
  }
  if (oauth && oauth.username) {
    parsed.clientId = oauth.username;
    parsed.clientSecret = oauth.password;
  }
  return { ...parsed, deviceId: deviceId ?? newUuid() };
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { password, username, clientSecret, clientId, ...rest } = settings;
  if (username || password) {
    await Keychain.setGenericPassword(username, password, { service: CRED_SERVICE });
  }
  if (clientId || clientSecret) {
    await Keychain.setGenericPassword(clientId, clientSecret, { service: OAUTH_SERVICE });
  }
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));
}

export async function clearCredentials(): Promise<void> {
  await Keychain.resetGenericPassword({ service: CRED_SERVICE });
  await Keychain.resetGenericPassword({ service: OAUTH_SERVICE });
}

/* ------------------------------ Auth session ------------------------------ */

export async function loadSession(): Promise<AuthSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.username === 'string' && typeof parsed.token === 'string') {
      return { username: parsed.username, token: parsed.token };
    }
  } catch {
    // ignore corrupt session
  }
  return null;
}

export async function saveSession(session: AuthSession): Promise<void> {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_KEY);
}

/** Helper that produces a friendly human label for a device id. */
export function shortId(id: string): string {
  return id ? id.slice(0, 8) : '';
}