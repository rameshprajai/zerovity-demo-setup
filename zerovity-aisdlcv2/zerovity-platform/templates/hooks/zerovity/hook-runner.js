#!/usr/bin/env node
'use strict';

/**
 * Zerovity hook runner
 * --------------------
 * A platform-neutral entry point for the checks that the stdin-driven hook
 * scripts (secret-scanner.js, invariant-check.js, ...) perform on tools that
 * pipe JSON into hooks. Platforms that cannot do that - Kiro hook files, git
 * hooks, and hookless tools (Copilot, Codex, OpenCode, Gemini, Antigravity) -
 * call this instead:
 *
 *   node .zerovity/hooks/hook-runner.js graph-update   refresh the knowledge graph if source changed
 *   node .zerovity/hooks/hook-runner.js invariants     evaluate the invariant catalog
 *   node .zerovity/hooks/hook-runner.js secrets [--staged]   scan changed (or staged) files for hardcoded secrets
 *   node .zerovity/hooks/hook-runner.js impact <file>  blast radius of one file
 *   node .zerovity/hooks/hook-runner.js changed        blast radius of everything changed now
 *   node .zerovity/hooks/hook-runner.js session-end    graph-update + short summary
 *   node .zerovity/hooks/hook-runner.js console [--port N] [--open]   start (or reuse) the live Agent Console
 *
 * Run from the project root. Output is deliberately short: it ends up in an
 * agent's context on some platforms. Exit codes: 0 ok, 1 findings. graph-update
 * and session-end never fail (they must not block a commit or a session).
 */

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const cwd = process.cwd();
const LIB = path.join(__dirname, 'lib');

function out(msg) { process.stdout.write(msg + '\n'); }
function warn(msg) { process.stderr.write(`[Zerovity] ${msg}\n`); }

function audit(entry) {
  try {
    const log = path.join(cwd, '.zerovity', 'audit.jsonl');
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8');
  } catch (_) { /* best-effort */ }
}

// ── graph-update ─────────────────────────────────────────────────────────────
function graphUpdate() {
  // The real (CommonJS) copy lives under .zerovity/scripts/; scripts/ holds a launcher.
  const direct = path.join(cwd, '.zerovity', 'scripts', 'build-knowledge-graph.js');
  const builder = fs.existsSync(direct) ? direct : path.join(cwd, 'scripts', 'build-knowledge-graph.js');
  if (!fs.existsSync(builder)) {
    warn('graph builder not found (.zerovity/scripts/build-knowledge-graph.js) - skipping graph update.');
    return 0;
  }
  const r = childProcess.spawnSync(process.execPath, [builder, '--update', '--quiet'], {
    cwd, encoding: 'utf8', timeout: 5 * 60 * 1000,
  });
  if (r.error || r.status !== 0) {
    warn(`graph update failed: ${(r.error && r.error.message) || String(r.stderr || '').trim().split('\n')[0] || 'unknown error'}`);
    audit({ hook: 'graph-update', event: 'graph_update_failed' });
    return 0; // never block
  }
  audit({ hook: 'graph-update', event: 'graph_update_ok' });
  return 0;
}

// ── invariants ───────────────────────────────────────────────────────────────
function invariants() {
  let engine;
  try { engine = require(path.join(LIB, 'invariants.cjs')); }
  catch (e) { warn(`invariant engine unavailable: ${e.message}`); return 0; }
  const res = engine.evaluate(cwd);
  const summary = res.summary || {};
  const failures = engine.renderFailures(res.results);
  out(failures || 'invariants OK');
  out(JSON.stringify(summary));
  return summary.errors ? 1 : 0;
}

// ── secrets ──────────────────────────────────────────────────────────────────
function changedFiles(staged) {
  const run = args => {
    try {
      const r = childProcess.spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 8000 });
      return r.status === 0 ? String(r.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean) : null;
    } catch (_) { return null; }
  };
  // Pre-commit: exactly what is about to be committed (added/copied/modified), nothing else.
  if (staged) return run(['diff', '--cached', '--name-only', '--diff-filter=ACM']);
  const tracked = run(['diff', '--name-only', 'HEAD']);
  const untracked = run(['ls-files', '--others', '--exclude-standard']);
  if (tracked === null && untracked === null) return null;
  return [...new Set([...(tracked || []), ...(untracked || [])])];
}

