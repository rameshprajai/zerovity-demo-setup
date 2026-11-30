# Event emission — the contract every /zerovity:* slash command follows

Zerovity ships a local **Agent Console** dashboard (`.zerovity/console/index.html`) served by a zero-dep Node server (`.zerovity/console/server.js`). It renders, in real time:

- **Architecture** — components, edges, per-node state (planned → scaffolded → built → verified / rework)
- **Agent lanes** — Planner / Executor / Verifier — current activity + counters
- **Phases** — PLAN · SCAFFOLD · BUILD · INTEGRATE · VERIFY · SHIP
- **Task board** — every task with id and status
- **Event stream** — chronological log of every notable action

The console reads `.zerovity/events.jsonl` (JSONL, append-only) and receives it live over Server-Sent Events (SSE). **Every `/zerovity:*` slash command is expected to emit events** so this dashboard is a truthful, current view of what the harness is doing.

## The one tool you use

Every emission is a single shell call to the shared emitter:

```bash
node .zerovity/hooks/lib/emit-event.cjs [flags]
```

It appends one JSON line to `.zerovity/events.jsonl`, the single source of truth. The console server tails that file and streams it to the dashboard (nothing is pushed to it), so an event shows up within a moment of being written. If the console is down, the JSONL still receives every event and the dashboard catches up when it is reopened.

## Event shape

```json
{
  "t":         <seconds since run start; optional>,
  "ts":        "<ISO timestamp; auto-added>",
  "agent":     "zerovity-planner" | "zerovity-executor" | "zerovity-verifier" | "zerovity-orchestrator" | "zerovity-<domain>",
  "type":      "phase" | "task" | "component" | "edge" | "layout" | "log",
  "phase":     "PLAN" | "SCAFFOLD" | "BUILD" | "INTEGRATE" | "VERIFY" | "SHIP",
  "task":      "T-014",
  "status":    "queued" | "running" | "done" | "failed",
  "component": "svc-ocr",
  "state":     "planned" | "scaffolded" | "built" | "verified" | "rework",
  "from":      "svc-ocr",
  "to":        "svc-case",
  "title":     "OCR classify pipeline",
  "detail":    "12 tests green",
  "source":    "/zerovity:<command>"
}
```

Only send the fields relevant to the event `type`. `agent`, `type`, `source`, and `title` are the practical minimum for a log event.

## The minimum every slash command emits

1. **On start** — one `log` event with `status:"running"` and `title:"<command> started"`.
2. **On every meaningful component or task transition** — a `component` event with `state=…` or a `task` event with `status=…`.
3. **On phase transitions** — a `phase` event with the new `phase`.
4. **On completion** — one `log` event with `status:"done"` and a clear closing `title`.

If your command is doing broad work with no clear component boundary (e.g. `/zerovity:health`), emit at least a start log and a done log with a summary in `detail`.

## Envelope added automatically (v2)

The emitter stamps every event, so you never set these by hand: `id` (dedupe key), `ts`, `session` (one dashboard tab per session; from `--session`, `ZEROVITY_SESSION_ID`, or `.zerovity/session.json`), `project`, `host`, `platform`.

Optional fields you may pass: `--model <id>`, `--tokens-in/--tokens-out/--cache-read/--cache-write <n>`, `--skill <name>`.

Extra event types, mostly emitted by hooks and the engine rather than by commands: `agent` (subagent running/done/failed, with model, tokens, duration), `skill`, `usage` (cumulative per-model token totals), `session` (running/ended), `roadmap`, `plan`, `commit`, `gate` (secret-scan / invariants: passed/warn/blocked), `attention` (a human is needed: open/resolved).

Claude Code hooks, the OpenCode plugin and the engine (`zerovity-tools.cjs init|state|phase|commit`) emit these automatically, so slash commands only need the minimum below. Token and model data appear only where the tool exposes them; the dashboard says "not reported" otherwise.

## Local vs remote dashboard

`.zerovity/console.json` holds `{mode: local|remote|off, url}`; the token lives in `.zerovity/console.secret` (git-excluded). The installer asks, or use `--console local|remote|off --console-url <host[:port]> --console-token <secret>`.

- **local** - `/zerovity:*` start a console on localhost that tails `.zerovity/events.jsonl`.
- **remote** - events are still written locally, then pushed to a shared hub (at-least-once, deduped by `id`; a hub that is down never blocks an agent). Run the hub with `npx zerovity-console` (or `node server.js --hub --host 0.0.0.0 --token <secret>`); it refuses to listen on the network without a token. Open `http://<hub>:8787/#token=<secret>`.
- **off** - headless, no dashboard.

## Canonical calls

