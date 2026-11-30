<purpose>
Orchestrate parallel codebase mapper agents to analyze a codebase and produce structured documents in `.planning/codebase/`.

Each agent has fresh context, explores a specific focus area, and **writes documents directly**. The orchestrator only receives confirmation + line counts, then writes a summary.

Output: `.planning/codebase/` folder with **8 structured documents** plus a `file-inventory.json` token map:

- `STACK.md`
- `INTEGRATIONS.md`
- `ARCHITECTURE.md`
- `STRUCTURE.md`
- `CONVENTIONS.md`
- `TESTING.md`
- `CONCERNS.md`
- `FLOWS_RAW.md` — raw business-flow findings produced by the flows mapper
- `FLOWS.md` — final synthesized business-flow document

Both `FLOWS_RAW.md` and `FLOWS.md` are kept as first-class outputs (both committed).
</purpose>

<available_agent_types>
Valid subagent types (see agent-registry.md for full descriptions):
- zerovity-codebase-mapper — Maps project structure, dependencies, and business flows
</available_agent_types>

<philosophy>
**Why dedicated mapper agents:**
- Fresh context per domain (no token contamination)
- Agents write documents directly (no context transfer back to orchestrator)
- Orchestrator only summarizes what was created (minimal context usage)
- Faster execution (agents run simultaneously)

**Document quality over length:**
Include enough detail to be useful as reference. Prioritize practical examples (especially code patterns) over arbitrary brevity.

**Always include file paths:**
Documents are reference material for Zerovity agents when planning/executing. Always include actual file paths formatted with backticks: `src/services/user.ts`.
</philosophy>

<process>

<step name="init_context" priority="first">
Load codebase mapping context:

```bash
INIT=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query init.map-codebase)
AGENT_SKILLS_MAPPER=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query agent-skills zerovity-codebase-mapper 2>/dev/null)
```

Extract from init JSON: `mapper_model`, `commit_docs`, `codebase_dir`, `existing_maps`, `has_maps`, `codebase_dir_exists`, `subagent_timeout`, `date`.
</step>

<step name="check_existing">
Check if `.planning/codebase/` already exists using `has_maps` from init context.

If `codebase_dir_exists` is true:
```bash
ls -la .planning/codebase/
```

**If exists:**

```
.planning/codebase/ already exists with these documents:
[List files found]

What's next?
1. Refresh - Delete existing and remap codebase
2. Update - Keep existing, only update specific documents
3. Skip - Use existing codebase map as-is
```

Wait for user response.

If "Refresh": Delete `.planning/codebase/`, continue to create_structure
If "Update": Ask which documents to update, continue to spawn_agents (filtered)
If "Skip": Exit workflow

**If doesn't exist:**
Continue to create_structure.
</step>

<step name="create_structure">
Create `.planning/codebase/` directory:

```bash
mkdir -p .planning/codebase
```

**Expected output files:**
- STACK.md (from tech mapper)
- INTEGRATIONS.md (from tech mapper)
- ARCHITECTURE.md (from arch mapper)
- STRUCTURE.md (from arch mapper)
- CONVENTIONS.md (from quality mapper)
- TESTING.md (from quality mapper)
- CONCERNS.md (from concerns mapper)
- FLOWS_RAW.md (from flows mapper — raw draft, kept)
- FLOWS.md (from synthesis agent — final, kept)

Continue to enumerate_files.
</step>

<step name="enumerate_files">
Run the tiktoken file-inventory script to produce a per-file token map. Agents use this to prioritise which files to read (highest token count = most complex logic).

The script is installed at `scripts/enumerate-files-tokens.py` in every Zerovity project by `install-zerovity-core.js`.

**If Python is available:**

```bash
# Install tiktoken if needed (silent if already present)
pip install tiktoken --quiet 2>/dev/null || true

# Run the inventory script
python scripts/enumerate-files-tokens.py . --output .planning/codebase/file-inventory.json --top 30
```

**If Python is unavailable:** Skip silently — agents will explore files without the inventory hint. Write an empty `file-inventory.json` so downstream steps do not error:

