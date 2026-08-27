import { ScanLogEntry } from '../types';

export interface LogResult {
  ok: boolean;
  error?: string;
  id?: number;
}

/**
 * POST a scan record to the Express logging server. Failures here are shown
 * inline in the app but never block the operator's result display.
 */
export async function postScanLog(
  serverUrl: string,
  writeToken: string,
  entry: ScanLogEntry,
): Promise<LogResult> {
  const base = (serverUrl || '').trim().replace(/\/+$/, '');
  if (!base) return { ok: false, error: 'Logging server URL not configured' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${base}/api/scans`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-write-token': writeToken,
        },
        body: JSON.stringify(entry),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json && json.error ? json.error : `HTTP ${res.status}`;
        return {
          ok: false,
          error:
            msg === 'invalid write token'
              ? 'Invalid write token — set it to match SCAN_WRITE_TOKEN printed when the logging server starts'
              : msg,
        };
      }
      return { ok: true, id: json.id };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, error: 'Could not reach the logging server' };
  }
}

export async function testServer(serverUrl: string): Promise<LogResult> {
  const base = (serverUrl || '').trim().replace(/\/+$/, '');
  if (!base) return { ok: false, error: 'Server URL not configured' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${base}/api/health`, { signal: controller.signal });
      if (!res.ok) return { ok: false, error: `Server returned HTTP ${res.status}` };
      return { ok: true };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, error: 'Could not reach the logging server' };
  }
}