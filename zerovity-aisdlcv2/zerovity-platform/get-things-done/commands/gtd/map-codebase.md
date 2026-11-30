---
name: zerovity:map-codebase
description: Analyze codebase with parallel mapper agents to produce .planning/codebase/ documents
argument-hint: "[optional: specific area to map, e.g., 'api' or 'auth']"
allowed-tools:
  - Read
  - Bash
  - Glob
  - Grep
  - Write
  - Task
---

<objective>
Analyze existing codebase using a tiktoken file-inventory pre-pass followed by parallel zerovity-codebase-mapper agents to produce structured codebase documents.

Each mapper agent explores a focus area and **writes documents directly** to `.planning/codebase/`. A synthesis agent then merges the seven focus-area docs plus `FLOWS_RAW.md` into a comprehensive `FLOWS.md`. `FLOWS_RAW.md` is **kept** as a first-class deliverable alongside `FLOWS.md` (both committed). The orchestrator only receives confirmations, keeping context usage minimal.

Output: `.planning/codebase/` folder with **8 structured documents** (`STACK.md`, `INTEGRATIONS.md`, `ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`, `FLOWS_RAW.md`, `FLOWS.md`) plus a `file-inventory.json` token map (build artefact, not committed).
</objective>

<execution_context>
@~/.claude/get-things-done/workflows/map-codebase.md
</execution_context>

<context>
Focus area: $ARGUMENTS (optional - if provided, tells agents to focus on specific subsystem)

**Load project state if exists:**
Check for .planning/STATE.md - loads context if project already initialized

**This command can run:**
- Before /zerovity:new-project (brownfield codebases) - creates codebase map first
- After /zerovity:new-project (greenfield codebases) - updates codebase map as code evolves
- Anytime to refresh codebase understanding
</context>

<when_to_use>
**Use map-codebase for:**
- Brownfield projects before initialization (understand existing code first)
- Refreshing codebase map after significant changes
- Onboarding to an unfamiliar codebase
- Before major refactoring (understand current state)
- When STATE.md references outdated codebase info

**Skip map-codebase for:**
- Greenfield projects with no code yet (nothing to map)
- Trivial codebases (<5 files)
</when_to_use>

<process>
1. Check if `.planning/codebase/` already exists (offer to refresh or skip)
2. Create `.planning/codebase/` directory structure
3. **Pre-pass — file inventory:** Run `scripts/enumerate-files-tokens.py` to produce `file-inventory.json` with per-file token counts. Agents use `top_20_by_tokens` to prioritise which files to read.
4. Spawn **5 parallel** zerovity-codebase-mapper agents:
   - Agent 1: tech focus → writes `STACK.md`, `INTEGRATIONS.md`
   - Agent 2: arch focus → writes `ARCHITECTURE.md`, `STRUCTURE.md`
   - Agent 3: quality focus → writes `CONVENTIONS.md`, `TESTING.md`
   - Agent 4: concerns focus → writes `CONCERNS.md`
   - Agent 5: flows focus → writes `FLOWS_RAW.md` (business flows, process flows, rules, interfaces, E2E scenarios)
5. Wait for all 5 agents to complete, collect confirmations (NOT document contents)
6. **Synthesis pass:** Read all 7 focus-area docs + `FLOWS_RAW.md` + `file-inventory.json` top-files, then produce the final `FLOWS.md` — one comprehensive, cross-referenced business-flows document. **Do NOT delete `FLOWS_RAW.md`** — both files stay on disk.
7. Verify all **8** documents exist with line counts (both `FLOWS.md` and `FLOWS_RAW.md`)
8. Commit codebase map (including both `FLOWS.md` and `FLOWS_RAW.md`)
9. Offer next steps (typically: `/zerovity:new-project` or `/zerovity:plan-phase`)
</process>

<success_criteria>
- [ ] `.planning/codebase/` directory created
- [ ] `file-inventory.json` produced by tiktoken pre-pass (or empty stub if Python unavailable)
- [ ] All **8** codebase documents written (`STACK.md`, `INTEGRATIONS.md`, `ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`, `FLOWS_RAW.md`, `FLOWS.md`)
- [ ] Both `FLOWS.md` **and** `FLOWS_RAW.md` exist on disk — neither has been deleted
- [ ] Documents follow template structure
- [ ] Parallel agents + synthesis agent completed without errors
- [ ] User knows next steps
</success_criteria>
