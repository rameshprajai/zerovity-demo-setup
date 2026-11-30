---
name: zerovity:jira-story-loop
description: "Autonomous build loop for a Jira Cloud issue via the Jira REST client (not MCP): runs /zerovity:loop, captures evidence, commits to a story branch, opens a PR with --push, comments back."
argument-hint: "[--issue <KEY>] [--type \"Story\"] [--statuses \"To Do,In Progress\"] [--transition-to <Status>] [--push] [--base <branch>] [--dry-run-jira] [--max-improve-iterations N] [--no-dashboard]"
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
Pick up one Jira Cloud issue assigned to the identity behind
`ZEROVITY_JIRA_API_TOKEN`, run the full Zerovity autonomous build loop
against it (same machinery as `/zerovity:loop`), commit the result, and
close the loop on the Jira side — posting a comment with evidence and
transitioning the issue's status.

**When to use:** the user wants a "ticket → shipped" cycle driven by their
Jira queue, using the REST-API integration instead of an MCP server.
Typical prompts: "grab my next Jira issue and build it", "pull my Jira
story and run the loop unattended", or an explicit
`/zerovity:jira-story-loop`.

**When NOT to use:** the Jira integration isn't configured (run
`/zerovity:jira-setup` first), or the profile forbids unattended writes to
external tracking systems (regulated profiles). Fall back to `/zerovity:loop`
with a hand-written `REQUIREMENTS.md`.

**Relationship to `/zerovity:loop`:** this command is a thin wrapper. It does
NOT duplicate PROCESS.md — after materialising the issue it hands off to the
exact same six-phase loop, then runs a Jira-close post-step after Phase 6.

**Relationship to `/zerovity:story-loop`:** that older command drives Jira
via a user-configured MCP server (`ToolSearch`-discovered tools). This
command drives Jira via Zerovity's own zero-dependency REST client
(`.zerovity/integrations/jira/`) instead — no MCP server required, since
Jira Cloud credentials here are an email + API token read directly from the
environment/`.env.zerovity`. `/zerovity:story`, `/zerovity:sprint`, and
`/zerovity:ship` all route `PM_TOOL=jira` through this REST path now;
`/zerovity:story-loop` remains available for anyone who still prefers MCP.

**Does not require `/zerovity:new-project` to have run.** This command's
state lives entirely under `.zerovity/loop/`, independent of `.planning/`.
Running `/zerovity:new-project` first is still recommended for a
consistent project history, but not a hard dependency here.
</objective>

<preflight>
Run these checks in order. Do NOT skip.

### 1. Detect the loop skill.

```bash
if [ ! -d .zerovity/loop ]; then
  echo "[/zerovity:jira-story-loop] .zerovity/loop/ is missing — the zerovity-loop skill is not installed."
  echo "[/zerovity:jira-story-loop] Install it first, then re-run this command."
  exit 0
fi
```

### 2. Confirm the Jira integration is configured.

```bash
if [ ! -f .zerovity/integrations/jira/cli.js ]; then
  echo "[/zerovity:jira-story-loop] .zerovity/integrations/jira/ is missing — re-run the Zerovity installer."
  exit 0
fi
node .zerovity/integrations/jira/setup.js || {
  echo "[/zerovity:jira-story-loop] Jira is not connected. Run /zerovity:jira-setup first.";
  exit 0;
}
```

If `setup.js` exits non-zero, stop here and tell the user to run
`/zerovity:jira-setup` — do NOT attempt to proceed with a broken connection.

### 3. Read the process.

Load these two files completely BEFORE anything else, exactly as
`/zerovity:loop` does:
- `.zerovity/loop/PROCESS.md`
- `.zerovity/loop/SELF_IMPROVE.md`
- `.zerovity/stack.json`

You will not rewrite PROCESS.md — you follow it verbatim.

### 4. Check the screenshot-evidence pipeline.

