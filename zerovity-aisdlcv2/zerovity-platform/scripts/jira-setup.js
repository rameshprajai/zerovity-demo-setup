#!/usr/bin/env node
'use strict';

/**
 * Zerovity — Jira Cloud one-time setup wizard
 * ------------------------------------------------
 * Run once per project: `node scripts/jira-setup.js`
 *
 * Prompts for the Jira site URL, account email, project key, and an API
 * token, verifies the connection live, detects the project's default
 * Agile board, then persists:
 *
 *   - `.env.zerovity`         (project root, gitignored) — PM_TOOL + the
 *                             Jira site/email/project/token. Contains the secret.
 *   - `.planning/config.json` (existing Zerovity config store) — only the
 *                             non-secret `features.pm_tool` /
 *                             `features.pm_tool_jira` metadata.
 *
 * Mirrors scripts/ado-setup.js exactly — see that file for the fuller
 * rationale comments (idempotent re-run, env-var precedence, etc.).
 *
 * Zero dependencies — Node built-ins only.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const PROJECT_ROOT = process.cwd();
const ENV_FILE = path.join(PROJECT_ROOT, '.env.zerovity');
const GITIGNORE_FILE = path.join(PROJECT_ROOT, '.gitignore');
const PLANNING_CONFIG_FILE = path.join(PROJECT_ROOT, '.planning', 'config.json');
const JIRA_CLIENT_PATH = path.join(PROJECT_ROOT, '.zerovity', 'integrations', 'jira', 'client.js');

const ARGS = process.argv.slice(2);
const FORCE_RECONFIGURE = ARGS.includes('--reconfigure');

function log(msg) {
  process.stdout.write(`[Zerovity] ${msg}\n`);
}
function warn(msg) {
  process.stderr.write(`[Zerovity] Warning: ${msg}\n`);
}
function die(msg) {
  process.stderr.write(`[Zerovity] ${msg}\n`);
  process.exitCode = 1;
}

// ---------------------------------------------------------------------------
// Prompting helpers (zero-dependency; API token input is masked with *)
// ---------------------------------------------------------------------------

function ask(question, defaultValue) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const suffix = defaultValue ? ` (${defaultValue})` : '';
  return new Promise((resolve) => {
    rl.question(`${question}${suffix}: `, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue || '');
    });
  });
}

function askHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(`${question}: `);

    if (!stdin.isTTY) {
      const rl = readline.createInterface({ input: stdin, output: process.stdout });
      rl.question('', (answer) => {
        rl.close();
        resolve(answer.trim());
      });
      return;
    }

    // Named control-char constants (avoids invisible raw bytes in source).
    const EOF_CTRL_D = String.fromCharCode(4);
    const INTERRUPT_CTRL_C = String.fromCharCode(3);
    const BACKSPACE_DEL = String.fromCharCode(127);
    const BACKSPACE_BS = String.fromCharCode(8);

    let input = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const onData = (char) => {
      char = char.toString();
      if (char === '\n' || char === '\r' || char === EOF_CTRL_D) {
        cleanup();
        process.stdout.write('\n');
        resolve(input.trim());
      } else if (char === INTERRUPT_CTRL_C) {
        cleanup();
        process.stdout.write('\n');
        process.exit(1);
      } else if (char === BACKSPACE_DEL || char === BACKSPACE_BS) {
        if (input.length > 0) {
          input = input.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else {
        input += char;
        process.stdout.write('*');
      }
    };

    function cleanup() {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    }

    stdin.on('data', onData);
  });
}

// ---------------------------------------------------------------------------
// Jira API helpers (direct fetch — independent of client.js, same as ado-setup.js)
// ---------------------------------------------------------------------------

function authHeader(email, apiToken) {
  return 'Basic ' + Buffer.from(`${email}:${apiToken}`).toString('base64');
}

async function jiraGet(siteUrl, email, apiToken, pathAndQuery) {
  const url = `${siteUrl}${pathAndQuery}`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader(email, apiToken), Accept: 'application/json' },
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = (json && json.errorMessages && json.errorMessages.join('; ')) || res.statusText;
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return json;
}

async function detectProjectAndBoard(siteUrl, email, apiToken, projectKey) {
  const project = await jiraGet(siteUrl, email, apiToken, `/rest/api/3/project/${encodeURIComponent(projectKey)}`);

  let board = null;
  try {
    const boards = await jiraGet(
      siteUrl,
      email,
      apiToken,
      `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(projectKey)}`
    );
    if (boards.values && boards.values.length) board = boards.values[0];
  } catch (err) {
    warn(`Could not list Agile boards: ${err.message} (sprint listing may not work without one)`);
  }

  return { projectName: project.name, board };
}

// ---------------------------------------------------------------------------
// File writers — merge, never blindly overwrite
// ---------------------------------------------------------------------------

function readExistingEnvFile() {
  if (!fs.existsSync(ENV_FILE)) return {};
  const { parseEnvFile } = safeRequireEnvFileParser();
  try {
    return parseEnvFile(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function safeRequireEnvFileParser() {
  const localPath = path.join(PROJECT_ROOT, '.zerovity', 'integrations', 'jira', 'env-file.js');
  if (fs.existsSync(localPath)) {
    try {
      return require(localPath);
    } catch {
      // fall through to inline fallback below
    }
  }
  return {
    parseEnvFile(text) {
      const result = {};
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        result[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      }
      return result;
    },
  };
}

function writeEnvFile(values) {
  const existing = readExistingEnvFile();
  const merged = { ...existing, ...values };
  const managedKeys = ['PM_TOOL', 'ZEROVITY_JIRA_SITE_URL', 'ZEROVITY_JIRA_EMAIL', 'ZEROVITY_JIRA_API_TOKEN', 'ZEROVITY_JIRA_PROJECT'];
  const lines = [
    '# Managed by scripts/jira-setup.js — DO NOT COMMIT. Contains a secret (ZEROVITY_JIRA_API_TOKEN).',
    '# Re-run `node scripts/jira-setup.js --reconfigure` to update.',
    '',
  ];
  for (const key of managedKeys) {
    if (merged[key] !== undefined) lines.push(`${key}=${merged[key]}`);
  }
  for (const [key, value] of Object.entries(merged)) {
    if (!managedKeys.includes(key)) lines.push(`${key}=${value}`);
  }
  fs.writeFileSync(ENV_FILE, lines.join('\n') + '\n', 'utf8');
  return ENV_FILE;
}

function ensureGitignored() {
  const entry = '.env.zerovity';
  const existing = fs.existsSync(GITIGNORE_FILE) ? fs.readFileSync(GITIGNORE_FILE, 'utf8') : '';
  const alreadyPresent = existing.split(/\r?\n/).some((line) => line.trim() === entry);
  if (alreadyPresent) return false;
  const block = (existing.length && !existing.endsWith('\n') ? '\n' : '') + `\n# Zerovity — PM tool credentials (added by scripts/jira-setup.js)\n${entry}\n`;
  fs.appendFileSync(GITIGNORE_FILE, block, 'utf8');
  return true;
}

function writePlanningConfig({ siteUrl, project, projectName, board }) {
  fs.mkdirSync(path.dirname(PLANNING_CONFIG_FILE), { recursive: true });
  let config = {};
  if (fs.existsSync(PLANNING_CONFIG_FILE)) {
    try {
      config = JSON.parse(fs.readFileSync(PLANNING_CONFIG_FILE, 'utf8'));
    } catch {
      warn('.planning/config.json exists but is not valid JSON — leaving it untouched and skipping this write.');
      return false;
    }
  }
  config.features = config.features || {};
  config.features.pm_tool = 'jira';
  config.features.pm_tool_jira = {
    siteUrl,
    project,
    projectName: projectName || null,
    board: board ? board.name : null,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(PLANNING_CONFIG_FILE, JSON.stringify(config, null, 2) + '\n', 'utf8');
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  log('Jira Cloud setup — this only needs to run once per project.\n');

  const envAlreadySet =
    process.env.ZEROVITY_JIRA_SITE_URL &&
    process.env.ZEROVITY_JIRA_EMAIL &&
    process.env.ZEROVITY_JIRA_API_TOKEN &&
    process.env.ZEROVITY_JIRA_PROJECT;

  let siteUrl, email, project, apiToken;

  if (envAlreadySet && !FORCE_RECONFIGURE) {
    log('ZEROVITY_JIRA_SITE_URL / EMAIL / API_TOKEN / PROJECT already set in the environment — skipping prompts.');
    siteUrl = process.env.ZEROVITY_JIRA_SITE_URL;
    email = process.env.ZEROVITY_JIRA_EMAIL;
    apiToken = process.env.ZEROVITY_JIRA_API_TOKEN;
    project = process.env.ZEROVITY_JIRA_PROJECT;
  } else {
    const existing = readExistingEnvFile();
    siteUrl = (await ask('Jira site URL (e.g. https://your-company.atlassian.net)', existing.ZEROVITY_JIRA_SITE_URL)).replace(/\/+$/, '');
    email = await ask('Atlassian account email (tied to the API token)', existing.ZEROVITY_JIRA_EMAIL);
    project = await ask('Jira project key (exact, case-sensitive, e.g. PROJ)', existing.ZEROVITY_JIRA_PROJECT);
    log('Create an API token at: https://id.atlassian.com/manage-profile/security/api-tokens');
    apiToken = await askHidden('API token');
  }

  if (!siteUrl || !email || !project || !apiToken) {
    return die('Site URL, email, project, and API token are all required. Aborting.');
  }

  log('\nTesting connection...');
  let detected;
  try {
    detected = await detectProjectAndBoard(siteUrl, email, apiToken, project);
  } catch (err) {
    return die(`Connection failed: ${err.message}\nDouble-check the site URL, project key (case-sensitive), the account email, and that the API token is valid.`);
  }
  log(`Connected. Project: ${detected.projectName}. Board: ${detected.board ? detected.board.name : 'none found'}.`);

  // Persist.
  writeEnvFile({
    PM_TOOL: 'jira',
    ZEROVITY_JIRA_SITE_URL: siteUrl,
    ZEROVITY_JIRA_EMAIL: email,
    ZEROVITY_JIRA_API_TOKEN: apiToken,
    ZEROVITY_JIRA_PROJECT: project,
  });
  const gitignoreUpdated = ensureGitignored();
  const planningConfigUpdated = writePlanningConfig({
    siteUrl,
    project,
    projectName: detected.projectName,
    board: detected.board,
  });

  log('\nDone.');
  log(`  Wrote:   ${path.relative(PROJECT_ROOT, ENV_FILE)} (contains the API token — gitignored)`);
  if (gitignoreUpdated) log('  Updated: .gitignore (added .env.zerovity)');
  if (planningConfigUpdated) log('  Updated: .planning/config.json (features.pm_tool = "jira")');
  if (!fs.existsSync(JIRA_CLIENT_PATH)) {
    warn('.zerovity/integrations/jira/client.js not found — re-run the Zerovity installer so commands can actually use this configuration.');
  }

  const projectScaffolded = fs.existsSync(path.join(PROJECT_ROOT, '.planning', 'ROADMAP.md'));
  if (!projectScaffolded) {
    log('\nNext: run /zerovity:new-project (one-time — creates the project scaffold /zerovity:story depends on), then /zerovity:sprint or /zerovity:story <KEY>.');
  } else {
    log('\nNext: run /zerovity:sprint to see current-sprint work items, or /zerovity:story <KEY> to pull one into planning.');
  }
}

main().catch((err) => {
  die(err && err.stack ? err.stack : String(err));
});
