#!/usr/bin/env node
'use strict';

/**
 * Zerovity Agent Console server (zero-dep).
 *
 * Two modes, one dashboard:
 *
 *   LOCAL (default)  serves the dashboard for ONE project on this machine. It tails
 *                    <project>/.zerovity/events.jsonl and streams new lines to the browser.
 *                      node .zerovity/console/server.js [--port 8787] [--project <dir>] [--open]
 *
 *   HUB  (--hub)     a shared dashboard that many machines, projects and agent sessions send their
 *                    events to (POST /emit). Every session becomes its own tab. Events are kept in
 *                    memory and persisted to <data>/hub-events.jsonl so a restart loses nothing.
 *                      node server.js --hub [--host 0.0.0.0] [--port 8787] [--token <secret>] [--data <dir>]
 *                    Listening on anything but loopback REQUIRES a token (refuses to start without one).
 *
 * Endpoints
 *   GET  /               dashboard (index.html)
 *   GET  /events         text/event-stream: replays the retained history, then streams live
 *   GET  /events.jsonl   raw JSONL of the retained history
 *   GET  /health         {"ok":true,"mode","port","clients","events","project"}
 *   POST /emit           one event, an array, or {"events":[...]}; duplicates (same id) are dropped
 *
 * Access: with a token, every route except / and /health needs it
 *   (Authorization: Bearer <t> | X-Zerovity-Token: <t> | ?token=<t>, the last for EventSource).
 * Without one (loopback only) requests must address a loopback host and writes must be same-origin
 * JSON - a web page you visit must not be able to read or inject events.
 */

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');
const crypto = require('crypto');
const { spawn } = require('child_process');

