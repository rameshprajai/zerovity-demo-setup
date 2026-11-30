'use strict';

/**
 * Platform contract: for EVERY supported tool, what the installer writes is something the tool
 * will actually load.
 *
 *   - skills are <name>/SKILL.md directories with matching frontmatter (no flat <name>.md)
 *   - every agent a workflow spawns by name (zerovity-executor, zerovity-verifier, ...) is registered
 *     under its own id, in the tool's native format and extension
 *   - the instruction file(s) the tool reads exist (Codex: root AGENTS.md; Gemini family: GEMINI.md; ...)
 *   - hooks are wired where the tool has a hook surface (Claude settings.json, Cursor hooks.json,
 *     OpenCode plugin, Kiro hook files) and point at scripts that exist
 *   - the user's own instruction files survive, re-installing is a no-op, and layouts written by
 *     older Zerovity versions are cleaned up
 *
 * verifyInstall() encodes the same contract, so a real install can check itself; here it is
 * exercised against every platform.
 */

require('../helpers/isolate-home');
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { mapComponents } = require('../../src/map-components');
const { installzerovityCore } = require('../../src/install-zerovity-core');
const { installClaude } = require('../../src/install-claude');
const { installKiro } = require('../../src/install-kiro');
const { installCursor } = require('../../src/install-cursor');
const { installVSCode } = require('../../src/install-vscode');
const { installCodex } = require('../../src/install-codex');
const { installOpencode } = require('../../src/install-opencode');
const { installGemini } = require('../../src/install-gemini');
const { installAntigravity } = require('../../src/install-antigravity');
const { installCopilotCli } = require('../../src/install-copilot-cli');
const { verifyInstall } = require('../../src/verify-install');
const { getPlatform } = require('../../src/platform-paths');
const { resolveAgents, listEngineAgents } = require('../../src/agent-install');

console.log('\nplatform-contract.test.js');

const stack = {
  frontend: { framework: 'react', version: '18.3.1' },
  backend: { language: 'typescript', framework: 'express', language_version: '5.4' },
  database: { primary: 'postgresql' },
};
const profile = { profile_id: 'default', client_name: 'TestProj' };
const components = mapComponents(stack);

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
function quiet(fn) {
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
}

const INSTALLERS = {
  claude: installClaude, kiro: installKiro, cursor: installCursor, vscode: installVSCode, codex: installCodex,
  opencode: installOpencode, gemini: installGemini, antigravity: installAntigravity, 'copilot-cli': installCopilotCli,
};

function project(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), `zerovity-contract-${prefix}-`)); }
function rm(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* best-effort */ } }

function installPlatform(dir, key) {
  quiet(() => {
    installzerovityCore(dir);
    INSTALLERS[key]({ targetDir: dir, profile, stack, components, checkExtensions: false });
    // bin/install.js records this after the per-platform installers run.
    fs.writeFileSync(path.join(dir, '.zerovity', 'stack.json'), JSON.stringify({
      ...stack, profile: 'default',
      installed_components: { rules: [...components.rules], skills: [...components.skills], agents: [...components.agents], hooks: [...components.hooks] },
    }));
  });
}

/** Hash of every file outside .zerovity/ (runtime state there is timestamped by design). */
function treeHash(dir) {
  const h = crypto.createHash('sha1');
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === '.zerovity' || e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { h.update(path.relative(dir, p)); h.update(fs.readFileSync(p)); }
    }
  };
  walk(dir);
  return h.digest('hex');
}

// ── 1. The engine agents exist, and the three name collisions are resolved ─────
{
  const engine = listEngineAgents().map(a => a.id);
  assert.ok(engine.length >= 30, `engine agents found (${engine.length})`);
  const ids = resolveAgents(components).map(a => a.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'every agent id is unique');
  for (const id of ['zerovity-planner', 'zerovity-executor', 'zerovity-verifier', 'zerovity-plan-checker', 'zerovity-codebase-mapper']) {
    assert.ok(ids.includes(id), `${id} is installed`);
  }
  assert.ok(ids.includes('zerovity-ent-planner') && ids.includes('zerovity-ent-code-reviewer'),
    'the template specialists that collide with engine agents are installed as zerovity-ent-<name>');
  console.log(`  ✓ ${ids.length} agents resolve to unique ids (engine agents keep the names workflows spawn)`);
}

