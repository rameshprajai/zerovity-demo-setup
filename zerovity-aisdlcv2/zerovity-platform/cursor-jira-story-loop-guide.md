# Running the Zerovity Jira Story Loop from Cursor

Drive the full **`Jira story → PR → evidence → Jira Done`** cycle from Cursor
using Zerovity's built-in `/zerovity:jira-story-loop` command.

---

## One-time setup

```bash
# 1. Jira Cloud creds — email + API token
/zerovity:jira-setup
#   Prompts for JIRA_BASE_URL, ZEROVITY_JIRA_EMAIL, ZEROVITY_JIRA_API_TOKEN
#   Writes them to .env.zerovity (never committed)

# 2. Install the loop skill (if not already present in the repo)
/zerovity:plugin install zerovity-loop     # creates .zerovity/loop/PROCESS.md etc.

# 3. GitHub CLI, authenticated (needed for the PR step)
gh auth login
gh auth status

# 4. Confirm the Jira connection works
node .zerovity/integrations/jira/cli.js whoami
node .zerovity/integrations/jira/cli.js my-items --type "Story" --statuses "To Do,In Progress"
```

---

## Run it from Cursor

Cursor doesn't have a built-in `/loop` primitive like Claude Code — its "loop"
is **Agent mode iterating on one prompt until the task is done**. You use
Cursor's Agent mode as the shell, and the Zerovity slash command as the payload.

### The one command to type in Cursor's Composer (`Cmd/Ctrl+I` → Agent mode)

```
/zerovity:jira-story-loop --push --transition-to "Done"
```

That's it. That single invocation kicks off the whole
`story → PR → evidence → Jira Done` chain. Under the hood it will:

| Phase                | What happens                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pick story**       | `jira/cli.js my-items --type "Story" --statuses "To Do,In Progress"` → first assigned to you                                                            |
| **Materialise**      | Renders the Jira description (ADF → md) into `.zerovity/loop/story/REQUIREMENTS.md`                                                                     |
| **Bootstrap phases** | Splits acceptance criteria into phases on the loop dashboard                                                                                            |
| **Run PROCESS.md**   | Loops plan → build → verify with self-correction (up to `--max-improve-iterations`, default 5)                                                          |
| **Evidence**         | Screenshots → `.zerovity/loop/story/evidence/web/`, API captures → `evidence/api/`, test logs → `evidence/logs/`, and an `EVIDENCE_MANIFEST.md`         |
| **Commit**           | On branch `zerovity/<KEY>-<slug>`, with a message referencing the Jira key                                                                              |
| **Push + PR**        | `git push -u origin ...` then `gh pr create` with the Jira link + evidence paths in the body                                                            |
| **Jira close**       | `jira/cli.js comment <KEY>` with verdict + PR URL + evidence path, then `transition <KEY> "Done"`                                                       |

---

## Useful flag variants

```bash
# Pick a specific issue instead of the top of the queue
/zerovity:jira-story-loop --issue PROJ-123 --push

# Try it end-to-end but don't touch Jira (comment/transition are skipped)
/zerovity:jira-story-loop --push --dry-run-jira

# Include Bugs / Tasks, not only Stories
/zerovity:jira-story-loop --type "Bug"   --push
/zerovity:jira-story-loop --type "Task"  --push

# Longer self-correction budget for a gnarly story
/zerovity:jira-story-loop --push --max-improve-iterations 10

# Different final status name (some Jira workflows use "Closed" or "Resolved")
/zerovity:jira-story-loop --push --transition-to "Closed"
```

---

## Watching progress

The loop writes a live dashboard while running — Cursor's terminal will print a
URL like `http://127.0.0.1:<port>/`. Open it in a browser to see per-phase
status, iterations, blockers, and evidence links. A snapshot is also written to
`.zerovity/loop/snapshot.json` if you want to inspect it after the fact.

---

## If you want it fully hands-off

Cursor's **Background Agent** (Cursor Pro) is the closest thing to a scheduled
loop: create a Background Agent, paste `/zerovity:jira-story-loop --push` as
the prompt, and let it drain your Jira queue one story at a time — re-run it
(or put it on a cron / GitHub Action) whenever you want another story picked
up. There's no supported way inside Cursor itself to auto-repeat the command
after one story is finished, so either:

- **Re-invoke manually** after each PR merges, or
- **Run it from a cron/CI job** using the Zerovity CLI equivalent instead of
  the Cursor UI.

---

## Gotchas to know before you kick it off

1. **`.zerovity/loop/` must exist** in the repo (preflight check hard-stops
   otherwise). If missing, install the loop skill first.
2. **The API token identity must match the assignee** — Step 0 runs
   `jira/cli.js whoami` and warns if the token belongs to someone else.
3. **Evidence capture is best-effort** — Playwright/Cypress absent = no
   screenshots, no failure. The loop still finishes and still opens the PR.
4. **The Jira transition name is workflow-specific.** If your project uses
   "Complete" instead of "Done", pass `--transition-to "Complete"`. The
   command looks up valid transitions per issue with
   `jira/cli.js transitions <KEY>` before firing.
5. **Regulated profiles may forbid unattended Jira writes** — if you're on
   `pharma-regulated`, `finserv-sox`, or `insurance-hipaa`, the command will
   refuse the Jira-write step; use `--dry-run-jira` and close the ticket by
   hand.
