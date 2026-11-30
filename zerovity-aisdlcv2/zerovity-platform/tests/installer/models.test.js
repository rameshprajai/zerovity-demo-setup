'use strict';

/**
 * Model routing: profiles, per-agent overrides, fallback chains, escalation,
 * and rendering into installed agent files without touching anything else.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const models = require('../../src/models');

console.log('\nmodels.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-models-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
function writeConfig(dir, obj) {
  fs.mkdirSync(path.join(dir, '.zerovity'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.zerovity', 'models.json'), typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
}

// ── 1. Defaults: safe and cost-aware ─────────────────────────────────────────
{
  const dir = tmp(); // no models.json at all
  const planner = models.resolve(dir, 'planner');
  assert.strictEqual(planner.class, 'reasoning');
  assert.strictEqual(planner.alias, 'inherit', 'reasoning agents stay on the session model by default');
  assert.strictEqual(planner.model, null, 'inherit renders as "no model line"');

  const reviewer = models.resolve(dir, 'code-reviewer');
  assert.strictEqual(reviewer.alias, 'sonnet');
  assert.strictEqual(reviewer.model, 'sonnet');
  assert.strictEqual(models.resolve(dir, 'doc-updater').alias, 'haiku');
  assert.strictEqual(models.resolve(dir, 'zerovity-code-reviewer').agent, 'code-reviewer', 'zerovity- prefix accepted');
  assert.strictEqual(models.resolve(dir, 'some-new-agent').class, 'standard', 'unknown agents use the default class');
  cleanup(dir);
  console.log('  ✓ defaults: reasoning inherits, routine work is cheaper, unknown agents are standard');
}

// ── 2. Profiles and overrides ────────────────────────────────────────────────
{
  const dir = tmp();
  writeConfig(dir, { profile: 'quality' });
  assert.strictEqual(models.resolve(dir, 'planner').alias, 'opus');
  assert.strictEqual(models.resolve(dir, 'doc-updater').alias, 'sonnet');

  writeConfig(dir, { profile: 'inherit' });
  assert.strictEqual(models.resolve(dir, 'code-reviewer').model, null);

  writeConfig(dir, { profile: 'budget', overrides: { planner: 'opus' } });
  assert.strictEqual(models.resolve(dir, 'planner').alias, 'opus', 'override beats the profile');
  assert.strictEqual(models.resolve(dir, 'architect').alias, 'sonnet');

  // A user-defined profile and a custom model id work.
  writeConfig(dir, { profile: 'mine', profiles: { mine: { reasoning: 'claude-opus-5-5', standard: 'sonnet', fast: 'haiku' } } });
  assert.strictEqual(models.resolve(dir, 'planner').model, 'claude-opus-5-5');
  cleanup(dir);
  console.log('  ✓ profiles, per-agent overrides and custom profiles / model ids');
}

// ── 3. Fallback chain ────────────────────────────────────────────────────────
{
  const dir = tmp();
  writeConfig(dir, { overrides: { planner: 'opus' } });
  const r = models.resolve(dir, 'planner');
  assert.deepStrictEqual(r.chain, ['opus', 'sonnet', 'inherit']);
  assert.strictEqual(models.resolve(dir, 'planner', { attempt: 1 }).alias, 'sonnet');
  assert.strictEqual(models.resolve(dir, 'planner', { attempt: 99 }).alias, 'inherit', 'attempt is clamped to the last link');
  assert.strictEqual(models.resolve(dir, 'planner', { attempt: 99 }).exhausted, true);

  assert.strictEqual(models.next(dir, 'planner', 'opus').alias, 'sonnet');
  assert.strictEqual(models.next(dir, 'planner', 'sonnet').alias, 'inherit');
  const last = models.next(dir, 'planner', 'inherit');
  assert.strictEqual(last.alias, 'inherit');
  assert.strictEqual(last.exhausted, true);
  assert.strictEqual(models.next(dir, 'planner', 'something-else').alias, 'inherit', 'unknown failed model → safe fallback');
  cleanup(dir);
  console.log('  ✓ fallback chain walks down and always ends in inherit');
}

// ── 4. Escalation is opt-in ──────────────────────────────────────────────────
{
  const dir = tmp();
  assert.strictEqual(models.next(dir, 'code-reviewer', 'sonnet', { reason: 'quality' }).escalated, false, 'off by default');
  writeConfig(dir, { escalation: { enabled: true } });
  assert.strictEqual(models.next(dir, 'code-reviewer', 'haiku', { reason: 'quality' }).alias, 'sonnet');
  assert.strictEqual(models.next(dir, 'code-reviewer', 'sonnet', { reason: 'quality' }).alias, 'opus');
  assert.strictEqual(models.next(dir, 'code-reviewer', 'opus', { reason: 'quality' }).escalated, false, 'top of the ladder');
  cleanup(dir);
  console.log('  ✓ escalation only when enabled, one tier at a time');
}

// ── 5. Frontmatter editing ───────────────────────────────────────────────────
{
  const base = '---\nname: x\ndescription: y\ntools: Read\n---\n\nBody\n';
  assert.strictEqual(models.setFrontmatterModel(base, 'sonnet'), '---\nname: x\ndescription: y\ntools: Read\nmodel: sonnet\n---\n\nBody\n');
  const withModel = models.setFrontmatterModel(base, 'sonnet');
  assert.strictEqual(models.setFrontmatterModel(withModel, 'haiku').match(/^model:/gm).length, 1, 'replaced, not duplicated');
  assert.strictEqual(models.setFrontmatterModel(withModel, null), base, 'null removes the line');
  assert.strictEqual(models.setFrontmatterModel(base, null), base, 'no model line → unchanged');
  assert.strictEqual(models.setFrontmatterModel('# no frontmatter\n', 'sonnet'), '# no frontmatter\n');
  const crlf = base.replace(/\n/g, '\r\n');
  assert.ok(models.setFrontmatterModel(crlf, 'sonnet').includes('model: sonnet\r\n---'), 'CRLF preserved');
  console.log('  ✓ frontmatter model set / replace / remove; no frontmatter and CRLF handled');
}

// ── 6. render: only Zerovity agents, idempotent, reversible ──────────────────
{
  const dir = tmp();
  const claude = path.join(dir, '.claude', 'agents');
  const kiro = path.join(dir, '.kiro', 'agents');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(kiro, { recursive: true });
  const agent = n => `---\nname: zerovity-${n}\ndescription: d\n---\n\nBody ${n}\n`;
  fs.writeFileSync(path.join(claude, 'zerovity-code-reviewer.md'), agent('code-reviewer'));
  fs.writeFileSync(path.join(claude, 'zerovity-planner.md'), agent('planner'));
  const mine = '---\nname: my-agent\n---\nMine\n';
  fs.writeFileSync(path.join(claude, 'my-agent.md'), mine);
  fs.writeFileSync(path.join(kiro, 'zerovity-code-reviewer.json'), JSON.stringify({ name: 'zerovity-code-reviewer', prompt: 'file://./p.md' }));

  let r = models.render(dir);
  assert.strictEqual(r.updated, 1, 'only the sonnet-pinned Claude agent changes under the defaults: ' + r.files);
  assert.ok(fs.readFileSync(path.join(claude, 'zerovity-code-reviewer.md'), 'utf8').includes('model: sonnet'));
  assert.ok(!fs.readFileSync(path.join(claude, 'zerovity-planner.md'), 'utf8').includes('model:'), 'inherit → no line');
  assert.strictEqual(fs.readFileSync(path.join(claude, 'my-agent.md'), 'utf8'), mine, 'non-Zerovity agents are never touched');
  assert.ok(!('model' in JSON.parse(fs.readFileSync(path.join(kiro, 'zerovity-code-reviewer.json'), 'utf8'))), 'Kiro stays on its default without a mapping');
  assert.strictEqual(models.render(dir).updated, 0, 'idempotent');

  // Map a Kiro model id → it is applied; unmap → removed again.
  writeConfig(dir, { platformModels: { kiro: { sonnet: 'kiro-sonnet-id' } } });
  models.render(dir);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(kiro, 'zerovity-code-reviewer.json'), 'utf8')).model, 'kiro-sonnet-id');
  writeConfig(dir, {});
  models.render(dir);
  assert.ok(!('model' in JSON.parse(fs.readFileSync(path.join(kiro, 'zerovity-code-reviewer.json'), 'utf8'))));

  // Profile change re-renders immediately; budget moves planner to sonnet.
  models.setProfile(dir, 'budget');
  assert.ok(fs.readFileSync(path.join(claude, 'zerovity-planner.md'), 'utf8').includes('model: sonnet'));
  models.setProfile(dir, 'inherit');
  assert.ok(!fs.readFileSync(path.join(claude, 'zerovity-planner.md'), 'utf8').includes('model:'));
  assert.ok(!fs.readFileSync(path.join(claude, 'zerovity-code-reviewer.md'), 'utf8').includes('model:'));
  assert.throws(() => models.setProfile(dir, 'nope'), /unknown profile/);

  models.setAgentModel(dir, 'planner', 'opus');
  assert.ok(fs.readFileSync(path.join(claude, 'zerovity-planner.md'), 'utf8').includes('model: opus'));
  models.setAgentModel(dir, 'planner', 'default');
  assert.ok(!fs.readFileSync(path.join(claude, 'zerovity-planner.md'), 'utf8').includes('model:'));
  cleanup(dir);
  console.log('  ✓ render touches only Zerovity agents, is idempotent, and set-profile / set apply immediately');
}

// ── 7. A broken config never blocks work ─────────────────────────────────────
{
  const dir = tmp();
  writeConfig(dir, '{ not json');
  const r = models.resolve(dir, 'planner');
  assert.ok(r.warning && /unreadable/.test(r.warning));
  assert.strictEqual(r.profile, 'balanced', 'falls back to defaults');
  cleanup(dir);
  console.log('  ✓ malformed models.json falls back to defaults with a warning');
}

// ── 8. CLI ───────────────────────────────────────────────────────────────────
{
  const dir = tmp();
  const cli = path.join(__dirname, '..', '..', 'templates', 'hooks', 'zerovity', 'lib', 'models.cjs');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });

  const resolved = JSON.parse(run('resolve', 'code-reviewer').stdout);
  assert.strictEqual(resolved.model, 'sonnet');
  const nxt = JSON.parse(run('next', 'code-reviewer', 'sonnet').stdout);
  assert.strictEqual(nxt.alias, 'inherit');
  assert.strictEqual(JSON.parse(run('show').stdout).profile, 'balanced');
  assert.strictEqual(run('set-profile', 'nope').status, 1);
  assert.strictEqual(run('bogus').status, 2);
  cleanup(dir);
  console.log('  ✓ CLI: resolve / next / show / error exit codes');
}

console.log('  All models tests passed.\n');
