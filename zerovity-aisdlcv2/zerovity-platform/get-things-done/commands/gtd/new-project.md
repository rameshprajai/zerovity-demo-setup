---
name: zerovity:new-project
description: Initialize a new project with deep context gathering and PROJECT.md. Also launches the live Zerovity Agent Console dashboard and streams every subsequent /zerovity:* slash command's events to it.
argument-hint: "[--auto] [--no-console] [--console-port <n>]"
allowed-tools:
  - Read
  - Bash
  - Write
  - Task
  - AskUserQuestion
---
<context>
**Flags:**
- `--auto` — Automatic mode. After config questions, runs research → requirements → roadmap without further interaction. Expects idea document via @ reference.
- `--no-console` — Skip launching the live agent console dashboard.
- `--console-port <n>` — Override the console port (default 8787, env `ZEROVITY_CONSOLE_PORT`).
</context>

<objective>
Initialize a new project through the unified flow: questioning → research (optional) → requirements → roadmap. As the very first step, boot the Zerovity Agent Console so the user watches architecture, agents, phase progression, task board, and event stream in real time from `http://localhost:8787/`.

**Creates:**
- `.planning/PROJECT.md` — project context
- `.planning/config.json` — workflow preferences
- `.planning/research/` — domain research (optional)
- `.planning/REQUIREMENTS.md` — scoped requirements
- `.planning/ROADMAP.md` — phase structure
- `.planning/STATE.md` — project memory
- `.zerovity/events.jsonl` — live event stream feeding the console

**After this command:** Run `/zerovity:plan-phase 1` to start execution.
</objective>

<execution_context>
@~/.claude/get-things-done/workflows/new-project.md
@~/.claude/get-things-done/references/questioning.md
@~/.claude/get-things-done/references/ui-brand.md
@~/.claude/get-things-done/references/event-emission.md
@~/.claude/get-things-done/templates/project.md
@~/.claude/get-things-done/templates/requirements.md
@.zerovity/hooks/lib/emit-event.cjs
@.zerovity/console/server.js
</execution_context>

<process>

## Step 0 — Launch the live Agent Console (unless --no-console)

Resolve the port: `--console-port` flag > `$ZEROVITY_CONSOLE_PORT` > `8787`.

From the project root, run this ONE command (it works the same in PowerShell, cmd and POSIX shells, and is safe to repeat):

```bash
node .zerovity/hooks/hook-runner.js console --open --port ${PORT}
```

It archives the previous event stream and starts a fresh run, starts the console server in the background if it is not already answering, waits until it responds, records the port so later `emit-event.cjs` calls reach it automatically (no environment variable needed), opens the browser, and prints the URL.

- If it prints `Console runtime not installed` or `Console did not start`, say so in one line and continue — the workflow works headless, and events are still recorded in `.zerovity/events.jsonl`.
- Do not conclude the console is unavailable just because this is not Claude Code: `.zerovity/hooks/lib/emit-event.cjs` and `.zerovity/console/` are installed for every platform. Run the command and report what it actually prints.

Then emit the run-start event. **Do NOT emit an application `layout` yet — you don't know the app's architecture until Step 1 gathers requirements.** The dashboard will show its empty-state placeholder ("awaiting /zerovity:new-project to declare your application architecture") until Step 2 emits the real layout.

```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-orchestrator" --type "phase" --phase "PLAN" \
  --source "/zerovity:new-project" \
  --title "new project · console live" --detail "port=${PORT} · gathering requirements"
```

Print to the user:
```
Zerovity Agent Console live at http://localhost:${PORT}/
The architecture panel is empty right now — it will populate once we know what you're building.
Watch agents, phase progression, task board, and event stream update as this workflow runs.
```

## Step 1 — Gather the project's actual shape (questioning → research → requirements)

**Before asking anything, read `.zerovity/stack.json`** (and `.kiro/steering/tech-stack.md` or the equivalent project-context file if present). The frontend, backend, database, infrastructure, testing and mobile choices recorded there were made during installation: treat them as decided, state them back in one line, and do NOT ask the user to choose a tech stack again. Only ask about a stack area that `.zerovity/stack.json` leaves empty. Use the recorded versions exactly ("do not use features from newer versions").

Execute the questioning / research / requirements steps of `@~/.claude/get-things-done/workflows/new-project.md`.

While that runs, **emit a planner heartbeat every 20–30 seconds** so the dashboard's Planner lane stays alive and shows what you're doing right now. The lane goes stale after 30s of silence.

```bash
node .zerovity/hooks/lib/emit-event.cjs --heartbeat \
  --agent "zerovity-planner" --status "running" \
  --source "/zerovity:new-project" \
  --title "questioning · discovering requirements"
```

