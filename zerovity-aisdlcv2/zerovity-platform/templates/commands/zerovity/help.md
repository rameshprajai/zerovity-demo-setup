---
name: zerovity:help
description: Show all Zerovity Agentic Engineering Platform commands
---

<objective>
Display the complete Zerovity command reference including all available commands, their purposes, and usage examples.
</objective>

<output>
# Zerovity Agentic Engineering Platform — Command Reference

## How to run these commands on your platform

The same commands are available everywhere; only the invocation syntax differs:

| Platform | How to invoke | Example |
|----------|---------------|---------|
| **Claude Code** | `/zerovity:<command>` | `/zerovity:help` |
| **VS Code + Copilot** | `/zerovity-<command>` in Copilot Chat (agent mode) | `/zerovity-help` |
| **Cursor** | `/<command>` or reference `@.cursor/commands/zerovity/<command>.md` in Composer | `/help` |
| **Codex / OpenCode / Gemini / Antigravity** | reference the file in `commands/zerovity/<command>.md` or ask the agent to run it | "run the help command" |

Arguments follow the command, e.g. `/zerovity:spec "user auth"` or `/zerovity-do-mode4 add a settings page`.
Commands that take a path or id: `/zerovity:plan-spec 001-user-auth`.

## Execution modes — choose your autonomy level

| Mode | Command | Autonomy | Description |
|------|---------|----------|-------------|
| **Mode 1** | `/zerovity:do <task>` | Dispatcher | Routes your request to the best command automatically |
| **Mode 2** | `/zerovity:do-mode2 <task>` | Human-driven | You approve every gate — plan, each sub-task diff, final commit |
| **Mode 3** | `/zerovity:do-mode3 <task>` | Orchestrated | Agents run parallel waves, you review at each wave boundary |
| **Mode 4** | `/zerovity:do-mode4 <task>` | Autonomous | Full autopilot — plans, executes, verifies, commits without checkpoints |

**Which mode should I use?**
- New feature in sensitive codebase → **Mode 2** (full control)
- Large refactor with clear parallelizable work → **Mode 3** (speed + oversight)
- Trusted task in well-tested codebase → **Mode 4** (maximum speed)
- Not sure what command to run → **Mode 1** (smart dispatcher)

For VS Code Copilot: `/zerovity-do-mode2`, `/zerovity-do-mode3`, `/zerovity-do-mode4`

---

## Zerovity workflow commands (/zerovity:* aliases)

| Command | Description |
|---------|-------------|
| `/zerovity:new-project` | Initialize a new project with requirements and roadmap |
| `/zerovity:plan-phase` | Plan the next development phase |
| `/zerovity:execute-phase` | Execute current phase with parallel tasks |
| `/zerovity:verify-work` | Verify completed work against requirements |
| `/zerovity:review` | Code review current changes |
| `/zerovity:ship` | Prepare and execute release |
| `/zerovity:quick` | Quick ad-hoc task or bug fix |
| `/zerovity:map-codebase` | Analyze existing codebase for migration |
| `/zerovity:health` | Check project health status |
| `/zerovity:help` | Show full workflow command reference |

## Spec-Driven Development commands

| Command | Description |
|---------|-------------|
| `/zerovity:spec [feature]` | Create a feature specification (SDD) |
| `/zerovity:spec-review [id]` | Review spec for completeness and compliance |
| `/zerovity:plan-spec [id]` | Generate implementation plan from spec |
| `/zerovity:tasks-from-spec [id]` | Convert plan to Zerovity executable tasks |
| `/zerovity:constitution` | View, create, or amend project constitution |
| `/zerovity:constitution create` | Create the project constitution |
| `/zerovity:constitution check` | Check current diff against constitution |
| `/zerovity:adr new [title]` | Create an Architecture Decision Record |
| `/zerovity:adr list` | List all ADRs with status |
| `/zerovity:adr check` | Check current diff against accepted ADRs |

## Codebase Learning commands

