'use strict';

const assert = require('assert');
const {
  parseCommandFile,
  tozerovityAlias,
  toCopilotPrompt,
  toCursorCommand,
} = require('../../src/generate-commands');

// ─── Fixtures ─────────────────────────────────────────────────────────────────

// Source command files are named zerovity:<slug>; the converters derive the slug from that.
const NEW_PROJECT = `---
name: zerovity:new-project
description: Initialize a new project with deep context gathering and PROJECT.md
argument-hint: "[--auto]"
allowed-tools:
  - Read
  - Bash
  - Write
  - Task
  - AskUserQuestion
---
<context>
**Flags:**
- \`--auto\` — Automatic mode.
</context>

<objective>
Initialize a new project through unified flow: questioning → research → requirements → roadmap.
</objective>

<execution_context>
@~/.claude/get-things-done/workflows/new-project.md
</execution_context>

<process>
Execute the new-project workflow from @~/.claude/get-things-done/workflows/new-project.md end-to-end.
Preserve all workflow gates.
</process>
`;

const NO_HINT = `---
name: zerovity:next
description: Automatically advance to the next logical step
allowed-tools:
  - Read
  - Bash
---
<objective>
Detect the current project state and invoke the next logical workflow step.
</objective>

<process>
Execute the next workflow from @~/.claude/get-things-done/workflows/next.md end-to-end.
</process>
`;

const NO_FRONTMATTER = `# Some doc without frontmatter`;

// ─── Tests ────────────────────────────────────────────────────────────────────

// parseCommandFile — full command
{
  const parsed = parseCommandFile(NEW_PROJECT);
  assert.strictEqual(parsed.name, 'zerovity:new-project');
  assert.strictEqual(parsed.description, 'Initialize a new project with deep context gathering and PROJECT.md');
  assert.strictEqual(parsed.argumentHint, '[--auto]');
  assert.deepStrictEqual(parsed.allowedTools, ['Read', 'Bash', 'Write', 'Task', 'AskUserQuestion']);
  assert.ok(parsed.objective.includes('Initialize a new project'));
  assert.ok(parsed.contextBlock.includes('--auto'));
  console.log('✓ parseCommandFile — full command');
}

// parseCommandFile — no argument-hint
{
  const parsed = parseCommandFile(NO_HINT);
  assert.strictEqual(parsed.name, 'zerovity:next');
  assert.strictEqual(parsed.argumentHint, '');
  console.log('✓ parseCommandFile — no argument-hint');
}

// parseCommandFile — no frontmatter returns empty name
{
  const parsed = parseCommandFile(NO_FRONTMATTER);
  assert.strictEqual(parsed.name, '');
  console.log('✓ parseCommandFile — no frontmatter → empty name');
}

// tozerovityAlias — name conversion (slug only, no doubled prefix)
{
  const parsed = parseCommandFile(NEW_PROJECT);
  const out = tozerovityAlias(parsed);
  assert.ok(out.includes('name: zerovity:new-project'), 'should be zerovity:new-project');
  assert.ok(!out.includes('name: zerovity:zerovity'), 'prefix must not be doubled');
  assert.ok(out.includes('[Zerovity]'), 'description should have Zerovity prefix');
  assert.ok(out.includes('argument-hint:'), 'should preserve argument-hint');
  assert.ok(out.includes('allowed-tools:'), 'should preserve allowed-tools');
  console.log('✓ tozerovityAlias — name is zerovity:<slug>');
}

// tozerovityAlias — no hint command
{
  const parsed = parseCommandFile(NO_HINT);
  const out = tozerovityAlias(parsed);
  assert.ok(out.includes('name: zerovity:next'), 'should be zerovity:next');
  assert.ok(!out.includes('argument-hint:'), 'should not add empty argument-hint');
  console.log('✓ tozerovityAlias — no argument-hint omitted');
}

// toCopilotPrompt — format
{
  const parsed = parseCommandFile(NEW_PROJECT);
  const out = toCopilotPrompt(parsed);
  assert.ok(out.startsWith('---'), 'should start with frontmatter');
  // VS Code prompt files use the `mode` field (ask|edit|agent). An invalid
  // `agent:` field leaves mode undefined → Copilot throws "reading 'bind'".
  assert.ok(/\nmode: agent\n/.test(out), 'should use mode: agent (VS Code prompt file spec)');
  assert.ok(!out.includes('agent: agent'), 'must NOT use the invalid agent: field');
  // Must NOT declare a tools list — tool names vary by Copilot version and an
  // unregistered tool (e.g. editFiles/findTestFiles on 0.48.x) makes Copilot
  // call .bind on undefined → "reading 'bind'". Omitting tools is version-proof.
  assert.ok(!/\ntools:\n/.test(out), 'must NOT emit a tools: frontmatter list');
  assert.ok(out.includes('[Zerovity]'), 'description should have Zerovity prefix');
  assert.ok(out.includes('## What this does'), 'should have objective section');
  assert.ok(out.includes('[--auto]'), 'should include usage hint');
  assert.ok(out.includes('/zerovity-new-project'), 'footer should reference /zerovity-<name> Copilot Chat command');
  // Workflow @references must be stripped — Copilot cannot resolve ~/.claude paths
  assert.ok(!out.includes('@~/.claude/'), 'should not contain @workflow references');
  console.log('✓ toCopilotPrompt — format and @reference stripping');
}

// toCursorCommand — format
{
  const parsed = parseCommandFile(NEW_PROJECT);
  const out = toCursorCommand(parsed);
  assert.ok(out.startsWith('---'), 'should start with frontmatter');
  assert.ok(out.includes('alwaysApply: false'), 'should have alwaysApply: false');
  assert.ok(out.includes('[Zerovity]'), 'description should have Zerovity prefix');
  assert.ok(out.includes('## How to invoke'), 'should have invocation section');
  assert.ok(out.includes('@.cursor/commands/zerovity/new-project.md'), 'should show correct @ path');
  assert.ok(!out.includes('@~/.claude/'), 'should not contain @workflow references');
  console.log('✓ toCursorCommand — format and @reference stripping');
}

// toCursorCommand — no hint in description when not present
{
  const parsed = parseCommandFile(NO_HINT);
  const out = toCursorCommand(parsed);
  assert.ok(out.includes('[Zerovity]'));
  assert.ok(!out.includes('undefined'), 'should not have undefined in output');
  console.log('✓ toCursorCommand — no argumentHint does not leave undefined');
}

console.log('\nAll generate-commands tests passed.');
