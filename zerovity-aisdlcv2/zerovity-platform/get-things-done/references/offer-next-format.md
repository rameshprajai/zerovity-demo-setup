# Offer-Next Format

Standard closing block for every Zerovity workflow. Keeps completion output consistent across the platform.

## Template

```
<Workflow>-name complete.

Created <output-summary>:
- `<file1>` ([N] lines) — <one-line purpose>
- `<file2>` ([N] lines) — <one-line purpose>
- ...

---

## ▶ Next Up — [${PROJECT_CODE}] ${PROJECT_TITLE}

**<Next action title>** — <one-line rationale>

`/clear` then:

`/zerovity:<next-command>`

---

**Also available:**
- Re-run this workflow: `/zerovity:<this-command>`
- Review a specific output: `cat <path>`
- Edit any deliverable before proceeding

---
```

## Rules

- Always include a `/clear` before the next slash command — the outgoing context isn't needed for the next workflow, and clearing removes noise.
- The "Next Up" title should be action-oriented, not workflow-oriented ("Initialize project" not "Run new-project").
- Show one primary next action + the alternate menu below.
- Substitutions:
  - `${PROJECT_CODE}` — from `.planning/STATE.md` if present, else omit the bracket segment
  - `${PROJECT_TITLE}` — same

## Skipping /clear

Only omit the `/clear` prompt when the next command genuinely needs the current context (rare — usually only for chained review/fix cycles like `/zerovity:code-review` → `/zerovity:code-review-fix`).
