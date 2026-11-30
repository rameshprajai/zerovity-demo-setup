---
name: zerovity:story-loop
description: "Autonomous build loop for a JIRA user story via the JIRA MCP server: runs /zerovity:loop, commits, opens a PR and posts evidence back to the ticket."
argument-hint: "[--issue <KEY>] [--project <PROJECT>] [--status \"To Do,In Progress\"] [--transition <In Review>] [--push] [--base <branch>] [--dry-run-jira] [--max-improve-iterations N] [--no-dashboard]"
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Glob
  - Grep
  - Task
  - WebFetch
  - ToolSearch
---

<objective>
Pick up one JIRA user story assigned to the currently logged-in user,
run the full Zerovity autonomous build loop against it (same machinery as
`/zerovity:loop`), commit the result, and close the loop on the JIRA side
— posting a comment with evidence, uploading screenshots of the working
feature/tests, and transitioning the issue to Done.

**When to use:** the user wants a "ticket → shipped" cycle driven by
their JIRA queue instead of a local `REQUIREMENTS.md`. Typical prompts:
"grab my next ticket and build it", "pull my JIRA story and run the
loop", or an explicit `/zerovity:story-loop`.

**When NOT to use:** no JIRA MCP server is configured, or the profile
forbids unattended writes to external tracking systems (regulated
profiles). Fall back to `/zerovity:loop` with a hand-written
`REQUIREMENTS.md`.

**Status: secondary path.** `/zerovity:story`, `/zerovity:sprint`, and
`/zerovity:ship` now route `PM_TOOL=jira` through Zerovity's own REST client
(`.zerovity/integrations/jira/`, email + API token — see
`/zerovity:jira-setup` and `/zerovity:jira-story-loop`) rather than through
an MCP server. This command still works exactly as documented below for
anyone who already has a JIRA MCP server configured and prefers it, but it
is no longer what the shared commands route to by default.

**Relationship to `/zerovity:loop`:** this command is a thin wrapper. It
does NOT duplicate PROCESS.md — after materialising the story it hands
off to the exact same six-phase loop, then runs a JIRA-close post-step
after Phase 6.

**Does not require `/zerovity:new-project` to have run.** This command's
state lives entirely under `.zerovity/loop/`, independent of `.planning/` —
so it works as soon as a JIRA MCP server is configured, with no scaffolding
step required first. `/zerovity:new-project` is still the recommended
starting point for a consistent project history, but not a hard dependency
here (unlike `/zerovity:story` → `/zerovity:discuss-phase`, which does
require it).
</objective>

<preflight>
Run these checks in order. Do NOT skip.

### 1. Detect the loop skill.

The engagement-specific machinery lives under `.zerovity/loop/`. If the
directory is missing, the platform installer never laid it down.

```bash
if [ ! -d .zerovity/loop ]; then
  echo "[/zerovity:story-loop] .zerovity/loop/ is missing — the zerovity-loop skill is not installed."
  echo "[/zerovity:story-loop] Install it first, then re-run this command."
  exit 0
fi
```

### 2. Locate the JIRA MCP tools.

The JIRA integration is provided by an MCP server. Tool names vary by
server (Atlassian's official server uses `atlassian`, community servers
often use `jira`). Discover what is actually available in this session
rather than hardcoding names.

Use `ToolSearch` to load the schemas of the JIRA MCP tools first — MCP
tools are deferred and cannot be called until their schemas are loaded.
Run these searches in sequence and pick the first that yields matches:

```
ToolSearch(query="jira search issues", max_results=6)
ToolSearch(query="atlassian jira", max_results=6)
ToolSearch(query="mcp jira", max_results=6)
```

You are looking for tools that cover, at minimum, these five operations
(names will differ by server — normalise to these roles):
- **whoami** — return the current user's account id / email / name
  (e.g. `jira_get_current_user`, `atlassian_myself`).
- **search** — JQL search for issues (e.g. `jira_search_issues`,
  `atlassian_jira_search`).
