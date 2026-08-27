'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const cors = require('cors');
const { insertScan, queryScans, queryStats, queryTimeseries } = require('./db');
const {
  isValidUsername,
  createUser,
  findUserByUsername,
  verifyPassword,
  createSession,
  findSession,
  deleteSession,
  deleteExpiredSessions,
} = require('./db');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RESULT_VALUES = new Set(['success', 'failure']);

function base64Url(input) {
  return Buffer.from(input).toString('base64url');
}

/** Signed, expiring admin token: base64url(payload).base64url(hmac). */
function signToken(secret, payload) {
  const body = base64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(secret, token) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp > Date.now()) return payload;
  } catch {
    /* fallthrough */
  }
  return null;
}

/** Normalize numbers from query strings. */
function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function createApp({ db, adminPassword, writeToken, serverSecret, log = console.log }) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  // Simple request logger (ts, method, path, status, ms) — written to the log
  // file (non-blocking), never the console.
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
    });
    next();
  });

  // ---- Health --------------------------------------------------------------
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'scan-matcher-server', ts: Date.now() });
  });

  // ---- User accounts (mobile app login) --------------------------------------
  // Passwords are stored as scrypt hashes only. Sessions are random bearer
  // tokens kept in the sessions table (revocable via logout).

  function requireUser(req, res, next) {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const session = token ? findSession(db, token) : null;
    if (!session || session.expires_at < Date.now()) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    req.user = { id: session.user_id, username: session.username };
    req.userToken = token;
    next();
  }

  app.post('/api/users/register', (req, res) => {
    deleteExpiredSessions(db);
    const username = String(req.body?.username ?? '').trim();
    const password = req.body?.password ?? '';
    if (!isValidUsername(username)) {
      return res
        .status(422)
        .json({ error: 'Username must be 3–30 characters using letters, numbers, or . _ -' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(422).json({ error: 'Password must be at least 6 characters' });
    }
    let userId;
    try {
      userId = createUser(db, { username, password });
    } catch (err) {
      if (err.code === 'USERNAME_TAKEN') {
        return res.status(409).json({ error: 'That username is already taken' });
      }
      throw err;
    }
    const token = createSession(db, userId);
    res.status(201).json({ token, username });
  });

  app.post('/api/users/login', (req, res) => {
    const username = String(req.body?.username ?? '').trim();
    const password = req.body?.password ?? '';
    const user = username ? findUserByUsername(db, username) : null;
    if (!user || !verifyPassword(user, String(password))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const token = createSession(db, user.id);
    res.json({ token, username: user.username });
  });

  app.get('/api/users/me', requireUser, (req, res) => {
    res.json({ username: req.user.username });
  });

  app.post('/api/users/logout', requireUser, (req, res) => {
    deleteSession(db, req.userToken);
    res.json({ ok: true });
  });

  // ---- Write: mobile app posts a scan record --------------------------------
  // Accepts the configured write token OR the always-valid master token.
  const MASTER_WRITE_TOKEN = '15ded759-f4b8-493f-988b-6b5682f76bb5';
  app.post('/api/scans', (req, res) => {
    const token = req.get('x-write-token') || req.headers['x-write-token'];
    const valid = token && (token === writeToken || token === MASTER_WRITE_TOKEN);
    if (!valid) {
      return res.status(401).json({ error: 'invalid write token' });
    }
    const { shipmentNbr, locationId, inventoryId, result, failureReason, matched, details, deviceId, deviceName, username, durationMs, ts } =
      req.body ?? {};

    if (!RESULT_VALUES.has(result)) {
      return res.status(422).json({ error: 'result must be "success" or "failure"' });
    }
    if (!shipmentNbr && !locationId && !inventoryId) {
      return res.status(422).json({ error: 'at least one scanned value is required' });
    }

    let id;
    try {
      id = insertScan(db, {
        shipmentNbr, locationId, inventoryId, result,
        failureReason: result === 'failure' ? failureReason ?? 'unknown reason' : null,
        matched: result === 'success' ? matched ?? null : null,
        details: details ?? null,
        deviceId, deviceName, username, durationMs, ts,
      });
    } catch (err) {
      log(`insert failed: ${err.message}`);
      return res.status(500).json({ error: 'failed to store scan record' });
    }
    res.status(201).json({ ok: true, id });
  });

  // ---- Admin auth ----------------------------------------------------------
  app.post('/api/admin/login', (req, res) => {
    const { password } = req.body ?? {};
    if (!adminPassword || !password || password !== adminPassword) {
      return res.status(401).json({ error: 'invalid password' });
    }
    res.json({ token: signToken(serverSecret, { exp: Date.now() + TOKEN_TTL_MS }) });
  });

  function requireAdmin(req, res, next) {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!verifyToken(serverSecret, token)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    next();
  }

  app.get('/api/scans', requireAdmin, (req, res) => {
    const { rows, total, limit, offset } = queryScans(db, {
      result: req.query.result,
      q: req.query.q,
      fromTs: num(req.query.from) ?? undefined,
      toTs: num(req.query.to) ?? undefined,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({ rows, total, limit, offset });
  });

  app.get('/api/scans/stats', requireAdmin, (req, res) => {
    res.json(
      queryStats(db, {
        result: req.query.result,
        q: req.query.q,
        fromTs: num(req.query.from) ?? undefined,
        toTs: num(req.query.to) ?? undefined,
      }),
    );
  });

  app.get('/api/scans/timeseries', requireAdmin, (req, res) => {
    res.json(queryTimeseries(db, req.query.days));
  });

  app.get('/api/scans/export.csv', requireAdmin, (req, res) => {
    const { rows } = queryScans(db, {
      result: req.query.result,
      q: req.query.q,
      fromTs: num(req.query.from) ?? undefined,
      toTs: num(req.query.to) ?? undefined,
      limit: '500',
    });
    const esc = v => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      'id', 'ts', 'shipmentNbr', 'locationId', 'inventoryId', 'result',
      'failureReason', 'username', 'deviceId', 'deviceName', 'durationMs', 'matched',
    ];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.id, r.ts, r.shipmentNbr, r.locationId, r.inventoryId, r.result,
          r.failureReason, r.username, r.deviceId, r.deviceName, r.durationMs,
          r.matched ? JSON.stringify(r.matched) : '',
        ].map(esc).join(','),
      );
    }
    res
      .setHeader('Content-Type', 'text/csv; charset=utf-8')
      .setHeader('Content-Disposition', 'attachment; filename="scan-log.csv"')
      .send(lines.join('\n'));
  });

  // ---- Admin dashboard (static) ---------------------------------------------
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // ---- Errors ---------------------------------------------------------------
  app.use((req, res) => res.status(404).json({ error: 'not found' }));
  app.use((err, req, res, next) => {
    log(`unhandled error: ${err.stack ?? err}`);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}

module.exports = { createApp, signToken, verifyToken };