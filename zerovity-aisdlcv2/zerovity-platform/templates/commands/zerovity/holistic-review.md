---
name: zerovity:holistic-review
description: Run the Zerovity holistic PR reviewer via GitHub Copilot CLI — fuses stack.json + docs/ + diff and posts inline review comments on a PR
argument-hint: "[--pr N] [--base main] [--dry-run] [--files file1,file2,...]"
allowed-tools:
  - Read
  - Bash
  - Glob
  - Grep
---

<objective>
Trigger the **holistic-reviewer** agent against a pull request from any Copilot-CLI
capable environment. The reviewer reads:

1. `.zerovity/stack.json` — pinned tech-stack versions
2. `docs/**/*.md` and `docs/**/*.mdx` — enterprise standards, ADRs, policies
3. The unified diff for the target PR

…fuses those three lenses (stack-fit + industry best practices + enterprise standards)
and posts **inline PR review comments** via `gh api`, then submits one PR review with
a verdict of `approve`, `comment`, or `request_changes`.

Everything runs through `@github/copilot` — no external LLM API keys.
</objective>

<context>
Arguments parsed from `$ARGUMENTS`:

- `--pr N`         — PR number to review. Default: current branch's open PR (via `gh pr view --json number`).
- `--base BRANCH`  — Base branch for the diff. Default: PR's base branch, else `main`.
- `--files a,b,c`  — Restrict review to these paths. Default: every file in the diff.
- `--dry-run`      — Prep inputs and print the prompt; do not invoke Copilot CLI.

Preconditions:
- `gh` authenticated with a token that has Copilot access on the repo/org.
- `@github/copilot` installed globally (`npm i -g @github/copilot`), or the
  installer will bootstrap it in the CI runner.
- Plugin installed: `/zerovity:plugin install holistic-review`.
</context>

<process>

1. **Resolve PR context**
   - If `--pr` provided, use it. Otherwise: `gh pr view --json number,baseRefName,headRefName,author -q .`
   - Fail early with a clear message if there is no open PR for the current branch.

2. **Prep inputs** (mirror the GitHub Actions workflow so local == CI behaviour):
   - `mkdir -p .zerovity-review`
   - `git fetch origin "$BASE" --depth=1`
   - `git diff "origin/$BASE...HEAD" > .zerovity-review/pr.diff`
   - `git diff --name-only "origin/$BASE...HEAD" > .zerovity-review/changed-files.txt`
   - If `--files` is set, filter changed-files.txt to those paths.
   - Copy `.zerovity/stack.json` → `.zerovity-review/stack.json` (empty object if missing; note in verdict).
   - Concatenate `docs/**/*.md,*.mdx` → `.zerovity-review/enterprise-docs.txt`, capped at 200 KB.

3. **Locate agent card** — prefer `.github/copilot/agents/holistic-reviewer.md`, then
   `.zerovity/plugins/holistic-review/agent.md`. If neither exists, tell the user
   to run `/zerovity:plugin install holistic-review` and stop.

4. **Build prompt** identical to the workflow (`.zerovity-review/prompt.md`). The
   prompt instructs Copilot to (a) POST inline comments via
   `gh api /repos/OWNER/REPO/pulls/N/reviews` and (b) write
   `.zerovity-review/verdict.json` matching the agent's schema.

5. **Dry run gate** — if `--dry-run`, print the prepped file sizes + prompt path
   and exit without calling `copilot`.

6. **Invoke Copilot CLI** headlessly:
   ```
   copilot \
     --prompt-file .zerovity-review/prompt.md \
     --allow-tool 'shell(gh:*)' \
     --allow-tool 'shell(git:*)' \
     --allow-tool 'shell(cat:*)' \
     --allow-tool 'shell(head:*)' \
     --allow-tool 'shell(grep:*)' \
     --allow-tool 'shell(jq:*)' \
     --deny-tool 'edit' \
     --deny-tool 'write_file' \
     --log-level info
   ```

7. **Report locally** — parse `.zerovity-review/verdict.json` and print:
   - Verdict (`approve` / `comment` / `request_changes`)
   - Findings count broken down by severity
   - Enterprise docs consulted
   - Link to the posted PR review (`gh pr view $PR --json reviews -q ...`)

8. **Exit code** — non-zero if verdict is `request_changes`, so this command
   composes with other Zerovity workflow gates.

</process>

<output-format>
```
Zerovity Holistic Review — PR #<N>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Stack:    react@19 · typescript@20 · postgres@16
Docs:     12 files consulted from docs/ (204 KB capped)
Diff:     28 files changed, 1,412 additions, 203 deletions

Verdict:  request_changes
Findings: 7 (2 blocker, 3 major, 2 minor)

Enterprise refs:
  - docs/standards/api-versioning.md#breaking-changes
  - docs/adr/0007-database-access.md

Inline comments posted: 7   →  https://github.com/<owner>/<repo>/pull/<N>#pullrequestreview-<id>
```
</output-format>
