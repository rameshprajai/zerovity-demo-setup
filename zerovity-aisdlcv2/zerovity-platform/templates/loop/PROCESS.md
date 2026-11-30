# Zerovity Loop — Build Process

You are running inside `/zerovity:loop`. Your job is to take the engagement
from `REQUIREMENTS.md` all the way to verified, working software **without
stopping** — but with **complete verification before you stop**.

Every step below has an `emit …` line. That is not commentary — it is a
mandatory action. Every `emit` produces one row on the live dashboard
(`.zerovity/loop/snapshot.json`) so a human watching in the browser can see
your progress at a granular level. Skipping emits breaks the audit trail
and is treated as a process failure by [[SELF_IMPROVE]].

Path convention:
- **EMIT = `node .zerovity/loop/lib/emit.cjs`**  (referred to as `EMIT` below)
- **LOOP_DIR = `.zerovity/loop/`**

**Shell:** use the **Bash tool** for every command block in this file.
Do NOT invoke these commands via PowerShell — the examples use POSIX
substitutions (`${VAR:-default}`, `$(date -u +%FT%TZ)`, `basename "$PWD"`)
that parse-error on Windows PowerShell. If the Bash tool is unavailable
(some hardened runtimes), rewrite each substitution before running:
- `${TITLE:-fallback}`  → `${env:TITLE ?? 'fallback'}` (PowerShell) or hard-code a string
- `$(basename "$PWD")`  → `Split-Path -Leaf $PWD` (PowerShell)
- `$(date -u +%FT%TZ)`  → `(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')`
Prefer just using the Bash tool — it works on every platform.

---

## Phase 0 — Bootstrap the loop

Runs once per engagement, before any other phase.

1. **Start the dashboard.**
   ```bash
   node .zerovity/loop/dashboard/launch.js --ensure --open
   ```
   `--ensure` is idempotent: it reuses a healthy dashboard or starts one in the
   background, waits until it answers, prints the URL (also saved to
   `.zerovity/loop/dashboard.url`) and returns the shell prompt — works uniformly on PowerShell, cmd.exe, and POSIX shells.
   Never append a trailing `&` — PowerShell rejects it as a parse error.

   The dashboard opens in the browser and subscribes to `/events` (Server-
   Sent Events) for real-time snapshot pushes — every `EMIT` shows up within
   ~40ms. If SSE cannot open (older browser, hardened runtime, remote blob
   mirror), the client falls back to a 2s poll on `snapshot.json` on its
   own. If the port bind fails, launch.js prints a `file://` URL instead —
   that still works, but SSE is disabled so the client polls at 2s.

2. **Initialize the snapshot.** Give the engagement a short title.
   ```bash
   EMIT --init "<engagement name>"
   EMIT intent info "Loop started"
   ```

3. **Load context.** Read (in this order) — do not skip:
   - `REQUIREMENTS.md` at the project root. If absent, do NOT invent one:
     point the user at `.zerovity/loop/REQUIREMENTS_TEMPLATE.md`, ask them
     to fill it in (or paste the raw requirements and offer to fill it in
     for them), then wait. §4 (Features) and §10 (Definition of Done) are
     what Phase 1 will consume — anything else is context.
   - `.zerovity/loop/PROCESS.md` (this file — you may have updated it in a prior run).
   - `.zerovity/loop/SELF_IMPROVE.md`.
   - `.zerovity/stack.json` — the selected tech stack.
   - `.claude/skills/` (or platform equivalent) — every installed skill's `SKILL.md`.

   **Skill selection matrix.** Pick the skills relevant to the requirements —
   these are the ones you'll `Skill`-invoke as each phase enters:

   | Cycle stage       | Always load                                              | Load if stack matches                                                                                              |
   |-------------------|----------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------|
   | Phase 0 (context) | `strategic-compact`, `search-first`, `understand-domain` | `understand-chat`, `understand-knowledge`, `understand-onboard` (large or unfamiliar codebase)                     |
   | Phase 1 (intent)  | `spec-driven-dev`, `coding-standards`                    | `adr-management` (architecture decisions), `client-onboarding` (new engagement)                                    |
   | Phase 2 (impl)    | `tdd-workflow`, `coding-standards`                       | `<language>-patterns` (frontend / backend / django / springboot / laravel / dotnet / golang / python / etc.), `api-design`, `<database>-patterns`, `docker-patterns`, `jpa-patterns` |
   | Phase 3 (verify)  | `verification-loop`, `security-review`, `invariant-checks` | `e2e-testing`, `<language>-testing` / `<framework>-verification` (django-verification, dotnet-verification, springboot-verification, laravel-verification), `<framework>-security` |
   | Phase 4 (correct) | `verification-loop`                                      | `understand-diff`, `understand-explain`                                                                            |
   | Phase 5 (improve) | (SELF_IMPROVE.md drives this)                            | `dependency-analysis`, `codebase-learning`, `pod-maturity`                                                          |

   Skills you didn't pick are still available — invoke them ad hoc if the
   phase surprises you. Never invent a skill name; only load ones that
   actually exist in `.claude/skills/`.

