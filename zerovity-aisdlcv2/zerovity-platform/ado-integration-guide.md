# Azure DevOps Integration — Developer Guide

How to set up a new project on Zerovity AI SDLC with Azure DevOps (ADO) as
the ticket source, and how to run the resulting workflow two different
ways: the traditional phase-gated sequence, or the autonomous loop.

> Using Jira instead? See [`jira-integration-guide.md`](./jira-integration-guide.md)
> — same structure, same commands (`/zerovity:new-project`, `/zerovity:sprint`,
> `/zerovity:story`, the traditional phase sequence, and the loop), but
> Jira-specific setup and API details. Both integrations are REST-API based
> (no MCP server required for either) and both are selected automatically
> via `PM_TOOL` in `.planning/config.json` — whichever setup wizard you ran
> last (`ado-setup.js` or `jira-setup.js`) is the one that's active; nothing
> to switch by hand.

---

## 1. One-time setup

Run these once per project, in order.

| Step | Command | Why |
|---|---|---|
| 1 | Install Zerovity into the project (`node <path>/zerovity-platform/bin/install.js`, or `npx zerovity` if published/linked) | Lays down `.zerovity/` (engine, dashboard, ADO client) and `scripts/` — everything below depends on this. |
| 2 | `node scripts/ado-setup.js` | Interactive wizard: asks for your ADO org URL, project, and a PAT; tests the connection live; auto-detects the process template (Agile/Scrum/CMMI) and team. |
| 3 | `node .zerovity/integrations/ado/cli.js whoami` (or `/zerovity:ado-setup`) | Confirms the connection actually works end-to-end, not just that config files exist. |

### What `ado-setup.js` actually does

- Prompts for **org URL**, **project name**, and **PAT** (masked input). If `ZEROVITY_ADO_ORG_URL`/`ZEROVITY_ADO_PROJECT`/`ZEROVITY_ADO_PAT` are already set as real environment variables, it skips prompting entirely (CI-friendly). Use `--reconfigure` to force prompts anyway.
- Calls the ADO API live to test the connection and to detect the project's **process template** and **team**.
- Writes two files, split by sensitivity:

  | File | Contains | Committed to git? |
  |---|---|---|
  | `.env.zerovity` (project root) | `PM_TOOL=ado`, `ZEROVITY_ADO_ORG_URL`, `ZEROVITY_ADO_PROJECT`, `ZEROVITY_ADO_PAT` — **includes the secret** | No — the wizard appends it to `.gitignore` automatically. |
  | `.planning/config.json` | `features.pm_tool: "ado"`, `features.pm_tool_ado: { orgUrl, project, processTemplate, team }` — **no secret** | Yes — this is the same config file every other Zerovity workflow already reads via `config-get`. |

- Real environment variables (e.g. injected by CI) always take precedence over `.env.zerovity` — the file is a local convenience, not the only path.

### Why this order is safe

`/zerovity:new-project` (next step) also writes to `.planning/config.json`, but its config-write step is **idempotent** — it checks whether the file already exists and does nothing if so. Running `ado-setup.js` before `new-project` never gets clobbered.

---

## 2. Start the project

```
/zerovity:new-project
```

Creates the `.planning/` scaffold everything else depends on: `PROJECT.md` (vision/principles), `ROADMAP.md` (phase structure — **required** by `discuss-phase`/`plan-phase`, which validate their phase argument against it), `REQUIREMENTS.md`, `STATE.md`, and `.zerovity/events.jsonl` (live console feed).

Since your real requirements live in ADO, keep the interactive Q&A brief — you're establishing the roadmap skeleton, not re-deciding scope.

**Recommended mapping:** one roadmap phase per ADO story. Seed phase 1 here; add phase 2, 3, ... via `/zerovity:add-phase` as you pull each subsequent story, rather than pre-planning the whole roadmap from the sprint upfront.

---

## 3. Pull work from the board

```
/zerovity:sprint                    # list the current sprint (Epic → Feature → Story)
/zerovity:story <ID>                # pull one story into REQUIREMENTS.md + STATE.md
```

`/zerovity:story` writes/appends `.planning/REQUIREMENTS.md` with the ticket's description and acceptance criteria, and records `PM ticket: ado:<ID>` in `STATE.md`. It never builds anything itself — it only stages context, then tells you what to run next.

From here, you choose one of the two workflows below.

---

## 4. Workflow A — Traditional (phase-gated, human-reviewed)

```
/zerovity:discuss-phase 1
/zerovity:plan-phase 1
/zerovity:execute-phase 1
/zerovity:verify-work 1
/zerovity:ship 1
```

