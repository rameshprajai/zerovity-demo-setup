'use strict';

/**
 * platform-paths: Claude-style paths in shared content are mapped onto each
 * platform's own layout, and Claude output is left byte-for-byte unchanged.
 */

const assert = require('assert');
const {
  rewritePlatformPaths, getPlatform, platformKeys, skillRef, PROJECT_ENGINE_DIR,
} = require('../../src/platform-paths');

console.log('\nplatform-paths.test.js');

// ── 1. Claude and unknown platforms are untouched ────────────────────────────
{
  const text = 'See @~/.claude/get-things-done/workflows/x.md and .claude/skills/a/SKILL.md';
  assert.strictEqual(rewritePlatformPaths(text, 'claude'), text);
  assert.strictEqual(rewritePlatformPaths(text, 'not-a-platform'), text);
  assert.strictEqual(rewritePlatformPaths(text, undefined), text);
  console.log('  ✓ claude / unknown platform keys return the text unchanged');
}

// ── 2. Engine references resolve to the project-local engine ─────────────────
{
  const cases = [
    ['@~/.claude/get-things-done/workflows/x.md', `@${PROJECT_ENGINE_DIR}/workflows/x.md`],
    ['node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" init', `node "${PROJECT_ENGINE_DIR}/bin/zerovity-tools.cjs" init`],
    ['See ~/.claude/get-things-done/references/tdd.md', `See ${PROJECT_ENGINE_DIR}/references/tdd.md`],
    ['invoke `@./.claude/get-things-done/workflows/node-repair.md`', `invoke \`@${PROJECT_ENGINE_DIR}/workflows/node-repair.md\``],
  ];
  for (const key of ['kiro', 'codex', 'opencode', 'gemini', 'antigravity', 'copilot-cli']) {
    for (const [input, expected] of cases) {
      assert.strictEqual(rewritePlatformPaths(input, key), expected, `${key}: ${input}`);
    }
  }
  console.log('  ✓ engine references map to .zerovity/engine on every non-Claude platform');
}

// ── 3. Skill / agent / command directories follow the platform layout ────────
{
  assert.strictEqual(rewritePlatformPaths('.claude/skills/tdd-workflow/SKILL.md', 'kiro'), '.kiro/skills/tdd-workflow/SKILL.md');
  // Skills are <name>/SKILL.md directories on every platform (flat <name>.md files are never discovered).
  assert.strictEqual(rewritePlatformPaths('.claude/skills/tdd-workflow/SKILL.md', 'codex'), '.agents/skills/tdd-workflow/SKILL.md');
  assert.strictEqual(rewritePlatformPaths('.claude/skills/tdd-workflow/SKILL.md', 'opencode'), '.opencode/skills/tdd-workflow/SKILL.md');
  assert.strictEqual(rewritePlatformPaths('.claude/agents/zerovity-planner.md', 'opencode'), '.opencode/agents/zerovity-planner.md');
  assert.strictEqual(rewritePlatformPaths('.claude/skills/x/SKILL.md', 'antigravity'), '.agents/skills/x/SKILL.md');
  // A reference to one command file maps to however the platform surfaces commands.
  assert.strictEqual(rewritePlatformPaths('.claude/commands/zerovity/help.md', 'antigravity'), '.agents/skills/zerovity-help/SKILL.md');
  assert.strictEqual(rewritePlatformPaths('@~/.claude/commands/zerovity/help.md', 'codex'), '@.agents/skills/zerovity-help/SKILL.md');
  assert.strictEqual(rewritePlatformPaths('.claude/commands/zerovity/help.md', 'opencode'), '.opencode/commands/zerovity-help.md');
  assert.strictEqual(rewritePlatformPaths('.claude/commands/zerovity/help.md', 'vscode'), '.github/prompts/zerovity-help.prompt.md');
  assert.strictEqual(rewritePlatformPaths('.claude/commands/zerovity/help.md', 'cursor'), '.cursor/commands/zerovity/help.md');
  assert.strictEqual(rewritePlatformPaths('`~/.claude/skills`', 'gemini'), '`.gemini/skills`');
  assert.strictEqual(skillRef('kiro', 'a'), '.kiro/skills/a/SKILL.md');
  assert.strictEqual(skillRef('codex', 'a'), '.agents/skills/a/SKILL.md');
  console.log('  ✓ skills / agents / commands use each platform\'s directories and layout');
}

// ── 4. Only paths are rewritten; names and prose stay ────────────────────────
{
  const text = 'Claude Code reads CLAUDE.md. Run in Claude Code, not foo.claude/bar.';
  assert.strictEqual(rewritePlatformPaths(text, 'kiro'), text);
  console.log('  ✓ product names, CLAUDE.md and look-alike tokens are untouched');
}

// ── 5. Idempotent for every platform ─────────────────────────────────────────
{
  const sample = [
    '@~/.claude/get-things-done/workflows/a.md', '$HOME/.claude/skills', '~/.claude/commands/zerovity/x.md',
    '.claude/rules/common', '`.claude/settings.json`', '.claude/skills/x/SKILL.md',
  ].join('\n');
  for (const key of platformKeys()) {
    const once = rewritePlatformPaths(sample, key);
    assert.strictEqual(rewritePlatformPaths(once, key), once, `${key} not idempotent`);
    if (key !== 'claude') assert.ok(!/\.claude/.test(once), `${key} left a .claude path: ${once}`);
  }
  console.log('  ✓ idempotent, and no Claude path survives on any non-Claude platform');
}

// ── 6. Descriptor sanity ─────────────────────────────────────────────────────
{
  for (const key of platformKeys()) {
    const p = getPlatform(key);
    for (const field of ['label', 'configDir', 'skillsDir', 'skillLayout', 'agentsDir', 'commandsDir']) {
      assert.ok(p[field], `${key}.${field} missing`);
    }
    // No tool discovers a flat <skill>.md, so every platform must use the directory layout.
    assert.strictEqual(p.skillLayout, 'dir', `${key}.skillLayout must be 'dir'`);
    for (const field of ['agentExt', 'agentFormat', 'commandsAs', 'instructionFiles']) {
      assert.ok(p[field], `${key}.${field} missing`);
    }
    assert.ok(['commands', 'prompts', 'skills'].includes(p.commandsAs), `${key}.commandsAs`);
    assert.ok(['markdown', 'toml'].includes(p.agentFormat), `${key}.agentFormat`);
  }
  assert.strictEqual(getPlatform('_comment'), null);
  console.log('  ✓ every descriptor is complete');
}

console.log('  All platform-paths tests passed.\n');