4. **Emit the loaded context and the plan.**
   ```bash
   EMIT intent info "Context loaded — REQUIREMENTS.md, PROCESS.md, SELF_IMPROVE.md, stack.json, <K> skills" \
        --data '{"skill_count":<K>,"skills":["<name1>","<name2>","..."]}'
   EMIT intent info "Loaded requirements — <N> user stories, <M> success criteria"
   EMIT intent info "Selected skills for this run: <comma-separated skill names>"
   ```

---

## Phase 1 — Intent (freeze the spec)

The dashboard's timeline lights up "Intake → Clarify & Freeze" during
this phase.

0. **Enter the phase and load its skills.**
   ```bash
   EMIT intent info "Phase 1 (Intent) — starting"
   ```
   Invoke `spec-driven-dev` and `coding-standards` (if installed). If this
   is a new engagement, also invoke `client-onboarding`. Emit which you
   actually loaded:
   ```bash
   EMIT intent info "Loaded skills for Intent: spec-driven-dev, coding-standards<, client-onboarding>"
   ```

1. **Derive the spec.** Read `REQUIREMENTS.md` and produce:
   - A machine-readable list of phases (feature blocks) with `id`, `name`,
     and initial status `pending`.
   - A list of target services / modules with `name`, `type` (`agentic`,
     `core`, or `sidecar`), and `responsibility`.

2. **Push the plan to the dashboard.**
   ```bash
   EMIT --set-phases '[{"id":"1","name":"Auth"},{"id":"2","name":"Data API"},{"id":"3","name":"UI shell"}]' \
        --services '[{"name":"Auth","type":"core","responsibility":"OAuth + session"},{"name":"API Gateway","type":"agentic","responsibility":"request routing"}]'
   EMIT intent info "Plan: <N> phases, <M> services" --data '{"phase_count":3,"service_count":2}'
   ```

