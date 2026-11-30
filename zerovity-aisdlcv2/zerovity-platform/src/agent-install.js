'use strict';

/**
 * agent-install.js
 *
 * Installs Zerovity's agents on any platform, in that platform's native agent format.
 *
 * Two agent families exist:
 *   - ENGINE agents  (get-things-done/agents/zerovity-*.md): the sub-agents the workflows
 *     spawn by name (zerovity-planner, zerovity-executor, zerovity-verifier, ...). Every
 *     platform needs them: a workflow that spawns `zerovity-executor` fails when no agent
 *     of that name is registered with the host tool.
 *   - TEMPLATE agents (templates/agents/*.md, templates/agents/zerovity/*.md): the
 *     stack-selected specialists (architect, tdd-guide, security-reviewer, ...).
 *
 * Both families install as `zerovity-<name>`. Three names exist in both families
 * (planner, code-reviewer, dependency-analyzer); the engine agent keeps the plain name
 * because workflows address it, and the template specialist becomes `zerovity-ent-<name>`.
 *
 * Host tools identify an agent by the frontmatter `name` (or the file name), so the
 * frontmatter is always rewritten to match the file's id.
 */

const fs = require('fs');
const path = require('path');
const { getPlatform, rewritePlatformPaths } = require('./platform-paths');
const { injectAgentSkills } = require('./inject-agent-skills');
const { AGENT_NAMES, ENTERPRISE_AGENT_NAMES } = require('./constants');

const PKG_ROOT = path.join(__dirname, '..');
const TEMPLATES_DIR = path.join(PKG_ROOT, 'templates');
const ENGINE_AGENTS_DIR = path.join(PKG_ROOT, 'get-things-done', 'agents');

const lf = t => String(t).replace(/\r\n/g, '\n');
const yamlStr = t => JSON.stringify(String(t).replace(/\s+/g, ' ').trim());