function secrets(args) {
  const { isScannable, scanContent } = require(path.join(LIB, 'secret-patterns.cjs'));
  const staged = Array.isArray(args) && args.includes('--staged');
  const files = changedFiles(staged);
  if (files === null) { out('secrets: git unavailable - nothing scanned'); return 0; }

  const findings = [];
  for (const rel of files) {
    if (!isScannable(rel)) continue;
    const abs = path.join(cwd, rel);
    let text;
    try {
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > 1024 * 1024) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch (_) { continue; }
    const hit = scanContent(text);
    if (hit.length) findings.push({ file: rel.replace(/\\/g, '/'), rules: hit });
  }

  if (!findings.length) { out(`secrets OK (${files.length} changed file(s) scanned)`); return 0; }
  for (const f of findings) out(`SECRET? ${f.file}: ${f.rules.join(', ')}`);
  out('Move these values to environment variables before committing.');
  audit({ hook: 'secret-scanner', event: 'secret_detected', files: findings.map(f => f.file) });
  return 1;
}

// ── impact / changed ─────────────────────────────────────────────────────────
function graphLib() {
  try { return require(path.join(LIB, 'graph-query.cjs')); }
  catch (e) { warn(`graph query unavailable: ${e.message}`); return null; }
}

function impactCmd(file) {
  const g = graphLib();
  if (!g) return 0;
  if (!file) { warn('usage: hook-runner.js impact <file>'); return 1; }
  out(JSON.stringify(g.impact(cwd, file.replace(/\\/g, '/')), null, 2));
  return 0;
}

function changedCmd() {
  const g = graphLib();
  if (!g) return 0;
  const r = g.impactOfChanges(cwd);
  if (r.error) { out(r.error); return 0; }
  out(JSON.stringify({ changed: r.changed, affected: r.affected, hubs: r.hubs }, null, 2));
  return 0;
}

// ── session-end ──────────────────────────────────────────────────────────────
function sessionEnd() {
  graphUpdate();
  const g = graphLib();
  if (g) {
    const s = g.status(cwd);
    if (s.exists) out(`graph: ${s.files} files, ${s.edges} edges${s.stale ? ' (built at an older commit)' : ''}`);
    else out('graph: not built yet - run /zerovity:knowledge-graph');
  }
  return 0;
}

// ── console ──────────────────────────────────────────────────────────────────
// One reliable, cross-platform way to start the live Agent Console, so a command does not
// depend on an agent composing background-process syntax for the current shell.
/**
 * Ask whatever is listening on `port` who it is. Resolves to:
 *   { up: false }                       nothing answering
 *   { up: true, project: '<dir>' }      a Zerovity console (reports the project it serves)
 *   { up: true, project: null }         something else is using the port
 */
function probeConsole(port, timeoutMs) {
  return new Promise(resolve => {
    const req = require('http').get({ host: '127.0.0.1', port, path: '/health', timeout: timeoutMs || 800 }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(body);
          resolve({ up: true, project: j && j.ok && typeof j.project === 'string' ? j.project : null });
        } catch (_) { resolve({ up: true, project: null }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ up: false }); });
    req.on('error', () => resolve({ up: false }));
  });
}

function sameDir(a, b) {
  const norm = p => path.resolve(String(p)).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = childProcess.spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => { /* no opener: the URL is printed */ });
    child.unref();
  } catch (_) { /* printed URL is enough */ }
}

/** GET <url>/health with a short timeout. Resolves { ok, info?, error? }. */
function probeRemote(cfg) {
  return new Promise(resolve => {
    try {
      const u = new URL(cfg.url.replace(/\/$/, '') + '/health');
      const lib = u.protocol === 'https:' ? require('https') : require('http');
      const req = lib.get({ hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname, timeout: 3000 }, res => {
        let b = '';
        res.on('data', c => { b += c; });
        res.on('end', () => { try { resolve({ ok: res.statusCode === 200, info: JSON.parse(b) }); } catch (_) { resolve({ ok: false }); } });
      });
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timed out' }); });
      req.on('error', e => resolve({ ok: false, error: e.code || e.message }));
    } catch (e) { resolve({ ok: false, error: e.message }); }
  });
}

