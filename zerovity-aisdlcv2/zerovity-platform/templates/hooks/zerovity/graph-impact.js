#!/usr/bin/env node
'use strict';

/**
 * Zerovity Hook: graph-impact
 *
 * Trigger: PostToolUse on Write / Edit / MultiEdit
 *
 * After a file is changed, tells the agent which other files depend on it, using
 * the codebase knowledge graph. Designed to cost almost nothing:
 *   - silent when there is no graph, the file is not in it, or nothing depends on it
 *   - reports each file at most once per session
 *   - lists at most 5 dependents
 * Output uses the PostToolUse `additionalContext` channel; hosts that ignore it
 * simply drop the text. Never blocks and always exits 0.
 *
 * Hookless platforms get the same information from the instruction files
 * (`graph-query.cjs impact <file>`); see src/graph-guidance.js.
 */

const fs = require('fs');
const path = require('path');

const cwd = process.cwd();
const SEEN = path.join(cwd, '.zerovity', '.impact-seen.json');
const MAX_LISTED = 5;

function toRel(filePath) {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
  return path.relative(cwd, abs).split(path.sep).join('/');
}

function loadSeen(sessionId) {
  try {
    const s = JSON.parse(fs.readFileSync(SEEN, 'utf8'));
    if (s && s.session === sessionId && Array.isArray(s.files)) return s;
  } catch (_) { /* first edit of the session */ }
  return { session: sessionId, files: [] };
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  try {
    const payload = JSON.parse(input || '{}');
    const target = payload.tool_input && payload.tool_input.file_path;
    if (!target) return process.exit(0);

    const rel = toRel(target);
    if (rel.startsWith('..') || rel.startsWith('.zerovity/') || rel.startsWith('.planning/')) return process.exit(0);

    const sessionId = payload.session_id || 'unknown';
    const seen = loadSeen(sessionId);
    if (seen.files.includes(rel)) return process.exit(0);

    const graph = require(path.join(__dirname, 'lib', 'graph-query.cjs'));
    const r = graph.impact(cwd, rel);
    if (r.error || !r.dependents || r.dependents.length === 0) return process.exit(0);

    seen.files.push(rel);
    try {
      fs.mkdirSync(path.dirname(SEEN), { recursive: true });
      fs.writeFileSync(SEEN, JSON.stringify(seen), 'utf8');
    } catch (_) { /* dedupe is best-effort */ }

    const listed = r.dependents.slice(0, MAX_LISTED).join(', ');
    const more = r.dependents.length > MAX_LISTED ? ` (+${r.dependents.length - MAX_LISTED} more)` : '';
    const message = `[Zerovity] Impact: ${rel} is used by ${r.dependents.length} file(s): ${listed}${more}.` +
      `${r.is_hub ? ' This is a hub file - keep its interface stable.' : ''} Check they still work.`;

    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message },
    }) + '\n');
  } catch (_) { /* never block an edit */ }
  process.exit(0);
});
