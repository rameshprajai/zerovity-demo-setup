#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

// ── Module imports ─────────────────────────────────────────────────────────────
const { detectPlatforms } = require('../src/detect-platforms');
const { detectStack } = require('../src/detect-stack');
const { mapComponents } = require('../src/map-components');
const { loadAndValidate, listProfiles } = require('../src/profile-loader');
const { writeClaudeMd } = require('../src/generate-claude-md');
const { writeAgentsMd } = require('../src/generate-agents-md');
const { writeCopilotInstructions } = require('../src/generate-copilot-instructions');
const { verifyInstall } = require('../src/verify-install');
const { addTech } = require('../src/add-tech');
const { uninstall } = require('../src/uninstall');
const ui = require('../src/prompt-ui');
const { UA_SKILL_NAMES } = require('../src/constants');
const { getPlatform } = require('../src/platform-paths');
const consoleConfig = require('../templates/hooks/zerovity/lib/console-config.cjs');

// Platform installers
const { installClaude } = require('../src/install-claude');
const { installVSCode } = require('../src/install-vscode');
const { installCursor } = require('../src/install-cursor');
const { installCopilotCli } = require('../src/install-copilot-cli');
const { installCodex } = require('../src/install-codex');
const { installOpencode } = require('../src/install-opencode');
const { installGemini } = require('../src/install-gemini');
const { installAntigravity } = require('../src/install-antigravity');
const { installzerovityCore } = require('../src/install-zerovity-core');
const { installKiro } = require('../src/install-kiro');
const { installPlaywrightRuntime } = require('../src/bootstrap-playwright');

// ── CLI Flag parsing ───────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = argv.slice(2);
  const flags = {
    // Platforms
    claude: false,
    cursor: false,
    vscode: false,
    'copilot-cli': false,
    codex: false,
    opencode: false,
    gemini: false,
    antigravity: false,
    kiro: false,
    all: false,

    // Scope
    global: false,
    local: false,
    both: false,

    // Profile
    profile: null,

    // Tech stack
    frontend: null,
    backend: null,
    db: null,
    orm: null,
    cache: null,
    cloud: null,
    cicd: null,
    testing: null,
    mobile: null,

    // Operations
    'auto-detect': false,
    'add-tech': false,
    update: false,
    uninstall: false,
    'purge-engine': false,
    'check-update': false,
    'skip-verify': false,
    console: null,
    'console-url': null,
    'console-token': null,
    yes: false,
    purge: false,
    'with-understand-anything': false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--claude') flags.claude = true;
    else if (arg === '--cursor') flags.cursor = true;
    else if (arg === '--vscode') flags.vscode = true;
    else if (arg === '--copilot-cli') flags['copilot-cli'] = true;
    else if (arg === '--codex') flags.codex = true;
    else if (arg === '--opencode') flags.opencode = true;
    else if (arg === '--gemini') flags.gemini = true;
    else if (arg === '--antigravity') flags.antigravity = true;
    else if (arg === '--kiro') flags.kiro = true;
    else if (arg === '--all') flags.all = true;
    else if (arg === '--global' || arg === '-g') flags.global = true;
    else if (arg === '--local' || arg === '-l') flags.local = true;
    else if (arg === '--both') flags.both = true;
    else if (arg === '--auto-detect') flags['auto-detect'] = true;
    else if (arg === '--add-tech') flags['add-tech'] = true;
    else if (arg === '--update') flags.update = true;
    else if (arg === '--uninstall') flags.uninstall = true;
    else if (arg === '--purge-engine') flags['purge-engine'] = true;
    else if (arg === '--check-update') flags['check-update'] = true;
    else if (arg === '--skip-verify') flags['skip-verify'] = true;
    else if (arg === '--yes' || arg === '-y') flags.yes = true;
    else if (arg === '--purge') flags.purge = true;
    else if (arg === '--with-understand-anything') flags['with-understand-anything'] = true;
    else if (arg.startsWith('--') && args[i + 1] && !args[i + 1].startsWith('--')) {
      const key = arg.slice(2);
      if (key in flags) {
        flags[key] = args[++i];
      }
    }
  }

  return flags;
}

/**
 * Determine if we're in non-interactive mode.
 * Non-interactive if platform + scope + profile are all specified via flags.
 */
