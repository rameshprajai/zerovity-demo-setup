'use strict';

/**
 * The console must show what is ACTUALLY happening, not its built-in demo:
 *   - the launcher prints/opens the live URL (?sse=/events), and the page defaults to live when served locally
 *   - events emitted by the real emitter reach a connected dashboard exactly once, and exactly once in the JSONL
 *   - a run rotation (--new-run renames events.jsonl) does not cut the stream
 *   - the server refuses foreign hosts and cross-origin writes, and sends no wildcard CORS header
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { installzerovityCore } = require('../../src/install-zerovity-core');

console.log('\nconsole-live.test.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-console-live-'));
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
process.stdout.write = () => true; process.stderr.write = () => true;
try { installzerovityCore(dir); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }

const emitter = path.join(dir, '.zerovity', 'hooks', 'lib', 'emit-event.cjs');
const emit = args => cp.spawnSync(process.execPath, [emitter, ...args], { cwd: dir, encoding: 'utf8', timeout: 15000 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 47000 + Math.floor(Math.random() * 900);

function request(opts, body) {
  return new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, ...opts }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on('error', () => resolve({ status: 0, headers: {}, body: '' }));
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  let server;
  try {
    // 1. Start the console exactly as /zerovity:new-project does.
    const started = cp.spawnSync(process.execPath, [path.join(dir, '.zerovity', 'hooks', 'hook-runner.js'), 'console', '--port', String(port)], { cwd: dir, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(started.status, 0, started.stderr);
    assert.ok(started.stdout.includes(`http://localhost:${port}/?sse=/events`), `the launcher points at the LIVE feed, not the bare URL: ${started.stdout}`);
    console.log('  ✓ launcher prints/opens the live URL (?sse=/events)');

    // 2. The page itself defaults to live when served from localhost; the demo needs ?demo=1.
    const page = await request({ path: '/' });
    assert.strictEqual(page.status, 200);
    assert.ok(/q\.has\('demo'\)/.test(page.body) && /new EventSource\('\/events'/.test(page.body), 'the page connects to /events unless ?demo is present');
    assert.ok(!/runDemo\(\)/.test(page.body.split('boot()')[1].split('q.has(\'demo\')')[0]), 'the demo only starts behind the ?demo check');
    console.log('  ✓ page defaults to the live feed (demo only at ?demo=1)');

    // 3. Attach like the dashboard does and collect what arrives.
    const received = [];
    const sse = http.get({ host: '127.0.0.1', port, path: '/events' }, res => {
      assert.ok(!res.headers['access-control-allow-origin'], 'no wildcard CORS on the event stream');
      let buf = '';
      res.on('data', c => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          if (chunk.startsWith('data: ')) { try { received.push(JSON.parse(chunk.slice(6))); } catch (_) { /* partial */ } }
        }
      });
    });
    await sleep(500);

    // 4. Real emitter, real events: each must arrive exactly once.
    emit(['--agent', 'zerovity-planner', '--type', 'layout', '--json']);   // ignored: --json needs a value, covered below
    emit(['--json', JSON.stringify({ type: 'layout', agent: 'zerovity-planner', appName: 'acme', layers: [{ name: 'Backend', nodes: [['api', 'API']] }], edges: [] })]);
    emit(['--agent', 'zerovity-planner', '--type', 'phase', '--phase', 'PLAN', '--title', 'plan started']);
    emit(['--agent', 'zerovity-executor', '--type', 'task', '--task', 'T-1', '--status', 'running', '--title', 'build the API']);
    emit(['--agent', 'zerovity-executor', '--type', 'component', '--component', 'api', '--state', 'built']);
    await sleep(1200);
    const titles = received.map(e => e.type + ':' + (e.title || e.appName || e.component || e.task || ''));
    for (const want of ['layout:acme', 'phase:plan started', 'task:build the API', 'component:api']) {
      assert.strictEqual(titles.filter(t => t === want).length, 1, `"${want}" delivered exactly once (got ${JSON.stringify(titles)})`);
    }
    const lines = fs.readFileSync(path.join(dir, '.zerovity', 'events.jsonl'), 'utf8').split('\n').filter(Boolean);
    assert.strictEqual(lines.filter(l => l.includes('"plan started"')).length, 1, 'each event is written to events.jsonl once (it used to be written twice)');
    console.log('  ✓ real events reach a connected dashboard exactly once, and are stored once');

    // 5. A new run renames events.jsonl; the stream must keep flowing.
    const nr = emit(['--new-run']);
    assert.ok(JSON.parse(nr.stdout).ok, 'new run started');
    await sleep(600);
    const before = received.length;
    emit(['--agent', 'zerovity-verifier', '--type', 'log', '--title', 'after rotation']);
    await sleep(1200);
    assert.ok(received.slice(before).some(e => e.title === 'after rotation'), 'events after a run rotation still reach the dashboard');
    console.log('  ✓ stream survives a run rotation');

    // 6. Guards.
    assert.strictEqual((await request({ path: '/health', headers: { Host: 'evil.example' } })).status, 421, 'foreign Host header refused (DNS rebinding)');
    const evil = await request({ method: 'POST', path: '/emit', headers: { Origin: 'http://evil.example', 'Content-Type': 'application/json' } }, '{"type":"log","title":"INJECT"}');
    assert.strictEqual(evil.status, 403, 'cross-origin write refused');
    const simple = await request({ method: 'POST', path: '/emit', headers: { 'Content-Type': 'text/plain' } }, '{"type":"log","title":"INJECT"}');
    assert.strictEqual(simple.status, 403, 'non-JSON (browser "simple") write refused');
    const ok = await request({ method: 'POST', path: '/emit', headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` } }, '{"type":"log","title":"local-ok"}');
    assert.strictEqual(ok.status, 200, 'same-origin JSON write accepted');
    await sleep(800);
    assert.ok(!received.some(e => e.title === 'INJECT'), 'refused writes never reach the feed');
    assert.ok(received.some(e => e.title === 'local-ok'), 'accepted write reaches the feed');
    console.log('  ✓ foreign hosts and cross-origin writes are refused; same-origin writes work');

    sse.destroy();
  } finally {
    try { process.kill(parseInt(fs.readFileSync(path.join(dir, '.zerovity', 'console', 'server.pid'), 'utf8').trim(), 10)); } catch (_) { /* already gone */ }
    await sleep(300);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
  console.log('  All console-live tests passed.\n');
})().catch(e => { console.error('  ✗ FAIL console-live tests: ' + (e && e.stack || e)); process.exit(1); });
