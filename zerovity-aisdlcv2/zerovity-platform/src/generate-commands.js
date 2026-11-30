'use strict';

/**
 * generate-commands.js
 *
 * Converts Zerovity command files into equivalent formats for:
 *   - Claude Code /zerovity:* aliases
 *   - GitHub Copilot .prompt.md files (.github/prompts/)
 *   - Cursor MDC command files (.cursor/commands/zerovity/)
 *
 * Zero external dependencies — Node.js built-ins only.
 */

const fs = require('fs');
const path = require('path');
const { getPlatform, rewritePlatformPaths, PROJECT_ENGINE_DIR } = require('./platform-paths');

// ─── Parsers ──────────────────────────────────────────────────────────────────

/**
 * Parse a Zerovity command file into its components.
 *
 * Supports two source formats:
 *   - Structured: uses <objective>, <context>, <process> XML blocks (most files)
 *   - Flat: plain markdown body without XML blocks (graphify, intel, workstreams, thread, etc.)
 *     For flat files the entire body (after frontmatter) becomes the processBlock.
 *
 * @param {string} content — raw file content
 * @returns {{ name, description, argumentHint, allowedTools, objective, contextBlock, processBlock, raw }}
 */
function parseCommandFile(content) {
  // Normalize CRLF → LF so Windows-authored templates parse identically.
  // Without this, the frontmatter regex below never matches on CRLF files and
  // parsed.name comes back empty, causing generateAllCommands() to silently
  // skip the file.
  content = content.replace(/\r\n/g, '\n');

  // YAML frontmatter
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
  const frontmatter = fmMatch ? fmMatch[1] : '';

  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
  const hintMatch = frontmatter.match(/^argument-hint:\s*(.+)$/m);
  const toolsMatch = frontmatter.match(/^allowed-tools:\n((?:[ \t]+-[ \t]+.+\n?)+)/m);
  // Also support inline allowed-tools: Read, Bash, ...
  const toolsInlineMatch = !toolsMatch && frontmatter.match(/^allowed-tools:\s*(.+)$/m);

  const name = nameMatch ? nameMatch[1].trim() : '';
  const description = descMatch ? descMatch[1].trim().replace(/^["']|["']$/g, '') : '';
  const argumentHint = hintMatch ? hintMatch[1].trim().replace(/^["']|["']$/g, '') : '';
  const allowedTools = toolsMatch
    ? toolsMatch[1].split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean)
    : toolsInlineMatch
      ? toolsInlineMatch[1].split(',').map(t => t.trim()).filter(Boolean)
      : [];

  // XML-style blocks (structured format)
  const objectiveMatch = content.match(/<objective>([\s\S]*?)<\/objective>/);
  const contextMatch = content.match(/<context>([\s\S]*?)<\/context>/);
  const processMatch = content.match(/<process>([\s\S]*?)<\/process>/);
  // Reference/output-style commands (e.g. help) put their body in <output>.
  const outputMatch = content.match(/<output>([\s\S]*?)<\/output>/);

  // Flat format: no XML blocks — use full body after frontmatter as processBlock
  const hasXmlStructure = objectiveMatch || processMatch || contextMatch || outputMatch;
  const bodyContent = fmMatch ? content.slice(fmMatch[0].length).trim() : content.trim();

  return {
    name,
    description,
    argumentHint,
    allowedTools,
    objective: objectiveMatch ? objectiveMatch[1].trim() : description,
    contextBlock: contextMatch ? contextMatch[1].trim() : '',
    // Body precedence: <process>, then <output> (reference docs like help),
    // then the whole flat body when there is no XML structure at all.
    processBlock: processMatch
      ? processMatch[1].trim()
      : outputMatch
        ? outputMatch[1].trim()
        : (hasXmlStructure ? '' : bodyContent),
    raw: content,
  };
}

/**
 * Extract the short command slug from a full command name.
 * "zerovity:new-project" → "new-project"
 */
function slug(commandName) {
  return commandName.replace(/^zerovity:/, '');
}

/**
 * Title-case a slug for use in headings.
 * "plan-phase" → "Plan Phase"
 */
function titleCase(s) {
  return s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// ─── Generators ───────────────────────────────────────────────────────────────

// Commands that already exist as native /zerovity: entries in templates/commands/zerovity/.
// When generateAllCommands() converts Zerovity source commands to /zerovity: aliases, it skips
// any name listed here to avoid creating a duplicate that shadows the hand-authored version.
// Update this list whenever a new command is added to templates/commands/zerovity/.
const NATIVE_ZEROVITY_COMMANDS = new Set([
  'health', 'help', 'adr', 'audit-report', 'constitution', 'fine-tune',
  'knowledge-sync', 'learn', 'learn-arch', 'onboard-codebase', 'plan-spec',
  'plugin', 'tasks-from-spec', 'init-client', 'switch-client', 'add-tech',
  'governance-check', 'maturity-gate', 'spec', 'spec-review', 'do-mode2',
  'do-mode3', 'do-mode4', 'story-loop', 'bootstrap-e2e', 'well-architected-soln',
]);

/**
 * Generate a Claude Code /zerovity:* command from a parsed Zerovity command.
 */
function tozerovityAlias(parsed) {
  const name = slug(parsed.name);
  const hintLine = parsed.argumentHint ? `\nargument-hint: ${parsed.argumentHint}` : '';
  const toolsBlock = parsed.allowedTools.length
    ? `\nallowed-tools:\n${parsed.allowedTools.map(t => `  - ${t}`).join('\n')}`
    : '';

  // Preserve all execution_context and context sections from original
  const execCtxMatch = parsed.raw.match(/<execution_context>([\s\S]*?)<\/execution_context>/);
  const execCtx = execCtxMatch
    ? `\n<execution_context>${execCtxMatch[1]}</execution_context>\n`
    : '';

  const ctxBlock = parsed.contextBlock
    ? `\n<context>\n${parsed.contextBlock}\n</context>\n`
    : '';

  const fallbackProcess = `Execute the ${name} workflow from @~/.claude/commands/zerovity/${name}.md end-to-end.\nPreserve all workflow gates.`;

  return `---
name: zerovity:${name}
description: "[Zerovity] ${parsed.description}"${hintLine}${toolsBlock}
---
<objective>
${parsed.objective}
</objective>
${execCtx}${ctxBlock}
<process>
${parsed.processBlock || fallbackProcess}
</process>
`;
}

/**
 * Sanitize command body text for non-Claude-Code IDE output (Copilot, Cursor, etc.).
 * Removes or replaces Claude Code-specific syntax that doesn't translate to other tools.
 *
 * @param {string} text — process/context block content
 * @param {'copilot'|'cursor'} platform
 * @returns {string}
 */
function sanitizeForIde(text, platform) {
  let out = text;

  // Remove Claude Code "DO NOT READ THIS FILE" meta-instruction header
  out = out.replace(
    /\*\*STOP\s*--\s*DO NOT READ THIS FILE[^*]*\*\*\n*/g, ''
  );

  // Replace $ARGUMENTS variable with a usage note
  // Claude Code injects arguments here; for other IDEs the user includes them in their message
  out = out.replace(
    /\$ARGUMENTS/g,
    '[arguments from your message]'
  );

  // Helper: build a delegation note from a Task()/Agent() body string.
  // Supports both keyword-arg form (subagent_type="x") and object-literal form (subagent_type: "x").
  function delegationNote(body) {
    const typeMatch = body.match(/subagent_type\s*[=:]\s*["']([^"']+)["']/);
    const descMatch = body.match(/description\s*[=:]\s*["']([^"']+)["']/);
    const agentType = typeMatch ? typeMatch[1] : 'subagent';
    const desc = descMatch ? descMatch[1] : agentType;
    if (platform === 'copilot') {
      return `> **Delegate:** *${desc}* — attach \`#file:.github/agents/${agentType}.md\` to your Copilot Chat session with the prompt context above.`;
    }
    return `> **Delegate:** *${desc}* — reference \`@.cursor/agents/${agentType}.md\` in Cursor Composer with the prompt context above.`;
  }

  // Convert Task()/Agent() spawning calls to delegation instructions.
  //
  // Pass A — code blocks: replace any ``` block that contains an actual Task/Agent invocation.
  // Handles all formats: keyword-args (subagent_type="x"), object-literal ({subagent_type: "x"}),
  // params on same line, multi-line, and indented/blank-line forms.
  // A "real" invocation is detected by presence of subagent_type or prompt/description params.
  out = out.replace(
    /```[^\n]*\n([\s\S]*?)\n[ \t]*```/g,
    (match, body) => {
      if (!/(Task|Agent)\s*\(/.test(body)) return match;
      if (!/subagent_type\s*[=:]|prompt\s*[=:]["']|description\s*[=:]["']/.test(body)) return match;
      return delegationNote(body);
    }
  );

  // Pass B — bare prose: indented Task()/Agent() calls outside code fences.
  // Format: <indent>Task(\n  params...\n<indent>)  (supports both = and : param syntax)
  // Uses backreference to indent so it stops at the matching closing paren.
  out = out.replace(
    /^([ \t]+)(?:Task|Agent)\s*\(\n([\s\S]*?)^\1\)\s*$/gm,
    (match, _indent, body) => {
      if (!/(?:subagent_type|description|prompt)\s*[=:]/.test(body)) return match;
      return delegationNote(body);
    }
  );

  // Remove Skill() invocations (Claude Code-only) — replace with a note.
  // Handles positional Skill("name") and named-param Skill(skill="name", args="...").
  // Strips the zerovity: / zerovity- prefix from the skill name.
  out = out.replace(
    /Skill\(([^)]+)\)/g,
    (match, args) => {
      const namedMatch = args.match(/skill\s*=\s*["']([^"']+)["']/);
      const positionalMatch = args.match(/^\s*["']([^"']+)["']/);
      const rawName = namedMatch ? namedMatch[1] : (positionalMatch ? positionalMatch[1] : args.trim());
      const name = rawName.replace(/^zerovity[:-]/, '');
      return `[invoke the \`${name}\` workflow step]`;
    }
  );

  return out.trim();
}

// VS Code Copilot prompt-file notes:
//  - Execution is controlled by the `mode` frontmatter field (ask | edit | agent).
//    There is NO `agent` field — an unknown field leaves `mode` undefined and the
//    extension throws "Cannot read properties of undefined (reading 'bind')".
//  - We intentionally do NOT emit a `tools:` list. Tool names differ across
//    Copilot Chat versions (0.48.x has no editFiles/runCommands/findTestFiles),
//    and declaring an unregistered tool triggers the same `.bind`-on-undefined
//    crash. Omitting tools makes prompts work on every version.
// See: https://code.visualstudio.com/docs/copilot/customization/prompt-files

/**
 * Convert @~/.claude/get-things-done/ file references to #file: workspace-relative paths.
 * The Zerovity support files are copied to .github/prompts/zerovity/ during VS Code installation,
 * so Copilot can resolve them via the standard #file: syntax.
 *
 * @param {string} text
 * @returns {string}
 */
function convertGtdRefsToCopilot(text) {
  return text.replace(
    /@~\/\.claude\/get-things-done\/([\w\-./]+)/g,
    '#file:.github/prompts/zerovity/$1'
  );
}

/**
 * Generate a GitHub Copilot .prompt.md file from a parsed Zerovity command.
 * Output filename: zerovity-<name>.prompt.md — placed in .github/prompts/
 * VS Code auto-discovers that folder; type /zerovity-<name> in Copilot Chat to invoke.
 *
 * Frontmatter uses the `mode` field per VS Code prompt file specification:
 * https://code.visualstudio.com/docs/copilot/customization/prompt-files
 *
 * @~/.claude/get-things-done/ references are converted to #file:.github/prompts/zerovity/
 * paths (copied there by install-vscode.js) so Copilot can read them directly.
 */
function toCopilotPrompt(parsed) {
  const name = slug(parsed.name);
  const displayName = titleCase(name);
  const usageLine = parsed.argumentHint
    ? `\n**Usage:** \`${parsed.argumentHint}\`\n`
    : '';

  // Build #file: references from <execution_context> — these are the workflow/reference/template
  // files that Claude Code resolves via @~/.claude/ syntax. For Copilot, they're copied to
  // .github/prompts/zerovity/ and referenced with #file:.
  const execCtxMatch = parsed.raw.match(/<execution_context>([\s\S]*?)<\/execution_context>/);
  const filesSection = execCtxMatch
    ? `\n## Workflow files\n\n${convertGtdRefsToCopilot(execCtxMatch[1].trim())}\n`
    : '';

  // Process block: sanitize for Copilot, convert @refs, rewrite command refs
  const rawProcess = sanitizeForIde(
      convertGtdRefsToCopilot(parsed.processBlock)
        .replace(
          /Execute the (\S+) workflow from (#file:\S+) end-to-end\.?/g,
          'Execute the workflow defined in $2 end-to-end.'
        )
        .replace(/@~\/\.claude\/commands\/zerovity\/[^\s]+/g, ''),
      'copilot'
    );

  const fallbackProcess = `Read \`.planning/\` state files to understand current project state.\nThen execute the "${name}" Zerovity workflow: ${parsed.description.toLowerCase()}.`;

  const contextSection = parsed.contextBlock
    ? `\n## Context\n\n${sanitizeForIde(parsed.contextBlock, 'copilot')}\n`
    : '';

  // NOTE: we intentionally do NOT emit a `tools:` frontmatter list. Tool names
  // differ across Copilot Chat versions (e.g. 0.48.x has no `editFiles`/
  // `runCommands`/`findTestFiles`), and declaring a tool the installed version
  // doesn't register makes Copilot call `.bind` on an undefined handler →
  // "Cannot read properties of undefined (reading 'bind')". Omitting `tools`
  // makes the prompt version-proof: agent mode then grants all available tools.
  return `---
mode: agent
description: "[Zerovity] ${parsed.description}"
---
# Zerovity: ${displayName}
${usageLine}
## What this does

${sanitizeForIde(parsed.objective, 'copilot')}
${contextSection}${filesSection}
## Process

${rawProcess || fallbackProcess}

---
*Zerovity workflow command. Type \`/zerovity-${name}\` in Copilot Chat to invoke.*
`;
}

/**
 * Resolve @~/.claude/get-things-done/X/Y.md refs to actual file content from gtdDir.
 * Returns a map of { refPath → fileContent } for all refs found in text.
 * @param {string} text — raw content containing @~/.claude/ refs
 * @param {string} gtdDir — path to the get-things-done/ source directory
 * @returns {Map<string, string>}
 */
function resolveGtdRefs(text, gtdDir) {
  const resolved = new Map();
  if (!gtdDir || !fs.existsSync(gtdDir)) return resolved;
  const matches = text.matchAll(/@~\/\.claude\/get-things-done\/([\w\-./]+)/g);
  for (const m of matches) {
    const rel = m[1];
    const fullPath = path.join(gtdDir, rel);
    if (!resolved.has(rel) && fs.existsSync(fullPath)) {
      resolved.set(rel, fs.readFileSync(fullPath, 'utf8'));
    }
  }
  return resolved;
}

/**
 * Generate a Cursor MDC command file from a parsed Zerovity command.
 * Placed in .cursor/commands/zerovity/<name>.md
 * Users reference with @.cursor/commands/zerovity/<name>.md in Composer.
 *
 * When gtdDir is provided, primary workflow file content is inlined directly
 * so the command file is fully self-contained — Cursor cannot auto-resolve
 * nested @ references inside a file that was itself @-referenced.
 *
 * @param {object} parsed — from parseCommandFile
 * @param {object} [opts]
 * @param {string} [opts.gtdDir] — path to get-things-done/ for workflow inlining
 */
function toCursorCommand(parsed, opts) {
  const gtdDir = opts && opts.gtdDir;
  const name = slug(parsed.name);
  const usageLine = parsed.argumentHint
    ? `**Arguments:** \`${parsed.argumentHint}\``
    : '';

  // Resolve and inline @~/.claude/get-things-done/ references from execution_context
  const execCtxMatch = parsed.raw.match(/<execution_context>([\s\S]*?)<\/execution_context>/);
  const execRefs = execCtxMatch ? resolveGtdRefs(execCtxMatch[1], gtdDir) : new Map();

  // Build inlined workflow sections (primary workflow only to keep file size manageable)
  let inlinedWorkflow = '';
  if (execRefs.size > 0 && gtdDir) {
    // First ref is the primary workflow; inline it fully — self-contained for Cursor.
    // Remaining refs are listed so the user can explicitly @-reference them if needed.
    const entries = Array.from(execRefs.entries());
    const [primaryRel, primaryContent] = entries[0];
    const primaryName = path.basename(primaryRel, '.md');

    // Sanitize the inlined workflow: convert @~/.claude/ refs, rewrite command refs,
    // apply IDE sanitization ($ARGUMENTS, Task() spawning, DO NOT READ header).
    const sanitizedWorkflow = sanitizeForIde(
      primaryContent
          .replace(/@~\/\.claude\/get-things-done\/([\w\-./]+)/g, '.cursor/zerovity/$1')
          .replace(/@~\/\.claude\/commands\/zerovity\/[^\s]+/g, ''),
      'cursor'
    );

    inlinedWorkflow = `\n## Workflow: ${primaryName}\n\n${sanitizedWorkflow}\n`;

    if (entries.length > 1) {
      const others = entries.slice(1).map(([rel]) =>
        `- \`.cursor/zerovity/${rel}\` — add \`@${rel}\` to your Composer message for additional context`
      ).join('\n');
      inlinedWorkflow += `\n### Additional context files (reference explicitly if needed)\n\n${others}\n`;
    }
  }

  // Process block — for commands with a thin process stub, the workflow is inlined above.
  // For flat/self-contained commands the processBlock IS the full content.
  const processText = sanitizeForIde(
      parsed.processBlock
        // A workflow reference in the middle of a sentence ("steps of `@…/new-project.md`.") would
        // be left dangling by the strip below; point at the workflow that is inlined in this file.
        .replace(/`@~\/\.claude\/get-things-done\/[^\s`]+`/g, 'the workflow in this file')
        .replace(/@~\/\.claude\/get-things-done\/[^\s]+/g, '')
        .replace(/Execute the \S+ workflow from\s+end-to-end\.?/g, '')
        .replace(/@~\/\.claude\/commands\/zerovity\/[^\s]+/g, '')
        .trim(),
      'cursor'
    );

  const fallbackProcess = `Read \`.planning/\` state files to understand current project state.\nExecute the "${name}" workflow: ${parsed.description.toLowerCase()}.`;

  const contextSection = parsed.contextBlock
    ? `\n## Context\n\n${sanitizeForIde(parsed.contextBlock, 'cursor')}\n`
    : '';

  const cleanDesc = parsed.description;
  const cleanObjective = sanitizeForIde(parsed.objective, 'cursor');

  // For commands with inlined workflow, process stub is redundant — skip it
  const showProcess = !inlinedWorkflow || processText;

  return `---
description: "[Zerovity] ${cleanDesc}${parsed.argumentHint ? ' (' + parsed.argumentHint + ')' : ''}"
alwaysApply: false
---
# Zerovity: ${titleCase(name)}

${usageLine}

## What this does

${cleanObjective}
${contextSection}${inlinedWorkflow}${showProcess ? `\n## Process\n\n${processText || fallbackProcess}\n` : ''}
## How to invoke

In Cursor Composer, type:
\`\`\`
@.cursor/commands/zerovity/${name}.md ${parsed.argumentHint || ''}
\`\`\`
Then describe what you want or provide the required arguments.
`;
}

// ─── Platform adaptation ──────────────────────────────────────────────────────

/**
 * The Cursor and Copilot writers hard-code their own tool's paths. Other
 * platforms reuse those writers, so map the output onto the real target:
 *   - cursor writer  → any non-Cursor platform key (codex, opencode, kiro, ...)
 *   - copilot writer → 'copilot-cli' (VS Code keeps the default output)
 * For the writer's own platform (cursor / vscode) only leftover Claude-style paths are
 * mapped. With no platformKey the text is returned as-is.
 *
 * @param {string} text
 * @param {'cursor'|'copilot'} writer
 * @param {string} [platformKey]
 * @returns {string}
 */
function adaptForPlatform(text, writer, platformKey) {
  const p = getPlatform(platformKey);
  if (!p) return text;

  // The writers already target Cursor and VS Code; only the Claude-style paths that
  // survive inside the command/workflow text still need mapping.
  if ((writer === 'cursor' && platformKey === 'cursor') || (writer === 'copilot' && platformKey === 'vscode')) {
    return rewritePlatformPaths(text, platformKey);
  }

  if (writer === 'cursor' && platformKey !== 'cursor') {
    return rewritePlatformPaths(
      text
        .replace(/\.cursor\/zerovity\//g, `${PROJECT_ENGINE_DIR}/`)
        .replace(/\.cursor\/commands\/zerovity\//g, `${p.commandsDir}/`)
        .replace(/\.cursor\/agents\//g, `${p.agentsDir}/`)
        .replace(/In Cursor Composer/g, `In ${p.label}`),
      platformKey
    );
  }

  if (writer === 'copilot' && platformKey === 'copilot-cli') {
    return rewritePlatformPaths(
      text
        .replace(/#file:\.github\/prompts\/zerovity\//g, `#file:${PROJECT_ENGINE_DIR}/`)
        .replace(/#file:\.github\/agents\//g, `#file:${p.agentsDir}/`),
      platformKey
    );
  }

  return text;
}

// ─── Batch generator ──────────────────────────────────────────────────────────

/**
 * Convert all Zerovity command files into Claude Code, Copilot, and Cursor formats.
 *
 * @param {string} commandsDir — directory containing source command .md files
 * @param {object} outputDirs
 * @param {string} [outputDirs.zerovity]  — Claude Code zerovity commands dir
 * @param {string} [outputDirs.copilot] — Copilot prompts dir
 * @param {string} [outputDirs.cursor]  — Cursor commands dir
 * @param {object} [opts]
 * @param {string} [opts.gtdDir] — get-things-done/ root, enables workflow inlining in Cursor output
 * @returns {{ generated: number, skipped: number, names: string[] }}
 */
function generateAllCommands(commandsDir, outputDirs, opts) {
  if (!fs.existsSync(commandsDir)) {
    process.stderr.write(`[Zerovity] Zerovity commands source not found: ${commandsDir}\n`);
    return { generated: 0, skipped: 0, names: [] };
  }

  const files = fs.readdirSync(commandsDir)
    .filter(f => f.endsWith('.md'))
    .sort();

  let generated = 0;
  let skipped = 0;
  const names = [];

  for (const file of files) {
    const content = fs.readFileSync(path.join(commandsDir, file), 'utf8');
    const parsed = parseCommandFile(content);

    if (!parsed.name) {
      skipped++;
      continue;
    }

    const name = slug(parsed.name);

    // Skip commands that already exist as native /zerovity: entries — but ONLY when
    // generating from the GTD source (to avoid duplicating hand-authored zerovity
    // commands). When generating from the native zerovity source itself
    // (opts.nativeSource), these ARE the commands we want: non-Claude platforms
    // (Copilot, Cursor, Codex, …) have no raw copy, so they must be generated
    // here or commands like /zerovity-help would be missing entirely.
    if (!(opts && opts.nativeSource) && NATIVE_ZEROVITY_COMMANDS.has(name)) {
      skipped++;
      continue;
    }

    names.push(name);

    if (outputDirs.zerovity) {
      fs.mkdirSync(outputDirs.zerovity, { recursive: true });
      fs.writeFileSync(
        path.join(outputDirs.zerovity, file),
        tozerovityAlias(parsed),
        'utf8'
      );
    }

    if (outputDirs.copilot) {
      fs.mkdirSync(outputDirs.copilot, { recursive: true });
      // Prefix with zerovity- so every command is namespaced:
      // .github/prompts/zerovity-<name>.prompt.md → type /zerovity-<name> in Copilot Chat
      fs.writeFileSync(
        path.join(outputDirs.copilot, `zerovity-${name}.prompt.md`),
        adaptForPlatform(toCopilotPrompt(parsed), 'copilot', opts && opts.platformKey),
        'utf8'
      );
    }

    if (outputDirs.cursor) {
      fs.mkdirSync(outputDirs.cursor, { recursive: true });
      fs.writeFileSync(
        path.join(outputDirs.cursor, `${name}.md`),
        adaptForPlatform(toCursorCommand(parsed, opts), 'cursor', opts && opts.platformKey),
        'utf8'
      );
    }

    generated++;
  }

  return { generated, skipped, names };
}

module.exports = {
  parseCommandFile,
  convertGtdRefsToCopilot,
  tozerovityAlias,
  toCopilotPrompt,
  toCursorCommand,
  adaptForPlatform,
  generateAllCommands,
};