async function consoleCmd(args) {
  // Where does this project's dashboard live? (.zerovity/console.json, chosen at install time)
  let cfg = { mode: 'local' };
  try { cfg = require(path.join(LIB, 'console-config.cjs')).read(cwd); } catch (_) { /* default: local */ }

  if (cfg.mode === 'off') {
    out('Agent Console is turned off for this project (.zerovity/console.json). Continuing headless.');
    return 0;
  }

  if (cfg.mode === 'remote') {
    // A shared dashboard elsewhere: no local server. Events are written locally and sent to it by the
    // emitter, so this session shows up there as its own tab.
    const emitter = path.join(__dirname, 'lib', 'emit-event.cjs');
    if (fs.existsSync(emitter)) childProcess.spawnSync(process.execPath, [emitter, '--new-run'], { cwd, stdio: 'ignore', timeout: 10000 });
    const r = await probeRemote(cfg);
    if (!r.ok) {
      out(`Remote Agent Console ${cfg.url} is not reachable${r.error ? ' (' + r.error + ')' : ''}. Continuing - events are recorded locally and delivered once it is up.`);
      return 0;
    }
    if (r.info && r.info.auth && !cfg.token) {
      out(`Remote Agent Console ${cfg.url} requires an access token. Set ZEROVITY_CONSOLE_TOKEN or .zerovity/console.secret. Continuing headless.`);
      return 0;
    }
    out(`Zerovity Agent Console (remote) at ${cfg.url} - this session's events appear there as their own tab`);
    // The token goes in the URL fragment (never sent to a server) and is NOT printed: output lands in the model's context.
    if (args.includes('--open')) openBrowser(`${cfg.url}/${cfg.token ? '#token=' + encodeURIComponent(cfg.token) : ''}`);
    return 0;
  }

  const dir = path.join(cwd, '.zerovity', 'console');
  const server = path.join(dir, 'server.js');
  if (!fs.existsSync(server) || !fs.existsSync(path.join(dir, 'index.html'))) {
    out('Console runtime not installed. Run the Zerovity installer to enable the live dashboard.');
    return 0; // the workflow continues headless
  }
  const i = args.indexOf('--port');
  const wanted = parseInt((i >= 0 && args[i + 1]) || process.env.ZEROVITY_CONSOLE_PORT || '8787', 10);

  // Fresh event stream for this run (the previous one is archived).
  const emitter = path.join(__dirname, 'lib', 'emit-event.cjs');
  if (fs.existsSync(emitter)) {
    childProcess.spawnSync(process.execPath, [emitter, '--new-run'], { cwd, stdio: 'ignore', timeout: 10000 });
  }

  // A port may already be serving ANOTHER project's console (several projects, or a leftover
  // server). Only reuse a console that reports THIS project; otherwise move to the next port.
  // Pointing the dashboard at a different project's feed is what "events are emitted but not
  // shown" looks like.
  let chosen = null;
  for (let port = wanted; port < wanted + 20 && chosen === null; port++) {
    const seen = await probeConsole(port, 800);
    if (seen.up && seen.project && sameDir(seen.project, cwd)) { chosen = port; break; }  // ours: reuse
    if (seen.up) continue;                                                                  // someone else's
    const child = childProcess.spawn(process.execPath, [server, '--port', String(port), '--project', cwd], {
      cwd, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on('error', () => { /* handled by the probe below */ });
    child.unref();
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const now = await probeConsole(port, 500);
      if (now.up) { if (now.project && sameDir(now.project, cwd)) chosen = port; break; }
      await new Promise(r => setTimeout(r, 150));
    }
  }

  if (chosen === null) {
    out(`Console did not start (ports ${wanted}-${wanted + 19} busy or blocked). Continuing headless - events are still recorded in .zerovity/events.jsonl.`);
    return 0;
  }
  try { fs.writeFileSync(path.join(dir, 'port'), String(chosen), 'utf8'); } catch (_) { /* best-effort */ }
  // ?sse=/events attaches the dashboard to this project's live feed. Without it the page plays its
  // built-in demo (a scripted run that ends in "SHIPPED"), which looks like a real run but is not.
  const url = `http://localhost:${chosen}/?sse=/events`;
  out(`Zerovity Agent Console live at ${url}${chosen !== wanted ? ` (port ${wanted} was in use by another project)` : ''}`);
  if (args.includes('--open')) openBrowser(url);
  return 0;
}

const COMMANDS = {
  console: a => consoleCmd(a),
  'graph-update': () => graphUpdate(),
  invariants: () => invariants(),
  secrets: a => secrets(a),
  impact: a => impactCmd(a[0]),
  changed: () => changedCmd(),
  'session-end': () => sessionEnd(),
};

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const fn = COMMANDS[cmd];
  if (!fn) {
    warn(`unknown command '${cmd || ''}'. Available: ${Object.keys(COMMANDS).join(', ')}`);
    process.exit(2);
  }
  const neverFails = cmd === 'graph-update' || cmd === 'session-end' || cmd === 'console';
  Promise.resolve()
    .then(() => fn(rest))
    .then(code => process.exit(code || 0))
    .catch(e => { warn(`${cmd} error: ${e.message}`); process.exit(neverFails ? 0 : 1); });
}

main();
