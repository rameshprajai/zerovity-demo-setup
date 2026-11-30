'use strict';

/**
 * git post-commit graph refresh: created safely, merged into existing shell
 * hooks, idempotent, never touches other interpreters, removed cleanly.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { installGraphGitHook, removeGraphGitHook, BEGIN, END } = require('../../src/git-hook');

console.log('\ngit-hook.test.js');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-githook-'));
  fs.mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
  return dir;
}
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
const hookFile = d => path.join(d, '.git', 'hooks', 'post-commit');
const count = (text, needle) => text.split(needle).length - 1;

// ── 1. Not a git checkout → nothing happens ──────────────────────────────────
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-nogit-'));
  assert.strictEqual(installGraphGitHook(dir).status, 'skipped');
  assert.strictEqual(removeGraphGitHook(dir), false);
  // A worktree/submodule has a .git FILE, not a directory.
  fs.writeFileSync(path.join(dir, '.git'), 'gitdir: elsewhere', 'utf8');
  assert.strictEqual(installGraphGitHook(dir).status, 'skipped');
  cleanup(dir);
  console.log('  ✓ skipped outside a plain git checkout');
}

// ── 2. Fresh repo: created, idempotent, removed ──────────────────────────────
{
  const dir = repo();
  assert.strictEqual(installGraphGitHook(dir).status, 'created');
  const text = fs.readFileSync(hookFile(dir), 'utf8');
  assert.ok(text.startsWith('#!/bin/sh\n'), 'shebang first');
  assert.ok(text.includes('hook-runner.js graph-update'), 'runs the graph refresh');
  assert.ok(text.includes('command -v node'), 'guards against a missing node');
  assert.strictEqual(installGraphGitHook(dir).status, 'unchanged', 'second run changes nothing');
  assert.strictEqual(count(fs.readFileSync(hookFile(dir), 'utf8'), BEGIN), 1);

  assert.strictEqual(removeGraphGitHook(dir), true);
  assert.ok(!fs.existsSync(hookFile(dir)), 'a hook we created alone is deleted on removal');
  assert.strictEqual(removeGraphGitHook(dir), false, 'removal is idempotent');
  cleanup(dir);
  console.log('  ✓ created once, idempotent, deleted on removal');
}

// ── 3. Existing shell hook: block appended, original preserved ───────────────
{
  const dir = repo();
  const original = '#!/bin/bash\necho "user hook"\nrun-lint\n';
  fs.writeFileSync(hookFile(dir), original, 'utf8');
  assert.strictEqual(installGraphGitHook(dir).status, 'updated');
  const merged = fs.readFileSync(hookFile(dir), 'utf8');
  assert.ok(merged.startsWith(original.trimEnd()), 'user content kept verbatim at the top');
  assert.ok(merged.includes(BEGIN) && merged.includes(END));
  assert.strictEqual(installGraphGitHook(dir).status, 'unchanged');

  assert.strictEqual(removeGraphGitHook(dir), true);
  assert.strictEqual(fs.readFileSync(hookFile(dir), 'utf8'), original, 'user hook restored exactly');
  cleanup(dir);
  console.log('  ✓ appended to an existing shell hook and removed without a trace');
}

// ── 4. Hook for another interpreter is never touched ─────────────────────────
{
  const dir = repo();
  const py = '#!/usr/bin/env python3\nprint("hi")\n';
  fs.writeFileSync(hookFile(dir), py, 'utf8');
  const r = installGraphGitHook(dir);
  assert.strictEqual(r.status, 'skipped');
  assert.strictEqual(fs.readFileSync(hookFile(dir), 'utf8'), py);
  assert.strictEqual(removeGraphGitHook(dir), false);
  cleanup(dir);
  console.log('  ✓ non-shell hooks are left alone');
}

// ── 6. Pre-commit secret scan (tools with no hook system) ─────────────────────
{
  const { installSecretsGitHook, removeSecretsGitHook, SECRETS_BEGIN } = require('../../src/git-hook');
  const pre = d => path.join(d, '.git', 'hooks', 'pre-commit');

  const dir = repo();
  assert.strictEqual(installSecretsGitHook(dir).status, 'created');
  const text = fs.readFileSync(pre(dir), 'utf8');
  assert.ok(text.includes('hook-runner.js secrets --staged'), 'scans the staged files');
  assert.ok(text.includes('exit 1'), 'blocks the commit when a secret is found');
  assert.ok(text.includes('ZEROVITY_SKIP_HOOKS'), 'documented one-shot bypass');
  assert.ok(text.includes('command -v node'), 'no-op when node is missing');
  assert.strictEqual(installSecretsGitHook(dir).status, 'unchanged', 'idempotent');
  assert.ok(!fs.existsSync(hookFile(dir)), 'does not create the post-commit hook');

  // Coexists with a user's own pre-commit hook; removal restores it exactly.
  const own = '#!/bin/sh\nnpx lint-staged\n';
  fs.writeFileSync(pre(dir), own, 'utf8');
  assert.strictEqual(installSecretsGitHook(dir).status, 'updated');
  const merged = fs.readFileSync(pre(dir), 'utf8');
  assert.ok(merged.startsWith(own.trimEnd()) && count(merged, SECRETS_BEGIN) === 1, 'user hook kept, one block');
  assert.strictEqual(removeSecretsGitHook(dir), true);
  assert.strictEqual(fs.readFileSync(pre(dir), 'utf8').trim(), own.trim(), 'user hook restored');

  // A hook in another language is never touched.
  fs.writeFileSync(pre(dir), '#!/usr/bin/env python3\nprint(1)\n', 'utf8');
  assert.strictEqual(installSecretsGitHook(dir).status, 'skipped');
  assert.strictEqual(installSecretsGitHook(fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-nogit2-'))).status, 'skipped', 'not a git checkout');
  cleanup(dir);
  console.log('  ✓ pre-commit secret scan: created, idempotent, coexists with user hooks, removed cleanly');
}

console.log('  All git-hook tests passed.\n');
