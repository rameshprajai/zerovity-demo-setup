<purpose>
List all Zerovity workspaces found in ~/zerovity-workspaces/ with their status.
</purpose>

<required_reading>
Read all files referenced by the invoking prompt's execution_context before starting.
</required_reading>

<process>

## 1. Setup

```bash
INIT=$(node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query init.list-workspaces)
```

Parse JSON for: `workspace_base`, `workspaces`, `workspace_count`.

## 2. Display

**If `workspace_count` is 0:**

```
No workspaces found in ~/zerovity-workspaces/

Create one with:
  /zerovity:new-workspace --name my-workspace --repos repo1,repo2
```

Done.

**If workspaces exist:**

Display a table:

```
Zerovity Workspaces (~/zerovity-workspaces/)

| Name | Repos | Strategy | Zerovity Project |
|------|-------|----------|-------------|
| feature-a | 3 | worktree | Yes |
| feature-b | 2 | clone | No |

Manage:
  cd ~/zerovity-workspaces/<name>     # Enter a workspace
  /zerovity:remove-workspace <name>   # Remove a workspace
```

For each workspace, show:
- **Name** — directory name
- **Repos** — count from init data
- **Strategy** — from WORKSPACE.md
- **Zerovity Project** — whether `.planning/PROJECT.md` exists (Yes/No)

</process>