```bash
echo '{"note":"tiktoken unavailable","files":[]}' > .planning/codebase/file-inventory.json
```

The `file-inventory.json` is **not** one of the 8 codebase documents — it is a build artefact used internally. Do NOT include it in the commit.

Continue to detect_runtime_capabilities.
</step>

<step name="detect_runtime_capabilities">
Before spawning agents, detect whether the current runtime supports the `Task` tool for subagent delegation.

**How to detect:** Check if you have access to a `Task` tool (may be capitalized as `Task` or lowercase as `task` depending on runtime). If you do NOT have a `Task`/`task` tool (or only have tools like `browser_subagent` which is for web browsing, NOT code analysis):

→ **Skip `spawn_agents` and `collect_confirmations`** — go directly to `sequential_mapping` instead.

**CRITICAL:** Never use `browser_subagent` or `Explore` as a substitute for `Task`. The `browser_subagent` tool is exclusively for web page interaction and will fail for codebase analysis. If `Task` is unavailable, perform the mapping sequentially in-context.
</step>

<step name="spawn_agents" condition="Task tool is available">
Spawn **5** parallel zerovity-codebase-mapper agents.

Use Task tool with `subagent_type="zerovity-codebase-mapper"`, `model="{mapper_model}"`, and `run_in_background=true` for parallel execution.

Before spawning, read `.planning/codebase/file-inventory.json` and extract the `top_20_by_tokens` list. Pass this list as `TOP_FILES` context in each agent prompt so agents prioritise the most complex source files.

**CRITICAL:** Use the dedicated `zerovity-codebase-mapper` agent, NOT `Explore` or `browser_subagent`. The mapper agent writes documents directly.

**Agent 1: Tech Focus**

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=true,
  description="Map codebase tech stack",
  prompt="Focus: tech
Today's date: {date}

Analyze this codebase for technology stack and external integrations.

Write these documents to .planning/codebase/:
- STACK.md - Languages, runtime, frameworks, dependencies, configuration
- INTEGRATIONS.md - External APIs, databases, auth providers, webhooks

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders in documents.

Explore thoroughly. Write documents directly using templates. Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

**Agent 2: Architecture Focus**

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=true,
  description="Map codebase architecture",
  prompt="Focus: arch
Today's date: {date}

Analyze this codebase architecture and directory structure.

Write these documents to .planning/codebase/:
- ARCHITECTURE.md - Pattern, layers, data flow, abstractions, entry points
- STRUCTURE.md - Directory layout, key locations, naming conventions

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders in documents.

Explore thoroughly. Write documents directly using templates. Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

**Agent 3: Quality Focus**

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=true,
  description="Map codebase conventions",
  prompt="Focus: quality
Today's date: {date}

Analyze this codebase for coding conventions and testing patterns.

Write these documents to .planning/codebase/:
- CONVENTIONS.md - Code style, naming, patterns, error handling
- TESTING.md - Framework, structure, mocking, coverage

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders in documents.

Explore thoroughly. Write documents directly using templates. Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

**Agent 4: Concerns Focus**

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=true,
  description="Map codebase concerns",
  prompt="Focus: concerns
Today's date: {date}

Analyze this codebase for technical debt, known issues, and areas of concern.

Write this document to .planning/codebase/:
- CONCERNS.md - Tech debt, bugs, security, performance, fragile areas

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders in documents.

Explore thoroughly. Write document directly using template. Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

**Agent 5: Business Flows Focus**

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=true,
  description="Map business flows, process logic, rules and E2E flow",
  prompt="Focus: flows
Today's date: {date}

Top files by token count (read these first for deepest logic):
{TOP_FILES}

Analyse this codebase exhaustively for ALL of the following:

1. **Business Flows** — every major user-facing or system-level workflow (registration, order entry, encounter capture, visit lifecycle, module install/uninstall, etc.).
2. **Process Flows** — step-by-step sequences of operations for each flow, including branching, error paths, and compensating actions.
3. **Business Rules & Validation Logic** — every guard clause, validator class, constraint annotation, privilege check, and configuration-driven rule found in service and validator classes.
4. **Integration Interfaces** — all service interfaces (`XxxService`), DAO interfaces (`XxxDAO`), module extension points (handler SPI, event listeners, property listeners), and any HTTP/REST/HL7 entry points.
5. **End-to-End Flow** — trace at least 5 key E2E scenarios from HTTP request (or inbound HL7 / scheduled task) all the way to database commit and response, calling out every layer crossed and every AOP interceptor triggered.
6. **Domain Rules & Lifecycle** — void/retire/unvoid/unretire semantics, immutability rules, required-data population, and cascade behaviours.
7. **Module Extension Points** — how modules hook into the core: Spring XML merge, Liquibase changelog injection, handler registration, privilege declaration.

Write this document to `.planning/codebase/FLOWS_RAW.md`.
This is a raw findings document that is ALSO kept as a first-class deliverable — write everything you find, do not worry about length. The synthesis agent will use it to produce FLOWS.md, but FLOWS_RAW.md itself remains on disk.
Use actual file paths formatted with backticks. Include HQL/SQL snippets for key queries where they clarify the logic.

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders.

Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

Continue to collect_confirmations.
</step>

<step name="collect_confirmations">
Wait for all 5 agents to complete using TaskOutput tool.

**For each agent task_id returned by the Agent tool calls above:**
```
TaskOutput tool:
  task_id: "{task_id from Agent result}"
  block: true
  timeout: {subagent_timeout from init context, default 300000}
```

> The timeout is configurable via `workflow.subagent_timeout` in `.planning/config.json` (milliseconds). Default: 300000 (5 minutes). Increase for large codebases or slower models.

Call TaskOutput for all 5 agents in parallel (single message with 5 TaskOutput calls).

Once all TaskOutput calls return, read each agent's output file to collect confirmations.

**Expected confirmation format from each agent:**
```
## Mapping Complete

**Focus:** {focus}
**Documents written:**
- `.planning/codebase/{DOC1}.md` ({N} lines)
- `.planning/codebase/{DOC2}.md` ({N} lines)

Ready for orchestrator summary.
```

**What you receive:** Just file paths and line counts. NOT document contents.

If any agent failed, note the failure and continue with successful documents.

Continue to synthesize_flows.
</step>

<step name="synthesize_flows">
Spawn a **single** synthesis agent that reads all 7 focus-area documents plus `FLOWS_RAW.md` and the file inventory, then produces the final, cross-referenced `FLOWS.md`.

**Do NOT delete `FLOWS_RAW.md` after synthesis** — it is a first-class deliverable in this Zerovity pipeline. Both `FLOWS.md` and `FLOWS_RAW.md` must exist at the end of the run and both must be committed.

```
Task(
  subagent_type="zerovity-codebase-mapper",
  model="{mapper_model}",
  run_in_background=false,
  description="Synthesise all codebase docs into comprehensive FLOWS.md",
  prompt="Focus: synthesis
You are a synthesis agent. Your job is to produce ONE definitive, comprehensive document.

Today's date: {date}

Input documents (read ALL of them before writing):
- .planning/codebase/STACK.md
- .planning/codebase/INTEGRATIONS.md
- .planning/codebase/ARCHITECTURE.md
- .planning/codebase/STRUCTURE.md
- .planning/codebase/CONVENTIONS.md
- .planning/codebase/TESTING.md
- .planning/codebase/CONCERNS.md
- .planning/codebase/FLOWS_RAW.md
- .planning/codebase/file-inventory.json (top_20_by_tokens section)

Produce `.planning/codebase/FLOWS.md` with the following sections:

# FLOWS.md — Business & Process Flows

## 1. Domain Model Overview
Key entities, their relationships, and lifecycle states (with table).

## 2. Business Flows (one sub-section per major flow)
For each flow: trigger → actors → steps → outcome → error paths.

## 3. Process Flow Diagrams (text/ASCII)
For the 3 most complex flows, provide a step-by-step ASCII process diagram.

## 4. Business Rules & Validation
Complete table: Rule | Where enforced (class + method) | Trigger condition | Error thrown.

## 5. Integration Interfaces
All public service interfaces (`XxxService`) with their key method signatures.
All DAO interfaces. All SPI extension points (handlers, listeners).
HL7/REST/message types handled. Scheduler task interfaces.

## 6. End-to-End Scenarios
For each of the 5 most important scenarios, trace every layer (HTTP → Controller → Service → AOP → DAO → DB).

## 7. AOP & Cross-Cutting Flow
List every AOP advice active on service method calls: advice class, pointcut, order, what it does.

## 8. Module Extension Points Reference
How to hook into the core: Spring XML, Liquibase, Handler SPI, property listeners, activator lifecycle.

## 9. Known Flow Gaps & Concerns
List flows that are incomplete, poorly tested, or identified as fragile in CONCERNS.md, with cross-references.

Quality requirements:
- Use actual class/method names with backtick formatting
- Include file paths for key classes
- Cross-reference other codebase docs where relevant
- Minimum 200 lines; be thorough
- IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders
- IMPORTANT: Do NOT delete or modify FLOWS_RAW.md — it stays alongside FLOWS.md

Return confirmation only.
${AGENT_SKILLS_MAPPER}"
)
```

