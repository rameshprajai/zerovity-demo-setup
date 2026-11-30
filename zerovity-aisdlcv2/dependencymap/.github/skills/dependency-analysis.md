# Dependency Analysis Skill

## Overview

This skill provides comprehensive dependency analysis and classification for Java projects undergoing major version upgrades. It analyzes Maven POM files at all levels, identifies compatibility issues with target Java versions, and classifies each dependency using a standard taxonomy.

## Purpose

Enable engineers to:
- Audit all dependencies (direct and transitive)
- Identify upgrade paths aligned with target Java/Spring Boot versions
- Classify dependencies by modernization strategy
- Flag EOL, unmaintained, or incompatible libraries
- Plan systematic dependency migration

## Methodology

### 1. POM Analysis

**Collect all dependencies:**
- Direct dependencies in root `pom.xml`
- Module-specific dependencies in `*/pom.xml`
- Transitive dependency tree (`mvn dependency:tree`)
- Managed versions in `<dependencyManagement>`
- Plugin dependencies
- Parent POM inheritance chain

**Extract key metadata:**
- GroupId, ArtifactId, Version
- Scope (compile, test, provided, runtime)
- Exclusions and overrides
- Parent POM coordinates and versions

### 2. Dependency Classification

Classify each dependency into exactly one category:

#### **UPGRADE** — Newer compatible version exists
- Automated migration candidate
- Direct version bump in POM
- No API changes or minimal breaking changes
- Examples:
  - `log4j 1.x` → `log4j 2.x`
  - `commons-lang 2` → `commons-lang 3`
  - `junit 4` → `junit 5` (with junit-vintage bridge)

**Action:** Update version in POM, run tests, fix minor API calls.

#### **REPLACE** — No compatible version; named modern equivalent exists
- Dependency is abandoned or doesn't support target Java version
- Industry-standard replacement with equivalent functionality
- May require API/configuration changes
- Examples:
  - `OpenSAML 2.x` → `Spring Security SAML2`
  - `iText 5` → `iText 7`
  - `Hibernate 3` → `Hibernate 5+`
  - `Spring Security 3.x` → `Spring Security 6.x`
  - `Struts` → `Spring MVC` or `JAX-RS`

**Action:** Replace dependency, refactor calling code, update tests.

#### **WRAP** — Third-party lib with no direct replacement
- External library with no modern equivalent
- Still functional but may have maintenance risks
- Isolate with adapter layer to minimize coupling
- Examples:
  - Legacy reporting engine with no replacement
  - Proprietary data format library
  - Specialized algorithm library

**Action:** Create adapter interface, implement wrapper, isolate usage points.

#### **RETIRE** — Internal dead code to be removed
- Application-specific code not used by production features
- Redundant utility functions superseded by standard libraries
- Examples:
  - Hand-rolled session management (use Spring Session)
  - Custom SQL injection filters (use parameterized queries)
  - Custom validation framework (use Jakarta Validation)
  - Unused utility classes

**Action:** Remove completely; ensure no active references.

### 3. Java Version Compatibility Check

**Identify incompatibilities with target Java version:**
- Libraries with EOL before target Java version was released
- Known breaking changes between Java versions (e.g., module system, GC changes)
- Bytecode level incompatibilities
- Removal of deprecated APIs that library depends on

**Check sources:**
- Maven Central metadata (`<properties>`, `<source>` tag)
- Library release notes
- Java compatibility documentation
- CVE/security databases

### 4. EOL and Maintenance Status

**Flag concerning libraries:**
- No release in 3+ years → likely EOL
- Maintainer/organization disbanded
- Archived GitHub repository
- Known security vulnerabilities without patches
- Incompatible with modern standards (e.g., log4j 1.x)

**Rating:**
- 🟢 **Active** — Regular updates, community support
- 🟡 **Stable** — Minimal updates, no major issues reported
- 🔴 **EOL/Risky** — No updates, known issues, or security concerns

## Analysis Report Format

### Header
- Target Java version (e.g., Java 25)
- Target Spring Boot version (if applicable)
- Analysis date and scope
- Total dependencies: N

### Summary Table

| Category | Count | Risk Level |
|----------|-------|-----------|
| Upgrade | X | Low |
| Replace | Y | Medium |
| Wrap | Z | Medium |
| Retire | W | High (blocker until done) |
| **Compatibility Issues** | N | **High** |

### Dependency Listings by Category

For each dependency, list:
- **Artifact:** `groupId:artifactId:currentVersion`
- **Target Version:** (for Upgrade) or **Replacement:** (for Replace)
- **Scope:** compile/test/provided/runtime
- **Status:** 🟢/🟡/🔴
- **Notes:** Key changes, breaking changes, migration effort (1-5 days)
- **Priority:** Critical/High/Medium/Low

#### Example Entry (Upgrade)
```
### log4j → log4j 2.x
- **Artifact:** org.apache.logging.log4j:log4j-core:1.2.17
- **Target:** 2.23.1
- **Scope:** compile
- **Status:** 🟢 Active
- **Changes:** API-compatible bridge available; use log4j-1.2-api; minor config file updates
- **Effort:** 2 days (testing)
- **Priority:** High (security backports only in 1.x)
```

#### Example Entry (Replace)
```
### OpenSAML 2.x → Spring Security SAML2
- **Artifact:** org.opensaml:opensaml-core:2.6.6
- **Status:** 🔴 EOL (no updates since 2014)
- **Replacement:** org.springframework.security:spring-security-saml2-service-provider:6.0.0
- **Scope:** compile
- **Migration Effort:** 5–7 days (API significantly different; SAML metadata configuration changes)
- **Priority:** Critical (security risks in old OpenSAML)
```

#### Example Entry (Wrap)
```
### Legacy Reporting Engine
- **Artifact:** com.company.reporting:engine:3.2.1
- **Status:** 🟡 Stable (no updates in 2 years; no replacement)
- **Strategy:** Create adapter interface in `reporting-adapter` module
- **Scope:** compile
- **Effort:** 3 days (adapter + tests)
- **Priority:** Medium (encapsulate to reduce future risk)
```

#### Example Entry (Retire)
```
### SmartSession (hand-rolled session management)
- **Location:** `org.openmrs.util.SmartSession`
- **Status:** 🔴 Dead code (references only in unit tests)
- **Replacement:** Spring Session (already in dependency tree)
- **Scope:** internal
- **Action:** Delete class; update tests to use Spring Session
- **Effort:** 1 day
- **Priority:** High (eliminates technical debt)
```

## Execution Checklist

- [ ] Extract dependency tree from root POM and all modules
- [ ] Cross-reference each dependency against Maven Central and CVE databases
- [ ] Classify each dependency (Upgrade/Replace/Wrap/Retire)
- [ ] Identify Java 25 incompatibilities
- [ ] Check EOL and maintenance status
- [ ] Estimate migration effort for each Replace/Wrap/Retire
- [ ] Prioritize by risk and effort
- [ ] Document findings in structured report
- [ ] Flag critical path blockers
- [ ] Recommend execution order (retire internal code first, then upgrades, then replaces/wraps)

## Key Tools

- `mvn dependency:tree` — Full dependency tree
- `mvn dependency:analyze` — Unused/undeclared
- Maven Central API — Version history and metadata
- `mvn versions:display-dependency-updates` — Available upgrades
- Security databases: NVD, Snyk, GH Advisory

## Success Criteria

✅ All dependencies classified and documented  
✅ Java 25 incompatibilities identified  
✅ Effort estimates provided for each change  
✅ Clear migration path recommended  
✅ Zero unaccounted dependencies  
✅ Risk assessment complete  
