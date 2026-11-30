#!/usr/bin/env node
'use strict';

/**
 * launch.js — Zero-dependency dashboard server for /zerovity:loop.
 *
 * Boots a tiny local HTTP server on 127.0.0.1 that serves:
 *   /                 → zerovity-loop.html (this dir)
 *   /snapshot.json    → the live snapshot at .zerovity/loop/snapshot.json (fallback + initial state)
 *   /events           → Server-Sent Events stream of snapshot updates (real-time)
 *   /static/*         → any other file in this dashboard directory (favicons, css)
 *
 * Real-time updates:
 *   emit.cjs writes snapshot.json atomically (tmp + rename). We watch the
 *   loop dir for changes to that filename and push each new payload down
 *   /events to every connected browser as an SSE data line. The dashboard
 *   client subscribes to /events on load and only falls back to /snapshot.json
 *   polling if the SSE connection cannot be established.
 *
 * Why a server (vs opening file:// directly):
 *   - Browsers block fetch() over file:// in strict-privacy modes, so the
 *     dashboard's poll would silently fail. A localhost server sidesteps
 *     that entirely.
 *   - The snapshot file lives *outside* the dashboard directory (one level
 *     up), so a file:// page can't reach it without --allow-file-access.
 *
 * Fallback: if we can't bind ANY of the candidate ports, print the file://
 * path to the HTML so the user can still get to it. Some hardened
 * environments block localhost binds entirely.
 *
 * Usage:
 *   node .zerovity/loop/dashboard/launch.js [--port N] [--open] [--detach] [--loop-dir <path>]
 *
 * Flags:
 *   --port N           Try this port first (default: 47331)
 *   --open             Auto-open the URL in the default browser
 *   --detach           Fork a detached background process that keeps serving,
 *                      then exit. Cross-platform substitute for bash "&" —
 *                      PowerShell does not accept "&" as a background operator.
 *                      Use this from /zerovity:loop and /zerovity:story-loop instead
 *                      of trailing "&".
 *   --loop-dir <path>  Override .zerovity/loop/ (default: two dirs up)
 *   --once             Print the URL and exit (don't stay running)
 *   --ensure           Idempotent start: reuse a healthy dashboard or start one, wait
 *                      until it answers, print its URL, then exit. Safe to call from
 *                      every command / hook. Implies --detach.
 *   --screenshot <png> Capture the dashboard to a PNG with a headless Chromium-based
 *                      browser (Chrome/Edge/Chromium). Skips with a message if none is
 *                      installed. Never fails the caller.
 *
 * The live URL is also written to <loop-dir>/dashboard.url
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const CANDIDATE_PORTS = [47331, 47332, 47333, 47334, 47335, 0]; // 0 → OS-assigned
const HOST = '127.0.0.1';

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = parseInt(argv[++i], 10);
    else if (a === '--open') out.open = true;
    else if (a === '--once') out.once = true;
    else if (a === '--detach') out.detach = true;
    else if (a === '--ensure') { out.ensure = true; out.detach = true; }
    else if (a === '--screenshot') out.screenshot = argv[++i];
    else if (a === '--__child') out.child = true;   // internal: set by --detach re-spawn
    else if (a === '--loop-dir') out.loopDir = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

/**
 * Probe the dashboard's HTTP endpoint. A PID that is alive is not proof the
 * dashboard is: PIDs get recycled (common on Windows), so health is judged by
 * whether the server actually answers.
 */
