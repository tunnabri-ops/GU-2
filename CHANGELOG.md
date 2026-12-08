# Changelog

## 1.0.0 — 2026-12-09

- Compact generative-UI DSL: 21 components (page, row, card, heading, text,
  stat, badge, progress, chart, table, list, alert, divider, link, image,
  form, input, select, textarea, checkbox, button), indentation tree,
  positional text shorthand, comments.
- Validator with line-numbered, fix-it errors; unknown components/props,
  missing required props, wrong types, tabs, odd indentation, node/depth
  limits. Code fences and smart quotes from models are repaired automatically.
- Safe standalone HTML renderer: everything escaped, https-only links/images,
  allow-listed input types and tones, inline SVG bar/line charts, light/dark
  styling. JSON trees accepted and validated by the same rules.
- CLI: validate, render, json, size (DSL vs JSON), prompt, components, serve.
- Browser playground with live preview, examples, prompt copy, HTML download.
- MCP stdio server with 4 tools. Zero dependencies; 21 tests.
