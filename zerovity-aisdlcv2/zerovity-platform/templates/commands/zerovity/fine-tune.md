---
name: zerovity:fine-tune
description: "Apply documents from a directory (ADRs, patterns, error handling, security, API) to the installed skills, agents, rules and platform configs."
argument-hint: "[<docs-dir>] [--skills] [--agents] [--rules] [--platforms] [--preview]"
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Glob
  - Grep
---

<objective>
Take a directory of authored engineering documents (ADRs, design patterns, error-handling specs, security specs, API patterns, testing standards, …) and systematically fold them into every preinstalled Zerovity skill, agent, rule, and platform config so every AI tool reflects the project's actual conventions.

End of run: emit a single log event with the title **"context and harness updated successfully"** so the live agent console shows a clear finish pulse.

Usage:
  /zerovity:fine-tune                  → auto-detect docs dir, apply everything
  /zerovity:fine-tune ./docs           → read from ./docs
  /zerovity:fine-tune .zerovity/docs   → read from .zerovity/docs
  /zerovity:fine-tune --preview        → show what would change without writing
  /zerovity:fine-tune --skills         → skills only
  /zerovity:fine-tune --agents         → agents only
  /zerovity:fine-tune --rules          → rules only
  /zerovity:fine-tune --platforms      → regenerate platform configs only
</objective>

<execution_context>
@.zerovity/hooks/lib/emit-event.cjs
@.zerovity/stack.json
@.planning/config.json
</execution_context>

<process>

## Step 0 — Emit "started" event

Before any work, run:

```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "phase" --phase "INTEGRATE" \
  --source "/zerovity:fine-tune" \
  --title "fine-tune started" --detail "reading engineering docs"
```

## Step 1 — Locate the docs directory

Resolve the target directory in this order:
1. Explicit argument to the command (first non-flag arg)
2. `./docs/` if it exists at project root
3. `./.zerovity/docs/` if it exists
4. `./.zerovity/knowledge/` (legacy fallback — kept for backward compatibility)

If none exist, print a clear message and exit:
```
No docs directory found. Expected one of:
  ./docs/
  ./.zerovity/docs/
  ./.zerovity/knowledge/
Create one and populate it with any of these subfolders:
  adrs/            architecture decision records
  design-patterns/ code + component patterns for this codebase
  error-handling/  logging, exceptions, retries, resilience rules
  security/        auth, authz, secrets, PII, threat model, control catalog
  api-patterns/    REST/GraphQL/RPC conventions, versioning, contract rules
  testing/         test strategy, TDD rules, coverage bars
  domain/          domain glossary and bounded-context notes
```

## Step 2 — Classify every document under the docs directory

Walk the docs directory recursively. For each `.md` (or `.mdx`, `.rst`, `.txt`) file, classify it into one of these buckets — prefer the parent folder name when unambiguous, otherwise infer from the top-level heading and body:

| Bucket           | Folder aliases                                            | Feeds into                                                                                     |
|------------------|-----------------------------------------------------------|------------------------------------------------------------------------------------------------|
| `adrs`           | `adr/`, `adrs/`, `decisions/`, `architecture-decisions/`  | `architect` agent, `planner` agent, `architecture-copilot` skill                               |
| `design-patterns`| `design-patterns/`, `patterns/`, `code-patterns/`         | `coding-standards` skill, `backend-patterns` skill, `frontend-patterns` skill, `code-reviewer` agent |
| `error-handling` | `error-handling/`, `errors/`, `resilience/`, `logging/`   | `coding-standards` skill (error handling section), `code-reviewer` agent, `build-error-resolver` agent |
| `security`       | `security/`, `sec/`, `threat-model/`, `secrets/`          | `security-review` skill, `security-reviewer` agent, `invariant-catalog` agent                  |
| `api-patterns`   | `api/`, `apis/`, `api-patterns/`, `rest/`, `graphql/`     | `api-design` skill, `backend-patterns` skill, `frontend-patterns` skill, `code-reviewer` agent |
| `testing`        | `testing/`, `tests/`, `qa/`                               | `tdd-workflow` skill, `e2e-testing` skill, `tdd-guide` agent, `e2e-runner` agent               |
| `domain`         | `domain/`, `glossary/`, `bounded-contexts/`               | `planner` agent, `architect` agent, `architecture-copilot` skill                               |
| `other`          | anything else                                             | CLAUDE.md project-knowledge appendix                                                           |

Also read (as legacy inputs, if present) `.zerovity/knowledge/*.md` and merge them into the appropriate buckets.

Also read: `.zerovity/stack.json` (installed skills/agents/rules) and the active profile from `.planning/config.json`.

Only touch skills/agents/rules that are actually installed on this project — read `.zerovity/stack.json` first and never invent a skill file that isn't there.

