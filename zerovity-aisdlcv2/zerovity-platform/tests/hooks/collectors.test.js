'use strict';

/**
 * What feeds the dashboard, without relying on a model remembering to emit:
 *   - usage-collector: exact per-model token totals from a Claude Code transcript
 *   - the Claude hooks: session, agents, skills, usage, gates - each tagged with the payload's session id
 *   - the workflow engine: lifecycle events from the same calls every workflow already makes
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { installzerovityCore } = require('../../src/install-zerovity-core');
const { collect, usageFromToolResponse } = require('../../templates/hooks/zerovity/lib/usage-collector.cjs');

console.log('\ncollectors.test.js');

const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const rm = d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* best-effort */ } };

// ── 1. usage-collector ────────────────────────────────────────────────────────
{
  const d = tmp('zerovity-usage-');
  const tr = path.join(d, 't.jsonl'), state = path.join(d, 's.json');
  const asst = (id, model, u) => JSON.stringify({ type: 'assistant', uuid: 'u-' + id, message: { id, role: 'assistant', model, usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] } } });
  fs.writeFileSync(tr, [
    JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }),
    asst('m1', 'claude-sonnet', [100, 10, 1000, 50]),
    asst('m1', 'claude-sonnet', [100, 40, 1000, 50]),            // the same streamed message, now with more output
    asst('m2', 'claude-haiku', [20, 5, 0, 0]),
    asst('m3', '<synthetic>', [9, 9, 9, 9]),                      // not a real call
    '{"type":"assistant","message":{"id":"m4","role":"assis',    // a line still being written
  ].join('\n'));
  let r = collect({ transcriptPath: tr, stateFile: state });
  assert.strictEqual(r.changed, true);
  assert.deepStrictEqual(r.byModel['claude-sonnet'], { in: 100, out: 40, cache_read: 1000, cache_write: 50, calls: 1 }, 'a streamed message counts once, at its largest');
  assert.deepStrictEqual(r.byModel['claude-haiku'], { in: 20, out: 5, cache_read: 0, cache_write: 0, calls: 1 });
  assert.ok(!r.byModel['<synthetic>'], 'synthetic messages are ignored');

  r = collect({ transcriptPath: tr, stateFile: state });
  assert.strictEqual(r.changed, false, 'nothing new: nothing parsed again');

  // the partial line completes, and a new message arrives
  fs.appendFileSync(tr, 'tant","model":"claude-sonnet","usage":{"input_tokens":7,"output_tokens":3}}}\n' + asst('m5', 'claude-sonnet', [50, 20, 500, 0]) + '\n');
  r = collect({ transcriptPath: tr, stateFile: state });
  assert.strictEqual(r.byModel['claude-sonnet'].in, 100 + 7 + 50, 'incremental: only new bytes are read, the finished partial line is counted');
  assert.strictEqual(r.byModel['claude-sonnet'].calls, 3);

  // a different transcript (new session) starts from zero
  const tr2 = path.join(d, 't2.jsonl');
  fs.writeFileSync(tr2, asst('z1', 'claude-opus', [1, 1, 0, 0]) + '\n');
  r = collect({ transcriptPath: tr2, stateFile: state });
  assert.deepStrictEqual(Object.keys(r.byModel), ['claude-opus']);
  assert.deepStrictEqual(usageFromToolResponse({ usage: { input_tokens: 5, output_tokens: 6, cache_read_input_tokens: 7 } }), { in: 5, out: 6, cache_read: 7, cache_write: 0 });
  assert.deepStrictEqual(usageFromToolResponse({ totalTokens: 900 }), { total: 900 });
  assert.strictEqual(usageFromToolResponse(null), null);
  rm(d);
  console.log('  ✓ usage-collector: exact per-model totals, streamed duplicates once, incremental, resets for a new session');
}

