'use strict';

const path = require('path');
const { writeAgentsMd } = require('./generate-agents-md');
const { writeManagedBlock } = require('./managed-block');
const { installUnderstandAnything } = require('./install-understand-anything');
const { installProjectEngine } = require('./install-engine');
const { installSkills, installCommandsAsSkills } = require('./skills-install');
const { installAgents } = require('./agent-install');
const { cleanupLegacyLayout } = require('./legacy-cleanup');

/** Root GEMINI.md for the Gemini-family tools: a pointer to AGENTS.md, which holds the real content. */
const GEMINI_MD = `# Zerovity project instructions

@./AGENTS.md

The instructions above live in AGENTS.md at the project root. Read it before acting.`;

/**
 * Install Zerovity for Antigravity.
 *
 * Layout (project scope): GEMINI.md + AGENTS.md at the root, skills in .agents/skills/<name>/SKILL.md
 * (commands are surfaced as zerovity-<cmd> skills), agents in .agents/agents/<name>.md.
 * Antigravity has no documented hook surface, so enforcement relies on the instructions plus the
 * git hooks the core installer lays down.
 */
function installAntigravity(options) {
  const { targetDir, profile, stack, components } = options;

  cleanupLegacyLayout(targetDir, 'antigravity');

  writeAgentsMd(targetDir, profile, stack, components);
  writeManagedBlock(path.join(targetDir, 'GEMINI.md'), GEMINI_MD);

  const skills = installSkills(targetDir, 'antigravity', components && components.skills);
  const cmds = installCommandsAsSkills(targetDir, 'antigravity');
  process.stdout.write(`  [Zerovity] Installed ${skills} skills + ${cmds} command skills → .agents/skills/\n`);

  const agents = installAgents(targetDir, 'antigravity', components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed} agents → .agents/agents/\n`);

  installProjectEngine(targetDir, 'antigravity');
  installUnderstandAnything('antigravity', targetDir);

  return { success: true };
}

module.exports = { installAntigravity, GEMINI_MD };
