'use strict';

/**
 * snapshot.cjs
 *
 * Atomic writer + accessor for `.zerovity/loop/snapshot.json` — the single
 * source of truth for what the dashboard displays. Zero external deps
 * (Node built-ins only) so it runs on every Zerovity platform without a
 * package install.
 *
 * File shape (matches templates/loop/dashboard/zerovity-loop.html contract):
 *
 *   {
 *     "version": 1,
 *     "updated_at": "<ISO>",
 *     "title": "<engagement name>",
 *     "specExists": bool,
 *     "planExists": bool,
 *     "progressCount": number 0..100,
 *     "manifest": {
 *       "spec_frozen": bool,
 *       "current_phase": string|null,
 *       "phases": [{ "id": str, "name": str, "status": "pending"|"verified"|"blocked" }, ...]
 *     },
 *     "totals": { "total": n, "verified": n, "blocked": n },
 *     "tokens": { "total": { "sum": n }, "current_phase": id, "by_phase": { <id>: { "sum": n } } },
 *     "services": [{ "name": str, "type": str, "responsibility": str }, ...],
 *     "recent_events": [{ "ts": ISO, "stage": str, "level": str, "message": str, "phase_name": str, "data": object }, ...]
 *   }
 *
 * Atomicity: writes go to `snapshot.json.tmp` then rename over `snapshot.json`.
 * On POSIX and modern Windows Node, rename over an existing file is atomic.
 *
 * Concurrency: multiple emitters may fire at once (parallel agent spawns).
 * We use a short optimistic-retry loop rather than a real lock file — the
 * write window is milliseconds, the losses are bounded (last-writer-wins on
 * a single field), and a real lock would need cross-platform primitives we
 * don't want to depend on. Each write re-reads the current file so we merge
 * on top of any concurrent update; only the field this call modified can be
 * clobbered by an adjacent write.
 */

const fs = require('fs');
const path = require('path');

const MAX_EVENTS = 50;             // matches "last 50 events" in dashboard note
const WRITE_RETRIES = 6;
const WRITE_RETRY_BASE_MS = 20;    // exponential: 20, 40, 80, 160, 320, 640 ≈ 1.2s total cap
const MAX_RETRIES_PER_PHASE = 5;   // hard-enforced iteration budget for Phase 4 (matches PROCESS.md default)

function nowIso() {
  return new Date().toISOString();
}

function snapshotPath(loopDir) {
  return path.join(loopDir, 'snapshot.json');
}

function emptyState(title) {
  const ts = nowIso();
  return {
    version: 1,
    updated_at: ts,
    started_at: ts,           // stamped once, used by the dashboard's elapsed timer
    completed_at: null,       // set when the loop reaches Phase 6 (Complete)
    title: title || '',
    specExists: false,
    planExists: false,
    // progressCount is now a WEIGHTED completion percentage covering the full
    // journey (spec + plan + phase progress + self-improve), not just the
    // verified-phase ratio. Formula lives in recomputeTotals().
    progressCount: 0,
    manifest: {
      spec_frozen: false,
      current_phase: null,
      phases: [],
    },
    totals: { total: 0, verified: 0, blocked: 0 },
    tokens: {
      total: { sum: 0 },
      current_phase: null,
      by_phase: {},
    },
    // Hard-enforced retry budgets (Phase 4 self-correction). The model may
    // TRY to retry more than MAX_RETRIES_PER_PHASE — the emitter refuses.
    // Prevents runaway self-correction loops (the #1 "loop got stuck"
    // failure mode reported in the field).
    retries: { by_phase: {}, cap: MAX_RETRIES_PER_PHASE },
    services: [],
    recent_events: [],
  };
}

function readState(loopDir) {
  const file = snapshotPath(loopDir);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyState('');
    return parsed;
  } catch (_) {
    return null;
  }
}

