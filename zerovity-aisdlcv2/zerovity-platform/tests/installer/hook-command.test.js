'use strict';

/**
 * The command registered for a hook must work from ANY working directory and in any shell:
 * a session started in a subdirectory, a path with spaces and an apostrophe, a global install.
 * Runs the generated command through the real shells of the host OS (cmd.exe + PowerShell on
 * Windows, sh elsewhere).
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { buildHookCommand, scriptOfManagedCommand } = require('../../src/hook-command');

console.log('\nhook-command.test.js');

// ── 1. Recognition: every spelling Zerovity ever registered is "managed", user commands are not ──
{
  const local = buildHookCommand('x.js');
  const glob = buildHookCommand('x.js', { global: true, homeHooksDir: '/home/u/.zerovity/hooks' });
  assert.strictEqual(scriptOfManagedCommand(local), 'x.js');
  assert.strictEqual(scriptOfManagedCommand(glob), 'x.js');
  assert.strictEqual(scriptOfManagedCommand('node .zerovity/hooks/y.js'), 'y.js', 'legacy relative form');
  assert.strictEqual(scriptOfManagedCommand('echo hi'), null);
  assert.strictEqual(scriptOfManagedCommand('node my-own-hook.js'), null);
  assert.throws(() => buildHookCommand('../evil.js'), /invalid hook script name/);
  assert.throws(() => buildHookCommand('x.js', { args: ['a b'] }), /invalid hook argument/);
  assert.throws(() => buildHookCommand('x.js', { rootEnv: ['$(rm)'] }), /invalid env var/);
  console.log('  ✓ managed commands are recognised in every historical spelling; unsafe input is rejected');
}

// ── 2. Execution ───────────────────────────────────────────────────────────────
const base = fs.mkdtempSync(path.join(os.tmpdir(), "zv hook'test "));   // spaces + apostrophe on purpose
const proj = path.join(base, 'proj');
const deep = path.join(proj, 'a', 'b');
const other = path.join(base, 'other');
const home = path.join(base, 'home');
for (const d of [path.join(proj, '.zerovity', 'hooks'), deep, other, path.join(home, '.zerovity', 'hooks')]) fs.mkdirSync(d, { recursive: true });

// The hook records cwd, argv and stdin so we can assert on all three.
const hookSrc = "const fs=require('fs');let b='';process.stdin.on('data',c=>b+=c);process.stdin.on('end',()=>{fs.appendFileSync('hit.log',process.cwd()+'|'+process.argv.slice(2).join(',')+'|'+b.trim()+'\\n')});";
fs.writeFileSync(path.join(proj, '.zerovity', 'hooks', 'x.js'), hookSrc);
fs.writeFileSync(path.join(home, '.zerovity', 'hooks', 'x.js'), hookSrc);

const shells = process.platform === 'win32'
  ? [
    { name: 'cmd.exe', run: (cmd, o) => cp.spawnSync('cmd.exe', ['/d', '/s', '/c', cmd], { ...o, windowsVerbatimArguments: true }) },
    { name: 'powershell', run: (cmd, o) => cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], o) },
  ]
  : [{ name: 'sh', run: (cmd, o) => cp.spawnSync('/bin/sh', ['-c', cmd], o) }];

function fire(shell, cmd, cwd, env) {
  const log = path.join(proj, 'hit.log');
  try { fs.unlinkSync(log); } catch (_) { /* none yet */ }
  const r = shell.run(cmd, { cwd, input: '{"k":1}', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '', CURSOR_PROJECT_DIR: '', ...env } });
  let hit = null;
  try { hit = fs.readFileSync(log, 'utf8').trim(); } catch (_) { /* did not run */ }
  return { status: r.status, stderr: String(r.stderr || ''), hit };
}

try {
  for (const sh of shells) {
    const local = buildHookCommand('x.js');
    const glob = buildHookCommand('x.js', { global: true, homeHooksDir: path.join(home, '.zerovity', 'hooks') });
    const withArgs = buildHookCommand('x.js', { args: ['pre-tool'], rootEnv: ['CURSOR_PROJECT_DIR', 'CLAUDE_PROJECT_DIR'] });

    let r = fire(sh, local, deep, { CLAUDE_PROJECT_DIR: proj });
    assert.strictEqual(r.status, 0, `${sh.name}: exit 0 (${r.stderr})`);
    assert.ok(r.hit && r.hit.startsWith(fs.realpathSync(proj)) && r.hit.endsWith('|{"k":1}'), `${sh.name}: runs from a subdirectory via the project-dir variable, stdin passes through: ${r.hit}`);

    r = fire(sh, local, proj, {});
    assert.ok(r.hit, `${sh.name}: falls back to cwd when the variable is not set`);

    r = fire(sh, local, other, {});
    assert.strictEqual(r.status, 0, `${sh.name}: a project without Zerovity is a silent no-op (${r.stderr})`);
    assert.strictEqual(r.hit, null, `${sh.name}: hook script was not run`);
    assert.strictEqual(r.stderr, '', `${sh.name}: no stack trace noise`);

    r = fire(sh, glob, other, {});
    assert.strictEqual(r.hit, null, `${sh.name}: global launcher skips projects without .zerovity`);

    r = fire(sh, withArgs, deep, { CURSOR_PROJECT_DIR: proj });
    assert.ok(r.hit && r.hit.includes('|pre-tool|'), `${sh.name}: arguments reach the script, tool-specific root variable honoured: ${r.hit}`);
  }

  // Global fallback: project has .zerovity but no local copy of the script -> uses the home copy.
  fs.rmSync(path.join(proj, '.zerovity', 'hooks', 'x.js'));
  for (const sh of shells) {
    const glob = buildHookCommand('x.js', { global: true, homeHooksDir: path.join(home, '.zerovity', 'hooks') });
    const r = fire(sh, glob, deep, { CLAUDE_PROJECT_DIR: proj });
    assert.ok(r.hit, `${sh.name}: global launcher falls back to the home copy (${r.stderr})`);
  }
  console.log(`  ✓ launcher works from subdirectories, odd paths, no-Zerovity projects and global fallback (${shells.map(s => s.name).join(', ')})`);
} finally {
  try { fs.rmSync(base, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

console.log('  All hook-command tests passed.\n');
