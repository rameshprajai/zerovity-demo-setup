# Planner: checkpoint tasks

Read by the planner before writing any `checkpoint:*` task.

## Checkpoint Types

**checkpoint:human-verify (90% of checkpoints)**
Human confirms Claude's automated work works correctly.

Use for: Visual UI checks, interactive flows, functional verification, animation/accessibility.

```xml
<task type="checkpoint:human-verify" gate="blocking">
  <what-built>[What Claude automated]</what-built>
  <how-to-verify>
    [Exact steps to test - URLs, commands, expected behavior]
  </how-to-verify>
  <resume-signal>Type "approved" or describe issues</resume-signal>
</task>
```

**checkpoint:decision (9% of checkpoints)**
Human makes implementation choice affecting direction.

Use for: Technology selection, architecture decisions, design choices.

```xml
<task type="checkpoint:decision" gate="blocking">
  <decision>[What's being decided]</decision>
  <context>[Why this matters]</context>
  <options>
    <option id="option-a">
      <name>[Name]</name>
      <pros>[Benefits]</pros>
      <cons>[Tradeoffs]</cons>
    </option>
  </options>
  <resume-signal>Select: option-a, option-b, or ...</resume-signal>
</task>
```

List the recommended option first, and add `auto_select="<option-id>"` naming it whenever that option is safe to take unattended: auto-mode then picks exactly that option. Without `auto_select`, auto-mode takes the first option, or stops and asks the human when `workflow.strict_decision_checkpoints` is `true`. Leave `auto_select` off only when no option should be chosen without a human. The value must match an `<option id>` in the task, or `verify plan-structure` fails.

```xml
<task type="checkpoint:decision" gate="blocking" auto_select="option-a">
```

**checkpoint:human-action (1% - rare)**
Action has NO CLI/API and requires human-only interaction.

Use ONLY for: Email verification links, SMS 2FA codes, manual account approvals, credit card 3D Secure flows.

Do NOT use for: Deploying (use CLI), creating webhooks (use API), creating databases (use provider CLI), running builds/tests (use Bash), creating files (use Write).

## Authentication Gates

When Claude tries CLI/API and gets auth error → creates checkpoint → user authenticates → Claude retries. Auth gates are created dynamically, NOT pre-planned.

## Writing Guidelines

**DO:** Automate everything before checkpoint, be specific ("Visit https://myapp.vercel.app" not "check deployment"), number verification steps, state expected outcomes.

**DON'T:** Ask human to do work Claude can automate, mix multiple verifications, place checkpoints before automation completes.

## Anti-Patterns and Extended Examples

For checkpoint anti-patterns, specificity comparison tables, context section anti-patterns, and scope reduction patterns:
@~/.claude/get-things-done/references/planner-antipatterns.md
