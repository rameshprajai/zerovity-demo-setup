# Zerovity Loop — Self-Improvement

You are running the **final phase** of `/zerovity:loop`. You may NOT exit
the loop until every step below is complete.

The goal is compounding improvement: each run should leave [[PROCESS]]
and this file (`SELF_IMPROVE.md`) measurably better than they were when
the run started. "Better" is judged by the next run — did the improved
process cost fewer iterations, produce fewer escalations, catch bugs
earlier?

Path convention (same as [[PROCESS]]):
- `EMIT = node .zerovity/loop/lib/emit.cjs`
- `LOOP_DIR = .zerovity/loop/`

---

## Step 1 — Reflect on this run

Look back at the whole run. Read (in order):
- Every event in `.zerovity/loop/snapshot.json` (the audit trail).
- The current `PROCESS.md` — the exact instructions you were given.
- Any `.zerovity/audit.jsonl` entries from this session.

Answer, honestly:

1. **What went well?** — Steps where PROCESS.md was clear and you moved
   smoothly. Don't just list them — identify the specific *phrase* or
   *structure* in PROCESS.md that made it work.

2. **What went wrong?** — Bugs, retry loops, escalations, wrong
   assumptions. For each, identify:
   - The root cause (not the symptom).
   - Whether PROCESS.md would have prevented it if a specific rule had
     been present.
   - Whether a skill you didn't consult would have prevented it.

3. **What surprised you?** — Anything the requirements or the codebase
   did that PROCESS.md did not anticipate.

4. **Which skills earned their keep?** — Which loaded skills actually
   changed a decision? Which ones you consulted turned out to be
   irrelevant for this task shape? PROCESS.md should be sharper about
   when to consult them next time.

Emit each answer as an event so it lands on the dashboard:

```bash
EMIT self_improve info "Reflection: went well — <phrase>"
EMIT self_improve warning "Reflection: went wrong — <root cause>"
EMIT self_improve info "Reflection: surprised by — <observation>"
EMIT self_improve info "Reflection: skill <name> — verdict: kept | dropped | needs earlier consult"
```

---

## Step 2 — Identify strengths and weaknesses

Compress Step 1 into two short lists, each 3–7 bullets:

- **Strengths** — patterns that already work; do not touch them.
- **Weaknesses** — patterns that failed today and are likely to fail
  again unless PROCESS.md changes.

For weaknesses, be specific about **what would have prevented it**. A
weakness is only actionable if you can name a rule change.

Emit both lists:

```bash
EMIT self_improve info "Strength: <bullet>"
EMIT self_improve warning "Weakness: <bullet> — fix: <rule change>"
```

---

## Step 3 — Update `PROCESS.md`

**This step is mandatory.** Even a "smooth" run has one or two edges
worth encoding.

Rules for editing PROCESS.md:

1. **Only add rules that would have measurably changed today's run.**
   Speculative "future-proofing" additions are churn. If you can't tie
   the rule to a concrete moment in this run, don't add it.

2. **Prefer sharpening existing rules over adding new sections.** If
   Phase 3's verification list missed a step, add the step; don't
   invent Phase 3.5.

3. **Delete or narrow rules that fired but weren't useful.** If a
   PROCESS.md rule told you to consult a skill that turned out to
   be irrelevant every time, narrow the trigger.

4. **Preserve the emit-line convention everywhere.** Every added step
   must include its `EMIT …` line.

5. **Preserve the six phases** (Bootstrap, Intent, Implementation,
   Verification, Self-correction, Self-improve, Complete). Reorganizing
   phase boundaries is a big-hammer change — do it only if today's run
   proved the current boundary is wrong.

After editing, emit a summary:

```bash
EMIT self_improve success "Updated PROCESS.md" --data '{"added":["<rule>"],"removed":["<rule>"],"tightened":["<rule>"]}'
```

If you decide no change is warranted, that's also a valid outcome — but
say so explicitly:

```bash
EMIT self_improve info "PROCESS.md unchanged this run — no actionable improvement identified"
```

Do not skip this step silently.

---

## Step 4 — Update `SELF_IMPROVE.md` (recursive)

**Mandatory. This is the compounding-improvement step.**

Ask: was this file good at getting me to identify real improvements
today, or did I go through the motions? Concretely:

1. **Did Step 1's reflection questions elicit useful answers?** If the
   answers felt shallow, replace or add questions that force sharper
   thinking. (For example: "Which specific commit introduced the retry
   that took the longest?" is sharper than "What went wrong?")

2. **Did Step 2's strengths/weaknesses framing surface the right
   candidates for PROCESS.md changes?** If you struggled to translate a
   weakness into a rule change, tighten Step 2's "what would have
   prevented it" prompt.

3. **Did Step 3's guardrails prevent churn?** If PROCESS.md gained a
   speculative rule anyway, add a stricter guardrail to Step 3.

4. **Is there a form of reflection this file doesn't yet cover?**
   Examples: reflection on token cost, on wall-clock cost, on the order
   in which skills were consulted. Add a step if today proved it
   matters.

After editing, emit a summary:

```bash
EMIT self_improve success "Updated SELF_IMPROVE.md" --data '{"added":["<question>"],"removed":["<question>"],"tightened":["<step>"]}'
```

Again, "no change" is a valid outcome — but emit it explicitly:

```bash
EMIT self_improve info "SELF_IMPROVE.md unchanged this run — reflection questions were sufficient"
```

---

## Step 5 — Verify improvements will actually run next time

Before exiting:

1. Confirm `PROCESS.md` still parses (it's markdown — check the code
   fences balance).
2. Confirm this file still parses.
3. Confirm the six-phase structure of PROCESS.md is intact.
4. Confirm every new PROCESS.md step has an `EMIT` line.

```bash
EMIT self_improve success "Self-improvement complete — process and reflection updated for next run"
```

Only after this emit succeeds may you move to Phase 6 (Complete) in
PROCESS.md.

---

## Ground rules that never change

- **You may not skip Step 3 or Step 4.** They are the compounding
  mechanism.
- **You may not remove Step 4 (recursive self-improvement) from this
  file.** It is the reason this file gets sharper over time.
- **You may not add a step that produces no verifiable change to
  PROCESS.md or SELF_IMPROVE.md.** Reflection without editing is
  performative.
- **You may not stop the loop with unresolved reflection.** Either the
  edit lands, or you emit an explicit "unchanged this run" event.