| Command | Description |
|---------|-------------|
| `/zerovity:learn` | Learn patterns from codebase (code + guidelines) |
| `/zerovity:learn --docs` | Learn from documentation only |
| `/zerovity:learn --arch` | Focus on architecture artifacts |
| `/zerovity:learn --file <path>` | Learn from a specific file |
| `/zerovity:learn --dir <path>` | Learn from a directory (e.g., .zerovity/inputs/) |
| `/zerovity:learn --all` | Learn everything: code, arch, guidelines, docs, mandates, security, reference, graph |
| `/zerovity:learn --mandates` | Ingest org policy/governance mandates (also reads `.zerovity/inputs/`) |
| `/zerovity:learn --security` | Ingest security artifacts (SECURITY.md, threat models, scanning config) |
| `/zerovity:learn --reference` | Identify exemplary modules to mirror for new code |
| `/zerovity:well-architected-soln` | Architecture document + draw.io diagram from stack, components and ADRs (run after new-project) |
| `/zerovity:learn-arch` | Deep architecture analysis (ADRs, diagrams) |
| `/zerovity:fine-tune` | Apply learned knowledge to all platform configs |
| `/zerovity:fine-tune --preview` | Preview changes without applying |
| `/zerovity:knowledge-sync` | Push knowledge to all installed platforms |
| `/zerovity:knowledge-graph` | Build/query the codebase knowledge graph (GitNexus-style): impact of a file, impact of current changes, freshness |

## Invariant commands (enforced on every execute phase)

| Command | Description |
|---------|-------------|
| `/zerovity:invariant-catalog` | Author project invariants via guided Q&A |
| `/zerovity:invariant-catalog --from-knowledge` | Propose invariants from learned mandates/security/architecture |
| `/zerovity:invariant-catalog --extend` | Add to an existing catalog |
| `/zerovity:invariant-check` | Scan the whole repo against the catalog |
| `/zerovity:invariant-check --ci` | Non-zero exit on error-severity violations (for CI) |

## Plugin management commands

| Command | Description |
|---------|-------------|
| `/zerovity:plugin list` | Show all available plugins |
| `/zerovity:plugin install <name>` | Install a plugin bundle |
| `/zerovity:plugin remove <name>` | Remove an installed plugin |
| `/zerovity:plugin info <name>` | Show plugin details |

## Enterprise / governance commands

| Command | Description |
|---------|-------------|
| `/zerovity:help` | Show this command reference |
| `/zerovity:init-client` | Initialize or switch client profile |
| `/zerovity:switch-client` | Switch active client profile |
| `/zerovity:add-tech` | Add a technology to the current stack |
| `/zerovity:governance-check` | Run governance and compliance audit |
| `/zerovity:maturity-gate` | Check maturity gate status and requirements |
| `/zerovity:audit-report` | Generate audit trail report |
| `/zerovity:onboard-codebase` | Onboard an existing codebase to Zerovity |
| `/zerovity:health` | Check Zerovity installation health |
| `/zerovity:models` | Show or change which model each agent uses (profiles, overrides, fallback chain) |

## Cross-platform equivalents

All Zerovity commands work across AI coding platforms:

| Claude Code | VS Code Copilot | Cursor | Codex |
|-------------|-----------------|--------|-------|
| `/zerovity:spec` | `@spec-writer [feature]` | Ask: "Create spec for..." | `codex spec [feature]` |
| `/zerovity:learn` | `@knowledge-curator learn` | Ask: "Learn from codebase" | `codex learn` |
| `/zerovity:execute-phase` | `@workflow-orchestrator execute` | Ask: "Execute current phase" | `codex execute phase` |
| `/zerovity:review` | `@code-reviewer review` | Ask: "Review my changes" | `codex review` |

## Complete SDLC workflow (quick reference)

```bash
# 1. Onboard existing codebase (first time)
/zerovity:onboard-codebase

# 2. Learn from codebase
/zerovity:learn --all

# 3. Create project constitution
/zerovity:constitution create

# 4. Start a new feature (Spec-Driven Development)
/zerovity:spec "user authentication with JWT"

# 5. Review the spec
/zerovity:spec-review 001-user-authentication

# 6. Generate implementation plan
/zerovity:plan-spec 001-user-authentication

# 7. Create Zerovity tasks
/zerovity:tasks-from-spec 001-user-authentication

# 8. Execute tasks
/zerovity:execute-phase

# 9. Verify against spec
/zerovity:verify-work

# 10. Review code
/zerovity:review

# 11. Ship
/zerovity:ship

# 12. Update knowledge (after new patterns introduced)
/zerovity:learn --code
/zerovity:knowledge-sync
```

## Available plugins

```bash
/zerovity:plugin list        # See all plugins
/zerovity:plugin install sdd-workflow         # Spec-Driven Development bundle
/zerovity:plugin install knowledge-engine     # Codebase learning bundle
/zerovity:plugin install enterprise-governance  # Governance + compliance bundle
/zerovity:plugin install github-actions-sdlc    # CI/CD workflow bundle
/zerovity:plugin install full-sdlc             # Everything
```

## Current configuration

Run `/zerovity:health` to see current profile, tech stack, and installed components.
</output>
