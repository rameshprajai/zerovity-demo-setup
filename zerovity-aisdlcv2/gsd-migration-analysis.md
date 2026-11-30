# GSD Upgrade — Migration Scoping Report

**Date:** 2026-08-13
**Old vendored GSD:** `zerovity-platform/get-things-done/`
**New upstream GSD:** `get-shit-done-main/`
**Overall effort:** **Moderate** — ~250 mechanical files, ~20 manual reviews, 1 rewriter rule.

---

## 1. Layout — confirmed layering

`get-shit-done-main/get-shit-done/` is the vendored-equivalent (one-to-one match with `zerovity-platform/get-things-done/`).

Everything else at the top level of `get-shit-done-main/` is new npm-package scaffolding:

| Dir | Purpose |
|-----|---------|
| `sdk/` | New TypeScript SDK `@gsd-build/sdk` |
| `hooks/` | 11 runtime hooks (see §4) |
| `scripts/` | Security scans (base64-scan, prompt-injection-scan, secret-scan), build-hooks, run-tests |
| `tests/` | 200+ CJS test files |
| `docs/` | AGENTS.md, ARCHITECTURE.md, CLI-TOOLS.md, COMMANDS.md, CONFIGURATION.md, FEATURES.md, USER-GUIDE.md, context-monitor.md, gsd-sdk-query-migration-blurb.md, plus locale variants |
| `.github/` | CI: pr-gate, auto-branch, branch-naming, close-draft-prs, hotfix |
| `assets/` | Logos |
| `package.json` / `package-lock.json` | npm manifest |

---

## 2. Commands — 81 new / 78 old / 78 shared

### Added (3)

| Command | Purpose | Adopt? |
|---------|---------|--------|
| `from-gsd2` | Reverse-migrate a GSD-2 (`.gsd/`) project back to GSD-1 (`.planning/`) format | Optional — version-drift resilience |
| `join-discord` | Displays a GSD Discord invite link | **Do not adopt** — off-brand for Zerovity |
| `reapply-patches` | Three-way merge of user-modified files after an update wipes/reinstalls | Optional — useful for user installs |

### "Removed" (1)

- `dependency-analysis` — **Zerovity-original**, not upstream-removed. Paired with the Zerovity-original `zerovity-dependency-analyzer` agent. Preserve as-is. Not referenced by `NATIVE_ZEROVITY_COMMANDS`.

### Renamed / moved

None.

### Modified in place — material size deltas (>5%)

All 78 shared commands differ due to branding, but only **14 warrant three-way review**:

| Command | Note |
|---------|------|
| `debug` | +58% — near-rewrite |
| `quick` | +74% — near-rewrite |
| `thread` | +60% — near-rewrite |
| `map-codebase` | −58% |
| `discuss-phase` | −33% |
| `next` | +46% |
| `autonomous`, `cleanup`, `execute-phase`, `new-project`, `plan-phase`, `progress`, `review`, `set-profile` | Smaller but still material |

The remaining 64 shared commands differ only by branding rewrites — mechanical.

---

## 3. Agents / references / workflows

### Agents

- 33 upstream `gsd-*` agents; all match Zerovity's set after rebrand.
- **Two need manual review:**
  - `gsd-codebase-mapper` — upstream 17K → Zerovity 24K (enriched)
  - `gsd-debugger` — upstream 46K → Zerovity 22K (slimmed)
- **Zerovity-original to preserve:** `zerovity-dependency-analyzer`.

### References

- 45 shared references.
- **15 Zerovity-added to preserve:**
  - `agent-confirmation-format`, `agent-preamble`, `agent-registry`
  - `commit-and-verify`
  - `debugger-hypothesis-testing`, `debugger-investigation-techniques`, `debugger-research-vs-reasoning`, `debugger-verification-patterns`
  - `documentation-lookup`, `forbidden-files`, `offer-next-format`
  - `sdk-boilerplate`, `secret-scan-block`, `task-tool-detection`

### Workflows

- 78 shared, 77 differ from upstream.
- Only **`map-codebase.md`** shows a >5% delta (12.9K → 23.2K — Zerovity enlarged).
- Zerovity-added workflows: `dependency-analysis`, `diagnose-issues`.
- **Unverified:** ~12 workflows with Aug-11 mtimes (`discuss-phase-assumptions`, `docs-update`, `execute-plan`, `new-milestone`, `new-project`, `plan-phase`, `quick`, `research-phase`, `secure-phase`, `ui-phase`, `ui-review`, `validate-phase`, `verify-work`) — diff each before merge to determine if they're Zerovity customizations or just filesystem re-copies.

