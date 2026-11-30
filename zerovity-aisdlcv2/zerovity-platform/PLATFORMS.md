# Platform support

Zerovity installs into nine tools. This page states, per tool, **exactly what is written, what is
enforced, and how it was verified** - so "supported" has a precise meaning.

The layout of every platform is data: `src/platform-descriptors.json`. The installers, the path
rewriter, `verify-install` and the tests all read it, so they cannot drift apart.

## What each tool gets

| Tool | Instructions it reads | Skills | Agents | Commands | Hooks that run |
|---|---|---|---|---|---|
| **Claude Code** | `CLAUDE.md` | `.claude/skills/<n>/SKILL.md` | `.claude/agents/zerovity-*.md` | `.claude/commands/zerovity/` (`/zerovity:*`) | `settings.json`: session start/end, audit, secret scan, invariants, graph impact |
| **Cursor** | `AGENTS.md`, `.cursor/rules/` | `.cursor/skills/<n>/SKILL.md` | `.cursor/agents/zerovity-*.md` | `.cursor/commands/zerovity/` | `.cursor/hooks.json` -> adapter: context, secret scan, invariants, graph |
| **VS Code + Copilot** | `.github/copilot-instructions.md`, `AGENTS.md` | `.github/skills/<n>/SKILL.md` | `.github/agents/zerovity-*.agent.md` | `.github/prompts/zerovity-*.prompt.md` | none (git pre-commit secret scan) |
| **Copilot CLI** | `.github/copilot-instructions.md`, `AGENTS.md` | `.github/skills/<n>/SKILL.md` | `.github/agents/zerovity-*.agent.md` | skills named `zerovity-<cmd>` | none (git pre-commit secret scan) |
| **Codex** | `AGENTS.md` | `.agents/skills/<n>/SKILL.md` | `.codex/agents/zerovity-*.toml` | skills named `zerovity-<cmd>` | none (git pre-commit secret scan) |
| **OpenCode** | `AGENTS.md` | `.opencode/skills/<n>/SKILL.md` | `.opencode/agents/zerovity-*.md` | `.opencode/commands/zerovity-*.md` | `.opencode/plugins/zerovity.js`: secret scan, invariants, graph |
| **Gemini CLI** | `GEMINI.md` -> `AGENTS.md` | `.gemini/skills/<n>/SKILL.md` | `.gemini/agents/zerovity-*.md` | skills named `zerovity-<cmd>` | none (git pre-commit secret scan) |
| **Antigravity** | `GEMINI.md` -> `AGENTS.md` | `.agents/skills/<n>/SKILL.md` | `.agents/agents/zerovity-*.md` | skills named `zerovity-<cmd>` | none (git pre-commit secret scan) |
| **Kiro** | `AGENTS.md`, `.kiro/steering/` | `.kiro/skills/<n>/SKILL.md` | `.kiro/agents/` (md + json) | `.kiro/skills/zerovity-*` | `.kiro/hooks/*.kiro.hook` -> hook-runner |

Notes

- Gemini CLI has been superseded by Antigravity CLI; Zerovity still installs for it, but prefer `--antigravity`.
- Every platform gets the same two kinds of agent: the **workflow agents** the commands spawn by
  name (`zerovity-planner`, `-executor`, `-verifier`, ...) and the stack-selected **specialists**
  (`architect`, `tdd-guide`, ...). The three specialists whose names collide with a workflow agent
  (`planner`, `code-reviewer`, `dependency-analyzer`) install as `zerovity-ent-<name>`.
- Codex has no project-level command files and Copilot CLI has no prompt files, so `/zerovity`
  commands are surfaced as skills there. `.codex/config.toml` and `opencode.json` are the user's
  files and are not written.

## What is enforced where

