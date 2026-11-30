---
title: Zerovity Dependency Analysis
description: Comprehensive analysis of Maven dependencies for Java upgrade planning
mode: agent
tools: all
---

# Dependency Analysis

Analyze all Maven dependencies in this project for a major version upgrade.

## What this does

This command will:

1. **Extract** all dependencies (direct and transitive) from POM files
2. **Classify** each dependency as: **Upgrade** | **Replace** | **Wrap** | **Retire**
3. **Assess** Java 25 compatibility and identify EOL/unmaintained libraries
4. **Estimate** effort for each dependency modernization
5. **Produce** a phased migration roadmap with priorities

## Before you start

Have ready:
- **Target Java version** (e.g., Java 25)
- **Target Spring Boot version** (if applicable)
- **Scope** (all modules or specific ones?)
- **Risk tolerance** (conservative/balanced/aggressive)

## Output

You'll receive:
- ✅ Dependency classification spreadsheet
- ✅ Java 25 compatibility matrix
- ✅ EOL/security risk report
- ✅ Migration roadmap (phased execution)
- ✅ Critical path analysis
- ✅ Effort estimates per dependency

---

## Running the analysis

Use the agent by providing:

```
Analyze dependencies for Java 25 upgrade, target Spring Boot 4.0
```

Or for specific modules:

```
Analyze dependencies in [api, web, webapp] modules for Java 25 upgrade
```

The agent will interview you for scope and constraints, then produce a complete report.

**See also:** [`.github/skills/dependency-analysis.md`](../.github/skills/dependency-analysis.md) for methodology reference.
