---
name: zerovity:ado-setup
description: "Check and verify the Azure DevOps (ADO) integration — validates ZEROVITY_ADO_* environment variables and runs a live connection test against the configured organization/project."
argument-hint: "[--print-instructions]"
allowed-tools:
  - Read
  - Bash
---

<objective>
Verify that the Azure DevOps integration is configured correctly before any
command (`/zerovity:story`, `/zerovity:sprint`, `/zerovity:ado-story-loop`)
tries to use it. This command itself never prompts for or writes a Personal
Access Token — it only checks and reports.

**Relationship to `node scripts/ado-setup.js`:** that script is the actual
one-time setup wizard — it prompts for org/project/PAT, tests the
connection, detects the process template + team, and persists config
(`.env.zerovity` for credentials, `.planning/config.json` for the
non-secret `features.pm_tool` selection). This command is its read-only
companion: run it any time afterward to re-check the connection without
re-running the wizard.

**Canonical setup order for a fresh project:**
1. Install Zerovity into the project (`bin/install.js`).
2. `node scripts/ado-setup.js` — one-time wizard (org/project/PAT, tests
   connection, writes config).
3. `/zerovity:new-project` — creates the `.planning/` scaffold
   (`/zerovity:story`'s hand-off to `/zerovity:discuss-phase` depends on
   `ROADMAP.md` existing).
4. `/zerovity:sprint` / `/zerovity:story <ID>`, then either the manual
   `discuss-phase → plan-phase → execute-phase → verify-work → ship`
   sequence or `/zerovity:ado-story-loop` for the autonomous path — both
   work the same way once steps 1–3 are done.

**When to use this specific command:** the user asks to "check my ADO
connection", or any of the commands above fails with a missing-config or
connection error and you need to diagnose which.
</objective>

<preflight>
Confirm the integration library was installed:

```bash
if [ ! -f .zerovity/integrations/ado/setup.js ]; then
  echo "[/zerovity:ado-setup] .zerovity/integrations/ado/ is missing — re-run the Zerovity installer (it lays this down for every platform)."
  exit 0
fi
```
</preflight>

<arguments>
- `--print-instructions` — skip the connection test and just print the
  required environment variables and where to create a PAT.
</arguments>

<process>

## Step 1 — Env var check + connection test

```bash
node .zerovity/integrations/ado/setup.js
```

This prints one of:
- `[Zerovity] Not configured — missing: ZEROVITY_ADO_ORG_URL, ...` (exit 1)
  and setup instructions — relay them to the user verbatim, and stop here.
- `[Zerovity] Connection failed: <reason>` (exit 1) — the env vars are set
  but the PAT/org/project combination doesn't work. Common causes to
  mention to the user:
  - PAT expired or missing the **Work Items (Read & Write)** scope.
  - `ZEROVITY_ADO_ORG_URL` should be the org root (e.g.
    `https://dev.azure.com/my-org`), not a project or collection URL.
  - `ZEROVITY_ADO_PROJECT` must match the project's exact display name
    (case-sensitive), not its abbreviation.
- `[Zerovity] Connected. org=... project=... (id=...)` followed by
  `[Zerovity] Authenticated as: <name> <email>` (exit 0) — success.

## Step 2 — Report to the user

On success, tell the user which org/project they're connected as which
identity. Then check whether the project scaffold exists yet, and give the
*correct* next step rather than always pointing at `/zerovity:sprint`:

```bash
if [ -f .planning/ROADMAP.md ]; then
  echo "Next: /zerovity:sprint (see current work) or /zerovity:story <ID> (pull one into planning)."
else
  echo "Next: /zerovity:new-project first (one-time — creates the project scaffold /zerovity:story depends on), then /zerovity:sprint or /zerovity:story <ID>."
fi
```

On failure, print the exact environment variables still needed (or point at
`node scripts/ado-setup.js` to run the interactive wizard instead of setting
them by hand):

```
ZEROVITY_ADO_ORG_URL       e.g. https://dev.azure.com/your-org
ZEROVITY_ADO_PROJECT       e.g. "Your Project Name"
ZEROVITY_ADO_PAT           Personal Access Token — scope: Work Items (Read & Write)
```

Do NOT ask the user to paste their PAT into the chat. Direct them to
`node scripts/ado-setup.js` (masked prompt) or their shell/CI secret store,
and to create the token at `https://dev.azure.com/{org}/_usersSettings/tokens`.
</process>

<safety>
- This command itself is read-only — it never writes a PAT anywhere; it
  only reads whatever `node scripts/ado-setup.js` (or plain environment
  variables) already configured.
- Never echo the value of `ZEROVITY_ADO_PAT` back to the user or into any
  emitted output, even partially.
</safety>
</output>
