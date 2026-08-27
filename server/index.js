'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { openDb } = require('./src/db');
const { createApp } = require('./src/app');
const { createFileLogger } = require('./src/logger');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'scans.db');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const WRITE_TOKEN = process.env.SCAN_WRITE_TOKEN || crypto.randomUUID();
const SERVER_SECRET = process.env.SERVER_SECRET || crypto.randomBytes(32).toString('hex');

const fs = require('node:fs');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = openDb(DB_PATH);
const logger = createFileLogger(path.join(__dirname, 'data'));
const app = createApp({
  db,
  adminPassword: ADMIN_PASSWORD,
  writeToken: WRITE_TOKEN,
  serverSecret: SERVER_SECRET,
  log: logger.log,
});

app.listen(PORT, () => {
  // Startup banner prints to the console (fine here — nothing is being
  // served yet). All per-request logging goes to data/server.log.
  console.log('===========================================================');
  console.log('  Scan Matcher logging server');
  console.log(`  Admin dashboard:  http://localhost:${PORT}/`);
  console.log(`  Admin password:   ${ADMIN_PASSWORD}  (set ADMIN_PASSWORD to change)`);
  console.log(`  Scan write token: ${WRITE_TOKEN}  (set SCAN_WRITE_TOKEN to fix)`);
  console.log(`  Database:         ${DB_PATH}`);
  console.log(`  Request log:      ${logger.logFile}`);
  console.log('===========================================================');
  console.log('  Tip: per-request logs go to a file so the server can never');
  console.log('  freeze on the Windows console (QuickEdit mode).');
  console.log('===========================================================');
});

function shutdown() {
  logger.close();
  try {
    db.close();
  } catch {
    /* ignore */
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);