Same check as `/zerovity:story-loop` Step 4 of preflight — read
`.zerovity/stack.json`'s `testing.e2e`, probe for `playwright.config.*`,
warn (don't abort) if the stack expects Playwright but nothing is
scaffolded.
</preflight>

<arguments>
Parse `$ARGUMENTS` for:
- `--issue <KEY>` — pull this exact issue key (e.g. `PROJ-123`) instead of
  picking one from the assigned queue. Overrides `--type` and `--statuses`.
- `--type "<Type>"` — issue type to query when no `--issue` is given
  (default: `Story`; also commonly `Epic`, `Task`, `Bug`).
- `--statuses "<S1,S2>"` — comma-separated list of Jira statuses to
  consider (default: `"To Do,In Progress"`).
- `--transition-to <Status>` — target status after the PR opens (default:
  `In Review` — reflects "in review," not "done"). Jira transitions are
  issue-instance-specific — the actual available names depend on this
  issue's workflow, so verify against
  `node .zerovity/integrations/jira/cli.js transitions <KEY>` rather than
  assuming.
- `--push` — after committing, ensure a story branch (`zerovity/<KEY>-<slug>`),
  push it to `origin` with upstream, and open a Pull Request for review
  against the base branch via `gh pr create`, linking back to the Jira issue
  and the `.zerovity/loop/story/evidence/` directory. Without this flag, the
  loop only commits locally — nothing leaves your machine. Requires GitHub
  CLI (`gh`) installed and authenticated; if `gh` is missing or
  unauthenticated, the branch push still runs and only the PR step is
  skipped (with a warning event).
- `--base <branch>` — PR target branch. Defaults to the remote's detected
  default branch (falls back to `main` if that can't be determined).
- `--dry-run-jira` — run the full loop and commit, but do NOT write back to
  Jira (no comment, no transition). Useful for local dev.
- `--max-improve-iterations N` — passed through to the loop (default 5).
- `--no-dashboard` — passed through to the loop.
- Any remaining text — ignored. The issue is the spec.
</arguments>

<process>

## Step 0 — Bootstrap and identify the user

```bash
node .zerovity/loop/dashboard/launch.js --ensure --open
node .zerovity/loop/lib/emit.cjs --init "Jira story loop"
node .zerovity/loop/lib/emit.cjs intent info "Story loop started"
```

Resolve who the configured API token belongs to:

```bash
node .zerovity/integrations/jira/cli.js whoami
```

Cache the result as `CURRENT_USER = { accountId, displayName, emailAddress }`
and emit it:

```bash
node .zerovity/loop/lib/emit.cjs intent info "Jira user: <displayName> <emailAddress>"
```

If `emailAddress` does not match the `# userEmail` value recorded in
`CLAUDE.md` (when present), do NOT abort — emit a warning.

## Step 1 — Select the issue

**If `--issue <KEY>` is given:**
```bash
node .zerovity/integrations/jira/cli.js get <KEY>
```
Verify the assignee resolves to `CURRENT_USER.accountId`. If not, emit a
warning and continue (users sometimes explicitly ask to pick up a
teammate's issue).

**Otherwise:**
```bash
node .zerovity/integrations/jira/cli.js my-items --type "<TYPE>" --statuses "<STATUSES>"
```
Take the first result (ordered by priority, then most recently updated). If
the result is an empty array:
```bash
node .zerovity/loop/lib/emit.cjs intent error "No Jira issues assigned to <displayName> match the filter — nothing to do."
```
…and stop. Do NOT invent a requirement.

Emit the pick:
```bash
node .zerovity/loop/lib/emit.cjs intent info "Picked issue <KEY>: <title>" \
  --data '{"key":"<KEY>","title":"<title>","status":"<status>","type":"<type>"}'
```

## Step 2 — Materialise the issue as REQUIREMENTS.md

Fetch the full issue via:
```bash
node .zerovity/integrations/jira/cli.js get <KEY>
```
The description comes back as Atlassian Document Format (ADF) JSON — render
it to plain markdown yourself (walk `content` nodes, `text` runs become
text, `paragraph`/`bulletList`/`orderedList` map to markdown equivalents).

If the issue type is `Epic`, also pull its children:
```bash
node .zerovity/integrations/jira/cli.js hierarchy <KEY>
```

Write to `.zerovity/loop/story/REQUIREMENTS.md` in this exact shape so
PROCESS.md can consume it unchanged:

```markdown
# <KEY> — <title>

> Source: Jira issue <KEY> (<site>/browse/<KEY>)
> Type: <issuetype>  ·  Assignee: <displayName> <<emailAddress>>
> Priority: <priority>  ·  Status: <status>
> Fetched: <ISO timestamp>

## Description

<ADF rendered to plain markdown>

## Acceptance criteria

<if an "Acceptance Criteria" custom field is present, render it here one
bullet per criterion. Otherwise infer bullets from the description using
the heuristic: lines starting with `-`, `*`, `[ ]`, `AC:`, `Given/When/Then`.
If none can be extracted, emit a single bullet noting criteria were absent
— never invent them.>

## Child issues

<if a hierarchy was fetched, list child key/title/status; otherwise omit>
```

```bash
STORY_REQ=".zerovity/loop/story/REQUIREMENTS.md"
mkdir -p .zerovity/loop/story
# Also stash the raw Jira payload to .zerovity/loop/story/<KEY>.json
```

Do **not** overwrite the project-root `REQUIREMENTS.md` if one exists — the
story file lives under `.zerovity/loop/story/` on purpose.

## Step 2b — Bootstrap the phase manifest on the dashboard

**Critical — do NOT skip.** Same reasoning as `/zerovity:ado-story-loop`
Step 2b. Derive an ordered phase list from the Jira payload:

1. **Child issues present** (Epic) — each child becomes a phase:
   `{ id: "<child.key>", name: "<child.title>" }`.
2. **Acceptance criteria bullets** — each bullet becomes a phase.
3. **Fallback** — a single phase with `id: "1"`, `name: <issue title>`.

```bash
node .zerovity/loop/lib/emit.cjs --set-phases '[
  {"id":"1","name":"Login form UI"},
  {"id":"2","name":"Auth endpoint wiring"}
]' --freeze-spec

node .zerovity/loop/lib/emit.cjs --plan-exists
node .zerovity/loop/lib/emit.cjs --phase 1 intent info "Phase manifest bootstrapped from Jira issue"
```

## Step 3 — Run the standard loop

Hand off to `.zerovity/loop/PROCESS.md` in full, with `$STORY_REQ` as the
requirements path — identical phase sequence to `/zerovity:ado-story-loop`.
Do **not** duplicate PROCESS.md's steps here. If a phase blocks, capture
the blocker text — it will be posted to Jira in Step 6.

## Step 4 — Capture evidence during verification

During Phase 3 (Verification) actively harvest evidence into
`.zerovity/loop/story/evidence/` with three fixed subfolders. Every capture is
best-effort and NEVER blocks the loop — a missing tool emits a `warning` and
continues.

```bash
mkdir -p .zerovity/loop/story/evidence/{web,api,logs}
```

### 4a. Web screenshots — into `evidence/web/`

1. **UI tests** — if `.zerovity/stack.json` `testing.e2e` includes `playwright`
   / `cypress` / `puppeteer`, run the suite with screenshotting on
   (Playwright: `--screenshot=on`; Cypress: default `cypress/screenshots/`).
   Copy the final-run set into `evidence/web/` as
   `<KEY>-<page>-<n>.png` so filenames stay readable in the PR diff.
2. **Dashboard capture** — after the last phase verifies, screenshot the
   Zerovity loop dashboard:
   ```bash
   node .zerovity/loop/dashboard/launch.js --screenshot \
     .zerovity/loop/story/evidence/web/dashboard.png
   ```
   Skip silently if `--screenshot` is unsupported.
3. **Ad-hoc page shots** — if the story delivers a specific route/page, drive
   Playwright/Puppeteer to `page.goto(<URL>)` and `page.screenshot({ path: ... })`
   for each acceptance-criteria bullet that references a URL.

### 4b. API results — into `evidence/api/`

For every HTTP endpoint touched by the story (from
`.zerovity/loop/story/REQUIREMENTS.md`, from routes changed in the diff, and
from Phase 3 verification calls), hit the endpoint against the local dev
server and save a self-contained transcript per call. A minimal helper:

```bash
API_DIR=.zerovity/loop/story/evidence/api
capture_api() {
  # capture_api <label> <method> <url> [json-body]
  local label="$1" method="$2" url="$3" body="${4:-}"
  local slug
  slug=$(printf '%s' "$label" | tr -c 'A-Za-z0-9' '-' | tr -s '-' | sed 's/^-//;s/-$//')
  local file="$API_DIR/$(date +%H%M%S)-$slug.md"
  {
    echo "# $label"
    echo "$method $url"
    echo
    [ -n "$body" ] && { echo "## Request body"; echo; echo '```json'; echo "$body"; echo '```'; echo; }
    echo "## Response"
    echo '```'
    if [ -n "$body" ]; then
      curl -sS -X "$method" "$url" -H 'Content-Type: application/json' -d "$body" \
        -w '\n\n---\nHTTP %{http_code}  ·  %{time_total}s  ·  %{size_download}B\n'
    else
      curl -sS -X "$method" "$url" \
        -w '\n\n---\nHTTP %{http_code}  ·  %{time_total}s  ·  %{size_download}B\n'
    fi
    echo '```'
  } > "$file"
  node .zerovity/loop/lib/emit.cjs verify info "Captured API: $label -> $file"
}

# Example usage (fill in real endpoints for the story):
# capture_api "list users" GET  http://localhost:3000/api/users
# capture_api "create user" POST http://localhost:3000/api/users '{"name":"Ada"}'
```

If the story is UI-only with no API surface, skip Step 4b silently — do not
invent calls just to fill the directory.

### 4c. Logs — into `evidence/logs/`

- `tests.log` — full stdout+stderr of the final test run (`npm test`,
  `pytest`, `go test ./...`, etc. — pick per `.zerovity/stack.json`).
- If a coverage or lint summary exists (`coverage/lcov-report/index.html`,
  `playwright-report/index.html`), copy the summary file into
  `evidence/logs/` too.

### 4d. Manifest

Write `.zerovity/loop/story/evidence/EVIDENCE_MANIFEST.md` listing every
captured file grouped by subfolder with a one-line description. This file is
what the PR body and Jira comment link back to.

```bash
{
  echo "# Evidence for <KEY> — <issue title>"
  echo
  for section in web api logs; do
    dir=".zerovity/loop/story/evidence/$section"
    [ -d "$dir" ] || continue
    echo "## $section"
    (cd "$dir" && ls -1 2>/dev/null) | while read -r f; do
      [ -n "$f" ] && echo "- \`$section/$f\`"
    done
    echo
  done
} > .zerovity/loop/story/evidence/EVIDENCE_MANIFEST.md
```

## Step 5 — Commit, push, open PR

### 5a. Ensure a story branch

If we're currently on the default branch (`main` / `master`), branch off into
`zerovity/<KEY>-<slug>` before committing so the PR has a clean head. If
we're already on a feature branch, commit onto it directly.

```bash
DEFAULT_BRANCH=$(git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null \
  | sed 's@^refs/remotes/origin/@@' || echo main)
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
SLUG=$(printf '%s' "<issue title>" | tr '[:upper:]' '[:lower:]' \
  | tr -c 'a-z0-9' '-' | tr -s '-' \
  | sed 's/^-//;s/-$//' | cut -c1-40)
STORY_BRANCH="zerovity/<KEY>-$SLUG"

case "$CURRENT_BRANCH" in
  "$DEFAULT_BRANCH"|main|master)
    git switch -c "$STORY_BRANCH" 2>/dev/null || git switch "$STORY_BRANCH"
    ACTIVE_BRANCH="$STORY_BRANCH"
    ;;
  *)
    ACTIVE_BRANCH="$CURRENT_BRANCH"
    ;;
