'use strict';

/**
 * uninstall.js
 *
 * Removes ONLY what Zerovity wrote. Everything is identified by name (a known Zerovity skill,
 * a `zerovity-*` file) or by a Zerovity marker (managed block, generated header, hook command),
 * never by "this directory looks like ours": a user's own Cursor rules, Kiro hooks, AGENTS.md
 * or CLAUDE.md content survives.
 *
 * `.zerovity/` holds authored project knowledge (invariant catalog, knowledge graph, inputs,
 * model routing, loop process docs). The runtime parts are removed; those are kept unless
 * `purge` is set.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { unregisterProject } = require('./engine-registry');
const { removeGraphGitHook, removeSecretsGitHook } = require('./git-hook');
const { removeManagedBlock } = require('./managed-block');
const { getPlatform } = require('./platform-paths');
const { scriptOfManagedCommand } = require('./hook-command');
const { knownSkillNames, cleanupLegacyLayout } = require('./legacy-cleanup');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');

/** Authored content under .zerovity/ that survives an uninstall unless `purge` is set. */
const KEEP_IN_ZEROVITY = new Set(['invariants', 'knowledge', 'inputs', 'models.json', 'stack.json']);
const KEEP_LOOP_FILES = new Set(['PROCESS.md', 'SELF_IMPROVE.md']);

const rmrf = p => { try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch (_) { return false; } };
const exists = p => { try { fs.accessSync(p); return true; } catch (_) { return false; } };
const read = p => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return null; } };
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return undefined; } };

function removeIfEmpty(dir) {
  try { if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir); } catch (_) { /* absent or not empty */ }
}

/** Delete a file only when its content matches a Zerovity signature. */
function removeIfSig(file, sig) {
  const t = read(file);
  return t !== null && sig.test(t) && rmrf(file);
}

/** Remove entries of `dir` whose name satisfies `pred`; returns how many. */
function removeMatching(dir, pred) {
  let n = 0;
  try {
    for (const name of fs.readdirSync(dir)) if (pred(name) && rmrf(path.join(dir, name))) n++;
  } catch (_) { /* absent */ }
  removeIfEmpty(dir);
  return n;
}

function ruleFileNames() {
  const out = new Set();
  try {
    for (const rule of fs.readdirSync(path.join(TEMPLATES_DIR, 'rules'), { withFileTypes: true }).filter(e => e.isDirectory())) {
      for (const f of fs.readdirSync(path.join(TEMPLATES_DIR, 'rules', rule.name))) out.add(`${rule.name}-${f}`);
    }
  } catch (_) { /* no rules dir */ }
  return out;
}

/**
 * Clean Zerovity keys from a JSON settings file (VS Code settings.json, Claude settings.json).
 * Hook registrations are handled by cleanClaudeSettings.
 */
function cleanSettings(settingsPath) {
  const settings = readJson(settingsPath);
  if (settings === undefined) {
    if (exists(settingsPath)) {
      process.stderr.write(`[Zerovity] Could not clean ${settingsPath}: malformed JSON — remove Zerovity keys manually.\n`);
    }
    return;
  }
  for (const key of Object.keys(settings)) {
    if (key === 'zerovity' || key.startsWith('zerovity.')) delete settings[key];
  }
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
}

/** Claude settings: drop Zerovity-managed hook entries, permission rules and the marker. */
function cleanClaudeSettings(settingsPath) {
  const settings = readJson(settingsPath);
  if (settings === undefined) {
    if (exists(settingsPath)) process.stderr.write(`[Zerovity] Could not clean ${settingsPath}: malformed JSON — remove Zerovity hooks manually.\n`);
    return false;
  }
  if (settings.hooks && typeof settings.hooks === 'object') {
    for (const event of Object.keys(settings.hooks)) {
      if (!Array.isArray(settings.hooks[event])) continue;
      settings.hooks[event] = settings.hooks[event].filter(entry => {
        const cmds = ((entry && entry.hooks) || []).map(h => h.command);
        return cmds.length === 0 || !cmds.every(c => scriptOfManagedCommand(c));
      });
      if (settings.hooks[event].length === 0) delete settings.hooks[event];
    }
    if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
  }
  const ours = new Set([
    'Bash(node .zerovity/hooks/:*)', 'Bash(node scripts/build-knowledge-graph.js:*)',
    'Bash(node:.zerovity/hooks/*.js)', 'Read(.zerovity/**)', 'Write(.zerovity/**)',
  ]);
  if (settings.permissions && Array.isArray(settings.permissions.allow)) {
    settings.permissions.allow = settings.permissions.allow.filter(r => !ours.has(r));
    if (settings.permissions.allow.length === 0) delete settings.permissions.allow;
    if (Object.keys(settings.permissions).length === 0) delete settings.permissions;
  }
  delete settings.zerovity;
  if (settings.env && settings.env.CLAUDE_PLUGIN_ROOT && /understand-anything-plugin/.test(settings.env.CLAUDE_PLUGIN_ROOT)) {
    delete settings.env.CLAUDE_PLUGIN_ROOT;
    if (Object.keys(settings.env).length === 0) delete settings.env;
  }
  if (Object.keys(settings).length === 0) rmrf(settingsPath);
  else fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
  return true;
}