- **get issue** — read a single issue by key.
- **add comment** — append a comment to an issue.
- **add attachment** — upload a file (screenshot / log) to an issue.
- **transition** — move the issue to a new status (Done).

If a required operation is missing from the MCP server, emit a warning
and continue with a best-effort fallback (e.g. skip attachment upload,
just add the comment with links). If **whoami** OR **search** is
missing, abort — the command cannot function without them.

```bash
node .zerovity/loop/lib/emit.cjs intent info "JIRA MCP tools discovered: <comma-separated>"
```

### 3. Read the process.

Load these three files completely BEFORE anything else, exactly as
`/zerovity:loop` does:
- `.zerovity/loop/PROCESS.md`
- `.zerovity/loop/SELF_IMPROVE.md`
- `.zerovity/stack.json`

You will not rewrite PROCESS.md — you follow it verbatim.

### 4. Check the screenshot-evidence pipeline.

The Step 4 evidence loop prefers Playwright screenshots when available.
Read `.zerovity/stack.json` and check `testing.e2e` for `"playwright"`.
Also probe for a `playwright.config.*` at the project root:

```bash
STACK_HAS_PW=$(node -e "try{const s=require('./.zerovity/stack.json');process.stdout.write((s.testing&&s.testing.e2e||[]).includes('playwright')?'yes':'no')}catch(e){process.stdout.write('no')}")
CONFIG_PRESENT=$(ls playwright.config.* 2>/dev/null | head -1)
```

Decide:
- `STACK_HAS_PW=yes` AND `CONFIG_PRESENT` non-empty → good, proceed.
- `STACK_HAS_PW=yes` AND no config → the stack says Playwright is
  expected but nothing is scaffolded. Emit a warning and suggest the
  user run `/zerovity:bootstrap-e2e` in a separate terminal:

  ```bash
  node .zerovity/loop/lib/emit.cjs intent warning "stack.testing.e2e = playwright but no playwright.config.* found — run /zerovity:bootstrap-e2e to enable UI screenshots. Continuing with log-only evidence."
  ```

- `STACK_HAS_PW=no` → don't warn; the project deliberately doesn't have
  Playwright. Evidence will be terminal logs + dashboard capture only.

Do NOT abort the loop for missing Playwright — it degrades to log-only
evidence and still delivers the ticket.
</preflight>

<arguments>
Parse `$ARGUMENTS` for:
- `--issue <KEY>` — pull this exact issue key (e.g. `PROJ-123`) instead
  of picking one from the assigned queue. Overrides `--project` and
  `--status`.
- `--project <PROJECT>` — restrict the assigned-issue search to a
  single project key.
- `--status "<S1,S2>"` — comma-separated list of JIRA statuses to
  consider (default: `"To Do,In Progress"`).
- `--transition <NAME>` — target transition name after the PR opens
  (default: `In Review` — reflects "in review," not "done"; some
  workflows use `Review` or `In Progress`).
- `--push` — push the commit to `origin` **and open a Pull Request**
  against the base branch via `gh`. Without this flag, the loop only
  commits locally — nothing leaves your machine.
