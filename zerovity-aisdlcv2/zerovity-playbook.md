# Zerovity Playbook

How to use the Zerovity harness day-to-day — commands, agents, skills, hooks, and the recipes that stitch them together. Grounded in what actually ships in `zerovity-platform/templates/` and `zerovity-platform/get-things-done/`, not aspirational.

---

## 1. Ten-second orientation

Zerovity gives you three concentric layers:

- **Enterprise commands** (`/zerovity:*`) — orchestrate whole workflows (plan/execute/verify/ship, governance, learning, invariants, dashboard).
- **Agents** — specialists the commands spawn (planner, executor, verifier, code-reviewer, security-reviewer, e2e-runner, …).
- **Skills** — stack-filtered patterns each agent loads on-demand (react, python-tdd, spring-security, etc.).
- **Hooks** — deterministic guards that fire on every session and every tool call (audit trail, secret scanner, invariant check, command events).

Everything is filtered by `.zerovity/stack.json` at install time — only components that match your stack land on disk, and every agent's "Active skills" section is generated from that filtered set.

---

## 2. Quick start — the six flows you'll use most

| Situation | Command chain |
|---|---|
| **Start a new project (greenfield)** | `/zerovity:new-project` → `/zerovity:plan-phase 1` → `/zerovity:execute-phase 1` → `/zerovity:verify-work` |
| **Onboard to an existing codebase (brownfield)** | `/zerovity:onboard-codebase` → `/zerovity:map-codebase` → `/zerovity:fine-tune` → `/zerovity:new-project` |
| **Add a feature to an existing project** | `/zerovity:spec "feature name"` → `/zerovity:tasks-from-spec` → `/zerovity:execute-phase` → `/zerovity:verify-work` |
| **Autonomous end-to-end with dashboard** | `/zerovity:loop` (needs `REQUIREMENTS.md`) |
| **Debug or run a small change fast** | `/zerovity:do "<task>"` (auto-routes) or `/zerovity:do-mode2` (interactive) |
| **Check state / progress** | `/zerovity:health`, `/zerovity:progress`, `/zerovity:audit-report` |

---

## 3. Command reference by workflow phase

### 3.1 Init & governance (run once per project)

| Command | What it does |
|---|---|
| `/zerovity:init-client` | Set up client profile — compliance frameworks, maturity level, review gates. Written to `.planning/config.json`. |
| `/zerovity:switch-client` | Change the active profile mid-engagement. |
| `/zerovity:constitution` | Author or edit the project's non-negotiables (referenced by every subsequent plan). |
| `/zerovity:add-tech` | Add a new technology mid-engagement — re-runs stack detection, installs delta skills/agents/rules. |
| `/zerovity:plugin` | Manage optional plugins (SDLC extensions). |

### 3.2 Discovery (brownfield)

| Command | What it does |
|---|---|
| `/zerovity:onboard-codebase` | Build the knowledge graph via `scripts/build-knowledge-graph.js`. Produces `.zerovity/knowledge/graph.json` + `GRAPH_REPORT.md`. |
| `/zerovity:map-codebase` | Deep-map the codebase — spawns 5 parallel mapper agents to produce `.planning/codebase/{STACK, INTEGRATIONS, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, CONCERNS, FLOWS}.md`. Also builds the knowledge graph at the end (recent fix). |
| `/zerovity:learn` | Learn code patterns from the codebase. |
| `/zerovity:learn-arch` | Extract architecture-level knowledge into `.zerovity/knowledge/architecture.md`. |
| `/zerovity:fine-tune` | Read docs (ADRs, design patterns, error-handling, security, api-patterns) and fold into installed skills + platform configs. Emits "context and harness updated successfully". |
| `/zerovity:knowledge-graph` | Query or rebuild the knowledge graph. |
| `/zerovity:knowledge-sync` | Push learned knowledge across every installed platform (Claude / Cursor / Copilot / …). |
| `/zerovity:understand-anything` (+ `-chat`, `-dashboard`, `-diff`, `-domain`, `-explain`, `-knowledge`, `-onboard`) | Multi-modal codebase understanding — turns code into a queryable knowledge system. |

### 3.3 Plan