// ── 1b. usage-collector: sub-agent transcripts count toward the session ──────
{
  const d = tmp('zerovity-usage-sub-');
  const main = path.join(d, 'sess-1.jsonl'), state = path.join(d, 's.json');
  const subDir = path.join(d, 'sess-1', 'subagents');
  const asst = (id, model, u) => JSON.stringify({ type: 'assistant', message: { id, role: 'assistant', model, usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] } } });
  fs.writeFileSync(main, asst('m1', 'claude-sonnet', [10, 5, 100, 0]) + '\n');

  let r = collect({ transcriptPath: main, stateFile: state });
  assert.deepStrictEqual(Object.keys(r.byModel), ['claude-sonnet'], 'no sub-agents yet');

  // A budget-profile sub-agent runs on another model; its messages go to its own file.
  fs.mkdirSync(subDir, { recursive: true });
  fs.writeFileSync(path.join(subDir, 'agent-a1.jsonl'), asst('s1', 'claude-haiku', [3, 2, 50, 7]) + '\n' + asst('s2', 'claude-haiku', [4, 1, 60, 0]) + '\n');
  fs.writeFileSync(path.join(subDir, 'agent-a1.meta.json'), '{"agentType":"zerovity-planner"}');
  r = collect({ transcriptPath: main, stateFile: state });
  assert.strictEqual(r.changed, true, 'a sub-agent transcript alone is a change');
  assert.deepStrictEqual(r.byModel['claude-haiku'], { in: 7, out: 3, cache_read: 110, cache_write: 7, calls: 2 }, 'the sub-agent model is reported');
  assert.deepStrictEqual(r.byModel['claude-sonnet'], { in: 10, out: 5, cache_read: 100, cache_write: 0, calls: 1 }, 'main totals are not counted twice');

  assert.strictEqual(collect({ transcriptPath: main, stateFile: state }).changed, false, 'nothing new in any file');

  // Each file advances on its own: a second sub-agent, and more from the first.
  fs.appendFileSync(path.join(subDir, 'agent-a1.jsonl'), asst('s3', 'claude-haiku', [1, 1, 0, 0]) + '\n');
  fs.writeFileSync(path.join(subDir, 'agent-b2.jsonl'), asst('t1', 'claude-sonnet', [5, 5, 0, 0]) + '\n');
  r = collect({ transcriptPath: main, stateFile: state });
  assert.strictEqual(r.byModel['claude-haiku'].calls, 3);
  assert.strictEqual(r.byModel['claude-sonnet'].calls, 2, 'a sub-agent on the main model adds to that model');
  assert.strictEqual(r.byModel['claude-sonnet'].in, 15);

  // State written by the previous collector (one offset, one file) keeps its totals and gains the sub-agents.
  const legacy = path.join(d, 'legacy.json');
  fs.writeFileSync(legacy, JSON.stringify({ offset: fs.statSync(main).size, msgs: { m1: { m: 'claude-sonnet', i: 10, o: 5, r: 100, w: 0 } }, order: ['m1'], byModel: { 'claude-sonnet': { in: 10, out: 5, cache_read: 100, cache_write: 0, calls: 1 } }, file: main }));
  r = collect({ transcriptPath: main, stateFile: legacy });
  assert.strictEqual(r.byModel['claude-sonnet'].calls, 2, 'main is not re-read; the sub-agent on the same model is added');
  assert.strictEqual(r.byModel['claude-haiku'].calls, 3);
  rm(d);
  console.log('  ✓ usage-collector: sub-agent transcripts are read, per file, without double counting');
}

// ── 2. Claude hooks (run as Claude Code runs them: JSON on stdin, cwd = project) ─
const proj = tmp('zerovity-collect-');
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
process.stdout.write = () => true; process.stderr.write = () => true;
try { installzerovityCore(proj); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
fs.writeFileSync(path.join(proj, '.zerovity', 'stack.json'), JSON.stringify({ profile: 'default', frontend: { framework: 'react' }, backend: { language: 'typescript' } }));
const events = () => fs.readFileSync(path.join(proj, '.zerovity', 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const clearEvents = () => fs.writeFileSync(path.join(proj, '.zerovity', 'events.jsonl'), '');
function hook(script, payload, env) {
  return cp.spawnSync(process.execPath, [path.join(proj, '.zerovity', 'hooks', script)], { cwd: proj, input: JSON.stringify(payload), encoding: 'utf8', timeout: 30000, env: Object.assign({}, process.env, { ZEROVITY_SESSION_ID: '' }, env || {}) });
}

{
  // session-start: id exported for later Bash calls, session.json fallback, session event with the model.
  const envFile = path.join(proj, 'claude-env.sh');
  hook('session-start.js', { hook_event_name: 'SessionStart', session_id: 'sess-9', model: 'claude-opus', source: 'startup' }, { CLAUDE_ENV_FILE: envFile });
  assert.ok(fs.readFileSync(envFile, 'utf8').includes('export ZEROVITY_SESSION_ID="sess-9"'), 'session id exported via CLAUDE_ENV_FILE');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(proj, '.zerovity', 'session.json'), 'utf8')).id, 'sess-9');
  const s = events().find(e => e.type === 'session');
  assert.deepStrictEqual([s.session, s.status, s.model, s.platform], ['sess-9', 'running', 'claude-opus', 'claude']);
  hook('session-end.js', { hook_event_name: 'SessionEnd', session_id: 'sess-9' });
  assert.ok(events().some(e => e.type === 'session' && e.status === 'ended' && e.session === 'sess-9'), 'session end closes the tab');
  console.log('  ✓ session-start/-end: session event with model, id exported to later commands, tab closed at the end');
}

