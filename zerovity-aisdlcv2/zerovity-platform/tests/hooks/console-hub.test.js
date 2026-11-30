'use strict';

/**
 * The shared hub (server.js --hub): many machines / projects / sessions send events to one dashboard.
 *   - it refuses to listen on the network without an access token
 *   - every route except the page and /health needs the token (header, bearer, or ?token= for EventSource)
 *   - events from several sources arrive on one stream; a duplicate id is dropped; batches work
 *   - history survives a restart (--data) and is replayed to a dashboard that connects later
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const cp = require('child_process');

console.log('\nconsole-hub.test.js');

const SERVER = path.join(__dirname, '..', '..', 'templates', 'console', 'server.js');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-hub-data-'));
const port = 46000 + Math.floor(Math.random() * 900);
const TOKEN = 'correct-horse-battery';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function req(opts, body) {
  return new Promise(resolve => {
    const r = http.request({ host: '127.0.0.1', port, ...opts }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    r.on('error', () => resolve({ status: 0, headers: {}, body: '' }));
    if (body) r.write(body);
    r.end();
  });
}
const post = (events, headers) => req({ method: 'POST', path: '/emit', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) }, JSON.stringify(events));

function start() {
  const child = cp.spawn(process.execPath, [SERVER, '--hub', '--port', String(port), '--token', TOKEN, '--data', data], { stdio: 'ignore' });
  return child;
}
async function waitUp() { for (let i = 0; i < 40; i++) { if ((await req({ path: '/health' })).status === 200) return; await sleep(100); } throw new Error('hub did not start'); }

function listen(query) {
  const got = [];
  const r = http.get({ host: '127.0.0.1', port, path: '/events' + (query || '') }, res => {
    let buf = '';
    res.on('data', c => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) { const ch = buf.slice(0, i); buf = buf.slice(i + 2); if (ch.startsWith('data: ')) { try { got.push(JSON.parse(ch.slice(6))); } catch (_) { /* partial */ } } }
    });
  });
  return { got, close: () => r.destroy() };
}

(async () => {
  // 1. Secure by default: a network listener without a token must not start.
  {
    const r = cp.spawnSync(process.execPath, [SERVER, '--hub', '--host', '0.0.0.0', '--port', String(port + 1), '--data', data], { encoding: 'utf8', timeout: 15000 });
    assert.strictEqual(r.status, 2, 'exits non-zero');
    assert.ok(/without an access token/.test(r.stderr), r.stderr);
    console.log('  ✓ refuses to listen on the network without a token');
  }

  let hub = start();
  try {
    await waitUp();

    // 2. Auth.
    const health = JSON.parse((await req({ path: '/health' })).body);
    assert.deepStrictEqual([health.ok, health.mode, health.auth], [true, 'hub', true]);
    assert.ok(!('project' in health), 'no filesystem path is disclosed');
    assert.strictEqual((await req({ path: '/events' })).status, 401, 'no token: stream refused');
    assert.strictEqual((await post({ type: 'log' })).status, 401, 'no token: write refused');
    assert.strictEqual((await post({ type: 'log' }, { 'X-Zerovity-Token': 'wrong' })).status, 401, 'wrong token (same length class)');
    assert.strictEqual((await post({ type: 'log' }, { 'X-Zerovity-Token': TOKEN + 'x' })).status, 401, 'wrong token (different length)');
    assert.strictEqual((await req({ path: '/events.jsonl' })).status, 401);
    assert.strictEqual((await req({ path: '/' })).status, 200, 'the page itself is served (it holds no data)');
    console.log('  ✓ token required for the stream and for writes; the page and /health are open');

    // 3. Several sources on one stream; header, bearer and ?token= all work.
    const live = listen('?token=' + TOKEN);
    await sleep(300);
    const a = { id: 'a-1', type: 'session', session: 'S1', project: 'pay', host: 'laptop-1', platform: 'claude', title: 'session started' };
    const b = { id: 'b-1', type: 'session', session: 'S2', project: 'web', host: 'laptop-2', platform: 'cursor', title: 'session started' };
    let r = await post({ events: [a, b] }, { 'X-Zerovity-Token': TOKEN });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual([JSON.parse(r.body).accepted, JSON.parse(r.body).received], [2, 2]);
    r = await post([{ id: 'c-1', type: 'log', session: 'S1', project: 'pay', title: 'array form' }], { Authorization: 'Bearer ' + TOKEN });
    assert.strictEqual(JSON.parse(r.body).accepted, 1);
    r = await post({ id: 'd-1', type: 'log', session: 'S2', project: 'web', title: 'single form' }, { 'X-Zerovity-Token': TOKEN });
    assert.strictEqual(JSON.parse(r.body).accepted, 1);
    await sleep(400);
    assert.deepStrictEqual(live.got.map(e => e.id), ['a-1', 'b-1', 'c-1', 'd-1'], 'all sources, in order');
    assert.deepStrictEqual(new Set(live.got.map(e => e.host)), new Set(['laptop-1', 'laptop-2', undefined]));

    // 4. Duplicates (an emitter retrying after a lost response) are dropped.
    r = await post({ events: [a, b, { id: 'e-1', type: 'log', session: 'S1', project: 'pay', title: 'new' }] }, { 'X-Zerovity-Token': TOKEN });
    assert.deepStrictEqual([JSON.parse(r.body).accepted, JSON.parse(r.body).received], [1, 3], 'only the new event is accepted');
    await sleep(300);
    assert.strictEqual(live.got.filter(e => e.id === 'a-1').length, 1, 'the dashboard never sees a duplicate');
    live.close();
    console.log('  ✓ events from several machines share one stream; batches work; duplicates are dropped');

    // 5. Malformed input is a 400, not a crash.
    assert.strictEqual((await req({ method: 'POST', path: '/emit', headers: { 'Content-Type': 'application/json', 'X-Zerovity-Token': TOKEN } }, '{not json')).status, 400);
    assert.strictEqual((await req({ path: '/health' })).status, 200, 'still alive');

    // 6. History survives a restart and is replayed to a late dashboard.
    hub.kill();
    await sleep(500);
    hub = start();
    await waitUp();
    const late = listen('?token=' + TOKEN);
    await sleep(700);
    assert.deepStrictEqual(late.got.map(e => e.id), ['a-1', 'b-1', 'c-1', 'd-1', 'e-1'], 'history restored after restart and replayed');
    late.close();
    const dup = await post({ events: [a] }, { 'X-Zerovity-Token': TOKEN });
    assert.strictEqual(JSON.parse(dup.body).accepted, 0, 'ids from before the restart are still recognised as duplicates');
    console.log('  ✓ history is persisted, replayed to a dashboard that connects later, and duplicates stay dropped across restarts');
  } finally {
    hub.kill();
    await sleep(300);
    try { fs.rmSync(data, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
  console.log('  All console-hub tests passed.\n');
})().catch(e => { console.error('  ✗ FAIL console-hub tests: ' + (e && e.stack || e)); process.exit(1); });
