# Secret-Scan Block

Every workflow that writes artefacts to disk before committing MUST run this scan.

## Bash form

```bash
grep -E '(sk-[a-zA-Z0-9]{20,}|sk_live_[a-zA-Z0-9]+|sk_test_[a-zA-Z0-9]+|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|glpat-[a-zA-Z0-9_-]+|AKIA[A-Z0-9]{16}|xox[baprs]-[a-zA-Z0-9-]+|-----BEGIN.*PRIVATE KEY|eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.)' \
  <files-to-scan> 2>/dev/null \
  && SECRETS_FOUND=true || SECRETS_FOUND=false
```

## When triggered

If `SECRETS_FOUND=true`, pause with:

```
⚠️  SECURITY ALERT: Potential secrets detected in workflow output.

Found patterns that look like API keys or tokens in:
[grep output]

This would expose credentials if committed.

Action required:
1. Review the flagged content above
2. If these are real secrets, they must be removed before committing
3. Consider adding sensitive files to Claude Code "Deny" permissions

Pausing before commit. Reply "safe to proceed" if the flagged content is not sensitive, or edit the files first.
```

Wait for explicit "safe to proceed" before continuing.

## Patterns covered

- OpenAI API keys (`sk-…`)
- Stripe live/test keys (`sk_live_…`, `sk_test_…`)
- GitHub personal / organization tokens (`ghp_…`, `gho_…`, `glpat-…`)
- AWS access keys (`AKIA…`)
- Slack tokens (`xoxb-…`, `xoxa-…`, etc.)
- PEM private keys (`-----BEGIN…PRIVATE KEY`)
- JWT tokens (`eyJ…eyJ…`)

## Windows PowerShell equivalent

```powershell
$hits = Select-String -Path <files> -Pattern 'sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|AKIA[A-Z0-9]{16}|-----BEGIN.*PRIVATE KEY|eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.' -List
if ($hits) { $secretsFound = $true } else { $secretsFound = $false }
```

## Related

- `templates/hooks/zerovity/secret-scanner.js` — runs the same patterns as a PreToolUse hook on Write/Edit operations
