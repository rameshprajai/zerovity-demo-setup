# Zerovity in Kiro — Playbook

> **TL;DR** — Yes, Zerovity has first-class Kiro support. Skills, agents,
> steering context, hook events, and every `/zerovity:*` slash command
> all install into `.kiro/` in the shape Kiro expects. This document is
> the end-to-end guide: what's supported, how to install, what actually
> lands where, how to use it day-to-day, and what to watch for.

---

## 1. Executive summary

Kiro is a **first-class install target** alongside Claude Code and Cursor.
The installer (`zerovity-platform/src/install-kiro.js`) is a purpose-built
module — it doesn't share code paths with Claude Code, and it lays out
files exactly the way Kiro's runtime looks for them.

Coverage snapshot:

| Zerovity concept          | Kiro concept            | Location                          | Auto-activates? |
|---------------------------|-------------------------|-----------------------------------|-----------------|
| Skill                     | Kiro workspace skill    | `.kiro/skills/<name>/SKILL.md`    | Yes — description matching |
| Agent                     | Kiro **power**          | `.kiro/powers/zerovity-<name>/POWER.md` | Yes — keyword matching |
| Always-on context         | Kiro **steering** files | `.kiro/steering/*.md`             | Always — every session |
| Slash command             | Kiro skill (slash-invocable) | `.kiro/skills/zerovity-<cmd>/SKILL.md` | On `/zerovity-<cmd>` |
| Hook script               | Kiro event hook         | `.kiro/hooks/*.js` + `.kiro/hooks/zerovity-hooks.json` | On `onOpen` / `onSave` / `onClose` |
| Cross-tool agent roster   | `AGENTS.md`             | Project root                      | Read by Kiro + Cursor + Codex + Copilot |
| Loop / invariants / graph | Platform-neutral core   | `.zerovity/` (same everywhere)    | Ambient — read by any tool |

Everything the installer generates is scoped to the current workspace —
no global writes, no user-home config.

---

## 2. Install

### 2.1 Detection

`src/detect-platforms.js` looks for Kiro in this order:

1. `kiro --version` on `PATH` — the strongest signal.
2. Standard install locations:
   - macOS: `/Applications/Kiro.app`
   - Windows: `%LOCALAPPDATA%\Programs\Kiro`
   - Linux: `~/.local/share/kiro`
3. A `.kiro/` directory in the current project (fallback — set by the installer itself, so treated as weak evidence).

If any of these hits, the installer pre-checks Kiro in the platform picker.

### 2.2 Non-interactive install

```bash
zerovity --kiro
# or, alongside other platforms:
zerovity --claude --kiro --cursor
# or, everything detected on the machine:
zerovity --all
```

### 2.3 Interactive install

```bash
zerovity
```

- The banner runs `detectPlatforms()` and shows what was found.
- Multi-select prompt shows every supported platform; Kiro is pre-checked if detected.
- Tech-stack questionnaire runs next — answers here shape which skills are picked (see §4 and §7).
- Client-profile prompt.
- Installation plan preview → confirm → per-platform installer runs.

### 2.4 What ends up on disk

