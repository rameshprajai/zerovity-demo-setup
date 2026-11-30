# Consilio — Proposed Solutions for Reported Issues

> Response to 14 issues raised about generic AI coding-assistant behavior
> and marketplace-skill gaps. For each: a concrete solution, an honest
> assessment of whether Zerovity Agentic Engineering Platform helps
> (and how), and a rough effort estimate.
>
> Effort key: **S** = ≤ 1 person-week · **M** = 1–4 person-weeks · **L** = 1–3 person-months
>
> "Zerovity helps" ratings:
> - **Ships today** — the capability exists in Zerovity and can be turned on.
> - **Small adapter** — Zerovity has the underlying primitive; a small skill/hook/config layer completes it.
> - **New skill / integration** — Zerovity doesn't have this today; would be an additive skill in the platform.
> - **Out of scope** — Zerovity does not solve this; solution is external.

---

## Executive summary — prioritization

| # | Issue                                    | Priority | Zerovity helps        | Effort |
|---|------------------------------------------|----------|-----------------------|--------|
| 1 | Ticket-status-gate before /dev           | **High** | Ships today (adapter) | S      |
| 2 | AI-origin marker on Jira items           | **High** | Small adapter         | S      |
| 3 | Jira completeness gate                   | **High** | Ships today (adapter) | S      |
| 4 | Stale-Jira re-check on resume            | **High** | Small adapter         | S      |
| 5 | Epic vs implementation gap               | Med      | Small adapter         | M      |
| 6 | Epic/sibling over-fetch                  | Med      | Small adapter         | S      |
| 7 | Release readiness (non-PDP)              | Med      | Small adapter         | M      |
| 8 | Technical debt → tracked backlog         | Med      | Small adapter         | M      |
| 9 | Full product vulnerability assessment    | **High** | New integration       | M–L    |
|10 | Architecture review + modernization      | Med      | Ships today           | S      |
|11 | Google Analytics                         | Low      | New skill (external)  | M      |
|12 | Read-only live DB access                 | Med      | New integration       | M      |
|13 | Historical PR comment reuse              | Med      | New skill             | M      |
|14 | Accessibility (WCAG AA)                  | **High** | New skill             | S–M    |

**Recommended sequencing:** land 1, 2, 3, 4 in the first sprint (all
small, all high impact on wasted-token cost). Land 14 and 9 in the
following sprint (both are compliance-adjacent risks). Everything else
can queue against roadmap capacity.

---

## 1. Ticket-status-gate before implementation starts

**Problem.** Skills begin implementation on Jira tickets that are not
ready (Blocked, On Hold, Done). AI tokens are burned generating code,
branches, and artifacts for work that should never have begun.

**Solution.** A single preflight gate that runs before any implementation
skill begins. It checks the ticket's status against an allowed list and
aborts with a clear message when the status is outside that list.

- Config: allowed statuses per team (default: `To Do`, `In Progress`,
  `Ready for Dev`). Deny list: `Blocked`, `On Hold`, `Done`, `Closed`,
  `Cancelled`, `Won't Do`.
- Message on block: shows the current status, the last transition date,
  and the assignee — so the developer can chase the right person.
- Escape hatch: `--force-status` for exceptional cases; every use logged
  to the audit trail.

**Where Zerovity helps — ships today (adapter):**
- The Jira REST client at `.zerovity/integrations/jira/cli.js` already
  exposes `get <KEY>` returning the current status. The gate is ~40
  lines added to `/zerovity:jira-story-loop` Step 0 preflight (already
  reads whoami, easy to extend).
- The `spec-validator` hook pattern in `.zerovity/hooks/` is the same
  shape — reuse it for status validation.

**Effort:** S (≤ 2 days).

---

## 2. AI-origin marker on Jira items

**Problem.** Marketplace-created epics, stories, and defects have no
AI-origin marker, so they look identical to human-authored tickets. AI
work cannot be identified, reviewed, or audited separately.

**Solution.** Every issue created or materially edited by an AI tool
gets:

1. A **label** — `ai-generated` (or `ai-modified` for edits to a human
   ticket). Labels are searchable in Jira/ADO out of the box.
