# Zerovity Operations Playbook

Engineer-facing reference for using and operating the Zerovity Agentic Engineering Platform. Grounded in the code that actually ships in `zerovity-platform/`. If something is aspirational in `zerovity-platform-spec-v2.md` but not yet backed by code, it is called out under "Not yet implemented" at the end.

---

## 1. Overview

Zerovity is a Node.js 18+ installer plus a bundle of installable content (commands, agents, skills, rules, hooks, loop machinery) that configures one or more AI coding tools (Claude Code, VS Code + GitHub Copilot, Cursor, Codex, OpenCode, Gemini, Antigravity, Kiro) to run a consistent SDLC workflow — plan → build → verify → ship — with per-client governance and stack-aware component selection. Under the hood it wraps a vendored "Get Things Done" workflow engine (`zerovity-platform/get-things-done/`) whose `/gsd:*` commands are rewritten to `/zerovity:*` at install time.

Use it when:
- You need the same governed workflow across multiple AI coding tools.
- You want per-client rules and compliance gates (SOX, HIPAA, 21 CFR Part 11) enforced consistently.
- You want an autonomous build loop with a visible audit trail (dashboard + JSONL) — `/zerovity:loop` and `/zerovity:story-loop`.

Do NOT use it for:
- One-off scripts or throwaway repos — the `.zerovity/` runtime is overhead for a five-minute task.
- Environments where unattended writes are unsafe (regulated profiles disable `/zerovity:story-loop` JIRA writes — fall back to `/zerovity:loop`).

### Naming rules (enforced across the codebase)

- User-facing text says **Zerovity** everywhere. Never GSD, GTD, or "Get Things Done" in output the user sees.
- Command namespace: `/zerovity:*`. The legacy `/gsd:*` namespace is rewritten at install (`src/install-claude.js:28-67`).
- Env vars use the `ZEROVITY_` prefix (`ZEROVITY_STRICT_SPEC`, `ZEROVITY_AUDIT_MAX_BYTES`, `ZEROVITY_WORKSTREAM`, `ZEROVITY_WS`, `ZEROVITY_SESSION_KEY`, `ZEROVITY_PROFILE`, `ZEROVITY_ENV`, `ZEROVITY_DIR`, `ZEROVITY_COMMANDS`, `ZEROVITY_AUDIT_MAX_BYTES`).
- Runtime state lives in `.zerovity/`. Config lives in `.zerovity/stack.json`. Audit log in `.zerovity/audit.jsonl`.
- The vendored engine directory `zerovity-platform/get-things-done/` and internal variables `GTD_DIR` / `gtdDir` are internal-only path tokens — never surfaced to end users. `CLAUDE.md` explicitly permits these to stay because renaming would break the installer.

The rebrand is enforced by `scripts/rebrand-zerovity.js --check`.

---

## 2. Getting started

### 2.1 Prerequisites

- **Node.js 18+** (`bin/install.js` uses only built-ins — `fs`, `path`, `child_process`, `readline`, `crypto`, `http`).
- **git** for the workflow (commits, story-loop, spec branches).
- At least one supported AI coding surface installed (any of: Claude Code CLI, VS Code + GitHub Copilot extension, Cursor, Codex, OpenCode, Gemini, Antigravity, Kiro).
- **Zero npm dependencies** at install/runtime for Zerovity itself. Playwright is the one optional runtime dep and is only installed if the user opts in.

### 2.2 Interactive install

```
node zerovity-platform/bin/install.js
```

The installer walks these steps (see `bin/install.js:572-778`):

