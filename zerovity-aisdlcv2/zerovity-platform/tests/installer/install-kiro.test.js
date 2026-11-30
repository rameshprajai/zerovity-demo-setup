'use strict';

/**
 * Kiro installer: installs everything the stack selected, writes valid native
 * files, and leaves no Claude-only paths behind in what it generates.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { installKiro } = require('../../src/install-kiro');
const { mapComponents } = require('../../src/map-components');
const { verifyInstall } = require('../../src/verify-install');
const { uninstall } = require('../../src/uninstall');

console.log('\ninstall-kiro.test.js');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-kiro-')); }
function cleanup(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

const stack = {
  frontend: { framework: 'react', version: '18.3.1' },
  backend: { language: 'typescript', framework: 'express', language_version: '5.4' },
  database: { primary: 'postgresql' },
};
const profile = { profile_id: 'default', client_name: 'TestProj' };
const components = mapComponents(stack);

// Silence installer chatter (and the best-effort plugin clone warning).
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
function quiet(fn) {
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try { return fn(); } finally { process.stdout.write = realOut; process.stderr.write = realErr; }
}

const dir = tmp();
try {
  quiet(() => installKiro({ targetDir: dir, profile, stack, components }));

  // ── 1. Every selected agent is installed ───────────────────────────────────
  {
    const agentsDir = path.join(dir, '.kiro', 'agents');
    const jsons = fs.readdirSync(agentsDir).filter(f => f.endsWith('.json'));
    const mds = fs.readdirSync(agentsDir).filter(f => f.endsWith('.md'));
    const prompts = fs.readdirSync(path.join(agentsDir, 'prompts'));
    assert.ok(jsons.length > 0, 'at least one agent installed');
    assert.strictEqual(prompts.length, jsons.length, 'one prompt file per agent');

    // Kiro IDE only reads Markdown agents sitting directly in .kiro/agents/.
    assert.strictEqual(mds.length, jsons.length, 'one IDE (.md) agent per CLI (.json) agent');
    for (const f of mds) {
      const t = fs.readFileSync(path.join(agentsDir, f), 'utf8');
      const m = t.match(/^---\nname: (.+)\ndescription: ".*"\ntools: \[.*\]\n---\n\n\S/);
      assert.ok(m, `${f}: valid IDE frontmatter followed by a prompt body`);
      assert.strictEqual(m[1] + '.md', f, `${f}: agent name matches the file name (it becomes the /command)`);
    }
    for (const f of jsons) {
      const def = JSON.parse(fs.readFileSync(path.join(agentsDir, f), 'utf8'));
      assert.strictEqual(def.name + '.json', f, 'agent name matches file');
      assert.ok(def.description && def.prompt, `${f} has description + prompt`);
      const promptFile = def.prompt.replace('file://./', '');
      assert.ok(fs.existsSync(path.join(agentsDir, promptFile)), `${f} prompt resolves`);
    }
    // Agents the stack selected must not be silently dropped, and the engine agents that the
    // workflows spawn by name must be registered too.
    const { resolveAgents } = require('../../src/agent-install');
    const expected = resolveAgents(components).map(a => a.id);
    assert.deepStrictEqual(jsons.map(f => f.replace(/\.json$/, '')).sort(), expected.slice().sort(),
      'installed agents equal the template specialists plus every engine agent');
    for (const id of ['zerovity-executor', 'zerovity-verifier', 'zerovity-planner', 'zerovity-ent-planner']) {
      assert.ok(expected.includes(id), `${id} is installed`);
    }
    console.log(`  ✓ all ${jsons.length} agents (specialists + workflow engine agents) installed with resolvable prompts`);
  }

  // ── 2. Hooks are native hook files that call the runner ────────────────────
  {
    const hooksDir = path.join(dir, '.kiro', 'hooks');
    const files = fs.readdirSync(hooksDir);
    assert.ok(files.length > 0 && files.every(f => f.endsWith('.kiro.hook')), 'only .kiro.hook files');
    for (const f of files) {
      const h = JSON.parse(fs.readFileSync(path.join(hooksDir, f), 'utf8'));
      assert.strictEqual(h.enabled, true);
      assert.ok(h.when && h.when.type, `${f} has a trigger`);
      assert.ok(/^node \.zerovity\/hooks\/hook-runner\.js /.test(h.then.command), `${f} runs the hook runner`);
    }
    assert.ok(files.includes('zerovity-graph-update.kiro.hook'), 'graph refresh hook installed');
    console.log('  ✓ hooks are native .kiro.hook files running hook-runner.js');
  }

  // ── 3. Rules become steering files with an inclusion mode ──────────────────
  {
    const steering = fs.readdirSync(path.join(dir, '.kiro', 'steering'));
    const ruleFiles = steering.filter(f => f.startsWith('rule-'));
    assert.ok(ruleFiles.length > 0, 'rule steering files written');
    for (const f of ruleFiles) {
      const text = fs.readFileSync(path.join(dir, '.kiro', 'steering', f), 'utf8');
      assert.ok(/^---\ninclusion: (fileMatch|auto|manual)\n/.test(text), `${f} declares an inclusion mode`);
    }
    const ts = fs.readFileSync(path.join(dir, '.kiro', 'steering', 'rule-typescript-coding-style.md'), 'utf8');
    assert.ok(ts.includes('fileMatchPattern'), 'language rules load only for matching files');
    const roster = fs.readFileSync(path.join(dir, '.kiro', 'steering', 'skills-roster.md'), 'utf8');
    assert.ok(roster.startsWith('---\ninclusion: manual'), 'skills roster is not always-on');
    console.log(`  ✓ ${ruleFiles.length} rule files installed with inclusion modes (no always-on bloat)`);
  }

  // ── 4. Commands become skills with valid frontmatter ───────────────────────
  {
    const help = path.join(dir, '.kiro', 'skills', 'zerovity-help', 'SKILL.md');
    assert.ok(fs.existsSync(help), 'help command skill exists');
    const text = fs.readFileSync(help, 'utf8');
    assert.ok(/^---\nname: zerovity-help\ndescription: ".*"\n/.test(text), 'name matches folder; description is quoted');
    // Every command is also a manual steering file, so it shows under "/" on Kiro versions
    // that do not list skills there; it pulls the skill in by reference.
    const cmdSkills = fs.readdirSync(path.join(dir, '.kiro', 'skills')).filter(s => {
      const md = fs.readFileSync(path.join(dir, '.kiro', 'skills', s, 'SKILL.md'), 'utf8');
      return /^\s+type:\s*command\s*$/m.test(md);
    });
    assert.ok(cmdSkills.length > 50, 'command skills present');
    for (const s of cmdSkills) {
      const steer = path.join(dir, '.kiro', 'steering', `${s}.md`);
      assert.ok(fs.existsSync(steer), `${s} has a steering entry`);
      const t = fs.readFileSync(steer, 'utf8');
      assert.ok(t.startsWith('---\ninclusion: manual\n---'), `${s} is manual (never always-on)`);
      assert.ok(t.includes(`#[[file:.kiro/skills/${s}/SKILL.md]]`), `${s} references its skill`);
    }
    const skills = fs.readdirSync(path.join(dir, '.kiro', 'skills'));
    for (const s of skills) {
      const md = path.join(dir, '.kiro', 'skills', s, 'SKILL.md');
      assert.ok(fs.existsSync(md), `${s} has SKILL.md`);
      const m = fs.readFileSync(md, 'utf8').match(/^---\nname: (.+)\n/);
      assert.ok(m && m[1] === s, `${s}: frontmatter name must equal folder name`);
    }
    console.log(`  ✓ ${skills.length} skill/command folders, names match folders`);
  }

  // ── 5. Project engine installed and nothing generated points at ~/.claude ──
  {
    assert.ok(fs.existsSync(path.join(dir, '.zerovity', 'engine', 'bin', 'zerovity-tools.cjs')), 'engine tools installed');
    assert.ok(fs.existsSync(path.join(dir, '.zerovity', 'engine', 'workflows')), 'engine workflows installed');
    const offenders = [];
    for (const f of walk(path.join(dir, '.kiro'))) {
      const t = fs.readFileSync(f, 'utf8');
      if (/~\/\.claude|\$HOME\/\.claude|@\.\/\.claude/.test(t)) offenders.push(path.relative(dir, f));
    }
    // update.md is the engine's package self-updater; it enumerates runtimes by design.
    const real = offenders.filter(f => !/zerovity-update[\\/]/.test(f));
    assert.deepStrictEqual(real, [], 'generated Kiro files must not reference ~/.claude');
    console.log('  ✓ project engine installed; generated files do not reference ~/.claude');
  }

  // ── 6. Verify passes, install is idempotent, uninstall cleans up ───────────
  {
    fs.mkdirSync(path.join(dir, '.zerovity'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.zerovity', 'stack.json'), '{}', 'utf8');
    const v = verifyInstall({ targetDir: dir, platforms: ['kiro'] });
    assert.deepStrictEqual(v.errors, [], 'verifyInstall reports no errors: ' + v.errors.join('; '));

    const before = walk(path.join(dir, '.kiro')).length;
    quiet(() => installKiro({ targetDir: dir, profile, stack, components }));
    assert.strictEqual(walk(path.join(dir, '.kiro')).length, before, 're-install adds no files');

    quiet(() => uninstall({ targetDir: dir, platforms: ['kiro'] }));
    assert.ok(!fs.existsSync(path.join(dir, '.kiro', 'agents')), 'uninstall removes .kiro/agents');
    console.log('  ✓ verify passes, re-install is idempotent, uninstall removes agents');
  }
} finally {
  process.stdout.write = realOut;
  process.stderr.write = realErr;
  cleanup(dir);
}

console.log('  All install-kiro tests passed.\n');
