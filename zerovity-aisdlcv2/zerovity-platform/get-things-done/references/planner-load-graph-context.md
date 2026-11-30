# Planner: load knowledge-graph context

Read by the planner in `load_graph_context` only when a knowledge graph exists (`$GRAPH_PATH` is set).

Check freshness:

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" graphify status
```

If the status response has `stale: true`, note for later: "Graph is {age_hours}h old -- treat semantic relationships as approximate." Include this annotation inline with any graph context injected below.

Query the graph for phase-relevant dependency context. Prefer the enterprise-layer query API (works against the canonical path directly) when available, otherwise use `zerovity-tools.cjs`:

```bash
# Preferred — reads .zerovity/knowledge/graph.json directly
if [ -f .zerovity/hooks/lib/graph-query.cjs ]; then
  node -e "const q=require('./.zerovity/hooks/lib/graph-query.cjs'); const r=q.query(process.cwd(), '<phase-goal-keyword>', {maxHops:2}); console.log(JSON.stringify(r,null,2))"
else
  node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" graphify query "<phase-goal-keyword>" --budget 2000
fi
```

Use the keyword that best captures the phase goal. Examples:
- Phase "User Authentication" -> query term "auth"
- Phase "Payment Integration" -> query term "payment"
- Phase "Database Migration" -> query term "migration"

If the query returns nodes and edges, incorporate as dependency context for planning:
- Which modules/files are semantically related to this phase's domain
- Which subsystems may be affected by changes in this phase
- Cross-document relationships that inform task ordering and wave structure

If no results or graph.json absent, continue without graph context.
