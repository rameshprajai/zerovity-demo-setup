'use strict';

const fs = require('fs');
const path = require('path');
const { writeAgentsMd } = require('./generate-agents-md');
const { installUnderstandAnything } = require('./install-understand-anything');
const { installProjectEngine } = require('./install-engine');
const { installSkills, installCommandsFlat } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');

const PLUGIN_SRC = path.join(__dirname, '..', 'templates', 'opencode', 'plugins', 'zerovity.js');

/**
 * Install Zerovity for OpenCode.
 *
 * What OpenCode actually reads:
 *   AGENTS.md (project root)                  project instructions
 *   .opencode/skills/<name>/SKILL.md          skills, loaded on demand
 *   .opencode/agents/<name>.md                sub-agents (frontmatter: description, mode)
 *   .opencode/commands/<name>.md              slash commands (flat; zerovity-<cmd> -> /zerovity-<cmd>)
 *   .opencode/plugins/zerovity.js             hook bridge (OpenCode has no hook config)
 * opencode.json is the user's file and is not written: nothing here needs it, and OpenCode
 * rejects keys outside its schema. Skills are NOT listed under `instructions` - that would
 * load every skill into every session.
 */
function installOpencode(options) {
  const { targetDir, profile, stack, components } = options;

  cleanupLegacyLayout(targetDir, 'opencode');

  writeAgentsMd(targetDir, profile, stack, components);

  const skills = installSkills(targetDir, 'opencode', components && components.skills);
  process.stdout.write(`  [Zerovity] Installed ${skills} skills → .opencode/skills/\n`);

  const agents = installAgents(targetDir, 'opencode', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .opencode/agents/\n`);

  try { require('./models').render(targetDir); } catch (e) {
    process.stderr.write(`[Zerovity] Model routing skipped: ${e.message}\n`);
  }

  const cmds = installCommandsFlat(targetDir, 'opencode');
  process.stdout.write(`  [Zerovity] Installed ${cmds} commands → .opencode/commands/ (/zerovity-<name>)\n`);

  // Hook bridge. The marker keeps a project-level "type":"module" from making OpenCode load the
  // CommonJS plugin as ESM; it is written only next to a plugin we install.
  if (fs.existsSync(PLUGIN_SRC)) {
    const pluginsDir = path.join(targetDir, '.opencode', 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });
    fs.copyFileSync(PLUGIN_SRC, path.join(pluginsDir, 'zerovity.js'));
    const marker = path.join(pluginsDir, 'package.json');
    if (!fs.existsSync(marker)) fs.writeFileSync(marker, JSON.stringify({ type: 'commonjs' }, null, 2) + '\n', 'utf8');
    process.stdout.write('  [Zerovity] Installed hook bridge → .opencode/plugins/zerovity.js (secret scan, invariants, graph)\n');
  }

  installProjectEngine(targetDir, 'opencode');
  installUnderstandAnything('opencode', targetDir);

  return { success: true };
}

module.exports = { installOpencode };
