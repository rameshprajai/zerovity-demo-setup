---
name: zerovity:dependency-analysis
description: "Audit every dependency for a runtime/framework upgrade: classify Upgrade/Replace/Wrap/Retire, flag EOL/CVE issues, write a phased roadmap to .planning/deps/DEPENDENCY_ANALYSIS.md"
argument-hint: "[optional: 'java-25', 'spring-boot-4', 'node-22', or free text describing target runtime]"
allowed-tools:
  - Read
  - Bash
  - Glob
  - Grep
  - Write
  - Task
  - AskUserQuestion
---

<objective>
Perform a comprehensive dependency audit for a major runtime/framework upgrade using the `dependency-analyzer` agent. Every direct and transitive dependency is classified (Upgrade / Replace / Wrap / Retire), checked against the target runtime for compatibility, scored for maintenance/EOL risk, and rolled up into a phased migration roadmap.

Output: `.planning/deps/DEPENDENCY_ANALYSIS.md` plus raw tree/audit files under `.planning/deps/`.
</objective>

<execution_context>
@~/.claude/get-things-done/workflows/dependency-analysis.md
</execution_context>

<context>
Target runtime: $ARGUMENTS (e.g. "java-25", "spring-boot-4.0", "node-22", ".net-9")

If not provided in `$ARGUMENTS`, the workflow will ask for: target runtime version, target framework version, scope (modules), risk tolerance, effort budget.

**Load project state if exists:**
Check for `.planning/STATE.md` and `.planning/codebase/STACK.md` — the analyzer uses stack info to identify the correct package manager (Maven/Gradle/npm/dotnet).

**This command can run:**
- Before a runtime bump phase (Java 21 → 25, Node 18 → 22, .NET 6 → 9)
- Before a framework major bump (Spring Boot 3 → 4, React 18 → 19)
- After a CVE / security scan surfaces a cluster of dep issues
- As standalone due diligence when onboarding an unfamiliar codebase
</context>

<when_to_use>
**Use `/zerovity:dependency-analysis` for:**
- Planning a runtime upgrade (Java, Node, .NET major version)
- Planning a framework upgrade (Spring Boot, Hibernate, React major)
- Post-CVE triage across many dependencies
- Brownfield audit before `/zerovity:plan-phase` for a modernization phase

**Skip for:**
- Single-dep bumps (just update the version)
- Greenfield projects (no dep tree yet)
- Non-code repos (docs, infra-as-code without a package manager)
</when_to_use>

<process>
1. Parse target runtime + framework from `$ARGUMENTS`. If missing, ask the user (single consolidated question).
2. Detect package manager from the project (Maven `pom.xml`, Gradle `build.gradle*`, npm `package.json`, `.csproj` etc.).
3. Create `.planning/deps/` directory.
4. Extract dependency tree, available updates, unused/undeclared, effective config (per package manager).
5. Spawn the `dependency-analyzer` agent (subagent_type=`zerovity-dependency-analyzer` when Task tool is available; otherwise run the workflow sequentially in-context).
6. Verify `.planning/deps/DEPENDENCY_ANALYSIS.md` exists and has >100 lines with all required sections.
7. Scan the report for accidental secret leakage (env values, private keys, tokens).
8. Commit `.planning/deps/DEPENDENCY_ANALYSIS.md` + the raw tree files.
9. Offer next steps — typically `/zerovity:plan-phase` seeded with the roadmap.
</process>

<success_criteria>
- [ ] Target runtime + framework confirmed
- [ ] `.planning/deps/` created with raw dep-tree / updates / audit artefacts
- [ ] `.planning/deps/DEPENDENCY_ANALYSIS.md` produced with all 7 sections (header, exec summary, compat matrix, by-category listings, incompat table, EOL table, roadmap)
- [ ] Every dependency classified (no unaccounted artefacts)
- [ ] Runtime-compatibility issues flagged with severity
- [ ] Migration roadmap phased and sequenced
- [ ] Secret-leak scan passed
- [ ] User knows next steps
</success_criteria>
