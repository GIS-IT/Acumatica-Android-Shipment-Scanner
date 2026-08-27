'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { openDb } = require('./src/db');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'scans.db');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const WRITE_TOKEN = process.env.SCAN_WRITE_TOKEN || crypto.randomUUID();
const SERVER_SECRET = process.env.SERVER_SECRET || crypto.randomBytes(32).toString('hex');

const fs = require('node:fs');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = openDb(DB_PATH);
const app = createApp({
  db,
  adminPassword: ADMIN_PASSWORD,
  writeToken: WRITE_TOKEN,
  serverSecret: SERVER_SECRET,
});

app.listen(PORT, () => {
  console.log('===========================================================');
  console.log('  Scan Matcher logging server');
  console.log(`  Admin dashboard:  http://localhost:${PORT}/`);
  console.log(`  Admin password:   ${ADMIN_PASSWORD}  (set ADMIN_PASSWORD to change)`);
  console.log(`  Scan write token: ${WRITE_TOKEN}  (set SCAN_WRITE_TOKEN to fix)`);
  console.log(`  Database:         ${DB_PATH}`);
  console.log('===========================================================');
});