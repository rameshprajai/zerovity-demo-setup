'use strict';

/**
 * Integration smoke tests for platform installers that had zero coverage:
 *   - install-cursor (writeMcpJson read+merge)
 *   - install-codex, install-opencode, install-gemini, install-antigravity, install-copilot-cli
 *   - engine-registry ref-counting
 *   - uninstall (antigravity full-tree clear, shared engine guard)
 *   - fs-utils.copyDirRecursive returns file count
 *
 * We install to a temp dir, assert the expected output tree exists, and
 * clean up. Tests do NOT hit the network — installers that call
 * `installUnderstandAnything` skip UA operations when the plugin isn't
 * already cloned (best-effort by design).
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { installCursor } = require('../../src/install-cursor');
const { installCodex } = require('../../src/install-codex');
const { installOpencode } = require('../../src/install-opencode');
const { installGemini } = require('../../src/install-gemini');
const { installAntigravity } = require('../../src/install-antigravity');
const { installCopilotCli } = require('../../src/install-copilot-cli');
const { uninstall } = require('../../src/uninstall');
const {
  registerProject,
  unregisterProject,
  projectCount,
  REGISTRY_FILE,
} = require('../../src/engine-registry');
const { copyDirRecursive } = require('../../src/fs-utils');

console.log('\nplatform-installers.test.js');

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-plat-'));
}
function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

const stack = {
  frontend: { framework: 'react', version: '18.3.1' },
  backend: { language: 'typescript', framework: 'express', language_version: '5.4' },
  database: { primary: 'postgresql' },
};
const profile = { profile_id: 'default', client_name: 'TestProj' };
const components = {
  rules: new Set(['typescript']),
  skills: new Set(['coding-standards', 'security-review']),
  agents: new Set(['planner', 'code-reviewer']),
  hooks: new Set(),
};

// ── 1. Cursor never clobbers the user's mcp.json, and removes keys older versions injected ──
{
  const dir = createTempDir();
  const cursorDir = path.join(dir, '.cursor');
  fs.mkdirSync(cursorDir, { recursive: true });

  const userMcp = {
    servers: [{ name: 'user-custom-server', command: 'my-cmd' }],
    mcpServers: { 'other-server': { url: 'http://x' } },
  };
  fs.writeFileSync(path.join(cursorDir, 'mcp.json'), JSON.stringify(userMcp, null, 2), 'utf8');
  installCursor({ targetDir: dir, profile, stack, components });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(cursorDir, 'mcp.json'), 'utf8')), userMcp,
    'a user-owned mcp.json is left exactly as it was');

  // A file written by an older Zerovity (generated_by marker + extra keys) is cleaned, user servers kept.
  fs.writeFileSync(path.join(cursorDir, 'mcp.json'),
    JSON.stringify({ ...userMcp, version: '1.0', generated_by: 'zerovity-platform', zerovity: { stack: {} } }, null, 2), 'utf8');
  installCursor({ targetDir: dir, profile, stack, components });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(cursorDir, 'mcp.json'), 'utf8')), userMcp,
    'legacy Zerovity keys removed, user servers preserved');

  cleanup(dir);
  console.log('  ✓ install-cursor leaves mcp.json alone and cleans legacy Zerovity keys');
}

// ── 2. Each flat installer produces the layout its tool actually reads ───────
// skills are <skillsDir>/<name>/SKILL.md directories on every platform (a flat <name>.md is never discovered).
const flatCases = [
  { name: 'codex',       fn: installCodex,       skillsDir: '.agents/skills',   agentsDir: '.codex/agents',    agentFile: 'zerovity-executor.toml',       root: ['AGENTS.md'] },
  { name: 'opencode',    fn: installOpencode,    skillsDir: '.opencode/skills', agentsDir: '.opencode/agents', agentFile: 'zerovity-executor.md',         root: ['AGENTS.md', '.opencode/plugins/zerovity.js'] },
  { name: 'gemini',      fn: installGemini,      skillsDir: '.gemini/skills',   agentsDir: '.gemini/agents',   agentFile: 'zerovity-executor.md',         root: ['GEMINI.md', 'AGENTS.md'] },
  { name: 'antigravity', fn: installAntigravity, skillsDir: '.agents/skills',   agentsDir: '.agents/agents',   agentFile: 'zerovity-executor.md',         root: ['GEMINI.md', 'AGENTS.md'] },
  { name: 'copilot-cli', fn: installCopilotCli,  skillsDir: '.github/skills',   agentsDir: '.github/agents',   agentFile: 'zerovity-executor.agent.md',   root: ['AGENTS.md', '.github/copilot-instructions.md'] },
];

for (const c of flatCases) {
  const dir = createTempDir();
  c.fn({ targetDir: dir, profile, stack, components });

  for (const s of ['coding-standards', 'security-review']) {
    assert.ok(fs.existsSync(path.join(dir, c.skillsDir, s, 'SKILL.md')), `${c.name}: ${c.skillsDir}/${s}/SKILL.md`);
    assert.ok(!fs.existsSync(path.join(dir, c.skillsDir, `${s}.md`)), `${c.name}: no flat ${s}.md (no tool discovers it)`);
  }
  assert.ok(fs.existsSync(path.join(dir, c.agentsDir, c.agentFile)),
    `${c.name}: the engine agent that workflows spawn (${c.agentFile}) is registered in ${c.agentsDir}/`);
  for (const f of c.root) assert.ok(fs.existsSync(path.join(dir, ...f.split('/'))), `${c.name}: ${f}`);

  cleanup(dir);
  console.log(`  ✓ install-${c.name} produces the layout the tool reads`);
}

// ── 3. Engine registry: register + unregister returns correct remaining ──────
{
  const backup = fs.existsSync(REGISTRY_FILE) ? fs.readFileSync(REGISTRY_FILE, 'utf8') : null;
  try {
    try { fs.unlinkSync(REGISTRY_FILE); } catch (_) {}

    // Missing registry → Infinity (bias toward preservation on uninstall)
    assert.strictEqual(projectCount(), Infinity, 'missing registry → Infinity');

    const projA = path.join(os.tmpdir(), 'zerovity-fake-A');
    const projB = path.join(os.tmpdir(), 'zerovity-fake-B');

    registerProject(projA);
    registerProject(projB);
    assert.strictEqual(projectCount(), 2, 'after two distinct registers');

    // Idempotent
    registerProject(projA);
    assert.strictEqual(projectCount(), 2, 're-registering same project is a no-op');

    const r1 = unregisterProject(projA);
    assert.strictEqual(r1.remaining, 1, 'remaining=1 after removing A');
    assert.strictEqual(r1.was_registered, true);

    const r2 = unregisterProject(projB);
    assert.strictEqual(r2.remaining, 0, 'remaining=0 after removing B');

    const r3 = unregisterProject('/nonexistent');
    assert.strictEqual(r3.was_registered, false, 'nonexistent project → was_registered false');
  } finally {
    if (backup !== null) fs.writeFileSync(REGISTRY_FILE, backup, 'utf8');
    else { try { fs.unlinkSync(REGISTRY_FILE); } catch (_) {} }
  }
  console.log('  ✓ engine-registry: register/unregister/count semantics correct');
}

// ── 4. Antigravity uninstall removes what Zerovity wrote ─────────────────────
{
  const dir = createTempDir();
  installAntigravity({ targetDir: dir, profile, stack, components });
  const agentDir = path.join(dir, '.agents');
  assert.ok(fs.existsSync(path.join(agentDir, 'skills', 'coding-standards', 'SKILL.md')), 'skill exists after install');
  assert.ok(fs.existsSync(path.join(agentDir, 'agents', 'zerovity-executor.md')), 'agent exists after install');

  uninstall({ targetDir: dir, platforms: ['antigravity'] });

  assert.ok(!fs.existsSync(path.join(agentDir, 'skills', 'coding-standards')), 'skills removed');
  assert.ok(!fs.existsSync(path.join(agentDir, 'agents', 'zerovity-executor.md')), 'agents removed');
  assert.ok(!fs.existsSync(path.join(dir, 'GEMINI.md')), 'GEMINI.md (only our block) removed');
  assert.ok(!fs.existsSync(path.join(dir, 'AGENTS.md')), 'AGENTS.md (only our block) removed');

  cleanup(dir);
  console.log('  ✓ antigravity uninstall removes the skills, agents and instruction blocks it wrote');
}

// ── 5. fs-utils.copyDirRecursive returns file count ──────────────────────────
{
  const dir = createTempDir();
  const src = path.join(dir, 'src');
  const dest = path.join(dir, 'dest');
  fs.mkdirSync(path.join(src, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(src, 'a.txt'), 'one', 'utf8');
  fs.writeFileSync(path.join(src, 'b.txt'), 'two', 'utf8');
  fs.writeFileSync(path.join(src, 'sub', 'c.txt'), 'three', 'utf8');

  const count = copyDirRecursive(src, dest);
  assert.strictEqual(count, 3, 'copyDirRecursive should return files copied');
  assert.ok(fs.existsSync(path.join(dest, 'sub', 'c.txt')), 'nested file copied');

  // Missing source is a no-op that returns 0.
  const zero = copyDirRecursive(path.join(dir, 'does-not-exist'), path.join(dir, 'anywhere'));
  assert.strictEqual(zero, 0, 'missing source returns 0');

  cleanup(dir);
  console.log('  ✓ fs-utils.copyDirRecursive returns correct file count');
}

console.log('  All platform-installers tests passed.\n');
