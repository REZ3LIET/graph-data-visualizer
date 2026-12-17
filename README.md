# graph-data-visualizer

An interactive mind-map explorer for taxonomies and knowledge graphs. Add one JavaScript file and one CSS file to any page, point it at a markdown, CSV or JSON file, and get:

- a mind map you can expand, collapse, zoom, pan and open over the whole browser window
- a side panel for every node, showing its description, fields, tags, related nodes and where it sits
- search and a tag filter ("match any" or "match all")

It has no dependencies and no build step. It works on GitHub Pages or any static host.

## Quick start

```html
<link rel="stylesheet" href="graph-data-visualizer.css">
<script src="graph-data-visualizer.js" defer></script>

<div data-graph-data-visualizer data-src="my-taxonomy.json"></div>
```

Copy `src/graph-data-visualizer.js` and `src/graph-data-visualizer.css` into your site. Data files are fetched, so serve the site over HTTP. Opening it as `file://` won't work.

To try the examples:

```sh
npm run serve          # python3 -m http.server 8080
# open http://127.0.0.1:8080/examples/
```

## Data formats

Every format is converted into the same model: **nodes** (groups and items) with optional **parents**, plus **links**. The parents form the map. A node with two parents appears in both places. Links outside the tree appear under "Related" in the side panel.

| Format | Attributes | Good for |
|---|---|---|
| Headings markdown + items CSV | `data-headings="h.md" data-items="items.csv"` | Taxonomies kept in a spreadsheet: one row per item, with `heading 1`, `heading 2`, `heading 3+` columns |
| Single markdown | `data-src="taxonomy.md"` | Small lists: headings with bulleted items under them |
| JSON | `data-src="graph.json"` | Generated data, knowledge graphs, several parents, links |
| Nodes + edges CSV | `data-nodes="nodes.csv" data-edges="edges.csv"` | Knowledge graphs kept in a spreadsheet |

See [docs/data-formats.md](docs/data-formats.md) for the columns and syntax of each format. The files in [examples/data/](examples/data/) are working samples.

## Options

Set options as `data-*` attributes, or pass them to `GraphDataVisualizer.mount(element, options)`:

```html
<div data-graph-data-visualizer
     data-headings="headings.md" data-items="papers.csv"
     data-item-label="paper"
     data-title="My taxonomy"
     data-stats="#stats"
     data-height="600px"></div>
```

- `data-item-label` names the items, giving text such as "26 papers", "All papers" and "Open paper ↗".
- `data-title` labels the root when the data has no title.
- `data-stats` names an element that receives a summary such as "4 areas · 8 topics · 26 papers".

- `data-wheel="scroll"` makes the mouse wheel scroll the map instead of zooming it. Use it when the map sits in a long page.

The full list of options, methods and events is in [docs/api.md](docs/api.md).

## Theming

The colours come from CSS variables. Set them on `.gx` to match your site:

```css
.gx {
  --gx-bg: var(--site-bg);
  --gx-surface: var(--site-card);
  --gx-text: var(--site-text);
  --gx-accent: var(--site-accent);
}
```

The defaults follow the visitor's light or dark preference. Add `data-theme="light"` or `data-theme="dark"` to the element to force one. All the variables are listed at the top of `src/graph-data-visualizer.css`.

## Controls

| Mouse or trackpad | Action |
|---|---|
| Wheel or pinch | Zoom toward the pointer |
| Drag, from the background or a box | Pan |
| Click a box | Open its details |
| Click `+` or `×` on a box | Open or close the branch |

The toolbar has **Expand all**, **Collapse all**, zoom, **Fit** and **Fullscreen**. Fullscreen fills the browser window and stays on when you switch tabs or windows. Reloading the page resets the map to its starting view.

| Keyboard | Action |
|---|---|
| `/` | Focus search |
| `F` | Toggle fullscreen (fills the browser window) |
| `Esc` | Close the panel, then exit fullscreen, then clear search |
| `→` or `+`, `←` or `−` | Open or close the focused branch |

With several explorers on a page, the `/`, `F` and `Esc` keys apply to the one used last.

## Development

```sh
npm test    # parser tests (Node 18+, no dependencies)
```

The library is a single file, `src/graph-data-visualizer.js`. The parsers at the top are plain functions and also run in Node. The `Explorer` class below them is the browser UI.

## License

Apache-2.0
