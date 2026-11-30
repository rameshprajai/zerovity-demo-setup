'use strict';

/**
 * Branding guard: no retired upstream identifier may ship (LICENSE is the one
 * allowed place - it must keep the upstream copyright notice). The scan itself
 * lives in scripts/rebrand-zerovity.js so `npm run rebrand:check` and CI agree.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

console.log('\nbranding.test.js');

// ── 1. The guard passes on the shipped tree ──────────────────────────────────
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'rebrand-zerovity.js'), '--check'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'rebrand check must pass:\n' + r.stdout + r.stderr);
  assert.ok(/retired upstream identifiers: 0 file/.test(r.stdout), r.stdout);
  assert.ok(/would change 0/.test(r.stdout), 'prose sweep has nothing left to change: ' + r.stdout);
  console.log('  ✓ rebrand:check passes - no retired identifiers, nothing left to sweep');
}

// ── 2. The guard actually detects a violation ────────────────────────────────
{
  const marker = path.join(ROOT, 'templates', '__branding_probe__.md');
  const legacyWord = ['g', 's', 'd'].join('');
  fs.writeFileSync(marker, `uses ${legacyWord}-tools somewhere\n`, 'utf8');
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'rebrand-zerovity.js'), '--check'], { encoding: 'utf8' });
    assert.strictEqual(r.status, 1, 'a planted legacy identifier must fail the guard');
    assert.ok(r.stdout.includes('__branding_probe__.md'), r.stdout);
  } finally {
    fs.unlinkSync(marker);
  }
  console.log('  ✓ the guard fails when a legacy identifier is introduced');
}

// ── 3. The upstream copyright notice is retained ─────────────────────────────
{
  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.ok(/Copyright \(c\)/.test(license) && /MIT/.test(license), 'LICENSE keeps the MIT copyright notices');
  console.log('  ✓ LICENSE retains the required third-party copyright notices');
}

console.log('  All branding tests passed.\n');
