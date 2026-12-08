'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const gu2 = require('../src/gu2');

const DASH = fs.readFileSync(path.join(__dirname, '..', 'examples', 'dashboard.gu2'), 'utf8');

test('parses the dashboard example with no errors', () => {
  const { tree, errors } = gu2.parse(DASH);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(tree.type, 'page');
  assert.strictEqual(tree.props.title, 'Weekly sales');
  assert.strictEqual(tree.children[0].type, 'row');
  assert.strictEqual(tree.children[0].children.length, 3);
});

test('quoted values with spaces survive', () => {
  const { tree, errors } = gu2.parse('card title="Top products today"\n  text "Hello wide world"');
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(tree.props.title, 'Top products today');
  assert.strictEqual(tree.children[0].props.text, 'Hello wide world');
});

test('numbers and booleans are coerced, wrong types are errors', () => {
  const ok = gu2.parse('progress label="Done" value=82');
  assert.strictEqual(ok.tree.props.value, 82);
  const bad = gu2.parse('progress value=soon');
  assert.ok(bad.errors.some(e => /must be a number/.test(e.message)));
});

test('unknown component, unknown prop and missing required prop are line errors', () => {
  assert.ok(gu2.parse('widget x=1').errors[0].message.includes('unknown component'));
  assert.ok(gu2.parse('text text="hi" color=red').errors.some(e => e.message.includes('no prop "color"')));
  assert.ok(gu2.parse('stat label="Only"').errors.some(e => e.message.includes('requires prop "value"')));
  assert.strictEqual(gu2.parse('page\n  bogus').errors[0].line, 2);
});

test('children under a leaf component are rejected', () => {
  const { errors } = gu2.parse('text "hi"\n  text "nested"');
  assert.ok(errors.some(e => e.message.includes('cannot contain children')));
});

test('tabs and odd indentation are reported', () => {
  assert.ok(gu2.parse('page\n\ttext "x"').errors.some(e => /tabs/.test(e.message)));
  assert.ok(gu2.parse('page\n   text "x"').errors.some(e => /multiples of 2/.test(e.message)));
});

test('code fences and smart quotes from models are repaired', () => {
  const src = '```gu2\npage title=“Hi there”\n  text “Hello”\n```';
  const { tree, errors } = gu2.parse(src);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(tree.props.title, 'Hi there');
});

test('render escapes model-supplied markup', () => {
  const { html, errors } = gu2.render('page title="<script>alert(1)</script>"\n  text "<img src=x onerror=alert(1)>"');
  assert.deepStrictEqual(errors, []);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('onerror=alert(1)>'));
});

test('unsafe link and image URLs are blocked, https passes', () => {
  const bad = gu2.render('link text="x" href="javascript:alert(1)"').html;
  assert.ok(bad.includes('gu-link-blocked'));
  const good = gu2.render('link text="Docs" href="https://example.com/docs"').html;
  assert.ok(good.includes('href="https://example.com/docs"'));
  const img = gu2.render('image src="http://example.com/a.png" alt="a"').html;
  assert.ok(img.includes('image blocked'));
});

test('bar and line charts render SVG with labels and values', () => {
  const bar = gu2.render('chart type=bar data="Mon:10,Tue:20"').html;
  assert.ok(bar.includes('<svg') && bar.includes('Mon') && bar.includes('>20</text>'));
  const line = gu2.render('chart type=line title="Trend" data="A:1,B:3,C:2"').html;
  assert.ok(line.includes('gu-line') && line.includes('Trend'));
});

test('table, list, progress and form controls render', () => {
  const { html } = gu2.render([
    'table cols="Name,Score" rows="Ana|9;Ben|7"',
    'list ordered=true items="One;Two"',
    'progress label="Done" value=150',
    'form action="signup"',
    '  input name="email" label="Email" type=email required=true',
    '  select name="plan" options="Free,Pro"',
    '  button label="Join"',
  ].join('\n'));
  assert.ok(html.includes('<td>Ana</td>') && html.includes('<ol'));
  assert.ok(html.includes('width:100.0%')); // clamped
  assert.ok(html.includes('type="email"') && html.includes('required'));
  assert.ok(html.includes('<option>Pro</option>') && html.includes('data-action="signup"'));
});

