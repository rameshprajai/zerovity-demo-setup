---
name: zerovity:jira-setup
description: "Check and verify the Jira Cloud integration — validates ZEROVITY_JIRA_* configuration and runs a live connection test against the configured site/project."
argument-hint: "[--print-instructions]"
allowed-tools:
  - Read
  - Bash
---

<objective>
Verify that the Jira Cloud integration is configured correctly before any
command (`/zerovity:story`, `/zerovity:sprint`, `/zerovity:ship`,
`/zerovity:jira-story-loop`) tries to use it. This command itself never
prompts for or writes an API token — it only checks and reports.

**Relationship to `node scripts/jira-setup.js`:** that script is the actual
one-time setup wizard — it prompts for site URL/email/project/API token,
tests the connection, detects the project's default Agile board, and
persists config (`.env.zerovity` for credentials, `.planning/config.json`
for the non-secret `features.pm_tool` selection). This command is its
read-only companion.

**Canonical setup order for a fresh project:**
1. Install Zerovity into the project (`bin/install.js`).
2. `node scripts/jira-setup.js` — one-time wizard.
3. `/zerovity:new-project` — creates the `.planning/` scaffold
   `/zerovity:story`'s hand-off to `/zerovity:discuss-phase` depends on.
4. `/zerovity:sprint` / `/zerovity:story <KEY>`, then either the manual
   phase sequence or `/zerovity:jira-story-loop` for the autonomous path.

**Relationship to `/zerovity:story-loop`:** that older command drives Jira
via a user-configured MCP server instead of this REST client. It still
works standalone if invoked directly, but `/zerovity:story`, `/zerovity:sprint`,
and `/zerovity:ship` all route `PM_TOOL=jira` through this REST integration
now, not through MCP discovery.
</objective>

<preflight>
```bash
if [ ! -f .zerovity/integrations/jira/setup.js ]; then
  echo "[/zerovity:jira-setup] .zerovity/integrations/jira/ is missing — re-run the Zerovity installer."
  exit 0
fi
```
</preflight>

<arguments>
- `--print-instructions` — skip the connection test and just print the
  required configuration and where to create an API token.
</arguments>

<process>

## Step 1 — Connection test

```bash
node .zerovity/integrations/jira/setup.js
```

This prints one of:
- `[Zerovity] Not configured — missing: ZEROVITY_JIRA_SITE_URL, ...` (exit 1)
  — relay the setup instructions to the user, and stop here.
- `[Zerovity] Connection failed: <reason>` (exit 1) — common causes:
  - API token expired or revoked.
  - `ZEROVITY_JIRA_EMAIL` doesn't match the account the token belongs to.
  - `ZEROVITY_JIRA_PROJECT` must be the project **key** (e.g. `PROJ`), not
    its display name.
- `[Zerovity] Connected. site=... project=... (KEY)` followed by
  `[Zerovity] Authenticated as: <name> <email>` (exit 0) — success.

## Step 2 — Report to the user

On success, tell the user which site/project they're connected as which
identity, then give the correct next step:

```bash
if [ -f .planning/ROADMAP.md ]; then
  echo "Next: /zerovity:sprint (see current work) or /zerovity:story <KEY> (pull one into planning)."
else
  echo "Next: /zerovity:new-project first (one-time), then /zerovity:sprint or /zerovity:story <KEY>."
fi
```

On failure, print the required configuration and point at
`node scripts/jira-setup.js` (masked prompt) to fix it interactively:

```
ZEROVITY_JIRA_SITE_URL     e.g. https://your-company.atlassian.net
ZEROVITY_JIRA_EMAIL        the Atlassian account email tied to the token
ZEROVITY_JIRA_API_TOKEN    API token — https://id.atlassian.com/manage-profile/security/api-tokens
ZEROVITY_JIRA_PROJECT      project key, e.g. "PROJ"
```

Do NOT ask the user to paste their API token into the chat.
</process>

<safety>
- This command itself is read-only — it never writes an API token
  anywhere; it only reads whatever `node scripts/jira-setup.js` (or plain
  environment variables) already configured.
- Never echo the value of `ZEROVITY_JIRA_API_TOKEN` back to the user or
  into any emitted output, even partially.
</safety>
</output>
