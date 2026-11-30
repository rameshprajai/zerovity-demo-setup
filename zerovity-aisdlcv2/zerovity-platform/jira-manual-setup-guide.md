# Manual Jira Setup for Zerovity (Windows-friendly)

Use this when the interactive wizard (`node scripts/jira-setup.js`) can't
capture your API token because Windows `cmd.exe` / PowerShell mangles pasted
input into the masked prompt (only one `*` appears per paste).

You create the two config files by hand — same end result as the wizard.

---

## File 1 — `.env.zerovity` (required, credentials)

Path: `<project-root>\.env.zerovity` (e.g. `c:\aisdlcdemo\.env.zerovity`)

```
ZEROVITY_JIRA_SITE_URL=https://your-company.atlassian.net
ZEROVITY_JIRA_EMAIL=you@your-company.com
ZEROVITY_JIRA_API_TOKEN=paste-full-token-here
ZEROVITY_JIRA_PROJECT=PROJ
```

Rules:

- **No quotes** around any value (`KEY=value`, not `KEY="value"`).
- **No trailing spaces** after the token — very easy to introduce, breaks
  auth silently.
- `SITE_URL` = just the host, no trailing slash, no `/rest/api/...`.
- `PROJECT` = the **project key** (`PROJ`, `ABC`), not the display name.
- `EMAIL` = the Atlassian account that **owns** that specific API token.
- Get / rotate tokens at
  https://id.atlassian.com/manage-profile/security/api-tokens.

Use Notepad, VS Code, or Cursor to create it — anything **but** a masked-input
terminal.

---

## File 2 — `.planning\config.json` (optional, routing)

Only needed if you want `/zerovity:story`, `/zerovity:sprint`, and
`/zerovity:ship` to route to Jira. **Skip this if you're only running
`/zerovity:jira-story-loop` and direct `cli.js` commands** — they read env
vars directly and don't need this file.

Path: `<project-root>\.planning\config.json`

```json
{
  "features": {
    "pm_tool": "jira"
  }
}
```

Merge into the existing `.planning/config.json` if one already exists — don't
overwrite unrelated keys.

---

## Verify

```powershell
# Confirm the env file is being loaded
node .zerovity\integrations\jira\setup.js
# Expect:
#   [Zerovity] Connected. site=... project=PROJ (KEY)
#   [Zerovity] Authenticated as: <Your Name> <you@your-company.com>

node .zerovity\integrations\jira\cli.js whoami
node .zerovity\integrations\jira\cli.js my-items --type "Story"
```

---

## If it still complains about missing env vars after creating the file

The loader looks for `.env.zerovity` in the **current working directory**.
Check all four:

1. You created it at `<project-root>\.env.zerovity` — NOT under
   `zerovity-platform\`, NOT in your home dir.
2. You're running the `node` command from that same project root —
   check with `cd` in PowerShell or `echo %CD%` in cmd.
3. File encoding is **UTF-8 without BOM** or plain ASCII. PowerShell's
   `Out-File` defaults to UTF-16 which the loader can't parse — if that's how
   you saved it, re-save from Notepad as `Save As → Encoding: UTF-8`.
4. It's called exactly `.env.zerovity` — not `.env.zerovity.txt` (Notepad's
   sneaky default). Verify with:
   ```cmd
   dir /a .env.zerovity
   ```

---

## Add to `.gitignore` before your next commit

```powershell
Add-Content .gitignore ".env.zerovity"
```

Or in `cmd`:

```cmd
echo .env.zerovity>> .gitignore
```

---

## Why the wizard fails on Windows

`scripts\jira-setup.js` uses Node's `readline` with output muted so the token
doesn't echo. On `cmd.exe` (and often PowerShell), pasted input into a muted
readline stream isn't delivered as a single chunk — the terminal drops or
buffers most characters and only registers one keystroke event, which is why
you see a single `*`. Manual file creation sidesteps the readline path
entirely.

Alternative terminals that usually work:

- **Git Bash** (`bash.exe` shipped with Git for Windows)
- **Windows Terminal** with the "Ubuntu (WSL)" profile
- **VS Code / Cursor integrated terminal** set to Git Bash or WSL

If you'd rather retry the wizard in one of those, do:

```bash
node scripts/jira-setup.js
```

Otherwise, this manual file approach is the reliable path.
