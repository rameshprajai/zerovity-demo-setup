'use strict';

/**
 * graph-guidance.js
 *
 * One compact instruction block, shared by every generated instruction file
 * (CLAUDE.md, AGENTS.md, copilot-instructions.md), telling agents to use the
 * codebase knowledge graph for impact analysis before a change and to keep it
 * current after. Kept short on purpose: it is loaded into context every session.
 *
 * Platforms with hooks also get this automatically (a post-edit impact hint and a
 * session-end graph refresh); the text is the contract for platforms without.
 */

/**
 * @returns {string} markdown section (no leading/trailing blank lines)
 */
function graphGuidance() {
  return [
    '## Knowledge graph — use it for every change',
    '',
    'Before editing a file, check what depends on it:',
    '`node .zerovity/hooks/lib/graph-query.cjs impact <file>` — `is_hub: true` means high blast radius.',
    'For everything you have changed so far: `node .zerovity/hooks/lib/graph-query.cjs changed`.',
    '',
    'If `node .zerovity/hooks/lib/graph-query.cjs status` shows `"stale": true` (or there is no graph),',
    'refresh it first: `node scripts/build-knowledge-graph.js --update`.',
    '',
    'When the task is done, run `node .zerovity/hooks/hook-runner.js graph-update` (no-op if nothing changed)',
    'and review any file listed under `affected` that you did not intend to touch.',
  ].join('\n');
}

module.exports = { graphGuidance };
