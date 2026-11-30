'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  installPlaywrightRuntime,
  detectPackageManager,
  addDevDepCommand,
} = require('../../src/bootstrap-playwright');

// ── helpers ──────────────────────────────────────────────────────────────────
function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-pw-test-'));
}

function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

function silentLog() { /* swallow output during tests */ }

// A fake execImpl that never actually installs — records calls and returns success.
function makeFakeExec() {
  const calls = [];
  const impl = (cmd, opts) => {
    calls.push({ cmd, cwd: opts && opts.cwd });
    return { status: 0, stdout: '', stderr: '' };
  };
  impl.calls = calls;
  return impl;
}

console.log('\nbootstrap-playwright.test.js');

// ── Test 1: package manager detection ────────────────────────────────────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}');
  assert.strictEqual(detectPackageManager(dir), 'npm', 'default → npm');

  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
  assert.strictEqual(detectPackageManager(dir), 'pnpm', 'pnpm-lock.yaml → pnpm');

  fs.rmSync(path.join(dir, 'pnpm-lock.yaml'));
  fs.writeFileSync(path.join(dir, 'yarn.lock'), '');
  assert.strictEqual(detectPackageManager(dir), 'yarn', 'yarn.lock → yarn');

  fs.rmSync(path.join(dir, 'yarn.lock'));
  fs.writeFileSync(path.join(dir, 'bun.lockb'), '');
  assert.strictEqual(detectPackageManager(dir), 'bun', 'bun.lockb → bun');

  // Explicit packageManager field wins over lockfiles.
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","packageManager":"pnpm@9.1.0"}');
  assert.strictEqual(detectPackageManager(dir), 'pnpm', 'packageManager field wins');

  cleanup(dir);
  console.log('  ✓ package manager detection covers lockfiles + packageManager field');
}

// ── Test 2: correct add-dev-dep command per manager ──────────────────────────
{
  assert.match(addDevDepCommand('npm', '@playwright/test'), /npm install --save-dev @playwright\/test/);
  assert.match(addDevDepCommand('pnpm', '@playwright/test'), /pnpm add -D @playwright\/test/);
  assert.match(addDevDepCommand('yarn', '@playwright/test'), /yarn add -D @playwright\/test/);
  assert.match(addDevDepCommand('bun', '@playwright/test'), /bun add -d @playwright\/test/);
  console.log('  ✓ install commands per package manager');
}

// ── Test 3: no package.json → skipped with warning ───────────────────────────
{
  const dir = createTempDir();
  const result = installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });
  assert.strictEqual(result.skipped, true, 'must skip when no package.json');
  assert.ok(result.warnings.length > 0, 'must warn about missing package.json');
  assert.strictEqual(result.installed, false, 'installed must be false when skipped');
  cleanup(dir);
  console.log('  ✓ no package.json → skipped cleanly');
}

