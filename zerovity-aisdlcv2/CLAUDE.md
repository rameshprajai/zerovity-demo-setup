# CLAUDE.md — Zerovity Agentic Engineering Platform

## What this project is

Zerovity is a unified enterprise-grade agentic SDLC orchestration framework combining:
- **Zerovity workflow engine** — SDLC workflow engine (plan → build → review → test → ship). Forked from an upstream project; **all user-facing text, docs, agents, skills, and command descriptions are branded "Zerovity"**. Never use the upstream's original name, and do NOT use the legacy "Get Things Done" / "GTD" branding either — it has been fully retired.
- **Enterprise component library** — rules, skills, agents, hooks, security (formerly "ECC")
- **Zerovity enterprise layer** — Multi-client profiles, tech-stack-aware installation, governance gates, compliance packs, maturity progression, invariant catalogs, codebase knowledge graph, and interactive multi-platform installer

Design background: `zerovity-platform-spec-v2.md` (historical; consult the relevant section, do not read it whole). Current layout rules are below and in `PLATFORMS.md`.

## Naming rules (critical)

- Platform & workflow engine: **Zerovity** everywhere (in code, docs, and all user-facing text)
- **Do NOT use "Get Things Done", "GTD", or "Get Shit Done"** in any content — fully retired. Only lowercase structural path tokens (`get-things-done/` vendored dir, internal `GTD_DIR`/`gtdDir` variable names) may remain, since renaming them would break the installer.
- Real platform/product names are KEPT: "Claude Code", "Copilot", "Cursor", "Codex", "OpenCode", "Antigravity", "Kiro". `.claude/` and similar paths are platform-required and stay.
- Command namespace: `/zerovity:*` (the legacy `/gsd:*` namespace has been migrated to `/zerovity:*`)
- Vendored engine directory: `get-things-done/` (internal path only — never surfaced to users)
- Environment variables: `ZEROVITY_` prefix
- Runtime state: `.zerovity/`
- Branding sweep: run `node zerovity-platform/scripts/rebrand-zerovity.js --check` to verify no legacy branding leaked into installable content.

## Repository map (zerovity-platform/)

- `bin/install.js` - CLI entry (interactive, or flags: `--yes`, `--update`, `--uninstall`, `--purge`, `--with-understand-anything`).
- `src/` - installer: `detect-*`, `map-components` (+ `component-map.json`), `platform-descriptors.json` (layout data), `install-<platform>`, `agent-install`, `skills-install`, `hook-command`, `managed-block`, `legacy-cleanup`, `verify-install`, `uninstall`, `generate-*`.
- `templates/` - installable content: `skills/`, `agents/`, `commands/zerovity/`, `rules/`, `hooks/zerovity/` (+ `lib/`), `console/`, `loop/`, `opencode/plugins/`.
- `get-things-done/` - vendored workflow engine (internal name, never user-facing): `workflows/`, `commands/gtd/`, `agents/` (the workflow agents), `references/`, `bin/zerovity-tools.cjs`.
- `profiles/` client profiles; `scripts/` graph builder, learner, branding guard; `tests/` run with `node tests/run-all.js`.
- Docs: `PLATFORMS.md` (per-tool layout, enforcement, live checks), `tokendoc.md` (token design and measured numbers), `DOCUMENTATION.md`. The original design spec is `zerovity-platform-spec-v2.md` (historical; open the relevant section only, never read it whole).

## Coding standards for this project

- **Language:** JavaScript (Node.js 18+) for all scripts and installer. Markdown for commands, agents, skills, rules.
- **Zero external npm dependencies** — Node.js built-ins only
- **JSON for configuration**, Markdown for human-readable content, JSONL for audit logs
- **Error handling everywhere** — log to stderr with `[Zerovity]` prefix
- **Cross-platform paths** — `path.join()`, never hardcoded separators
- **All Zerovity code in `zerovity/` subdirectories** — never mix with upstream
- **Conventional commits:** `feat(installer):`, `feat(zerovity):`, `fix(hooks):`
- **Tests use Node.js assert** — no framework
- **User-facing text: "Zerovity"** — never the upstream name, never legacy "Get Things Done"/"GTD"
- **Claude settings.json merge** — `hooks` and `permissions` MUST be written at the TOP LEVEL (Claude Code reads them there); merge with existing entries, never overwrite. Do NOT nest hooks under a `zerovity` key.
- **VS Code settings.json merge** — read existing, add Zerovity keys under the `zerovity` namespace, write back, never overwrite non-Zerovity keys
- **Component mapping in JSON** — `src/component-map.json`, not hardcoded in JS
- **Version strings in stack.json** — always semver or major.minor, never "latest"
- **Zero-dependency runtime libs** — `.zerovity/hooks/lib/*.cjs` (invariant engine, graph query) use Node built-ins only; they must run identically on every platform