/** Cursor hooks.json: remove our entries, keep the user's. */
function cleanCursorHooks(file) {
  const cfg = readJson(file);
  if (!cfg || !cfg.hooks) return false;
  for (const event of Object.keys(cfg.hooks)) {
    if (!Array.isArray(cfg.hooks[event])) continue;
    cfg.hooks[event] = cfg.hooks[event].filter(e => !(e && (e['x-zerovity'] === true || /cursor-hook\.js/.test(String(e.command || '')))));
    if (cfg.hooks[event].length === 0) delete cfg.hooks[event];
  }
  if (Object.keys(cfg.hooks).length === 0) rmrf(file);
  else fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return true;
}

/** Remove the skills/agents/commands Zerovity installed for a descriptor-driven platform. */
function removeCommonArtifacts(targetDir, key, removed) {
  const p = getPlatform(key);
  if (!p) return;
  const t = rel => path.join(targetDir, ...rel.split('/'));
  const skills = knownSkillNames();

  // Skills: known template skills + zerovity-<cmd> command skills (directories).
  const n = removeMatching(t(p.skillsDir), name => skills.has(name) || /^zerovity-/.test(name));
  if (n) removed.push(`${p.skillsDir}/ (${n} Zerovity skills)`);

  // Agents: zerovity-* (any extension), plus Kiro's prompts/ subdirectory.
  if (key === 'kiro') removeMatching(t(`${p.agentsDir}/prompts`), name => /^zerovity-/.test(name));
  const a = removeMatching(t(p.agentsDir), name => /^zerovity-/.test(name));
  if (a) removed.push(`${p.agentsDir}/ (${a} Zerovity agents)`);

  // Commands that live outside the skills directory.
  if (p.commandsAs === 'commands') {
    if (exists(t(p.commandsDir)) && p.configDir === '.opencode') {
      const c = removeMatching(t(p.commandsDir), name => /^zerovity-.*\.md$/.test(name));
      if (c) removed.push(`${p.commandsDir}/ (${c} commands)`);
    } else if (rmrf(t(p.commandsDir))) {
      removed.push(`${p.commandsDir}/`);
    }
    removeIfEmpty(path.dirname(t(p.commandsDir)));
  } else if (p.commandsAs === 'prompts') {
    const c = removeMatching(t(p.commandsDir), name => /^zerovity-.*\.prompt\.md$/.test(name) || name === 'zerovity');
    if (c) removed.push(`${p.commandsDir}/ (${c} prompt files + support files)`);
  }

  // Instruction files: only our managed block.
  for (const f of p.instructionFiles) {
    if (removeManagedBlock(t(f))) removed.push(`${f} (Zerovity block)`);
  }
}

/**
 * Perform a clean uninstall of Zerovity from a target directory.
 * @param {object} options
 * @param {string} options.targetDir
 * @param {string[]} options.platforms
 * @param {boolean} [options.purgeEngine] Force-remove the shared home-dir engine at
 *   `~/.claude/get-things-done/` even if other projects still depend on it.
 * @param {boolean} [options.purge] Also delete authored `.zerovity/` content (invariants, knowledge, ...).
 */