{
  clearEvents();
  const tr = path.join(proj, 'transcript.jsonl');
  fs.writeFileSync(tr, JSON.stringify({ type: 'assistant', message: { id: 'm1', role: 'assistant', model: 'claude-sonnet', usage: { input_tokens: 400, output_tokens: 90, cache_read_input_tokens: 2000, cache_creation_input_tokens: 100 } } }) + '\n');
  const base = { session_id: 'S-A', transcript_path: tr };

  hook('command-events.js', { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'please /zerovity:plan-phase 2' });
  hook('command-events.js', { ...base, hook_event_name: 'PreToolUse', tool_name: 'Task', tool_input: { subagent_type: 'zerovity-executor', description: 'build the api', model: 'sonnet' } });
  hook('command-events.js', { ...base, hook_event_name: 'PostToolUse', tool_name: 'Task', tool_input: { subagent_type: 'zerovity-executor', description: 'build the api' }, tool_response: { usage: { input_tokens: 100, output_tokens: 50 }, totalDurationMs: 1500 } });
  hook('command-events.js', { ...base, hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill: 'tdd-workflow' } });
  // agents apply project skills by reading SKILL.md: that counts, once per session; other reads do not
  const rd = f => hook('command-events.js', { ...base, hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: f } });
  rd(path.join(proj, '.claude', 'skills', 'python-testing', 'SKILL.md'));
  rd(path.join(proj, '.claude', 'skills', 'python-testing', 'SKILL.md'));
  rd(path.join(proj, '.agents', 'skills', 'api-design', 'SKILL.md'));
  rd(path.join(proj, 'src', 'app.py'));
  rd(path.join(proj, '.claude', 'skills', 'api-design', 'rules', 'x.md'));
  hook('command-events.js', { ...base, hook_event_name: 'Stop' });
  hook('command-events.js', { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'just chatting' });   // not a zerovity command: silent

  const ev = events();
  assert.ok(ev.every(e => e.session === 'S-A' && e.platform === 'claude'), 'every event carries the payload session id (so concurrent sessions are separate tabs)');
  assert.ok(ev.some(e => e.type === 'log' && e.source === '/zerovity:plan-phase' && e.phase === 'PLAN'), 'command start with its phase');
  assert.ok(ev.some(e => e.type === 'phase' && e.phase === 'PLAN'));
  const running = ev.find(e => e.type === 'agent' && e.status === 'running');
  assert.strictEqual(running.agent, 'zerovity-executor', 'workflow agents keep their name (it used to become zerovity-zerovity-executor)');
  assert.strictEqual(running.model, 'sonnet');
  const done = ev.find(e => e.type === 'agent' && e.status === 'done');
  assert.deepStrictEqual([done.tokens.in, done.tokens.out, done.durationMs], [100, 50, 1500], 'tokens and duration from the Task response');
  assert.ok(ev.some(e => e.type === 'skill' && e.skill === 'tdd-workflow'), 'skill use');
  assert.deepStrictEqual(ev.filter(e => e.type === 'skill').map(e => e.skill), ['tdd-workflow', 'python-testing', 'api-design'], 'SKILL.md reads are recorded once each; other reads are not');
  const usage = ev.filter(e => e.type === 'usage');
  assert.ok(usage.length >= 1 && usage.every(e => e.cumulative === true && e.model === 'claude-sonnet'), 'usage per model, cumulative');
  assert.deepStrictEqual(usage[usage.length - 1].tokens, { in: 400, out: 90, cache_read: 2000, cache_write: 100 }, 'exact numbers from the transcript');
  assert.strictEqual(ev.filter(e => e.type === 'log').length, 1, 'ordinary prompts produce no event');
  console.log('  ✓ command-events: command, agent (name, model, tokens, duration), skill and usage events, all tagged with the session');
}

