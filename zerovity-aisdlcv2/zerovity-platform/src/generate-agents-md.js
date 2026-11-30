'use strict';

const { graphGuidance } = require('./graph-guidance');
const { shellGuidance } = require('./shell-guidance');
const { writeManagedBlock } = require('./managed-block');
const { resolveAgents } = require('./agent-install');
const { platformKeys, getPlatform, commandInvocation } = require('./platform-paths');

// Who to involve for which kind of work. A rule only appears when its agents are installed.
const DELEGATION_RULES = [
  { when: 'For new features: start with', agents: ['planner', 'architect', 'tdd-guide'] },
  { when: 'For bug fixes: start with', agents: ['build-error-resolver', 'code-reviewer'] },
  { when: 'For security concerns: always involve', agents: ['security-reviewer'] },
  { when: 'For database changes: always involve', agents: ['database-reviewer'] },
  { when: 'For documentation: after code changes delegate to', agents: ['doc-updater'] },
  { when: 'For end-to-end tests: delegate to', agents: ['e2e-runner'] },
];

/** One row per distinct way of running a command, with the tools that use it. */
function invocationRows(name) {
  const byForm = new Map();
  for (const key of platformKeys()) {
    const form = commandInvocation(key, name);
    if (!byForm.has(form)) byForm.set(form, []);
    byForm.get(form).push(getPlatform(key).label);
  }
  return [...byForm].map(([form, labels]) => `| ${labels.join(', ')} | ${form} |`).join('\n');
}

const fs = require('fs');
const path = require('path');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const AGENTS_DIR = path.join(TEMPLATES_DIR, 'agents');
const AGENTS_ZEROVITY_DIR = path.join(AGENTS_DIR, 'zerovity');

/**
 * Locate the .md source file for an installed agent name.
 * Checks templates/agents/<name>.md first, then templates/agents/zerovity/<name>.md.
 * Returns null if no source is found.
 */
function findAgentSource(agentName) {
  const p1 = path.join(AGENTS_DIR, `${agentName}.md`);
  if (fs.existsSync(p1)) return p1;
  const p2 = path.join(AGENTS_ZEROVITY_DIR, `${agentName}.md`);
  if (fs.existsSync(p2)) return p2;
  return null;
}

/**
 * Parse the frontmatter of an agent .md file. Returns { description } or null.
 * Supports:
 *   - Single-line `description: text`
 *   - Multi-line folded values indented under `description:`
 * Ignores every other field.
 */
