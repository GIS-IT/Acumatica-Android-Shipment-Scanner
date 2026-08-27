'use strict';

const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

const SCRUB_COLS = new Set([
  'shipment_nbr',
  'location_id',
  'inventory_id',
  'device_id',
  'device_name',
  'username',
  'result',
  'failure_reason',
  'duration_ms',
  'synced_at',
  'ts',
]);

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** scrypt password hashing — no plaintext passwords are ever stored. */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

/**
 * Open (or create) the SQLite database and apply the schema.
 * Uses node:sqlite (built into Node >= 22.5), so there are no native
 * compile steps to install.
 */
function openDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS scans (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ts             INTEGER NOT NULL,
      synced_at      INTEGER NOT NULL,
      shipment_nbr   TEXT NOT NULL DEFAULT '',
      location_id    TEXT NOT NULL DEFAULT '',
      inventory_id   TEXT NOT NULL DEFAULT '',
      result         TEXT NOT NULL,
      failure_reason TEXT,
      matched        TEXT,
      details        TEXT,
      device_id      TEXT NOT NULL DEFAULT '',
      device_name    TEXT NOT NULL DEFAULT '',
      username       TEXT NOT NULL DEFAULT '',
      duration_ms    INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_scans_ts      ON scans(ts);
    CREATE INDEX IF NOT EXISTS idx_scans_result  ON scans(result);
    CREATE INDEX IF NOT EXISTS idx_scans_ship    ON scans(shipment_nbr);
    CREATE INDEX IF NOT EXISTS idx_scans_device  ON scans(device_id);

    CREATE TABLE IF NOT EXISTS users (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      username   TEXT NOT NULL UNIQUE,
      salt       TEXT NOT NULL,
      pass_hash  TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);

  // Lightweight migrations for existing databases.
  const scanCols = db.prepare('PRAGMA table_info(scans)').all().map(c => c.name);
  if (!scanCols.includes('username')) {
    db.exec(`ALTER TABLE scans ADD COLUMN username TEXT NOT NULL DEFAULT ''`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_scans_user ON scans(username)`);
  return db;
}

function now() {
  return Date.now();
}

/**
 * Rows are stored as camelCase-ish database columns; convert a row object
 * (which has snake_case keys from the DB or camelCase from the client)
 * into the canonical camelCase shape the admin UI expects.
 */
function rowToApi(row) {
  return {
    id: row.id,
    ts: row.ts,
    syncedAt: row.synced_at ?? row.syncedAt ?? null,
    shipmentNbr: row.shipment_nbr ?? row.shipmentNbr ?? '',
    locationId: row.location_id ?? row.locationId ?? '',
    inventoryId: row.inventory_id ?? row.inventoryId ?? '',
    result: row.result,
    failureReason: row.failure_reason ?? row.failureReason ?? null,
    matched: row.matched ? JSON.parse(row.matched) : null,
    details: row.details ? JSON.parse(row.details) : null,
    deviceId: row.device_id ?? row.deviceId ?? '',
    deviceName: row.device_name ?? row.deviceName ?? '',
    username: row.username ?? row.scannedBy ?? '',
    durationMs: row.duration_ms ?? row.durationMs ?? null,
  };
}

/** Insert one scan record. `scan` uses camelCase keys. Returns the new id. */
function insertScan(db, scan) {
  const stmt = db.prepare(`
    INSERT INTO scans
      (ts, synced_at, shipment_nbr, location_id, inventory_id, result,
       failure_reason, matched, details, device_id, device_name, username, duration_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    scan.ts ?? now(),
    now(),
    String(scan.shipmentNbr ?? '').slice(0, 100),
    String(scan.locationId ?? '').slice(0, 100),
    String(scan.inventoryId ?? '').slice(0, 100),
    scan.result,
    scan.failureReason ? String(scan.failureReason).slice(0, 500) : null,
    scan.matched ? JSON.stringify(scan.matched) : null,
    scan.details ? JSON.stringify(scan.details) : null,
    String(scan.deviceId ?? '').slice(0, 200),
    String(scan.deviceName ?? '').slice(0, 200),
    String(scan.username ?? '').slice(0, 60),
    scan.durationMs ?? null,
  );
  return Number(info.lastInsertRowid);
}

function buildWhere(filters) {
  const clauses = [];
  const params = {};
  if (filters.result) {
    clauses.push('result = $result');
    params.$result = filters.result;
  }
  if (filters.q) {
    const like = `%${filters.q}%`;
    clauses.push(
      '(shipment_nbr LIKE $q OR location_id LIKE $q OR inventory_id LIKE $q OR ' +
        'device_name LIKE $q OR device_id LIKE $q OR username LIKE $q OR failure_reason LIKE $q)',
    );
    params.$q = like;
  }
  if (filters.fromTs) {
    clauses.push('ts >= $fromTs');
    params.$fromTs = filters.fromTs;
  }
  if (filters.toTs) {
    clauses.push('ts <= $toTs');
    params.$toTs = filters.toTs;
  }
  return { where: clauses.length ? 'WHERE ' + clauses.join(' AND ') : '', params };
}

/**
 * Query scan log rows. `filters`: {result?, q?, fromTs?, toTs?}.
 * Returns { rows, total } with rows ordered newest-first, paged.
 */
function queryScans(db, filters = {}) {
  const { where, params } = buildWhere(filters);
  const limit = Math.min(Math.max(parseInt(filters.limit, 10) || 50, 1), 500);
  const offset = Math.max(parseInt(filters.offset, 10) || 0, 0);

  const count = db
    .prepare(`SELECT COUNT(*) AS n FROM scans ${where}`)
    .get(params).n;

  const rows = db
    .prepare(`SELECT * FROM scans ${where} ORDER BY ts DESC LIMIT $limit OFFSET $offset`)
    .all({ ...params, $limit: limit, $offset: offset });

  return { rows: rows.map(rowToApi), total: Number(count), limit, offset };
}

/** Aggregated stats used by the admin dashboard. */
function queryStats(db, filters = {}) {
  const { where, params } = buildWhere(filters);
  const row = db
    .prepare(
      `SELECT COUNT(*)                                   AS total,
              SUM(CASE WHEN result = 'success' THEN 1 ELSE 0 END) AS success,
              SUM(CASE WHEN result = 'failure' THEN 1 ELSE 0 END) AS failures
       FROM scans ${where}`,
    )
    .get(params);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const today = db
    .prepare(
      `SELECT COUNT(*) AS n FROM scans
       WHERE result = 'success' AND ts >= $start`,
    )
    .get({ $start: todayStart.getTime() }).n;

  const byReason = db
    .prepare(
      `SELECT failure_reason AS reason, COUNT(*) AS n FROM scans
       WHERE result = 'failure'
       ${filters.q
         ? `AND (shipment_nbr LIKE $q OR location_id LIKE $q OR inventory_id LIKE $q OR device_name LIKE $q OR device_id LIKE $q OR username LIKE $q OR failure_reason LIKE $q)`
         : ''}
       GROUP BY failure_reason ORDER BY n DESC LIMIT 8`,
    )
    .all(filters.q ? { $q: `%${filters.q}%` } : {});

  return {
    total: Number(row.total),
    success: Number(row.success ?? 0),
    failures: Number(row.failures ?? 0),
    successRate:
      Number(row.total) > 0
        ? Math.round((100 * Number(row.success ?? 0)) / Number(row.total))
        : null,
    scansToday: Number(today),
    topFailureReasons: byReason.map(r => ({ reason: r.reason || '(none)', count: Number(r.n) })),
  };
}

function localDayKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Daily totals for the last `days` days (newest last), used by the dashboard
 * trend chart. Each entry: { date: 'YYYY-MM-DD', total, success, failure }.
 */
function queryTimeseries(db, days = 7) {
  const count = Math.min(Math.max(parseInt(days, 10) || 7, 1), 90);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (count - 1));

  const rows = db
    .prepare(
      `SELECT date(ts/1000, 'unixepoch', 'localtime') AS day,
              COUNT(*)                                   AS total,
              SUM(CASE WHEN result='success' THEN 1 ELSE 0 END) AS success,
              SUM(CASE WHEN result='failure' THEN 1 ELSE 0 END) AS failure
       FROM scans WHERE ts >= $start
       GROUP BY day ORDER BY day`,
    )
    .all({ $start: start.getTime() });

  const byDay = new Map(rows.map(r => [r.day, r]));
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = localDayKey(d);
    const r = byDay.get(key);
    out.push({
      date: key,
      total: Number(r?.total ?? 0),
      success: Number(r?.success ?? 0),
      failure: Number(r?.failure ?? 0),
    });
  }
  return out;
}

