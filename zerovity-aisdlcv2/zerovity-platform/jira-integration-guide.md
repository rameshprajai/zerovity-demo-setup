# Jira Cloud Integration — Developer Guide

How to set up a new project on Zerovity AI SDLC with Jira Cloud as the
ticket source, and how to run the resulting workflow two different ways:
the traditional phase-gated sequence, or the autonomous loop.

> Using Azure DevOps instead? See [`ado-integration-guide.md`](./ado-integration-guide.md)
> — same structure, same commands, ADO-specific setup and API details.
> Both integrations are REST-API based (no MCP server required for
> either) and both are selected automatically via `PM_TOOL` in
> `.planning/config.json` — whichever setup wizard you ran last
> (`ado-setup.js` or `jira-setup.js`) is the one that's active; nothing to
> switch by hand.

**Scope note:** this integration targets **Jira Cloud** specifically (REST
API v3, `/rest/api/3/...`, plus the separate Agile API `/rest/agile/1.0/...`
for sprints). Jira Server / Data Center uses different auth and mostly
`/rest/api/2/` — not supported by this client.

---

## 1. One-time setup

Run these once per project, in order.

| Step | Command | Why |
|---|---|---|
| 1 | Install Zerovity into the project (`node <path>/zerovity-platform/bin/install.js`, or `npx zerovity` if published/linked) | Lays down `.zerovity/` (engine, dashboard, Jira client) and `scripts/` — everything below depends on this. |
| 2 | `node scripts/jira-setup.js` | Interactive wizard: asks for your Jira site URL, account email, project key, and an API token; tests the connection live; auto-detects the project's default Agile board. |
| 3 | `node .zerovity/integrations/jira/cli.js whoami` (or `/zerovity:jira-setup`) | Confirms the connection actually works end-to-end, not just that config files exist. |

### What you need ready before running the wizard

- **Site URL** — `https://your-company.atlassian.net` (this is Jira Cloud's
  equivalent of an "organization" — there's no separate org concept to
  configure here).
- **Project key** — the short code Jira assigned the project (e.g. `PROJ`),
  **not the project's display name**. Find it in Project Settings →
  Details, or from the prefix of any existing issue key (`PROJ-123` →
  key is `PROJ`). Typing the name with spaces stripped is the single most
  common mistake here (see Troubleshooting).
- **Account email** — the Atlassian account tied to the token you'll create.
- **API token** — create one at
  `https://id.atlassian.com/manage-profile/security/api-tokens`. Copy it
  directly from that page — copying from an email or certain viewers can
  corrupt it (see Troubleshooting).
- **Permissions** — Browse Projects at minimum; Edit Issues if you want
  `/zerovity:ship` to comment/transition automatically.
- **A Scrum or Kanban board** for the project — required for
  `/zerovity:sprint` (the Agile API is board-based). Not required for
  `/zerovity:story <KEY>` against a specific issue you already know.

### What `jira-setup.js` actually does

- Prompts for **site URL**, **account email**, **project key**, and
  **API token** (masked input). If `ZEROVITY_JIRA_SITE_URL` /
  `ZEROVITY_JIRA_EMAIL` / `ZEROVITY_JIRA_API_TOKEN` / `ZEROVITY_JIRA_PROJECT`
  are already set as real environment variables, it skips prompting
  entirely (CI-friendly). Use `--reconfigure` to force prompts anyway.
- Calls the Jira API live to test the connection and to detect the
  project's default Agile board.
- Writes two files, split by sensitivity:

  | File | Contains | Committed to git? |
  |---|---|---|
  | `.env.zerovity` (project root) | `PM_TOOL=jira`, `ZEROVITY_JIRA_SITE_URL`, `ZEROVITY_JIRA_EMAIL`, `ZEROVITY_JIRA_API_TOKEN`, `ZEROVITY_JIRA_PROJECT` — **includes the secret** | No — the wizard appends it to `.gitignore` automatically. |
  | `.planning/config.json` | `features.pm_tool: "jira"`, `features.pm_tool_jira: { siteUrl, project, projectName, board }` — **no secret** | Yes — the same config file every other Zerovity workflow already reads via `config-get`. |

- Real environment variables always take precedence over `.env.zerovity`.
- If you've previously configured ADO on this same project, its
  credentials in `.env.zerovity` are preserved (not overwritten) — only
  `features.pm_tool` flips to `"jira"`, which is what actually decides
  which integration is active.

### Why running this before `/zerovity:new-project` is safe