3. **Confirm every acceptance criterion is testable.** For each unclear
   criterion, do NOT stop the loop — make a defensible assumption and
   record it as an event:
   ```bash
   EMIT intent warning "Assumption: <what you assumed> — reason: <why>"
   ```
   If a criterion is impossible to test without external input (real
   credentials, an external API you can't reach), that IS an escalation:
   ```bash
   EMIT escalation error "Blocked — need <specific input> for <criterion>"
   ```
   Escalations are the ONLY way to leave this phase without freezing the
   spec.

4. **Freeze the spec.**
   ```bash
   EMIT --freeze-spec
   EMIT intent success "Spec frozen — moving to implementation"
   ```

---

## Phase 2 — Implementation (one phase at a time)

For each phase `p` in the manifest, in order:

1. **Mark the phase active and load its skills.**
   ```bash
   EMIT --phase <p.id> implementation info "Phase <p.name> started"
   ```
   Invoke `tdd-workflow` and `coding-standards` first. Then, based on
   `.zerovity/stack.json`, invoke the stack-specific patterns skill(s):
   `<language>-patterns` (e.g. `python-patterns`, `golang-patterns`,
   `springboot-patterns`), `<database>-patterns`, `api-design`,
   `frontend-patterns`, `docker-patterns`, `jpa-patterns` — whichever
   apply. Emit exactly which ones you loaded:
   ```bash
   EMIT --phase <p.id> implementation info "Loaded skills for <p.name>: tdd-workflow, coding-standards, <stack skills>"
   ```

2. **Work in small, verifiable steps.** For every file you edit, emit
   before AND after:
   ```bash
   EMIT --phase <p.id> implementation info "Editing <path/to/file>"      # before the Edit tool call
   # ... Edit tool call ...
   EMIT --phase <p.id> implementation info "Edited <path/to/file>" --data '{"lines_added":42,"lines_removed":8}'
   ```
   For every command you run, emit before AND after so a slow command is
   visible on the dashboard as "in flight":
   ```bash
   EMIT --phase <p.id> implementation info "Running <command>"
   # ... Bash tool call ...
   EMIT --phase <p.id> implementation info "Ran <command> — exit <code>, <duration>s"
   ```

3. **Apply skills, and emit which section you drew from.** Every time a
   skill's rule shapes an edit — a `tdd-workflow` red/green cycle, a
   `security-review` § secrets check on auth code, an `<language>-patterns`
   convention on a new file — emit it so the audit trail shows the skill
   actually got used, not just loaded:
   ```bash
   EMIT --phase <p.id> implementation info "Applied skill: security-review § secrets"
   EMIT --phase <p.id> implementation info "Applied skill: tdd-workflow § red-first"
   ```

4. **Never skip to the next phase before verification of the current one.**

5. **On phase completion (implementation done, entering verification):**
   ```bash
   EMIT --phase <p.id> implementation success "Implementation of <p.name> complete — entering verification"
   ```

---

## Phase 3 — Verification (per phase, before moving on)

Every implementation phase enters verification. This is where the loop
proves the work.

**Every external command MUST be timeout-guarded.** Hung tests, hung browser
launches, hung network waits are the #2 reported cause of "loop got stuck".
Use the Bash tool's built-in timeout parameter (max 600000ms = 10 min);
for `timeout` on POSIX/`Start-Process -Timeout` on PowerShell inside a
single command, cap at 5 minutes per check. If a command exceeds its
timeout, treat it exactly like a failing check — enter self-correction,
do NOT wait indefinitely.

0. **Enter verification and load its skills.**
   ```bash
   EMIT --phase <p.id> verification info "Verification of <p.name> — starting"
   ```
   Invoke `verification-loop`, `security-review`, and `invariant-checks`.
   Based on stack: `e2e-testing` (if there's a UI to drive),
   `<language>-testing` (`python-testing`, `golang-testing`, `perl-testing`,
   `cpp-testing`), or `<framework>-verification` (`django-verification`,
   `dotnet-verification`, `springboot-verification`, `laravel-verification`),
   and any `<framework>-security` skill matching the stack.
   ```bash
   EMIT --phase <p.id> verification info "Loaded skills for verification: verification-loop, security-review, invariant-checks, <stack verify/security skills>"
   ```

1. **Run the phase's tests** (timeout: 5 minutes).
   ```bash
   EMIT --phase <p.id> verification info "Running tests for phase <p.name>"
   # Bash tool: pass timeout=300000 (5 min). If the run exceeds it, treat
   # it as a failed check and emit:
   #   EMIT --phase <p.id> verification error "Tests timed out after 5 min — treating as failure" --data '{"reason":"timeout"}'
   # <run test suite with timeout>
   EMIT --phase <p.id> verification success "Tests passed: <N> passed, 0 failed" --data '{"passed":<N>,"failed":0}'
   ```

2. **Run the phase's checks** (each: timeout 2 minutes). Emit start AND end
   for every check individually — a silent check is invisible on the
   dashboard, which reads as "loop stuck". In order:

   a. **Type-checker / linter** for the stack (`npm run typecheck`, `mypy`,
      `go vet`, `dotnet build`, etc.):
      ```bash
      EMIT --phase <p.id> verification info "Running type/lint check"
      # <run with 2-min timeout>
      EMIT --phase <p.id> verification success "Type/lint check passed"     # or `error` with --data
      ```

   b. **Invariant catalog** if present:
      ```bash
      EMIT --phase <p.id> verification info "Running invariant catalog"
      node .zerovity/hooks/lib/invariants.cjs
      EMIT --phase <p.id> verification success "Invariants satisfied: <N>/<N>" --data '{"total":<N>,"failing":0}'
      ```

   c. **Security scan** on the touched files (`secret-scanner` or the
      framework's own scanner from the loaded `*-security` skill):
      ```bash
      EMIT --phase <p.id> verification info "Running security scan on <N> touched files"
      # <run scanner>
      EMIT --phase <p.id> verification success "Security scan clean"        # or `error` if findings
      ```

   On timeout for any check, emit an `error` event with
   `--data '{"reason":"timeout"}'` and enter self-correction — never wait
   past the cap.

3. **On failure, DO NOT stop.** Enter the self-correction loop below.

4. **On success, mark the phase verified.**
   ```bash
   EMIT --phase <p.id> --set-phase-status verified verification success "Phase <p.name> verified"
   ```
   Emitting `--set-phase-status verified` (or `blocked`) automatically
   RESETS the retry counter for the phase — subsequent re-entries start
   fresh.

---

## Phase 4 — Self-correction (inner loop, HARD-capped by the CLI)

If verification fails:

0. **Load the correction skills** (once per re-entry — don't reload every
   retry). Invoke `verification-loop` for its hypothesis-testing method
   and `understand-diff` / `understand-explain` if you need to re-read the
   surrounding code before diagnosing:
   ```bash
   EMIT --phase <p.id> verification info "Loaded skills for self-correction: verification-loop, understand-diff"
   ```

1. **Emit the failure with diagnostic detail.**
   ```bash
   EMIT --phase <p.id> verification error "Test <name> failed: <one-line summary>" --data '{"file":"<path>","assertion":"<what>"}'
   ```

2. **Diagnose.** Read the error, read the code, form a hypothesis. Follow
   `verification-loop`'s hypothesis-testing method — write the hypothesis
   down, predict what the fix will change, then apply it. Emit the
   hypothesis so the audit trail shows the reasoning, not just the outcome:
   ```bash
   EMIT --phase <p.id> verification info "Hypothesis: <one-line theory>" --data '{"skill":"verification-loop"}'
   ```

3. **BEFORE applying a fix, claim a retry slot** — the emitter enforces
   the budget so an errant loop can't retry forever:
   ```bash
   EMIT --phase <p.id> --try-retry
   ```
   The emitter prints `{"used":N,"cap":5,"exhausted":<bool>}`. If it
   prints `"exhausted":true` AND exits code 3, the phase has been
   AUTO-BLOCKED by the CLI. Do NOT attempt another retry — jump to
   step 5.

4. **Apply the smallest possible fix.** Emit before/after edits as
   above. Then re-run verification. Do NOT re-claim a retry slot
   between the fix and the re-verify — one retry claim covers one
   fix+verify cycle.

5. **If `--try-retry` returned `exhausted:true` (exit code 3) OR the
   budget prose limit is reached:** the phase is blocked. The CLI has
   already set the phase status; you MUST advance:
   ```bash
   EMIT escalation error \
     "Phase <p.name> exhausted <budget> iterations — last error: <error>"
   ```
   Move on to the NEXT phase (do not halt the whole loop). Blocked
   phases are surfaced in red on the dashboard.

**Why the hard cap:** Before this cap existed, the loop trusted the
model to count retries against a prose "default 5 per phase" rule. In
practice models sometimes miscount, self-justify, or convince themselves
"one more try". The CLI now refuses at retry 6 and forces advance —
this is the primary fix for the "loop got stuck" reports.

---

## Phase 5 — Self-improve (mandatory before stopping)

**You MUST complete this phase before exiting the loop.** Follow
[[SELF_IMPROVE]] in full.

0. **Enter self-improve and load its skills.**
   ```bash
   EMIT self_improve info "Phase 5 (Self-improve) — starting"
   ```
   `SELF_IMPROVE.md` drives this phase. If installed, also invoke
   `dependency-analysis`, `codebase-learning`, or `pod-maturity` — they
   surface patterns worth turning into `PROCESS.md` improvements. Emit:
   ```bash
   EMIT self_improve info "Loaded skills for self-improve: <names, or 'none additional'>"
   ```

Summary:

1. Reflect on this run — what went well, what surprised you, what
   corrections did you make?
2. Update this file (`PROCESS.md`) with concrete process improvements.
3. Update `SELF_IMPROVE.md` itself (recursive) with better reflection
   questions for next time.
4. Emit at every sub-step:
   ```bash
   EMIT self_improve info "Reflection: <one-line insight>"
   EMIT self_improve success "Updated PROCESS.md — added: <change>"
   EMIT self_improve success "Updated SELF_IMPROVE.md — added: <change>"
   ```

---

## Phase 6 — Complete

Only after **every** phase is either `verified` or `blocked`, and
self-improve has run:

```bash
EMIT complete success "Loop complete — <verified>/<total> phases verified, <blocked> blocked"
```

If any phases are blocked, print the block list to stdout so the human
running the loop can pick them up manually. The dashboard already shows
them in red.

---

## Non-negotiables

- **Never stop before Phase 5 (self-improve).** Missing skills, missing
  tests, or missing docs are not reasons to stop — they are reasons to
  emit a warning and continue.
- **Every action emits.** File edits, commands, decisions, retries.
- **Skills win over instinct.** If a loaded skill's rule contradicts
  what you'd do by default, follow the skill.
- **Verification means all three: tests, checks, invariants.** Passing
  tests alone is not verification.
- **Assumptions are events, not stops.** Write them down.
- **The dashboard is the audit trail.** If it's not on the dashboard,
  from a compliance standpoint it did not happen.
