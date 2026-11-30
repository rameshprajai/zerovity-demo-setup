#!/usr/bin/env node
'use strict';

/**
 * lint-references.js
 * -------------------
 * Reference-integrity linter for the Zerovity platform.
 *
 * Enforces:
 *  1. Every `@references/<path>` include in workflows, agents, commands, and
 *     templates resolves to an existing file.
 *  2. Every `subagent_type="<name>"` appears in the canonical
 *     `get-things-done/references/agent-registry.md`.
 *  3. Soft size caps (warnings only) on workflow files and SKILL.md files —
 *     helps track token-efficiency debt without failing the build.
 *
 * Exit codes:
 *   0  — no errors (warnings allowed)
 *   1  — one or more errors (unresolved @-include, unknown subagent_type)
 *
 * Run:
 *   node scripts/lint-references.js
 *   node scripts/lint-references.js --strict   # warnings also fail
 *
 * Add-only: this script never modifies files.
 */

const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.join(__dirname, '..');
const GTD_DIR = path.join(PKG_ROOT, 'get-things-done');
const TEMPLATES_DIR = path.join(PKG_ROOT, 'templates');
const REFERENCES_DIR = path.join(GTD_DIR, 'references');

// Soft caps — warnings, not errors. Track token-debt over time.
const SOFT_CAPS = {
  workflow: 500,     // lines
  skill: 200,        // lines for SKILL.md
  agentTemplate: 300 // lines for templates/agents/*.md
};

const STRICT = process.argv.includes('--strict');

let errors = 0;
let warnings = 0;

function err(msg) { errors++; process.stderr.write(`[error] ${msg}\n`); }
function warn(msg) { warnings++; process.stderr.write(`[warn]  ${msg}\n`); }
function info(msg) { process.stdout.write(`${msg}\n`); }

// ─── Discover files ─────────────────────────────────────────────────────────
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

const workflowFiles = walk(path.join(GTD_DIR, 'workflows')).filter(f => f.endsWith('.md'));
const agentFiles = [
  ...walk(path.join(GTD_DIR, 'agents')),
  ...walk(path.join(TEMPLATES_DIR, 'agents')),
].filter(f => f.endsWith('.md'));
const commandFiles = walk(path.join(GTD_DIR, 'commands')).filter(f => f.endsWith('.md'));
const skillFiles = walk(path.join(TEMPLATES_DIR, 'skills'))
  .filter(f => path.basename(f) === 'SKILL.md');
const referenceFiles = walk(REFERENCES_DIR).filter(f => f.endsWith('.md'));

info(`Discovered: ${workflowFiles.length} workflows, ${agentFiles.length} agents, ` +
  `${commandFiles.length} commands, ${skillFiles.length} skills, ${referenceFiles.length} references.`);

// ─── Build agent registry ───────────────────────────────────────────────────
function parseAgentRegistry() {
  const registryPath = path.join(REFERENCES_DIR, 'agent-registry.md');
  if (!fs.existsSync(registryPath)) {
    err(`agent-registry.md missing at ${registryPath}`);
    return new Set();
  }
  const body = fs.readFileSync(registryPath, 'utf8');
  const names = new Set();
  // Bullet list entries like: `- \`zerovity-planner\` — description`
  //                       or: `- \`planner\`, \`architect\`, …`
  const re = /`([a-z][a-z0-9-]{2,})`/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    const name = m[1];
    // Skip filenames or shell commands mistakenly wrapped in backticks
    if (name.endsWith('.md') || name.endsWith('.js') || name.includes('/')) continue;
    if (name === 'general-purpose' || name === 'browser_subagent' || name === 'Explore' || name === 'Task') continue;
    names.add(name);
  }
  return names;
}

const knownAgents = parseAgentRegistry();
info(`Agent registry: ${knownAgents.size} unique agents.`);