### bin/lib/*.cjs

24 files, identical sizes — cosmetic branding differences only. Trivial re-vendor.

---

## 4. Skills — no change

Upstream ships no `skills/` directory. Zerovity's own skills under `templates/skills/` are untouched by an upstream merge.

---

## 5. Hooks — WHOLESALE ADDITION

Old vendored tree has **no `hooks/` dir**. Upstream added 11:

| Hook | Purpose |
|------|---------|
| `gsd-workflow-guard.js` | PreToolUse soft-advisory when edits happen outside a workflow |
| `gsd-statusline.js` | Claude Code statusline showing model / phase / dir / context % |
| `gsd-context-monitor.js` | PostToolUse; injects context-exhaustion warnings at 35% / 25% thresholds |
| `gsd-prompt-guard.js` | Pre-write scan of `.planning/` files for prompt-injection patterns |
| `gsd-read-guard.js` | Read-tool guard |
| `gsd-read-injection-scanner.js` | Post-read scan of returned file content for injection (defense against context-compaction survival) |
| `gsd-check-update.js` + `-worker.js` | Version-check hook |
| `gsd-phase-boundary.sh` | Bash-side complement |
| `gsd-session-state.sh` | Bash-side complement |
| `gsd-validate-commit.sh` | Bash-side complement |

**Functional overlap** with Zerovity's `templates/hooks/zerovity/` (audit-trail, secret-scanner, session-*, invariant-check, knowledge-sync, suggest-compact).

**Recommended adoption — 3 unique-value hooks:**
- `read-injection-scanner` (defense-in-depth)
- `context-monitor` (context-exhaustion UX)
- `workflow-guard` (edit-guardrail)

Others would collide with Zerovity's own hooks — skip.

---

## 6. SDK — new TypeScript package

`sdk/` is a new TypeScript package: `@gsd-build/sdk` (Node ≥20).

**Exposes:** `GSD` class with `executePlan(planPath)`, plus `PhaseRunner`, `ContextEngine`, `PromptFactory`, `GSDEventStream`, `GSDTools`, plan-parser, prompt-sanitizer, WS/CLI transports, research-gate, session-runner, tool-scoping. Ships prompts in `sdk/prompts/{agents,templates,workflows}`.

**Dependencies:** `@anthropic-ai/claude-agent-sdk` + `ws`.

**Verdict: do not adopt in this migration.**

- Violates the "zero external npm deps for runtime code" rule in `CLAUDE.md`.
- Zerovity currently drives the engine through `zerovity-tools.cjs` (CJS) and slash-commands — SDK consumption is zero.
- Flag as **opt-in future work** if you ever want programmatic drive for `/zerovity:story-loop`, `do-mode3`/`do-mode4`, `autonomous`, or the loop dashboard.

---

## 7. Branding / rewrite pipeline impact

Existing regex substitutions in `scripts/migrate-gsd-refs.js` (vendoring rewriter) and `src/generate-commands.js:rewriteCommandRefs()` (runtime rewriter for Copilot/Cursor/Claude aliases) cover all 195 `gsd:` / `gsd-` / `GSD_` / `~/.gsd` occurrences in the new content.

### One gap identified

Neither rewriter translates `~/.claude/get-shit-done/` → `~/.claude/get-things-done/`. Every new command's `<execution_context>` uses the upstream path.

**Fix — add one regex in both rewriters:**

```js
[/\/get-shit-done\//g, '/get-things-done/']
```

### Minor observations

- `from-gsd2.md` introduces a new frontmatter field `type: prompt`. Harmless — `parseCommandFile()` ignores unknown fields.
- New env var `GSD_VERSION` (in hook templating) is caught by the generic `\bGSD_([A-Z]…)\b` rule.

### NATIVE_ZEROVITY_COMMANDS

- **No collisions** with the 3 new upstream commands.
- **Pre-existing gap (orthogonal to this migration):** the set is missing `invariant-catalog`, `invariant-check`, `knowledge-graph`, `loop`, and the 8 `understand-anything*` commands that DO exist in `templates/commands/zerovity/`. Worth fixing but not part of this migration.

---

## 8. Effort estimate — MODERATE

### Trivial (drop-in via rewriter run)

| Content | Count |
|---------|-------|
| bin/lib .cjs files | ~24 |
| References | ~45 |
| Templates | ~34 |
| Workflows (branding-only) | ~62 |
| Commands (branding-only) | ~64 |
| Agents (branding-only) | ~31 |
| **Total mechanical** | **~250 files** |

