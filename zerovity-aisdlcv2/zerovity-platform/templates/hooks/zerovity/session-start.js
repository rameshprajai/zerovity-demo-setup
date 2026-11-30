#!/usr/bin/env node
'use strict';

/**
 * Zerovity Session Start Hook
 * Loads profile and tech stack context at the start of each session.
 * Writes a session start entry to the audit log.
 */

const fs = require('fs');
const path = require('path');

const AUDIT_LOG = path.join(process.cwd(), '.zerovity', 'audit.jsonl');
// Cross-hook context sidecar — a tiny JSON file with just the fields other
// hooks need (currently: profile + stack summary). Every PostToolUse fires a
// fresh audit-trail process which historically re-parsed stack.json for the
// profile string alone. Writing this once at session-start lets those hot-path
// hooks read a ~50 byte file instead. Falls back to stack.json on miss.
const CONTEXT_CACHE = path.join(process.cwd(), '.zerovity', '.session-context.json');

let inputData = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { inputData += chunk; });
process.stdin.on('end', () => {
  let hookInput = {};
  try { hookInput = JSON.parse(inputData); } catch (_) { /* no payload */ }
  const sessionId = hookInput.session_id || process.env.CLAUDE_SESSION_ID || `session-${Date.now()}`;

  // Try to read current stack config
  let stack = {};
  let profile = 'default';
  try {
    const stackPath = path.join(process.cwd(), '.zerovity', 'stack.json');
    stack = JSON.parse(fs.readFileSync(stackPath, 'utf8'));
    profile = stack.profile || 'default';
  } catch (_) {
    // No stack.json — new installation or not installed
  }

  // Write the session-context sidecar for other hooks to reuse this session.
  // Best-effort — never block the session on write failure.
  try {
    const sidecar = {
      session_id: sessionId,
      profile,
      stack_summary: {
        frontend: stack.frontend?.framework || null,
        backend: stack.backend?.language || null,
        database: stack.database?.primary || null,
      },
      written_at: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(CONTEXT_CACHE), { recursive: true });
    fs.writeFileSync(CONTEXT_CACHE, JSON.stringify(sidecar), 'utf8');
  } catch (_) { /* best-effort */ }

  // Tell the Agent Console a session began, and make its id available to later commands.
  // Claude Code lets a SessionStart hook append `export` lines to $CLAUDE_ENV_FILE; every Bash call in
  // this session then sees ZEROVITY_SESSION_ID, so events emitted by workflow commands land in this
  // session's tab even when several sessions run in the same project at once.
  try {
    const safe = String(sessionId).replace(/[^\w.-]/g, '_');
    if (process.env.CLAUDE_ENV_FILE) {
      fs.appendFileSync(process.env.CLAUDE_ENV_FILE, `export ZEROVITY_SESSION_ID="${safe}"\nexport ZEROVITY_PLATFORM="claude"\n`, 'utf8');
    }
    // Fallback for tools that cannot export env: the most recent session in this project.
    fs.writeFileSync(path.join(process.cwd(), '.zerovity', 'session.json'),
      JSON.stringify({ id: sessionId, platform: 'claude', model: hookInput.model || null, source: hookInput.source || null, startedAt: new Date().toISOString() }), 'utf8');
    const { emit } = require(path.join(__dirname, 'lib', 'emit-event.cjs'));
    emit({
      type: 'session', status: 'running', session: sessionId, platform: 'claude',
      agent: 'zerovity-orchestrator', title: hookInput.source === 'resume' ? 'session resumed' : 'session started',
      ...(hookInput.model ? { model: hookInput.model } : {}),
      detail: `${profile}${stack.frontend?.framework ? ' · ' + stack.frontend.framework : ''}${stack.backend?.language ? ' · ' + stack.backend.language : ''}`,
    });
  } catch (_) { /* the console is optional */ }

  // Write audit entry
  const entry = {
    ts: new Date().toISOString(),
    hook: 'session-start',
    event: 'session_start',
    session_id: sessionId,
    profile: profile,
    stack_configured: Object.keys(stack).length > 0,
    installed_skills: stack.installed_components ? stack.installed_components.skills : [],
  };

  try {
    fs.mkdirSync(path.dirname(AUDIT_LOG), { recursive: true });
    fs.appendFileSync(AUDIT_LOG, JSON.stringify(entry) + '\n', 'utf8');
  } catch (_) {}

  // Output context injection (printed to stdout for Claude to read)
  if (Object.keys(stack).length > 0) {
    const fe = stack.frontend || {};
    const be = stack.backend || {};
    const db = stack.database || {};

    const contextLines = [
      `[Zerovity] Session started — Profile: ${profile}`,
    ];

    if (fe.framework) contextLines.push(`  Frontend: ${fe.framework}${fe.version ? ' ' + fe.version : ''}`);
    if (be.language) contextLines.push(`  Backend: ${be.language}${be.language_version ? ' ' + be.language_version : ''}${be.framework ? ' + ' + be.framework : ''}`);
    if (db.primary) contextLines.push(`  Database: ${db.primary}${db.primary_version ? ' ' + db.primary_version : ''}`);

    if (stack.installed_components) {
      const { skills } = stack.installed_components;
      if (skills && skills.length) {
        contextLines.push(`  Active skills: ${skills.slice(0, 6).join(', ')}${skills.length > 6 ? '...' : ''}`);
      }
    }

    process.stderr.write(contextLines.join('\n') + '\n');
  }

  process.exit(0);
});
