# Requirements Spec — [PROJECT NAME]

> **How this file is used.** Fill this in with your team, save it as
> `REQUIREMENTS.md` at the project root, then run one of:
> - `/zerovity:new-project` — starts a fresh project from these requirements
> - `/zerovity:loop` — autonomous build loop end-to-end
> - `/zerovity:jira-story-loop` — same, but sourced from a Jira issue instead
>
> The loop reads §4 (Features) to derive its **phases**, §4's acceptance
> criteria to derive its **verification checks**, and §5 (NFRs) plus §7
> (Constraints) to shape its **skill selection** (security, e2e-testing,
> compliance, etc.). Anything you leave vague, the loop will fill in with a
> "defensible assumption" and emit as a warning event. Anything it truly
> can't decide, it will escalate. **You will get better output the more
> concrete this file is** — especially §4's acceptance criteria.
>
> **Sections to keep:** 1, 3, 4, 5, 7, 8, 10 are required. 2, 6, 9, 11 are
> strongly recommended but can be trimmed for a small change.
>
> Everything in `[SQUARE BRACKETS]` is a placeholder for you to replace.
> Guidance blocks (`> **Fill in:**`) explain what to write and can be
> deleted once the section is complete.

---

## 0. Metadata

| Field                  | Value                                             |
|------------------------|---------------------------------------------------|
| **Project name**       | [SHORT NAME — e.g. "Order Portal v2"]             |
| **One-line summary**   | [WHAT IT IS IN ONE SENTENCE]                      |
| **Requester**          | [NAME · ROLE · EMAIL]                             |
| **Product owner**      | [NAME — the single accountable person]            |
| **Stakeholders**       | [LIST — legal, security, compliance, ops, etc.]   |
| **Date submitted**     | [YYYY-MM-DD]                                      |
| **Target ship date**   | [YYYY-MM-DD or "no hard date"]                    |
| **Priority**           | [P0 blocker / P1 must-have / P2 should-have]      |
| **Client profile**     | [enterprise-standard / regulated / startup / etc.]|
| **Engagement type**    | [greenfield / brownfield / enhancement / migration]|

---

## 1. Problem & Outcome

### 1.1 Problem statement

> **Fill in:** Two-to-three sentences describing what problem this project
> solves — and for whom. Focus on the user's pain, not the solution.
> Bad: "Build a dashboard." Good: "Support reps spend 4 minutes per
> ticket manually pulling account info from three systems; they need
> that data on one screen so they can hit our 2-minute SLA."

[YOUR PROBLEM STATEMENT HERE]

### 1.2 Why now

> **Fill in:** What triggered this request — a regulatory deadline, a
> competitor launch, a lost customer, a support cost spike, a strategic
> bet. This shapes tradeoffs the loop will make when time gets tight.

[YOUR TRIGGER HERE]

### 1.3 Success outcomes (measurable)

> **Fill in:** 3-5 outcomes with numbers you can measure 30/60/90 days
> after ship. If you can't measure it, it isn't a success outcome —
> it's a hope. Every outcome needs a metric, a baseline, and a target.

| # | Outcome                              | Metric              | Baseline | Target | When to measure |
|---|--------------------------------------|---------------------|----------|--------|-----------------|
| 1 | [e.g. Support reps close faster]     | avg handle time     | 4m 12s   | ≤ 2m   | 30 days post-launch |
| 2 | [e.g. Fewer duplicate tickets]       | duplicate rate      | 12%      | ≤ 3%   | 60 days post-launch |
| 3 | [OUTCOME]                            | [METRIC]            | [X]      | [Y]    | [WHEN]          |

---

## 2. Users & Personas

> **Fill in:** Who uses this, in what context. If the answer is "everyone
> at the company," pick the two or three roles that actually touch it
> daily — they drive the design.

