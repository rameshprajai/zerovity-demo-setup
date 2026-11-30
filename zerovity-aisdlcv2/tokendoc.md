# Token optimization in Zerovity

How the harness keeps context usage low. Nothing here is per-request magic — it's a stack of small design choices that compound.

## 1. Install-time filtering — the cheapest tokens are ones never loaded

- `src/map-components.js` reads `.zerovity/stack.json` and installs **only the skills, agents, and rules mapped to the detected stack**. A React/TS/Postgres project doesn't get Django patterns, Rust rules, or Spring config on disk.
- `src/inject-agent-skills.js` appends `## Active skills` to every agent MD file at install — filtered against the installed set. Every agent's prompt lists only relevant skills.
- Net effect: the template library has ~68 skills; a typical web project installs ~22 (measured), plus 50 agents and the command set. See "Measured numbers" below.

## 2. Skill discovery — indexes, not full trees

From `references/agent-preamble.md`:

- Agents list `.claude/skills/` (or `.cursor/skills/`, etc.) at start and read only each skill's `SKILL.md` — a lightweight index, ~130 lines target.
- `references/*.md` and `scripts/*` inside a skill load **only when a specific check needs them**.
- Full `AGENTS.md` files are explicitly **not loaded** — they can be 100 KB+ of context cost.

## 3. Return-format contract — agents don't pipe documents back

`references/agent-confirmation-format.md` requires every Zerovity subagent to return **confirmation + file paths + line counts**, never full document contents. The orchestrator's context stays clean; the subagent's context is discarded when it exits. Every Task-tool spawn is a fresh 200K–1M window that never bleeds into the parent.

## 4. Knowledge graph replaces bulk file reads

- `.zerovity/knowledge/graph.json` (built by `scripts/build-knowledge-graph.js` or `/zerovity:onboard-codebase` / `/zerovity:map-codebase`) is a `{nodes, edges}` model of the codebase.
- `.zerovity/hooks/lib/graph-query.cjs` exposes `query(term)`, `impact(fileId)`, `status()`. Per-query cost is ~1–3K tokens for the returned subgraph vs. 30–100K to read equivalent files.
- Planner and phase-researcher call `impact()` **before planning**, so tasks arrive with blast-radius annotated. The executor reads `.planning/graphs/.impact-scan.json` instead of grepping.
- Graph is refreshed per-plan (skipped when no code changes) and rebuilt at phase boundaries — always native, always zero LLM cost.

## 5. Two-step planning: digest → full read

The planner's `read_project_history` step uses a digest of prior phase SUMMARY frontmatter to **select** which past SUMMARY to actually read in full. Prevents reading every previous phase's 200-line SUMMARY on every plan.

## 6. Fine-tune bakes docs into skills

`/zerovity:fine-tune` folds a documents directory (ADRs, design patterns, error-handling, security, api-patterns) into delimited blocks inside installed skills and agent contexts. Patterns are then pre-loaded via the stack-filtered skill set — **no runtime search or Read of the source docs** during planning or execution.

## 7. Compaction — pressure valve

- `.zerovity/hooks/suggest-compact.js` (PostToolUse) fires a nudge when context exceeds 70%. Not automatic — asks the user to `/compact` on natural boundaries. Claude Code only, and only for profiles that enable the `suggest-compact` hook (it is not in the default hook set).
- `strategic-compact` skill documents *where* to compact for minimal loss (after phase end, after verify pass; never mid-plan).

## 8. Event emission is diet

Every `emit-event.cjs` call writes one ~200-byte JSONL line. The console reads them; nothing bloats the agent's context. Heartbeats keep the dashboard alive without adding to the LLM's window.

## 9. Search-first + verification-loop discipline

- `search-first` skill: grep/glob before Read. Cuts blind full-file reads.
- `verification-loop` skill: pass criteria are declared upfront; verifier reads only what's needed to check them, not the whole diff.

## 10. Context is injected once per session, not once per prompt

The context manifest (`codebase-context`) used to be wired to `UserPromptSubmit`, so its few hundred tokens were added to *every* prompt. It, and the session bookkeeping hooks, now run on `SessionStart` / `SessionEnd`. Re-installing migrates existing projects and removes the old registrations.

## 11. Model routing — the right model for the job (`/zerovity:models`)

`.zerovity/models.json` maps each agent to a class (`reasoning` / `standard` / `fast`) and each class to a model through a profile. The default `balanced` profile keeps planning on the session model and runs reviewers and builders on a mid-tier model and mapping/doc work on the cheapest. One file governs the 20+ Zerovity agents and the workflow engine's own agents; changes apply immediately. Each model has a fallback chain that ends in `inherit`, so an unavailable model degrades instead of failing. Only Claude Code maps model aliases by default; other tools stay on their own model unless ids are added under `platformModels`.

## 12. Graph-guided changes avoid blind reads