// ── Test 4: fresh install writes config, spec, gitignore; adds scripts ───────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'app',
    scripts: { dev: 'vite' },
  }));
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}');

  const exec = makeFakeExec();
  const result = installPlaywrightRuntime(dir, { execImpl: exec, log: silentLog });

  assert.strictEqual(result.installed, true, 'installed flag');
  assert.strictEqual(result.packageManager, 'npm', 'detects npm');

  // Config written as .ts (tsconfig present).
  assert.ok(fs.existsSync(path.join(dir, 'playwright.config.ts')), 'ts config created');
  const configBody = fs.readFileSync(path.join(dir, 'playwright.config.ts'), 'utf8');
  assert.match(configBody, /screenshot: 'on'/, 'screenshot on');
  assert.match(configBody, /trace: 'retain-on-failure'/, 'trace retain-on-failure');
  assert.match(configBody, /testDir: '\.\/tests\/e2e'/, 'testDir wired');

  // Sample spec written.
  assert.ok(fs.existsSync(path.join(dir, 'tests', 'e2e', 'smoke.spec.ts')), 'ts sample spec created');
  const spec = fs.readFileSync(path.join(dir, 'tests', 'e2e', 'smoke.spec.ts'), 'utf8');
  assert.match(spec, /page\.goto\('\/'\)/, 'spec navigates to /');

  // Scripts merged (existing dev kept, e2e etc. added).
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts.dev, 'vite', 'existing script preserved');
  assert.strictEqual(pkg.scripts.e2e, 'playwright test', 'e2e script added');
  assert.strictEqual(pkg.scripts['e2e:ui'], 'playwright test --ui', 'e2e:ui added');
  assert.strictEqual(pkg.scripts['e2e:report'], 'playwright show-report', 'e2e:report added');

  // .gitignore appended.
  assert.ok(fs.existsSync(path.join(dir, '.gitignore')), '.gitignore created');
  const gi = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.match(gi, /test-results\//, 'gitignore mentions test-results/');
  assert.match(gi, /playwright-report\//, 'gitignore mentions playwright-report/');

  // .zerovity/stack.json created / updated.
  const stack = JSON.parse(fs.readFileSync(path.join(dir, '.zerovity', 'stack.json'), 'utf8'));
  assert.ok(stack.testing.e2e.includes('playwright'), 'stack.testing.e2e has playwright');
  assert.ok(stack.testing.frameworks.includes('playwright'), 'stack.testing.frameworks has playwright');

  // exec called at least once with npm install --save-dev @playwright/test.
  const addCall = exec.calls.find(c => /npm install --save-dev @playwright\/test/.test(c.cmd));
  assert.ok(addCall, 'npm install called');
  const browserCall = exec.calls.find(c => /npx playwright install/.test(c.cmd));
  assert.ok(browserCall, 'npx playwright install called');
  assert.match(browserCall.cmd, /chromium/, 'chromium browser installed by default');

  cleanup(dir);
  console.log('  ✓ fresh project: config + spec + scripts + gitignore + stack.json all wired');
}

// ── Test 5: existing playwright.config is preserved ──────────────────────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"app"}');
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  const userConfig = '// USER CONFIG — DO NOT OVERWRITE\nmodule.exports = {};\n';
  fs.writeFileSync(path.join(dir, 'playwright.config.js'), userConfig);

  const result = installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });

  assert.strictEqual(result.installed, true);
  const preserved = fs.readFileSync(path.join(dir, 'playwright.config.js'), 'utf8');
  assert.strictEqual(preserved, userConfig, 'user config preserved verbatim');
  assert.ok(!fs.existsSync(path.join(dir, 'playwright.config.ts')), 'no duplicate ts config written');
  assert.ok(result.warnings.some(w => /playwright config already exists/.test(w)), 'warning surfaced');
  cleanup(dir);
  console.log('  ✓ existing playwright.config preserved (never overwritten)');
}

// ── Test 6: existing package.json scripts preserved ──────────────────────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'app',
    scripts: { e2e: 'my-custom-e2e-runner', dev: 'vite' },
  }));

  const result = installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });

  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts.e2e, 'my-custom-e2e-runner', 'user e2e script preserved');
  assert.strictEqual(pkg.scripts['e2e:ui'], 'playwright test --ui', 'missing e2e:ui added');
  assert.ok(result.warnings.some(w => /script "e2e" already exists/.test(w)), 'warning about kept script');
  cleanup(dir);
  console.log('  ✓ user package.json scripts preserved when key already present');
}

// ── Test 7: JS config chosen when no tsconfig.json ───────────────────────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"app"}');

  installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });

  assert.ok(fs.existsSync(path.join(dir, 'playwright.config.js')), 'js config used when no tsconfig');
  assert.ok(fs.existsSync(path.join(dir, 'tests', 'e2e', 'smoke.spec.js')), 'js spec used');
  cleanup(dir);
  console.log('  ✓ JS config chosen when tsconfig.json is absent');
}

// ── Test 8: idempotent — second run makes no destructive changes ─────────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', scripts: {} }));
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}');

  const r1 = installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });
  const cfgAfter1 = fs.readFileSync(path.join(dir, 'playwright.config.ts'), 'utf8');
  const giAfter1 = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');

  const r2 = installPlaywrightRuntime(dir, { execImpl: makeFakeExec(), log: silentLog });
  const cfgAfter2 = fs.readFileSync(path.join(dir, 'playwright.config.ts'), 'utf8');
  const giAfter2 = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');

  assert.strictEqual(cfgAfter1, cfgAfter2, 'config identical on second run');
  assert.strictEqual(giAfter1, giAfter2, '.gitignore not double-appended');
  assert.strictEqual(r1.installed, true);
  assert.strictEqual(r2.installed, true);
  cleanup(dir);
  console.log('  ✓ idempotent on repeated runs');
}

// ── Test 9: skipInstall=true — no exec calls, files still scaffolded ─────────
{
  const dir = createTempDir();
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"app"}');
  const exec = makeFakeExec();

  installPlaywrightRuntime(dir, { execImpl: exec, log: silentLog, skipInstall: true });

  assert.strictEqual(exec.calls.length, 0, 'no shell commands when skipInstall');
  assert.ok(fs.existsSync(path.join(dir, 'playwright.config.js')), 'config still scaffolded');
  cleanup(dir);
  console.log('  ✓ skipInstall skips shell commands but still scaffolds files');
}

console.log('  ─ bootstrap-playwright: all tests passed');
