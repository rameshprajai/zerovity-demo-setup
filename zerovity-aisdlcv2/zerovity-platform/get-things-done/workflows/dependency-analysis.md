<purpose>
Audit every dependency in the project (direct + transitive), classify each artifact as Upgrade / Replace / Wrap / Retire, check target-runtime compatibility, flag EOL/CVE issues, and produce a phased migration roadmap.

Output: `.planning/deps/DEPENDENCY_ANALYSIS.md` plus raw tree/update/audit artefacts under `.planning/deps/`.
</purpose>

<available_agent_types>
Valid subagent types (see agent-registry.md for full descriptions):
- zerovity-dependency-analyzer — Audits and classifies project dependencies
</available_agent_types>

<philosophy>
**Why a dedicated analyzer agent:**
- The classification decision tree + CVE/EOL lookups are context-heavy — running them in a fresh subagent keeps the orchestrator lean.
- The agent writes the report directly; the orchestrator only receives confirmation (file path + line count).
- On hookless / no-Task platforms (Copilot, Antigravity, Gemini, Codex) the workflow runs sequentially inline using the same methodology.

**Every artifact must be classified.** Sampling is not acceptable — the roadmap is only useful if it accounts for every dependency the build resolves.
</philosophy>

<process>

<step name="init_context" priority="first">
Load context:

```bash
INIT=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query init.dependency-analysis 2>/dev/null || echo '{}')
AGENT_SKILLS_ANALYZER=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query agent-skills zerovity-dependency-analyzer 2>/dev/null)
```

Extract: `analyzer_model`, `commit_docs`, `date`, `subagent_timeout`.

Read `.planning/codebase/STACK.md` if present to know the package manager already detected. If absent, detect from the project root (see `detect_package_manager` below).
</step>

<step name="gather_inputs">
Collect five required inputs. If `$ARGUMENTS` covers some (e.g. "java-25 spring-boot-4"), skip those questions.

1. **Target runtime version** — e.g. Java 25, Node 22, .NET 9
2. **Target framework version** (optional) — e.g. Spring Boot 4.0
3. **Scope** — all modules, or a specific list; include tests? include plugins?
4. **Risk tolerance** — Conservative | Balanced | Aggressive
5. **Effort constraints** — max person-days, hard deadline (if any)

Ask ALL missing inputs in a single consolidated question. Then document the answers at the top of `.planning/deps/DEPENDENCY_ANALYSIS.md`.
</step>

<step name="detect_package_manager">
Determine the primary package manager:

```bash
if [ -f pom.xml ]; then PM=maven
elif [ -f build.gradle ] || [ -f build.gradle.kts ]; then PM=gradle
elif [ -f package.json ]; then PM=npm
elif ls *.csproj *.fsproj 2>/dev/null | head -1 >/dev/null; then PM=dotnet
elif [ -f Cargo.toml ]; then PM=cargo
elif [ -f go.mod ]; then PM=gomod
elif [ -f requirements.txt ] || [ -f pyproject.toml ]; then PM=python
else PM=unknown
fi
echo "Detected package manager: $PM"
```

If `PM=unknown`, ask the user to confirm before continuing.
</step>

<step name="create_structure">
Create the output directory:

```bash
mkdir -p .planning/deps
```
</step>

<step name="collect_tree">
Extract the raw dependency data for the detected package manager. Failures are non-fatal (e.g. `dependency:analyze` fails on some POM shapes) — capture stderr and continue.

**Maven:**
```bash
mvn dependency:tree -DoutputFile=.planning/deps/dependency-tree.txt -q
mvn versions:display-dependency-updates -q > .planning/deps/available-updates.txt 2>&1 || true
mvn dependency:analyze -q > .planning/deps/unused-undeclared.txt 2>&1 || true
mvn help:effective-pom -q > .planning/deps/effective-pom.xml 2>&1 || true
```

**Gradle:**
```bash
./gradlew dependencies > .planning/deps/dependency-tree.txt 2>&1
./gradlew dependencyUpdates > .planning/deps/available-updates.txt 2>&1 || true
```

**Node:**
```bash
npm ls --all --json > .planning/deps/dependency-tree.json 2>/dev/null || true
npm outdated --json > .planning/deps/outdated.json 2>/dev/null || true
npm audit --json > .planning/deps/audit.json 2>/dev/null || true
```

**dotnet:**
```bash
dotnet list package --include-transitive > .planning/deps/dependency-tree.txt 2>&1
dotnet list package --outdated > .planning/deps/available-updates.txt 2>&1 || true
dotnet list package --vulnerable > .planning/deps/vulnerable.txt 2>&1 || true
```

**Python:**
```bash
pip list --format=json > .planning/deps/dependency-tree.json 2>/dev/null || true
pip list --outdated --format=json > .planning/deps/outdated.json 2>/dev/null || true
```
</step>

<step name="detect_runtime_capabilities">
Check whether the current runtime supports the `Task` tool for subagent delegation.

If **YES** → continue to `spawn_analyzer`.
If **NO** → skip to `sequential_analysis` and run the workflow inline (never use `browser_subagent` or `Explore`).
</step>

<step name="spawn_analyzer" condition="Task tool is available">
Spawn a single `zerovity-dependency-analyzer` agent. This one is NOT parallel — dependency analysis is sequential by nature (classification depends on the full tree).