Wait for synthesis to complete using TaskOutput.

**IMPORTANT:** `FLOWS_RAW.md` remains on disk. Do NOT run any `rm`/`del` on it — both raw and synthesized documents are committed.

Continue to verify_output.
</step>

<step name="sequential_mapping" condition="Task tool is NOT available (e.g. Antigravity, Gemini CLI, Codex)">
When the `Task` tool is unavailable, perform codebase mapping sequentially in the current context. This replaces `spawn_agents`, `collect_confirmations`, and `synthesize_flows`.

**IMPORTANT:** Do NOT use `browser_subagent`, `Explore`, or any browser-based tool. Use only file system tools (Read, Bash, Write, Grep, Glob, list_dir, view_file, grep_search, or equivalent tools available in your runtime).

**IMPORTANT:** Use `{date}` from init context for all `[YYYY-MM-DD]` date placeholders in documents. NEVER guess the date.

**Pre-pass: File Inventory**
Attempt to run the tiktoken inventory script. If Python/tiktoken are unavailable, write an empty stub and continue:
```bash
pip install tiktoken --quiet 2>/dev/null || true
python scripts/enumerate-files-tokens.py . --output .planning/codebase/file-inventory.json --top 30 \
  || echo '{"note":"tiktoken unavailable","files":[]}' > .planning/codebase/file-inventory.json
```
Read the resulting `top_20_by_tokens` list and use those file paths as priority reads in Passes 1–5.

Perform all 5 mapping passes sequentially:

**Pass 1: Tech Focus**
- Explore package.json/Cargo.toml/go.mod/requirements.txt, config files, dependency trees
- Write `.planning/codebase/STACK.md` — Languages, runtime, frameworks, dependencies, configuration
- Write `.planning/codebase/INTEGRATIONS.md` — External APIs, databases, auth providers, webhooks

**Pass 2: Architecture Focus**
- Explore directory structure, entry points, module boundaries, data flow
- Write `.planning/codebase/ARCHITECTURE.md` — Pattern, layers, data flow, abstractions, entry points
- Write `.planning/codebase/STRUCTURE.md` — Directory layout, key locations, naming conventions

**Pass 3: Quality Focus**
- Explore code style, error handling patterns, test files, CI config
- Write `.planning/codebase/CONVENTIONS.md` — Code style, naming, patterns, error handling
- Write `.planning/codebase/TESTING.md` — Framework, structure, mocking, coverage

**Pass 4: Concerns Focus**
- Explore TODOs, known issues, fragile areas, security patterns
- Write `.planning/codebase/CONCERNS.md` — Tech debt, bugs, security, performance, fragile areas

**Pass 5: Business Flows Focus**
Read priority files from the token inventory (highest token count = most logic). Then explore:
- All `XxxService` / `XxxServiceImpl` pairs for business rules and validation
- All `validator/` classes for guard conditions and error messages
- `AOP` packages for cross-cutting rules
- `module/` for extension points
- Entry-point classes (Listener, filters, HL7 handlers, scheduler tasks)

