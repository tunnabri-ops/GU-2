---
name: gu-2
description: Generate user interfaces as compact GU-2 DSL and render them to safe standalone HTML. Use when an answer should be a dashboard, card layout, chart, table or form instead of prose, or when validating/rendering model-generated UI.
---

# GU-2 — generative UI DSL

Write the interface in GU-2, validate it, then render it. Never hand-write the
HTML yourself; the renderer escapes everything and enforces the safety rules.

## Workflow

1. Get the language reference: `node src/cli.js prompt` (or the MCP tool
   `gu2_prompt`). It lists all 21 components, their props and the rules.
2. Write the document: one component per line, children indented by 2 spaces,
   `key=value` props, quote values with spaces.
3. Validate: `node src/cli.js validate file.gu2` (or MCP `gu2_validate`).
   Fix every line-numbered error; do not render a document with errors.
4. Render: `node src/cli.js render file.gu2 -o page.html` (or MCP
   `gu2_render`). In code: `require('./src/gu2').render(source)`.

## Rules that matter

- Only the documented components and props exist; inventing either is an error.
- Links and images must be https; anything else is blocked in the output.
- Charts take `data="Label:value,Label:value"`; tables take
  `cols="A,B"` and `rows="x|1;y|2"`; lists take `items="a;b;c"`.
- Forms are static HTML: set `action="name"` and let the host app handle the
  submit via the rendered `data-action` attribute.
- Keep documents under 60 components; hard limits are 300 nodes, depth 8.