Around each meaningful milestone, emit a discrete event. Component ids at this stage are the *planning artifacts*, not the app itself:

| Workflow milestone                        | Emit component            | State         |
|-------------------------------------------|---------------------------|---------------|
| Config questions answered                 | `plan-config`             | `built`       |
| Idea/research doc read                    | `plan-research`           | `built`       |
| PROJECT.md written                        | `plan-project`            | `built`       |
| REQUIREMENTS.md written                   | `plan-requirements`       | `verified`    |

## Step 2 — Declare the APPLICATION architecture (the layout event that matters)

Once REQUIREMENTS.md is written, you know what the user is building. Extract the target application's real components from the requirements + the detected/declared tech stack in `.zerovity/stack.json`, then emit a **single `layout` event** with the app's real architecture. The dashboard replaces its empty-state placeholder with this.

Group components into these layers (only include layers the app actually has):
- **Frontend** — pages, key components, state stores, auth surfaces
- **Backend** — API services, endpoints, background workers, schedulers
- **Services** — domain services / bounded contexts / integrations behind the API
- **Data** — databases, caches, blob/document stores, message brokers
- **Integrations** — external systems, payment providers, LLM/AI, third-party APIs

Emission (JSON body — customize `appName`, layers, edges to THIS project's real architecture):

```bash
node .zerovity/hooks/lib/emit-event.cjs --json '{
  "type":"layout",
  "agent":"zerovity-planner",
  "source":"/zerovity:new-project",
  "appName":"<the-users-project-name-here>",
  "layers":[
    {"name":"Frontend",     "nodes":[["fe-app","<app-shell>"],["fe-auth","<auth ui>"],["fe-<x>","<primary feature>"]]},
    {"name":"Backend",      "nodes":[["be-api","<api svc>"],["be-worker","<worker>"]]},
    {"name":"Services",     "nodes":[["svc-<x>","<domain service>"]]},
    {"name":"Data",         "nodes":[["d-primary","<primary db>"],["d-cache","<cache>"]]},
    {"name":"Integrations", "nodes":[["ext-<x>","<external system>"]]}
  ],
  "edges":[
    ["fe-app","be-api"],["fe-auth","be-api"],
    ["be-api","svc-<x>"],["svc-<x>","d-primary"],
    ["be-api","d-cache"],["be-worker","ext-<x>"]
  ]
}'
```

**Rules for this event:**
- The values must reflect THIS project's actual components, not a boilerplate. If the stack has no cache, no Data node named "cache."
- Every edge's `from` and `to` must be a defined node id.
- Component ids are lowercase-kebab, prefixed by layer (`fe-`, `be-`, `svc-`, `d-`, `ext-`).
- Keep it under ~20 nodes at this stage. Detail is added as tasks execute.

Immediately after, emit `component` events with `state:"planned"` for every node so the dashboard shows them planned (dim borders) not verified:

```bash
for id in fe-app fe-auth be-api svc-x d-primary; do
  node .zerovity/hooks/lib/emit-event.cjs \
    --agent "zerovity-planner" --type "component" \
    --component "$id" --state "planned" \
    --source "/zerovity:new-project"
done
```

## Step 3 — Roadmap + tasks (Planner heartbeats + task events)

Run the roadmap step of the workflow. Emit a `task` event for every task the planner writes into ROADMAP.md, and continue heartbeating the Planner lane:

```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-planner" --type "task" \
  --task "T-001" --status "queued" \
  --title "scaffold <component>" \
  --component "<component-id>" \
  --source "/zerovity:new-project"
```

Emit `phase` events as the workflow progresses (`PLAN` → `SCAFFOLD` when phase 1 begins, etc.).

## Step 4 — Final event

At the end of the workflow, emit:

```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-orchestrator" --type "log" --status "done" \
  --phase "PLAN" \
  --source "/zerovity:new-project" \
  --title "new-project workflow complete" \
  --detail "run /zerovity:plan-phase 1 to start execution"
```

The dashboard remains live for the rest of the engagement. Every subsequent `/zerovity:*` command surfaces its events there via the shared `.zerovity/hooks/lib/emit-event.cjs` emitter — see `@~/.claude/get-things-done/references/event-emission.md` for the contract each command follows.

## Platform note

- On **Claude Code**, three hooks (`command-events-*`) also fire automatically for every user prompt and Task/agent invocation, so the console still shows a heartbeat even for commands that forget to instrument themselves.
- On **Cursor / Copilot / Codex / OpenCode / Gemini / Antigravity**, there are no equivalent harness-level hooks — those platforms rely on each command's `<process>` explicitly calling `emit-event.cjs`. All `/zerovity:*` commands generated from `templates/commands/zerovity/*.md` include the required emission calls; if a locally-authored command forgets, the console will simply show fewer entries for that command.

</process>