For each classification decision, emit:
```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "log" \
  --source "/zerovity:fine-tune" \
  --title "classified <relative-path>" --detail "bucket=<bucket>"
```

## Step 3 — Update installed skills

For each installed skill referenced above, **append** a `## Project-Specific Rules (from /zerovity:fine-tune, {DATE})` section to the skill file if it doesn't exist, or **replace** the existing section in place. Never delete non-Zerovity content.

Extract from each bucket:
- **`adrs`** → a bulleted list of "Accepted ADRs that constrain design" with the ADR number, title, and one-sentence consequence.
- **`design-patterns`** → naming conventions, module structure, allowed patterns, and an "Anti-patterns to avoid" list.
- **`error-handling`** → error-handling rules (log prefix, exception types, retry policy, timeout defaults) and forbidden patterns.
- **`security`** → mandatory controls, authn/authz rules, secret-handling rules, PII rules; also propose invariants to the invariant catalog.
- **`api-patterns`** → HTTP verb/status conventions, pagination, versioning, error envelope, contract rules.
- **`testing`** → coverage bar, TDD flow, required test types per module class.
- **`domain`** → glossary and bounded-context boundaries.

After each skill file write, emit:
```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "component" \
  --component "skill-<name>" --state "built" \
  --source "/zerovity:fine-tune" \
  --title "skill updated · <name>"
```

## Step 4 — Update installed agents

For every installed agent from the target list, prepend a `## Project Context (auto-generated by /zerovity:fine-tune)` block containing:

- **`planner`** → architecture summary + list of accepted ADRs.
- **`architect`** → full architecture map + ADRs + domain glossary.
- **`code-reviewer`** → project-specific review checklist derived from design-patterns, error-handling, and api-patterns.
- **`security-reviewer`** → security control catalog + PII rules + threat-model summary.
- **`tdd-guide`** / **`e2e-runner`** → testing rules and coverage bar.
- **`build-error-resolver`** → error-handling rules and forbidden fixes.
- **`refactor-cleaner`** → anti-patterns to remove, patterns to prefer.

After each agent file write, emit:
```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "component" \
  --component "agent-<name>" --state "built" \
  --source "/zerovity:fine-tune" \
  --title "agent updated · <name>"
```

## Step 5 — Update platform configurations

For each of these files that exists on disk, insert or refresh a delimited block:

Block delimiters (do NOT alter content outside these markers):
```
<!-- BEGIN zerovity:fine-tune -->
...
<!-- END zerovity:fine-tune -->
```

Files to touch:
- `CLAUDE.md` → append the block with a "Project knowledge (auto-generated)" section summarizing all buckets.
- `.github/copilot-instructions.md` → same content, Copilot-formatted.
- `AGENTS.md` (root) → summary of ADRs and design patterns.
- `.cursor/rules/project-patterns.mdc` → create/replace with YAML frontmatter + rules body.
- `.opencode/instructions/project-patterns.md` → create/replace.
- `.codex/AGENTS.md` and `.agents/skills/*` → same block appended.

Do NOT overwrite any file that does not contain the begin marker unless it does not exist at all. If it exists but is unmarked, append (never replace) the block at the end.

After each platform file write, emit:
```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "component" \
  --component "platform-<name>" --state "verified" \
  --source "/zerovity:fine-tune" \
  --title "platform config synced · <name>"
```

## Step 6 — Propose invariants (from security + api-patterns)

If `security/` or `api-patterns/` contained any MUST/MUST NOT statements, write proposals to `.zerovity/invariants/proposed.json` and print a one-liner instructing the user to run `/zerovity:invariant-catalog --from-proposed` to promote them into the enforced catalog.

## Step 7 — Print the summary and emit the final event

Print a summary table:

```
Fine-tuning applied

  Docs directory:     <resolved path>
  Documents read:     <N>
  Buckets populated:  <list>

  Skills updated:     <count>
  Agents updated:     <count>
  Rules updated:      <count>
  Platform configs:   <count>
  Invariants proposed:<count>

  Next: /zerovity:invariant-catalog --from-proposed   (if any proposals)
        /zerovity:knowledge-sync                       (push to remote platforms)
```

Then emit the closing event that unblocks anyone watching the console:

```bash
node .zerovity/hooks/lib/emit-event.cjs \
  --agent "zerovity-fine-tuner" --type "log" --status "done" \
  --phase "INTEGRATE" \
  --source "/zerovity:fine-tune" \
  --title "context and harness updated successfully" \
  --detail "<N docs · N skills · N agents · N platform configs>"
```

## `--preview` mode

If `--preview` is passed, skip every write. For each file that WOULD be modified, print:
```
  [preview] would update <path>  (+<X> lines)
```
Still emit the classification events and the final "context and harness updated successfully (preview)" event.

</process>
