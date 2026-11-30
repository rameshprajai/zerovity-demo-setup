# Zerovity — Value Proposition

> Audience: CIO / CTO / Head of Engineering.
> Length: one page. Written to inform a decision, not to sell.

---

## What it is

An open, self-hosted framework that turns your existing AI coding assistants
(Claude Code, GitHub Copilot in VS Code, Cursor, Kiro, and five others)
into a **governed, auditable SDLC pipeline** — with tech-stack-aware
skills, enforceable review gates, and a per-action audit trail.

Zerovity does not replace your AI tools. It configures them, adds
governance around them, and gives you one control surface across all of
them.

---

## By design

The characteristics below are structural properties of the platform,
not features layered on late.

- **Pre-loaded enterprise context — no cold start.**
  Ships with a curated library of agents, skills, prompts, and
  standards. Every engagement inherits your codebase conventions,
  architectural standards, compliance rules, and domain vocabulary from
  the first prompt — eliminating the generic-tool cold-start problem.

- **Auditability is structural, not retrofitted.**
  Every agent action is logged, every output is traced, every decision
  is captured. The audit trail is a first-class property of the
  platform, not a report generated at the end.

- **Progressive autonomy on a trust curve.**
  Autonomy is introduced in stages — human-in-the-loop → supervised
  execution → full autonomous delivery — and only advances as quality
  gates are consistently met. No forced leap; you set the pace.

- **Engineer attention preserved for judgment work.**
  Routine validation, boilerplate, and process compliance are handled
  by the platform. Engineers stay focused on architecture, design, and
  the decisions that require genuine human judgment.

- **Security embedded, enforced on every commit.**
  Each agent operates inside a hardened envelope — secret scans,
  invariant checks, review gates — enforced at commit time. Not
  documented policy; enforced code.

- **Patterns proven once scale to all.**
  When a workflow, gate, or convention proves itself in one project,
  it becomes available platform-wide. Delivery excellence becomes a
  repeatable, transparent capability — not a dependency on which
  people happen to be in the room.

---

## Why it matters

Five concrete outcomes, ordered by what a CIO usually cares about first:

1. **Governance without slowing developers down.**
   Every AI-assisted action lands in `.zerovity/audit.jsonl` with a
   timestamp, actor, tool, and files touched. Compliance gets evidence
   without a manual scribe.

2. **One control surface, many tools.**
   Developers pick the AI assistant they prefer (Claude, Copilot, Cursor,
   Kiro, Codex, OpenCode, Gemini, Antigravity, Copilot CLI). You maintain
   **one** set of coding standards, security rules, review gates, and
   version constraints — installed selectively per stack.

3. **Selective install, not "everything on."**
   The installer detects your stack (Node, Python, .NET, Java/Spring,
   Django, Go, etc.) and installs only the ~10–20 relevant skills and
   agents from a catalog of 60+. Version-locked: the AI is told your
   React is 19 (not 21) so it stops suggesting features you can't use.

4. **Autonomous build loop for well-scoped work.**
   `/zerovity:loop` and `/zerovity:jira-story-loop` drive
   plan → build → verify → ship for tickets that have clear acceptance
   criteria. The loop can commit, open a PR, capture test evidence, and
   post back to Jira/ADO — with a human review gate before merge.
   Suitable for CRUD, bug fixes, small features; **not** suitable for
   architecture-level changes.

5. **A persistent codebase knowledge graph.**
   `/understand` builds a queryable graph of your codebase. New engineers
   ask "how does auth work here?" and get a grounded answer with file
   references. PR reviewers ask "what's the blast radius of this change?"
   before approving. Cuts onboarding time on large codebases.

---

## Repeatable engineering excellence

Excellence in most organizations depends on **who is in the room** — a
few senior engineers whose judgment, patterns, and review discipline
raise the bar for everyone around them. When those people rotate,
leave, or are simply busy, quality degrades quietly. Zerovity turns
that dependency into a platform property.

- **Standards live in tooling, not in tribal knowledge.**
  Coding conventions, security rules, review checklists, and
  architectural patterns are installed as skills, agents, and
  invariants — enforced automatically on every project. Onboarding
  documentation stops being a page nobody reads.

- **Senior patterns compound into platform capability.**
  When a senior engineer proves a pattern (a testing approach, a
  hardening step, a review question worth asking), it can be captured
  as a skill or invariant. From that point on, **every** project
  inherits it — including the ones staffed with mid-level teams.

- **New engineers productive on day one, not month three.**
  A junior joining a Zerovity project inherits the same coding
  standards, review gates, and skill library as the most senior team
  in the org. The platform enforces what an experienced pair would
  otherwise have to teach.

- **Consistency across teams, projects, and clients.**
  The same review gates, same audit trail, same invariant checks, and
  same version-lock guardrails apply whether it's a five-engineer team
  or a fifty-engineer program. Excellence stops being a per-team
  outcome and becomes an organizational one.

