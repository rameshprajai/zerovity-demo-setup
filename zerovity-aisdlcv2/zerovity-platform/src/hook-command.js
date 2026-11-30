'use strict';

/**
 * hook-command.js
 *
 * Builds the shell command a host tool runs for a Zerovity hook script.
 *
 * The old form, `node .zerovity/hooks/x.js`, resolves against the tool's current working
 * directory, so it fails with MODULE_NOT_FOUND whenever that is not the project root
 * (session started from a subdirectory, worktrees, global installs). A baked absolute path
 * would fix that but breaks teammates when the settings file is committed.
 *
 * The launcher below is shell-agnostic (bash, cmd.exe, PowerShell), contains no `$VAR`
 * expansion, and resolves at fire time:
 *   1. the project root = the tool's project-dir variable (CLAUDE_PROJECT_DIR, ...), else cwd;
 *   2. `<root>/.zerovity/hooks/<script>`; for global installs, falling back to the copy in
 *      the user's home when the project has a `.zerovity` directory of its own;
 *   3. if neither exists the hook is silently skipped, so a global install never breaks (or
 *      pollutes with a stray `.zerovity/`) projects that do not use Zerovity, and hooks left
 *      behind by an uninstall are harmless.
 */

const SCRIPT = '[\\w.-]+\\.js';

// Recognises every spelling Zerovity has ever registered, so re-installs migrate cleanly.
const MANAGED_RES = [
  new RegExp(`^node \\.zerovity/hooks/(${SCRIPT})( [\\w:-]+)*$`),             // legacy relative form
  new RegExp(`^node -e ".*'\\.zerovity','hooks','(${SCRIPT})'.*"$`),         // launcher form (local + global)
];

/** @returns {string|null} the script file name when `cmd` is a Zerovity-managed hook command. */
function scriptOfManagedCommand(cmd) {
  if (typeof cmd !== 'string') return null;
  for (const re of MANAGED_RES) {
    const m = cmd.match(re);
    if (m) return m[1];
  }
  return null;
}

/**
 * @param {string} scriptFile - e.g. 'session-start.js'
 * @param {object} [opts]
 * @param {boolean}  [opts.global]       register a launcher that is safe in projects without Zerovity
 * @param {string}   [opts.homeHooksDir] absolute `<home>/.zerovity/hooks`, the global fallback
 * @param {string[]} [opts.args]         arguments passed to the script (process.argv[2...])
 * @param {string[]} [opts.rootEnv]      project-dir environment variables, in priority order
 */
function buildHookCommand(scriptFile, opts = {}) {
  if (!new RegExp(`^${SCRIPT}$`).test(scriptFile)) throw new Error(`invalid hook script name: ${scriptFile}`);
  const rootEnv = (opts.rootEnv && opts.rootEnv.length ? opts.rootEnv : ['CLAUDE_PROJECT_DIR']);
  for (const v of rootEnv) if (!/^[A-Z][A-Z0-9_]*$/.test(v)) throw new Error(`invalid env var name: ${v}`);
  const args = (opts.args || []);
  for (const a of args) if (!/^[\w:-]+$/.test(a)) throw new Error(`invalid hook argument: ${a}`);

  const rootExpr = rootEnv.map(v => `process.env.${v}`).concat('process.cwd()').join('||');
  const proj = `var p=require('path'),fs=require('fs'),r=${rootExpr}`;
  const argv = args.length ? `process.argv=[process.argv[0],f${args.map(a => `,'${a}'`).join('')}];` : '';
  const run = `if(f){process.chdir(r);${argv}require(f)}`;

  if (!opts.global) {
    // Skips silently when the script is absent (project without Zerovity, or after uninstall).
    return `node -e "${proj},f=p.join(r,'.zerovity','hooks','${scriptFile}');if(!fs.existsSync(f))f=null;${run}"`;
  }
  // The home path is embedded in a JS single-quoted string inside a shell double-quoted
  // argument. Characters that any of bash / cmd.exe / PowerShell would expand or terminate are
  // refused (the project-local copy still works; only the home fallback is dropped).
  const rawHome = String(opts.homeHooksDir || '').replace(/\\/g, '/');
  const safe = rawHome && !/["`$%!]/.test(rawHome);
  const home = `'${safe ? rawHome.replace(/'/g, "\\'") : ''}'`;
  return `node -e "${proj},f=p.join(r,'.zerovity','hooks','${scriptFile}'),g=${home}+'/${scriptFile}';` +
    `if(!fs.existsSync(f)){f=${safe ? "fs.existsSync(p.join(r,'.zerovity'))&&fs.existsSync(g)?g:null" : 'null'}}` +
    `${run}"`;
}

module.exports = { buildHookCommand, scriptOfManagedCommand };