function uninstall(options) {
  const { targetDir, platforms = [], purgeEngine = false, purge = false } = options;
  const removed = [];
  const t = rel => path.join(targetDir, ...rel.split('/'));

  // Take our block out of the git hooks (leaves any other content alone)
  const gitGraph = removeGraphGitHook(targetDir);
  const gitSecrets = removeSecretsGitHook(targetDir);
  if (gitGraph || gitSecrets) removed.push('.git/hooks (Zerovity blocks)');

  // Script launchers in the user's scripts/ directory (identified by their tag).
  for (const name of ['build-knowledge-graph.js', 'learn-codebase.js', 'ado-setup.js', 'jira-setup.js']) {
    if (removeIfSig(t(`scripts/${name}`), /zerovity-launcher/)) removed.push(`scripts/${name} (launcher)`);
  }

  // Platform-specific cleanup
  if (platforms.includes('claude')) {
    if (rmrf(t('.claude/commands/zerovity'))) removed.push('.claude/commands/zerovity/');
    removeCommonArtifacts(targetDir, 'claude', removed);
    if (cleanClaudeSettings(t('.claude/settings.json'))) removed.push('.claude/settings.json (Zerovity hooks, permissions, marker)');
    cleanupLegacyLayout(targetDir, 'claude');

    // Shared home-dir engine — deregister this project and only delete
    // when nobody else is using it (or the user asked to purge explicitly).
    const gtdHome = path.join(os.homedir(), '.claude', 'get-things-done');
    const { remaining } = unregisterProject(targetDir);
    if (purgeEngine) {
      if (rmrf(gtdHome)) removed.push('~/.claude/get-things-done/ (purged)');
    } else if (remaining === 0) {
      if (rmrf(gtdHome)) removed.push('~/.claude/get-things-done/ (last user)');
    } else if (remaining === Infinity) {
      process.stdout.write(
        '\n  [Zerovity] Shared engine kept at ~/.claude/get-things-done/.\n' +
        '  [Zerovity] No install registry found; other projects may still depend on it.\n' +
        '  [Zerovity] Re-run with --purge-engine if you really want it gone.\n'
      );
    } else {
      process.stdout.write(
        `\n  [Zerovity] Shared engine kept at ~/.claude/get-things-done/ — still used by ${remaining} other project(s).\n` +
        '  [Zerovity] Re-run with --purge-engine to remove it anyway.\n'
      );
    }
  }

  if (platforms.includes('vscode')) {
    removeCommonArtifacts(targetDir, 'vscode', removed);
    cleanSettings(t('.vscode/settings.json'));
    removed.push('.vscode/settings.json (Zerovity keys)');
  }

  if (platforms.includes('copilot-cli')) {
    removeCommonArtifacts(targetDir, 'copilot-cli', removed);
  }

  if (platforms.includes('cursor')) {
    removeCommonArtifacts(targetDir, 'cursor', removed);
    const rules = ruleFileNames();
    const r = removeMatching(t('.cursor/rules'), name => rules.has(name));
    if (r) removed.push(`.cursor/rules/ (${r} Zerovity rules)`);
    if (cleanCursorHooks(t('.cursor/hooks.json'))) removed.push('.cursor/hooks.json (Zerovity entries)');
    if (rmrf(t('.cursor/zerovity'))) removed.push('.cursor/zerovity/');
    cleanupLegacyLayout(targetDir, 'cursor');
  }

  if (platforms.includes('codex')) {
    removeCommonArtifacts(targetDir, 'codex', removed);
    cleanupLegacyLayout(targetDir, 'codex');
  }

  if (platforms.includes('opencode')) {
    removeCommonArtifacts(targetDir, 'opencode', removed);
    if (rmrf(t('.opencode/plugins/zerovity.js'))) {
      removed.push('.opencode/plugins/zerovity.js');
      // The CommonJS marker is ours only when it is the sole thing left next to the plugin.
      const marker = t('.opencode/plugins/package.json');
      const cfg = readJson(marker);
      if (cfg && Object.keys(cfg).length === 1 && cfg.type === 'commonjs') rmrf(marker);
      removeIfEmpty(t('.opencode/plugins'));
    }
    cleanupLegacyLayout(targetDir, 'opencode');
    removeIfEmpty(t('.opencode'));
  }

  if (platforms.includes('gemini')) {
    removeCommonArtifacts(targetDir, 'gemini', removed);
    cleanupLegacyLayout(targetDir, 'gemini');
    removeIfEmpty(t('.gemini'));
  }

  if (platforms.includes('antigravity')) {
    removeCommonArtifacts(targetDir, 'antigravity', removed);
    cleanupLegacyLayout(targetDir, 'antigravity');
    removeIfEmpty(t('.agents'));
  }

  if (platforms.includes('kiro')) {
    removeCommonArtifacts(targetDir, 'kiro', removed);
    // Powers, hooks and steering files Zerovity wrote (generic file names are checked by content).
    const powers = removeMatching(t('.kiro/powers'), name => /^zerovity-/.test(name));
    if (powers) removed.push(`.kiro/powers/ (${powers} Zerovity powers)`);
    const hooks = removeMatching(t('.kiro/hooks'), name => /^zerovity-.*\.kiro\.hook$/.test(name));
    if (hooks) removed.push(`.kiro/hooks/ (${hooks} Zerovity hooks)`);
    const rules = removeMatching(t('.kiro/steering'), name => /^(rule-.*|zerovity-.*|skills-roster)\.md$/.test(name));
    for (const f of ['tech-stack.md', 'coding-standards.md', 'security.md']) {
      if (removeIfSig(t(`.kiro/steering/${f}`), /Zerovity|zerovity|Always enforce these security practices/)) removed.push(`.kiro/steering/${f}`);
    }
    if (rules) removed.push(`.kiro/steering/ (${rules} Zerovity steering files)`);
    removeIfEmpty(t('.kiro/steering'));
    removeIfEmpty(t('.kiro'));
  }

  // Runtime state. Authored content (catalog, knowledge, inputs, model routing) is kept unless purge.
  const zv = t('.zerovity');
  if (exists(zv)) {
    if (purge) {
      if (rmrf(zv)) removed.push('.zerovity/ (purged)');
    } else {
      for (const name of fs.readdirSync(zv)) {
        if (KEEP_IN_ZEROVITY.has(name)) continue;
        if (name === 'loop') {
          for (const f of fs.readdirSync(path.join(zv, 'loop'))) if (!KEEP_LOOP_FILES.has(f)) rmrf(path.join(zv, 'loop', f));
          removeIfEmpty(path.join(zv, 'loop'));
          continue;
        }
        rmrf(path.join(zv, name));
      }
      removed.push('.zerovity/ runtime (invariants, knowledge, inputs, models.json, stack.json kept - use --purge to delete)');
      removeIfEmpty(zv);
    }
  }

  process.stdout.write('\n  Removed:\n');
  removed.forEach(p => process.stdout.write(`  - ${p}\n`));

  return { success: true, removed };
}

module.exports = { uninstall };
