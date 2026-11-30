# Zerovity Engine Tool — Init Context and Shell Portability

Every workflow starts by loading an init context via `node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query init.<workflow-name>`. Large payloads are returned in full: the tool resolves its own `@file:` indirection, so no dereference step is needed.

## Canonical invocation

```bash
INIT=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query init.<workflow-name>)
```

## Loading agent-skill references

Every workflow that spawns an agent should also load that agent's skill references so they can be passed through in the agent prompt:

```bash
AGENT_SKILLS_<AGENT>=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query agent-skills <agent-name> 2>/dev/null)
```

The returned block is a small `<agent_skills>…</agent_skills>` fragment — a list of `@path/SKILL.md` pointers, never full skill content.

## Standard init fields

Every `init.*` payload includes:

- `date` — YYYY-MM-DD (use for `[YYYY-MM-DD]` template placeholders; NEVER guess)
- `timestamp` — ISO-8601
- `subagent_timeout` — milliseconds (default 300000); configurable via `.planning/config.json → workflow.subagent_timeout`
- `commit_docs` — boolean, whether the workflow should commit its outputs
- `parallelization` — hint for how many concurrent agents this platform can support

Workflow-specific fields are documented in each workflow's `init_context` step.

## Portable tool flags

Prefer these over shell constructs — they behave the same in every shell:

| Need | Use | Not |
|------|-----|-----|
| A config value with a fallback | `query config-get <key> --default "<value>"` | `2>/dev/null \|\| echo "<value>"` |
| A string value without JSON quotes | `--raw` | `\| jq -r '.'` |
| One field of a JSON result | `--pick <field>` (dot paths and `arr[-1]` work) | `\| jq -r '.<field>'` |
| Run against another directory | `--cwd <path>` | `cd <path> && …` |

## Shell portability

Workflow snippets are written in bash. They describe WHAT to run and what to do with the result; they are not scripts to paste. When your shell tool is PowerShell (Windows without bash), or a snippet fails to parse, translate it instead of retrying it:

- **Engine tool calls run unchanged.** `node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query …` is valid in bash and PowerShell (`$HOME` exists in both). Run one call per command and read its output.
- **`VAR=$(command)`** means "run the command and remember its output as VAR". In PowerShell: `$VAR = command`.
- **`command 2>/dev/null`** means "ignore error output". **`A || B`** means "if A fails, do B"; **`A && B`** means "do B only if A succeeded". PowerShell 5.1 has neither operator: run A, check the result, then run B.
- **`[[ … ]]`, `if … fi`, `for … done`** are decisions and loops. Make the decision yourself from the values you already have, or use `if (…) { … }` / `foreach`.
- **`ls`, `cat`, `grep`, `sed`, `head`, `wc`, `find`** on project files: use your file tools (read, search, glob) instead of a shell pipeline. They are faster and work everywhere.
- **`mkdir -p`, `cp`, `rm`, `mktemp`**: use `New-Item -ItemType Directory -Force`, `Copy-Item`, `Remove-Item`, `New-TemporaryFile`.
- **`$ARGUMENTS =~ --flag`**: check whether the flag is present in the arguments you were given.

Never skip a step because its snippet is bash-only: do what the snippet describes.