function isNonInteractive(flags) {
  const hasPlatform = flags.claude || flags.cursor || flags.vscode || flags.codex ||
    flags.opencode || flags.gemini || flags.antigravity || flags.kiro || flags['copilot-cli'] || flags.all;
  const hasScope = flags.global || flags.local || flags.both;
  const hasProfile = !!flags.profile;
  return hasPlatform && hasScope && hasProfile;
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function printPlatformResults(platforms) {
  ui.writeln('');
  ui.writeln(ui.colored('Scanning your development environment...', ui.DIM));
  ui.writeln('');
  ui.writeln(`  ${ui.colored('AI coding tools:', ui.BOLD)}`);

  const check = (v) => v ? ui.colored('✓', ui.GREEN, ui.BOLD) : ui.colored('✗', ui.DIM);
  const ver = (v) => v ? ui.colored(v, ui.DIM) : ui.colored('not found', ui.DIM);

  ui.writeln(`    ${check(platforms.claude.detected)} Claude Code CLI        ${ver(platforms.claude.version)}`);
  ui.writeln(`    ${check(platforms.codex.detected)} Codex CLI              ${ver(platforms.codex.version)}`);
  ui.writeln(`    ${check(platforms.opencode.detected)} OpenCode               ${ver(platforms.opencode.version)}`);
  ui.writeln('');
  ui.writeln(`  ${ui.colored('IDEs & editors:', ui.BOLD)}`);

  const vsExt = platforms.vscode.detected
    ? ` (extensions: GitHub Copilot ${platforms.vscode.copilot ? ui.colored('✓', ui.GREEN) : ui.colored('✗', ui.RED)}, Copilot Chat ${platforms.vscode.copilotChat ? ui.colored('✓', ui.GREEN) : ui.colored('✗', ui.RED)})`
    : '';
  ui.writeln(`    ${check(platforms.vscode.detected)} VS Code               ${ver(platforms.vscode.version)}${vsExt}`);
  ui.writeln(`    ${check(platforms.cursor.detected)} Cursor IDE             ${ver(platforms.cursor.version)}`);
  ui.writeln(`    ${check(platforms.kiro.detected)} Kiro IDE               ${ver(platforms.kiro.version)}`);
  ui.writeln(`    ${check(platforms.jetbrains.detected)} JetBrains             ${ver(platforms.jetbrains.version)}`);
  ui.writeln('');
  ui.writeln(`  ${ui.colored('Other:', ui.BOLD)}`);
  ui.writeln(`    ${check(platforms.gemini.detected)} Gemini CLI             ${ver(platforms.gemini.version)}`);
  ui.writeln(`    ${check(platforms.antigravity.detected)} Antigravity           ${ver(platforms.antigravity.version)}`);
  ui.writeln(`    ${check(platforms.copilotCli.detected)} GitHub Copilot CLI     ${ver(platforms.copilotCli.version)}`);
  ui.writeln('');
}

/**
 * Save stack.json to .zerovity/.
 */
function saveStackJson(targetDir, stackSelections, components, profileId) {
  const zerovityDir = path.join(targetDir, '.zerovity');
  fs.mkdirSync(zerovityDir, { recursive: true });

  // A re-run, update, or install without stack flags must never wipe the stack the user
  // already chose. Sections the new selection leaves empty keep their previous value;
  // anything the user selects this time wins.
  // Underscore-prefixed keys are installer-run flags (e.g. _bootstrap_playwright), not stack data.
  const merged = Object.assign({}, stackSelections);
  for (const k of Object.keys(merged)) if (k.startsWith('_')) delete merged[k];
  try {
    const previous = JSON.parse(fs.readFileSync(path.join(zerovityDir, 'stack.json'), 'utf8'));
    const meta = new Set(['detected_at', 'profile', 'installed_components']);
    const isEmpty = v => v === undefined || v === null ||
      (Array.isArray(v) && v.length === 0) ||
      (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => x === undefined || x === null || x === '' || (Array.isArray(x) && x.length === 0)));
    for (const [key, value] of Object.entries(previous)) {
      if (meta.has(key)) continue;
      if (isEmpty(merged[key]) && !isEmpty(value)) merged[key] = value;
    }
  } catch (_) { /* first install, or unreadable: nothing to preserve */ }

  const stackData = Object.assign({}, merged, {
    detected_at: new Date().toISOString(),
    profile: profileId,
    installed_components: {
      rules: Array.from(components.rules),
      skills: Array.from(components.skills),
      agents: Array.from(components.agents),
      hooks: Array.from(components.hooks),
    },
  });

  fs.writeFileSync(path.join(zerovityDir, 'stack.json'), JSON.stringify(stackData, null, 2), 'utf8');
  return stackData;
}

/**
 * Run the interactive tech stack questionnaire.
 */