| Command | What it does |
|---|---|
| `/zerovity:new-project` | Kick off a greenfield project. Questioning → optional research → `REQUIREMENTS.md` → `ROADMAP.md`. Also boots the live agent console dashboard at `http://localhost:8787/`. |
| `/zerovity:spec "feature"` | Author a new feature spec under `specs/`. |
| `/zerovity:spec-review` | Review a spec for gaps/ambiguity. |
| `/zerovity:plan-spec <id>` | Turn a spec into a phase plan. |
| `/zerovity:tasks-from-spec` | Decompose a spec into task list. |
| `/zerovity:plan-phase <N>` | Plan the next phase in `.planning/ROADMAP.md`. Uses the knowledge graph if present for dependency-aware task ordering. |
| `/zerovity:adr` | Author an Architecture Decision Record. |

### 3.4 Build (execute)

| Command | What it does |
|---|---|
| `/zerovity:execute-phase <N>` | Execute all plans in phase N. Spawns `zerovity-executor` per plan in waves. Runs blast-radius scan before dispatch, refreshes graph per plan and at phase end. |
| `/zerovity:do "<task>"` | **Mode 1** — auto-dispatch to the right command. |
| `/zerovity:do-mode2 "<task>"` | **Mode 2** — human-driven, gate at each step. |
| `/zerovity:do-mode3 "<task>"` | **Mode 3** — orchestrated waves with human review boundaries. |
| `/zerovity:do-mode4 "<task>"` | **Mode 4** — autonomous. Plans, executes, verifies, commits without checkpoints. |
| `/zerovity:loop` | Full autonomous end-to-end from `REQUIREMENTS.md` with live browser dashboard and self-improve at the end. |
| `/zerovity:story-loop` | Story-scoped variant of loop with UI screenshot evidence via Playwright. |
| `/zerovity:bootstrap-e2e` | Install Playwright + Chromium + config + smoke spec for the current project. |

### 3.5 Verify

| Command | What it does |
|---|---|
| `/zerovity:verify-work` | Goal-backward verification for the current phase. Spawns `zerovity-verifier`. Checks the codebase actually delivers what the phase promised. |
| `/zerovity:invariant-catalog` | Author the invariant catalog (MUST/MUST-NOT rules) from mandates + security + api-patterns docs. |
| `/zerovity:invariant-check` | Run the catalog against the current diff. Also runs automatically via hook on every Write/Edit. |
| `/zerovity:governance-check` | Full governance audit — profile-mandated review gates. |
| `/zerovity:maturity-gate` | Refuse to advance the phase until named humans have signed off in the audit trail. |
| `/zerovity:audit-report` | Reconstruct any past run from `events.jsonl` + `audit.jsonl`. |
| `/zerovity:health` | Show current project state, active phase, blocking issues. |

### 3.6 Utility & ops

| Command | What it does |
|---|---|
| `/zerovity:help` | Full command reference. |
| `/zerovity:add-tech` | Add a tech (retrofits skills/agents for the new one). |
| `/zerovity:switch-client` | Change active client profile. |

### 3.7 GTD workflow commands (project management)

Vendored from the workflow engine. Available on Claude Code as `/zerovity:*` aliases in the raep-run skill. Most-used:

- **Project lifecycle**: `new-project`, `new-milestone`, `plan-phase`, `execute-phase`, `verify-work`, `ship`, `complete-milestone`, `progress`
- **Backlog**: `add-backlog`, `add-todo`, `check-todos`, `review-backlog`, `inbox`
- **Investigations**: `debug`, `forensics`, `explore`, `analyze-dependencies`, `research-phase`
- **Reviews**: `code-review`, `code-review-fix`, `audit-fix`, `audit-milestone`, `audit-uat`, `ui-review`, `eval-review`
- **Meta**: `discuss-phase`, `next`, `settings`, `set-profile`, `session-report`, `stats`, `undo`, `pause-work`, `resume-work`

Full list is in `zerovity-platform/get-things-done/commands/gtd/`.

---

## 4. Agent reference

Agents are spawned by commands via the Task tool — you don't call them directly. Each is installed only if the client profile + tech stack maps to it (via `src/component-map.json`).

### 4.1 Lane agents (the three-lane cast)

