'use strict';

/**
 * Engine tool contract (get-things-done/):
 *   - workflows, agents, references and commands call the engine as
 *     `node ".../zerovity-tools.cjs" query <verb>`; no other launcher exists
 *   - every verb those prompts use resolves to a real command
 *   - `query <dotted.verb>` and the native argv form are the same command
 *   - plan-phase init carries the granularity and plan budget (config + --granularity)
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const ENGINE = path.join(ROOT, 'get-things-done');
const TOOLS = path.join(ENGINE, 'bin', 'zerovity-tools.cjs');

console.log('\nquery-verbs.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-query-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}
/** Run an engine command in a throw-away project with a throw-away HOME. */
function tools(proj, args) {
  const env = Object.assign({}, process.env, { HOME: proj, USERPROFILE: proj });
  for (const k of Object.keys(env)) if (/^(ZEROVITY_)/.test(k)) delete env[k];
  const r = spawnSync(process.execPath, [TOOLS, ...args, '--cwd', proj], { cwd: proj, env, encoding: 'utf8', timeout: 30000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (_) { /* plain output */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json };
}
function project(config) {
  const proj = tmp();
  const planning = path.join(proj, '.planning');
  fs.mkdirSync(path.join(planning, 'phases', '01-foundation'), { recursive: true });
  fs.writeFileSync(path.join(planning, 'config.json'), JSON.stringify(config || {}), 'utf8');
  fs.writeFileSync(path.join(planning, 'ROADMAP.md'), '# Roadmap\n\n### Phase 1: Foundation\n**Goal**: Base\n**Requirements**: A-01, A-02\n', 'utf8');
  fs.writeFileSync(path.join(planning, 'STATE.md'), '# Project State\n', 'utf8');
  return proj;
}

const prompts = walk(ENGINE).filter(f => f.endsWith('.md'));

// ── 1. No phantom launcher is referenced ─────────────────────────────────────
{
  const offenders = prompts.filter(f => /zerovity-sdk/.test(fs.readFileSync(f, 'utf8')));
  assert.deepStrictEqual(
    offenders.map(f => path.relative(ROOT, f)), [],
    'prompts must call zerovity-tools.cjs; no "zerovity-sdk" command is installed'
  );
  console.log('  ✓ no prompt references a launcher that is not installed');
}

// ── 2. Every verb the prompts use resolves to a real command ─────────────────
{
  const CALL = /zerovity-tools\.cjs"?\s+query\s+([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*)(\.?<)?/g;
  const verbs = new Map();
  for (const f of prompts) {
    const text = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = CALL.exec(text)) !== null) {
      if (m[2]) continue; // documentation placeholder, e.g. `query init.<workflow-name>`
      if (!verbs.has(m[1])) verbs.set(m[1], path.relative(ROOT, f));
    }
  }
  assert.ok(verbs.size >= 80, `expected the prompts to use many verbs, found ${verbs.size}`);

  const UNKNOWN = /Unknown (command|init workflow|[a-z-]+ subcommand)/;
  const unresolved = [];
  for (const [verb, file] of verbs) {
    const proj = project();
    const r = tools(proj, ['query', verb]);
    if (UNKNOWN.test(r.stderr)) unresolved.push(`${verb} (${file}): ${r.stderr.trim().split('\n')[0]}`);
    cleanup(proj);
  }
  assert.deepStrictEqual(unresolved, [], 'every verb used by a prompt must be a real engine command');
  console.log(`  ✓ all ${verbs.size} verbs used by prompts resolve to an engine command`);
}

