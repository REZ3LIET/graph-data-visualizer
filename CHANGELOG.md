# Changelog

## Unreleased

### Removed

- **Breaking:** URL-hash links. Opening a node no longer changes the URL, and a reload always starts from the initial map. The `hash` and `hashPrefix` options (`data-hash`, `data-hash-prefix`) and the "Copy section link" button are gone. Leftover attributes are ignored, and old `#/…` links open the page without opening the node.

### Added

- Mouse wheel zooms toward the pointer, and a trackpad pinch zooms too. Set `wheel: 'scroll'` (`data-wheel="scroll"`) to have the wheel scroll the map instead, with Ctrl + wheel to zoom.
- "Collapse all" button, always shown next to "Expand all", so you can collapse after opening a single branch. Before, one button switched between the two.

### Changed

- Fullscreen fills the browser window instead of using the browser's Fullscreen API, so it stays on when you switch tabs or windows.
- Drag to pan works from anywhere on the map, including on a box. A press that doesn't move is still a click.

### Fixed

- Markdown: headings deeper than `######` (`#######`, …) are read as deeper levels. Before, such a line became an item named "####### …" and its description went to the heading above.
- The toolbar buttons wrap onto a second line when space is tight, instead of running past the edge.

## 0.1.0 — 2026-12-06

First version, extracted from the metacognition taxonomy page on the author's portfolio site.

- Mind-map explorer: expand/collapse branches, zoom, pan, fit, fullscreen (with a CSS fallback where the Fullscreen API is missing), search, keyboard shortcuts.
- Side panel for every node: description, fields, tags, "Related" links, where it sits, other placements, contents of a branch.
- Tag filter with "match any / match all".
- Inputs: headings markdown + items CSV, single markdown, JSON (graph or nested tree), nodes + edges CSV.
- Several explorers per page; URL-hash links with per-explorer prefixes; `gx:load` / `gx:select` events.
- Theming through `--gx-*` CSS variables; light/dark defaults.
