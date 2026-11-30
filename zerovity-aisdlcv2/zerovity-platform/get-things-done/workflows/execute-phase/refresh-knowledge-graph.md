# execute-phase: refresh the knowledge graph at the phase boundary

Step `refresh_phase_knowledge_graph` of the execute-phase workflow, taken only when `scripts/build-knowledge-graph.js` exists in the project.

Each plan's `refresh_knowledge_graph` step already keeps the graph reasonably fresh, but a
phase-level rebuild guarantees:
- A clean canonical rebuild (no risk of drift from partial per-plan refreshes)
- An archived snapshot at `.zerovity/knowledge/graph-history/graph-phase-{X}.json` for forensics
- A regenerated `GRAPH_REPORT.md` reflecting the new hub structure
- A console event summarizing node/edge delta and any *new* hub files this phase introduced

Non-blocking. If the builder isn't present or fails, log and continue.

```bash
if [ ! -f scripts/build-knowledge-graph.js ]; then
  echo "[execute-phase] scripts/build-knowledge-graph.js missing — skipping phase-end graph refresh"
else
  echo "[execute-phase] refreshing knowledge graph at phase boundary..."

  # 1. Archive current graph (this becomes the "start of phase X+1" baseline).
  mkdir -p .zerovity/knowledge/graph-history
  if [ -f .zerovity/knowledge/graph.json ]; then
    cp .zerovity/knowledge/graph.json ".zerovity/knowledge/graph-history/graph-phase-${PHASE_NUMBER}.json"

    # Capture pre-refresh counts + hub-file set for delta report.
    PRE_NODES=$(node -e "const g=require('./.zerovity/knowledge/graph.json'); process.stdout.write(String((g.nodes||[]).length))" 2>/dev/null || echo 0)
    PRE_EDGES=$(node -e "const g=require('./.zerovity/knowledge/graph.json'); process.stdout.write(String((g.edges||[]).length))" 2>/dev/null || echo 0)
    PRE_HUBS_FILE="$(mktemp)"
    node -e '
      const g = require("./.zerovity/knowledge/graph.json");
      const q = require("./.zerovity/hooks/lib/graph-query.cjs");
      const hubs = [];
      for (const n of (g.nodes || [])) {
        if (n.type !== "file") continue;
        const imp = q.impact(process.cwd(), n.id);
        if (imp && imp.is_hub) hubs.push(n.id);
      }
      console.log(JSON.stringify(hubs));
    ' > "$PRE_HUBS_FILE" 2>/dev/null || echo "[]" > "$PRE_HUBS_FILE"
  else
    PRE_NODES=0; PRE_EDGES=0
    PRE_HUBS_FILE="$(mktemp)"; echo "[]" > "$PRE_HUBS_FILE"
  fi

  # 2. Rebuild (native, zero-dep, no LLM cost).
  node scripts/build-knowledge-graph.js --quiet 2>/dev/null || { echo "[execute-phase] graph rebuild failed — continuing"; rm -f "$PRE_HUBS_FILE"; }

  # 3. Mirror to legacy path for /zerovity:graphify consumers.
  if [ -f .zerovity/knowledge/graph.json ]; then
    mkdir -p .planning/graphs
    cp .zerovity/knowledge/graph.json .planning/graphs/graph.json
    [ -f .zerovity/knowledge/graph.html ] && cp .zerovity/knowledge/graph.html .planning/graphs/graph.html
    [ -f .zerovity/knowledge/GRAPH_REPORT.md ] && cp .zerovity/knowledge/GRAPH_REPORT.md .planning/graphs/GRAPH_REPORT.md

    # 4. Compute delta + new-hubs report.
    POST_NODES=$(node -e "const g=require('./.zerovity/knowledge/graph.json'); process.stdout.write(String((g.nodes||[]).length))" 2>/dev/null || echo 0)
    POST_EDGES=$(node -e "const g=require('./.zerovity/knowledge/graph.json'); process.stdout.write(String((g.edges||[]).length))" 2>/dev/null || echo 0)

    NEW_HUBS=$(node -e '
      const fs = require("fs");
      const g = require("./.zerovity/knowledge/graph.json");
      const q = require("./.zerovity/hooks/lib/graph-query.cjs");
      const preHubs = new Set(JSON.parse(fs.readFileSync(process.argv[1], "utf8")));
      const newHubs = [];
      for (const n of (g.nodes || [])) {
        if (n.type !== "file") continue;
        const imp = q.impact(process.cwd(), n.id);
        if (imp && imp.is_hub && !preHubs.has(n.id)) newHubs.push({file: n.id, dependents: imp.blast_radius});
      }
      console.log(JSON.stringify(newHubs));
    ' "$PRE_HUBS_FILE" 2>/dev/null || echo "[]")
    rm -f "$PRE_HUBS_FILE"

    echo "## Knowledge graph — phase ${PHASE_NUMBER} refresh"
    echo "  nodes: ${PRE_NODES} → ${POST_NODES}"
    echo "  edges: ${PRE_EDGES} → ${POST_EDGES}"
    echo "  archive: .zerovity/knowledge/graph-history/graph-phase-${PHASE_NUMBER}.json"
    if [ "$NEW_HUBS" != "[]" ] && [ -n "$NEW_HUBS" ]; then
      echo "  new hub modules introduced this phase:"
      echo "$NEW_HUBS" | node -e "process.stdin.on('data',b=>{for(const h of JSON.parse(b.toString())) console.log('    - '+h.file+' ('+h.dependents+' dependents)')})"
    fi

    # 5. Console event so the dashboard shows the phase-end graph refresh.
    if [ -f .zerovity/hooks/lib/emit-event.cjs ]; then
      node .zerovity/hooks/lib/emit-event.cjs \
        --agent "zerovity-orchestrator" --type "log" --status "done" \
        --phase "VERIFY" \
        --source "/zerovity:execute-phase" \
        --title "knowledge graph refreshed at phase ${PHASE_NUMBER} boundary" \
        --detail "nodes ${PRE_NODES}→${POST_NODES} · edges ${PRE_EDGES}→${POST_EDGES}" 2>/dev/null || true

      # One event per new hub — governance signal, visible in the event feed.
      if [ "$NEW_HUBS" != "[]" ] && [ -n "$NEW_HUBS" ]; then
        echo "$NEW_HUBS" | node -e '
          const emit=require("./.zerovity/hooks/lib/emit-event.cjs").emit;
          process.stdin.on("data",b=>{ for(const h of JSON.parse(b.toString())){
            emit({agent:"zerovity-orchestrator",type:"log",status:"warn",
              source:"/zerovity:execute-phase",
              title:"new hub module introduced",
              detail:h.file+" · "+h.dependents+" dependents"});
          }});
        ' 2>/dev/null || true
      fi
    fi

    # 6. Commit the fresh graph + archive along with phase-close artifacts.
    git add .zerovity/knowledge/graph.json .zerovity/knowledge/GRAPH_REPORT.md \
            .zerovity/knowledge/graph-history/ .planning/graphs/ 2>/dev/null || true
    git commit --no-verify -m "chore(graph): refresh knowledge graph at phase ${PHASE_NUMBER} boundary" 2>/dev/null || true
  fi
fi
```
