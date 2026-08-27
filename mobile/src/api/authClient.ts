import { AuthSession } from '../types';

export class AuthError extends Error {}

function baseUrlOf(serverUrl: string): string {
  const base = (serverUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new AuthError('Logging server URL not configured');
  return base;
}

async function post(serverUrl: string, path: string, body: unknown): Promise<any> {
  const base = baseUrlOf(serverUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new AuthError((json && json.error) || `HTTP ${res.status}`);
    }
    return json;
  } catch (err) {
    if (err instanceof AuthError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AuthError('Request timed out — check the logging server');
    }
    throw new AuthError('Could not reach the logging server');
  } finally {
    clearTimeout(timer);
  }
}

async function authedGet(serverUrl: string, path: string, token: string): Promise<any> {
  const base = baseUrlOf(serverUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${base}${path}`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new AuthError((json && json.error) || `HTTP ${res.status}`);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function registerUser(
  serverUrl: string,
  username: string,
  password: string,
): Promise<AuthSession> {
  const json = await post(serverUrl, '/api/users/register', { username, password });
  return { username: json.username, token: json.token };
}

export async function loginUser(
  serverUrl: string,
  username: string,
  password: string,
): Promise<AuthSession> {
  const json = await post(serverUrl, '/api/users/login', { username, password });
  return { username: json.username, token: json.token };
}

/** Validate a stored session against the server. Throws if invalid/unreachable. */
export async function validateSession(serverUrl: string, session: AuthSession): Promise<boolean> {
  try {
    const json = await authedGet(serverUrl, '/api/users/me', session.token);
    return json && typeof json.username === 'string';
  } catch {
    return false;
  }
}

export async function logoutUser(serverUrl: string, session: AuthSession): Promise<void> {
  try {
    const base = baseUrlOf(serverUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      await fetch(`${base}/api/users/logout`, {
        method: 'POST',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${session.token}` },
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Best-effort: clear locally regardless.
  }
}