| Step | One-liner | Why |
|---|---|---|
| `discuss-phase` | Claude asks targeted questions to lock implementation decisions before code exists | Avoids discovering ambiguity mid-build |
| `plan-phase` | Turns decisions into a concrete, reviewable plan | Lets you catch a bad approach before it's written, not after |
| `execute-phase` | Writes the actual code against the plan | The only step that produces working code |
| `verify-work` | Walks the built feature against acceptance criteria conversationally | Catches gaps while still cheap to fix |
| `ship` | Pushes, opens the PR, comments + transitions the ADO story to Resolved | Closes the loop back to the board automatically |

You review and can course-correct between every step.

### Artifacts this workflow produces (per phase, e.g. phase 1)

Everything lives under `.planning/phases/01-{slug}/`, permanent and git-tracked:

```
.planning/phases/01-{slug}/01-CONTEXT.md          ← discuss-phase   (decisions to build from)
.planning/phases/01-{slug}/01-DISCUSSION-LOG.md   ← discuss-phase   (audit-only, not consumed downstream)

.planning/phases/01-{slug}/01-01-PLAN.md          ← plan-phase      (one file per plan/wave — 01-02-PLAN.md, etc. if more than one)
.planning/phases/01-{slug}/01-RESEARCH.md         ← plan-phase      (optional)
.planning/phases/01-{slug}/01-VALIDATION.md       ← plan-phase      (optional, Nyquist check)

.planning/phases/01-{slug}/01-01-SUMMARY.md       ← execute-phase   (one per plan — what actually got built)
.planning/phases/01-{slug}/01-VERIFICATION.md     ← execute-phase   (automated goal-backward verification)
.planning/phases/01-{slug}/01-HUMAN-UAT.md        ← execute-phase   (optional, when the verifier flags items needing a human)

.planning/phases/01-{slug}/01-UAT.md              ← verify-work     (conversational manual UAT — distinct from VERIFICATION.md above)

(ship writes no new file — only updates STATE.md and passes an in-memory
 PR body to `gh pr create`; the ADO comment/transition are external writes)
```

Plus `PROJECT.md`, `ROADMAP.md`, `REQUIREMENTS.md`, `STATE.md` get updated (not recreated) at nearly every step.

**Mental model:** a growing, permanent, human-readable paper trail — one document per decision, per plan, per execution summary, per verification. Nothing is overwritten; everything is a new file you can review in git history.

---

## 5. Workflow B — Loop (autonomous)

```
/zerovity:ado-story-loop --work-item <ID> --dry-run-ado   # first run: build+verify+commit, no ADO/git-remote writes
/zerovity:ado-story-loop --work-item <ID> --push          # for real: also pushes, opens a PR, comments + transitions the ticket
```

Or, having already pulled the story with `/zerovity:story <ID>`, chain straight into the loop:
```
/zerovity:story <ID> --autonomous
```

One command runs the entire plan → build → verify cycle **unattended**:
materializes the ticket, runs all six engine phases (Bootstrap → Intent →
Implementation → Verification → Self-correction → Self-improve →
Complete), commits, then — if `--push` was given — pushes the branch and
**opens a Pull Request** (Azure Repos or GitHub, auto-detected) before
commenting on and transitioning the work item to reflect "in review." No
human checkpoint runs during the build itself, but the code change still
goes through a PR like any other change — the loop never pushes directly
to a shared branch or merges anything itself.

**Does not require `/zerovity:new-project` to have run** — its state is entirely separate from `.planning/` (see below), though running `new-project` first is still recommended for a consistent project history.

### Artifacts this workflow produces

```
.zerovity/loop/story/REQUIREMENTS.md   ← the ticket, materialized (separate from project-root/.planning REQUIREMENTS.md)
.zerovity/loop/story/ADO-<ID>.json     ← raw ADO payload, stashed for the close-out step
.zerovity/loop/story/evidence/         ← screenshots, test logs, coverage reports (best-effort)
.zerovity/loop/snapshot.json           ← EVERYTHING else: all six phases' state, live-updated, feeds the dashboard

.zerovity/loop/PROCESS.md              ← rewritten IN PLACE during Phase 5 (Self-improve)
.zerovity/loop/SELF_IMPROVE.md         ← rewritten IN PLACE during Phase 5 (Self-improve)

(a git commit happens; with --push, the branch is pushed and a PR is
 opened via the ADO Git REST API (Azure Repos) or `gh` (GitHub) — never a
 direct push to a shared branch; no PLAN/CONTEXT/SUMMARY/VERIFICATION
 markdown is ever written; the ADO comment + state transition are
 external-system writes, not local files)
```

