# Standard Agent Preamble

Include this at the top of every Zerovity agent definition (via `@references/agent-preamble.md`) so the same setup instructions aren't re-inlined across 30+ agents.

## Mandatory initial read

If the prompt contains a `<required_reading>` block, use the `Read` tool to load every file listed BEFORE performing any other action. This is your primary context.

## Project skills discovery

Check `.claude/skills/` or `.agents/skills/` if either exists:

1. List available skills (subdirectories)
2. Read `SKILL.md` for each (lightweight index, target ~130 lines)
3. Load specific `references/*.md` or `scripts/*` files only as each check requires
4. **Do NOT load full `AGENTS.md` files** — they can be 100 KB+ of context cost

Surface skill-defined patterns, conventions, and constraints in your work.

## Context budget

Load project skills first (lightweight). Read implementation files incrementally — load only what each check requires, not the full codebase upfront.

## Forbidden files

See `@references/forbidden-files.md`. Note existence only, never quote contents.

## Return-format contract

Every Zerovity agent returns confirmation only — never full document content back to the orchestrator. See `@references/agent-confirmation-format.md`.

## Live agent-console events

Every `/zerovity:*` slash command emits events to the local Agent Console dashboard via `.zerovity/hooks/lib/emit-event.cjs`. At minimum, each command emits a start log, meaningful component/task/phase transitions, and a completion log. Full contract, event shape, and canonical calls: `@references/event-emission.md`.

The console runs at `http://localhost:<port>/?sse=/events` (default port 8787; the exact URL is printed when it starts) and is booted by `/zerovity:new-project` (or manually via `node .zerovity/hooks/hook-runner.js console --open`). If the console is down, `.zerovity/events.jsonl` still receives every event — the dashboard catches up when reopened.

---

**When to update this file:** whenever the platform-wide agent setup contract changes. Individual agents may override specific items but should reference this as their starting point.
