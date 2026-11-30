'use strict';

/**
 * Workflow engine (get-things-done/):
 *   - every runtime module parses
 *   - agent identifiers, env vars and paths are consistent with what is installed
 *   - resolve-model honours .zerovity/models.json, then per-project overrides, then profiles
 *   - the legacy upstream naming cannot come back
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const ENGINE = path.join(ROOT, 'get-things-done');
const TOOLS = path.join(ENGINE, 'bin', 'zerovity-tools.cjs');

console.log('\nengine.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-engine-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}
/** Run an engine command in a project with a clean environment (no inherited routing vars). */
function tools(proj, args, extraEnv = {}) {
  const env = Object.assign({}, process.env, { HOME: proj, USERPROFILE: proj }, extraEnv);
  for (const k of Object.keys(env)) if (/^(ZEROVITY_)/.test(k) && !(k in extraEnv)) delete env[k];
  const r = spawnSync(process.execPath, [TOOLS, ...args, '--cwd', proj], { cwd: proj, env, encoding: 'utf8', timeout: 30000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (_) { /* plain output */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}
function project() {
  const proj = tmp();
  fs.mkdirSync(path.join(proj, '.planning'), { recursive: true });
  return proj;
}
/** Install the runtime model lib the way the core installer does. */
function withModelLib(proj, config) {
  const lib = path.join(proj, '.zerovity', 'hooks', 'lib');
  fs.mkdirSync(lib, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'templates', 'hooks', 'zerovity', 'lib', 'models.cjs'), path.join(lib, 'models.cjs'));
  fs.writeFileSync(path.join(proj, '.zerovity', 'models.json'), JSON.stringify(config), 'utf8');
}

// ── 1. Every engine module parses ────────────────────────────────────────────
{
  const files = walk(path.join(ENGINE, 'bin')).filter(f => f.endsWith('.cjs'));
  assert.ok(files.length >= 20, 'expected the engine modules');
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${path.relative(ROOT, f)} fails to parse: ${r.stderr}`);
  }
  console.log(`  ✓ all ${files.length} engine modules parse`);
}

// ── 2. The legacy upstream naming is gone from the engine ────────────────────
{
  const G = ['g', 's', 'd'].join('');
  const LONG = ['get', 'shit', 'done'].join('-');
  const legacy = new RegExp(`(?<![A-Za-z])${G}|${LONG}`, 'i');
  const offenders = [];
  for (const f of walk(ENGINE)) {
    if (legacy.test(path.basename(f))) offenders.push(path.relative(ROOT, f));
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
    if (legacy.test(text)) offenders.push(path.relative(ROOT, f));
  }
  assert.deepStrictEqual(offenders, [], 'legacy naming found in: ' + offenders.slice(0, 5).join(', '));

  // A path must never be written in command syntax (agents/zerovity:planner.md).
  const pathColon = /[\w.\-~}\]]\/zerovity:[a-z]|zerovity:tools/;
  const bad = walk(ENGINE).filter(f => { try { return pathColon.test(fs.readFileSync(f, 'utf8')); } catch (_) { return false; } });
  assert.deepStrictEqual(bad.map(f => path.relative(ROOT, f)), [], 'file paths written as commands');
  console.log('  ✓ no legacy naming, and no file path written in command syntax');
}

// ── 3. Agent ids match the installed agent files ─────────────────────────────
{
  const { MODEL_PROFILES } = require(path.join(ENGINE, 'bin', 'lib', 'model-profiles.cjs'));
  const agentFiles = new Set(fs.readdirSync(path.join(ENGINE, 'agents')).map(f => f.replace(/\.md$/, '')));
  const missing = Object.keys(MODEL_PROFILES).filter(a => !agentFiles.has(a));
  assert.deepStrictEqual(missing, [], 'model table names agents that do not exist: ' + missing.join(', '));

  const proj = project();
  const r = tools(proj, ['resolve-model', 'zerovity-planner']);
  assert.ok(r.json && !r.json.unknown_agent, 'zerovity-planner is a known agent: ' + r.stdout);
  assert.strictEqual(tools(proj, ['resolve-model', 'zerovity-codebase-mapper']).json.model, 'haiku');

  // validate agents finds what is installed under the Zerovity names.
  const agentsDir = path.join(proj, 'agents');
  fs.mkdirSync(agentsDir);
  fs.writeFileSync(path.join(agentsDir, 'zerovity-planner.md'), '# x', 'utf8');
  const v = tools(proj, ['validate', 'agents'], { ZEROVITY_AGENTS_DIR: agentsDir });
  assert.ok(v.json.installed.includes('zerovity-planner'), 'installed agent is detected: ' + v.stdout);
  cleanup(proj);
  console.log('  ✓ model table, agent files and `validate agents` agree on agent ids');
}

// ── 4. resolve-model precedence ──────────────────────────────────────────────
{
  const proj = project();
  const model = agent => tools(proj, ['resolve-model', agent]).json.model;

  // No project routing: built-in profile table.
  assert.strictEqual(model('zerovity-executor'), 'sonnet');

  // With models.json the project config governs.
  withModelLib(proj, { profile: 'budget' });
  assert.strictEqual(model('zerovity-planner'), 'sonnet', 'budget profile moves planning to sonnet');
  withModelLib(proj, { profile: 'inherit' });
  assert.strictEqual(model('zerovity-executor'), 'inherit');
  withModelLib(proj, { profile: 'quality' });
  assert.strictEqual(model('zerovity-planner'), 'opus');
  withModelLib(proj, { profile: 'balanced', overrides: { executor: 'haiku' } });
  assert.strictEqual(model('zerovity-executor'), 'haiku', 'per-agent override from models.json');

  // The engine's own per-project override still wins over models.json.
  fs.writeFileSync(path.join(proj, '.planning', 'config.json'), JSON.stringify({ model_overrides: { 'zerovity-executor': 'opus' } }), 'utf8');
  assert.strictEqual(model('zerovity-executor'), 'opus', '.planning model_overrides beats models.json');

  // Non-Claude runtimes that omit model ids still get an empty model.
  fs.writeFileSync(path.join(proj, '.planning', 'config.json'), JSON.stringify({ resolve_model_ids: 'omit' }), 'utf8');
  assert.strictEqual(model('zerovity-planner'), '', 'omit mode is respected');

  // A broken models.json must not break resolution.
  fs.writeFileSync(path.join(proj, '.planning', 'config.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(proj, '.zerovity', 'models.json'), '{ nope', 'utf8');
  assert.ok(['sonnet', 'inherit', 'opus', 'haiku'].includes(model('zerovity-executor')), 'falls back safely');
  cleanup(proj);
  console.log('  ✓ resolve-model: overrides > omit mode > models.json > profile table; broken config is safe');
}

// ── 5. Environment variables use the Zerovity prefix ─────────────────────────
{
  const core = require(path.join(ENGINE, 'bin', 'lib', 'core.cjs'));
  const proj = project();
  const saved = process.env.ZEROVITY_WORKSTREAM;
  try {
    process.env.ZEROVITY_WORKSTREAM = 'alpha';
    assert.ok(core.planningDir(proj).split(path.sep).join('/').endsWith('.planning/workstreams/alpha'), 'ZEROVITY_WORKSTREAM routes to the workstream');
  } finally {
    if (saved === undefined) delete process.env.ZEROVITY_WORKSTREAM; else process.env.ZEROVITY_WORKSTREAM = saved;
  }
  assert.ok(core.planningDir(proj).split(path.sep).join('/').endsWith('/.planning'), 'no variable → flat layout');
  cleanup(proj);
  console.log('  ✓ ZEROVITY_WORKSTREAM routes planning to the workstream');
}

// ── 6. Safe defaults for new projects ────────────────────────────────────────
{
  const proj = project();
  tools(proj, ['config-ensure-section']);
  assert.strictEqual(tools(proj, ['config-get', 'git.phase_branch_template']).json, 'zerovity/phase-{phase}-{slug}');
  cleanup(proj);
  console.log('  ✓ branch templates default to the zerovity/ namespace');
}

// ── 7. The update workflow installs Zerovity, not another package ────────────
{
  const update = fs.readFileSync(path.join(ENGINE, 'workflows', 'update.md'), 'utf8');
  const help = fs.readFileSync(path.join(ENGINE, 'workflows', 'help.md'), 'utf8');
  assert.ok(/npx zerovity-platform/.test(update) && /npx zerovity-platform/.test(help));
  assert.ok(!/npx -y \S+-cc/.test(update), 'must not install a foreign package');
  console.log('  ✓ update / help point at the Zerovity installer');
}

console.log('  All engine tests passed.\n');
