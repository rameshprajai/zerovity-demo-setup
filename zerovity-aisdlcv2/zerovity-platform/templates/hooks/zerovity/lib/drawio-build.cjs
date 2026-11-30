#!/usr/bin/env node
'use strict';

/**
 * drawio-build - turn a small JSON diagram spec into a valid, editable draw.io (diagrams.net) file.
 * Agents describe WHAT is in the architecture; this lays it out, so the XML is always well-formed.
 *
 *   node drawio-build.cjs --spec diagram-spec.json --out docs/architecture/architecture.drawio
 *   node drawio-build.cjs --check docs/architecture/architecture.drawio
 *
 * Spec (single page, or {title, pages:[...]} for several):
 *   { "name": "Containers",
 *     "layers": [ { "id": "edge", "name": "Edge", "nodes": [ { "id": "gw", "label": "API Gateway\n(Kong)", "kind": "gateway" } ] } ],
 *     "edges":  [ { "from": "web", "to": "gw", "label": "HTTPS", "dashed": false } ] }
 * kinds: client gateway service data queue external security observability (anything else = service)
 * Layers are drawn top to bottom as swimlanes; nodes inside a layer left to right.
 */

const fs = require('fs');
const path = require('path');

const KINDS = {
  client:        { fill: '#dae8fc', stroke: '#6c8ebf', shape: 'rounded=1' },
  gateway:       { fill: '#e1d5e7', stroke: '#9673a6', shape: 'rounded=1' },
  service:       { fill: '#d5e8d4', stroke: '#82b366', shape: 'rounded=1' },
  data:          { fill: '#fff2cc', stroke: '#d6b656', shape: 'shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=10' },
  queue:         { fill: '#ffe6cc', stroke: '#d79b00', shape: 'shape=parallelogram;perimeter=parallelogramPerimeter' },
  external:      { fill: '#f5f5f5', stroke: '#666666', shape: 'rounded=1;dashed=1' },
  security:      { fill: '#f8cecc', stroke: '#b85450', shape: 'rounded=1' },
  observability: { fill: '#b0e3e6', stroke: '#0e8088', shape: 'rounded=1' },
};
const NODE_W = 170, NODE_H = 64, GAP_X = 40, PAD = 30, LANE_HEAD = 34, LANE_GAP = 24;

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/\r?\n/g, '&#xa;');

