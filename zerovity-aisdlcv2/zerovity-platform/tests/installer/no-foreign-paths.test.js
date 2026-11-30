'use strict';

/**
 * Every non-Claude platform must get content that points at its own layout and the
 * project-local engine - never at ~/.claude. Installs each platform into a temp
 * project and scans what was generated.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { mapComponents } = require('../../src/map-components');
const { installKiro } = require('../../src/install-kiro');
const { installCursor } = require('../../src/install-cursor');
const { installVSCode } = require('../../src/install-vscode');
const { installCodex } = require('../../src/install-codex');
const { installOpencode } = require('../../src/install-opencode');
const { installGemini } = require('../../src/install-gemini');
const { installAntigravity } = require('../../src/install-antigravity');
const { installCopilotCli } = require('../../src/install-copilot-cli');
const { verifyInstall } = require('../../src/verify-install');

console.log('\nno-foreign-paths.test.js');

const stack = {
  frontend: { framework: 'react', version: '18.3.1' },
  backend: { language: 'typescript', framework: 'express', language_version: '5.4' },
  database: { primary: 'postgresql' },
};
const profile = { profile_id: 'default', client_name: 'TestProj' };
const components = mapComponents(stack);

// Paths that only make sense for Claude Code.
const CLAUDE_PATH = /~\/\.claude|\$HOME\/\.claude|\$\{HOME\}\/\.claude|@\.\/\.claude|\.claude\/(skills|agents|commands|rules|get-things-done)/;

// Files that legitimately talk about Claude Code itself:
//  - the engine's runtime modules read Claude Code's own session logs / known skill roots
//  - the self-update workflow enumerates every runtime's config directory by design
//  - hook scripts documenting where Claude Code keeps its settings
const ALLOWED = [
  /\.(sh|js|cjs)$/,                 // scripts: path-mapping only applies to documents and config
  /^\.zerovity\/engine\/bin\//,
  /^\.zerovity\/engine\/workflows\/update\.md$/,
  /^\.zerovity\/hooks\//,
  /^\.zerovity\/loop\//,
  /^\.cursor\/hooks\//,
];

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
function quiet(fn) {
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
}

const platforms = [
  ['kiro', installKiro], ['cursor', installCursor], ['vscode', installVSCode], ['codex', installCodex],
  ['opencode', installOpencode], ['gemini', installGemini], ['antigravity', installAntigravity],
  ['copilot-cli', installCopilotCli],
];

for (const [key, install] of platforms) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `zerovity-fp-${key}-`));
  try {
    quiet(() => install({ targetDir: dir, profile, stack, components, checkExtensions: false }));

    // The project-local engine must be present for every platform.
    assert.ok(fs.existsSync(path.join(dir, '.zerovity', 'engine', 'bin', 'zerovity-tools.cjs')), `${key}: engine tools installed`);
    assert.ok(fs.existsSync(path.join(dir, '.zerovity', 'engine', 'workflows')), `${key}: engine workflows installed`);

    const offenders = [];
    for (const file of walk(dir)) {
      const rel = path.relative(dir, file).split(path.sep).join('/');
      if (ALLOWED.some(re => re.test(rel))) continue;
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (_) { continue; }
      const m = text.match(CLAUDE_PATH);
      if (m) offenders.push(`${rel} (${m[0]})`);
    }
    assert.deepStrictEqual(offenders, [], `${key}: Claude-only paths in generated content:\n  ${offenders.slice(0, 10).join('\n  ')}`);

    fs.mkdirSync(path.join(dir, '.zerovity'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.zerovity', 'stack.json'), '{}', 'utf8');
    const v = verifyInstall({ targetDir: dir, platforms: [key] });
    assert.deepStrictEqual(v.errors, [], `${key}: verifyInstall errors: ${v.errors.join('; ')}`);

    console.log(`  ✓ ${key}: own layout + project engine, no Claude-only paths, verify passes`);
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }
}

console.log('  All no-foreign-paths tests passed.\n');
