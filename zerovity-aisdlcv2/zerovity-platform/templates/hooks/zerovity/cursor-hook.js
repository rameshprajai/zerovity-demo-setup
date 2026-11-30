#!/usr/bin/env node
'use strict';

/**
 * Zerovity Cursor hook adapter
 * ----------------------------
 * Cursor hooks (.cursor/hooks.json) speak a different protocol from Claude Code's: Cursor sends
 * its own JSON on stdin (tool_name, tool_input, workspace_roots, ...) and reads a JSON reply on
 * stdout. This adapter translates that into the same checks the other platforms run:
 *
 *   node .zerovity/hooks/cursor-hook.js session-start   inject the stack/context manifest
 *   node .zerovity/hooks/cursor-hook.js pre-tool        block writes that contain a hardcoded secret
 *   node .zerovity/hooks/cursor-hook.js post-tool       invariant catalog + blast-radius hint after an edit
 *   node .zerovity/hooks/cursor-hook.js stop            refresh the knowledge graph (background)
 *
 * Fail-open by design: any error replies `{}` so a Zerovity bug can never wedge Cursor. The one
 * deliberate exception is a detected secret, which is denied.
 */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const event = process.argv[2] || '';

const WRITE_TOOL_RE = /write|edit|replace|create|apply|patch|insert|append/i;
const TEXT_KEY_RE = /^(content|contents|new_?string|new_?source|text|code|patch|diff|file_?text|replacement|new_?content)$/i;
const PATH_KEY_RE = /^(path|file_?path|target_?file|target_?path|file|uri|filename)$/i;

function reply(obj) {
  process.stdout.write(JSON.stringify(obj || {}));
  process.exit(0);
}

function collect(value, out, depth) {
  if (depth > 6 || out.texts.length > 64) return;
  if (Array.isArray(value)) { for (const v of value) collect(v, out, depth + 1); return; }
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string') {
      if (TEXT_KEY_RE.test(k)) out.texts.push(v);
      else if (PATH_KEY_RE.test(k) && !out.file) out.file = v;
    } else collect(v, out, depth + 1);
  }
}

function runChild(root, file, payload, timeout) {
  const p = path.join(root, '.zerovity', 'hooks', file);
  if (!fs.existsSync(p)) return { status: 0, stdout: '', stderr: '' };
  try {
    const r = spawnSync(process.execPath, [p], { input: JSON.stringify(payload), encoding: 'utf8', timeout: timeout || 15000, cwd: root, windowsHide: true });
    return { status: r.status == null ? 0 : r.status, stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim() };
  } catch (_) { return { status: 0, stdout: '', stderr: '' }; }
}

function main(input) {
  const root = (Array.isArray(input.workspace_roots) && input.workspace_roots[0]) ||
    process.env.CURSOR_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const toolName = String(input.tool_name || input.toolName || '');
  const toolInput = input.tool_input || input.toolInput || {};
  // Cursor's conversation is the session: it is what makes concurrent chats separate tabs.
  const session = String(input.conversation_id || input.session_id || 'cursor');

  if (event === 'session-start') {
    // Announce the session (with the model Cursor reports) to the Agent Console.
    try {
      const { emit } = require(path.join(root, '.zerovity', 'hooks', 'lib', 'emit-event.cjs'));
      process.env.ZEROVITY_PROJECT_DIR = root;
      emit({
        type: 'session', status: 'running', session, platform: 'cursor', agent: 'zerovity-orchestrator',
        title: 'session started', ...(input.model ? { model: String(input.model) } : {}),
        ...(input.composer_mode ? { detail: String(input.composer_mode) } : {}),
      });
    } catch (_) { /* the console is optional */ }
    const r = runChild(root, 'codebase-context.js', { hook_event_name: 'SessionStart', cwd: root });
    return reply(r.stdout ? { additional_context: r.stdout } : {});
  }

  if (event === 'pre-tool') {
    if (!WRITE_TOOL_RE.test(toolName)) return reply({});
    const found = { texts: [], file: '' };
    collect(toolInput, found, 0);
    if (!found.texts.length) return reply({});
    const r = runChild(root, 'secret-scanner.js', {
      hook_event_name: 'PreToolUse', cwd: root, tool_name: 'Write', session_id: session, platform: 'cursor',
      tool_input: { file_path: found.file, content: found.texts.join('\n') },
    });
    if (r.status === 2) {
      let reason = 'Potential hardcoded secret detected. Use environment variables instead.';
      try { reason = JSON.parse(r.stdout).reason || reason; } catch (_) { /* keep default */ }
      // Several spellings: Cursor's hook schema has changed across versions and ignores unknown keys.
      return reply({ decision: 'deny', permission: 'deny', block: true, reason, user_message: reason, agent_message: reason });
    }
    return reply({});
  }

  if (event === 'post-tool') {
    if (!WRITE_TOOL_RE.test(toolName)) return reply({});
    const found = { texts: [], file: '' };
    collect(toolInput, found, 0);
    const payload = { hook_event_name: 'PostToolUse', cwd: root, session_id: session, platform: 'cursor', tool_name: 'Write', tool_input: { file_path: found.file } };
    const notes = [];
    const inv = runChild(root, 'invariant-check.js', payload);
    if (inv.stderr) notes.push(inv.stderr);
    const impact = runChild(root, 'graph-impact.js', payload);
    try {
      const msg = JSON.parse(impact.stdout).hookSpecificOutput.additionalContext;
      if (msg) notes.push(msg);
    } catch (_) { /* silent when nothing depends on the file */ }
    return reply(notes.length ? { additional_context: notes.join('\n') } : {});
  }

  if (event === 'stop') {
    const runner = path.join(root, '.zerovity', 'hooks', 'hook-runner.js');
    if (fs.existsSync(runner)) {
      try { spawn(process.execPath, [runner, 'graph-update'], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (_) { /* never block */ }
    }
    return reply({});
  }

  return reply({});
}

let raw = '';
const timer = setTimeout(() => reply({}), 10000);
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { raw += c; });
process.stdin.on('end', () => {
  clearTimeout(timer);
  let input = {};
  try { input = raw ? JSON.parse(raw) : {}; } catch (_) { return reply({}); }
  try { main(input); } catch (_) { reply({}); }
});
