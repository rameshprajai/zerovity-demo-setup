'use strict';

/**
 * OpenCode has no hook configuration; the plugin is the only place secret scanning and invariants
 * run. It must match OpenCode's loader contract (an export with a `.server` factory and a
 * non-enumerable id), block a secret before a write, block an invariant violation after one, and
 * fail open everywhere else.
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { installzerovityCore } = require('../../src/install-zerovity-core');

console.log('\nopencode-plugin.test.js');

const PLUGIN = path.join(__dirname, '..', '..', 'templates', 'opencode', 'plugins', 'zerovity.js');
const mod = require(PLUGIN);

(async () => {
  // 1. Loader contract (see OpenCode's plugin loader: Object.values(mod) must all be functions or { server }).
  assert.strictEqual(typeof mod.server, 'function', 'exports a server factory');
  assert.strictEqual(mod.id, 'zerovity', 'id readable');
  assert.ok(!Object.keys(mod).includes('id'), 'id is non-enumerable so Object.values(mod) holds only the server');
  for (const v of Object.values(mod)) assert.ok(typeof v === 'function' || (v && typeof v.server === 'function'));
  console.log('  ✓ export shape matches the OpenCode plugin loader contract');

  // 2. Behaviour against a real install.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-oc-'));
  const realOut = process.stdout.write.bind(process.stdout);
  const realErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = () => true; process.stderr.write = () => true;
  try { installzerovityCore(dir); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
  fs.writeFileSync(path.join(dir, '.zerovity', 'invariants', 'catalog.json'), JSON.stringify({
    version: 1,
    invariants: [{ id: 'no-marker', check: { type: 'must_not_match', appliesTo: ['src/**/*.ts'], pattern: 'FORBIDDEN_MARKER' }, severity: 'error', description: 'no marker' }],
  }));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });

  try {
    const hooks = await mod.server({ directory: dir });
    for (const h of ['tool.execute.before', 'tool.execute.after', 'event']) assert.strictEqual(typeof hooks[h], 'function', `${h} hook`);

    const secret = "const k = 'AKIAIOSFODNN7EXAMPLE';";
    await assert.rejects(hooks['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'src/a.ts', content: secret } }), /secret/i, 'write with a secret is blocked');
    await assert.rejects(hooks['tool.execute.before']({ tool: 'edit' }, { args: { filePath: 'src/a.ts', oldString: 'x', newString: secret } }), /secret/i, 'edit adding a secret is blocked');
    await assert.rejects(hooks['tool.execute.before']({ tool: 'apply_patch' }, { args: { patchText: `+++ b/a.ts\n+${secret}\n` } }), /secret/i, 'patch adding a secret is blocked');
    await hooks['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'src/a.ts', content: 'const k = process.env.K;' } });
    await hooks['tool.execute.before']({ tool: 'read' }, { args: { filePath: 'src/a.ts', content: secret } });
    console.log('  ✓ tool.execute.before blocks a secret in write / edit / patch and allows everything else');

    fs.writeFileSync(path.join(dir, 'src', 'bad.ts'), '// FORBIDDEN_MARKER\n');
    await assert.rejects(hooks['tool.execute.after']({ tool: 'write' }, { args: { filePath: 'src/bad.ts', content: 'x' } }), /no-marker|invariant/i, 'error-severity invariant blocks');
    fs.writeFileSync(path.join(dir, 'src', 'ok.ts'), 'export const a = 1;\n');
    await hooks['tool.execute.after']({ tool: 'write' }, { args: { filePath: 'src/ok.ts', content: 'x' } });
    await hooks['tool.execute.after']({ tool: 'bash' }, { args: { command: 'ls' } });
    console.log('  ✓ tool.execute.after enforces the invariant catalog');

    await hooks.event({ event: { type: 'session.idle' } });
    await hooks.event({ event: { type: 'something.else' } });
    await hooks.event({});
    console.log('  ✓ session.idle refreshes the graph in the background; other events are ignored');

    // 3. Fail-open: a project without Zerovity must not break tool calls.
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-oc-bare-'));
    const bareHooks = await mod.server({ directory: bare });
    await bareHooks['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'a.ts', content: secret } });
    await bareHooks['tool.execute.after']({ tool: 'write' }, { args: { filePath: 'a.ts', content: secret } });
    fs.rmSync(bare, { recursive: true, force: true });
    console.log('  ✓ without .zerovity/ every hook is a no-op');
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
  console.log('  All opencode-plugin tests passed.\n');
})().catch(e => { console.error('  ✗ FAIL opencode-plugin tests: ' + (e && e.stack || e)); process.exit(1); });
