#!/usr/bin/env node
'use strict';

const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const TEST_FILES = [
  'engine/engine.test.js',
  'engine/query-verbs.test.js',
  'installer/detect-platforms.test.js',
  'installer/detect-stack.test.js',
  'installer/map-components.test.js',
  'installer/platform-installers.test.js',
  'installer/branding.test.js',
  'installer/platform-paths.test.js',
  'installer/no-foreign-paths.test.js',
  'installer/new-project.test.js',
  'installer/install-kiro.test.js',
  'installer/claude-settings.test.js',
  'installer/git-hook.test.js',
  'installer/models.test.js',
  'installer/generate-commands.test.js',
  'installer/inject-agent-skills.test.js',
  'installer/bootstrap-playwright.test.js',
  'installer/skills-install.test.js',
  'installer/hook-command.test.js',
  'installer/platform-contract.test.js',
  'installer/instruction-files.test.js',
  'installer/esm-project.test.js',
  'installer/uninstall.test.js',
  'hooks/console-live.test.js',
  'hooks/dashboard.test.js',
  'hooks/console-hub.test.js',
  'hooks/emit-remote.test.js',
  'hooks/collectors.test.js',
  'hooks/drawio-build.test.js',
  'hooks/cursor-hook.test.js',
  'hooks/opencode-plugin.test.js',
  'profiles/schema-validation.test.js',
  'profiles/profile-loading.test.js',
  'hooks/audit-trail.test.js',
  'hooks/secret-scanner.test.js',
  'hooks/hook-runner.test.js',
  'integration/full-flow.test.js',
  'loop/loop.test.js',
];

const TESTS_DIR = __dirname;

// Every test child gets a throwaway HOME: installers write to the home directory (shared engine,
// registry), and the suite must never touch the real profile of whoever runs it.
const os = require('os');
const SUITE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-suite-home-'));
const CHILD_ENV = Object.assign({}, process.env, { HOME: SUITE_HOME, USERPROFILE: SUITE_HOME });
delete CHILD_ENV.ZEROVITY_UA;
process.on('exit', () => { try { fs.rmSync(SUITE_HOME, { recursive: true, force: true }); } catch (_) { /* best-effort */ } });

let passed = 0;
let failed = 0;
let skipped = 0;

console.log('\nZerovity Platform Test Suite');
console.log('â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•\n');

for (const testFile of TEST_FILES) {
  const fullPath = path.join(TESTS_DIR, testFile);

  if (!fs.existsSync(fullPath)) {
    console.log(`  âš  SKIP  ${testFile} (not found)`);
    skipped++;
    continue;
  }

  try {
    execSync(`node "${fullPath}"`, {
      stdio: 'inherit',
      cwd: TESTS_DIR,
      env: CHILD_ENV,
      timeout: 120000,
    });
    passed++;
  } catch (e) {
    console.error(`\n  âœ— FAIL  ${testFile}`);
    failed++;
  }
}

console.log('\nâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€');
console.log(`  Passed:  ${passed}`);
if (skipped > 0) console.log(`  Skipped: ${skipped}`);
if (failed > 0) {
  console.log(`  Failed:  ${failed}`);
  console.log('\n  Some tests failed.\n');
  process.exit(1);
} else {
  console.log('\n  All tests passed.\n');
}

