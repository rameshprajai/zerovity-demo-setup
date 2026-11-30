'use strict';

/**
 * Dashboard (templates/console/index.html). There is no browser in CI, so the page's own script is run
 * in Node twice:
 *   1. the pure data MODEL (between the MODEL-START/END markers) is tested directly: sessions become
 *      tabs, agents/skills/phases/tokens/gates/attention fold correctly, legacy events still work;
 *   2. the WHOLE script is run against a minimal DOM stand-in in demo mode, to catch runtime errors in
 *      the rendering code and to check that what a person would see is actually produced.
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('\ndashboard.test.js');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'templates', 'console', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

// ── 1. The model ─────────────────────────────────────────────────────────────
const modelSrc = script.slice(script.indexOf('/*MODEL-START*/'), script.indexOf('/*MODEL-END*/'));
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(modelSrc + ';this.Model=Model;', sandbox);
const M = sandbox.Model;

let n = 0;
const T0 = Date.parse('2026-10-09T10:00:00Z');
const ev = (o, dtSec) => Object.assign({ id: 'e' + (++n), ts: new Date(T0 + (dtSec || n) * 1000).toISOString() }, o);

{
  const st = M.newStore();
  // Two sessions of ONE project plus a session of another: three tabs.
  M.ingest(st, ev({ type: 'session', status: 'running', session: 'A', project: 'pay', platform: 'claude', model: 'claude-sonnet' }));
  M.ingest(st, ev({ type: 'session', status: 'running', session: 'B', project: 'pay', platform: 'cursor' }));
  M.ingest(st, ev({ type: 'session', status: 'running', session: 'A', project: 'web', platform: 'opencode' }));
  assert.strictEqual(st.sessions.size, 3, 'a tab per (project, session)');

  const a = st.sessions.get('pay::A');
  M.ingest(st, ev({ type: 'phase', phase: 'PLAN', session: 'A', project: 'pay' }, 20));
  M.ingest(st, ev({ type: 'phase', phase: 'BUILD', session: 'A', project: 'pay' }, 40));
  const pipe = M.pipeline(a);
  assert.deepStrictEqual(Array.from(pipe, p => p.state), ['done', 'done', 'active', 'pending', 'pending', 'pending'], 'stages behind the current one are done, BUILD active');
  assert.strictEqual(pipe[1].visited, false, 'a stage that was skipped over is done but has no time (shown as a dash)');
  assert.ok(pipe[0].ms >= 19000 && pipe[0].ms <= 21000, 'PLAN lasted ~20s');

  // Agents: states, groups, model, runs; the zerovity- prefix is display-only.
  M.ingest(st, ev({ type: 'agent', agent: 'zerovity-executor', status: 'running', title: 'build api', model: 'claude-sonnet', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'agent', agent: 'zerovity-executor', status: 'done', title: 'build api', tokens: { in: 100, out: 40 }, session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'agent', agent: 'zerovity-verifier', status: 'failed', title: 'contract test', session: 'A', project: 'pay' }));
  const ex = a.agents.get('zerovity-executor');
  assert.strictEqual(ex.state, 'done');
  assert.strictEqual(ex.runs, 1);
  assert.strictEqual(ex.model, 'claude-sonnet');
  assert.strictEqual(ex.tokens.out, 40, 'tokens reported with an agent are attributed to it');
  assert.strictEqual(M.groupOf('zerovity-roadmapper'), 'Plan', 'roadmapper is planning work, not "mapper" research');
  assert.strictEqual(M.groupOf('zerovity-codebase-mapper'), 'Research');
  assert.strictEqual(M.groupOf('zerovity-code-reviewer'), 'Verify');
  assert.strictEqual(M.groupOf('zerovity-security-auditor'), 'Govern');
  assert.strictEqual(M.clean('zerovity-executor'), 'executor');
  assert.strictEqual(a.agents.get('zerovity-verifier').fails, 1);
  assert.strictEqual(M.effectiveAgentState(a.agents.get('zerovity-verifier'), Date.parse(a.agents.get('zerovity-verifier').lastTs ? new Date(a.agents.get('zerovity-verifier').lastTs).toISOString() : 0)), 'failed');

  // A "working" agent that stopped reporting is shown idle, not working forever.
  M.ingest(st, ev({ type: 'agent', agent: 'zerovity-planner', status: 'running', session: 'A', project: 'pay' }));
  const pl = a.agents.get('zerovity-planner');
  assert.strictEqual(M.effectiveAgentState(pl, pl.lastTs + 1000), 'working');
  assert.strictEqual(M.effectiveAgentState(pl, pl.lastTs + 5 * 60000), 'idle');

  // Skills.
  M.ingest(st, ev({ type: 'skill', skill: 'tdd-workflow', agent: 'zerovity-executor', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'skill', skill: 'tdd-workflow', agent: 'zerovity-executor', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'skill', skill: 'postgres-patterns', session: 'A', project: 'pay' }));
  assert.strictEqual(a.skills.get('tdd-workflow').count, 2);
  assert.strictEqual(a.skills.size, 2);
  assert.ok(ex.skills.has('tdd-workflow'), 'the agent that used the skill is linked');

  // Tokens: cumulative events REPLACE (replays never double count); deltas ADD.
  const usage = (o) => ev(Object.assign({ type: 'usage', model: 'claude-sonnet', session: 'A', project: 'pay' }, o));
  M.ingest(st, usage({ cumulative: true, tokens: { in: 1000, out: 200, cache_read: 5000, cache_write: 300 }, calls: 3 }));
  M.ingest(st, usage({ cumulative: true, tokens: { in: 1500, out: 260, cache_read: 7000, cache_write: 300 }, calls: 4 }));
  let t = M.sessionTokens(a);
  assert.deepStrictEqual([t.in, t.out, t.cache_read, t.calls, t.total], [1500, 260, 7000, 4, 9060], 'cumulative replaces');
  M.ingest(st, usage({ model: 'claude-haiku', tokens: { in: 10, out: 5 } }));
  M.ingest(st, usage({ model: 'claude-haiku', tokens: { in: 10, out: 5 } }));
  assert.strictEqual(a.models.get('claude-haiku').in, 20, 'deltas add');
  assert.strictEqual(M.primaryModel(a), 'claude-sonnet', 'primary model = the one doing the most work');
  assert.strictEqual(M.sessionTokens(st.sessions.get('pay::B')).total, 0);
  assert.strictEqual(st.sessions.get('pay::B').hasUsage, false, 'a tool that reports no tokens stays "not reported"');

  // Gates, commits, roadmap, plans.
  M.ingest(st, ev({ type: 'gate', gate: 'secret-scan', status: 'blocked', title: 'secret blocked', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'gate', gate: 'invariants', status: 'passed', session: 'A', project: 'pay' }));
  assert.deepStrictEqual([a.gates.blocked, a.gates.passed], [1, 1]);
  M.ingest(st, ev({ type: 'roadmap', status: 'running', phaseNumber: 2, phaseName: 'Ledger', plans: 4, session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'plan', phaseNumber: 2, plan: 1, tasks: 3, session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'commit', title: 'feat(2-1): ledger', session: 'A', project: 'pay' }));
  assert.strictEqual(a.roadmap.get('2').plansDone, 1);
  assert.strictEqual(a.counters.commits, 1);

  // Tasks and components -> counters, first-pass yield.
  M.ingest(st, ev({ type: 'task', task: 'T1', status: 'running', title: 'x', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'task', task: 'T1', status: 'done', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'task', task: 'T1', status: 'done', session: 'A', project: 'pay' }));
  assert.strictEqual(a.counters.tasksDone, 1, 'a repeated "done" is counted once');
  M.ingest(st, ev({ type: 'component', component: 'api', state: 'built', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'component', component: 'api', state: 'verified', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'component', component: 'db', state: 'rework', session: 'A', project: 'pay' }));
  M.ingest(st, ev({ type: 'component', component: 'db', state: 'verified', session: 'A', project: 'pay' }));
  assert.deepStrictEqual([a.counters.verified, a.counters.firstPass, a.counters.rework], [2, 1, 1], 'first pass = verified without rework');

  // Attention opens, resolves, and drives the session state.
  const NOW = T0 + 3600000;
  M.ingest(st, ev({ type: 'attention', level: 'waiting', title: 'Approve migration?', session: 'A', project: 'pay' }));
  assert.strictEqual(M.openAttention(a).length, 1);
  assert.strictEqual(M.sessionState(a, a.lastTs + 1000), 'attention');
  M.ingest(st, ev({ type: 'attention', level: 'waiting', status: 'resolved', title: 'resumed', session: 'A', project: 'pay' }));
  assert.strictEqual(M.openAttention(a).length, 0);
  assert.strictEqual(M.sessionState(a, a.lastTs + 1000), 'active');
  assert.strictEqual(M.sessionState(a, a.lastTs + 120000), 'idle');
  assert.strictEqual(M.sessionState(a, a.lastTs + 3600000), 'stale');
  M.ingest(st, ev({ type: 'session', status: 'ended', session: 'A', project: 'pay' }));
  assert.strictEqual(M.sessionState(a, NOW), 'ended');

  // Overview aggregates across sessions.
  const o = M.overview(st, a.lastTs + 1000);
  assert.strictEqual(o.sessions, 3);
  assert.strictEqual(o.tasksDone, 1);
  assert.ok(o.models.has('claude-sonnet') && o.models.has('claude-haiku'));
  assert.ok(M.report(a, NOW).includes('# pay'), 'a shareable text report is produced');
  console.log('  ✓ model: sessions become tabs; agents, skills, phases, tokens, gates and attention fold correctly');
}

