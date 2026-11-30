'use strict';

/**
 * Claude settings.json merge:
 *   - once-per-session hooks use SessionStart / SessionEnd (not per-prompt / per-turn)
 *   - registrations written by older installs (relative `node .zerovity/hooks/x.js`, wrong events)
 *     are migrated, never duplicated
 *   - user-authored hooks and permissions are never touched
 *   - hook commands resolve the project root themselves (see hook-command.test.js)
 */

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { mergeClaudeSettings } = require('../../src/install-claude');
const { scriptOfManagedCommand } = require('../../src/hook-command');

console.log('\nclaude-settings.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-claude-settings-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }

const cmds = entries => (entries || []).flatMap(e => (e.hooks || []).map(h => h.command));
/** Names of the Zerovity scripts registered on an event (whatever the command spelling). */
const scripts = entries => cmds(entries).map(scriptOfManagedCommand).filter(Boolean);

// â”€â”€ 1. Fresh install uses the once-per-session events â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
{
  const dir = tmp();
  const settingsPath = path.join(dir, 'settings.json');
  const components = { hooks: new Set(['session-start', 'session-end', 'codebase-context', 'knowledge-sync', 'audit-trail']) };
  mergeClaudeSettings(settingsPath, components, null);
  const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));

  assert.ok(scripts(s.hooks.SessionStart).includes('session-start.js'), 'session-start on SessionStart');
  assert.ok(scripts(s.hooks.SessionStart).includes('codebase-context.js'), 'codebase-context on SessionStart');
  assert.ok(scripts(s.hooks.SessionEnd).includes('session-end.js'), 'session-end on SessionEnd');
  assert.ok(scripts(s.hooks.SessionEnd).includes('knowledge-sync.js'), 'knowledge-sync on SessionEnd');
  assert.ok(!scripts(s.hooks.UserPromptSubmit).includes('codebase-context.js'), 'codebase-context must not run on every prompt');
  assert.ok(!scripts(s.hooks.Stop).includes('session-end.js'), 'session-end must not run on every assistant turn');
  cleanup(dir);
  console.log('  âœ“ fresh install registers session hooks on SessionStart/SessionEnd');
}

// â”€â”€ 2. Old registrations are migrated; user hooks survive â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
{
  const dir = tmp();
  const settingsPath = path.join(dir, 'settings.json');
  const userHook = { hooks: [{ type: 'command', command: 'echo user-owned' }] };
  const old = {
    permissions: { allow: ['Bash(ls)', 'Bash(node:.zerovity/hooks/*.js)'] },
    hooks: {
      UserPromptSubmit: [
        { hooks: [{ type: 'command', command: 'node .zerovity/hooks/session-start.js' }] },
        { hooks: [{ type: 'command', command: 'node .zerovity/hooks/codebase-context.js' }] },
        userHook,
      ],
      Stop: [
        { hooks: [{ type: 'command', command: 'node .zerovity/hooks/session-end.js' }] },
        { hooks: [{ type: 'command', command: 'node .zerovity/hooks/knowledge-sync.js' }] },
      ],
      // Right event, old relative spelling: must be replaced by the new command, not duplicated.
      SessionStart: [
        { hooks: [{ type: 'command', command: 'node .zerovity/hooks/session-start.js' }] },
      ],
    },
  };
  fs.writeFileSync(settingsPath, JSON.stringify(old, null, 2), 'utf8');

  const components = { hooks: new Set(['session-start', 'session-end', 'codebase-context', 'knowledge-sync']) };
  mergeClaudeSettings(settingsPath, components, null);
  // Idempotent: a second run must not duplicate anything.
  mergeClaudeSettings(settingsPath, components, null);
  const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));

  assert.deepStrictEqual(scripts(s.hooks.UserPromptSubmit).filter(n => n === 'session-start.js' || n === 'codebase-context.js'), [],
    'stale UserPromptSubmit registrations are removed');
  assert.ok(cmds(s.hooks.UserPromptSubmit).includes('echo user-owned'), 'user hook preserved');
  // Stop used to carry session-end / knowledge-sync (every assistant turn); it now only carries the
  // console's token-usage collector.
  assert.ok(!scripts(s.hooks.Stop).includes('session-end.js') && !scripts(s.hooks.Stop).includes('knowledge-sync.js'), 'stale Stop registrations are removed');
  assert.deepStrictEqual(scripts(s.hooks.Stop), ['command-events.js'], 'Stop runs the usage collector, once');
  assert.ok(scripts(s.hooks.SubagentStop).includes('command-events.js'), 'SubagentStop runs the usage collector');
  const post = (s.hooks.PostToolUse || []).find(e => e.hooks.some(h => scriptOfManagedCommand(h.command) === 'command-events.js'));
  assert.strictEqual(post.matcher, 'Task|Skill|Read', 'PostToolUse tracks sub-agents, skills and skill reads');
  assert.strictEqual(scripts(s.hooks.SessionStart).filter(n => n === 'session-start.js').length, 1, 'no duplicate registration');
  assert.strictEqual(scripts(s.hooks.SessionEnd).filter(n => n === 'session-end.js').length, 1, 'no duplicate registration');
  assert.ok(!cmds(s.hooks.SessionStart).some(c => c === 'node .zerovity/hooks/session-start.js'), 'legacy relative command replaced');
  assert.ok(s.permissions.allow.includes('Bash(ls)'), 'existing permissions preserved');
  assert.ok(!s.permissions.allow.includes('Bash(node:.zerovity/hooks/*.js)'), 'the never-matching legacy permission rule is dropped');
  assert.ok(s.permissions.allow.includes('Bash(node .zerovity/hooks/:*)'), 'valid prefix rule for Zerovity helper scripts');
  cleanup(dir);
  console.log('  âœ“ older registrations are migrated, user hooks and permissions untouched, idempotent');
}

// â”€â”€ 3. Global scope + "both": hooks registered once â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
{
  const dir = tmp();
  const projectSettings = path.join(dir, 'project-settings.json');
  const globalSettings = path.join(dir, 'global-settings.json');
  const components = { hooks: new Set(['session-start']) };

  mergeClaudeSettings(projectSettings, components, null);
  // The global leg of a "both" install must not register a second copy of every hook.
  mergeClaudeSettings(globalSettings, components, null, { global: true, registerHooks: false });
  const g = JSON.parse(fs.readFileSync(globalSettings, 'utf8'));
  assert.strictEqual(g.hooks, undefined, 'registerHooks:false registers nothing');

  // A plain global install registers a launcher that is safe in projects that do not use Zerovity.
  mergeClaudeSettings(globalSettings, components, null, { global: true, homeHooksDir: path.join(dir, 'home', '.zerovity', 'hooks') });
  const g2 = JSON.parse(fs.readFileSync(globalSettings, 'utf8'));
  const cmd = cmds(g2.hooks.SessionStart)[0];
  assert.ok(/existsSync/.test(cmd), 'global launcher checks the project before running');
  assert.strictEqual(scriptOfManagedCommand(cmd), 'session-start.js');
  cleanup(dir);
  console.log('  âœ“ "both" registers hooks once; a global install is safe in projects without Zerovity');
}

console.log('  All claude-settings tests passed.\n');
