# Phase researcher: load knowledge-graph context

Read by the phase researcher in Step 1.3, only when a knowledge graph exists (`$GRAPH_PATH` is set).

If `$GRAPH_PATH` is empty, continue without graph context. Otherwise, check freshness:

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" graphify status
```

If the status response has `stale: true`, note for later: "Graph is {age_hours}h old -- treat semantic relationships as approximate." Include this annotation inline with any graph context injected below.

Query the graph for each major capability in the phase scope (2-3 queries per D-05, discovery-focused). Prefer the enterprise-layer query API when available:

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" graphify query "<capability-keyword>" --budget 1500
```

Derive query terms from the phase goal and requirement descriptions. Examples:
- Phase "user authentication and session management" -> query "authentication", "session", "token"
- Phase "payment integration" -> query "payment", "billing"
- Phase "build pipeline" -> query "build", "compile"

Use graph results to:
- Discover non-obvious cross-document relationships (e.g., a config file related to an API module)
- Identify architectural boundaries that affect the phase
- Surface dependencies the phase description does not explicitly mention
- Inform which subsystems to investigate more deeply in subsequent research steps

If no results or graph.json absent, continue to Step 1.5 without graph context.
