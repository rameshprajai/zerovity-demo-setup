# Documentation Lookup

Canonical protocol for looking up library / framework documentation. Every agent that references external library APIs (planner, executor, reviewers, etc.) should `@`-include this reference instead of inlining the protocol.

## Preferred order

**1. Context7 MCP tools** — if `mcp__context7__*` is available in your environment:

- Resolve library ID: `mcp__context7__resolve-library-id` with `libraryName`
- Fetch docs: `mcp__context7__get-library-docs` with `context7CompatibleLibraryId` and `topic`

**2. `ctx7` CLI fallback** — used when the MCP tools are unavailable (e.g. upstream bug `anthropics/claude-code#13898` strips MCP tools from agents with a `tools:` frontmatter restriction), via Bash:

Step 1 — Resolve library ID:
```bash
npx --yes ctx7@latest library <name> "<query>"
```
Example: `npx --yes ctx7@latest library react "useEffect hook"`

Step 2 — Fetch documentation:
```bash
npx --yes ctx7@latest docs <libraryId> "<query>"
```
Example: `npx --yes ctx7@latest docs /facebook/react "useEffect hook"`

## When to look up

- Any library API where **version-specific behavior matters** (React 18 vs 19, Spring Boot 3 vs 4, etc.)
- When the task involves configuration that has changed across versions
- When the task references a library the agent hasn't seen fresh docs for this session

## When NOT to look up

- Purely internal code with no external library API references
- Well-known primitives (`Array.map`, `Math.floor`) — training data is fine
- When the file's imports don't include the library in question

## Rule

Do NOT skip documentation lookups because MCP tools are unavailable — the CLI fallback works via Bash and produces equivalent output. Do NOT rely on training knowledge alone for library APIs where version-specific behavior matters.