// ── 2. Every platform: install + the contract ──────────────────────────────────
for (const key of Object.keys(INSTALLERS)) {
  const dir = project(key);
  try {
    installPlatform(dir, key);
    const v = verifyInstall({ targetDir: dir, platforms: [key], components });
    assert.deepStrictEqual(v.errors, [], `${key}: contract errors:\n  ${v.errors.slice(0, 8).join('\n  ')}`);

    const p = getPlatform(key);
    // Spot-check the format of one engine agent against what the tool expects.
    const agentFile = path.join(dir, ...p.agentsDir.split('/'), `zerovity-executor${p.agentExt}`);
    assert.ok(fs.existsSync(agentFile), `${key}: ${p.agentsDir}/zerovity-executor${p.agentExt}`);
    const text = fs.readFileSync(agentFile, 'utf8');
    if (p.agentFormat === 'toml') {
      assert.ok(/^name = "zerovity-executor"$/m.test(text) && /^developer_instructions = ".+"$/ms.test(text), 'codex agent is TOML with developer_instructions');
    } else if (key !== 'opencode') {
      assert.ok(/^---\nname: zerovity-executor\n/.test(text), `${key}: frontmatter name equals the agent id`);
    } else {
      assert.ok(/^---\ndescription: /.test(text) && /\nmode: subagent\n/.test(text), 'opencode agent has description + mode');
    }
    // Instruction files the tool reads.
    for (const f of p.instructionFiles) assert.ok(fs.existsSync(path.join(dir, ...f.split('/'))), `${key}: instruction file ${f}`);
    console.log(`  ✓ ${key}: skills, ${resolveAgents(components).length} agents, instructions and hooks satisfy the contract`);
  } finally { rm(dir); }
}

// ── 3. Hook surfaces ───────────────────────────────────────────────────────────
{
  const dir = project('hooks');
  try {
    installPlatform(dir, 'cursor');
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'hooks.json'), 'utf8'));
    assert.strictEqual(cfg.version, 1);
    for (const ev of ['sessionStart', 'preToolUse', 'postToolUse', 'stop']) {
      assert.ok(cfg.hooks[ev] && cfg.hooks[ev][0].command.includes('cursor-hook.js'), `cursor hooks.json wires ${ev}`);
    }
    assert.ok(!fs.existsSync(path.join(dir, '.cursor', 'hooks')), 'hook scripts are not copied to the unused .cursor/hooks/');
    // Re-install keeps the user's own hook and does not duplicate ours.
    cfg.hooks.stop.push({ command: 'echo mine' });
    fs.writeFileSync(path.join(dir, '.cursor', 'hooks.json'), JSON.stringify(cfg));
    installPlatform(dir, 'cursor');
    const again = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'hooks.json'), 'utf8'));
    assert.strictEqual(again.hooks.stop.filter(e => /cursor-hook/.test(e.command)).length, 1, 'no duplicate Zerovity hook');
    assert.ok(again.hooks.stop.some(e => e.command === 'echo mine'), 'user hook preserved');
    console.log('  ✓ cursor: hooks.json registers the adapter for every event; user hooks preserved, no duplicates');
  } finally { rm(dir); }
}
{
  const dir = project('opencode');
  try {
    installPlatform(dir, 'opencode');
    assert.ok(fs.existsSync(path.join(dir, '.opencode', 'plugins', 'zerovity.js')), 'plugin installed');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.opencode', 'plugins', 'package.json'), 'utf8')), { type: 'commonjs' });
    assert.ok(!fs.existsSync(path.join(dir, 'opencode.json')) && !fs.existsSync(path.join(dir, '.opencode', 'opencode.json')),
      'no opencode.json: OpenCode rejects keys outside its schema and nothing here needs one');
    assert.ok(fs.existsSync(path.join(dir, '.opencode', 'commands', 'zerovity-new-project.md')), 'commands are flat zerovity-<name>.md');
    console.log('  ✓ opencode: hook-bridge plugin + flat commands; no schema-violating opencode.json');
  } finally { rm(dir); }
}
{
  const dir = project('codex');
  try {
    installPlatform(dir, 'codex');
    assert.ok(!fs.existsSync(path.join(dir, '.codex', 'config.toml')), 'codex config.toml is the user\'s file and is not written');
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'zerovity-new-project', 'SKILL.md')), 'commands are surfaced as skills (Codex has no project command files)');
    console.log('  ✓ codex: root AGENTS.md, TOML agents, commands as skills, no config.toml');
  } finally { rm(dir); }
}

