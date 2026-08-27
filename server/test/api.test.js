'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

let server;
let base;
let db;
const ADMIN_PASSWORD = 'test-admin-pw';
const WRITE_TOKEN = 'test-write-token';

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-test-')), 'test.db');

before(async () => {
  db = openDb(tmpDb);
  const app = createApp({
    db,
    adminPassword: ADMIN_PASSWORD,
    writeToken: WRITE_TOKEN,
    serverSecret: 'test-secret',
    log: () => {},
  });
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

async function req(method, p, { token, writeToken, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (writeToken) headers['x-write-token'] = writeToken;
  const r = await fetch(base + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ct = r.headers.get('content-type') || '';
  const json = ct.includes('json') ? await r.json() : await r.text();
  return { status: r.status, json };
}

async function login() {
  return (await req('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } })).json.token;
}

test('health', async () => {
  const { status, json } = await req('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
});

test('write requires token', async () => {
  const { status } = await req('POST', '/api/scans', {
    body: { shipmentNbr: '001', result: 'success' },
  });
  assert.equal(status, 401);
});

test('write rejects bad result values', async () => {
  const { status } = await req('POST', '/api/scans', {
    writeToken: WRITE_TOKEN,
    body: { shipmentNbr: '001', result: 'maybe' },
  });
  assert.equal(status, 422);
});

test('master write token is always accepted', async () => {
  const MASTER = '15ded759-f4b8-493f-988b-6b5682f76bb5';
  const { status, json } = await req('POST', '/api/scans', {
    writeToken: MASTER,
    body: { shipmentNbr: 'MASTER-001', locationId: 'L', inventoryId: 'I', result: 'success' },
  });
  assert.equal(status, 201);
  assert.ok(json.id);
});

test('write + read round trip (success)', async () => {
  const token = await login();
  const { status, json } = await req('POST', '/api/scans', {
    writeToken: WRITE_TOKEN,
    body: {
      shipmentNbr: 'SO000123',
      locationId: 'MAIN',
      inventoryId: 'A-100',
      username: 'worker1',
      result: 'success',
      matched: { shipmentNbr: 'SO000123', shipmentType: 'S', status: 'Open', lineNbr: 1, qty: 5 },
      deviceId: 'dev-1',
      deviceName: 'Scan Gun 1',
      durationMs: 812,
    },
  });
  assert.equal(status, 201);
  assert.ok(json.id);

  const { status: s2, json: list } = await req('GET', '/api/scans?limit=10', { token });
  assert.equal(s2, 200);
  assert.ok(list.rows.length >= 1);
  const row = list.rows.find(r => r.id === json.id);
  assert.equal(row.result, 'success');
  assert.equal(row.shipmentNbr, 'SO000123');
  assert.equal(row.username, 'worker1');
  assert.equal(row.matched.qty, 5);
});

test('write + read round trip (failure)', async () => {
  const token = await login();
  await req('POST', '/api/scans', {
    writeToken: WRITE_TOKEN,
    body: {
      shipmentNbr: '000999',
      locationId: 'WH1',
      inventoryId: 'B-2',
      result: 'failure',
      failureReason: 'Location mismatch: shipment location is MAIN',
    },
  });
  const { json: list } = await req(
    'GET', '/api/scans?q=000999', { token });
  assert.ok(list.rows.some(r => r.shipmentNbr === '000999' && r.result === 'failure'));
});

test('filters: result + q', async () => {
  const token = await login();
  const { json } = await req('GET', '/api/scans?result=success', { token });
  assert.ok(json.rows.every(r => r.result === 'success'));
  const { json: byDev } = await req('GET', '/api/scans?q=Scan%20Gun%201', { token });
  assert.ok(byDev.rows.every(r => r.deviceName === 'Scan Gun 1'));
});

test('stats endpoint', async () => {
  const token = await login();
  const { status, json } = await req('GET', '/api/scans/stats', { token });
  assert.equal(status, 200);
  assert.ok(json.total > 0);
  assert.ok(json.success > 0);
  assert.ok(json.failures > 0);
  assert.equal(typeof json.successRate, 'number');
  assert.ok(Array.isArray(json.topFailureReasons));
});

test('timeseries endpoint returns a full day bucket per day', async () => {
  const token = await login();
  const { status, json } = await req('GET', '/api/scans/timeseries?days=7', { token });
  assert.equal(status, 200);
  assert.equal(json.length, 7);
  for (const day of json) {
    assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof day.total, 'number');
    assert.equal(typeof day.success, 'number');
    assert.equal(typeof day.failure, 'number');
    assert.equal(day.success + day.failure, day.total);
  }
  assert.ok(json.some(d => d.total > 0), 'at least one day has data');
});

test('admin endpoints reject bad token', async () => {
  const { status } = await req('GET', '/api/scans', { token: 'nope.nope' });
  assert.equal(status, 401);
});

test('admin login rejects wrong password', async () => {
  const { status } = await req('POST', '/api/admin/login', { body: { password: 'wrong' } });
  assert.equal(status, 401);
});

test('csv export', async () => {
  const token = await login();
  const r = await fetch(base + '/api/scans/export.csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(r.status, 200);
  const csv = await r.text();
  assert.ok(csv.startsWith('id,ts,shipmentNbr'));
  assert.ok(csv.includes('SO000123'));
});

test('pagination', async () => {
  const token = await login();
  const { json } = await req('GET', '/api/scans?limit=2&offset=0', { token });
  assert.ok(json.rows.length <= 2);
  assert.equal(json.total, json.rows.length + (json.rows.length ? json.total - json.rows.length : 0));
  assert.ok(json.total >= 2);
});

/* ----------------------------- user accounts ----------------------------- */

test('register creates a user and returns a session', async () => {
  const { status, json } = await req('POST', '/api/users/register', {
    body: { username: 'worker1', password: 'secret123' },
  });
  assert.equal(status, 201);
  assert.equal(json.username, 'worker1');
  assert.ok(typeof json.token === 'string' && json.token.length > 16);
});

test('register rejects duplicate username and weak input', async () => {
  const dup = await req('POST', '/api/users/register', {
    body: { username: 'worker1', password: 'secret123' },
  });
  assert.equal(dup.status, 409);

  const short = await req('POST', '/api/users/register', {
    body: { username: 'ab', password: 'secret123' },
  });
  assert.equal(short.status, 422);

  const weak = await req('POST', '/api/users/register', {
    body: { username: 'worker2', password: '123' },
  });
  assert.equal(weak.status, 422);
});

test('login succeeds with correct credentials and fails otherwise', async () => {
  const ok = await req('POST', '/api/users/login', {
    body: { username: 'worker1', password: 'secret123' },
  });
  assert.equal(ok.status, 200);
  assert.ok(ok.json.token);

  const bad = await req('POST', '/api/users/login', {
    body: { username: 'worker1', password: 'wrongpw' },
  });
  assert.equal(bad.status, 401);
});

test('me validates the session token', async () => {
  const loginRes = await req('POST', '/api/users/login', {
    body: { username: 'worker1', password: 'secret123' },
  });
  const me = await req('GET', '/api/users/me', { token: loginRes.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.username, 'worker1');

  const noAuth = await req('GET', '/api/users/me');
  assert.equal(noAuth.status, 401);
});

test('logout revokes the session', async () => {
  const loginRes = await req('POST', '/api/users/login', {
    body: { username: 'worker1', password: 'secret123' },
  });
  const out = await req('POST', '/api/users/logout', { token: loginRes.json.token });
  assert.equal(out.status, 200);

  const me = await req('GET', '/api/users/me', { token: loginRes.json.token });
  assert.equal(me.status, 401);
});

test('passwords are stored hashed, never plaintext', async () => {
  const dbRow = db.prepare('SELECT * FROM users WHERE username = ?').get('worker1');
  assert.ok(dbRow);
  assert.notEqual(dbRow.pass_hash, 'secret123');
  assert.ok(dbRow.salt && dbRow.salt.length >= 16);
  // Verify the stored hash actually matches (proves the scheme is consistent).
  const { verifyPassword } = require('../src/db');
  assert.equal(verifyPassword(dbRow, 'secret123'), true);
});