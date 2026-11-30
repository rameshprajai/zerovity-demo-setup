# Zerovity Harness Architecture

*How agents operate, how enterprise context is honored, how work is validated and verified, how transparency is enforced, how software entropy is prevented — for both greenfield and brownfield engagements.*

---

## 1. The agent plane

Zerovity runs a **three-lane cast** with specialist reviewers on demand — the same shape whether the platform below is Claude Code, Cursor, Copilot, Codex, OpenCode, Gemini, Kiro, or Antigravity.

| Lane | Agent | Job |
|---|---|---|
| **Plan** | `planner`, `architect`, `roadmapper`, `project-researcher` | Decompose the objective, propose the architecture, choose the phase plan. Never touches code. |
| **Execute** | `executor`, `tdd-guide`, `build-error-resolver`, `refactor-cleaner`, `doc-updater` | Turn a task into a diff. TDD-guided when tests are the contract; refactor-safe when patterns are the constraint. |
| **Verify** | `code-reviewer`, `security-reviewer`, `database-reviewer`, `e2e-runner`, `ui-auditor`, `doc-verifier`, `integration-checker`, `nyquist-auditor`, `eval-auditor` | Independently assess what the executor produced against contract, standard, and invariants. |

Every agent loads three shared contracts on start (`references/agent-preamble.md`): a **required-reading gate** (context first), a **return-format contract** (confirmation, not full documents, so the orchestrator's context stays clean), and the **event-emission contract** (every meaningful action publishes to the live console). Agents delegate to each other through the orchestrator, never directly — so the sequence is legible and re-playable.

## 2. Enterprise context that shapes every action

The harness is not one-size-fits-all. Four inputs constrain what agents may propose, produce, and pass:

1. **Client profile** (`profiles/*.json`) — declares the org's tech stack, coding standards, forbidden dependencies, and compliance frameworks (`pharma-regulated`, `finserv-sox`, `insurance-hipaa`, `enterprise-standard`, ...). Baked into `CLAUDE.md`, `AGENTS.md`, `copilot-instructions.md`, `.cursor/rules/` at install time so *every* platform sees the same rules.
2. **Maturity level** (L1 → L4) — governs which gates are advisory vs. mandatory. L2 requires code-review + security-review; L4 additionally requires architecture-review + eval-auditor sign-off + human approval before ship.
3. **Tech stack** (`.zerovity/stack.json`) — the installer detects (or asks) frameworks + versions, and *only* installs the skills/agents/rules that map to it (`src/component-map.json`). React 19 users don't get 20-file legacy Angular patterns.
4. **Invariant catalog** (`.zerovity/invariants/catalog.json`) — codified MUST/MUST-NOT rules for this codebase. Authored by the `invariant-catalog` agent from ADRs, security spec, and API-pattern docs (via `/zerovity:fine-tune`), or hand-curated. **These are the deterministic teeth.**

Everything downstream — the planner's task decomposition, the executor's diff, the verifier's checklist — is filtered through these four inputs.

## 3. Greenfield vs. brownfield entry

Both paths converge on the same execute/verify loop after their opening move.

- **Greenfield** — `/zerovity:new-project` boots the live agent console, then runs the unified flow: questioning → optional research → `REQUIREMENTS.md` → `ROADMAP.md` → `STATE.md`. Then `/zerovity:plan-phase 1` starts execution.
- **Brownfield** — `/zerovity:onboard-codebase` builds a **knowledge graph** (`scripts/build-knowledge-graph.js`, queryable via `.zerovity/hooks/lib/graph-query.cjs`), `/zerovity:learn-arch` extracts the existing architecture, hubs, and coupling into `.zerovity/knowledge/*.md`, then `/zerovity:fine-tune` folds any authored engineering docs (ADRs, design patterns, error-handling spec, security spec, API patterns) into the preinstalled skills so every agent behaves like a senior contributor on *this* codebase — not a stock LLM.

From that point the two paths are identical.

## 4. Validation, eval, and verification — three layers

Zerovity does not treat "did the AI say it worked" as evidence. Every phase gates on three concentric checks:

### 4a. Deterministic (fast, unambiguous)

- **Invariant engine** (`.zerovity/hooks/lib/invariants.cjs`) — runs on every `Write/Edit/MultiEdit/NotebookEdit` via the `invariant-check` hook. Blocks the diff if any MUST/MUST-NOT rule fires.
- **Secret scanner** (`.zerovity/hooks/secret-scanner.js`) — blocks writes containing credentials before they hit disk.
- **Spec validator** (`.zerovity/hooks/spec-validator.js`) — blocks commits that violate the spec on spec-branches.
- **Type checks, unit tests, contract tests, e2e (Playwright)** — invoked by `tdd-guide` and `e2e-runner`. Pass = deterministic evidence; fail = rework.
- **Governance gate** (`.zerovity/hooks/governance-gate.js`) — enforces compliance-pack rules pre-merge (SOX, HIPAA, ...).

### 4b. AI-based (nuanced, adversarial)

- **`code-reviewer` / `security-reviewer` / `database-reviewer`** — independent LLM passes with different lenses (correctness / security / persistence). Each returns *confirmed* findings only, ranked by severity.
- **`nyquist-auditor`** — samples the diff at multiple abstraction levels to catch what a single-lens review misses.
- **`eval-auditor`** — for AI-adjacent features, runs the eval suite authored by `eval-planner` and reports pass rate + drift vs. baseline.
- **`doc-verifier` / `integration-checker`** — verify that docs match code and that the pieces actually wire together end-to-end.

Every AI verifier is prompted to *refute* rather than confirm. Findings survive only if the verifier says the failure scenario is reproducible.

### 4c. Human-in-the-loop (judgment)

- **Review gates** declared in the profile fire at defined boundaries: `code-review` before merge, `security-review` for auth/payments/PII changes, `architecture-review` for infra or data-model changes.
- **Maturity gates** — `/zerovity:maturity-gate` refuses to advance the phase until named humans have signed off in the audit trail.
- **`AskUserQuestion` prompts** — the orchestrator surfaces choices, tradeoffs, and preview diffs; humans redirect before the executor commits.

The three layers stack: a diff must pass deterministic gates *and* survive AI adversarial review *and* clear the human gates named in the profile.

## 5. Complete transparency — the live agent console

Every `/zerovity:*` command emits events to `.zerovity/events.jsonl` via `.zerovity/hooks/lib/emit-event.cjs`. A zero-dep Node server (`.zerovity/console/server.js`) streams them over SSE to the dashboard (`http://localhost:8787/`). The dashboard renders, in real time:

- **Architecture panel** — every component with its state (`planned → scaffolded → built → verified` or `rework`) and every edge with its wiring status. Watch the system materialize.
- **Agent lanes** — Planner / Executor / Verifier — current activity, counters, first-pass yield.
- **Phase strip** — PLAN · SCAFFOLD · BUILD · INTEGRATE · VERIFY · SHIP.
- **Task board** — every task with id and status.
- **Event stream** — chronological log with agent, phase, source command, and detail.

The JSONL is the source of truth: even without the console open, everything is persisted and replayable. `/zerovity:audit-report` reconstructs any run from that log plus the `.zerovity/audit.jsonl` append-only trail. Nothing that mattered is invisible.

## 6. How software entropy is prevented

Left alone, agentic systems drift: patterns diverge, standards silently rot, docs lag code, invariants become suggestions. Zerovity counters entropy with **four continuous forces**:

1. **Invariant catalog** — MUST rules run on every diff (deterministic, no negotiation). Adding a new invariant is one JSON entry, and it applies retroactively next time any file is touched.
2. **Fine-tune loop** — `/zerovity:fine-tune` reads the docs directory (ADRs, design-patterns, error-handling, security, api-patterns, testing, domain) and rewrites the delimited blocks inside skills, agent contexts, `CLAUDE.md`, and `.cursor/rules/`. Docs change → every agent updates on next run. No drift between "what the team decided" and "what the AI knows."
3. **Knowledge graph + hub awareness** — hub modules and high-coupling contracts are surfaced to the planner and code-reviewer so change blast-radius is visible before the diff, not after.
4. **Review gates + audit trail** — nothing merges past the profile's declared gates. `/zerovity:audit-report` shows *who* approved *what* with *what evidence*. Compounding governance, not one-off approvals.

`/zerovity:knowledge-sync` and `/zerovity:health` run these forces on a schedule (session-end hook, cron via `schedule`, or manual). The result: the platform *gets stricter over time* as the catalog and docs mature.

## 7. High-level flow (Mermaid)

```mermaid
flowchart TB
  subgraph ENTRY["Entry"]
    G["/zerovity:new-project<br/>(greenfield)"]
    B["/zerovity:onboard-codebase<br/>/zerovity:learn-arch<br/>/zerovity:fine-tune<br/>(brownfield)"]
  end

  CTX["Enterprise context<br/>profile · maturity · stack · invariants"]

  subgraph LOOP["Execute / verify loop  (per phase)"]
    direction TB
    PLAN["Plan<br/>planner · architect · roadmapper"]
    EXEC["Execute<br/>executor · tdd-guide · refactor-cleaner"]
    VER["Verify<br/>3 concentric layers"]
    subgraph V["Verify layers"]
      direction LR
      DET["Deterministic<br/>invariants · tests · scanners · gates"]
      AI["AI adversarial<br/>code-reviewer · security-reviewer<br/>nyquist-auditor · eval-auditor"]
      HITL["Human-in-the-loop<br/>review gates · maturity gates<br/>AskUserQuestion"]
    end
    VER --> V
    PLAN --> EXEC --> VER
    VER -- rework --> EXEC
    VER -- passed --> SHIP["Ship phase<br/>/zerovity:ship"]
  end

  subgraph TRANS["Transparency + entropy control (continuous)"]
    CON["Live console<br/>events.jsonl · SSE · dashboard"]
    AUD["Audit trail<br/>.zerovity/audit.jsonl"]
    CAT["Invariant catalog<br/>+ knowledge graph"]
    FT["/zerovity:fine-tune<br/>(docs → skills)"]
  end

  G --> CTX
  B --> CTX
  CTX --> LOOP

  PLAN -. emits .-> CON
  EXEC -. emits .-> CON
  VER -. emits .-> CON
  LOOP -. records .-> AUD
  CAT -. gates .-> DET
  FT -. refreshes .-> CTX
  AUD -. feeds .-> FT

  SHIP --> NEXT["Next phase<br/>/zerovity:plan-phase N+1"]
  NEXT --> PLAN
```

## 8. TL;DR

- **Agents** operate in three lanes (Plan / Execute / Verify) plus specialist reviewers, all sharing a preamble, return-format, and event-emission contract.
- **Enterprise context** = profile + maturity + stack + invariants — installed once, filtered into every prompt.
- **Verification** = deterministic gates + AI adversarial review + human gates, stacked, not substituted.
- **Transparency** = live console + append-only JSONL + audit trail. Every action is visible and replayable.
- **Entropy prevention** = invariant catalog + fine-tune loop + knowledge graph + compounding gates.
- **Brownfield** starts with learning; **greenfield** starts with questioning. From phase 1 onward, the loop is identical.
