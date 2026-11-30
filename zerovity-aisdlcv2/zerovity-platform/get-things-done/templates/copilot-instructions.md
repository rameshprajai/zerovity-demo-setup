# Instructions for Zerovity

- Use the get-things-done skill when the user asks for Zerovity or uses a `zerovity-*` command.
- Treat `/zerovity:...` or `zerovity-...` as command invocations and load the matching file from `.github/skills/zerovity:*`.
- When a command says to spawn a subagent, prefer a matching custom agent from `.github/agents`.
- Do not apply Zerovity workflows unless the user explicitly asks for them.
- After completing any `zerovity-*` command (or any deliverable it triggers: feature, bug fix, tests, docs, etc.), ALWAYS: (1) offer the user the next step by prompting via `ask_user`; repeat this feedback loop until the user explicitly indicates they are done.
