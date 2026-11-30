'use strict';

/**
 * A project whose package.json says "type": "module" makes Node load every .js file as ESM, so a
 * CommonJS hook dies on `require is not defined`. Zerovity's scripts are CommonJS and must keep
 * working there: a marker inside .zerovity/ covers everything under it, and scripts/<name>.js
 * (the user's directory, which cannot take a marker) is a module-type-neutral launcher.
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { mapComponents } = require('../../src/map-components');
const { installzerovityCore } = require('../../src/install-zerovity-core');
const { installClaude } = require('../../src/install-claude');
const { buildHookCommand } = require('../../src/hook-command');

console.log('\nesm-project.test.js');

const stack = { frontend: { framework: 'react', version: '18' }, backend: { language: 'typescript', framework: 'express', language_version: '5' } };
const profile = { profile_id: 'default', client_name: 'EsmProj' };
const components = mapComponents(stack);

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
const quiet = fn => { process.stdout.write = () => true; process.stderr.write = () => true; try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-esm-'));
try {
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'esm-app', type: 'module' }));
  // A user's own ESM script with a colliding name must not be overwritten, and must keep working.
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'ado-setup.js'), "import fs from 'node:fs';\nconsole.log('user-script', typeof fs.readFileSync);\n");
  fs.writeFileSync(path.join(dir, 'scripts', 'mine.js'), "import os from 'node:os';\nconsole.log('mine', typeof os.platform);\n");

  quiet(() => {
    installzerovityCore(dir);
    installClaude({ targetDir: dir, profile, stack, components });
  });

  const marker = JSON.parse(fs.readFileSync(path.join(dir, '.zerovity', 'package.json'), 'utf8'));
  assert.strictEqual(marker.type, 'commonjs', '.zerovity/ is marked CommonJS');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).type, 'module', 'the user\'s package.json is untouched');

  // 1. A hook, run through the exact command Claude Code would run.
  const cmd = buildHookCommand('codebase-context.js');
  const r = cp.spawnSync(process.platform === 'win32' ? 'cmd.exe' : '/bin/sh',
    process.platform === 'win32' ? ['/d', '/s', '/c', cmd] : ['-c', cmd],
    { cwd: dir, input: '{"hook_event_name":"SessionStart","session_id":"s"}', encoding: 'utf8', windowsVerbatimArguments: true, env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.strictEqual(r.status, 0, `hook exit 0: ${r.stderr}`);
  assert.ok(!/require is not defined|ERR_REQUIRE_ESM|Cannot use import/.test(r.stderr), `no ESM/CJS crash: ${r.stderr.slice(0, 200)}`);
  assert.ok(r.stdout.includes('Zerovity Session Context'), `hook produced its output: ${r.stdout.slice(0, 120)}`);
  console.log('  ✓ session hook runs in a "type": "module" project');

  // 2. Scripts invoked as `node scripts/<name>.js` (commands and docs use this path).
  const g = cp.spawnSync(process.execPath, ['scripts/build-knowledge-graph.js', '--quiet'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(g.status, 0, `graph builder exit 0: ${g.stderr.slice(0, 300)}`);
  assert.ok(fs.existsSync(path.join(dir, '.zerovity', 'knowledge', 'graph.json')), 'graph.json written');
  console.log('  ✓ scripts/build-knowledge-graph.js works in a "type": "module" project (launcher)');

  // 3. hook-runner (used by git hooks, Kiro and hookless platforms).
  const h = cp.spawnSync(process.execPath, ['.zerovity/hooks/hook-runner.js', 'invariants'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(h.status, 0, `hook-runner exit 0: ${h.stderr.slice(0, 300)}`);
  console.log('  ✓ hook-runner works in a "type": "module" project');

  // 4. The user's own scripts are untouched.
  assert.ok(fs.readFileSync(path.join(dir, 'scripts', 'ado-setup.js'), 'utf8').includes('user-script'), 'colliding user script not overwritten');
  const u = cp.spawnSync(process.execPath, ['scripts/mine.js'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(u.status, 0, 'the user\'s own ESM script still runs (no marker was added to scripts/)');
  assert.ok(!fs.existsSync(path.join(dir, 'scripts', 'package.json')), 'no package.json marker in the user\'s scripts/ directory');
  console.log('  ✓ the user\'s own ESM scripts are untouched');
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

console.log('  All esm-project tests passed.\n');