2. A **custom field** — `AI Origin` = tool + model + engagement (e.g.
   `zerovity/claude-sonnet-5/PROJ`). Only if custom fields exist in your
   Jira scheme; the label is the always-on fallback.
3. A **comment stub** at creation time — machine-parseable JSON block
   with tool, model, timestamp, requesting user, and skill invoked.

**Where Zerovity helps — small adapter:**
- Extend `.zerovity/integrations/jira/client.js` `createIssue`,
  `updateIssue`, and `comment` methods to always append the label and
  the JSON comment stub. Governed by a single `AI_ORIGIN_MARKER` config
  flag so it can be turned off in dev.
- Every Zerovity command that touches Jira routes through this client,
  so the marker is automatic and consistent.
- Audit trail already logs the mutation to `.zerovity/audit.jsonl` — the
  Jira-side marker just makes the Jira UI reflect what the audit already
  knows.

**Effort:** S (2–3 days including test cases + docs).

---

## 3. Jira completeness gate

**Problem.** Skills do not require stories to declare mandatory delivery
items (DB change, accessibility, dependency impact) before implementation
starts. Missing items become rework.

**Solution.** A completeness checklist evaluated against every ticket
before `/dev` starts, driven by two data sources:

1. **Team-wide required fields** — a `.zerovity/consilio/story-checklist.yml`
   defining what every story must have: acceptance criteria, DB change
   flag, a11y flag, dependency impact, non-functional requirements
   touched, etc.
2. **Story-type conditionals** — UI stories must have a11y bullet; API
   stories must have contract-change bullet; data stories must have DB
   change bullet.

Gate output: pass, or a numbered checklist of what's missing with a
templated Jira comment the developer can paste back into the ticket to
push it to the PO.

**Where Zerovity helps — ships today (adapter):**
- The `spec-driven-dev` skill and the `REQUIREMENTS_TEMPLATE.md` shipped
  with the loop already define this shape. The gate is a checker that
  compares a Jira issue's fields to that template.
- The `spec-validator` hook can be extended to run the check on every
  ticket-load event.
- Reuses the ADF-to-markdown renderer already in
  `/zerovity:jira-story-loop` Step 2.

**Effort:** S (3–4 days for the gate + a first checklist per story
type).

---

## 4. Stale Jira after prep

**Problem.** `/dev` resumes from a saved prep report and does not
re-check whether the ticket changed after that report was written. Code
gets built against outdated requirements.

**Solution.** When the prep report is written, record the ticket's
`updated` timestamp and its acceptance-criteria hash. Before
implementation begins, refetch the ticket and:

- If `updated` timestamp is newer, diff acceptance criteria; show the
  developer what changed and offer three choices: re-plan, override with
  a comment, or abort.
- If `updated` is unchanged, proceed silently.

**Where Zerovity helps — small adapter:**
- `.zerovity/loop/story/<KEY>.json` already stashes the raw payload
  (per `/zerovity:jira-story-loop` Step 2). Store the `fields.updated`
  timestamp alongside.
- Refetch on resume via the existing `cli.js get <KEY>` call.
- Emit the diff to the loop dashboard as a `intent warning` event so
  it's captured in the audit trail.

**Effort:** S (2 days).

---

## 5. Epic vs implementation gap

**Problem.** No skill compares an epic's intended scope to what actually
shipped in code. Gaps surface late — in QA or production.

**Solution.** A `/zerovity:epic-reconcile` command that:

1. Pulls the epic + its child stories via the Jira/ADO REST client.
2. Extracts the union of acceptance criteria as a checklist.
3. Reads the epic's merged PR set (via `gh` or the ADO API).
4. Uses the codebase knowledge graph and current diff to check which
   acceptance criteria are represented by actual code / tests.
5. Emits a coverage report: satisfied, partial, missing.

**Where Zerovity helps — small adapter:**
- `hierarchy <KEY>` in the Jira CLI already walks epic → children.
- `/understand` and `understand-diff` skills already produce the
  code-side view. The reconcile skill is glue between the two.
- Can run on-demand (developer initiates) or scheduled (before every
  epic close).

**Effort:** M (2–3 weeks including the acceptance-criteria matcher).

---

## 6. Epic/sibling over-fetch

