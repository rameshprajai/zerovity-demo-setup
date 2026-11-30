# Zerovity Platform — Code Review

**Date:** 2026-07-27
**Reviewer:** Code review pass across `src/`, `bin/`, `templates/`, `get-things-done/`
**Scope:** Read-only audit for general code quality + token-consumption efficiency (no capability loss)
**Method:** Three parallel exploration passes — (1) installer/generator JS, (2) template content & generator output, (3) runtime hooks & workflow engine

---

## Executive Summary

Zerovity is a large, ambitious agentic-engineering platform. The installer surface is broad (~7,300 lines of JS + ~2 MB of templates + ~1.2 MB of workflow markdown), which creates two systemic issues:

1. **Duplication** — the same helpers, tables, and boilerplate are re-authored across 6-8 per-platform installers and across workflow/agent/skill triangles.
2. **Always-loaded context bloat** — the four generated root-level files (`CLAUDE.md`, `AGENTS.md`, `copilot-instructions.md`) plus one hook (`codebase-context.js`) inject ~4,000 tokens per session with substantial internal duplication.

Both are fixable without changing behaviour. Realistic aggregate impact:

- Always-loaded context per session: **4,000 → 1,500-1,800 tokens** (~55-60% reduction)
- Per-workflow load: **~800-1,200 tokens saved** by extracting the `<available_agent_types>` block
- Per debugger spawn: **~5,000 tokens saved** by slimming `zerovity-debugger.md`
- Top-6 skill file bytes: **563 KB → ~300 KB** when moved from SKILL.md into on-demand `references/`

---

## Part 1 — General code quality

### 1.1 Correctness / safety (highest priority)

| # | Where | Issue |
|---|-------|-------|
| 1 | `src/install-cursor.js:92-105` | `writeMcpJson` clobbers user MCP config — writes fresh `servers: []` object with no read/merge/backup. `install-vscode.js:117-131` (`writeExtensionsJson`) does it right; mirror that. |
| 2 | `src/uninstall.js:77-79` | Claude uninstall nukes the shared home-dir engine. `~/.claude/get-things-done/` is shared across every project (documented at `install-claude.js:19`). Uninstalling from Project A silently breaks Projects B, C, … Guard behind a "last project using it" check or explicit `--purge-engine` flag. |
| 3 | `bin/install.js:603` | Unguarded `JSON.parse` on `.zerovity/stack.json` during `--update`. Crashes with a raw `SyntaxError` on a half-written or hand-edited file. `add-tech.js:20-25` handles it safely — copy that. |
| 4 | `src/install-antigravity.js:20-27` vs `src/uninstall.js:115-118` | Installer creates `.agent/{skills,agents,commands/zerovity}/…`; uninstaller only removes `.agent/config.json`. `verify-install.js:111-115` then reports "not installed" while the files remain. |
| 5 | `templates/hooks/zerovity/spec-validator.js:28` | Uses `process.exit(1)` instead of `2`. Claude Code convention: exit 2 + JSON `{decision:"block"}` blocks a tool; exit 1 is a hook error and does NOT block. Strict-mode blocking is currently a no-op. |
| 6 | `templates/hooks/zerovity/secret-scanner.js:72` | Skips any file whose basename starts with `.env` — includes `.env.production`, `.env.local`, `.env.staging` (exactly the files you want scanned). AWS regex at line 29 also matches many innocuous 40-char base64 hashes → false-positive blocks. |
| 7 | `templates/hooks/zerovity/knowledge-sync.js:31` | POSIX shell operators inside `execSync` on Windows. `2>/dev/null || git diff…` runs under `cmd.exe` and silently returns `[]`. Hook is dead on Windows. |
| 8 | `templates/hooks/zerovity/invariant-check.js:47` | `editTools` list missing `write_file` and `str_replace_editor` (Codex/OpenCode/newer Copilot MCP names). Invariants silently skipped on those runtimes. |
| 9 | `.zerovity/audit.jsonl` (produced by 5 hooks) | Never rotated. `session-end.js:34` reads the whole file into memory to count events. Long-lived projects will OOM. |

### 1.2 Architecture concerns

