'use strict';

/**
 * platform-paths.js
 *
 * Maps the Claude-Code-flavoured paths that appear in shared Zerovity content
 * (workflows, skills, agents, commands) onto the layout of the platform being
 * installed. Without this, content installed for Kiro/Codex/OpenCode/... still
 * points at `~/.claude/...` and breaks at run time.
 *
 * Rules:
 *   - 'claude' (and unknown keys) are returned untouched, so existing Claude
 *     installs are byte-for-byte unchanged.
 *   - The rewrite is idempotent: running it on already-rewritten text is a no-op.
 *   - Only path-shaped tokens are rewritten. Product names ("Claude Code") and
 *     file names such as CLAUDE.md are left alone.
 */

const descriptors = require('./platform-descriptors.json');

/** Project-local engine location used by every non-Claude platform. */
const PROJECT_ENGINE_DIR = '.zerovity/engine';

/**
 * @param {string} key - platform key, e.g. 'kiro'
 * @returns {object|null} descriptor or null when unknown
 */
function getPlatform(key) {
  if (!key || key === '_comment') return null;
  return descriptors[key] || null;
}

/** @returns {string[]} all known platform keys */
function platformKeys() {
  return Object.keys(descriptors).filter(k => k !== '_comment');
}

/**
 * Rewrite Claude-style paths in `text` for the given platform.
 *
 * @param {string} text
 * @param {string} platformKey
 * @returns {string}
 */
function rewritePlatformPaths(text, platformKey) {
  if (typeof text !== 'string' || !text) return text;
  const p = getPlatform(platformKey);
  if (!p || platformKey === 'claude') return text;

  let out = text;

  // 1. Engine references (most specific first). `@` includes, $HOME and ~ forms.
  out = out
    .replace(/@~\/\.claude\/get-things-done\//g, `@${PROJECT_ENGINE_DIR}/`)
    .replace(/(@?)\.\/\.claude\/get-things-done\//g, `$1${PROJECT_ENGINE_DIR}/`)
    .replace(/(?:\$\{HOME\}|\$HOME|~)\/\.claude\/get-things-done/g, PROJECT_ENGINE_DIR)
    .replace(/\.claude\/get-things-done/g, PROJECT_ENGINE_DIR);

  // 1b. Skill-tool invocations of a Zerovity command. Shared content spells them the way
  //     Claude Code names commands (`zerovity:plan-phase`); every other platform surfaces
  //     the command as `zerovity-plan-phase`.
  out = out.replace(/(\bskill\s*=\s*["'])zerovity:([a-z0-9-]+)(["'])/g, '$1zerovity-$2$3');

  // 2. Command references. A reference to ONE command file is mapped to however this
  //    platform surfaces commands (nested file, flat prefixed file, prompt file or skill).
  out = out.replace(
    /(@?)(?:~\/|\$\{HOME\}\/|\$HOME\/)?\.claude\/commands\/zerovity\/([A-Za-z0-9_-]+)\.md/g,
    (_m, at, name) => at + commandFileRef(p, name)
  );
  out = out.replace(/@~\/\.claude\/commands\/zerovity\//g, `@${p.commandsDir}/`);
  out = out.replace(/(?:\$\{HOME\}|\$HOME|~)\/\.claude\/commands\/zerovity/g, p.commandsDir);
  out = out.replace(/\.claude\/commands\/zerovity/g, p.commandsDir);

  // 3. Skills: directory layout vs flat <skill>.md layout.
  if (p.skillLayout === 'flat') {
    out = out.replace(/(?:~\/)?\.claude\/skills\/([A-Za-z0-9_-]+)\/SKILL\.md/g, `${p.skillsDir}/$1.md`);
  }
  out = out.replace(/(?:\$\{HOME\}|\$HOME|~)\/\.claude\/skills/g, p.skillsDir);
  out = out.replace(/\.claude\/skills/g, p.skillsDir);

  // 4. Agents and rules.
  out = out.replace(/(?:\$\{HOME\}|\$HOME|~)\/\.claude\/agents/g, p.agentsDir);
  out = out.replace(/\.claude\/agents/g, p.agentsDir);
  const rulesDir = p.rulesDir || `${p.configDir}/rules`;
  out = out.replace(/\.claude\/rules/g, rulesDir);

  // 5. Anything path-shaped that is left: map the config root.
  //    Requires a leading boundary so we never touch words like "foo.claude/".
  out = out.replace(/(^|[\s`'"(@=:])(?:\$\{HOME\}|\$HOME|~)\/\.claude(?=\/|\b)/g, `$1~/${p.configDir}`);
  out = out.replace(/(^|[\s`'"(@=:])\.claude\//g, `$1${p.configDir}/`);

  return out;
}

/**
 * Path of one Zerovity command on a platform, according to how the platform surfaces commands.
 * @param {object} p - platform descriptor
 * @param {string} name - command slug, e.g. 'new-project'
 * @returns {string}
 */
function commandFileRef(p, name) {
  switch (p.commandsAs) {
    case 'skills':  return `${p.skillsDir}/zerovity-${name}/SKILL.md`;
    case 'prompts': return `${p.commandsDir}/zerovity-${name}.prompt.md`;
    case 'commands':
      // Platforms that cannot nest command directories use flat, prefixed files.
      return p.configDir === '.opencode'
        ? `${p.commandsDir}/zerovity-${name}.md`
        : `${p.commandsDir}/${name}.md`;
    default:        return `${p.commandsDir}/${name}.md`;
  }
}

/**
 * How a person runs one Zerovity command on a platform (what they type or pick).
 * @param {string} platformKey
 * @param {string} name - command slug, e.g. 'plan-phase'
 * @returns {string} markdown fragment, or '' for an unknown platform
 */
function commandInvocation(platformKey, name) {
  const p = getPlatform(platformKey);
  if (!p) return '';
  if (p.commandsAs === 'skills') return `the skill \`zerovity-${name}\``;
  if (p.commandsAs === 'prompts') return `\`/zerovity-${name}\``;
  if (platformKey === 'claude') return `\`/zerovity:${name}\``;
  if (p.configDir === '.opencode') return `\`/zerovity-${name}\``;
  return `the command file \`${p.commandsDir}/${name}.md\``;
}

/**
 * Convenience: the "Active skills" reference for one skill on a platform.
 * @param {string} platformKey
 * @param {string} skill
 * @returns {string}
 */
function skillRef(platformKey, skill) {
  const p = getPlatform(platformKey);
  if (!p) return skill;
  return p.skillLayout === 'flat'
    ? `${p.skillsDir}/${skill}.md`
    : `${p.skillsDir}/${skill}/SKILL.md`;
}

module.exports = {
  PROJECT_ENGINE_DIR,
  getPlatform,
  platformKeys,
  rewritePlatformPaths,
  skillRef,
  commandFileRef,
  commandInvocation,
};
