'use strict';
/* GU-2 core: compact generative-UI DSL -> validated tree -> safe HTML.
   Zero dependencies. Works in Node (module.exports) and the browser (window.GU2). */

const COMPONENTS = {
  page:     { props: { title: 'string', subtitle: 'string' }, children: true,  help: 'Root container with an optional title.' },
  row:      { props: { gap: 'number' }, children: true,  help: 'Horizontal layout; children share the width.' },
  card:     { props: { title: 'string' }, children: true,  help: 'Bordered panel with an optional title.' },
  heading:  { props: { text: 'string!', level: 'number' }, children: false, help: 'Section heading, level 1-3.' },
  text:     { props: { text: 'string!' }, children: false, help: 'A paragraph of plain text.' },
  stat:     { props: { label: 'string!', value: 'string!', delta: 'string' }, children: false, help: 'Big number with a label and optional delta.' },
  badge:    { props: { text: 'string!', tone: 'string' }, children: false, help: 'Small pill. tone: neutral|good|warn|bad|info.' },
  progress: { props: { label: 'string', value: 'number!', max: 'number' }, children: false, help: 'Progress bar, value out of max (default 100).' },
  chart:    { props: { type: 'string', title: 'string', data: 'string!' }, children: false, help: 'SVG chart. type: bar|line. data: "Jan:10,Feb:14".' },
  table:    { props: { cols: 'string!', rows: 'string!' }, children: false, help: 'cols: "Name,Score". rows: "Ana|9;Ben|7".' },
  list:     { props: { items: 'string!', ordered: 'boolean' }, children: false, help: 'items separated by ";".' },
  alert:    { props: { text: 'string!', tone: 'string' }, children: false, help: 'Callout box. tone: info|good|warn|bad.' },
  divider:  { props: {}, children: false, help: 'Horizontal rule.' },
  link:     { props: { text: 'string!', href: 'string!' }, children: false, help: 'Link; https: and mailto: only.' },
  image:    { props: { src: 'string!', alt: 'string' }, children: false, help: 'Image; https: only.' },
  form:     { props: { action: 'string', title: 'string' }, children: true,  help: 'Form container; action is a label your app handles.' },
  input:    { props: { name: 'string!', label: 'string', type: 'string', placeholder: 'string', required: 'boolean' }, children: false, help: 'Text-like input. type: text|email|number|tel|date|password.' },
  select:   { props: { name: 'string!', label: 'string', options: 'string!' }, children: false, help: 'Dropdown; options separated by ",".' },
  textarea: { props: { name: 'string!', label: 'string', placeholder: 'string', rows: 'number' }, children: false, help: 'Multi-line input.' },
  checkbox: { props: { name: 'string!', label: 'string!', checked: 'boolean' }, children: false, help: 'Checkbox.' },
  button:   { props: { label: 'string!', tone: 'string' }, children: false, help: 'Submit/action button. tone: primary|neutral|danger.' },
};
const MAX_NODES = 300, MAX_DEPTH = 8, MAX_LINE = 2000;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Strip the wrappers models love to add: code fences and surrounding prose markers. */
function repair(source) {
  let s = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
  const fence = s.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
  if (fence) s = fence[1];
  s = s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return s.trim();
}

function tokenizeLine(line, lineNo, errors) {
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && line[i] === ' ') i++;
    if (i >= line.length) break;
    if (line[i] === '"') {
      let j = i + 1, out = '';
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\' && j + 1 < line.length) { out += line[j + 1]; j += 2; }
        else { out += line[j]; j++; }
      }
      if (j >= line.length) { errors.push({ line: lineNo, message: 'unterminated quoted string' }); return tokens; }
      tokens.push({ quoted: true, value: out });
      i = j + 1;
    } else {
      let j = i;
      while (j < line.length && line[j] !== ' ') {
        if (line[j] === '"') { // key="a b" — keep the quoted part in this token
          j++;
          while (j < line.length && line[j] !== '"') { if (line[j] === '\\') j++; j++; }
          if (j < line.length) j++;
        } else j++;
      }
      tokens.push({ quoted: false, value: line.slice(i, j) });
      i = j;
    }
  }
  return tokens;
}

function coerce(raw, type) {
  if (type === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : undefined; }
  if (type === 'boolean') { if (raw === 'true') return true; if (raw === 'false') return false; return undefined; }
  return raw;
}