```
<project root>/
├── .kiro/
│   ├── skills/
│   │   ├── coding-standards/        SKILL.md   ← Zerovity skill in Kiro format
│   │   ├── security-review/         SKILL.md
│   │   ├── tdd-workflow/            SKILL.md
│   │   ├── verification-loop/       SKILL.md
│   │   ├── <stack-specific>/        SKILL.md   ← react-patterns, django-tdd, etc.
│   │   ├── understand/              SKILL.md   ← Understand-Anything family
│   │   ├── understand-chat/         SKILL.md
│   │   ├── understand-diff/         SKILL.md
│   │   ├── zerovity-loop/           SKILL.md   ← Zerovity commands as skills
│   │   ├── zerovity-plan-phase/     SKILL.md
│   │   └── zerovity-<every command>/ SKILL.md
│   ├── powers/
│   │   ├── zerovity-planner/
│   │   │   ├── POWER.md
│   │   │   └── steering/planning-workflow.md
│   │   ├── zerovity-architect/       (+ steering/architecture-workflow.md)
│   │   ├── zerovity-tdd-guide/       (+ steering/tdd-workflow.md)
│   │   ├── zerovity-code-reviewer/   (+ steering/review-workflow.md)
│   │   ├── zerovity-security-reviewer/ (+ steering/security-workflow.md)
│   │   ├── zerovity-spec-writer/     (+ steering/spec-workflow.md)
│   │   ├── zerovity-workflow-orchestrator/ (+ steering/gtd-workflow.md)
│   │   ├── zerovity-build-error-resolver/  POWER.md
│   │   ├── zerovity-doc-updater/           POWER.md
│   │   └── zerovity-knowledge-curator/     POWER.md
│   ├── steering/
│   │   ├── tech-stack.md            ← always-on: your active stack + version constraints
│   │   ├── coding-standards.md      ← always-on: language-aware conventions
│   │   ├── security.md              ← always-on: security baseline (OWASP)
│   │   └── skills-roster.md         ← always-on: what skills are available
│   ├── hooks/
│   │   ├── session-start.js         ← copied from templates/hooks/zerovity/
│   │   ├── session-end.js
│   │   ├── audit-trail.js
│   │   ├── secret-scanner.js
│   │   ├── suggest-compact.js
│   │   ├── knowledge-sync.js
│   │   ├── spec-validator.js
│   │   ├── invariant-check.js
│   │   ├── governance-gate.js
│   │   ├── command-events.js
│   │   ├── codebase-context.js
│   │   └── zerovity-hooks.json      ← Kiro's manifest (name, script, trigger)
│   └── agents/                       ← Understand-Anything ua-* agents
├── .zerovity/                         ← Platform-neutral core (SAME as every other platform)
│   ├── hooks/…                        ← Source of truth for hook scripts
│   ├── loop/
│   │   ├── PROCESS.md
│   │   ├── SELF_IMPROVE.md
│   │   ├── REQUIREMENTS_TEMPLATE.md
│   │   ├── dashboard/…
│   │   └── lib/…
│   ├── invariants/catalog.json
│   ├── knowledge/                     ← Codebase knowledge graph outputs
│   ├── integrations/{ado,jira}/       ← Ticket-system REST clients
│   ├── console/index.html             ← Live agent event console
│   └── stack.json                     ← Single source of truth: what's installed
└── AGENTS.md                          ← Cross-tool agent roster
```

---

## 3. Skills — what installs and how Kiro activates them

Every skill you selected during install (or that the platform picked from
your tech stack) lands at `.kiro/skills/<name>/SKILL.md` with Kiro's
required frontmatter:

```yaml
---
name: coding-standards
description: Apply Zerovity coding standards, conventions, and style rules to code.
metadata:
  author: Zerovity Agentic Engineering Platform
  source: zerovity-platform
---
```

**How Kiro picks a skill:** when you send a prompt, Kiro matches your
intent against every workspace skill's `description` field. The closest
description wins and its `SKILL.md` body gets injected as context.

The full description table lives in `src/kiro-content.js`
(`SKILL_DESCRIPTIONS`) — 60+ skills covering:

- **Foundation:** `coding-standards`, `security-review`, `tdd-workflow`, `verification-loop`, `search-first`, `strategic-compact`, `spec-driven-dev`
- **Stack-specific patterns:** `frontend-patterns`, `backend-patterns`, `api-design`, `<language>-patterns` (python, golang, django, springboot, laravel, dotnet, swift, cpp, perl, …), `<database>-patterns`
- **Testing:** `e2e-testing`, `<language>-testing`, `<framework>-verification`
- **Security:** `<framework>-security` (django-, springboot-, laravel-, dotnet-, perl-)
- **Operations:** `docker-patterns`, `deployment-patterns`, `database-migrations`
- **Enterprise:** `ai-governance`, `client-onboarding`, `review-gates`, `pod-maturity`, `architecture-copilot`, `adr-management`, `migration-framework`
- **Understand-Anything:** `understand`, `understand-chat`, `understand-diff`, `understand-explain`, `understand-onboard`, `understand-domain`, `understand-dashboard`, `understand-knowledge`

**Manual invocation:** type `/` in Kiro chat and the skill list appears —
every installed skill is slash-invocable by name.

---

## 4. Powers (agents) — the 10 Zerovity agents in Kiro

Zerovity agents become Kiro **powers** — auto-activating role-based
assistants. Each power lives at `.kiro/powers/zerovity-<agent>/POWER.md`
with a keyword list Kiro matches against your prompt:

| Power                          | Auto-activates on                                                               | Manual invoke                       |
|--------------------------------|---------------------------------------------------------------------------------|-------------------------------------|
| `zerovity-planner`             | plan, planning, roadmap, requirements, feature, milestone, sprint, backlog       | `/zerovity-planner`                 |
| `zerovity-architect`           | architecture, design, system design, ADR, patterns, scalability, microservices   | `/zerovity-architect`               |
| `zerovity-tdd-guide`           | tdd, test driven, unit test, test first, red green refactor, coverage            | `/zerovity-tdd-guide`               |
| `zerovity-code-reviewer`       | review, code review, PR, pull request, quality, lint, standards                  | `/zerovity-code-reviewer`           |
| `zerovity-security-reviewer`   | security, vulnerability, OWASP, auth, injection, XSS, CVE                        | `/zerovity-security-reviewer`       |
| `zerovity-build-error-resolver`| build error, compile error, CI failure, pipeline error, module not found         | `/zerovity-build-error-resolver`    |
| `zerovity-doc-updater`         | documentation, docs, README, docstring, update docs                              | `/zerovity-doc-updater`             |
| `zerovity-spec-writer`         | spec, specification, requirements, EARS, design doc, RFC, PRD                    | `/zerovity-spec-writer`             |
| `zerovity-knowledge-curator`   | knowledge, decision, convention, pattern, capture, document decision             | `/zerovity-knowledge-curator`       |
| `zerovity-workflow-orchestrator`| workflow, orchestrate, pipeline, SDLC, end to end, Zerovity                     | `/zerovity-workflow-orchestrator`   |

Each power with a `steeringFiles:` entry gets its own workflow doc under
`.kiro/powers/zerovity-<agent>/steering/` (e.g. `planning-workflow.md`,
`tdd-workflow.md`, `security-workflow.md`, `spec-workflow.md`,
`gtd-workflow.md`).

---

## 5. Steering — always-on project context

Four files under `.kiro/steering/` — Kiro reads all of them at the start
of every session:

| File                    | Regenerated from                                           | What's in it |
|-------------------------|------------------------------------------------------------|--------------|
| `tech-stack.md`         | `profile` + `.zerovity/stack.json`                          | Frontend/backend/DB versions, cloud, containers, CI/CD, **hard version constraints** ("use React 19 patterns only") |
| `coding-standards.md`   | `.zerovity/stack.json`                                      | Language-tailored rules (TypeScript strict, Python type hints, Go gofmt+lint, etc.) + testing + git conventions |
| `security.md`           | Static baseline                                             | Input validation, output encoding, secrets in env, HTTPS, always-scan-for-CVEs, sensitive-area auto-activate list |
| `skills-roster.md`      | `components.skills`                                         | Every installed skill with one-line description — Kiro treats this as a menu it can offer proactively |

To regenerate steering after changing profile or stack:

```bash
node -e "require('./zerovity-platform/src/install-kiro').installKiro({targetDir: process.cwd(), profile, stack, components})"
```

Or just re-run `zerovity --kiro` — it's idempotent for steering files.

---

## 6. Slash commands

Every Zerovity command (from `get-things-done/commands/gtd/` and
`templates/commands/zerovity/`) installs as a Kiro skill with a special
`type: command` metadata tag:

```yaml
---
name: zerovity-loop
description: Autonomous build loop end-to-end for a project…
metadata:
  type: command
  source: zerovity-platform
  command: /zerovity:loop
---
```

**How you invoke them in Kiro:**

- `/zerovity-loop` → runs the loop (equivalent to `/zerovity:loop` in Claude Code)
- `/zerovity-jira-story-loop` → the Jira REST-backed autonomous story loop
- `/zerovity-ship`, `/zerovity-plan-phase`, `/zerovity-execute-phase`, `/zerovity-review`, `/zerovity-verify-work`, `/zerovity-spec`, `/zerovity-adr`, …

The `type: command` marker tells Kiro to treat activation as an
imperative — the skill body IS the action instruction, not just context.

---

## 7. Hooks — Kiro's event system

`.kiro/hooks/zerovity-hooks.json` is Kiro's manifest — it maps every
active hook to a Kiro event trigger:

| Hook                | Kiro trigger  | What it does                                                                             |
|---------------------|---------------|------------------------------------------------------------------------------------------|
| `session-start`     | `onOpen`      | Load profile + tech stack context into the session                                       |
| `session-end`       | `onClose`     | Write session summary to `.zerovity/audit.jsonl`                                         |
| `audit-trail`       | `onSave`      | Append significant events (edits, tool calls) to the JSONL audit log                     |
| `secret-scanner`    | `onSave`      | Scan file writes for hardcoded credentials before they land                              |
| `suggest-compact`   | `onSave`      | Suggest `/compact` when context usage exceeds 70%                                        |
| `invariant-check`   | `onSave`      | Run `.zerovity/invariants/catalog.json` against edited files                             |
| `spec-validator`    | `onSave`      | On feature branches, validate spec compliance before commits                             |
| `governance-gate`   | `onSave`      | Regulated profiles only — block merges without required approvals                        |
| `knowledge-sync`    | `onClose`     | At session end, detect if the codebase knowledge graph needs a refresh                   |
| `codebase-context`  | `onOpen`      | Inject learned project context (patterns, architecture) at session start                 |
| `command-events`    | multiple      | Emit events to `.zerovity/console/index.html` for the live agent console                 |

**Path note:** the manifest points at `.zerovity/hooks/` (the
platform-neutral core), not `.kiro/hooks/`. `install-zerovity-core.js`
populates `.zerovity/hooks/` for **all** platforms first, so the manifest
paths resolve. The `.kiro/hooks/*.js` copies are redundant safety —
in case a Kiro-specific runtime evolves to read them directly.

---

## 8. Day-to-day workflows

### 8.1 Start a new project

```bash
mkdir new-project && cd new-project
zerovity --kiro                # install
# Fill in .zerovity/loop/REQUIREMENTS_TEMPLATE.md → save as REQUIREMENTS.md
# Open the project in Kiro:
kiro .
# In Kiro chat:
/zerovity-new-project
```

The `zerovity-workflow-orchestrator` power picks it up from there.

### 8.2 Ask the Planner to break down a feature

In Kiro chat:

> "Plan the OAuth login feature — we need Google and Microsoft SSO, MFA, and session revocation."

`plan` + `feature` + `sprint` in your prompt auto-activates
`zerovity-planner`. Its `planning-workflow.md` steering doc drives the
output: goal → milestones → tasks → risks.

### 8.3 TDD implementation

> "I need to add password reset. Use TDD."

Keywords `tdd` and `test` fire `zerovity-tdd-guide`. Its steering doc
enforces red-green-refactor.

### 8.4 Review a PR

> "Review PR #142 for security"

Keywords `review` + `PR` + `security` fire both `zerovity-code-reviewer`
and `zerovity-security-reviewer`. Kiro composes them.

### 8.5 Run the autonomous loop

```
/zerovity-loop
```

- Loads `.zerovity/loop/PROCESS.md` and follows all six phases.
- Dashboard opens at `http://127.0.0.1:47331/` with **real-time SSE
  updates** — every `EMIT` shows up in <100ms (upgraded from the old
  5s poll in the 2026-09 release).
- Each phase loads its own skill set per the Skill Selection Matrix in
  PROCESS.md.

### 8.6 Run a Jira-driven story loop

```
/zerovity-jira-story-loop --issue PROJ-123 --push
```

Uses the zero-dependency REST client at `.zerovity/integrations/jira/`
(not an MCP server). Pulls the issue → materialises as REQUIREMENTS.md
→ runs the full loop → captures evidence → commits to a story branch
→ opens a PR via `gh` → comments back on the Jira issue → transitions
its status.

Setup: put your Jira credentials in `.env.zerovity` (see
`jira-manual-setup-guide.md`).

### 8.7 Understand the codebase before touching it

```
/understand
# → builds a knowledge graph under .zerovity/knowledge/
/understand-explain src/payment/processor.py
/understand-diff
# → blast-radius analysis of the current diff
/understand-dashboard
# → opens the visual explorer
```

---

## 9. Kiro vs. Claude Code — quick comparison