test('invalid input types and tones fall back safely', () => {
  const { html } = gu2.render('input name="x" type=file\nbadge text="Hi" tone=evil');
  assert.ok(html.includes('type="text"'));
  assert.ok(html.includes('tone-neutral'));
});

test('multiple roots are wrapped in a page', () => {
  const { tree } = gu2.parse('heading "A"\ntext "B"');
  assert.strictEqual(tree.type, 'page');
  assert.strictEqual(tree.children.length, 2);
});

test('JSON trees validate and render through the same rules', () => {
  const good = { type: 'card', props: { title: 'Hi' }, children: [{ type: 'text', props: { text: 'yo' } }] };
  assert.deepStrictEqual(gu2.validateTree(JSON.parse(JSON.stringify(good))), []);
  assert.ok(gu2.render(good).html.includes('yo'));
  const bad = { type: 'stat', props: { label: 'x' } };
  assert.ok(gu2.validateTree(bad).some(e => e.message.includes('requires prop "value"')));
});

test('toJson drops line numbers and empty children', () => {
  const { tree } = gu2.parse('card title="T"\n  text "x"');
  assert.deepStrictEqual(gu2.toJson(tree), {
    type: 'card', props: { title: 'T' },
    children: [{ type: 'text', props: { text: 'x' } }],
  });
});

test('size report shows the DSL smaller than its JSON', () => {
  const r = gu2.sizeReport(DASH);
  assert.deepStrictEqual(r.errors, []);
  assert.ok(r.dslChars < r.jsonChars, `${r.dslChars} !< ${r.jsonChars}`);
  assert.ok(r.savingPct > 0);
});

test('prompt documents every component', () => {
  const p = gu2.prompt();
  for (const name of Object.keys(gu2.COMPONENTS)) assert.ok(p.includes(`- ${name}`), name);
});

test('node and depth limits are enforced', () => {
  const many = Array.from({ length: gu2.MAX_NODES + 5 }, () => 'divider').join('\n');
  assert.ok(gu2.parse(many).errors.some(e => /too many/.test(e.message)));
  let deep = '';
  for (let i = 0; i < gu2.MAX_DEPTH + 2; i++) deep += '  '.repeat(i) + 'card\n';
  assert.ok(gu2.parse(deep).errors.some(e => /deeper/.test(e.message)));
});

test('all shipped examples validate and render', () => {
  const dir = path.join(__dirname, '..', 'examples');
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const { html, errors } = gu2.render(src);
    assert.deepStrictEqual(errors, [], f);
    assert.ok(html.startsWith('<!doctype html>'), f);
  }
});

test('CLI validate, render, json and prompt work', () => {
  const cli = path.join(__dirname, '..', 'src', 'cli.js');
  const file = path.join(__dirname, '..', 'examples', 'dashboard.gu2');
  assert.ok(execFileSync('node', [cli, 'validate', file], { encoding: 'utf8' }).includes('valid'));
  assert.ok(execFileSync('node', [cli, 'render', file], { encoding: 'utf8' }).includes('Weekly sales'));
  const json = JSON.parse(execFileSync('node', [cli, 'json', file], { encoding: 'utf8' }));
  assert.strictEqual(json.type, 'page');
  assert.ok(execFileSync('node', [cli, 'prompt'], { encoding: 'utf8' }).includes('GU-2 DSL'));
});

test('MCP server answers initialize, tools/list and tools/call', async () => {
  const proc = spawn('node', [path.join(__dirname, '..', 'src', 'mcp.js')]);
  const lines = [];
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', d => lines.push(...d.split('\n').filter(Boolean)));
  const send = obj => proc.stdin.write(JSON.stringify(obj) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gu2_validate', arguments: { source: 'text "hi"' } } });
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gu2_render', arguments: { source: 'bogus' } } });
  await new Promise(r => setTimeout(r, 600));
  proc.kill();
  const replies = lines.map(l => JSON.parse(l));
  assert.strictEqual(replies.find(r => r.id === 1).result.serverInfo.name, 'gu2');
  assert.strictEqual(replies.find(r => r.id === 2).result.tools.length, 4);
  assert.strictEqual(replies.find(r => r.id === 3).result.content[0].text, 'valid');
  assert.strictEqual(replies.find(r => r.id === 4).result.isError, true);
});
