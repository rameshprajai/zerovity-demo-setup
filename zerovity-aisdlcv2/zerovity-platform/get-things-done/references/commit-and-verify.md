# Commit & Verify Block

Every workflow that produces file deliverables ends with the same shape: verify outputs → scan for secrets → commit → offer next steps.

## Verify

```bash
ls -la <output-dir>/
wc -l <output-dir>/*.md
```

Checklist (workflow-specific caps apply):
- All expected files exist
- No empty files (workflow declares minimum lines per file)
- Any intermediate artefacts explicitly kept or deleted per the workflow contract

## Scan

See `@references/secret-scan-block.md`. Wait for user "safe to proceed" if hits found.

## Commit

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query commit "<conventional commit message>" <files-or-glob>
```

The SDK handles staging, commit message formatting, and non-verify hooks. Do NOT bypass with `git commit --no-verify` unless the user explicitly asks.

## Offer next

See `@references/offer-next-format.md` for the canonical "▶ Next Up" template.

---

Full example (map-codebase):

```bash
# Verify
ls -la .planning/codebase/
wc -l .planning/codebase/*.md

# Scan
# ... see @references/secret-scan-block.md ...

# Commit
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query commit "docs: map existing codebase" .planning/codebase/*.md

# Offer next
# ... see @references/offer-next-format.md ...
```