async function runStackQuestionnaire(detectedStack) {
  const stack = {};

  ui.section('Frontend');

  const feFramework = await ui.singleSelect('Frontend framework', [
    { label: 'React', value: 'react' },
    { label: 'Next.js', value: 'nextjs' },
    { label: 'Angular', value: 'angular' },
    { label: 'Vue.js / Nuxt', value: 'vue' },
    { label: 'Svelte / SvelteKit', value: 'svelte' },
    { label: 'None / not applicable', value: 'none' },
  ]);

  if (feFramework !== 'none') {
    const detectedFeVer = detectedStack.react || detectedStack.next || detectedStack.angular || detectedStack.vue || detectedStack.svelte;
    const feVersion = await ui.textInput('Frontend version', detectedFeVer ? detectedFeVer.version : '');

    const uiLibraries = await ui.multiSelect('UI library', [
      { label: 'Tailwind CSS', value: 'tailwind' },
      { label: 'Material UI / MUI', value: 'mui' },
      { label: 'Ant Design', value: 'antd' },
      { label: 'Chakra UI', value: 'chakra' },
      { label: 'shadcn/ui', value: 'shadcn' },
      { label: 'None / custom', value: 'none' },
    ]);

    const stateManagement = await ui.multiSelect('State management', [
      { label: 'Redux / RTK', value: 'redux' },
      { label: 'Zustand', value: 'zustand' },
      { label: 'Jotai / Recoil', value: 'jotai' },
      { label: 'Context API only', value: 'context' },
      { label: 'None', value: 'none' },
    ]);

    stack.frontend = {
      framework: feFramework,
      version: feVersion || null,
      ui_library: uiLibraries.filter(v => v !== 'none'),
      state_management: stateManagement.filter(v => v !== 'none'),
    };

    // Playwright bootstrap prompt — offered whenever a frontend is chosen so
    // /zerovity:loop and /zerovity:story-loop can capture UI screenshots as evidence.
    // The Testing multi-select (later) can also request Playwright; either path
    // sets stack._bootstrap_playwright to true and the installer runs bootstrap
    // once at the end.
    ui.writeln('');
    ui.writeln(ui.colored('  Playwright enables automated screenshot evidence for /zerovity:loop and /zerovity:story-loop.', ui.DIM));
    ui.writeln(ui.colored('  Adds @playwright/test as a devDependency and downloads Chromium (~140 MB).', ui.DIM));
    const wantPlaywright = await ui.confirm('Install Playwright runtime for this project?');
    if (wantPlaywright) {
      stack._bootstrap_playwright = true;
    }
  }

  ui.section('Backend');

  const beChoice = await ui.singleSelect('Language & framework', [
    { label: 'TypeScript / Node.js — Express', value: 'typescript-express' },
    { label: 'TypeScript / Node.js — NestJS', value: 'typescript-nestjs' },
    { label: 'TypeScript / Node.js — Fastify', value: 'typescript-fastify' },
    { label: 'Python — FastAPI', value: 'python-fastapi' },
    { label: 'Python — Django / DRF', value: 'python-django' },
    { label: 'Python — Flask', value: 'python-flask' },
    { label: 'Java — Spring Boot', value: 'java-springboot' },
    { label: 'Go — stdlib / Chi / Gin', value: 'go-stdlib' },
    { label: 'Rust — Axum / Actix', value: 'rust-axum' },
    { label: 'C# — .NET / ASP.NET', value: 'csharp-dotnet' },
    { label: 'PHP — Laravel', value: 'php-laravel' },
    { label: 'None / not applicable', value: 'none' },
  ]);

  if (beChoice !== 'none') {
    const [lang, fw] = beChoice.split('-');
    const detectedBeVer = detectedStack.typescript || detectedStack.python || detectedStack.go || detectedStack.java;
    const beVersion = await ui.textInput('Runtime version', detectedBeVer ? detectedBeVer.version : '');

    const apiStyles = await ui.multiSelect('API style', [
      { label: 'REST', value: 'rest' },
      { label: 'GraphQL', value: 'graphql' },
      { label: 'gRPC', value: 'grpc' },
      { label: 'tRPC', value: 'trpc' },
    ]);

    stack.backend = {
      language: lang,
      language_version: beVersion || null,
      runtime: lang === 'typescript' || lang === 'javascript' ? 'node' : lang,
      runtime_version: (detectedStack.node && detectedStack.node.version) || null,
      framework: fw || null,
      framework_version: null,
      api_style: apiStyles,
    };
  }

  ui.section('Database');

  const dbChoice = await ui.singleSelect('Primary database', [
    { label: 'PostgreSQL', value: 'postgresql' },
    { label: 'MySQL / MariaDB', value: 'mysql' },
    { label: 'MongoDB', value: 'mongodb' },
    { label: 'DynamoDB', value: 'dynamodb' },
    { label: 'SQL Server', value: 'sqlserver' },
    { label: 'SQLite', value: 'sqlite' },
    { label: 'None / not applicable', value: 'none' },
  ]);

  if (dbChoice !== 'none') {
    const detectedDbVer = detectedStack.databases && detectedStack.databases.value && detectedStack.databases.value[dbChoice];
    const dbVersion = await ui.textInput('Database version', detectedDbVer || '');

    const ormChoice = await ui.singleSelect('ORM / query layer', [
      { label: 'Prisma', value: 'prisma' },
      { label: 'Drizzle', value: 'drizzle' },
      { label: 'TypeORM', value: 'typeorm' },
      { label: 'Sequelize', value: 'sequelize' },
      { label: 'SQLAlchemy', value: 'sqlalchemy' },
      { label: 'Django ORM', value: 'django-orm' },
      { label: 'JPA / Hibernate', value: 'jpa' },
      { label: 'GORM', value: 'gorm' },
      { label: 'Raw SQL', value: 'none' },
    ]);

    const cache = await ui.multiSelect('Cache layer', [
      { label: 'Redis', value: 'redis' },
      { label: 'Memcached', value: 'memcached' },
      { label: 'None', value: 'none' },
    ]);

    stack.database = {
      primary: dbChoice,
      primary_version: dbVersion || null,
      orm: ormChoice !== 'none' ? ormChoice : null,
      orm_version: null,
      cache: cache.filter(v => v !== 'none'),
    };
  }

  ui.section('Infrastructure & cloud');

  const cloud = await ui.singleSelect('Cloud provider', [
    { label: 'AWS', value: 'aws' },
    { label: 'Azure', value: 'azure' },
    { label: 'GCP', value: 'gcp' },
    { label: 'On-premise / hybrid', value: 'on-premise' },
    { label: 'None / not decided', value: 'none' },
  ]);

  const containers = await ui.multiSelect('Container & orchestration', [
    { label: 'Docker', value: 'docker' },
    { label: 'Kubernetes', value: 'kubernetes' },
    { label: 'Docker Compose only', value: 'docker-compose' },
    { label: 'None', value: 'none' },
  ]);

  const cicd = await ui.multiSelect('CI/CD', [
    { label: 'GitHub Actions', value: 'github-actions', checked: !!(detectedStack.cicd && detectedStack.cicd.platform === 'github-actions') },
    { label: 'GitLab CI', value: 'gitlab-ci' },
    { label: 'Jenkins', value: 'jenkins' },
    { label: 'Azure DevOps', value: 'azure-devops' },
    { label: 'CircleCI', value: 'circleci' },
    { label: 'None', value: 'none' },
  ]);

  stack.infrastructure = {
    cloud: cloud !== 'none' ? cloud : null,
    containers: containers.filter(v => v !== 'none'),
    cicd: cicd.filter(v => v !== 'none'),
    orchestration: containers.includes('kubernetes') ? 'kubernetes' : null,
  };

  ui.section('Testing');

  const testFrameworks = await ui.multiSelect('Test frameworks', [
    { label: 'Jest', value: 'jest' },
    { label: 'Vitest', value: 'vitest' },
    { label: 'Playwright', value: 'playwright' },
    { label: 'Cypress', value: 'cypress' },
    { label: 'pytest', value: 'pytest' },
    { label: 'JUnit', value: 'junit' },
    { label: 'Go testing', value: 'gotest' },
    { label: 'None / will set up later', value: 'none' },
  ]);

  const e2eFrameworks = ['playwright', 'cypress'];
  const unitFrameworks = ['jest', 'vitest', 'pytest', 'junit', 'gotest'];
  stack.testing = {
    unit: testFrameworks.filter(f => unitFrameworks.includes(f)),
    e2e: testFrameworks.filter(f => e2eFrameworks.includes(f)),
    coverage_tool: null,
    frameworks: testFrameworks.filter(f => f !== 'none'),
  };
  // If Playwright is explicitly chosen in the Testing section, treat it as an
  // implicit yes to the bootstrap step — no need to re-prompt.
  if (stack.testing.e2e.includes('playwright')) {
    stack._bootstrap_playwright = true;
  }

  ui.section('Mobile (optional)');

  const mobileFramework = await ui.singleSelect('Mobile framework', [
    { label: 'React Native', value: 'react-native' },
    { label: 'Flutter', value: 'flutter' },
    { label: 'Swift (iOS native)', value: 'swift-ios' },
    { label: 'Kotlin (Android native)', value: 'kotlin' },
    { label: 'None / not applicable', value: 'none' },
  ]);

  if (mobileFramework !== 'none') {
    stack.mobile = { framework: mobileFramework };
  }

  return stack;
}

