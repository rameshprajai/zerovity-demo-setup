# Zerovity Playbook

Pick the row that matches what you are doing, then follow that section. Everything below is a command you type in your AI coding tool (Claude Code shown; other tools use the same names, see `PLATFORMS.md`).

| I want to... | Go to |
|---|---|
| Set Zerovity up in a project | 1 |
| Build a new product, step by step | 2 |
| Add one feature to an existing codebase | 3 |
| Fix a bug or do a small task | 4 |
| Let it build on its own while I'm away | 5 |
| Turn a Jira / Azure DevOps ticket into a PR | 6 |
| Start on a codebase that already exists | 7 |
| Get an architecture document and diagram | 8 |
| Design the UI before building it | 9 |
| Keep rules enforced (security, standards) | 10 |
| Watch what the agents are doing | 11 |
| Spend fewer tokens | 12 |
| Something is wrong | 13 |

---

## 1. Set up

Run the installer in your project folder and answer the questions (tools, stack, profile, dashboard local or remote).

```
npx zerovity-platform            # interactive
```
Non-interactive example: `zerovity --claude --local --profile default --yes --console local`

- Update later: add `--update`. Remove: `--uninstall` (your own files are kept).
- Check it worked: `/zerovity:health`.
- Add a technology later: `/zerovity:add-tech`.

## 2. New product, step by step (most control)

```
/zerovity:new-project              ask questions → PROJECT, REQUIREMENTS, ROADMAP
/zerovity:well-architected-soln    architecture doc + diagram to review (section 8)
/zerovity:discuss-phase 1          settle open choices for phase 1
/zerovity:plan-phase 1             research → plans → plan check
/zerovity:execute-phase 1          agents build it, commit per task
/zerovity:verify-work 1            check it against the requirements
/zerovity:ship                     release / PR
```
Repeat from `discuss-phase` for phase 2, 3, ... Clear the chat (`/clear`) between steps; the state lives in `.planning/`.

Review points: the roadmap after `new-project`, the architecture doc, the plans before executing.

## 3. One feature in an existing codebase (spec first)

```
/zerovity:spec "user login with JWT"     write the feature spec
/zerovity:spec-review <id>               check completeness and rules
/zerovity:plan-spec <id>                 implementation plan
/zerovity:tasks-from-spec <id>           turn the plan into tasks
/zerovity:execute-phase                  build
/zerovity:review                         code review of the changes
```
You approve the spec and the plan; everything after that is mechanical.

## 4. Small task or bug fix

```
/zerovity:quick "fix the date shown on card 3"
```
Not sure which command fits? `/zerovity:do "<what you want>"` picks one.
Want a different level of control for any task:

| You want | Use |
|---|---|
| Approve every step | `/zerovity:do-mode2 <task>` |
| Parallel work, review at each wave | `/zerovity:do-mode3 <task>` |
| Full autopilot (needs good tests) | `/zerovity:do-mode4 <task>` |

## 5. Build autonomously

Write what you want in `.planning/REQUIREMENTS.md` (template: `.zerovity/loop/REQUIREMENTS_TEMPLATE.md`), then:

```
/zerovity:loop
```
It freezes the spec, builds phase by phase, verifies, fixes its own failures, and shows progress on the **loop dashboard** (opens in your browser; `--no-dashboard` to skip). Add screenshot evidence once with `/zerovity:bootstrap-e2e`.

Use it when the requirements are clear and you have tests. Skim `snapshot.json` or the dashboard afterwards; review the result before merging.

## 6. Ticket to pull request

One-time setup: `/zerovity:jira-setup` or `/zerovity:ado-setup` (credentials go in environment variables, never in files).

| Tracker | Autonomous | Step by step |
|---|---|---|
| Jira (REST) | `/zerovity:jira-story-loop --issue KEY-123 --push` | `/zerovity:story KEY-123` then section 2 |
| Jira (MCP) | `/zerovity:story-loop` | same |
| Azure DevOps | `/zerovity:ado-story-loop` | same |

The loop builds, commits to a story branch, opens a PR and comments evidence back on the ticket. Use `--dry-run-jira` first to see what it would do.

## 7. Existing codebase

