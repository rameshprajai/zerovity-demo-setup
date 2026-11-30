#!/usr/bin/env node
'use strict';

/**
 * Zerovity Secret Scanner Hook
 * Scans file write operations for hardcoded secrets and credentials.
 * Blocks the write if secrets are detected.
 *
 * Hook input via stdin:
 * {
 *   "hook_event_name": "PreToolUse",
 *   "tool_name": "Write",
 *   "tool_input": { "file_path": "...", "content": "..." }
 * }
 *
 * To block a tool use, exit with code 2 and write JSON to stdout:
 * { "decision": "block", "reason": "..." }
 */

const fs = require('fs');
const path = require('path');

// Rules are shared with hook-runner.js - see lib/secret-patterns.cjs
const { isScannable, scanContent } = require('./lib/secret-patterns.cjs');

let inputData = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { inputData += chunk; });
process.stdin.on('end', () => {
  let hookInput = {};
  try {
    hookInput = JSON.parse(inputData);
  } catch (_) {
    process.exit(0);
  }

  // Scan every tool that introduces text into a file - not just Write. An Edit/MultiEdit
  // that adds a credential is the same leak (the hook is registered for all three).
  const SCANNED = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
  if (!SCANNED.has(hookInput.tool_name) || !hookInput.tool_input) {
    process.exit(0);
  }

  const ti = hookInput.tool_input;
  const filePath = ti.file_path || ti.notebook_path || ti.path || '';
  // Only the text being ADDED matters (old_string is what is being removed).
  const added = [ti.content, ti.new_string, ti.newString, ti.new_source, ti.file_text];
  if (Array.isArray(ti.edits)) for (const e of ti.edits) added.push(e && (e.new_string || e.newString));
  const content = added.filter(v => typeof v === 'string').join('\n');

  // Skip binary/generated files and .env example templates (real .env files are scanned)
  if (!isScannable(filePath)) process.exit(0);

  // Scan for secrets
  const findings = scanContent(content);

  if (findings.length > 0) {
    const reason = `Potential hardcoded secret(s) detected in ${filePath}: ${findings.join(', ')}. Use environment variables instead.`;

    // Write audit log entry
    try {
      const auditLog = path.join(process.cwd(), '.zerovity', 'audit.jsonl');
      const entry = {
        ts: new Date().toISOString(),
        hook: 'secret-scanner',
        event: 'secret_detected',
        file: filePath,
        findings: findings,
      };
      fs.appendFileSync(auditLog, JSON.stringify(entry) + '\n', 'utf8');
    } catch (_) {}

    // Show the block on the Agent Console (best-effort; the console is optional).
    try {
      require('./lib/emit-event.cjs').emit({
        type: 'gate', gate: 'secret-scan', status: 'blocked', agent: 'zerovity-security',
        ...(hookInput.session_id ? { session: hookInput.session_id } : {}),
        ...(hookInput.platform ? { platform: hookInput.platform } : {}),
        title: `secret blocked · ${filePath}`, detail: findings.join(', '),
      });
    } catch (_) { /* optional */ }

    // Block the write
    process.stdout.write(JSON.stringify({ decision: 'block', reason }));
    process.exit(2);
  }

  // Allow the write
  process.exit(0);
});
