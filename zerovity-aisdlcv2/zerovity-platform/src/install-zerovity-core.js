'use strict';

/**
 * Zerovity Core Runtime Installer
 * -----------------------------
 * Lays down the platform-NEUTRAL `.zerovity/` runtime that every supported tool
 * shares, regardless of which IDE/CLI the user selected:
 *
 *   .zerovity/hooks/lib/invariants.cjs    — invariant engine (zero-dep)
 *   .zerovity/hooks/lib/graph-query.cjs   — knowledge-graph query API
 *   .zerovity/hooks/lib/emit-event.cjs    — agent-console event emitter (zero-dep)
 *   .zerovity/hooks/*.js                  — hook scripts (auto-fire on Claude/Cursor/Kiro)
 *   .zerovity/hooks/command-events.js     — emits console events on every /zerovity:* command
 *   .zerovity/console/server.js           — local HTTP + SSE server for the agent console
 *   .zerovity/console/index.html          — the live agent console dashboard
 *   .zerovity/events.jsonl                — append-only event stream (source of truth)
 *   .zerovity/invariants/                 — catalog lives here (authored later)
 *   .zerovity/knowledge/                  — learned knowledge + graph artifacts
 *   .zerovity/inputs/                     — drop-zone for mandates/security artifacts
 *   .zerovity/integrations/ado/           — Azure DevOps REST client (zero-dep, setup.js/client.js/cli.js)
 *   .zerovity/integrations/jira/          — Jira Cloud REST client (zero-dep, setup.js/client.js/cli.js)
 *   scripts/build-knowledge-graph.js    — copied so `node scripts/...` works in-repo
 *   scripts/enumerate-files-tokens.py   — tiktoken file-inventory used by /zerovity:map-codebase
 *
 * Claude Code, Cursor and Kiro additionally wire the hooks to fire automatically
 * (done in their own installers). Platforms without a native hook system
 * (Antigravity, Copilot, Codex, OpenCode, Gemini) still get the engine + commands;
 * enforcement there runs via `/zerovity:invariant-check` and the CI workflow, and
 * agents are instructed to run it during the execute phase.
 *
 * This step is idempotent and safe to run before any platform installer.
 */

const fs = require('fs');
const path = require('path');
const { copyDirRecursive } = require('./fs-utils');
const { installGraphGitHook, installSecretsGitHook } = require('./git-hook');

const PKG_ROOT = path.join(__dirname, '..');
const TEMPLATES_DIR = path.join(PKG_ROOT, 'templates');

/**
 * Mark a directory tree as CommonJS regardless of the project's "type" field.
 * Never overwrites a package.json it did not write.
 */
function ensureCommonJsMarker(dir) {
  const file = path.join(dir, 'package.json');
  try {
    if (fs.existsSync(file)) {
      const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (cur && cur.type === 'commonjs') return;
      if (!cur || cur['x-zerovity'] !== true) return; // not ours: leave it alone
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ private: true, type: 'commonjs', 'x-zerovity': true }, null, 2) + '\n', 'utf8');
  } catch (_) { /* best-effort; hooks still work in CommonJS projects */ }
}

const LAUNCHER_TAG = 'zerovity-launcher';

/**
 * `scripts/<name>.js` -> `.zerovity/scripts/<name>.js`. Written with dynamic import() only, which is
 * valid in both CommonJS and ESM, so it runs whatever the project's module type is.
 * A file at that path that is not a Zerovity launcher is the user's: it is left untouched
 * unless it is an older plain copy of the same script (recognisable by its shebang + header).
 */
function writeScriptLauncher(dest, name) {
  const body = `#!/usr/bin/env node
// ${LAUNCHER_TAG} (managed): forwards to .zerovity/scripts/${name}. Works in CommonJS and ESM projects.
import('node:child_process').then(async ({ spawnSync }) => {
  const path = await import('node:path');
  const target = path.resolve(path.dirname(process.argv[1]), '..', '.zerovity', 'scripts', ${JSON.stringify(name)});
  const r = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
});
`;
  try {
    if (fs.existsSync(dest)) {
      const cur = fs.readFileSync(dest, 'utf8');
      const ours = cur.includes(LAUNCHER_TAG) || /Zerovity|zerovity/.test(cur.slice(0, 600));
      if (!ours) return false; // the user's own file with the same name
    }
    fs.writeFileSync(dest, body, 'utf8');
    return true;
  } catch (_) { return false; }
}

/**
 * Install the platform-neutral Zerovity runtime.
 * @param {string} targetDir
 * @returns {{ engine: boolean, graph: boolean, loop: boolean, adoIntegration: boolean }}
 */
