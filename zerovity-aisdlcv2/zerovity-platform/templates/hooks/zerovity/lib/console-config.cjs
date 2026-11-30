'use strict';

/**
 * console-config.cjs - where this project's Agent Console lives.
 *
 *   mode "local"   dashboard runs on this machine (started by /zerovity:new-project); events are
 *                  written to .zerovity/events.jsonl and the local server tails that file.
 *   mode "remote"  a shared dashboard (hub) on another machine; events are written locally AND pushed
 *                  to <url>/emit so every developer's / agent's session shows up as a tab there.
 *   mode "off"     no dashboard.
 *
 * Files (project first, then the user's home as a default):
 *   .zerovity/console.json    { version, mode, url? }
 *   .zerovity/console.secret  the hub's access token (kept out of git via .git/info/exclude)
 * Environment overrides: ZEROVITY_CONSOLE_MODE, ZEROVITY_CONSOLE_URL, ZEROVITY_CONSOLE_TOKEN.
 *
 * Zero dependencies; used by the emitter, the launcher and the installer.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_PORT = 8787;
const MODES = ['local', 'remote', 'off'];

/**
 * Turn what a person types into a base URL.
 *   "10.0.0.5"  -> http://10.0.0.5:8787      "dash.corp:9000" -> http://dash.corp:9000
 *   "https://dash.corp" -> https://dash.corp  (path / query / hash are dropped)
 * @returns {{ ok: boolean, url?: string, error?: string }}
 */
function normalizeAddress(input) {
  let s = String(input == null ? '' : input).trim();
  if (!s) return { ok: false, error: 'address is empty' };
  if (/\s/.test(s)) return { ok: false, error: 'address must not contain spaces' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  let u;
  try { u = new URL(s); } catch (_) { return { ok: false, error: `"${input}" is not a valid address` }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'only http:// and https:// addresses are supported' };
  if (!u.hostname) return { ok: false, error: 'address has no host' };
  if (u.username || u.password) return { ok: false, error: 'put the token in the token field, not in the address' };
  const port = u.port || (u.protocol === 'http:' ? String(DEFAULT_PORT) : '');
  return { ok: true, url: `${u.protocol}//${u.hostname.includes(':') ? `[${u.hostname.replace(/^\[|\]$/g, '')}]` : u.hostname}${port ? ':' + port : ''}` };
}

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
const readText = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (_) { return ''; } };

/**
 * @param {string} projectDir
 * @returns {{ mode: 'local'|'remote'|'off', url: string|null, token: string, source: string }}
 */
function read(projectDir) {
  const dirs = [path.join(projectDir, '.zerovity'), path.join(os.homedir(), '.zerovity')];
  let cfg = null, from = null;
  for (const d of dirs) {
    const j = readJson(path.join(d, 'console.json'));
    if (j && typeof j === 'object') { cfg = j; from = d; break; }
  }
  let mode = cfg && MODES.includes(cfg.mode) ? cfg.mode : 'local';
  let url = cfg && typeof cfg.url === 'string' ? cfg.url : null;
  let token = from ? readText(path.join(from, 'console.secret')) : '';

  if (process.env.ZEROVITY_CONSOLE_MODE && MODES.includes(process.env.ZEROVITY_CONSOLE_MODE)) mode = process.env.ZEROVITY_CONSOLE_MODE;
  if (process.env.ZEROVITY_CONSOLE_URL) { const n = normalizeAddress(process.env.ZEROVITY_CONSOLE_URL); if (n.ok) { url = n.url; if (!cfg) mode = 'remote'; } }
  if (process.env.ZEROVITY_CONSOLE_TOKEN) token = process.env.ZEROVITY_CONSOLE_TOKEN.trim();
  if (mode === 'remote' && !url) mode = 'local';          // a remote config without an address cannot work
  return { mode, url, token, source: from ? path.join(from, 'console.json') : (process.env.ZEROVITY_CONSOLE_URL ? 'env' : 'default') };
}

/**
 * @param {string} projectDir
 * @param {{ mode: string, url?: string, token?: string }} cfg
 */
function write(projectDir, cfg) {
  if (!MODES.includes(cfg.mode)) throw new Error(`invalid console mode: ${cfg.mode}`);
  const dir = path.join(projectDir, '.zerovity');
  fs.mkdirSync(dir, { recursive: true });
  const body = { version: 1, mode: cfg.mode };
  if (cfg.mode === 'remote') {
    const n = normalizeAddress(cfg.url);
    if (!n.ok) throw new Error(n.error);
    body.url = n.url;
  }
  fs.writeFileSync(path.join(dir, 'console.json'), JSON.stringify(body, null, 2) + '\n', 'utf8');

  const secret = path.join(dir, 'console.secret');
  if (cfg.mode === 'remote' && cfg.token) {
    fs.writeFileSync(secret, String(cfg.token).trim() + '\n', { encoding: 'utf8', mode: 0o600 });
    // The token must not be committed: exclude it locally (never edits the team's .gitignore).
    try {
      const gitDir = path.join(projectDir, '.git');
      if (fs.statSync(gitDir).isDirectory()) {
        const ex = path.join(gitDir, 'info', 'exclude');
        fs.mkdirSync(path.dirname(ex), { recursive: true });
        const cur = readText(ex);
        if (!/^\.zerovity\/console\.secret$/m.test(cur)) fs.appendFileSync(ex, (cur ? '\n' : '') + '.zerovity/console.secret\n', 'utf8');
      }
    } catch (_) { /* not a git checkout */ }
  } else if (cfg.mode !== 'remote') {
    try { fs.unlinkSync(secret); } catch (_) { /* none */ }
  }
  return body;
}

module.exports = { normalizeAddress, read, write, DEFAULT_PORT, MODES };