function writeAtomic(file, state) {
  const tmp = file + '.tmp';
  const body = JSON.stringify(state, null, 2);
  fs.writeFileSync(tmp, body, 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Update the snapshot atomically. `updater(state)` receives the current
 * parsed state (or a fresh empty state on first call), mutates or returns
 * a new object, and the result is written back.
 *
 * A concurrent writer can clobber the specific field this call touches;
 * we retry a few times if the intermediate write fails, but we do not
 * detect field-level conflicts — this is best-effort audit state, not a
 * database.
 */
/**
 * Cross-platform synchronous sleep that does NOT burn CPU. Uses Atomics.wait
 * on a SharedArrayBuffer to block the main thread for exactly `ms` — no busy
 * loop. Falls back to a resolved-Promise + polling if Atomics is unavailable
 * (very old Node), but modern Zerovity requires Node 18+ where Atomics.wait
 * is always available.
 */
function sleepSync(ms) {
  try {
    const sab = new SharedArrayBuffer(4);
    const view = new Int32Array(sab);
    Atomics.wait(view, 0, 0, ms);
  } catch (_) {
    // Last-resort fallback — should never hit on Node 18+, but keep for safety.
    const until = Date.now() + ms;
    while (Date.now() < until) { /* one final spin */ }
  }
}

function update(loopDir, updater) {
  fs.mkdirSync(loopDir, { recursive: true });
  const file = snapshotPath(loopDir);

  let lastErr;
  for (let attempt = 0; attempt < WRITE_RETRIES; attempt++) {
    try {
      const current = readState(loopDir) || emptyState('');
      const next = updater(current) || current;
      next.updated_at = nowIso();
      writeAtomic(file, next);
      return next;
    } catch (e) {
      lastErr = e;
      // Exponential backoff — Windows Defender / cross-process file locks can
      // hold the file open for hundreds of ms. 20→40→80→160→320→640ms totals
      // about 1.2s, generous enough for scan-during-save while still bounded.
      // Non-blocking sleep (no CPU burn) via Atomics.wait.
      if (attempt < WRITE_RETRIES - 1) {
        sleepSync(WRITE_RETRY_BASE_MS * Math.pow(2, attempt));
      }
    }
  }
  // Non-fatal: emit.cjs treats this as exit code 2. Callers (the loop model)
  // should log and continue; the snapshot may miss one event but the file is
  // never left half-written thanks to the tmp+rename atomicity.
  throw new Error(`snapshot write failed after ${WRITE_RETRIES} attempts: ${lastErr && lastErr.message}`);
}

/**
 * Initialize (or reset) the snapshot for a new engagement.
 */
function init(loopDir, opts = {}) {
  fs.mkdirSync(loopDir, { recursive: true });
  return update(loopDir, (state) => {
    const fresh = emptyState(opts.title || '');
    // Preserve services and phase manifest if the caller opts in
    if (opts.preservePhases && state && state.manifest && state.manifest.phases) {
      fresh.manifest.phases = state.manifest.phases;
      fresh.manifest.spec_frozen = state.manifest.spec_frozen;
      fresh.services = state.services || [];
      recomputeTotals(fresh);
    }
    return fresh;
  });
}

/**
 * Recompute totals AND the weighted completion percent shown on the dashboard.
 *
 * The old formula was just `verified / total * 100`, which meant the number
 * sat at 0% for most of the run and jumped to 100% only at the end. That
 * hides all real progress. The new formula tracks the whole journey:
 *
 *   10%  spec_frozen (Intent phase closed)
 *   10%  planExists  (Plan drafted)
 *   60%  phase progress (verified = 1, blocked = 0.5, current in-progress = 0.5)
 *   20%  completed_at set (self-improve run to completion)
 *
 * A phase that got blocked still counts partially — the loop attempted it and
 * left an audit trail, which is different from "not started". Under the old
 * formula, blocked and pending phases were indistinguishable at 0.
 */
function recomputeTotals(state) {
  const m = state.manifest || {};
  const phases = m.phases || [];
  const totals = { total: phases.length, verified: 0, blocked: 0 };
  let phasePoints = 0;
  for (const p of phases) {
    if (p.status === 'verified') { totals.verified++; phasePoints += 1; }
    else if (p.status === 'blocked') { totals.blocked++; phasePoints += 0.5; }
    else if (p.id === m.current_phase) { phasePoints += 0.5; }
  }
  state.totals = totals;

  const specPart  = m.spec_frozen ? 0.10 : 0;
  const planPart  = state.planExists ? 0.10 : 0;
  const phasePart = totals.total > 0 ? 0.60 * (phasePoints / totals.total) : 0;
  const donePart  = state.completed_at ? 0.20 : 0;
  state.progressCount = Math.round((specPart + planPart + phasePart + donePart) * 100);
  return state;
}

/**
 * Append an event. Old events beyond MAX_EVENTS are dropped from the tail.
 * Every event is stamped with the current phase name (if available).
 */
function appendEvent(loopDir, event) {
  return update(loopDir, (state) => {
    const evt = {
      ts: event.ts || nowIso(),
      stage: event.stage || 'unknown',
      level: event.level || 'info',
      message: event.message || '',
      phase_name: event.phase_name || phaseNameForCurrent(state),
      data: event.data || null,
    };
    state.recent_events = (state.recent_events || []).concat([evt]).slice(-MAX_EVENTS);
    return state;
  });
}

function phaseNameForCurrent(state) {
  const m = state && state.manifest;
  if (!m || !m.current_phase) return '';
  const p = (m.phases || []).find(p => p.id === m.current_phase);
  return p ? p.name : '';
}

/**
 * Replace the whole phase manifest (e.g. after Intent completes and the
 * plan freezes). Totals + progress are recomputed automatically.
 */
function setPhases(loopDir, phases, opts = {}) {
  return update(loopDir, (state) => {
    state.manifest.phases = phases.map(p => ({
      id: String(p.id),
      name: String(p.name),
      status: p.status || 'pending',
    }));
    if (opts.spec_frozen != null) state.manifest.spec_frozen = !!opts.spec_frozen;
    if (opts.current_phase != null) state.manifest.current_phase = opts.current_phase;
    recomputeTotals(state);
    return state;
  });
}

/**
 * Update one phase's status by id. Recomputes totals + progress.
 */
function setPhaseStatus(loopDir, phaseId, status) {
  return update(loopDir, (state) => {
    const p = (state.manifest.phases || []).find(p => p.id === String(phaseId));
    if (!p) return state;
    p.status = status;
    if (status !== 'blocked' && status !== 'verified') {
      state.manifest.current_phase = String(phaseId);
    }
    recomputeTotals(state);
    return state;
  });
}

/**
 * Update `current_phase` pointer WITHOUT touching the phase's status. Used
 * whenever `--phase X` appears as a companion to another operation (retry
 * accounting, event emission, etc.). Prior versions incorrectly force-set
 * status back to `pending` here, which clobbered `blocked` phases every
 * time the model queried them. That was one path to "loop got stuck":
 * budget exhausted → status set to blocked → next --retry-status query
 * unblocked it → model tried again → repeat.
 */
function setCurrentPhase(loopDir, phaseId) {
  return update(loopDir, (state) => {
    const key = String(phaseId);
    const p = (state.manifest.phases || []).find(p => p.id === key);
    if (!p) return state;   // no such phase — leave state alone
    // Only advance the pointer if the phase is still workable (pending or
    // undefined status). Never move the pointer to a blocked/verified phase.
    if (p.status !== 'blocked' && p.status !== 'verified') {
      state.manifest.current_phase = key;
    }
    return state;
  });
}

/**
 * Mark spec as frozen or draft; toggles specExists too so the dashboard's
 * "Intake / Clarify & Freeze" columns light up in the right order.
 */
function setSpecFrozen(loopDir, frozen) {
  return update(loopDir, (state) => {
    state.manifest.spec_frozen = !!frozen;
    state.specExists = true;
    recomputeTotals(state); // spec_frozen contributes 10% — must refresh
    return state;
  });
}

function setPlanExists(loopDir, exists) {
  return update(loopDir, (state) => {
    state.planExists = !!exists;
    recomputeTotals(state); // planExists contributes 10% — must refresh
    return state;
  });
}

/**
 * Accumulate token usage. Callers pass `{ delta, phaseId? }`. Aggregates
 * both the running total and per-phase totals.
 */
function addTokens(loopDir, delta, phaseId) {
  return update(loopDir, (state) => {
    if (!Number.isFinite(delta) || delta <= 0) return state;
    state.tokens = state.tokens || { total: { sum: 0 }, current_phase: null, by_phase: {} };
    state.tokens.total.sum = (state.tokens.total.sum || 0) + delta;
    const key = phaseId == null ? (state.manifest.current_phase || 'unassigned') : String(phaseId);
    state.tokens.current_phase = state.manifest.current_phase;
    state.tokens.by_phase[key] = state.tokens.by_phase[key] || { sum: 0 };
    state.tokens.by_phase[key].sum += delta;
    return state;
  });
}

/**
 * Retry-budget accounting for Phase 4 self-correction.
 *
 * The model calls incrementRetry(phaseId) before each retry attempt; the
 * emitter refuses to continue past `cap` and auto-marks the phase blocked.
 * This is the enforcement point — PROCESS.md's "up to 5 retries" instruction
 * used to be prose; the model could miscount and loop forever. Now the CLI
 * refuses at retry 6.
 *
 * Returns `{ used, cap, exhausted }`. `exhausted:true` means the caller
 * MUST NOT attempt another retry — instead escalate/block the phase.
 */
function incrementRetry(loopDir, phaseId) {
  let result = { used: 0, cap: MAX_RETRIES_PER_PHASE, exhausted: false };
  update(loopDir, (state) => {
    state.retries = state.retries || { by_phase: {}, cap: MAX_RETRIES_PER_PHASE };
    state.retries.cap = state.retries.cap || MAX_RETRIES_PER_PHASE;
    const key = String(phaseId || state.manifest.current_phase || 'unassigned');
    const prev = state.retries.by_phase[key] || 0;
    const next = prev + 1;
    state.retries.by_phase[key] = next;
    result = { used: next, cap: state.retries.cap, exhausted: next > state.retries.cap };
    // If we've blown the budget, auto-mark blocked so the loop must move on.
    if (result.exhausted) {
      const p = (state.manifest.phases || []).find(p => p.id === key);
      if (p && p.status !== 'blocked') p.status = 'blocked';
      recomputeTotals(state);
    }
    return state;
  });
  return result;
}

function getRetryStatus(loopDir, phaseId) {
  const state = readState(loopDir) || emptyState('');
  const key = String(phaseId || (state.manifest && state.manifest.current_phase) || 'unassigned');
  const retries = state.retries || { by_phase: {}, cap: MAX_RETRIES_PER_PHASE };
  const used = retries.by_phase[key] || 0;
  const cap = retries.cap || MAX_RETRIES_PER_PHASE;
  return { phase: key, used, cap, exhausted: used >= cap };
}

/**
 * Reset the retry counter for a phase — call this after the phase advances
 * so a re-entry starts fresh. Not called automatically because Phase 4 is
 * within a single phase; only phase transitions reset.
 */
function resetRetry(loopDir, phaseId) {
  return update(loopDir, (state) => {
    state.retries = state.retries || { by_phase: {}, cap: MAX_RETRIES_PER_PHASE };
    const key = String(phaseId || state.manifest.current_phase || 'unassigned');
    delete state.retries.by_phase[key];
    return state;
  });
}

function setServices(loopDir, services) {
  return update(loopDir, (state) => {
    state.services = (services || []).map(s => ({
      name: String(s.name || ''),
      type: String(s.type || ''),
      responsibility: String(s.responsibility || ''),
    }));
    return state;
  });
}

function setTitle(loopDir, title) {
  return update(loopDir, (state) => { state.title = String(title || ''); return state; });
}

/**
 * Mark the loop as complete. Stops the elapsed timer on the dashboard and
 * lights up the "self-improve done" 20% slice of the completion metric.
 */
function markComplete(loopDir) {
  return update(loopDir, (state) => {
    state.completed_at = nowIso();
    recomputeTotals(state);
    return state;
  });
}

module.exports = {
  snapshotPath,
  emptyState,
  readState,
  init,
  appendEvent,
  setPhases,
  setPhaseStatus,
  setCurrentPhase,
  setSpecFrozen,
  setPlanExists,
  addTokens,
  setServices,
  setTitle,
  markComplete,
  incrementRetry,
  getRetryStatus,
  resetRetry,
  MAX_EVENTS,
  MAX_RETRIES_PER_PHASE,
};