/**
 * Show the installation plan and ask for confirmation.
 */
async function showInstallPlan(platforms, profileId, stackSelections, components, opts = {}) {
  const fe = stackSelections.frontend || {};
  const be = stackSelections.backend || {};
  const db = stackSelections.database || {};
  const infra = stackSelections.infrastructure || {};

  const techParts = [
    fe.framework ? `${fe.framework}${fe.version ? ' ' + fe.version : ''}` : null,
    be.language ? `${be.language}${be.language_version ? ' ' + be.language_version : ''}` : null,
    be.framework ? be.framework : null,
    db.primary ? `${db.primary}${db.primary_version ? ' ' + db.primary_version : ''}` : null,
    db.orm || null,
    ...(infra.containers || []),
    ...(infra.cicd || []),
  ].filter(Boolean);

  ui.writeln('');
  ui.writeln(ui.colored("  Here's what Zerovity will install based on your selections:", ui.BOLD));
  ui.writeln('');
  ui.writeln(`  ${ui.colored('Platforms:', ui.BOLD)}     ${platforms.join(', ')}`);
  ui.writeln(`  ${ui.colored('Profile:', ui.BOLD)}       ${profileId}`);
  ui.writeln(`  ${ui.colored('Tech stack:', ui.BOLD)}    ${techParts.join(', ') || 'not configured'}`);
  ui.writeln('');
  ui.writeln(`  ${ui.colored('Components to install:', ui.BOLD)}`);
  ui.writeln(`    ${ui.colored('Rules', ui.CYAN)} (${components.rules.size}):   ${Array.from(components.rules).join(', ')}`);
  ui.writeln(`    ${ui.colored('Skills', ui.CYAN)} (${components.skills.size}): ${Array.from(components.skills).join(', ')}`);
  ui.writeln(`    ${ui.colored('Agents', ui.CYAN)} (${components.agents.size}): ${Array.from(components.agents).join(', ')}`);
  ui.writeln(`    ${ui.colored('Hooks', ui.CYAN)} (${components.hooks.size}):   ${Array.from(components.hooks).join(', ')}`);
  ui.writeln('');

  if (components.skipped.rules.length + components.skipped.skills.length + components.skipped.agents.length > 0) {
    ui.writeln(`  ${ui.colored('Skipping (not relevant to your stack):', ui.DIM)}`);
    if (components.skipped.rules.length) {
      ui.writeln(`    ${ui.colored('Rules:', ui.DIM)}   ${components.skipped.rules.join(', ')}`);
    }
    if (components.skipped.skills.length) {
      ui.writeln(`    ${ui.colored('Skills:', ui.DIM)}  ${components.skipped.skills.join(', ')}`);
    }
    if (components.skipped.agents.length) {
      ui.writeln(`    ${ui.colored('Agents:', ui.DIM)}  ${components.skipped.agents.join(', ')}`);
    }
    ui.writeln('');
  }

  if (opts.confirm === false) return true;
  return ui.confirm('Proceed?');
}

/**
 * Run per-platform installers.
 */
async function runInstallers(platforms, targetDir, profile, stack, components, skipVerify = false, extra = {}) {
  const total = platforms.length + 4; // init, stack.json, verify, done
  const progress = ui.progressBar(total);

  ui.writeln('');
  progress.advance('Creating directory structure...');
  fs.mkdirSync(path.join(targetDir, '.zerovity'), { recursive: true });
  // Platform-neutral runtime: invariant engine, knowledge-graph query lib,
  // invariants/knowledge/inputs dirs, and the graph builder script. Shared by
  // every platform so the engine + /zerovity:invariant-check + /zerovity:knowledge-graph
  // work even on tools without a native hook system (Antigravity, Copilot, …).
  try {
    // Platforms with no hook system (Copilot, Codex, Gemini, Antigravity) get a commit-time secret scan.
    const hookless = platforms.some(p => { const d = getPlatform(p); return d && !d.supportsHooks; });
    installzerovityCore(targetDir, { secretsGitHook: hookless });
    // Dashboard location. A choice made now is saved; otherwise an existing configuration is kept
    // (so --update never resets it) and a fresh project gets the local default.
    const hasConfig = fs.existsSync(path.join(targetDir, '.zerovity', 'console.json'));
    if (extra.console) consoleConfig.write(targetDir, extra.console);
    else if (!hasConfig) consoleConfig.write(targetDir, { mode: 'local' });
  } catch (e) {
    process.stderr.write(`  [Zerovity] Core runtime install warning: ${e.message}\n`);
  }
  progress.done('Creating directory structure...');

  let allSucceeded = true;
  for (const platform of platforms) {
    progress.advance(`Configuring ${platform}...`);
    try {
      const opts = { targetDir, profile, stack, components, registerHooks: extra.registerHooks !== false };
      switch (platform) {
        case 'claude': installClaude(opts); break;
        case 'vscode': installVSCode(opts); break;
        case 'cursor': installCursor(opts); break;
        case 'copilot-cli': installCopilotCli(opts); break;
        case 'codex': installCodex(opts); break;
        case 'opencode': installOpencode(opts); break;
        case 'gemini': installGemini(opts); break;
        case 'antigravity': installAntigravity(opts); break;
        case 'kiro': installKiro(opts); break;
      }
      progress.done(`Configuring ${platform}...`);
    } catch (e) {
      allSucceeded = false;
      process.stderr.write(`\n  [Zerovity] Error configuring ${platform}: ${e.message}\n`);
      progress.done(`Configuring ${platform} (failed)...`);
    }
  }

  progress.advance('Saving stack configuration...');
  saveStackJson(targetDir, stack, components, profile.profile_id);
  progress.done('Saving stack configuration...');

  progress.advance('Running verification...');
  let verification = { success: true, errors: [] };
  if (!skipVerify) {
    verification = verifyInstall({ targetDir, platforms });
    if (verification.errors.length) {
      verification.errors.forEach(e => process.stderr.write(`  [Zerovity] Verification error: ${e}\n`));
    }
  }
  progress.done('Running verification...');

  ui.writeln('');
  if (allSucceeded && verification.errors.length === 0) {
    ui.writeln(ui.colored('  Installation complete!', ui.GREEN, ui.BOLD));
  } else if (allSucceeded) {
    ui.writeln(ui.colored('  Installation complete with verification warnings.', ui.YELLOW, ui.BOLD));
  } else {
    ui.writeln(ui.colored('  Installation completed with errors — see above.', ui.YELLOW, ui.BOLD));
  }

  return { ...verification, allSucceeded };
}

