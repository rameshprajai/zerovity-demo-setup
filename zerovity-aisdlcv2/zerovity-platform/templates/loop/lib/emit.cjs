#!/usr/bin/env node
'use strict';

/**
 * emit.cjs — CLI event emitter for /zerovity:loop
 *
 * Every granular action inside a loop run (intent captured, file edited,
 * test run, self-improve reflection, etc.) shells out to this script so
 * the dashboard sees it in near-real-time. Agents don't need to know the
 * snapshot.json schema — they just call:
 *
 *   node .zerovity/loop/lib/emit.cjs <stage> <level> "<message>" [flags]
 *
 * Positional args:
 *   stage    intent | implementation | verification | self_improve | complete | escalation
 *   level    info | success | warning | error
 *   message  free-text summary (quote it)
 *
 * Flags:
 *   --phase <id>            Set the current phase before emitting
 *   --phase-name <name>     Override phase_name on this event only
 *   --data '<json>'         Attach a JSON payload (e.g. file paths, test counts)
 *   --tokens <n>            Record N tokens spent, attributed to current phase
 *   --set-phase-status <s>  Update the current phase's status (pending|verified|blocked)
 *   --loop-dir <path>       Override .zerovity/loop/ location (default: $PWD/.zerovity/loop)
 *
 * Meta-commands (no event emitted, just state change):
 *   --init "<title>"        Reset snapshot and record engagement title
 *   --set-phases '<json>'   Replace phase manifest: '[{"id":"1","name":"Auth"}, ...]'
 *   --freeze-spec           Mark spec_frozen=true
 *   --plan-exists           Mark planExists=true
 *   --services '<json>'     Set services list: '[{"name":"API","type":"core", ...}]'
 *
 * Retry-budget commands (Phase 4 self-correction — HARD-enforced by the CLI):
 *   --try-retry             Increment the retry counter for --phase; prints
 *                           {"used":N,"cap":5,"exhausted":bool}. If exhausted,
 *                           EXITS 3 and auto-marks the phase blocked so the
 *                           model MUST advance to the next phase.
 *   --retry-status          Print current retry state for --phase (no change).
 *   --reset-retries         Reset retry count for --phase (call after phase advances).
 *
 * Exit codes:
 *   0  success
 *   1  usage error
 *   2  runtime error (couldn't write snapshot — treated as non-fatal by callers)
 *   3  retry budget exhausted (only from --try-retry) — phase auto-blocked
 */

const path = require('path');
const fs = require('fs');

function usage() {
  process.stderr.write(fs.readFileSync(__filename, 'utf8')
    .split('\n')
    .slice(1, 38)
    .map(l => l.replace(/^\s*\* ?/, '').replace(/^\/\*\* ?/, ''))
    .join('\n'));
  process.stderr.write('\n');
}