**Problem.** `/dev` always pulls the parent epic and sibling stories,
even when only one linked story is in scope. Extra Jira context burns
tokens and can mix in unrelated requirements.

**Solution.** Make sibling and epic fetch **opt-in**, not default. Three
modes:

- Default: fetch only the target story.
- `--include-epic`: also pull the parent epic's description (title +
  acceptance criteria only, not comments).
- `--include-siblings`: also pull sibling story summaries (title +
  status), no bodies.
- `--full-context`: today's behavior.

Auto-decide rule: if the story explicitly references sibling keys in
its text, silently include those specific siblings; do not blanket-pull
the whole epic.

**Where Zerovity helps — small adapter:**
- `/zerovity:jira-story-loop` Step 2 already has the fetch code. Add
  flags to Step 1 arguments and gate the calls.

**Effort:** S (1–2 days).

---

## 7. Release readiness for non-PDP teams

**Problem.** Release readiness automation exists only for PDP. Other
teams assemble readiness by hand.

**Solution.** A per-team `release-readiness.yml` config plus a
`/zerovity:release-readiness` command that assembles a readiness pack
from configurable inputs:

- Jira: fixed-in-version JQL query results.
- Git: commits since last tag on the release branch.
- CI: latest build status, coverage delta, security scan status.
- Deploy: last successful deploy timestamp per environment.
- Audit: `.zerovity/audit.jsonl` events for the release window.

Output: single markdown document that can be pasted into a release
ticket or published as a PR description.

**Where Zerovity helps — small adapter:**
- `/zerovity:ship` command already exists as the release checkpoint.
  Extend it to consume a per-team config.
- Jira/ADO REST clients already handle the ticket queries.
- Audit trail is the source of the AI-touched-changes evidence.

**Effort:** M (2 weeks for the generic version + one team's config as
the first user).

---

## 8. Technical debt → tracked, prioritized backlog

**Problem.** Forensic reviews list debt but nothing creates a
prioritized Jira debt backlog. Known debt stays undocumented and gets
rediscovered later.

**Solution.** A `/zerovity:debt-to-backlog` command that:

1. Reads the forensic report (or runs a fresh scan via existing
   dependency-analysis skill).
2. For each debt item, generates a Jira issue with:
   - Title: short one-line description.
   - Body: file(s), current pattern, recommended pattern, effort
     estimate, and reason it's debt.
   - Labels: `tech-debt`, plus a category (`security`, `perf`,
     `maintainability`, `test-coverage`).
   - Priority: derived from a scoring rubric (blast radius × exposure ×
     effort cost).
   - AI-origin marker (per §2) so the backlog is auditable.
3. Deduplicates against existing open debt items on the project.

**Where Zerovity helps — small adapter:**
- The `dependency-analysis` and `codebase-learning` skills already
  surface debt-shaped findings.
- Jira REST client already handles `createIssue` and label management.
- The scoring rubric is a small YAML config.

**Effort:** M (2–3 weeks, mostly on the dedup + scoring rubric).

---

## 9. Full product vulnerability assessment

**Problem.** Security skills cover design threat modeling and PR-level
findings, plus code-visible vulns in forensic reviews. There is no
product-wide vulnerability assessment (SCA, CVE inventory, runtime
surface).

**Solution.** A `/zerovity:vuln-assessment` command that runs, per
stack:

- **SCA** — npm audit / pip-audit / cargo audit / mvn dependency-check.
- **SBOM** — CycloneDX or SPDX output for the shipped artifacts.
- **CVE inventory** — matches SBOM against NVD / OSV via Grype or Trivy.
- **Runtime surface** — enumerates exposed endpoints, ports, IAM roles
  from IaC (Terraform, k8s manifests) and containers.
- Output: single report with severity-ranked findings, deduped against
  known accepted-risk exceptions.

**Where Zerovity helps — new integration:**
- Zerovity does NOT ship SCA today. This is a genuine gap and
  should be built as `.zerovity/integrations/security/` with per-stack
  adapters.
- The `security-review` skill and `holistic-reviewer` agent (already
  shipping in Zerovity 2026-09) provide the design-time and PR-time
  coverage; the new integration completes the third pillar.