// ── 4. User-authored instruction files survive; re-install is a no-op ──────────
for (const [key, file] of [['claude', 'CLAUDE.md'], ['codex', 'AGENTS.md'], ['gemini', 'GEMINI.md'], ['vscode', '.github/copilot-instructions.md']]) {
  const dir = project(`user-${key}`);
  try {
    const mine = '# My own project rules\n\nNever touch the billing module.\n';
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), mine);
    installPlatform(dir, key);
    const after = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.ok(after.startsWith(mine), `${key}: ${file} user content preserved at the top`);
    assert.ok(after.includes('<!-- zerovity:begin') && after.includes('<!-- zerovity:end -->'), `${key}: Zerovity content is a managed block`);

    const first = treeHash(dir);
    installPlatform(dir, key);
    assert.strictEqual(treeHash(dir), first, `${key}: installing twice changes nothing`);
    assert.strictEqual((fs.readFileSync(path.join(dir, file), 'utf8').match(/zerovity:begin/g) || []).length, 1, `${key}: one managed block`);
  } finally { rm(dir); }
}
console.log('  ✓ user-authored CLAUDE.md / AGENTS.md / GEMINI.md / copilot-instructions.md survive; re-install is idempotent');

// ── 5. Layouts from older versions are cleaned, user files are not ─────────────
{
  const dir = project('legacy');
  try {
    const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
    w('.agents/skills/coding-standards.md', '# old flat skill');
    w('.agents/agents/zerovity-planner.md', 'old');
    w('.codex/commands/zerovity/help.md', 'old');
    w('.codex/config.toml', '# Zerovity Codex Configuration\n[profile]\nid = "x"\n');
    w('.codex/AGENTS.md', '# AGENTS.md\n> Generated by Zerovity Agentic Engineering Platform');
    w('.opencode/opencode.json', JSON.stringify({ version: '1.0', generated_by: 'zerovity-platform', instructions: [] }));
    w('.opencode/instructions/coding-standards.md', '# old');
    w('.agent/config.json', JSON.stringify({ generated_by: 'zerovity-platform' }));
    w('.agent/skills/coding-standards.md', '# old');
    w('.gemini/config.json', JSON.stringify({ generated_by: 'zerovity-platform' }));
    w('.github/copilot/instructions.md', '# Copilot CLI\n> Generated by Zerovity');
    w('.cursor/hooks/secret-scanner.js', '// copied, never wired');
    w('.cursor/mcp.json', JSON.stringify({ generated_by: 'zerovity-platform', version: '1.0', mcpServers: { mine: { url: 'http://x' } } }));
    // Things that are the user's must survive:
    w('.opencode/commands/my-own-command.md', 'mine');
    w('.cursor/hooks/my-own-hook.js', 'mine');
    w('.agents/skills/my-own-skill/SKILL.md', '---\nname: my-own-skill\ndescription: mine\n---\n');
    // Codex alone first: .agents/agents/ is not part of its current layout (Antigravity uses that path now).
    installPlatform(dir, 'codex');
    assert.ok(!fs.existsSync(path.join(dir, '.agents', 'agents', 'zerovity-planner.md')), 'legacy .agents/agents/zerovity-*.md removed by the Codex installer');
    for (const key of ['opencode', 'antigravity', 'gemini', 'copilot-cli', 'cursor']) installPlatform(dir, key);

    for (const gone of ['.agents/skills/coding-standards.md', '.codex/commands', '.codex/config.toml', '.codex/AGENTS.md',
      '.opencode/opencode.json', '.opencode/instructions', '.agent', '.gemini/config.json', '.github/copilot', '.cursor/hooks/secret-scanner.js']) {
      assert.ok(!fs.existsSync(path.join(dir, ...gone.split('/'))), `legacy ${gone} removed`);
    }
    for (const kept of ['.opencode/commands/my-own-command.md', '.cursor/hooks/my-own-hook.js', '.agents/skills/my-own-skill/SKILL.md']) {
      assert.ok(fs.existsSync(path.join(dir, ...kept.split('/'))), `user file ${kept} kept`);
    }
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'mcp.json'), 'utf8')), { mcpServers: { mine: { url: 'http://x' } } },
      'legacy keys stripped from mcp.json, user servers kept');
    console.log('  ✓ layouts written by older versions are cleaned; user-authored files are left alone');
  } finally { rm(dir); }
}

console.log('  All platform-contract tests passed.\n');
