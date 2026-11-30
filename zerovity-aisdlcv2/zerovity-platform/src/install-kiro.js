'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { writeAgentsMd } = require('./generate-agents-md');
const { generateAllCommands } = require('./generate-commands');
const { installUnderstandAnything } = require('./install-understand-anything');
const { injectAgentSkills } = require('./inject-agent-skills');
const { copyDirRecursive } = require('./fs-utils');
const { installProjectEngine } = require('./install-engine');
const { rewritePlatformPaths } = require('./platform-paths');
const { resolveAgents } = require('./agent-install');

const GTD_DIR = path.join(__dirname, '..', 'get-things-done');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const {
  SKILL_DESCRIPTIONS,
  POWER_DEFINITIONS,
  POWER_STEERING_CONTENT,
  generateTechStackSteering,
  generateCodingStandardsSteering,
} = require('./kiro-content');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Normalise line endings so frontmatter parsing behaves the same on Windows checkouts. */
function lf(text) {
  return String(text).replace(/\r\n/g, '\n');
}

/** A single-line, YAML-safe double-quoted string (JSON strings are valid YAML). */
function yamlStr(text) {
  return JSON.stringify(String(text).replace(/\s+/g, ' ').trim());
}

/**
 * Split a markdown file into its YAML frontmatter fields (name/description only)
 * and its body. Missing frontmatter yields empty meta and the whole text as body.
 */
