#!/usr/bin/env node
'use strict';

/**
 * Zerovity Command Events Hook (Claude Code collector)
 * ----------------------------------------------------
 * Wired to UserPromptSubmit, PreToolUse(Task), PostToolUse(Task|Skill), Stop and SubagentStop. It turns what
 * Claude Code reports into console events, so the dashboard is truthful even when a command never calls
 * the emitter itself:
 *
 *   /zerovity:<cmd> prompt        -> log "command started" (+ a phase hint)
 *   Task tool (sub-agent) start   -> agent running   (name, task description, model if given)
 *   Task tool finished            -> agent done|failed (+ tokens / duration when Claude Code reports them)
 *   Skill tool                    -> skill used
 *   Stop / SubagentStop           -> usage: running token totals per model, read from the transcript
 *
 * Every event carries the session id from the payload, so concurrent sessions land in separate tabs.
 * Input (stdin JSON, per Claude Code hook contract):
 *   { hook_event_name, session_id, transcript_path, prompt?, tool_name?, tool_input?, tool_response? }
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const { emit } = require(path.join(__dirname, 'lib', 'emit-event.cjs'));

function readStdin() {
  return new Promise(resolve => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', c => { buf += c; });
    process.stdin.on('end', () => resolve(buf));
    process.stdin.on('error', () => resolve(buf));
  });
}

function detectSlashCommand(prompt) {
  if (!prompt || typeof prompt !== 'string') return null;
  const m = prompt.match(/\/zerovity:([a-z0-9][a-z0-9-]*)/i);
  return m ? m[1] : null;
}

// Commands that drive the live loop dashboard. When one is submitted the hook
// makes sure the dashboard is up, so it appears even if the model skips (or
// mistranslates) the launch step in the command text. Idempotent and non-fatal.
const LOOP_COMMANDS = new Set(['loop', 'story-loop', 'jira-story-loop', 'ado-story-loop']);

function ensureDashboard() {
  try {
    const launcher = path.join(process.cwd(), '.zerovity', 'loop', 'dashboard', 'launch.js');
    if (!fs.existsSync(launcher)) return;
    spawnSync(process.execPath, [launcher, '--ensure'], { cwd: process.cwd(), stdio: 'ignore', timeout: 15000, windowsHide: true });
  } catch (_) { /* never block the prompt */ }
}

const PHASE_HINT = {
  'new-project':      'PLAN',
  'plan-spec':        'PLAN',
  'plan-phase':       'PLAN',
  'discuss-phase':    'PLAN',
  'spec':             'PLAN',
  'spec-review':      'PLAN',
  'tasks-from-spec':  'PLAN',
  'roadmap':          'PLAN',
  'story-loop':       'PLAN',
  'execute-phase':    'BUILD',
  'do-mode2':         'BUILD',
  'do-mode3':         'BUILD',
  'do-mode4':         'BUILD',
  'bootstrap-e2e':    'SCAFFOLD',
  'onboard-codebase': 'SCAFFOLD',
  'map-codebase':     'SCAFFOLD',
  'knowledge-sync':   'SCAFFOLD',
  'knowledge-graph':  'SCAFFOLD',
  'fine-tune':        'INTEGRATE',
  'invariant-check':  'VERIFY',
  'verify-work':      'VERIFY',
  'governance-check': 'VERIFY',
  'audit-report':     'VERIFY',
  'maturity-gate':    'VERIFY',
  'health':           'VERIFY',
  'ship':             'SHIP',
};

/** zerovity-* agents keep their name; anything else (Explore, general-purpose, ...) is shown as is. */
function agentName(subagent) {
  return subagent || 'agent';
}

function sessionOf(input) {
  return input.session_id || process.env.ZEROVITY_SESSION_ID || undefined;
}

function emitUsage(input, session) {
  if (!input.transcript_path) return;
  let collect;
  try { ({ collect } = require(path.join(__dirname, 'lib', 'usage-collector.cjs'))); } catch (_) { return; }
  const id = String(session || 'default').replace(/[^\w.-]/g, '_').slice(0, 80);
  const stateFile = path.join(process.cwd(), '.zerovity', `.usage-${id}.json`);
  const r = collect({ transcriptPath: input.transcript_path, stateFile });
  if (!r.changed) return;
  for (const [model, t] of Object.entries(r.byModel)) {
    emit({
      type: 'usage', cumulative: true, session, platform: 'claude', model,
      tokens: { in: t.in, out: t.out, cache_read: t.cache_read, cache_write: t.cache_write }, calls: t.calls,
    });
  }
}

