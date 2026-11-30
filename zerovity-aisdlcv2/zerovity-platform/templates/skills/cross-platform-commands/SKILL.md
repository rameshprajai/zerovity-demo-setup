---
name: cross-platform-commands
description: "How to run Zerovity commands and agents in each supported tool (Claude Code, Cursor, VS Code Copilot, Copilot CLI, Codex, OpenCode, Gemini, Antigravity, Kiro) and where each tool keeps its files. Use when a user asks how to invoke a Zerovity command or agent in their tool."
---

# Cross-platform commands

The same workflow runs in every supported tool. Commands are written once as `/zerovity:<command>`
(for example `/zerovity:plan-phase`); each tool exposes them in its own way.

## How to invoke

| Tool | Command `<cmd>` is run as | Agents (`zerovity-<name>`) |
|---|---|---|
| Claude Code | `/zerovity:<cmd>` | spawned by the workflows; list with `/agents` |
| Cursor | pick `<cmd>` from the `/` menu (group `zerovity`) | `.cursor/agents/`, mention by name |
| VS Code + Copilot | `/zerovity-<cmd>` (prompt file) | agent picker in Copilot Chat |
| Copilot CLI | skill `zerovity-<cmd>` (`/skills`) | `/agent` |
| Codex | skill `zerovity-<cmd>` (`$zerovity-<cmd>`) | custom agents in `.codex/agents/` |
| OpenCode | `/zerovity-<cmd>` | `@zerovity-<name>` |
| Gemini CLI / Antigravity | skill `zerovity-<cmd>` (ask for it by name) | `zerovity-<name>` subagents |
| Kiro | `/` menu, skill `zerovity-<cmd>` | `zerovity-<name>` agents |

If a tool does not offer a slash entry, ask for the command by name ("run zerovity-plan-phase");
the skill or prompt file carries the whole workflow.

## Common commands

`new-project` start a project | `spec` / `spec-review` / `plan-spec` / `tasks-from-spec` spec-first flow |
`plan-phase` -> `execute-phase` -> `verify-work` -> `ship` the delivery loop | `review` code review |
`quick` small task | `learn`, `fine-tune`, `knowledge-graph` project knowledge |
`adr` decision records | `governance-check`, `invariant-check` governance | `help` full list.

## State is shared, so work can move between tools

```
.zerovity/stack.json     tech stack and chosen versions
.zerovity/knowledge/     learned patterns and the code graph
.zerovity/invariants/    invariant catalog
.planning/               phases, plans, state
specs/{###}/             feature specs
```

Instruction files each tool reads (Zerovity only edits its own marked block in them):
`CLAUDE.md` (Claude Code) | `AGENTS.md` (Cursor, Copilot, Codex, OpenCode, Kiro, Antigravity) |
`GEMINI.md` (Gemini, Antigravity) | `.github/copilot-instructions.md` (Copilot).

Full per-tool layout and what is enforced where: `PLATFORMS.md` in the Zerovity package.
