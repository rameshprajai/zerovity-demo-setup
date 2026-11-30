'use strict';

require('../helpers/isolate-home');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { build, check } = require('../../templates/hooks/zerovity/lib/drawio-build.cjs');

console.log('\ndrawio-build.test.js');

const spec = {
  pages: [{
    name: 'Containers',
    layers: [
      { id: 'c', name: 'Clients', nodes: [{ id: 'web', label: 'Web <app> & "SPA"\n(React 18)', kind: 'client' }] },
      { id: 's', name: 'Services', nodes: [{ id: 'api', label: 'API', kind: 'service' }, { id: 'q', label: 'Queue', kind: 'queue' }] },
      { id: 'd', name: 'Data', nodes: [{ id: 'db', label: 'PostgreSQL 16', kind: 'data' }] },
    ],
    edges: [{ from: 'web', to: 'api', label: 'HTTPS' }, { from: 'api', to: 'db' }, { from: 'api', to: 'q', dashed: true }],
  }, { name: 'Context', layers: [{ id: 'x', name: 'X', nodes: [{ id: 'web', label: 'same id on another page is fine' }] }], edges: [] }],
};

const r = build(spec);
assert.deepStrictEqual(r.errors, []);
assert.ok(check(r.xml).ok, check(r.xml).problems.join(','));
assert.strictEqual((r.xml.match(/<diagram /g) || []).length, 2, 'one diagram per page');
assert.ok(r.xml.includes('Web &lt;app&gt; &amp; &quot;SPA&quot;&#xa;(React 18)'), 'labels are escaped, newlines kept');
assert.strictEqual((r.xml.match(/edge="1"/g) || []).length, 3);
console.log('  ✓ valid multi-page file, escaped labels, edges');

assert.ok(build({ layers: [{ name: 'L', nodes: [{ id: 'a' }, { id: 'a' }] }], edges: [{ from: 'a', to: 'ghost' }] }).errors.length === 2, 'duplicate ids and dangling edges are reported');
assert.ok(!check('<mxfile><diagram id="1"><mxGraphModel><root><mxCell id="0"/><mxCell id="2" edge="1" source="0" target="nope"/></root></mxGraphModel></diagram></mxfile>').ok, 'dangling edge detected in hand-written files');
console.log('  ✓ bad specs and bad files are caught');

const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zerovity-drawio-'));
fs.writeFileSync(path.join(d, 's.json'), JSON.stringify(spec));
const lib = path.join(__dirname, '..', '..', 'templates', 'hooks', 'zerovity', 'lib', 'drawio-build.cjs');
let p = cp.spawnSync(process.execPath, [lib, '--spec', path.join(d, 's.json'), '--out', path.join(d, 'out', 'a.drawio')], { encoding: 'utf8' });
assert.strictEqual(p.status, 0, p.stderr);
p = cp.spawnSync(process.execPath, [lib, '--check', path.join(d, 'out', 'a.drawio')], { encoding: 'utf8' });
assert.strictEqual(p.status, 0, p.stdout + p.stderr);
fs.writeFileSync(path.join(d, 'bad.json'), JSON.stringify({ layers: [{ nodes: [{ id: 'a' }] }], edges: [{ from: 'a', to: 'z' }] }));
p = cp.spawnSync(process.execPath, [lib, '--spec', path.join(d, 'bad.json'), '--out', path.join(d, 'bad.drawio')], { encoding: 'utf8' });
assert.strictEqual(p.status, 1);
assert.ok(!fs.existsSync(path.join(d, 'bad.drawio')), 'nothing written for a bad spec');
fs.rmSync(d, { recursive: true, force: true });
console.log('  ✓ CLI: build, check, refuses bad specs');
console.log('  All drawio-build tests passed.\n');