```bash
# Start
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-orchestrator" --type "log" --status "running" \
  --source "/zerovity:<cmd>" \
  --title "<cmd> started" --detail "<one-line context>"

# Phase transition
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-orchestrator" --type "phase" --phase "BUILD" \
  --source "/zerovity:<cmd>"

# Component update
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-executor" --type "component" \
  --component "svc-ocr" --state "built" \
  --source "/zerovity:<cmd>" \
  --title "OCR service" --detail "unit tests green"

# Task update
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-executor" --type "task" \
  --task "T-014" --status "done" \
  --source "/zerovity:<cmd>" \
  --title "wire OCR → CaseEngine"

# Completion
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-orchestrator" --type "log" --status "done" \
  --source "/zerovity:<cmd>" \
  --title "<cmd> complete" --detail "<summary>"
```

## Where the console is booted

`/zerovity:new-project` starts the console with `node .zerovity/hooks/hook-runner.js console --open` (port 8787, or the next free one; override with `--console-port`) and opens `http://localhost:<port>/?sse=/events` - the **live** view of this project's events. A page opened without `?sse=` on localhost also defaults to live; the scripted demo only runs at `?demo=1`. To start the console manually at any other time:

```bash
node .zerovity/console/server.js --open
```

## Automatic events (hook-driven)

Even if a command author forgets to instrument its process, three Claude Code hooks — `command-events-prompt`, `command-events-tool-pre`, and `command-events-tool-post` (see `.claude/settings.json` after install) — emit start/finish events for every `/zerovity:*` user prompt and every `Task` subagent invocation. So the console **never goes dark**. The domain-specific events above are what make the dashboard *useful*, not what makes it *alive*.

## The APPLICATION architecture — `layout` event

The console's architecture panel shows the **target application** being built, not Zerovity's own workflow. It is populated by exactly one kind of event: `type:"layout"`.

Emit it **once**, after requirements are known and the app's real components can be enumerated. Layers should be a subset of: `Frontend`, `Backend`, `Services`, `Data`, `Integrations`. Node ids are lowercase-kebab, prefixed by layer (`fe-`, `be-`, `svc-`, `d-`, `ext-`). Set `appName` so the header shows the project name. Example:

```bash
node .zerovity/hooks/lib/emit-event.cjs --json '{
  "type":"layout","agent":"zerovity-planner","appName":"acme-todo",
  "layers":[
    {"name":"Frontend","nodes":[["fe-app","App shell"],["fe-list","Todo list"]]},
    {"name":"Backend","nodes":[["be-api","Todo API"]]},
    {"name":"Data","nodes":[["d-pg","Postgres"]]}
  ],
  "edges":[["fe-app","be-api"],["fe-list","be-api"],["be-api","d-pg"]]
}'
```

After the layout, every subsequent `component` event with `state:"planned|scaffolded|built|verified|rework"` updates that node's fill on the diagram, and `edge` events light the connection. See `/zerovity:new-project`'s Step 2 for the reference wiring.

**Never** emit a layout that describes Zerovity's own workflow (planner/executor/verifier, plan/scaffold/build stages, harness components). Those live in the *agent lanes* and *phase strip* — not in the architecture panel.

## Heartbeats — keeping the agent lanes alive

The dashboard dims any agent lane that has been silent for **30 seconds** (`STALE_MS` in the console). Long-running work (subagent invocations, big edits, tests) must emit a heartbeat every 20–30s so the lane stays live and shows the current activity:

```bash
node .zerovity/hooks/lib/emit-event.cjs --heartbeat \
  --agent "zerovity-planner" --status "running" \
  --title "questioning · dependency analysis on 12 tasks"
```

`--heartbeat` is a lightweight `log` event — no phase/component/task fields required, just an updated `title` that describes what you are doing *right now*. Use verbs: "analyzing", "scaffolding", "verifying", "reviewing".

### Cadence per lane

- **Planner** — heartbeat on every questioning turn, every research pass, every plan revision. Emit `component` (planning artifact) events at each milestone. Emit `task` events (`status:"queued"`) for every task written to ROADMAP/PLAN.
- **Executor** — heartbeat on every Write/Edit; emit `task` events transitioning `queued → running → done`; emit `component` events transitioning `planned → scaffolded → built` for the app node the task touches; emit an `edge` event when integrating two components.
- **Verifier** — heartbeat while running checks; emit `component` with `state:"verified"` or `state:"rework"` for each node checked; emit `task` `status:"done"` or `status:"failed"` matching the executor's task ids.

If the underlying tool doesn't naturally yield control (e.g. a long Bash), fire a heartbeat before the blocking call and another after it. Never let a lane sit silent for a phase's worth of work.

## Run boundaries — `--new-run`

Every fresh engagement should start with a run rotation so old events don't pollute the dashboard:

```bash
node .zerovity/hooks/lib/emit-event.cjs --new-run
```

This archives the current `events.jsonl` to `events-<runid>.jsonl`, resets the run start timestamp (so `t` is seconds since *this* run), and starts a new empty stream. `/zerovity:new-project` does this in Step 0.

## Failure mode

If `emit-event.cjs` fails (typo in JSON, disk full, permissions), it prints to stderr and continues — never let event emission block real work. The console will just show fewer updates.