| Agent | Lane | Job | Spawned by |
|---|---|---|---|
| `zerovity-planner` | Plan | Decompose phases into parallel-optimized plans with 2–3 tasks each, build dependency graphs, assign waves | `/zerovity:plan-phase` |
| `zerovity-executor` | Execute | Execute PLAN.md files atomically, commit per task, deviation handling, checkpoint protocols, SUMMARY.md | `/zerovity:execute-phase` |
| `zerovity-verifier` | Verify | Goal-backward verification — verify what actually exists in code, not what SUMMARY.md claims | `/zerovity:verify-work` |

### 4.2 Reviewer specialists (cross-cutting)

Installed if their trigger matches your stack:

| Agent | Trigger | Job |
|---|---|---|
| `code-reviewer` | Always | General code review checklist |
| `security-reviewer` | Auth/PII/payments touched | Security lens (secrets, authn/authz, injection, OWASP) |
| `database-reviewer` | Schema/migrations touched | ORM patterns, migration safety, index review |
| `csharp-reviewer` | .NET stack | .NET-specific patterns |
| `python-reviewer` | Python stack | Python idioms, type hints, testing |
| `go-reviewer` | Go stack | Go idioms, concurrency safety |
| `zerovity-nyquist-auditor` | Always | Multi-abstraction-level sampling review |
| `zerovity-ui-auditor` / `zerovity-ui-checker` | Frontend stack | UI/UX + accessibility review |
| `zerovity-security-auditor` | Regulated profiles | Compliance-framework mapped security audit |
| `zerovity-eval-auditor` / `zerovity-eval-planner` | AI features | Eval suite authoring + pass-rate audit |

### 4.3 Discovery + docs specialists

| Agent | Job |
|---|---|
| `zerovity-codebase-mapper` | Deep-scan the codebase (parallel × 5) for map-codebase |
| `zerovity-pattern-mapper` | Extract recurring patterns |
| `zerovity-dependency-analyzer` | Build the dependency graph |
| `zerovity-doc-writer` / `doc-updater` / `doc-verifier` / `doc-synthesizer` / `doc-classifier` | Author, refresh, and cross-check docs |
| `zerovity-domain-researcher` / `project-researcher` / `phase-researcher` / `ui-researcher` / `ai-researcher` / `advisor-researcher` | Focused research passes |
| `zerovity-research-synthesizer` | Fold parallel research findings into one document |
| `spec-writer` / `adr-writer` | Author specs + ADRs |
| `knowledge-curator` | Curate the knowledge base |

### 4.4 Execution specialists

| Agent | Job |
|---|---|
| `tdd-guide` | Write tests first, guide TDD flow |
| `build-error-resolver` / `go-build-resolver` | Turn build errors into fixes |
| `refactor-cleaner` | Remove anti-patterns after execute |
| `zerovity-code-fixer` | Small-fix specialist for verifier bounceback |
| `e2e-runner` | Playwright test execution + report parsing |
| `zerovity-debugger` / `debug-session-manager` | Hypothesis-testing debugging protocol |
| `architect` | Design decisions (ADRs, structural changes) |
| `zerovity-framework-selector` | Framework selection at greenfield init |
| `zerovity-user-profiler` | User research for greenfield |
| `zerovity-roadmapper` | Phased execution roadmap from requirements |
| `zerovity-plan-checker` / `assumptions-analyzer` | Plan review before execute |
| `zerovity-integration-checker` | Cross-component wiring verification |
| `zerovity-intel-updater` | Refresh intel docs after phase completion |
| `workflow-orchestrator` | Multi-agent orchestration for complex flows |

### 4.5 Enterprise-layer agents

| Agent | Job |
|---|---|
| `client-onboarder` | Set up new client profile |
| `governance-auditor` | Compliance framework audit |
| `compliance-checker` | Per-commit compliance gate |
| `invariant-catalog` | Author the `.zerovity/invariants/catalog.json` from docs |
| `migration-analyst` | Assess migration risk (legacy → modern) |

---

## 5. Skills catalog

Skills are lightweight indexes (~130-line `SKILL.md` each). Agents load them on demand. Only stack-matched skills install.

### 5.1 Universal (always installed)

