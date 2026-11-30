'use strict';

const path = require('path');
const { writeAgentsMd } = require('./generate-agents-md');
const { writeManagedBlock } = require('./managed-block');
const { installUnderstandAnything } = require('./install-understand-anything');
const { installProjectEngine } = require('./install-engine');
const { installSkills, installCommandsAsSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');
const { GEMINI_MD } = require('./install-antigravity');

/**
 * Install Zerovity for Gemini CLI.
 *
 * Layout: GEMINI.md (imports AGENTS.md) at the root, skills in .gemini/skills/<name>/SKILL.md
 * (commands are surfaced as zerovity-<cmd> skills), agents in .gemini/agents/<name>.md.
 * `.gemini/settings.json` belongs to the user and is not written.
 *
 * Note: Gemini CLI has been superseded by Antigravity CLI; prefer `--antigravity` for new setups.
 */
function installGemini(options) {
  const { targetDir, profile, stack, components } = options;

  cleanupLegacyLayout(targetDir, 'gemini');

  writeAgentsMd(targetDir, profile, stack, components);
  writeManagedBlock(path.join(targetDir, 'GEMINI.md'), GEMINI_MD);

  const skills = installSkills(targetDir, 'gemini', components && components.skills);
  const cmds = installCommandsAsSkills(targetDir, 'gemini');
  process.stdout.write(`  [Zerovity] Installed ${skills} skills + ${cmds} command skills → .gemini/skills/\n`);

  const agents = installAgents(targetDir, 'gemini', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .gemini/agents/\n`);

  installProjectEngine(targetDir, 'gemini');
  installUnderstandAnything('gemini', targetDir);

  return { success: true };
}

module.exports = { installGemini };