// ── 2. Older events (no session / project) still land somewhere sensible ──────
{
  const st = M.newStore();
  M.ingest(st, { ts: new Date().toISOString(), type: 'log', agent: 'zerovity-planner', status: 'running', title: 'old style' });
  M.ingest(st, { ts: new Date().toISOString(), type: 'phase', phase: 'build' });
  assert.strictEqual(st.sessions.size, 1);
  assert.ok(st.sessions.has('project::default'));
  assert.strictEqual(st.sessions.get('project::default').stage, 'BUILD', 'phase names are case-insensitive');
  M.ingest(st, { type: 'reset' });
  assert.strictEqual(st.sessions.size, 0, 'a "reset" (new run) clears everything');
  assert.doesNotThrow(() => { M.ingest(st, null); M.ingest(st, 'junk'); M.ingest(st, {}); });
  console.log('  ✓ model: events from older versions (no session) and a new-run reset behave');
}

// ── 3. Render the real page in demo mode against a DOM stand-in ───────────────
function runPage(search, hash) {
  const timers = [];
  const els = {};
  const mkEl = (id) => ({
    id, _html: '', style: {}, dataset: {}, scrollTop: 0, value: '', textContent: '', onchange: null, _h: {},
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    getAttribute() { return null; }, setAttribute() {}, appendChild() {}, click() {}, focus() {},
    querySelectorAll() { return []; },
  });
  const getEl = (id) => els[id] || (els[id] = mkEl(id));
  const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
  const doc = {
    getElementById: getEl,
    querySelector: sel => getEl(sel.replace(/^#/, '')),
    querySelectorAll: () => [],
    createElement: () => mkEl('x'),
    addEventListener() {},
    documentElement: { setAttribute() {} },
    title: '',
  };
  const ctx = {
    document: doc, console, Date, JSON, Math, Set, Map, Object, Array, String, Number, RegExp, Promise, Error, URLSearchParams, URL: { createObjectURL: () => 'blob:x' },
    Blob: function () {}, encodeURIComponent, decodeURIComponent,
    location: { search, hash: hash || '', pathname: '/' }, history: { replaceState() {} },
    localStorage: mem(), sessionStorage: mem(), matchMedia: () => ({ matches: false }),
    navigator: { clipboard: { writeText() {} } },
    fetch: () => Promise.reject(new Error('offline')), EventSource: function () { this.close = () => {}; },
    setTimeout: (f) => { timers.push(f); return timers.length; }, setInterval: () => 0, clearTimeout() {},
    window: {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(script + ';this.__ui=ui;this.__store=store;', ctx);
  const flush = () => { for (let i = 0; i < 20 && timers.length; i++) timers.splice(0).forEach(f => f()); };
  return { ctx, els, getEl, flush };
}

{
  const p = runPage('?demo=1');
  p.flush();
  const view = p.getEl('view').innerHTML;
  assert.ok(/class="tab on"[^>]*data-tab="overview"/.test(p.getEl('tabs').innerHTML), 'overview tab is selected first');
  assert.ok(p.getEl('tabs').innerHTML.includes('payments-api') && p.getEl('tabs').innerHTML.includes('web-portal'), 'one tab per session');
  assert.ok(p.getEl('oBanner').innerHTML.includes('DEMO DATA'), 'demo data is labelled as such');
  assert.ok(p.getEl('oSessions').innerHTML.includes('payments-api') && p.getEl('oSessions').innerHTML.includes('cursor'), 'a card per session with its platform');
  assert.ok(p.getEl('oAttn').innerHTML.includes('Approve database migration'), 'things waiting on a human are surfaced on the overview');
  assert.ok(p.getEl('oStats').innerHTML.includes('tokens') && p.getEl('oStats').innerHTML.includes('380k'), 'token total is shown (380k)');
  assert.ok(p.getEl('oModels').innerHTML.includes('claude-sonnet'), 'models in use');
  assert.ok(view.includes('id="oStats"'), 'overview skeleton built');

  // Open the first session tab.
  const key = [...p.ctx.__store.sessions.keys()].find(k => k.startsWith('payments-api'));
  const tabs = p.getEl('tabs');
  tabs._h.click[0]({ target: { getAttribute: a => (a === 'data-tab' ? key : null), parentNode: null } });
  p.flush();
  assert.strictEqual(p.ctx.__ui.active, key);
  const html1 = (id) => p.getEl(id).innerHTML;
  assert.ok(p.getEl('view').innerHTML.includes('id="sPipe"'), 'session skeleton built');
  assert.ok(html1('sHead').includes('payments-api') && html1('sHead').includes('claude-sonnet'), 'header: project and model');
  assert.ok(html1('sPipe').includes('BUILD') && /stg active/.test(html1('sPipe')), 'pipeline shows the active phase');
  assert.ok(html1('sCrew').includes('planner') && html1('sCrew').includes('executor'), 'crew lists the agents (prefix stripped)');
  assert.ok(html1('sSkills').includes('spec-driven-dev') && html1('sSkills').includes('tdd-workflow'), 'skills used');
  assert.ok(html1('sUsage').includes('380k') && html1('sUsage').includes('claude-sonnet'), 'tokens and model table');
  assert.ok(html1('sBoard').includes('ledger schema'), 'task board');
  assert.ok(html1('sGates').includes('secret-scan') || html1('sGates').includes('secret blocked'), 'quality gates');
  assert.ok(html1('sAttn').includes('Approve database migration'), 'attention banner on the session');
  assert.ok(html1('sRoad').includes('Ledger'), 'roadmap phase');
  assert.ok(html1('sArch').includes('Gateway') && html1('sArch').includes('verified'), 'application map');
  assert.ok(html1('log').includes('session started') || html1('log').includes('skill'), 'event stream rendered');

  // Second session: a tool that reports no tokens says so instead of showing zeros.
  const key2 = [...p.ctx.__store.sessions.keys()].find(k => k.startsWith('web-portal'));
  tabs._h.click[0]({ target: { getAttribute: a => (a === 'data-tab' ? key2 : null), parentNode: null } });
  p.flush();
  assert.ok(html1('sUsage').includes('No token usage reported') && html1('sUsage').includes('cursor'), 'honest empty state for tools without token data');
  console.log('  ✓ page: overview, session tabs, pipeline, crew, skills, tokens, gates, attention and map render from events');
}

{
  // Live (non-demo) mode must NOT show demo data, and must attach to the event stream.
  const p = runPage('', '#s=none');
  p.flush();
  assert.ok(!p.getEl('oBanner').innerHTML.includes('DEMO'), 'no demo banner in live mode');
  assert.ok(p.getEl('oSessions').innerHTML.includes('Waiting for your first session'), 'honest empty state: nothing is simulated');
  assert.strictEqual(p.ctx.__store.sessions.size, 0, 'no synthetic sessions');
  console.log('  ✓ page: live mode starts empty (nothing simulated) and waits for real sessions');
}

{
  // Everything dynamic is escaped.
  const p = runPage('?demo=1');
  p.ctx.__store.sessions.clear();
  p.flush();
  const ev1 = { id: 'x1', ts: new Date().toISOString(), type: 'agent', agent: 'zerovity-<img src=x onerror=alert(1)>', status: 'running', title: '<script>alert(2)</script>', session: 's"><b>', project: '<i>p</i>' };
  const M2 = p.ctx.Model || vm.runInContext('Model', p.ctx);
  M2.ingest(p.ctx.__store, ev1);
  p.ctx.__ui.active = [...p.ctx.__store.sessions.keys()][0];
  p.flush();
  const all = ['tabs', 'sHead', 'sCrew', 'log'].map(i => p.getEl(i).innerHTML).join('\n');
  assert.ok(!/<img src=x|<script>alert|<b>|<i>p/.test(all), 'agent names, titles, session and project are HTML-escaped');
  console.log('  ✓ page: event data is HTML-escaped everywhere it is rendered');
}

console.log('  All dashboard tests passed.\n');
