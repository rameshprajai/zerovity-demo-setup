---
name: zerovity:well-architected-soln
description: "Turn the chosen stack, components and ADRs into a reviewable architecture document and a draw.io diagram"
argument-hint: "[--refresh]"
allowed-tools:
  - Read
  - Write
  - Bash
  - Glob
  - Grep
---

<objective>
Produce a human-reviewable architecture package for the current project, grounded in what has actually been decided:

- `docs/architecture/ARCHITECTURE.md` - the architecture document, assessed against the six well-architected pillars
- `docs/architecture/architecture.drawio` - editable draw.io diagram (open at app.diagrams.net or in the draw.io VS Code extension)

Run it after `/zerovity:new-project` (and again whenever the stack, components or ADRs change). It never decides for the team: every statement is marked **Decided** (with its source), **Inferred** (from the stack/code), or **Proposed** (needs a decision). Proposed items become open questions, not facts.
</objective>

<process>
## 1. Gather what exists (read only; report what you found and what is missing)

Read, skipping silently what does not exist:
- `.zerovity/stack.json` (stack and versions), `.zerovity/CONSTITUTION.md`, `.zerovity/invariants/catalog.json`
- `.planning/PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `.planning/codebase/*` (from map-codebase), `.zerovity/knowledge/architecture.md`
- ADRs: `docs/adr/*.md` (and `docs/decisions/`, `adr/`). Only **Accepted** ADRs are Decided; Proposed ones are Proposed; Deprecated/Superseded ones are listed as rejected options.
- Other artifacts: `docs/architecture/**`, `docs/**/*.md` mentioning architecture, existing `*.drawio`, C4/PlantUML/Mermaid files, OpenAPI/AsyncAPI/GraphQL schemas, `docker-compose*`, Dockerfiles, IaC (`*.tf`, Bicep, Helm, k8s), CI config
- Knowledge graph, if built: `node .zerovity/hooks/lib/graph-query.cjs status` (use real module relationships for greenfield-vs-existing code)

If `docs/architecture/ARCHITECTURE.md` exists: keep its `## Review notes` section verbatim, move the old file to `ARCHITECTURE.prev.md`, and carry earlier **Decided** items forward unless an ADR now contradicts them. With no `--refresh`, say what changed since the last run.

Start by emitting: `node .zerovity/hooks/lib/emit-event.cjs --agent zerovity-architect --type log --status running --title "well-architected-soln started" --source /zerovity:well-architected-soln`

If there is no stack and no requirements at all, stop and tell the user to run `/zerovity:new-project` first.

## 2. Build the model

List, each with its source:
- **Actors and external systems**
- **Components/containers** (apps, services, databases, queues, caches, gateways, identity, observability) from stack + requirements + ADRs + code
- **Interactions** (who calls whom, protocol, sync/async, data owned)
- **Cross-cutting decisions**: auth, data stores and ownership, messaging, deployment target, environments, CI/CD
- **Conflicts**: ADR vs stack, ADR vs ADR, requirement without a home, component without a requirement. Never silently pick a side.

Use the `architect` agent's rules for stack-version accuracy: do not suggest features newer than the versions in `stack.json`.

## 3. Write `docs/architecture/ARCHITECTURE.md`

Exact sections, in this order, concise (tables over prose):

1. **Status** - `Draft for review`, date, inputs used (list the files), what was missing
2. **Context and goals** - problem, users, key quality attributes, constraints (from PROJECT/REQUIREMENTS)
3. **Solution overview** - one paragraph plus the diagram reference (`architecture.drawio`, page names)
4. **Components** - table: component | responsibility | technology+version | owns data | status (Decided/Inferred/Proposed) | source
5. **Key flows** - 2-4 most important request/data flows as numbered steps
6. **Data** - stores, ownership, retention/classification where known
7. **Deployment and environments**
8. **Decisions** - table of ADRs (number, title, status, effect on this design) and decisions that have *no* ADR yet
9. **Well-architected assessment** - for each pillar a short table `Concern | How the design addresses it | Status | Gap/Risk | Recommendation`:
   - Operational excellence (deploy, observe, runbooks, IaC, CI/CD)
   - Security (identity, authN/Z, secrets, data protection, network, supply chain, compliance packs in the active profile)
   - Reliability (failure modes, retries/timeouts, backups, RTO/RPO, scaling, single points of failure)
   - Performance efficiency (hot paths, caching, data access patterns, load assumptions)
   - Cost optimization (main cost drivers, right-sizing, build-vs-buy)
   - Sustainability (utilisation, data lifecycle, region choice)
   Vendor-neutral wording; name cloud services only if an ADR or the stack chose that cloud. Rate each concern only from evidence; where there is none write `Not addressed` - do not invent assurances.
10. **Risks and trade-offs** - ranked, with the decision that created each
11. **Open questions for the reviewer** - numbered, each saying which choice is needed and the options; suggest `/zerovity:adr new "<title>"` for decisions worth recording
12. **Review notes** - empty heading (humans write here; preserved on refresh)

## 4. Draw the diagram

Write the spec to `.zerovity/architecture/diagram-spec.json` (create the directory), then generate the file so the XML is always valid:

```
node .zerovity/hooks/lib/drawio-build.cjs --spec .zerovity/architecture/diagram-spec.json --out docs/architecture/architecture.drawio
node .zerovity/hooks/lib/drawio-build.cjs --check docs/architecture/architecture.drawio
```

Spec shape (one page per view, 2-3 pages): `{"title": "...", "pages": [{"name": "System context", "layers": [{"id":"users","name":"Users","nodes":[{"id":"web","label":"Web app\n(React 18)","kind":"client"}]}], "edges": [{"from":"web","to":"gw","label":"HTTPS"}]}]}`

- Kinds: `client gateway service data queue external security observability`
- Pages: **System context** (actors, the system, external systems), **Containers** (components by layer: clients, edge, services, data, platform/observability), **Deployment** (environments/runtime) only if deployment is known
- Labels: name + technology + version on two lines. Dashed edges for async/optional. Mark Proposed components by suffixing the label with `(proposed)`
- Keep each layer to at most 6 nodes (split a layer if more); node ids unique per page

If the builder reports problems, fix the spec and rerun; never hand-edit the XML.

## 5. Finish

Emit done: `node .zerovity/hooks/lib/emit-event.cjs --agent zerovity-architect --type log --status done --title "Architecture document + draw.io diagram ready for review" --detail "<N> open questions" --source /zerovity:well-architected-soln`

Output to the user (short):
```
Architecture package ready for review
  docs/architecture/ARCHITECTURE.md        (<N> components, <N> ADRs used, <N> open questions)
  docs/architecture/architecture.drawio    (<N> pages) - open in app.diagrams.net
Inputs found: <list>   Missing: <list>
Conflicts: <list or none>
Next: review the open questions, record decisions with /zerovity:adr new, then /zerovity:learn-arch
```
Do not mark anything Accepted, create ADRs, or change the stack on the user's behalf.
</process>
