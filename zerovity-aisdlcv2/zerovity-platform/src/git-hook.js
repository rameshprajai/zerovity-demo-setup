'use strict';

/**
 * git-hook.js
 *
 * Keeps the codebase knowledge graph current on EVERY platform by adding a small
 * managed block to .git/hooks/post-commit. Tools without a hook system
 * (Copilot, Codex, OpenCode, Gemini, Antigravity) cannot refresh the graph at the
 * end of a session; a commit is the one event they all share.
 *
 * Safety:
 *   - never overwrites a hook we did not write: our block is appended between
 *     markers, and removed again by marker on uninstall
 *   - leaves hooks written for another interpreter (node, python, ...) alone
 *   - does nothing outside a plain git checkout (.git must be a directory)
 *   - the block is a no-op when Zerovity or node is missing, and runs in the
 *     background so a commit is never slowed down or blocked
 */

const fs = require('fs');
const path = require('path');

const BEGIN = '# >>> zerovity graph refresh (managed - do not edit) >>>';
const END = '# <<< zerovity graph refresh <<<';

const BLOCK = [
  BEGIN,
  'if [ -f .zerovity/hooks/hook-runner.js ] && command -v node >/dev/null 2>&1; then',
  '  (node .zerovity/hooks/hook-runner.js graph-update >/dev/null 2>&1 &)',
  'fi',
  END,
].join('\n');

const BLOCK_RE = new RegExp(`\\n?${escapeRe(BEGIN)}[\\s\\S]*?${escapeRe(END)}\\n?`, 'g');

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hookPath(targetDir, name = 'post-commit') {
  const gitDir = path.join(targetDir, '.git');
  try {
    if (!fs.statSync(gitDir).isDirectory()) return null;
  } catch (_) { return null; }
  return path.join(gitDir, 'hooks', name);
}

// ── Secret scan on commit ─────────────────────────────────────────────────────
// Tools without a hook system (Copilot, Codex, Gemini, Antigravity) cannot be stopped from writing
// a hardcoded credential at edit time. A commit is the one event every tool shares, so staged
// files are scanned there. Only secrets block: invariants stay agent-enforced (a false positive
// in a catalog rule should not stop a developer's commit). Bypass once with ZEROVITY_SKIP_HOOKS=1.
const SECRETS_BEGIN = '# >>> zerovity secret scan (managed - do not edit) >>>';
const SECRETS_END = '# <<< zerovity secret scan <<<';
const SECRETS_BLOCK = [
  SECRETS_BEGIN,
  'if [ -z "$ZEROVITY_SKIP_HOOKS" ] && [ -f .zerovity/hooks/hook-runner.js ] && command -v node >/dev/null 2>&1; then',
  '  node .zerovity/hooks/hook-runner.js secrets --staged || {',
  '    echo "[Zerovity] Commit blocked: staged files contain what looks like a hardcoded secret." >&2',
  '    echo "[Zerovity] Move it to an environment variable, or bypass once with ZEROVITY_SKIP_HOOKS=1 git commit ..." >&2',
  '    exit 1',
  '  }',
  'fi',
  SECRETS_END,
].join('\n');
const SECRETS_RE = new RegExp(`\\n?${escapeRe(SECRETS_BEGIN)}[\\s\\S]*?${escapeRe(SECRETS_END)}\\n?`, 'g');

/** Add/refresh a managed block in a git hook file without disturbing the rest of it. */
function upsertBlock(file, block, blockRe) {
  let existing = null;
  try { existing = fs.readFileSync(file, 'utf8'); } catch (_) { /* no hook yet */ }
  let next;
  if (existing === null) {
    next = `#!/bin/sh\n${block}\n`;
  } else {
    if (!isShellHook(existing)) return { status: 'skipped', reason: `existing ${path.basename(file)} hook is not a shell script` };
    const without = existing.replace(blockRe, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
    const shebangOnly = /^#!.*$/.test(without) && !without.includes('\n');
    const sep = !without ? '' : shebangOnly ? '\n' : '\n\n';
    next = `${without}${sep}${block}\n`;
    if (next === existing) return { status: 'unchanged' };
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next, 'utf8');
    try { fs.chmodSync(file, 0o755); } catch (_) { /* not meaningful on Windows */ }
  } catch (e) {
    return { status: 'skipped', reason: e.message };
  }
  return { status: existing === null ? 'created' : 'updated' };
}

