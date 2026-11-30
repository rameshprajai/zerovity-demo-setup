'use strict';

const { writeAgentsMd } = require('./generate-agents-md');
const { installUnderstandAnything } = require('./install-understand-anything');
const { installProjectEngine } = require('./install-engine');
const { installSkills, installCommandsAsSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');

/**
 * Install Zerovity for Codex CLI/App.
 *
 * What Codex actually reads:
 *   AGENTS.md (project root)                  project instructions
 *   .agents/skills/<name>/SKILL.md            skills (commands are surfaced as zerovity-<cmd> skills too,
 *                                             because Codex has no project-level command files)
 *   .codex/agents/<name>.toml                 custom agents (name / description / developer_instructions)
 * No .codex/config.toml is written: it is the user's configuration file and Codex does not
 * consume Zerovity metadata (the stack lives in .zerovity/stack.json).
 */
function installCodex(options) {
  const { targetDir, profile, stack, components } = options;

  cleanupLegacyLayout(targetDir, 'codex');

  writeAgentsMd(targetDir, profile, stack, components);

  const skills = installSkills(targetDir, 'codex', components && components.skills);
  const cmds = installCommandsAsSkills(targetDir, 'codex');
  process.stdout.write(`  [Zerovity] Installed ${skills} skills + ${cmds} command skills → .agents/skills/\n`);

  const agents = installAgents(targetDir, 'codex', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .codex/agents/\n`);

  installProjectEngine(targetDir, 'codex');
  installUnderstandAnything('codex', targetDir);

  return { success: true };
}

module.exports = { installCodex };