async function main() {
  const raw = await readStdin();
  let input = {};
  try { input = raw ? JSON.parse(raw) : {}; } catch (_) { /* keep going */ }

  const event = input.hook_event_name;
  const session = sessionOf(input);
  const base = { platform: 'claude', ...(session ? { session } : {}) };

  if (event === 'UserPromptSubmit') {
    const cmd = detectSlashCommand(input.prompt);
    if (!cmd) return;
    const phase = PHASE_HINT[cmd] || null;
    emit({
      ...base,
      agent: 'zerovity-orchestrator',
      type: 'log',
      source: `/zerovity:${cmd}`,
      status: 'running',
      title: `command started · /zerovity:${cmd}`,
      detail: 'user prompt submitted',
      ...(phase ? { phase } : {}),
    });
    if (phase) emit({ ...base, agent: 'zerovity-orchestrator', type: 'phase', phase, source: `/zerovity:${cmd}` });
    if (LOOP_COMMANDS.has(cmd)) ensureDashboard();
    return;
  }

  if (event === 'PreToolUse' && input.tool_name === 'Task') {
    const ti = input.tool_input || {};
    emit({
      ...base,
      agent: agentName(ti.subagent_type),
      type: 'agent',
      status: 'running',
      title: ti.description || `agent invoked · ${agentName(ti.subagent_type)}`,
      ...(ti.model ? { model: ti.model } : {}),
    });
    return;
  }

  if (event === 'PostToolUse' && input.tool_name === 'Task') {
    const ti = input.tool_input || {};
    const resp = input.tool_response && typeof input.tool_response === 'object' ? input.tool_response : {};
    let usage = null;
    try { usage = require(path.join(__dirname, 'lib', 'usage-collector.cjs')).usageFromToolResponse(resp); } catch (_) { /* optional */ }
    const failed = !!(resp.is_error || resp.error);
    emit({
      ...base,
      agent: agentName(ti.subagent_type),
      type: 'agent',
      status: failed ? 'failed' : 'done',
      title: ti.description || `agent finished · ${agentName(ti.subagent_type)}`,
      ...(ti.model ? { model: ti.model } : {}),
      ...(usage && usage.total === undefined ? { tokens: usage } : {}),
      ...(usage && usage.total !== undefined ? { detail: `${usage.total} tokens` } : {}),
      ...(Number.isFinite(resp.totalDurationMs) ? { durationMs: resp.totalDurationMs } : {}),
    });
    emitUsage(input, session);
    return;
  }

  if (event === 'PostToolUse' && input.tool_name === 'Skill') {
    const ti = input.tool_input || {};
    const skill = ti.skill || ti.name || ti.command;
    if (!skill) return;
    emit({ ...base, agent: 'zerovity-orchestrator', type: 'skill', skill: String(skill).replace(/^zerovity:/, ''), title: `skill · ${skill}` });
    return;
  }

  // Project skills are mostly consumed by reading <skills>/<name>/SKILL.md (agents are told to), not through
  // the Skill tool, so a Read of a SKILL.md is what "this skill was applied" looks like. Once per session.
  if (event === 'PostToolUse' && input.tool_name === 'Read') {
    const fp = String((input.tool_input || {}).file_path || '');
    const m = fp.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i);
    if (!m) return;
    const id = String(session || 'default').replace(/[^\w.-]/g, '_').slice(0, 80);
    const stateFile = path.join(process.cwd(), '.zerovity', `.skills-${id}.json`);
    let seen = [];
    try { seen = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (_) { /* first skill */ }
    if (seen.includes(m[1])) return;
    try { fs.writeFileSync(stateFile, JSON.stringify(seen.concat(m[1]).slice(-200))); } catch (_) { /* best-effort */ }
    emit({ ...base, agent: input.agent_type || 'zerovity-orchestrator', type: 'skill', skill: m[1], title: `skill · ${m[1]}`, detail: 'SKILL.md read' });
    return;
  }

  if (event === 'Stop' || event === 'SubagentStop') {
    emitUsage(input, session);
    return;
  }
}

main().catch(err => {
  process.stderr.write(`[Zerovity command-events] ${err.message}\n`);
});