{
  // Quality gates from the hooks.
  clearEvents();
  hook('secret-scanner.js', { hook_event_name: 'PreToolUse', session_id: 'S-G', tool_name: 'Write', tool_input: { file_path: 'a.ts', content: "k='AKIAIOSFODNN7EXAMPLE'" } });
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'bad.ts'), '// FORBIDDEN\n');
  fs.writeFileSync(path.join(proj, 'src', 'ok.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(proj, '.zerovity', 'invariants', 'catalog.json'), JSON.stringify({ version: 1, invariants: [{ id: 'no-forbidden', check: { type: 'must_not_match', appliesTo: ['src/**/*.ts'], pattern: 'FORBIDDEN' }, severity: 'error', description: 'x' }] }));
  hook('invariant-check.js', { hook_event_name: 'PostToolUse', session_id: 'S-G', cwd: proj, tool_name: 'Write', tool_input: { file_path: 'src/bad.ts' } });
  hook('invariant-check.js', { hook_event_name: 'PostToolUse', session_id: 'S-G', cwd: proj, tool_name: 'Write', tool_input: { file_path: 'src/ok.ts' } });
  const gates = events().filter(e => e.type === 'gate');
  assert.ok(gates.every(e => e.session === 'S-G'));
  assert.deepStrictEqual(gates.map(e => e.gate + ':' + e.status), ['secret-scan:blocked', 'invariants:blocked', 'invariants:passed']);
  console.log('  ✓ gates: secret blocks and invariant failures/passes are reported with the session');
}

// ── 3. The workflow engine reports lifecycle without being asked ──────────────
{
  clearEvents();
  const tools = path.join(__dirname, '..', '..', 'get-things-done', 'bin', 'zerovity-tools.cjs');
  const run = (...a) => cp.spawnSync(process.execPath, [tools, ...a], { cwd: proj, encoding: 'utf8', timeout: 30000, env: Object.assign({}, process.env, { ZEROVITY_SESSION_ID: 'S-ENG' }) });
  run('init', 'plan-phase', '3');
  run('state', 'begin-phase', '--phase', '3', '--name', 'Auth', '--plans', '2');
  run('state', 'record-metric', '--phase', '3', '--plan', '1', '--duration', '12', '--tasks', '4', '--files', '9');
  run('state', 'signal-waiting', '--question', 'Approve the schema?', '--type', 'decision');
  run('state', 'signal-resume');
  run('phase', 'complete', '3');
  run('commit', 'feat(3-1): add auth', '--files', 'a.ts', 'b.ts');
  const ev = events();
  assert.ok(ev.every(e => e.session === 'S-ENG'), 'engine events join the running session');
  assert.ok(ev.some(e => e.type === 'log' && e.title === 'plan-phase started' && e.detail === 'phase 3' && e.phase === 'PLAN'), 'workflow start');
  const rm1 = ev.find(e => e.type === 'roadmap' && e.status === 'running');
  assert.deepStrictEqual([rm1.phaseNumber, rm1.phaseName, rm1.plans], ['3', 'Auth', 2], 'roadmap phase');
  const plan = ev.find(e => e.type === 'plan');
  assert.deepStrictEqual([plan.plan, plan.tasks, plan.files], ['1', '4', '9']);
  assert.ok(ev.some(e => e.type === 'attention' && e.level === 'waiting' && e.status === 'open' && /Approve the schema/.test(e.title)), 'waiting-for-human is surfaced');
  assert.ok(ev.some(e => e.type === 'attention' && e.status === 'resolved'), 'and resolved');
  assert.ok(ev.some(e => e.type === 'roadmap' && e.status === 'done' && e.phaseNumber === '3'), 'phase complete');
  const c = ev.find(e => e.type === 'commit');
  assert.deepStrictEqual([c.title, c.files], ['feat(3-1): add auth', 2]);
  console.log('  ✓ engine: workflow start, roadmap phases, plan completion, waiting/blocker, commits - on every platform');

  // Without a console runtime the engine is silent and unchanged.
  const bare = tmp('zerovity-bare-');
  const r = cp.spawnSync(process.execPath, [tools, 'init', 'plan-phase', '1'], { cwd: bare, encoding: 'utf8', timeout: 30000 });
  assert.ok(!fs.existsSync(path.join(bare, '.zerovity')), 'no .zerovity/ is created in a project that does not use Zerovity');
  void r;
  rm(bare);
  console.log('  ✓ engine: silent in a project without Zerovity');
}

rm(proj);
console.log('  All collectors tests passed.\n');