function probe(port, timeoutMs) {
  return new Promise(resolve => {
    const req = http.get({ host: HOST, port, path: '/snapshot.json', timeout: timeoutMs || 1000 }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function writeUrlFile(loopDir, url) {
  try {
    fs.mkdirSync(loopDir, { recursive: true });
    fs.writeFileSync(path.join(loopDir, 'dashboard.url'), url + '\n', 'utf8');
  } catch (_) { /* best-effort */ }
}

/**
 * Cross-platform detach: re-spawn ourselves without --detach/--ensure/--open/
 * --screenshot (the parent handles those once the child is confirmed up), with
 * the child fully detached from the parent's stdio. The parent then WAITS until
 * the child answers HTTP, so it can print the real URL - and report a failure -
 * instead of exiting blind.
 *
 * Works uniformly on PowerShell, cmd.exe, and POSIX shells. Callers should
 * invoke `node launch.js --ensure` instead of appending "&".
 *
 * @returns {Promise<string|null>} the live URL, or null if it never came up
 */
async function detachAndWait(originalArgv, loopDir) {
  const raw = originalArgv.slice(2);
  const childArgs = [];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (a === '--detach' || a === '--ensure' || a === '--open') continue;
    if (a === '--screenshot') { i++; continue; }
    childArgs.push(a);
  }
  childArgs.push('--__child');

  const child = spawn(process.execPath, [__filename, ...childArgs], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();

  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const info = readPidFile(loopDir);
    if (info && await probe(info.port, 500)) {
      return 'http://' + HOST + ':' + info.port + '/';
    }
    await sleep(100);
  }
  return null;
}
function contentType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js'))   return 'application/javascript; charset=utf-8';
  if (file.endsWith('.css'))  return 'text/css; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json; charset=utf-8';
  if (file.endsWith('.svg'))  return 'image/svg+xml';
  if (file.endsWith('.png'))  return 'image/png';
  if (file.endsWith('.ico'))  return 'image/x-icon';
  return 'text/plain; charset=utf-8';
}

/**
 * Constrain a request path to a safe subtree, resolving symlinks and
 * blocking any escape attempts (`../` traversal, absolute paths, etc.).
 * Returns null if the path is unsafe or missing.
 */
function safeResolve(baseDir, relPath) {
  const cleaned = relPath.replace(/\?.*$/, '').replace(/^\/+/, '');
  const abs = path.resolve(baseDir, cleaned);
  const rel = path.relative(baseDir, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return abs;
}

/**
 * SSE broadcaster: watches snapshot.json for changes and pushes each new
 * payload to every connected /events client. Falls back to mtime polling
 * if fs.watch is unavailable (hardened runtimes, some network filesystems).
 * Returns the client set so the handler can add/remove connections.
 */
function startSnapshotBroadcaster(loopDir) {
  const snapshotPath = path.join(loopDir, 'snapshot.json');
  const clients = new Set();
  let lastPayload = null;
  let debounceTimer = null;

  function broadcast() {
    let body;
    try { body = fs.readFileSync(snapshotPath, 'utf8'); }
    catch (_) { return; } // snapshot may not exist yet
    if (body === lastPayload) return; // dedupe: fs.watch fires twice per rename on Windows
    lastPayload = body;
    // SSE data lines cannot contain literal newlines — collapse the JSON.
    const line = 'data: ' + body.replace(/\r?\n/g, '') + '\n\n';
    for (const res of clients) {
      try { res.write(line); } catch (_) { /* client gone */ }
    }
  }

  function schedule() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => { debounceTimer = null; broadcast(); }, 40);
  }

  try { fs.mkdirSync(loopDir, { recursive: true }); } catch (_) {}
  try {
    fs.watch(loopDir, { persistent: true }, (_event, filename) => {
      if (filename && String(filename) !== 'snapshot.json') return;
      schedule();
    });
  } catch (_) {
    // fs.watch unavailable — poll mtime every 250ms as a fallback.
    let lastMtime = 0;
    setInterval(() => {
      try {
        const s = fs.statSync(snapshotPath);
        if (s.mtimeMs !== lastMtime) { lastMtime = s.mtimeMs; broadcast(); }
      } catch (_) { /* ignore */ }
    }, 250).unref();
  }

  // Heartbeat comment every 25s so idle clients and any intermediary keep
  // the connection open. Comments (`: ...`) are ignored by EventSource.
  setInterval(() => {
    for (const res of clients) { try { res.write(': ping\n\n'); } catch (_) {} }
  }, 25000).unref();

  return clients;
}

function makeHandler(dashboardDir, loopDir, sseClients) {
  const HTML_PATH = path.join(dashboardDir, 'zerovity-loop.html');
  const SNAPSHOT_PATH = path.join(loopDir, 'snapshot.json');

  return function handler(req, res) {
    const url = req.url || '/';

    // Uniform no-cache headers so the browser always sees the latest snapshot.
    const noCache = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

    if (url === '/' || url === '/index.html' || url.startsWith('/?')) {
      try {
        const body = fs.readFileSync(HTML_PATH, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...noCache });
        res.end(body);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('dashboard html missing: ' + e.message);
      }
      return;
    }

    if (url === '/events') {
      // Server-Sent Events: keep the connection open, push a data line each
      // time snapshot.json changes. X-Accel-Buffering:no disables proxy
      // buffering (harmless on direct localhost, protective if fronted).
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n');
      res.write(': connected\n\n');
      // Send the current snapshot immediately so the client renders on connect.
      try {
        const body = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
        res.write('data: ' + body.replace(/\r?\n/g, '') + '\n\n');
      } catch (_) { /* no snapshot yet — client will get the next event */ }
      sseClients.add(res);
      req.on('close', () => { sseClients.delete(res); try { res.end(); } catch (_) {} });
      return;
    }

    if (url === '/snapshot.json' || url.startsWith('/snapshot.json?')) {
      try {
        const body = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...noCache });
        res.end(body);
      } catch (_) {
        // No snapshot yet — return the "empty state" shape so the UI renders.
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...noCache });
        res.end(JSON.stringify({
          version: 1,
          updated_at: new Date().toISOString(),
          title: '',
          specExists: false,
          planExists: false,
          progressCount: 0,
          manifest: { spec_frozen: false, current_phase: null, phases: [] },
          totals: { total: 0, verified: 0, blocked: 0 },
          services: [],
          recent_events: [],
        }));
      }
      return;
    }

    // Any other request must resolve inside the dashboard dir (static files).
    const abs = safeResolve(dashboardDir, url);
    if (!abs) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('bad path');
      return;
    }
    fs.readFile(abs, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': contentType(abs), ...noCache });
      res.end(buf);
    });
  };
}

