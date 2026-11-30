#!/usr/bin/env node
'use strict';

/**
 * Zerovity — Azure DevOps one-time setup wizard
 * ------------------------------------------------
 * Run once per project: `node scripts/ado-setup.js`
 *
 * Prompts for the ADO org URL, project, and a Personal Access Token,
 * verifies the connection live, detects the project's process template
 * (Agile/Scrum/CMMI/custom) and team, then persists:
 *
 *   - `.env.zerovity`        (project root, gitignored) — PM_TOOL + the
 *                             ADO org/project/PAT. Contains the secret.
 *   - `.planning/config.json` (existing Zerovity config store) — only the
 *                             non-secret `features.pm_tool` /
 *                             `features.pm_tool_ado` metadata, so every
 *                             workflow that already reads config via
 *                             `zerovity-tools.cjs query config-get` can see which
 *                             PM tool is configured without touching the
 *                             secret file.
 *
 * Re-running is safe: if ZEROVITY_ADO_ORG_URL / ZEROVITY_ADO_PROJECT /
 * ZEROVITY_ADO_PAT are already set in the environment (e.g. CI), the
 * wizard skips prompting and just verifies + writes/refreshes config.
 * Pass --reconfigure to force interactive prompts even when env vars are
 * already set.
 *
 * Zero dependencies — Node built-ins only (readline, fs, path, https via
 * global fetch), consistent with the rest of the Zerovity platform.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const PROJECT_ROOT = process.cwd();
const ENV_FILE = path.join(PROJECT_ROOT, '.env.zerovity');
const GITIGNORE_FILE = path.join(PROJECT_ROOT, '.gitignore');
const PLANNING_CONFIG_FILE = path.join(PROJECT_ROOT, '.planning', 'config.json');
const ADO_CLIENT_PATH = path.join(PROJECT_ROOT, '.zerovity', 'integrations', 'ado', 'client.js');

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
// Prompting helpers (zero-dependency; PAT input is masked with *)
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
      // Not an interactive terminal (piped input, CI) — fall back to a
      // plain (visible) readline prompt rather than failing.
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
    const BACKSPACE_DEL = String.fromCharCode(127); // most terminals (macOS/Linux) send this for Backspace
    const BACKSPACE_BS = String.fromCharCode(8); // some terminals send this instead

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
// ADO API helpers (direct fetch — kept independent of client.js so the
// wizard can run its own discovery calls that client.js doesn't expose)
// ---------------------------------------------------------------------------

function authHeader(pat) {
  return 'Basic ' + Buffer.from(':' + pat).toString('base64');
}

async function adoGet(orgUrl, pat, pathAndQuery, apiVersion) {
  const sep = pathAndQuery.includes('?') ? '&' : '?';
  const url = `${orgUrl}${pathAndQuery}${sep}api-version=${apiVersion}`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader(pat), Accept: 'application/json' },
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${json.message || res.statusText}`);
  }
  return json;
}

async function detectProcessTemplateAndTeams(orgUrl, project, pat, apiVersion) {
  const projectInfo = await adoGet(
    orgUrl,
    pat,
    `/_apis/projects/${encodeURIComponent(project)}?includeCapabilities=true`,
    apiVersion
  );
  const processTemplate =
    (projectInfo.capabilities &&
      projectInfo.capabilities.processTemplate &&
      projectInfo.capabilities.processTemplate.templateName) ||
    null;

  let teams = [];
  try {
    const teamsResult = await adoGet(
      orgUrl,
      pat,
      `/_apis/projects/${encodeURIComponent(projectInfo.id || project)}/teams`,
      apiVersion
    );
    teams = (teamsResult.value || []).map((t) => t.name);
  } catch (err) {
    warn(`Could not list teams: ${err.message}`);
  }

  return { processTemplate, teams, projectId: projectInfo.id };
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
  const localPath = path.join(PROJECT_ROOT, '.zerovity', 'integrations', 'ado', 'env-file.js');
  if (fs.existsSync(localPath)) {
    try {
      return require(localPath);
    } catch {
      // fall through to inline fallback below
    }
  }
  // Minimal inline fallback so this script never hard-depends on install order.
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
  const managedKeys = ['PM_TOOL', 'ZEROVITY_ADO_ORG_URL', 'ZEROVITY_ADO_PROJECT', 'ZEROVITY_ADO_PAT'];
  const lines = [
    '# Managed by scripts/ado-setup.js — DO NOT COMMIT. Contains a secret (ZEROVITY_ADO_PAT).',
    '# Re-run `node scripts/ado-setup.js --reconfigure` to update.',
    '',
  ];
  for (const key of managedKeys) {
    if (merged[key] !== undefined) lines.push(`${key}=${merged[key]}`);
  }
  // Preserve any unrelated keys someone else added to this file (e.g. a
  // future jira-side counterpart) rather than dropping them.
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
  const block = (existing.length && !existing.endsWith('\n') ? '\n' : '') + `\n# Zerovity — PM tool credentials (added by scripts/ado-setup.js)\n${entry}\n`;
  fs.appendFileSync(GITIGNORE_FILE, block, 'utf8');
  return true;
}

function writePlanningConfig({ processTemplate, team, orgUrl, project }) {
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
  config.features.pm_tool = 'ado';
  config.features.pm_tool_ado = {
    orgUrl,
    project,
    processTemplate: processTemplate || null,
    team: team || null,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(PLANNING_CONFIG_FILE, JSON.stringify(config, null, 2) + '\n', 'utf8');
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  log('Azure DevOps setup — this only needs to run once per project.\n');

  const envAlreadySet =
    process.env.ZEROVITY_ADO_ORG_URL && process.env.ZEROVITY_ADO_PROJECT && process.env.ZEROVITY_ADO_PAT;

  let orgUrl, project, pat;

  if (envAlreadySet && !FORCE_RECONFIGURE) {
    log('ZEROVITY_ADO_ORG_URL / ZEROVITY_ADO_PROJECT / ZEROVITY_ADO_PAT already set in the environment — skipping prompts.');
    orgUrl = process.env.ZEROVITY_ADO_ORG_URL;
    project = process.env.ZEROVITY_ADO_PROJECT;
    pat = process.env.ZEROVITY_ADO_PAT;
  } else {
    const existing = readExistingEnvFile();
    orgUrl = (await ask('Azure DevOps org URL (e.g. https://dev.azure.com/your-org)', existing.ZEROVITY_ADO_ORG_URL)).replace(/\/+$/, '');
    project = await ask('Azure DevOps project name (exact, case-sensitive)', existing.ZEROVITY_ADO_PROJECT);
    log(`Create a PAT at: ${orgUrl}/_usersSettings/tokens (scope: Work Items — Read & Write)`);
    pat = await askHidden('Personal Access Token');
  }

  if (!orgUrl || !project || !pat) {
    return die('Org URL, project, and PAT are all required. Aborting.');
  }

  log('\nTesting connection...');
  let detected;
  try {
    detected = await detectProcessTemplateAndTeams(orgUrl, project, pat, '7.1');
  } catch (err) {
    return die(`Connection failed: ${err.message}\nDouble-check the org URL, project name (case-sensitive), and that the PAT has Work Items (Read & Write) scope.`);
  }
  log(`Connected. Process template: ${detected.processTemplate || 'unknown'}. Teams found: ${detected.teams.length ? detected.teams.join(', ') : 'none'}.`);

  let team = detected.teams[0] || null;
  if (detected.teams.length > 1 && (!envAlreadySet || FORCE_RECONFIGURE)) {
    const choice = await ask(`Multiple teams found. Pick one (${detected.teams.join(', ')})`, detected.teams[0]);
    if (detected.teams.includes(choice)) team = choice;
  }

  // Persist.
  writeEnvFile({
    PM_TOOL: 'ado',
    ZEROVITY_ADO_ORG_URL: orgUrl,
    ZEROVITY_ADO_PROJECT: project,
    ZEROVITY_ADO_PAT: pat,
  });
  const gitignoreUpdated = ensureGitignored();
  const planningConfigUpdated = writePlanningConfig({
    processTemplate: detected.processTemplate,
    team,
    orgUrl,
    project,
  });

  log('\nDone.');
  log(`  Wrote:   ${path.relative(PROJECT_ROOT, ENV_FILE)} (contains the PAT — gitignored)`);
  if (gitignoreUpdated) log('  Updated: .gitignore (added .env.zerovity)');
  if (planningConfigUpdated) log('  Updated: .planning/config.json (features.pm_tool = "ado")');
  if (!fs.existsSync(ADO_CLIENT_PATH)) {
    warn('.zerovity/integrations/ado/client.js not found — re-run the Zerovity installer so commands can actually use this configuration.');
  }
  const projectScaffolded = fs.existsSync(path.join(PROJECT_ROOT, '.planning', 'ROADMAP.md'));
  if (!projectScaffolded) {
    log('\nNext: run /zerovity:new-project (one-time — creates the project scaffold /zerovity:story and /zerovity:discuss-phase depend on), then /zerovity:sprint or /zerovity:story <ID>.');
  } else {
    log('\nNext: run /zerovity:sprint to see current-sprint work items, or /zerovity:story <ID> to pull one into planning.');
  }
}

main().catch((err) => {
  die(err && err.stack ? err.stack : String(err));
});
