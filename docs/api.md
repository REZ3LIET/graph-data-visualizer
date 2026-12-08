# API

## Mounting

When the script loads, it mounts every element with `data-graph-data-visualizer` automatically. To mount from your own code:

```js
const explorer = GraphDataVisualizer.mount('#map', { src: 'graph.json' }); // an element or a selector
await explorer.ready;                                                 // resolves once the data is drawn
GraphDataVisualizer.init(container);   // mounts [data-graph-data-visualizer] elements inside container, e.g. after adding them
```

Mounting the same element twice returns the existing explorer.

## Options

| Option | `data-*` attribute | Meaning |
|---|---|---|
| `src` | `data-src` | One file. The extension picks the parser: `.json`, `.csv` (items CSV), or anything else as markdown. |
| `headings`, `items` | `data-headings`, `data-items` | A headings markdown file plus an items CSV. |
| `nodes`, `edges` | `data-nodes`, `data-edges` | A nodes CSV, and optionally an edges CSV. |
| `data` | — | A graph object or nested tree (see data-formats.md) instead of a file. |
| `title`, `description` | `data-title`, `data-description` | The root's label and description. These override the data. |
| `labels` | `data-item-label` (+ `data-item-label-plural`), `data-area-label`, `data-topic-label` | The words used in the interface. Defaults: `{ item: 'item', items: 'items', area: 'area', areas: 'areas', topic: 'topic', topics: 'topics', subtopic: 'sub-topic', subtopics: 'sub-topics', overview: 'overview', tag: 'tag', tags: 'tags' }`. A JSON file can also set `labels`. |
| `stats` | `data-stats` | An element or selector that receives the summary text, e.g. "4 areas · 8 topics · 26 papers · 2 tags". |
| `height` | `data-height` | The map height, as a number in px or a CSS length. Default: `min(690px, 75vh)`. |
| `hash` | `data-hash` | Whether the open node is kept in the URL hash. Default: on for the first explorer on the page only. |
| `hashPrefix` | `data-hash-prefix` | Gives each explorer its own hash. With prefix `web` the links are `#web/area/topic` and `#web-all-items`; without one they are `#/area/topic` and `#all-items`. |
| `wheel` | `data-wheel="scroll"` | What the mouse wheel does over the map. Default `'zoom'`: it zooms toward the pointer. `'scroll'`: it scrolls the map, and Ctrl + wheel zooms. A trackpad pinch zooms in both. |
| `shortcuts` | `data-shortcuts="false"` | Turns off the page-wide `/`, `F` and `Esc` keys for this explorer. |
| `ariaLabel` | `data-label` | The accessible name of the map. Default: the title. |
| `onLoad(explorer, stats)` | — | Called once the data is drawn. |
| `onSelect(node, explorer)` | — | Called when a node's panel opens. |

## Explorer methods and properties

| Member | Description |
|---|---|
| `ready` | A promise that resolves to the explorer once the data is drawn, and rejects if loading fails. |
| `select(id)` | Opens a node's panel. The `id` is its path, as in the hash: `area/topic/item`. The root is `''`. |
| `showAll()` | Opens the "All items" list. |
| `setTags(['a', 'b'], 'any' or 'all')` | Sets the tag filter. `[]` clears it. |
| `closeDrawer()`, `fitMap()`, `setAll(true or false)`, `setZoom(n)` | Control the view. |
| `enterFullscreen()`, `exitFullscreen()` | Control fullscreen. |
| `graph` | The parsed graph model. |
| `stats` | `{ areas, topics, items, tags, links }`. |
| `destroy()` | Removes the explorer and its listeners. |

## Events

Events are dispatched on the explorer's element and bubble up.

| Event | `event.detail` |
|---|---|
| `gx:load` | `{ explorer, graph, stats, statsText }` |
| `gx:select` | `{ explorer, id, label, node }`. `node` is the graph node, or `null` for the root. |

## Parsing without the UI

The parsers are plain functions. They also work in Node:

```js
const GX = require('graph-data-visualizer');   // or window.GraphDataVisualizer in a browser
const graph = GX.buildGraph({ markdown, itemsCsv, nodesCsv, edgesCsv, json });
const { root, warnings } = GX.buildTree(graph);
GX.parse.csv(text);                      // CSV text to an array of rows
```

## Fullscreen

The explorer uses the browser's Fullscreen API. Where that is missing, as on iPhone Safari, it falls back to pinning itself over the window with CSS. In the fallback, `<html>` gets the class `gx-fullscreen-lock`.

The explorer's z-index (`--gx-z-fullscreen`, default 5000) only counts within its stacking context. If an ancestor creates one (for example `main { position: relative; z-index: 1 }`), raise that ancestor while the lock class is on:

```css
html.gx-fullscreen-lock main { z-index: 6000; }
html.gx-fullscreen-lock .site-header { visibility: hidden; }
```