Write `.planning/codebase/FLOWS_RAW.md` covering:
1. Business flows (registration, order entry, encounter, visit, module lifecycle, auth, migration)
2. Process flow step sequences with branching and error paths
3. Business rules & validation — full table: Rule | Class | Method | Error
4. Integration interfaces — all public Service interfaces, DAO interfaces, SPI handlers
5. End-to-end traces for 5 key scenarios (HTTP → DB)
6. Domain lifecycle rules (void, retire, immutability, required-data population)
7. Module extension points

**Synthesis Pass**
Read all 7 documents produced above plus `FLOWS_RAW.md` and the top-20 file inventory. Then write the final `.planning/codebase/FLOWS.md` with these sections:
1. Domain Model Overview (entity table + lifecycle states)
2. Business Flows (one sub-section per flow, with trigger/steps/outcome/errors)
3. Process Flow Diagrams — ASCII for 3 most complex flows
4. Business Rules & Validation (complete table)
5. Integration Interfaces (service + DAO + SPI signatures)
6. End-to-End Scenarios (5 scenarios, full layer trace)
7. AOP & Cross-Cutting Flow (all active advices)
8. Module Extension Points Reference
9. Known Flow Gaps & Concerns

**Do NOT delete `FLOWS_RAW.md`** — both raw and synthesized documents remain on disk and are committed.

Use the same document templates as the `zerovity-codebase-mapper` agent. Include actual file paths formatted with backticks.

Continue to verify_output.
</step>

<step name="verify_output">
Verify all documents created successfully:

```bash
ls -la .planning/codebase/
wc -l .planning/codebase/*.md
```

**Verification checklist:**
- All **8** documents exist: `STACK.md`, `INTEGRATIONS.md`, `ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`, `FLOWS_RAW.md`, `FLOWS.md`
- Both `FLOWS_RAW.md` AND `FLOWS.md` exist — neither has been deleted
- No empty documents (each should have >20 lines; `FLOWS.md` should have >200 lines; `FLOWS_RAW.md` should have >100 lines)
- `file-inventory.json` exists (even if empty stub)

If any documents missing or empty, note which agents may have failed.

Continue to scan_for_secrets.
</step>

<step name="scan_for_secrets">
**CRITICAL SECURITY CHECK:** Scan output files for accidentally leaked secrets before committing.

Run secret pattern detection:

```bash
# Check for common API key patterns in generated docs
grep -E '(sk-[a-zA-Z0-9]{20,}|sk_live_[a-zA-Z0-9]+|sk_test_[a-zA-Z0-9]+|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|glpat-[a-zA-Z0-9_-]+|AKIA[A-Z0-9]{16}|xox[baprs]-[a-zA-Z0-9-]+|-----BEGIN.*PRIVATE KEY|eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.)' .planning/codebase/*.md 2>/dev/null && SECRETS_FOUND=true || SECRETS_FOUND=false
```

**If SECRETS_FOUND=true:**

```
⚠️  SECURITY ALERT: Potential secrets detected in codebase documents!

Found patterns that look like API keys or tokens in:
[show grep output]

This would expose credentials if committed.

**Action required:**
1. Review the flagged content above
2. If these are real secrets, they must be removed before committing
3. Consider adding sensitive files to Claude Code "Deny" permissions

Pausing before commit. Reply "safe to proceed" if the flagged content is not actually sensitive, or edit the files first.
```

Wait for user confirmation before continuing to commit_codebase_map.

**If SECRETS_FOUND=false:**

Continue to build_knowledge_graph.
</step>

<step name="build_knowledge_graph">
Build the codebase knowledge graph so `/zerovity:plan-phase` and `/zerovity:execute-phase` can use it for dependency-aware planning and blast-radius checks.

This is the **native, zero-dep builder** — always safe to run offline, produces `.zerovity/knowledge/graph.json` (canonical path read by the planner, phase-researcher, executor impact check, and `.zerovity/hooks/lib/graph-query.cjs`).