`/zerovity:new-project` also writes to `.planning/config.json`, but its
config-write step is **idempotent** — it checks whether the file already
exists and does nothing if so. Running `jira-setup.js` first never gets
clobbered.

---

## 2. Start the project

```
/zerovity:new-project
```

Identical to the ADO guide — creates `.planning/PROJECT.md`, `ROADMAP.md`
(required by `discuss-phase`/`plan-phase`), `REQUIREMENTS.md`, `STATE.md`,
and `.zerovity/events.jsonl`. Keep the Q&A brief since real requirements
come from Jira.

**Recommended mapping:** one roadmap phase per Jira story. Seed phase 1
here; add phase 2, 3, ... via `/zerovity:add-phase` as you pull each
subsequent issue.

---

## 3. Pull work from the board

```
/zerovity:sprint                    # list the current sprint (Epic → Story/Task)
/zerovity:story <KEY>               # pull one issue into REQUIREMENTS.md + STATE.md
```

`[PROJECT]` is optional on both — it defaults to `ZEROVITY_JIRA_PROJECT`
from setup, and a positional override only changes the *board lookup*
scope for that one call (pass `--board`/`--iteration`-equivalent flags
where relevant; see `/zerovity:sprint`'s own argument list).

Jira-specific details worth knowing:
- Issue keys are like `PROJ-123`, not numeric IDs.
- Descriptions come back from Jira as Atlassian Document Format (ADF)
  JSON, not HTML — the command renders it to plain markdown when writing
  `REQUIREMENTS.md`.
- Hierarchy is effectively two levels (Epic → Story/Task/Bug) — Jira
  doesn't have ADO's generic multi-level Epic→Feature→Story tree.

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

This sequence and every artifact it produces (`{phase}-CONTEXT.md`,
`{phase}-{N}-PLAN.md`, `{phase}-{N}-SUMMARY.md`, `{phase}-VERIFICATION.md`,
`{phase}-UAT.md`, all under `.planning/phases/{phase}-{slug}/`) are
**identical regardless of which PM tool is configured** — see the ADO
guide's artifact table for the full breakdown, it applies unchanged here.

The only Jira-specific difference is in `/zerovity:ship`'s close-out step:
it comments `"PR opened: <url>"` on the issue, then transitions it. Jira
transitions are **issue-instance-specific** (they depend on the issue's
current workflow state, unlike ADO's type-level state list), so the step
checks `node .zerovity/integrations/jira/cli.js transitions <KEY>` before
picking a target — default `In Review`, falling back to `Review` then
`In Progress` if that name isn't available on this issue's workflow.

---

## 5. Workflow B — Loop (autonomous)

```
/zerovity:jira-story-loop --issue <KEY> --dry-run-jira   # first run: build+verify+commit, no Jira/git-remote writes
/zerovity:jira-story-loop --issue <KEY> --push           # for real: also pushes, opens a PR, comments + transitions the issue
```

Or, having already pulled the issue with `/zerovity:story <KEY>`, chain
straight into the loop:
```
/zerovity:story <KEY> --autonomous
```

Runs the entire plan → build → verify cycle unattended, same six engine
phases as `/zerovity:ado-story-loop`. With `--push`, it then pushes the
branch and **opens a Pull Request via `gh`** before commenting on and
transitioning the issue to reflect "in review" — it never pushes directly
to a shared branch or merges anything itself. **Does not require
`/zerovity:new-project` to have run** — its state lives under
`.zerovity/loop/`, separate from `.planning/`.

### Artifacts (Jira-specific paths)

```
.zerovity/loop/story/REQUIREMENTS.md   ← the issue, materialized
.zerovity/loop/story/<KEY>.json        ← raw Jira payload, stashed for the close-out step
.zerovity/loop/story/evidence/         ← screenshots, test logs, coverage reports (best-effort)
.zerovity/loop/snapshot.json           ← all six phases' live state

.zerovity/loop/PROCESS.md              ← rewritten IN PLACE during Phase 5 (Self-improve)
.zerovity/loop/SELF_IMPROVE.md         ← rewritten IN PLACE during Phase 5 (Self-improve)

(with --push: the branch is pushed and a PR opened via `gh` — same as
 /zerovity:ship, just triggered from this command instead)
```

Same mental model as the ADO loop: no PLAN/CONTEXT/SUMMARY/VERIFICATION
markdown, a single continuously-overwritten JSON snapshot, and the engine's
own instruction files mutating themselves as they learn — but the PR
itself is still a real, human-reviewed gate before merge, same as the
traditional workflow. See the ADO guide's side-by-side table (§6) for the
full traditional-vs-loop contrast — it's provider-agnostic and applies
here unchanged.

**Relationship to `/zerovity:story-loop`:** that older command drives Jira
via a user-configured MCP server instead of this REST client. It still
works standalone if you have an MCP server set up, but `/zerovity:story`,
`/zerovity:sprint`, and `/zerovity:ship` no longer route to it by default —
`/zerovity:jira-story-loop` (this REST-based command) is the current path.

---

## 6. Quick command reference

```
# One-time
node scripts/jira-setup.js
node .zerovity/integrations/jira/cli.js whoami

# Per project
/zerovity:new-project

# Per issue — pick a board view, pull one
/zerovity:sprint
/zerovity:story <KEY>

# Workflow A — traditional
/zerovity:discuss-phase <N>
/zerovity:plan-phase <N>
/zerovity:execute-phase <N>
/zerovity:verify-work <N>
/zerovity:ship <N>

# Workflow B — loop
/zerovity:jira-story-loop --issue <KEY> --dry-run-jira   # dry run first
/zerovity:jira-story-loop --issue <KEY> --push           # for real — pushes + opens a PR

# Diagnostics
node .zerovity/integrations/jira/cli.js projects         # list every project you can see
node .zerovity/integrations/jira/cli.js transitions <KEY> # list valid transitions for one issue
```

## 7. Troubleshooting

- **`HTTP 404: ... no project found with key "X"`** — authentication
  actually succeeded (a bad token/email gives `401`, not `404`); Jira just
  doesn't recognize the project key. The single most common cause: the key
  typed is actually the project's **display name** with spaces stripped,
  not its real key (e.g. "AI POC Jira" → typed as `AIPOCJIRA`, but the real
  key might be `AIP`). Run `node .zerovity/integrations/jira/cli.js projects`
  to list every key your account can actually see, then
  `node scripts/jira-setup.js --reconfigure` with the correct one. A 404
  can also mean a permissions gap — Jira returns 404 (not 403) for projects
  you can't see, to avoid leaking their existence.
- **Connection fails outright / token seems ignored** — check the token
  for corruption from copy-paste. Atlassian's newer API tokens follow the
  pattern `<long-body>=<hex-suffix>` (a single `=`). If you copied the
  token from an email or certain viewers, a literal `=` sometimes gets
  encoded as `=3D` (quoted-printable artifact) — the token then has
  `...=3D<suffix>` instead of `...=<suffix>` and silently fails. Always
  copy tokens directly from `id.atlassian.com/manage-profile/security/api-tokens`.
  **If a token was ever pasted somewhere insecure (chat, email, ticket),
  revoke it and generate a new one — don't just fix the encoding and keep
  using it.**
- **`/zerovity:sprint` errors with "No Agile board found"** — the project
  has no Scrum/Kanban board configured, or your account can't see one.
  Create/attach a board in Jira, or use `/zerovity:story <KEY>` directly
  against a known issue key instead (doesn't require a board).
- **`transition` fails with "no transition named X available"** — Jira
  transitions depend on the issue's *current* workflow status, not a fixed
  list per issue type. Run
  `node .zerovity/integrations/jira/cli.js transitions <KEY>` to see what's
  actually available from where the issue is right now.
- **`/zerovity:story` or `/zerovity:discuss-phase` errors about a missing
  phase/ROADMAP** — you skipped `/zerovity:new-project`. Run it, then retry
  (not needed before the loop workflow).
- **Loop finished but changes stayed local, never reached the remote** — you need `--push` on the command; without it, the loop only commits locally by design.
- **`--push` pushed the branch but no PR was opened** — `--push` always means "push and open a PR for review," never a bare/direct push (pushing straight to a shared branch with no review gate is unsafe once more than one developer is on the repo). This command opens the PR via the `gh` CLI (GitHub-hosted repos, same assumption `/zerovity:ship` makes). If `gh` isn't installed, the branch is still pushed but the command reports plainly that no PR could be opened and gives you the exact manual command, rather than claiming success.
- **The issue was moved to `In Review`, not `Done`, after the loop ran** — this is intentional. The loop stops at "PR opened, awaiting review," not "merged" — it has no way to know when a human actually approves and merges the PR, so it never uses `Done`/`Closed`/`Resolved` as the default target.
