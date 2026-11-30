---
name: zerovity:set-profile
description: Switch model profile for Zerovity agents (quality/balanced/budget/inherit)
argument-hint: <profile (quality|balanced|budget|inherit)>
model: haiku
allowed-tools:
  - Bash
---

Show the following output to the user verbatim, with no extra commentary:

!`node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" config-set-model-profile $ARGUMENTS --raw`
