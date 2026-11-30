'use strict';

/**
 * usage-collector.cjs - token usage per model, read from a Claude Code session's transcripts.
 *
 * Claude Code writes every assistant message to a JSONL transcript with its `message.model` and
 * `message.usage` (input / output / cache read / cache creation tokens). Reading those files is the
 * only way a hook can see tokens, and it needs no API access. A session has one main transcript and
 * one more per sub-agent; all of them are read.
 *
 * Properties that matter:
 *   - incremental: only bytes added since the last call are parsed (offset kept in a state file);
 *   - exact: a streamed message is written several times with growing usage - each message id is
 *     counted once, at its largest value;
 *   - cumulative: the result is the running total per model, so the dashboard can simply replace its
 *     numbers (replaying events never double counts).
 *
 * Zero dependencies.
 */

const fs = require('fs');
const path = require('path');

const KEEP_IDS = 4000;

function emptyState() { return { offsets: {}, msgs: {}, order: [], byModel: {}, file: null }; }

function loadState(stateFile) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (!s || !s.byModel) return emptyState();
    // State written before sub-agent transcripts were read kept one offset for one file.
    if (!s.offsets) s.offsets = s.file ? { [s.file]: s.offset || 0 } : {};
    return s;
  } catch (_) { return emptyState(); }
}

/**
 * Sub-agent transcripts of a session. Claude Code writes each sub-agent's messages to its
 * own file, `<dir>/<session-id>/subagents/agent-*.jsonl`, beside the main `<session-id>.jsonl`;
 * they never appear in the main transcript, so a sub-agent running a different model
 * (a budget profile, a per-agent override) is invisible unless these are read too.
 * @param {string} transcriptPath - main session transcript
 * @returns {string[]} absolute paths, sorted; empty when the session spawned no sub-agent
 */
function subagentTranscripts(transcriptPath) {
  const dir = path.join(path.dirname(transcriptPath), path.basename(transcriptPath, '.jsonl'), 'subagents');
  try {
    return fs.readdirSync(dir).filter(f => /^agent-.*\.jsonl$/.test(f)).sort().map(f => path.join(dir, f));
  } catch (_) { return []; }
}

/** Parse the bytes added to one transcript since the last call into the shared counters. */
function readNew(file, state) {
  let st;
  try { st = fs.statSync(file); } catch (_) { return false; }
  const offset = state.offsets[file] || 0;
  if (st.size <= offset) return false;

  const len = Math.min(st.size - offset, 16 * 1024 * 1024);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, len, offset); } finally { fs.closeSync(fd); }
  let text = buf.toString('utf8');
  const lastNl = text.lastIndexOf('\n');
  if (lastNl < 0) return false;                                            // partial line: wait for the rest
  text = text.slice(0, lastNl + 1);
  const consumed = Buffer.byteLength(text, 'utf8');

  let changed = false;
  for (const line of text.split('\n')) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch (_) { continue; }
    const m = e && e.message;
    if (!m || m.role !== 'assistant' || !m.usage || !m.model || m.model === '<synthetic>') continue;
    const id = m.id || e.uuid;
    if (!id) continue;
    const u = {
      i: m.usage.input_tokens || 0,
      o: m.usage.output_tokens || 0,
      r: m.usage.cache_read_input_tokens || 0,
      w: m.usage.cache_creation_input_tokens || 0,
    };
    const prev = state.msgs[id];
    const tot = state.byModel[m.model] || (state.byModel[m.model] = { in: 0, out: 0, cache_read: 0, cache_write: 0, calls: 0 });
    if (!prev) {
      state.msgs[id] = Object.assign({ m: m.model }, u);
      state.order.push(id);
      tot.calls++;
      tot.in += u.i; tot.out += u.o; tot.cache_read += u.r; tot.cache_write += u.w;
      changed = true;
    } else if (u.i > prev.i || u.o > prev.o || u.r > prev.r || u.w > prev.w) {
      // the same message, written again with a larger running usage: add only the difference
      const d = { i: Math.max(0, u.i - prev.i), o: Math.max(0, u.o - prev.o), r: Math.max(0, u.r - prev.r), w: Math.max(0, u.w - prev.w) };
      tot.in += d.i; tot.out += d.o; tot.cache_read += d.r; tot.cache_write += d.w;
      Object.assign(prev, { i: Math.max(prev.i, u.i), o: Math.max(prev.o, u.o), r: Math.max(prev.r, u.r), w: Math.max(prev.w, u.w) });
      changed = true;
    }
  }
  state.offsets[file] = offset + consumed;
  return changed;
}

/**
 * Running token totals per model for a session: the main transcript plus every sub-agent
 * transcript that belongs to it.
 * @param {object} opts
 * @param {string} opts.transcriptPath   Claude Code main session transcript (.jsonl)
 * @param {string} opts.stateFile        where to keep the offsets + counters (any path)
 * @returns {{ changed: boolean, byModel: Object<string,{in:number,out:number,cache_read:number,cache_write:number,calls:number}> }}
 */
function collect({ transcriptPath, stateFile }) {
  let state = loadState(stateFile);
  let st;
  try { st = fs.statSync(transcriptPath); } catch (_) { return { changed: false, byModel: state.byModel }; }

  const files = [transcriptPath, ...subagentTranscripts(transcriptPath)];
  // A different session, or a transcript that shrank (rewritten): the counters no longer
  // describe these files, so start again from zero.
  const shrank = files.some(f => { try { return fs.statSync(f).size < (state.offsets[f] || 0); } catch (_) { return false; } });
  if (state.file !== transcriptPath || st.size < (state.offsets[transcriptPath] || 0) || shrank) {
    state = Object.assign(emptyState(), { file: transcriptPath });
  }

  let changed = false;
  for (const f of files) changed = readNew(f, state) || changed;
  if (!changed) return { changed: false, byModel: state.byModel };

  if (state.order.length > KEEP_IDS) {
    for (const id of state.order.splice(0, state.order.length - KEEP_IDS)) delete state.msgs[id];
  }
  delete state.offset; // superseded by per-file offsets
  try { fs.writeFileSync(stateFile, JSON.stringify(state), 'utf8'); } catch (_) { /* counters restart next time */ }
  return { changed, byModel: state.byModel };
}

/** Pull token usage out of a Task tool response (shape varies by Claude Code version). */
function usageFromToolResponse(resp) {
  if (!resp || typeof resp !== 'object') return null;
  const u = resp.usage && typeof resp.usage === 'object' ? resp.usage : null;
  if (u) {
    return {
      in: u.input_tokens || 0, out: u.output_tokens || 0,
      cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0,
    };
  }
  if (Number.isFinite(resp.totalTokens)) return { total: resp.totalTokens };
  return null;
}

module.exports = { collect, subagentTranscripts, usageFromToolResponse };
