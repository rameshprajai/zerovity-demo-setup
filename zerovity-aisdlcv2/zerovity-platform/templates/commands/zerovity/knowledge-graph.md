---
name: zerovity:knowledge-graph
description: "Build and query a code knowledge graph of the repository (GitNexus-style) for impact analysis and onboarding"
allowed-tools:
  - Read
  - Bash
  - Glob
---

<objective>
Build a knowledge graph of the codebase — files, classes, functions, modules and
the import/contains/extends relationships between them — and use it for impact
analysis, onboarding, and seeding invariants. Inspired by GitNexus, but built
with zero external dependencies (Node built-ins only) so it runs on any platform
offline. An optional richer build is available when the `graphify` CLI is
installed.
</objective>

<process>
## Build

```bash
node scripts/build-knowledge-graph.js          # native, zero-dependency
node scripts/build-knowledge-graph.js --rich   # use graphify CLI if installed
node scripts/build-knowledge-graph.js --update # rebuild only if source changed (cheap; safe to run often)
```

The graph is also refreshed automatically: at session end on tools with hooks
(Claude Code, Kiro) and after every `git commit` on all tools (post-commit hook).

Artifacts written to `.zerovity/knowledge/`:
- `graph.json` — nodes + edges (machine-queryable)
- `graph.html` — self-contained interactive force-directed viewer (open in browser)
- `GRAPH_REPORT.md` — hub modules, most-imported files, external deps, orphans

## Query

```bash
# Neighbourhood / impact of anything matching a term (2-hop BFS):
node .zerovity/hooks/lib/graph-query.cjs <term>

# Direct dependents & dependencies of one file (is_hub: true = high blast radius):
node .zerovity/hooks/lib/graph-query.cjs impact src/foo.ts

# Impact of everything changed right now (working tree + commits since the graph was built):
node .zerovity/hooks/lib/graph-query.cjs changed

# Is the graph current? "stale": true means it was built at another commit.
node .zerovity/hooks/lib/graph-query.cjs status
```

## When to use

- **Onboarding** (`/zerovity:onboard-codebase` calls this automatically): understand
  structure and coupling before touching anything.
- **Before edits**: query the graph for blast radius of a change.
- **Seeding invariants**: `/zerovity:invariant-catalog` reads `graph.json` to propose
  architecture-boundary invariants.
- **Fine-tuning**: `/zerovity:fine-tune` injects hub/contract summaries into agents.

## Report back

Summarise: node/edge counts, top 5 hub modules, top 5 most-imported files, and
any obvious layering observations. Point the user to `graph.html` for the
interactive view.

Arguments ($ARGUMENTS):
  (none)     → build native graph + report
  --rich     → use graphify CLI if available
  --query <term> → build (if stale) then query the term
</process>