// ── Agent Console (live dashboard) ─────────────────────────────────────────────

/**
 * Where does the dashboard run? Returns { mode, url?, token? } when the user (or a flag) decided, or
 * null when nothing was asked - an existing configuration is then left alone.
 *
 *   --console local|remote|off    --console-url <host[:port]|url>    --console-token <secret>
 */
async function resolveConsoleChoice(flags, interactive) {
  const fail = msg => { process.stderr.write(`[Zerovity] ${msg}\n`); process.exit(1); };
  let mode = flags.console;
  if (mode && !consoleConfig.MODES.includes(mode)) fail(`--console must be one of: ${consoleConfig.MODES.join(', ')}`);
  if (!mode && flags['console-url']) mode = 'remote';

  if (!mode && interactive) {
    ui.section('Agent Console (live dashboard)');
    ui.writeln(ui.colored('  A dashboard that shows agents, phases, skills, models and token use, with a tab per session.', ui.DIM));
    mode = await ui.singleSelect('Where does the dashboard run?', [
      { label: 'Local — on this machine (starts with /zerovity:new-project)', value: 'local' },
      { label: 'Remote — a shared dashboard on another machine or server (every session shows up there)', value: 'remote' },
      { label: 'Off — no dashboard', value: 'off' },
    ]);
  }
  if (!mode) return null;
  if (mode !== 'remote') return { mode };

  let url = null;
  let token = (flags['console-token'] || process.env.ZEROVITY_CONSOLE_TOKEN || '').trim();
  if (flags['console-url']) {
    const n = consoleConfig.normalizeAddress(flags['console-url']);
    if (!n.ok) fail(`--console-url: ${n.error}`);
    url = n.url;
  } else if (interactive) {
    for (let tries = 0; tries < 3 && !url; tries++) {
      const typed = await ui.textInput('Dashboard address (IP or host, optional :port, or a full URL)', 'http://');
      const n = consoleConfig.normalizeAddress(typed);
      if (n.ok) url = n.url; else ui.writeln(ui.colored(`  ${n.error} — try again (example: 10.0.0.5 or dash.example.com:8787)`, ui.YELLOW));
    }
    if (!url) fail('no valid dashboard address given');
    if (!token) token = (await ui.textInput('Access token (printed when the dashboard server starts; leave empty if none)', '')).trim();
  } else {
    fail('--console remote needs --console-url <host[:port]>');
  }
  return { mode: 'remote', url, token };
}

/** One quick GET /health so a wrong address or token is reported now, not on the first event. */
function probeHub(cfg) {
  return new Promise(resolve => {
    try {
      const u = new URL(cfg.url + '/health');
      const lib = u.protocol === 'https:' ? require('https') : require('http');
      const req = lib.get({ hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname, timeout: 3000 }, res => {
        let b = ''; res.on('data', c => { b += c; });
        res.on('end', () => { try { resolve({ ok: res.statusCode === 200, info: JSON.parse(b) }); } catch (_) { resolve({ ok: false }); } });
      });
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, timeout: true }); });
      req.on('error', e => resolve({ ok: false, error: e.code || e.message }));
    } catch (_) { resolve({ ok: false }); }
  });
}

async function reportConsole(choice, targetDir) {
  if (!choice) return;
  ui.writeln('');
  if (choice.mode === 'off') { ui.writeln(`  ${ui.colored('Agent Console:', ui.BOLD)} off`); return; }
  if (choice.mode === 'local') {
    ui.writeln(`  ${ui.colored('Agent Console:', ui.BOLD)} local — starts with /zerovity:new-project at http://localhost:8787/`);
    return;
  }
  ui.writeln(`  ${ui.colored('Agent Console:', ui.BOLD)} remote — ${choice.url}${choice.token ? ' (token saved to .zerovity/console.secret, kept out of git)' : ' (no token)'}`);
  const r = await probeHub({ url: choice.url });
  if (r.ok) ui.writeln(ui.colored(`  ✓ dashboard reachable (${r.info.mode || 'hub'}${r.info.auth ? ', secured' : ''})`, ui.GREEN));
  else ui.writeln(ui.colored(`  ⚠ could not reach ${choice.url}${r.timeout ? ' (timed out)' : r.error ? ' (' + r.error + ')' : ''}. Events are still recorded locally and are sent once it is reachable.`, ui.YELLOW));
  if (r.ok && r.info.auth && !choice.token) ui.writeln(ui.colored('  ⚠ the dashboard requires an access token but none was given: events will be refused until you set one (ZEROVITY_CONSOLE_TOKEN or .zerovity/console.secret).', ui.YELLOW));
  void targetDir;
}

/**
 * Print the quick-start guide.
 */
