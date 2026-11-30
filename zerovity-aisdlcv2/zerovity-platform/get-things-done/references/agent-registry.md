# Agent Registry

Canonical list of every valid Zerovity `subagent_type`. Workflows and orchestrators MUST reference this file (via `@references/agent-registry.md`) instead of inlining their own list — otherwise the sets drift and a workflow spawns an agent that doesn't exist.

Rule: never use `general-purpose` as a fallback. If the specific agent is unavailable on the current runtime, use the workflow's `sequential_mapping` (or equivalent) inline fallback.

## Planning & Discovery

- `zerovity-planner` — Produces phased implementation plans
- `zerovity-plan-checker` — Reviews plans for gaps, contradictions, missing steps
- `zerovity-phase-researcher` — Deep-dives into a specific phase before planning
- `zerovity-project-researcher` — Discovery pass for a new project
- `zerovity-domain-researcher` — Domain-model / business-rule research
- `zerovity-advisor-researcher` — Cross-referenced advisory research
- `zerovity-ai-researcher` — AI/ML-specific research
- `zerovity-ui-researcher` — UI/UX-specific research
- `zerovity-framework-selector` — Framework/library selection
- `zerovity-assumptions-analyzer` — Surfaces hidden assumptions in a plan or spec
- `zerovity-roadmapper` — Multi-milestone roadmap synthesis

## Execution & Editing

- `zerovity-executor` — Executes a planned task (write code, edit files)
- `zerovity-code-fixer` — Applies targeted code fixes
- `zerovity-doc-writer` — Writes documentation
- `zerovity-doc-classifier` — Classifies existing docs
- `zerovity-doc-synthesizer` — Merges/synthesizes multiple docs

## Review & Verification

- `zerovity-code-reviewer` — Code review pass
- `zerovity-verifier` — Verifies deliverables against spec/plan
- `zerovity-doc-verifier` — Verifies documentation completeness
- `zerovity-security-auditor` — Security audit pass
- `zerovity-ui-auditor` — UI audit pass
- `zerovity-ui-checker` — UI regression check
- `zerovity-eval-auditor` — Evaluation audit for AI systems
- `zerovity-eval-planner` — Evaluation plan authoring
- `zerovity-integration-checker` — Integration boundary check
- `zerovity-nyquist-auditor` — Sampling / observability audit

## Analysis & Mapping

- `zerovity-codebase-mapper` — Maps codebase structure, dependencies, business flows
- `zerovity-dependency-analyzer` — Audits dependencies (Maven/Gradle/npm/dotnet/pip)
- `zerovity-pattern-mapper` — Maps recurring patterns in a codebase
- `zerovity-intel-updater` — Updates knowledge/intel files

## Debugging

- `zerovity-debugger` — Runs a debugging session
- `zerovity-debug-session-manager` — Manages an ongoing debug session

## Research Synthesis & User

- `zerovity-research-synthesizer` — Merges research streams
- `zerovity-user-profiler` — User-profile analysis

## Template / Non-vendored Agents (installed to `.claude/agents/` etc.)

- `planner`, `architect`, `tdd-guide`, `code-reviewer`, `security-reviewer`
- `build-error-resolver`, `doc-updater`, `e2e-runner`, `refactor-cleaner`, `database-reviewer`
- `spec-writer`, `knowledge-curator`, `workflow-orchestrator`, `adr-writer`
- `csharp-reviewer`, `go-reviewer`, `go-build-resolver`, `python-reviewer`
- `dependency-analyzer`

## Enterprise Agents

- `client-onboarder`, `compliance-checker`, `governance-auditor`, `invariant-catalog`, `migration-analyst`

---

**When to update this file:** whenever an agent is added to or removed from `get-things-done/agents/` or `templates/agents/`. The lint script `scripts/lint-references.js` verifies every workflow's `subagent_type="…"` resolves against this list.
