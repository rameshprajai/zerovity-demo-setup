'use strict';

/**
 * inject-agent-skills.js
 *
 * Appends a "## Active skills" section to an agent file during installation.
 * Only skills that were actually installed for the user's tech stack are injected —
 * determined by the `components.skills` Set produced by mapComponents().
 *
 * Skill paths come from platform-descriptors.json (via skillRef), so every platform
 * is referenced at the location the installer really wrote it to:
 *   copilot / vscode / copilot-cli — `#file:.github/skills/<skill>/SKILL.md`
 *   cursor                         — `@.cursor/skills/<skill>/SKILL.md`
 *   everything else                — plain path, e.g. `.agents/skills/<skill>/SKILL.md`
 */

const agentSkillMap = require('./agent-skill-map.json');
const { skillRef } = require('./platform-paths');

/**
 * Return the candidate skills for a given agent (from agent-skill-map.json).
 * @param {string} agentName — e.g. "code-reviewer"
 * @returns {string[]}
 */
function candidateSkills(agentName) {
  const entry = agentSkillMap[agentName];
  return entry ? entry.skills : [];
}

/**
 * Filter candidate skills to only those present in the installed skill set.
 * @param {string} agentName
 * @param {Set<string>|string[]} installedSkills — from components.skills
 * @returns {string[]}
 */
function resolveSkills(agentName, installedSkills) {
  const installed = installedSkills instanceof Set ? installedSkills : new Set(installedSkills);
  return candidateSkills(agentName).filter(s => installed.has(s));
}

/** Map the historical platform labels onto descriptor keys. */
function descriptorKey(platform) {
  if (platform === 'copilot') return 'vscode';
  return platform;
}

/**
 * Inject the skills section into agent file content.
 * Appends the section at the end of the file (after the last content line).
 *
 * @param {string} content       — original agent file content
 * @param {string} agentName     — e.g. "code-reviewer"
 * @param {Set<string>|string[]} installedSkills — from components.skills
 * @param {string} platform      — 'copilot'|'vscode'|'copilot-cli'|'cursor'|'claude'|'codex'|'opencode'|'gemini'|'antigravity'|'kiro'
 * @returns {string}             — augmented content
 */
function injectAgentSkills(content, agentName, installedSkills, platform) {
  const skills = resolveSkills(agentName, installedSkills);
  if (!skills.length) return content;

  const key = descriptorKey(platform);
  const isCopilot = key === 'vscode' || key === 'copilot-cli';
  const refs = skills.map(s => {
    const p = skillRef(key, s);
    if (isCopilot) return `- \`#file:${p}\``;
    if (key === 'cursor') return `- @${p}`;
    return `- \`${p}\``;
  }).join('\n');

  const intro = isCopilot
    ? 'These skills were installed for your tech stack. Attach them alongside this agent in Copilot Chat for deeper context:'
    : key === 'cursor'
      ? 'These skills were installed for your tech stack. Reference them with @ in Composer alongside this agent:'
      : 'These skills are installed for your tech stack. Read the ones relevant to the task:';

  return content.trimEnd() + `\n\n## Active skills\n\n${intro}\n\n${refs}\n`;
}

module.exports = { injectAgentSkills, resolveSkills, candidateSkills };
