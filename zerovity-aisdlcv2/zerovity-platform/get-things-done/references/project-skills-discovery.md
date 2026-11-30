# Project Skills Discovery

Project skills hold the stack's rules (language patterns, testing, API design, security). Apply the ones that fit the task; do not read them all.

**Steps (shared across all Zerovity agents):**
1. Find the skills directory: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, `.opencode/skills/`, `.gemini/skills/`, `.kiro/skills/` - use whichever exists; if none, skip.
2. Read `.zerovity/stack.json` (languages, frameworks, test tools) and list skill names with their one-line descriptions only - e.g. `grep -m1 "^description:" <dir>/*/SKILL.md`. Do not open full files yet.
3. Pick **at most 5** skills that match BOTH the stack and what this task does. Typical matches: language patterns (python-patterns, typescript...), testing (python-testing, tdd-workflow), API work (api-design, backend-patterns), auth/input/secrets (security-review), finishing a plan (verification-loop).
4. Read the `SKILL.md` of each chosen skill (this is what the dashboard records as "skill used"). Load a skill's `rules/*.md` only when the task needs that rule.
5. Do NOT load full `AGENTS.md` files - they are large (100KB+).
6. If your tool cannot record file reads (not Claude Code), report each skill you apply: `node .zerovity/hooks/lib/emit-event.cjs --agent <your agent> --type skill --skill <name> --title "skill · <name>"`.
7. Say in one line which skills you applied (`Skills applied: python-testing, api-design`). If none fit, say so.

**Application** - how to apply the loaded rules depends on the calling agent:
- Planners account for project skill patterns and conventions in the plan (name the skills the plan relies on in each task's notes, so executors load the same ones).
- Executors follow skill rules relevant to the task being implemented, before writing code for it.
- Researchers ensure research output accounts for project skill patterns.
- Verifiers apply skill rules when scanning for anti-patterns and verifying quality.
- Debuggers follow skill rules relevant to the bug being investigated and the fix being applied.

When a workflow runs a plan inline instead of spawning the executor agent, the same steps apply to whoever executes it.

The caller's agent file should specify which application applies.
