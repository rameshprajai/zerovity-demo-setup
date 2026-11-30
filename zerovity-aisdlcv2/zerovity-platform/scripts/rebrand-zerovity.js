#!/usr/bin/env node
'use strict';

/**
 * Zerovity Branding Sweep & Guard
 * -------------------------------
 * 1. Sweep: removes residual upstream branding from installable CONTENT so everything
 *    the user sees is "Zerovity". Deliberately SURGICAL:
 *      - Rewrites the title-case product phrases and the GTD acronym in prose.
 *      - Leaves lowercase path/structural tokens alone (`get-things-done/` is the
 *        vendored engine directory; `.claude/` etc. are real platform paths).
 *      - Preserves external URLs (github.com/...) so source links keep working.
 *      - Keeps real platform/product names: "Claude Code", "Copilot", "Cursor",
 *        "Codex", "OpenCode", "Antigravity", "Kiro".
 *
 * 2. Guard (--check): also FAILS if any retired upstream identifier survives anywhere
 *    in shipped code, templates, scripts or tests. The only allowed place is LICENSE,
 *    which must keep the upstream copyright notice. The retired names are assembled
 *    from parts below so this file does not trip its own check.
 *
 * Run: node scripts/rebrand-zerovity.js [--check]
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TARGET_DIRS = ['templates', 'get-things-done'];
const TEXT_EXTS = new Set(['.md', '.txt', '.mdc']);
const CHECK_ONLY = process.argv.includes('--check');

// Retired upstream names, built from parts (see header).
const OLD_ACRONYM = ['g', 's', 'd'].join('');
const OLD_PRODUCT_WORDS = ['Get', 'Shit', 'Done'];
const OLD_PRODUCT_SPACED = OLD_PRODUCT_WORDS.join(' ');
const OLD_PRODUCT_SLUG = OLD_PRODUCT_WORDS.join('-').toLowerCase();

// URL-safe replacements. Order matters (specific → general).
const REWRITES = [
  [/GTD\/Zerovity/g, 'Zerovity'],
  [/Zerovity\/Zerovity/g, 'Zerovity'],
  [/Get Things Done workflow engine/g, 'Zerovity workflow engine'],
  [/Get Things Done workflow/g, 'Zerovity workflow'],
  [/the Get Things Done/g, 'Zerovity'],
  [/Get Things Done/g, 'Zerovity'],
  [new RegExp(OLD_PRODUCT_SPACED, 'g'), 'Zerovity'],
  // GTD acronym in prose → Zerovity (word-boundary; lowercase 'gtd' paths untouched)
  [/\bGTD\b/g, 'Zerovity'],
  // Clean up doubled product name introduced by the above
  [/Zerovity Zerovity/g, 'Zerovity'],
];

/**
 * Apply rewrites to a single line, skipping any line that contains an external
 * URL so we never corrupt source links.
 */
function rewriteLine(line) {
  if (/https?:\/\//.test(line)) return line;
  let out = line;
  for (const [re, rep] of REWRITES) out = out.replace(re, rep);
  return out;
}

function rewrite(content) {
  return content.split('\n').map(rewriteLine).join('\n');
}

let scanned = 0, changed = 0;
const changedFiles = [];

function walk(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      walk(full);
    } else if (TEXT_EXTS.has(path.extname(e.name).toLowerCase())) {
      scanned++;
      const orig = fs.readFileSync(full, 'utf8');
      const updated = rewrite(orig);
      if (updated !== orig) {
        changed++;
        changedFiles.push(path.relative(ROOT, full));
        if (!CHECK_ONLY) fs.writeFileSync(full, updated, 'utf8');
      }
    }
  }
}

for (const d of TARGET_DIRS) walk(path.join(ROOT, d));

process.stdout.write(`${CHECK_ONLY ? '[check] ' : ''}Scanned ${scanned} files, ${CHECK_ONLY ? 'would change' : 'changed'} ${changed}.\n`);
changedFiles.slice(0, 40).forEach(f => process.stdout.write(`  ${f}\n`));
if (changedFiles.length > 40) process.stdout.write(`  … +${changedFiles.length - 40} more\n`);

// ─── Guard: retired identifiers must not survive anywhere shipped ─────────────

const LEGACY = new RegExp(
  `(?<![A-Za-z])${OLD_ACRONYM}|${OLD_PRODUCT_SLUG}|${OLD_PRODUCT_WORDS.join('[ -]')}`, 'i'
);
const ALLOWED_FILES = new Set(['LICENSE']);          // upstream copyright notice is a legal requirement
const SKIP_DIRS = new Set(['node_modules', '.git']);
const SCAN_EXTS = new Set(['.md', '.txt', '.mdc', '.js', '.cjs', '.mjs', '.json', '.toml', '.yml', '.yaml', '.sh', '.html']);

const legacyHits = [];
(function scan(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) scan(full); continue; }
    if (ALLOWED_FILES.has(rel)) continue;
    if (LEGACY.test(e.name)) legacyHits.push(`${rel} (file name)`);
    if (!SCAN_EXTS.has(path.extname(e.name).toLowerCase())) continue;
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (LEGACY.test(lines[i])) { legacyHits.push(`${rel}:${i + 1}`); break; }
    }
  }
})(ROOT);

process.stdout.write(`[guard] retired upstream identifiers: ${legacyHits.length} file(s)\n`);
legacyHits.slice(0, 40).forEach(h => process.stdout.write(`  ${h}\n`));
if (CHECK_ONLY && legacyHits.length > 0) process.exit(1);