```
/zerovity:onboard-codebase     install + analyse what is there
/zerovity:map-codebase         map structure, conventions, risks
/zerovity:learn --all          learn patterns, architecture, policies
/zerovity:fine-tune            push what it learned into all your tools' configs
/zerovity:constitution create  write down the project rules
```
Then use section 3 or 4 for the work itself. The knowledge graph (`/zerovity:knowledge-graph`) answers "what breaks if I change this file?" and refreshes after commits.

Put policy and architecture documents in `.zerovity/inputs/` and run `/zerovity:learn --mandates`.

## 8. Architecture document and diagram

```
/zerovity:well-architected-soln
```
Produces `docs/architecture/ARCHITECTURE.md` (components, flows, six-pillar assessment, risks, open questions) and `docs/architecture/architecture.drawio` (open in app.diagrams.net). Every statement is marked Decided, Inferred or Proposed.

Review, write notes under "Review notes", record decisions with `/zerovity:adr new "<title>"`, and re-run after changes. It never accepts decisions for you.

ADRs: `/zerovity:adr list`, `/zerovity:adr check` (is my diff against an accepted ADR?).

## 9. UI first

```
/zerovity:sketch "kanban board, dark/light theme"    several HTML mockups to compare
/zerovity:sketch-wrap-up                             keep the winner as project guidance
/zerovity:plan-phase 2 --skip-research               planner picks the sketch up automatically
/zerovity:execute-phase 2
/zerovity:ui-review 2                                audit the built UI
```
For behaviour you cannot see in a mockup, use `/zerovity:spike` then `/zerovity:spike-wrap-up`. For a full UI contract on a UI-heavy phase use `/zerovity:ui-phase N` (costs more).

## 10. Rules that stay enforced

- **Constitution** (`/zerovity:constitution`): the project's principles.
- **Invariants** (`/zerovity:invariant-catalog`): machine-checked rules, run on every edit by hooks (Claude Code, Cursor, Kiro) or at execute time (other tools). Check everything: `/zerovity:invariant-check`; in CI: `--ci`.
- **Secrets**: commits and writes containing keys are blocked.
- **Governance**: `/zerovity:governance-check`, `/zerovity:maturity-gate`, `/zerovity:audit-report`.

## 11. Watch it work

- **Agent Console** (agents, skills, phases, models, tokens, one tab per session). Local by default; for a team or several machines choose *remote* at install, run `zerovity-console` on one box, and point everyone at it. See `PLATFORMS.md`.
- **Loop dashboard**: separate, only for `/zerovity:loop` and the story loops.
- Tokens and models show only where the tool reports them (Claude Code, OpenCode); other tools show "not reported".

## 12. Spend fewer tokens

| Do this | Effect |
|---|---|
| `node .zerovity/hooks/lib/models.cjs set planner sonnet` (or `set-profile budget`) | cheaper model for planning |
| `plan-phase N --skip-research` when the stack is decided | skips the biggest research pass |
| `plan-phase N --skip-ui` when the UI is simple | skips the UI-spec agents |
| `node .zerovity/engine/bin/zerovity-tools.cjs config-set workflow.pattern_mapper false` | one fewer agent per plan |
| `/zerovity:settings` | change toggles and model profile interactively |
| keep phases small (2-4 plans) | the plan check re-reads every plan |
| `/clear` between commands | state is on disk, not in chat |

## 13. Troubleshooting

| Symptom | Try |
|---|---|
| Commands missing | `/zerovity:health`; rerun the installer with `--update` |
| Hooks not firing after an update | rerun the installer with `--update`; restart the tool |
| Dashboard empty | it shows live data only; start a `/zerovity:*` command. `?demo=1` shows a labelled sample |
| Remote dashboard shows nothing | check `.zerovity/console.json` URL and token; events are queued locally and sent when the hub is reachable |
| Skills never appear | agents record a skill when they read its SKILL.md; update the install so the hook is present |
| Want it gone | `zerovity --uninstall` (add `--purge` to also remove authored `.zerovity/` content) |

Full command list: `/zerovity:help`. Per-tool details: `PLATFORMS.md`. Token design: `tokendoc.md`.