/** Parse `---` frontmatter into a flat key map (continuation lines are folded into the value). */
function parseAgent(raw) {
  const text = lf(raw);
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) { key = kv[1]; meta[key] = kv[2].trim().replace(/^["']|["']$/g, ''); }
    else if (key && /^\s+\S/.test(line) && !line.trim().startsWith('#')) meta[key] += ' ' + line.trim();
  }
  return { meta, body: text.slice(m[0].length).trim() };
}

/** @returns {{ id: string, file: string }[]} engine agents, ids like `zerovity-executor` */
function listEngineAgents() {
  if (!fs.existsSync(ENGINE_AGENTS_DIR)) return [];
  return fs.readdirSync(ENGINE_AGENTS_DIR)
    .filter(f => f.endsWith('.md'))
    .sort()
    .map(f => ({ id: f.replace(/\.md$/, ''), file: path.join(ENGINE_AGENTS_DIR, f) }));
}

/**
 * Resolve every agent to install: ids, sources and the template base name.
 * @param {{ agents?: Set<string>|string[] }|null} components
 */
function resolveAgents(components) {
  const engine = listEngineAgents();
  const engineIds = new Set(engine.map(a => a.id));
  const out = engine.map(a => ({ id: a.id, file: a.file, kind: 'engine', base: a.id.replace(/^zerovity-/, '') }));

  const requested = components && components.agents ? Array.from(components.agents) : AGENT_NAMES;
  const add = (name, file) => {
    if (!fs.existsSync(file)) return;
    const plain = `zerovity-${name}`;
    out.push({ id: engineIds.has(plain) ? `zerovity-ent-${name}` : plain, file, kind: 'template', base: name });
  };
  for (const n of requested.filter(a => AGENT_NAMES.includes(a))) add(n, path.join(TEMPLATES_DIR, 'agents', `${n}.md`));
  for (const n of requested.filter(a => ENTERPRISE_AGENT_NAMES.includes(a))) add(n, path.join(TEMPLATES_DIR, 'agents', 'zerovity', `${n}.md`));
  return out;
}

/** Pre-built, trigger-oriented bodies that exist for Cursor and Copilot. Optional. */
function prebuiltSource(platformKey, base) {
  const raepRun = path.join(TEMPLATES_DIR, 'skills', 'raep-run');
  const candidates = platformKey === 'cursor'
    ? [path.join(raepRun, '.cursor', 'agents', `zerovity-${base}.md`)]
    : (platformKey === 'vscode' || platformKey === 'copilot-cli')
      ? [path.join(raepRun, '.github', 'copilot', 'agents', `${base}.md`)]
      : [];
  return candidates.find(f => fs.existsSync(f)) || null;
}

/** Render one agent for a platform: { fileName, content }. */
function renderAgent(platformKey, spec, { description, body, tools, color }) {
  const p = getPlatform(platformKey);
  const fileName = `${spec.id}${p.agentExt}`;
  const desc = description || `Zerovity ${spec.base.replace(/-/g, ' ')} agent`;

  if (p.agentFormat === 'toml') {
    // Codex custom agents: standalone TOML. JSON string syntax is valid for TOML basic strings.
    const content =
      `name = ${JSON.stringify(spec.id)}\n` +
      `description = ${JSON.stringify(desc.replace(/\s+/g, ' ').trim())}\n` +
      `developer_instructions = ${JSON.stringify(body)}\n`;
    return { fileName, content };
  }

  const fm = [`name: ${spec.id}`, `description: ${yamlStr(desc)}`];
  if (platformKey === 'claude') {
    if (tools) fm.push(`tools: ${tools}`);
    if (color) fm.push(`color: ${color}`);
  } else if (platformKey === 'opencode') {
    // OpenCode derives the name from the file; `mode` keeps it out of the primary-agent picker.
    fm.shift();
    fm.push('mode: subagent');
  }
  return { fileName, content: `---\n${fm.join('\n')}\n---\n\n${body}\n` };
}

/**
 * Install all agents for a platform that uses file-per-agent definitions
 * (everything except Kiro, which has its own multi-file agent layout).
 *
 * @param {string} targetDir
 * @param {string} platformKey
 * @param {object|null} components
 * @returns {{ installed: number, ids: string[], dir: string }}
 */
function installAgents(targetDir, platformKey, components) {
  const p = getPlatform(platformKey);
  if (!p) throw new Error(`installAgents: unknown platform '${platformKey}'`);
  const dir = path.join(targetDir, ...p.agentsDir.split('/'));
  fs.mkdirSync(dir, { recursive: true });
  const installedSkills = components && components.skills ? components.skills : new Set();

  const ids = [];
  for (const spec of resolveAgents(components)) {
    const pre = spec.kind === 'template' ? prebuiltSource(platformKey, spec.base) : null;
    const srcRaw = fs.readFileSync(pre || spec.file, 'utf8');
    const parsed = parseAgent(srcRaw);
    // Description: prefer the template's (the prebuilt files carry trigger wording but are
    // otherwise equivalent); tools/color only matter to Claude Code and only for engine agents.
    const own = spec.kind === 'template' && pre ? parseAgent(fs.readFileSync(spec.file, 'utf8')) : parsed;
    const description = parsed.meta.description || own.meta.description;

    let body = parsed.body;
    if (spec.kind === 'template') body = injectAgentSkills(body, spec.base, installedSkills, platformKey);
    body = rewritePlatformPaths(body, platformKey);

    const { fileName, content } = renderAgent(platformKey, spec, {
      description,
      body,
      tools: parsed.meta.tools,
      color: parsed.meta.color,
    });
    fs.writeFileSync(path.join(dir, fileName), content, 'utf8');
    ids.push(spec.id);
  }
  return { installed: ids.length, ids, dir };
}

module.exports = {
  installAgents, resolveAgents, listEngineAgents, parseAgent, renderAgent,
  ENGINE_AGENTS_DIR,
};