```
Task(
  subagent_type="zerovity-dependency-analyzer",
  model="{analyzer_model}",
  run_in_background=false,
  description="Audit and classify project dependencies",
  prompt="Today's date: {date}

Target runtime: {target_runtime}
Target framework: {target_framework}
Scope: {scope}
Risk tolerance: {risk_tolerance}
Effort budget: {effort_budget}
Package manager: {PM}

Raw inputs already collected in .planning/deps/:
- dependency-tree.{txt,json}
- available-updates.txt (or outdated.json)
- unused-undeclared.txt / vulnerable.txt / audit.json (per PM)
- effective-pom.xml (Maven only)

Follow the dependency-analysis skill methodology. Classify EVERY artifact into Upgrade / Replace / Wrap / Retire. Check runtime compatibility against the target. Flag EOL and CVE-affected libs. Produce the phased migration roadmap.

Write the final report to `.planning/deps/DEPENDENCY_ANALYSIS.md` with all 7 required sections (see skill).

IMPORTANT: Use {date} for all [YYYY-MM-DD] date placeholders.

Return confirmation only.
${AGENT_SKILLS_ANALYZER}"
)
```

Wait for the agent via TaskOutput (timeout default 600000ms — larger than mapping timeouts because CVE lookups can be slow).
</step>

<step name="sequential_analysis" condition="Task tool is NOT available">
Perform the analysis inline. Use the same methodology described in the `dependency-analysis` skill.

1. Parse the raw tree files under `.planning/deps/`
2. For every artifact, run the classification decision tree
3. Cross-check each with Maven Central / npm / NuGet metadata (if network is available) — otherwise fall back to version-age heuristics and document the fallback in the report header
4. Build the compat matrix against the target runtime
5. Compile the EOL / CVE list
6. Emit the phased roadmap

Write `.planning/deps/DEPENDENCY_ANALYSIS.md` with all 7 required sections.
</step>

<step name="verify_output">
Verify:

```bash
ls -la .planning/deps/
wc -l .planning/deps/DEPENDENCY_ANALYSIS.md
```

Checklist:
- `.planning/deps/DEPENDENCY_ANALYSIS.md` exists
- File has **>100 lines** (a real audit is never tiny)
- All 7 sections present: `## 1. Header`, `## 2. Executive Summary`, `## 3. Compatibility Matrix`, `## 4. By-Category Listings`, `## 5. Runtime Incompatibilities`, `## 6. EOL / Risky Dependencies`, `## 7. Migration Roadmap` (or the equivalent numbered/named headings)
- Every artifact in the raw tree appears at least once in the by-category listings

If any check fails, re-spawn the analyzer with a targeted fix prompt.
</step>

<step name="scan_for_secrets">
**CRITICAL SECURITY CHECK:** Scan output before committing.

```bash
grep -E '(sk-[a-zA-Z0-9]{20,}|sk_live_[a-zA-Z0-9]+|sk_test_[a-zA-Z0-9]+|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|glpat-[a-zA-Z0-9_-]+|AKIA[A-Z0-9]{16}|xox[baprs]-[a-zA-Z0-9-]+|-----BEGIN.*PRIVATE KEY|eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.)' \
  .planning/deps/*.md .planning/deps/*.txt .planning/deps/*.xml .planning/deps/*.json 2>/dev/null \
  && SECRETS_FOUND=true || SECRETS_FOUND=false
```

If `SECRETS_FOUND=true`, pause and warn the user. Wait for "safe to proceed" before committing.
</step>

<step name="commit_dependency_analysis">
Commit the report and raw artefacts (raw artefacts help future re-runs diff against baseline):

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query commit "docs: dependency analysis for ${target_runtime} upgrade" \
  .planning/deps/DEPENDENCY_ANALYSIS.md \
  .planning/deps/dependency-tree.* \
  .planning/deps/available-updates.txt 2>/dev/null \
  .planning/deps/audit.json 2>/dev/null || true
```
</step>

<step name="offer_next">
Present the completion summary and offer follow-ups.

```
Dependency analysis complete.

Created .planning/deps/:
- DEPENDENCY_ANALYSIS.md ([N] lines) — classification + roadmap
- dependency-tree.{txt,json} — raw tree
- available-updates.txt / outdated.json — upgrade candidates
- [package-manager-specific extras]

Summary:
- Upgrade: [N] artefacts, [effort] days
- Replace: [N] artefacts, [effort] days
- Wrap:    [N] artefacts, [effort] days
- Retire:  [N] artefacts, [effort] days
- Critical-path blockers: [count]

---

## ▶ Next Up

**Plan the upgrade phase** — seed the plan with this roadmap

`/clear` then:

`/zerovity:plan-phase runtime-upgrade`

---

Also available:
- Re-run analysis: `/zerovity:dependency-analysis`
- Review report:   `cat .planning/deps/DEPENDENCY_ANALYSIS.md`
- Edit priorities before planning
---
```
</step>

</process>

<success_criteria>
- `.planning/deps/` exists with raw tree + audit + updates artefacts (per PM)
- `DEPENDENCY_ANALYSIS.md` exists with all 7 sections
- Every artefact in the raw tree is classified
- Runtime-compat and EOL sections are populated (never empty)
- Migration roadmap is phased (Retire → Upgrade → Replace → Wrap) with critical-path callouts
- Secret-leak scan passed
- User offered clear next steps in Zerovity style
</success_criteria>
