'use strict';

/**
 * The Cursor adapter translates Cursor's hook protocol (its own stdin JSON, a JSON reply on stdout)
 * into Zerovity's checks. It must block a hardcoded secret, report invariant failures after an
 * edit, and otherwise stay out of the way - never wedge Cursor (always exit 0 with valid JSON).
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { installzerovityCore } = require('../../src/install-zerovity-core');

console.log('\ncursor-hook.test.js');

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-cursor-hook-'));
process.stdout.write = () => true; process.stderr.write = () => true;
try { installzerovityCore(dir); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }

fs.writeFileSync(path.join(dir, '.zerovity', 'stack.json'), JSON.stringify({
  frontend: { framework: 'react', version: '18.2' }, backend: { language: 'typescript', language_version: '5.3', framework: 'express' },
}));
fs.writeFileSync(path.join(dir, '.zerovity', 'invariants', 'catalog.json'), JSON.stringify({
  version: 1,
  invariants: [{ id: 'no-todo', check: { type: 'must_not_match', appliesTo: ['src/**/*.ts'], pattern: 'FORBIDDEN_MARKER' }, severity: 'error', description: 'no marker' }],
}));
fs.mkdirSync(path.join(dir, 'src'), { recursive: true });

function hook(event, payload) {
  const r = cp.spawnSync(process.execPath, [path.join(dir, '.zerovity', 'hooks', 'cursor-hook.js'), event], {
    input: JSON.stringify({ workspace_roots: [dir], ...payload }), encoding: 'utf8', cwd: os.tmpdir(), timeout: 30000,
  });
  assert.strictEqual(r.status, 0, `${event}: always exits 0 (${r.stderr})`);
  return JSON.parse(r.stdout);
}

// 1. sessionStart injects the stack, using the version actually chosen (not "latest").
{
  const out = hook('session-start', { hook_event_name: 'sessionStart', session_id: 's' });
  assert.ok(out.additional_context && out.additional_context.includes('Active Tech Stack'), 'context injected');
  assert.ok(out.additional_context.includes('react@18.2') && out.additional_context.includes('typescript@5.3'), `pinned versions, not latest: ${out.additional_context}`);
  assert.ok(!/@latest/.test(out.additional_context), 'never says @latest when a version is known');
  console.log('  ✓ sessionStart injects the stack context with the pinned versions');
}

// 2. preToolUse blocks writes that contain a secret - for Write AND Edit-style tools.
{
  const secret = "const k = 'AKIAIOSFODNN7EXAMPLE';";
  for (const [tool, input] of [
    ['Write', { path: 'src/a.ts', contents: secret }],
    ['edit_file', { target_file: 'src/a.ts', new_string: secret }],
    ['StrReplace', { path: 'src/a.ts', old_string: 'x', new_string: secret }],
  ]) {
    const out = hook('pre-tool', { hook_event_name: 'preToolUse', tool_name: tool, tool_input: input });
    assert.strictEqual(out.decision, 'deny', `${tool}: denied`);
    assert.strictEqual(out.block, true);
    assert.ok(/secret/i.test(out.reason), `${tool}: reason mentions the secret`);
  }
  assert.deepStrictEqual(hook('pre-tool', { tool_name: 'Write', tool_input: { path: 'src/a.ts', contents: 'const k = process.env.KEY;' } }), {}, 'clean write allowed');
  assert.deepStrictEqual(hook('pre-tool', { tool_name: 'Read', tool_input: { path: 'src/a.ts', contents: "AKIAIOSFODNN7EXAMPLE" } }), {}, 'non-write tool ignored');
  assert.deepStrictEqual(hook('pre-tool', { tool_name: 'Write', tool_input: { path: '.env.example', contents: 'AKIAIOSFODNN7EXAMPLE' } }), {}, '.env.example is not scanned');
  console.log('  ✓ preToolUse denies a hardcoded secret in Write/Edit/StrReplace and allows everything else');
}

// 3. postToolUse reports invariant violations.
{
  fs.writeFileSync(path.join(dir, 'src', 'bad.ts'), '// FORBIDDEN_MARKER\n');
  const out = hook('post-tool', { hook_event_name: 'postToolUse', tool_name: 'Write', tool_input: { path: 'src/bad.ts', contents: '// FORBIDDEN_MARKER' } });
  assert.ok(out.additional_context && /no-todo|FORBIDDEN|invariant/i.test(out.additional_context), `violation reported: ${JSON.stringify(out)}`);
  fs.writeFileSync(path.join(dir, 'src', 'good.ts'), 'export const ok = 1;\n');
  assert.deepStrictEqual(hook('post-tool', { tool_name: 'Write', tool_input: { path: 'src/good.ts', contents: 'x' } }), {}, 'clean edit: silent');
  console.log('  ✓ postToolUse reports invariant failures and is silent when the edit is fine');
}

// 4. stop never blocks; unknown events and garbage input are harmless.
{
  assert.deepStrictEqual(hook('stop', { hook_event_name: 'stop' }), {});
  assert.deepStrictEqual(hook('nonsense', {}), {});
  const r = cp.spawnSync(process.execPath, [path.join(dir, '.zerovity', 'hooks', 'cursor-hook.js'), 'pre-tool'], { input: 'not json', encoding: 'utf8' });
  assert.strictEqual(r.status, 0);
  assert.deepStrictEqual(JSON.parse(r.stdout), {}, 'invalid JSON fails open');
  console.log('  ✓ stop / unknown events / invalid input fail open with valid JSON');
}

try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
console.log('  All cursor-hook tests passed.\n');
