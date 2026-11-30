#!/usr/bin/env node
'use strict';

/**
 * Zerovity — Azure DevOps CLI dispatcher
 * -----------------------------------------
 * Thin command-line wrapper around client.js / setup.js so slash commands
 * (e.g. /zerovity:ado-story-loop) can shell out via Bash instead of writing
 * ad-hoc `node -e "..."` one-liners. Every subcommand prints a single JSON
 * document to stdout on success, and a "[Zerovity] ..." line to stderr with
 * a non-zero exit code on failure.
 *
 * Usage:
 *   node .zerovity/integrations/ado/cli.js test-connection
 *   node .zerovity/integrations/ado/cli.js whoami
 *   node .zerovity/integrations/ado/cli.js my-items [--type "User Story"] [--states "New,Approved"]
 *   node .zerovity/integrations/ado/cli.js get <id>
 *   node .zerovity/integrations/ado/cli.js comment <id> "<text>"
 *   node .zerovity/integrations/ado/cli.js transition <id> "<State>" ["<Reason>"]
 *   node .zerovity/integrations/ado/cli.js states [--type "User Story"]
 *   node .zerovity/integrations/ado/cli.js hierarchy <id> [--depth 3]
 *   node .zerovity/integrations/ado/cli.js sprint [--team "<Team>"] [--iteration "<Path>"]
 *   node .zerovity/integrations/ado/cli.js create-pr <repo> <sourceBranch> <targetBranch> "<title>" "<description>"
 */

const client = require('./client');
const setup = require('./setup');

function fail(message, exitCode = 1) {
  process.stderr.write(`[Zerovity] ${message}\n`);
  process.exitCode = exitCode;
}

function printJson(data) {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n');
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

async function main() {
  const [subcommand, ...rest] = process.argv.slice(2);
  const { flags, positional } = parseFlags(rest);

  if (!subcommand) {
    fail('No subcommand given. See cli.js header for usage.');
    return;
  }

  try {
    switch (subcommand) {
      case 'test-connection': {
        const result = await setup.testConnection();
        printJson(result);
        if (!result.ok) process.exitCode = 1;
        return;
      }

      case 'whoami': {
        const who = await client.whoAmI();
        printJson(who);
        return;
      }

      case 'my-items': {
        const type = flags.type || 'User Story';
        const states = flags.states ? String(flags.states).split(',').map((s) => s.trim()) : undefined;
        const items = await client.getMyAssignedItems({ workItemType: type, ...(states ? { states } : {}) });
        printJson(items);
        return;
      }

      case 'get': {
        const id = positional[0];
        if (!id) return fail('Usage: cli.js get <id>');
        const item = await client.getWorkItem(id);
        printJson(item);
        return;
      }

      case 'comment': {
        const [id, text] = positional;
        if (!id || !text) return fail('Usage: cli.js comment <id> "<text>"');
        const result = await client.addComment(id, text);
        printJson(result);
        return;
      }

      case 'transition': {
        const [id, state, reason] = positional;
        if (!id || !state) return fail('Usage: cli.js transition <id> "<State>" ["<Reason>"]');
        const result = await client.transitionState(id, state, reason ? { reason } : {});
        printJson(result);
        return;
      }

      case 'states': {
        const type = flags.type || 'User Story';
        const states = await client.getValidStates(type);
        printJson(states);
        return;
      }

      case 'hierarchy': {
        const id = positional[0];
        if (!id) return fail('Usage: cli.js hierarchy <id> [--depth 3]');
        const depth = flags.depth ? parseInt(flags.depth, 10) : 3;
        const tree = await client.getWorkItemHierarchy(id, { maxDepth: depth });
        printJson(tree);
        return;
      }

      case 'sprint': {
        const team = flags.team;
        const iterationPath = flags.iteration;
        const result = await client.getSprintItems({ team, iterationPath });
        printJson(result);
        return;
      }

      case 'create-pr': {
        const [repository, sourceBranch, targetBranch, title, description] = positional;
        if (!repository || !sourceBranch || !targetBranch || !title) {
          return fail('Usage: cli.js create-pr <repo> <sourceBranch> <targetBranch> "<title>" "<description>"');
        }
        const pr = await client.createPullRequest({ repository, sourceBranch, targetBranch, title, description: description || '' });
        printJson({ id: pr.pullRequestId, url: pr._links && pr._links.web ? pr._links.web.href : undefined, raw: pr });
        return;
      }

      default:
        fail(`Unknown subcommand: ${subcommand}`);
    }
  } catch (err) {
    fail(err.message || String(err));
  }
}

main();