// ── 3. `query <dotted.verb>` is the same command as the native form ──────────
{
  const proj = project({ workflow: { ui_phase: false } });
  const dotted = tools(proj, ['query', 'init.plan-phase', '1']);
  const native = tools(proj, ['init', 'plan-phase', '1']);
  assert.strictEqual(dotted.status, 0, dotted.stderr);
  assert.ok(dotted.json && dotted.json.phase_found, 'query init.plan-phase returns the init payload');
  assert.deepStrictEqual(Object.keys(dotted.json).sort(), Object.keys(native.json).sort());

  const cfg = tools(proj, ['query', 'config-get', 'workflow.ui_phase']);
  assert.strictEqual(cfg.stdout.trim(), 'false', 'config-get reads the project value, dots in arguments are untouched');

  const bare = tools(proj, ['query']);
  assert.notStrictEqual(bare.status, 0, 'query without a verb is an error');
  cleanup(proj);

  const { normalizeQueryArgs } = require(path.join(ENGINE, 'bin', 'lib', 'query-args.cjs'));
  assert.deepStrictEqual(normalizeQueryArgs(['state', 'json']), ['state', 'json'], 'native argv is untouched');
  assert.deepStrictEqual(normalizeQueryArgs(['query', 'state.load']), ['state', 'load']);
  assert.deepStrictEqual(normalizeQueryArgs(['query', 'frontmatter.get', 'a.b.md']), ['frontmatter', 'get', 'a.b.md']);
  // commit: first positional is the message, the rest are paths
  assert.deepStrictEqual(
    normalizeQueryArgs(['query', 'commit', 'docs(03): plan', '.planning/a.md', '.planning/b.md', '--no-verify']),
    ['commit', 'docs(03): plan', '--no-verify', '--files', '.planning/a.md', '.planning/b.md']
  );
  assert.deepStrictEqual(normalizeQueryArgs(['query', 'commit', 'docs: only a message']), ['commit', 'docs: only a message']);
  assert.deepStrictEqual(
    normalizeQueryArgs(['query', 'commit', 'docs: x', '--files', 'a.md']),
    ['commit', 'docs: x', '--files', 'a.md'], 'an explicit --files list is left alone'
  );
  console.log('  ✓ query <dotted.verb> maps onto the native command');
}

// ── 4. plan-phase init carries granularity and plan budget ───────────────────
{
  const expectBudget = (config, extra, granularity, budget) => {
    const proj = project(config);
    const r = tools(proj, ['query', 'init.plan-phase', '1', ...extra]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.json.granularity, granularity);
    assert.strictEqual(r.json.plan_budget, budget);
    cleanup(proj);
  };
  expectBudget({ granularity: 'coarse' }, [], 'coarse', 3);
  expectBudget({ granularity: 'fine' }, [], 'fine', 10);
  expectBudget({}, [], 'standard', 5);
  expectBudget({ granularity: 'bogus' }, [], 'standard', 5);
  expectBudget({ granularity: 'fine' }, ['--granularity', 'coarse'], 'coarse', 3);

  const proj = project({});
  const bad = tools(proj, ['query', 'init.plan-phase', '1', '--granularity', 'tiny']);
  assert.notStrictEqual(bad.status, 0, 'an invalid --granularity is rejected');
  cleanup(proj);
  console.log('  ✓ plan-phase init reports granularity and plan budget (config and --granularity)');
}

// ── 5. Workflows without a dedicated init get a usable context ───────────────
{
  const proj = project({});
  for (const verb of ['init.default', 'init.ingest-docs']) {
    const r = tools(proj, ['query', verb]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.json.planning_exists, true);
    assert.strictEqual(typeof r.json.has_git, 'boolean');
  }
  const dep = tools(proj, ['query', 'init.dependency-analysis']);
  assert.strictEqual(dep.status, 0, dep.stderr);
  assert.ok('analyzer_model' in dep.json && 'commit_docs' in dep.json);
  cleanup(proj);
  console.log('  ✓ init.default, init.ingest-docs and init.dependency-analysis return a context');
}

// ── 6. Lazily-read engine files that prompts point at exist ──────────────────
{
  const REF = /~\/\.claude\/get-things-done\/((?:workflows|references|templates|contexts)\/[\w\-./]+\.md)/g;
  const missing = [];
  let checked = 0;
  for (const f of prompts) {
    const text = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = REF.exec(text)) !== null) {
      checked++;
      if (!fs.existsSync(path.join(ENGINE, ...m[1].split('/')))) {
        missing.push(`${path.relative(ROOT, f)} -> ${m[1]}`);
      }
    }
  }
  assert.ok(checked > 50, 'expected prompts to reference engine files');
  assert.deepStrictEqual([...new Set(missing)], [], 'every engine file a prompt points at must exist');

  for (const sub of ['prd-express-path', 'plan-bounce', 'auto-advance', 'windows-troubleshooting']) {
    assert.ok(fs.existsSync(path.join(ENGINE, 'workflows', 'plan-phase', `${sub}.md`)), `plan-phase/${sub}.md`);
  }
  console.log(`  ✓ all ${checked} engine file references in prompts resolve`);
}

