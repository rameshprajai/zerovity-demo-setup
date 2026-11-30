---
name: zerovity:loop
description: "Autonomous build loop: freezes a spec from REQUIREMENTS.md, builds phase by phase, verifies each phase, self-corrects and self-improves; streams events to a live dashboard."
argument-hint: "[--requirements <path>] [--max-improve-iterations N] [--no-dashboard] [--title <name>]"
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Glob
  - Grep
  - Task
---

<objective>
Run a **continuous autonomous build loop** end-to-end without stopping,
with complete verification before you stop. Every action is streamed to
`.zerovity/loop/snapshot.json` and mirrored to a live browser dashboard so
a human can watch progress at fine granularity.

**When to use:** the user wants an autonomous build with visible
tracking — typical prompts: "build this end to end", "run until it's
working", "loop until verified", "self-improve as you go", or an
explicit `/zerovity:loop`.

**When NOT to use:** small ad-hoc edits (use `/zerovity:quick`), or
regulated profiles where unattended loops are undesirable.
</objective>

<preflight>
Run these checks in order. Do NOT skip.

### 1. Detect the loop skill.

The engagement-specific machinery lives under `.zerovity/loop/`. If the
directory is missing, the platform installer never laid it down.

```bash
if [ ! -d .zerovity/loop ]; then
  echo "[/zerovity:loop] .zerovity/loop/ is missing — the zerovity-loop skill is not installed."
  echo "[/zerovity:loop] This command is installed by default only for the default,"
  echo "[/zerovity:loop] enterprise-standard, and greenfield-startup profiles."
  echo "[/zerovity:loop] To opt in on a different profile, add \"zerovity-loop\" to your"
  echo "[/zerovity:loop] profile JSON's skills array, then re-run: npx zerovity-platform --update"
  exit 0
fi
```

### 2. Locate the requirements file.

Default: `REQUIREMENTS.md` at the project root. Override via
`--requirements <path>`.

If no requirements file exists AND the user did not provide a
free-text description in `$ARGUMENTS`, ask the user for one before
proceeding. Do NOT invent requirements.

### 3. Read the process.

Load these three files completely BEFORE anything else:
- `.zerovity/loop/PROCESS.md` — the six-phase protocol.
- `.zerovity/loop/SELF_IMPROVE.md` — the reflection protocol (needed at end).
- `.zerovity/stack.json` — to know the tech stack and version constraints.

Any newer version of PROCESS.md written by a prior run's self-improve
step is what you follow — not this command file. This command
bootstraps; PROCESS.md drives.
</preflight>

<arguments>
Parse `$ARGUMENTS` for:
- `--requirements <path>` — override the default `REQUIREMENTS.md` location.
- `--max-improve-iterations N` — per-phase self-correction budget (default: 5).
- `--no-dashboard` — skip the browser dashboard (still writes snapshot.json).
- `--title "<name>"` — engagement title shown on the dashboard.
- Any remaining text — treat as inline requirements if no file is present.
</arguments>

<process>

## 0 — Bootstrap

Start the dashboard (unless `--no-dashboard`), initialise the
snapshot, and announce the run.

**Run all shell blocks in this file via the Bash tool** — PowerShell will
parse-error on the POSIX substitutions below. Bash is available on every
Zerovity platform.

```bash
# Start dashboard in the background — safe to do even if a prior instance is running.
# launch.js writes .zerovity/loop/dashboard.pid; a subsequent invocation reuses
# and prints the URL (also saved to .zerovity/loop/dashboard.url). No trailing "&" needed.
# --ensure is idempotent: it reuses a healthy dashboard, otherwise starts one, waits until it answers,
node .zerovity/loop/dashboard/launch.js --ensure --open

# Resolve engagement title cross-shell-safely. On Bash, ${TITLE:-…} substitutes;
# if you fell back to PowerShell, replace with a literal string.
TITLE_DEFAULT="${TITLE:-$(basename "$PWD")}"

# Initialize snapshot state for this engagement.
node .zerovity/loop/lib/emit.cjs --init "$TITLE_DEFAULT"
node .zerovity/loop/lib/emit.cjs intent info "Loop started"
```

Emit the tech-stack summary so it appears on the dashboard from the
first frame:

```bash
STACK=$(cat .zerovity/stack.json 2>/dev/null || echo "{}")
node .zerovity/loop/lib/emit.cjs intent info "Stack loaded" --data "$STACK"
```

## 1 — Follow PROCESS.md

From this point on, the driving document is `.zerovity/loop/PROCESS.md`.
Follow it in full — every phase, every emit line. Do not use this
command file as your guide beyond this step.

Specifically, execute:
- **Phase 0** of PROCESS.md (already partially done above — do not
  redo the dashboard launch, but complete the "Load context" step).
- **Phase 1 (Intent)** — derive spec, push plan + services, freeze spec.
- **Phase 2 (Implementation)** — walk every planned phase.
- **Phase 3 (Verification)** — tests + checks + invariants per phase.
- **Phase 4 (Self-correction)** — retry with fixes on failure, up to
  `--max-improve-iterations` per phase (default 5). Blocked phases
  escalate but do NOT halt the loop.
- **Phase 5 (Self-improve)** — mandatory. Follow SELF_IMPROVE.md in
  full. Update PROCESS.md and SELF_IMPROVE.md before exiting.
- **Phase 6 (Complete)** — emit the completion event.

## 2 — On completion

Print a final summary of what happened:

```
[/zerovity:loop] Complete
  Verified phases:   <n>/<total>
  Blocked phases:    <n>
  Iterations used:   <k>
  Dashboard URL:     http://127.0.0.1:<port>/   (still running until you close it)
  Snapshot:          .zerovity/loop/snapshot.json
  Audit updates:     .zerovity/loop/PROCESS.md, .zerovity/loop/SELF_IMPROVE.md
```

If any phases are blocked, list them with their last error so the human
running the loop can pick them up in a follow-up session.

</process>

<safety>
- **Never disable the dashboard silently.** If `launch.js` can't bind a
  port, it prints a `file://` fallback URL — surface it to the user.
- **Never skip Phase 5 (self-improve).** If you are tempted to exit
  early because "nothing needs improvement", follow SELF_IMPROVE.md's
  explicit "no-change" emit path instead.
- **Escalations do not halt the loop.** A blocked phase is captured on
  the dashboard and the loop continues to the next phase. Only a
  destructive-op stop, credentials request, or user Ctrl-C halts.
- **Follow the loaded skills.** For each phase, check installed skills
  and apply the ones matching the task shape. Emit which skills you
  consulted.
- **Every action emits.** If it's not on the dashboard, it did not
  happen.
</safety>