- **Quality is resilient to team churn.**
  If a lead engineer rotates off a project, the standards, gates, and
  learned patterns go with the codebase, not with them. New leadership
  starts on the same footing the previous team ended on.

- **Every project improves the platform, and the platform improves
  every project.**
  Improvements to skills, agents, and invariants ship centrally.
  Delivery excellence becomes a repeatable, transparent, auditable
  capability — not a dependency on the right people being in the room.

---

## Where it fits

- **Sits on top of your existing AI tool contracts.** No new AI vendor
  required; no per-seat license for the framework itself.
- **Runs entirely in your environment.** No code, no prompts, no
  telemetry leaves the org.
- **Additive to your SDLC.** You keep Jira/ADO, GitHub/GitLab, your
  CI/CD, your review process. Zerovity threads through them.

---

## Governance and risk posture (built-in)

Every item below is installed by default and enforceable per client
profile (`enterprise-standard`, `pharma-regulated`, `finserv-sox`,
`insurance-hipaa`, `startup`).

| Control                          | Where it lives                                    |
|----------------------------------|---------------------------------------------------|
| **Per-action audit trail**       | `.zerovity/audit.jsonl` — JSONL, machine-parseable |
| **Pre-write secret scanner**     | Hook that blocks credentials before they land     |
| **Invariant catalog**            | Project-specific rules enforced on every write    |
| **Review gates**                 | Code / security / architecture — enforceable per profile |
| **Governance gate**              | Regulated profiles block merges without approvals |
| **Version-lock enforcement**     | Steering context locks AI to your framework versions |
| **Client profiles**              | Different rule packs for regulated vs. unregulated projects |
| **Attribution on every commit**  | AI-authored commits carry a co-author line        |

---

## What it costs to operate

| Cost line                    | Amount                                                     |
|------------------------------|------------------------------------------------------------|
| Framework license            | **$0** — open, self-hosted, no per-seat fee                |
| AI model spend               | **Unchanged** — you keep your existing Claude/Copilot/etc. contracts |
| Infrastructure               | Negligible — local HTTP server, local knowledge graph, no cloud footprint |
| One-time engineering         | ~1–2 person-weeks per client profile for invariant catalog + gate tuning |
| Ongoing maintenance          | ~0.1 FTE — track upstream Zerovity releases, refresh knowledge graph quarterly |

---

## What it explicitly is NOT

Setting expectations candidly:

- **Not a compliance certification.** It produces audit evidence; your
  compliance function still owns certification.
- **Not a replacement for code review.** The gate makes review mandatory;
  it doesn't automate the judgment.
- **Not vendor-supported.** No SLA, no 24×7. Community and internal
  ownership only.
- **Not AI-model-locked.** Change models any time — the framework is
  model-agnostic.
- **Not autonomous end-to-end for hard changes.** The loop handles
  well-scoped work; architecture-level changes still need humans in the
  loop between phases.
- **Not free of prompt-cost risk.** Autonomous loops consume tokens.
  Establish per-loop budgets before enabling them broadly.

---

## How to evaluate — a 30-day pilot

Concrete pattern the CIO can propose to one team:

**Week 1 — Install and baseline.**
- Install Zerovity on one team's active repository. Pick the client
  profile matching your standards.
- Record the team's current baseline for two weeks prior: average cycle
  time (Jira "in progress" → PR merged), percentage of PRs requiring
  rework after review.

**Week 2 — Enable the governance layer only.**
- Turn on audit trail, secret scanner, review gates, invariant catalog.
- Do NOT enable the autonomous loop yet.
- Measure: developer sentiment (survey), false-positive rate on gates.

**Weeks 3–4 — Enable `/zerovity:jira-story-loop` for well-scoped tickets.**
- Route 5–10 P2/P3 tickets with clear acceptance criteria through the
  loop, with mandatory human review before merge.
- Measure: cycle time on those tickets vs. baseline, rework rate.

**Success signals to look for:**
- Cycle time on well-scoped tickets: **down ≥ 30%**.
- Rework rate on AI-touched PRs: **≤ baseline**.
- Compliance evidence: **≥ 95% of AI-touched changes** have complete
  audit rows.
- Developer sentiment: **not worse** than pre-pilot.

If any of the first three miss, do not scale — investigate why. If all
four hit, scale to one additional team per month.

---

## Bottom line

Zerovity gives you the audit trail, the review gates, and the tech-stack
guardrails that a regulated organization needs to deploy AI coding
assistants confidently — without locking you into a specific AI vendor
and without adding a per-seat framework fee. The realistic gain is on
governance quality and cycle time for well-scoped work. It is not a
substitute for engineering judgment, code review, or your compliance
function — and it will not autonomously handle every kind of change.

For a full architectural and operational overview, see `DOCUMENTATION.md`
in this repository.