- `coding-standards` — project-wide coding rules
- `security-review` — security checklist
- `tdd-workflow` — test-first flow
- `strategic-compact` — where to `/compact` for minimum context loss
- `search-first` — grep/glob before Read to save tokens
- `verification-loop` — declared pass criteria per task
- `review-gates` — profile-declared human gates

### 5.2 Frontend

- `frontend-patterns` — component + state patterns
- `e2e-testing` — Playwright POM, config, CI, flaky-test strategies
- `liquid-glass-design` — visual design tokens

### 5.3 Backend by stack

| Language | Skills |
|---|---|
| **TypeScript / Node** | `backend-patterns`, `api-design` |
| **Python** | `python-patterns`, `python-testing`, `django-patterns` + `django-security` + `django-tdd` + `django-verification` |
| **Java / Spring** | `springboot-patterns` + `springboot-security` + `springboot-tdd` + `springboot-verification`, `jpa-patterns`, `java-coding-standards` |
| **.NET** | `dotnet-patterns` + `dotnet-security` + `dotnet-tdd` + `dotnet-verification` |
| **Go** | `golang-patterns`, `golang-testing` |
| **Ruby / Rails** | (via generic patterns) |
| **PHP / Laravel** | `laravel-patterns` + `laravel-security` + `laravel-tdd` + `laravel-verification` |
| **Perl** | `perl-patterns`, `perl-security`, `perl-testing` |
| **Rust** | (via generic patterns) |
| **C / C++** | `cpp-coding-standards`, `cpp-testing` |
| **Swift** | `swift-actor-persistence`, `swift-concurrency-6-2`, `swift-protocol-di-testing`, `foundation-models-on-device` |

### 5.4 Data / infra

- `postgres-patterns` — Postgres-specific patterns
- `database-migrations` — safe migration patterns
- `docker-patterns` — Dockerfile + compose patterns
- `deployment-patterns` — CI/CD, blue-green, canary

### 5.5 Meta / governance

- `ai-governance` — AI feature governance
- `client-onboarding` — onboarding workflow
- `pod-maturity` — L1→L4 progression
- `architecture-copilot` — arch decision copilot
- `invariant-checks` — invariant catalog patterns
- `adr-management` — ADR authoring conventions
- `spec-driven-dev` — spec-first workflow
- `codebase-learning` — patterns for learning a codebase
- `dependency-analysis` — dependency-graph analysis patterns
- `migration-framework` — legacy migration playbook
- `cross-platform-commands` — Bash/PowerShell equivalents

### 5.6 Skill-scoped workflow engines

- `raep-run` — the workflow-engine skill (vendored GTD) — runs the plan/execute/verify commands
- `zerovity-loop` — autonomous loop skill (`PROCESS.md`, `SELF_IMPROVE.md`, dashboard, event lib)
- `understand` (+ variants `-chat`, `-dashboard`, `-diff`, `-domain`, `-explain`, `-knowledge`, `-onboard`) — codebase understanding suite

---

## 6. Hooks reference

Hooks fire deterministically. Their registration lives in `zerovity-platform/templates/hooks/hooks.json` and gets merged into `.claude/settings.json` (or platform equivalent) at install.

| Hook | Trigger | Purpose |
|---|---|---|
| `session-start` | UserPromptSubmit (session start) | Load profile + tech stack context |
| `session-end` | Stop | Write session summary to audit log |
| `audit-trail` | PostToolUse (all) | Append every significant event to `.zerovity/audit.jsonl` |
| `secret-scanner` | PreToolUse (Write/Edit) | Refuse writes that contain hardcoded credentials |
| `suggest-compact` | PostToolUse | Nudge `/compact` when context > 70% |
| `governance-gate` | PreToolUse (Bash) | Block merges that violate profile compliance rules (enabled for regulated profiles only) |
| `codebase-context` | UserPromptSubmit | Inject learned project context at session start |
| `knowledge-sync` | Stop | Auto-detect knowledge refresh needs at session end |
| `invariant-check` | PostToolUse (Write/Edit/MultiEdit/NotebookEdit) | Enforce the invariant catalog on every diff |
| `spec-validator` | PreToolUse (Bash) | Block commits that violate spec on spec branches (set `ZEROVITY_STRICT_SPEC=1` to enforce) |
| `command-events-*` | UserPromptSubmit, PreToolUse (Task), PostToolUse (Task) | Emit start/finish events for every `/zerovity:*` prompt + every subagent invocation → live agent console dashboard |