function parseArgs(argv) {
  const out = { positional: [], flags: {} };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { out.flags.help = true; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      // Flags with values:
      if ([
        'phase', 'phase-name', 'data', 'tokens', 'set-phase-status',
        'loop-dir', 'init', 'set-phases', 'services',
      ].includes(key)) {
        out.flags[key] = argv[++i];
      } else {
        out.flags[key] = true;
      }
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.flags.help) { usage(); process.exit(0); }

  const loopDir = path.resolve(args.flags['loop-dir'] || path.join(process.cwd(), '.zerovity', 'loop'));
  // Snapshot lib is a sibling in .zerovity/loop/lib/.
  const snap = require(path.join(loopDir, 'lib', 'snapshot.cjs'));

  try {
    // Meta-commands first (may or may not be paired with an event).
    if (args.flags.init != null && args.flags.init !== true) {
      snap.init(loopDir, { title: args.flags.init });
    }
    if (args.flags['set-phases']) {
      let phases;
      try { phases = JSON.parse(args.flags['set-phases']); }
      catch (_) { process.stderr.write('emit: --set-phases requires valid JSON array\n'); process.exit(1); }
      if (!Array.isArray(phases)) { process.stderr.write('emit: --set-phases must be a JSON array\n'); process.exit(1); }
      snap.setPhases(loopDir, phases, {
        spec_frozen: args.flags['freeze-spec'] === true ? true : undefined,
      });
    }
    // --freeze-spec always sets specExists=true (whether it came alone or
    // alongside --set-phases). The dashboard's "Intake" chevron uses that flag.
    if (args.flags['freeze-spec']) {
      snap.setSpecFrozen(loopDir, true);
    }
    if (args.flags['plan-exists']) snap.setPlanExists(loopDir, true);
    if (args.flags.services) {
      let svcs;
      try { svcs = JSON.parse(args.flags.services); }
      catch (_) { process.stderr.write('emit: --services requires valid JSON array\n'); process.exit(1); }
      if (Array.isArray(svcs)) snap.setServices(loopDir, svcs);
    }
    if (
      args.flags.phase != null &&
      args.flags.phase !== true &&
      !args.flags['set-phase-status']
    ) {
      // `--phase X` as a companion to another op just updates the current_phase
      // pointer — it MUST NOT overwrite the phase's status. Setting to 'pending'
      // here was the bug that let a blocked phase unblock itself on the next
      // --retry-status query. Use setCurrentPhase (pointer-only).
      snap.setCurrentPhase(loopDir, args.flags.phase);
    }
    if (args.flags['set-phase-status']) {
      const phaseId = args.flags.phase;
      if (!phaseId) { process.stderr.write('emit: --set-phase-status requires --phase\n'); process.exit(1); }
      snap.setPhaseStatus(loopDir, phaseId, args.flags['set-phase-status']);
      // Advancing to verified/blocked clears any accumulated retry counter for
      // that phase — a subsequent re-entry starts fresh.
      const s = args.flags['set-phase-status'];
      if (s === 'verified' || s === 'blocked') {
        snap.resetRetry(loopDir, phaseId);
      }
    }

    // ── Retry-budget enforcement (hard cap on Phase 4 self-correction) ─────
    if (args.flags['try-retry']) {
      const phaseId = args.flags.phase;
      if (!phaseId) { process.stderr.write('emit: --try-retry requires --phase\n'); process.exit(1); }
      const r = snap.incrementRetry(loopDir, phaseId);
      process.stdout.write(JSON.stringify(r) + '\n');
      // Also drop an event so the audit trail shows the enforcement
      snap.appendEvent(loopDir, {
        stage: r.exhausted ? 'escalation' : 'verification',
        level: r.exhausted ? 'error' : 'info',
        message: r.exhausted
          ? `Retry budget exhausted for phase ${phaseId} (${r.used}/${r.cap}) — auto-blocking, advancing.`
          : `Retry ${r.used}/${r.cap} for phase ${phaseId}`,
        data: r,
      });
      if (r.exhausted) process.exit(3);   // signal to the calling loop: STOP retrying, MOVE ON
      process.exit(0);
    }

    if (args.flags['retry-status']) {
      const phaseId = args.flags.phase;
      const r = snap.getRetryStatus(loopDir, phaseId);
      process.stdout.write(JSON.stringify(r) + '\n');
      process.exit(0);
    }

    if (args.flags['reset-retries']) {
      const phaseId = args.flags.phase;
      snap.resetRetry(loopDir, phaseId);
    }
    if (args.flags.tokens) {
      const n = parseInt(args.flags.tokens, 10);
      if (Number.isFinite(n) && n > 0) snap.addTokens(loopDir, n, args.flags.phase);
    }

    // Emit the event itself if positional args were provided.
    if (args.positional.length >= 3) {
      const [stage, level, message] = args.positional;
      let data = null;
      if (args.flags.data) {
        try { data = JSON.parse(args.flags.data); }
        catch (_) { data = { raw: args.flags.data }; }
      }
      snap.appendEvent(loopDir, {
        stage,
        level,
        message,
        phase_name: args.flags['phase-name'] || undefined,
        data,
      });
      // Semantic hook: a "complete" event closes the run. This stops the
      // elapsed timer on the dashboard and fills in the final 20% of the
      // completion metric (self-improve done). PROCESS.md's Phase 6 emits
      // exactly this event.
      if (stage === 'complete') {
        snap.markComplete(loopDir);
      }
    } else if (args.positional.length > 0 && args.positional.length < 3) {
      process.stderr.write('emit: need <stage> <level> <message> (got ' + args.positional.length + ' positional args)\n');
      process.exit(1);
    }

    process.exit(0);
  } catch (e) {
    process.stderr.write('emit: ' + e.message + '\n');
    process.exit(2);
  }
}

main();
