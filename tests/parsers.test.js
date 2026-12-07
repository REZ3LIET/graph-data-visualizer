// Parser and graph-model tests. Run with: npm test  (Node 18+, no dependencies)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const GX = require('../src/graph-data-visualizer.js');

const example = file => fs.readFileSync(path.join(__dirname, '..', 'examples', 'data', file), 'utf8');

// Flattens a tree to "indent kind name" lines, for readable comparisons.
const outline = graph => {
  const lines = [];
  const walk = (node, depth) => {
    lines.push(`${'  '.repeat(depth)}${node.kind === 'item' ? '-' : '#'} ${node.name}`);
    node.children.forEach(child => walk(child, depth + 1));
  };
  walk(GX.buildTree(graph).root, 0);
  return lines;
};

test('CSV parser handles quotes, doubled quotes, commas, CRLF and a byte-order mark', () => {
  const rows = GX.parse.csv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\nlast,"multi\nline"');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['last', 'multi\nline']]);
});

test('single markdown: headings, descriptions, fields, tags, notes and urls', () => {
  const g = GX.buildGraph({ markdown: example('reading-list.md') });
  assert.equal(g.title, 'Reading list');
  assert.match(g.description, /Everything in one markdown file/);
  const sicp = g.nodes.find(n => n.label.startsWith('Structure and Interpretation'));
  assert.equal(sicp.type, 'item');
  assert.equal(sicp.url, 'https://en.wikipedia.org/wiki/Structure_and_Interpretation_of_Computer_Programs');
  assert.deepEqual(sicp.fields, [['Authors', 'Abelson, Sussman']]);
  assert.deepEqual(sicp.tags, ['programming', 'free online']);
  const posd = g.nodes.find(n => n.label === 'A Philosophy of Software Design');
  assert.deepEqual(posd.notes, ['Short and opinionated; good for discussion groups.']);
  assert.deepEqual(outline(g).slice(0, 4), ['# Reading list', '  # Software design', '    # Classics', '      - Structure and Interpretation of Computer Programs']);
});

test('markdown: an unindented "Title: subtitle" line starts a new item', () => {
  const g = GX.buildGraph({ markdown: '# T\n## A\n* One\n    - Task: first\n* TWO: a paper\n    - Task: second\n' });
  const items = g.nodes.filter(n => n.type === 'item');
  assert.deepEqual(items.map(n => [n.label, n.fields]), [['One', [['Task', 'first']]], ['TWO: a paper', [['Task', 'second']]]]);
});

test('markdown: inline maths and HTML comments', () => {
  const g = GX.buildGraph({ markdown: '<!-- note -->\n# T\n## A\n* Me, Myself, and $\\pi$\n' });
  assert.ok(g.nodes.some(n => n.label === 'Me, Myself, and π'));
  assert.ok(!g.nodes.some(n => /note/.test(n.label)));
});

test('markdown: headings deeper than ###### are still headings', () => {
  const g = GX.buildGraph({ markdown: '# T\n## A\n### B\n#### C\n##### D\n###### E\n####### F\n> About F\n######## G\n* Deep\n' });
  const f = g.nodes.find(n => n.label === 'F');
  assert.equal(f.type, 'group');
  assert.equal(f.description, 'About F');
  assert.equal(g.nodes.find(n => n.label === 'E').description, '');
  assert.deepEqual(outline(g).slice(-3), ['            # F', '              # G', '                - Deep']);
});

test('headings markdown + items CSV: heading columns, extra fields, two placements', () => {
  const g = GX.buildGraph({ markdown: example('web-headings.md'), itemsCsv: example('web-items.csv') });
  assert.deepEqual(g.warnings, []);
  const waapi = g.nodes.filter(n => n.label === 'Web Animations API');
  assert.equal(waapi.length, 1, 'two rows with the same url merge into one item');
  assert.equal(waapi[0].parents.length, 2);
  assert.deepEqual(waapi[0].fields, [['What it does', 'Controls animations from scripts']]);
  const accessibility = g.nodes.find(n => n.label === 'Accessibility');
  assert.equal(accessibility.description, 'Making content usable with assistive technology');
  const tree = outline(g);
  assert.equal(tree.filter(l => l.trim() === '- Web Animations API').length, 2);
});

test('items CSV with a headings file warns about unknown headings, once per row', () => {
  const csv = 'name,heading 1,heading 2\nX,Structure,Markupp\nY,Nowhere,\nZ,,\n';
  const g = GX.buildGraph({ markdown: example('web-headings.md'), itemsCsv: csv });
  assert.equal(g.warnings.length, 3);
  assert.match(g.warnings[0], /row 2: heading "Structure › Markupp"/);
  assert.match(g.warnings[1], /row 3: heading "Nowhere"/);
  assert.match(g.warnings[2], /row 4: "Z" has no heading/);
});

test('items CSV: "heading 3+" goes deeper with ";"', () => {
  const g = GX.buildGraph({ itemsCsv: 'name,heading 1,heading 2,heading 3+\nDeep,A,B,C;D\n' });
  assert.deepEqual(outline(g), ['# Overview', '  # A', '    # B', '      # C', '        # D', '          - Deep']);
});

test('nodes + edges CSV: tree relations build the map, other edges become links', () => {
  const g = GX.buildGraph({ nodesCsv: example('sauces-nodes.csv'), edgesCsv: example('sauces-edges.csv') });
  const mornay = g.nodes.find(n => n.id === 'mornay');
  assert.deepEqual(mornay.parents, ['derived']);
  assert.deepEqual(mornay.fields, [['Base', 'Béchamel with cheese']]);
  assert.deepEqual(g.links, [
    { source: 'mornay', target: 'bechamel', label: 'derived from' },
    { source: 'bearnaise', target: 'hollandaise', label: 'derived from' },
    { source: 'demi-glace', target: 'espagnole', label: 'derived from' },
  ]);
  assert.equal(outline(g).filter(l => l.includes('- ')).length, 8);
});

test('JSON graph: several parents, links, labels', () => {
  const g = GX.buildGraph({ json: example('ml-graph.json') });
  assert.equal(g.labels.item, 'method');
  assert.deepEqual(g.nodes.find(n => n.id === 'decision-tree').parents, ['classification', 'regression']);
  assert.equal(g.links.length, 3);
  assert.equal(outline(g).filter(l => l.trim() === '- Random forest').length, 2);
});

test('JSON nested tree', () => {
  const g = GX.buildGraph({ json: { label: 'Root', children: [{ label: 'A', children: [{ label: 'a1', tags: ['x'] }] }, { label: 'B' }] } });
  assert.equal(g.title, 'Root');
  assert.deepEqual(outline(g), ['# Root', '  # A', '    - a1', '  - B']);
});

test('tree: missing parents and cycles are reported, not fatal', () => {
  const g = GX.buildGraph({ json: { nodes: [{ id: 'a', parent: 'b' }, { id: 'b', parent: 'a' }, { id: 'c', parent: 'nope' }] } });
  const { root, warnings } = GX.buildTree(g);
  assert.ok(warnings.some(w => /doesn't exist/.test(w)));
  assert.deepEqual(root.children.map(n => n.name), ['c']); // a and b only have each other as parents
});

test('slugs drop accents', () => {
  const g = GX.buildGraph({ itemsCsv: 'name,heading 1\nBéchamel,Sauces\n' });
  assert.ok(g.nodes.some(n => n.id === 'group:sauces'));
  assert.ok(g.nodes.some(n => n.id === 'item:bechamel'));
});