---

## 7. End-to-end recipes

### 7.1 Greenfield project

```
/zerovity:init-client              # once per client — pick profile + compliance
/zerovity:new-project              # boots live console, questioning → REQUIREMENTS.md → ROADMAP.md
                                   # Agents: user-profiler, domain-researcher, roadmapper, framework-selector
/zerovity:plan-phase 1             # Agent: planner. Reads graph if present.
/zerovity:execute-phase 1          # Agent: executor per plan. Blast-radius scan before dispatch.
/zerovity:verify-work              # Agent: verifier. Goal-backward check.
/zerovity:audit-report             # Reconstruct the run for governance review.
                                   # (repeat plan/execute/verify per phase)
/zerovity:ship                     # Prepare release.
```

Dashboard: `http://localhost:8787/` (agent console). Events feed `.zerovity/events.jsonl`.

### 7.2 Brownfield onboarding

```
/zerovity:onboard-codebase         # builds .zerovity/knowledge/graph.json (zero LLM cost)
/zerovity:map-codebase             # spawns 5 mapper agents → .planning/codebase/*.md + rebuilds graph
/zerovity:fine-tune ./docs         # folds your ADRs/design-patterns/security/api docs into installed skills
                                   # ends with: "context and harness updated successfully"
/zerovity:new-project              # start feature planning, planner reads the graph
/zerovity:plan-phase 1
/zerovity:execute-phase 1          # graph refreshes per plan + at phase boundary; hub-file changes surface to console
```

### 7.3 Add a feature to an existing project

```
/zerovity:spec "add SSO login"     # writes specs/NNN-sso-login.md
/zerovity:spec-review              # gap check
/zerovity:tasks-from-spec          # decomposes into tasks
/zerovity:plan-phase <N>           # phase plan using graph impact
/zerovity:execute-phase <N>
/zerovity:verify-work
```

### 7.4 Autonomous end-to-end (loop)

Requires `REQUIREMENTS.md` at project root.

```
/zerovity:loop                     # boots dashboard (localhost:47331), self-improves at the end
/zerovity:loop --requirements docs/req.md --title "acme-todo"
/zerovity:loop --no-dashboard --max-improve-iterations 3    # headless + tighter budget
```

Retry budget is CLI-enforced (default 5 per phase). Blocked phases advance rather than halt.

### 7.5 Regulated engagement (compliance profile active)

```
/zerovity:init-client              # pick pharma-regulated / finserv-sox / insurance-hipaa
/zerovity:invariant-catalog        # generate catalog from mandates + security spec
/zerovity:governance-check         # baseline audit
                                   # normal plan/execute/verify — governance-gate + invariant-check fire per commit
/zerovity:maturity-gate            # human sign-off before advancing phase
/zerovity:audit-report             # full compliance trail
```

### 7.6 Debug / small change

```
/zerovity:do "fix the redirect on the login page"           # Mode 1 — auto-routes
/zerovity:do-mode2 "refactor the payment service"           # Mode 2 — human gates every step
/zerovity:do-mode4 "run all playwright tests and fix any"   # Mode 4 — autonomous
```

---

## 8. Live dashboards

Two dashboards, different purposes:

| Dashboard | URL | Fed by | When to use |
|---|---|---|---|
| **Agent Console** | `http://localhost:8787/` | `.zerovity/events.jsonl` (SSE) via `.zerovity/console/server.js` | Everyday use — every `/zerovity:*` command emits here |
| **Loop Dashboard** | `http://localhost:47331/` | `.zerovity/loop/snapshot.json` (5s poll) via `.zerovity/loop/dashboard/launch.js` | Only during `/zerovity:loop` runs |

Both run automatically. The agent console boots when `/zerovity:new-project` starts and remains live for the engagement. The loop dashboard is per-run and reuses a running instance via a PID file.

---

## 9. Token & entropy control (why the harness is cheap)

