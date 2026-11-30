#!/usr/bin/env node
/**
 * Zerovity Hook: knowledge-sync
 *
 * Trigger: session_end
 *
 * After each session, checks if any new patterns were introduced
 * (new files created, specs marked as implemented) and triggers
 * a lightweight knowledge sync if needed.
 *
 * This keeps .zerovity/knowledge/ fresh without requiring manual
 * /zerovity:learn runs after every session.
 *
 * It also refreshes the codebase knowledge graph (graph.json) so impact analysis
 * in the next session reflects this session's edits. The refresh is a no-op
 * when no source file changed.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');

const cwd = process.cwd();
const knowledgeDir = path.join(cwd, '.zerovity', 'knowledge');
const syncLogPath = path.join(knowledgeDir, 'SYNC_LOG.md');

function readFile(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } }
function writeFile(p, c) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c, 'utf8'); }
function log(m) { process.stderr.write(`[Zerovity] ${m}\n`); }

/**
 * Ask git for changed files. Windows-safe: no bash `2>/dev/null || fallback`
 * chaining (execSync uses cmd.exe on Windows and would parse-error on that
 * form, silently returning []). Instead we run each git query in its own
 * try/catch; stderr is captured by `stdio: ['pipe','pipe','pipe']` so nothing
 * leaks to the user's terminal.
 */
function getChangedFiles() {
  const runGit = (args) => {
    try {
      return execSync(args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
        .trim()
        .split('\n')
        .filter(Boolean);
    } catch {
      return null;
    }
  };
  // Primary: diff since the previous commit (typical case after a work session).
  const sinceLast = runGit('git diff --name-only HEAD~1 HEAD');
  if (sinceLast && sinceLast.length > 0) return sinceLast;
  // Fallback: staged changes (first commit on a fresh branch, no HEAD~1).
  const staged = runGit('git diff --name-only --cached');
  return staged || [];
}

function shouldSync(changedFiles) {
  // Sync if:
  // - New source files were added (potential new patterns)
  // - A spec was modified (potential new domain knowledge)
  // - Architecture docs changed (potential ADR updates)
  const triggers = [
    /^src\//, /^lib\//, /^app\//,                          // New source files
    /^specs\/.*\/spec\.md$/,                               // Spec changes
    /^ARCHITECTURE\.md$/, /^docs\/adr\//,                  // Architecture changes
    /^CONTRIBUTING\.md$/, /^CODING_STANDARDS\.md$/,        // Guideline changes
  ];
  return changedFiles.some(f => triggers.some(pattern => pattern.test(f)));
}

function updateSyncLog(event) {
  const now = new Date().toISOString().split('T')[0];
  const entry = `| ${now} | ${event} | auto (session-end hook) |\n`;
  let log = readFile(syncLogPath) || '# Knowledge Sync Log\n\n| Date | Event | Trigger |\n|------|-------|--------|\n';
  writeFile(syncLogPath, log + entry);
}

// Main
try {
  const changedFiles = getChangedFiles();

  if (changedFiles.length > 0 && shouldSync(changedFiles)) {
    log('Detected relevant changes — queuing knowledge sync...');
    log(`Changed files: ${changedFiles.slice(0, 5).join(', ')}${changedFiles.length > 5 ? '...' : ''}`);
    log('Run /zerovity:learn --all && /zerovity:knowledge-sync to update knowledge base.');
    updateSyncLog(`session-end: ${changedFiles.length} changed files detected`);
  } else {
    log('Session ended — no knowledge sync needed.');
  }
} catch (e) {
  process.stderr.write(`[Zerovity] knowledge-sync hook error: ${e.message}\n`);
}

// Refresh the knowledge graph (never fails the hook).
try {
  const runner = path.join(__dirname, 'hook-runner.js');
  if (fs.existsSync(runner)) {
    spawnSync(process.execPath, [runner, 'graph-update'], { cwd, encoding: 'utf8', timeout: 5 * 60 * 1000 });
  }
} catch (e) {
  process.stderr.write(`[Zerovity] graph refresh skipped: ${e.message}\n`);
}