/* Parse DSL text into a tree. Returns { tree, errors } — errors never throw. */
function parse(source) {
  const errors = [];
  const text = repair(source);
  const roots = [];
  const stack = []; // {node, indent}
  let nodeCount = 0;
  const lines = text.split('\n');
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) return;
    if (rawLine.length > MAX_LINE) { errors.push({ line: lineNo, message: `line longer than ${MAX_LINE} characters` }); return; }
    if (rawLine.includes('\t')) { errors.push({ line: lineNo, message: 'use spaces for indentation, not tabs' }); return; }
    const indent = rawLine.length - rawLine.trimStart().length;
    if (indent % 2 !== 0) errors.push({ line: lineNo, message: 'indent with multiples of 2 spaces' });
    const tokens = tokenizeLine(rawLine.trim(), lineNo, errors);
    if (!tokens.length || tokens[0].quoted) { errors.push({ line: lineNo, message: 'a line must start with a component name' }); return; }
    const name = tokens[0].value;
    const spec = COMPONENTS[name];
    if (!spec) { errors.push({ line: lineNo, message: `unknown component "${name}" (known: ${Object.keys(COMPONENTS).join(', ')})` }); return; }
    const props = {};
    for (const tok of tokens.slice(1)) {
      if (tok.quoted) { // positional shorthand: text "hello" / heading "Hi"
        if (spec.props.text) props.text = tok.value;
        else if (spec.props.label) props.label = tok.value;
        else errors.push({ line: lineNo, message: `"${name}" takes no positional text` });
        continue;
      }
      const eq = tok.value.indexOf('=');
      if (eq < 1) { errors.push({ line: lineNo, message: `expected key=value, got "${tok.value}" (quote values with spaces)` }); continue; }
      const key = tok.value.slice(0, eq);
      let val = tok.value.slice(eq + 1);
      // value may continue as a quoted token glued by the tokenizer only if written key="a b":
      // that arrives as one bare token `key=` plus a quoted token, handled below via pending.
      if (val === '') { props['__pending_' + key] = true; continue; }
      if (!(key in spec.props)) { errors.push({ line: lineNo, message: `"${name}" has no prop "${key}" (allowed: ${Object.keys(spec.props).join(', ') || 'none'})` }); continue; }
      const type = spec.props[key].replace('!', '');
      const coerced = coerce(val, type);
      if (coerced === undefined) { errors.push({ line: lineNo, message: `prop "${key}" must be a ${type}, got "${val}"` }); continue; }
      props[key] = coerced;
    }
    // Resolve key="quoted value" pairs: tokenizer split them into `key=` + quoted token.
    // Re-scan raw tokens in order to pair them correctly.
    resolveQuotedProps(rawLine.trim(), name, spec, props, lineNo, errors);
    for (const [key, type] of Object.entries(spec.props)) {
      if (type.endsWith('!') && (props[key] === undefined || props[key] === '')) {
        errors.push({ line: lineNo, message: `"${name}" requires prop "${key}"` });
      }
    }
    nodeCount++;
    if (nodeCount > MAX_NODES) { errors.push({ line: lineNo, message: `too many components (max ${MAX_NODES})` }); return; }
    const node = { type: name, props, children: [], line: lineNo };
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (stack.length >= MAX_DEPTH) { errors.push({ line: lineNo, message: `nesting deeper than ${MAX_DEPTH}` }); return; }
    if (stack.length) {
      const parent = stack[stack.length - 1].node;
      if (!COMPONENTS[parent.type].children) {
        errors.push({ line: lineNo, message: `"${parent.type}" cannot contain children` });
        return;
      }
      parent.children.push(node);
    } else roots.push(node);
    stack.push({ node, indent });
  });
  const tree = roots.length === 1 ? roots[0] : { type: 'page', props: {}, children: roots, line: 0 };
  if (!roots.length && !errors.length) errors.push({ line: 0, message: 'empty document' });
  return { tree, errors };
}

/* The simple tokenizer above cannot keep key="a b" together, so quoted prop
   values are recovered here with a direct scan of the line. */
