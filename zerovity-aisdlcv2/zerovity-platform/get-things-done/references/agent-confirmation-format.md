# Agent Confirmation Format

Every Zerovity agent that writes files returns ONLY a short confirmation to its orchestrator. Never the file contents. Never a per-section summary. This keeps orchestrator context lean.

## Canonical shape (≤10 lines)

```
## <Task Name> Complete

**Focus:** <focus area, if applicable>
**Documents written:**
- `<path/to/file1.md>` (<N> lines)
- `<path/to/file2.md>` (<N> lines)

Ready for orchestrator summary.
```

## Rules

- Response ≤ 10 lines
- Include file paths + line counts
- Include focus/scope if the agent supports multiple modes
- Do NOT paste headings, sections, or excerpts from the produced files
- Do NOT restate what you did — the orchestrator can `wc -l` the paths itself
- On partial failure: return the same shape with a `**Failed:**` line listing what wasn't produced

## Why this matters

If every agent returned even a paragraph of what it did, an orchestrator spawning 5 parallel agents would receive ~5 paragraphs = ~500 tokens of duplicated information already on disk. Confirmation format keeps orchestrator turn size predictable and small.
