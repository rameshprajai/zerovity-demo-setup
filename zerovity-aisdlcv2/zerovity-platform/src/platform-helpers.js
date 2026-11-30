'use strict';

/**
 * platform-helpers.js
 *
 * Shared installer primitives used by every "flat-file" IDE platform
 * (Codex, OpenCode, Gemini, Antigravity, Copilot CLI, and the small
 * sections of install-cursor that share the shape). Before extraction
 * each of those installers had its own copy of these three loops — skill
 * copy, agent install, and Zerovity command generation — with the only
 * differences being the destination directories and the platform label
 * passed to `injectAgentSkills`.
 */

const fs = require('fs');
const path = require('path');
const { generateAllCommands } = require('./generate-commands');
const { injectAgentSkills } = require('./inject-agent-skills');
const { AGENT_NAMES, ENTERPRISE_AGENT_NAMES } = require('./constants');
const { rewritePlatformPaths } = require('./platform-paths');

const PKG_ROOT = path.join(__dirname, '..');
const TEMPLATES_DIR = path.join(PKG_ROOT, 'templates');
const GTD_DIR = path.join(PKG_ROOT, 'get-things-done');

/**
 * Copy the selected skills into `destDir` as flat SKILL.md files.
 * Every "flat" platform writes one file per skill named `<skill>.md`
 * (Cursor recursively copies whole trees — it doesn't use this helper).
 *
 * @param {Set|Array|null} skillSet - selected skill names (null → none)
 * @param {string} destDir - target directory
 * @param {object} [opts]
 * @param {string} [opts.stubPrefix='# Skill:'] - the heading prefix to use
 *   when the template SKILL.md is missing (Codex historically wrote
 *   "# Skill: X", Antigravity used just "# X"; either works but stay
 *   consistent with what the platform expects).
 * @param {string} [opts.platformKey] - descriptor key (see platform-descriptors.json);
 *   when set, Claude-style paths in the skill text are mapped to that platform.
 */
function copyFlatSkills(skillSet, destDir, opts = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const stubPrefix = opts.stubPrefix || '# Skill:';
  const skills = skillSet ? Array.from(skillSet) : [];
  for (const skill of skills) {
    const skillSrc = path.join(TEMPLATES_DIR, 'skills', skill, 'SKILL.md');
    const destPath = path.join(destDir, `${skill}.md`);
    if (fs.existsSync(skillSrc)) {
      if (opts.platformKey) {
        const raw = fs.readFileSync(skillSrc, 'utf8');
        fs.writeFileSync(destPath, rewritePlatformPaths(raw, opts.platformKey), 'utf8');
      } else {
        fs.copyFileSync(skillSrc, destPath);
      }
    } else {
      fs.writeFileSync(destPath, `${stubPrefix} ${skill}\n\nSee full skill documentation.\n`, 'utf8');
    }
  }
}

/**
 * Install agent definition files. Reads templates/agents/<name>.md for
 * "core" agents and templates/agents/zerovity/<name>.md for enterprise
 * agents; runs `injectAgentSkills` with the given platform label so the
 * agent knows which skill files to link.
 *
 * @param {Set|Array|null} agentSet - selected agent names
 * @param {Set|Array|null} installedSkillSet - selected skills (for skill injection)
 * @param {string} destDir - target directory
 * @param {string} platformKey - passed to injectAgentSkills ('codex' | 'opencode' | 'gemini' | 'antigravity' | 'copilot')
 * @param {string} [displayDest='destDir'] - path to display in the console line
 * @param {object} [opts]
 * @param {string[]} [opts.preferSrcDirs] - optional list of directories to check
 *   BEFORE falling back to templates/agents/. Used by Copilot to prefer the
 *   pre-built agent files under raep-run/.github/copilot/agents/.
 * @returns {number} agent count installed
 */