function removeBlock(file, begin, blockRe) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return false; }
  if (!text.includes(begin)) return false;
  const rest = text.replace(blockRe, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  try {
    if (!rest || /^#!.*$/.test(rest) && rest.split(/\r?\n/).length === 1) fs.unlinkSync(file);
    else fs.writeFileSync(file, rest + '\n', 'utf8');
  } catch (_) { return false; }
  return true;
}

/** @returns {{ status: 'created'|'updated'|'unchanged'|'skipped', reason?: string }} */
function installSecretsGitHook(targetDir) {
  const file = hookPath(targetDir, 'pre-commit');
  if (!file) return { status: 'skipped', reason: 'not a git checkout' };
  return upsertBlock(file, SECRETS_BLOCK, SECRETS_RE);
}

function removeSecretsGitHook(targetDir) {
  const file = hookPath(targetDir, 'pre-commit');
  return file ? removeBlock(file, SECRETS_BEGIN, SECRETS_RE) : false;
}

/** True for an empty file or a shell shebang; false for another interpreter. */
function isShellHook(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  if (!first.startsWith('#!')) return true;
  return /\b(sh|bash|dash|zsh)\b/.test(first);
}

/**
 * @param {string} targetDir
 * @returns {{ status: 'created'|'updated'|'unchanged'|'skipped', reason?: string }}
 */
function installGraphGitHook(targetDir) {
  const file = hookPath(targetDir);
  if (!file) return { status: 'skipped', reason: 'not a git checkout' };

  let existing = null;
  try { existing = fs.readFileSync(file, 'utf8'); } catch (_) { /* no hook yet */ }

  let next;
  if (existing === null) {
    next = `#!/bin/sh\n${BLOCK}\n`;
  } else {
    if (!isShellHook(existing)) return { status: 'skipped', reason: 'existing post-commit hook is not a shell script' };
    const without = existing.replace(BLOCK_RE, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
    // Same layout as a freshly created file when only the shebang remains.
    const shebangOnly = /^#!.*$/.test(without) && !without.includes('\n');
    const sep = !without ? '' : shebangOnly ? '\n' : '\n\n';
    next = `${without}${sep}${BLOCK}\n`;
    if (next === existing) return { status: 'unchanged' };
  }

  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next, 'utf8');
    try { fs.chmodSync(file, 0o755); } catch (_) { /* not meaningful on Windows */ }
  } catch (e) {
    return { status: 'skipped', reason: e.message };
  }
  return { status: existing === null ? 'created' : 'updated' };
}

/**
 * Remove our block; delete the hook file only if nothing else is left in it.
 * @param {string} targetDir
 * @returns {boolean} whether anything was removed
 */
function removeGraphGitHook(targetDir) {
  const file = hookPath(targetDir);
  if (!file) return false;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return false; }
  if (!text.includes(BEGIN)) return false;

  const rest = text.replace(BLOCK_RE, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  try {
    if (!rest || /^#!.*$/.test(rest) && rest.split(/\r?\n/).length === 1) fs.unlinkSync(file);
    else fs.writeFileSync(file, rest + '\n', 'utf8');
  } catch (_) { return false; }
  return true;
}

module.exports = {
  installGraphGitHook, removeGraphGitHook, installSecretsGitHook, removeSecretsGitHook,
  BEGIN, END, SECRETS_BEGIN, SECRETS_END,
};
