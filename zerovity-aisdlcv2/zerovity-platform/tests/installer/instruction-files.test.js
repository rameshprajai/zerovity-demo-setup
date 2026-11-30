'use strict';

/**
 * Instruction files per tool:
 *   - each platform gets exactly the root instruction files its descriptor names
 *     (Claude Code: CLAUDE.md; Copilot: copilot-instructions.md + AGENTS.md; Gemini family:
 *     GEMINI.md + AGENTS.md; everyone else: AGENTS.md) and none that belong to another tool
 *   - every agent and skill file those instructions point at exists in the install
 *   - agents are named by their installed id, and delegation rules only name installed agents
 *   - no command is advertised that does not exist
 */

require('../helpers/isolate-home');

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { mapComponents } = require('../../src/map-components');
const { installzerovityCore } = require('../../src/install-zerovity-core');
const { getPlatform, platformKeys, commandInvocation, rewritePlatformPaths } = require('../../src/platform-paths');
const { resolveAgents } = require('../../src/agent-install');
const { generateClaudeMd } = require('../../src/generate-claude-md');

const INSTALLERS = {
  claude: require('../../src/install-claude').installClaude,
  cursor: require('../../src/install-cursor').installCursor,
  vscode: require('../../src/install-vscode').installVSCode,
  'copilot-cli': require('../../src/install-copilot-cli').installCopilotCli,
  codex: require('../../src/install-codex').installCodex,
  opencode: require('../../src/install-opencode').installOpencode,
  gemini: require('../../src/install-gemini').installGemini,
  antigravity: require('../../src/install-antigravity').installAntigravity,
  kiro: require('../../src/install-kiro').installKiro,
};

console.log('\ninstruction-files.test.js');

// python backend: no database-reviewer is selected, so a rule naming it must not appear.
const stack = { frontend: { framework: 'react', version: '18.3.1', ui_library: ['mui'] }, backend: { language: 'python', framework: 'fastapi', language_version: '3.12' } };
const profile = { profile_id: 'default', client_name: 'TestProj' };
const components = mapComponents(stack);
const ALL_INSTRUCTION_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.github/copilot-instructions.md'];

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
function quiet(fn) {
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
}
function install(key) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `zerovity-instr-${key}-`));
  quiet(() => { installzerovityCore(dir); INSTALLERS[key]({ targetDir: dir, profile, stack, components, checkExtensions: false }); });
  return dir;
}
const rm = d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* best-effort */ } };
const has = (dir, f) => fs.existsSync(path.join(dir, ...f.split('/')));
const read = (dir, f) => fs.readFileSync(path.join(dir, ...f.split('/')), 'utf8');

// ── 1. Each tool gets its own instruction files, and only those ──────────────
{
  for (const key of platformKeys()) {
    const dir = install(key);
    const expected = getPlatform(key).instructionFiles;
    for (const f of ALL_INSTRUCTION_FILES) {
      assert.strictEqual(has(dir, f), expected.includes(f), `${key}: ${f} should ${expected.includes(f) ? '' : 'not '}be written`);
    }
    rm(dir);
  }
  assert.deepStrictEqual(getPlatform('claude').instructionFiles, ['CLAUDE.md']);
  assert.ok(getPlatform('vscode').instructionFiles.includes('.github/copilot-instructions.md'));
  assert.ok(getPlatform('copilot-cli').instructionFiles.includes('.github/copilot-instructions.md'));
  console.log('  ✓ every platform writes exactly the instruction files its tool reads');
}

// ── 2. copilot-instructions.md points at files that exist ────────────────────
{
  for (const key of ['vscode', 'copilot-cli']) {
    const dir = install(key);
    const text = read(dir, '.github/copilot-instructions.md');
    const links = [...text.matchAll(/\]\((\.github\/[^)]+)\)/g)].map(m => m[1]);
    const attached = [...text.matchAll(/#file:(\.github\/[^\s`]+)/g)].map(m => m[1]);
    assert.ok(links.length >= 5, `${key}: expected skill and agent links`);
    for (const f of [...links, ...attached]) assert.ok(has(dir, f), `${key}: copilot-instructions.md points at missing ${f}`);
    assert.ok(links.some(f => f.endsWith('.agent.md')), `${key}: agents are linked as .agent.md files`);
    assert.ok(links.some(f => f.endsWith('/SKILL.md')), `${key}: skills are linked as <name>/SKILL.md`);
    rm(dir);
  }
  console.log('  ✓ copilot-instructions.md links resolve (agents as .agent.md, skills as <name>/SKILL.md)');
}