function installFlatAgents(agentSet, installedSkillSet, destDir, platformKey, displayDest, opts = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const requestedAgents = agentSet ? Array.from(agentSet) : AGENT_NAMES;
  const installedSkills = installedSkillSet || new Set();
  const preferSrcDirs = opts.preferSrcDirs || [];
  let count = 0;

  const resolveSrc = (name, fallback) => {
    for (const dir of preferSrcDirs) {
      const candidate = path.join(dir, `${name}.md`);
      if (fs.existsSync(candidate)) return candidate;
    }
    return fallback;
  };

  const install = (name, fallbackSrc) => {
    const srcFile = resolveSrc(name, fallbackSrc);
    if (!fs.existsSync(srcFile)) return;
    const raw = fs.readFileSync(srcFile, 'utf8');
    const augmented = injectAgentSkills(raw, name, installedSkills, platformKey);
    const finalText = opts.platformKey ? rewritePlatformPaths(augmented, opts.platformKey) : augmented;
    fs.writeFileSync(path.join(destDir, `zerovity-${name}.md`), finalText, 'utf8');
    count++;
  };

  for (const name of requestedAgents.filter(a => AGENT_NAMES.includes(a))) {
    install(name, path.join(TEMPLATES_DIR, 'agents', `${name}.md`));
  }
  for (const name of requestedAgents.filter(a => ENTERPRISE_AGENT_NAMES.includes(a))) {
    install(name, path.join(TEMPLATES_DIR, 'agents', 'zerovity', `${name}.md`));
  }

  if (count > 0) {
    process.stdout.write(`  [Zerovity] Installed ${count} agent definitions → ${displayDest || destDir}\n`);
  }
  return count;
}

/**
 * Generate Zerovity commands (both the core `get-things-done/commands/gtd/`
 * source and the enterprise `templates/commands/zerovity/` source) into
 * `commandsDir`. Uses `generateAllCommands`'s "cursor" writer by default
 * — every flat platform uses that shape — with an escape hatch for
 * Copilot, which needs the `copilot` writer (produces prompt-file format).
 *
 * @param {string} commandsDir - target directory
 * @param {string} displayDest - path to display in the console lines
 * @param {object} [opts]
 * @param {'cursor'|'copilot'} [opts.writer='cursor'] - writer key
 * @param {string} [opts.commandLabel='commands'] - human label
 *   ("commands" vs "prompt files")
 * @param {string} [opts.platformKey] - descriptor key; maps cursor-flavoured
 *   output paths (.cursor/...) onto this platform's layout.
 */
function generatezerovityCommands(commandsDir, displayDest, opts = {}) {
  fs.mkdirSync(commandsDir, { recursive: true });
  const writer = opts.writer || 'cursor';
  const label = opts.commandLabel || 'commands';
  const platformKey = opts.platformKey;

  const gtdSrc = path.join(GTD_DIR, 'commands', 'gtd');
  const gtdResult = generateAllCommands(gtdSrc, { [writer]: commandsDir }, { gtdDir: GTD_DIR, platformKey });
  if (gtdResult.generated > 0) {
    process.stdout.write(`  [Zerovity] Generated ${gtdResult.generated} Zerovity ${label} → ${displayDest || commandsDir}\n`);
  }

  const zerovitySrc = path.join(TEMPLATES_DIR, 'commands', 'zerovity');
  if (fs.existsSync(zerovitySrc)) {
    const zerovityResult = generateAllCommands(zerovitySrc, { [writer]: commandsDir }, { gtdDir: GTD_DIR, nativeSource: true, platformKey });
    if (zerovityResult.generated > 0) {
      process.stdout.write(`  [Zerovity] Generated ${zerovityResult.generated} Zerovity enterprise ${label} → ${displayDest || commandsDir}\n`);
    }
  }
}

module.exports = {
  copyFlatSkills,
  installFlatAgents,
  generatezerovityCommands,
  TEMPLATES_DIR,
  GTD_DIR,
};