- `--base <branch>` — PR target branch. Defaults to the remote's detected
  default branch (falls back to `main` if that can't be determined).
- `--dry-run-jira` — run the full loop and commit, but do NOT write
  back to JIRA (no comment, no attachment, no transition). Useful for
  local dev.
- `--max-improve-iterations N` — passed through to the loop
  (default 5).
- `--no-dashboard` — passed through to the loop.
- Any remaining text — ignored (unlike `/zerovity:loop`, free-text
  requirements are not accepted here — the story is the spec).
</arguments>

<process>

## Step 0 — Bootstrap and identify the user

Start the dashboard and initialise the snapshot the same way
`/zerovity:loop` does. Then resolve who the logged-in user is via the
JIRA MCP.

```bash
# --ensure starts (or reuses) the dashboard, waits until it answers and prints its URL.
# No trailing "&" is needed - PowerShell rejects it - so this line works on
# PowerShell, cmd.exe, and POSIX shells uniformly.
node .zerovity/loop/dashboard/launch.js --ensure --open
node .zerovity/loop/lib/emit.cjs --init "JIRA story loop"
node .zerovity/loop/lib/emit.cjs intent info "Story loop started"
```

Call the JIRA MCP **whoami** tool. Cache the result:

```
CURRENT_USER = { accountId, emailAddress, displayName }
```

Emit it to the dashboard:

```bash
node .zerovity/loop/lib/emit.cjs intent info "JIRA user: <displayName> <emailAddress>"
```

If the returned `emailAddress` does not match the `# userEmail` value
recorded in `CLAUDE.md` (when present), do NOT abort — but emit a
warning. A mismatch typically means the MCP server was configured with
a different account than the workstation.

## Step 1 — Select the story

**If `--issue <KEY>` is given:** call the JIRA **get issue** tool for
that key. Verify it is assigned to `CURRENT_USER.accountId`. If not,
emit a warning and continue (users sometimes explicitly ask to pick up
a teammate's ticket).

**Otherwise:** build a JQL query and call the JIRA **search** tool:

```
JQL = 'assignee = currentUser() AND status in ({{statuses}}){{project_clause}} ORDER BY priority DESC, updated DESC'
```

Where `{{statuses}}` is the parsed `--status` list quoted for JQL and
`{{project_clause}}` is `AND project = "{{PROJECT}}"` when `--project`
is set (empty otherwise).

Take the top result. If the search returns zero issues:

```bash
node .zerovity/loop/lib/emit.cjs intent error "No JIRA stories assigned to <displayName> match the filter — nothing to do."
```

…and stop. Do NOT invent a requirement.

Emit the pick to the dashboard:

```bash
node .zerovity/loop/lib/emit.cjs intent info "Picked issue <KEY>: <summary>" \
  --data '{"key":"<KEY>","summary":"<summary>","status":"<status>","priority":"<priority>"}'
```

## Step 2 — Materialise the story as REQUIREMENTS.md

Fetch the full issue (description, acceptance criteria, subtasks,
linked issues, labels) via the JIRA **get issue** tool. Write it to
`.zerovity/loop/story/REQUIREMENTS.md` in this exact shape so PROCESS.md
can consume it unchanged:

```markdown
# <KEY> — <summary>

> Source: JIRA issue <KEY> (<link>)
> Assignee: <displayName> <<emailAddress>>
> Reporter: <reporter displayName>
> Priority: <priority>  ·  Status: <status>  ·  Labels: <labels>
> Fetched: <ISO timestamp>

## Description

<description rendered from ADF/wiki markup to plain markdown>

## Acceptance criteria

<if the issue has an "Acceptance Criteria" custom field, emit it here
one bullet per criterion. Otherwise infer bullets from the description
using the heuristic: lines starting with `-`, `*`, `[ ]`, `AC:`, `Given
/ When / Then`. If none can be extracted, emit a single bullet with the
issue summary and a note that criteria were absent.>

## Subtasks

<list subtasks and their statuses; if none, omit this section>

## Linked issues

<blocked-by, relates-to, causes; if none, omit this section>
```

Point the loop at this file by exporting the requirements path (the
loop respects `--requirements`):

```bash
STORY_REQ=".zerovity/loop/story/REQUIREMENTS.md"
```

Also stash the raw JIRA payload for the JIRA-close step later:

```bash
mkdir -p .zerovity/loop/story
# Write the raw JSON returned by JIRA to .zerovity/loop/story/<KEY>.json
```

Do **not** overwrite the project-root `REQUIREMENTS.md` if one exists —
the story file lives under `.zerovity/loop/story/` on purpose.

## Step 2b — Bootstrap the phase manifest on the dashboard

**Critical — do NOT skip.** The dashboard shows only the four fixed
meta-stages (Intake / Clarify & Freeze / Architecture & Plan / Complete)
until real phases are pushed via `--set-phases`. Skipping this leaves
the "current phase" tile, "total phases" tile, and Build Sequence
section empty — even though the loop is actually running.

Derive an ordered phase list from the JIRA payload. Use the first rule
that yields ≥1 phase:

1. **Subtasks present** — each subtask becomes a phase:
   `{ id: "<subtask.key>", name: "<subtask.summary>" }`.
2. **Acceptance criteria bullets** — each bullet becomes a phase,
   id = zero-padded index, name = the bullet text truncated to ~60 chars.
3. **Fallback** — a single phase with `id: "1"`, `name: <issue.summary>`.

Push the manifest, freeze the spec, and mark the first phase as
current — all before delegating to PROCESS.md:

```bash
# Example — replace the JSON with what you actually derived
node .zerovity/loop/lib/emit.cjs --set-phases '[
  {"id":"1","name":"Login form UI"},
  {"id":"2","name":"Auth endpoint wiring"},
  {"id":"3","name":"E2E happy path"}
]' --freeze-spec

node .zerovity/loop/lib/emit.cjs --plan-exists
node .zerovity/loop/lib/emit.cjs --phase 1 intent info "Phase manifest bootstrapped from JIRA story"
```

Also push a services list if the story description implies distinct
services/modules (auth, api, frontend, worker, etc.); leave empty if
not:

```bash
node .zerovity/loop/lib/emit.cjs --services '[
  {"name":"Auth","type":"core","responsibility":"login + session"}
]'
```

**Why this happens here and not inside PROCESS.md's Phase 1:** Phase 1
still runs and may refine the phases — but this pre-push guarantees the
dashboard has real state from second one, so a watcher never sees an
empty Build Sequence while the agent is still reading files.

## Step 3 — Run the standard loop

Hand off to PROCESS.md. The driving document from this point on is
`.zerovity/loop/PROCESS.md`. Follow it in full, with `$STORY_REQ` as the
requirements path:

- **Phase 0** — Bootstrap (dashboard already up; complete "Load context"
  with the story file).
- **Phase 1 (Intent)** — Derive spec from the JIRA story, push
  plan + services, freeze the spec.
- **Phase 2 (Implementation)** — Walk every planned phase.
- **Phase 3 (Verification)** — Tests + checks + invariants per phase.
  **Capture screenshots here** — see Step 4.
- **Phase 4 (Self-correction)** — Retry with fixes on failure, up to
  `--max-improve-iterations`. Blocked phases escalate but do NOT halt.
- **Phase 5 (Self-improve)** — Mandatory.
- **Phase 6 (Complete)** — Emit the completion event.

Do **not** duplicate PROCESS.md's steps in this command file. If a
phase blocks, capture the blocker text — it will be posted to JIRA in
Step 6 so the human picking up the ticket has context.

## Step 4 — Capture evidence during verification

During Phase 3, actively harvest screenshots and logs into
`.zerovity/loop/story/evidence/`. Sources, in order of preference:

1. **UI tests** — if the stack ships Playwright / Cypress /
   Puppeteer, configure them to write screenshots (Playwright's
   `screenshot: 'on'`, Cypress's default `cypress/screenshots/`) and
   copy the final-run set into `.zerovity/loop/story/evidence/`.
2. **Dashboard capture** — after the last phase verifies, screenshot
   the Zerovity loop dashboard using a headless browser if available
   (`node .zerovity/loop/dashboard/launch.js --screenshot
   .zerovity/loop/story/evidence/dashboard.png` when the launcher
   supports it; otherwise skip cleanly).
3. **Terminal output** — capture the final test-run stdout to
   `.zerovity/loop/story/evidence/tests.log`. This is always safe and
   always uploaded.
4. **Coverage / lint reports** — if the phase produced HTML reports
   (`coverage/`, `playwright-report/`), zip the summary index into
   `.zerovity/loop/story/evidence/` too.

Emit each capture:

```bash
node .zerovity/loop/lib/emit.cjs verify info "Captured evidence: <filename>"
```

If a capture fails (e.g. no display available for a headless
screenshot), emit a `warning` event and continue — evidence is
best-effort, not blocking.

## Step 5 — Commit to git

Only if the working tree has changes made by the loop:

```bash
git status --porcelain      # non-empty confirms there is something to commit
git add -A                  # stage everything the loop produced
git commit -m "$(cat <<EOF
<KEY>: <issue summary>

Zerovity story-loop: implemented and verified.

Phases: <n>/<total> verified · <k> iterations · <b> blocked
Evidence: .zerovity/loop/story/evidence/

Refs: <KEY>
EOF
)"
```

Notes:
- Never use `--no-verify`. If a commit hook fails, treat it as a normal
  loop failure — feed the failure back into a Phase 4 self-correction
  iteration and retry the commit; do not bypass hooks.
- **If `--push` is set, this step ends with an open Pull Request — never
  a bare pushed branch.** A direct push with no review gate is dangerous
  the moment more than one developer touches the repo, so `--push` means
  "push and open a PR for review," not "push and consider it done."
  1. Push, creating the upstream tracking ref if needed (the loop's
     branch is almost always freshly created, so this is the normal case):
     ```bash
     BRANCH="$(git rev-parse --abbrev-ref HEAD)"
     if git rev-parse --abbrev-ref --symbolic-full-name @{u} >/dev/null 2>&1; then
       git push origin
     else
       git push --set-upstream origin "$BRANCH"
     fi
     ```
  2. Resolve the base branch (`--base <branch>` if given, else the
     remote's detected default, falling back to `main`):
     ```bash
     BASE_BRANCH="${EXPLICIT_BASE:-$(git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's@^refs/remotes/origin/@@')}"
     BASE_BRANCH="${BASE_BRANCH:-main}"
     ```
  3. Open the PR via `gh` (this command assumes GitHub-hosted code, same
     as `/zerovity:ship`):
     ```bash
     if command -v gh >/dev/null 2>&1; then
       PR_URL=$(gh pr create --title "<KEY>: <issue summary>" \
         --body "Zerovity story-loop — automated PR. Phases: <n>/<total> verified. See issue <KEY> for full evidence." \
         --base "$BASE_BRANCH")
       PR_ID=$(gh pr view "$PR_URL" --json number -q .number 2>/dev/null)
     else
       echo "[/zerovity:story-loop] gh CLI not found — branch pushed but no PR could be opened. Open one manually: $BRANCH -> $BASE_BRANCH"
       PR_URL=""
     fi
     ```
  **If PR creation fails or isn't possible (no `gh`), do NOT claim
  success.** The branch is still pushed — report that plainly, with the
  exact manual PR-creation step, rather than silently treating a bare
  push as "shipped." `--push` given by the user is sufficient consent to
  create the remote branch and PR; only skip this whole block if `--push`
  was NOT given.
- If there are no changes to commit (e.g. the loop verified an already
  correct implementation), skip the commit step and record that fact
  in the JIRA comment.

Emit:

```bash
node .zerovity/loop/lib/emit.cjs verify info "Committed to git: <short sha>"
```

## Step 6 — Close the loop on JIRA

Skip this entire step if `--dry-run-jira` is set.

### 6a. Build the evidence comment

Compose a single JIRA comment in plain markdown (JIRA MCP tools
typically accept ADF or markdown — use whatever the discovered tool's
schema requires). Contents:

```
Zerovity autonomous build complete — PR opened for review.

Result:      <verified | partial>
Phases:      <n>/<total> verified, <b> blocked
Iterations:  <k> self-correction cycles used
Pull Request: <PR_URL, or "not opened — see note below" if it couldn't be created>
Commit:      <short sha> (<branch>)
Files:       <count> changed  ·  +<add> / -<del>
Tests:       <passed>/<total> passing

Blockers (if any):
- Phase <id>: <last error, one-liner>

Evidence attached: <list of files uploaded below>

Dashboard snapshot (local): .zerovity/loop/snapshot.json
```

If the PR couldn't be created, say so explicitly here instead of a link —
a human needs to open it manually before this issue can be considered "in
review."

Call the JIRA **add comment** tool with `issueIdOrKey = <KEY>` and this
body.

### 6b. Upload screenshots and logs

For each file in `.zerovity/loop/story/evidence/`, call the JIRA **add
attachment** tool. If the discovered tool takes a single file per call,
loop over them. Emit each upload:

```bash
node .zerovity/loop/lib/emit.cjs verify info "Uploaded to <KEY>: <filename>"
```

If an upload fails (size limit, permission), emit a `warning` and
continue with the remaining files — a partial upload is better than
none.

### 6c. Transition to reflect "in review"

This reflects **"PR opened, awaiting review"**, not final completion —
the work isn't actually done until a human reviews and merges the PR.
Fetch the available transitions for the issue via the JIRA MCP (most
servers expose a `get_transitions` or `list_transitions` tool). Find
the transition whose name matches `--transition` (default `In Review`)
case-insensitively. Fallback in order: `In Review` → `Review` →
`In Progress` (adding a comment noting a human should verify) →
comment-only with a warning if none match. Never use `Done`/`Closed`/
`Resolved` as the default here — those imply the PR has already been
merged, which this step cannot know.

Call the JIRA **transition** tool with the matched transition id. If
no matching transition is available for this issue's workflow, emit an
error event and post an additional comment on the ticket explaining
that a human needs to move the issue manually — do NOT silently leave
the issue in its old state without saying so.

Emit:

```bash
node .zerovity/loop/lib/emit.cjs verify info "JIRA <KEY> transitioned to <status>"
```

## Step 7 — Final summary

Print to stdout:

```
[/zerovity:story-loop] Complete
  JIRA issue:        <KEY> — <summary>
  Verified phases:   <n>/<total>
  Blocked phases:    <n>
  Iterations used:   <k>
  Commit:            <short sha> on <branch>
  Pull Request:      <PR_URL, or "not opened — see comment" if it failed>
  Evidence uploaded: <count> files
  JIRA transition:   <from> → <to>
  Dashboard URL:     http://127.0.0.1:<port>/
  Snapshot:          .zerovity/loop/snapshot.json
```

If any blockers remain, list them under a `Blocked` heading with the
JIRA issue key and the phase id, so the human picking up the ticket
sees the same information in the terminal and in the JIRA comment.

</process>

<safety>
- **Do not write to JIRA until the loop reports success.** All JIRA
  writes happen in Step 6, after the loop and the git commit succeed.
  Partial or failed loops still add a comment (Step 6a) so the ticket
  reflects reality, but they do NOT transition the issue.
- **Never bypass git hooks.** No `--no-verify`. A failing hook is a
  verification failure — feed it into Phase 4 and retry.
- **Never invent JIRA content.** If a field is missing, either extract
  it from what IS present (e.g. bullets from the description) or emit
  a warning and record the gap in the generated `REQUIREMENTS.md`.
  Do NOT hallucinate acceptance criteria.
- **One story per run.** Even if the queue has ten assigned issues,
  this command processes exactly one. Loop externally (e.g. via the
  `loop` skill's interval mode) if you want batch behaviour.
- **Respect `--dry-run-jira`.** In dry-run mode: no comment, no
  attachment, no transition, and no push. Everything else runs
  normally.
- **Never push directly to a shared branch, and never merge the PR.** This
  command's git output is always a feature branch + an open PR waiting for
  human review — it never pushes to `main`/the base branch directly, and
  it never merges, approves, or bypasses branch protection. If PR creation
  isn't possible (no `gh`), the branch stays pushed but unmerged and
  un-PR'd — report this plainly rather than treating the push as
  equivalent to a reviewed change.
- **Every action emits.** Same rule as `/zerovity:loop` — if it's not on
  the dashboard, it did not happen.
- **Escalations do not halt the loop.** A blocked phase is captured on
  the dashboard, reported in the JIRA comment, and the loop continues
  to the next phase. Only a destructive-op stop, credentials request,
  or user Ctrl-C halts.
</safety>
