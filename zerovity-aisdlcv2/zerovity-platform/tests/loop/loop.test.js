'use strict';

/**
 * Tests for the /zerovity:loop machinery:
 *   - snapshot.cjs   → shape + phase updates + event append + atomic writes
 *   - emit.cjs       → CLI positional args + meta flags
 *   - launch.js      → server binds on a port and serves /snapshot.json + /
 *
 * Every test isolates in its own temp .zerovity/loop/ directory to avoid
 * cross-contamination and to run reliably in parallel test runs.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawnSync, spawn } = require('child_process');

console.log('\nloop.test.js');

const PKG_ROOT = path.resolve(__dirname, '..', '..');
const TEMPLATE_LOOP = path.join(PKG_ROOT, 'templates', 'loop');

function makeLoopDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-loop-'));
  // Populate lib/ so emit.cjs can require snapshot.cjs from lib/
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.copyFileSync(
    path.join(TEMPLATE_LOOP, 'lib', 'snapshot.cjs'),
    path.join(dir, 'lib', 'snapshot.cjs')
  );
  fs.copyFileSync(
    path.join(TEMPLATE_LOOP, 'lib', 'emit.cjs'),
    path.join(dir, 'lib', 'emit.cjs')
  );
  return dir;
}
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }

// ── snapshot.cjs ─────────────────────────────────────────────────────────────
{
  const loopDir = makeLoopDir();
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));

  const s1 = snap.init(loopDir, { title: 'my-project' });
  assert.strictEqual(s1.title, 'my-project');
  assert.strictEqual(s1.progressCount, 0);
  assert.deepStrictEqual(s1.totals, { total: 0, verified: 0, blocked: 0 });
  assert.strictEqual(s1.manifest.spec_frozen, false);

  const written = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.strictEqual(written.title, 'my-project');

  cleanup(loopDir);
  console.log('  ✓ snapshot.init writes an empty state with title');
}

{
  const loopDir = makeLoopDir();
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));
  snap.init(loopDir, { title: 't' });

  snap.setPhases(loopDir, [
    { id: '1', name: 'Auth' },
    { id: '2', name: 'API' },
    { id: '3', name: 'UI' },
  ], { spec_frozen: true });

  let state = snap.readState(loopDir);
  assert.strictEqual(state.totals.total, 3);
  assert.strictEqual(state.totals.verified, 0);
  // New weighted formula: only spec_frozen contributes = 10%.
  assert.strictEqual(state.progressCount, 10);
  assert.strictEqual(state.manifest.spec_frozen, true);

  snap.setPhaseStatus(loopDir, '1', 'verified');
  state = snap.readState(loopDir);
  assert.strictEqual(state.totals.verified, 1);
  // spec 10 + phase 60 * (1/3) = 10 + 20 = 30
  assert.strictEqual(state.progressCount, 30);

  snap.setPhaseStatus(loopDir, '2', 'blocked');
  state = snap.readState(loopDir);
  assert.strictEqual(state.totals.blocked, 1);
  // spec 10 + phase 60 * (1 + 0.5)/3 = 10 + 30 = 40 — blocked is partial credit
  assert.strictEqual(state.progressCount, 40);

  // Plan bumps another 10%.
  snap.setPlanExists(loopDir, true);
  state = snap.readState(loopDir);
  assert.strictEqual(state.progressCount, 50);

  // markComplete adds the final 20%.
  snap.markComplete(loopDir);
  state = snap.readState(loopDir);
  assert.ok(state.completed_at, 'completed_at stamped');
  assert.strictEqual(state.progressCount, 70); // 50 + 20

  cleanup(loopDir);
  console.log('  ✓ snapshot: weighted completion % (spec + plan + phases + done) recomputes correctly');
}

// ── started_at + elapsed contract ────────────────────────────────────────────
{
  const loopDir = makeLoopDir();
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));
  const before = Date.now();
  const s1 = snap.init(loopDir, { title: 't' });
  const after = Date.now();
  assert.ok(s1.started_at, 'init stamps started_at');
  const startedMs = Date.parse(s1.started_at);
  assert.ok(startedMs >= before && startedMs <= after, 'started_at is within call window');
  assert.strictEqual(s1.completed_at, null, 'not completed on init');

  snap.markComplete(loopDir);
  const s2 = snap.readState(loopDir);
  assert.ok(s2.completed_at, 'markComplete stamps completed_at');
  cleanup(loopDir);
  console.log('  ✓ snapshot.init stamps started_at; markComplete stamps completed_at');
}

{
  const loopDir = makeLoopDir();
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));
  snap.init(loopDir, { title: 't' });

  // Push MAX_EVENTS + 5 events; expect only the last MAX_EVENTS survive.
  const max = snap.MAX_EVENTS;
  for (let i = 0; i < max + 5; i++) {
    snap.appendEvent(loopDir, { stage: 'implementation', level: 'info', message: 'evt-' + i });
  }
  const state = snap.readState(loopDir);
  assert.strictEqual(state.recent_events.length, max, 'event buffer capped at MAX_EVENTS');
  assert.strictEqual(state.recent_events[0].message, 'evt-5', 'oldest surviving event is evt-5');
  assert.strictEqual(state.recent_events[max - 1].message, 'evt-' + (max + 4), 'newest is the last written');

  cleanup(loopDir);
  console.log('  ✓ snapshot.appendEvent caps ring buffer at MAX_EVENTS');
}

{
  const loopDir = makeLoopDir();
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));
  snap.init(loopDir, { title: 't' });
  snap.setPhases(loopDir, [{ id: '1', name: 'Auth' }], { spec_frozen: true });
  snap.setPhaseStatus(loopDir, '1', 'pending');

  snap.addTokens(loopDir, 1500);
  snap.addTokens(loopDir, 2500, '1');

  const state = snap.readState(loopDir);
  assert.strictEqual(state.tokens.total.sum, 4000);
  assert.strictEqual(state.tokens.by_phase['1'].sum, 4000);

  cleanup(loopDir);
  console.log('  ✓ snapshot.addTokens accumulates by current + explicit phase');
}

// ── emit.cjs (CLI) ───────────────────────────────────────────────────────────
{
  const loopDir = makeLoopDir();
  const emit = path.join(loopDir, 'lib', 'emit.cjs');

  // --init writes an empty snapshot with the title.
  let r = spawnSync(process.execPath, [emit, '--init', 'ci-run', '--loop-dir', loopDir]);
  assert.strictEqual(r.status, 0, 'emit --init exits 0 (stderr: ' + r.stderr.toString() + ')');
  let state = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.strictEqual(state.title, 'ci-run');

  // Positional emit: stage, level, message.
  r = spawnSync(process.execPath, [
    emit, 'intent', 'info', 'Loaded requirements',
    '--loop-dir', loopDir,
  ]);
  assert.strictEqual(r.status, 0, 'emit positional exits 0 (stderr: ' + r.stderr.toString() + ')');
  state = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.strictEqual(state.recent_events.length, 1);
  assert.strictEqual(state.recent_events[0].stage, 'intent');
  assert.strictEqual(state.recent_events[0].message, 'Loaded requirements');

  // Meta flag: --set-phases + --freeze-spec.
  r = spawnSync(process.execPath, [
    emit,
    '--set-phases', JSON.stringify([{ id: 'p1', name: 'Auth' }, { id: 'p2', name: 'API' }]),
    '--freeze-spec',
    '--loop-dir', loopDir,
  ]);
  assert.strictEqual(r.status, 0);
  state = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.strictEqual(state.manifest.spec_frozen, true);
  assert.strictEqual(state.manifest.phases.length, 2);

  // Combined: verify phase status + emit + tokens.
  r = spawnSync(process.execPath, [
    emit, 'verification', 'success', 'Phase Auth verified',
    '--phase', 'p1', '--set-phase-status', 'verified',
    '--tokens', '1200',
    '--loop-dir', loopDir,
  ]);
  assert.strictEqual(r.status, 0);
  state = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.strictEqual(state.totals.verified, 1);
  assert.strictEqual(state.tokens.total.sum, 1200);
  assert.ok(state.recent_events.some(e => e.stage === 'verification' && e.level === 'success'));

  // Invalid usage: too few positional args → exit 1.
  r = spawnSync(process.execPath, [emit, 'intent', '--loop-dir', loopDir]);
  assert.strictEqual(r.status, 1, 'partial positional emit exits 1');

  // Emitting a stage=complete event auto-stamps completed_at (drives the
  // dashboard's elapsed timer to freeze + fills the last 20% of the metric).
  r = spawnSync(process.execPath, [
    emit, 'complete', 'success', 'Loop finished',
    '--loop-dir', loopDir,
  ]);
  assert.strictEqual(r.status, 0);
  state = JSON.parse(fs.readFileSync(path.join(loopDir, 'snapshot.json'), 'utf8'));
  assert.ok(state.completed_at, 'stage=complete → completed_at stamped');

  cleanup(loopDir);
  console.log('  ✓ emit.cjs CLI: --init, positional emit, --set-phases, --freeze-spec, --set-phase-status, --tokens, stage=complete auto-marks');
}

// ── launch.js (dashboard server) ─────────────────────────────────────────────
async function testLauncher() {
  const loopDir = makeLoopDir();
  // Populate a snapshot so /snapshot.json returns real content.
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));
  snap.init(loopDir, { title: 'server-test' });
  snap.setPhases(loopDir, [{ id: '1', name: 'X' }], { spec_frozen: true });

  // Copy dashboard files so launch.js can serve them.
  const dashDir = path.join(loopDir, 'dashboard');
  fs.mkdirSync(dashDir, { recursive: true });
  fs.copyFileSync(
    path.join(TEMPLATE_LOOP, 'dashboard', 'launch.js'),
    path.join(dashDir, 'launch.js')
  );
  fs.copyFileSync(
    path.join(TEMPLATE_LOOP, 'dashboard', 'zerovity-loop.html'),
    path.join(dashDir, 'zerovity-loop.html')
  );

  const child = spawn(process.execPath, [
    path.join(dashDir, 'launch.js'),
    '--loop-dir', loopDir,
    '--port', '0', // OS-assigned port
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const url = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('launcher did not print URL in 3s')), 3000);
    child.stdout.on('data', chunk => {
      out += chunk.toString();
      const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { clearTimeout(timer); resolve(m[0]); }
    });
    child.on('exit', code => {
      if (!out.match(/http:\/\//)) reject(new Error('launcher exited (' + code + ') before printing URL'));
    });
  });

  try {
    // Fetch /snapshot.json — should return current state.
    const snapBody = await fetchText(url + 'snapshot.json');
    const parsed = JSON.parse(snapBody);
    assert.strictEqual(parsed.title, 'server-test');
    assert.strictEqual(parsed.manifest.phases.length, 1);

    // Fetch / — should return the dashboard HTML with the marker element.
    const htmlBody = await fetchText(url);
    assert.ok(htmlBody.includes('ZEROVITY'), 'dashboard HTML served');
    assert.ok(htmlBody.includes('snapshot.json'), 'HTML references snapshot.json');

    console.log('  ✓ launch.js binds + serves /snapshot.json and / (dashboard html)');
  } finally {
    child.kill('SIGTERM');
    // Give it a moment to release the port
    await new Promise(r => setTimeout(r, 100));
    cleanup(loopDir);
  }
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });
}

// ── launch.js --ensure (idempotent start, health-checked reuse) ──────────────
async function testEnsure() {
  const loopDir = makeLoopDir();
  const dashDir = path.join(loopDir, 'dashboard');
  fs.mkdirSync(dashDir, { recursive: true });
  for (const f of ['launch.js', 'zerovity-loop.html']) {
    fs.copyFileSync(path.join(TEMPLATE_LOOP, 'dashboard', f), path.join(dashDir, f));
  }
  const launch = path.join(dashDir, 'launch.js');
  const ensure = () => spawnSync(process.execPath, [launch, '--ensure', '--loop-dir', loopDir], { encoding: 'utf8', timeout: 20000 });
  const pids = [];

  try {
    // 1. First call starts the dashboard, waits for it, prints the real URL.
    const first = ensure();
    assert.strictEqual(first.status, 0, 'ensure exits 0: ' + first.stderr);
    const m = first.stdout.match(/live at (http:\/\/127\.0\.0\.1:\d+\/)/);
    assert.ok(m, 'prints the live URL: ' + first.stdout);
    const url = m[1];
    const info = JSON.parse(fs.readFileSync(path.join(loopDir, 'dashboard.pid'), 'utf8'));
    pids.push(info.pid);
    assert.strictEqual(fs.readFileSync(path.join(loopDir, 'dashboard.url'), 'utf8').trim(), url, 'dashboard.url written');
    assert.ok(JSON.parse(await fetchText(url + 'snapshot.json')), 'dashboard answers');

    // 2. Second call reuses it - same URL, no new server.
    const second = ensure();
    assert.ok(second.stdout.includes('already running at ' + url), 'reuses the healthy dashboard: ' + second.stdout);

    // 3. A PID file naming a live-but-unrelated process must not be trusted.
    try { process.kill(info.pid); } catch (_) {}
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(path.join(loopDir, 'dashboard.pid'),
      JSON.stringify({ pid: process.pid, port: 1, startedAt: new Date().toISOString() }), 'utf8');
    const third = ensure();
    assert.ok(/live at http:\/\/127\.0\.0\.1:\d+\//.test(third.stdout), 'starts a fresh dashboard: ' + third.stdout + third.stderr);
    assert.ok(!third.stdout.includes('already running'), 'does not trust a recycled PID');
    pids.push(JSON.parse(fs.readFileSync(path.join(loopDir, 'dashboard.pid'), 'utf8')).pid);

    // 4. --screenshot never fails the caller, whether or not a browser exists.
    const shot = spawnSync(process.execPath, [launch, '--ensure', '--loop-dir', loopDir, '--screenshot', path.join(loopDir, 'shot.png')],
      { encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(shot.status, 0, 'screenshot step cannot fail the loop');
    assert.ok(/Screenshot (saved|skipped)/.test(shot.stdout), 'reports the screenshot outcome: ' + shot.stdout);

    console.log('  ✓ launch.js --ensure: starts + waits, reuses a healthy dashboard, ignores a recycled PID, screenshot is non-fatal');
  } finally {
    for (const pid of pids) { try { process.kill(pid); } catch (_) {} }
    await new Promise(r => setTimeout(r, 200));
    cleanup(loopDir);
  }
}

testLauncher().then(testEnsure).then(() => {
  console.log('  All loop tests passed.\n');
}).catch(e => {
  console.error('  ✗ FAIL loop tests: ' + e.message);
  process.exit(1);
});
