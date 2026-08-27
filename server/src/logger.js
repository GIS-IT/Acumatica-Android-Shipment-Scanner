'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Non-blocking file logger.
 *
 * On Windows, writing to a console via console.log BLOCKS the entire Node
 * event loop whenever the console is in QuickEdit/selection mode (clicking in
 * the window, or leaving it idle, puts it into "mark/select" mode). That froze
 * the server until someone pressed Enter in the console. Writing request logs
 * to a file instead never blocks, so the server stays responsive.
 */
function createFileLogger(logDir) {
  const dir = path.resolve(logDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'server.log');
  const stream = fs.createWriteStream(file, { flags: 'a' });
  stream.on('error', () => {
    // If the file can't be written, silently drop log lines rather than crash.
  });

  return {
    /** Append a line to the log file. Never blocks the event loop. */
    log(msg) {
      try {
        stream.write(`${new Date().toISOString()} ${msg}\n`);
      } catch {
        /* ignore */
      }
    },
    /** Flush and close the stream (call on shutdown). */
    close() {
      try {
        stream.end();
      } catch {
        /* ignore */
      }
    },
    logFile: file,
  };
}

module.exports = { createFileLogger };