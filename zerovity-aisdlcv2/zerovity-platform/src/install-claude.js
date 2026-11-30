'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { writeClaudeMd } = require('./generate-claude-md');
const { generateAllCommands } = require('./generate-commands');
const { writeCommandsIndex } = require('./generate-commands-index');
const { installUnderstandAnything } = require('./install-understand-anything');
const { copyDirRecursive } = require('./fs-utils');
const { registerProject } = require('./engine-registry');
const { installAgents } = require('./agent-install');
const { installSkills } = require('./skills-install');
const { buildHookCommand, scriptOfManagedCommand } = require('./hook-command');
const { cleanupLegacyLayout } = require('./legacy-cleanup');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const GTD_DIR = path.join(__dirname, '..', 'get-things-done');

// Zerovity engine always lives at ~/.claude/get-things-done/ regardless of install scope,
// because all @~/.claude/get-things-done/ references in commands and workflows
// resolve against the user's home directory, not the project directory.
const GTD_INSTALL_DIR = path.join(os.homedir(), '.claude', 'get-things-done');

// Text file extensions that a platform path transform may be applied to
const TEXT_EXTS = new Set(['.md', '.txt', '.json', '.toml', '.yaml', '.yml']);

/**
 * Copy the Zerovity engine directory to dest. Files are copied as-is, except text
 * files when a `transform` is given (used to map Claude paths for other platforms).
 */