function splitFrontmatter(raw) {
  const text = lf(raw);
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  const name = m[1].match(/^name:\s*(.+)$/m);
  const desc = m[1].match(/^description:\s*(.+)$/m);
  if (name) meta.name = name[1].trim().replace(/^["']|["']$/g, '');
  if (desc) meta.description = desc[1].trim().replace(/^["']|["']$/g, '');
  return { meta, body: text.slice(m[0].length).trim() };
}

/** Map shared content onto Kiro's directory layout. */
function forKiro(text) {
  return rewritePlatformPaths(text, 'kiro');
}

// ── Installers ────────────────────────────────────────────────────────────────

/**
 * Install Zerovity skills as Kiro workspace skills in .kiro/skills/.
 * Each skill gets a directory with a SKILL.md file in Kiro's format.
 * @returns {number} skills written
 */
function installKiroSkills(kiroSkillsDir, components) {
  fs.mkdirSync(kiroSkillsDir, { recursive: true });
  const skills = components ? Array.from(components.skills) : [];
  let written = 0;

  for (const skillName of skills) {
    const destSkillDir = path.join(kiroSkillsDir, skillName);
    fs.mkdirSync(destSkillDir, { recursive: true });

    const srcSkillDir = path.join(TEMPLATES_DIR, 'skills', skillName);
    const srcSkillMd = path.join(srcSkillDir, 'SKILL.md');
    let skillBody = '';

    if (fs.existsSync(srcSkillMd)) {
      skillBody = forKiro(splitFrontmatter(fs.readFileSync(srcSkillMd, 'utf8')).body);
    } else {
      skillBody = `## ${skillName}\n\nSee Zerovity documentation for full guidance on this skill.`;
    }

    const description = SKILL_DESCRIPTIONS[skillName] ||
      `Zerovity ${skillName.replace(/-/g, ' ')} skill for structured engineering workflows.`;

    // Kiro SKILL.md: name must match folder name, max 64 chars
    const safeName = skillName.slice(0, 64);
    const safeDesc = description.slice(0, 1024);

    const kiroSkillMd = `---
name: ${safeName}
description: ${yamlStr(safeDesc)}
metadata:
  author: Zerovity Agentic Engineering Platform
  source: zerovity-platform
---

${skillBody}
`;
    fs.writeFileSync(path.join(destSkillDir, 'SKILL.md'), kiroSkillMd, 'utf8');
    written++;

    // Copy every supporting sub-directory (scripts/, references/, assets/, and any
    // nested trees) - a flat copy used to drop nested folders or throw on them.
    if (fs.existsSync(srcSkillDir)) {
      for (const entry of fs.readdirSync(srcSkillDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          copyDirRecursive(path.join(srcSkillDir, entry.name), path.join(destSkillDir, entry.name), forKiro);
        }
      }
    }
  }
  return written;
}

/**
 * Install Zerovity agents as Kiro powers in .kiro/powers/.
 * Each power gets a POWER.md and optional steering/ files.
 */
function installKiroPowers(kiroPowersDir, components) {
  fs.mkdirSync(kiroPowersDir, { recursive: true });
  const agents = components ? Array.from(components.agents) : Object.keys(POWER_DEFINITIONS);
  const toInstall = agents.filter(a => POWER_DEFINITIONS[a]);

  for (const agentName of toInstall) {
    const def = POWER_DEFINITIONS[agentName];
    const powerName = `zerovity-${agentName}`;
    const powerDir = path.join(kiroPowersDir, powerName);
    fs.mkdirSync(powerDir, { recursive: true });

    const keywordsYaml = def.keywords.map(k => `  - ${k}`).join('\n');

    const powerMd = `---
name: ${powerName}
displayName: ${def.displayName}
description: ${def.description}
keywords:
${keywordsYaml}
---

## ${def.displayName}

${def.description}

### Activation

This power activates automatically when your request involves: ${def.keywords.slice(0, 4).join(', ')}.

You can also invoke it manually using the \`/${powerName}\` command in Kiro chat.

### Onboarding

1. Verify the project has a \`.zerovity/stack.json\` (run \`zerovity install\` if not)
2. Check that relevant skills are installed in \`.kiro/skills/\`
3. Reference \`AGENTS.md\` at the project root for the full agent roster

### Workflow

${def.steeringFiles.length > 0
    ? `See \`steering/${def.steeringFiles[0]}\` for the detailed workflow.`
    : `Delegate to this agent by describing your task in natural language. The agent will apply Zerovity methodology and your project's tech stack context automatically.`}
`;

    fs.writeFileSync(path.join(powerDir, 'POWER.md'), powerMd, 'utf8');

    // Write steering files
    if (def.steeringFiles.length > 0) {
      const steeringDir = path.join(powerDir, 'steering');
      fs.mkdirSync(steeringDir, { recursive: true });
      for (const steeringFile of def.steeringFiles) {
        const content = POWER_STEERING_CONTENT[steeringFile];
        if (content) {
          fs.writeFileSync(path.join(steeringDir, steeringFile), content, 'utf8');
        }
      }
    }
  }
}

/**
 * Install every selected agent as a Kiro custom agent, in both formats Kiro uses:
 *   .kiro/agents/zerovity-<name>.md              IDE: frontmatter + prompt (listed under "/" and "@")
 *   .kiro/agents/zerovity-<name>.json            CLI: agent definition
 *   .kiro/agents/prompts/zerovity-<name>.md      CLI: the prompt the JSON points at
 *
 * Powers (above) only cover the handful of agents with a POWER_DEFINITIONS
 * entry; this covers all of them so nothing the stack selected is silently dropped.
 *
 * @returns {{ installed: number, requested: number }}
 */
function installKiroAgents(kiroAgentsDir, components) {
  const promptsDir = path.join(kiroAgentsDir, 'prompts');
  fs.mkdirSync(promptsDir, { recursive: true });

  const installedSkills = components ? components.skills : new Set();
  let installed = 0;

  // Engine agents (what the workflows spawn by name) + the stack-selected specialists.
  // Name collisions are resolved in agent-install (template specialist -> zerovity-ent-<name>).
  const sources = resolveAgents(components).map(a => ({ name: a.base, id: a.id, kind: a.kind, file: a.file }));

  for (const { name, id, kind, file } of sources) {
    if (!fs.existsSync(file)) continue;
    const { meta, body } = splitFrontmatter(fs.readFileSync(file, 'utf8'));
    const withSkills = kind === 'template' ? injectAgentSkills(body, name, installedSkills, 'kiro') : body;
    const agentId = id;

    const promptBody = forKiro(withSkills);
    const description = (meta.description || `Zerovity ${name.replace(/-/g, ' ')} agent`).slice(0, 1024);

    // Kiro IDE: reads Markdown agents (frontmatter + prompt body) directly in .kiro/agents/ and
    // ignores .json there. The file name becomes the /<name> command.
    fs.writeFileSync(path.join(kiroAgentsDir, `${agentId}.md`), `---
name: ${agentId}
description: ${yamlStr(description)}
tools: ["read", "write", "shell"]
---

${promptBody}
`, 'utf8');

    // Kiro CLI: JSON definition pointing at a prompt-only file.
    fs.writeFileSync(path.join(promptsDir, `${agentId}.md`), promptBody + '\n', 'utf8');

    const definition = {
      name: agentId,
      description,
      prompt: `file://./prompts/${agentId}.md`,
      tools: ['*'],
      resources: ['file://AGENTS.md', 'file://.kiro/steering/**/*.md'],
    };
    fs.writeFileSync(path.join(kiroAgentsDir, `${agentId}.json`), JSON.stringify(definition, null, 2) + '\n', 'utf8');
    installed++;
  }
  return { installed, requested: sources.length };
}

/**
 * Install steering files in .kiro/steering/ for always-on project context.
 */
function installKiroSteering(kiroSteeringDir, profile, stack, components) {
  fs.mkdirSync(kiroSteeringDir, { recursive: true });

  // Tech stack context — always active
  const techStackContent = generateTechStackSteering(profile, stack);
  fs.writeFileSync(
    path.join(kiroSteeringDir, 'tech-stack.md'),
    techStackContent,
    'utf8'
  );

  // Coding standards — always active, derived from selected rules
  const codingStdContent = generateCodingStandardsSteering(stack);
  fs.writeFileSync(
    path.join(kiroSteeringDir, 'coding-standards.md'),
    codingStdContent,
    'utf8'
  );

  // Security baseline — always active
  const securityContent = `# Security Baseline

> Always enforce these security practices in this workspace.

## Required Checks

- Validate and sanitise ALL user-supplied input before use
- Encode output before rendering to prevent XSS
- Use parameterised queries — never string-interpolate SQL
- Secrets go in environment variables, never in source code
- Review dependencies for known CVEs before adding them
- Enforce authentication and authorisation on every endpoint
- Use HTTPS everywhere; never transmit sensitive data over HTTP

## Sensitive Areas

Automatically activate the \`security-review\` skill when touching:
- Authentication and session management
- Payment processing
- Personal or financial data
- File uploads and downloads
- External API integrations
- Admin or privileged endpoints
`;
  fs.writeFileSync(path.join(kiroSteeringDir, 'security.md'), securityContent, 'utf8');

  // Skills roster — auto-disclosed reference
  if (components && components.skills.size > 0) {
    const skillsList = Array.from(components.skills).map(s => {
      const desc = SKILL_DESCRIPTIONS[s] || s;
      return `- **${s}**: ${desc}`;
    }).join('\n');

    const skillsRoster = `---
inclusion: manual
---

# Installed Skills

> Reference: skills available in this workspace's \`.kiro/skills/\` directory.

${skillsList}

## Usage

Skills activate automatically when your request matches their description.
Type \`/\` in the Kiro chat input to see all available skills as slash commands.
`;
    fs.writeFileSync(path.join(kiroSteeringDir, 'skills-roster.md'), skillsRoster, 'utf8');
  }
}

// File globs that make a language rule relevant. A rule with no entry here is
// kept available on demand rather than always loaded (tokens).
const RULE_GLOBS = {
  typescript: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
  python: ['**/*.py'],
  golang: ['**/*.go'],
  java: ['**/*.java'],
  php: ['**/*.php'],
  swift: ['**/*.swift'],
};

/**
 * Install the stack-selected rules as Kiro steering files. Language rules load
 * only when a matching file is in play; the common rules are offered to the
 * agent when relevant instead of being pasted into every request.
 *
 * @returns {number} steering files written
 */
function installKiroRules(kiroSteeringDir, components) {
  fs.mkdirSync(kiroSteeringDir, { recursive: true });
  const rules = components ? Array.from(components.rules) : [];
  let written = 0;

  for (const rule of rules) {
    const ruleDir = path.join(TEMPLATES_DIR, 'rules', rule);
    if (!fs.existsSync(ruleDir)) continue;

    for (const file of fs.readdirSync(ruleDir).filter(f => f.endsWith('.md'))) {
      const { meta, body } = splitFrontmatter(fs.readFileSync(path.join(ruleDir, file), 'utf8'));
      const base = file.replace(/\.md$/, '');
      const heading = (body.match(/^#+\s+(.+)$/m) || [])[1];
      const description = (meta.description || (heading ? heading.replace(/[*_`]/g, '') : `${rule} ${base}`)).trim();

      let fm;
      if (RULE_GLOBS[rule]) {
        fm = `---\ninclusion: fileMatch\nfileMatchPattern: ${JSON.stringify(RULE_GLOBS[rule])}\n---\n\n`;
      } else if (rule === 'common') {
        fm = `---\ninclusion: auto\nname: ${yamlStr(`zerovity-rule-${rule}-${base}`)}\ndescription: ${yamlStr(description)}\n---\n\n`;
      } else {
        fm = `---\ninclusion: manual\n---\n\n`;
      }
      fs.writeFileSync(
        path.join(kiroSteeringDir, `rule-${rule}-${base}.md`),
        fm + forKiro(body) + '\n',
        'utf8'
      );
      written++;
    }
  }
  return written;
}

/**
 * Install hooks as native Kiro hook files (.kiro/hooks/zerovity-*.kiro.hook).
 * Every hook runs `hook-runner.js` - plain commands, no agent turn, so they cost
 * no tokens. Hooks that rely on Claude-style stdin payloads (governance gate,
 * spec validator, audit trail) have no Kiro equivalent and are not installed.
 *
 * @returns {string[]} hook ids written
 */
function installKiroHooks(kiroHooksDir, components) {
  fs.mkdirSync(kiroHooksDir, { recursive: true });
  const selected = components ? components.hooks : new Set(['secret-scanner', 'invariant-check', 'knowledge-sync']);
  const runner = 'node .zerovity/hooks/hook-runner.js';
  const written = [];

  const defs = [];
  if (selected.has('secret-scanner')) {
    defs.push({
      id: 'secret-scan',
      name: 'Zerovity: secret scan',
      description: 'Scans edited files for hardcoded secrets and credentials.',
      when: { type: 'fileEdited', patterns: ['**/*'] },
      command: `${runner} secrets`,
    });
  }
  if (selected.has('invariant-check')) {
    defs.push({
      id: 'invariants',
      name: 'Zerovity: invariant check',
      description: 'Evaluates the invariant catalog (.zerovity/invariants/catalog.json) after code edits.',
      when: { type: 'fileEdited', patterns: ['**/*.{ts,tsx,js,jsx,py,go,java,cs,rb,php,rs}'] },
      command: `${runner} invariants`,
    });
  }
  // Graph refresh when the agent finishes: keeps impact analysis current without
  // anyone remembering to rebuild it.
  if (selected.has('knowledge-sync') || selected.has('session-end')) {
    defs.push({
      id: 'graph-update',
      name: 'Zerovity: refresh knowledge graph',
      description: 'Rebuilds the codebase knowledge graph when source files changed.',
      when: { type: 'agentStop' },
      command: `${runner} graph-update`,
    });
  }

  for (const d of defs) {
    const hook = {
      enabled: true,
      name: d.name,
      description: d.description,
      version: '1',
      when: d.when,
      then: { type: 'runCommand', command: d.command },
    };
    fs.writeFileSync(path.join(kiroHooksDir, `zerovity-${d.id}.kiro.hook`), JSON.stringify(hook, null, 2) + '\n', 'utf8');
    written.push(d.id);
  }
  return written;
}

/**
 * Install Zerovity workflow commands as Kiro slash commands.
 * Kiro exposes slash commands through skills, so each command becomes a skill
 * (.kiro/skills/zerovity-<name>/SKILL.md). Content goes through the same
 * command generator the other IDEs use, so Task()/$ARGUMENTS/engine paths are
 * adapted for Kiro instead of being copied verbatim.
 *
 * @returns {number} commands written
 */
function installKiroCommands(kiroSkillsDir, kiroSteeringDir) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-kiro-cmds-'));
  let total = 0;
  try {
    const sources = [
      { src: path.join(GTD_DIR, 'commands', 'gtd'), opts: { gtdDir: GTD_DIR, platformKey: 'kiro' } },
      { src: path.join(TEMPLATES_DIR, 'commands', 'zerovity'), opts: { gtdDir: GTD_DIR, nativeSource: true, platformKey: 'kiro' } },
    ];
    for (const { src, opts } of sources) {
      if (!fs.existsSync(src)) continue;
      generateAllCommands(src, { cursor: stage }, opts);
    }

    for (const file of fs.readdirSync(stage).filter(f => f.endsWith('.md'))) {
      const cmd = file.replace(/\.md$/, '');
      const { meta, body } = splitFrontmatter(fs.readFileSync(path.join(stage, file), 'utf8'));
      let skillName = `zerovity-${cmd}`.slice(0, 64);
      // A regular skill may already own this name (e.g. the zerovity-loop skill vs the
      // loop command). Keep the skill and give the command a distinct name; commands we
      // wrote earlier are recognised by their marker so re-installs stay stable.
      const existing = path.join(kiroSkillsDir, skillName, 'SKILL.md');
      if (fs.existsSync(existing) && !/^\s+type:\s*command\s*$/m.test(fs.readFileSync(existing, 'utf8'))) {
        skillName = `zerovity-cmd-${cmd}`.slice(0, 64);
      }
      const description = (meta.description || `Zerovity ${cmd.replace(/-/g, ' ')} command`).slice(0, 1024);
      const dir = path.join(kiroSkillsDir, skillName);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'), `---
name: ${skillName}
description: ${yamlStr(description)}
metadata:
  type: command
  source: zerovity-platform
  command: ${yamlStr('/zerovity:' + cmd)}
---

${body}
`, 'utf8');
      total++;

      // Not every Kiro version lists skills under "/". Manual steering files are listed
      // there, so each command also gets a thin one that pulls the skill in on demand
      // (nothing is duplicated and nothing loads until the command is chosen).
      if (kiroSteeringDir) {
        fs.mkdirSync(kiroSteeringDir, { recursive: true });
        fs.writeFileSync(path.join(kiroSteeringDir, `${skillName}.md`), `---
inclusion: manual
---

# /zerovity:${cmd}

${description}

Follow the instructions below.

#[[file:.kiro/skills/${skillName}/SKILL.md]]
`, 'utf8');
      }
    }
  } finally {
    try { fs.rmSync(stage, { recursive: true, force: true }); } catch (_) { /* temp cleanup is best-effort */ }
  }
  return total;
}

/**
 * Install Zerovity for Kiro IDE.
 *
 * Directory layout:
 * .kiro/
 *   skills/          — Zerovity skills + commands in Kiro SKILL.md format
 *   agents/          — every selected agent as a Kiro custom agent (+ prompts/)
 *   powers/          — agents with a power definition (POWER.md + steering/)
 *   steering/        — project context (tech stack, security, rules)
 *   hooks/           — native .kiro.hook files that call hook-runner.js
 *
 * .zerovity/engine/  — project-local workflow engine (workflows, references, tools)
 * AGENTS.md          — Cross-tool agent roster at project root
 *
 * @param {object} options
 * @param {string} options.targetDir
 * @param {object} options.profile
 * @param {object} options.stack
 * @param {object} options.components - { rules: Set, skills: Set, agents: Set, hooks: Set }
 */
function installKiro(options) {
  const { targetDir, profile, stack, components } = options;

  const kiroDir = path.join(targetDir, '.kiro');
  const kiroSkillsDir = path.join(kiroDir, 'skills');
  const kiroAgentsDir = path.join(kiroDir, 'agents');
  const kiroPowersDir = path.join(kiroDir, 'powers');
  const kiroSteeringDir = path.join(kiroDir, 'steering');
  const kiroHooksDir = path.join(kiroDir, 'hooks');

  fs.mkdirSync(kiroDir, { recursive: true });

  // 0. Workflow engine - commands and skills reference it by path
  installProjectEngine(targetDir, 'kiro');

  // 1. Install skills in Kiro's SKILL.md format
  const skillCount = installKiroSkills(kiroSkillsDir, components);
  process.stdout.write(`  [Zerovity] Installed ${skillCount} skills in .kiro/skills/\n`);

  // 2. Install every selected agent as a Kiro custom agent
  const agents = installKiroAgents(kiroAgentsDir, components);
  process.stdout.write(`  [Zerovity] Installed ${agents.installed}/${agents.requested} agents in .kiro/agents/\n`);

  // Apply model routing (only sets a model when .zerovity/models.json maps one for Kiro)
  try { require('./models').render(targetDir); } catch (e) {
    process.stderr.write(`[Zerovity] Model routing skipped: ${e.message}\n`);
  }

  // 3. Agents with a power definition also become Kiro powers
  installKiroPowers(kiroPowersDir, components);
  const powerCount = components
    ? Array.from(components.agents).filter(a => POWER_DEFINITIONS[a]).length
    : Object.keys(POWER_DEFINITIONS).length;
  process.stdout.write(`  [Zerovity] Installed ${powerCount} agent powers in .kiro/powers/\n`);

  // 4. Always-on steering + stack-selected rules
  installKiroSteering(kiroSteeringDir, profile, stack, components);
  const ruleCount = installKiroRules(kiroSteeringDir, components);
  process.stdout.write(`  [Zerovity] Installed steering context + ${ruleCount} rule files in .kiro/steering/\n`);

  // 5. Native Kiro hooks
  const hookIds = installKiroHooks(kiroHooksDir, components);
  process.stdout.write(`  [Zerovity] Installed ${hookIds.length} hooks in .kiro/hooks/\n`);

  // 6. Zerovity commands as Kiro skills
  const cmdCount = installKiroCommands(kiroSkillsDir, kiroSteeringDir);
  if (cmdCount > 0) {
    process.stdout.write(`  [Zerovity] Installed ${cmdCount} Zerovity commands as Kiro skills\n`);
  }

  // 7. Write AGENTS.md at project root for cross-tool compatibility
  // Managed block: an existing hand-written AGENTS.md is preserved.
  writeAgentsMd(targetDir, profile, stack, components);

  // 8. Install Understand-Anything skills and agents
  installUnderstandAnything('kiro', targetDir);

  return { success: true };
}

module.exports = {
  installKiro,
  installKiroSkills,
  installKiroAgents,
  installKiroRules,
  installKiroHooks,
  installKiroCommands,
};
