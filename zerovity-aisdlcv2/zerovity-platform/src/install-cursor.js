'use strict';

const fs = require('fs');
const path = require('path');
const { generateAllCommands } = require('./generate-commands');
const { writeAgentsMd } = require('./generate-agents-md');
const { installUnderstandAnything } = require('./install-understand-anything');
const { copyDirRecursive } = require('./fs-utils');
const { rewritePlatformPaths } = require('./platform-paths');
const { installProjectEngine } = require('./install-engine');
const { installSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');
const { buildHookCommand } = require('./hook-command');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const GTD_DIR = path.join(__dirname, '..', 'get-things-done');

/** Cursor hook events Zerovity registers -> adapter event argument. */
const CURSOR_HOOKS = {
  sessionStart: 'session-start',
  preToolUse: 'pre-tool',
  postToolUse: 'post-tool',
  stop: 'stop',
};

/**
 * Convert a plain markdown rule file to Cursor's YAML frontmatter format.
 * @param {string} content - Original rule content
 * @param {string} ruleName - Rule name for the frontmatter
 * @returns {string}
 */
function toFrontmatterFormat(content, ruleName) {
  // If already has frontmatter, return as-is
  if (content.trimStart().startsWith('---')) {
    return content;
  }
  // Use the first # heading as the description — more reliable than the first non-blank line,
  // which could be a code fence, a list item, or other non-descriptive content.
  const headingMatch = content.match(/^#+\s+(.+)$/m);
  const description = headingMatch ? headingMatch[1].replace(/[*_`]/g, '').trim() : ruleName;
  return `---
description: ${description}
globs: []
alwaysApply: false
---

${content}`;
}

/**
 * Copy rules to .cursor/rules/ with YAML frontmatter conversion.
 */
function installCursorRules(rulesDir, components) {
  fs.mkdirSync(rulesDir, { recursive: true });
  const rules = components ? Array.from(components.rules) : [];

  for (const rule of rules) {
    const ruleDir = path.join(TEMPLATES_DIR, 'rules', rule);
    if (!fs.existsSync(ruleDir)) continue;

    const files = fs.readdirSync(ruleDir).filter(f => f.endsWith('.md'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(ruleDir, file), 'utf8');
      const converted = rewritePlatformPaths(toFrontmatterFormat(content, `${rule}/${file.replace('.md', '')}`), 'cursor');
      const destPath = path.join(rulesDir, `${rule}-${file}`);
      fs.writeFileSync(destPath, converted, 'utf8');
    }
  }
}

/**
 * Remove the keys earlier Zerovity versions injected into .cursor/mcp.json. Cursor's schema is
 * `{ "mcpServers": { ... } }`; the user's servers are never touched, and the file is not
 * created when it does not exist.
 */
function cleanMcpJson(cursorDir) {
  const mcpPath = path.join(cursorDir, 'mcp.json');
  let cur;
  try { cur = JSON.parse(fs.readFileSync(mcpPath, 'utf8')); } catch (_) { return; }
  if (!cur || typeof cur !== 'object' || cur.generated_by !== 'zerovity-platform') return;
  delete cur.version; delete cur.generated_by; delete cur.zerovity;
  try {
    if (Object.keys(cur).length === 0) fs.unlinkSync(mcpPath);
    else fs.writeFileSync(mcpPath, JSON.stringify(cur, null, 2) + '\n', 'utf8');
  } catch (_) { /* best-effort */ }
}

/**
 * Write .cursor/hooks.json so the checks other platforms run through hooks also run on Cursor.
 * Cursor only runs hooks that are listed here - copying scripts into .cursor/hooks/ does nothing.
 * Existing user entries are preserved; Zerovity's own are replaced, not duplicated.
 */
function writeCursorHooksJson(cursorDir, hooksEnabled) {
  const file = path.join(cursorDir, 'hooks.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* new file */ }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) cfg = {};
  if (!cfg.version) cfg.version = 1;
  if (!cfg.hooks || typeof cfg.hooks !== 'object' || Array.isArray(cfg.hooks)) cfg.hooks = {};

  const isOurs = e => e && typeof e === 'object' && /cursor-hook\.js/.test(String(e.command || '')) || (e && e['x-zerovity'] === true);
  for (const event of Object.keys(CURSOR_HOOKS)) {
    const user = (Array.isArray(cfg.hooks[event]) ? cfg.hooks[event] : []).filter(e => !isOurs(e));
    const ours = hooksEnabled
      ? [{ type: 'command', command: buildHookCommand('cursor-hook.js', { args: [CURSOR_HOOKS[event]], rootEnv: ['CURSOR_PROJECT_DIR', 'CLAUDE_PROJECT_DIR'] }), 'x-zerovity': true }]
      : [];
    const all = user.concat(ours);
    if (all.length) cfg.hooks[event] = all; else delete cfg.hooks[event];
  }
  if (Object.keys(cfg.hooks).length === 0 && !hooksEnabled) {
    try { fs.unlinkSync(file); } catch (_) { /* absent */ }
    return false;
  }
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return true;
}

/**
 * Install Zerovity for Cursor IDE.
 */
function installCursor(options) {
  const { targetDir, profile, stack, components } = options;

  const cursorDir = path.join(targetDir, '.cursor');
  const rulesDir = path.join(cursorDir, 'rules');

  cleanupLegacyLayout(targetDir, 'cursor');
  fs.mkdirSync(cursorDir, { recursive: true });

  // Rules with Cursor frontmatter
  installCursorRules(rulesDir, components);

  // Skills: .cursor/skills/<name>/SKILL.md
  const skillCount = installSkills(targetDir, 'cursor', components && components.skills);
  process.stdout.write(`  [Zerovity] Installed ${skillCount} skills → .cursor/skills/\n`);

  // Hooks. The scripts live in .zerovity/hooks (core installer); Cursor needs hooks.json to run them.
  const hooksEnabled = !components || !components.hooks || components.hooks.size > 0;
  if (writeCursorHooksJson(cursorDir, hooksEnabled)) {
    process.stdout.write('  [Zerovity] Registered Cursor hooks → .cursor/hooks.json (secret scan, invariants, graph impact)\n');
  }
  cleanMcpJson(cursorDir);

  // Agents: the stack-selected specialists + the engine agents the workflows spawn
  const agents = installAgents(targetDir, 'cursor', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .cursor/agents/\n`);

  // ── Copy Zerovity workflow/reference/template files to .cursor/zerovity/ ───────────
  // Cursor command files reference these via @.cursor/zerovity/... paths.
  const cursorGtdDest = path.join(cursorDir, 'zerovity');
  for (const sub of ['workflows', 'references', 'templates', 'contexts']) {
    const src = path.join(GTD_DIR, sub);
    if (!fs.existsSync(src)) continue;
    const destSub = path.join(cursorGtdDest, sub);
    fs.mkdirSync(destSub, { recursive: true });
    for (const file of fs.readdirSync(src)) {
      if (!file.endsWith('.md') && !file.endsWith('.txt')) continue;
      const content = fs.readFileSync(path.join(src, file), 'utf8');
      fs.writeFileSync(path.join(destSub, file), rewritePlatformPaths(content, 'cursor'), 'utf8');
    }
  }

  // Workflows call the engine's tools (zerovity-tools.cjs); give them the project-local copy.
  installProjectEngine(targetDir, 'cursor');

  // ── Generate Cursor command files from Zerovity source ─────────────
  const gtdSrc = path.join(GTD_DIR, 'commands', 'gtd');
  const cursorCommandsDir = path.join(cursorDir, 'commands', 'zerovity');
  const cursorCommandsResult = generateAllCommands(gtdSrc, {
    cursor: cursorCommandsDir,
  }, { gtdDir: GTD_DIR, platformKey: 'cursor' });
  if (cursorCommandsResult.generated > 0) {
    process.stdout.write(`  [Zerovity] Generated ${cursorCommandsResult.generated} Zerovity commands in .cursor/commands/zerovity/\n`);
  }

  // ── Generate Cursor command files from Zerovity enterprise commands ──────────
  const zerovitySrc = path.join(TEMPLATES_DIR, 'commands', 'zerovity');
  if (fs.existsSync(zerovitySrc)) {
    const zerovityCommandsResult = generateAllCommands(zerovitySrc, {
      cursor: cursorCommandsDir,
    }, { nativeSource: true, platformKey: 'cursor' });
    if (zerovityCommandsResult.generated > 0) {
      process.stdout.write(`  [Zerovity] Generated ${zerovityCommandsResult.generated} Zerovity enterprise commands in .cursor/commands/zerovity/\n`);
    }
  }

  // Generate AGENTS.md (Cursor reads it as project instructions)
  writeAgentsMd(targetDir, profile, stack, components);

  // ── Install Understand-Anything skills and agents (opt-in) ─────────────────
  installUnderstandAnything('cursor', targetDir);

  return { success: true };
}

module.exports = { installCursor, writeCursorHooksJson, CURSOR_HOOKS };
