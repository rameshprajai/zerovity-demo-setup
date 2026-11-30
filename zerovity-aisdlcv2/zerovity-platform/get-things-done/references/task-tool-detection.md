# Task Tool Detection & Sequential Fallback

Some platforms (Claude Code, Cursor) expose a `Task` tool for spawning subagents; others (Copilot, Antigravity, Codex, OpenCode, Gemini CLI) do not. Every Zerovity workflow that would benefit from parallel subagents MUST branch on this.

## Detection rule

Check for access to a tool named `Task` (or lowercase `task`, depending on runtime naming).

If neither is available:

→ Skip any `spawn_agents` / `collect_confirmations` steps.
→ Fall through to the workflow's `sequential_mapping` (or equivalent) step and run the same work inline using file-system tools (Read, Write, Grep, Glob, Bash).

## What NOT to do

- **NEVER** use `browser_subagent` as a substitute. It's for web page interaction only and will fail on codebase analysis.
- **NEVER** use `Explore` in place of `Task`. Explore is read-only excerpt-driven and will miss content past its window.
- **NEVER** fall back to `general-purpose` when a specific `zerovity-*` agent is unavailable — run the sequential path instead.

## Example include in a workflow

```
<step name="detect_runtime_capabilities">
See @references/task-tool-detection.md.
If Task tool is available → continue to spawn_agents.
Otherwise → skip to sequential_mapping.
</step>
```
