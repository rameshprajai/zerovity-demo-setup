# execute-phase: blast-radius scan

Step `graph_impact_scan` of the execute-phase workflow, taken only when a knowledge graph and `.zerovity/hooks/lib/graph-query.cjs` are present.

```bash
if [ -f .zerovity/hooks/lib/graph-query.cjs ] && \
   { [ -f .zerovity/knowledge/graph.json ] || [ -f .planning/graphs/graph.json ]; }; then
  # For each plan file listed in PLAN_INDEX, query impact() and print
  # dependents/blast_radius so the executor can annotate SUMMARY.md.
  node -e '
    const q = require("./.zerovity/hooks/lib/graph-query.cjs");
    const idx = JSON.parse(process.argv[1] || "{}");
    const out = {};
    for (const plan of (idx.plans || [])) {
      const files = plan.files_modified || [];
      let maxBlast = 0, hubs = [];
      for (const f of files) {
        const imp = q.impact(process.cwd(), f);
        if (imp && !imp.error) {
          if (imp.blast_radius > maxBlast) maxBlast = imp.blast_radius;
          if (imp.is_hub) hubs.push({file: f, dependents: imp.dependents.length});
        }
      }
      out[plan.id] = { max_blast_radius: maxBlast, hub_files: hubs };
    }
    console.log(JSON.stringify(out, null, 2));
  ' "$PLAN_INDEX" > .planning/graphs/.impact-scan.json 2>/dev/null || \
    echo "[execute-phase] graph impact scan failed — continuing without annotations"

  # Print a compact report for the user.
  if [ -f .planning/graphs/.impact-scan.json ]; then
    echo ""
    echo "## Blast-radius scan"
    node -e '
      const s = require("./.planning/graphs/.impact-scan.json");
      let anyHub = false;
      for (const [pid, info] of Object.entries(s)) {
        if (info.hub_files && info.hub_files.length) {
          anyHub = true;
          console.log("  " + pid + " · hub files:");
          for (const h of info.hub_files) console.log("    - " + h.file + " (" + h.dependents + " dependents)");
        }
      }
      if (!anyHub) console.log("  No hub-file edits detected in this batch.");
    '
    echo ""
  fi
else
  echo "[execute-phase] no knowledge graph present — skipping impact scan (planner + executor will operate without blast-radius annotations)"
fi
```

The written `.planning/graphs/.impact-scan.json` is read by each executor's `execute-plan.md`
in the pre-edit step so per-file impact is visible when the executor writes SUMMARY.md.
