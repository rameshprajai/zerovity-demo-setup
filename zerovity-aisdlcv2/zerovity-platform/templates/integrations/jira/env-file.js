'use strict';

/**
 * Zerovity — .env.zerovity loader (Jira copy)
 * ----------------------------------------------
 * Identical logic to templates/integrations/ado/env-file.js — duplicated
 * rather than shared so each integration directory stays a self-contained
 * unit that install-zerovity-core.js can copy wholesale. See the ADO
 * version for full comments.
 */

const fs = require('fs');
const path = require('path');

let loaded = false;

function parseEnvFile(text) {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ') ? line.slice('export '.length) : line;
    const eq = withoutExport.indexOf('=');
    if (eq === -1) continue;
    const key = withoutExport.slice(0, eq).trim();
    let value = withoutExport.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) result[key] = value;
  }
  return result;
}

function loadEnvFileOnce(projectRoot, force) {
  const root = projectRoot || process.cwd();
  const filePath = path.join(root, '.env.zerovity');

  if (loaded && !force) {
    return { loaded: false, path: filePath, keysApplied: [] };
  }
  loaded = true;

  if (!fs.existsSync(filePath)) {
    return { loaded: false, path: filePath, keysApplied: [] };
  }

  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return { loaded: false, path: filePath, keysApplied: [] };
  }

  const parsed = parseEnvFile(text);
  const keysApplied = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
      keysApplied.push(key);
    }
  }
  return { loaded: true, path: filePath, keysApplied };
}

module.exports = { loadEnvFileOnce, parseEnvFile };
