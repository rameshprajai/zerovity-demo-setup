---
name: zerovity:models
description: "Show or change which model each Zerovity agent uses (profiles, per-agent overrides, fallback chain) to control cost and speed"
argument-hint: "[show | profile <quality|balanced|budget|inherit> | set <agent> <model|default> | resolve <agent>]"
allowed-tools:
  - Read
  - Bash
---

<objective>
Control which model each Zerovity agent runs on, and what happens when that model
is unavailable. Configuration lives in `.zerovity/models.json`; changes are applied
to the installed agent files immediately (no reinstall).
</objective>

<process>
All commands run from the project root. Use `$ARGUMENTS` to pick one:

- **show** (default) — current profile, every agent's class and its fallback chain:
  `node .zerovity/hooks/lib/models.cjs show`
- **profile `<name>`** — switch every agent at once:
  `node .zerovity/hooks/lib/models.cjs set-profile <name>`
- **set `<agent> <model>`** — pin one agent (`opus`, `sonnet`, `haiku`, `inherit`, or a model id); `default` clears the pin:
  `node .zerovity/hooks/lib/models.cjs set <agent> <model>`
- **resolve `<agent>`** — the model an agent will use, plus its full fallback chain:
  `node .zerovity/hooks/lib/models.cjs resolve <agent>`

Report the JSON result in plain language and say how many agent files were updated.

## Profiles

| Profile | reasoning agents (planner, architect, security…) | standard (reviewers, builders) | fast (docs, dependency checks) |
|---|---|---|---|
| `quality` | opus | opus | sonnet |
| `balanced` (default) | your session model | sonnet | haiku |
| `budget` | sonnet | sonnet | haiku |
| `inherit` | session model | session model | session model |

`inherit` means "use whatever model the session is using". The default keeps
planning on the session model so a plan without access to a given model never
breaks, and moves routine work to cheaper models.

## When a model is unavailable

If a delegated agent fails because its model is missing, blocked or rate limited,
ask for the next model in its chain and retry once with it:

`node .zerovity/hooks/lib/models.cjs next <agent> <failedModel>`

The chain always ends in `inherit`. To retry a *poor result* on a stronger model
(only when `escalation.enabled` is true in `.zerovity/models.json`):

`node .zerovity/hooks/lib/models.cjs next <agent> <model> --reason quality`

## Other tools

Claude Code uses the aliases directly. For Kiro or OpenCode, add the tool's model
ids under `platformModels` in `.zerovity/models.json`, for example
`"kiro": { "sonnet": "<kiro-model-id>" }`, then run
`node .zerovity/hooks/lib/models.cjs render`. Tools with no mapping stay on their
own default model.
</process>
