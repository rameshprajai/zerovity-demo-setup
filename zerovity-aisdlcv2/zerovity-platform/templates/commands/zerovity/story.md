---
name: zerovity:story
description: "Pull one PM-tool ticket (Azure DevOps or JIRA) into planning: routes by PM_TOOL in .planning/config.json, writes REQUIREMENTS.md and links the ticket in STATE.md."
argument-hint: "<ID> [--autonomous] [--append]"
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Grep
  - Glob
---

<objective>
Shared ticket-fetch layer used by both workflow styles in this platform:

- **Manual, phase-gated:** `/zerovity:story <ID>` → `/zerovity:discuss-phase` →
  `/zerovity:plan-phase` → `/zerovity:execute-phase` → `/zerovity:verify-work`
  → `/zerovity:ship`, with a human checkpoint between each step.
- **Autonomous:** `/zerovity:story <ID> --autonomous` hands straight off to
  `/zerovity:ado-story-loop` (ADO) or `/zerovity:jira-story-loop` (JIRA),
  which build, verify, and ship unattended.

Either way, this command does the same three things: fetch the ticket from
whichever PM tool is configured, write it into `.planning/REQUIREMENTS.md`
(the file `/zerovity:discuss-phase` already reads), and record the link in
`.planning/STATE.md` so later steps know which ticket this work traces back
to.

**This command never builds anything itself.** It only fetches and stages
context, then tells you what to run next.
</objective>

<preflight>

### 1. Resolve PM_TOOL

```bash
PM_TOOL=$(node -e "try{const c=require('./.planning/config.json');process.stdout.write((c.features&&c.features.pm_tool)||'')}catch(e){process.stdout.write('')}")
echo "[/zerovity:story] PM_TOOL=${PM_TOOL:-<unset>}"
```

- `ado` → continue to step 2.
- `jira` → continue to step 3.
- empty/unset → stop and tell the user: "No PM tool is configured. Run
  `node scripts/ado-setup.js` for Azure DevOps, or `node scripts/jira-setup.js`
  for Jira, and re-run this command." Do not guess.

### 2. ADO — verify the integration

```bash
if [ ! -f .zerovity/integrations/ado/cli.js ]; then
  echo "[/zerovity:story] .zerovity/integrations/ado/ is missing — re-run the Zerovity installer."
  exit 0
fi
node .zerovity/integrations/ado/setup.js || {
  echo "[/zerovity:story] Azure DevOps is not connected. Run /zerovity:ado-setup (or node scripts/ado-setup.js) first.";
  exit 0;
}
```

### 3. JIRA — verify the integration

```bash
if [ ! -f .zerovity/integrations/jira/cli.js ]; then
  echo "[/zerovity:story] .zerovity/integrations/jira/ is missing — re-run the Zerovity installer."
  exit 0
fi
node .zerovity/integrations/jira/setup.js || {
  echo "[/zerovity:story] Jira is not connected. Run /zerovity:jira-setup (or node scripts/jira-setup.js) first.";
  exit 0;
}
```

### 4. Confirm the project scaffold exists (both providers)

This command stages `.planning/REQUIREMENTS.md`, but the manual path's next
step (`/zerovity:discuss-phase <phase>`) validates its phase argument
against `.planning/ROADMAP.md` and will hard-error if that file doesn't
exist yet. Check for it before doing any work, not after:

```bash
if [ ! -f .planning/ROADMAP.md ] && [[ "$ARGUMENTS" != *"--autonomous"* ]]; then
  echo "[/zerovity:story] .planning/ROADMAP.md not found — run /zerovity:new-project first (one-time; creates the project scaffold this command and /zerovity:discuss-phase both depend on)."
  exit 0
fi
```

**Exception:** if `--autonomous` is present in `$ARGUMENTS`, this scaffold
isn't required — the follow-up `/zerovity:ado-story-loop` /
`/zerovity:jira-story-loop` keeps its own state under `.zerovity/loop/`,
independent of `.planning/`. Don't hard-block that path; just proceed
(running `/zerovity:new-project` first is still recommended for a
consistent project history, but not enforced here).
</preflight>

<arguments>
- `<ID>` — required. An ADO work item id (numeric) or a JIRA issue key
  (e.g. `PROJ-123`), matching whichever `PM_TOOL` is configured.