esac
```

### 5b. Commit

```bash
git status --porcelain
git add -A
git commit -m "$(cat <<EOF
<KEY>: <issue title>

Zerovity jira-story-loop: implemented and verified.

Phases: <n>/<total> verified · <k> iterations · <b> blocked
Evidence: .zerovity/loop/story/evidence/

Refs: <KEY>
EOF
)"

COMMIT_SHA=$(git rev-parse --short HEAD)
```

### 5c. Push and open PR (only if `--push`)

Skip this whole subsection if `--push` is NOT set — the local commit is the
end of Step 5.

**If `--push` is set, this step ends with an open Pull Request — never a
bare pushed branch.** A direct push with no review gate is dangerous the
moment more than one developer touches the repo, so `--push` means "push
and open a PR for review," not "push and consider it done."

Never use `--no-verify`. If a pre-commit hook fails, fix the underlying
issue, re-stage, and create a NEW commit — do NOT amend or bypass.

1. **Push the branch** with upstream tracking:
   ```bash
   git push -u origin "$ACTIVE_BRANCH"
   ```

2. **Resolve the base branch** — `--base <branch>` if given, else the
   remote's default branch:
   ```bash
   BASE_BRANCH="${EXPLICIT_BASE:-$(git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's@^refs/remotes/origin/@@')}"
   BASE_BRANCH="${BASE_BRANCH:-main}"
   ```

3. **Detect whether `gh` is installed AND authenticated**, then either
   reuse an existing open PR on this branch or create a new one:
   ```bash
   PR_URL=""
   if ! command -v gh >/dev/null 2>&1; then
     node .zerovity/loop/lib/emit.cjs verify warning \
       "gh CLI not installed — branch pushed, PR step skipped."
   elif ! gh auth status >/dev/null 2>&1; then
     node .zerovity/loop/lib/emit.cjs verify warning \
       "gh not authenticated — run 'gh auth login'. Branch pushed, PR step skipped."
   else
     PR_URL=$(gh pr view "$ACTIVE_BRANCH" --json url --jq .url 2>/dev/null || true)
     if [ -z "$PR_URL" ]; then
       JIRA_URL="<site>/browse/<KEY>"
       PR_BODY=$(cat <<EOF
   ## Jira issue

   [<KEY> — <issue title>]($JIRA_URL)

   ## What changed

   Zerovity autonomous build loop implemented and verified the acceptance
   criteria on this issue.

   - Phases: <n>/<total> verified · <k> iterations · <b> blocked
   - Commit: \`$COMMIT_SHA\` on \`$ACTIVE_BRANCH\`

   ## Evidence

   See [\`EVIDENCE_MANIFEST.md\`](./.zerovity/loop/story/evidence/EVIDENCE_MANIFEST.md).

   - Web screenshots: \`.zerovity/loop/story/evidence/web/\`
   - API responses:   \`.zerovity/loop/story/evidence/api/\`
   - Test logs:       \`.zerovity/loop/story/evidence/logs/\`

   Refs: <KEY>
   EOF
   )
       PR_URL=$(gh pr create \
         --base "$BASE_BRANCH" \
         --head "$ACTIVE_BRANCH" \
         --title "<KEY>: <issue title>" \
         --body "$PR_BODY")
     fi
     node .zerovity/loop/lib/emit.cjs verify info "PR: ${PR_URL:-<none>}"
   fi
   ```

**If PR creation fails or isn't possible (no `gh`), do NOT claim success.**
The branch is still pushed — report that plainly, with the exact manual
PR-creation step, rather than silently treating a bare push as "shipped."

Export `PR_URL` and `ACTIVE_BRANCH` so Step 6 can include them in the Jira
comment and Step 7 can print them in the final summary.

## Step 6 — Close the loop on Jira

Skip this entire step if `--dry-run-jira` is set.

### 6a. Post the evidence comment

```bash
node .zerovity/integrations/jira/cli.js comment <KEY> "$(cat <<EOF
Zerovity autonomous build complete — PR opened for review.

Result:      <verified | partial>
Phases:      <n>/<total> verified, <b> blocked
Iterations:  <k> self-correction cycles used
Pull Request: <PR_URL, or "not opened — see note below" if Step 5 couldn't create one>
Commit:      <short sha> (<branch>)
Pull request:<PR_URL if --push and PR was created, else "not pushed">
Files:       <count> changed  ·  +<add> / -<del>
Tests:       <passed>/<total> passing

Evidence:    .zerovity/loop/story/evidence/EVIDENCE_MANIFEST.md

Blockers (if any):
- Phase <id>: <last error, one-liner>

Dashboard snapshot (local): .zerovity/loop/snapshot.json
EOF
)"
```

If Step 5 could not open a PR (no `gh`), say so explicitly in the comment
instead of a PR link, and do not proceed to 6b — a human needs to open the
PR manually before this issue can be considered "in review."

### 6b. Transition the issue

This reflects **"PR opened, awaiting review"**, not final completion —
the work isn't actually done until a human reviews and merges the PR.
Look up the valid transitions for THIS issue before transitioning — Jira
transitions are workflow- and issue-instance-specific, unlike ADO's
type-level states:
```bash
node .zerovity/integrations/jira/cli.js transitions <KEY>
```
Match `--transition-to` (default `In Review`) against the returned names,
case-insensitively. Fallback in order: `In Review` → `Review` →
`In Progress` (adding a comment noting a human should verify) →
comment-only with a warning if none match. Never use `Done`/`Closed` as
the default here — those imply the PR has already been merged, which this
step cannot know.
```bash
node .zerovity/integrations/jira/cli.js transition <KEY> "<matched name>"
```
If no matching transition exists for this issue's current status, emit an
error event and post an additional comment explaining that a human needs to
move it manually — do NOT silently leave it in its old status without
saying so.

```bash
node .zerovity/loop/lib/emit.cjs verify info "Jira issue <KEY> transitioned to <status>"
```

## Step 7 — Final summary

```
[/zerovity:jira-story-loop] Complete
  Jira issue:        <KEY> — <title>
  Verified phases:   <n>/<total>
  Blocked phases:    <n>
  Iterations used:   <k>
  Commit:            <short sha> on <branch>
  Pull Request:      <PR_URL if --push and PR was created, else "not opened — see comment">
  Jira status:       <from> → <to>
  Dashboard URL:     http://127.0.0.1:<port>/
  Snapshot:          .zerovity/loop/snapshot.json
```

</process>

<safety>
- **Do not write to Jira until the loop reports success.** All Jira writes
  happen in Step 6, after the loop and the git commit succeed. Partial or
  failed loops still add a comment (Step 6a) so the issue reflects reality,
  but they do NOT transition status.
- **Never bypass git hooks.** No `--no-verify`.
- **Never invent Jira content.** Missing fields are reported as missing,
  not filled in with guesses.
- **One issue per run.**
- **Respect `--dry-run-jira`.** In dry-run mode: no comment, no transition,
  no push.
- **Never push directly to a shared branch, and never merge the PR.** This
  command's git output is always a feature branch + an open PR waiting for
  human review — it never pushes to `main`/the base branch directly, and
  it never merges, approves, or bypasses branch protection. If PR creation
  isn't possible (no `gh`), the branch stays pushed but unmerged and
  un-PR'd — report this plainly rather than treating the push as
  equivalent to a reviewed change.
- **Never handle the API token directly.** All Jira calls go through
  `.zerovity/integrations/jira/cli.js`, which reads credentials from the
  environment/`.env.zerovity` itself. Never print, log, or write the token
  value anywhere.
- **Every action emits.**
- **Escalations do not halt the loop.**
</safety>
</output>