| Capability                       | Claude Code                              | Kiro                                                |
|----------------------------------|------------------------------------------|-----------------------------------------------------|
| Skill format                     | `.claude/skills/<name>/SKILL.md`         | `.kiro/skills/<name>/SKILL.md` (same shape)         |
| Skill activation                 | Description match                        | Description match — same mechanism                  |
| Agent format                     | `.claude/agents/<name>.md`               | `.kiro/powers/zerovity-<name>/POWER.md` (renamed)   |
| Agent activation                 | `Agent()` tool call                      | Keyword auto-match OR `/zerovity-<agent>`           |
| Steering / always-on context     | `CLAUDE.md` at project root              | `.kiro/steering/*.md` (multiple files)              |
| Hooks / events                   | `.claude/settings.json` `hooks` object   | `.kiro/hooks/zerovity-hooks.json` manifest          |
| Slash command host               | `.claude/commands/zerovity/*.md`         | `.kiro/skills/zerovity-<cmd>/SKILL.md`              |
| Command namespace                | `/zerovity:<cmd>`                        | `/zerovity-<cmd>` (dash — Kiro doesn't use colons)  |
| Permission gating                | `permissions.allow` in settings.json     | Runtime permission dialogs                          |
| Live agent console               | Via `command-events.js` hook             | Same hook writes the same `.zerovity/console/`      |
| Loop dashboard                   | Same — `.zerovity/loop/dashboard/`       | Same — the dashboard is platform-agnostic           |

**Bottom line:** Every Zerovity capability you use in Claude Code has
an equivalent in Kiro. Names change slightly (powers, dash-separator);
mechanics are the same.

---

## 10. Known caveats

### 10.1 Sub-directory cwd trap

Same as Claude Code: if Kiro is opened at a **subdirectory** of the
install root, relative paths in `.kiro/hooks/zerovity-hooks.json` won't
resolve. Fix with a Windows junction (or POSIX symlink):

```powershell
# Windows PowerShell
New-Item -ItemType Junction `
  -Path 'C:\project\subdir\.zerovity' `
  -Target 'C:\project\.zerovity'
```

```bash
# macOS / Linux
ln -s ../.zerovity subdir/.zerovity
```

### 10.2 Manifest can be wired to a missing hook script

If `.zerovity/hooks/<name>.js` was manually deleted after install, the
manifest still points at it and Kiro emits `MODULE_NOT_FOUND` on that
event. Same defensive fix as Claude Code should be added to
`installKiroHooks` — outstanding item, tracked with the `install-claude`
fix landed in commit `b97e07f`. Workaround for now: re-run
`zerovity --kiro`.

### 10.3 Regulated-profile hooks disabled by default

`governance-gate` is disabled unless your active profile is one of:
`pharma-regulated`, `finserv-sox`, `insurance-hipaa`,
`enterprise-standard`. This is intentional — the gate can block writes
and shouldn't fire in unregulated projects.

### 10.4 Windows shell interop

Every hook script uses Node.js — no bash/PowerShell dependency at
runtime. But the Jira/ADO integrations use `curl` in some capture
scripts; those need WSL or Git for Windows on your PATH.

---

## 11. Troubleshooting

**"Kiro doesn't see my skills"**
- Check `.kiro/skills/<name>/SKILL.md` exists and its frontmatter
  parses (valid YAML, `name` matches folder name, description under
  1024 chars). Reload the workspace in Kiro.

**"A power isn't auto-activating"**
- Open `.kiro/powers/zerovity-<name>/POWER.md` and look at the
  `keywords:` list. Your prompt needs to contain at least one keyword.
  For manual invocation: `/zerovity-<name>`.

**"Hook errors on session end"**
- `Cannot find module .zerovity/hooks/<name>.js` → your cwd doesn't
  match your install root. See §10.1.
- Any other error → check `zerovity-hooks.json` for the offending
  script and re-run `zerovity --kiro` to reinstall it.

**"The steering context isn't reflecting my latest stack"**
- Steering files are generated once at install. Re-run
  `zerovity --kiro` after changing your stack (`/zerovity-add-tech` in
  Kiro chat does this automatically).

**"The loop dashboard shows nothing"**
- Confirm `node .zerovity/loop/dashboard/launch.js --once` prints a
  URL. If it can't bind a port, it falls back to `file://` — open
  that URL directly. SSE will fall back to a 2s poll in this mode.

**"Slash command doesn't autocomplete"**
- Kiro slash commands are just skills with `type: command` metadata.
  Type `/` (nothing else) to see the full skill list; it should include
  every `zerovity-<cmd>` entry. If not, the install didn't complete —
  re-run `zerovity --kiro`.

---

## 12. Files to know

| File                                                  | Purpose                                                  |
|-------------------------------------------------------|----------------------------------------------------------|
| `zerovity-platform/src/install-kiro.js`               | The Kiro installer — where the layout above comes from   |
| `zerovity-platform/src/kiro-content.js`               | Skill descriptions, power definitions, steering copy     |
| `zerovity-platform/src/install-zerovity-core.js`      | Populates `.zerovity/` — hooks, loop, invariants, graph  |
| `zerovity-platform/src/detect-platforms.js`           | Kiro detection heuristics (§2.1)                         |
| `zerovity-platform/src/install-understand-anything.js`| Registers understand-* skills + `ua-*` agents            |
| `.kiro/steering/tech-stack.md` (generated)            | Your active stack + version constraints                  |
| `.zerovity/stack.json`                                | Single source of truth: what's installed                 |
| `.zerovity/loop/PROCESS.md`                           | Loop process — read on every `/zerovity-loop`            |
| `.zerovity/loop/REQUIREMENTS_TEMPLATE.md`             | Fill this in, save as `REQUIREMENTS.md`, run the loop    |
| `AGENTS.md` (generated at project root)               | Cross-tool agent roster — Kiro, Cursor, Codex, Copilot   |

---

## 13. Reference — full command surface in Kiro

| Kiro chat                          | Zerovity meaning                                              |
|------------------------------------|---------------------------------------------------------------|
| `/zerovity-help`                   | Show all Zerovity commands                                    |
| `/zerovity-new-project`            | Start a new project from `REQUIREMENTS.md`                    |
| `/zerovity-plan-phase`             | Plan the next development phase                               |
| `/zerovity-execute-phase`          | Execute current phase                                         |
| `/zerovity-verify-work`            | Run test-and-verify against acceptance criteria               |
| `/zerovity-review`                 | Code review current changes                                   |
| `/zerovity-ship`                   | Prepare a release                                             |
| `/zerovity-spec`                   | Generate/update a spec                                        |
| `/zerovity-adr`                    | Write an ADR                                                  |
| `/zerovity-loop`                   | End-to-end autonomous build loop                              |
| `/zerovity-jira-story-loop`        | Jira-driven autonomous story loop (REST — no MCP)             |
| `/zerovity-ado-story-loop`         | Azure DevOps-driven autonomous story loop (REST)              |
| `/zerovity-holistic-review`        | Multi-dimension review (bugs/perf/security/tests/…)           |
| `/zerovity-add-tech`               | Add a technology to the stack; installs matching skills       |
| `/zerovity-switch-client`          | Change active client profile                                  |
| `/zerovity-invariant-check`        | Run the invariant catalog manually                            |
| `/zerovity-governance-check`       | Run governance/compliance audit                               |
| `/understand`                      | Build codebase knowledge graph                                |
| `/understand-chat`                 | Ask questions about the graph                                 |
| `/understand-diff`                 | Blast-radius of current diff                                  |
| `/understand-explain <path>`       | Deep-dive explanation of a file/function                      |
| `/understand-onboard`              | Generate onboarding guide                                     |
| `/understand-dashboard`            | Open the visual graph explorer                                |
| `/zerovity-planner`                | Invoke the Planner power directly                             |
| `/zerovity-architect`              | Invoke the Architect power directly                           |
| `/zerovity-tdd-guide`              | Invoke the TDD Guide power directly                           |
| `/zerovity-code-reviewer`          | Invoke the Code Reviewer power directly                       |
| `/zerovity-security-reviewer`      | Invoke the Security Reviewer power directly                   |
| `/zerovity-workflow-orchestrator`  | Invoke the SDLC orchestrator directly                         |

---

## 14. First 15 minutes in Kiro — checklist

- [ ] `zerovity --kiro` completes without warnings
- [ ] `.kiro/`, `.zerovity/`, and `AGENTS.md` exist at project root
- [ ] `kiro .` opens the workspace; typing `/` shows Zerovity slash commands
- [ ] Steering files render on first session (Kiro shows "workspace context loaded")
- [ ] Copy `.zerovity/loop/REQUIREMENTS_TEMPLATE.md` → `REQUIREMENTS.md` and fill in §4 + §10
- [ ] Send a keyword prompt (e.g. "plan the auth feature") and confirm the Planner power activates
- [ ] Run `/zerovity-loop` — dashboard opens, phases populate in real-time
- [ ] Session end: check `.zerovity/audit.jsonl` grew (audit-trail hook is firing)

If any box above fails, re-read §10 and §11 — that's where every known
Kiro-specific quirk is documented.