- **`src/install-kiro.js` is 726 lines** mixing 4 unrelated concerns: 66-entry `SKILL_DESCRIPTIONS` table (14-79), `POWER_DEFINITIONS` (81-143), 5 content generators (150-381), 5 installer functions (389-661). Split into `kiro-content.js` + `kiro-installers.js`.
- **`src/generate-instruction-files.js` (686 lines) is dead code.** Grep for `generateInstructionFiles` returns only its own definition — no installer imports it. Either wire it in (looks like it was intended for VS Code) or delete it.
- **No install-plan abstraction.** `install-codex.js`, `install-opencode.js`, `install-gemini.js`, `install-antigravity.js`, `install-copilot-cli.js`, and much of `install-cursor.js` are ~80% identical: mkdir → skill copy → agent-name loops → command generation. Declarative `platforms/*.json` + one generic installer would remove ~500 lines.
- **Platform installs are sequential** (`bin/install.js:448-469`). With `--all` and 8 platforms each doing its own recursive copy of the same trees, wall time compounds. With `--scope both`, the entire loop runs twice against cwd + `~/`.

### 1.3 Duplication (installer side)

| Pattern | Locations |
|---------|-----------|
| Recursive-copy helper | `install-claude.js:24-37`, `install-zerovity-core.js:33-41` (`copyDirRecursive`); `install-cursor.js:79-87`, `install-understand-anything.js:47-55` (`copyTree`); inline 5th in `install-cursor.js:170-180` |
| Legacy-name rewrite tables | Resolved: the vendored engine and templates now use Zerovity names natively, so the install-time rewrite tables were removed |
| Skill-stub fallback (`# Skill: ${skill}\n\nSee full skill documentation.\n`) | Repeated verbatim in 7 files: `install-claude.js:264`, `install-codex.js:76`, `install-opencode.js:69`, `install-gemini.js:64`, `install-antigravity.js:63`, `install-copilot-cli.js:84`, `install-vscode.js:152` |
| Per-platform installer skeleton (4-block pattern) | Repeated across `install-codex.js`, `install-opencode.js`, `install-gemini.js`, `install-antigravity.js`, `install-copilot-cli.js`, `install-cursor.js` |

### 1.4 Testing gaps

- Only `tests/integration/full-flow.test.js` exercises any installer, and it only calls `installClaude` (line 46). Cursor/VS Code are imported but never invoked.
- **Zero coverage** for: `install-cursor.js`, `install-vscode.js`, `install-kiro.js` (726 lines!), `install-codex.js`, `install-opencode.js`, `install-gemini.js`, `install-antigravity.js`, `install-copilot-cli.js`, `install-understand-anything.js`, `install-zerovity-core.js`, `plugin-manager.js`, `generate-instruction-files.js`, `uninstall.js`, `bin/install.js` main entry.
- `full-flow.test.js:62-67` swallows errors matching `get-things-done` or `no such file` — the Claude install test silently passes even when the engine copy fails.
- No tests for `settings.json` merge, MCP overwrite, or Windows path handling.

---

## Part 2 — Token consumption

### 2.1 Always-loaded context (biggest lever)

Total per fresh install session: **~4,000 tokens** on stuff Claude/Copilot/Codex auto-load before the first user prompt. Estimated **55-60% reducible** with zero capability loss.

| Source | Tokens | Trim target | Why |
|---|---|---|---|
| `codebase-context.js` stdout — first 30 lines × 4 knowledge files + first 20 of `CONSTITUTION.md` + stack summary (`templates/hooks/zerovity/codebase-context.js:44-69`) | ~500-800 per session | ~60% | 30-line slice is arbitrary; the files are `Read`-able on demand. Emit only file-existence + 1-line pointer. |
| `.github/copilot-instructions.md` (generated) | ~880 | ~40% | "Security requirements" (`generate-copilot-instructions.js:113-120`) duplicates "Coding standards" (`:46-53`); Claude+Cursor command menus (`:138-186`) irrelevant to Copilot |
| `CLAUDE.md` (generated) | ~750 | ~35% | Component-name lists (`:33-38`) already in `.zerovity/stack.json` that `codebase-context.js` loads anyway |
| `AGENTS.md` (generated) | ~680 | ~50% | Hard-coded `agentDocs` map at `generate-agents-md.js:33-52` duplicates frontmatter `description:` fields; invariant block at `:117-134` identical to copilot-instructions.md |
| `session-start.js` stdout | ~30-60 | Merge | Redundant with `codebase-context.js` — same `stack.json` read |

### 2.2 Over-eager skills

These violate the "SKILL.md is a ~130-line index" convention the codebase-mapper agent itself declares at `get-things-done/agents/zerovity-codebase-mapper.md:31-36`:

