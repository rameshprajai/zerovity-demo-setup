'use strict';

/**
 * Zerovity model routing
 * ----------------------
 * One config file, `.zerovity/models.json`, decides which model each agent uses
 * and what to try when that model is unavailable. Zero dependencies; the same
 * module is used by the installer, the `/zerovity:models` command and any
 * orchestrator that spawns agents.
 *
 * Concepts
 *   class     reasoning | standard | fast - what kind of work an agent does
 *   profile   maps each class to a model alias (quality / balanced / budget / inherit)
 *   alias     opus | sonnet | haiku | inherit | a specific model id
 *   chain     the ordered list of models to try for an agent: its own, then fallbacks
 *   platform  claude | kiro | opencode | ... - turns an alias into that tool's model id
 *
 * 'inherit' means "use whatever the session/runtime is using" and is always a
 * safe last resort.
 *
 * CLI (run from the project root):
 *   node .zerovity/hooks/lib/models.cjs show
 *   node .zerovity/hooks/lib/models.cjs resolve <agent> [--platform claude] [--attempt N]
 *   node .zerovity/hooks/lib/models.cjs next <agent> <failedModel> [--reason unavailable|quality] [--platform claude]
 *   node .zerovity/hooks/lib/models.cjs set-profile <quality|balanced|budget|inherit>
 *   node .zerovity/hooks/lib/models.cjs set <agent> <model|inherit|default>
 *   node .zerovity/hooks/lib/models.cjs render          apply the config to installed agent files
 */

const fs = require('fs');
const path = require('path');

const CONFIG_REL = path.join('.zerovity', 'models.json');

const DEFAULTS = {
  version: 1,
  profile: 'balanced',
  profiles: {
    quality:  { reasoning: 'opus',    standard: 'opus',    fast: 'sonnet' },
    // reasoning stays on the session model: it is the one place a stronger model
    // pays off, and it avoids pinning a model the user's plan may not include.
    balanced: { reasoning: 'inherit', standard: 'sonnet',  fast: 'haiku'  },
    budget:   { reasoning: 'sonnet',  standard: 'sonnet',  fast: 'haiku'  },
    inherit:  { reasoning: 'inherit', standard: 'inherit', fast: 'inherit' },
  },
  // Agent -> class. Anything not listed uses defaultClass. Planning, architecture,
  // security and orchestration benefit from a strong model; mechanical upkeep does not.
  agents: {
    planner: 'reasoning', architect: 'reasoning', 'security-reviewer': 'reasoning',
    'spec-writer': 'reasoning', 'migration-analyst': 'reasoning', 'workflow-orchestrator': 'reasoning',
    'governance-auditor': 'reasoning',
    'tdd-guide': 'standard', 'code-reviewer': 'standard', 'build-error-resolver': 'standard',
    'refactor-cleaner': 'standard', 'database-reviewer': 'standard', 'csharp-reviewer': 'standard',
    'go-reviewer': 'standard', 'go-build-resolver': 'standard', 'python-reviewer': 'standard',
    'e2e-runner': 'standard', 'compliance-checker': 'standard', 'invariant-catalog': 'standard',
    'client-onboarder': 'standard',
    'doc-updater': 'fast', 'dependency-analyzer': 'fast', 'knowledge-curator': 'fast', 'adr-writer': 'fast',
    // Workflow-engine agents (the ones the workflows spawn by name). Planning and security
    // benefit from a strong model; read-only mapping/classification work does not. Anything not
    // listed (executor, verifier, plan-checker, researchers, debugger, ...) uses defaultClass.
    'codebase-mapper': 'fast',
    roadmapper: 'reasoning', 'security-auditor': 'reasoning', 'eval-planner': 'reasoning',
    'doc-classifier': 'fast', 'doc-synthesizer': 'fast', 'doc-verifier': 'fast',
    'intel-updater': 'fast', 'user-profiler': 'fast', 'research-synthesizer': 'fast',
    'pattern-mapper': 'fast',
    // Template specialists that share a name with an engine agent are installed as zerovity-ent-<name>.
    'ent-planner': 'reasoning', 'ent-code-reviewer': 'standard', 'ent-dependency-analyzer': 'fast',
  },
  defaultClass: 'standard',
  overrides: {},
  // Tried in order after a model is unavailable (not found, rate limited, blocked).
  fallbacks: { opus: ['sonnet'], sonnet: ['inherit'], haiku: ['inherit'], inherit: [] },
  // Soft failures (verification inconclusive, review flagged) can move UP a tier.
  escalation: { enabled: false, order: ['haiku', 'sonnet', 'opus'] },
  // alias -> model id for tools whose ids differ. Empty = leave that tool on its default.
  platformModels: {},
};

const CLASSES = ['reasoning', 'standard', 'fast'];

// ── Config ───────────────────────────────────────────────────────────────────