- Skills are **stack-filtered at install** — only relevant ones on disk
- Agents return **confirmation + paths + line counts**, never full documents — orchestrator context stays clean
- Knowledge graph queries return **1–3K tokens** per query vs. 30–100K to read equivalent files
- `/zerovity:fine-tune` bakes docs into skills → no re-reading source docs during planning/execution
- Graph auto-refreshes per-plan (skipped if no code changed) and at each phase boundary — always zero-LLM
- Invariant catalog runs deterministically per diff (no LLM cost)
- Details: see `tokendoc.md` and `zerovity-harness-architecture.md`

---

## 10. When something goes wrong

| Symptom | First step |
|---|---|
| `/zerovity:loop` gets stuck retrying | Retry budget is now CLI-enforced (default 5). Check `.zerovity/loop/snapshot.json → retries.by_phase`. Blocked phases auto-advance. |
| Agent console shows stale data | Heartbeats fire every 20–30s during long ops. If a lane is dim/stale after 30s, the emitting side stopped — check the command's stdout. |
| Wrong architecture on the console | The initial layout event should come from `/zerovity:new-project` step 2 (after requirements). Rerun the command; empty state means no layout was ever emitted. |
| Skill missing for your stack | `/zerovity:add-tech` — re-runs stack detection and installs delta components. |
| Invariant catalog too strict | Edit `.zerovity/invariants/catalog.json` and reload with `/zerovity:invariant-catalog`. Never disable the hook — narrow the rules. |
| Playwright not installed | `/zerovity:bootstrap-e2e` — installs `@playwright/test` + Chromium + config + smoke spec. |
| Graph out of date | `node scripts/build-knowledge-graph.js --quiet` — zero-dep, zero-LLM refresh. |
| Session context > 70% | `suggest-compact` hook prompts you; `/compact` at a natural boundary (after verify, before next phase). |
| Compliance gate refuses a merge | `/zerovity:governance-check` reports which rule fired. Fix or escalate via `/zerovity:maturity-gate`. |
| Lost track of what happened | `/zerovity:audit-report` — reconstructs any run from `events.jsonl` + `audit.jsonl`. |

---

## 11. Where to look on disk

```
.claude/                  Claude Code commands, agents, skills, settings, hooks (per platform)
.cursor/                  Cursor equivalents (rules/, agents/, skills/, commands/)
.github/                  Copilot instructions + agents
.planning/
  PROJECT.md              Project context
  REQUIREMENTS.md         Scoped requirements
  ROADMAP.md              Phase structure
  STATE.md                Project memory
  config.json             Workflow preferences + active profile
  phases/<NN>-<name>/     PLAN.md, SUMMARY.md, VERIFICATION.md per plan
  codebase/               map-codebase output (STACK, ARCHITECTURE, FLOWS, ...)
  graphs/                 legacy graph mirror (from /zerovity:graphify build)
.zerovity/
  stack.json              Detected stack + versions
  events.jsonl            Live event stream (SSE-streamed to agent console)
  audit.jsonl             Append-only audit log
  run.json                Current run start timestamp
  knowledge/              graph.json, GRAPH_REPORT.md, learned patterns, ADR index
    graph-history/        Per-phase graph snapshots for forensics
  invariants/catalog.json Enforced MUST/MUST-NOT rules
  hooks/                  Hook scripts + lib/ (invariants, graph-query, emit-event)
  console/                index.html + server.js for the agent console
  loop/                   PROCESS.md, SELF_IMPROVE.md, dashboard, snapshot.json
  inputs/                 Drop-zone for user-authored mandates, security docs, ADRs
scripts/
  build-knowledge-graph.js   Native zero-dep graph builder
  enumerate-files-tokens.py  tiktoken pre-pass for map-codebase
```

---

## 12. Adjacent docs (deeper dives)

- `zerovity-harness-architecture.md` — how the three-lane cast + invariants + graph + gates work together (2 pages + Mermaid).
- `tokendoc.md` — the token-optimization stack (light, ~1.5 pages).
- `zerovity-platform-spec-v2.md` — full platform spec (long).
- `zerovity-operations-playbook.md` — ops-focused runbook.
- `CLAUDE.md` — project-wide rules for anyone editing the harness itself.