// ── 3. AGENTS.md names agents by installed id; rules only name installed agents ──
{
  const dir = install('codex');
  const text = read(dir, 'AGENTS.md');
  const installed = new Set(resolveAgents(components).map(a => a.id));
  const listed = [...text.matchAll(/^### (\S+)$/gm)].map(m => m[1]);
  assert.ok(listed.length >= 5, 'specialists are listed');
  for (const id of listed) assert.ok(installed.has(id), `AGENTS.md lists ${id}, which is not installed`);

  const rules = text.slice(text.indexOf('## Delegation rules'), text.indexOf('## Active skills'));
  const named = [...rules.matchAll(/\*\*([\w-]+)\*\*/g)].map(m => m[1]);
  assert.ok(named.length >= 3, 'delegation rules are present');
  for (const id of named) assert.ok(installed.has(id), `delegation rule names ${id}, which is not installed`);
  assert.ok(!/database-reviewer/.test(rules), 'no rule for an agent this stack did not install');

  // The agent files themselves exist where the tool looks for them.
  const p = getPlatform('codex');
  for (const id of listed) assert.ok(has(dir, `${p.agentsDir}/${id}${p.agentExt}`), `agent file for ${id}`);
  rm(dir);
  console.log('  ✓ AGENTS.md lists installed agent ids; delegation rules name only installed agents');
}

// ── 4. How to run a command is stated per tool, from the descriptors ─────────
{
  assert.strictEqual(commandInvocation('claude', 'plan-phase'), '`/zerovity:plan-phase`');
  assert.strictEqual(commandInvocation('vscode', 'plan-phase'), '`/zerovity-plan-phase`');
  assert.strictEqual(commandInvocation('opencode', 'plan-phase'), '`/zerovity-plan-phase`');
  assert.strictEqual(commandInvocation('codex', 'plan-phase'), 'the skill `zerovity-plan-phase`');
  assert.strictEqual(commandInvocation('cursor', 'plan-phase'), 'the command file `.cursor/commands/zerovity/plan-phase.md`');

  const dir = install('cursor');
  const text = read(dir, 'AGENTS.md');
  for (const key of platformKeys()) assert.ok(text.includes(getPlatform(key).label), `AGENTS.md says how to run a command in ${key}`);
  assert.ok(has(dir, '.cursor/commands/zerovity/plan-phase.md'), 'the Cursor command file named in AGENTS.md exists');
  rm(dir);
  console.log('  ✓ AGENTS.md states how to run a command in each tool');
}

// ── 5. Skill-tool calls name the command the way each platform surfaces it ───
{
  const call = 'Skill(skill="zerovity:execute-phase", args="3 --auto")';
  assert.strictEqual(rewritePlatformPaths(call, 'claude'), call, 'Claude Code keeps the /zerovity:* name');
  for (const key of platformKeys().filter(k => k !== 'claude')) {
    assert.strictEqual(rewritePlatformPaths(call, key), 'Skill(skill="zerovity-execute-phase", args="3 --auto")', key);
  }
  assert.strictEqual(rewritePlatformPaths('Run /zerovity:execute-phase next', 'codex'), 'Run /zerovity:execute-phase next', 'prose mentions are untouched');

  const engine = path.join(__dirname, '..', '..', 'get-things-done');
  const walk = (d, acc = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, acc) : acc.push(p); } return acc; };
  const dashed = [];
  for (const f of walk(engine).filter(f => f.endsWith('.md'))) {
    if (/\bskill\s*=\s*["']zerovity-(?!loop\b)[a-z0-9-]+["']/.test(fs.readFileSync(f, 'utf8'))) dashed.push(path.relative(engine, f));
  }
  assert.deepStrictEqual(dashed, [], 'engine prompts spell Skill-tool command names as zerovity:<command>');
  console.log('  ✓ Skill-tool command names: zerovity:<cmd> on Claude Code, zerovity-<cmd> elsewhere');
}

// ── 6. Generated files advertise only commands that exist; no installer-repo rules leak ──
{
  const root = path.join(__dirname, '..', '..');
  const exists = name => fs.existsSync(path.join(root, 'templates', 'commands', 'zerovity', `${name}.md`))
    || fs.existsSync(path.join(root, 'get-things-done', 'commands', 'gtd', `${name}.md`));
  const dir = install('vscode');
  for (const f of ['AGENTS.md', '.github/copilot-instructions.md']) {
    // A command mention starts a token; `.github/agents/zerovity-x.agent.md` is a path, not a command.
    const names = new Set([...read(dir, f).matchAll(/(?<![A-Za-z0-9_.])\/zerovity[:-]([a-z][a-z0-9-]*)/g)].map(m => m[1]));
    for (const n of names) assert.ok(exists(n), `${f} advertises /zerovity ${n}, which is not a command`);
  }
  rm(dir);

  const claudeMd = generateClaudeMd(profile, stack, components);
  for (const n of new Set([...claudeMd.matchAll(/\/zerovity:([a-z][a-z0-9-]*)/g)].map(m => m[1]))) assert.ok(exists(n), `CLAUDE.md advertises /zerovity:${n}`);
  assert.ok(!/\[Zerovity\]`? prefix|path\.join\(\)|external npm dependencies/.test(claudeMd), "the installer's own coding rules are not imposed on client projects");
  assert.ok(/\*\*UI library:\*\* mui/.test(claudeMd), 'the frontend UI library is reported');
  console.log('  ✓ generated instruction files advertise only real commands and project-neutral standards');
}

console.log('  All instruction-file tests passed.\n');
