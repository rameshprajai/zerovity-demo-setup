'use strict';

/**
 * generate-commands-index.js
 *
 * Generates COMMANDS.md — a human-readable index of all available Zerovity
 * commands, with per-platform usage instructions.
 *
 * Also generates .github/prompts/zerovity-gtd.prompt.md — a VS Code Copilot
 * prompt router. Users type /zerovity-gtd in Copilot Chat to invoke it.
 */

const fs = require('fs');
const path = require('path');
const { parseCommandFile } = require('./generate-commands');

// Core workflow commands — shown first in the index
const CORE_COMMANDS = [
  'do',
  'do-mode2',
  'do-mode3',
  'do-mode4',
  'new-project',
  'plan-phase',
  'execute-phase',
  'verify-work',
  'ship',
  'debug',
  'next',
  'review',
  'progress',
];

/**
 * Build a sorted command list with descriptions from source .md files.
 * @param {string} commandsDir
 * @returns {{ name: string, description: string, argumentHint: string }[]}
 */
function listCommands(commandsDir) {
  if (!fs.existsSync(commandsDir)) return [];

  return fs.readdirSync(commandsDir)
    .filter(f => f.endsWith('.md'))
    .sort()
    .map(file => {
      const content = fs.readFileSync(path.join(commandsDir, file), 'utf8');
      const parsed = parseCommandFile(content);
      return {
        name: parsed.name.replace(/^zerovity:/, ''),
        description: parsed.description,
        argumentHint: parsed.argumentHint,
      };
    })
    .filter(c => c.name);
}

/**
 * Generate COMMANDS.md content listing all available commands per platform.
 * @param {string} commandsDir
 * @returns {string}
 */
function generateCommandsIndex(commandsDir) {
  const commands = listCommands(commandsDir);

  const coreRows = [];
  const otherRows = [];

  for (const cmd of commands) {
    const hint = cmd.argumentHint ? ` \`${cmd.argumentHint}\`` : '';
    const row = `| \`${cmd.name}\` | ${cmd.description}${hint} |`;
    if (CORE_COMMANDS.includes(cmd.name)) {
      coreRows.push(row);
    } else {
      otherRows.push(row);
    }
  }

  // Sort core rows by CORE_COMMANDS order
  coreRows.sort((a, b) => {
    const aName = a.match(/`([^`]+)`/)[1];
    const bName = b.match(/`([^`]+)`/)[1];
    return CORE_COMMANDS.indexOf(aName) - CORE_COMMANDS.indexOf(bName);
  });

  return `# Zerovity — Command Reference

> Zerovity Agentic Engineering Platform

## Execution modes — choose your autonomy level

| Mode | Command | Autonomy | When to use |
|------|---------|----------|-------------|
| **1** | \`do <task>\` | Dispatcher | Not sure which command — routes automatically |
| **2** | \`do-mode2 <task>\` | Human-driven | Approve every gate: plan → diffs → commit |
| **3** | \`do-mode3 <task>\` | Orchestrated | Agents run parallel waves, you review per wave |
| **4** | \`do-mode4 <task>\` | Autonomous | Full autopilot, no checkpoints, audit log written |

## Core workflow

| Command | Description |
|---------|-------------|
${coreRows.join('\n')}

## All commands

| Command | Description |
|---------|-------------|
${[...coreRows, ...otherRows].join('\n')}

---

## How to use per platform

### Claude Code
Use \`/zerovity:<command>\` in the chat prompt:

\`\`\`
/zerovity:new-project
/zerovity:plan-phase 2
/zerovity:execute-phase 2 --wave 1
/zerovity:verify-work 2
/zerovity:ship 2
/zerovity:debug login fails with 401
/zerovity:do describe what you want in plain text
\`\`\`

### GitHub Copilot (VS Code)
Type \`/zerovity-<command>\` in Copilot Chat — prompts are auto-discovered from \`.github/prompts/\`.
Or open any \`.prompt.md\` file and click **Run in Copilot Chat**:

\`\`\`
/zerovity-new-project
/zerovity-plan-phase    then describe the phase
/zerovity-fine-tune     apply codebase knowledge to all AI platforms
/zerovity-learn         learn patterns from your codebase
/zerovity-gtd           command router — describe what you want

Open file:  .github/prompts/zerovity-new-project.prompt.md  → click "Run"
\`\`\`

All prompt files are in \`.github/prompts/\` and follow the VS Code prompt file standard.
See: https://code.visualstudio.com/docs/copilot/customization/prompt-files

### Cursor
Reference a command file with \`@\` in Composer:

\`\`\`
@.cursor/commands/zerovity/new-project.md
@.cursor/commands/zerovity/execute-phase.md 2 --wave 1
@.cursor/commands/zerovity/debug.md login fails with 401
\`\`\`

All command files are in \`.cursor/commands/zerovity/\`.
`;
}

/**
 * Generate a Copilot command router prompt (zerovity-gtd.prompt.md).
 * Follows VS Code prompt file standard — `agent` field, not `mode`.
 * https://code.visualstudio.com/docs/copilot/customization/prompt-files
 * @param {string} commandsDir
 * @returns {string}
 */
function generateCopilotCommandsIndex(commandsDir) {
  const commands = listCommands(commandsDir);
  const list = commands
    .map(c => `- **\`/zerovity-${c.name}\`**${c.argumentHint ? ' `' + c.argumentHint + '`' : ''} — ${c.description}`)
    .join('\n');

  return `---
mode: agent
description: "[Zerovity] Command router — describe what you want and I'll run the right Zerovity workflow"
---
# Zerovity: Command Router

Tell me what you want to do and I'll run the right Zerovity workflow.

## Available commands

Type \`/zerovity-<name>\` in Copilot Chat to invoke any of these directly:

${list}

## What to do

Read the user's request, identify the best matching command from the list above, then execute it by following that command's workflow. Read \`.planning/\` state files to understand current project context.

- If the user's intent maps to one specific command, execute it directly.
- If it's ambiguous, ask one clarifying question to determine which command to use.
- For enterprise/governance tasks, prefer \`/zerovity-governance-check\`, \`/zerovity-maturity-gate\`, or \`/zerovity-audit-report\`.

*Type \`/zerovity-gtd\` in Copilot Chat to see this router.*
`;
}

/**
 * Write COMMANDS.md and the Copilot index prompt.
 * Called from install-claude.js and install-vscode.js after commands are generated.
 * @param {string} commandsDir
 * @param {object} outputDirs
 * @param {string} [outputDirs.projectRoot]   — write COMMANDS.md here
 * @param {string} [outputDirs.copilotPrompts] — write zerovity-gtd.prompt.md here
 */
function writeCommandsIndex(commandsDir, outputDirs) {
  if (outputDirs.projectRoot) {
    const md = generateCommandsIndex(commandsDir);
    fs.writeFileSync(path.join(outputDirs.projectRoot, 'COMMANDS.md'), md, 'utf8');
  }

  if (outputDirs.copilotPrompts) {
    fs.mkdirSync(outputDirs.copilotPrompts, { recursive: true });
    const prompt = generateCopilotCommandsIndex(commandsDir);
    // Named "zerovity-gtd" — users type /zerovity-gtd in Copilot Chat for the command router
    fs.writeFileSync(path.join(outputDirs.copilotPrompts, 'zerovity-gtd.prompt.md'), prompt, 'utf8');
  }
}

module.exports = { writeCommandsIndex, generateCommandsIndex, generateCopilotCommandsIndex, listCommands };