| Persona            | Volume | Primary need                          | Frequency of use  |
|--------------------|--------|---------------------------------------|-------------------|
| [e.g. Support rep] | ~120   | Resolve tickets under SLA             | 40+ times per day |
| [e.g. Team lead]   | ~15    | See team's queue depth and aging      | 3-5 times per day |
| [PERSONA]          | [N]    | [NEED]                                | [FREQUENCY]       |

---

## 3. Scope

### 3.1 In scope

> **Fill in:** Bullet list. Every bullet is something the loop will build
> or verify. Keep it concrete.

- [FEATURE / CAPABILITY 1]
- [FEATURE / CAPABILITY 2]
- [FEATURE / CAPABILITY 3]

### 3.2 Out of scope (equally important)

> **Fill in:** What we are explicitly NOT doing this round. Protects you
> from scope creep and tells the loop to skip these even if adjacent
> code makes them tempting.

- [THING 1 — reason it's excluded]
- [THING 2 — reason it's excluded]

### 3.3 Future / Phase 2

> **Fill in:** Things you want *later* but not now. Documenting them here
> makes it clear they weren't forgotten.

- [FUTURE ITEM]

---

## 4. Features

> **Fill in:** This is the most important section. Each feature becomes
> one **phase** in the Loop. Each acceptance criterion becomes a
> verification check the loop must pass. **Every acceptance criterion
> must be testable** — if it isn't, the loop will make an assumption
> and continue.
>
> Format for each feature:
> - `id` — short slug, unique. The loop uses this on the dashboard.
> - `name` — one-line human title.
> - `priority` — P0 / P1 / P2.
> - `depends_on` — other feature ids that must be built first (or "none").
> - `user_story` — the "As X, I want Y so that Z" statement.
> - `acceptance_criteria` — Given/When/Then bullets. Every bullet is one test.
> - `notes` — anything the builder needs to know that isn't already above.

### Feature F1 — [FEATURE NAME]

```yaml
id: F1
name: [FEATURE NAME]
priority: P0
depends_on: none
```

**User story:**
As a [ROLE], I want to [DO THING] so that [OUTCOME].

**Acceptance criteria:**
- Given [PRECONDITION], when [ACTION], then [OBSERVABLE RESULT].
- Given [PRECONDITION], when [ACTION], then [OBSERVABLE RESULT].
- Given [ERROR CASE], when [ACTION], then [FAILURE MODE].

**Notes:**
- [ANY DETAIL THE BUILDER NEEDS — data shape, API contract hint, UI reference]

---

### Feature F2 — [FEATURE NAME]

```yaml
id: F2
name: [FEATURE NAME]
priority: P1
depends_on: F1
```

**User story:**
As a [ROLE], I want to [DO THING] so that [OUTCOME].

**Acceptance criteria:**
- Given [PRECONDITION], when [ACTION], then [OBSERVABLE RESULT].
- Given [PRECONDITION], when [ACTION], then [OBSERVABLE RESULT].

**Notes:**
- [ANY DETAIL THE BUILDER NEEDS]

---

<!-- Duplicate the Feature block above for each additional feature.
     Aim for 3-8 features per requirements doc. If you have more than
     10, this is probably two projects, not one. -->

---

## 5. Non-functional requirements

> **Fill in:** Only the ones that matter for this project. Delete rows
> that don't apply, but be honest — an omitted NFR often becomes a
> production incident. Every NFR here shapes which skills the loop
> loads during verification.

| Category            | Requirement                                     | Test method                          |
|---------------------|-------------------------------------------------|--------------------------------------|
| **Performance**     | [e.g. P95 page load ≤ 800ms with 1000 rows]     | k6 load test in CI                   |
| **Availability**    | [e.g. 99.5% monthly uptime]                     | pingdom + monthly SLA report         |
| **Scalability**     | [e.g. handle 50 concurrent users]               | load test at 2× target concurrency   |
| **Security**        | [e.g. all writes require MFA, no PII in logs]   | security-review skill + secret scan  |
| **Compliance**      | [e.g. SOC2 audit trail, GDPR right-to-delete]   | audit-trail hook + manual GDPR test  |
| **Accessibility**   | [e.g. WCAG 2.1 AA]                              | axe-core in e2e suite                |
| **Browser support** | [e.g. Chrome + Safari + Edge latest 2 versions] | playwright matrix                    |
| **Mobile**          | [e.g. responsive from 375px up]                 | playwright viewports                 |
| **Localization**    | [e.g. English + German at launch]               | manual QA in each locale             |
| **Observability**   | [e.g. all API calls logged with correlation ID] | grep production logs after canary    |

---

## 6. Data & integrations

### 6.1 Key entities

> **Fill in:** The main things the system stores or manipulates.
> Not a full schema — just what they are and how they relate.

| Entity        | Purpose                          | Relationships                     |
|---------------|----------------------------------|-----------------------------------|
| [e.g. Order]  | Represents a customer purchase   | Has many LineItems, belongs to Customer |
| [ENTITY]      | [PURPOSE]                        | [RELATIONSHIPS]                   |

### 6.2 External systems this connects to

| System              | Direction | Purpose                        | Auth method       | SLA available? |
|---------------------|-----------|--------------------------------|-------------------|----------------|
| [e.g. Salesforce]   | read      | Pull account info              | OAuth2            | Yes — 99.9%    |
| [e.g. Stripe]       | write     | Charge cards                   | API key           | Yes — 99.99%   |
| [SYSTEM]            | [r/w/rw]  | [PURPOSE]                      | [AUTH]            | [Y/N]          |

### 6.3 Data volumes (rough)

- Records at launch: [~N]
- Records after 1 year: [~N]
- Peak writes/sec: [~N]
- Peak reads/sec: [~N]

---

## 7. Constraints

> **Fill in:** Things the loop cannot decide. If any of these are
> already fixed by IT / architecture / procurement, list them here.
> Leave a row blank if there's no constraint.

| Constraint            | Value / detail                                   |
|-----------------------|--------------------------------------------------|
| **Tech stack (fixed?)** | [e.g. Node.js + Postgres — approved by arch]   |
| **Cloud / hosting**   | [e.g. AWS eu-west-1 only]                        |
| **Deploy environment**| [e.g. Kubernetes, our internal k8s cluster]      |
| **Budget cap**        | [e.g. $X infra/month]                            |
| **Deadline**          | [e.g. must ship before Q3 board review]          |
| **Regulatory**        | [e.g. SOC2, HIPAA, GDPR, PCI, ISO 27001]         |
| **Data residency**    | [e.g. EU data must stay in EU]                   |
| **Team size**         | [e.g. one loop + one human reviewer]             |

---

## 8. Assumptions

> **Fill in:** Every "we assume …" you're relying on. Making these
> explicit means the loop won't waste retries trying to verify them,
> and the reviewer can quickly spot a bad assumption.

- Assumption: [WHAT] — because [WHY THIS IS FAIR]
- Assumption: [WHAT] — because [WHY]
- Assumption: [WHAT] — because [WHY]

---

## 9. Risks & open questions

### 9.1 Known risks

| Risk                                    | Likelihood | Impact | Mitigation                          |
|-----------------------------------------|------------|--------|-------------------------------------|
| [e.g. Third-party API rate limits]      | Med        | High   | Cache reads, batch writes           |
| [RISK]                                  | [L/M/H]    | [L/M/H]| [MITIGATION]                        |

### 9.2 Open questions (must be answered before loop can start)

> **Fill in:** Anything the loop can't proceed without. If left open,
> the loop will emit an **escalation** on Phase 1 and stop.

- [ ] [QUESTION 1 — owner: NAME, needed by DATE]
- [ ] [QUESTION 2 — owner: NAME, needed by DATE]

### 9.3 Nice-to-know (loop can proceed without these)

- [Q] [NICE-TO-KNOW QUESTION]

---

## 10. Definition of Done

> **Fill in:** The concrete list that says "this project is finished."
> The loop verifies each item in Phase 3 and only marks the run
> complete when every box is checkable.

- [ ] All P0 features (§4) have their acceptance criteria passing in the automated test suite
- [ ] All P1 features have their acceptance criteria passing OR are documented as deferred with reason
- [ ] Every NFR in §5 has an automated or documented manual verification
- [ ] Security scan passes (`security-review` skill, secret scanner clean)
- [ ] Type/lint checks pass on the full codebase
- [ ] Invariant catalog (`.zerovity/invariants/catalog.json`) passes
- [ ] No open TODO/FIXME comments in shipped code without a linked issue
- [ ] README / operator docs updated
- [ ] Audit trail (`.zerovity/audit/`) shows every phase emitted and completed
- [ ] Human reviewer has signed off on the diff

---

## 11. Sign-off

| Role                | Name          | Signed / date |
|---------------------|---------------|---------------|
| Product owner       | [NAME]        | [ ]           |
| Engineering lead    | [NAME]        | [ ]           |
| Security reviewer   | [NAME]        | [ ] (required if §5 lists security/compliance) |
| Compliance / legal  | [NAME]        | [ ] (required if §7 lists a regulatory constraint) |

---

## Appendix A — What the Loop will do with this file (quick reference for the author)

- **§0 Metadata** → drives the dashboard title, priority coloring, and audit-trail attribution.
- **§1 Problem & Outcome** → shown at the top of the dashboard and included in the PR body.
- **§3 Scope** → the loop refuses to build anything in §3.2 even if the code path exists.
- **§4 Features** → each becomes one **phase**. Feature `id` becomes phase id. Acceptance criteria become verification checks. `depends_on` orders the phases.
- **§5 NFRs** → drives which skills load in Phase 3 (`security-review`, `e2e-testing`, `<framework>-security`, etc.).
- **§6 Data & integrations** → drives which stack-specific patterns skill loads (`<database>-patterns`, `api-design`).
- **§7 Constraints** → written into `.zerovity/stack.json`, drives the whole selective install.
- **§8 Assumptions** → the loop treats these as pre-verified; it will not spend retries second-guessing them.
- **§9.2 Open questions** → the loop **stops** on Phase 1 if any are unchecked. Answer them first.
- **§10 Definition of Done** → the exact checklist the loop verifies in Phase 3 before it can enter Phase 5.

---

## Appendix B — Worked example (delete before submitting)

Below is a filled-in Feature block to show the level of concreteness the
loop needs. Delete this appendix once your real features are in §4.

### Feature Fx — Password reset via email

```yaml
id: Fx
name: Password reset via email
priority: P0
depends_on: none
```

**User story:**
As a signed-out user who has forgotten my password, I want to receive
a reset link by email so that I can regain access without contacting
support.

**Acceptance criteria:**
- Given a valid registered email, when the user submits the "Forgot password" form, then a reset email is sent within 10 seconds AND the UI shows "Check your inbox" (never revealing whether the email exists).
- Given an unregistered email, when the user submits the form, then the UI shows the same "Check your inbox" message AND no email is sent AND the attempt is logged for rate-limiting.
- Given a valid reset link clicked within 30 minutes of issue, when the user sets a new password meeting the strength policy, then the password is updated AND the link becomes single-use invalid AND all existing sessions for that user are revoked.
- Given a reset link older than 30 minutes, when the user clicks it, then the UI shows "Link expired — request a new one" AND no password change is possible.
- Given the same email requesting reset 6+ times in 10 minutes, when the 6th attempt is submitted, then the request is rejected with HTTP 429 AND the user's account is flagged for review.

**Notes:**
- Email template lives in `templates/emails/password-reset.html` (existing).
- Rate-limit uses the shared `RateLimiter` middleware — do not roll a new one.
- Session revocation MUST use the existing `session.revoke_all(user_id)` — do not delete sessions directly.