**Mental model:** no per-run planning documents at all. The only persistent record is a single JSON snapshot (continuously overwritten, not a history) plus the engine's own instruction files mutating themselves as they learn. This is a fundamentally different audit model — self-modifying instructions + an append-only event stream, instead of immutable, phase-scoped documents.

---

## 6. Side-by-side: what actually gets written

| | Traditional (A) | Loop (B) |
|---|---|---|
| Requirements source | `.planning/REQUIREMENTS.md` (via `/zerovity:story`) | `.zerovity/loop/story/REQUIREMENTS.md` (separate copy) |
| Decisions captured | `{phase}-CONTEXT.md` (persisted, human-reviewed) | none — inferred internally during Phase 1 (Intent), never written to disk |
| Plan | `{phase}-{N}-PLAN.md` (persisted, one per plan/wave) | none — phase manifest pushed to the dashboard as JSON only |
| Execution record | `{phase}-{N}-SUMMARY.md` per plan | none — code diffs are the only record, plus commit message |
| Verification | `{phase}-VERIFICATION.md` (automated) + `{phase}-UAT.md` (manual) | test/check results emitted to `snapshot.json` only |
| Ship | PR opened via `gh pr create`; STATE.md updated; ADO commented + transitioned | PR opened too (Azure Repos API or `gh`, with `--push`); STATE.md not touched; ADO commented + transitioned |
| Review checkpoints | 5 (one per command) | 0 during the build — but the PR itself is still a human review gate before merge |
| Self-learning | none built in | Phase 5 rewrites `PROCESS.md`/`SELF_IMPROVE.md` in place every run |
| History model | Append-only markdown files, git-diffable per phase | Overwritten JSON snapshot; audit trail is the git log + `.zerovity/events.jsonl` |

**When to use which:** Traditional (A) when you want a reviewable paper trail and checkpoints between decisions — the default for anything non-trivial. Loop (B) when the story is well-scoped and you're comfortable letting it run to a PR-free commit unattended, checking the result afterward.

---

## 7. Quick command reference

```
# One-time
node scripts/ado-setup.js
node .zerovity/integrations/ado/cli.js whoami

# Per project
/zerovity:new-project

# Per story — pick a board view, pull a ticket
/zerovity:sprint
/zerovity:story <ID>

# Workflow A — traditional
/zerovity:discuss-phase <N>
/zerovity:plan-phase <N>
/zerovity:execute-phase <N>
/zerovity:verify-work <N>
/zerovity:ship <N>

# Workflow B — loop
/zerovity:ado-story-loop --work-item <ID> --dry-run-ado   # dry run first
/zerovity:ado-story-loop --work-item <ID> --push          # for real — pushes + opens a PR
```

## 8. Troubleshooting

- **`/zerovity:story` or `/zerovity:discuss-phase` errors about a missing phase/ROADMAP** — you skipped `/zerovity:new-project`. Run it, then retry (not needed before the loop workflow).
- **Connection errors** — re-run `node .zerovity/integrations/ado/setup.js` (or `/zerovity:ado-setup`) for a precise error: bad org URL, wrong project casing, or an expired/under-scoped PAT (needs **Work Items: Read & Write**).
- **`transition` fails with an invalid state** — process templates differ (Agile/Scrum/CMMI). Run `node .zerovity/integrations/ado/cli.js states --type "<Type>"` to see the real state names for your board before passing `--transition-to`.
- **Loop finished but changes stayed local, never reached the remote** — you need `--push` on the command; without it, the loop only commits locally by design.
- **`--push` pushed the branch but no PR was opened** — `--push` always means "push and open a PR for review," never a bare/direct push (pushing straight to a shared branch with no review gate is unsafe once more than one developer is on the repo). The command detects whether the remote is Azure Repos or GitHub and opens the PR accordingly (Azure Repos via the ADO Git REST API, no extra tooling; GitHub via the `gh` CLI). If neither applies — an unrecognized remote host, or `gh` isn't installed for a GitHub repo — the branch is still pushed but the command reports plainly that no PR could be opened and gives you the exact manual command, rather than claiming success.
- **The work item was moved to `Resolved`, not `Done`, after the loop ran** — this is intentional. The loop stops at "PR opened, awaiting review," not "merged" — it has no way to know when a human actually approves and merges the PR, so it never uses `Done`/`Closed` as the default target.

## 9. See also

[`jira-integration-guide.md`](./jira-integration-guide.md) — the Jira Cloud
equivalent of this guide. `/zerovity:story`, `/zerovity:sprint`, and
`/zerovity:ship` work identically regardless of which PM tool is
configured; only the setup step and the underlying API differ.