function resolveQuotedProps(line, name, spec, props, lineNo, errors) {
  const re = /([A-Za-z][\w-]*)=(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    const key = m[1];
    const val = (m[2] !== undefined ? m[2] : m[3]).replace(/\\(.)/g, '$1');
    delete props['__pending_' + key];
    if (!(key in spec.props)) continue; // already reported
    const type = spec.props[key].replace('!', '');
    const coerced = coerce(val, type);
    if (coerced === undefined) { errors.push({ line: lineNo, message: `prop "${key}" must be a ${type}, got "${val}"` }); continue; }
    props[key] = coerced;
  }
  for (const k of Object.keys(props)) if (k.startsWith('__pending_')) delete props[k];
}

/* Validate a tree that came from JSON (same rules as the DSL). */
function validateTree(node, errors = [], depth = 0, counter = { n: 0 }) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') {
    errors.push({ line: 0, message: 'each node needs a string "type"' }); return errors;
  }
  const spec = COMPONENTS[node.type];
  if (!spec) { errors.push({ line: node.line || 0, message: `unknown component "${node.type}"` }); return errors; }
  if (++counter.n > MAX_NODES) { errors.push({ line: 0, message: `too many components (max ${MAX_NODES})` }); return errors; }
  if (depth > MAX_DEPTH) { errors.push({ line: 0, message: `nesting deeper than ${MAX_DEPTH}` }); return errors; }
  node.props = node.props && typeof node.props === 'object' ? node.props : {};
  node.children = Array.isArray(node.children) ? node.children : [];
  for (const [key, type] of Object.entries(spec.props)) {
    const v = node.props[key];
    if (type.endsWith('!') && (v === undefined || v === '')) errors.push({ line: node.line || 0, message: `"${node.type}" requires prop "${key}"` });
    else if (v !== undefined && typeof v !== type.replace('!', '')) errors.push({ line: node.line || 0, message: `prop "${key}" must be a ${type.replace('!', '')}` });
  }
  for (const key of Object.keys(node.props)) {
    if (!(key in spec.props)) errors.push({ line: node.line || 0, message: `"${node.type}" has no prop "${key}"` });
  }
  if (node.children.length && !spec.children) errors.push({ line: node.line || 0, message: `"${node.type}" cannot contain children` });
  for (const child of node.children) validateTree(child, errors, depth + 1, counter);
  return errors;
}

function safeUrl(url, schemes) {
  try {
    const u = new URL(String(url));
    return schemes.includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

function parseSeries(data) {
  return String(data).split(',').map(part => {
    const [label, raw] = part.split(':').map(s => (s || '').trim());
    const value = Number(raw);
    return { label: label || '', value: Number.isFinite(value) ? value : 0 };
  }).filter(p => p.label !== '');
}

function renderChart(p) {
  const pts = parseSeries(p.data);
  const W = 560, H = 220, pad = 34;
  const max = Math.max(1, ...pts.map(d => d.value));
  const min = Math.min(0, ...pts.map(d => d.value));
  const y = v => H - pad - ((v - min) / (max - min || 1)) * (H - pad * 1.6);
  let body = `<line x1="${pad}" y1="${y(0)}" x2="${W - 10}" y2="${y(0)}" class="gu-axis"/>`;
  if ((p.type || 'bar') === 'line' && pts.length > 1) {
    const step = (W - pad - 20) / (pts.length - 1);
    const path = pts.map((d, i) => `${i ? 'L' : 'M'}${(pad + i * step).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
    body += `<path d="${path}" class="gu-line" fill="none"/>`;
    pts.forEach((d, i) => {
      body += `<circle cx="${(pad + i * step).toFixed(1)}" cy="${y(d.value).toFixed(1)}" r="3.5" class="gu-dot"/>` +
        `<text x="${(pad + i * step).toFixed(1)}" y="${H - 10}" class="gu-clabel">${escapeHtml(d.label)}</text>` +
        `<text x="${(pad + i * step).toFixed(1)}" y="${(y(d.value) - 8).toFixed(1)}" class="gu-cvalue">${escapeHtml(d.value)}</text>`;
    });
  } else {
    const slot = (W - pad - 20) / Math.max(1, pts.length);
    const bw = Math.min(56, slot * 0.62);
    pts.forEach((d, i) => {
      const x = pad + i * slot + (slot - bw) / 2;
      const top = y(Math.max(d.value, 0)), bottom = y(Math.min(d.value, 0));
      body += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, bottom - top).toFixed(1)}" rx="4" class="gu-bar"/>` +
        `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 10}" class="gu-clabel">${escapeHtml(d.label)}</text>` +
        `<text x="${(x + bw / 2).toFixed(1)}" y="${(top - 6).toFixed(1)}" class="gu-cvalue">${escapeHtml(d.value)}</text>`;
    });
  }
  return `<figure class="gu-chart">${p.title ? `<figcaption>${escapeHtml(p.title)}</figcaption>` : ''}` +
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(p.title || 'chart')}">${body}</svg></figure>`;
}