### Manual three-way review (~20 files)

- 14 commands with >5% size delta
- 2 agents: `gsd-codebase-mapper`, `gsd-debugger`
- 1 workflow: `map-codebase`
- Verify 12 Aug-11-timestamped workflows aren't Zerovity-customized (unverified)

### Zerovity-original to preserve (16 files)

- 1 agent: `zerovity-dependency-analyzer`
- 1 command: `dependency-analysis`
- 1 workflow: `dependency-analysis`
- 15 references (see §3)

### Rewriter change

1 new regex in `scripts/migrate-gsd-refs.js`; mirror in `src/generate-commands.js:rewriteCommandRefs()`.

### Adoption decisions (per-tree, not required for base merge)

| Tree | Decision |
|------|----------|
| `hooks/` (11 new) | Adopt 3 unique: `read-injection-scanner`, `context-monitor`, `workflow-guard` |
| `sdk/` | **Skip** — violates zero-dep rule |
| `scripts/` (security scans) | Optional — useful for CI hardening |
| `docs/` | Reference-only; safe to keep or drop |
| `join-discord` command | **Do not adopt** — off-brand |
| `from-gsd2` / `reapply-patches` | Adopt if version-drift resilience is a priority |

### Breaking-change flags

- User `.zerovity/` state — **not touched** by any upstream change; safe.
- Installer (`bin/install.js`, `src/install-*.js`) — **not touched** unless SDK adoption is chosen.
- Loop dashboard, invariant catalog (`.zerovity/invariants/`), knowledge graph (`.zerovity/hooks/lib/graph-query.cjs`, `scripts/build-knowledge-graph.js`) — all Zerovity-side, **no upstream collisions**.

### Unverified caveats

1. Whether the Aug-11 mtimes on 12 workflows reflect real Zerovity edits or filesystem re-copy timestamps.
2. Whether any Zerovity template under `templates/commands/zerovity/` references a `~/.claude/get-things-done/references/X.md` filename that upstream has renamed or removed. Grep against the 45 shared reference names during merge to be safe.

---

## 9. Token efficiency — what upstream has done that Zerovity hasn't

Upstream has actively slimmed prompts and reduced per-dispatch context load. Zerovity doesn't have any of this today.

### 9.1 `@file` progressive-disclosure includes

Five heavy agents (`gsd-planner`, `gsd-executor`, `gsd-debugger`, `gsd-verifier`, `gsd-phase-researcher`) now include shared boilerplate via `@~/.claude/get-shit-done/references/<file>.md` instead of inlining the same block into every agent.

CHANGELOG: *"Reduces per-dispatch context load without changing behavior."*

### 9.2 Shared references extracted from duplicated agent blocks

| Reference | What was extracted | Old duplication |
|-----------|-------------------|-----------------|
| `mandatory-initial-read.md` | The `<required_reading>` enforcement block | Duplicated across 5 top agents |
| `project-skills-discovery.md` | The 5-step skill-discovery checklist | Copy-pasted with slight divergence in 5 agents |
| `debugger-philosophy.md` | 76-line evergreen debugging block (user-as-reporter framing, meta-debugging, foundation principles, cognitive-bias table, systematic investigation, when-to-restart protocol) | Inlined in `gsd-debugger.md` |

### 9.3 Agent size-budget enforcement

New test `tests/agent-size-budget.test.cjs` enforces tiered line-count limits on every `gsd-*.md` agent:

| Tier | Max lines |
|------|-----------|
| XL | 1600 |
| LARGE | 1000 |
| DEFAULT | 500 |

CHANGELOG: *"Unbounded agent growth is paid in context on every subagent dispatch; the test prevents regressions and requires a deliberate PR rationale to raise a budget."*

### 9.4 Emphasis-marker density trim

Behaviour-preserving reduction of `CRITICAL:` / `MUST` / `ALWAYS:` / `NEVER:` stacking:

| Agent | Markers before → after |
|-------|-----------------------|
| `gsd-planner.md` | 23 → 15 |
| `gsd-phase-researcher.md` | 14 → 9 |
| `gsd-doc-writer.md` | 11 → 6 |
| `gsd-executor.md` | 10 → 7 |

Removed `CRITICAL:` prefixes from H2/H3 headings. Dropped redundant stacking. RFC-2119 `MUST`/`NEVER` verbs inside normative sentences preserved.

### 9.5 `gsd-context-monitor` hook — agent-side context awareness

PostToolUse hook that reads context metrics from `/tmp/claude-ctx-{session_id}.json` (written by the statusline hook) and injects warnings when context runs low:

| Level | Remaining | Agent behaviour |
|-------|-----------|-----------------|
| Normal | > 35% | No warning |
| WARNING | ≤ 35% | Wrap up current task, avoid starting new complex work |
| CRITICAL | ≤ 25% | Stop immediately, save state (`/gsd-pause-work`) |

Debounced: first warning immediate, then every 5 tool uses; severity escalation (WARNING → CRITICAL) bypasses debounce.

Rationale in the upstream doc: *"The statusline shows context usage to the user, but the agent has no awareness of context limits. When context runs low, the agent continues working until it hits the wall — potentially mid-task with no state saved."*

### 9.6 Re-read-loop prevention

New critical rules in `ui-checker`, `planner`, and `pattern-mapper` (from `#2312`, `#2346`) preventing re-reading the same file across a phase. Straight token savings on wasteful re-fetches.

### 9.7 Context-meter scaling fix

Respects `CLAUDE_CODE_AUTO_COMPACT_WINDOW` for accurate context-bar readings (`#2219`).

### 9.8 SDK-side context management (not currently usable from Zerovity)

`sdk/src/context-engine.ts` and `sdk/src/context-truncation.ts` are actual programmatic classes for prompt composition with truncation logic. Also `sdk/src/phase-prompt.ts` and `sdk/src/event-stream.ts`. Not usable from Zerovity today (zero-dep rule), but that's where upstream is heading architecturally.

### 9.9 Empirical read from Zerovity's own tree

- **`gsd-debugger.md`** — 22K in Zerovity vs 46K in upstream. You've already slimmed it once, likely with duplicated content that upstream now factors out via `@file` includes.
- **`gsd-codebase-mapper.md`** — 24K in Zerovity vs 17K in upstream. Zerovity *enriched* it; on adoption keep the additions but move the boilerplate to a shared reference.

---

## 10. New capabilities in upstream GSD not in Zerovity

Ordered roughly by significance.

### 10.1 High impact