function copyGtdEngine(src, dest, transform) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyGtdEngine(srcPath, destPath, transform);
    } else if (typeof transform === 'function' && TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      // Per-platform path mapping for non-Claude installs.
      fs.writeFileSync(destPath, transform(fs.readFileSync(srcPath, 'utf8')), 'utf8');
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Merge Zerovity hook config into an existing .claude/settings.json.
 * Creates the file if it doesn't exist.
 * @param {string} settingsPath
 * @param {object} components
 */
function mergeClaudeSettings(settingsPath, components, hooksDir, opts = {}) {
  // opts.global:        settings live in the user's home (apply to every project)
  // opts.registerHooks: false leaves hook registrations untouched (the global leg of a
  //                     "both" install: hooks are registered once, in the project)
  const registerHooks = opts.registerHooks !== false;
  const hookOpts = { global: !!opts.global, homeHooksDir: opts.homeHooksDir || path.join(os.homedir(), '.zerovity', 'hooks') };
  let existing = {};
  try {
    existing = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch (_) {
    // File doesn't exist or is invalid â€” start fresh
  }

  // Base hook set always includes command-events variants so the agent
  // console never goes dark, even on the first install.
  const baseHooks = ['session-start', 'session-end', 'audit-trail', 'secret-scanner'];
  const alwaysOnHooks = [
    'command-events-prompt', 'command-events-tool-pre', 'command-events-tool-post',
    'command-events-stop', 'command-events-subagent-stop', 'graph-impact', 'injection-guard',
  ];
  const requested = components ? Array.from(components.hooks) : baseHooks;
  const hooks = Array.from(new Set([...requested, ...alwaysOnHooks]));

  // Guard: any hook whose script file didn't make it to .zerovity/hooks/ on
  // this install (partial templates dir, older platform version, someone
  // clearing hooks/ manually) MUST NOT be wired into settings.json â€” the
  // hook fires anyway and Claude Code shows MODULE_NOT_FOUND on every event.
  // We only ever wire what's actually on disk. hooksDir is optional so old
  // callers don't break; without it we fall back to the previous behavior.
  function scriptOnDisk(scriptFile) {
    if (!hooksDir) return true;
    return fs.existsSync(path.join(hooksDir, scriptFile));
  }

  // Map hook name â†’ Claude Code event type (settings.json uses PascalCase event keys)
  // Trigger names in hooks.json use snake_case; Claude settings.json uses PascalCase.
  const TRIGGER_MAP = {
    // SessionStart/SessionEnd are the real once-per-session events. These used to be
    // UserPromptSubmit/Stop, which fire on every prompt / every assistant turn.
    'session-start':             { event: 'SessionStart',     matcher: null,                              script: 'session-start.js' },
    'session-end':               { event: 'SessionEnd',       matcher: null,                              script: 'session-end.js' },
    'audit-trail':               { event: 'PostToolUse',      matcher: '.*',                              script: 'audit-trail.js' },
    'secret-scanner':            { event: 'PreToolUse',       matcher: 'Write|Edit|MultiEdit',            script: 'secret-scanner.js' },
    'suggest-compact':           { event: 'PostToolUse',      matcher: '.*',                              script: 'suggest-compact.js' },
    'governance-gate':           { event: 'PreToolUse',       matcher: 'Bash',                            script: 'governance-gate.js' },
    // codebase-context prints a context manifest: on UserPromptSubmit it was injected
    // into every prompt; once per session is enough (and cheaper).
    'codebase-context':          { event: 'SessionStart',     matcher: null,                              script: 'codebase-context.js' },
    'knowledge-sync':            { event: 'SessionEnd',       matcher: null,                              script: 'knowledge-sync.js' },
    'spec-validator':            { event: 'PreToolUse',       matcher: 'Bash',                            script: 'spec-validator.js' },
    'invariant-check':           { event: 'PostToolUse',      matcher: 'Write|Edit|MultiEdit|NotebookEdit', script: 'invariant-check.js' },
    // Blast-radius hint after an edit; silent unless something depends on the file.
    'graph-impact':              { event: 'PostToolUse',      matcher: 'Write|Edit|MultiEdit',            script: 'graph-impact.js' },
    // Advisory note when content just read looks like instructions to an AI; never blocks.
    'injection-guard':           { event: 'PostToolUse',      matcher: 'Read|WebFetch|WebSearch',         script: 'injection-guard.js' },
    'command-events-prompt':     { event: 'UserPromptSubmit', matcher: null,                              script: 'command-events.js' },
    'command-events-tool-pre':   { event: 'PreToolUse',       matcher: 'Task',                            script: 'command-events.js' },
    // Task: sub-agent finished (+ tokens); Skill: a skill was used.
    'command-events-tool-post':  { event: 'PostToolUse',      matcher: 'Task|Skill|Read',                    script: 'command-events.js' },
    // Token usage per model is read from the transcript when a turn / sub-agent ends.
    'command-events-stop':          { event: 'Stop',          matcher: null,                              script: 'command-events.js' },
    'command-events-subagent-stop': { event: 'SubagentStop',  matcher: null,                              script: 'command-events.js' },
  };

  // Build Claude settings hooks object: { EventType: [ hookEntry, ... ] }
  const hooksObj = {};
  const skippedMissing = [];
  for (const h of hooks) {
    const mapping = TRIGGER_MAP[h];
    if (!mapping) continue;
    const { event, matcher, script } = mapping;
    const scriptFile = script || `${h}.js`;
    if (!scriptOnDisk(scriptFile)) {
      skippedMissing.push({ hook: h, script: scriptFile });
      continue;
    }
    if (!hooksObj[event]) hooksObj[event] = [];
    const entry = {
      hooks: [{ type: 'command', command: buildHookCommand(scriptFile, hookOpts) }],
    };
    if (matcher) entry.matcher = matcher;
    hooksObj[event].push(entry);
  }
  if (skippedMissing.length > 0) {
    for (const s of skippedMissing) {
      process.stderr.write(
        `[Zerovity] Warning: hook '${s.hook}' skipped â€” .zerovity/hooks/${s.script} was not installed. ` +
        `Re-run the installer or copy the script from templates/hooks/zerovity/.\n`
      );
    }
  }

  // Claude Code reads `hooks` and `permissions` at the TOP LEVEL of
  // settings.json â€” nesting them under a "zerovity" key would mean the hooks
  // never fire. Merge them into the top level, preserving any existing
  // (non-Zerovity) entries rather than overwriting them.
  const merged = Object.assign({}, existing);

  // â”€â”€ Merge hooks (per event, de-duplicated by command) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  merged.hooks = Object.assign({}, existing.hooks || {});

  if (registerHooks) {
    // Replace, don't accumulate: drop every entry that consists purely of Zerovity-managed
    // commands (whatever spelling an older install used, on whatever event it used), then add
    // the current set. A re-install therefore never leaves old and new registrations both
    // firing. User hooks and mixed entries are left untouched.
    for (const event of Object.keys(merged.hooks)) {
      if (!Array.isArray(merged.hooks[event])) continue;
      merged.hooks[event] = merged.hooks[event].filter(entry => {
        const cmds = ((entry && entry.hooks) || []).map(h => h.command);
        return cmds.length === 0 || !cmds.every(c => scriptOfManagedCommand(c));
      });
      if (merged.hooks[event].length === 0) delete merged.hooks[event];
    }
    for (const event of Object.keys(hooksObj)) {
      merged.hooks[event] = (Array.isArray(merged.hooks[event]) ? merged.hooks[event] : []).concat(hooksObj[event]);
    }
  }
  if (Object.keys(merged.hooks).length === 0) delete merged.hooks;

  // â”€â”€ Merge permissions.allow (unique) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Claude Code rule syntax: `Bash(<prefix>:*)` is a prefix match. (The earlier
  // `Bash(node:.zerovity/hooks/*.js)` never matched anything.)
  const zerovityAllow = [
    'Bash(node .zerovity/hooks/:*)',
    'Bash(node scripts/build-knowledge-graph.js:*)',
    'Read(.zerovity/**)',
    'Write(.zerovity/**)',
  ];
  const staleAllow = new Set(['Bash(node:.zerovity/hooks/*.js)']);
  merged.permissions = Object.assign({}, existing.permissions || {});
  const allow = new Set([...(merged.permissions.allow || []).filter(r => !staleAllow.has(r)), ...zerovityAllow]);
  merged.permissions.allow = [...allow];

  // Keep a small marker under the zerovity namespace for traceability.
  merged.zerovity = Object.assign({}, existing.zerovity || {}, { managed: true, hooksInstalled: registerHooks ? Object.keys(hooksObj) : (existing.zerovity && existing.zerovity.hooksInstalled) || [] });

  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf8');
}

/**
 * Install Zerovity for Claude Code.
 * @param {object} options
 * @param {string} options.targetDir
 * @param {object} options.profile
 * @param {object} options.stack
 * @param {object} options.components - { rules: Set, skills: Set, agents: Set, hooks: Set }
 */
function installClaude(options) {
  const { targetDir, profile, stack, components } = options;

  // â”€â”€ Directory structure â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const claudeDir = path.join(targetDir, '.claude');
  const zerovityCommandsDir = path.join(claudeDir, 'commands', 'zerovity');
  const hooksDir = path.join(targetDir, '.zerovity', 'hooks');

  fs.mkdirSync(zerovityCommandsDir, { recursive: true });
  fs.mkdirSync(hooksDir, { recursive: true });

  // â”€â”€ Install Zerovity engine to ~/.claude/get-things-done/ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Zerovity commands reference @~/.claude/get-things-done/workflows|references|etc.
  // These paths always resolve against the user's home directory, so the engine
  // must live there regardless of whether this is a local or global install.
  if (fs.existsSync(GTD_DIR)) {
    copyGtdEngine(GTD_DIR, GTD_INSTALL_DIR);
    // Register this project as a user of the shared engine so uninstall
    // knows not to nuke the engine while other projects still depend on it.
    registerProject(targetDir);
    process.stdout.write(`  [Zerovity] Installed Zerovity engine â†’ ${GTD_INSTALL_DIR}\n`);
  } else {
    process.stderr.write(`[Zerovity] Warning: Zerovity engine source not found at ${GTD_DIR}\n`);
  }

  // â”€â”€ Convert Zerovity commands â†’ /zerovity:* and write to .claude/commands/zerovity/ â”€
  // Source files stay in get-things-done/commands/gtd/ (vendor source).
  const gtdSrc = path.join(GTD_DIR, 'commands', 'gtd');
  const gtdResult = generateAllCommands(gtdSrc, {
    zerovity: zerovityCommandsDir,
  });
  if (gtdResult.generated > 0) {
    process.stdout.write(`  [Zerovity] Installed ${gtdResult.generated} Zerovity commands as /zerovity:*\n`);
  }

  // â”€â”€ Copy hand-authored Zerovity commands â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const zerovitySrc = path.join(TEMPLATES_DIR, 'commands', 'zerovity');
  if (fs.existsSync(zerovitySrc)) {
    copyDirRecursive(zerovitySrc, zerovityCommandsDir);
  }

  // â”€â”€ Write COMMANDS.md index â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Kept under .zerovity/: a COMMANDS.md in the project root is the user's namespace (and was
  // overwritten on every install).
  writeCommandsIndex(zerovityCommandsDir, { projectRoot: path.join(targetDir, '.zerovity') });
  cleanupLegacyLayout(targetDir, 'claude');

  // â”€â”€ Copy hook scripts â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const hooksSrc = path.join(TEMPLATES_DIR, 'hooks', 'zerovity');
  if (fs.existsSync(hooksSrc)) {
    copyDirRecursive(hooksSrc, hooksDir);
  }

  // â”€â”€ Install skills to .claude/skills/<name>/SKILL.md (with supporting files) â”€
  const skillCount = installSkills(targetDir, 'claude', components && components.skills);
  if (skillCount > 0) {
    process.stdout.write(`  [Zerovity] Installed ${skillCount} skills â†’ .claude/skills/\n`);
  }

  // â”€â”€ Install agents to .claude/agents/ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Engine agents (zerovity-executor, zerovity-verifier, ...) are what the workflows spawn;
  // Claude Code only resolves agents registered under .claude/agents/ (or ~/.claude/agents/).
  const agents = installAgents(targetDir, 'claude', components);
  if (agents.installed > 0) {
    process.stdout.write(`  [Zerovity] Installed ${agents.installed} agent definitions â†’ .claude/agents/\n`);
  }

  // â”€â”€ Apply model routing (.zerovity/models.json) to the installed agents â”€â”€â”€â”€
  try { require('./models').render(targetDir); } catch (e) {
    process.stderr.write(`[Zerovity] Model routing skipped: ${e.message}\n`);
  }

  // â”€â”€ Merge settings.json â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const settingsPath = path.join(claudeDir, 'settings.json');
  mergeClaudeSettings(settingsPath, components, hooksDir, {
    global: path.resolve(targetDir) === path.resolve(os.homedir()),
    registerHooks: options.registerHooks,
  });

  // â”€â”€ Generate CLAUDE.md â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  writeClaudeMd(targetDir, profile, stack, components);

  // â”€â”€ Install Understand-Anything skills and agents â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  installUnderstandAnything('claude', targetDir);

  return { success: true };
}

module.exports = { installClaude, copyGtdEngine, mergeClaudeSettings };
