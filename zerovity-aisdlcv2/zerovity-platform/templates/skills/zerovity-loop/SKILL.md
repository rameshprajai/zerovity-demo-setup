---
name: zerovity-loop
description: Continuous autonomous build loop — Intent → Implementation → Verification → Self-Improve. Runs end-to-end without stopping, emits granular events to a live browser dashboard for audit, and updates its own PROCESS.md between runs. Use when the user runs `/zerovity:loop` or asks for autonomous build execution with visible tracking.
origin: Zerovity
---

# Zerovity Loop

Autonomous build orchestration for `/zerovity:loop`. Everything the loop
needs at runtime lives under `.zerovity/loop/` (laid down by the platform
installer), not inside this skill directory — so all IDEs get the same
machinery uniformly.

## Runtime files (in `.zerovity/loop/`)

| Path | What it is |
|------|-----------|
| `PROCESS.md` | The six-phase build process (Bootstrap → Intent → Implementation → Verification → Self-correction → Self-improve → Complete). **Editable per project** — the loop rewrites it during self-improve. |
| `SELF_IMPROVE.md` | Reflection + recursive-improvement instructions. Also editable. |
| `snapshot.json` | Live state — the dashboard polls this. |
| `dashboard/zerovity-loop.html` | Browser UI. |
| `dashboard/launch.js` | Zero-dep local server (`http://127.0.0.1:47331` by default). |
| `lib/snapshot.cjs` | Atomic writer library. |
| `lib/emit.cjs` | CLI event emitter agents shell out to. |

## When to activate this skill

- User invokes `/zerovity:loop` (this is the primary trigger).
- User asks for "autonomous build", "build end to end", "run without
  stopping until verified", or "loop until it's working".
- User references the dashboard ("show me a browser view", "track this
  in a UI").

## What the loop does, in one line

Reads `REQUIREMENTS.md`, freezes a spec, builds it phase by phase,
verifies each phase before the next, self-corrects failures inline, and
before it stops it updates its own PROCESS.md with lessons learned —
all while streaming granular events to a browser dashboard so a human
can watch every step land in real time.

## How this skill composes with others

The loop is a driver — it does not replace `coding-standards`,
`security-review`, `verification-loop`, `frontend-patterns`,
`backend-patterns`, etc. It calls into them at the right moments:

- **Intent**: `client-onboarding` (if installed) informs the spec shape.
- **Implementation**: stack-specific pattern skills
  (`frontend-patterns`, `backend-patterns`, `django-patterns`, etc.)
  guide the actual code.
- **Verification**: `verification-loop`, `security-review`, and
  language-specific testing skills (`django-tdd`, `python-testing`,
  `golang-testing`, …) drive the checks.
- **Self-improve**: `strategic-compact` and `search-first` shape how
  the reflection reads the audit trail.

Read `.zerovity/loop/PROCESS.md` for the full protocol; this file is
just the pointer.

## Emit contract (for agents)

Every step in PROCESS.md emits one event. The convention is:

```bash
node .zerovity/loop/lib/emit.cjs <stage> <level> "<message>" [flags]
```

- `stage` — `intent` | `implementation` | `verification` |
  `self_improve` | `complete` | `escalation`
- `level` — `info` | `success` | `warning` | `error`
- Flags — see `.zerovity/loop/lib/emit.cjs --help` for the full list
  (`--phase`, `--data`, `--tokens`, `--set-phase-status`,
  `--set-phases`, `--freeze-spec`, `--services`, `--init`, …).

Skipping emits is a process failure — the audit trail is the deliverable.

## When NOT to use

- Small, well-scoped edits (use `/zerovity:quick` instead — no need for
  the full six-phase loop).
- Regulated compliance profiles (`pharma-regulated`, `finserv-sox`,
  `insurance-hipaa`) do not pre-install this skill because unattended
  loops are usually the wrong default in those environments. The
  command still exists but will detect the missing skill and print the
  opt-in instructions.
