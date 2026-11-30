'use strict';

/**
 * Uninstall removes ONLY what Zerovity wrote:
 *   - the user's CLAUDE.md / AGENTS.md content, own Cursor rules, own Kiro hooks, own settings
 *     hooks and permissions survive
 *   - hook registrations are removed from settings.json (they used to be left behind, firing
 *     MODULE_NOT_FOUND on every event)
 *   - authored .zerovity/ content (invariants, knowledge, model routing) is kept unless --purge
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { mapComponents } = require('../../src/map-components');
const { installzerovityCore } = require('../../src/install-zerovity-core');
const { installClaude } = require('../../src/install-claude');
const { installCursor } = require('../../src/install-cursor');
const { installKiro } = require('../../src/install-kiro');
const { installVSCode } = require('../../src/install-vscode');
const { uninstall } = require('../../src/uninstall');
const { scriptOfManagedCommand } = require('../../src/hook-command');

console.log('\nuninstall.test.js');

const stack = { frontend: { framework: 'react', version: '18' }, backend: { language: 'typescript', framework: 'express', language_version: '5' } };
const profile = { profile_id: 'default', client_name: 'UnProj' };
const components = mapComponents(stack);

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
const quiet = fn => { process.stdout.write = () => true; process.stderr.write = () => true; try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; } };
const read = (d, rel) => fs.readFileSync(path.join(d, ...rel.split('/')), 'utf8');
const has = (d, rel) => fs.existsSync(path.join(d, ...rel.split('/')));
const write = (d, rel, text) => { fs.mkdirSync(path.dirname(path.join(d, ...rel.split('/'))), { recursive: true }); fs.writeFileSync(path.join(d, ...rel.split('/')), text); };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-un-'));
try {
  // The user's own things, present before install.
  const myClaude = '# My rules\n\nNever touch billing.\n';
  const myAgents = '# My AGENTS\n\nUse tabs.\n';
  write(dir, 'CLAUDE.md', myClaude);
  write(dir, 'AGENTS.md', myAgents);
  write(dir, '.claude/settings.json', JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo my-own-hook' }] }] },
    permissions: { allow: ['Bash(ls)'] },
  }));
  write(dir, '.cursor/rules/my-own-rule.mdc', '---\ndescription: mine\n---\nbe nice');
  write(dir, '.cursor/hooks.json', JSON.stringify({ version: 1, hooks: { stop: [{ command: 'echo my-cursor-hook' }] } }));
  write(dir, '.kiro/hooks/my-own.kiro.hook', '{}');
  write(dir, '.kiro/steering/my-notes.md', 'mine');
  write(dir, '.claude/skills/my-own-skill/SKILL.md', '---\nname: my-own-skill\ndescription: mine\n---\n');
  write(dir, '.claude/agents/my-own-agent.md', '---\nname: my-own-agent\ndescription: mine\n---\n');

  quiet(() => {
    installzerovityCore(dir);
    installClaude({ targetDir: dir, profile, stack, components });
    installCursor({ targetDir: dir, profile, stack, components });
    installKiro({ targetDir: dir, profile, stack, components });
    installVSCode({ targetDir: dir, profile, stack, components, checkExtensions: false });
  });
  write(dir, '.zerovity/invariants/catalog.json', '{"version":1,"invariants":[{"id":"mine"}]}');
  write(dir, '.zerovity/knowledge/notes.md', 'learned');

  // Sanity: install really added Zerovity content next to the user's.
  assert.ok(has(dir, '.claude/agents/zerovity-executor.md') && has(dir, '.cursor/hooks.json') && has(dir, '.kiro/agents/zerovity-executor.md'));
  const settingsBefore = JSON.parse(read(dir, '.claude/settings.json'));
  assert.ok(Object.values(settingsBefore.hooks).some(es => es.some(e => e.hooks.some(h => scriptOfManagedCommand(h.command)))), 'Zerovity hooks registered');

  quiet(() => uninstall({ targetDir: dir, platforms: ['claude', 'cursor', 'kiro', 'vscode'] }));

  // Instruction files: user content intact, Zerovity block gone.
  assert.strictEqual(read(dir, 'CLAUDE.md').trim(), myClaude.trim(), 'CLAUDE.md back to exactly the user\'s content');
  assert.strictEqual(read(dir, 'AGENTS.md').trim(), myAgents.trim(), 'AGENTS.md back to exactly the user\'s content');
  assert.ok(!has(dir, '.github/copilot-instructions.md'), 'copilot-instructions.md contained only our block, so it is removed');

  // Claude settings: hooks gone, user's hook + permission kept.
  const s = JSON.parse(read(dir, '.claude/settings.json'));
  const left = Object.values(s.hooks || {}).flat().flatMap(e => e.hooks.map(h => h.command));
  assert.deepStrictEqual(left, ['echo my-own-hook'], 'only the user\'s hook remains in settings.json');
  assert.deepStrictEqual(s.permissions.allow, ['Bash(ls)'], 'only the user\'s permission remains');
  assert.strictEqual(s.zerovity, undefined, 'marker removed');

  // Own files survive; ours are gone.
  assert.ok(has(dir, '.cursor/rules/my-own-rule.mdc'), 'user Cursor rule kept');
  assert.ok(has(dir, '.kiro/hooks/my-own.kiro.hook') && has(dir, '.kiro/steering/my-notes.md'), 'user Kiro hook + steering kept');
  assert.ok(has(dir, '.claude/skills/my-own-skill/SKILL.md') && has(dir, '.claude/agents/my-own-agent.md'), 'user skill + agent kept');
  assert.deepStrictEqual(JSON.parse(read(dir, '.cursor/hooks.json')).hooks.stop, [{ command: 'echo my-cursor-hook' }], 'only the user\'s Cursor hook remains');
  for (const gone of ['.claude/agents/zerovity-executor.md', '.claude/skills/coding-standards', '.claude/commands/zerovity', '.cursor/agents/zerovity-executor.md',
    '.cursor/skills/coding-standards', '.cursor/commands/zerovity', '.kiro/agents/zerovity-executor.md', '.kiro/skills/coding-standards', '.kiro/powers',
    '.github/skills/coding-standards', '.github/agents/zerovity-executor.agent.md', '.github/prompts/zerovity-new-project.prompt.md', '.zerovity/hooks', '.zerovity/engine', 'scripts/build-knowledge-graph.js']) {
    assert.ok(!has(dir, gone), `${gone} removed`);
  }

  // Authored project knowledge is kept.
  assert.ok(has(dir, '.zerovity/invariants/catalog.json') && has(dir, '.zerovity/knowledge/notes.md'), 'authored .zerovity content kept');
  console.log('  ✓ uninstall removes only Zerovity\'s files, hooks and blocks; user content and authored knowledge survive');

  // --purge removes the authored content too.
  quiet(() => uninstall({ targetDir: dir, platforms: ['claude'], purge: true }));
  assert.ok(!has(dir, '.zerovity'), '--purge deletes .zerovity/');
  console.log('  ✓ --purge also deletes authored .zerovity/ content');
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

console.log('  All uninstall tests passed.\n');
