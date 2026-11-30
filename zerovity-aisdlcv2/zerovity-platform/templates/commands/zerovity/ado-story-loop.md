---
name: zerovity:ado-story-loop
description: "Autonomous build loop for an Azure DevOps epic or user story: pulls the assigned item, runs /zerovity:loop, opens a PR and posts evidence back to the work item."
argument-hint: "[--work-item <ID>] [--type \"User Story\"] [--states \"New,Approved,Committed\"] [--transition-to <State>] [--push] [--base <branch>] [--dry-run-ado] [--max-improve-iterations N] [--no-dashboard]"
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
Pick up one Azure DevOps work item (epic or user story) assigned to the
identity behind `ZEROVITY_ADO_PAT`, run the full Zerovity autonomous build
loop against it (same machinery as `/zerovity:loop`), commit the result, and
close the loop on the ADO side — posting a comment with evidence and
transitioning the work item's state.

**When to use:** the user wants a "ticket → shipped" cycle driven by their
Azure DevOps board instead of a local `REQUIREMENTS.md`. Typical prompts:
"grab my next ADO story and build it", "pull my Azure DevOps ticket and run
the loop", or an explicit `/zerovity:ado-story-loop`.

**When NOT to use:** the ADO integration isn't configured (run
`/zerovity:ado-setup` first), or the profile forbids unattended writes to
external tracking systems (regulated profiles). Fall back to `/zerovity:loop`
with a hand-written `REQUIREMENTS.md`.

**Relationship to `/zerovity:loop`:** this command is a thin wrapper. It does
NOT duplicate PROCESS.md — after materialising the work item it hands off to
the exact same six-phase loop, then runs an ADO-close post-step after Phase 6.

**Does not require `/zerovity:new-project` to have run.** This command
keeps its own state entirely under `.zerovity/loop/`, independent of
`.planning/` — so `install → node scripts/ado-setup.js → /zerovity:ado-story-loop`
works with no scaffolding step in between. Running `/zerovity:new-project`
first is still recommended for a consistent project history (PROJECT.md,
the live console, git history) and is the canonical order this platform
documents, but it is not a hard dependency for this specific command the
way it is for `/zerovity:story` → `/zerovity:discuss-phase`.

**Relationship to `/zerovity:story-loop`:** that command drives from a JIRA
issue via an MCP server. This command drives from an Azure DevOps work item
via Zerovity's own zero-dependency REST client
(`.zerovity/integrations/ado/`) instead — no MCP server required, since ADO
credentials are a PAT read directly from the environment.
</objective>

<preflight>
Run these checks in order. Do NOT skip.

### 1. Detect the loop skill.

```bash
if [ ! -d .zerovity/loop ]; then
  echo "[/zerovity:ado-story-loop] .zerovity/loop/ is missing — the zerovity-loop skill is not installed."
  echo "[/zerovity:ado-story-loop] Install it first, then re-run this command."
  exit 0
fi
```

### 2. Confirm the ADO integration is configured.

```bash
if [ ! -f .zerovity/integrations/ado/cli.js ]; then
  echo "[/zerovity:ado-story-loop] .zerovity/integrations/ado/ is missing — re-run the Zerovity installer."
  exit 0
fi
node .zerovity/integrations/ado/setup.js || {
  echo "[/zerovity:ado-story-loop] Azure DevOps is not connected. Run /zerovity:ado-setup first.";
  exit 0;
}
```

If `setup.js` exits non-zero, stop here and tell the user to run
`/zerovity:ado-setup` — do NOT attempt to proceed with a broken connection.

### 3. Read the process.

Load these two files completely BEFORE anything else, exactly as
`/zerovity:loop` does:
- `.zerovity/loop/PROCESS.md`
- `.zerovity/loop/SELF_IMPROVE.md`
- `.zerovity/stack.json`

You will not rewrite PROCESS.md — you follow it verbatim.

### 4. Check the screenshot-evidence pipeline.