function readAgentDescription(agentPath) {
  try {
    const raw = fs.readFileSync(agentPath, 'utf8');
    const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);
    if (!fmMatch) return null;
    const fm = fmMatch[1];

    // Try `description: <rest of line>` first
    const singleLine = fm.match(/^description:\s*(.+?)\s*$/m);
    if (singleLine) {
      // If the value is quoted, strip surrounding quotes
      let val = singleLine[1];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      // Continue collecting indented continuation lines (folded scalar)
      const lines = fm.split('\n');
      const idx = lines.findIndex(l => /^description:/.test(l));
      const continued = [];
      for (let i = idx + 1; i < lines.length; i++) {
        const l = lines[i];
        if (/^[A-Za-z0-9_-]+:/.test(l)) break; // next key
        if (/^\s+\S/.test(l)) continued.push(l.trim());
        else if (l.trim() === '') continue;
        else break;
      }
      if (continued.length > 0) val = `${val} ${continued.join(' ')}`.replace(/\s+/g, ' ').trim();
      return val || null;
    }
    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Fallback description when no source file is found.
 * Kept intentionally short — the LLM already has the agent name.
 */
function fallbackDescription(agentName) {
  return `${agentName} agent`;
}

/**
 * Generate AGENTS.md content for cross-tool compatibility.
 * Descriptions are read from each agent's frontmatter (single source of truth).
 * @param {object} profile - Loaded profile object
 * @param {object} stack   - Stack configuration
 * @param {object} components - { rules: Set, skills: Set, agents: Set, hooks: Set }
 * @returns {string}
 */
function generateAgentsMd(profile, stack, components) {
  const clientName = profile.client_name || 'Zerovity Project';
  const profileId = profile.profile_id || 'default';

  const skills = components ? Array.from(components.skills) : (profile.skills || []);

  // The specialists as they are installed: the file id is what a tool lists and what
  // a person picks, and it differs from the template name (`zerovity-architect`,
  // `zerovity-ent-planner` when the name collides with a workflow agent).
  const specialists = resolveAgents(components || { agents: profile.agents || [] }).filter(a => a.kind === 'template');
  const idOf = new Map(specialists.map(a => [a.base, a.id]));
  const hookTools = platformKeys().filter(k => getPlatform(k).supportsHooks).map(k => getPlatform(k).label).join(', ');

  const fe = stack.frontend || {};
  const be = stack.backend || {};
  const db = stack.database || {};

  const stackSummary = [
    fe.framework ? `${fe.framework}${fe.version ? ' ' + fe.version : ''}` : null,
    be.language ? `${be.language}${be.language_version ? ' ' + be.language_version : ''}` : null,
    be.framework ? be.framework : null,
    db.primary ? db.primary : null,
  ].filter(Boolean).join(' · ');

  // Read each installed agent's description from its frontmatter.
  // Single source of truth: the .md file itself, not a hard-coded dict.
  const agentSection = specialists.map(a => {
    const desc = readAgentDescription(a.file) || fallbackDescription(a.base);
    return `### ${a.id}\n${desc}`;
  }).join('\n\n');

  const delegationSection = DELEGATION_RULES
    .map(r => ({ when: r.when, ids: r.agents.filter(n => idOf.has(n)).map(n => `**${idOf.get(n)}**`) }))
    .filter(r => r.ids.length > 0)
    .map(r => `- ${r.when} ${r.ids.join(' → ')}`)
    .join('\n');

  const skillsSection = skills.map(s => `- \`${s}\``).join('\n');

  return `# AGENTS.md — ${clientName}

> Generated by Zerovity Agentic Engineering Platform
> Profile: ${profileId} | Tech stack: ${stackSummary || 'not configured'}

This file configures AI agent behavior for every tool that reads \`AGENTS.md\` (Cursor, GitHub Copilot, Codex, OpenCode, Kiro, Gemini CLI, Antigravity). Claude Code reads \`CLAUDE.md\` instead.

## Available agents

Stack specialists installed for this project (the name is the agent's file id):

${agentSection}

The workflow agents the Zerovity commands spawn (\`zerovity-planner\`, \`zerovity-executor\`, \`zerovity-verifier\`, …) are installed alongside them.

## Delegation rules

${delegationSection || '- Pick the specialist whose description matches the task.'}

## Active skills

These skills are loaded as context for all agents:

${skillsSection}

## Tech stack context

${fe.framework ? `**Frontend:** ${fe.framework}${fe.version ? ' ' + fe.version : ''}` : ''}
${be.language ? `**Backend:** ${be.language}${be.language_version ? ' ' + be.language_version : ''}${be.framework ? ' + ' + be.framework : ''}` : ''}
${db.primary ? `**Database:** ${db.primary}${db.primary_version ? ' ' + db.primary_version : ''}` : ''}

## Version constraints

Always use the versions listed above. Do NOT suggest features from newer versions unless explicitly asked.

## Workflow

This project uses the **Zerovity** workflow:
1. \`/zerovity:new-project\` or \`/zerovity:new-milestone\` — Start
2. \`/zerovity:plan-phase\` — Plan a phase
3. \`/zerovity:execute-phase\` — Execute
4. \`/zerovity:verify-work\` — Verify
5. \`/zerovity:ship\` — Ship

Commands are written here as \`/zerovity:<name>\`. How you run one depends on the tool:

| Tool | Run \`plan-phase\` as |
|------|-------------------|
${invocationRows('plan-phase')}

## Zerovity commands

- \`/zerovity:help\` — All commands
- \`/zerovity:switch-client\` — Change profile
- \`/zerovity:add-tech\` — Add technology
- \`/zerovity:governance-check\` — Governance audit
- \`/zerovity:invariant-catalog\` — Author project invariants (guided Q&A)
- \`/zerovity:invariant-check\` — Run invariant catalog across the repo
- \`/zerovity:knowledge-graph\` — Build/query the codebase knowledge graph
- \`/zerovity:models\` — Show/change which model each agent uses (cost control, fallback)

## Invariants — enforce on every execute phase (REQUIRED)

This project has a machine-checkable **invariant catalog** at
\`.zerovity/invariants/catalog.json\`. On platforms with native hooks (${hookTools})
it is enforced automatically on every file edit. If your tool is not one of those,
you MUST enforce it yourself:

> After making code changes during an execute phase, run:
> \`node .zerovity/hooks/lib/invariants.cjs\` is the engine; invoke the check with
> \`node -e "const e=require('./.zerovity/hooks/lib/invariants.cjs');const r=e.evaluate(process.cwd());console.log(e.renderFailures(r.results)||'invariants OK');process.exit(r.summary.errors?1:0)"\`
> Fix every \`error\`-severity violation before continuing. Treat \`warn\` as a
> strong signal to address.

${graphGuidance()}

${shellGuidance()}
`;
}

/**
 * Write AGENTS.md to a directory.
 */
function writeAgentsMd(targetDir, profile, stack, components) {
  const content = generateAgentsMd(profile, stack, components);
  const outPath = path.join(targetDir, 'AGENTS.md');
  // Marker block: an existing hand-written AGENTS.md is preserved.
  writeManagedBlock(outPath, content);
  return outPath;
}

module.exports = { generateAgentsMd, writeAgentsMd, readAgentDescription, findAgentSource };