/* ------------------------------- Users & auth ------------------------------ */

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;

function isValidUsername(username) {
  return USERNAME_RE.test(username);
}

/**
 * Create a user. Throws an Error with code 409-style message when the
 * username is taken. Returns the new user id.
 */
function createUser(db, { username, password }) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt);
  try {
    const info = db
      .prepare('INSERT INTO users (username, salt, pass_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(username, salt, hash, now());
    return Number(info.lastInsertRowid);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      const e = new Error('username taken');
      e.code = 'USERNAME_TAKEN';
      throw e;
    }
    throw err;
  }
}

function findUserByUsername(db, username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

function verifyPassword(user, password) {
  const hash = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.pass_hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Create a session row and return its random bearer token. */
function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now(), expiresAt);
  return token;
}

/** Look up a session by token, joined with the user. */
function findSession(db, token) {
  return db
    .prepare(
      `SELECT s.token, s.user_id, s.expires_at, u.username
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
    )
    .get(token);
}

function deleteSession(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function deleteExpiredSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
}

module.exports = {
  openDb,
  insertScan,
  queryScans,
  queryStats,
  queryTimeseries,
  now,
  SCRUB_COLS,
  // auth
  isValidUsername,
  createUser,
  findUserByUsername,
  verifyPassword,
  createSession,
  findSession,
  deleteSession,
  deleteExpiredSessions,
};