Same check as `/zerovity:story-loop` Step 4 of preflight — read
`.zerovity/stack.json`'s `testing.e2e`, probe for `playwright.config.*`, warn
(don't abort) if the stack expects Playwright but nothing is scaffolded.
</preflight>

<arguments>
Parse `$ARGUMENTS` for:
- `--work-item <ID>` — pull this exact work item id instead of picking one
  from the assigned queue. Overrides `--type` and `--states`.
- `--type "<Type>"` — work item type to query when no `--work-item` is given
  (default: `User Story`; also commonly `Epic`, `Task`, `Bug`).
- `--states "<S1,S2>"` — comma-separated list of `System.State` values to
  consider (default: `"New,Approved,Committed"`).
- `--transition-to <State>` — target `System.State` after the PR opens
  (default: `Resolved` — reflects "in review," not "done"; check
  `node .zerovity/integrations/ado/cli.js states --type "<Type>"` for the
  valid values on this project's process if your workflow uses different
  names).
- `--push` — push the commit to `origin` **and open a Pull Request**
  against the base branch (Azure Repos or GitHub, auto-detected). Without
  this flag, the loop only commits locally — nothing leaves your machine.
- `--base <branch>` — PR target branch. Defaults to the remote's detected
  default branch (falls back to `main` if that can't be determined).
- `--dry-run-ado` — run the full loop and commit, but do NOT write back to
  ADO (no comment, no state transition). Useful for local dev.
- `--max-improve-iterations N` — passed through to the loop (default 5).
- `--no-dashboard` — passed through to the loop.
- Any remaining text — ignored (unlike `/zerovity:loop`, free-text
  requirements are not accepted here — the work item is the spec).
</arguments>

<process>

## Step 0 — Bootstrap and identify the user

```bash
node .zerovity/loop/dashboard/launch.js --ensure --open
node .zerovity/loop/lib/emit.cjs --init "ADO story loop"
node .zerovity/loop/lib/emit.cjs intent info "Story loop started"
```

Resolve who the configured PAT belongs to:

```bash
node .zerovity/integrations/ado/cli.js whoami
```

Cache the result as `CURRENT_USER = { id, displayName, emailAddress }` and
emit it:

```bash
node .zerovity/loop/lib/emit.cjs intent info "ADO user: <displayName> <emailAddress>"
```

If `emailAddress` does not match the `# userEmail` value recorded in
`CLAUDE.md` (when present), do NOT abort — emit a warning. A mismatch
typically means the PAT belongs to a different account than expected.

## Step 1 — Select the work item

**If `--work-item <ID>` is given:**

```bash
node .zerovity/integrations/ado/cli.js get <ID>
```

Verify `System.AssignedTo` resolves to `CURRENT_USER`. If not, emit a
warning and continue (users sometimes explicitly ask to pick up a
teammate's item).

**Otherwise:**

```bash
node .zerovity/integrations/ado/cli.js my-items --type "<TYPE>" --states "<STATES>"
```

Take the first result (already ordered by priority, then most recently
changed). If the result is an empty array:

```bash
node .zerovity/loop/lib/emit.cjs intent error "No ADO work items assigned to <displayName> match the filter — nothing to do."
```

…and stop. Do NOT invent a requirement.

Emit the pick:

```bash
node .zerovity/loop/lib/emit.cjs intent info "Picked work item <ID>: <title>" \
  --data '{"id":"<ID>","title":"<title>","state":"<state>","type":"<type>"}'
```

## Step 2 — Materialise the work item as REQUIREMENTS.md

Fetch the full work item (description, acceptance criteria field if present,
relations) via:

```bash
node .zerovity/integrations/ado/cli.js get <ID>
```

Write it to `.zerovity/loop/story/REQUIREMENTS.md` in this exact shape so
PROCESS.md can consume it unchanged:

```markdown
# ADO-<ID> — <title>

> Source: Azure DevOps work item <ID> (<_links.html.href>)
> Type: <System.WorkItemType>  ·  Assignee: <displayName> <<emailAddress>>
> Priority: <Microsoft.VSTS.Common.Priority>  ·  State: <System.State>
> Area: <System.AreaPath>  ·  Iteration: <System.IterationPath>
> Fetched: <ISO timestamp>

## Description

<System.Description rendered from HTML to plain markdown>

## Acceptance criteria

<if Microsoft.VSTS.Common.AcceptanceCriteria is present, render it here one
bullet per criterion. Otherwise infer bullets from the description using the
heuristic: lines starting with `-`, `*`, `[ ]`, `AC:`, `Given / When / Then`.
If none can be extracted, emit a single bullet with the work item title and a
note that criteria were absent.>

## Child work items

<list child work items (relations of type System.LinkTypes.Hierarchy-Forward)
and their states; if none, omit this section>

## Related work items

<blocked-by / related-to relations; if none, omit this section>
```

Point the loop at this file:

```bash
STORY_REQ=".zerovity/loop/story/REQUIREMENTS.md"
mkdir -p .zerovity/loop/story
# Also stash the raw JSON returned by ADO to .zerovity/loop/story/ADO-<ID>.json
```

Do **not** overwrite the project-root `REQUIREMENTS.md` if one exists — the
story file lives under `.zerovity/loop/story/` on purpose.

## Step 2b — Bootstrap the phase manifest on the dashboard

**Critical — do NOT skip.** Same reasoning as `/zerovity:story-loop` Step 2b.

Derive an ordered phase list from the ADO payload. Use the first rule that
yields ≥1 phase:

1. **Child work items present** — each child becomes a phase:
   `{ id: "<child.id>", name: "<child.title>" }`.
2. **Acceptance criteria bullets** — each bullet becomes a phase, id =
   zero-padded index, name = the bullet text truncated to ~60 chars.
3. **Fallback** — a single phase with `id: "1"`, `name: <work item title>`.

Push the manifest, freeze the spec, and mark the first phase as current —
all before delegating to PROCESS.md:

```bash
node .zerovity/loop/lib/emit.cjs --set-phases '[
  {"id":"1","name":"Login form UI"},
  {"id":"2","name":"Auth endpoint wiring"},
  {"id":"3","name":"E2E happy path"}
]' --freeze-spec

node .zerovity/loop/lib/emit.cjs --plan-exists
node .zerovity/loop/lib/emit.cjs --phase 1 intent info "Phase manifest bootstrapped from ADO work item"
```

## Step 3 — Run the standard loop

Hand off to `.zerovity/loop/PROCESS.md` in full, with `$STORY_REQ` as the
requirements path — identical phase sequence to `/zerovity:story-loop`
(Bootstrap → Intent → Implementation → Verification → Self-correction →
Self-improve → Complete). Do **not** duplicate PROCESS.md's steps here. If a
phase blocks, capture the blocker text — it will be posted to ADO in Step 6.

## Step 4 — Capture evidence during verification

Identical to `/zerovity:story-loop` Step 4: harvest screenshots/logs into
`.zerovity/loop/story/evidence/` (UI test screenshots → dashboard capture →
terminal test log → coverage/lint report). Best-effort, never blocking.

## Step 5 — Commit to git

Identical to `/zerovity:story-loop` Step 5, with the commit message
referencing the ADO work item instead of a JIRA key:

```bash
git status --porcelain
git add -A
git commit -m "$(cat <<EOF
ADO-<ID>: <work item title>

Zerovity ado-story-loop: implemented and verified.

Phases: <n>/<total> verified · <k> iterations · <b> blocked
Evidence: .zerovity/loop/story/evidence/

Refs: ADO-<ID>
EOF
)"
```

Never use `--no-verify`.

**If `--push` is set, this step ends with an open Pull Request — never a
bare pushed branch.** A direct push with no review gate is dangerous the
moment more than one developer touches the repo, so `--push` means "push
and open a PR for review," not "push and consider it done."

1. **Push the branch**, creating the upstream tracking ref if needed (the
   loop's branch is almost always freshly created, so this is the normal
   case, not an edge case):
   ```bash
   BRANCH="$(git rev-parse --abbrev-ref HEAD)"
   if git rev-parse --abbrev-ref --symbolic-full-name @{u} >/dev/null 2>&1; then
     git push origin
   else
     git push --set-upstream origin "$BRANCH"
   fi
   ```

2. **Resolve the base branch** — `--base <branch>` if given, else the
   remote's default branch:
   ```bash
   BASE_BRANCH="${EXPLICIT_BASE:-$(git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's@^refs/remotes/origin/@@')}"
   BASE_BRANCH="${BASE_BRANCH:-main}"
   ```

3. **Open the PR — detect where the code actually lives first.** ADO
   projects frequently host code in **Azure Repos**, not GitHub, and
   Azure Repos PRs cannot be created with the `gh` CLI:
   ```bash
   REMOTE_URL="$(git remote get-url origin)"
   ```
   - **Azure Repos** (`REMOTE_URL` matches `dev\.azure\.com|visualstudio\.com`):
     create the PR through the same ADO credentials already configured —
     no `gh` CLI needed. Extract the repo name — HTTPS remotes have a
     `/_git/{repo}` segment, SSH remotes (`git@ssh.dev.azure.com:v3/{org}/{project}/{repo}`)
     don't, so fall back to the last path segment:
     ```bash
     if echo "$REMOTE_URL" | grep -q '_git/'; then
       REPO_NAME="$(echo "$REMOTE_URL" | sed -E 's#.*/_git/##')"
     else
       REPO_NAME="$(echo "$REMOTE_URL" | sed -E 's#.*/##; s#\.git$##')"
     fi
     node .zerovity/integrations/ado/cli.js create-pr "$REPO_NAME" "$BRANCH" "$BASE_BRANCH" \
       "ADO-<ID>: <work item title>" \
       "Zerovity ado-story-loop — automated PR. Phases: <n>/<total> verified. See work item ADO-<ID> for full evidence."
     ```
     Capture the response's `id`/`url` as `PR_ID`/`PR_URL`.
   - **GitHub (or anything else)**: use `gh` if available:
     ```bash
     if command -v gh >/dev/null 2>&1; then
       PR_URL=$(gh pr create --title "ADO-<ID>: <work item title>" \
         --body "Zerovity ado-story-loop — automated PR. Phases: <n>/<total> verified. See work item ADO-<ID> for full evidence." \
         --base "$BASE_BRANCH")
       PR_ID=$(gh pr view "$PR_URL" --json number -q .number 2>/dev/null)
     else
       echo "[/zerovity:ado-story-loop] gh CLI not found — branch pushed but no PR could be opened. Open one manually: $BRANCH -> $BASE_BRANCH"
       PR_URL=""
     fi
     ```

**If PR creation fails or isn't possible (no `gh`, unrecognized remote
host), do NOT claim success.** The branch is still pushed — report that
plainly, with the exact manual PR-creation step, rather than silently
treating a bare push as "shipped."

## Step 6 — Close the loop on Azure DevOps

Skip this entire step if `--dry-run-ado` is set.

### 6a. Post the evidence comment

```bash
node .zerovity/integrations/ado/cli.js comment <ID> "$(cat <<EOF
Zerovity autonomous build complete — PR opened for review.

Result:      <verified | partial>
Phases:      <n>/<total> verified, <b> blocked
Iterations:  <k> self-correction cycles used
Pull Request: <PR_URL, or "not opened — see note below" if Step 5 couldn't create one>
Commit:      <short sha> (<branch>)
Files:       <count> changed  ·  +<add> / -<del>
Tests:       <passed>/<total> passing

Blockers (if any):
- Phase <id>: <last error, one-liner>

Dashboard snapshot (local): .zerovity/loop/snapshot.json
EOF
)"
```

If Step 5 could not open a PR (no `gh`, unrecognized remote), say so
explicitly in the comment instead of a PR link, and do not proceed to 6b —
a human needs to open the PR manually before this ticket can be considered
"in review."

### 6b. Transition the work item

This reflects **"PR opened, awaiting review"**, not final completion — the
work isn't actually done until a human reviews and merges the PR. Look up
the valid states for this work item's type before transitioning (processes
vary — Agile/Scrum/CMMI/custom):

```bash
node .zerovity/integrations/ado/cli.js states --type "<TYPE>"
```

Match `--transition-to` (default `Resolved`) against the returned names,
case-insensitively. Fallback in order: `Resolved` → `Active` (adding a
comment noting a human should verify) → comment-only with a warning if
neither matches. Never use `Done`/`Closed` as the default here — those
imply the PR has already been merged, which this step cannot know.

```bash
node .zerovity/integrations/ado/cli.js transition <ID> "<matched state>"
```

If no matching state exists for this work item's process, emit an error
event and post an additional comment on the work item explaining that a
human needs to move it manually — do NOT silently leave it in its old state
without saying so.

```bash
node .zerovity/loop/lib/emit.cjs verify info "ADO work item <ID> transitioned to <state>"
```

## Step 7 — Final summary

Print to stdout:

```
[/zerovity:ado-story-loop] Complete
  ADO work item:     <ID> — <title>
  Verified phases:   <n>/<total>
  Blocked phases:    <n>
  Iterations used:   <k>
  Commit:            <short sha> on <branch>
  Pull Request:      <PR_URL, or "not opened — see comment" if it failed>
  ADO state:         <from> → <to>
  Dashboard URL:     http://127.0.0.1:<port>/
  Snapshot:          .zerovity/loop/snapshot.json
```

If any blockers remain, list them under a `Blocked` heading with the work
item id and the phase id, so the human picking up the ticket sees the same
information in the terminal and in the ADO comment.

</process>

<safety>
- **Do not write to ADO until the loop reports success.** All ADO writes
  happen in Step 6, after the loop and the git commit succeed. Partial or
  failed loops still add a comment (Step 6a) so the work item reflects
  reality, but they do NOT transition state.
- **Never bypass git hooks.** No `--no-verify`. A failing hook is a
  verification failure — feed it into Phase 4 and retry.
- **Never invent ADO content.** If a field is missing, either extract it
  from what IS present (e.g. bullets from the description) or emit a
  warning and record the gap in the generated `REQUIREMENTS.md`. Do NOT
  hallucinate acceptance criteria.
- **One work item per run.** Even if the queue has ten assigned items, this
  command processes exactly one.
- **Respect `--dry-run-ado`.** In dry-run mode: no comment, no transition,
  and no push. Everything else runs normally.
- **Never push directly to a shared branch, and never merge the PR.** This
  command's git output is always a feature branch + an open PR waiting for
  human review — it never pushes to `main`/the base branch directly, and
  it never merges, approves, or bypasses branch protection. If PR creation
  isn't possible (no `gh`, unrecognized remote), the branch stays pushed
  but unmerged and un-PR'd — report this plainly rather than treating the
  push as equivalent to a reviewed change.
- **Never handle the PAT directly.** All ADO calls go through
  `.zerovity/integrations/ado/cli.js`, which reads `ZEROVITY_ADO_PAT` from
  the environment. Never print, log, or write the PAT value anywhere.
- **Every action emits.** Same rule as `/zerovity:loop` — if it's not on the
  dashboard, it did not happen.
- **Escalations do not halt the loop.** A blocked phase is captured on the
  dashboard, reported in the ADO comment, and the loop continues to the
  next phase. Only a destructive-op stop, credentials request, or user
  Ctrl-C halts.
</safety>
</output>