| Skill | Lines | Bytes | Notes |
|-------|-------|-------|-------|
| `templates/skills/understand/SKILL.md` | 838 | 46 KB | Inlines 50-line shell block (`:79-119`), 7 full phase playbooks |
| `templates/skills/cpp-coding-standards/SKILL.md` | 723 | — | 40 fenced code blocks |
| `templates/skills/django-tdd/SKILL.md` | 729 | — | 28 code blocks |
| `templates/skills/django-patterns/SKILL.md` | 734 | — | Full directory layout + full model files inline |
| `templates/skills/python-testing/SKILL.md` | 816 | — | |
| `templates/skills/python-patterns/SKILL.md` | 750 | — | |
| `templates/skills/security-review/SKILL.md` | 495 | — | 44 code blocks — every checklist item has an anti-pattern + full-pattern TS example inline |

Move examples/phases to `references/` subfolders behind lazy `Read`; the SKILL.md itself becomes the index it's supposed to be.

### 2.3 Workflow / agent bloat (loaded when a slash command fires)

| File | Lines | Bytes | Notes |
|------|-------|-------|-------|
| `get-things-done/workflows/execute-phase.md` | 1537 | ~64 KB | Biggest single-turn load, ~16k tokens |
| `get-things-done/workflows/new-project.md` | 1377 | — | |
| `get-things-done/workflows/discuss-phase.md` | 1325 | — | |
| `get-things-done/workflows/plan-phase.md` | 1294 | — | |
| `get-things-done/agents/zerovity-debugger.md` | 1452 | 46 KB | Already `@`-includes `debugger-philosophy.md` yet re-inlines 700+ lines of technique prose at `:49-747` |
| `get-things-done/agents/zerovity-planner.md` | 1248 | 45 KB | |

### 2.4 Redundant text across the workflow ↔ agent ↔ skill triangle

1. **`<available_agent_types>` block** — same 12-line list copy-pasted in `execute-phase.md:34-50`, `plan-phase.md:15-21`, `map-codebase.md:21-24`, `new-project.md:9-14`, `docs-update.md`, `discuss-phase.md`, `autonomous.md`. Extract to `references/agent-registry.md`. **~800-1200 tokens per workflow load.**
2. **Dependency-analysis assets duplicated 2-3×** — decision tree + replacement table in `templates/skills/dependency-analysis/SKILL.md:52-163`, `templates/agents/dependency-analyzer.md:58-73`, `get-things-done/agents/zerovity-dependency-analyzer.md:40-69`.
3. **Bash collection commands** duplicated 3× across the dependency-analysis skill, agent, and workflow.
4. **`documentation_lookup` (Context7 fallback)** in `zerovity-planner.md:37-39` and `zerovity-executor.md:24-49` — different shapes, same instruction.
5. **Zerovity command list** printed 3× across `CLAUDE.md:43-55`, `AGENTS.md:83-95`, `copilot-instructions.md:71-84` — all auto-loaded together.
6. **Coding-standards principles** (functions <50 lines, secrets via env, no hardcoded creds) — restated in `generate-claude-md.js:132-139`, `generate-copilot-instructions.js:46-53` **and** `:113-120` (twice in the same file), `security-review/SKILL.md:22-47`, and `coding-standards/SKILL.md`.
7. **Agent frontmatter descriptions** live twice — once in `templates/agents/*.md` frontmatter, once in the hard-coded `agentDocs` map at `generate-agents-md.js:33-52`.
8. **Invariant-check bash one-liner** appears verbatim in `generate-copilot-instructions.js:195` and `generate-agents-md.js:126`.

### 2.5 Runtime latency (not tokens, but worth fixing)

- **`templates/hooks/zerovity/lib/invariants.cjs:290`** — `listFiles(cwd)` walks up to 5000 files even when `scopeFiles` is passed. Silent lag on every Write/Edit.
- **`templates/hooks/zerovity/spec-validator.js:32`** — runs `git rev-parse --abbrev-ref HEAD` on **every Bash call** (not just `git commit`). Every unrelated `ls`, `cat`, `npm run` pays a git subprocess.
- **`templates/hooks/zerovity/audit-trail.js:69`** re-reads `.zerovity/stack.json` on every PostToolUse. Cache via env var written by `session-start.js`.

---

## Part 3 — Prioritized action list

### 3.1 Quick wins (<30 min each, high ROI)

