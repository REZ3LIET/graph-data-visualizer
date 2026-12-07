# Changelog

## Unreleased

- Markdown: headings deeper than `######` (`#######`, …) are read as deeper levels. Before, such a line became an item named "####### …" and its description went to the heading above.

## 0.1.0 — 2026-12-06

First version, extracted from the metacognition taxonomy page on the author's portfolio site.

- Mind-map explorer: expand/collapse branches, zoom, pan, fit, fullscreen (with a CSS fallback where the Fullscreen API is missing), search, keyboard shortcuts.
- Side panel for every node: description, fields, tags, "Related" links, where it sits, other placements, contents of a branch.
- Tag filter with "match any / match all".
- Inputs: headings markdown + items CSV, single markdown, JSON (graph or nested tree), nodes + edges CSV.
- Several explorers per page; URL-hash links with per-explorer prefixes; `gx:load` / `gx:select` events.
- Theming through `--gx-*` CSS variables; light/dark defaults.
