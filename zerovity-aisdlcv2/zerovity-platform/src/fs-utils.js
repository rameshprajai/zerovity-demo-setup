'use strict';

const fs = require('fs');
const path = require('path');

// File types whose contents a `transform` is applied to; everything else is copied byte-for-byte.
const TEXT_EXTS = new Set(['.md', '.mdc', '.txt', '.json', '.toml', '.yaml', '.yml']);

/**
 * Recursively copy a directory tree from src to dest.
 *
 * - If `src` does not exist, this is a no-op and returns 0. Every historical
 *   caller either checked `existsSync` themselves or relied on install-claude's
 *   built-in guard; a single, guarded helper covers both cases.
 * - Returns the number of *files* copied so callers that want to log progress
 *   (e.g. install-cursor's hook copy loop) don't need a second recursion.
 * - An optional `transform(text, filePath)` is applied to text files (see
 *   TEXT_EXTS), e.g. to map Claude-style paths onto another platform's layout.
 *
 * @param {string} src  Source directory
 * @param {string} dest Destination directory
 * @param {(text: string, filePath: string) => string} [transform]
 * @returns {number}    Files copied
 */
function copyDirRecursive(src, dest, transform) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      count += copyDirRecursive(s, d, transform);
    } else if (typeof transform === 'function' && TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      fs.writeFileSync(d, transform(fs.readFileSync(s, 'utf8'), s), 'utf8');
      count++;
    } else {
      fs.copyFileSync(s, d);
      count++;
    }
  }
  return count;
}

module.exports = { copyDirRecursive };