function layoutPage(page, pageIdx) {
  const layers = Array.isArray(page.layers) ? page.layers : [];
  const cells = [];
  const pos = {};
  const errors = [];
  const seen = new Set();
  const widest = Math.max(1, ...layers.map(l => (l.nodes || []).length));
  const laneW = PAD * 2 + widest * NODE_W + (widest - 1) * GAP_X;
  let y = 20;
  const pre = `p${pageIdx}`;

  layers.forEach((layer, li) => {
    const nodes = layer.nodes || [];
    const laneId = `${pre}-lane-${li}`;
    const laneH = LANE_HEAD + PAD + NODE_H + PAD / 2;
    cells.push(`<mxCell id="${laneId}" value="${esc(layer.name || layer.id || '')}" style="swimlane;horizontal=1;startSize=${LANE_HEAD};fillColor=#f9f9f9;strokeColor=#cccccc;fontStyle=1;fontSize=13;" vertex="1" parent="1"><mxGeometry x="20" y="${y}" width="${laneW}" height="${laneH}" as="geometry"/></mxCell>`);
    const rowW = nodes.length * NODE_W + Math.max(0, nodes.length - 1) * GAP_X;
    const startX = Math.round((laneW - rowW) / 2);
    nodes.forEach((n, ni) => {
      if (!n || !n.id) { errors.push(`layer "${layer.name || li}": node ${ni} has no id`); return; }
      if (seen.has(n.id)) { errors.push(`duplicate node id "${n.id}"`); return; }
      seen.add(n.id);
      const k = KINDS[n.kind] || KINDS.service;
      const x = startX + ni * (NODE_W + GAP_X);
      const ny = LANE_HEAD + PAD / 2 + 4;
      const id = `${pre}-n-${n.id}`;
      pos[n.id] = id;
      cells.push(`<mxCell id="${id}" value="${esc(n.label || n.id)}" style="${k.shape};whiteSpace=wrap;html=0;fillColor=${k.fill};strokeColor=${k.stroke};fontSize=12;" vertex="1" parent="${laneId}"><mxGeometry x="${x}" y="${ny}" width="${NODE_W}" height="${NODE_H}" as="geometry"/></mxCell>`);
    });
    y += laneH + LANE_GAP;
  });

  (page.edges || []).forEach((e, ei) => {
    if (!pos[e.from] || !pos[e.to]) { errors.push(`edge ${ei}: unknown node "${!pos[e.from] ? e.from : e.to}"`); return; }
    const style = `edgeStyle=orthogonalEdgeStyle;rounded=1;html=0;endArrow=block;endFill=1;fontSize=11;${e.dashed ? 'dashed=1;' : ''}`;
    cells.push(`<mxCell id="${pre}-e-${ei}" value="${esc(e.label || '')}" style="${style}" edge="1" parent="1" source="${pos[e.from]}" target="${pos[e.to]}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  });

  const legend = Object.keys(KINDS).filter(k => layers.some(l => (l.nodes || []).some(n => n.kind === k)));
  legend.forEach((k, i) => {
    const c = KINDS[k];
    cells.push(`<mxCell id="${pre}-lg-${i}" value="${k}" style="${c.shape};fillColor=${c.fill};strokeColor=${c.stroke};fontSize=10;" vertex="1" parent="1"><mxGeometry x="${laneW + 50}" y="${20 + i * 30}" width="110" height="22" as="geometry"/></mxCell>`);
  });

  const pageW = laneW + 220, pageH = y + 40;
  const xml = `<diagram id="page-${pageIdx}" name="${esc(page.name || 'Page ' + (pageIdx + 1))}"><mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${pageW}" pageHeight="${pageH}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram>`;
  return { xml, errors };
}

function build(spec) {
  const pages = Array.isArray(spec.pages) ? spec.pages : [spec];
  const errors = [];
  const diagrams = pages.map((p, i) => { const r = layoutPage(p, i); errors.push(...r.errors); return r.xml; });
  const xml = `<mxfile host="zerovity" agent="zerovity">${diagrams.join('')}</mxfile>\n`;
  return { xml, errors };
}

/** Structural check of a .drawio file (works on files written by hand too). */
function check(xml) {
  const problems = [];
  if (!/^\s*<mxfile[\s>]/.test(xml)) problems.push('root element is not <mxfile>');
  if (!/<\/mxfile>\s*$/.test(xml)) problems.push('missing </mxfile>');
  if (/<diagram[^>]*>\s*[A-Za-z0-9+/=]{40,}\s*<\/diagram>/.test(xml)) return { ok: true, problems: [], note: 'compressed diagram (not inspected)' };
  // ids are unique per page (every page has its own cells "0" and "1")
  const pages = xml.split(/<diagram\b/).slice(1);
  for (const pg of pages.length ? pages : [xml]) {
    const ids = [...pg.matchAll(/<mxCell\b[^>]*\bid="([^"]*)"/g)].map(m => m[1]);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dup.length) problems.push('duplicate cell ids: ' + [...new Set(dup)].slice(0, 5).join(', '));
    const idSet = new Set(ids);
    for (const m of pg.matchAll(/<mxCell\b[^>]*\b(source|target)="([^"]*)"/g)) {
      if (!idSet.has(m[2])) problems.push(`edge ${m[1]} points at missing cell "${m[2]}"`);
    }
  }
  const open = (xml.match(/<mxCell\b/g) || []).length;
  if (!open) problems.push('no cells');
  // tag balance for the elements we emit
  for (const t of ['diagram', 'mxGraphModel', 'root']) {
    const a = (xml.match(new RegExp('<' + t + '[\\s>]', 'g')) || []).length;
    const b = (xml.match(new RegExp('</' + t + '>', 'g')) || []).length;
    if (a !== b) problems.push(`unbalanced <${t}> (${a} open, ${b} closed)`);
  }
  return { ok: problems.length === 0, problems };
}

module.exports = { build, check, KINDS };

if (require.main === module) {
  const a = process.argv.slice(2);
  const get = f => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : null; };
  try {
    if (get('--check')) {
      const r = check(fs.readFileSync(get('--check'), 'utf8'));
      console.log(r.ok ? '[Zerovity] drawio OK' + (r.note ? ' (' + r.note + ')' : '') : '[Zerovity] drawio problems:\n  - ' + r.problems.join('\n  - '));
      process.exit(r.ok ? 0 : 1);
    }
    const specPath = get('--spec'), out = get('--out');
    if (!specPath || !out) { console.error('usage: drawio-build.cjs --spec <spec.json> --out <file.drawio> | --check <file.drawio>'); process.exit(2); }
    const r = build(JSON.parse(fs.readFileSync(specPath, 'utf8')));
    if (r.errors.length) { console.error('[Zerovity] diagram spec problems:\n  - ' + r.errors.join('\n  - ')); process.exit(1); }
    const c = check(r.xml);
    if (!c.ok) { console.error('[Zerovity] generated diagram invalid:\n  - ' + c.problems.join('\n  - ')); process.exit(1); }
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, r.xml);
    console.log('[Zerovity] wrote ' + out);
  } catch (e) {
    console.error('[Zerovity] drawio-build: ' + e.message);
    process.exit(1);
  }
}
