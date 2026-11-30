'use strict';

/**
 * Zerovity — Azure DevOps (ADO) setup / connection check
 * -------------------------------------------------------
 * Validates the ZEROVITY_ADO_* environment variables and performs a
 * lightweight live connection test against the configured Azure DevOps
 * organization/project. Ships no secrets to disk — credentials are read
 * from the environment only, per Zerovity's ZEROVITY_ env-var convention.
 *
 * Usage as a library:
 *   const setup = require('./setup');
 *   const status = await setup.testConnection();
 *
 * Usage as a CLI (invoked by /zerovity:ado-setup):
 *   node .zerovity/integrations/ado/setup.js
 */

const client = require('./client');

const REQUIRED_VARS = ['ZEROVITY_ADO_ORG_URL', 'ZEROVITY_ADO_PROJECT', 'ZEROVITY_ADO_PAT'];

/** @returns {{ok: boolean, missing: string[]}} */
function checkEnv() {
  const missing = REQUIRED_VARS.filter((k) => !process.env[k]);
  return { ok: missing.length === 0, missing };
}

/**
 * Verifies the configured credentials actually work by calling a
 * lightweight, read-only ADO endpoint (project metadata).
 * @returns {Promise<{ok: boolean, org?: string, project?: string, projectId?: string, error?: string}>}
 */
async function testConnection() {
  const { ok, missing } = checkEnv();
  if (!ok) {
    return { ok: false, error: `Missing required env var(s): ${missing.join(', ')}` };
  }

  let cfg;
  try {
    cfg = client.getConfig();
  } catch (err) {
    return { ok: false, error: err.message };
  }

  try {
    const url = `${cfg.orgUrl}/_apis/projects/${encodeURIComponent(cfg.project)}?api-version=${cfg.apiVersion}`;
    const res = await fetch(url, {
      headers: {
        Authorization: 'Basic ' + Buffer.from(':' + cfg.pat).toString('base64'),
        Accept: 'application/json',
      },
    });
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}: ${json.message || res.statusText}` };
    }
    return { ok: true, org: cfg.orgUrl, project: cfg.project, projectId: json.id };
  } catch (err) {
    return { ok: false, error: `Network error: ${err.message}` };
  }
}

function printSetupInstructions() {
  process.stdout.write(
    [
      '[Zerovity] Azure DevOps integration — setup',
      '',
      'Set these environment variables (never commit them to a file):',
      '  ZEROVITY_ADO_ORG_URL       e.g. https://dev.azure.com/your-org',
      '  ZEROVITY_ADO_PROJECT       e.g. "Your Project Name"',
      '  ZEROVITY_ADO_PAT           Personal Access Token — scope: Work Items (Read & Write)',
      '',
      'Optional:',
      '  ZEROVITY_ADO_API_VERSION   default "7.1"',
      '',
      'Create a PAT at: https://dev.azure.com/{your-org}/_usersSettings/tokens',
      '',
      'Then verify the connection:',
      '  node .zerovity/integrations/ado/setup.js',
      '  (or run /zerovity:ado-setup from the agent)',
      '',
    ].join('\n')
  );
}

async function main() {
  const { ok, missing } = checkEnv();
  if (!ok) {
    printSetupInstructions();
    process.stderr.write(`[Zerovity] Not configured — missing: ${missing.join(', ')}\n`);
    process.exitCode = 1;
    return;
  }

  process.stdout.write('[Zerovity] Testing Azure DevOps connection...\n');
  const result = await testConnection();
  if (result.ok) {
    process.stdout.write(`[Zerovity] Connected. org=${result.org} project=${result.project} (id=${result.projectId})\n`);
    try {
      const who = await client.whoAmI();
      process.stdout.write(`[Zerovity] Authenticated as: ${who.displayName} <${who.emailAddress}>\n`);
    } catch (err) {
      process.stdout.write(`[Zerovity] Warning: connected, but whoami failed: ${err.message}\n`);
    }
    process.exitCode = 0;
  } else {
    process.stderr.write(`[Zerovity] Connection failed: ${result.error}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = { checkEnv, testConnection, printSetupInstructions, REQUIRED_VARS };
