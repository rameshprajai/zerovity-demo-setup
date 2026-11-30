'use strict';

/**
 * engine-registry.js
 *
 * The Zerovity engine is a *shared* home-directory install: every Claude-Code
 * project references `@~/.claude/get-things-done/…`. Removing it from
 * Project A therefore silently breaks Projects B, C, … that still use it.
 *
 * This module tracks which project paths currently rely on the shared engine
 * so the uninstaller can decide whether to leave it in place, and provides an
 * explicit `--purge-engine` escape hatch for users who genuinely want it gone.
 *
 * Registry format (`<engineDir>/.zerovity-installs.json`):
 *   {
 *     "version": 1,
 *     "projects": ["<absolute-path>", ...],
 *     "updated_at": "<iso>"
 *   }
 *
 * The registry is best-effort — a missing or malformed file is treated as
 * "unknown installs", which biases toward *preserving* the engine (never
 * silently breaking a project you don't know about). Explicit purge overrides.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const ENGINE_HOME = path.join(os.homedir(), '.claude', 'get-things-done');
const REGISTRY_FILE = path.join(ENGINE_HOME, '.zerovity-installs.json');

function _normalize(p) {
  // Canonicalize so different spellings of the same project path collapse.
  try { return path.resolve(p); } catch { return p; }
}

function _load() {
  try {
    const raw = fs.readFileSync(REGISTRY_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !Array.isArray(data.projects)) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function _save(data) {
  try {
    fs.mkdirSync(ENGINE_HOME, { recursive: true });
    data.updated_at = new Date().toISOString();
    fs.writeFileSync(REGISTRY_FILE, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Register a project as a user of the shared engine. Called during install.
 * Idempotent — re-registering the same path is a no-op.
 */
function registerProject(projectDir) {
  const p = _normalize(projectDir);
  const data = _load() || { version: 1, projects: [] };
  if (!data.projects.includes(p)) data.projects.push(p);
  return _save(data);
}

/**
 * Unregister a project. Called during uninstall — the project no longer
 * relies on the shared engine.
 * Returns { remaining, existed }.
 * - remaining: how many *other* projects still depend on the engine
 *   (Infinity if the registry is missing/malformed → treat as "unknown, don't delete").
 * - existed: whether the registry file existed at all.
 */
function unregisterProject(projectDir) {
  const p = _normalize(projectDir);
  const data = _load();
  if (!data) return { remaining: Infinity, existed: false };
  const before = data.projects.length;
  data.projects = data.projects.filter(x => x !== p);
  _save(data);
  return { remaining: data.projects.length, existed: true, was_registered: data.projects.length < before };
}

/**
 * Number of projects the registry currently knows about.
 * Infinity when unknown — signals "err on the side of preservation".
 */
function projectCount() {
  const data = _load();
  return data ? data.projects.length : Infinity;
}

module.exports = {
  ENGINE_HOME,
  REGISTRY_FILE,
  registerProject,
  unregisterProject,
  projectCount,
};
