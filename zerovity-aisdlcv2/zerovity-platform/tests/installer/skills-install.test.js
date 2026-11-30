'use strict';

/**
 * SKILL.md normalization: every tool that discovers skills as directories needs frontmatter with
 * `name` (= directory) and `description`. Source skills that lack it get one derived; skills that
 * have it keep their own description and any extra keys.
 */

require('../helpers/isolate-home');
const assert = require('assert');
const { normalizeSkillMd, splitFrontmatter } = require('../../src/skills-install');

console.log('\nskills-install.test.js');

// 1. No frontmatter: derived from the heading; '#' inside words survives, the "Skill:" label does not.
{
  const out = splitFrontmatter(normalizeSkillMd('# Skill: .NET / C# Patterns\n\nBody.\n', 'dotnet-patterns'));
  assert.strictEqual(out.name, 'dotnet-patterns');
  assert.strictEqual(out.description, '.NET / C# Patterns', 'C# keeps its #, "Skill:" label dropped');
  assert.ok(out.body.includes('Body.'));
  console.log('  ✓ derived description keeps "C#" and drops the "Skill:" label');
}

// 2. Existing frontmatter: own description and extra keys preserved, name forced to the directory.
{
  const src = '---\nname: wrong-name\ndescription: "Use when migrating a database."\norigin: ECC\n---\n\n# Body\n';
  const out = splitFrontmatter(normalizeSkillMd(src, 'database-migrations'));
  assert.strictEqual(out.name, 'database-migrations', 'name must equal the directory');
  assert.strictEqual(out.description, 'Use when migrating a database.');
  assert.ok(/^origin: ECC$/m.test(out.raw), 'extra keys kept');
  console.log('  ✓ own description and extra keys are kept; name is forced to the directory name');
}

// 3. Multi-line description in the source does not leak continuation lines into the output.
{
  const src = '---\nname: x\ndescription: first line\n  continued line\nmetadata: m\n---\nBody\n';
  const out = splitFrontmatter(normalizeSkillMd(src, 'x'));
  assert.ok(!/continued line/.test(out.raw), 'continuation of the replaced description is dropped');
  assert.ok(/^metadata: m$/m.test(out.raw));
  console.log('  ✓ multi-line descriptions are replaced cleanly');
}

console.log('  All skills-install tests passed.\n');
