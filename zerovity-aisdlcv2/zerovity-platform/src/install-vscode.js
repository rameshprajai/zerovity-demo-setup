'use strict';

const fs = require('fs');
const path = require('path');
const { generateAllCommands } = require('./generate-commands');
const { writeCommandsIndex } = require('./generate-commands-index');
const { execSync } = require('child_process');
const { writeCopilotInstructions } = require('./generate-copilot-instructions');
const { writeAgentsMd } = require('./generate-agents-md');
const { installSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');
const { installUnderstandAnything } = require('./install-understand-anything');
const { rewritePlatformPaths } = require('./platform-paths');
const { installProjectEngine } = require('./install-engine');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const GTD_DIR = path.join(__dirname, '..', 'get-things-done');
const COPILOT_EXTENSION_URL = 'https://marketplace.visualstudio.com/items?itemName=GitHub.copilot';

/**
 * Copy Zerovity support files (workflows, references, templates) to
 * .github/prompts/zerovity/ so Copilot prompt files can reference them via #file:.
 * Claude-style paths in the text are mapped onto this platform's layout.
 * @param {string} promptsDir — path to .github/prompts/
 */
function installGtdPromptFiles(promptsDir) {
  const dest = path.join(promptsDir, 'zerovity');
  const subDirs = ['workflows', 'references', 'templates', 'contexts'];
  let count = 0;
  for (const sub of subDirs) {
    const src = path.join(GTD_DIR, sub);
    if (!fs.existsSync(src)) continue;
    const destSub = path.join(dest, sub);
    fs.mkdirSync(destSub, { recursive: true });
    for (const file of fs.readdirSync(src)) {
      if (!file.endsWith('.md') && !file.endsWith('.txt')) continue;
      const content = fs.readFileSync(path.join(src, file), 'utf8');
      fs.writeFileSync(path.join(destSub, file), rewritePlatformPaths(content, 'vscode'), 'utf8');
      count++;
    }
  }
  if (count > 0) {
    process.stdout.write(`  [Zerovity] Copied ${count} Zerovity workflow files → .github/prompts/zerovity/\n`);
  }
}

/**
 * Check whether GitHub Copilot extensions are installed in VS Code.
 * @returns {{ copilot: boolean, copilotChat: boolean }}
 */
function checkCopilotExtensions() {
  try {
    const out = execSync('code --list-extensions', { stdio: ['pipe', 'pipe', 'pipe'], timeout: 8000 }).toString().toLowerCase();
    return {
      copilot: out.includes('github.copilot'),
      copilotChat: out.includes('github.copilot-chat'),
    };
  } catch (_) {
    return { copilot: false, copilotChat: false };
  }
}

/**
 * Merge VS Code settings.json — read existing, add Zerovity keys, write back.
 * Never overwrites non-Zerovity keys.
 * @param {string} settingsPath
 * @param {object} stack
 * @param {object} profile - loaded profile object; profile_id used for zerovity.profile setting
 */
function mergeVSCodeSettings(settingsPath, stack, profile) {
  let existing = {};
  try {
    const text = fs.readFileSync(settingsPath, 'utf8');
    existing = JSON.parse(text);
  } catch (_) {
    // File doesn't exist — start fresh
  }

  const fe = stack.frontend || {};
  const be = stack.backend || {};

  const zerovitySettings = {
    'zerovity.profile': (profile && profile.profile_id) || stack.profile || 'default',
    'zerovity.techStack': {
      frontend: fe.framework || null,
      backend: be.language || null,
      database: (stack.database && stack.database.primary) || null,
    },
    'zerovity.enabled': true,
    'github.copilot.enable': { '*': true },
    'github.copilot.chat.enabled': true,
    // Point Copilot at the project instructions file
    'github.copilot.chat.codeGeneration.instructions': [
      { file: '.github/copilot-instructions.md' },
    ],
    // VS Code discovers .github/prompts/ automatically; list it explicitly for clarity
    'chat.promptFilesLocations': {
      '.github/prompts': true,
    },
  };

  // Merge: Zerovity defaults go in first so existing user settings always win.
  // The zerovity.* namespace is ours — our values take priority over stale existing keys.
  const merged = Object.assign({}, zerovitySettings, existing);
  merged['zerovity.profile'] = zerovitySettings['zerovity.profile'];
  merged['zerovity.techStack'] = zerovitySettings['zerovity.techStack'];
  merged['zerovity.enabled'] = true;

  const dir = path.dirname(settingsPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf8');
}

/**
 * Generate VS Code extensions.json with Copilot recommendations.
 * @param {string} vscodeDir
 */
function writeExtensionsJson(vscodeDir) {
  const extensionsPath = path.join(vscodeDir, 'extensions.json');
  let existing = { recommendations: [] };
  try {
    existing = JSON.parse(fs.readFileSync(extensionsPath, 'utf8'));
  } catch (_) {}

  const recommended = ['github.copilot', 'github.copilot-chat'];
  const current = existing.recommendations || [];
  // Merge without duplicates
  for (const ext of recommended) {
    if (!current.includes(ext)) current.push(ext);
  }
  existing.recommendations = current;

  fs.writeFileSync(extensionsPath, JSON.stringify(existing, null, 2), 'utf8');
}


/**
 * Install Zerovity for VS Code + GitHub Copilot.
 * @param {object} options
 * @param {string} options.targetDir
 * @param {object} options.profile
 * @param {object} options.stack
 * @param {object} options.components
 * @param {boolean} [options.checkExtensions=true]
 */
function installVSCode(options) {
  const { targetDir, profile, stack, components, checkExtensions = true } = options;

  const vscodeDir = path.join(targetDir, '.vscode');
  const githubDir = path.join(targetDir, '.github');
  // VS Code auto-discovers .github/prompts/ — this is the standard location
  const promptsDir = path.join(githubDir, 'prompts');

  cleanupLegacyLayout(targetDir, 'vscode');

  fs.mkdirSync(vscodeDir, { recursive: true });
  fs.mkdirSync(githubDir, { recursive: true });
  fs.mkdirSync(promptsDir, { recursive: true });

  // ── Check Copilot extensions ────────────────────────────────────────────────
  if (checkExtensions) {
    const ext = checkCopilotExtensions();
    if (!ext.copilot) {
      process.stdout.write(`\n  [Zerovity] GitHub Copilot extension not detected.\n`);
      process.stdout.write(`  Install it from: ${COPILOT_EXTENSION_URL}\n\n`);
    }
  }

  // ── Generate .github/copilot-instructions.md ───────────────────────────────
  writeCopilotInstructions(targetDir, profile, stack, components);

  // ── Merge .vscode/settings.json ────────────────────────────────────────────
  mergeVSCodeSettings(path.join(vscodeDir, 'settings.json'), stack, profile);

  // ── Generate .vscode/extensions.json ──────────────────────────────────────
  writeExtensionsJson(vscodeDir);

  // ── Generate AGENTS.md ─────────────────────────────────────────────────────
  writeAgentsMd(targetDir, profile, stack, components);

  // ── Skills: .github/skills/<name>/SKILL.md (VS Code discovers skills as directories) ──
  const skillCount = installSkills(targetDir, 'vscode', components && components.skills);
  process.stdout.write(`  [Zerovity] Installed ${skillCount} skills → .github/skills/\n`);

  // ── Agents: .github/agents/<name>.agent.md (the extension VS Code requires) ──
  const agents = installAgents(targetDir, 'vscode', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .github/agents/\n`);

  // ── Copy Zerovity workflow/reference/template files to .github/prompts/zerovity/ ──
  // Copilot prompt files reference these via #file:.github/prompts/zerovity/...
  installGtdPromptFiles(promptsDir);
  // Workflows call the engine's tools (zerovity-tools.cjs); give them the project-local copy.
  installProjectEngine(targetDir, 'vscode');

  // ── Generate Copilot .prompt.md files from Zerovity source ─────────
  // Files go to .github/prompts/ — VS Code auto-discovers this location.
  // Type /<command-name> in Copilot Chat to invoke any prompt.
  const gtdSrc = path.join(GTD_DIR, 'commands', 'gtd');
  const copilotPromptsResult = generateAllCommands(gtdSrc, {
    copilot: promptsDir,
  }, { platformKey: 'vscode' });
  if (copilotPromptsResult.generated > 0) {
    process.stdout.write(`  [Zerovity] Generated ${copilotPromptsResult.generated} Zerovity prompt files in .github/prompts/\n`);
  }

  // ── Generate Copilot .prompt.md files from Zerovity enterprise commands ─────
  const zerovitySrc = path.join(TEMPLATES_DIR, 'commands', 'zerovity');
  if (fs.existsSync(zerovitySrc)) {
    const zerovityPromptsResult = generateAllCommands(zerovitySrc, {
      copilot: promptsDir,
    }, { nativeSource: true, platformKey: 'vscode' });
    if (zerovityPromptsResult.generated > 0) {
      process.stdout.write(`  [Zerovity] Generated ${zerovityPromptsResult.generated} Zerovity enterprise prompt files in .github/prompts/\n`);
    }
  }

  // ── Write Copilot command index prompt ────────────────────────────────────
  writeCommandsIndex(gtdSrc, {
    copilotPrompts: promptsDir,
  });

  // ── Install Understand-Anything skills ─────────────────────────────────────
  installUnderstandAnything('vscode', targetDir);

  return { success: true };
}

module.exports = { installVSCode, checkCopilotExtensions, mergeVSCodeSettings };