function configPath(cwd) { return path.join(cwd, CONFIG_REL); }

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/** Merge `over` onto `base` one level of objects deep (arrays/scalars replace). */
function merge(base, over) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  if (!isObj(over)) return out;
  for (const [k, v] of Object.entries(over)) {
    out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  }
  return out;
}

/**
 * Load the project config over the defaults. A missing or malformed file yields
 * the defaults (with a `warning`) so routing never blocks work.
 * @returns {{ config: object, warning?: string }}
 */
function loadConfig(cwd) {
  let user = {};
  let warning;
  try {
    user = JSON.parse(fs.readFileSync(configPath(cwd), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') warning = `models.json unreadable (${e.message}); using defaults`;
  }
  return { config: merge(DEFAULTS, user), warning };
}

// ── Resolution ───────────────────────────────────────────────────────────────

function agentClass(config, agent) {
  const c = config.agents[agent] || config.defaultClass;
  return CLASSES.includes(c) ? c : 'standard';
}

/** The model alias an agent is configured for (before fallback / platform mapping). */
function aliasFor(config, agent) {
  if (config.overrides[agent]) return config.overrides[agent];
  const profile = config.profiles[config.profile] || config.profiles.balanced;
  return profile[agentClass(config, agent)] || 'inherit';
}

/** Ordered, de-duplicated list of aliases to try for an agent; always ends in 'inherit'. */
function chain(config, agent) {
  const out = [];
  const add = a => { if (a && !out.includes(a)) out.push(a); };
  const first = aliasFor(config, agent);
  add(first);
  for (const fb of (config.fallbacks[first] || [])) add(fb);
  add('inherit');
  return out;
}

/** Translate an alias into the target tool's model id, or null to leave the tool on its default. */
function platformModel(config, platform, alias) {
  if (!alias || alias === 'inherit') return null;
  const map = config.platformModels[platform];
  if (isObj(map) && map[alias]) return map[alias];
  // Claude Code understands the aliases (and full ids) directly.
  if (platform === 'claude') return alias;
  return null; // no known id for this tool: leave it on its own default
}

/**
 * @param {string} cwd
 * @param {string} agent  e.g. 'planner' (the zerovity- prefix is accepted)
 * @param {{ platform?: string, attempt?: number }} [opts]
 */
function resolve(cwd, agent, opts = {}) {
  const { config, warning } = loadConfig(cwd);
  const name = String(agent).replace(/^zerovity-/, '');
  const platform = opts.platform || 'claude';
  const attempt = Math.max(0, opts.attempt | 0);
  const aliases = chain(config, name);
  const alias = aliases[Math.min(attempt, aliases.length - 1)];
  return {
    agent: name,
    class: agentClass(config, name),
    profile: config.profile,
    alias,
    model: platformModel(config, platform, alias), // null = inherit
    chain: aliases,
    attempt,
    exhausted: attempt >= aliases.length - 1,
    ...(warning ? { warning } : {}),
  };
}

/**
 * What to run next after `failedModel` did not work.
 *   reason 'unavailable' (default): walk the fallback chain.
 *   reason 'quality': escalate one tier up when escalation is enabled, otherwise retry the same model.
 */
function next(cwd, agent, failedModel, opts = {}) {
  const { config } = loadConfig(cwd);
  const name = String(agent).replace(/^zerovity-/, '');
  const platform = opts.platform || 'claude';
  const reason = opts.reason || 'unavailable';

  if (reason === 'quality') {
    const order = config.escalation.order || [];
    const i = order.indexOf(failedModel);
    const up = config.escalation.enabled && i >= 0 && i < order.length - 1 ? order[i + 1] : failedModel;
    return { agent: name, reason, alias: up, model: platformModel(config, platform, up), escalated: up !== failedModel };
  }

  const aliases = chain(config, name);
  const i = aliases.indexOf(failedModel);
  const alias = i >= 0 && i < aliases.length - 1 ? aliases[i + 1] : 'inherit';
  return { agent: name, reason, alias, model: platformModel(config, platform, alias), exhausted: alias === 'inherit' };
}

// ── Rendering into installed agent files ─────────────────────────────────────

/**
 * Set or remove `model:` in a markdown file's YAML frontmatter. Files without
 * frontmatter are returned unchanged. A null model removes the line.
 */
function setFrontmatterModel(md, model) {
  const m = md.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!m) return md;
  const nl = m[1].includes('\r') ? '\r\n' : '\n';
  let lines = m[2].split(/\r?\n/).filter(l => !/^model:\s*/.test(l));
  if (model) lines.push(`model: ${model}`);
  return m[1] + lines.join(nl) + m[3] + md.slice(m[0].length);
}

function listFiles(dir, re) {
  try { return fs.readdirSync(dir).filter(f => re.test(f)).map(f => path.join(dir, f)); }
  catch (_) { return []; }
}

/**
 * Apply the config to every installed Zerovity agent file we know how to route:
 * Claude (.claude/agents/zerovity-*.md), OpenCode (.opencode/agents/zerovity-*.md)
 * and Kiro (.kiro/agents/zerovity-*.md for the IDE and *.json for the CLI). A tool is left on its own default
 * unless an id is known for it (always for Claude; via platformModels otherwise).
 *
 * @returns {{ updated: number, files: string[] }}
 */
function render(cwd) {
  const { config } = loadConfig(cwd);
  const files = [];
  const agentOf = file => path.basename(file).replace(/^zerovity-/, '').replace(/\.(md|json)$/, '');

  const targets = [
    { platform: 'claude',   dir: path.join(cwd, '.claude', 'agents'),   re: /^zerovity-.+\.md$/,   kind: 'md' },
    { platform: 'opencode', dir: path.join(cwd, '.opencode', 'agents'), re: /^zerovity-.+\.md$/,   kind: 'md' },
    { platform: 'kiro',     dir: path.join(cwd, '.kiro', 'agents'),     re: /^zerovity-.+\.md$/,   kind: 'md' },   // IDE
    { platform: 'kiro',     dir: path.join(cwd, '.kiro', 'agents'),     re: /^zerovity-.+\.json$/, kind: 'json' },  // CLI
  ];

  for (const t of targets) {
    for (const file of listFiles(t.dir, t.re)) {
      const model = platformModel(config, t.platform, chain(config, agentOf(file))[0]);
      let before, after;
      try {
        before = fs.readFileSync(file, 'utf8');
        if (t.kind === 'md') {
          after = setFrontmatterModel(before, model);
        } else {
          const def = JSON.parse(before);
          if ((def.model || null) === (model || null)) continue; // already correct - leave formatting alone
          if (model) def.model = model; else delete def.model;
          after = JSON.stringify(def, null, 2) + '\n';
        }
      } catch (_) { continue; }
      if (after !== before) {
        fs.writeFileSync(file, after, 'utf8');
        files.push(path.relative(cwd, file).split(path.sep).join('/'));
      }
    }
  }
  return { updated: files.length, files };
}

// ── Persisting changes ───────────────────────────────────────────────────────

function readUserConfig(cwd) {
  try { return JSON.parse(fs.readFileSync(configPath(cwd), 'utf8')); } catch (_) { return {}; }
}

function writeUserConfig(cwd, data) {
  fs.mkdirSync(path.dirname(configPath(cwd)), { recursive: true });
  fs.writeFileSync(configPath(cwd), JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function setProfile(cwd, name) {
  const { config } = loadConfig(cwd);
  if (!config.profiles[name]) throw new Error(`unknown profile '${name}'. Available: ${Object.keys(config.profiles).join(', ')}`);
  const user = readUserConfig(cwd);
  user.version = user.version || 1;
  user.profile = name;
  writeUserConfig(cwd, user);
  return render(cwd);
}

function setAgentModel(cwd, agent, model) {
  const name = String(agent).replace(/^zerovity-/, '');
  const user = readUserConfig(cwd);
  user.version = user.version || 1;
  user.overrides = isObj(user.overrides) ? user.overrides : {};
  if (!model || model === 'default') delete user.overrides[name]; else user.overrides[name] = model;
  writeUserConfig(cwd, user);
  return render(cwd);
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const cwd = process.cwd();
  const out = obj => process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
  const positional = rest.filter((a, i) => !a.startsWith('--') && !(rest[i - 1] || '').startsWith('--'));

  try {
    switch (cmd) {
      case 'show': {
        const { config, warning } = loadConfig(cwd);
        const agents = new Set([...Object.keys(config.agents), ...Object.keys(config.overrides)]);
        out({ profile: config.profile, profiles: config.profiles, escalation: config.escalation, fallbacks: config.fallbacks,
          agents: [...agents].sort().map(a => ({ agent: a, class: agentClass(config, a), chain: chain(config, a) })),
          ...(warning ? { warning } : {}) });
        break;
      }
      case 'resolve':
        out(resolve(cwd, positional[0] || '', { platform: flag(rest, '--platform'), attempt: parseInt(flag(rest, '--attempt') || '0', 10) }));
        break;
      case 'next':
        out(next(cwd, positional[0] || '', positional[1] || '', { platform: flag(rest, '--platform'), reason: flag(rest, '--reason') }));
        break;
      case 'set-profile': out(setProfile(cwd, positional[0])); break;
      case 'set': out(setAgentModel(cwd, positional[0], positional[1])); break;
      case 'render': out(render(cwd)); break;
      default:
        process.stderr.write('[Zerovity] usage: models.cjs show | resolve <agent> | next <agent> <failedModel> | set-profile <name> | set <agent> <model> | render\n');
        process.exit(2);
    }
  } catch (e) {
    process.stderr.write(`[Zerovity] models: ${e.message}\n`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULTS, CLASSES, loadConfig, resolve, next, chain, aliasFor, agentClass,
  platformModel, setFrontmatterModel, render, setProfile, setAgentModel, configPath,
};

if (require.main === module) main(process.argv.slice(2));