```bash
if [ -f scripts/build-knowledge-graph.js ]; then
  node scripts/build-knowledge-graph.js --quiet || echo "[map-codebase] graph build skipped — non-fatal"
else
  echo "[map-codebase] scripts/build-knowledge-graph.js not present — skipping graph build (planner will fall back to grep+read)"
fi
```

If the external `graphify` CLI is installed AND the project's config has `graphify.enabled: true`, ALSO build the richer graph and mirror it to both canonical + legacy paths so `/zerovity:graphify` consumers and the planner both see it:

```bash
if command -v graphify >/dev/null 2>&1 && [ -f zerovity.config.json ] && grep -q '"enabled":\s*true' zerovity.config.json 2>/dev/null; then
  node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" graphify build || true
  # Mirror to canonical enterprise path so graph-query.cjs sees it too
  if [ -f .planning/graphs/graph.json ]; then
    mkdir -p .zerovity/knowledge
    cp .planning/graphs/graph.json .zerovity/knowledge/graph.json
  fi
fi
```

Report to the user:
```
Knowledge graph built:
  .zerovity/knowledge/graph.json  — <nodes> nodes / <edges> edges
  .zerovity/knowledge/GRAPH_REPORT.md — human summary (hub modules, layers, orphans)
```

Continue to commit_codebase_map.
</step>

<step name="commit_codebase_map">
Commit the codebase map — including both `FLOWS_RAW.md`, `FLOWS.md`, and the graph artifacts:

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query commit "docs: map existing codebase + build knowledge graph" \
  .planning/codebase/*.md .zerovity/knowledge/graph.json .zerovity/knowledge/GRAPH_REPORT.md 2>/dev/null || \
  node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query commit "docs: map existing codebase" .planning/codebase/*.md
```

Continue to offer_next.
</step>

<step name="offer_next">
Present completion summary and next steps.

**Get line counts:**
```bash
wc -l .planning/codebase/*.md
```

**Output format:**

```
Codebase mapping complete.

Created .planning/codebase/:
- STACK.md ([N] lines) - Technologies and dependencies
- ARCHITECTURE.md ([N] lines) - System design and patterns
- STRUCTURE.md ([N] lines) - Directory layout and organization
- CONVENTIONS.md ([N] lines) - Code style and patterns
- TESTING.md ([N] lines) - Test structure and practices
- INTEGRATIONS.md ([N] lines) - External services and APIs
- CONCERNS.md ([N] lines) - Technical debt and issues
- FLOWS_RAW.md ([N] lines) - Raw business/process/rule findings (draft)
- FLOWS.md ([N] lines) - Synthesized business flows, rules, interfaces, E2E scenarios

---

## ▶ Next Up — [${PROJECT_CODE}] ${PROJECT_TITLE}

**Initialize project** — use codebase context for planning

`/clear` then:

`/zerovity:new-project`

---

**Also available:**
- Re-run mapping: `/zerovity:map-codebase`
- Review specific file: `cat .planning/codebase/STACK.md`
- Edit any document before proceeding

---
```

End workflow.
</step>

</process>

<success_criteria>
- `.planning/codebase/` directory created
- `file-inventory.json` produced by tiktoken pre-pass (or empty stub if Python unavailable)
- If Task tool available: 5 parallel zerovity-codebase-mapper agents spawned with `run_in_background=true`; 1 synthesis agent run sequentially after
- If Task tool NOT available: 5 sequential mapping passes + inline synthesis performed (never using `browser_subagent`)
- All **8** codebase documents exist: `STACK.md`, `INTEGRATIONS.md`, `ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`, `FLOWS_RAW.md`, `FLOWS.md`
- Both `FLOWS_RAW.md` and `FLOWS.md` are kept (never deleted) and are committed together
- No empty documents (each >20 lines; `FLOWS.md` >200 lines; `FLOWS_RAW.md` >100 lines)
- Clear completion summary with line counts
- User offered clear next steps in Zerovity style
</success_criteria>