| # | Fix | Location | Impact |
|---|-----|----------|--------|
| 1 | Drop hard-coded `agentDocs` map — read `description:` from each `templates/agents/*.md` frontmatter | `src/generate-agents-md.js:33-52` | ~1 KB per AGENTS.md, single source of truth |
| 2 | Delete duplicated "Security requirements" section + Claude+Cursor command menus | `src/generate-copilot-instructions.js:113-120,138-186` | ~1.5 KB per install |
| 3 | Replace 30-line file slices with 1-line pointers in `codebase-context.js` | `templates/hooks/zerovity/codebase-context.js:44-69` | ~1000-1500 tokens per session |
| 4 | Fix `writeMcpJson` to read+merge (mirror `install-vscode.js:117-131`) | `src/install-cursor.js:92-105` | Correctness (no lost user config) |
| 5 | Wrap `JSON.parse` in try/catch | `bin/install.js:603` | Correctness |
| 6 | Fix `spec-validator.js` to `process.exit(2)` + JSON stdout | `templates/hooks/zerovity/spec-validator.js:28` | Actually blocks now |
| 7 | Add `write_file` + `str_replace_editor` to `editTools` | `templates/hooks/zerovity/invariant-check.js:47` | Codex/OpenCode invariants fire |
| 8 | Extract `copyDirRecursive` to `src/fs-utils.js` | 4 duplicates | ~40 lines removed |
| 9 | Fix antigravity uninstall — `removeDir('.agent')` not `removeFile('.agent/config.json')` | `src/uninstall.js:115-131` | Correctness |
| 10 | Memoize `installUnderstandAnything` — top-level guard | `src/install-understand-anything.js:296-315` | ~7× `git pull` skipped on `--all` |

### 3.2 Medium (a few hours each)

| # | Fix | Impact |
|---|-----|--------|
| 11 | Consolidate dependency-analysis duplication — pick SKILL.md as canonical, replace duplicates in the two agent files with `See dependency-analysis/SKILL.md §2` | ~1.5 KB × 2 files |
| 12 | Extract `<available_agent_types>` to `references/agent-registry.md` and `@`-include across workflows | ~800-1200 tokens per workflow load |
| 13 | Split top-6 largest SKILL.md files — move examples/phases to `references/` subfolders | ~563 KB → ~300 KB on-demand payload |
| 14 | Rotate `.zerovity/audit.jsonl` or replace `session-end.js:34` full-file read with `wc -l` equivalent | Prevents OOM on long-lived projects |
| 15 | Scope `invariants.cjs:290 listFiles(cwd)` when `scopeFiles` provided | Latency win per Write/Edit |
| 16 | Narrow `spec-validator.js` Bash filter to `git commit`-matching only | Latency win per Bash call |

### 3.3 Bigger refactors (worth doing once, saves ongoing effort)

| # | Fix | Impact |
|---|-----|--------|
| 17 | Replace `install-codex/opencode/gemini/antigravity/copilot-cli` with data-driven `platforms/*.json` + one generic installer | Removes ~500 lines, easier to add new platforms |
| 18 | Split `install-kiro.js` (726 → 2 files) | Readability |
| 19 | Slim `zerovity-debugger.md` (1452 lines) — push technique/philosophy prose to referenced files | ~5000 tokens saved per debugger spawn |
| 20 | Cache `stack.json` per process life via env var from `session-start.js` | Eliminates sync reads from `audit-trail.js`, `codebase-context.js`, and 40+ workflows |
| 21 | Add real installer tests — currently only `installClaude` is exercised end-to-end; Cursor/VS Code/Kiro have zero coverage | Regression safety |
| 22 | Guard the shared `~/.claude/get-things-done/` engine on uninstall (last-project check or `--purge-engine` flag) | Correctness — prevents silent cross-project breakage |

---

## Aggregate impact estimate

- **Always-loaded context per session:** 4,000 → 1,500-1,800 tokens (**55-60% reduction**)
- **Per-workflow load** (executing a slash command): 500-1,200 tokens saved via `<available_agent_types>` extraction alone
- **Per debugger spawn:** ~5,000 tokens saved by slimming `zerovity-debugger.md`
- **Top-6 skill file bytes:** ~563 KB → ~300 KB (matters when `Read` on demand)
- **Installer wall time on `--all --both`:** roughly halved (parallelize platforms + memoize UA plugin build)

**Where to start:** the four generated root-level files (`CLAUDE.md`, `AGENTS.md`, `copilot-instructions.md`) plus `codebase-context.js`. They compound — every session, every install, every platform.