// ─── Check 1: @references/... resolution ────────────────────────────────────
function checkReferenceIncludes() {
  const AT_REF_RE = /@references\/([a-zA-Z0-9_\-\/.]+\.md)/g;
  const HOMEDIR_REF_RE = /@~\/\.claude\/get-things-done\/references\/([a-zA-Z0-9_\-\/.]+\.md)/g;
  let checked = 0;
  const allFiles = [...workflowFiles, ...agentFiles, ...commandFiles];
  for (const file of allFiles) {
    const body = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = AT_REF_RE.exec(body)) !== null) {
      checked++;
      const target = path.join(REFERENCES_DIR, m[1]);
      if (!fs.existsSync(target)) {
        err(`${path.relative(PKG_ROOT, file)}: unresolved @references/${m[1]}`);
      }
    }
    AT_REF_RE.lastIndex = 0;
    while ((m = HOMEDIR_REF_RE.exec(body)) !== null) {
      checked++;
      const target = path.join(REFERENCES_DIR, m[1]);
      if (!fs.existsSync(target)) {
        err(`${path.relative(PKG_ROOT, file)}: unresolved @~/.claude/get-things-done/references/${m[1]}`);
      }
    }
    HOMEDIR_REF_RE.lastIndex = 0;
  }
  info(`Reference-include check: ${checked} @-includes verified.`);
}

// ─── Check 2: subagent_type="..." known ─────────────────────────────────────
function checkSubagentTypes() {
  const SUBAGENT_RE = /subagent_type\s*[=:]\s*["']([a-z][a-z0-9-]+)["']/g;
  let checked = 0;
  const unknown = new Map(); // agent name → list of files
  for (const file of workflowFiles) {
    const body = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = SUBAGENT_RE.exec(body)) !== null) {
      checked++;
      const name = m[1];
      if (name === 'general-purpose') {
        warn(`${path.relative(PKG_ROOT, file)}: uses subagent_type="general-purpose" — should use a specific zerovity-* agent (see agent-registry.md)`);
        continue;
      }
      if (!knownAgents.has(name)) {
        if (!unknown.has(name)) unknown.set(name, []);
        unknown.get(name).push(path.relative(PKG_ROOT, file));
      }
    }
  }
  for (const [name, files] of unknown) {
    err(`Unknown subagent_type "${name}" referenced in: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` (+${files.length - 5} more)` : ''}`);
  }
  info(`Subagent-type check: ${checked} subagent_type references verified.`);
}

// ─── Check 3: soft size caps ────────────────────────────────────────────────
function countLines(file) {
  return fs.readFileSync(file, 'utf8').split('\n').length;
}

function checkSizeCaps() {
  for (const file of workflowFiles) {
    const lines = countLines(file);
    if (lines > SOFT_CAPS.workflow) {
      warn(`${path.relative(PKG_ROOT, file)}: ${lines} lines (cap ${SOFT_CAPS.workflow}) — consider extracting to references/`);
    }
  }
  for (const file of skillFiles) {
    const lines = countLines(file);
    if (lines > SOFT_CAPS.skill) {
      warn(`${path.relative(PKG_ROOT, file)}: SKILL.md is ${lines} lines (cap ${SOFT_CAPS.skill}) — should be an index with references/ for examples`);
    }
  }
  const templateAgents = agentFiles.filter(f => f.includes(path.join('templates', 'agents')));
  for (const file of templateAgents) {
    const lines = countLines(file);
    if (lines > SOFT_CAPS.agentTemplate) {
      warn(`${path.relative(PKG_ROOT, file)}: template agent is ${lines} lines (cap ${SOFT_CAPS.agentTemplate})`);
    }
  }
}

// ─── Run all checks ─────────────────────────────────────────────────────────
checkReferenceIncludes();
checkSubagentTypes();
checkSizeCaps();

info(`\nSummary: ${errors} errors, ${warnings} warnings.`);

if (errors > 0) process.exit(1);
if (STRICT && warnings > 0) process.exit(1);
process.exit(0);