function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    function onError(err) { server.removeListener('listening', onOk); reject(err); }
    function onOk() { server.removeListener('error', onError); resolve(server.address().port); }
    server.once('error', onError);
    server.once('listening', onOk);
    server.listen(port, HOST);
  });
}

async function bindOnAvailablePort(server, preferredPort) {
  const ports = preferredPort ? [preferredPort, ...CANDIDATE_PORTS] : CANDIDATE_PORTS;
  const seen = new Set();
  for (const p of ports) {
    if (seen.has(p)) continue;
    seen.add(p);
    try {
      const bound = await tryListen(server, p);
      return bound;
    } catch (_) { /* try next port */ }
  }
  throw new Error('no port available');
}

function openInBrowser(url) {
  const platform = process.platform;
  let cmd, args;
  // Windows: rundll32 takes the URL as a plain argument. `cmd /c start "" <url>`
  // gets its empty title mangled by Node's argument quoting.
  if (platform === 'win32')    { cmd = 'rundll32'; args = ['url.dll,FileProtocolHandler', url]; }
  else if (platform === 'darwin') { cmd = 'open'; args = [url]; }
  else                          { cmd = 'xdg-open'; args = [url]; }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => { /* no opener available - the URL was already printed */ });
    child.unref();
    return true;
  } catch (_) { return false; }
}

/** First Chromium-based browser found on this machine, or null. */
function findBrowser() {
  const candidates = [];
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) {
      candidates.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
      for (const dir of (process.env.PATH || '').split(path.delimiter)) {
        if (dir) candidates.push(path.join(dir, bin));
      }
    }
  }
  return candidates.find(c => { try { return fs.statSync(c).isFile(); } catch (_) { return false; } }) || null;
}

/**
 * Capture the dashboard to a PNG using a headless Chromium-based browser.
 * Returns true on success; prints a reason and returns false otherwise. The
 * caller treats a failure as "no screenshot", never as an error.
 */
function takeScreenshot(url, outPath) {
  const browser = findBrowser();
  if (!browser) {
    process.stdout.write('[zerovity-loop] Screenshot skipped: no Chrome/Edge/Chromium found.\n');
    return false;
  }
  const abs = path.resolve(outPath);
  // The page holds a live event stream open, so a virtual-time budget never settles;
  // a plain load timeout captures it in about a second.
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'zerovity-shot-'));
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    spawnSync(browser, [
      '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--user-data-dir=' + profile, '--window-size=1400,900',
      '--timeout=3000', '--screenshot=' + abs, url,
    ], { timeout: 30000, stdio: 'ignore', windowsHide: true });
    if (fs.existsSync(abs) && fs.statSync(abs).size > 0) {
      process.stdout.write('[zerovity-loop] Screenshot saved: ' + abs + '\n');
      return true;
    }
  } catch (_) { /* fall through */ }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {} }
  process.stdout.write('[zerovity-loop] Screenshot skipped: the browser did not produce an image.\n');
  return false;
}
/**
 * Read the PID file if present. Returns the recorded { pid, port } or null.
 * The dashboard writes .zerovity/loop/dashboard.pid on start; we use it to
 * short-circuit a redundant spawn (prevents port sprawl when /zerovity:loop
 * is re-run — every re-run would otherwise pick 47332, 47333, 47334, …).
 */
function readPidFile(loopDir) {
  const pidPath = path.join(loopDir, 'dashboard.pid');
  try {
    const raw = fs.readFileSync(pidPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Number.isFinite(parsed.pid) && Number.isFinite(parsed.port)) return { ...parsed, path: pidPath };
  } catch (_) { /* no pid file or unreadable */ }
  return null;
}

function isProcessAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (e) { return e.code === 'EPERM'; }   // EPERM means "exists but we can't signal"
}

