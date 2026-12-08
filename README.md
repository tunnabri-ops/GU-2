# GU-2

**Generative UI in a compact DSL.** A language model answers with a few lines of
GU-2 instead of prose or a wall of JSON; GU-2 validates those lines and renders
them to a safe, standalone HTML page — cards, stats, charts, tables and forms
included. Zero dependencies, one core file, works in Node and the browser.

```text
page title="Weekly sales" subtitle="Updated just now"
  row
    stat label="Revenue" value="$12.4k" delta="+8%"
    stat label="Orders" value="342" delta="-2%"
  card title="Orders by day"
    chart type=bar data="Mon:42,Tue:55,Wed:48,Thu:71,Fri:66"
  card title="Top products"
    table cols="Product,Units" rows="Keyboard|120;Mouse|98"
```

That dashboard is 439 characters. The equivalent JSON tree is 691 — the DSL is
**36% smaller by characters** (`gu2 size` measures your own documents; token
figures use a chars/4 estimate, not a real tokenizer).

## Why a DSL instead of JSON?

- **Fewer tokens.** No braces, quotes around every key, or `"type":` repeated
  per node — indentation carries the tree structure.
- **Models get it right more often.** One component per line, and when they do
  slip, validation errors name the exact line and the fix
  (`line 4: "stat" requires prop "value"`), so a repair round-trip is cheap.
- **Safe by construction.** The renderer only ever emits its own markup. Every
  model-supplied string is escaped, links/images are https-only, input types
  and tones are allow-listed, and node/depth limits cap runaway output. A model
  cannot inject a script through GU-2.
- **Forgiving input.** Code fences and smart quotes — the two things models add
  most — are stripped automatically before parsing.

## Quick start

Requires Node.js 18+. No install step, no dependencies.

```bash
git clone https://github.com/tunnabri-ops/GU-2.git
cd GU-2

node src/cli.js serve            # playground at http://localhost:4173
node src/cli.js validate examples/dashboard.gu2
node src/cli.js render examples/dashboard.gu2 -o dashboard.html
node src/cli.js json examples/dashboard.gu2
node src/cli.js size examples/dashboard.gu2
node src/cli.js prompt           # the system prompt to give your model
node src/cli.js components       # every component and prop
node --test                      # 21 tests
```

## Use it with a model

1. Put `gu2 prompt` in your system prompt. It documents all 21 components with
   their props, the indentation rules and a worked example.
2. Take the model's reply and validate it:
   `const { tree, errors } = gu2.parse(reply)`. If there are errors, send them
   back to the model — they are written to be acted on.
3. Render: `const { html } = gu2.render(reply)` gives a complete HTML document
   with light/dark styling built in. Or render `tree` inside your own page with
   `gu2.renderNode(tree)` plus `gu2.CSS`.

In the browser, load `src/gu2.js` with a script tag and use `window.GU2` — the
playground in `public/index.html` is a working example with live preview,
examples, prompt copying and HTML download.

## The language

One component per line. Children are indented by 2 spaces. Props are
`key=value`; quote values that contain spaces. `text "hello"` and
`heading "Hi"` accept positional text. Lines starting with `#` are comments.

| Component | Props (`!` = required) | Notes |
|---|---|---|
| `page` | `title`, `subtitle` | Root container, holds children |
| `row` | `gap` | Children share the width |
| `card` | `title` | Panel, holds children |
| `heading` | `text!`, `level` (1–3) | |
| `text` | `text!` | Paragraph |
| `stat` | `label!`, `value!`, `delta` | Delta colours by sign |
| `badge` | `text!`, `tone` | `neutral good warn bad info` |
| `progress` | `label`, `value!`, `max` | Clamped to 0–100% |
| `chart` | `type` (`bar`/`line`), `title`, `data!` | `data="Mon:10,Tue:14"`, inline SVG |
| `table` | `cols!`, `rows!` | `cols="A,B"`, `rows="x\|1;y\|2"` |
| `list` | `items!`, `ordered` | Items separated by `;` |
| `alert` | `text!`, `tone` | Callout box |
| `divider` | — | |
| `link` | `text!`, `href!` | https/mailto only, others blocked |
| `image` | `src!`, `alt` | https only |
| `form` | `action`, `title` | Holds fields; `action` becomes `data-action` for your app |
| `input` | `name!`, `label`, `type`, `placeholder`, `required` | type allow-listed |
| `select` | `name!`, `label`, `options!` | Options separated by `,` |
| `textarea` | `name!`, `label`, `placeholder`, `rows` | |
| `checkbox` | `name!`, `label!`, `checked` | |
| `button` | `label!`, `tone` | `primary neutral danger` |

JSON trees (`{type, props, children}`) are accepted everywhere DSL text is, and
validated by the same rules — `gu2 json` converts DSL to that shape.

## MCP server

`node src/mcp.js` is a zero-dependency MCP stdio server exposing
`gu2_prompt`, `gu2_validate`, `gu2_render` and `gu2_components`, so a coding
agent can generate and check interfaces itself.

## Limits, honestly

- GU-2 renders **static** HTML. Forms render and submit natively, but wiring a
  submit to your backend (or re-rendering after an action) is your app's job —
  the form's `action` is exposed as `data-action` for that.
- There is no streaming parser yet: render when the model's reply is complete.
- Charts are bar and line only, with the values written in the document.
- Token figures are a chars/4 estimate for comparison, not a tokenizer count.
- Safety limits: 300 components, nesting depth 8, 2,000 characters per line.

## Layout

```text
src/gu2.js        parser, validator, renderer, prompt (Node + browser)
src/cli.js        validate / render / json / size / prompt / serve
src/mcp.js        MCP stdio server (4 tools)
public/index.html playground with live preview
examples/         dashboard, signup form, status report
test/             node:test suite (21 tests)
SKILL.md          instructions for AI agents using this repo
```

## License

MIT. Inspired by [thesysdev/openui](https://github.com/thesysdev/openui), the
generative-UI framework whose compact model-facing language showed how much
smaller than JSON an interface description can be. GU-2 is an original,
independent implementation with its own language and renderer.