| Feature | What it does |
|---------|-------------|
| **`/gsd-ingest-docs`** | Bulk-classify + synthesize existing ADRs, PRDs, SPECs, DOCs into a full `.planning/` setup. Parallel classification (`gsd-doc-classifier`), precedence-based synthesis with cycle detection (`gsd-doc-synthesizer`), three-bucket conflicts report (`INGEST-CONFLICTS.md`: auto-resolved / competing-variants / unresolved-blockers), hard-block on LOCKED-vs-LOCKED ADR contradictions in both new and merge modes. Directory-convention discovery, `--manifest <file>` YAML override with per-doc precedence. v1 caps at 50 docs per invocation. Extracts a shared conflict-detection contract into `references/doc-conflict-engine.md` that `/gsd-import` also consumes (#2387). |
| **`/gsd-spike` + `/gsd-sketch`** | Rapid feasibility spikes and multi-variant HTML UI mockups saved to `.planning/spikes/` and `.planning/sketches/`. Full GSD integration (banners, checkpoint boxes, SDK commits) with `--quick` flag to skip intake. Neither requires `/gsd-new-project` — auto-creates `.planning/` subdirs on demand. |
| **`/gsd-spike-wrap-up` + `/gsd-sketch-wrap-up`** | Package spike/sketch findings into project-local skills at `./.claude/skills/` with a planning summary at `.planning/`. Curates one-at-a-time, groups by feature / design area, adds auto-load routing to project CLAUDE.md. |
| **Spike/sketch pipeline integration** | `new-project` detects prior spike/sketch work on init, `discuss-phase` loads findings into prior context, `plan-phase` includes findings in planner `<files_to_read>`, `explore` offers spike/sketch as output routes, `next` surfaces pending work as notices, `pause-work` detects active sketch context for handoff, `do` routes intent to the new commands. |
| **`/gsd-spec-phase`** | Socratic spec refinement with ambiguity scoring **before** `discuss-phase`. Produces a `SPEC.md` with falsifiable requirements locked before implementation decisions begin (#2213). |
| **`gsd-context-monitor` hook** | See §9.5 — agent-side context-exhaustion warnings. |
| **Multi-runtime install detection (14 runtimes)** | `GSD_RUNTIME` env → `config.runtime` → `claude` fallback. Supports Claude, Codex, OpenCode, Gemini, Kilo, Copilot, Antigravity, Cursor, Windsurf, Augment, Trae, Qwen, CodeBuddy, Cline. Zerovity today installs to 8 of these 14 — partial gap. |

### 10.2 Medium impact

| Feature | What it does |
|---------|-------------|
| **`gsd-read-injection-scanner` hook** | PostToolUse; scans read file contents for prompt-injection patterns. Defense against injection surviving context-compaction (#2201). |
| **`gsd-pattern-mapper` agent** | Codebase pattern-and-convention analysis agent (#1861). Overlaps partially with Zerovity's `knowledge-graph`. |
| **`/gsd-graphify` integration** | Knowledge graph for planning agents (#2164). Zerovity has its own `knowledge-graph`; upstream's is different — **worth diffing** before adoption to see if the two can converge. |
| **Parallel discuss across independent phases** | Multiple phases without dependencies can be discussed concurrently (#2268). |
| **Opt-in TDD pipeline mode** | `tdd_mode` in init JSON with `--tdd` flag override (#2119, #2124). |
| **`/gsd-quick` and `/gsd-thread` subcommands** | `list` / `status` / `resume` / `close` (#2159). |
| **Debug skill dispatch and session manager** | Sub-orchestrator for `/gsd-debug` sessions with TDD gate, reasoning checkpoint, security hardening (#2146, #2154). |
| **Project skills awareness** | 9 GSD agents now discover and use project-scoped skills at `./.claude/skills/` (#2152). |
| **Artifact audit gate** | Open-artifact detection blocks milestone close and phase verify (#2157, #2158, #2160). |

### 10.3 Low-medium impact

| Feature | What it does |
|---------|-------------|
| **`/gsd-progress --forensic`** | 6-check integrity audit appended to the standard progress report (#2231). |
| **`/gsd-discuss-phase --all`** | Skip area selection and discuss all gray areas interactively (#2230). |
| **W017 — stale/orphan worktree detection** | `validate-health` now catches them (#2175). |
| **Seed scanning in `new-milestone`** | Planted seeds are scanned during milestone step 2.5 for automatic surfacing (#2177). |
| **Project identity in Next Up blocks** | Workspace context included for multi-project clarity (#1948). |
| **`from-gsd2` command** | Reverse-migrate a GSD-2 (`.gsd/`) project back to GSD-1 (`.planning/`) format. |
| **`reapply-patches` command** | Three-way merge of user-modified files after an update wipes/reinstalls. |

### 10.4 Skip

| Feature | Why skip |
|---------|----------|
| **`@gsd-build/sdk` (SDK Phase 1 + Phase 2 caller migration)** | Violates the "zero external npm deps for runtime code" rule in `CLAUDE.md` (requires `ws` + TS build). Flag as opt-in future work if Zerovity ever wants programmatic drive for `/zerovity:story-loop`, `do-mode3`/`do-mode4`, `autonomous`, or the loop dashboard. |
| **`/gsd-join-discord` command** | Off-brand for Zerovity. |

### 10.5 Recommended sequencing (if you decide to adopt)

Highest wins per unit of effort:

1. **`gsd-context-monitor` hook** — zero-effort UX win, prevents mid-task context wall.
2. **`@file` progressive-disclosure pattern** — refactor Zerovity's 5 heavy agents to use shared references. Same behaviour, lighter context.
3. **`gsd-read-injection-scanner` hook** — security hardening.
4. **`/gsd-ingest-docs`** — closes the "give it your existing docs and bootstrap" gap.
5. **`/gsd-spike` + `/gsd-sketch` + `/gsd-spec-phase`** — whole new pre-planning discipline.
6. **Multi-runtime install detection** — only if Zerovity users are on Windsurf / Kilo / Augment / Trae / Qwen / CodeBuddy / Cline.
7. **Everything in §10.2 / §10.3** — case-by-case.
8. **SDK** — postpone until zero-dep rule is revisited.

---

## 11. Rough migration checklist (not a plan — a reference)

1. Add the `/get-shit-done/` → `/get-things-done/` regex to both rewriters.
2. Run the vendoring script against `get-shit-done-main/get-shit-done/` → `zerovity-platform/get-things-done/`.
3. Three-way merge the 14 commands, 2 agents, 1 workflow flagged for manual review.
4. Verify the 12 Aug-11 workflows.
5. Cherry-pick 3 hooks from upstream `hooks/` into `templates/hooks/zerovity/`; add registrations to `.claude/settings.json` template.
6. Preserve all 16 Zerovity-original files.
7. Grep the 45 shared reference names against `templates/commands/zerovity/` for stale links.
8. Optionally adopt `from-gsd2` and `reapply-patches`.
9. Skip `sdk/` and `join-discord`.
