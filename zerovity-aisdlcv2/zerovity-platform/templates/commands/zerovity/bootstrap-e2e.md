---
name: zerovity:bootstrap-e2e
description: "Install the Playwright runtime (devDependency, Chromium, config, smoke spec, npm scripts). Idempotent; enables screenshot evidence in /zerovity:loop and story-loop."
argument-hint: "[--with-deps] [--browsers chromium,firefox,webkit] [--dry-run]"
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Glob
---

<objective>
Add Playwright to an already-installed Zerovity project so the loop
commands can capture UI screenshots as evidence. This is the same
scaffold the interactive installer offers when a frontend framework is
selected — this command exists so users can run it after the fact
without re-running `npx zerovity-platform`.

**When to use:** you accepted the Zerovity install without Playwright,
or `/zerovity:story-loop` warned that `playwright.config` is missing
and no UI screenshots can be produced.

**When NOT to use:** the project already has Playwright configured
(this command detects that and no-ops on the config/spec, but still
tries to install browsers — pass `--dry-run` to verify state only).
</objective>

<preflight>
Run in this order.

### 1. Confirm you're at the project root.

The command must run from the directory that owns `package.json`. If no
`package.json` is present, abort with a clear message — Playwright is a
Node.js tool and cannot be installed into a non-Node project via this
command.

```bash
if [ ! -f package.json ]; then
  echo "[/zerovity:bootstrap-e2e] no package.json in $(pwd) — nothing to install into."
  exit 1
fi
```

### 2. Detect existing Playwright.

```bash
# Config file present?
ls playwright.config.* 2>/dev/null

# Dep present?
node -e "const p=require('./package.json'); const d={...p.dependencies,...p.devDependencies}; console.log(d['@playwright/test']||'missing')"
```

If both are already present, print status and exit unless the user
explicitly passed `--with-deps` (which forces a browser reinstall — a
legitimate reason to re-run on CI images).
</preflight>

<arguments>
Parse `$ARGUMENTS` for:
- `--with-deps` — pass `--with-deps` to `playwright install`. On Linux this
  apt-installs the system libraries browsers need (requires root). Skip
  this on macOS / Windows.
- `--browsers <list>` — comma-separated: `chromium`, `firefox`, `webkit`.
  Default: `chromium` only (~140 MB). Adding all three ~= 400 MB.
- `--dry-run` — report what would happen; do not install or write files.
</arguments>

<process>

## Step 1 — Delegate to the Zerovity bootstrap helper

Shell out to `src/bootstrap-playwright.js` via a short Node one-liner.
This is the same helper the interactive installer uses, so behaviour is
consistent whether Playwright was added at install time or later.

```bash
node -e "
  const { installPlaywrightRuntime } = require('.zerovity/lib/bootstrap-playwright.js') /* if lib copied */
                                     || require('zerovity-platform/src/bootstrap-playwright.js');
  const result = installPlaywrightRuntime(process.cwd(), {
    browsers: ${BROWSERS_JSON},
    withDeps: ${WITH_DEPS_BOOL},
    skipInstall: ${DRY_RUN_BOOL},
  });
  console.log(JSON.stringify(result, null, 2));
" 2>&1 | tee .zerovity/loop/story/bootstrap-e2e.log
```

Notes:
- The require path fallback exists because Zerovity's platform install may
  or may not have vendored `bootstrap-playwright.js` into `.zerovity/lib/`.
  Whichever exists wins; both do the same thing.
- If neither can be resolved, print the exact npm/pnpm/yarn commands the
  user should run manually and exit non-zero — do NOT try to fetch the
  helper from the network.

## Step 2 — Verify the scaffold

After the helper returns, verify the pieces landed:

```bash
test -f playwright.config.ts || test -f playwright.config.js  # config
test -f tests/e2e/smoke.spec.ts || test -f tests/e2e/smoke.spec.js  # sample
node -e "const p=require('./package.json'); console.log(p.scripts.e2e || 'MISSING')"
grep -q 'test-results/' .gitignore
```

Report each check with a ✓ / ✗ and, if any failed, print the exact
command to fix it (e.g. `npm run e2e -- --update-snapshots` is NEVER
correct here — this is bootstrap, not a test run).

## Step 3 — Smoke-run the sample spec

Only if `--dry-run` was NOT passed:

```bash
npx playwright test --list         # confirm Playwright can discover the spec
```

Do NOT actually run the spec against a live server — the app may not be
started, and this command is scaffold-only. `--list` is a static check
that config + spec are wired up correctly.

## Step 4 — Print next steps

```
[/zerovity:bootstrap-e2e] Complete
  Package manager:  <npm|pnpm|yarn|bun>
  Config:           playwright.config.<ext>
  Sample spec:      tests/e2e/smoke.spec.<ext>
  Browsers:         <chromium>
  npm scripts:      e2e, e2e:ui, e2e:headed, e2e:report
  stack.json:       testing.e2e += "playwright"

Next steps:
  1. Start your dev server (e.g. npm run dev).
  2. Run:   npm run e2e
  3. View:  npm run e2e:report
```

</process>

<safety>
- **Never overwrite an existing `playwright.config.*`.** The helper
  detects and skips; log a warning and keep the user's config intact.
- **Never overwrite existing package.json scripts.** Each of `e2e`,
  `e2e:ui`, `e2e:headed`, `e2e:report` is added only if the key is
  absent. Preserve whatever the user already declared.
- **No `--no-verify`, no lockfile deletion.** If `npm install` fails,
  surface the error and stop — do not try to force through by removing
  `package-lock.json` or `node_modules`.
- **Never call `npx playwright install --with-deps` without root on
  Linux.** Detect and either add `sudo` (if interactive with a TTY) or
  print the exact command for the user to run and continue with a
  best-effort no-deps install.
</safety>
