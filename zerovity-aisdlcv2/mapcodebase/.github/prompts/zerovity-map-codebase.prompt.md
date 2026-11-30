---
mode: agent
description: "[Zerovity] Analyze codebase with parallel mapper agents to produce .planning/codebase/ documents"
---
# Zerovity: Map Codebase

**Usage:** `[optional: specific area to map, e.g., 'api' or 'auth']`

## What this does

Analyze existing codebase using a tiktoken file inventory pre-pass followed by parallel zerovity-codebase-mapper agents to produce structured codebase documents.

Each mapper agent explores a focus area and **writes documents directly** to `.planning/codebase/`. A synthesis agent then merges all findings into a single comprehensive business-flow document. The orchestrator only receives confirmations, keeping context usage minimal.

Output: `.planning/codebase/` folder with **8 structured documents** plus a `file-inventory.json` token map.

## Context

Focus area: [arguments from your message] (optional - if provided, tells agents to focus on specific subsystem)

**Load project state if exists:**
Check for .planning/STATE.md - loads context if project already initialized

**This command can run:**
- Before /zerovity:new-project (brownfield codebases) - creates codebase map first
- After /zerovity:new-project (greenfield codebases) - updates codebase map as code evolves
- Anytime to refresh codebase understanding

## Workflow files

#file:.github/prompts/zerovity/workflows/map-codebase.md

## Process

1. Check if `.planning/codebase/` already exists (offer to refresh or skip)
2. Create `.planning/codebase/` directory structure
3. **Pre-pass — file inventory:** Run `scripts/enumerate-files-tokens.py` to produce `file-inventory.json` with per-file token counts. Agents use this to prioritise which files to read.
4. Spawn **5 parallel** zerovity-codebase-mapper agents:
   - Agent 1: tech focus → writes `STACK.md`, `INTEGRATIONS.md`
   - Agent 2: arch focus → writes `ARCHITECTURE.md`, `STRUCTURE.md`
   - Agent 3: quality focus → writes `CONVENTIONS.md`, `TESTING.md`
   - Agent 4: concerns focus → writes `CONCERNS.md`
   - Agent 5: flows focus → writes raw `FLOWS_RAW.md` (business flows, process flows, rules, interfaces, E2E flow per service)
5. Wait for all 5 agents to complete, collect confirmations
6. **Synthesis pass:** Read all 7 agent documents + `file-inventory.json` top-files, then produce the final `FLOWS.md` — one comprehensive, cross-referenced business flows document
7. Verify all 8 documents exist with line counts
8. Commit codebase map
9. Offer next steps (typically: `/zerovity:new-project` or `/zerovity:plan-phase`)

---
*Zerovity workflow command. Type `/zerovity-map-codebase` in Copilot Chat to invoke.*
