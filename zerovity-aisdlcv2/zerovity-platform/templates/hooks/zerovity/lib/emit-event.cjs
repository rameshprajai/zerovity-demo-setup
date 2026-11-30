#!/usr/bin/env node
'use strict';

/**
 * emit-event.cjs - Zerovity agent-console event emitter (zero-dep).
 *
 * Every /zerovity:* command, hook and adapter calls this to put one event on the console feed.
 * Events are appended to .zerovity/events.jsonl (the source of truth). A LOCAL console tails that
 * file; a REMOTE console (see console-config.cjs) additionally receives the same events over HTTP,
 * so sessions from many machines and agents show up as separate tabs on one shared dashboard.
 *
 * Event envelope (all fields optional except type; the emitter fills what it can):
 *   id        unique event id (lets the hub drop duplicates)
 *   ts, t     ISO timestamp / seconds since run start
 *   session   which agent session this belongs to (a tab on the dashboard)
 *   project   project name (directory basename)      host   machine name
 *   platform  claude | cursor | opencode | kiro | codex | ...
 *   agent, type, phase, status, task, component, state, from, to, title, detail, source
 *   model     model used (LLM id or alias)
 *   tokens    { in, out, cache_read, cache_write }
 *   skill     skill name (type "skill")
 * Types: phase task component edge layout log agent skill usage session roadmap plan commit gate attention
 *
 * USAGE - CLI:
 *   node .zerovity/hooks/lib/emit-event.cjs --agent zerovity-planner --type phase --phase PLAN --title "objective decomposed"
 *   node .zerovity/hooks/lib/emit-event.cjs --type skill --skill tdd-workflow --agent zerovity-executor
 *   node .zerovity/hooks/lib/emit-event.cjs --type usage --model claude-sonnet --tokens-in 1200 --tokens-out 340
 *   node .zerovity/hooks/lib/emit-event.cjs --json '{"type":"phase","phase":"BUILD"}'
 *   echo '{"type":"log","title":"hi"}' | node .zerovity/hooks/lib/emit-event.cjs --stdin
 *   node .zerovity/hooks/lib/emit-event.cjs --new-run          (rotate the event stream for a fresh run)
 *
 * USAGE - library:  const { emit } = require('./.zerovity/hooks/lib/emit-event.cjs'); emit({ type: 'phase', phase: 'PLAN' });
 *
 * Environment:
 *   ZEROVITY_PROJECT_DIR   root that owns .zerovity/ (default: nearest ancestor of cwd that has one)
 *   ZEROVITY_EVENTS_PATH   explicit path to events.jsonl
 *   ZEROVITY_SESSION_ID    session this process belongs to (Claude Code hooks export it for later Bash calls)
 *   ZEROVITY_PLATFORM      platform label
 *   ZEROVITY_RUN_ID        run id stamped on every event
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

let consoleConfig = null;
try { consoleConfig = require('./console-config.cjs'); } catch (_) { /* local-only */ }

/**
 * Walk up from `from` to the nearest directory that owns a `.zerovity/` (so events emitted from
 * a subdirectory land in the project's feed instead of creating a stray .zerovity/ there).
 * The user's home directory is never adopted as a project root unless the walk started there:
 * a global install leaves ~/.zerovity behind, and every project under HOME would otherwise write
 * into it.
 */