1. **Banner + environment scan** — `detectPlatforms()` in `src/detect-platforms.js` checks: `claude --version`, `codex --version`, `opencode --version`, `code --version` + `code --list-extensions` (for Copilot / Copilot Chat), Cursor at `/Applications/Cursor.app`, `~/.local/share/cursor/`, `%LOCALAPPDATA%\Programs\Cursor\` plus `.cursor/`, JetBrains via `.idea/`, `gemini --version`, `antigravity --version` or `.agent/`, `gh copilot --version`, Kiro. Results printed as a checklist.
2. **Platform multi-select** (`bin/install.js:665-682`) — arrow keys / space / enter. Detected platforms pre-selected. If VS Code chosen without the Copilot extension, prints the marketplace URL and continues.
3. **Stack auto-detection** — `detectStack()` in `src/detect-stack.js` parses `package.json`, `tsconfig.json`, `.node-version`/`.nvmrc`, `requirements.txt`, `pyproject.toml`, `Pipfile`, `.python-version`, `go.mod`, `pom.xml`, `build.gradle`, `Gemfile`, `composer.json`, `Cargo.toml`, `.tool-versions`, `docker-compose.yml`, and `.github/workflows/*.yml`.
4. **Stack questionnaire** — six sections in order (`bin/install.js:181-395`): Frontend → **Playwright prompt** → Backend → Database → Infrastructure → Testing → Mobile. The Playwright prompt appears when a frontend is chosen; it can also be triggered implicitly by selecting Playwright in the Testing section (`stack._bootstrap_playwright = true`).
5. **Scope** — Local (current cwd), Global (`os.homedir()`), or Both.
6. **Client profile** — pick from `profiles/*.json` (see §10) or type `custom`.
7. **Plan confirmation** — shows rules, skills, agents, hooks that will install plus what will be skipped (`showInstallPlan`, `bin/install.js:400-445`). Confirm to proceed.
8. **Execution** — per-platform installers run in order; `installzerovityCore()` runs FIRST so `.zerovity/` (invariant engine, graph lib, loop machinery, invariants/knowledge/inputs dirs) exists before any platform installer wires hooks to it. See `src/install-zerovity-core.js`.
9. **Post-install** — writes `.zerovity/stack.json`, runs `verifyInstall()`, prints quick-start URLs. If Playwright was requested and scope is not global, `installPlaywrightRuntime()` runs at the end (`bin/install.js:751-776`).

### 2.3 Non-interactive install (CI / Docker)

Non-interactive kicks in when platform + scope + profile are all specified (`isNonInteractive`, `bin/install.js:116-122`). All flags from `parseArgs()` (`bin/install.js:35-110`):

Platforms: `--claude`, `--cursor`, `--vscode`, `--copilot-cli`, `--codex`, `--opencode`, `--gemini`, `--antigravity`, `--kiro`, `--all`.

Scope: `--global` / `-g`, `--local` / `-l`, `--both`.

Profile: `--profile <id>` (any file in `profiles/*.json` without extension).

Tech stack: `--frontend <fw@ver>`, `--backend <lang-fw@ver>`, `--db <db@ver>`, `--orm <name>`, `--cache <name>`, `--cloud <provider>`, `--cicd <platform>`, `--testing <comma-list>`, `--mobile <fw>`, `--auto-detect`.

Operations: `--add-tech`, `--update`, `--uninstall`, `--purge-engine`, `--check-update`, `--skip-verify`.

Example:

```
node zerovity-platform/bin/install.js --claude --vscode --local \
  --profile enterprise-standard --auto-detect
```

`--update` re-reads `.zerovity/stack.json` and reinstalls the same components (`bin/install.js:616-639`). If the file is missing or corrupt, it aborts and tells you to fix or delete it — no silent default. See §2.5 for the full update workflow.

### 2.4 Verifying an install

Post-install layout (rooted at the install dir):

```
.zerovity/
├── stack.json                  # authoritative tech + component config
├── hooks/                      # copied from templates/hooks/zerovity/
│   ├── *.js                    # session-start, secret-scanner, invariant-check, …
│   └── lib/
│       ├── invariants.cjs      # zero-dep invariant engine
│       └── graph-query.cjs     # knowledge-graph BFS query API
├── invariants/
│   └── catalog.json            # seeded placeholder; author with /zerovity:invariant-catalog
├── knowledge/                  # produced by /zerovity:learn, /zerovity:knowledge-graph
├── inputs/                     # drop-zone for mandates / security artifacts
└── loop/
    ├── PROCESS.md              # editable per-project — /zerovity:loop rewrites it
    ├── SELF_IMPROVE.md         # editable per-project
    ├── dashboard/
    │   ├── launch.js           # cross-platform HTTP server + --detach
    │   └── zerovity-loop.html
    └── lib/
        ├── emit.cjs            # CLI event emitter
        └── snapshot.cjs        # snapshot writer

.claude/            # Claude Code target (if selected)
.vscode/            # VS Code settings
.github/            # copilot-instructions.md + prompts
.cursor/            # Cursor target
.kiro/, .agent/, .codex/, .opencode/    # per-platform targets
scripts/build-knowledge-graph.js    # copied so `node scripts/...` works in-repo
CLAUDE.md, AGENTS.md            # generated
```

Sanity check with `/zerovity:health` — validates `.zerovity/stack.json` is present and JSON-parseable, prints profile / stack summary and installed component counts (see `templates/commands/zerovity/health.md`).

### 2.5 Updating an existing install

Use this whenever the platform (`zerovity-platform/`) has changed — new/edited commands, integration code, skills, agents, hooks, rule packs — and you want those changes reflected in a project that already ran the installer. This is the same operation whether the platform lives in `node_modules/zerovity-platform` (published package) or a sibling checkout you're developing against directly.

```bash
cd /path/to/target-project     # the project that already has .zerovity/
node /path/to/zerovity-platform/bin/install.js --update
```

What it does (`bin/install.js:616-639`):

1. Reads `.zerovity/stack.json` from `targetDir` (`process.cwd()`, or `os.homedir()` if you also pass `--global`) — this is the authoritative record of the tech stack, client profile, and (implicitly) which platforms were configured.
2. Aborts with an error rather than guessing if `stack.json` is missing (no install found — run without `--update` first) or fails to parse (fix or delete the file, then retry). See §16.9.
3. Loads the recorded profile (`profileId = existingStack.profile`), recomputes the component mapping (`mapComponents(existingStack, profile)`) against whatever is currently in `templates/` and `src/component-map.json` — so a new skill/agent/rule that now maps to the same stack gets picked up automatically.
4. Re-runs `runInstallers()` for the previously-installed platforms (or the platforms you pass explicitly — `--claude`, `--vscode`, `--cursor`, `--codex`, `--opencode`, `--gemini`, `--antigravity`, `--kiro`, `--copilot-cli`, `--all`).
5. Re-prints the quick-start summary.

Target specific platforms only, or force verification to be skipped:

```bash
node /path/to/zerovity-platform/bin/install.js --update --claude --vscode
node /path/to/zerovity-platform/bin/install.js --update --skip-verify
```

**What always gets refreshed** — pure library/content code with no per-project evolution, so `--update` overwrites it unconditionally:
- All command markdown (`.claude/commands/zerovity/*.md`, `.github/prompts/zerovity/`, `.cursor/commands/zerovity/`, etc.) — regenerated from `templates/commands/zerovity/*.md`.
- ADO and Jira integration code (`.zerovity/integrations/ado/`, `.zerovity/integrations/jira/` — `client.js`, `cli.js`, `setup.js`) — copied wholesale from `templates/integrations/` on every install/`--update` (`src/install-zerovity-core.js:133-156`).
- Skills, agents, rules, hooks — recomputed by `mapComponents()` and rewritten to each platform's target dirs.
- Loop dashboard/lib machinery (`.zerovity/loop/dashboard/`, `.zerovity/loop/lib/`) — always refreshed (`src/install-zerovity-core.js:119-121`).
- Generated files: `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`, `.vscode/settings.json` (merged under `zerovity.*`), `.claude/settings.json` (hooks/permissions merged at the top level, de-duplicated by command string — see §8.1 and §16.6).

**What is never overwritten** — project-local, evolved, or secret state:
- `.zerovity/loop/PROCESS.md` and `SELF_IMPROVE.md` — only seeded if absent, to protect the loop's compounding self-improvement history (§12.2).
- `.env.zerovity` and any `ZEROVITY_ADO_*` / `ZEROVITY_JIRA_*` credentials — the ADO/Jira setup wizards (`scripts/ado-setup.js`, `scripts/jira-setup.js`) are copied fresh into `scripts/`, but they are never re-run automatically, so existing credentials are untouched.
- `.planning/` (PROJECT.md, ROADMAP.md, TASKS.md, phase artifacts) and `.zerovity/stack.json` itself — read, not regenerated.
- Non-Zerovity keys in `.vscode/settings.json` and any hook/permission entries in `.claude/settings.json` that aren't Zerovity's.

**Related but distinct operations:**
- `--add-tech` — for adding a *new* technology category to the stack (runs one section of the questionnaire, installs only the delta). Use `--update` when the platform's shipped content changed; use `--add-tech` when the project's stack changed.
- `--uninstall` / `--purge-engine` — removal, not update.
- `--check-update` — currently a stub; prints the GitHub URL only (§19).

After updating, `/zerovity:health` is the quickest sanity check, and re-running `node tests/run-all.js` inside `zerovity-platform/` (if you're developing the platform itself, not just consuming it) confirms no regressions before you roll the update out to other projects.

---

## 3. Mental model — the core workflow

Zerovity inherits the vendored engine's five-phase arc (`.claude/commands/zerovity/*` after install; source in `get-things-done/commands/gtd/`):

`new-project → discuss-phase → plan-phase → execute-phase → verify-work → ship`

Layered on top:
- **Spec-Driven Development (SDD)** — `/zerovity:spec` → `/zerovity:spec-review` → `/zerovity:plan-spec` → `/zerovity:tasks-from-spec` → `/zerovity:execute-phase`. Specs live in `specs/<id>/spec.md`, plans in `specs/<id>/plan.md`, tasks in `.planning/TASKS.md`.
- **Autonomous execution** — `/zerovity:do-mode2/3/4` and `/zerovity:loop` / `/zerovity:story-loop`.
- **Understanding** — `/zerovity:onboard-codebase`, `/zerovity:map-codebase`, `/zerovity:understand-anything*`, `/zerovity:knowledge-graph`.

State lives in:
- `.planning/` — GTD engine state (PROJECT.md, TASKS.md, RISKS.md, phase files). Vendored engine convention.
- `.zerovity/stack.json` — installed components and stack versions.
- `.zerovity/loop/snapshot.json` — live loop timeline (written every emit).
- `.zerovity/audit.jsonl` — append-only audit log (JSONL).
- `.zerovity/knowledge/` — learned patterns, `graph.json`, `graph.html`, `GRAPH_REPORT.md`.
- `.zerovity/invariants/catalog.json` — enforced rules.
- `.zerovity/CONSTITUTION.md` or `docs/CONSTITUTION.md` — non-negotiable principles.
- `docs/adr/` — ADRs.

---

## 4. Command reference

Every command file lives at `zerovity-platform/templates/commands/zerovity/<name>.md`. Command names below use the `/zerovity:*` invocation. Copilot users invoke `/zerovity-<name>` (see `templates/commands/zerovity/help.md:15-24`).

### 4.1 Planning / spec-driven

| Command | Purpose | Key args | When |
|---|---|---|---|
| `/zerovity:spec <feature>` | Create a structured feature spec (SDD). Writes `specs/<id>/spec.md`. | free-text feature description | Before any work larger than a bug fix. |
| `/zerovity:spec-review <id>` | Review a spec for completeness against the constitution and profile. | spec id | After `/zerovity:spec`, before `/zerovity:plan-spec`. |
| `/zerovity:plan-spec <id>` | Generate implementation plan from `specs/<id>/spec.md`. | spec id | After spec is reviewed. |
| `/zerovity:tasks-from-spec <id>` | Convert plan into `.planning/TASKS.md` for `/zerovity:execute-phase`. | spec id | After plan exists. |
| `/zerovity:constitution` / `... create` / `... check` / `... amend` | Manage `.zerovity/CONSTITUTION.md`. `check` runs current diff against principles. | mode | Set up once; check on every risky change. |
| `/zerovity:adr new [title]` / `list` / `check` / `sync` | Manage ADRs in `docs/adr/`. `check` compares the diff against accepted ADRs. | mode + title | Whenever an architectural decision is being made or overridden. |

### 4.2 Execution modes

Named `do-mode2/3/4` for escalating autonomy (mode 1 = `/zerovity:do` dispatcher, source in vendored engine):

| Command | Autonomy | When to use | When NOT |
|---|---|---|---|
| `/zerovity:do-mode2 <task>` | Human-driven. Explicit approval at every gate. | Sensitive change, unfamiliar area, first-touch code. | Trivial edits — overhead outweighs safety. |
| `/zerovity:do-mode3 <task> [--waves N] [--resume]` | Parallel subagent waves with human review at wave boundaries. | Large refactor with independent chunks. | Small tasks. Regulated profiles where waves are hard to audit. |
| `/zerovity:do-mode4 <task> [--dry-run] [--from-spec <id>] [--max-retries N]` | Fully autonomous. Plans, executes, verifies, commits. Hard-stops only on destructive ops, missing credentials, or ambiguous requirements. | Trusted repo, passing tests, batch/overnight work. | Regulated profiles. Codebases without CI. |
| `/zerovity:loop [--requirements <path>] [--max-improve-iterations N] [--no-dashboard] [--title <name>]` | Autonomous build loop, freezes spec from `REQUIREMENTS.md`, streams to browser dashboard, self-improves before exit. | "Build this end-to-end and let me watch." | Small edits (use `/zerovity:quick`). Regulated profiles disallowing unattended loops. See §12. |
| `/zerovity:story-loop [--issue <KEY>] [--project <PROJECT>] [--status ...] [--transition <NAME>] [--push] [--dry-run-jira] ...` | Same as `/zerovity:loop` but the requirements come from a JIRA issue via MCP, and evidence + transition are posted back to JIRA. | Ticket-driven "grab my next JIRA and build it". | No JIRA MCP configured. Regulated profiles that block writes to external trackers. |

Mode routing / mental model documented in `templates/commands/zerovity/help.md:27-42`.

### 4.3 Verification / ops / gates

| Command | Purpose | Notes |
|---|---|---|
| `/zerovity:health` | Print profile / stack / installed components / platform config check. Runs a few common-issue checks (missing CLAUDE.md, stale stack.json > 30 days). | Read-only. Safe to run any time. |
| `/zerovity:governance-check` | Audit against the active profile: secret scanning, audit trail, review gates, framework-specific (21 CFR / SOX / HIPAA) rules. | Frontmatter allows only `Read`, `Bash`. |
| `/zerovity:maturity-gate` | Show current L0–L4 maturity level and requirements to progress. | Read-only. |
| `/zerovity:audit-report` | Format `.zerovity/audit.jsonl` into a report — sessions, commands, review gates triggered, secret events. | Compliance evidence. |
| `/zerovity:invariant-catalog [--extend] [--from-knowledge]` | Q&A that produces `.zerovity/invariants/catalog.json`. Seeds from stack + knowledge if available. Delegates to the `invariant-catalog` agent. | Uses `Read`, `Write`, `Glob`, `Grep`, `Bash`. |
| `/zerovity:invariant-check` | Evaluate the whole repo against `.zerovity/invariants/catalog.json`, group findings by severity. | Complements the automatic hook — use for full audits before merge. |
| `/zerovity:knowledge-graph [--rich] [--query <term>]` | Build `graph.json`, `graph.html`, `GRAPH_REPORT.md` under `.zerovity/knowledge/` via `scripts/build-knowledge-graph.js`. `--rich` uses the external `graphify` CLI when installed. | Native build is zero-dep; the query API is `.zerovity/hooks/lib/graph-query.cjs`. |
| `/zerovity:knowledge-sync` | Propagate `.zerovity/knowledge/` to every installed platform's config after `/zerovity:learn*` or `/zerovity:fine-tune`. | Run this after learning to keep every AI tool in sync. |
| `/zerovity:bootstrap-e2e [--with-deps] [--browsers ...] [--dry-run]` | Install `@playwright/test`, download browsers, write `playwright.config`, scaffold `tests/e2e/smoke.spec`, update `.gitignore` + npm scripts. | Idempotent. Shells out to `src/bootstrap-playwright.js`. See §12 and §16 for the Linux-CI gotcha. |

### 4.4 Codebase understanding

| Command | Purpose |
|---|---|
| `/zerovity:onboard-codebase` | End-to-end brownfield onboarding: stack detection → `stack.json` → `scripts/build-knowledge-graph.js` → `scripts/learn-codebase.js --all` → suggest profile → generate `.planning/PROJECT.md` + `RISKS.md` → run `/zerovity:fine-tune` → offer `/zerovity:invariant-catalog --from-knowledge`. |
| `/zerovity:learn [--code|--docs|--arch|--guidelines|--all] [--file <path>] [--dir <path>]` | Extract patterns, naming conventions, error handling, testing conventions into `.zerovity/knowledge/`. |
| `/zerovity:learn-arch` | Deep architecture analysis — reads ADRs, ARCHITECTURE.md, diagrams. Complements `/zerovity:adr sync`. |
| `/zerovity:fine-tune` | Take `.zerovity/knowledge/` artifacts and update installed skills, agents, rules, and every platform config so every AI tool reflects the project's actual conventions. |
| `/zerovity:understand-anything [path] [--full|--auto-update|--no-auto-update|--review|--language <lang>]` | Runs the "Understand-Anything" plugin: seven-phase AI analysis → `.understand-anything/knowledge-graph.json`. Auto-launches the dashboard. |
| `/zerovity:understand-anything-dashboard [project-path]` | Start the Understand-Anything Vite dashboard server, return tokenized URL. |
| `/zerovity:understand-anything-chat [query]` | Query the Understand-Anything knowledge graph. |
| `/zerovity:understand-anything-diff` | Blast-radius analysis of the current git diff against the graph. |
| `/zerovity:understand-anything-explain [file[:function]]` | Deep-dive on a specific file/function using the graph. |
| `/zerovity:understand-anything-domain [--full]` | Extract business-domain knowledge and process flows. |
| `/zerovity:understand-anything-knowledge [wiki-dir]` | Build a graph from a Karpathy-style LLM wiki. |
| `/zerovity:understand-anything-onboard` | Generate a structured onboarding guide from the graph. |

### 4.5 Client / platform management

| Command | Purpose |
|---|---|
| `/zerovity:init-client` | Initialise (or reconfigure) the client profile for the current project. Updates `.zerovity/stack.json.profile`, regenerates CLAUDE.md and AGENTS.md. |
| `/zerovity:switch-client [profile-id]` | Change the active client profile — updates governance, review gates, coding standards. |
| `/zerovity:add-tech` | Add a technology after the initial install. Runs the questionnaire for one category and installs only the delta components. |
| `/zerovity:plugin list \| install <name> \| remove <name> \| info <name>` | Manage curated bundles of agents+skills+hooks (e.g. `sdd-workflow`, `enterprise-governance`, `frontend-react`, `python-fastapi`, `github-actions-sdlc`). Registry lives in `.zerovity/plugins/registry.json`. |
| `/zerovity:help` | Show all Zerovity commands, execution modes, per-platform invocation syntax. |

### 4.6 Vendored engine commands (installed as `/zerovity:*` aliases)

Approximately 79 commands from `get-things-done/commands/gtd/*.md` are rewritten to `/zerovity:*` and dropped into `.claude/commands/zerovity/`, `.github/prompts/`, `.cursor/commands/zerovity/`, etc. Notable ones:

- `/zerovity:new-project`, `/zerovity:map-codebase`, `/zerovity:plan-phase`, `/zerovity:execute-phase`, `/zerovity:verify-work`, `/zerovity:ship`, `/zerovity:review`, `/zerovity:quick`
- `/zerovity:complete-milestone`, `/zerovity:new-milestone`, `/zerovity:next`, `/zerovity:progress`
- `/zerovity:discuss-phase`, `/zerovity:research-phase`, `/zerovity:ultraplan-phase`, `/zerovity:secure-phase`, `/zerovity:spec-phase`, `/zerovity:ui-phase`, `/zerovity:validate-phase`
- `/zerovity:workstreams`, `/zerovity:thread`, `/zerovity:list-workspaces`, `/zerovity:new-workspace`
- `/zerovity:audit-fix`, `/zerovity:audit-milestone`, `/zerovity:audit-uat`, `/zerovity:code-review`, `/zerovity:code-review-fix`
- `/zerovity:graphify`, `/zerovity:intel`, `/zerovity:import`, `/zerovity:inbox`, `/zerovity:note`

The full list is generated at install by `src/generate-commands.js` and indexed into `COMMANDS.md`.

---

## 5. Agents

Agent definitions live in `templates/agents/*.md` (core) and `templates/agents/zerovity/*.md` (enterprise). Each is installed to `.claude/agents/zerovity-<name>.md` for Claude Code (`src/install-claude.js:258-284`); other platforms use their own layouts. Skill references are auto-injected by `src/inject-agent-skills.js` so an agent knows which skills to read at runtime.

Core agents (`templates/agents/`):

- **planner** — first agent invoked on `/zerovity:new-project` or a new milestone; translates goals into requirements, roadmaps, phase plans.
- **architect** — system design, ADRs, architecture reviews.
- **tdd-guide** — enforces TDD; coverage threshold configurable via profile.
- **code-reviewer** — reviews against active rules + stack config.
- **security-reviewer** — invoked on auth, secrets, API endpoints, payments; can block on critical.
- **build-error-resolver** — diagnoses compilation, dependency, runtime errors.
- **doc-updater** — keeps README, inline comments, API docs, CLAUDE.md in sync.
- **e2e-runner** — Playwright/Cypress orchestration (installed only for frontend stacks).
- **refactor-cleaner** — behaviour-preserving refactors.
- **database-reviewer** — schema, migrations, ORM patterns.
- **spec-writer** — SDD spec authoring.
- **knowledge-curator** — analyses codebase + docs; builds `.zerovity/knowledge/`; pushes to all platforms.
- **workflow-orchestrator** — routes tasks to sub-agents.
- **adr-writer** — creates and maintains ADRs.
- **dependency-analyzer** — dependency audit + migration roadmap (Java/Maven primary).
- **go-reviewer**, **go-build-resolver**, **python-reviewer**, **csharp-reviewer** — language-specific reviewers, installed only when the language is in the stack.

Enterprise agents (`templates/agents/zerovity/`):

- **client-onboarder** — runs the client-onboarding skill checklist.
- **compliance-checker** — verifies against active profile's regulatory framework (21 CFR Part 11, SOX, HIPAA).
- **governance-auditor** — audits code quality, security, audit trail, review gates.
- **migration-analyst** — brownfield modernization analysis.
- **invariant-catalog** — runs the interview behind `/zerovity:invariant-catalog`.

Selection is stack-driven; see §6. `AGENT_NAMES` and `ENTERPRISE_AGENT_NAMES` are declared in `src/constants.js`.

---

## 6. Skills

Skills are self-contained instruction bundles at `templates/skills/<name>/SKILL.md`. There are ~70 skills — the installer picks a subset based on `src/component-map.json` and the profile.

Always-installed core skills (`component-map.json:always.skills`):
`coding-standards`, `security-review`, `tdd-workflow`, `strategic-compact`, `search-first`, `verification-loop`, `spec-driven-dev`, `codebase-learning`, `cross-platform-commands`, `adr-management`, `invariant-checks`, plus the Understand-Anything family (`understand`, `understand-chat`, `understand-diff`, `understand-explain`, `understand-onboard`, `understand-domain`, `understand-dashboard`, `understand-knowledge`).

Profile-always skills (`component-map.json:profiles.always.skills`):
`ai-governance`, `client-onboarding`, `review-gates`, `pod-maturity`, `architecture-copilot`.

Stack-conditional skills (excerpt — the file is authoritative):
- React/Next/Vue/Angular/Svelte → `frontend-patterns`, `e2e-testing`.
- Node/Express/NestJS/Fastify → `backend-patterns`, `api-design`.
- FastAPI/Flask → `python-patterns`, `python-testing`.
- Django → `django-patterns`, `django-security`, `django-tdd`, `django-verification`.
- Spring Boot → `springboot-*` (patterns/security/tdd/verification) + `java-coding-standards`, `jpa-patterns`, `dependency-analysis`.
- Go → `golang-patterns`, `golang-testing`.
- Laravel → `laravel-*` (patterns/security/tdd/verification).
- .NET / C# → `dotnet-*` (patterns/security/tdd/verification).
- iOS/Swift → `swift-actor-persistence`, `swift-protocol-di-testing`, `swift-concurrency-6-2`, `liquid-glass-design`, `foundation-models-on-device`.
- C++ → `cpp-coding-standards`, `cpp-testing`.
- Perl → `perl-patterns`, `perl-security`, `perl-testing`.
- PostgreSQL → `postgres-patterns`, `database-migrations`.
- Any DB → `database-migrations`.
- Docker / K8s / any CI → `docker-patterns`, `deployment-patterns`.
- Playwright/Cypress → `e2e-testing`.
- REST/GraphQL/gRPC/tRPC → `api-design`.

Regulated profiles get nothing extra automatically (agents only, see `component-map.json:profiles.regulated`), but the profile JSON's `skills` array is merged into the result (`src/map-components.js:155-163`) — this is how a client profile forces skills that the stack alone wouldn't select.

Skill selection is auto-computed by `mapComponents(stackConfig, profile)` in `src/map-components.js`; the result is written into `.zerovity/stack.json.installed_components.skills`.

The **`zerovity-loop`** skill is what makes `/zerovity:loop` available. It ships in the default, `enterprise-standard`, and `greenfield-startup` profiles. On other profiles, `/zerovity:loop`'s preflight (`templates/commands/zerovity/loop.md:39-47`) will refuse to run and tell you to add `"zerovity-loop"` to the profile's skills array and re-run `--update`.

---

## 7. Rules

Rules are markdown files at `templates/rules/<lang>/*.md`. Each language pack has the same five files (except `common/` which has more):

- `common/` — `coding-style.md`, `patterns.md`, `security.md`, `testing.md`, `performance.md`, `git-workflow.md`, `development-workflow.md`, `hooks.md`, `agents.md`. Always installed.
- `typescript/`, `python/`, `golang/`, `java/`, `swift/`, `php/` — five files each: `coding-style.md`, `patterns.md`, `security.md`, `testing.md`, `hooks.md`. Installed when the language appears in the stack (frontend implies TypeScript; backend selects by language).

Language → rules mapping in `component-map.json:languages`:
- typescript/javascript → `typescript`
- python → `python`
- go → `golang`
- java → `java`
- swift → `swift`
- php → `php`
- rust/csharp/cpp/perl → no dedicated rule pack (skills only)

Rules are applied per platform:
- **Claude Code**: rules are embedded into `CLAUDE.md` at generation time (see `src/generate-claude-md.js`).
- **Cursor**: rules copied into `.cursor/rules/<pack>/*.md` and rewritten to Cursor's YAML frontmatter format by `toFrontmatterFormat()` in `src/install-cursor.js:21-37` (adds `description`, `globs: []`, `alwaysApply: false`).
- **VS Code + Copilot**: rules embedded into `.github/copilot-instructions.md`.
- **Codex / OpenCode / Antigravity / Gemini / Kiro**: rules embedded into that platform's AGENTS.md or equivalent instructions file.

---

## 8. Hooks and guardrails

### 8.1 Claude Code hook model (recap)

Claude Code fires hooks on named events: `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop` (session end). Each hook entry in `.claude/settings.json` looks like:

```json
{
  "hooks": {
    "PostToolUse": [
      { "matcher": "Write|Edit|MultiEdit|NotebookEdit",
        "hooks": [ { "type": "command", "command": "node .zerovity/hooks/invariant-check.js" } ] }
    ]
  }
}
```

Zerovity writes hooks at the TOP LEVEL of `.claude/settings.json` (Claude Code will not read them under `zerovity.hooks`). Merge rules from `src/install-claude.js:151-173`: existing non-Zerovity entries are preserved, Zerovity entries are de-duplicated by command string, `permissions.allow` is a set-union with the existing values, and a small `zerovity` marker object records `{ managed: true, hooksInstalled: [...] }` for traceability.

### 8.2 Shipped hooks

Source: `templates/hooks/zerovity/*.js`; registry: `templates/hooks/hooks.json`; event mapping: `TRIGGER_MAP` in `src/install-claude.js:120-131`.

| Hook | Event → matcher (Claude Code) | Behaviour |
|---|---|---|
| `session-start.js` | `UserPromptSubmit` (no matcher) | Reads `.zerovity/stack.json`, writes a `.zerovity/.session-context.json` sidecar so later hooks (audit-trail) don't re-parse stack.json on every tool call. Writes a session-start row to `audit.jsonl`. |
| `session-end.js` | `Stop` | Writes session summary to audit log. Respects `ZEROVITY_AUDIT_MAX_BYTES` for log rotation. |
| `audit-trail.js` | `PostToolUse` matcher `.*` | Appends one JSONL row per tool call to `.zerovity/audit.jsonl`. Every write is best-effort; a failure never breaks a session. |
| `secret-scanner.js` | `PreToolUse` matcher `Write\|Edit\|MultiEdit` | Blocks (exit 2) when a file write introduces hardcoded secrets. |
| `codebase-context.js` | `UserPromptSubmit` (no matcher) | Injects learned patterns from `.zerovity/knowledge/` into the session. Runs after `session-start`. |
| `invariant-check.js` | `PostToolUse` matcher `Write\|Edit\|MultiEdit\|NotebookEdit` | Loads `.zerovity/invariants/catalog.json` via `./lib/invariants.cjs` and evaluates every catalog rule against the just-written file. `error` severity → exit 2 (blocks). `warn` → stderr. `info` → audit log only. No-op if catalog is missing — always safe to install. |
| `knowledge-sync.js` | `Stop` | Detects when learned knowledge is stale and prompts. |
| `spec-validator.js` | `PreToolUse` matcher `Bash` | Validates spec compliance before commits on spec branches. Set `ZEROVITY_STRICT_SPEC=1` to make violations blocking; otherwise warn-only (`templates/hooks/zerovity/spec-validator.js:12,31`). |
| `suggest-compact.js` | `PostToolUse` matcher `.*` | Suggests `/compact` when context usage exceeds 70%. Non-blocking. |
| `governance-gate.js` | `PreToolUse` matcher `Bash` | Disabled by default; enabled for `pharma-regulated`, `finserv-sox`, `insurance-hipaa`, `enterprise-standard`. Blocks merges without governance evidence. |

Cursor and Kiro have native hook support and get the same wiring. Antigravity, GitHub Copilot, Codex, OpenCode, Gemini have no native hook system — invariants are enforced there via `/zerovity:invariant-check` (manual, or CI) plus an execute-phase directive baked into the generated instructions file.

### 8.3 Adding a custom hook

1. Drop a `<name>.js` in `templates/hooks/zerovity/` (or `.zerovity/hooks/` post-install for a project-local hook).
2. Add a `TRIGGER_MAP` entry in `src/install-claude.js` if you want it wired for Claude Code.
3. If the hook is profile-scoped, add it to `templates/hooks/hooks.json` with a `profiles: [...]` field (see `governance-gate.js` for the pattern).
4. Re-run `node bin/install.js --update` — merges into `.claude/settings.json` idempotently.

---

## 9. Invariant catalog

### 9.1 What it is

A single JSON file at `.zerovity/invariants/catalog.json` describing deterministic rules (architectural boundaries, security mandates, coding standards, testing requirements). Runtime: `.zerovity/hooks/lib/invariants.cjs` — zero-dep, Node built-ins only, runs identically everywhere.

Supported check types (`templates/hooks/zerovity/lib/invariants.cjs:19-27`):
- `must_match` — every file matching `appliesTo` must contain `pattern`.
- `must_not_match` — no file matching `appliesTo` may contain `pattern`.
- `path_exists` — at least one file must match the glob.
- `path_absent` — zero files may match.
- `pair` — if `when` matches in a file, `require` must also match.
- `command` — run `command`; non-zero exit fails (repo-scoped, not per-file).

Severity: `error` (blocks — exit 2), `warn` (default; stderr only), `info` (audit log only).

Skipped directories are hardcoded: `node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`, `out`, `__pycache__`, `vendor`, `.zerovity`, `.claude`, `.cursor`, `.venv`, `target` (`invariants.cjs:36-39`).

### 9.2 Automatic enforcement

- **Claude Code, Cursor, Kiro** — `invariant-check.js` hook fires on every `Write`/`Edit`/`MultiEdit`/`NotebookEdit`. `error` severity blocks the operation.
- **Copilot, Codex, OpenCode, Gemini, Antigravity** — no native hook system. Enforcement runs via `/zerovity:invariant-check` (manual or CI). The generated `copilot-instructions.md` / `AGENTS.md` / `.codex/config.toml` include an execute-phase directive instructing the agent to run it.

### 9.3 Authoring

```
/zerovity:invariant-catalog                # full guided Q&A
/zerovity:invariant-catalog --extend       # add to an existing catalog
/zerovity:invariant-catalog --from-knowledge   # propose from learned knowledge, minimal Q&A
```

The command delegates to the `invariant-catalog` agent (`templates/agents/zerovity/invariant-catalog.md`), which seeds candidates from `.zerovity/stack.json`, `.zerovity/knowledge/*.md`, `.zerovity/knowledge/graph.json`, and any mandates in `.zerovity/inputs/`. Default severity is `warn` for non-disruptive adoption; users promote to `error` explicitly.

After authoring, `/zerovity:invariant-check` is run as a dry-run pass/fail summary.

Seeded placeholder catalog is written by the installer (`src/install-zerovity-core.js:102-111`) so the path is always discoverable.

---

## 10. Governance and gates

### 10.1 Profiles

Six profiles ship in `zerovity-platform/profiles/`:

- `default.json` — sensible defaults, no specific governance.
- `greenfield-startup.json` — minimal governance, maximum speed.
- `enterprise-standard.json` — L2 maturity, code review + security review + secret scanning mandatory, no compliance frameworks.
- `pharma-regulated.json` — 21 CFR Part 11 + GAMP 5 + ICH Q10; validation-protocol, audit-trail, e-signature review gates.
- `finserv-sox.json` — SOX IT controls.
- `insurance-hipaa.json` — HIPAA / PHI.

The schema (`profiles/_schema.json`) is validated by `src/profile-loader.js:56-79`. Required fields: `profile_id`, `version`, `engagement`, `rules`, `skills`, `agents`, `hooks`. Engagement types: `greenfield`, `modernization`, `maintenance`, `migration`. Maturity levels: L0–L4.

A profile's `skills`, `agents`, `hooks`, `rules` arrays are merged into whatever the stack-based mapping produces (`src/map-components.js:155-163`) — this is how a profile forces components that the stack alone would not select.

### 10.2 Gate commands

- `/zerovity:governance-check` — audits against profile: secret scanning enabled, audit trail active, mandatory review gates configured, `.zerovity/stack.json` current, all required components present, framework-specific checks (21 CFR audit trail + e-signature, SOX segregation of duties, HIPAA PHI encryption + access control).
- `/zerovity:maturity-gate` — prints current L level and next-level requirements. Levels defined inline in `templates/commands/zerovity/maturity-gate.md:12-22`:
  - **L0** — ad-hoc.
  - **L1 — Structured** — Zerovity commands installed, coding-standards active, session audit trail.
  - **L2 — Governed** — L1 + review gates + secret scanning + client profile + security-review skill.
  - **L3 — Optimized** — L2 + TDD workflow + e2e testing + deployment patterns + architecture review gate.
  - **L4 — Continuously improving** — L3 + audit reporting + maturity tracking + pod performance metrics.
- `/zerovity:audit-report` — formats `.zerovity/audit.jsonl` (sessions, commands, review gates, secret events, stack changes) as compliance evidence.

### 10.3 Multi-client

- `/zerovity:init-client` — first-time profile setup for a project.
- `/zerovity:switch-client [profile-id]` — swap the active profile in-place; regenerates CLAUDE.md, AGENTS.md, `.github/copilot-instructions.md`.

### 10.4 Compliance packs — status

The spec calls out compliance packs (`compliance-packs/21cfr-part11`, etc.) as installable skill bundles. Today, compliance obligations are expressed via the profile's `review_gates` array and `governance` object (see `profiles/pharma-regulated.json`), not as separate skill directories. There are no `templates/skills/compliance-packs/*` today. See "Not yet implemented" at the end.

---

## 11. Knowledge graph

Two independent graphs coexist:

### 11.1 Native Zerovity graph (zero-dep)

- Builder: `zerovity-platform/scripts/build-knowledge-graph.js` — copied into the project's `scripts/` by `installzerovityCore()` (`src/install-zerovity-core.js:62-72`) so `node scripts/build-knowledge-graph.js` works in every install.
- Sources: TypeScript, JavaScript, Python, Go, Java, C#, Ruby, PHP, Rust files.
- Node kinds: `file`, `module`, `class`, `function`. Edge kinds: `contains`, `imports`, `calls`, `extends`.
- Artifacts (all under `.zerovity/knowledge/`):
  - `graph.json` — machine-queryable nodes + edges.
  - `graph.html` — self-contained force-directed viewer.
  - `GRAPH_REPORT.md` — hub modules, most-imported files, external deps, orphans.
- Cap: 1500 files by default (`--max <n>` to raise).
- `--rich` flag: shells out to the external `graphify` CLI when installed for a deeper tree-sitter-based parse and merges results. Falls back cleanly to native.

### 11.2 Query API

`.zerovity/hooks/lib/graph-query.cjs`:

```
node .zerovity/hooks/lib/graph-query.cjs <term>              # 2-hop BFS neighbourhood
node -e "console.log(JSON.stringify(require('./.zerovity/hooks/lib/graph-query.cjs').impact(process.cwd(),'src/foo.ts'),null,2))"
```

`query(cwd, term, { maxHops })` seeds nodes whose id/label/file contains `term`, then BFS-expands. `impact(cwd, filePath)` returns direct dependents + dependencies.

### 11.3 Consumers

- **`/zerovity:onboard-codebase`** — builds the graph as step 3, reads `GRAPH_REPORT.md` before recommending work.
- **`/zerovity:invariant-catalog`** — reads `graph.json` to propose architecture-boundary invariants.
- **`/zerovity:fine-tune`** — injects hub/contract summaries into agents.
- **`codebase-context.js` hook** — injects the relevant subgraph into `UserPromptSubmit`.

### 11.4 Understand-Anything (separate graph)

`/zerovity:understand-anything*` uses a different, AI-powered graph produced by the Understand-Anything plugin at `~/.understand-anything-plugin`. That graph lives in `.understand-anything/knowledge-graph.json`, has its own Vite dashboard, and a seven-phase AI analysis pipeline. It is complementary to the native graph — richer semantics, but requires the plugin.

---

## 12. Autonomous build — the loop

### 12.1 `/zerovity:loop`

Command file: `templates/commands/zerovity/loop.md`.

Contract:
- Reads `REQUIREMENTS.md` (or `--requirements <path>`; or an inline description in `$ARGUMENTS` if no file).
- Loads three files, in order, before any work: `.zerovity/loop/PROCESS.md`, `.zerovity/loop/SELF_IMPROVE.md`, `.zerovity/stack.json`.
- Streams every action to `.zerovity/loop/snapshot.json` via `node .zerovity/loop/lib/emit.cjs`.
- Runs Phase 0 (bootstrap) → 1 (Intent / freeze spec) → 2 (Implementation) → 3 (Verification) → 4 (Self-correction, budgeted per phase, default 5) → 5 (Self-improve — mandatory) → 6 (Complete).
- Emits every file edit, command run, test result, skill consulted, and reflection. If an event is not emitted, from a compliance standpoint it did not happen.
- **Blocked phases do NOT halt the loop.** They escalate to the dashboard in red and the loop moves to the next phase.
- **Phase 5 (self-improve) is mandatory.** The command may not exit without following `SELF_IMPROVE.md` in full — it updates PROCESS.md and SELF_IMPROVE.md itself so subsequent runs are measurably better.

Skill gate: `/zerovity:loop`'s preflight (`loop.md:39-47`) refuses to run if `.zerovity/loop/` is missing — i.e. the `zerovity-loop` skill isn't in the profile. Default, `enterprise-standard`, and `greenfield-startup` ship it.

### 12.2 PROCESS.md and SELF_IMPROVE.md

Seeded on first install by `src/install-zerovity-core.js:91-97` — **never overwritten on `--update`** so the compounding learning persists across reinstalls. `PROCESS.md` documents the six-phase protocol; `SELF_IMPROVE.md` documents the reflection protocol. Both are markdown, both are edited by the loop itself between runs.

The `[[PROCESS]]` and `[[SELF_IMPROVE]]` wikilinks in these files are conventions — they mean "read the sibling file", not a wiki system.

### 12.3 Dashboard mechanics

Live dashboard: `templates/loop/dashboard/launch.js`.

- Zero-dep localhost HTTP server on 127.0.0.1. Candidate ports: 47331–47335, then OS-assigned.
- Serves `zerovity-loop.html` at `/`, `snapshot.json` at `/snapshot.json` (polled every 5 s), static assets under `/static/`.
- If it cannot bind any port, falls back to printing a `file://` URL for the HTML — the poll may need a manual refresh.
- `--detach` — **required on Windows PowerShell.** Re-spawns itself with `spawn(process.execPath, [...], { detached: true, stdio: 'ignore', windowsHide: true })` and exits, returning the shell prompt immediately (`launch.js:69-81`). PowerShell rejects trailing `&` as a parse error, so `/zerovity:loop` and `/zerovity:story-loop` always use `--detach` (see `loop.md:88-92`, `PROCESS.md:24-30`).
- `--once` — print URL and shut down after first snapshot emit (used when the loop expects to re-launch).
- `--open` — auto-opens the default browser.

### 12.4 Event emitter

`templates/loop/lib/emit.cjs`. Called as:

```
node .zerovity/loop/lib/emit.cjs <stage> <level> "<message>" [flags]
  stage:  intent | implementation | verification | self_improve | complete | escalation
  level:  info | success | warning | error

Flags:
  --phase <id>              set current phase before emitting
  --phase-name <name>       override phase_name on this event
  --data '<json>'           attach JSON payload
  --tokens <n>              record N tokens spent
  --set-phase-status <s>    pending | verified | blocked

Meta-commands (no event, state change only):
  --init "<title>"          reset snapshot
  --set-phases '[...]'      replace phase manifest
  --freeze-spec             mark spec_frozen = true
  --plan-exists             mark planExists = true
  --services '[...]'        set services list
```

### 12.5 `/zerovity:story-loop` — JIRA-driven

Command file: `templates/commands/zerovity/story-loop.md`. It is a **thin wrapper** around `/zerovity:loop` — it does not duplicate PROCESS.md.

Flow (`story-loop.md:155-497`):
1. **Bootstrap + whoami** — start dashboard with `--detach`, `emit --init`, call the JIRA MCP `whoami` tool. Warn (but continue) if the MCP account differs from `CLAUDE.md`'s `# userEmail`.
2. **Select story** — `--issue <KEY>` for a specific ticket; otherwise JQL `assignee = currentUser() AND status in (...)` (default statuses: `"To Do,In Progress"`), sorted by priority + updated. If the queue is empty, abort — no fabricated requirements.
3. **Materialise** — write `.zerovity/loop/story/REQUIREMENTS.md` in a strict shape (description + acceptance criteria bullets extracted heuristically + subtasks + linked issues). Stash raw JIRA JSON in `.zerovity/loop/story/<KEY>.json`. Never overwrite the project-root `REQUIREMENTS.md`.
4. **Step 2b (critical) — bootstrap the phase manifest on the dashboard.** Derive phases in this order: subtasks → acceptance-criteria bullets → single-phase fallback. Push via `emit --set-phases '[...]' --freeze-spec`. **Skipping this leaves the dashboard's "current phase", "total phases", and Build Sequence sections empty for the whole run** even though the loop is running — see §16 troubleshooting.
5. **Delegate to PROCESS.md** — same six phases as `/zerovity:loop`, with `$STORY_REQ` as the requirements path.
6. **Evidence capture during Phase 3** — screenshots from Playwright/Cypress under `.zerovity/loop/story/evidence/`, dashboard capture (if launcher supports it), `tests.log`, coverage/report zips. Failures are non-blocking warnings.
7. **Commit** — `git add -A` and a well-formed commit message referencing the JIRA key. Never `--no-verify`. `--push` only pushes when the branch already has an upstream — never silently creates a remote branch.
8. **Close on JIRA** — comment with result + phases + iterations + commit SHA + blocker list, attach every file from `.zerovity/loop/story/evidence/`, transition. Transition-name matching is case-insensitive with fallbacks `Done`, `Resolve Issue`, `Resolved`, `Complete`, `Close Issue`, `Closed`. If no matching transition exists in this workflow, add a comment explaining the human must move it manually.
9. Skip step 8 entirely if `--dry-run-jira`.

MCP discovery: `story-loop.md:57-91` uses `ToolSearch` to find the JIRA MCP tools since names vary by server (Atlassian's official server, community servers). Required roles: whoami, search, get-issue, add-comment, add-attachment, transition. If `whoami` or `search` is missing, abort. Others degrade to best-effort.

Playwright evidence: preflight checks `.zerovity/stack.json.testing.e2e` for `"playwright"` and probes for `playwright.config.*`. If stack says Playwright but no config → warns and suggests `/zerovity:bootstrap-e2e`. Never aborts — degrades to log-only evidence.

### 12.6 Playwright bootstrap

Command file: `templates/commands/zerovity/bootstrap-e2e.md`. Helper: `src/bootstrap-playwright.js`.

Detects the package manager (`bun.lockb` → `pnpm-lock.yaml` → `yarn.lock` → `package-lock.json` → npm; respects `packageManager` in `package.json`), adds `@playwright/test` as a devDependency, downloads browsers (`chromium` by default), writes `playwright.config.ts` or `.js`, scaffolds `tests/e2e/smoke.spec.<ext>`, adds `e2e`, `e2e:ui`, `e2e:headed`, `e2e:report` npm scripts (only if absent), and updates `.gitignore`. Idempotent — never overwrites an existing config or existing script keys.

`--with-deps` — passes `--with-deps` to `playwright install`. On Linux this apt-installs system libraries and requires root. See §16.

---

## 13. Multi-platform install targets

Each per-platform installer lives in `src/install-<platform>.js` and is called from `bin/install.js`'s `runInstallers()` (`bin/install.js:450-516`). Every installer receives `{ targetDir, profile, stack, components }`. `installzerovityCore()` runs first for all of them.

| Platform | Target dirs | What's generated | Native hooks |
|---|---|---|---|
| **Claude Code** (`install-claude.js`) | `.claude/commands/zerovity/`, `.claude/skills/<name>/SKILL.md`, `.claude/agents/zerovity-<name>.md`, `.claude/settings.json` (merged), `.zerovity/hooks/`, `CLAUDE.md`. Vendored engine at `~/.claude/get-things-done/` (registered via `engine-registry.js` so uninstall doesn't nuke it while other projects reference it). | CLAUDE.md via `generate-claude-md.js`; commands via `generate-commands.js` (rewrites `/gsd:` → `/zerovity:`). | Yes — full hook wiring per §8. |
| **VS Code + Copilot** (`install-vscode.js`) | `.github/copilot-instructions.md`, `.vscode/settings.json` (merged under `zerovity.*`), `.vscode/extensions.json` (recommends `github.copilot`, `github.copilot-chat`), `.github/prompts/zerovity/` (workflows + references + `.prompt.md` files), `AGENTS.md`. Checks Copilot extension via `code --list-extensions`. | `generate-copilot-instructions.js`. | No — invariants via `/zerovity:invariant-check` and CI. |
| **Cursor** (`install-cursor.js`) | `.cursor/commands/zerovity/`, `.cursor/rules/<pack>/*.md` (with `alwaysApply: false` YAML frontmatter added by `toFrontmatterFormat`), `.cursor/hooks/`, `.cursor/skills/`, `.cursor/mcp.json`, `AGENTS.md`. | Rules rewritten to Cursor frontmatter format. | Yes — Cursor supports hooks. |
| **Copilot CLI (standalone)** (`install-copilot-cli.js`) | `.github/copilot/instructions.md`, `.github/copilot/skills/`. | | No. |
| **Codex** (`install-codex.js`) | `.codex/config.toml`, `.codex/AGENTS.md`, `.agents/skills/`. | | No. |
| **OpenCode** (`install-opencode.js`) | `.opencode/opencode.json`, `.opencode/instructions/`. | | No. |
| **Gemini** (`install-gemini.js`) | Gemini CLI config + AGENTS.md. | | No. |
| **Antigravity** (`install-antigravity.js`) | `.agent/commands/zerovity/`, `.agent/skills/`, `.agent/agents/`, `.agent/config.json`. | | No. |
| **Kiro** (`install-kiro.js`) | `.kiro/skills/<name>/SKILL.md` with Kiro's frontmatter shape, `.kiro/agents/`, `.kiro/steering/` (tech-stack + coding-standards steering docs generated by `kiro-content.js`). | | Yes — Kiro supports hooks. |

`AGENTS.md` is generated by `src/generate-agents-md.js` and serves as the cross-tool agent config (Cursor, Codex, Copilot all read it). `.github/copilot-instructions.md` is the Copilot-primary surface — generated by `src/generate-copilot-instructions.js`.

Command generation is centralised in `src/generate-commands.js` — one parser reads `templates/commands/zerovity/*.md` (structured `<objective>/<context>/<process>` or flat markdown) and emits Claude Code aliases, Copilot `.prompt.md` files, and Cursor MDC files.

---

## 14. Extending the platform

Adding new content is data-driven — you rarely have to touch `bin/install.js`.

### 14.1 New command

1. Create `templates/commands/zerovity/<name>.md` with YAML frontmatter: `name`, `description`, optional `argument-hint`, `allowed-tools`. Body: `<objective>`, `<process>`, `<safety>` XML sections (structured) OR just plain markdown (flat — the whole body becomes the process block).
2. If it should appear in `/zerovity:help`, edit `templates/commands/zerovity/help.md`.
3. Reinstall: `node bin/install.js --update`.

### 14.2 New agent

1. Add `templates/agents/<name>.md` (core) or `templates/agents/zerovity/<name>.md` (enterprise).
2. Register the name in `src/constants.js` (`AGENT_NAMES` or `ENTERPRISE_AGENT_NAMES`).
3. If it depends on skills, add the mapping in `src/agent-skill-map.json` — `inject-agent-skills.js` reads this to inject `Related skills:` into the agent body at install.
4. Reinstall.

### 14.3 New skill

1. Add `templates/skills/<name>/SKILL.md` with YAML frontmatter (`name`, `description`).
2. Add the skill to `src/component-map.json` under the appropriate node (`languages`, `frameworks`, `databases`, `orms`, `infrastructure`, `testing`, `apiStyles`, `profiles.regulated`, `profiles.modernization`, or `always`) so the mapper picks it up.
3. Also add it to `component-map.json:allKnown.skills` so the skipped-list is honest.
4. If a client profile should force it, add the skill name to that profile's `skills` array.
5. Reinstall.

### 14.4 New hook

See §8.3.

### 14.5 New invariant

`/zerovity:invariant-catalog` is the canonical path. Manual: edit `.zerovity/invariants/catalog.json` following the schema documented in `templates/agents/zerovity/invariant-catalog.md`. The engine loads it on next tool call.

### 14.6 New rule pack

1. Create `templates/rules/<lang>/{coding-style,patterns,security,testing,hooks}.md`.
2. Add a mapping in `src/component-map.json:languages`:
   ```json
   "yourlang": { "rules": ["yourlang"], "skills": [], "agents": [] }
   ```
3. Add `yourlang` to `component-map.json:allKnown.rules`.
4. Reinstall.

### 14.7 New profile

1. Add `profiles/<id>.json` conforming to `profiles/_schema.json`.
2. Required fields: `profile_id`, `version`, `engagement`, `rules`, `skills`, `agents`, `hooks` — validation in `src/profile-loader.js:56-79`.
3. Optional `review_gates` (array) and `governance` (object).
4. If the profile is regulated, add its id to the `REGULATED_PROFILES` set in `src/map-components.js:139-142` so it picks up `profiles.regulated` agents.
5. The profile now appears in `listProfiles()` and the installer's profile picker.

---

## 15. Multi-platform notes and gotchas

### 15.1 Shell portability

- **Never use `&` for backgrounding.** PowerShell rejects it as a parse error. `templates/loop/dashboard/launch.js:69-81` implements `--detach` as a cross-platform replacement (re-spawns itself with `detached:true`, `stdio:'ignore'`, `windowsHide:true`). Both `/zerovity:loop` and `/zerovity:story-loop` use `--detach`.
- The vendored engine's markdown workflows still contain some POSIX-only shell (`ls playwright.config.*`, `$(...)`). These are executed by an AI agent, not a raw shell — the agent adapts them per platform. When you're translating a snippet by hand, remember the target shell.
- Bash's `${VAR:-default}` and heredocs work in the emit examples because they're run by the agent in whatever shell it opens.

### 15.2 Windows paths

- Installer uses `path.join()` throughout — never hardcoded separators.
- `.zerovity/` and platform-specific directories use forward slashes in docs but resolve correctly.
- `windowsHide: true` in child_process spawns prevents flashing console windows.

### 15.3 Global vs local install

- **Local** (`--local`, default) installs into `process.cwd()`. `.zerovity/`, `.claude/`, `CLAUDE.md`, etc. all under project root.
- **Global** (`--global`) installs into `os.homedir()`.
- **Both** installs local overlay on top of a global base.
- Vendored engine (`get-things-done/`) always lives at `~/.claude/get-things-done/` regardless of scope, because command markdown files reference `@~/.claude/get-things-done/workflows/...` and those paths resolve against `$HOME` (`src/install-claude.js:16-21`). Multiple projects share one engine copy; `engine-registry.js` records which projects use it so `--uninstall` doesn't rip it out from under the others. `--purge-engine` is the escape hatch.
- **Global install has no `package.json` — Playwright bootstrap is skipped for global scope** (`bin/install.js:751`).

---

## 16. Troubleshooting

### 16.1 Dashboard launch fails on Windows PowerShell

Symptom: `node .zerovity/loop/dashboard/launch.js --open &` returns a parse error.

Fix: use `--detach` instead of `&`. All shipped commands already do; only ad-hoc invocations hit this.

### 16.2 Empty timeline / "Planning the build…" during implementation

Symptom: The loop is running, files are being edited, but the dashboard's "current phase", "total phases", and Build Sequence sections are empty.

Root cause: Phase manifest was never pushed via `emit --set-phases '[...]'`. The dashboard only shows the four fixed meta-stages (Intake / Clarify & Freeze / Architecture & Plan / Complete) until real phases arrive.

Fix: For `/zerovity:story-loop`, **Step 2b** exists specifically to push the manifest before delegating to PROCESS.md (`templates/commands/zerovity/story-loop.md:274-318`). If you're writing a custom loop wrapper, do the same — derive phases from your source (subtasks → acceptance criteria → single-phase fallback), then `emit --set-phases '[...]' --freeze-spec` before any Phase 1 work.

### 16.3 Playwright bootstrap fails on Linux CI without root

Symptom: `--with-deps` errors out with permission-denied on `apt-get install`.

Fix: On Linux, `--with-deps` needs sudo. The command file (`bootstrap-e2e.md:146-158`) says: detect no-TTY, print the exact `sudo` command, continue with a best-effort no-deps install. Do not silently retry.

### 16.4 Missing `playwright.config.*`

Symptom: `/zerovity:story-loop` warns `stack.testing.e2e = playwright but no playwright.config.* found`, evidence degrades to log-only.

Fix: `/zerovity:bootstrap-e2e` in a separate terminal, then re-run the story-loop.

### 16.5 `Cannot find module` from install typos

Symptom: `node bin/install.js` throws `Cannot find module '../src/install-foo'` after adding a platform.

Fix: The list of installers is imported at the top of `bin/install.js:21-32`. Every new `install-<platform>.js` needs a `require(...)` there AND a case in `runInstallers()`'s switch statement (`bin/install.js:473-483`).

### 16.6 Stale hooks — settings.json merge rules

Symptom: You updated a hook script but it still runs the old command.

`.claude/settings.json` is merged, not overwritten (`src/install-claude.js:151-175`). Hooks are de-duplicated by exact command string. If the command string didn't change, the merge is a no-op and your update lands correctly. If you changed the command name, the OLD entry is not removed automatically — either delete it manually from `settings.json` or run `--uninstall` then `--update`.

Never nest `hooks` or `permissions` under `zerovity` — Claude Code reads them at the top level only.

### 16.7 JIRA MCP tools not found

Symptom: `/zerovity:story-loop` reports "JIRA MCP tools discovered: (empty)" and aborts.

Fix: Configure a JIRA MCP server (Atlassian's official or a community one) via your platform's MCP config (e.g. `.cursor/mcp.json`, `~/.claude.json`, or the platform's UI). The command uses `ToolSearch` to auto-discover the actual tool names in the current session — it doesn't hardcode `jira_*`.

If only some tools are available: whoami and search are required; add-comment / add-attachment / transition degrade gracefully with warnings.

### 16.8 `/zerovity:loop` refuses to start

Symptom: `.zerovity/loop/ is missing — the zerovity-loop skill is not installed.`

Fix: The `zerovity-loop` skill is opt-in for regulated profiles. Add `"zerovity-loop"` to your profile JSON's `skills` array and re-run `npx zerovity-platform --update` (see `templates/commands/zerovity/loop.md:41-45`).

### 16.9 Stale `.zerovity/stack.json` on `--update`

Symptom: `--update` errors with `Could not parse stack.json`.

Fix: `--update` reads `.zerovity/stack.json` as the authoritative record of what to reinstall. Corrupt / hand-edited JSON aborts the update rather than silently defaulting (`bin/install.js:624-631`). Either fix the JSON or delete the file and run a fresh install.

---

## 17. File and directory reference

### 17.1 `.zerovity/` layout (post-install)

```
.zerovity/
├── stack.json                # authoritative — installed components + versions
├── audit.jsonl               # append-only session log
├── .session-context.json     # per-session cache written by session-start hook
├── hooks/
│   ├── audit-trail.js
│   ├── codebase-context.js
│   ├── governance-gate.js
│   ├── invariant-check.js
│   ├── knowledge-sync.js
│   ├── secret-scanner.js
│   ├── session-end.js
│   ├── session-start.js
│   ├── spec-validator.js
│   ├── suggest-compact.js
│   └── lib/
│       ├── invariants.cjs    # zero-dep engine
│       └── graph-query.cjs   # graph BFS API
├── invariants/
│   └── catalog.json          # placeholder or authored catalog
├── knowledge/                # /zerovity:learn* artifacts + graph.json / graph.html / GRAPH_REPORT.md
├── inputs/                   # drop-zone for mandates, security policies, exemplars
├── loop/
│   ├── PROCESS.md            # editable — /zerovity:loop rewrites
│   ├── SELF_IMPROVE.md       # editable — /zerovity:loop rewrites
│   ├── snapshot.json         # live dashboard state
│   ├── dashboard/
│   │   ├── launch.js
│   │   └── zerovity-loop.html
│   ├── lib/
│   │   ├── emit.cjs
│   │   └── snapshot.cjs
│   └── story/                # /zerovity:story-loop artifacts (REQUIREMENTS.md, <KEY>.json, evidence/)
└── CONSTITUTION.md           # optional — engineering principles
```

### 17.2 Key config files

- `.zerovity/stack.json` — DO NOT hand-edit unless you have to. `--update` reparses it; `--add-tech` amends it. Corrupt files abort updates.
- `.claude/settings.json` (or platform equivalent) — Zerovity hooks and permissions live at the TOP LEVEL. Zerovity marker is `zerovity: { managed: true, hooksInstalled: [...] }`.
- `.vscode/settings.json` — Zerovity keys live under `zerovity.*`, plus a small number of `github.copilot.*` entries. Existing non-Zerovity keys never overwritten.
- `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md` — regenerated on every `--update`. Do not hand-edit — write additions into the profile JSON or add a skill instead.
- `profiles/<id>.json` — authoritative per-client override; validated against `profiles/_schema.json`.

### 17.3 Safe-to-delete

- `.zerovity/audit.jsonl` — safe if you don't need the history. Rotated on size when `ZEROVITY_AUDIT_MAX_BYTES` is set.
- `.zerovity/loop/snapshot.json` — safe; the next loop run regenerates it via `emit --init`.
- `.zerovity/loop/story/` — safe once tickets are shipped.
- `.zerovity/knowledge/` — safe; `/zerovity:learn` regenerates.
- `.zerovity/.session-context.json` — safe; regenerated by `session-start.js`.

### 17.4 NOT safe to delete

- `.zerovity/stack.json` — required for `--update` and every hook that reads `stack.profile`.
- `.zerovity/invariants/catalog.json` — deleting removes enforcement. Prefer setting all severities to `info`.
- `.zerovity/loop/PROCESS.md` and `SELF_IMPROVE.md` — hold compounding self-improvement history. `installzerovityCore()` explicitly refuses to overwrite them.

---

## 18. Environment variables

Every `ZEROVITY_*` variable actually referenced in code:

| Variable | Consumer | Effect |
|---|---|---|
| `ZEROVITY_STRICT_SPEC` | `templates/hooks/zerovity/spec-validator.js:12,31,93,101` | When set to `"1"`, spec-validator hook blocks commits on spec-branch violations. Warn-only otherwise. Also referenced in `templates/hooks/hooks.json:80`. |
| `ZEROVITY_AUDIT_MAX_BYTES` | `templates/hooks/zerovity/session-end.js:14,31` | Max size of `.zerovity/audit.jsonl` before rotation. `parseInt(..., 10)`; falls back to a default when absent or invalid. |
| `ZEROVITY_WORKSTREAM` | `get-things-done/references/workstream-flag.md`, `scripts/migrate-gsd-refs.js` | Vendored engine's per-instance workstream selector. |
| `ZEROVITY_WS` | `get-things-done/workflows/*.md`, `scripts/migrate-gsd-refs.js` | Vendored engine's workstream shorthand — interpolated into workflow routing. |
| `ZEROVITY_SESSION_KEY` | `get-things-done/references/workstream-flag.md` | Per-terminal session key so parallel sessions in the same repo pick different workstreams. |
| `ZEROVITY_PROFILE` | `src/generate-instruction-files.js:522` | Referenced in generated instruction files (used at agent runtime to know the active profile). |
| `ZEROVITY_ENV` | `src/generate-instruction-files.js:523` | Environment tag (dev/stage/prod) surfaced to agents. |
| `ZEROVITY_DIR` | `src/generate-agents-md.js:8,18` | Override for the runtime state directory (defaults to `.zerovity/`). |
| `ZEROVITY_COMMANDS` | `src/generate-commands.js:102,521` | Override for the commands source directory. |

Other environment reads relevant to Zerovity behaviour: `CLAUDE_SESSION_ID` (audit correlation), `DEBUG` (installer stack traces on fatal errors — `bin/install.js:888`), `CI` (Playwright config toggles retries + workers).

---

## 19. Not yet implemented / documented gaps

Cross-checked against the spec and codebase:

- **Compliance packs** (`skills/compliance-packs/{21cfr-part11,sox-controls,hipaa}/`) — the spec calls for a modular pack per framework, but today compliance is expressed only via profile `review_gates` + `governance` object. Adding a pack means adding new skills under `templates/skills/` and mapping them in `component-map.json:profiles.regulated`. Nothing enforces framework-specific patterns beyond the profile-loader's hooks (`governance-gate`) and the free-text `/zerovity:governance-check` command.
- **Verify-work integration seam (Seam 4 from spec)** — Quality gates (AgentShield + code-review + test-coverage + governance-check) writing `.planning/{phase}-QUALITY-GATE.md` are not wired into the shipped `/zerovity:verify-work` vendored command. Individual reviewer agents exist and can be invoked, but there is no automated aggregation into a QUALITY-GATE artifact.
- **`--check-update`** — flag is parsed, but the implementation is stub (`bin/install.js:579-582`) — it prints the GitHub URL and exits.
- **Custom-profile flow** — the installer accepts `custom` and prompts for an id, but there is no client-discovery questionnaire yet (spec section 2.2 step 5). It creates the id but not the JSON — you have to author `profiles/<id>.json` yourself.
- **`from_stack: true` profile syntax from spec §5** — profiles today use plain `skills`/`agents`/`hooks` arrays. The `mapComponents` merger achieves the same result functionally (stack-derived + profile-forced), but the spec-level `from_stack: true` sugar is not implemented.
- **`--copilot-cli` standalone** — installer is present (`src/install-copilot-cli.js`), but it only lays down instructions + skills; there is no dedicated Copilot-CLI command generator on par with the VS Code installer.
- **`architecture-copilot` and `pod-maturity` skills** — declared as always-installed for profiles, present as skill directories, but the commands that would consume them (an architecture-review gate wired to `/zerovity:ship`, pod metrics tracking) aren't wired.
- **`.zerovity/plugins/registry.json`** — `/zerovity:plugin` references this file for a plugin registry, but the file isn't seeded by the installer. Today the plugin catalog is embedded in the command markdown.

Everything else in the playbook is backed by shipped code.
