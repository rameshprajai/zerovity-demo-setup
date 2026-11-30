'use strict';

/**
 * Point HOME / USERPROFILE at a throwaway directory.
 *
 * Installers write to the user's home (the shared engine in ~/.claude, the engine registry,
 * the optional plugin cache). A test that does not isolate it modifies the real profile of
 * whoever runs the suite. Require this FIRST, before any module under src/, because some of
 * them resolve os.homedir() at load time.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-test-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
// Never reach the network from tests (third-party plugin install is opt-in anyway).
delete process.env.ZEROVITY_UA;

process.on('exit', () => {
  try { fs.rmSync(home, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
});

module.exports = { home };
