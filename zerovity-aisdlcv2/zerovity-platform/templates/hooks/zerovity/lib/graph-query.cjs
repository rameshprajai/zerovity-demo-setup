'use strict';

/**
 * Zerovity Knowledge Graph Query API
 * --------------------------------
 * Reads the codebase knowledge graph at `.zerovity/knowledge/graph.json` (built by
 * scripts/build-knowledge-graph.js) and answers impact/neighbourhood questions
 * using seed-then-expand BFS traversal. Zero dependencies.
 *
 * Used by agents (impact analysis before edits), the codebase-context hook
 * (inject relevant subgraph), and the /zerovity:knowledge-graph command.
 */

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

/**
 * Load the codebase knowledge graph. Two on-disk locations are supported:
 *   1. .zerovity/knowledge/graph.json  — canonical (written by build-knowledge-graph.js,
 *                                        /zerovity:onboard-codebase, /zerovity:map-codebase,
 *                                        and the mirror step in /zerovity:graphify build)
 *   2. .planning/graphs/graph.json     — legacy (written directly by /zerovity:graphify build
 *                                        into the vendored workflow-engine tree)
 * The canonical location wins when both exist. Both consumers accept the same
 * {nodes,edges} shape, so no format conversion is needed.
 */
function loadGraph(cwd) {
  const paths = [
    path.join(cwd, '.zerovity', 'knowledge', 'graph.json'),
    path.join(cwd, '.planning', 'graphs', 'graph.json'),
  ];
  for (const p of paths) {
    try {
      const raw = fs.readFileSync(p, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.nodes)) return parsed;
    } catch { /* try next path */ }
  }
  return null;
}

function buildAdjacency(graph) {
  const adj = {};
  for (const n of graph.nodes) adj[n.id] = [];
  for (const e of (graph.edges || [])) {
    (adj[e.source] = adj[e.source] || []).push({ target: e.target, edge: e, dir: 'out' });
    (adj[e.target] = adj[e.target] || []).push({ target: e.source, edge: e, dir: 'in' });
  }
  return adj;
}

/**
 * Seed nodes whose id/label/file contains `term`, then BFS-expand `maxHops`.
 * @returns {{ term, nodes, edges, total_nodes, total_edges }}
 */
function query(cwd, term, opts = {}) {
  const maxHops = opts.maxHops || 2;
  const graph = loadGraph(cwd);
  if (!graph) return { error: 'No graph. Run /zerovity:knowledge-graph first.' };

  const lower = String(term || '').toLowerCase();
  const nodeMap = Object.fromEntries(graph.nodes.map(n => [n.id, n]));
  const adj = buildAdjacency(graph);

  const seeds = graph.nodes.filter(n =>
    n.id.toLowerCase().includes(lower) ||
    (n.label || '').toLowerCase().includes(lower) ||
    (n.file || '').toLowerCase().includes(lower)
  );

  const visited = new Set(seeds.map(n => n.id));
  const collected = [];
  const seen = new Set();
  let frontier = seeds.map(n => n.id);

  for (let h = 0; h < maxHops && frontier.length; h++) {
    const next = [];
    for (const id of frontier) {
      for (const entry of (adj[id] || [])) {
        const key = `${entry.edge.source}>${entry.edge.target}:${entry.edge.label}`;
        if (!seen.has(key)) { seen.add(key); collected.push(entry.edge); }
        if (!visited.has(entry.target)) { visited.add(entry.target); next.push(entry.target); }
      }
    }
    frontier = next;
  }

  return {
    term,
    seeds: seeds.map(n => n.id),
    nodes: [...visited].map(id => nodeMap[id]).filter(Boolean),
    edges: collected,
    total_nodes: visited.size,
    total_edges: collected.length,
  };
}

/**
 * Direct dependents/dependencies of a file (1 hop, direction-aware).
 */
/**
 * Impact analysis for a file/node id — used by the executor before touching a
 * file to see blast radius (who depends on this) and dependency footprint
 * (what this depends on).
 *
 * Accepts either `edge.kind` (native builder from scripts/build-knowledge-graph.js)
 * or `edge.label` (some external graphify outputs), and matches `imports` or
 * `calls` — either indicates a real reference.
 */
