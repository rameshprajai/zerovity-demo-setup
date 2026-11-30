'use strict';

/**
 * skills-install.js
 *
 * One implementation of "put Zerovity skills where this tool will discover them".
 *
 * Every supported tool (Claude Code, Cursor, Copilot/VS Code, Codex, OpenCode, Gemini,
 * Antigravity, Kiro) discovers skills as `<skillsDir>/<name>/SKILL.md` directories whose
 * frontmatter carries `name` (matching the directory) and `description`. A flat
 * `<name>.md` file is NOT discovered by any of them, so it must never be written.
 *
 * Two entry points:
 *   installSkills            - the stack-selected skills from templates/skills/
 *   installCommandsAsSkills  - /zerovity commands, for tools with no command-file surface
 *                              (Codex, Copilot CLI, Gemini, Antigravity)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { copyDirRecursive } = require('./fs-utils');
const { getPlatform, rewritePlatformPaths } = require('./platform-paths');
const { generateAllCommands } = require('./generate-commands');

const PKG_ROOT = path.join(__dirname, '..');
const TEMPLATES_DIR = path.join(PKG_ROOT, 'templates');
const GTD_DIR = path.join(PKG_ROOT, 'get-things-done');

const MAX_DESC = 1024;

const lf = t => String(t).replace(/\r\n/g, '\n');
/** A single-line YAML-safe double-quoted scalar (JSON strings are valid YAML). */
const yamlStr = t => JSON.stringify(String(t).replace(/\s+/g, ' ').trim());

function destDirFor(targetDir, descriptorPath) {
  return path.join(targetDir, ...descriptorPath.split('/'));
}

/**
 * Split a markdown file into { fm: {name, description, raw}, body }.
 * Only name/description are interpreted; every other key is preserved in `raw`.
 */