function findProjectDir(from) {
  const start = path.resolve(from || process.cwd());
  const home = path.resolve(os.homedir());
  let cur = start;
  for (;;) {
    if (cur === home && cur !== start) break;
    if (fs.existsSync(path.join(cur, '.zerovity'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return start;
}

function resolveProjectDir() {
  if (process.env.ZEROVITY_EVENTS_PATH) return path.dirname(path.dirname(path.resolve(process.env.ZEROVITY_EVENTS_PATH)));
  return process.env.ZEROVITY_PROJECT_DIR ? path.resolve(process.env.ZEROVITY_PROJECT_DIR) : findProjectDir(process.cwd());
}

function resolveEventsPath() {
  if (process.env.ZEROVITY_EVENTS_PATH) return process.env.ZEROVITY_EVENTS_PATH;
  return path.join(resolveProjectDir(), '.zerovity', 'events.jsonl');
}

function resolveRunPath() {
  return path.join(path.dirname(resolveEventsPath()), 'run.json');
}

/**
 * Return the run's start timestamp (ms). If .zerovity/run.json doesn't exist,
 * create it - subsequent emitter invocations across the same run will see the
 * same start, so 't' is seconds since RUN start (not seconds since this
 * particular emitter process started).
 *
 * A new run is started by /zerovity:new-project (or manually) via:
 *   node .zerovity/hooks/lib/emit-event.cjs --new-run
 */
function getRunStart() {
  const runPath = resolveRunPath();
  try {
    if (fs.existsSync(runPath)) {
      const j = JSON.parse(fs.readFileSync(runPath, 'utf8'));
      if (j && typeof j.startMs === 'number') return j.startMs;
    }
  } catch (_) { /* fall through */ }
  const startMs = Date.now();
  try {
    fs.mkdirSync(path.dirname(runPath), { recursive: true });
    fs.writeFileSync(runPath, JSON.stringify({
      startMs,
      startedAt: new Date(startMs).toISOString(),
      runId: process.env.ZEROVITY_RUN_ID || `zv-${startMs.toString(36)}`,
    }, null, 2), 'utf8');
  } catch (_) { /* best-effort */ }
  return startMs;
}

function cursorPath() { return path.join(path.dirname(resolveEventsPath()), '.console-cursor'); }

function startNewRun() {
  const runPath = resolveRunPath();
  const startMs = Date.now();
  const runId = process.env.ZEROVITY_RUN_ID || `zv-${startMs.toString(36)}`;
  try {
    fs.mkdirSync(path.dirname(runPath), { recursive: true });
    fs.writeFileSync(runPath, JSON.stringify({
      startMs, startedAt: new Date(startMs).toISOString(), runId,
    }, null, 2), 'utf8');
  } catch (_) {}
  // Rotate the events stream so the new run doesn't inherit stale entries.
  try {
    const eventsPath = resolveEventsPath();
    if (fs.existsSync(eventsPath)) {
      const archive = eventsPath.replace(/\.jsonl$/, `-${startMs.toString(36)}.jsonl`);
      fs.renameSync(eventsPath, archive);
    }
    fs.writeFileSync(resolveEventsPath(), '', 'utf8');
    fs.writeFileSync(cursorPath(), '0', 'utf8');           // the remote push cursor follows the new file
  } catch (_) {}
  return { startMs, runId };
}

// ── Session / project context ────────────────────────────────────────────────

function readSessionFile() {
  try { return JSON.parse(fs.readFileSync(path.join(path.dirname(resolveEventsPath()), 'session.json'), 'utf8')); } catch (_) { return null; }
}

/** What identifies this process's session, project and machine. Explicit event fields always win. */
function context() {
  const sf = readSessionFile() || {};
  const projectDir = resolveProjectDir();
  return {
    session: process.env.ZEROVITY_SESSION_ID || sf.id || 'default',
    platform: process.env.ZEROVITY_PLATFORM || sf.platform || undefined,
    project: path.basename(projectDir),
    host: os.hostname(),
  };
}

// ── Remote delivery ─────────────────────────────────────────────────────────

/**
 * Send everything in events.jsonl that the hub has not acknowledged yet.
 *
 * Delivery is at-least-once and survives a hub that is down or a process that exits mid-request: a
 * byte cursor marks what was acknowledged, the next emit resends the rest, and the hub drops
 * duplicates by event id.
 * @returns {Promise<void>}
 */
function pushPending(cfg) {
  return new Promise(resolve => {
    try {
      const file = resolveEventsPath();
      let offset = 0;
      try { offset = parseInt(fs.readFileSync(cursorPath(), 'utf8'), 10) || 0; } catch (_) { /* first push */ }
      const size = fs.statSync(file).size;
      if (offset > size) offset = 0;                       // the file was rotated
      if (offset === size) return resolve();

      const MAX = 512 * 1024;
      const len = Math.min(size - offset, MAX);
      const buf = Buffer.alloc(len);
      const fd = fs.openSync(file, 'r');
      try { fs.readSync(fd, buf, 0, len, offset); } finally { fs.closeSync(fd); }
      let text = buf.toString('utf8');
      const lastNl = text.lastIndexOf('\n');
      if (lastNl < 0) return resolve();                    // a partial line: wait for its newline
      text = text.slice(0, lastNl + 1);
      const consumed = Buffer.byteLength(text, 'utf8');
      const events = text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
      if (!events.length) { fs.writeFileSync(cursorPath(), String(offset + consumed), 'utf8'); return resolve(); }

      const body = JSON.stringify({ events });
      const u = new URL(cfg.url.replace(/\/$/, '') + '/emit');
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request({
        hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname, method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, cfg.token ? { 'X-Zerovity-Token': cfg.token } : {}),
        timeout: 2500,
      }, res => {
        res.resume();
        res.on('end', () => {
          if (res.statusCode === 200) { try { fs.writeFileSync(cursorPath(), String(offset + consumed), 'utf8'); } catch (_) { /* resend later */ } }
          resolve();
        });
      });
      req.on('timeout', () => { req.destroy(); resolve(); });
      req.on('error', () => resolve());
      req.end(body);
    } catch (_) { resolve(); }
  });
}

function remoteConfig() {
  if (!consoleConfig) return null;
  try {
    const cfg = consoleConfig.read(resolveProjectDir());
    return cfg.mode === 'remote' && cfg.url ? cfg : null;
  } catch (_) { return null; }
}

/**
 * Emit an event: append one line to events.jsonl, the single source of truth.
 *
 * A local console tails that file (nothing is pushed to it - an earlier version also POSTed each
 * event to the local server, which appended it a second time). A remote console is sent the same
 * lines by pushPending(), which is how events from other machines reach a shared dashboard.
 *
 * The `t` field (seconds since run start) is derived from .zerovity/run.json
 * so successive emitter invocations across a single run share one timeline.
 * @returns {object} the enriched event
 */
function emit(event) {
  if (!event || typeof event !== 'object') {
    throw new Error('emit: event must be an object');
  }
  const startMs = getRunStart();
  const ctx = context();
  const now = Date.now();
  const enriched = {
    id: `${now.toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
    ts: new Date(now).toISOString(),
    t: (now - startMs) / 1000,
    session: ctx.session,
    project: ctx.project,
    host: ctx.host,
    ...(ctx.platform ? { platform: ctx.platform } : {}),
    ...event,
  };
  if (process.env.ZEROVITY_RUN_ID && !enriched.run) enriched.run = process.env.ZEROVITY_RUN_ID;

  const line = JSON.stringify(enriched) + '\n';
  const eventsPath = resolveEventsPath();

  try {
    fs.mkdirSync(path.dirname(eventsPath), { recursive: true });
    fs.appendFileSync(eventsPath, line, 'utf8');
  } catch (e) {
    process.stderr.write(`[Zerovity emit-event] append failed: ${e.message}\n`);
  }
  const remote = remoteConfig();
  if (remote) pushPending(remote);                        // fire-and-forget; the cursor makes loss impossible
  return enriched;
}

/** Same as emit(), resolving once a remote console (if any) has been given the event. */
async function emitAsync(event) {
  const enriched = emit(event);
  const remote = remoteConfig();
  if (remote) await pushPending(remote);
  return enriched;
}

/**
 * Convenience: emit a lightweight agent-lane heartbeat so the console shows
 * the lane is alive and displays the current activity.
 */
function emitHeartbeat(lane, status, current) {
  const map = { plan: 'zerovity-planner', exec: 'zerovity-executor', verify: 'zerovity-verifier' };
  const agent = map[lane] || lane;
  return emit({
    agent,
    type: 'log',
    status: status || 'running',
    title: current || `${lane} lane heartbeat`,
  });
}

/** --tokens-in/--tokens-out/--cache-read/--cache-write -> tokens:{in,out,cache_read,cache_write} */
function foldTokens(ev) {
  const num = v => (v === undefined || v === true ? undefined : Number(v));
  const map = { 'tokens-in': 'in', 'tokens-out': 'out', 'cache-read': 'cache_read', 'cache-write': 'cache_write' };
  const tokens = ev.tokens && typeof ev.tokens === 'object' ? ev.tokens : {};
  for (const [flag, key] of Object.entries(map)) {
    if (ev[flag] !== undefined) { const n = num(ev[flag]); if (Number.isFinite(n)) tokens[key] = n; delete ev[flag]; }
  }
  if (Object.keys(tokens).length) ev.tokens = tokens;
  return ev;
}

function parseArgv(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--stdin') { out.__stdin = true; continue; }
    if (a === '--json') { out.__json = argv[++i]; continue; }
    if (a === '--new-run') { out.__newRun = true; continue; }
    if (a === '--heartbeat') { out.__heartbeat = true; continue; }
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) { out[key] = true; }
    else { out[key] = val; i++; }
  }
  return out;
}

function readStdin() {
  return new Promise(resolve => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', c => { buf += c; });
    process.stdin.on('end', () => resolve(buf));
    process.stdin.on('error', () => resolve(buf));
  });
}

async function main() {
  const args = parseArgv(process.argv.slice(2));

  if (args.__newRun) {
    const { startMs, runId } = startNewRun();
    process.stdout.write(JSON.stringify({ ok: true, runId, startedAt: new Date(startMs).toISOString() }) + '\n');
    return;
  }

  const isHeartbeat = !!args.__heartbeat;

  let event;
  if (args.__stdin) {
    const raw = await readStdin();
    try { event = JSON.parse(raw); }
    catch (e) { process.stderr.write(`[Zerovity emit-event] invalid JSON on stdin: ${e.message}\n`); process.exit(2); }
  } else if (args.__json) {
    try { event = JSON.parse(args.__json); }
    catch (e) { process.stderr.write(`[Zerovity emit-event] invalid --json: ${e.message}\n`); process.exit(2); }
  } else {
    delete args.__stdin; delete args.__json;
    delete args.__newRun; delete args.__heartbeat;
    event = foldTokens(args);
    if (event.t != null) event.t = Number(event.t);
  }

  if (isHeartbeat && !event.type) event.type = 'log';

  const enriched = await emitAsync(event);
  process.stdout.write(JSON.stringify(enriched) + '\n');
}

module.exports = { emit, emitAsync, emitHeartbeat, startNewRun, getRunStart, resolveEventsPath, resolveProjectDir, findProjectDir, context, pushPending };

if (require.main === module) {
  main().catch(err => {
    process.stderr.write(`[Zerovity emit-event] ${err.message}\n`);
    process.exit(1);
  });
}