function parseArgs(argv) {
  const out = { port: null, project: null, open: false, hub: false, host: null, token: null, data: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = parseInt(argv[++i], 10);
    else if (a === '--project') out.project = argv[++i];
    else if (a === '--open') out.open = true;
    else if (a === '--hub') out.hub = true;
    else if (a === '--host') out.host = argv[++i];
    else if (a === '--token') out.token = argv[++i];
    else if (a === '--data') out.data = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const HUB = args.hub;
const PORT = args.port || parseInt(process.env.ZEROVITY_CONSOLE_PORT || '8787', 10);
const HOST = args.host || process.env.ZEROVITY_CONSOLE_HOST || '127.0.0.1';
const TOKEN = (args.token || process.env.ZEROVITY_CONSOLE_TOKEN || '').trim();
const IS_LOOPBACK_BIND = /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(HOST);

const PROJECT_DIR = HUB && !args.project ? null : path.resolve(args.project || process.env.ZEROVITY_PROJECT_DIR || process.cwd());
const CONSOLE_DIR = PROJECT_DIR ? path.join(PROJECT_DIR, '.zerovity', 'console') : null;
const EVENTS_PATH = PROJECT_DIR ? path.join(PROJECT_DIR, '.zerovity', 'events.jsonl') : null;
const INDEX_PATH = path.join(__dirname, 'index.html');
const PID_PATH = CONSOLE_DIR ? path.join(CONSOLE_DIR, 'server.pid') : null;
const DATA_DIR = HUB ? path.resolve(args.data || process.env.ZEROVITY_CONSOLE_DATA || path.join(os.homedir(), '.zerovity-console')) : null;
const HUB_LOG = DATA_DIR ? path.join(DATA_DIR, 'hub-events.jsonl') : null;

const MAX_RETAINED = 20000;      // events kept in memory (oldest dropped)
const REPLAY_LIMIT = 5000;       // events replayed to a newly connected dashboard
const MAX_BODY = 1024 * 1024;

if (!IS_LOOPBACK_BIND && !TOKEN) {
  process.stderr.write(`[Zerovity console] refusing to listen on ${HOST} without an access token (anyone on the network could read and inject events).\n` +
    '  Pass --token <secret> (or ZEROVITY_CONSOLE_TOKEN), or use `zerovity-console`, which generates one.\n');
  process.exit(2);
}

if (PROJECT_DIR) {
  fs.mkdirSync(path.dirname(EVENTS_PATH), { recursive: true });
  if (!fs.existsSync(EVENTS_PATH)) fs.writeFileSync(EVENTS_PATH, '', 'utf8');
}
if (DATA_DIR) fs.mkdirSync(DATA_DIR, { recursive: true });

// ── Event store ───────────────────────────────────────────────────────────────
const clients = new Set();
let store = [];                       // retained events, oldest first
const seenIds = new Set();            // ids of retained events (duplicate suppression)

function remember(ev) {
  store.push(ev);
  if (ev.id) seenIds.add(ev.id);
  if (store.length > MAX_RETAINED + 2000) {
    const drop = store.splice(0, store.length - MAX_RETAINED);
    for (const d of drop) if (d.id) seenIds.delete(d.id);
  }
}

function broadcast(ev) {
  const payload = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) {
    try { res.write(payload); } catch (_) { /* client vanished; cleanup on close */ }
  }
}

/** Accept one event; returns false when it was a duplicate or malformed. */
function accept(ev, persist) {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return false;
  if (ev.id && seenIds.has(ev.id)) return false;
  if (!ev.ts) ev.ts = new Date().toISOString();
  remember(ev);
  broadcast(ev);
  if (persist && HUB_LOG) {
    try { fs.appendFileSync(HUB_LOG, JSON.stringify(ev) + '\n', 'utf8'); } catch (e) { logErr('persist failed: ' + e.message); }
  }
  return true;
}

function log(msg) { process.stdout.write(`[Zerovity console] ${msg}\n`); }
function logErr(msg) { process.stderr.write(`[Zerovity console] ${msg}\n`); }

function tailLines(file, maxLines) {
  try {
    const st = fs.statSync(file);
    const want = Math.min(st.size, 8 * 1024 * 1024);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(want);
    try { fs.readSync(fd, buf, 0, want, st.size - want); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    if (want < st.size) lines.shift();                    // first line may be cut
    return lines.slice(-maxLines);
  } catch (_) { return []; }
}

function parseLine(line, idx) {
  try {
    const ev = JSON.parse(line);
    if (ev && typeof ev === 'object' && !ev.id) ev.id = `line-${idx}-${line.length}`;
    return ev;
  } catch (_) { return null; }
}

// Hub: reload history persisted by a previous run.
if (HUB && HUB_LOG) {
  tailLines(HUB_LOG, MAX_RETAINED).forEach((l, i) => { const ev = parseLine(l, i); if (ev) remember(ev); });
  log(`hub history restored: ${store.length} events from ${HUB_LOG}`);
}

/**
 * Local mode: tail events.jsonl and broadcast each new line exactly once.
 * - Watches the DIRECTORY, not the file: a run rotation renames events.jsonl and creates a new
 *   one, and a file watch keeps following the renamed (archived) inode on Linux/macOS.
 * - Reads are serialized (fs.watch fires several times per write).
 * - A trailing partial line is held back until its newline arrives.
 * - A shrinking file means a new run: the retained history is dropped and dashboards are told.
 */
function tailEventsFile() {
  tailLines(EVENTS_PATH, REPLAY_LIMIT).forEach((l, i) => { const ev = parseLine(l, i); if (ev) remember(ev); });
  let offset = 0;
  try { offset = fs.statSync(EVENTS_PATH).size; } catch (_) { offset = 0; }
  let reading = false, again = false, partial = '', seq = 0;

  function drain() {
    if (reading) { again = true; return; }
    reading = true;
    fs.stat(EVENTS_PATH, (err, st) => {
      const done = () => { reading = false; if (again) { again = false; drain(); } };
      if (err || !st) return done();
      if (st.size < offset) {                              // truncated or rotated: a new run
        offset = 0; partial = '';
        store = []; seenIds.clear();
        broadcast({ type: 'reset', reason: 'new-run', ts: new Date().toISOString() });
      }
      if (st.size === offset) return done();
      const stream = fs.createReadStream(EVENTS_PATH, { start: offset, end: st.size - 1 });
      let buf = '';
      stream.on('data', chunk => { buf += chunk.toString('utf8'); });
      stream.on('error', () => done());
      stream.on('end', () => {
        offset = st.size;
        const lines = (partial + buf).split(/\r?\n/);
        partial = lines.pop();                             // '' when the chunk ended on a newline
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = parseLine(line, ++seq + 1e6);
          if (ev) accept(ev, false);
        }
        done();
      });
    });
  }

  const dir = path.dirname(EVENTS_PATH);
  const name = path.basename(EVENTS_PATH);
  try {
    fs.watch(dir, { persistent: false }, (_evt, filename) => { if (!filename || filename === name) drain(); });
  } catch (e) {
    logErr('watch failed, falling back to polling: ' + e.message);
    setInterval(drain, 1000).unref();
  }
}

// ── Access control ───────────────────────────────────────────────────────────
const LOOPBACK_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i;
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i;

function tokenOk(req, query) {
  if (!TOKEN) return true;
  const h = req.headers;
  const given = (h['x-zerovity-token'] || (h.authorization || '').replace(/^Bearer\s+/i, '') || query.token || '').toString().trim();
  if (!given) return false;
  const a = Buffer.from(given), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sameProject(a, b) {
  const norm = p => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function serveEventsSSE(req, res) {
  // No CORS header: the dashboard is served by this same server (same origin). A wildcard
  // allow-origin would let any web page the developer visits read the event stream.
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(':\n\n');
  const replay = store.slice(-REPLAY_LIMIT);
  for (const ev of replay) res.write(`data: ${JSON.stringify(ev)}\n\n`);
  clients.add(res);
  const keepalive = setInterval(() => { try { res.write(':\n\n'); } catch (_) { /* handled on close */ } }, 20000);
  req.on('close', () => { clearInterval(keepalive); clients.delete(res); });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const u = url.parse(req.url, true);
  const p = u.pathname;
  const q = u.query || {};

  // Loopback-only (no token) deployments must be addressed by a loopback name (DNS rebinding).
  if (!TOKEN && !LOOPBACK_HOST.test(String(req.headers.host || ''))) {
    res.writeHead(421, { 'Content-Type': 'text/plain' });
    res.end('misdirected request');
    return;
  }

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    fs.readFile(INDEX_PATH, (err, data) => {
      if (err) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('index.html missing at ' + INDEX_PATH); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }

  if (req.method === 'GET' && p === '/health') {
    json(res, 200, {
      ok: true, mode: HUB ? 'hub' : 'local', port: PORT, clients: clients.size, events: store.length,
      auth: !!TOKEN,
      // The project path is only disclosed on loopback with no token (the launcher uses it to tell
      // "my console" from another project's).
      ...(PROJECT_DIR && !TOKEN ? { project: PROJECT_DIR } : {}),
    });
    return;
  }

  if (!tokenOk(req, q)) { json(res, 401, { ok: false, error: 'unauthorized' }); return; }

  if (req.method === 'GET' && p === '/events') { serveEventsSSE(req, res); return; }

  if (req.method === 'GET' && p === '/events.jsonl') {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(store.map(e => JSON.stringify(e)).join('\n') + (store.length ? '\n' : ''));
    return;
  }

  if (req.method === 'POST' && p === '/emit') {
    if (!TOKEN) {
      const origin = req.headers.origin;
      const isJson = /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
      if ((origin && !LOOPBACK_ORIGIN.test(origin)) || !isJson) { json(res, 403, { ok: false, error: 'forbidden' }); return; }
      // An emitter names the project it belongs to; refuse events meant for a different project.
      const claimed = req.headers['x-zerovity-project'];
      if (PROJECT_DIR && claimed && !sameProject(String(claimed), PROJECT_DIR)) {
        json(res, 409, { ok: false, error: 'wrong project', serving: PROJECT_DIR });
        return;
      }
    }
    try {
      const body = JSON.parse(await readBody(req));
      const list = Array.isArray(body) ? body : Array.isArray(body && body.events) ? body.events : [body];
      let accepted = 0;
      for (const ev of list) {
        if (PROJECT_DIR && !HUB) {
          // Local mode: the project's own events.jsonl is the source of truth, so keep it complete.
          if (ev && typeof ev === 'object') { try { fs.appendFileSync(EVENTS_PATH, JSON.stringify(ev) + '\n', 'utf8'); accepted++; } catch (e) { logErr('append failed: ' + e.message); } }
        } else if (accept(ev, true)) accepted++;
      }
      json(res, 200, { ok: true, accepted, received: list.length });
    } catch (e) {
      json(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

function openBrowser(target) {
  try {
    const platform = process.platform;
    if (platform === 'win32') {
      // rundll32 takes the URL as a plain argument; `cmd /c start "" <url>` has its empty
      // title mangled by Node's argument quoting.
      spawn('rundll32', ['url.dll,FileProtocolHandler', target], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (platform === 'darwin') {
      spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (e) {
    logErr('browser open failed: ' + e.message);
  }
}

function writePid() {
  if (!PID_PATH) return;
  try { fs.mkdirSync(CONSOLE_DIR, { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(PID_PATH, String(process.pid), 'utf8'); } catch (_) {}
  process.on('exit', () => { try { fs.unlinkSync(PID_PATH); } catch (_) {} });
}

server.on('error', err => {
  if (err && err.code === 'EADDRINUSE') {
    log(`port ${PORT} already in use — assuming console is already running.`);
    process.exit(0);
  }
  logErr('server error: ' + err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  writePid();
  if (!HUB) tailEventsFile();
  const shown = IS_LOOPBACK_BIND ? 'localhost' : HOST;
  const target = `http://${shown}:${PORT}/${HUB ? '' : '?sse=/events'}`;
  log(`${HUB ? 'hub' : 'local'} console listening on ${target}`);
  if (PROJECT_DIR) { log(`project: ${PROJECT_DIR}`); log(`events:  ${EVENTS_PATH}`); }
  if (HUB) log(`history: ${HUB_LOG}`);
  if (TOKEN) log('access token required (X-Zerovity-Token / Authorization: Bearer / ?token=)');
  if (args.open) openBrowser(target);
});