function splitFrontmatter(raw) {
  const text = lf(raw);
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { has: false, raw: '', name: null, description: null, body: text };
  const name = m[1].match(/^name:\s*(.+)$/m);
  const desc = m[1].match(/^description:\s*(.+)$/m);
  const unq = s => s.trim().replace(/^["']|["']$/g, '');
  return {
    has: true,
    raw: m[1],
    name: name ? unq(name[1]) : null,
    description: desc ? unq(desc[1]) : null,
    body: text.slice(m[0].length),
  };
}

/** First markdown heading or first non-empty line, used when a skill has no description. */
function deriveDescription(body, fallback) {
  const h = body.match(/^#+\s+(.+)$/m);
  const line = h ? h[1] : (body.split('\n').find(l => l.trim()) || '');
  // Drop emphasis markers and a leading "Skill:" label, but keep '#' inside words ("C#").
  const d = line.replace(/[*_`]/g, '').replace(/^\s*skill:\s*/i, '').trim();
  return d || fallback;
}

/**
 * Make a SKILL.md valid for directory-based skill loaders: frontmatter present,
 * `name` equal to the directory name, `description` present. Other keys are kept.
 */
function normalizeSkillMd(text, dirName) {
  const fm = splitFrontmatter(text);
  const description = (fm.description || deriveDescription(fm.body, `Zerovity ${dirName.replace(/-/g, ' ')} skill`)).slice(0, MAX_DESC);
  // Keep every other frontmatter key; drop name/description (rewritten below) and any
  // indented continuation lines that belonged to them.
  const kept = [];
  if (fm.has) {
    let skipping = false;
    for (const l of fm.raw.split('\n')) {
      if (/^(name|description):/.test(l)) { skipping = true; continue; }
      if (skipping && /^\s+\S/.test(l)) continue;
      skipping = false;
      kept.push(l);
    }
  }
  const extra = kept.filter(l => l.trim()).join('\n');
  return `---\nname: ${dirName}\ndescription: ${yamlStr(description)}${extra ? '\n' + extra : ''}\n---\n${fm.body.replace(/^\n+/, '\n')}`;
}

/**
 * Install the stack-selected skills as `<skillsDir>/<name>/SKILL.md` directories.
 * Supporting files (references/, scripts/, ...) are copied alongside.
 *
 * @param {string} targetDir
 * @param {string} platformKey
 * @param {Set<string>|string[]|null} skillSet
 * @returns {number} skills written
 */
function installSkills(targetDir, platformKey, skillSet) {
  const p = getPlatform(platformKey);
  if (!p) throw new Error(`installSkills: unknown platform '${platformKey}'`);
  const root = destDirFor(targetDir, p.skillsDir);
  fs.mkdirSync(root, { recursive: true });

  let written = 0;
  for (const skill of (skillSet ? Array.from(skillSet) : [])) {
    const src = path.join(TEMPLATES_DIR, 'skills', skill);
    const dest = path.join(root, skill);
    if (fs.existsSync(path.join(src, 'SKILL.md'))) {
      copyDirRecursive(src, dest, text => rewritePlatformPaths(text, platformKey));
      const skillMd = path.join(dest, 'SKILL.md');
      fs.writeFileSync(skillMd, normalizeSkillMd(fs.readFileSync(skillMd, 'utf8'), skill), 'utf8');
    } else {
      // No bundled template (e.g. a skill supplied by a plugin): a valid, minimal placeholder.
      fs.mkdirSync(dest, { recursive: true });
      const skillMd = path.join(dest, 'SKILL.md');
      if (!fs.existsSync(skillMd)) {
        fs.writeFileSync(skillMd, normalizeSkillMd(`# ${skill}\n\nSee Zerovity documentation for this skill.\n`, skill), 'utf8');
      }
    }
    written++;
  }
  return written;
}

/**
 * Surface every /zerovity command as a skill named `zerovity-<command>`.
 * Used for tools whose only extension surface for reusable prompts is skills.
 *
 * @returns {number} commands written
 */
function installCommandsAsSkills(targetDir, platformKey) {
  const p = getPlatform(platformKey);
  if (!p) throw new Error(`installCommandsAsSkills: unknown platform '${platformKey}'`);
  const root = destDirFor(targetDir, p.skillsDir);
  fs.mkdirSync(root, { recursive: true });

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-cmd-skills-'));
  let total = 0;
  try {
    const sources = [
      { src: path.join(GTD_DIR, 'commands', 'gtd'), opts: { gtdDir: GTD_DIR, platformKey } },
      { src: path.join(TEMPLATES_DIR, 'commands', 'zerovity'), opts: { gtdDir: GTD_DIR, nativeSource: true, platformKey } },
    ];
    for (const { src, opts } of sources) {
      if (fs.existsSync(src)) generateAllCommands(src, { cursor: stage }, opts);
    }
    for (const file of fs.readdirSync(stage).filter(f => f.endsWith('.md'))) {
      const cmd = file.replace(/\.md$/, '');
      const fm = splitFrontmatter(fs.readFileSync(path.join(stage, file), 'utf8'));
      const skillName = `zerovity-${cmd}`.slice(0, 64);
      const description = (fm.description || `Zerovity ${cmd.replace(/-/g, ' ')} command`).slice(0, MAX_DESC);
      // The cursor-flavoured trailer tells the reader to @-reference a command file that does not
      // exist on this platform; the skill itself is the invocation surface.
      const body = fm.body.replace(/\n## How to invoke[\s\S]*$/, '\n').trimEnd();
      const dir = path.join(root, skillName);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'),
        `---\nname: ${skillName}\ndescription: ${yamlStr(description)}\nmetadata:\n  type: command\n  command: ${yamlStr('/zerovity:' + cmd)}\n---\n\n${body}\n`,
        'utf8');
      total++;
    }
  } finally {
    try { fs.rmSync(stage, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
  return total;
}

/**
 * Write every /zerovity command as a flat `<commandsDir>/zerovity-<command>.md` file with
 * `description` frontmatter (OpenCode: one file per command, name taken from the file name).
 *
 * @returns {number} commands written
 */
function installCommandsFlat(targetDir, platformKey) {
  const p = getPlatform(platformKey);
  if (!p) throw new Error(`installCommandsFlat: unknown platform '${platformKey}'`);
  const root = destDirFor(targetDir, p.commandsDir);
  fs.mkdirSync(root, { recursive: true });

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-cmd-flat-'));
  let total = 0;
  try {
    const sources = [
      { src: path.join(GTD_DIR, 'commands', 'gtd'), opts: { gtdDir: GTD_DIR, platformKey } },
      { src: path.join(TEMPLATES_DIR, 'commands', 'zerovity'), opts: { gtdDir: GTD_DIR, nativeSource: true, platformKey } },
    ];
    for (const { src, opts } of sources) {
      if (fs.existsSync(src)) generateAllCommands(src, { cursor: stage }, opts);
    }
    for (const file of fs.readdirSync(stage).filter(f => f.endsWith('.md'))) {
      const cmd = file.replace(/\.md$/, '');
      const fm = splitFrontmatter(fs.readFileSync(path.join(stage, file), 'utf8'));
      const description = (fm.description || `Zerovity ${cmd.replace(/-/g, ' ')} command`).slice(0, MAX_DESC);
      const body = fm.body.replace(/\n## How to invoke[\s\S]*$/, '\n').trimEnd();
      fs.writeFileSync(path.join(root, `zerovity-${cmd}.md`), `---\ndescription: ${yamlStr(description)}\n---\n\n${body}\n`, 'utf8');
      total++;
    }
  } finally {
    try { fs.rmSync(stage, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
  }
  return total;
}

module.exports = { installSkills, installCommandsAsSkills, installCommandsFlat, normalizeSkillMd, splitFrontmatter };