- `--autonomous` — after staging the ticket, immediately hand off to
  `/zerovity:ado-story-loop --work-item <ID>` (ado) or
  `/zerovity:jira-story-loop --issue <ID>` (jira) instead of stopping for a
  manual `/zerovity:discuss-phase`.
- `--append` — if `.planning/REQUIREMENTS.md` already has content, append a
  new ticket section without asking. Without this flag, ask before touching
  an existing file with content.
</arguments>

<process>

## Step 1 — Fetch the ticket

**ADO:**
```bash
node .zerovity/integrations/ado/cli.js get <ID>
```
If the returned `System.WorkItemType` is `Epic` or `Feature`, also pull its
children for fuller context:
```bash
node .zerovity/integrations/ado/cli.js hierarchy <ID>
```

**JIRA:**
```bash
node .zerovity/integrations/jira/cli.js get <ID>
```
If the returned issue type is `Epic`, also pull its children:
```bash
node .zerovity/integrations/jira/cli.js hierarchy <ID>
```
The description comes back as Atlassian Document Format (ADF) JSON —
render it to plain markdown yourself (walk `content` nodes: `text` runs
become text, `paragraph`/`bulletList`/`orderedList` map to markdown
equivalents).

If the ticket doesn't exist or the call errors, stop and report the error
verbatim — do NOT invent a placeholder ticket.

## Step 2 — Render into markdown

Build a section (not a whole document yet):

```markdown
## Ticket: <ID> — <title>

> Source: <ADO work item | JIRA issue> <ID> (<link>)
> Type: <type>  ·  State/Status: <state>  ·  Assignee: <assignee>
> Fetched: <ISO timestamp>

### Description

<description, HTML/ADF rendered to plain markdown>

### Acceptance criteria

<bullets from the AC field if present, else inferred from the description
using the same heuristic as /zerovity:story-loop and /zerovity:ado-story-loop:
lines starting with `-`, `*`, `[ ]`, `AC:`, `Given/When/Then`. If none found,
one bullet noting criteria were absent — never invent them.>

### Child items

<if a hierarchy was fetched, list child id/title/state; otherwise omit>
```

## Step 3 — Merge into `.planning/REQUIREMENTS.md`

- **File doesn't exist:** create it with this section as the entire content.
- **File exists and is empty/whitespace-only:** treat as "doesn't exist."
- **File exists with content, and `--append` was given:** append the new
  `## Ticket: <ID>` section at the end.
- **File exists with content, no `--append`:** ask the user (AskUserQuestion
  or a plain question if that tool isn't available) whether to append,
  replace, or cancel. Never silently overwrite existing requirements.

## Step 4 — Update `.planning/STATE.md`

Under **Project Reference**, set or update a single line:

```
PM ticket: <pm_tool>:<ID>   (e.g. "PM ticket: ado:12345" or "PM ticket: jira:PROJ-123")
```

**Legacy compatibility:** if STATE.md already has an old `jira_ticket:
<value>` line from a project set up before this command existed, treat that
as `pm_tool: jira, pm_ticket: <value>` — read it once, then replace it with
the unified `PM ticket: jira:<value>` line above. Do not leave both forms
present.

## Step 5 — Report and hand off

**If `--autonomous` was given:** instruct/run
`/zerovity:ado-story-loop --work-item <ID>` (ado) or
`/zerovity:jira-story-loop --issue <ID>` (jira).

**Otherwise**, print:
```
[/zerovity:story] Staged <pm_tool>:<ID> — <title>
  Requirements: .planning/REQUIREMENTS.md (updated)
  STATE.md:     PM ticket recorded

Next: /zerovity:discuss-phase <phase>   (manual, reviewed step-by-step)
  or: /zerovity:ado-story-loop --work-item <ID>    (autonomous, ADO)
  or: /zerovity:jira-story-loop --issue <ID>       (autonomous, JIRA)
```
</process>

<safety>
- Never invent ticket content. Missing fields are reported as missing, not
  filled in with guesses.
- Never overwrite `.planning/REQUIREMENTS.md` without either `--append` or
  explicit user confirmation.
- Never print, log, or persist a PAT or API token — all ADO/JIRA calls go
  through `.zerovity/integrations/{ado,jira}/cli.js`, which read
  credentials from the environment/`.env.zerovity` themselves.
- One ticket per run.
</safety>
</output>
