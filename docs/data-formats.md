# Data formats

Every format becomes the same graph:

- **Groups** are branches of the map, such as headings, areas or categories. They can have a description.
- **Items** are the leaves, such as papers, tools or books. They can have a link, tags, fields and notes.
- **Parents** place nodes in the map. A node with several parents appears under each of them. A node without a parent sits under the root.
- **Links** are any other relationships. They are listed under "Related" in the side panel.

If a node has no type, it is a group when something lists it as a parent, and an item otherwise.

Names are matched without regard to case. Text such as `$\pi$` is shown as π. Lists such as tags are separated with `;`. The single-markdown `Tags:` line also accepts `,`.

---

## 1. Headings markdown + items CSV

This format suits a taxonomy you edit in a spreadsheet. It uses two files: `data-headings="headings.md" data-items="items.csv"`.

**headings.md** holds the tree of headings, their descriptions, and the order of the map:

```markdown
<!-- comments are ignored -->
# The Web Platform
> Shown when the root is opened.

## Structure
> Description of this area.
### Markup
### Accessibility
> Description of this topic.
```

**items.csv** has one row per item and a header row. Columns are found by name, so their order doesn't matter.

| Column | Meaning |
|---|---|
| `name` (or `title`, `paper name`, `item`) | Required. The item's label. |
| `url` (or `source`, `link`) | The link opened by "Open … ↗". |
| `heading 1`, `heading 2`, … | Where the item sits. `heading 1` is an area (`##`), `heading 2` a topic (`###`), and so on. |
| `heading 3+` | Deeper levels, separated with `;`. `Self-Awareness;Calibration` means levels 3 and 4. |
| `path` | Instead of heading columns: `Area > Topic > Subtopic`. |
| `tags` | Separated with `;`. They feed the tag filter. |
| `notes` | Separated with `;`. |
| `description` | Shown as "About". |
| `id` | Optional stable id. The default comes from the url, or from the name. |
| *any other column* | Shown as a field, with the column header as its heading (for example `task` or `year`). |

- **An item in two places:** add a second row with the same name and url, and different headings. The two rows merge into one item, and the tags and fields of both rows are combined.
- **Depth:** headings can go past `######`; each extra `#` is one level deeper.
- **Unknown headings:** when a headings file is given, a heading in the CSV that the markdown doesn't have (usually a typo) is still shown. The browser console logs a warning naming the CSV row.
- **Editing in Excel:** save as **CSV UTF-8**. Commas and quotes inside cells are fine, because Excel adds the quoting.

You can also use the CSV without a headings file: `data-src="items.csv"`. The headings are then created from the columns, without descriptions.

## 2. Single markdown

Use it with `data-src="taxonomy.md"`:

```markdown
# Reading list
> Description of the whole map.

## Software design
> Description of this area.
### Classics
* Structure and Interpretation of Computer Programs
    - Source: https://example.org/sicp
    - Authors: Abelson, Sussman
    - Tags: programming, free online
    - Any other indented line is a note.
```

- `#` is the title. `##`, `###` and deeper levels are groups. There is no depth limit: `#######` and beyond are headings too, though a standard markdown preview shows them as plain text.
- A `> ` line describes the heading above it.
- A bullet (`*`, `-` or `+`) is an item under the current heading.
- Indented `Label: value` lines under an item are details:

| Label | Meaning |
|---|---|
| `Source:` (or `URL:`, `Link:`) | The item's link. |
| `Tags:` | The item's tags, separated with `,` or `;`. |
| `Notes:` | A note. |
| `Description:` | Shown as "About". |
| any other label | A field, such as `Task:` or `Authors:`. |

- An indented bare URL is the link.
- Any other indented line is a note.
- An item listed under two headings, with the same title or url, appears in both places.

## 3. JSON

Use it with `data-src="graph.json"`, or pass the object directly with `GraphDataVisualizer.mount(el, { data })`.

### Graph form

This form suits knowledge graphs:

```json
{
  "title": "Machine learning methods",
  "description": "Shown when the root is opened.",
  "labels": { "item": "method", "items": "methods", "area": "paradigm", "areas": "paradigms" },
  "nodes": [
    { "id": "supervised", "label": "Supervised learning", "type": "group", "description": "…" },
    { "id": "classification", "label": "Classification", "parent": "supervised" },
    { "id": "decision-tree", "label": "Decision tree", "parent": ["classification", "regression"],
      "url": "https://…", "tags": ["trees"], "fields": { "Output": "A class or a value" }, "notes": ["…"] }
  ],
  "links": [
    { "source": "random-forest", "target": "decision-tree", "label": "ensemble of" }
  ]
}
```

- `parent` may be a string or an array.
- `fields` may be an object or a list of `[name, value]` pairs.
- `edges` is accepted in place of `links`.
- A link whose label is a tree relation (see below) places the node in the map instead of listing it under Related.

### Nested-tree form

```json
{ "label": "Root", "children": [ { "label": "A", "children": [ { "label": "a1", "tags": ["x"] } ] } ] }
```

## 4. Nodes + edges CSV

Use it with `data-nodes="nodes.csv" data-edges="edges.csv"`. The edges file is optional.

**nodes.csv**

| Column | Meaning |
|---|---|
| `id` | Required unless `label` is unique. |
| `label` (or `name`, `title`) | The node's label. |
| `parent` | Parent ids, separated with `;`. This is optional; edges can place nodes too. |
| `type` | `group` or `item`. Any other value, such as `concept`, is shown as a "Type" field. |
| `description`, `url`, `tags`, `notes` | As in the items CSV. |
| *any other column* | A field. |

**edges.csv**: `source`, `target`, `relation` (also `from`/`to` and `label`/`type`).

The relation decides whether an edge builds the tree:

| Relation | Effect |
|---|---|
| `contains`, `has part`, `parent of`, `has child`, `includes` | The source is the parent of the target. |
| `part of`, `child of`, `belongs to`, `subclass of`, `is a` | The target is the parent of the source. |
| anything else | Listed under "Related" on both nodes. |

## Problems the explorer reports

These are logged to the browser console with a `[graph-data-visualizer]` prefix. They never stop the map from loading.

- A CSV heading that the headings markdown lacks, giving the row number.
- A row with no heading. The item is placed under the root.
- A parent id that doesn't exist. The node is shown at the top level.
- A cycle, such as A inside B inside A. That placement is skipped.
- A missing required column.
