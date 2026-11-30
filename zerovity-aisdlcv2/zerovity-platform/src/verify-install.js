'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { getPlatform } = require('./platform-paths');
const { resolveAgents } = require('./agent-install');
const { scriptOfManagedCommand } = require('./hook-command');

/**
 * Post-install verification.
 *
 * Two layers:
 *   1. presence - the files each platform needs exist (stack.json, engine, instruction files);
 *   2. contract - what was written is something the host tool will actually load: skills are
 *      `<name>/SKILL.md` directories whose frontmatter name matches, every agent a workflow
 *      spawns is registered under its own id in the tool's native format, hooks are wired to
 *      scripts that exist, and no file carries keys the tool's config schema rejects.
 *
 * The contract layer runs when the installed component list is known (passed as
 * `options.components`, or read from .zerovity/stack.json).
 *
 * @param {object} options
 * @param {string} options.targetDir - Installation root directory
 * @param {string[]} options.platforms - List of installed platforms
 * @param {boolean} [options.skipVerify] - Skip verification entirely
 * @param {object} [options.components] - { skills: Set|string[], agents: Set|string[], hooks: Set|string[] }
 * @returns {{ success: boolean, errors: string[], warnings: string[] }}
 */
function verifyInstall(options) {
  if (options.skipVerify) {
    return { success: true, errors: [], warnings: ['Verification skipped (--skip-verify)'] };
  }

  const { targetDir, platforms = [] } = options;
  const errors = [];
  const warnings = [];

  function checkFile(relPath, label) {
    const full = path.join(targetDir, relPath);
    if (!fs.existsSync(full)) {
      errors.push(`Missing ${label}: ${relPath}`);
      return false;
    }
    return true;
  }

  function checkDir(relPath, label) {
    const full = path.join(targetDir, relPath);
    try {
      const stat = fs.statSync(full);
      if (!stat.isDirectory()) {
        errors.push(`Expected directory but found file: ${relPath}`);
        return false;
      }
      const entries = fs.readdirSync(full);
      if (entries.length === 0) {
        warnings.push(`Empty directory: ${relPath} (${label})`);
      }
      return true;
    } catch (_) {
      errors.push(`Missing directory ${label}: ${relPath}`);
      return false;
    }
  }

  // Always check .zerovity/stack.json
  checkFile('.zerovity/stack.json', 'stack config');

  // Check Zerovity engine (always at ~/.claude/get-things-done/ regardless of scope)
  if (platforms.includes('claude')) {
    const gtdHome = path.join(os.homedir(), '.claude', 'get-things-done');
    const checkGtdDir = (sub, label) => {
      const full = path.join(gtdHome, sub);
      if (!fs.existsSync(full)) {
        errors.push(`Missing Zerovity engine ${label}: ~/.claude/get-things-done/${sub}`);
      }
    };
    checkGtdDir('workflows', 'workflows');
    checkGtdDir('references', 'references');
    checkGtdDir('contexts', 'contexts');
    checkGtdDir('agents', 'agents');
    checkGtdDir('templates', 'templates');
    checkGtdDir('bin/zerovity-tools.cjs', 'zerovity-tools binary');
  }

  // Every non-Claude platform uses the project-local engine copy.
  const ENGINE_PLATFORMS = ['vscode', 'cursor', 'codex', 'opencode', 'gemini', 'antigravity', 'copilot-cli', 'kiro'];
  if (platforms.some(p => ENGINE_PLATFORMS.includes(p))) {
    checkFile('.zerovity/engine/bin/zerovity-tools.cjs', 'project workflow engine');
    checkDir('.zerovity/engine/workflows', 'project workflow engine workflows');
  }

  // Per-platform presence checks.
  if (platforms.includes('claude')) {
    checkFile('CLAUDE.md', 'CLAUDE.md');
    checkDir('.claude/commands/zerovity', 'Zerovity commands (/zerovity: namespace)');
    checkFile('.claude/settings.json', 'Claude settings');
  }

  if (platforms.includes('vscode')) {
    checkFile('.github/copilot-instructions.md', 'Copilot instructions');
    checkFile('AGENTS.md', 'AGENTS.md');
    // Settings.json might not exist if VS Code wasn't configured yet
    if (!fs.existsSync(path.join(targetDir, '.vscode', 'settings.json'))) {
      warnings.push('Missing .vscode/settings.json — will be created on first VS Code open');
    }
  }

  if (platforms.includes('cursor')) {
    checkDir('.cursor/rules', 'Cursor rules');
    checkFile('AGENTS.md', 'AGENTS.md');
  }

  if (platforms.includes('codex')) {
    checkFile('AGENTS.md', 'AGENTS.md (Codex reads the project-root file)');
    checkDir('.codex/agents', 'Codex agents');
  }

  if (platforms.includes('opencode')) {
    checkFile('AGENTS.md', 'AGENTS.md');
    checkFile('.opencode/plugins/zerovity.js', 'OpenCode hook bridge');
  }

  if (platforms.includes('gemini')) {
    checkFile('GEMINI.md', 'GEMINI.md');
    checkFile('AGENTS.md', 'AGENTS.md');
  }

  if (platforms.includes('antigravity')) {
    checkFile('GEMINI.md', 'GEMINI.md');
    checkFile('AGENTS.md', 'AGENTS.md');
    checkDir('.agents/skills', 'Antigravity skills');
  }

  if (platforms.includes('copilot-cli')) {
    checkFile('.github/copilot-instructions.md', 'Copilot instructions');
    checkFile('AGENTS.md', 'AGENTS.md');
  }

  if (platforms.includes('kiro')) {
    checkDir('.kiro/skills', 'Kiro skills');
    checkDir('.kiro/agents', 'Kiro agents');
    checkDir('.kiro/powers', 'Kiro powers');
    checkDir('.kiro/steering', 'Kiro steering');
    checkDir('.kiro/hooks', 'Kiro hooks');
    checkFile('.kiro/steering/tech-stack.md', 'Kiro tech-stack steering');
    checkFile('.kiro/steering/coding-standards.md', 'Kiro coding-standards steering');
    checkFile('AGENTS.md', 'AGENTS.md');
  }

  // Contract layer
  const components = loadComponents(options, targetDir);
  if (components) verifyContract(targetDir, platforms, components, errors, warnings);

  return {
    success: errors.length === 0,
    errors,
    warnings,
  };
}

