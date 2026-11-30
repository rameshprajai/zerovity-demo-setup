'use strict';

/**
 * install-engine.js
 *
 * Claude Code installs the workflow engine to ~/.claude/get-things-done/ (see
 * install-claude.js). Every other platform used to receive commands that point
 * at that location without ever receiving the engine, so workflow and
 * zerovity-tools calls resolved to nothing.
 *
 * This installs a project-local copy at .zerovity/engine/ with the platform's
 * path layout applied, and is safe to call repeatedly (it overwrites in place).
 */

const fs = require('fs');
const path = require('path');
const { copyGtdEngine } = require('./install-claude');
const { rewritePlatformPaths, PROJECT_ENGINE_DIR, getPlatform } = require('./platform-paths');

const ENGINE_SRC = path.join(__dirname, '..', 'get-things-done');

/**
 * @param {string} targetDir   - project root
 * @param {string} platformKey - non-Claude platform key (e.g. 'kiro')
 * @returns {{ installed: boolean, dir: string }}
 */
function installProjectEngine(targetDir, platformKey) {
  const dest = path.join(targetDir, ...PROJECT_ENGINE_DIR.split('/'));
  if (!getPlatform(platformKey) || platformKey === 'claude') {
    return { installed: false, dir: dest };
  }
  if (!fs.existsSync(ENGINE_SRC)) {
    process.stderr.write(`[Zerovity] Warning: engine source not found at ${ENGINE_SRC}\n`);
    return { installed: false, dir: dest };
  }
  copyGtdEngine(ENGINE_SRC, dest, text => rewritePlatformPaths(text, platformKey));
  process.stdout.write(`  [Zerovity] Installed workflow engine → ${PROJECT_ENGINE_DIR}/\n`);
  return { installed: true, dir: dest };
}

module.exports = { installProjectEngine };
