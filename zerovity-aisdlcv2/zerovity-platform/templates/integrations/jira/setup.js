'use strict';

/**
 * Zerovity — Jira Cloud setup / connection check
 * -------------------------------------------------
 * Validates the ZEROVITY_JIRA_* environment variables and performs a
 * lightweight live connection test. Mirrors templates/integrations/ado/setup.js.
 *
 * Usage as a library:
 *   const setup = require('./setup');
 *   const status = await setup.testConnection();
 *
 * Usage as a CLI (invoked by /zerovity:jira-setup):
 *   node .zerovity/integrations/jira/setup.js
 */

const client = require('./client');
const { loadEnvFileOnce } = require('./env-file');

const REQUIRED_VARS = ['ZEROVITY_JIRA_SITE_URL', 'ZEROVITY_JIRA_EMAIL', 'ZEROVITY_JIRA_API_TOKEN', 'ZEROVITY_JIRA_PROJECT'];

function checkEnv() {
  // Load .env.zerovity before reading process.env — otherwise CLI-only callers
  // (e.g. /zerovity:jira-story-loop preflight) see the vars as "missing".
  loadEnvFileOnce();
  const missing = REQUIRED_VARS.filter((k) => !process.env[k]);
  return { ok: missing.length === 0, missing };
}

/**
 * Verifies the configured credentials work by calling /myself and
 * confirming the configured project exists.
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
    const me = await client.whoAmI();
    const project = await client.request(`/project/${encodeURIComponent(cfg.project)}`);
    return {
      ok: true,
      siteUrl: cfg.siteUrl,
      project: project.name || cfg.project,
      projectKey: project.key || cfg.project,
      accountId: me.accountId,
      displayName: me.displayName,
      emailAddress: me.emailAddress,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function printSetupInstructions() {
  process.stdout.write(
    [
      '[Zerovity] Jira Cloud integration — setup',
      '',
      'Set these environment variables (never commit them to a file):',
      '  ZEROVITY_JIRA_SITE_URL     e.g. https://your-company.atlassian.net',
      '  ZEROVITY_JIRA_EMAIL        the Atlassian account email tied to the token',
      '  ZEROVITY_JIRA_API_TOKEN    API token',
      '  ZEROVITY_JIRA_PROJECT      project key, e.g. "PROJ"',
      '',
      'Create an API token at: https://id.atlassian.com/manage-profile/security/api-tokens',
      '',
      'Then verify the connection:',
      '  node .zerovity/integrations/jira/setup.js',
      '  (or run /zerovity:jira-setup from the agent)',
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

  process.stdout.write('[Zerovity] Testing Jira connection...\n');
  const result = await testConnection();
  if (result.ok) {
    process.stdout.write(`[Zerovity] Connected. site=${result.siteUrl} project=${result.project} (${result.projectKey})\n`);
    process.stdout.write(`[Zerovity] Authenticated as: ${result.displayName} <${result.emailAddress}>\n`);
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
