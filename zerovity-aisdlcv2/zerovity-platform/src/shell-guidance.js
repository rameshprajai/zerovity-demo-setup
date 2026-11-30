'use strict';

/**
 * shell-guidance.js
 *
 * One compact instruction block, shared by every generated instruction file
 * (CLAUDE.md, AGENTS.md, copilot-instructions.md), telling agents how to read the
 * bash snippets in Zerovity workflows when their shell is not bash (PowerShell on
 * Windows). Kept short on purpose: it is loaded into context every session. The
 * full translation table lives in the engine reference `sdk-boilerplate.md`.
 */

/**
 * @returns {string} markdown section (no leading/trailing blank lines)
 */
function shellGuidance() {
  return [
    '## Shell',
    '',
    'Zerovity workflow snippets are written in bash. They describe what to run, they are not scripts to paste.',
    'If your shell is PowerShell, or a snippet fails to parse, translate it instead of retrying it:',
    'run each `node … zerovity-tools.cjs …` call as written, one per command; read `VAR=$(cmd)` as "remember the output";',
    'read `A || B` as "if A fails, do B"; use your file tools instead of `ls` / `cat` / `grep` pipelines.',
    'Never skip a step because its snippet is bash-only.',
  ].join('\n');
}

module.exports = { shellGuidance };
