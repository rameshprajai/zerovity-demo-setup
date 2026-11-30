'use strict';

/**
 * managed-block.js
 *
 * Zerovity writes instruction files that users often already own (CLAUDE.md,
 * AGENTS.md, GEMINI.md, .github/copilot-instructions.md). Writing them wholesale
 * destroys the user's content on install, and deleting them on uninstall destroys
 * it again. Instead Zerovity owns ONLY a marker-delimited block:
 *
 *   - file missing                  -> created containing just the block
 *   - file exists, no block         -> block appended; user content untouched
 *   - file exists, block present    -> block replaced in place (idempotent)
 *   - uninstall                     -> block removed; file deleted only if nothing else is left
 *
 * Zero dependencies.
 */

const fs = require('fs');
const path = require('path');

const BEGIN = '<!-- zerovity:begin (managed block - edits inside are overwritten on update) -->';
const END = '<!-- zerovity:end -->';

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BLOCK_RE = new RegExp(`${escapeRe(BEGIN)}[\\s\\S]*?${escapeRe(END)}\\n?`, 'g');
// Older/hand-edited markers: accept any "zerovity:begin ... -->" opener.
const LOOSE_RE = /<!-- zerovity:begin[^>]*-->[\s\S]*?<!-- zerovity:end -->\n?/g;

function wrap(content) {
  return `${BEGIN}\n${String(content).replace(/\s+$/, '')}\n${END}\n`;
}

/**
 * Create or update the managed block in `filePath`.
 * @returns {{ path: string, action: 'created'|'appended'|'updated'|'unchanged' }}
 */
function writeManagedBlock(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const block = wrap(content);

  let existing = null;
  try { existing = fs.readFileSync(filePath, 'utf8'); } catch (_) { /* new file */ }

  if (existing === null) {
    fs.writeFileSync(filePath, block, 'utf8');
    return { path: filePath, action: 'created' };
  }

  let next;
  let action;
  if (LOOSE_RE.test(existing)) {
    LOOSE_RE.lastIndex = 0;
    let replaced = false;
    // Replace the first block, drop any duplicates.
    next = existing.replace(LOOSE_RE, () => {
      if (replaced) return '';
      replaced = true;
      return block;
    });
    action = 'updated';
  } else {
    LOOSE_RE.lastIndex = 0;
    const sep = existing.length === 0 ? '' : existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    next = existing + sep + block;
    action = 'appended';
  }
  if (next === existing) return { path: filePath, action: 'unchanged' };
  fs.writeFileSync(filePath, next, 'utf8');
  return { path: filePath, action };
}

/**
 * Remove the managed block. Deletes the file when nothing but whitespace remains.
 * @returns {boolean} whether the file was touched
 */
function removeManagedBlock(filePath) {
  let text;
  try { text = fs.readFileSync(filePath, 'utf8'); } catch (_) { return false; }
  LOOSE_RE.lastIndex = 0;
  if (!LOOSE_RE.test(text)) return false;
  LOOSE_RE.lastIndex = 0;
  const rest = text.replace(LOOSE_RE, '').replace(/\n{3,}/g, '\n\n');
  try {
    if (rest.trim() === '') fs.unlinkSync(filePath);
    else fs.writeFileSync(filePath, rest.replace(/\s+$/, '') + '\n', 'utf8');
  } catch (_) { return false; }
  return true;
}

/** True when the file contains a Zerovity managed block. */
function hasManagedBlock(filePath) {
  try {
    const t = fs.readFileSync(filePath, 'utf8');
    LOOSE_RE.lastIndex = 0;
    return LOOSE_RE.test(t);
  } catch (_) { return false; }
}

module.exports = { writeManagedBlock, removeManagedBlock, hasManagedBlock, BEGIN, END, BLOCK_RE };