- Existing SCA tooling (Snyk, Dependabot, Sonatype IQ) can plug into
  this integration — Zerovity's role is the orchestration and the audit
  trail, not re-implementing the scanners.

**Effort:** M for a single-stack MVP; L if delivered across all stacks
the customer runs.

---

## 10. Architecture review and modernization recommendations

**Problem.** Forensic code skills are facts-only and forbid
recommendations. Modernization planning stays manual.

**Solution.** Use existing Zerovity capability as the "recommend what
should change" layer, alongside the customer's fact-only forensic
skills.

- `/zerovity:architecture-review` — invokes the `architecture-copilot`
  skill and `architect` agent to consume the forensic report and
  produce a modernization roadmap.
- `/zerovity:adr` — captures each recommendation as an Architecture
  Decision Record.
- `/zerovity:migration-plan` — consumes the roadmap and produces a
  phased implementation plan with Jira issues (via §8's mechanism) and
  effort estimates.

**Where Zerovity helps — ships today:**
- `architecture-copilot`, `adr-management`, and `migration-framework`
  skills already exist in the marketplace catalog.
- The `architect` agent is a Kiro power and a Claude Code agent — same
  installer, same skill set.
- No conflict with the fact-only rule of the forensic skills: they
  produce the facts, Zerovity's skills produce the opinions. Two
  distinct steps.

**Effort:** S (a few days to write the three orchestration commands
that stitch existing skills together).

---

## 11. Google Analytics

**Problem.** No marketplace skill for GA work (setup, checks, reporting).

**Solution.** A project-scoped `ga-integration` skill covering:

- Setup: install `gtag.js` or GA4 SDK, wire the measurement ID from
  environment.
- Event catalog: enforce a YAML-defined event catalog so ad-hoc events
  don't proliferate.
- Debug: run a checklist confirming events fire correctly in a browser
  test harness.
- Reporting: pull top-N events via the GA Data API for a release
  readiness attachment.

**Where Zerovity helps — new skill (external data source):**
- Zerovity does not ship a GA skill today.
- Standing up one is straightforward: a `SKILL.md` under
  `.zerovity/skills/ga-integration/` and a small integration client
  under `.zerovity/integrations/ga/`. Same pattern as Jira/ADO.
- Should be project-scoped — installed only on projects that actually
  use GA, not globally.

**Effort:** M (2 weeks including the reporting adapter).

---

## 12. Read-only live database access

**Problem.** DB skills analyze schema and migrations in source control
but have no read-only live database access. Live schema and data checks
stay manual.

**Solution.** A `.zerovity/integrations/db/` client with:

- Read-only credentials only, resolved from `.env.zerovity`; never
  written to disk, never logged.
- Support for Postgres, MySQL, SQLite, SQL Server initially.
- A safety layer that refuses any statement not matching
  `^\s*(SELECT|SHOW|DESCRIBE|EXPLAIN)` — enforced client-side even if
  credentials happen to be higher-privileged.
- Query budget: max rows returned per query, per-day query cap.
- Every query logged to the audit trail with the invoking skill /
  command / user.

Then a `/zerovity:db-check` command that:

- Compares live schema against source-of-truth migrations.
- Runs row counts on suspected data-integrity issues.
- Feeds into the existing `database-reviewer` agent.

**Where Zerovity helps — new integration:**
- Zerovity does not have live DB access today. This would be an
  additive integration in the same shape as Jira/ADO.
- The `database-migrations` skill and `database-reviewer` agent already
  ship; this integration extends their reach from static analysis to
  live verification.
- Governance: strongly recommend gating this integration behind the
  `enterprise-standard` or higher profile — regulated data should not
  be queryable by AI without explicit consent.

**Effort:** M (2–3 weeks including the safety layer and the check
command).

---

## 13. Historical PR comment reuse

**Problem.** `/pr` reviews the current PR and open comments; it does
not learn from the last three months of comments on that repo.
Reviewers repeat the same feedback.

**Solution.** A `/zerovity:review` mode that pre-loads a rolling
90-day corpus of PR comments on the target repo, extracts recurring
themes, and applies them to the current PR before human review.

- Fetch: `gh api repos/:owner/:repo/pulls/comments` with a date filter.
- Cluster: group by author-identifier + subject phrases (simple
  keyword clustering, no ML required).
- Distil: top 20 recurring feedback themes with representative examples.
- Apply: pass the theme list into the review skill's context so the
  reviewer flags the same issues consistently.
- Refresh: nightly job or on-demand.

**Where Zerovity helps — new skill:**
- Zerovity's `code-reviewer` and `holistic-reviewer` agents don't yet
  pull PR history; this is a small adapter that feeds them one.
- Rolling corpus stored under `.zerovity/knowledge/pr-corpus/<repo>.json`
  so it's cached and per-repo.
- Anonymize author identifiers before caching (compliance-friendly by
  default).

**Effort:** M (2 weeks including the theme extractor).

---

## 14. Accessibility (WCAG AA)

**Problem.** No accessibility skill or AA checklist in marketplace
review or Jira validation. UI work ships without AA compliance and
needs rework.

**Solution.** Two-layer coverage:

1. **Static/interactive** — an `accessibility-wcag` skill invoked
   during code review and in the e2e test suite:
   - `axe-core` integration via Playwright/Cypress — every e2e run
     also runs a11y checks against the pages it visits.
   - Component-level linting: `eslint-plugin-jsx-a11y` for React,
     framework equivalents for Vue/Angular.
   - Contrast, keyboard-navigation, ARIA-role, and heading-order
     checks — the concrete WCAG AA subset.

2. **Story-time gate** — extend §3's completeness gate to require an
   a11y section on any UI story (impacted components, keyboard flow,
   screen-reader flow, contrast targets).

**Where Zerovity helps — new skill (adjacent to shipping ones):**
- Zerovity's `e2e-testing` skill and `holistic-reviewer` agent both
  ship today; the a11y skill plugs into both.
- The completeness gate from §3 is the delivery vehicle for the
  story-time requirement.
- Output flows into the release readiness pack (§7) as an a11y
  section.

**Effort:** S–M (1–2 weeks for the skill + gate; longer to backfill
existing e2e suites, which is a per-project cost).

---

## Zerovity — coverage summary

- **Ships today (usable as-is or with a small adapter):** #1, #2, #3,
  #4, #5, #6, #7, #8, #10.
- **Additive to Zerovity (recommended platform work):** #9, #12, #13,
  #14.
- **External to Zerovity (skill on top of external system):** #11
  (Google Analytics — best implemented as a project-scoped skill).

Nine of the 14 issues are addressable **primarily** through Zerovity
capabilities that already exist plus small connective layers. Five
require new work; of those, only Google Analytics is genuinely external.

## Recommended first two sprints

- **Sprint 1 (small, high-impact):** #1, #2, #3, #4, #6, #10. All small
  effort; four of six directly reduce wasted-token spend on tickets
  that shouldn't have been started or that were built against stale
  requirements.
- **Sprint 2 (compliance and quality risk):** #14, #9, #13. Ship the
  a11y skill first (smallest, most visible), then start the
  vulnerability-assessment integration (medium effort, high risk
  posture), then the PR-comment learner.

Everything else queues against roadmap capacity or is picked up when
the source system it depends on is in play (GA on GA-using projects,
DB integration when live-DB checks become part of a sprint's exit
criteria).

---

## What's assumed by this proposal

- The customer's marketplace-skill runtime supports invoking hooks and
  gates (or can adopt Zerovity's hook mechanism).
- Jira/ADO API access is available at a level that permits label
  writes, custom-field writes, and issue creation.
- The `enterprise-standard` client profile (or an equivalent) is the
  baseline for regulated data controls — governance gates and audit
  trail expectations follow that profile's rules.
- Effort estimates are for the platform work only; onboarding time
  onto each new skill (documentation, team training) is separate.

For the exact Zerovity capabilities referenced above, see:
- `zerovity-platform/kiro.md` — the full Kiro playbook.
- `zerovity-platform/DOCUMENTATION.md` — architectural overview.
- `zerovity-platform/templates/loop/PROCESS.md` — the autonomous loop
  process.
- `zerovity-platform/templates/loop/REQUIREMENTS_TEMPLATE.md` — the
  story-completeness template referenced in §3.
