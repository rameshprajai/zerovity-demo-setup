#!/usr/bin/env node
/**
 * Zerovity Hook: spec-validator
 *
 * Trigger: pre_tool_use (filter: Bash)
 *
 * On `git commit` commands, check:
 * 1. If the changes are on a spec feature branch (###-feature-slug pattern)
 * 2. If so, verify the changes align with the spec's acceptance criteria
 * 3. Warn if committing without a passing spec review
 *
 * Non-blocking by default (warn only). Set ZEROVITY_STRICT_SPEC=1 to block.
 *
 * Blocking convention: write JSON `{ decision: "block", reason: "..." }` to
 * stdout and exit with code 2 (Claude Code / Cursor blocking signal).
 * Exit code 1 is a hook error and does NOT block, so it must not be used
 * for policy decisions.
 *
 * For every non-`git commit` Bash call this hook is a NO-OP (exit 0
 * immediately, no subprocess) — the earlier version ran `git rev-parse` on
 * every Bash call regardless of command.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const cwd = process.cwd();
const STRICT_MODE = process.env.ZEROVITY_STRICT_SPEC === '1';

function readFile(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } }
function warn(m) { process.stderr.write(`[Zerovity] WARN: ${m}\n`); }
function info(m) { process.stderr.write(`[Zerovity] ${m}\n`); }

/**
 * Block a tool call using Claude Code's convention: JSON on stdout + exit 2.
 * Exit 1 is a hook error and does NOT block, so we never use it here.
 */
function block(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `[Zerovity] BLOCKED: ${reason}` }));
  process.exit(2);
}

function getCurrentBranch() {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { cwd, encoding: 'utf8' }).trim();
  } catch { return null; }
}

function getSpecIdFromBranch(branch) {
  // Match: 001-feature-slug, 042-user-auth, etc.
  const match = branch.match(/^(\d{3})-(.+)$/);
  return match ? match[0] : null;
}

/**
 * True when the Bash command being invoked is a `git commit` (possibly with
 * a leading `sudo`, `env VAR=x`, or path prefix). Anything else is skipped so
 * unrelated Bash calls (ls, cat, npm run, …) don't pay for a git subprocess.
 */
function isGitCommit(command) {
  if (!command || typeof command !== 'string') return false;
  // Strip leading sudo / env-var assignments / path
  const stripped = command
    .replace(/^\s*sudo\s+/, '')
    .replace(/^(?:[A-Z_][A-Z0-9_]*=\S+\s+)+/i, '')
    .trim();
  // Accepts: `git commit …`, `/usr/bin/git commit …`, `git.exe commit …`
  return /(?:^|[\/\\])git(?:\.exe)?\s+commit(?:\s|$)/.test(stripped);
}

function checkSpec(specId) {
  const specPath = path.join(cwd, 'specs', specId, 'spec.md');
  const reviewPath = path.join(cwd, 'specs', specId, 'review.md');

  if (!fs.existsSync(specPath)) {
    warn(`Branch '${specId}' looks like a spec branch but no spec found at specs/${specId}/spec.md`);
    warn('Run /zerovity:spec to create the spec.');
    return;
  }

  const specContent = readFile(specPath);

  // Check spec status
  const statusMatch = specContent.match(/\*\*Status\*\*:\s*(.+)/);
  const status = statusMatch ? statusMatch[1].trim() : 'Draft';

  if (status === 'Draft') {
    warn(`Spec at specs/${specId}/spec.md is still in Draft status.`);
    warn('Run /zerovity:spec-review to validate it before implementing.');
    if (STRICT_MODE) block('Cannot commit — spec not reviewed. Set ZEROVITY_STRICT_SPEC=0 to bypass.');
    return;
  }

  // Check if review exists
  if (!fs.existsSync(reviewPath)) {
    warn(`No spec review found at specs/${specId}/review.md`);
    warn('Run /zerovity:spec-review to validate the spec.');
    if (STRICT_MODE) block('Cannot commit — no spec review. Set ZEROVITY_STRICT_SPEC=0 to bypass.');
    return;
  }

  // Check review verdict
  const reviewContent = readFile(reviewPath);
  const verdictMatch = reviewContent.match(/Verdict:\s*(.+)/);
  const verdict = verdictMatch ? verdictMatch[1].trim() : '';

  if (verdict.includes('BLOCKED') || verdict.includes('NEEDS REVISION')) {
    const msg = `Spec review shows: ${verdict} — resolve blockers before committing.`;
    if (STRICT_MODE) block(msg);
    else warn(msg);
    return;
  }

  info(`Spec check passed for ${specId} — spec is reviewed and ${verdict || 'approved'}.`);
}

// ── Main ─────────────────────────────────────────────────────────────────────
// Read the hook payload from stdin; only act on `git commit` Bash calls.
let inputData = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { inputData += chunk; });
process.stdin.on('end', () => {
  let hookInput = {};
  try {
    hookInput = JSON.parse(inputData);
  } catch (_) {
    // Malformed hook input — never block on hook error.
    process.exit(0);
  }

  if (hookInput.tool_name !== 'Bash' || !hookInput.tool_input) {
    process.exit(0);
  }

  const command = hookInput.tool_input.command || '';
  if (!isGitCommit(command)) {
    // Not a commit — cheap no-op, do NOT run any git subprocess.
    process.exit(0);
  }

  try {
    const branch = getCurrentBranch();
    if (!branch) {
      info('spec-validator: could not determine branch, skipping check.');
      process.exit(0);
    }

    const specId = getSpecIdFromBranch(branch);
    if (specId) {
      checkSpec(specId);
    }
    // Not a spec branch — no check needed
    process.exit(0);
  } catch (e) {
    process.stderr.write(`[Zerovity] spec-validator hook error: ${e.message}\n`);
    process.exit(0); // Never block on hook errors
  }
});

// If stdin closes without data (e.g. Kiro shell invocation with no payload),
// still terminate cleanly.
process.stdin.on('error', () => process.exit(0));