function impact(cwd, fileId) {
  const graph = loadGraph(cwd);
  if (!graph) return { error: 'No graph. Run /zerovity:knowledge-graph first.' };
  const adj = buildAdjacency(graph);
  const dependents = [], dependencies = [];
  const REF = new Set(['imports', 'calls', 'uses', 'references']);
  for (const entry of (adj[fileId] || [])) {
    const relType = (entry.edge.kind || entry.edge.label || entry.edge.type || '').toLowerCase();
    if (!REF.has(relType)) continue;
    if (entry.edge.target === fileId) dependents.push(entry.edge.source);
    else dependencies.push(entry.edge.target);
  }
  return {
    file: fileId,
    dependents: [...new Set(dependents)],
    dependencies: [...new Set(dependencies)],
    blast_radius: new Set(dependents).size,
    is_hub: new Set(dependents).size >= 5,
  };
}

/** Run git and return trimmed stdout lines, or null when git/repo is unavailable. */
function git(cwd, args) {
  try {
    const r = childProcess.spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 8000 });
    if (r.status !== 0) return null;
    return String(r.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch (_) { return null; }
}

/**
 * Files changed in the working tree or since the graph's commit (relative,
 * forward-slash paths). Empty when git is unavailable.
 */
function changedFiles(cwd, sinceCommit) {
  const out = new Set();
  const add = list => (list || []).forEach(f => out.add(f.replace(/\\/g, '/')));
  add(git(cwd, ['diff', '--name-only', 'HEAD']));
  add(git(cwd, ['ls-files', '--others', '--exclude-standard']));
  if (sinceCommit) add(git(cwd, ['diff', '--name-only', sinceCommit, 'HEAD']));
  return [...out];
}

/**
 * Graph freshness. stale is true when the graph was built at a different
 * commit than the current HEAD; callers should treat results as advisory then
 * and refresh with 
ode scripts/build-knowledge-graph.js --update.
 */
function status(cwd) {
  const graph = loadGraph(cwd);
  if (!graph) return { exists: false };
  const head = (git(cwd, ['rev-parse', 'HEAD']) || [null])[0];
  const stale = graph.commit && head ? graph.commit !== head : null;
  return {
    exists: true,
    built: graph.built,
    generator: graph.generator,
    commit: graph.commit || null,
    head,
    stale,
    ...graph.stats,
    edges: (graph.edges || []).length,
  };
}

/**
 * Impact of everything currently changed (working tree + commits since the
 * graph was built). One call answers "what does my change touch?".
 */
function impactOfChanges(cwd) {
  const graph = loadGraph(cwd);
  if (!graph) return { error: 'No graph. Run /zerovity:knowledge-graph first.' };
  const ids = new Set(graph.nodes.map(n => n.id));
  const files = changedFiles(cwd, graph.commit).filter(f => ids.has(f));
  const perFile = files.map(f => impact(cwd, f));
  const affected = new Set();
  perFile.forEach(r => r.dependents.forEach(d => affected.add(d)));
  files.forEach(f => affected.delete(f));
  return {
    changed: files,
    affected: [...affected],
    hubs: perFile.filter(r => r.is_hub).map(r => r.file),
    per_file: perFile,
  };
}

module.exports = { loadGraph, query, impact, status, buildAdjacency, changedFiles, impactOfChanges };

// CLI:
//   node graph-query.cjs <term>          neighbourhood of nodes matching <term>
//   node graph-query.cjs query <term>    same, explicit
//   node graph-query.cjs impact <file>   dependents / dependencies / blast radius
//   node graph-query.cjs changed         impact of everything changed right now
//   node graph-query.cjs status          graph freshness (stale = built at another commit)
if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2);
  const cwd = process.cwd();
  let result;
  if (cmd === 'status') result = status(cwd);
  else if (cmd === 'changed') result = impactOfChanges(cwd);
  else if (cmd === 'impact') result = impact(cwd, (rest[0] || '').replace(/\\/g, '/'));
  else if (cmd === 'query') result = query(cwd, rest.join(' '));
  else result = query(cwd, [cmd, ...rest].filter(Boolean).join(' '));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}