function printQuickStart(platforms, profileId, stack, targetDir, components) {
  const fe = stack.frontend || {};
  const be = stack.backend || {};
  const db = stack.database || {};

  const techStr = [
    fe.framework ? `${fe.framework}${fe.version ? ' ' + fe.version : ''}` : null,
    be.language ? `${be.language}${be.language_version ? ' ' + be.language_version : ''}` : null,
    be.framework || null,
    db.primary ? `${db.primary}${db.primary_version ? ' ' + db.primary_version : ''}` : null,
  ].filter(Boolean).join(' · ');

  ui.writeln('');
  ui.writeln(ui.colored('  ✓ Zerovity is ready!', ui.GREEN, ui.BOLD));
  ui.writeln('');
  ui.summary({
    platforms: platforms,
    profile: profileId,
    techStack: techStr || 'not configured',
    location: targetDir,
    installed: `${components.rules.size} rules · ${components.skills.size} skills · ${components.agents.size} agents · ${components.hooks.size} hooks`,
    skipped: `${components.skipped.rules.length} rules · ${components.skipped.skills.length} skills · ${components.skipped.agents.length} agents (not relevant to stack)`,
  });

  ui.writeln(ui.colored('  Quick start:', ui.BOLD));
  if (platforms.includes('claude')) {
    ui.writeln(`    ${ui.colored('Claude Code:', ui.CYAN)}    claude → /zerovity:new-project`);
  }
  if (platforms.includes('vscode')) {
    ui.writeln(`    ${ui.colored('VS Code:', ui.CYAN)}        Open project → Copilot Chat → type /zerovity-new-project`);
  }
  if (platforms.includes('cursor')) {
    ui.writeln(`    ${ui.colored('Cursor:', ui.CYAN)}         Open project → AI chat → commands available`);
  }
  if (platforms.includes('kiro')) {
    ui.writeln(`    ${ui.colored('Kiro:', ui.CYAN)}           Open project → type / to browse skills or mention a keyword to activate a power`);
  }
  ui.writeln('');
  ui.writeln(ui.colored('  Key commands:', ui.BOLD));
  ui.writeln(`    ${ui.colored('/zerovity:new-project', ui.CYAN)}    Start a new project with Zerovity workflow`);
  ui.writeln(`    ${ui.colored('/zerovity:map-codebase', ui.CYAN)}   Analyze existing codebase`);
  ui.writeln(`    ${ui.colored('/zerovity:quick', ui.CYAN)}          Quick ad-hoc task or bug fix`);
  ui.writeln(`    ${ui.colored('/zerovity:help', ui.CYAN)}           Show all Zerovity commands`);
  ui.writeln(`    ${ui.colored('/zerovity:switch-client', ui.CYAN)}  Change client profile`);
  ui.writeln(`    ${ui.colored('/zerovity:add-tech', ui.CYAN)}       Add a technology to your stack`);
  ui.writeln('');
  ui.writeln(`  Config saved to: ${ui.colored('.zerovity/stack.json', ui.CYAN)}`);
  ui.writeln('');
}

