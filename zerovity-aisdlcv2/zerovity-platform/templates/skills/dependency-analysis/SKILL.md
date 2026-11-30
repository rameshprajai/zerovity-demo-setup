---
name: dependency-analysis
description: Comprehensive dependency analysis and classification for Java/Maven (and equivalent) projects undergoing major version upgrades. Classifies each dependency Upgrade/Replace/Wrap/Retire, flags EOL/CVE/Java-version compatibility issues, and produces a phased migration roadmap.
origin: Zerovity
---

# Dependency Analysis

Use this skill whenever the project needs a **structured audit of its dependency tree** — typically before a major runtime bump (Java 21 → 25, Node 18 → 22, .NET 6 → 9, Spring Boot 3 → 4) or a security-driven modernization pass.

## When to Activate

- User asks: "audit our dependencies", "plan our Java 25 upgrade", "which libs are EOL", "map our POM", "which deps need to go"
- Before running `/zerovity:plan-phase` for a runtime/framework upgrade phase
- When CVE/security scanning surfaces a cluster of dependency issues
- When a PR bumps a foundational library (Spring Boot, Hibernate, log4j) and downstream impact must be scoped

## Methodology

### 1. Dependency Collection

**Maven projects:**
```bash
mvn dependency:tree -DoutputFile=.planning/deps/dependency-tree.txt
mvn versions:display-dependency-updates > .planning/deps/available-updates.txt
mvn dependency:analyze > .planning/deps/unused-undeclared.txt
mvn help:effective-pom > .planning/deps/effective-pom.xml
```

**Gradle projects:**
```bash
./gradlew dependencies > .planning/deps/dependency-tree.txt
./gradlew dependencyUpdates > .planning/deps/available-updates.txt
```

**Node projects:**
```bash
npm ls --all --json > .planning/deps/dependency-tree.json
npm outdated --json > .planning/deps/outdated.json
npm audit --json > .planning/deps/audit.json
```

**Extract for every dependency:**
- GroupId / package name
- ArtifactId / module
- Version (declared and effective)
- Scope (compile/test/provided/runtime/plugin)
- Direct vs. transitive
- Parent-POM / lockfile origin

### 2. Classification (Upgrade / Replace / Wrap / Retire)

Each dependency must land in **exactly one** bucket.

**UPGRADE** — a newer compatible version exists.
- Automated candidate; version bump in POM/lockfile
- Zero or minimal API breakage
- Examples: `commons-lang 2 → 3`, `junit 4 → 5 (with junit-vintage)`, `log4j 1.x → 2.x + log4j-1.2-api bridge`

**REPLACE** — no compatible version, but a named modern equivalent exists.
- Requires refactor + tests
- Examples: `OpenSAML 2.x → Spring Security SAML2`, `iText 5 → iText 7`, `Hibernate 3 → 6`, `Spring Security 3.x → 6.x`, `Struts → Spring MVC`

**WRAP** — third-party dep with no drop-in replacement, but still needed.
- Isolate behind an adapter interface to shrink blast radius
- Examples: proprietary reporting engine, specialised algorithm lib, vendor SDK

**RETIRE** — internal/vendored code that can be deleted.
- Superseded by standard library or by other listed replacements
- Examples: hand-rolled session mgmt, custom validation framework, dead utility classes

**Decision tree:**
```
Newer version supports target runtime?
├─ YES → API-compat? → UPGRADE (else REPLACE)
└─ NO  → Modern named equivalent?
         ├─ YES → REPLACE
         └─ NO  → Still needed & maintained?
                  ├─ YES → WRAP
                  └─ NO  → RETIRE
```

### 3. Runtime-Compatibility Check

For the **target** runtime (Java 25, Node 22, .NET 9, etc.):
- Minimum runtime version declared in the dependency's metadata
- Known breaking changes (module system, GC, deprecated APIs, TLS)
- Bytecode / language-target level
- Vendor release notes

### 4. Maintenance & Security Rating

- 🟢 **Active** — recent releases, healthy community
- 🟡 **Stable** — minimal updates, no known issues
- 🔴 **EOL / Risky** — 3+ years since last release, archived repo, or open CVEs

Cross-reference:
- Maven Central / npm / NuGet metadata
- CVE / NVD, GitHub Advisory, Snyk
- Vendor EOL calendars

### 5. Effort Estimation

| Category | Typical effort (person-days) |
|----------|--------------|
| UPGRADE  | 1–2 (test + version bump) |
| REPLACE  | 3–7 (refactor + tests) |
| WRAP     | 2–4 (adapter + isolation) |
| RETIRE   | 1–3 (deletion + verification) |

## Report Format

Write the report to `.planning/deps/DEPENDENCY_ANALYSIS.md`:

### Header
- Target runtime (e.g. Java 25)
- Target framework (e.g. Spring Boot 4.0)
- Analysis date, scope, total dependencies

### Summary Table

| Category | Count | Runtime issues | EOL risk | Effort (days) |
|----------|-------|-----------------|----------|----------------|
| Upgrade  |       |                 |          |                |
| Replace  |       |                 |          |                |
| Wrap     |       |                 |          |                |
| Retire   |       |                 |          |                |

### Per-category listings

Every entry must include: artifact coordinate, current & target version, scope, status emoji, key changes, effort, priority, affected modules/files.

### Compatibility Matrix

Table: artifact | issue | severity (Breaking/Warning/Info) | workaround.

### EOL / risky dependencies

Table: artifact | last release | years dormant | CVEs | recommendation.

### Migration Roadmap (phased)

1. **RETIRE** — clear the deck (internal dead code first)
2. **UPGRADE** — quick, low-risk wins
3. **REPLACE** — refactoring work with API changes
4. **WRAP** — adapter isolation for stuck deps

Call out **critical-path blockers** that gate later phases.

## Common Replacement Mappings

| Legacy | Modern replacement | Effort (days) |
|--------|--------------------|----------------|
| OpenSAML 2.x | Spring Security SAML2 | 5–7 |
| iText 5 | iText 7 | 3–5 |
| Hibernate 3.x | Hibernate 5+ / 6+ | 7–10 |
| Spring Security 3.x | Spring Security 6+ | 5–8 |
| Struts 1/2 | Spring MVC / Spring Boot | 10+ |
| log4j 1.x | log4j 2.x / SLF4J | 2–3 |
| commons-collections 3 | commons-collections 4 | 2 |
| JSF 1.x | JSF 2+ / Spring MVC | 5+ |
| Hibernate Validator 4 | Jakarta Validation 3 | 2–3 |
| javax.* Java EE 7 | jakarta.* Jakarta EE 10 | 3–7 |

## Success Criteria

- Every dependency has a category + rationale
- Runtime-compatibility issues documented per artifact
- EOL / CVE-affected libs flagged with data source
- Effort estimates within ±20% of empirical baseline
- Migration roadmap sequenced by risk and dependency order
- Report machine-parseable (tables + consistent entry shape)
- Clear Critical / High / Medium / Low priority markers
- Concrete "next action" per dependency

## Tools Reference

```bash
# Maven
mvn dependency:tree
mvn versions:display-dependency-updates
mvn dependency:analyze
mvn help:effective-pom

# Gradle
./gradlew dependencies
./gradlew dependencyUpdates

# Node
npm ls --all
npm outdated
npm audit

# CVE / advisories
# https://nvd.nist.gov, https://github.com/advisories, https://snyk.io
```

## Related

- Agent: `zerovity-dependency-analyzer` (spawn via `/zerovity:dependency-analysis`)
- Workflow: `dependency-analysis.md`
- Follow-up: `/zerovity:plan-phase` — feed the roadmap into a phase plan