| Check | Claude | Cursor | OpenCode | Kiro | VS Code / Copilot CLI / Codex / Gemini / Antigravity |
|---|---|---|---|---|---|
| Secret in a written file | blocked before the write | blocked before the write | blocked before the write | scan after edit | blocked at **commit** (pre-commit hook) |
| Invariant catalog | blocked after the edit (error severity) | reported after the edit | blocked after the edit | reported after edit | agent is instructed to run it; `/zerovity:invariant-check` |
| Blast-radius hint | after edit | after edit | after edit | on agent stop (graph refresh) | `graph-query.cjs impact <file>` per the instructions |
| Knowledge graph refresh | session end + post-commit | agent stop + post-commit | session idle + post-commit | agent stop + post-commit | post-commit |

Bypass a single commit-time secret scan with `ZEROVITY_SKIP_HOOKS=1 git commit ...`.

## How this is verified

Automated (`npm test`, 29 suites, runs in a throw-away HOME):

- `platform-contract.test.js` - installs **all nine** tools and asserts the contract: skills are
  `<name>/SKILL.md` directories with matching frontmatter; every workflow agent is registered under
  its own id in the tool's native format (Codex TOML, `.agent.md`, frontmatter name = id); the
  instruction files the tool reads exist; hooks are wired to scripts that exist; the user's own
  `CLAUDE.md` / `AGENTS.md` / `GEMINI.md` survive; re-installing changes nothing; layouts written
  by older versions are cleaned up.
- `hook-command.test.js` - the hook command runs from subdirectories, odd paths, no-Zerovity
  projects and global installs, in cmd.exe and PowerShell (Windows) or sh.
- `esm-project.test.js` - hooks, the graph builder and `hook-runner` work in a project whose
  package.json says `"type": "module"`.
- `cursor-hook.test.js`, `opencode-plugin.test.js` - the Cursor adapter and the OpenCode plugin
  against the real hook scripts.
- `uninstall.test.js` - uninstall removes only what Zerovity wrote.

`bin/install.js` runs the same contract (`verifyInstall`) after every install.

**Not verified automatically:** the tools themselves are not run in CI. The layouts follow each
tool's documented discovery rules, but a tool can change them. Two places depend on a tool's hook
protocol rather than a file layout and deserve a live check: Cursor's `preToolUse` reply (the
adapter sends the deny in several spellings because the schema has changed between releases) and
OpenCode's plugin events. Quick live checks after an install:

| Tool | Look for |
|---|---|
| Claude Code | `/agents` lists `zerovity-executor`; `/hooks` shows the SessionStart/PreToolUse entries |
| Cursor | Settings -> Hooks lists four `cursor-hook.js` entries; the `/` menu shows `zerovity` commands |
| VS Code | Chat -> agents picker lists `zerovity-*`; `/zerovity-new-project` prompt appears |
| Copilot CLI | `/agent` lists `zerovity-*`; `/skills` lists `zerovity-new-project` |
| Codex | `/skills` lists `zerovity-new-project`; custom agents include `zerovity-executor` |
| OpenCode | `/zerovity-new-project` is offered; writing a fake `AKIA...` key is refused |
| Gemini / Antigravity | skills list shows `zerovity-new-project`; `GEMINI.md` is loaded |
| Kiro | `/` shows the skills; Agent Hooks panel lists the `zerovity-*` hooks |

## Installing and removing

```bash
node bin/install.js --cursor --local --profile default --frontend react@18 --yes     # scripted, no prompts
node bin/install.js --codex --opencode --local --profile default --yes
node bin/install.js --uninstall --claude --yes          # removes only what Zerovity wrote
node bin/install.js --uninstall --claude --purge --yes  # also deletes invariants / knowledge / models.json
```

- Scripted runs (platform + scope + profile given, or `--yes`) never prompt.
- Instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `copilot-instructions.md`) are edited
  through a marker block (`<!-- zerovity:begin -->` ... `<!-- zerovity:end -->`); your content
  outside it is never changed, and uninstall removes only the block.
- The third-party Understand-Anything plugin is **opt-in**: `--with-understand-anything`
  (`ZEROVITY_UA_REF` pins a tag/commit; the fetched commit is printed).
- Upgrading from an older Zerovity removes the layouts it used to write (flat `<skill>.md`,
  `.github/copilot/`, `.codex/commands`, `.agent/`, `.gemini/config.json`, ...) - only files it generated.