// ── 6b. Engine calls in prompts use portable tool flags, not shell plumbing ──
{
  const offenders = { jq: [], fileDeref: [], configFallback: [] };
  for (const f of prompts) {
    if (path.basename(f) === 'sdk-boilerplate.md') continue; // documents these patterns as what not to write
    const text = fs.readFileSync(f, 'utf8');
    const name = path.relative(ROOT, f);
    if (/\|\s*jq\b/.test(text)) offenders.jq.push(name);
    if (/== @file:\*/.test(text)) offenders.fileDeref.push(name);
    if (/query config-get[^\n]*\|\|/.test(text)) offenders.configFallback.push(name);
  }
  assert.deepStrictEqual(offenders.jq, [], 'use --pick / --raw instead of piping to jq (jq is not installed everywhere)');
  assert.deepStrictEqual(offenders.fileDeref, [], 'the tool resolves @file: payloads itself');
  assert.deepStrictEqual(offenders.configFallback, [], 'use config-get --default instead of `|| echo` (not valid in PowerShell 5.1)');

  // --default returns what a stored value would: typed, and unquoted with --raw.
  const proj = project({ workflow: { tdd_mode: true, discuss_mode: 'assumptions' } });
  const get = (...a) => tools(proj, ['query', 'config-get', ...a]).stdout.trim();
  assert.strictEqual(get('workflow.ui_phase', '--default', 'true'), 'true', 'absent boolean falls back, unquoted');
  assert.strictEqual(get('workflow.tdd_mode', '--default', 'false'), 'true', 'a stored value wins over the default');
  assert.strictEqual(get('context_window', '--default', '200000'), '200000');
  assert.strictEqual(get('workflow.discuss_mode', '--raw', '--default', 'discuss'), 'assumptions');
  assert.strictEqual(get('workflow.code_review_command', '--raw', '--default', ''), '', 'an empty default is an empty string');
  assert.strictEqual(tools(proj, ['query', 'resolve-model', 'zerovity-planner', '--pick', 'model']).status, 0, '--pick replaces jq');

  // Keys the workflows read can be set through the tool.
  for (const [key, value] of [['workflow.security_enforcement', 'false'], ['workflow.security_asvs_level', '2'], ['workflow.ui_review', 'false'], ['context_window', '1000000']]) {
    assert.strictEqual(tools(proj, ['query', 'config-set', key, value]).status, 0, `config-set ${key}`);
    assert.strictEqual(get(key), value, `config-get ${key}`);
  }
  cleanup(proj);

  // agent-skills: a config written under a retired short name still applies.
  const legacy = project({ agent_skills: { 'zerovity-checker': ['docs/skill'] } });
  fs.mkdirSync(path.join(legacy, 'docs', 'skill'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'docs', 'skill', 'SKILL.md'), '# s\n', 'utf8');
  assert.ok(/docs\/skill/.test(tools(legacy, ['query', 'agent-skills', 'zerovity-plan-checker']).stdout), 'legacy agent_skills key is honoured');
  cleanup(legacy);
  console.log('  ✓ portable engine calls: --default / --raw / --pick, settable config keys, legacy agent-skills keys');
}

// ── 7. A decision checkpoint's auto_select must name one of its options ──────
{
  const proj = project({});
  const plan = (attr) => [
    '---', 'phase: 01-foundation', 'plan: 01', 'type: execute', 'wave: 1', 'depends_on: []',
    'files_modified: []', 'autonomous: false', 'must_haves:', '  truths: []', '---', '',
    `<task type="checkpoint:decision" gate="blocking"${attr}>`,
    '  <name>Pick a store</name>', '  <action>Decide</action>',
    '  <options><option id="option-a"><name>A</name></option><option id="option-b"><name>B</name></option></options>',
    '</task>', '',
  ].join('\n');
  const check = (attr) => {
    const file = path.join(proj, '.planning', 'phases', '01-foundation', '01-01-PLAN.md');
    fs.writeFileSync(file, plan(attr), 'utf8');
    return tools(proj, ['query', 'verify.plan-structure', file]).json;
  };
  const autoErrors = r => r.errors.filter(e => /auto_select/.test(e));
  assert.deepStrictEqual(autoErrors(check('')), [], 'auto_select is optional');
  assert.deepStrictEqual(autoErrors(check(' auto_select="option-b"')), [], 'a matching option id is accepted');
  const bad = check(' auto_select="option-z"');
  assert.strictEqual(autoErrors(bad).length, 1, 'an unknown option id is an error');
  assert.strictEqual(bad.valid, false);
  cleanup(proj);
  console.log('  ✓ verify plan-structure rejects an auto_select that names no option');
}

console.log('  All query-verb tests passed.\n');
