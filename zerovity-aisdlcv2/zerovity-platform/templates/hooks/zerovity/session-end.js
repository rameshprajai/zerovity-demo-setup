#!/usr/bin/env node
'use strict';

/**
 * Zerovity Session End Hook
 *
 * Writes a session summary entry to the audit log and, if the log has grown
 * past the size threshold, rotates it. Long-lived projects previously OOM'd
 * because this hook read the whole audit.jsonl into memory just to count
 * events for the current session. Both problems are addressed here:
 *
 *   1. Session event count is computed by streaming the file line-by-line
 *      (~64 KB buffer), never materialising more than one line at a time.
 *   2. When the log exceeds ZEROVITY_AUDIT_MAX_BYTES (default 5 MB) the current
 *      file is moved to audit.jsonl.1 (single rolled backup, overwritten each
 *      time) and appends continue in a fresh file. One rolled backup is
 *      enough for post-mortem context without unbounded disk growth.
 *
 * Session-end is the natural place to do rotation — it runs once per session,
 * off the hot path, so this cost never lands on Write/Edit.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const AUDIT_LOG = path.join(process.cwd(), '.zerovity', 'audit.jsonl');
const ROLLED_LOG = AUDIT_LOG + '.1';
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_BYTES = (() => {
  const raw = parseInt(process.env.ZEROVITY_AUDIT_MAX_BYTES, 10);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_BYTES;
})();

/**
 * Stream through audit.jsonl and count entries matching this session id.
 * Streaming keeps memory bounded regardless of file size.
 */
function countSessionEvents(sessionId) {
  return new Promise(resolve => {
    let count = 0;
    let stream;
    try {
      stream = fs.createReadStream(AUDIT_LOG, { encoding: 'utf8' });
    } catch (_) {
      resolve(0);
      return;
    }
    stream.on('error', () => resolve(count));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', line => {
      if (!line) return;
      try {
        if (JSON.parse(line).session_id === sessionId) count++;
      } catch (_) { /* malformed line — skip */ }
    });
    rl.on('close', () => resolve(count));
    rl.on('error', () => resolve(count));
  });
}

/**
 * Rotate the audit log if it exceeds MAX_BYTES. Keeps one rolled backup.
 * Best-effort: any failure leaves the log intact.
 */
function rotateIfNeeded() {
  try {
    const stat = fs.statSync(AUDIT_LOG);
    if (stat.size < MAX_BYTES) return;
    try { fs.unlinkSync(ROLLED_LOG); } catch (_) { /* no prior backup */ }
    fs.renameSync(AUDIT_LOG, ROLLED_LOG);
  } catch (_) { /* nothing to rotate */ }
}

let inputData = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { inputData += chunk; });
process.stdin.on('end', async () => {
  let hookInput = {};
  try { hookInput = JSON.parse(inputData); } catch (_) { /* no payload */ }
  const sessionId = hookInput.session_id || process.env.CLAUDE_SESSION_ID || `session-${Date.now()}`;

  // Read current stack config (fields we care about are small; whole file is OK)
  let profile = 'default';
  try {
    const stackPath = path.join(process.cwd(), '.zerovity', 'stack.json');
    const stack = JSON.parse(fs.readFileSync(stackPath, 'utf8'));
    profile = stack.profile || 'default';
  } catch (_) { /* no stack.json — skip */ }

  const sessionEventCount = await countSessionEvents(sessionId);

  const entry = {
    ts: new Date().toISOString(),
    hook: 'session-end',
    event: 'session_end',
    session_id: sessionId,
    profile,
    session_event_count: sessionEventCount,
  };

  try {
    fs.mkdirSync(path.dirname(AUDIT_LOG), { recursive: true });
    // Rotate BEFORE appending so the new session-end entry lands in a fresh
    // file rather than pushing an already-oversized log over the threshold.
    rotateIfNeeded();
    fs.appendFileSync(AUDIT_LOG, JSON.stringify(entry) + '\n', 'utf8');
  } catch (_) { /* best-effort */ }

  // Close the session's tab on the Agent Console. Awaited, so a remote console receives it before exit.
  try {
    const { emitAsync } = require(path.join(__dirname, 'lib', 'emit-event.cjs'));
    await emitAsync({
      type: 'session', status: 'ended', session: sessionId, platform: 'claude',
      agent: 'zerovity-orchestrator', title: 'session ended', detail: `${sessionEventCount} audited events`,
    });
  } catch (_) { /* the console is optional */ }

  process.exit(0);
});
