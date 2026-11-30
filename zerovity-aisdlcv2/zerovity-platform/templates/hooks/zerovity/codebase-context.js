#!/usr/bin/env node
/**
 * Zerovity Hook: codebase-context
 *
 * Trigger: session_start
 *
 * Injects a small manifest of Zerovity session context at the start of every AI
 * session. The manifest tells agents what context is available and how to
 * reach it — it does NOT dump file contents into the LLM context.
 *
 * Older versions of this hook inlined the first 30 lines of every
 * .zerovity/knowledge/*.md file plus the first 20 lines of CONSTITUTION.md on
 * every session start. That could add ~1,000-1,500 tokens of always-loaded
 * context per session, most of which agents don't actually need until they
 * hit a specific decision point. Agents that need the content Read the file
 * on demand — the manifest below tells them exactly where to look.
 *
 * Safety: individual parses/reads are guarded so a single malformed file
 * (e.g. a hand-edited stack.json) can't blank out the entire manifest.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const cwd = process.cwd();
const knowledgeDir = path.join(cwd, '.zerovity', 'knowledge');
const stackPath = path.join(cwd, '.zerovity', 'stack.json');

function readFile(filePath) {
  try { return fs.readFileSync(filePath, 'utf8'); } catch { return null; }
}

function safeParseJson(str, fallback) {
  if (!str) return fallback;
  try { return JSON.parse(str); } catch { return fallback; }
}

function exists(filePath) {
  try { return fs.statSync(filePath).isFile(); } catch { return false; }
}

/**
 * Read only the first non-empty markdown heading of a file, so the manifest
 * can show *what* each knowledge file covers without dumping its contents.
 * Returns null if the file is missing or has no heading.
 */
function readFileTitle(filePath, maxScanLines = 5) {
  const body = readFile(filePath);
  if (!body) return null;
  const lines = body.split('\n', maxScanLines + 1);
  for (const line of lines) {
    const m = line.match(/^#{1,3}\s+(.+?)\s*$/);
    if (m) return m[1].trim();
  }
  return null;
}

function buildContextBlock() {
  const stack = safeParseJson(readFile(stackPath), {});
  const lines = ['## Zerovity Session Context\n'];

  // 1. Tech stack summary — small, always relevant, drives version constraint
  const hasStack = stack && Object.keys(stack).length > 0;
  if (hasStack) {
    lines.push('### Active Tech Stack');
    // The version the user chose. (Backend: language_version is the language's version;
    // runtime_version is the Node/JVM runtime and must not be shown as the language version.)
    // When none was pinned, say so - "latest" would invite features the project cannot use.
    const at = v => (v ? `@${v}` : ' (version not pinned)');
    if (stack.frontend?.framework) lines.push(`- Frontend: ${stack.frontend.framework}${at(stack.frontend.version)}`);
    if (stack.backend?.language) lines.push(`- Backend: ${stack.backend.language}${at(stack.backend.language_version)}${stack.backend.framework ? ` / ${stack.backend.framework}` : ''}`);
    if (stack.database?.primary) lines.push(`- Database: ${stack.database.primary}${at(stack.database.primary_version)}${stack.database.orm ? ` via ${stack.database.orm}` : ''}`);
    lines.push('');
    lines.push('**Version constraint**: use only features available in the versions above.');
    lines.push('');
  }

  // 2. Knowledge manifest — pointer + heading only, contents on demand
  const knowledgeFiles = [
    { file: 'code-patterns.md', label: 'Code Patterns' },
    { file: 'architecture.md',  label: 'Architecture' },
    { file: 'guidelines.md',    label: 'Guidelines' },
    { file: 'anti-patterns.md', label: 'Anti-Patterns (Avoid)' },
  ];
  const available = [];
  for (const { file, label } of knowledgeFiles) {
    const p = path.join(knowledgeDir, file);
    if (!exists(p)) continue;
    const title = readFileTitle(p) || label;
    available.push({ label, title, relPath: `.zerovity/knowledge/${file}` });
  }
  if (available.length > 0) {
    lines.push('### Knowledge Base (Read on demand)');
    for (const k of available) {
      lines.push(`- **${k.label}**: \`${k.relPath}\` — ${k.title}`);
    }
    lines.push('');
    lines.push('_Read the file when you hit a related decision — do NOT skip._');
    lines.push('');
  }

  // 3. Constitution pointer (non-negotiable principles)
  const constitutionCandidates = [
    path.join(cwd, '.zerovity', 'CONSTITUTION.md'),
    path.join(cwd, 'docs', 'CONSTITUTION.md'),
  ];
  const constitutionPath = constitutionCandidates.find(exists);
  if (constitutionPath) {
    const rel = path.relative(cwd, constitutionPath).replace(/\\/g, '/');
    lines.push('### Constitution (Non-negotiable)');
    lines.push(`\`${rel}\` — Read fully before any non-trivial edit or architectural decision.`);
    lines.push('');
  }

  // 4. Active spec pointer
  const planningConfig = safeParseJson(readFile(path.join(cwd, '.planning', 'config.json')), {});
  if (planningConfig.active_spec) {
    lines.push(`### Active Feature Spec: ${planningConfig.active_spec}`);
    lines.push(`- Spec: \`${planningConfig.spec_path || `specs/${planningConfig.active_spec}/spec.md`}\``);
    lines.push(`- Plan: \`${planningConfig.plan_path || `specs/${planningConfig.active_spec}/plan.md`}\``);
    lines.push('');
  }

  // 5. Codebase map pointer (from /zerovity:map-codebase, if present)
  const codebaseMapDir = path.join(cwd, '.planning', 'codebase');
  if (exists(path.join(codebaseMapDir, 'STACK.md')) || exists(path.join(codebaseMapDir, 'FLOWS.md'))) {
    lines.push('### Codebase Map');
    lines.push('`.planning/codebase/` — STACK, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, INTEGRATIONS, CONCERNS, FLOWS. Read the relevant doc for the task at hand.');
    lines.push('');
  }

  lines.push('---');
  lines.push('Refresh: `/zerovity:learn` · Fine-tune: `/zerovity:fine-tune` · Sync: `/zerovity:knowledge-sync`');

  return lines.join('\n');
}

// Output context to stdout — Claude Code injects this at session start
try {
  const context = buildContextBlock();
  process.stdout.write(context + '\n');
} catch (e) {
  process.stderr.write(`[Zerovity] codebase-context hook error: ${e.message}\n`);
}
