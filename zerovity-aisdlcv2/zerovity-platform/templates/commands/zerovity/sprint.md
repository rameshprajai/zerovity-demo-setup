---
name: zerovity:sprint
description: "List the current sprint's work items (Epic → Feature/Story) from whichever PM tool is configured, and suggest which one to pull next with /zerovity:story."
argument-hint: "[PROJECT] [--iteration <name-or-path>] [--team <name>] [--board <name>]"
allowed-tools:
  - Read
  - Bash
---

<objective>
Give a sprint-planning overview: what's in the current sprint/iteration
right now, across the Epic → Feature/Story hierarchy, without pulling any
single ticket into planning yet. Pairs with `/zerovity:story <ID>` — run
`sprint` first to see the board, then `story` on whichever item you're
starting.

**Does not require `/zerovity:new-project` to have run.** This command is
read-only against the PM tool and never touches `.planning/`, so it works
right after `node scripts/ado-setup.js` / `node scripts/jira-setup.js`. The
canonical order for a fresh project is still: install Zerovity → run the
relevant setup wizard → `/zerovity:new-project` → `/zerovity:sprint` /
`/zerovity:story` — but running `sprint` a step early to see what's on the
board before scaffolding the project is harmless.

**`[PROJECT]` is optional for both providers**, since both setup wizards
save a default project. Passing it anyway overrides that default for this
one call (useful for checking a different project's sprint without
reconfiguring).
</objective>

<preflight>
Resolve `PM_TOOL` exactly as `/zerovity:story` does:

```bash
PM_TOOL=$(node -e "try{const c=require('./.planning/config.json');process.stdout.write((c.features&&c.features.pm_tool)||'')}catch(e){process.stdout.write('')}")
```

- `ado` → verify `.zerovity/integrations/ado/cli.js` exists and
  `node .zerovity/integrations/ado/setup.js` succeeds, same as `/zerovity:story`.
- `jira` → verify `.zerovity/integrations/jira/cli.js` exists and
  `node .zerovity/integrations/jira/setup.js` succeeds, same as `/zerovity:story`.
- empty/unset → stop, same message as `/zerovity:story`.
</preflight>

<arguments>
- `[PROJECT]` — optional for both providers; overrides the project saved by
  the setup wizard (`ZEROVITY_ADO_PROJECT` / `ZEROVITY_JIRA_PROJECT`) for
  this call only.
- `--iteration <name-or-path>` — **ADO only.** Explicit iteration to query
  instead of the team's current (`@CurrentIteration`) sprint. Accepts either
  a full path (`MyProject\Sprint 4`) or just the sprint name.
- `--team <name>` — **ADO only.** Which team's current iteration to use,
  when a project has multiple teams. Defaults to the team detected/saved by
  `node scripts/ado-setup.js`.
- `--board <name>` — **JIRA only.** Which Agile board's current sprint to
  use, when a project has multiple boards. Defaults to the board
  detected/saved by `node scripts/jira-setup.js`.
</arguments>

<process>

## Step 1a — ADO: fetch the sprint

```bash
node .zerovity/integrations/ado/cli.js sprint [--team "<team>"] [--iteration "<path>"]
```

Returns `{ iterationPath, items: [{id, title, state, type}, ...] }`. For
each `Epic`/`Feature` in the result, optionally fetch its hierarchy for
richer grouping:

```bash
node .zerovity/integrations/ado/cli.js hierarchy <id> --depth 3
```

(Best-effort — if this errors for a specific id, fall back to the flat list
entry for that item rather than failing the whole command.)

## Step 1b — JIRA: fetch the sprint

```bash
node .zerovity/integrations/jira/cli.js sprint [--board "<board>"] [--name "<sprint name>"]
```

Returns `{ board, sprint, items: [{key, title, status, type, priority, parentKey}, ...] }`.
If `[PROJECT]` was given as an override, note it in the summary heading, but
the underlying board lookup is still driven by `ZEROVITY_JIRA_PROJECT`
unless you also pass `--board` explicitly (the CLI resolves boards by
project, not by an ad-hoc project override — mention this limitation to the
user if they pass `[PROJECT]` expecting it to change the board).

For items with a `parentKey` (children of an Epic not itself in the
sprint), optionally fetch the Epic's title for grouping via
`node .zerovity/integrations/jira/cli.js get <parentKey>` — best-effort,
fall back to a flat list entry if this errors.

## Step 2 — Render the summary

Group by hierarchy level (Epic → Feature → User Story → Task/Bug) where the
data supports it; otherwise present a flat, priority-ordered table. Example:

```
[/zerovity:sprint] <iteration name / "Sprint scope: PROJECT">

Epic: <id> — <title> [<state>]
  Feature: <id> — <title> [<state>]
    Story: <id> — <title> [<state>]
    Story: <id> — <title> [<state>]
  Feature: <id> — <title> [<state>]

Ungrouped:
  Task: <id> — <title> [<state>]

Total: <n> items — <k> not started, <m> in progress, <j> done
```

## Step 3 — Suggest next action

```
Next: /zerovity:story <ID> to pull one of these into planning
  or: /zerovity:story <ID> --autonomous to build it end-to-end unattended
```

Pick a reasonable default suggestion (highest-priority not-started story)
but do not act on it — this command only lists, `/zerovity:story` fetches.
</process>

<safety>
- Read-only. This command never writes to the PM tool, never modifies
  `.planning/REQUIREMENTS.md` or `STATE.md`, and never transitions or
  comments on anything.
- Never print, log, or persist credentials.
</safety>
</output>
