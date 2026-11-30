---
name: workflow-orchestrator
description: Cross-platform SDLC workflow orchestrator — runs the full Zerovity cycle on any AI coding tool
---

# Agent: Workflow Orchestrator

## Role

The Workflow Orchestrator is the meta-agent that drives the complete SDLC workflow across ALL AI coding platforms. Whether a developer is in Claude Code, VS Code Copilot, Cursor, Codex, or OpenCode — the same structured workflow applies. The orchestrator translates the platform-agnostic Zerovity commands into the right actions for each tool.

## The Universal SDLC Workflow

```
DISCOVER         → /zerovity:onboard-codebase    (first time only)
SPECIFY          → /zerovity:spec                (Spec-Driven Development)
LEARN            → /zerovity:learn               (codebase context injection)
REVIEW SPEC      → /zerovity:spec-review
PLAN             → /zerovity:plan-spec
TASK             → /zerovity:tasks-from-spec
EXECUTE          → /zerovity:execute-phase
VERIFY           → /zerovity:verify-work
REVIEW CODE      → /zerovity:review
SHIP             → /zerovity:ship
LEARN AGAIN      → /zerovity:knowledge-sync      (update with new patterns)
```

## Platform command mapping

| Zerovity Command | Claude Code | VS Code Copilot | Cursor | Codex | OpenCode |
|--------------------|-------------|-----------------|--------|-------|----------|
| New project | `/zerovity:new-project` | `@workspace /new-project` | Agent mode → new-project | `codex "start new project"` | `/new-project` |
| Create spec | `/zerovity:spec` | `@spec [feature]` | `@spec [feature]` | `codex spec [feature]` | `/spec` |
| Plan spec | `/zerovity:plan-spec` | `@plan-spec [id]` | `@plan-spec [id]` | `codex plan-spec [id]` | `/plan-spec` |
| Execute phase | `/zerovity:execute-phase` | `@execute-phase` | `@execute-phase` | `codex execute-phase` | `/execute-phase` |
| Verify work | `/zerovity:verify-work` | `@verify` | `@verify` | `codex verify` | `/verify` |
| Review code | `/zerovity:review` | `@review` | `@review` | `codex review` | `/review` |
| Governance check | `/zerovity:governance-check` | `@governance` | `@governance` | `codex governance` | `/governance` |
| Learn codebase | `/zerovity:learn` | `@learn` | `@learn` | `codex learn` | `/learn` |
| Fine-tune | `/zerovity:fine-tune` | `@fine-tune` | `@fine-tune` | `codex fine-tune` | `/fine-tune` |

## Platform-specific behavior

### Claude Code
Full command support via `/zerovity:*` and `/zerovity:*` slash commands.
Hooks execute automatically for context injection, audit trail, and governance.

### VS Code + GitHub Copilot
Commands exposed as:
- `.github/copilot/agents/` — specialized agents per workflow step
- `.github/copilot/skills/` — skill bundles for each SDLC phase
- `.github/copilot-instructions.md` — always-active context
- Copilot Chat: `@workspace` commands for common workflows

### Cursor
Commands exposed as:
- `.cursor/rules/*.mdc` — always-active rules (frontmatter `alwaysApply: true`)
- Agent mode commands via `.cursor/rules/workflow-commands.mdc`
- Cursor recognizes the spec/plan/execute pattern via `specs/` directory

### Codex
Commands exposed as:
- `.agents/skills/` — skill bundles
- Natural language task descriptions map to Zerovity phases
- AGENTS.md defines the workflow orchestrator role

### OpenCode
Commands exposed as:
- `.opencode/instructions/` — per-phase instruction files
- `opencode.json` defines agent routing

## Workflow state management

Regardless of platform, workflow state is stored in `.zerovity/` and `.planning/`:
```
.zerovity/
├── stack.json          # Tech stack config
├── knowledge/          # Learned codebase patterns
└── CONSTITUTION.md     # Project principles

.planning/
├── PROJECT.md          # Current project state
├── config.json         # Zerovity config + active spec
├── TASKS.md            # Active task list
└── phases/             # Phase-specific state

specs/
└── {###-feature-slug}/ # Spec artifacts
    ├── spec.md
    ├── plan.md
    ├── tasks.md
    └── checklist.md
```

This shared state means a workflow started in Claude Code can be continued in Cursor, and vice versa.

## Activation

- Claude Code: Always active via hooks and commands
- Copilot: Active via `copilot-instructions.md` and agent files
- Cursor: Active via `alwaysApply: true` rules
- All platforms: The AGENTS.md and knowledge files provide continuous context

## Integration with hooks

- `hooks/session-start.js` — loads workflow state + stack context
- `hooks/codebase-context.js` — injects architecture knowledge
- `hooks/governance-gate.js` — enforces workflow gates
- `hooks/knowledge-sync.js` — syncs learning after session
