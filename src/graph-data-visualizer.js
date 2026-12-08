/*! graph-data-visualizer v0.1.0 | Apache-2.0
 * Interactive mind-map explorer for taxonomies and knowledge graphs. No dependencies, no build.
 *
 * Use it on a page:
 *   <link rel="stylesheet" href="graph-data-visualizer.css">
 *   <script src="graph-data-visualizer.js" defer></script>
 *   <div data-graph-data-visualizer data-src="taxonomy.json"></div>
 * or from script:
 *   GraphDataVisualizer.mount(element, { src: 'taxonomy.json' })
 *
 * Every input format (markdown, CSV, JSON) is turned into one graph model: nodes with optional
 * parents, plus links. The tree of parents is drawn as a mind map; a node with several parents
 * shows in each place, and links outside the tree are listed as "Related" in the side panel.
 * See docs/data-formats.md for the formats and docs/api.md for options.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GraphDataVisualizer = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const VERSION = '0.1.0';

  // =====================================================================================
  // Text helpers
  // =====================================================================================
  // Light clean-up of inline maths such as "$\pi$" and doubled spaces.
  const GREEK = { pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', psi: 'ψ', omega: 'ω' };
  const cleanText = text => String(text ?? '')
    .replace(/\$([^$]*)\$/g, (_, maths) => maths.replace(/\\([a-z]+)/gi, (m, name) => GREEK[name.toLowerCase()] ?? name))
    .replace(/\s{2,}/g, ' ')
    .trim();
  const slugify = text => String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 60).replace(/-$/, '') || 'item';
  const URL_RE = /^(.*?)\s*(https?:\/\/\S+)\s*$/;
  const lower = s => String(s).toLowerCase();
  const splitList = (value, sep = /;/) => (Array.isArray(value) ? value : String(value ?? '').split(sep))
    .map(v => cleanText(String(v).replace(/^#/, ''))).filter(Boolean);
  const capitalize = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const normHeader = s => lower(s).replace(/[^a-z0-9+]/g, '');

  // RFC 4180 CSV: quoted fields may hold commas, doubled quotes ("") and line breaks.
  const parseCsv = text => {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    const src = String(text).replace(/^﻿/, ''); // Excel's UTF-8 byte-order mark
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false; else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(field); field = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i += 1;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(cell => cell.trim()));
  };

  // A CSV with a header row. col('a', 'b') finds a column by any of its accepted names.
  const csvTable = text => {
    const [header = [], ...rows] = parseCsv(text);
    const names = header.map(normHeader);
    return {
      header,
      rows,
      col: (...accepted) => names.findIndex(n => accepted.includes(n)),
    };
  };

  // =====================================================================================
  // Graph model
  //   { title, description, labels, nodes: [node], links: [{ source, target, label }], warnings }
  //   node: { id, label, type?: 'group'|'item', description, url, tags[], fields[[name, value]],
  //           notes[], parents[] }
  // =====================================================================================
  class GraphBuilder {
    constructor() {
      this.graph = { title: '', description: '', labels: {}, nodes: [], links: [], warnings: [] };
      this.byId = new Map();
      this.groupByPath = new Map(); // lower-cased label path -> group id
    }

    warn(message) { this.graph.warnings.push(message); }

    // Adds a node, or merges into the node with the same id (a second placement adds a parent).
    add(input) {
      const id = String(input.id);
      let node = this.byId.get(id);
      if (!node) {
        node = { id, label: id, type: undefined, description: '', url: '', tags: [], fields: [], notes: [], parents: [] };
        this.byId.set(id, node);
        this.graph.nodes.push(node);
      }
      if (input.label) node.label = cleanText(input.label);
      if (input.type) node.type = input.type;
      if (input.description && !node.description) node.description = cleanText(input.description);
      if (input.url && !node.url) node.url = String(input.url).trim();
      splitList(input.tags ?? []).forEach(t => { if (!node.tags.some(x => lower(x) === lower(t))) node.tags.push(t); });
      (input.fields ?? []).forEach(([name, value]) => {
        const v = cleanText(value);
        if (v && !node.fields.some(([n]) => lower(n) === lower(name))) node.fields.push([name, v]);
      });
      splitList(input.notes ?? []).forEach(n => { if (!node.notes.includes(n)) node.notes.push(n); });
      [].concat(input.parents ?? []).filter(p => p != null && p !== '').map(String).forEach(p => {
        if (!node.parents.includes(p)) node.parents.push(p);
      });
      return node;
    }

    // Finds the group at a path of labels (case-insensitive), creating missing levels.
    // onCreate(path) is called for the first level that had to be created.
    group(path, { onCreate } = {}) {
      let parent = null;
      let created = false;
      path.forEach((name, depth) => {
        const key = path.slice(0, depth + 1).map(lower).join('\u0000');
        let id = this.groupByPath.get(key);
        if (!id) {
          id = `group:${path.slice(0, depth + 1).map(slugify).join('/')}`;
          while (this.byId.has(id) && this.byId.get(id).type !== 'group') id += '-';
          this.add({ id, label: name, type: 'group', parents: parent ? [parent] : [] });
          this.groupByPath.set(key, id);
          if (!created && onCreate) onCreate(path.slice(0, depth + 1));
          created = true;
        }
        parent = id;
      });
      return parent;
    }

    link(source, target, label = '') {
      this.graph.links.push({ source: String(source), target: String(target), label: cleanText(label) });
    }
  }

  const itemId = (title, url) => `item:${url ? lower(url) : slugify(title)}`;

  // ---- markdown: "#" title, "##".. headings, "> " descriptions, bullets are items ----
  const fromMarkdown = (markdown, builder = new GraphBuilder()) => {
    const b = builder;
    const path = []; // labels of the open headings
    let pending = null; // item whose detail lines are being read
    const flush = () => {
      if (!pending) return;
      const { title, url } = pending;
      b.add({ ...pending, id: itemId(title, url), label: title, type: 'item' });
      pending = null;
    };
    let target = null; // { node } that "> " lines describe; null = the graph itself
    // <!-- comments --> are ignored, so the file can carry notes for whoever edits it
    for (const raw of String(markdown).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
      if (!raw.trim()) continue;
      // any number of "#": unlike CommonMark, "#######" and deeper are headings too, so the tree can
      // go past six levels
      const heading = /^(#+)\s+(.*)$/.exec(raw);
      if (heading) {
        flush();
        const level = heading[1].length;
        if (level === 1) { b.graph.title = cleanText(heading[2]); path.length = 0; target = null; continue; }
        const depth = Math.min(level - 1, path.length + 1);
        path.length = depth - 1;
        path.push(cleanText(heading[2]));
        target = b.byId.get(b.group(path));
        continue;
      }
      const quote = /^\s*>\s?(.*)$/.exec(raw);
      if (quote) {
        const text = cleanText(quote[1]);
        if (!text) continue;
        const holder = target ?? b.graph;
        holder.description = holder.description ? `${holder.description} ${text}` : text;
        continue;
      }
      const line = /^(\s*)(?:[-*+]\s+)?(.*)$/.exec(raw);
      const indent = line[1].replace(/\t/g, '    ').length;
      const text = line[2].trim();
      if (!text) continue;
      // "Label: value" detail lines: known labels anywhere, any label only when indented (so a
      // title such as "SELF-DISCOVER: ..." still starts a new item)
      const label = /^(task|problem|source|url|link|tags?|notes?|description)\s*:\s*(.*)$/i.exec(text)
        || (indent > 0 ? /^([A-Za-z][\w \-/]{0,30}?)\s*:\s+(.*)$/.exec(text) : null);
      if (pending && (indent > 0 || label)) {
        const key = lower(label?.[1] ?? '');
        const bareUrl = URL_RE.exec(text);
        if (key === 'tag' || key === 'tags') pending.tags.push(...splitList(label[2], /[,;]/));
        else if (['source', 'url', 'link'].includes(key)) {
          const link = URL_RE.exec(label[2]);
          if (link) pending.url = link[2]; else if (label[2].trim()) pending.notes.push(cleanText(label[2]));
        } else if (key === 'note' || key === 'notes') pending.notes.push(cleanText(label[2]));
        else if (key === 'description') pending.description = cleanText(label[2]);
        else if (label && !/^https?$/i.test(label[1])) {
          const name = capitalize(cleanText(label[1]));
          const existing = pending.fields.find(([n]) => lower(n) === lower(name));
          if (existing) existing[1] = `${existing[1]} ${cleanText(label[2])}`;
          else pending.fields.push([name, cleanText(label[2])]);
        } else if (bareUrl && !bareUrl[1]) pending.url = bareUrl[2];
        else pending.notes.push(cleanText(text));
        continue;
      }
      // a new item under the current heading
      flush();
      const parent = path.length ? b.group(path) : null;
      pending = { title: cleanText(text), url: '', tags: [], fields: [], notes: [], parents: parent ? [parent] : [] };
    }
    flush();
    return b;
  };

  // ---- items CSV: one row per item; heading columns place it in the tree ----
  // Columns (found by header name, any order): name|title|item|paper name, source|url|link,
  // heading 1, heading 2, ... (a "heading N+" column goes deeper with ";"), path ("A > B > C"),
  // tags (";"), notes (";"), description, id. Every other column is shown as a field.
  const ITEM_NAME = ['papername', 'paper', 'title', 'name', 'item', 'itemname', 'label'];
  const ITEM_URL = ['source', 'url', 'link', 'href'];
  const fromItemsCsv = (text, builder = new GraphBuilder(), { strict = false } = {}) => {
    const b = builder;
    const t = csvTable(text);
    const at = {
      id: t.col('id'),
      title: t.col(...ITEM_NAME),
      url: t.col(...ITEM_URL),
      tags: t.col('tags', 'tag'),
      notes: t.col('notes', 'note'),
      description: t.col('description', 'summary'),
      path: t.col('path', 'category', 'categories'),
    };
    if (at.title < 0) { b.warn('items CSV has no name column (e.g. "name" or "title"); nothing loaded.'); return b; }
    const levels = t.header.map((h, i) => {
      const m = /^(?:heading|level)\s*(\d+)\s*(\+)?$/i.exec(h.trim());
      return m ? { i, n: Number(m[1]), deep: Boolean(m[2]) } : null;
    }).filter(Boolean).sort((x, y) => x.n - y.n);
    const used = new Set([...Object.values(at), ...levels.map(l => l.i)].filter(i => i >= 0));
    const extra = t.header.map((h, i) => (used.has(i) || !h.trim() ? null : [i, capitalize(h.trim())])).filter(Boolean);
    const missing = new Set();
    t.rows.forEach((cells, r) => {
      const get = i => (i >= 0 ? (cells[i] ?? '').trim() : '');
      const title = cleanText(get(at.title));
      if (!title) return;
      let path = levels.flatMap(l => (l.deep ? splitList(get(l.i)) : [cleanText(get(l.i))])).filter(Boolean);
      if (!path.length && at.path >= 0) path = splitList(get(at.path), /\s*(?:>|›)\s*/);
      const parent = path.length ? b.group(path, {
        onCreate: created => {
          const where = created.join(' › ');
          if (strict && !missing.has(where)) b.warn(`CSV row ${r + 2}: heading "${where}" is not in the headings file (typo?). It is shown without a description.`);
          missing.add(where);
        },
      }) : null;
      if (!path.length && strict) b.warn(`CSV row ${r + 2}: "${title}" has no heading, so it sits under the root.`);
      const url = get(at.url);
      b.add({
        id: get(at.id) || itemId(title, url),
        label: title,
        type: 'item',
        url,
        description: get(at.description),
        tags: get(at.tags),
        notes: get(at.notes),
        fields: extra.map(([i, name]) => [name, get(i)]),
        parents: parent ? [parent] : [],
      });
    });
    return b;
  };

  // ---- nodes + edges CSV (the usual spreadsheet shape for knowledge graphs) ----
  // nodes.csv: id, label|name|title, parent (";" for several), type, description, url, tags,
  //            notes, plus any other column as a field.
  // edges.csv: source|from, target|to, label|relation|type. Relations that describe the tree
  //            ("contains", "has part" = source is the parent; "part of", "child of",
  //            "belongs to", "subclass of", "is a" = target is the parent) place nodes in the
  //            map; every other edge is listed under "Related".
  const PARENT_OF = ['contains', 'haspart', 'parentof', 'haschild', 'includes'];
  const CHILD_OF = ['partof', 'childof', 'belongsto', 'subclassof', 'isa'];
  const addEdge = (b, source, target, relation) => {
    const rel = normHeader(relation || '');
    if (PARENT_OF.includes(rel)) b.add({ id: target, parents: [source] });
    else if (CHILD_OF.includes(rel)) b.add({ id: source, parents: [target] });
    else b.link(source, target, relation);
  };
  const fromNodesEdgesCsv = (nodesText, edgesText = '', builder = new GraphBuilder()) => {
    const b = builder;
    if (nodesText) {
      const t = csvTable(nodesText);
      const at = {
        id: t.col('id', 'key'),
        label: t.col('label', 'name', 'title'),
        parent: t.col('parent', 'parents', 'parentid'),
        type: t.col('type', 'kind'),
        description: t.col('description', 'summary'),
        url: t.col(...ITEM_URL),
        tags: t.col('tags', 'tag'),
        notes: t.col('notes', 'note'),
      };
      if (at.id < 0 && at.label < 0) b.warn('nodes CSV needs an "id" or "label" column; nothing loaded.');
      else {
        const used = new Set(Object.values(at).filter(i => i >= 0));
        const extra = t.header.map((h, i) => (used.has(i) || !h.trim() ? null : [i, capitalize(h.trim())])).filter(Boolean);
        t.rows.forEach(cells => {
          const get = i => (i >= 0 ? (cells[i] ?? '').trim() : '');
          const label = cleanText(get(at.label)) || get(at.id);
          if (!label) return;
          const type = lower(get(at.type));
          b.add({
            id: get(at.id) || slugify(label),
            label,
            type: ['group', 'item'].includes(type) ? type : undefined,
            description: get(at.description),
            url: get(at.url),
            tags: get(at.tags),
            notes: get(at.notes),
            fields: [...(type && !['group', 'item'].includes(type) ? [['Type', get(at.type)]] : []), ...extra.map(([i, name]) => [name, get(i)])],
            parents: splitList(get(at.parent)),
          });
        });
      }
    }
    if (edgesText) {
      const t = csvTable(edgesText);
      const s = t.col('source', 'from', 'subject', 'head');
      const g = t.col('target', 'to', 'object', 'tail');
      const r = t.col('label', 'relation', 'relationship', 'type', 'predicate');
      if (s < 0 || g < 0) b.warn('edges CSV needs "source" and "target" columns; no edges loaded.');
      else t.rows.forEach(cells => { if (cells[s]?.trim() && cells[g]?.trim()) addEdge(b, cells[s].trim(), cells[g].trim(), r >= 0 ? cells[r] : ''); });
    }
    return b;
  };

  // ---- JSON: the graph model itself, or a nested { label, children: [...] } tree ----
  const fromJson = (data, builder = new GraphBuilder()) => {
    const b = builder;
    const obj = typeof data === 'string' ? JSON.parse(data) : data;
    if (obj.title) b.graph.title = cleanText(obj.title);
    if (obj.description) b.graph.description = cleanText(obj.description);
    if (obj.labels) Object.assign(b.graph.labels, obj.labels);
    const fieldsOf = f => (Array.isArray(f) ? f : Object.entries(f ?? {})).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v)]);
    const toNode = n => ({
      id: n.id ?? slugify(n.label ?? n.name ?? n.title),
      label: n.label ?? n.name ?? n.title ?? n.id,
      type: n.type === 'group' || n.type === 'item' ? n.type : undefined,
      description: n.description,
      url: n.url ?? n.source ?? n.link,
      tags: n.tags,
      notes: n.notes,
      fields: fieldsOf(n.fields),
      parents: [].concat(n.parents ?? n.parent ?? []),
    });
    if (Array.isArray(obj.nodes)) {
      obj.nodes.forEach(n => b.add(toNode(n)));
      (obj.links ?? obj.edges ?? []).forEach(l => addEdge(b, l.source ?? l.from, l.target ?? l.to, l.label ?? l.relation ?? l.type ?? ''));
    } else if (Array.isArray(obj.children)) {
      // nested tree; the top object is the root (its label becomes the title)
      if (!b.graph.title && (obj.label || obj.name)) b.graph.title = cleanText(obj.label ?? obj.name);
      const walk = (n, parentId, trail) => {
        const label = n.label ?? n.name ?? n.title;
        const id = n.id ?? `${trail}/${slugify(label)}`;
        const kids = n.children ?? [];
        b.add({ ...toNode({ ...n, id }), type: n.type ?? (kids.length ? 'group' : undefined), parents: parentId ? [parentId] : [] });
        kids.forEach(k => walk(k, id, id));
      };
      obj.children.forEach(k => walk(k, null, ''));
    } else b.warn('JSON needs a "nodes" array or a "children" array.');
    return b;
  };

  // Builds a graph from source texts. sources: { markdown, itemsCsv, nodesCsv, edgesCsv, json }.
  // A headings markdown plus an items CSV is "strict": CSV headings missing from the markdown warn.
  const buildGraph = (sources = {}) => {
    const b = new GraphBuilder();
    if (sources.json) fromJson(sources.json, b);
    if (sources.markdown) fromMarkdown(sources.markdown, b);
    if (sources.nodesCsv || sources.edgesCsv) fromNodesEdgesCsv(sources.nodesCsv, sources.edgesCsv, b);
    if (sources.itemsCsv) fromItemsCsv(sources.itemsCsv, b, { strict: Boolean(sources.markdown) });
    // types not given: a node with children is a group, otherwise an item
    const hasKids = new Set(b.graph.nodes.flatMap(n => n.parents));
    b.graph.nodes.forEach(n => { if (!n.type) n.type = hasKids.has(n.id) ? 'group' : 'item'; });
    return b.graph;
  };

  // Turns the graph into the tree the mind map draws. A node with several parents appears once
  // per parent ("placement"); parents that don't exist and cycles are reported and skipped.
  const buildTree = graph => {
    const ids = new Map(graph.nodes.map(n => [n.id, n]));
    const kids = new Map(graph.nodes.map(n => [n.id, []]));
    const top = [];
    const warnings = [];
    graph.nodes.forEach(n => {
      const parents = n.parents.filter(p => {
        if (ids.has(p)) return true;
        warnings.push(`"${n.label}" names a parent "${p}" that doesn't exist; it is shown at the top level.`);
        return false;
      });
      if (!parents.length) top.push(n);
      parents.forEach(p => kids.get(p).push(n));
    });
    const make = (n, trail) => {
      if (trail.has(n.id)) { warnings.push(`"${n.label}" is inside itself (a cycle); that placement is skipped.`); return null; }
      const next = new Set(trail).add(n.id);
      return { kind: n.type, name: n.label, description: n.description, source: n, children: kids.get(n.id).map(k => make(k, next)).filter(Boolean) };
    };
    const rootNode = {
      kind: 'group', name: graph.title || 'Overview', description: graph.description, source: null,
      children: top.map(n => make(n, new Set())).filter(Boolean),
    };
    return { root: rootNode, warnings };
  };

  // =====================================================================================
  // Explorer (browser only)
  // =====================================================================================
  const NODE_WIDTH = 190;
  const ITEM_WIDTH = 236;
  const ROOT_WIDTH = 208;
  const COLUMN_GAP = 242;
  const ROW_GAP = 76;
  const AREA_HUES = [195, 262, 150, 28, 330, 50, 100];
  const DEFAULT_LABELS = {
    item: 'item', items: 'items', area: 'area', areas: 'areas', topic: 'topic', topics: 'topics',
    subtopic: 'sub-topic', subtopics: 'sub-topics', overview: 'overview', tag: 'tag', tags: 'tags',
  };

  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'style') el.style.cssText = value;
      else if (key === 'html') el.innerHTML = value; // only ever used with constant markup
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
    return el;
  };

  const ICON_SEARCH = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m21 21-4.35-4.35m2.35-5.15a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z" /></svg>';
  const ICON_FS = '<svg aria-hidden="true" viewBox="0 0 24 24"><path class="gx-fs-enter" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><path class="gx-fs-exit" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>';

  const instances = [];
  let activeInstance = null;
  let keysBound = false;
  let uid = 0;

  const fetchText = url => fetch(url, { cache: 'no-cache' }).then(response => {
    if (!response.ok) throw new Error(`${String(url).split('/').pop()}: HTTP ${response.status}`);
    return response.text();
  });

  // Fetches and parses the sources named in the options into a graph.
  const loadGraph = async options => {
    if (options.data) return buildGraph({ json: options.data });
    const sources = {};
    const jobs = [];
    const want = (key, url) => { if (url) jobs.push(fetchText(url).then(text => { sources[key] = text; })); };
    if (options.src) {
      const ext = lower(String(options.src).split(/[?#]/)[0].split('.').pop());
      want(ext === 'json' ? 'json' : ext === 'csv' ? 'itemsCsv' : 'markdown', options.src);
    }
    want('markdown', options.headings);
    want('itemsCsv', options.items);
    want('nodesCsv', options.nodes);
    want('edgesCsv', options.edges);
    if (!jobs.length) throw new Error('no data source given (set src, headings + items, or nodes + edges)');
    await Promise.all(jobs);
    return buildGraph(sources);
  };

  class Explorer {
    constructor(container, options = {}) {
      this.el = container;
      this.options = options;
      this.id = `gx${uid += 1}`;
      this.hash = options.hash ?? !instances.some(i => i.hash);
      this.hashPrefix = options.hashPrefix ?? '';
      this.state = {
        expanded: new Set(), matches: new Set(), selectedId: null, zoom: 1, width: 900, height: 620, entries: [],
        tags: new Set(), tagMode: 'any',
      };
      this.byId = new Map();
      this.itemIndex = new Map(); // graph node id -> { node, instances: [tree nodes] }
      this.tagNames = new Map(); // lower-cased tag -> { name, count }
      this.visibleIds = null;
      this.beforeSearch = null;
      this.beforeFilter = null;
      this.drawerView = null;
      this.root = null;
      container.classList.add('gx');
      container.graphDataVisualizer = this;
      this.buildDom();
      this.bindEvents();
      instances.push(this);
      if (!activeInstance) activeInstance = this;
      this.ready = loadGraph(options)
        .then(graph => { this.setGraph(graph); return this; })
        .catch(error => {
          this.empty.hidden = false;
          this.empty.textContent = `Couldn't load the data (${error.message}).${location.protocol === 'file:' ? ' Serve the folder over HTTP instead of opening the file directly.' : ''}`;
          throw error;
        });
      this.ready.catch(() => {});
    }

    get labels() { return { ...DEFAULT_LABELS, ...(this.graph?.labels ?? {}), ...(this.options.labels ?? {}) }; }

    // ---------- DOM ----------
    buildDom() {
      const id = this.id;
      const L = { ...DEFAULT_LABELS, ...(this.options.labels ?? {}) };
      const btn = (cls, text, attrs = {}) => h('button', { type: 'button', class: cls, ...attrs }, text);
      this.search = h('input', { type: 'search', placeholder: 'Search', autocomplete: 'off', 'aria-label': 'Search the map' });
      this.visibleCount = h('span', {}, '0');
      this.allButton = btn('gx-all', `All ${L.items}`, { hidden: true });
      this.toggleAll = btn('gx-toggle-all', 'Expand all');
      this.fsButton = h('button', { type: 'button', class: 'gx-fs', 'aria-pressed': 'false', title: 'Fullscreen (F)', html: ICON_FS });
      this.fsLabel = h('span', { class: 'gx-fs-label' }, 'Fullscreen');
      this.fsButton.append(this.fsLabel);
      this.zoomOut = btn('gx-zoom-out', '−', { 'aria-label': 'Zoom out' });
      this.fitButton = btn('gx-fit', 'Fit');
      this.zoomIn = btn('gx-zoom-in', '+', { 'aria-label': 'Zoom in' });

      this.tagList = h('div', { class: 'gx-tags', role: 'group', 'aria-labelledby': `${id}-tags` });
      this.tagMode = btn('gx-tag-mode', 'Match any', { 'aria-pressed': 'false', title: 'Show items with any selected tag, or only items with all of them' });
      this.tagClear = btn('gx-tag-clear', 'Clear', { hidden: true });
      this.tagStatus = h('p', { class: 'gx-tag-status', 'aria-live': 'polite' });
      this.tagBar = h('div', { class: 'gx-tagbar', hidden: true },
        h('span', { class: 'gx-tagbar-label', id: `${id}-tags` }, 'Filter by tag'),
        this.tagList, h('div', { class: 'gx-tag-actions' }, this.tagMode, this.tagClear), this.tagStatus);

      this.edgesLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.edgesLayer.setAttribute('class', 'gx-edges');
      this.edgesLayer.setAttribute('aria-hidden', 'true');
      this.nodesLayer = h('div', { class: 'gx-nodes', role: 'tree', 'aria-label': this.options.ariaLabel ?? 'Map' });
      this.canvas = h('div', { class: 'gx-canvas' }, this.edgesLayer, this.nodesLayer);
      this.sizer = h('div', { class: 'gx-sizer' }, this.canvas);
      this.empty = h('p', { class: 'gx-empty', hidden: true }, 'No matches.');
      this.viewport = h('div', { class: 'gx-viewport', 'aria-label': 'Map' }, this.sizer, this.empty,
        h('p', { class: 'gx-hint' }, h('span', { 'aria-hidden': 'true' }, '↔'), this.options.wheel === 'scroll' ? ' Drag to pan · Ctrl + scroll to zoom · Click a box for details · +/× opens a branch' : ' Drag to pan · Scroll to zoom · Click a box for details · +/× opens a branch'));

      this.crumbs = h('nav', { class: 'gx-crumbs', 'aria-label': 'Breadcrumb' });
      this.title = h('h2', { id: `${id}-title`, tabindex: '-1' });
      this.meta = h('p', { class: 'gx-meta' });
      this.copyButton = btn('gx-copy', 'Copy section link', { hidden: !this.hash });
      this.closeButton = btn('gx-close', '×', { 'aria-label': 'Close details' });
      this.drawerBody = h('div', { class: 'gx-drawer-body' });
      this.drawer = h('aside', { class: 'gx-drawer', 'aria-live': 'polite', 'aria-labelledby': `${id}-title`, hidden: true },
        this.closeButton, h('div', { class: 'gx-drawer-head' }, this.crumbs, this.title, this.meta, this.copyButton), this.drawerBody);

      this.explorer = h('div', { class: 'gx-explorer' },
        h('div', { class: 'gx-bar' },
          h('label', { class: 'gx-search', html: ICON_SEARCH }, this.search, h('kbd', {}, '/')),
          h('p', { class: 'gx-visible' }, this.visibleCount, ' visible nodes'),
          h('div', { class: 'gx-actions' }, this.allButton, this.toggleAll, h('span', { class: 'gx-divider', 'aria-hidden': 'true' }),
            this.zoomOut, this.fitButton, this.zoomIn, h('span', { class: 'gx-divider', 'aria-hidden': 'true' }), this.fsButton)),
        this.tagBar,
        h('div', { class: 'gx-shell' }, this.viewport, this.drawer));
      if (this.options.height) this.el.style.setProperty('--gx-height', typeof this.options.height === 'number' ? `${this.options.height}px` : this.options.height);
      this.el.replaceChildren(this.explorer);
    }

    bindEvents() {
      const on = (el, type, fn) => el.addEventListener(type, fn);
      on(this.allButton, 'click', () => this.showAll());
      on(this.toggleAll, 'click', () => this.setAll(this.toggleAll.textContent === 'Expand all'));
      on(this.search, 'input', () => this.runSearch(this.search.value));
      on(this.zoomIn, 'click', () => this.setZoom(this.state.zoom + 0.12));
      on(this.zoomOut, 'click', () => this.setZoom(this.state.zoom - 0.12));
      on(this.fitButton, 'click', () => this.fitMap());
      on(this.closeButton, 'click', () => this.closeDrawer());
      on(this.tagMode, 'click', () => { this.state.tagMode = this.state.tagMode === 'any' ? 'all' : 'any'; this.applyTagFilter(); });
      on(this.tagClear, 'click', () => { this.state.tags.clear(); this.applyTagFilter(); });
      on(this.fsButton, 'click', () => (this.isFullscreen() ? this.exitFullscreen() : this.enterFullscreen()));
      on(this.copyButton, 'click', async () => {
        try { await navigator.clipboard.writeText(location.href); this.copyButton.textContent = 'Link copied'; } catch { this.copyButton.textContent = 'Copy unavailable'; }
        setTimeout(() => { this.copyButton.textContent = 'Copy section link'; }, 1800);
      });
      // the page-wide keys (/, F, Esc) go to the explorer used last
      const activate = () => { activeInstance = this; };
      on(this.el, 'pointerdown', activate);
      on(this.el, 'focusin', activate);
      // on the map: Enter/Space open a node's details; → / + open a branch and ← / − close it
      on(this.nodesLayer, 'keydown', event => {
        const el = event.target.closest('.gx-node');
        if (!el || !event.target.classList.contains('gx-node-main')) return;
        const node = this.byId.get(el.dataset.id);
        const open = this.state.expanded.has(node.id);
        if (['ArrowRight', '+', '='].includes(event.key) && this.kidsOf(node).length && !open) { event.preventDefault(); this.toggle(node); }
        if (['ArrowLeft', '-'].includes(event.key) && open) { event.preventDefault(); this.toggle(node); }
      });
      // pan by dragging, from the background or from a box. A press that moves less than
      // DRAG_START px is still a click, so boxes and their +/× buttons keep working.
      const DRAG_START = 5;
      let pan = null;
      on(this.viewport, 'pointerdown', event => {
        if (event.button !== 0 || event.pointerType === 'touch') return; // touch pans natively
        pan = { id: event.pointerId, x: event.clientX, y: event.clientY, left: this.viewport.scrollLeft, top: this.viewport.scrollTop, moved: false };
      });
      on(this.viewport, 'pointermove', event => {
        if (!pan || event.pointerId !== pan.id) return;
        const dx = event.clientX - pan.x;
        const dy = event.clientY - pan.y;
        if (!pan.moved) {
          if (Math.hypot(dx, dy) < DRAG_START) return;
          pan.moved = true;
          this.viewport.classList.add('is-panning');
          this.viewport.setPointerCapture(event.pointerId);
        }
        this.viewport.scrollLeft = pan.left - dx;
        this.viewport.scrollTop = pan.top - dy;
      });
      let swallowClick = false;
      const endPan = () => {
        if (pan?.moved) {
          // the click that ends a drag must not open the box it started on
          swallowClick = true;
          setTimeout(() => { swallowClick = false; }, 0);
        }
        pan = null;
        this.viewport.classList.remove('is-panning');
      };
      on(this.viewport, 'pointerup', endPan);
      on(this.viewport, 'pointercancel', endPan);
      this.viewport.addEventListener('click', event => {
        if (swallowClick) { event.stopPropagation(); event.preventDefault(); swallowClick = false; }
      }, true);
      // mouse wheel zooms toward the pointer (a trackpad pinch arrives as ctrl + wheel and
      // zooms too); with wheel: 'scroll' a plain wheel scrolls the map instead
      this.viewport.addEventListener('wheel', event => {
        if (this.options.wheel === 'scroll' && !event.ctrlKey) return;
        event.preventDefault();
        const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.viewport.clientHeight : 1;
        // a pinch sends many small deltas, a mouse notch one large one: cap each step so
        // Ctrl + mouse wheel doesn't jump (at most ~13% per event either way)
        const cap = event.ctrlKey ? 12 : 120;
        const delta = Math.max(-cap, Math.min(cap, event.deltaY * lines));
        const factor = Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0018));
        this.setZoom(this.state.zoom * factor, { x: event.clientX, y: event.clientY });
      }, { passive: false });
      if (typeof ResizeObserver !== 'undefined') {
        let last = '';
        this.resizeObserver = new ResizeObserver(() => {
          const size = `${this.viewport.clientWidth}x${this.viewport.clientHeight}`;
          if (size !== last && this.root) { last = size; this.render(); }
        });
        this.resizeObserver.observe(this.viewport);
      }
      this.onHash = () => this.restoreFromHash();
      if (this.hash) window.addEventListener('hashchange', this.onHash);
      this.onFsChange = () => { if (!document.fullscreenElement && this.isFullscreen()) this.setFullscreenUI(false); };
      document.addEventListener('fullscreenchange', this.onFsChange);
      bindKeys();
    }

    // ---------- data ----------
    setGraph(graph) {
      if (this.options.title) graph.title = this.options.title;
      if (this.options.description) graph.description = this.options.description;
      this.graph = graph;
      const L = this.labels;
      const { root, warnings } = buildTree(graph);
      [...graph.warnings, ...warnings].forEach(w => console.warn(`[graph-data-visualizer] ${w}`));
      this.root = root;
      this.root.id = '';
      this.byId = new Map();
      this.index(this.root, null, -1);
      this.itemIndex = new Map();
      this.byId.forEach(node => {
        if (node.kind !== 'item') return;
        const key = node.source.id;
        if (!this.itemIndex.has(key)) this.itemIndex.set(key, { node: node.source, instances: [] });
        this.itemIndex.get(key).instances.push(node);
      });
      this.tagNames = new Map();
      this.itemIndex.forEach(({ node }) => node.tags.forEach(t => {
        const key = lower(t);
        if (!this.tagNames.has(key)) this.tagNames.set(key, { name: t, count: 0 });
        this.tagNames.get(key).count += 1;
      }));
      // links, both directions, keyed by graph node id
      this.related = new Map();
      graph.links.forEach(({ source, target, label }) => {
        const add = (from, to, dir) => {
          if (!this.related.has(from)) this.related.set(from, []);
          this.related.get(from).push({ id: to, label, dir });
        };
        add(source, target, 'out');
        add(target, source, 'in');
      });
      this.firstPlacement = new Map();
      this.byId.forEach(node => { if (node.source && !this.firstPlacement.has(node.source.id)) this.firstPlacement.set(node.source.id, node); });

      this.search.placeholder = `Search ${this.root.name}`.slice(0, 60);
      this.nodesLayer.setAttribute('aria-label', this.options.ariaLabel ?? this.root.name);
      this.allButton.textContent = `All ${L.items}`;
      this.allButton.hidden = this.itemIndex.size === 0;
      this.state.expanded = new Set(['']);
      this.state.tags.clear();
      this.visibleIds = null;
      this.renderTagBar();
      this.render();
      this.restoreFromHash();

      const groups = [...this.byId.values()].filter(n => n.kind === 'group' && n.depth > 0);
      const stats = {
        areas: this.root.children.filter(c => c.kind === 'group').length,
        topics: groups.filter(n => n.depth > 1).length,
        items: this.itemIndex.size,
        tags: this.tagNames.size,
        links: graph.links.length,
      };
      this.stats = stats;
      const statsText = [
        plural(stats.areas, L.area, L.areas), plural(stats.topics, L.topic, L.topics), plural(stats.items, L.item, L.items),
        stats.tags ? plural(stats.tags, L.tag, L.tags) : null, stats.links ? plural(stats.links, 'link') : null,
      ].filter(Boolean).join(' · ');
      const target = typeof this.options.stats === 'string' ? document.querySelector(this.options.stats) : this.options.stats;
      if (target) target.textContent = statsText;
      this.options.onLoad?.(this, stats);
      this.el.dispatchEvent(new CustomEvent('gx:load', { bubbles: true, detail: { explorer: this, graph, stats, statsText } }));
    }

    index(node, parent, branch) {
      node.parent = parent;
      node.branch = branch;
      node.depth = parent ? parent.depth + 1 : 0;
      const used = new Set();
      node.children.forEach((child, i) => {
        let slug = slugify(child.name);
        while (used.has(slug)) slug += '-';
        used.add(slug);
        child.id = node.id ? `${node.id}/${slug}` : slug;
        this.index(child, node, parent ? branch : i);
      });
      node.itemKeys = node.kind === 'item'
        ? new Set([node.source.id])
        : new Set(node.children.flatMap(c => [...c.itemKeys]));
      this.byId.set(node.id, node);
    }

    // ---------- helpers ----------
    ancestors(node) { const list = []; for (let n = node.parent; n; n = n.parent) list.unshift(n); return list; }
    hueOf(node) { return AREA_HUES[Math.max(0, node.branch ?? 0) % AREA_HUES.length]; }
    pathName(node) { return node.depth ? [...this.ancestors(node).slice(1), node].map(n => n.name).join(' › ') : node.name; }
    nodeEl(id) { return this.nodesLayer.querySelector(`.gx-node[data-id="${CSS.escape(id)}"]`); }
    isShown(node) { return !this.visibleIds || this.visibleIds.has(node.id); }
    kidsOf(node) { return node.children.filter(n => this.isShown(n)); }
    branchIds() { return [...this.byId.values()].filter(n => this.kidsOf(n).length && this.isShown(n)).map(n => n.id); }
    smooth() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
    filterOn() { return this.state.tags.size > 0; }
    itemMatches(item) {
      if (!this.filterOn()) return true;
      const own = new Set(item.tags.map(lower));
      const picked = [...this.state.tags];
      return this.state.tagMode === 'all' ? picked.every(t => own.has(t)) : picked.some(t => own.has(t));
    }
    shownKeys(node) {
      const keys = [...node.itemKeys];
      return this.filterOn() ? keys.filter(k => this.itemMatches(this.itemIndex.get(k).node)) : keys;
    }
    countLabel(node) {
      const L = this.labels;
      if (node.kind === 'item') return node.source.tags.length ? node.source.tags.join(' · ') : (hostOf(node.source.url) || capitalize(L.item));
      const total = node.itemKeys.size;
      if (!total) return node.children.length ? plural(node.children.length, L.topic, L.topics) : `No ${L.items} yet`;
      return this.filterOn() ? `${this.shownKeys(node).length} of ${plural(total, L.item, L.items)}` : plural(total, L.item, L.items);
    }

    // ---------- layout + render ----------
    widthOf(node) { return node.depth === 0 ? ROOT_WIDTH : node.kind === 'item' ? ITEM_WIDTH : NODE_WIDTH; }

    layout() {
      const entries = [];
      const links = [];
      let nextY = 56;
      let right = 0;
      const visit = node => {
        const entry = { node, x: 56 + node.depth * COLUMN_GAP, y: 0, width: this.widthOf(node) };
        entries.push(entry);
        right = Math.max(right, entry.x + entry.width);
        const kids = this.kidsOf(node);
        if (kids.length && this.state.expanded.has(node.id)) {
          const childEntries = kids.map(visit);
          entry.y = (childEntries[0].y + childEntries[childEntries.length - 1].y) / 2;
          childEntries.forEach(kid => links.push([entry, kid]));
        } else {
          entry.y = nextY;
          nextY += ROW_GAP;
        }
        return entry;
      };
      visit(this.root);
      const contentHeight = Math.max(ROW_GAP, nextY);
      const height = Math.max(this.viewport.clientHeight || 620, contentHeight + 40);
      const shift = Math.max(0, (height - contentHeight) / 2);
      entries.forEach(e => { e.y += shift; });
      this.state.width = right + 90;
      this.state.height = height;
      return { entries, links };
    }

    render() {
      if (!this.root) return;
      const { state } = this;
      const { entries, links } = this.layout();
      state.entries = entries;
      const active = document.activeElement;
      const activeNode = this.nodesLayer.contains(active) ? active.closest('.gx-node') : null;
      const refocus = activeNode ? { id: activeNode.dataset.id, toggle: active.classList.contains('gx-toggle') } : null;

      this.canvas.style.width = `${state.width}px`;
      this.canvas.style.height = `${state.height}px`;
      this.edgesLayer.setAttribute('viewBox', `0 0 ${state.width} ${state.height}`);
      this.edgesLayer.setAttribute('width', state.width);
      this.edgesLayer.setAttribute('height', state.height);
      this.edgesLayer.replaceChildren(...links.map(([from, to]) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const startX = from.x + from.width;
        const endX = to.x;
        const bend = startX + (endX - startX) / 2;
        path.setAttribute('d', `M ${startX} ${from.y} C ${bend} ${from.y}, ${bend} ${to.y}, ${endX} ${to.y}`);
        path.setAttribute('class', `depth-${from.node.depth}${to.node.kind === 'item' ? ' to-item' : ''}`);
        path.style.setProperty('--gx-hue', this.hueOf(to.node));
        return path;
      }));

      this.nodesLayer.replaceChildren(...entries.map(entry => {
        const { node } = entry;
        const branch = this.kidsOf(node).length > 0;
        const open = branch && state.expanded.has(node.id);
        const selected = state.selectedId === node.id;
        const classes = ['gx-node', node.kind === 'item' ? 'gx-item' : 'gx-group'];
        if (node.depth === 0) classes.push('gx-root');
        if (state.matches.has(node.id)) classes.push('is-match');
        if (selected) classes.push('is-selected');
        if (open) classes.push('is-open');
        return h('div', {
          class: classes.join(' '), 'data-id': node.id,
          style: `left:${entry.x}px;top:${entry.y}px;width:${entry.width}px;--gx-hue:${this.hueOf(node)}`,
        },
        h('button', {
          type: 'button', class: 'gx-node-main', role: 'treeitem', 'aria-level': String(node.depth + 1),
          'aria-expanded': branch ? String(open) : null, 'aria-selected': selected ? 'true' : null,
          title: node.kind === 'item' ? node.name : (node.description || null),
          onclick: () => this.select(node),
        },
        h('span', { class: 'gx-label' }, node.name),
        h('span', { class: 'gx-count' }, this.countLabel(node))),
        branch
          ? h('button', {
            type: 'button', class: 'gx-toggle', tabindex: '-1',
            'aria-label': `${open ? 'Collapse' : 'Expand'} ${node.name}`, title: open ? 'Collapse' : 'Expand',
            onclick: () => this.toggle(node),
          }, h('span', { 'aria-hidden': 'true' }, '+'))
          : h('span', { class: 'gx-leaf', 'aria-hidden': 'true' }, '→'));
      }));

      this.visibleCount.textContent = entries.length;
      const all = this.branchIds();
      this.toggleAll.textContent = all.length && all.every(id => state.expanded.has(id)) ? 'Collapse all' : 'Expand all';
      this.applyZoom();
      if (refocus) {
        const el = this.nodeEl(refocus.id);
        (refocus.toggle ? el?.querySelector('.gx-toggle') : el?.querySelector('.gx-node-main'))?.focus({ preventScroll: true });
      }
    }

    // ---------- zoom / pan ----------
    // On wide screens the open drawer covers the right of the map; keep content clear of it.
    drawerCover() { return !this.drawer.hidden && this.viewport.clientWidth >= 700 ? this.drawer.offsetWidth : 0; }

    applyZoom() {
      const { state, viewport } = this;
      this.canvas.style.transform = `scale(${state.zoom})`;
      this.sizer.style.width = `${Math.max(viewport.clientWidth, state.width * state.zoom + this.drawerCover())}px`;
      this.sizer.style.height = `${Math.max(viewport.clientHeight, state.height * state.zoom)}px`;
    }

    // Zooms keeping one point still: the screen point `at` ({x, y} client coordinates), or the
    // middle of the map when it is left out.
    setZoom(value, at) {
      const { state, viewport } = this;
      const previous = state.zoom;
      const zoom = Math.max(0.18, Math.min(1.4, value));
      if (zoom === previous) return;
      const box = viewport.getBoundingClientRect();
      const ox = at ? at.x - box.left : viewport.clientWidth / 2;
      const oy = at ? at.y - box.top : viewport.clientHeight / 2;
      const cx = viewport.scrollLeft + ox;
      const cy = viewport.scrollTop + oy;
      state.zoom = zoom;
      this.applyZoom();
      viewport.scrollLeft = cx * (zoom / previous) - ox;
      viewport.scrollTop = cy * (zoom / previous) - oy;
    }

    fitMap() {
      const { state, viewport } = this;
      const scale = Math.min((viewport.clientWidth - this.drawerCover() - 36) / state.width, (viewport.clientHeight - 36) / state.height, 1.08);
      state.zoom = Math.max(0.18, scale);
      this.applyZoom();
      viewport.scrollTo({ left: 0, top: Math.max(0, (state.height * state.zoom - viewport.clientHeight) / 2), behavior: this.smooth() });
    }

    // Scrolls so a node (and its open children) sit in view, left of the drawer on wide screens.
    reveal(node, { force = true } = {}) {
      const { state, viewport } = this;
      const entry = state.entries.find(e => e.node === node);
      if (!entry) return;
      const z = state.zoom;
      const top = Math.max(0, entry.y * z - viewport.clientHeight / 2);
      if (viewport.clientWidth < 700) {
        viewport.scrollTo({ left: Math.max(0, (entry.x + entry.width / 2) * z - viewport.clientWidth / 2), top, behavior: this.smooth() });
        return;
      }
      const kids = state.expanded.has(node.id) ? this.kidsOf(node) : [];
      const lo = (entry.x - 24) * z;
      const hi = (kids.length ? entry.x + COLUMN_GAP + Math.max(...kids.map(k => this.widthOf(k))) : entry.x + entry.width) * z + 24 * z;
      const room = viewport.clientWidth - this.drawerCover();
      const inView = lo >= viewport.scrollLeft && hi <= viewport.scrollLeft + room
        && entry.y * z >= viewport.scrollTop + 30 && entry.y * z <= viewport.scrollTop + viewport.clientHeight - 30;
      if (!force && inView) return;
      const withParent = (entry.x - COLUMN_GAP * 0.6) * z;
      const left = hi - lo <= room ? Math.min(lo, Math.max(hi - room, withParent)) : lo;
      viewport.scrollTo({ left: Math.max(0, left), top, behavior: this.smooth() });
    }

    // ---------- expand / collapse / search ----------
    toggle(node) {
      const { expanded } = this.state;
      if (expanded.has(node.id)) {
        [...expanded].forEach(id => { if (node.depth === 0 || id === node.id || id.startsWith(`${node.id}/`)) expanded.delete(id); });
      } else expanded.add(node.id);
      this.render();
    }

    setAll(open) {
      this.state.expanded = open ? new Set(this.branchIds()) : new Set(['']);
      if (this.beforeSearch) this.beforeSearch = new Set(this.state.expanded);
      if (!open) this.state.zoom = 1;
      this.render();
      if (open) setTimeout(() => this.fitMap(), 0);
      else this.viewport.scrollTo({ left: 0, top: 0 });
    }

    searchText(node) {
      const s = node.source;
      return (s ? [s.label, s.description, ...s.tags, ...s.notes, ...s.fields.map(([, v]) => v)] : [node.name, node.description])
        .filter(Boolean).join(' ').toLowerCase();
    }

    runSearch(value) {
      const { state } = this;
      const term = value.trim().toLowerCase();
      state.matches.clear();
      if (term && !this.beforeSearch) this.beforeSearch = new Set(state.expanded);
      if (this.beforeSearch) state.expanded = new Set(this.beforeSearch);
      if (!term) this.beforeSearch = null;
      if (term) {
        this.byId.forEach(node => {
          if (node.depth > 0 && this.isShown(node) && this.searchText(node).includes(term)) {
            state.matches.add(node.id);
            this.ancestors(node).forEach(a => state.expanded.add(a.id));
          }
        });
      }
      this.updateEmpty(term);
      this.render();
      const first = [...state.matches][0];
      if (first != null) this.reveal(this.byId.get(first));
    }

    updateEmpty(term = this.search.value.trim()) {
      const L = this.labels;
      if (this.filterOn() && !this.shownKeys(this.root).length) {
        this.empty.textContent = this.state.tagMode === 'all' ? `No ${L.item} has all of the selected tags.` : `No ${L.item} has these tags.`;
        this.empty.hidden = false;
      } else if (term && !this.state.matches.size) {
        this.empty.textContent = 'No matches.';
        this.empty.hidden = false;
      } else this.empty.hidden = true;
    }

    // ---------- tag filter ----------
    applyTagFilter() {
      const { state } = this;
      if (!this.filterOn()) {
        this.visibleIds = null;
        if (this.beforeFilter) { state.expanded = this.beforeFilter; this.beforeFilter = null; }
      } else {
        if (!this.beforeFilter) this.beforeFilter = new Set(state.expanded);
        this.visibleIds = new Set(['']);
        this.byId.forEach(node => {
          if (node.kind === 'item' && this.itemMatches(node.source)) {
            this.visibleIds.add(node.id);
            this.ancestors(node).forEach(a => this.visibleIds.add(a.id));
          }
        });
        state.expanded = new Set([...this.visibleIds].filter(id => this.byId.get(id).kind !== 'item'));
      }
      if (this.search.value.trim()) this.beforeSearch = new Set(state.expanded);
      this.renderTagBar();
      if (this.search.value.trim()) this.runSearch(this.search.value); else { this.updateEmpty(); this.render(); }
      this.refreshDrawer();
      if (this.filterOn()) setTimeout(() => this.fitMap(), 0);
    }

    toggleTag(key) {
      if (this.state.tags.has(key)) this.state.tags.delete(key); else this.state.tags.add(key);
      this.applyTagFilter();
    }

    // Public: filter to these tags (case-insensitive); [] clears the filter.
    setTags(tags, mode) {
      this.state.tags = new Set(tags.map(lower));
      if (mode) this.state.tagMode = mode;
      this.applyTagFilter();
    }

    renderTagBar() {
      const L = this.labels;
      this.tagBar.hidden = this.tagNames.size === 0;
      if (this.tagBar.hidden) return;
      this.tagList.replaceChildren(...[...this.tagNames.entries()]
        .sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name))
        .map(([key, { name, count }]) => h('button', {
          type: 'button', class: 'gx-tag', 'aria-pressed': String(this.state.tags.has(key)), onclick: () => this.toggleTag(key),
        }, h('span', {}, name), h('span', { class: 'gx-tag-count' }, String(count)))));
      this.tagMode.textContent = this.state.tagMode === 'all' ? 'Match all' : 'Match any';
      this.tagMode.setAttribute('aria-pressed', String(this.state.tagMode === 'all'));
      this.tagMode.hidden = this.state.tags.size < 2;
      this.tagClear.hidden = !this.filterOn();
      this.tagStatus.textContent = this.filterOn() ? `${this.shownKeys(this.root).length} of ${plural(this.itemIndex.size, L.item, L.items)} shown` : '';
    }

    // ---------- drawer ----------
    tagChips(tags) {
      const L = this.labels;
      return h('div', { class: 'gx-drawer-tags' }, tags.map(tag => {
        const key = lower(tag);
        const on = this.state.tags.has(key);
        return h('button', {
          type: 'button', class: 'gx-tag', 'aria-pressed': String(on),
          title: on ? `Stop filtering by “${tag}”` : `Show only ${L.items} tagged “${tag}”`,
          onclick: () => this.toggleTag(key),
        }, tag);
      }));
    }

    section(kicker, ...content) { return h('section', {}, h('p', { class: 'gx-kicker' }, kicker), content); }

    childList(kids) {
      return h('ul', { class: 'gx-list' }, kids.map(child => h('li', {},
        h('button', { type: 'button', onclick: () => this.select(child, { scroll: true }) },
          h('span', {}, child.name),
          h('span', { class: 'gx-list-meta' }, child.kind === 'item' ? (hostOf(child.source.url) || capitalize(this.labels.item)) : this.countLabel(child))))));
    }

    pathSection(node) {
      return this.section('Where it sits', h('ol', { class: 'gx-path' },
        [...this.ancestors(node), node].map((n, i, all) => {
          const here = i === all.length - 1;
          return h('li', { class: here ? 'here' : null },
            here ? h('span', {}, n.name) : h('button', { type: 'button', onclick: () => this.select(n, { scroll: true }) }, n.name),
            n.description && !here ? h('span', { class: 'gx-note' }, n.description) : null);
        })));
    }

    relatedSection(sourceNode) {
      const links = sourceNode ? this.related.get(sourceNode.id) ?? [] : [];
      const usable = links.map(l => ({ ...l, node: this.firstPlacement.get(l.id) })).filter(l => l.node && this.isShown(l.node));
      if (!usable.length) return null;
      return this.section('Related', h('ul', { class: 'gx-list' }, usable.map(l => h('li', {},
        h('button', { type: 'button', onclick: () => this.select(l.node, { scroll: true }) },
          h('span', {}, l.node.name),
          h('span', { class: 'gx-list-meta' }, l.label ? (l.dir === 'out' ? l.label : `← ${l.label}`) : 'Linked'))))));
    }

    // An item in a list: number, title (linked), fields, tags, site and every place it is filed.
    card(entry, i, list) {
      const item = entry.node;
      return h('article', { class: 'gx-card' },
        list.length > 1 ? h('span', { class: 'gx-card-num' }, String(i + 1).padStart(2, '0')) : null,
        h('div', {},
          h('h3', { class: 'gx-card-title' }, item.url
            ? h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, item.label)
            : item.label),
          item.fields.map(([, v]) => h('p', { class: 'gx-card-text' }, v)),
          item.tags.length ? this.tagChips(item.tags) : null,
          h('p', { class: 'gx-card-meta' },
            item.url ? h('span', {}, hostOf(item.url)) : null,
            h('span', { class: 'gx-card-places' }, 'In ',
              entry.instances.map((n, k) => [k ? ' · ' : null,
                h('button', { type: 'button', class: 'gx-link-btn', title: 'Show on the map', onclick: () => this.select(n, { scroll: true }) },
                  this.pathName(n.parent))])))));
    }

    itemView(node) {
      const L = this.labels;
      const entry = this.itemIndex.get(node.source.id);
      const item = entry.node;
      const others = entry.instances.filter(n => n !== node);
      return {
        title: item.label,
        crumbs: this.ancestors(node).slice(1).map(n => n.name),
        meta: [capitalize(L.item), hostOf(item.url)].filter(Boolean).join(' · '),
        body: [
          item.url ? h('section', {}, h('a', { class: 'gx-open', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, `Open ${L.item} ↗`)) : null,
          item.description ? this.section('About', h('p', { class: 'gx-text' }, item.description)) : null,
          item.fields.map(([name, value]) => this.section(name, h('p', { class: 'gx-text' }, value))),
          item.tags.length ? this.section('Tags', this.tagChips(item.tags)) : null,
          item.notes.length ? this.section('Notes', h('ul', { class: 'gx-notes' }, item.notes.map(n => h('li', {}, n)))) : null,
          this.relatedSection(item),
          this.pathSection(node),
          others.length ? this.section('Also filed under', h('ul', { class: 'gx-list' }, others.map(n => h('li', {},
            h('button', { type: 'button', onclick: () => this.select(n, { scroll: true }) }, h('span', {}, this.pathName(n.parent))))))) : null,
        ],
      };
    }

    groupView(node) {
      const L = this.labels;
      const kids = this.kidsOf(node);
      const groups = kids.filter(c => c.kind !== 'item');
      const items = kids.filter(c => c.kind === 'item');
      const siblings = node.parent ? this.kidsOf(node.parent).filter(c => c !== node && c.kind !== 'item') : [];
      const kind = node.depth === 0 ? L.overview : node.depth === 1 ? L.area : L.topic;
      const tagsHere = [...new Set([...node.itemKeys].flatMap(k => this.itemIndex.get(k).node.tags.map(lower)))]
        .map(k => this.tagNames.get(k)?.name ?? k).sort((a, b) => a.localeCompare(b));
      const s = node.source;
      return {
        title: node.name,
        crumbs: this.ancestors(node).slice(1).map(n => n.name),
        meta: [capitalize(kind), this.countLabel(node)].join(' · '),
        body: [
          node.description ? this.section('About', h('p', { class: 'gx-text' }, node.description)) : null,
          s?.url ? h('section', {}, h('a', { class: 'gx-open', href: s.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open link ↗')) : null,
          s ? s.fields.map(([name, value]) => this.section(name, h('p', { class: 'gx-text' }, value))) : null,
          groups.length ? this.section(capitalize(node.depth === 0 ? plural(groups.length, L.area, L.areas) : plural(groups.length, L.subtopic, L.subtopics)), this.childList(groups)) : null,
          items.length ? this.section(capitalize(plural(items.length, L.item, L.items)),
            h('div', { class: 'gx-cards' }, items.map((c, i, list) => this.card(this.itemIndex.get(c.source.id), i, list)))) : null,
          !kids.length ? h('p', { class: 'gx-note' }, 'Nothing filed here yet.') : null,
          tagsHere.length ? this.section(node.depth === 0 ? 'All tags' : 'Tags in this branch', this.tagChips(tagsHere)) : null,
          this.relatedSection(s),
          node.depth > 0 ? this.pathSection(node) : null,
          siblings.length ? this.section(`Also under ${node.parent.name}`, this.childList(siblings)) : null,
        ],
      };
    }

    // '#/area/topic' and '#all-items'; with a prefix: '#web/area/topic' and '#web-all-items'
    hashFor(view) {
      return view === 'all' ? `#${this.hashPrefix ? `${this.hashPrefix}-` : ''}all-${slugify(this.labels.items)}` : `#${this.hashPrefix}/${view}`;
    }
    ownsHash() { return location.hash === this.hashFor('all') || location.hash.startsWith(`#${this.hashPrefix}/`); }

    openDrawer({ title, crumbs, meta, hue, body }, view, { keepScroll = false, updateHash = true } = {}) {
      const scrollTop = this.drawer.scrollTop;
      this.drawer.hidden = false;
      this.drawer.style.setProperty('--gx-hue', hue);
      this.crumbs.replaceChildren(...crumbs.map(c => h('span', {}, c)));
      this.title.textContent = title;
      this.meta.textContent = meta;
      this.drawerBody.replaceChildren(...body.flat(Infinity).filter(Boolean));
      if (this.hash && updateHash && view != null) history.replaceState(null, '', this.hashFor(view));
      if (keepScroll) { this.drawer.scrollTop = scrollTop; return; }
      this.drawer.scrollTop = 0;
      this.title.focus({ preventScroll: true });
    }

    viewFor(node) { return { ...(node.kind === 'item' ? this.itemView(node) : this.groupView(node)), hue: node.depth ? this.hueOf(node) : 195 }; }

    // Public: open a node's details. Accepts a tree node or its id (the path in the URL hash).
    select(nodeOrId, { scroll = false, updateHash = true } = {}) {
      const node = typeof nodeOrId === 'string' ? this.byId.get(nodeOrId) : nodeOrId;
      if (!node) return;
      const { state } = this;
      state.selectedId = node.id;
      this.drawerView = node.id;
      this.ancestors(node).forEach(a => state.expanded.add(a.id));
      if (this.kidsOf(node).length) state.expanded.add(node.id);
      if (this.beforeSearch) this.ancestors(node).concat(node).forEach(a => this.beforeSearch.add(a.id));
      this.openDrawer(this.viewFor(node), node.id, { updateHash });
      this.render();
      this.reveal(node, { force: scroll });
      this.options.onSelect?.(node, this);
      this.el.dispatchEvent(new CustomEvent('gx:select', { bubbles: true, detail: { explorer: this, id: node.id, node: node.source, label: node.name } }));
    }

    allView() {
      const L = this.labels;
      const entries = [...this.itemIndex.values()].filter(e => this.itemMatches(e.node));
      return {
        title: this.filterOn() ? `Matching ${L.items}` : `All ${L.items}`,
        crumbs: [this.root.name],
        meta: this.filterOn() ? `${entries.length} of ${plural(this.itemIndex.size, L.item, L.items)} · filtered by tag` : `${plural(entries.length, L.item, L.items)} indexed`,
        hue: 195,
        body: [entries.length
          ? h('section', {}, h('div', { class: 'gx-cards' }, entries.map((e, i, list) => this.card(e, i, list))))
          : h('p', { class: 'gx-note' }, `No ${L.item} matches the selected tags.`)],
      };
    }

    // Public: open the list of every item.
    showAll({ updateHash = true } = {}) {
      this.state.selectedId = null;
      this.drawerView = 'all';
      this.openDrawer(this.allView(), 'all', { updateHash });
      this.render();
    }

    refreshDrawer() {
      if (this.drawer.hidden || this.drawerView == null) return;
      if (this.drawerView === 'all') { this.openDrawer(this.allView(), null, { keepScroll: true }); return; }
      const node = this.byId.get(this.drawerView);
      if (!node || !this.isShown(node)) { this.closeDrawer({ refocus: false }); return; }
      this.openDrawer(this.viewFor(node), null, { keepScroll: true });
    }

    closeDrawer({ refocus = true } = {}) {
      if (this.drawer.hidden) return;
      const id = this.state.selectedId;
      this.drawer.hidden = true;
      this.drawerView = null;
      this.state.selectedId = null;
      if (this.hash && this.ownsHash()) history.replaceState(null, '', location.pathname + location.search);
      this.render();
      if (refocus && id != null) this.nodeEl(id)?.querySelector('.gx-node-main')?.focus({ preventScroll: true });
    }

    restoreFromHash() {
      if (!this.hash || !this.root) return;
      if (location.hash === this.hashFor('all')) { this.showAll({ updateHash: false }); return; }
      const prefix = `#${this.hashPrefix}/`;
      if (!location.hash.startsWith(prefix)) return;
      const node = this.byId.get(decodeURIComponent(location.hash.slice(prefix.length)));
      if (!node) return;
      this.select(node, { updateHash: false });
      requestAnimationFrame(() => this.reveal(node));
    }

    // ---------- fullscreen ----------
    // Uses the Fullscreen API when available; otherwise (e.g. iPhone Safari) the explorer is pinned
    // over the window with CSS and <html> gets "gx-fullscreen-lock" so the page can't scroll.
    isFullscreen() { return this.explorer.classList.contains('is-fullscreen'); }
    setFullscreenUI(on) {
      this.explorer.classList.toggle('is-fullscreen', on);
      document.documentElement.classList.toggle('gx-fullscreen-lock', on);
      this.fsButton.setAttribute('aria-pressed', String(on));
      this.fsLabel.textContent = on ? 'Exit' : 'Fullscreen';
      this.fsButton.title = on ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)';
      requestAnimationFrame(() => this.render());
    }
    async enterFullscreen() {
      this.setFullscreenUI(true);
      try { await this.explorer.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* CSS fallback stays on */ }
    }
    async exitFullscreen() {
      if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* ignore */ } }
      this.setFullscreenUI(false);
    }

    // Public: remove the explorer and its listeners.
    destroy() {
      this.resizeObserver?.disconnect();
      window.removeEventListener('hashchange', this.onHash);
      document.removeEventListener('fullscreenchange', this.onFsChange);
      if (this.isFullscreen()) this.setFullscreenUI(false);
      const i = instances.indexOf(this);
      if (i >= 0) instances.splice(i, 1);
      if (activeInstance === this) activeInstance = instances[0] ?? null;
      this.el.replaceChildren();
      this.el.classList.remove('gx');
      delete this.el.graphDataVisualizer;
    }
  }

  // Page-wide keys, sent to the explorer used last: "/" search, F fullscreen, Esc close/exit/clear.
  function bindKeys() {
    if (keysBound) return;
    keysBound = true;
    document.addEventListener('keydown', event => {
      const x = activeInstance;
      if (!x || x.options.shortcuts === false) return;
      const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if (event.key === '/' && !typing) { event.preventDefault(); x.search.focus(); return; }
      if ((event.key === 'f' || event.key === 'F') && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (x.isFullscreen()) x.exitFullscreen(); else x.enterFullscreen();
        return;
      }
      if (event.key !== 'Escape') return;
      if (!x.drawer.hidden) { x.closeDrawer(); return; }
      if (x.isFullscreen() && !document.fullscreenElement && document.activeElement !== x.search) { x.exitFullscreen(); return; }
      if (document.activeElement === x.search) { x.search.value = ''; x.runSearch(''); x.search.blur(); }
    });
  }

  // Reads options from data-* attributes.
  const optionsFromElement = el => {
    const d = el.dataset;
    const labels = {};
    if (d.itemLabel) { labels.item = d.itemLabel; labels.items = d.itemLabelPlural ?? `${d.itemLabel}s`; }
    if (d.areaLabel) { labels.area = d.areaLabel; labels.areas = d.areaLabelPlural ?? `${d.areaLabel}s`; }
    if (d.topicLabel) {
      labels.topic = d.topicLabel; labels.topics = d.topicLabelPlural ?? `${d.topicLabel}s`;
      labels.subtopic = `sub-${d.topicLabel}`; labels.subtopics = `sub-${labels.topics}`;
    }
    return {
      src: d.src, headings: d.headings, items: d.items, nodes: d.nodes, edges: d.edges,
      title: d.title, description: d.description,
      labels,
      stats: d.stats,
      height: d.height,
      ariaLabel: d.label,
      hash: d.hash == null ? undefined : d.hash !== 'false',
      hashPrefix: d.hashPrefix,
      shortcuts: d.shortcuts !== 'false',
      wheel: d.wheel,
    };
  };

  const mount = (el, options) => {
    const target = typeof el === 'string' ? document.querySelector(el) : el;
    if (!target) throw new Error(`graph-data-visualizer: no element ${el}`);
    if (target.graphDataVisualizer) return target.graphDataVisualizer;
    return new Explorer(target, { ...optionsFromElement(target), ...(options ?? {}) });
  };

  // Mounts every [data-graph-data-visualizer] element in scope that isn't mounted yet.
  const init = (scope = document) => [...scope.querySelectorAll('[data-graph-data-visualizer]')].map(el => mount(el));

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init());
    else init();
  }

  return {
    version: VERSION,
    mount,
    init,
    instances,
    buildGraph,
    buildTree,
    parse: { markdown: fromMarkdown, itemsCsv: fromItemsCsv, nodesEdgesCsv: fromNodesEdgesCsv, json: fromJson, csv: parseCsv },
    GraphBuilder,
  };
}));