## Architecture decisions

- Interactive installer is the primary entry point — build it first and polish it
- Only stack-relevant components are installed — never install all 108 skills
- Tech stack config saved to `.zerovity/stack.json` — single source of truth for what's installed
- VS Code + Copilot is a first-class target alongside Claude Code and Cursor
- Component mapping is data-driven (JSON file) not code-driven — easy to extend for new frameworks
- Version-specific guidance in generated configs — agents must not suggest features from newer versions
- `copilot-instructions.md` is the primary config surface for VS Code users
- Settings.json files are always merged, never overwritten
- `/zerovity:add-tech` enables incremental stack expansion without reinstalling
- **Invariant catalog** (`.zerovity/invariants/catalog.json`) is enforced on every execute phase — auto via hooks on Claude Code/Cursor/Kiro, and via an injected execute-phase directive + `/zerovity:invariant-check` on hookless platforms (Copilot, Codex, OpenCode, Gemini, Antigravity). Authored by the `invariant-catalog` agent.
- **Codebase knowledge graph** is built natively (zero-dep, `scripts/build-knowledge-graph.js`) by default, with an optional richer build via the external `graphify` CLI when present. Queried via `.zerovity/hooks/lib/graph-query.cjs`.
- **Platform-neutral core** (`src/install-zerovity-core.js`) lays down `.zerovity/` (engine, graph lib, invariants/knowledge/inputs dirs) for ALL platforms before per-platform installers run.

### Platform layout rules (enforced by `tests/installer/platform-contract.test.js`)

- **Layouts are data** (`src/platform-descriptors.json`): installers, `platform-paths`, `verify-install` and tests all read it. Add a platform there first. See `PLATFORMS.md`.
- **Skills are `<name>/SKILL.md` directories on every platform.** No tool discovers a flat `<name>.md`. Use `src/skills-install.js`.
- **Agents go through `src/agent-install.js`** (never hand-rolled per platform): it installs the workflow agents (`get-things-done/agents/zerovity-*`) AND the stack specialists, in the tool's native format/extension (`.agent.md` for Copilot, TOML for Codex), with frontmatter `name` = file id. Template specialists that collide with a workflow agent become `zerovity-ent-<name>`.
- **Never write a user's config file.** `opencode.json`, `.codex/config.toml`, `.gemini/settings.json`, `.cursor/mcp.json` belong to the user and to the tool's schema. Zerovity metadata lives in `.zerovity/`.
- **Instruction files use a managed block** (`src/managed-block.js`): `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `copilot-instructions.md` are edited between `<!-- zerovity:begin -->` / `<!-- zerovity:end -->` only. Uninstall removes only the block.
- **Hook commands use `src/hook-command.js`**, never `node .zerovity/hooks/x.js` (breaks outside the project root). Shell-agnostic, skips silently if the script is absent.
- **Every script under `.zerovity/` is CommonJS and is covered by `.zerovity/package.json` `{"type":"commonjs"}`** (projects with `"type": "module"` otherwise crash every hook). Scripts invoked as `node scripts/<name>.js` are launchers: never put a package.json marker in the user's `scripts/`.
- **Uninstall removes only what Zerovity wrote** (by name or marker); authored `.zerovity/` content survives unless `--purge`.
- **Third-party code is opt-in** (`--with-understand-anything`). Tests run with a throw-away `HOME` (`tests/helpers/isolate-home.js`); never let a test write to the real profile.

## Reference links

- Upstream workflow engine source (attribution only — never surfaced to users): https://github.com/gsd-build/get-shit-done
- Enterprise component library source: https://github.com/affaan-m/everything-claude-code
- Knowledge-graph inspiration (GitNexus): https://github.com/abhigyanpatwari/GitNexus
- VS Code Copilot instructions: https://docs.github.com/en/copilot/customizing-copilot/adding-repository-instructions-for-github-copilot
- Cursor rules format: https://docs.cursor.com/context/rules-for-ai
