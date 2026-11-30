'use strict';

/**
 * Regressions found while using /zerovity:new-project in Kiro:
 *   - re-running the installer must not wipe the stack chosen during install
 *   - the generated command has no dangling sentence and tells the agent to read the stack
 *   - the console starts from ONE cross-platform command, reuses a running server, and never blocks
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const INSTALL = path.join(ROOT, 'bin', 'install.js');

console.log('\nnew-project.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-np-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
function get(url) {
  return new Promise(resolve => {
    http.get(url, res => { res.resume(); resolve(res.statusCode); }).on('error', () => resolve(0));
  });
}

(async () => {
  // ── 1. Stack survives a flag-less / repeated install ───────────────────────
  {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, '.zerovity'), { recursive: true });
    const chosen = {
      frontend: { framework: 'react', version: '18.3.1' },
      backend: { language: 'typescript', framework: 'express', language_version: '5.4' },
      database: { primary: 'postgresql', primary_version: '16' },
      detected_at: '2020-01-01T00:00:00.000Z', profile: 'default', installed_components: {},
    };
    fs.writeFileSync(path.join(dir, '.zerovity', 'stack.json'), JSON.stringify(chosen), 'utf8');

    const r = spawnSync(process.execPath, [INSTALL, '--codex', '--local', '--profile', 'default'], {
      cwd: dir, input: 'y\n', encoding: 'utf8', timeout: 120000,
    });
    assert.strictEqual(r.status, 0, 'install exits 0: ' + r.stderr);

    const after = JSON.parse(fs.readFileSync(path.join(dir, '.zerovity', 'stack.json'), 'utf8'));
    assert.deepStrictEqual(after.frontend, chosen.frontend, 'frontend preserved');
    assert.deepStrictEqual(after.backend, chosen.backend, 'backend preserved');
    assert.deepStrictEqual(after.database, chosen.database, 'database preserved');
    assert.notStrictEqual(after.detected_at, chosen.detected_at, 'metadata is refreshed');
    assert.ok(after.installed_components.skills.length > 0, 'component list is refreshed');
    cleanup(dir);
    console.log('  ✓ re-running the installer without stack flags keeps the chosen stack');
  }

  // ── 2. Generated /zerovity:new-project is coherent and stack-aware ─────────
  {
    const { generateAllCommands } = require('../../src/generate-commands');
    const stage = tmp();
    generateAllCommands(path.join(ROOT, 'get-things-done', 'commands', 'gtd'), { cursor: stage },
      { gtdDir: path.join(ROOT, 'get-things-done'), platformKey: 'kiro' });
    const text = fs.readFileSync(path.join(stage, 'new-project.md'), 'utf8');

    assert.ok(!/steps of `\s*$/m.test(text), 'no sentence cut off at an open backtick');
    assert.ok(/steps of the workflow in this file/.test(text), 'reference replaced by a readable pointer');
    assert.ok(text.includes('.zerovity/stack.json'), 'tells the agent to read the saved stack');
    assert.ok(/do NOT ask the user to choose a tech stack again/i.test(text), 'forbids re-asking the stack');
    assert.ok(text.includes('node .zerovity/hooks/hook-runner.js console'), 'console is one command');
    assert.ok(!/nohup node|Start-Process node/.test(text), 'no shell-specific background syntax left');
    cleanup(stage);
    console.log('  ✓ generated new-project: no cut-off sentence, reads stack.json, one-command console launch');
  }

  // ── 3. hook-runner console: starts, reuses, records the port, is non-fatal ─
  {
    const dir = tmp();
    fs.cpSync(path.join(ROOT, 'templates', 'hooks', 'zerovity'), path.join(dir, '.zerovity', 'hooks'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'templates', 'console'), path.join(dir, '.zerovity', 'console'), { recursive: true });
    const runner = path.join(dir, '.zerovity', 'hooks', 'hook-runner.js');
    const port = 48000 + Math.floor(Math.random() * 1500);
    const run = () => spawnSync(process.execPath, [runner, 'console', '--port', String(port)], { cwd: dir, encoding: 'utf8', timeout: 30000 });

    try {
      const first = run();
      assert.strictEqual(first.status, 0, first.stderr);
      assert.ok(first.stdout.includes(`Zerovity Agent Console live at http://localhost:${port}/`), first.stdout);
      assert.strictEqual(await get(`http://127.0.0.1:${port}/`), 200, 'console answers');
      assert.strictEqual(fs.readFileSync(path.join(dir, '.zerovity', 'console', 'port'), 'utf8'), String(port), 'port recorded for emit-event');

      const second = run();
      assert.ok(second.stdout.includes('live at'), 'a second call reuses the running console: ' + second.stdout);

      // emit-event finds the console through the recorded port (no env var).
      const emit = spawnSync(process.execPath, [path.join(dir, '.zerovity', 'hooks', 'lib', 'emit-event.cjs'),
        '--agent', 'zerovity-planner', '--type', 'log', '--title', 'hello'], { cwd: dir, encoding: 'utf8', timeout: 15000, env: Object.assign({}, process.env, { ZEROVITY_CONSOLE_PORT: '' }) });
      assert.strictEqual(emit.status, 0, emit.stderr);
      assert.ok(fs.readFileSync(path.join(dir, '.zerovity', 'events.jsonl'), 'utf8').includes('hello'), 'event recorded');
    } finally {
      try {
        const pid = parseInt(fs.readFileSync(path.join(dir, '.zerovity', 'console', 'server.pid'), 'utf8').trim(), 10);
        if (pid) process.kill(pid);
      } catch (_) { /* already gone */ }
      await new Promise(r => setTimeout(r, 300));
      cleanup(dir);
    }

    // Missing runtime: reports it and exits 0 so the workflow continues headless.
    const bare = tmp();
    fs.mkdirSync(path.join(bare, '.zerovity', 'hooks'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'templates', 'hooks', 'zerovity', 'hook-runner.js'), path.join(bare, '.zerovity', 'hooks', 'hook-runner.js'));
    fs.cpSync(path.join(ROOT, 'templates', 'hooks', 'zerovity', 'lib'), path.join(bare, '.zerovity', 'hooks', 'lib'), { recursive: true });
    const none = spawnSync(process.execPath, [path.join(bare, '.zerovity', 'hooks', 'hook-runner.js'), 'console'], { cwd: bare, encoding: 'utf8' });
    assert.strictEqual(none.status, 0);
    assert.ok(/Console runtime not installed/.test(none.stdout), none.stdout);
    cleanup(bare);
    console.log('  ✓ console launcher: starts, waits, reuses, records the port; missing runtime is non-fatal');
  }

  // ── 4. Two projects, one default port: each gets its OWN console and feed ───
  {
    const mk = () => {
      const d = tmp();
      fs.cpSync(path.join(ROOT, 'templates', 'hooks', 'zerovity'), path.join(d, '.zerovity', 'hooks'), { recursive: true });
      fs.cpSync(path.join(ROOT, 'templates', 'console'), path.join(d, '.zerovity', 'console'), { recursive: true });
      return d;
    };
    const A = mk(), B = mk();
    const base = 49500 + Math.floor(Math.random() * 300);
    const runner = d => path.join(d, '.zerovity', 'hooks', 'hook-runner.js');
    const launch = d => spawnSync(process.execPath, [runner(d), 'console', '--port', String(base)], { cwd: d, encoding: 'utf8', timeout: 40000 });
    const emit = (d, title, env) => spawnSync(process.execPath, [path.join(d, '.zerovity', 'hooks', 'lib', 'emit-event.cjs'),
      '--agent', 'zerovity-planner', '--type', 'log', '--title', title], { cwd: d, encoding: 'utf8', timeout: 15000, env: Object.assign({}, process.env, env || {}) });
    const events = d => { try { return fs.readFileSync(path.join(d, '.zerovity', 'events.jsonl'), 'utf8'); } catch (_) { return ''; } };
    const health = port => new Promise(resolve => {
      http.get(`http://127.0.0.1:${port}/health`, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve(JSON.parse(b))); }).on('error', () => resolve(null));
    });

    try {
      const a = launch(A);
      assert.ok(a.stdout.includes(`localhost:${base}/`), 'project A takes the requested port: ' + a.stdout);

      const b = launch(B);
      const bPort = parseInt(fs.readFileSync(path.join(B, '.zerovity', 'console', 'port'), 'utf8'), 10);
      assert.notStrictEqual(bPort, base, 'project B must NOT reuse the console serving project A: ' + b.stdout);
      assert.ok(/in use by another project/.test(b.stdout), 'tells the user why the port differs: ' + b.stdout);
      assert.ok(path.resolve((await health(bPort)).project).toLowerCase() === path.resolve(B).toLowerCase(), 'B\'s console serves B');
      assert.ok(path.resolve((await health(base)).project).toLowerCase() === path.resolve(A).toLowerCase(), 'A\'s console still serves A');

      // Re-running either one reuses its own console.
      assert.ok(launch(A).stdout.includes(`localhost:${base}/`), 'A reuses its own');
      assert.ok(launch(B).stdout.includes(`localhost:${bPort}/`), 'B reuses its own');

      // Events from B reach B's feed only, even when a stale env var points at A's console.
      emit(B, 'from-B', { ZEROVITY_CONSOLE_PORT: String(base) });
      await new Promise(r => setTimeout(r, 400));
      assert.ok(events(B).includes('from-B'), 'B\'s event is recorded in B');
      assert.ok(!events(A).includes('from-B'), 'B\'s event must not leak into A');

      // And a console refuses an event that claims another project.
      const wrong = await new Promise(resolve => {
        const body = JSON.stringify({ title: 'intruder' });
        const req = http.request({ host: '127.0.0.1', port: base, path: '/emit', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Zerovity-Project': B } }, res => { res.resume(); resolve(res.statusCode); });
        req.write(body); req.end();
      });
      assert.strictEqual(wrong, 409, 'wrong-project emit is rejected');
      assert.ok(!events(A).includes('intruder'), 'rejected event was not written');
    } finally {
      for (const d of [A, B]) {
        try { process.kill(parseInt(fs.readFileSync(path.join(d, '.zerovity', 'console', 'server.pid'), 'utf8').trim(), 10)); } catch (_) {}
      }
      await new Promise(r => setTimeout(r, 400));
      cleanup(A); cleanup(B);
    }
    console.log('  ✓ two projects on one default port get separate consoles; events never cross; wrong-project emits are refused');
  }

  console.log('  All new-project tests passed.\n');
})().catch(e => { console.error('  ✗ FAIL new-project tests: ' + (e && e.stack || e)); process.exit(1); });