Impact analysis (`graph-query.cjs impact <file>` / `changed`) answers "what does this touch?" for ~1–3K tokens instead of reading dependents. It is reached three ways: a one-line post-edit hint on Claude Code (silent unless something depends on the file, once per file per session), the short instruction block in `CLAUDE.md` / `AGENTS.md` / `copilot-instructions.md`, and the Kiro hooks. The graph stays fresh via `--update` (a no-op when nothing changed) at session end and after every commit.

## 13. Steering that loads only when relevant (Kiro)

Installed rules are Kiro steering files with an inclusion mode: language rules load only for matching file types, common rules are offered to the agent when relevant, and the skills roster is manual. Only the tech-stack, coding-standards and security files are always on.

## Where Zerovity does *not* optimize (be honest)

- **Hookless platforms** (Copilot, Codex, OpenCode, Gemini, Antigravity) get the savings that come from install-time filtering, the instruction block and the post-commit graph refresh. They do not get automatic nudges or per-edit hints, because those need a hook system.
- **Model routing outside Claude Code** is opt-in per tool (`platformModels`).

- **First-time onboarding of a large brownfield codebase** is expensive — the codebase-mapper agents read broadly to produce `FLOWS.md`. Amortized across many later `/zerovity:*` calls that consume the docs + graph without re-reading source.
- **Adversarial verifiers** run multiple independent LLM passes by design — more tokens for higher confidence. Trade-off, not waste.
- **`/zerovity:learn-arch` / `/zerovity:onboard-codebase`** need to read code to produce the graph. One-time; cheap on subsequent runs (`--update` is incremental).

## Rough per-command cost (order of magnitude, project-dependent)

> **Superseded by "Measured numbers" below.** These figures counted only the model's own work; loading the command and its workflow is a fixed cost on top (`plan-phase` alone is ~15K before any agent runs).

| Command | Typical cost | Why |
|---|---|---|
| `/zerovity:health`, `/zerovity:help` | <1K | Metadata + config reads |
| `/zerovity:plan-phase` (with graph) | 5–15K | Read plan digest + graph query + write PLAN.md |
| `/zerovity:plan-phase` (without graph) | 20–60K | Falls back to grep + read; no dependency awareness |
| `/zerovity:execute-plan` (per plan) | 15–40K | Reads plan + touched files, writes diff + SUMMARY |
| `/zerovity:fine-tune` | 5–20K | Reads docs dir, edits skill/agent blocks |
| `/zerovity:map-codebase` (first run) | 100–300K | 5 parallel mapper agents + synthesis |
| `/zerovity:onboard-codebase` (first run) | 40–120K | Graph build (zero-LLM) + arch summary |

## The compounding pattern

Every mechanism above **compounds across a project**: filter once at install → discover cheaply per session → read subgraphs not files → return confirmations not documents → compact at boundaries → bake insights into skills so they're loaded, not re-derived. No single trick saves 90%. The stack does.

## Measured numbers (typical React + Express + Postgres project)

Bytes/4, measured on a real install. "Per session" = what is in context before the first prompt
(instruction file + the name/description of every skill, agent and command the tool lists).

| Tool | Per session | Notes |
|---|---|---|
| Claude Code | ~8.2K | CLAUDE.md 0.75K, 22 skills 0.7K, 50 agents 2.4K, 122 commands 4.3K |
| Cursor | ~9.6K | |
| OpenCode | ~8.9K | skills load on demand (they used to be listed under `instructions`: ~43K every session) |
| VS Code / Copilot CLI | ~10.5K / ~11.9K | Copilot reads both AGENTS.md and copilot-instructions.md |
| Codex / Gemini / Antigravity | ~9.8-10.5K | commands are skills, so 122 descriptions are listed |
| Kiro | ~9.6K | |

Why it grew from ~6K: the 34 workflow agents (`zerovity-executor`, `-verifier`, ...) are now registered
(~1.6K). Before, the commands spawned agents that did not exist on the host tool. The optional
Understand-Anything skills (8) are no longer installed by default.

Cost of loading a command (command file + the workflow it pulls in), before any sub-agent runs:

| Command | ~tokens |
|---|---|
| `discuss-phase` | 24K |
| `new-project` | 21K |
| `execute-phase` | 20K |
| `plan-phase` | 15K |
| `docs-update` | 12.5K |
| `quick` | 9K |

Sub-agent prompts are billed in their own context on every spawn: planner ~12K, plan-checker ~8.5K,
phase-researcher ~8K, verifier ~7.5K, executor ~7K, doc-writer ~9K.

**Where the next savings are** (not done): split the largest workflows into a spine plus on-demand
detail files so they are not loaded eagerly (`execute-phase` is 71 KB, `discuss-phase` 58 KB); ship
compact agent personas for the read-only agents; shorten the longest command descriptions (max 531
chars; they are listed every session).