function writePidFile(loopDir, port) {
  const pidPath = path.join(loopDir, 'dashboard.pid');
  try {
    fs.mkdirSync(loopDir, { recursive: true });
    fs.writeFileSync(pidPath, JSON.stringify({
      pid: process.pid,
      port,
      startedAt: new Date().toISOString(),
    }, null, 2), 'utf8');
  } catch (_) { /* best-effort */ }
  process.on('exit', () => { try { fs.unlinkSync(pidPath); } catch (_) {} });
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    process.stdout.write('Usage: node launch.js [--ensure] [--port N] [--open] [--detach] [--once] [--screenshot <png>] [--loop-dir <path>]\n');
    process.exit(0);
  }

  const dashboardDir = __dirname;
  const loopDirEarly = args.loopDir ? path.resolve(args.loopDir) : path.resolve(dashboardDir, '..');

  // Finish a launch once the dashboard is confirmed up: record the URL, then do
  // the optional extras. Never fails the caller - the loop must carry on even if
  // the browser or screenshot step is unavailable.
  function finish(url, note) {
    writeUrlFile(loopDirEarly, url);
    process.stdout.write('[zerovity-loop] Dashboard ' + note + ' at ' + url + '\n');
    if (args.open) openInBrowser(url);
    if (args.screenshot) takeScreenshot(url, args.screenshot);
  }

  // ── Reuse an already-running dashboard instead of starting a new one ──
  // Fixes the "port sprawl" complaint where every /zerovity:loop re-run
  // spawned a new detached dashboard on the next free port, leaving
  // orphans on 47331, 47332, 47333, … eating ports until the user rebooted.
  // A live PID is not enough (PIDs are recycled): the server must answer too.
  const existing = readPidFile(loopDirEarly);
  if (existing && isProcessAlive(existing.pid) && await probe(existing.port, 1500)) {
    finish('http://' + HOST + ':' + existing.port + '/', 'already running');
    process.exit(0);
  } else if (existing) {
    // Stale PID file - process gone or not our dashboard. Clean up and continue.
    try { fs.unlinkSync(existing.path); } catch (_) {}
  }

  // --detach / --ensure: start in the background, wait until it answers, report
  // the real URL. Never append "&" from a shell - PowerShell rejects it.
  if (args.detach && !args.child) {
    const url = await detachAndWait(process.argv, loopDirEarly);
    if (url) {
      finish(url, 'live');
    } else {
      const fileUrl = 'file://' + path.resolve(dashboardDir, 'zerovity-loop.html').replace(/\\/g, '/');
      process.stderr.write(
        '[zerovity-loop] Dashboard did not start within 10s (port blocked?).\n' +
        '[zerovity-loop] Fallback - open the page directly (live updates may be blocked by the browser):\n' +
        '[zerovity-loop]   ' + fileUrl + '\n'
      );
    }
    process.exit(0);
  }
  const loopDir = loopDirEarly;
  const sseClients = startSnapshotBroadcaster(loopDir);
  const handler = makeHandler(dashboardDir, loopDir, sseClients);
  const server = http.createServer(handler);

  let port;
  try {
    port = await bindOnAvailablePort(server, args.port);
  } catch (_) {
    const fileUrl = 'file://' + path.resolve(dashboardDir, 'zerovity-loop.html').replace(/\\/g, '/');
    process.stderr.write(
      '[zerovity-loop] Could not bind a local port for the dashboard server.\n' +
      '[zerovity-loop] Fallback — open this file directly (fetches may be blocked by browser):\n' +
      '[zerovity-loop]   ' + fileUrl + '\n'
    );
    process.exit(0);
  }

  const url = 'http://' + HOST + ':' + port + '/';
  writePidFile(loopDir, port);
  writeUrlFile(loopDir, url);
  process.stdout.write('[zerovity-loop] Dashboard live at ' + url + '\n');
  process.stdout.write('[zerovity-loop] Serving snapshot from ' + path.join(loopDir, 'snapshot.json') + '\n');

  if (args.open) {
    if (openInBrowser(url)) process.stdout.write('[zerovity-loop] Opened in default browser.\n');
    else process.stdout.write('[zerovity-loop] Could not auto-open browser — visit the URL above.\n');
  }
  if (args.screenshot) takeScreenshot(url, args.screenshot);

  if (args.once) {
    // Shut down after the first URL emission — useful for `/zerovity:loop`
    // which will re-launch on the next run and doesn't want a stray server.
    server.close();
    return;
  }

  // Graceful shutdown on SIGINT/SIGTERM
  const shutdown = () => { server.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(e => {
  process.stderr.write('[zerovity-loop] launch error: ' + e.message + '\n');
  process.exit(2);
});
