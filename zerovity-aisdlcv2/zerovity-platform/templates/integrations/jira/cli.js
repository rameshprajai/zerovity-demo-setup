#!/usr/bin/env node
'use strict';

/**
 * Zerovity — Jira CLI dispatcher
 * ----------------------------------
 * Thin command-line wrapper around client.js / setup.js so slash commands
 * (/zerovity:story, /zerovity:sprint, /zerovity:ship, /zerovity:jira-story-loop)
 * can shell out via Bash instead of writing ad-hoc `node -e "..."` one-liners.
 * Mirrors templates/integrations/ado/cli.js. Every subcommand prints a
 * single JSON document to stdout on success, and a "[Zerovity] ..." line to
 * stderr with a non-zero exit code on failure.
 *
 * Usage:
 *   node .zerovity/integrations/jira/cli.js test-connection
 *   node .zerovity/integrations/jira/cli.js whoami
 *   node .zerovity/integrations/jira/cli.js my-items [--type "Story"] [--statuses "To Do,In Progress"]
 *   node .zerovity/integrations/jira/cli.js get <key>
 *   node .zerovity/integrations/jira/cli.js comment <key> "<text>"
 *   node .zerovity/integrations/jira/cli.js transition <key> "<Transition name>"
 *   node .zerovity/integrations/jira/cli.js transitions <key>
 *   node .zerovity/integrations/jira/cli.js hierarchy <key> [--depth 2]
 *   node .zerovity/integrations/jira/cli.js sprint [--board "<Board>"] [--name "<Sprint>"]
 *   node .zerovity/integrations/jira/cli.js projects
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
        const issueType = flags.type || 'Story';
        const statuses = flags.statuses ? String(flags.statuses).split(',').map((s) => s.trim()) : undefined;
        const items = await client.getMyAssignedItems({ issueType, ...(statuses ? { statuses } : {}) });
        printJson(items);
        return;
      }

      case 'get': {
        const key = positional[0];
        if (!key) return fail('Usage: cli.js get <key>');
        const issue = await client.getIssue(key);
        printJson(issue);
        return;
      }

      case 'comment': {
        const [key, text] = positional;
        if (!key || !text) return fail('Usage: cli.js comment <key> "<text>"');
        const result = await client.addComment(key, text);
        printJson(result);
        return;
      }

      case 'transition': {
        const [key, name] = positional;
        if (!key || !name) return fail('Usage: cli.js transition <key> "<Transition name>"');
        const result = await client.transitionIssue(key, name);
        printJson(result);
        return;
      }

      case 'transitions': {
        const key = positional[0];
        if (!key) return fail('Usage: cli.js transitions <key>');
        const result = await client.getAvailableTransitions(key);
        printJson(result);
        return;
      }

      case 'hierarchy': {
        const key = positional[0];
        if (!key) return fail('Usage: cli.js hierarchy <key> [--depth 2]');
        const depth = flags.depth ? parseInt(flags.depth, 10) : 2;
        const tree = await client.getIssueHierarchy(key, { maxDepth: depth });
        printJson(tree);
        return;
      }

      case 'sprint': {
        const boardName = flags.board;
        const sprintName = flags.name;
        const result = await client.getSprintItems({ boardName, sprintName });
        printJson(result);
        return;
      }

      case 'projects': {
        const projects = await client.listProjects();
        printJson(projects);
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
