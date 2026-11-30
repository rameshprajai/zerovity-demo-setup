'use strict';

const { writeAgentsMd } = require('./generate-agents-md');
const { writeCopilotInstructions } = require('./generate-copilot-instructions');
const { installUnderstandAnything } = require('./install-understand-anything');
const { installProjectEngine } = require('./install-engine');
const { installSkills, installCommandsAsSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');

/**
 * Install Zerovity for GitHub Copilot CLI (standalone, not in VS Code).
 *
 * What Copilot CLI actually reads (project scope):
 *   AGENTS.md and .github/copilot-instructions.md   instructions
 *   .github/skills/<name>/SKILL.md                  skills (commands are surfaced as zerovity-<cmd> skills,
 *                                                   because the CLI has no project prompt files)
 *   .github/agents/<name>.agent.md                  custom agents
 */
function installCopilotCli(options) {
  const { targetDir, profile, stack, components } = options;

  cleanupLegacyLayout(targetDir, 'copilot-cli');

  writeAgentsMd(targetDir, profile, stack, components);
  writeCopilotInstructions(targetDir, profile, stack, components);

  const skills = installSkills(targetDir, 'copilot-cli', components && components.skills);
  const cmds = installCommandsAsSkills(targetDir, 'copilot-cli');
  process.stdout.write(`  [Zerovity] Installed ${skills} skills + ${cmds} command skills → .github/skills/\n`);

  const agents = installAgents(targetDir, 'copilot-cli', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .github/agents/\n`);

  installProjectEngine(targetDir, 'copilot-cli');
  installUnderstandAnything('copilot-cli', targetDir);

  return { success: true };
}

module.exports = { installCopilotCli };
