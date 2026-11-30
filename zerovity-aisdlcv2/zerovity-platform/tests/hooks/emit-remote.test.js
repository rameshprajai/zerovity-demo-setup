'use strict';

/**
 * The emitter in REMOTE mode: events are always written locally, stamped with who sent them (session,
 * project, host, platform) and pushed to the shared hub. Delivery is at-least-once with a cursor:
 *   - a hub that is down never breaks or slows an agent, and the events are delivered once it is up
 *   - nothing is delivered twice (the hub drops repeated ids)
 *   - a run rotation and a wrong token are handled
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { installzerovityCore } = require('../../src/install-zerovity-core');
const consoleConfig = require('../../templates/hooks/zerovity/lib/console-config.cjs');

console.log('\nemit-remote.test.js');

const SERVER = path.join(__dirname, '..', '..', 'templates', 'console', 'server.js');
const port = 45000 + Math.floor(Math.random() * 900);
const TOKEN = 'remote-test-token';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-remote-proj-'));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-remote-data-'));
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
process.stdout.write = () => true; process.stderr.write = () => true;
try { installzerovityCore(proj); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }

const emitter = path.join(proj, '.zerovity', 'hooks', 'lib', 'emit-event.cjs');
function emit(args, env) {
  const t0 = Date.now();
  const r = cp.spawnSync(process.execPath, [emitter, ...args], { cwd: proj, encoding: 'utf8', timeout: 20000, env: Object.assign({}, process.env, { ZEROVITY_SESSION_ID: '', ZEROVITY_PLATFORM: '' }, env || {}) });
  return { status: r.status, ms: Date.now() - t0, out: r.stdout, err: r.stderr };
}
const localEvents = () => fs.readFileSync(path.join(proj, '.zerovity', 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const cursor = () => { try { return parseInt(fs.readFileSync(path.join(proj, '.zerovity', '.console-cursor'), 'utf8'), 10); } catch (_) { return 0; } };

function hubEvents() {
  return new Promise(resolve => {
    http.get({ host: '127.0.0.1', port, path: '/events.jsonl', headers: { 'X-Zerovity-Token': TOKEN } }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve(b.split('\n').filter(Boolean).map(l => JSON.parse(l))));
    }).on('error', () => resolve(null));
  });
}
const startHub = () => cp.spawn(process.execPath, [SERVER, '--hub', '--port', String(port), '--token', TOKEN, '--data', data], { stdio: 'ignore' });
async function waitHub() { for (let i = 0; i < 40; i++) { if (await hubEvents()) return; await sleep(100); } throw new Error('hub did not start'); }

(async () => {
  let hub = null;
  try {
    consoleConfig.write(proj, { mode: 'remote', url: `http://127.0.0.1:${port}`, token: TOKEN });

    // 1. Hub DOWN: the agent is not slowed or broken; events are kept locally and not marked delivered.
    let r = emit(['--agent', 'zerovity-planner', '--type', 'log', '--title', 'while hub down', '--session', 'S-1']);
    assert.strictEqual(r.status, 0, 'emit succeeds with the hub down');
    assert.ok(r.ms < 8000, `no long stall (${r.ms}ms)`);
    assert.strictEqual(localEvents().length, 1, 'recorded locally');
    assert.strictEqual(cursor(), 0, 'not acknowledged, so it will be retried');
    console.log('  ✓ hub down: agent unaffected, event kept locally for later');

    // 2. Hub UP: the next emit delivers the backlog too, each event exactly once, with its context.
    hub = startHub(); await waitHub();
    r = emit(['--agent', 'zerovity-executor', '--type', 'task', '--task', 'T-1', '--status', 'running', '--title', 'build', '--session', 'S-1', '--model', 'claude-sonnet', '--tokens-in', '1200', '--tokens-out', '340']);
    assert.strictEqual(r.status, 0);
    await sleep(500);
    let got = await hubEvents();
    assert.deepStrictEqual(got.map(e => e.title), ['while hub down', 'build'], 'backlog + new event, in order');
    const e = got[1];
    assert.strictEqual(e.session, 'S-1');
    assert.strictEqual(e.project, path.basename(proj));
    assert.strictEqual(e.host, os.hostname());
    assert.ok(e.id && e.ts, 'id and timestamp are stamped');
    assert.deepStrictEqual(e.tokens, { in: 1200, out: 340 }, '--tokens-in/--tokens-out become tokens{}');
    assert.strictEqual(e.model, 'claude-sonnet');
    assert.ok(cursor() > 0, 'acknowledged');
    console.log('  ✓ hub up: backlog delivered once, events carry session / project / host / model / tokens');

    // 3. Session identity: explicit > environment > nothing (-> "default").
    emit(['--type', 'log', '--title', 'via env'], { ZEROVITY_SESSION_ID: 'S-ENV', ZEROVITY_PLATFORM: 'opencode' });
    emit(['--type', 'log', '--title', 'no session']);
    await sleep(500);
    got = await hubEvents();
    const byTitle = t => got.find(x => x.title === t);
    assert.strictEqual(byTitle('via env').session, 'S-ENV');
    assert.strictEqual(byTitle('via env').platform, 'opencode');
    assert.strictEqual(byTitle('no session').session, 'default');
    // session.json (written by a tool that cannot export env) is the fallback.
    fs.writeFileSync(path.join(proj, '.zerovity', 'session.json'), JSON.stringify({ id: 'S-FILE', platform: 'cursor' }));
    emit(['--type', 'log', '--title', 'via file']);
    await sleep(400);
    got = await hubEvents();
    assert.deepStrictEqual([got.find(x => x.title === 'via file').session, got.find(x => x.title === 'via file').platform], ['S-FILE', 'cursor']);
    fs.unlinkSync(path.join(proj, '.zerovity', 'session.json'));
    console.log('  ✓ session id: explicit flag, then ZEROVITY_SESSION_ID, then session.json');

    // 4. Concurrent emitters (parallel agents) lose nothing and duplicate nothing.
    await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise(res => cp.execFile(process.execPath, [emitter, '--type', 'log', '--title', `parallel-${i}`, '--session', 'S-PAR'], { cwd: proj }, res))));
    await sleep(800);
    got = await hubEvents();
    const par = got.filter(x => /^parallel-/.test(x.title));
    assert.strictEqual(par.length, 6, `all 6 parallel events arrived exactly once (got ${par.length})`);
    assert.strictEqual(new Set(got.map(x => x.id)).size, got.length, 'no duplicate ids on the hub');
    console.log('  ✓ parallel agents: nothing lost, nothing duplicated');

    // 5. New run: the file rotates, the cursor follows, delivery continues.
    emit(['--new-run']);
    emit(['--type', 'log', '--title', 'after new run', '--session', 'S-1']);
    await sleep(500);
    got = await hubEvents();
    assert.ok(got.some(x => x.title === 'after new run'), 'delivered after rotation');
    assert.strictEqual(localEvents().length, 1, 'the local file holds only the new run');
    console.log('  ✓ run rotation does not break delivery');

    // 6. Wrong token: nothing is accepted, the agent is unaffected, events stay queued locally.
    consoleConfig.write(proj, { mode: 'remote', url: `http://127.0.0.1:${port}`, token: 'WRONG' });
    const before = (await hubEvents()).length;
    r = emit(['--type', 'log', '--title', 'rejected', '--session', 'S-1']);
    assert.strictEqual(r.status, 0, 'emit still succeeds');
    await sleep(400);
    assert.strictEqual((await hubEvents()).length, before, 'the hub accepted nothing');
    // fixing the token delivers what was waiting
    consoleConfig.write(proj, { mode: 'remote', url: `http://127.0.0.1:${port}`, token: TOKEN });
    emit(['--type', 'log', '--title', 'after fix', '--session', 'S-1']);
    await sleep(500);
    got = await hubEvents();
    assert.ok(got.some(x => x.title === 'rejected') && got.some(x => x.title === 'after fix'), 'queued events are delivered once the token is right');
    console.log('  ✓ wrong token: agent unaffected; events delivered after the token is fixed');

    // 7. Local mode never contacts anything.
    consoleConfig.write(proj, { mode: 'local' });
    const n = (await hubEvents()).length;
    emit(['--type', 'log', '--title', 'local only', '--session', 'S-1']);
    await sleep(400);
    assert.strictEqual((await hubEvents()).length, n, 'local mode does not push');
    console.log('  ✓ local mode pushes nothing');
  } finally {
    if (hub) hub.kill();
    await sleep(300);
    for (const d of [proj, data]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* best-effort */ } }
  }
  console.log('  All emit-remote tests passed.\n');
})().catch(e => { console.error('  ✗ FAIL emit-remote tests: ' + (e && e.stack || e)); process.exit(1); });