function installzerovityCore(targetDir, opts = {}) {
  const zerovityDir = path.join(targetDir, '.zerovity');
  const hooksDir = path.join(zerovityDir, 'hooks');
  const libDir = path.join(hooksDir, 'lib');
  const loopDir = path.join(zerovityDir, 'loop');
  const consoleDir = path.join(zerovityDir, 'console');

  // Directory skeleton
  for (const d of ['invariants', 'knowledge', 'inputs', 'hooks', 'console', 'integrations']) {
    fs.mkdirSync(path.join(zerovityDir, d), { recursive: true });
  }
  fs.mkdirSync(libDir, { recursive: true });

  const result = { engine: false, graph: false, scripts: false, loop: false, console: false, emitter: false, adoIntegration: false, jiraIntegration: false };

  // Hook scripts + lib/ (engine + graph-query + emit-event) — recursive so lib/ is included
  const hooksSrc = path.join(TEMPLATES_DIR, 'hooks', 'zerovity');
  if (fs.existsSync(hooksSrc)) {
    copyDirRecursive(hooksSrc, hooksDir);
    result.engine = fs.existsSync(path.join(libDir, 'invariants.cjs'));
    result.graph = fs.existsSync(path.join(libDir, 'graph-query.cjs'));
    result.emitter = fs.existsSync(path.join(libDir, 'emit-event.cjs'));
  }

  // Local agent console (dashboard + zero-dep HTTP/SSE server).
  // Every project gets a live console reachable at http://localhost:8787/
  // once `/zerovity:new-project` (or any manual `node .zerovity/console/server.js`) boots it.
  const consoleSrc = path.join(TEMPLATES_DIR, 'console');
  if (fs.existsSync(consoleSrc)) {
    copyDirRecursive(consoleSrc, consoleDir);
    result.console =
      fs.existsSync(path.join(consoleDir, 'server.js')) &&
      fs.existsSync(path.join(consoleDir, 'index.html'));
  }

  // Ensure the events stream file exists so tail/SSE has something to open immediately.
  const eventsPath = path.join(zerovityDir, 'events.jsonl');
  if (!fs.existsSync(eventsPath)) {
    fs.writeFileSync(eventsPath, '', 'utf8');
  }

  // Every Zerovity script is CommonJS. In a project whose package.json says "type": "module"
  // Node would load them as ESM and each one would die on `require is not defined`. The nearest
  // package.json wins, so a marker inside .zerovity/ keeps everything under it CommonJS
  // (hooks, console, loop, integrations, scripts) without touching the user's package.json.
  ensureCommonJsMarker(zerovityDir);

  // Scripts the commands and docs invoke as `node scripts/<name>.js`. The real (CommonJS)
  // copies live under .zerovity/scripts/; `scripts/<name>.js` is a module-type-neutral
  // launcher, because the user's scripts/ directory is theirs and cannot carry a marker.
  const scriptsSrcDir = path.join(PKG_ROOT, 'scripts');
  const SCRIPT_NAMES = ['build-knowledge-graph.js', 'learn-codebase.js', 'ado-setup.js', 'jira-setup.js'];
  if (fs.existsSync(path.join(scriptsSrcDir, 'build-knowledge-graph.js'))) {
    const realDir = path.join(zerovityDir, 'scripts');
    const scriptsDest = path.join(targetDir, 'scripts');
    fs.mkdirSync(realDir, { recursive: true });
    fs.mkdirSync(scriptsDest, { recursive: true });
    for (const name of SCRIPT_NAMES) {
      const src = path.join(scriptsSrcDir, name);
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, path.join(realDir, name));
      writeScriptLauncher(path.join(scriptsDest, name), name);
    }
    // File-inventory pre-pass used by /zerovity:map-codebase (tiktoken token counts per file)
    const enumerateSrc = path.join(scriptsSrcDir, 'enumerate-files-tokens.py');
    if (fs.existsSync(enumerateSrc)) fs.copyFileSync(enumerateSrc, path.join(scriptsDest, 'enumerate-files-tokens.py'));
    result.scripts = true;
  }

  // Loop machinery — PROCESS.md, SELF_IMPROVE.md, dashboard, lib/. Every
  // platform gets it uniformly under .zerovity/loop/ (side-stepping the fact
  // that most per-platform skill installers only copy SKILL.md, not the
  // skill's whole directory tree).
  //
  // PROCESS.md and SELF_IMPROVE.md are the editable per-project copies that
  // /zerovity:loop rewrites during self-improve. We do NOT overwrite them
  // on subsequent installs — that would destroy the compounding learning.
  const loopSrc = path.join(TEMPLATES_DIR, 'loop');
  if (fs.existsSync(loopSrc)) {
    fs.mkdirSync(loopDir, { recursive: true });
    // Always refresh the machinery (dashboard html, launcher, lib scripts).
    for (const sub of ['dashboard', 'lib']) {
      const src = path.join(loopSrc, sub);
      if (fs.existsSync(src)) copyDirRecursive(src, path.join(loopDir, sub));
    }
    // Only seed PROCESS.md / SELF_IMPROVE.md the first time so we don't
    // clobber the project's evolved copies on --update.
    for (const file of ['PROCESS.md', 'SELF_IMPROVE.md']) {
      const src = path.join(loopSrc, file);
      const dest = path.join(loopDir, file);
      if (fs.existsSync(src) && !fs.existsSync(dest)) fs.copyFileSync(src, dest);
    }
    result.loop = fs.existsSync(path.join(loopDir, 'lib', 'emit.cjs'));
  }

  // Azure DevOps integration — zero-dep REST client (setup.js/client.js/cli.js).
  // Pure library code with no per-project evolution, so it is always refreshed
  // on install/--update (unlike PROCESS.md/SELF_IMPROVE.md above). Credentials
  // are never part of this — they stay in ZEROVITY_ADO_* environment variables.
  const adoSrc = path.join(TEMPLATES_DIR, 'integrations', 'ado');
  if (fs.existsSync(adoSrc)) {
    const adoDest = path.join(zerovityDir, 'integrations', 'ado');
    copyDirRecursive(adoSrc, adoDest);
    result.adoIntegration =
      fs.existsSync(path.join(adoDest, 'client.js')) &&
      fs.existsSync(path.join(adoDest, 'setup.js')) &&
      fs.existsSync(path.join(adoDest, 'cli.js'));
  }

  // Jira Cloud integration — same shape/rationale as the ADO block above.
  const jiraSrc = path.join(TEMPLATES_DIR, 'integrations', 'jira');
  if (fs.existsSync(jiraSrc)) {
    const jiraDest = path.join(zerovityDir, 'integrations', 'jira');
    copyDirRecursive(jiraSrc, jiraDest);
    result.jiraIntegration =
      fs.existsSync(path.join(jiraDest, 'client.js')) &&
      fs.existsSync(path.join(jiraDest, 'setup.js')) &&
      fs.existsSync(path.join(jiraDest, 'cli.js'));
  }

  // Model routing config. User-owned once it exists (profile / overrides / fallbacks),
  // so it is only seeded the first time - never overwritten on update.
  const modelsSrc = path.join(TEMPLATES_DIR, 'models', 'models.json');
  const modelsDest = path.join(zerovityDir, 'models.json');
  if (fs.existsSync(modelsSrc) && !fs.existsSync(modelsDest)) {
    fs.copyFileSync(modelsSrc, modelsDest);
  }
  result.models = fs.existsSync(modelsDest);

  // Seed an empty-but-valid catalog placeholder + README so the path is discoverable.
  const catalogPath = path.join(zerovityDir, 'invariants', 'catalog.json');
  if (!fs.existsSync(catalogPath)) {
    fs.writeFileSync(catalogPath, JSON.stringify({
      version: 1,
      generatedBy: 'zerovity-installer (placeholder)',
      updated: new Date().toISOString().split('T')[0],
      note: 'Empty placeholder. Author real invariants with /zerovity:invariant-catalog.',
      invariants: [],
    }, null, 2), 'utf8');
  }

  // Keep the knowledge graph current on every platform: refresh it after each
  // commit (the one event hookless tools share). Conservative - see git-hook.js.
  const gitHook = installGraphGitHook(targetDir);
  result.gitHook = gitHook.status;

  // Tools with no hook system get their secret scan at commit time (see git-hook.js).
  if (opts.secretsGitHook) {
    result.secretsGitHook = installSecretsGitHook(targetDir).status;
  }

  process.stdout.write(`  [Zerovity] Core runtime installed → .zerovity/ (engine: ${result.engine ? 'yes' : 'no'}, graph: ${result.graph ? 'yes' : 'no'}, loop: ${result.loop ? 'yes' : 'no'}, console: ${result.console ? 'yes' : 'no'}, emitter: ${result.emitter ? 'yes' : 'no'}, ado: ${result.adoIntegration ? 'yes' : 'no'}, jira: ${result.jiraIntegration ? 'yes' : 'no'}, git graph hook: ${result.gitHook})\n`);
  return result;
}

module.exports = { installzerovityCore, ensureCommonJsMarker, writeScriptLauncher };