const TONES = ['neutral', 'good', 'warn', 'bad', 'info', 'primary', 'danger'];
const tone = t => TONES.includes(t) ? t : 'neutral';
const INPUT_TYPES = ['text', 'email', 'number', 'tel', 'date', 'password'];

function renderNode(node) {
  const p = node.props || {};
  const kids = (node.children || []).map(renderNode).join('');
  switch (node.type) {
    case 'page': return `<main class="gu-page">${p.title ? `<h1>${escapeHtml(p.title)}</h1>` : ''}${p.subtitle ? `<p class="gu-sub">${escapeHtml(p.subtitle)}</p>` : ''}${kids}</main>`;
    case 'row': return `<div class="gu-row" style="gap:${Math.min(48, Math.max(0, Number(p.gap) || 14))}px">${kids}</div>`;
    case 'card': return `<section class="gu-card">${p.title ? `<h2>${escapeHtml(p.title)}</h2>` : ''}${kids}</section>`;
    case 'heading': { const lvl = Math.min(3, Math.max(1, Number(p.level) || 2)); return `<h${lvl}>${escapeHtml(p.text)}</h${lvl}>`; }
    case 'text': return `<p>${escapeHtml(p.text)}</p>`;
    case 'stat': return `<div class="gu-stat"><span class="gu-stat-label">${escapeHtml(p.label)}</span><span class="gu-stat-value">${escapeHtml(p.value)}</span>${p.delta ? `<span class="gu-delta ${String(p.delta).trim().startsWith('-') ? 'down' : 'up'}">${escapeHtml(p.delta)}</span>` : ''}</div>`;
    case 'badge': return `<span class="gu-badge tone-${tone(p.tone)}">${escapeHtml(p.text)}</span>`;
    case 'progress': {
      const max = Number(p.max) > 0 ? Number(p.max) : 100;
      const pct = Math.min(100, Math.max(0, (Number(p.value) / max) * 100));
      return `<div class="gu-progress">${p.label ? `<span>${escapeHtml(p.label)} <b>${escapeHtml(p.value)}/${escapeHtml(max)}</b></span>` : ''}<div class="gu-track"><div class="gu-fill" style="width:${pct.toFixed(1)}%"></div></div></div>`;
    }
    case 'chart': return renderChart(p);
    case 'table': {
      const cols = String(p.cols).split(',').map(s => s.trim());
      const rows = String(p.rows).split(';').map(r => r.split('|').map(s => s.trim())).filter(r => r.some(c => c !== ''));
      return `<div class="gu-tablewrap"><table><thead><tr>${cols.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${rows.map(r => `<tr>${cols.map((_, i) => `<td>${escapeHtml(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    case 'list': {
      const items = String(p.items).split(';').map(s => s.trim()).filter(Boolean);
      const tag = p.ordered ? 'ol' : 'ul';
      return `<${tag} class="gu-list">${items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</${tag}>`;
    }
    case 'alert': return `<div class="gu-alert tone-${tone(p.tone || 'info')}" role="note">${escapeHtml(p.text)}</div>`;
    case 'divider': return '<hr class="gu-divider">';
    case 'link': {
      const href = safeUrl(p.href, ['https:', 'mailto:']);
      return href ? `<a class="gu-link" href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(p.text)}</a>`
                  : `<span class="gu-link-blocked" title="Blocked unsafe URL">${escapeHtml(p.text)}</span>`;
    }
    case 'image': {
      const src = safeUrl(p.src, ['https:']);
      return src ? `<img class="gu-img" src="${escapeHtml(src)}" alt="${escapeHtml(p.alt || '')}" loading="lazy">`
                 : `<span class="gu-link-blocked">[image blocked: https only]</span>`;
    }
    case 'form': return `<form class="gu-form" data-action="${escapeHtml(p.action || 'submit')}">${p.title ? `<h2>${escapeHtml(p.title)}</h2>` : ''}${kids}</form>`;
    case 'input': {
      const type = INPUT_TYPES.includes(p.type) ? p.type : 'text';
      return `<label class="gu-field"><span>${escapeHtml(p.label || p.name)}${p.required ? ' *' : ''}</span>` +
        `<input name="${escapeHtml(p.name)}" type="${type}"${p.placeholder ? ` placeholder="${escapeHtml(p.placeholder)}"` : ''}${p.required ? ' required' : ''}></label>`;
    }
    case 'select': {
      const opts = String(p.options).split(',').map(s => s.trim()).filter(Boolean);
      return `<label class="gu-field"><span>${escapeHtml(p.label || p.name)}</span><select name="${escapeHtml(p.name)}">${opts.map(o => `<option>${escapeHtml(o)}</option>`).join('')}</select></label>`;
    }
    case 'textarea': return `<label class="gu-field"><span>${escapeHtml(p.label || p.name)}</span><textarea name="${escapeHtml(p.name)}" rows="${Math.min(12, Math.max(2, Number(p.rows) || 4))}"${p.placeholder ? ` placeholder="${escapeHtml(p.placeholder)}"` : ''}></textarea></label>`;
    case 'checkbox': return `<label class="gu-check"><input type="checkbox" name="${escapeHtml(p.name)}"${p.checked ? ' checked' : ''}> ${escapeHtml(p.label)}</label>`;
    case 'button': return `<button class="gu-btn tone-${tone(p.tone || 'primary')}" type="submit">${escapeHtml(p.label)}</button>`;
    default: return '';
  }
}

const CSS = `
:root{--gu-bg:#f6f7f9;--gu-surface:#fff;--gu-text:#17202b;--gu-muted:#5b6b7c;--gu-border:#dde3ea;--gu-accent:#2563eb;--gu-good:#12805c;--gu-warn:#b45309;--gu-bad:#c0392b}
@media(prefers-color-scheme:dark){:root{--gu-bg:#0e141c;--gu-surface:#16202d;--gu-text:#e8eef5;--gu-muted:#93a5b8;--gu-border:#263646;--gu-accent:#5b9bff}}
*{box-sizing:border-box}body{margin:0;background:var(--gu-bg);color:var(--gu-text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
.gu-page{max-width:860px;margin:0 auto;padding:28px 18px 48px;display:flex;flex-direction:column;gap:16px}
.gu-page h1{margin:0;font-size:30px}.gu-sub{color:var(--gu-muted);margin:-8px 0 0}
.gu-row{display:flex;flex-wrap:wrap}.gu-row>*{flex:1 1 180px}
.gu-card,.gu-form{background:var(--gu-surface);border:1px solid var(--gu-border);border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:12px}
.gu-card h2,.gu-form h2{margin:0;font-size:18px}
.gu-stat{display:flex;flex-direction:column;gap:2px;background:var(--gu-surface);border:1px solid var(--gu-border);border-radius:14px;padding:16px}
.gu-stat-label{color:var(--gu-muted);font-size:13px;text-transform:uppercase;letter-spacing:.04em}
.gu-stat-value{font-size:30px;font-weight:700}.gu-delta.up{color:var(--gu-good)}.gu-delta.down{color:var(--gu-bad)}
.gu-badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;background:var(--gu-border)}
.tone-good{background:#d9f2e6;color:#0b5c40}.tone-warn{background:#fdeeda;color:#8a4a08}.tone-bad,.tone-danger{background:#fde3e0;color:#8f2a20}.tone-info{background:#dde9fd;color:#1d4fa1}
.gu-alert{border-radius:12px;padding:12px 14px;border:1px solid var(--gu-border)}
.gu-progress span{display:flex;justify-content:space-between;font-size:14px}
.gu-track{height:10px;background:var(--gu-border);border-radius:999px;overflow:hidden;margin-top:6px}
.gu-fill{height:100%;background:var(--gu-accent);border-radius:999px}
.gu-chart{margin:0}.gu-chart figcaption{font-weight:600;margin-bottom:6px}.gu-chart svg{width:100%;height:auto}
.gu-bar{fill:var(--gu-accent)}.gu-line{stroke:var(--gu-accent);stroke-width:2.5}.gu-dot{fill:var(--gu-accent)}
.gu-axis{stroke:var(--gu-border)}.gu-clabel,.gu-cvalue{fill:var(--gu-muted);font-size:12px;text-anchor:middle}
.gu-tablewrap{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--gu-border)}th{color:var(--gu-muted);font-size:13px;text-transform:uppercase}
.gu-list{margin:0;padding-left:22px}.gu-divider{border:0;border-top:1px solid var(--gu-border)}
.gu-link{color:var(--gu-accent)}.gu-link-blocked{color:var(--gu-bad);text-decoration:line-through}
.gu-img{max-width:100%;border-radius:12px}
.gu-field{display:flex;flex-direction:column;gap:6px;font-size:14px}
.gu-field input,.gu-field select,.gu-field textarea{padding:10px 12px;border:1px solid var(--gu-border);border-radius:10px;background:var(--gu-bg);color:var(--gu-text);font:inherit}
.gu-check{display:flex;gap:8px;align-items:center}
.gu-btn{align-self:flex-start;border:0;border-radius:10px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer;background:var(--gu-accent);color:#fff}
.gu-btn.tone-neutral{background:var(--gu-border);color:var(--gu-text)}.gu-btn.tone-danger{background:var(--gu-bad)}`;

/* Render a tree (or DSL string) to a full standalone HTML document.
   Everything is escaped; no model-supplied markup or script can execute. */
function render(input, options = {}) {
  let tree, errors = [];
  if (typeof input === 'string') { ({ tree, errors } = parse(input)); }
  else { tree = input; errors = validateTree(tree); }
  if (errors.length && !options.allowErrors) return { html: null, errors, tree };
  const title = escapeHtml(options.title || (tree.props && tree.props.title) || 'GU-2');
  const body = renderNode(tree.type === 'page' ? tree : { type: 'page', props: {}, children: [tree] });
  const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
    `<style>${CSS}</style></head><body>${body}</body></html>\n`;
  return { html, errors, tree };
}

function toJson(tree) {
  const clean = n => ({ type: n.type, props: n.props || {}, ...(n.children && n.children.length ? { children: n.children.map(clean) } : {}) });
  return clean(tree);
}

/* Rough size comparison: characters and a chars/4 token estimate.
   It is an estimate, not a tokenizer count — the README says so. */
function sizeReport(source) {
  const { tree, errors } = parse(source);
  const dslChars = repair(source).length;
  const jsonChars = JSON.stringify(toJson(tree)).length;
  return {
    errors, dslChars, jsonChars,
    dslTokensEst: Math.ceil(dslChars / 4), jsonTokensEst: Math.ceil(jsonChars / 4),
    savingPct: jsonChars ? Math.round((1 - dslChars / jsonChars) * 100) : 0,
  };
}

/* The system prompt you give a model so it answers in GU-2 DSL. */
function prompt() {
  const lines = Object.entries(COMPONENTS).map(([name, spec]) => {
    const props = Object.entries(spec.props).map(([k, t]) => `${k}=${t}`).join(' ');
    return `- ${name}${props ? ' ' + props : ''}${spec.children ? ' (can contain indented children)' : ''} — ${spec.help}`;
  });
  return [
    'Answer with a user interface in GU-2 DSL, not prose and not HTML.',
    'Rules: one component per line; indent children by 2 spaces; quote values that contain spaces;',
    'use only the components below; required props end with !; never invent props;',
    'links and images must be https; keep it under 60 components.',
    '',
    'Components:',
    ...lines,
    '',
    'Example:',
    'page title="Weekly sales"',
    '  row',
    '    stat label="Revenue" value="$12.4k" delta="+8%"',
    '    stat label="Orders" value="342" delta="-2%"',
    '  card title="Trend"',
    '    chart type=bar data="Mon:12,Tue:18,Wed:15,Thu:22"',
  ].join('\n');
}

const api = { COMPONENTS, MAX_NODES, MAX_DEPTH, escapeHtml, repair, parse, validateTree, render, renderNode, toJson, sizeReport, prompt, parseSeries, safeUrl, CSS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.GU2 = api;