// ── Contract checks ───────────────────────────────────────────────────────────

function loadComponents(options, targetDir) {
  const asSet = v => (v instanceof Set ? v : new Set(v || []));
  if (options.components) {
    return { skills: asSet(options.components.skills), agents: asSet(options.components.agents), hooks: asSet(options.components.hooks) };
  }
  try {
    const stack = JSON.parse(fs.readFileSync(path.join(targetDir, '.zerovity', 'stack.json'), 'utf8'));
    const ic = stack.installed_components;
    if (ic && Array.isArray(ic.skills) && ic.skills.length) {
      return { skills: asSet(ic.skills), agents: asSet(ic.agents), hooks: asSet(ic.hooks) };
    }
  } catch (_) { /* no stack data: presence checks only */ }
  return null;
}

function frontmatter(text) {
  const m = String(text).replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const get = k => { const x = m[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm')); return x ? x[1].trim().replace(/^["']|["']$/g, '') : null; };
  return { name: get('name'), description: get('description') };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return undefined; }
}

function verifyContract(targetDir, platforms, components, errors, warnings) {
  const at = rel => path.join(targetDir, ...rel.split('/'));

  // Core runtime: hooks resolve under a CommonJS marker, so a project with "type": "module" still works.
  if (fs.existsSync(at('.zerovity/hooks'))) {
    const marker = readJson(at('.zerovity/package.json'));
    if (!marker || marker.type !== 'commonjs') {
      errors.push('Missing .zerovity/package.json {"type":"commonjs"} marker: hooks fail in projects whose package.json sets "type": "module"');
    }
  }

  for (const key of platforms) {
    const p = getPlatform(key);
    if (!p) continue;

    // Skills: <skillsDir>/<name>/SKILL.md with matching frontmatter.
    for (const skill of components.skills) {
      const f = at(`${p.skillsDir}/${skill}/SKILL.md`);
      if (!fs.existsSync(f)) { errors.push(`${key}: skill '${skill}' not found at ${p.skillsDir}/${skill}/SKILL.md`); continue; }
      const fm = frontmatter(fs.readFileSync(f, 'utf8'));
      if (!fm || fm.name !== skill || !fm.description) {
        errors.push(`${key}: ${p.skillsDir}/${skill}/SKILL.md needs frontmatter with name '${skill}' and a description`);
      }
    }
    if (p.commandsAs === 'skills' && key !== 'kiro' && !fs.existsSync(at(`${p.skillsDir}/zerovity-new-project/SKILL.md`))) {
      errors.push(`${key}: commands are surfaced as skills but zerovity-new-project is missing from ${p.skillsDir}/`);
    }

    // Agents: every agent a workflow can spawn exists under its own id, in the tool's native format.
    if (key !== 'kiro') {
      for (const a of resolveAgents({ agents: components.agents })) {
        const f = at(`${p.agentsDir}/${a.id}${p.agentExt}`);
        if (!fs.existsSync(f)) { errors.push(`${key}: agent '${a.id}' not registered at ${p.agentsDir}/${a.id}${p.agentExt}`); continue; }
        const text = fs.readFileSync(f, 'utf8');
        if (p.agentFormat === 'toml') {
          if (!new RegExp(`^name = "${a.id}"$`, 'm').test(text) || !/^developer_instructions = /m.test(text)) {
            errors.push(`${key}: ${p.agentsDir}/${a.id}${p.agentExt} is not a valid Codex agent (needs name and developer_instructions)`);
          }
        } else {
          const fm = frontmatter(text);
          if (!fm || !fm.description) errors.push(`${key}: ${p.agentsDir}/${a.id}${p.agentExt} has no description frontmatter`);
          else if (key !== 'opencode' && fm.name !== a.id) errors.push(`${key}: ${p.agentsDir}/${a.id}${p.agentExt} frontmatter name '${fm.name}' != '${a.id}'`);
        }
      }
    }

    // Hooks wired to scripts that exist.
    if (key === 'claude') {
      const settings = readJson(at('.claude/settings.json'));
      if (settings === undefined) errors.push('claude: .claude/settings.json is not valid JSON');
      else if (settings && settings.hooks) {
        for (const entries of Object.values(settings.hooks)) {
          for (const entry of (entries || [])) {
            for (const h of ((entry && entry.hooks) || [])) {
              const script = scriptOfManagedCommand(h.command);
              if (script && !fs.existsSync(at(`.zerovity/hooks/${script}`))) {
                const home = path.join(os.homedir(), '.zerovity', 'hooks', script);
                if (!fs.existsSync(home)) errors.push(`claude: hook '${script}' is registered but the script is not installed`);
              }
            }
          }
        }
      }
    }
    if (key === 'cursor') {
      const hooks = readJson(at('.cursor/hooks.json'));
      if (components.hooks.size > 0) {
        if (!hooks || !hooks.hooks) errors.push('cursor: .cursor/hooks.json missing - Cursor only runs hooks listed there, so none of Zerovity\'s hooks would fire');
        else if (!fs.existsSync(at('.zerovity/hooks/cursor-hook.js'))) errors.push('cursor: hooks.json references .zerovity/hooks/cursor-hook.js, which is not installed');
      }
    }
    if (key === 'opencode' && fs.existsSync(at('opencode.json'))) {
      const cfg = readJson(at('opencode.json'));
      if (cfg && cfg.generated_by === 'zerovity-platform') errors.push('opencode: opencode.json contains Zerovity metadata keys that OpenCode\'s config schema rejects');
    }
    if (key === 'codex' && fs.existsSync(at('.codex/config.toml'))) {
      if (/^# Zerovity Codex Configuration/m.test(fs.readFileSync(at('.codex/config.toml'), 'utf8'))) {
        warnings.push('codex: .codex/config.toml holds legacy Zerovity metadata sections (re-run the installer to remove them)');
      }
    }
  }
}

module.exports = { verifyInstall, verifyContract };