// ── Main ───────────────────────────────────────────────────────────────────────
async function main() {
  const flags = parseArgs(process.argv);

  // Third-party plugin (cloned from GitHub and built locally): only when explicitly requested.
  if (flags['with-understand-anything']) process.env.ZEROVITY_UA = '1';

  // Show animated banner
  await ui.banner();

  // Handle --check-update
  if (flags['check-update']) {
    ui.writeln('  Checking for updates... (visit https://github.com/zerovity/zerovity-platform for latest)');
    process.exit(0);
  }

  // Detect platforms
  ui.writeln(ui.colored('  Scanning your development environment...', ui.DIM));
  const platforms = detectPlatforms();
  printPlatformResults(platforms);

  // Determine target directory
  const scope = flags.global ? 'global' : (flags.both ? 'both' : 'local');
  const targetDir = flags.global ? os.homedir() : process.cwd();

  // ── Handle --uninstall ───────────────────────────────────────────────────────
  if (flags.uninstall) {
    const platformList = buildPlatformList(flags, platforms);
    const confirmed = flags.yes || await ui.confirm('Remove Zerovity from the selected platforms?');
    if (confirmed) {
      uninstall({ targetDir, platforms: platformList, purgeEngine: flags['purge-engine'], purge: flags.purge });
      ui.writeln(ui.colored('  Zerovity uninstalled.', ui.GREEN));
    }
    process.exit(0);
  }

  // ── Handle --add-tech ───────────────────────────────────────────────────────
  if (flags['add-tech']) {
    ui.writeln(ui.colored('  Adding technology to existing install...', ui.CYAN));
    const detectedStack = detectStack(process.cwd());
    const newSelections = await runStackQuestionnaire(detectedStack);
    const installedPlatforms = buildPlatformList(flags, platforms);
    addTech({ targetDir, newStackSelections: newSelections, platforms: installedPlatforms });
    ui.writeln(ui.colored('  Technology added successfully.', ui.GREEN));
    process.exit(0);
  }

  // ── Handle --update ──────────────────────────────────────────────────────────
  if (flags.update) {
    ui.writeln(ui.colored('  Updating Zerovity...', ui.CYAN));
    // Re-run install with existing stack.json
    const stackPath = path.join(targetDir, '.zerovity', 'stack.json');
    if (!fs.existsSync(stackPath)) {
      process.stderr.write('[Zerovity] No existing installation found. Run without --update to install.\n');
      process.exit(1);
    }
    let existingStack;
    try {
      existingStack = JSON.parse(fs.readFileSync(stackPath, 'utf8'));
    } catch (e) {
      process.stderr.write(`[Zerovity] Could not parse ${stackPath}: ${e.message}\n`);
      process.stderr.write('[Zerovity] Fix or delete the file, then run --update again.\n');
      process.exit(1);
    }
    const profileId = existingStack.profile || 'default';
    const profile = loadAndValidate(profileId, existingStack);
    const components = mapComponents(existingStack, profile);
    const installedPlatforms = buildPlatformList(flags, platforms);
    await runInstallers(installedPlatforms, targetDir, profile, existingStack, components, flags['skip-verify']);
    printQuickStart(installedPlatforms, profileId, existingStack, targetDir, components);
    process.exit(0);
  }

  // ── Interactive or non-interactive install ────────────────────────────────────
  const nonInteractive = isNonInteractive(flags);

  let selectedPlatforms;
  let stackSelections;
  let profileId;
  let installScope;
  let consoleChoice = null;

  if (nonInteractive) {
    // Use flags directly
    selectedPlatforms = buildPlatformList(flags, platforms);
    installScope = scope;
    profileId = flags.profile;

    if (flags['auto-detect']) {
      const detected = detectStack(process.cwd());
      stackSelections = buildStackFromDetected(detected);
    } else {
      stackSelections = parseStackFromFlags(flags);
    }
    consoleChoice = await resolveConsoleChoice(flags, false);
  } else {
    // Interactive flow

    // Platform selection
    const platformOptions = [
      { label: `Claude Code CLI${platforms.claude.detected ? ' (detected v' + (platforms.claude.version || '?') + ')' : ''}`, value: 'claude', checked: platforms.claude.detected },
      { label: `VS Code + GitHub Copilot${platforms.vscode.detected ? ' (detected)' : ''}`, value: 'vscode', checked: platforms.vscode.detected },
      { label: `Cursor IDE${platforms.cursor.detected ? ' (detected v' + (platforms.cursor.version || '?') + ')' : ''}`, value: 'cursor', checked: platforms.cursor.detected },
      { label: `Kiro IDE${platforms.kiro.detected ? ' (detected)' : ''}`, value: 'kiro', checked: platforms.kiro.detected },
      { label: 'Codex CLI / App', value: 'codex', checked: false },
      { label: 'OpenCode', value: 'opencode', checked: false },
      { label: 'GitHub Copilot CLI (standalone)', value: 'copilot-cli', checked: platforms.copilotCli.detected },
      { label: 'Gemini CLI', value: 'gemini', checked: platforms.gemini.detected },
      { label: 'Antigravity', value: 'antigravity', checked: platforms.antigravity.detected },
    ];

    selectedPlatforms = await ui.multiSelect('Which platforms do you want to configure?', platformOptions);

    if (selectedPlatforms.length === 0) {
      ui.writeln(ui.colored('  No platforms selected. Exiting.', ui.YELLOW));
      process.exit(0);
    }

    // VS Code without Copilot warning
    if (selectedPlatforms.includes('vscode') && !platforms.vscode.copilot) {
      ui.writeln('');
      ui.writeln(ui.colored('  GitHub Copilot extension not detected.', ui.YELLOW));
      ui.writeln('  Install it from: https://marketplace.visualstudio.com/items?itemName=GitHub.copilot');
      ui.writeln('');
    }

    // Tech stack auto-detection
    ui.writeln('');
    ui.writeln(ui.colored('  Scanning project files for technology stack...', ui.DIM));
    const detectedStack = detectStack(process.cwd());

    // Tech stack questionnaire
    stackSelections = await runStackQuestionnaire(detectedStack);

    // Installation scope
    const scopeChoice = await ui.singleSelect('Where should Zerovity be installed?', [
      { label: `Local — applies to current project only (${process.cwd()})`, value: 'local' },
      { label: `Global — applies to all projects (${os.homedir()})`, value: 'global' },
      { label: 'Both — global defaults + local project overrides', value: 'both' },
    ]);
    installScope = scopeChoice;

    // Profile selection
    const availableProfiles = listProfiles();
    const profileOptions = availableProfiles.map(p => ({ label: p, value: p }));
    profileOptions.push({ label: 'custom — Run the client discovery questionnaire', value: 'custom' });
    profileId = await ui.singleSelect('Select a client profile', profileOptions);

    if (profileId === 'custom') {
      profileId = await ui.textInput('Enter a custom profile ID', 'my-client');
    }

    // Where the live dashboard runs (a flag skips the question).
    consoleChoice = await resolveConsoleChoice(flags, true);
  }

  // Load profile before mapping components so profile JSON arrays
  // (skills, agents, hooks) are available to the component mapper.
  const profile = loadAndValidate(profileId, stackSelections);

  // Map components — profile object passed so profile.skills/agents/hooks are merged
  const components = mapComponents(stackSelections, profile);
  if (process.env.ZEROVITY_UA === '1') {
    for (const s of UA_SKILL_NAMES) components.skills.add(s);
  }

  if (selectedPlatforms.includes('gemini')) {
    ui.writeln(ui.colored('  Note: Gemini CLI has been superseded by Antigravity CLI. Zerovity still installs for Gemini; add --antigravity for the successor.', ui.YELLOW));
  }

  // Show install plan and confirm. Scripted runs (all of platform + scope + profile given, or --yes)
  // proceed without a prompt - there is nobody to answer it, and declining silently used to exit 0
  // having installed nothing.
  const proceed = (nonInteractive || flags.yes)
    ? (await showInstallPlan(selectedPlatforms, profileId, stackSelections, components, { confirm: false }))
    : await showInstallPlan(selectedPlatforms, profileId, stackSelections, components);
  if (!proceed) {
    ui.writeln(ui.colored('  Installation cancelled.', ui.YELLOW));
    process.exit(0);
  }

  // Determine actual install dir(s)
  const installDirs = installScope === 'both'
    ? [process.cwd(), os.homedir()]
    : [installScope === 'global' ? os.homedir() : process.cwd()];

  // Run installers. "Both" = global defaults + local project: hooks are registered once, in the
  // project, so every event does not fire twice (global settings would also run them).
  for (const dir of installDirs) {
    ui.writeln(ui.colored(`\n  Installing Zerovity to ${dir}...`, ui.CYAN));
    const isGlobalLeg = installScope === 'both' && path.resolve(dir) === path.resolve(os.homedir());
    const result = await runInstallers(selectedPlatforms, dir, profile, stackSelections, components, flags['skip-verify'], { registerHooks: !isGlobalLeg, console: consoleChoice });

    if (!result.allSucceeded || result.errors.length > 0) {
      ui.writeln(ui.colored('  Some checks failed — review output above.', ui.YELLOW));
      result.errors.forEach(e => ui.writeln(`  - ${e}`));
    }
  }

  // Playwright runtime bootstrap — only when the user asked for it AND we have a
  // local project to install into (global installs have no target package.json).
  if (stackSelections._bootstrap_playwright && installScope !== 'global') {
    const projectRoot = process.cwd();
    ui.writeln('');
    ui.writeln(ui.colored('  Bootstrapping Playwright runtime...', ui.CYAN));
    try {
      const bs = installPlaywrightRuntime(projectRoot, {
        browsers: ['chromium'],
        withDeps: false,
        log: (line) => ui.writeln(line),
      });
      if (bs.skipped) {
        ui.writeln(ui.colored('  Playwright bootstrap skipped — see warnings.', ui.YELLOW));
      } else {
        ui.writeln(ui.colored(`  Playwright ready — config: ${path.basename(bs.configPath || '')}, sample: tests/e2e/${path.basename(bs.samplePath || '')}`, ui.GREEN));
        if (bs.scriptsAdded.length > 0) {
          ui.writeln(ui.colored(`  npm scripts added: ${bs.scriptsAdded.join(', ')}`, ui.DIM));
        }
      }
      if (bs.warnings && bs.warnings.length > 0) {
        bs.warnings.forEach(w => ui.writeln(ui.colored(`  ⚠ ${w}`, ui.YELLOW)));
      }
    } catch (err) {
      ui.writeln(ui.colored(`  Playwright bootstrap failed: ${err.message}`, ui.YELLOW));
      ui.writeln(ui.colored('  You can retry later with: /zerovity:bootstrap-e2e', ui.DIM));
    }
  }

  await reportConsole(consoleChoice, installDirs[0]);
  printQuickStart(selectedPlatforms, profileId, stackSelections, installDirs[0], components);
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function buildPlatformList(flags, platforms) {
  if (flags.all) {
    return Object.entries(platforms)
      .filter(([k, v]) => v.detected && k !== 'jetbrains')
      .map(([k]) => k === 'copilotCli' ? 'copilot-cli' : k);
  }
  const list = [];
  if (flags.claude) list.push('claude');
  if (flags.vscode) list.push('vscode');
  if (flags.cursor) list.push('cursor');
  if (flags['copilot-cli']) list.push('copilot-cli');
  if (flags.codex) list.push('codex');
  if (flags.opencode) list.push('opencode');
  if (flags.gemini) list.push('gemini');
  if (flags.antigravity) list.push('antigravity');
  if (flags.kiro) list.push('kiro');
  // Defaults to detected platforms if nothing specified
  if (list.length === 0) {
    if (platforms.claude.detected) list.push('claude');
    if (platforms.vscode.detected) list.push('vscode');
    if (platforms.cursor.detected) list.push('cursor');
    if (platforms.kiro.detected) list.push('kiro');
  }
  return list;
}

function parseStackFromFlags(flags) {
  const stack = {};
  if (flags.frontend) {
    const [fw, ver] = flags.frontend.split('@');
    stack.frontend = { framework: fw, version: ver || null, ui_library: [], state_management: [] };
  }
  if (flags.backend) {
    const parts = flags.backend.split('@');
    const [langFw, ver] = parts;
    const sep = langFw.includes('-') ? langFw.lastIndexOf('-') : -1;
    const lang = sep >= 0 ? langFw.slice(0, sep) : langFw;
    const fw = sep >= 0 ? langFw.slice(sep + 1) : null;
    stack.backend = { language: lang, framework: fw, language_version: ver || null, api_style: [] };
  }
  if (flags.db) {
    const [db, ver] = flags.db.split('@');
    stack.database = {
      primary: db, primary_version: ver || null,
      orm: flags.orm || null, cache: flags.cache ? [flags.cache] : [],
    };
  }
  if (flags.cloud || flags.cicd) {
    stack.infrastructure = {
      cloud: flags.cloud || null,
      cicd: flags.cicd ? flags.cicd.split(',') : [],
      containers: [],
    };
  }
  if (flags.testing) {
    const frameworks = flags.testing.split(',');
    stack.testing = { frameworks, unit: frameworks, e2e: [] };
  }
  if (flags.mobile) {
    stack.mobile = { framework: flags.mobile };
  }
  return stack;
}

function buildStackFromDetected(detected) {
  const stack = {};
  if (detected.react) stack.frontend = { framework: 'react', version: detected.react.version, ui_library: [], state_management: [] };
  else if (detected.next) stack.frontend = { framework: 'nextjs', version: detected.next.version, ui_library: [], state_management: [] };
  else if (detected.angular) stack.frontend = { framework: 'angular', version: detected.angular.version, ui_library: [], state_management: [] };
  else if (detected.vue) stack.frontend = { framework: 'vue', version: detected.vue.version, ui_library: [], state_management: [] };

  if (detected.express) stack.backend = { language: 'typescript', framework: 'express', language_version: detected.typescript && detected.typescript.version, api_style: ['rest'] };
  else if (detected.nestjs) stack.backend = { language: 'typescript', framework: 'nestjs', language_version: detected.typescript && detected.typescript.version, api_style: ['rest'] };
  else if (detected.django) stack.backend = { language: 'python', framework: 'django', language_version: detected.python && detected.python.version, api_style: ['rest'] };
  else if (detected.fastapi) stack.backend = { language: 'python', framework: 'fastapi', language_version: detected.python && detected.python.version, api_style: ['rest'] };
  else if (detected.springboot) stack.backend = { language: 'java', framework: 'springboot', language_version: detected.java && detected.java.version, api_style: ['rest'] };
  else if (detected.go) stack.backend = { language: 'go', framework: null, language_version: detected.go.version, api_style: ['rest'] };

  if (detected.databases && detected.databases.value) {
    const dbs = detected.databases.value;
    const primary = Object.keys(dbs)[0];
    if (primary) {
      stack.database = { primary, primary_version: dbs[primary], orm: null, cache: [] };
    }
  }
  if (detected.prisma) { stack.database = stack.database || {}; stack.database.orm = 'prisma'; stack.database.orm_version = detected.prisma.version; }
  if (detected.drizzle) { stack.database = stack.database || {}; stack.database.orm = 'drizzle'; }
  if (detected.typeorm) { stack.database = stack.database || {}; stack.database.orm = 'typeorm'; }

  if (detected.cicd) {
    stack.infrastructure = { cloud: null, cicd: [detected.cicd.platform], containers: [] };
  }

  const testFws = [];
  if (detected.jest) testFws.push('jest');
  if (detected.vitest) testFws.push('vitest');
  if (detected.playwright) testFws.push('playwright');
  if (testFws.length) stack.testing = { frameworks: testFws, unit: testFws, e2e: [] };

  return stack;
}

// Run
main().catch(err => {
  process.stderr.write(`[Zerovity] Fatal error: ${err.message}\n`);
  if (process.env.DEBUG) process.stderr.write(err.stack + '\n');
  process.exit(1);
});
