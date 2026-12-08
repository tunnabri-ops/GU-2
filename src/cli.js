#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const gu2 = require('./gu2');

function readInput(file) {
  if (!file || file === '-') return fs.readFileSync(0, 'utf8');
  return fs.readFileSync(file, 'utf8');
}
function fail(errors) {
  for (const e of errors) console.error(`${e.line ? 'line ' + e.line + ': ' : ''}${e.message}`);
  process.exitCode = 1;
}

const [cmd, arg, ...rest] = process.argv.slice(2);
const opt = name => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

switch (cmd) {
  case 'validate': {
    const { errors } = gu2.parse(readInput(arg));
    if (errors.length) fail(errors); else console.log('valid');
    break;
  }
  case 'render': {
    const { html, errors } = gu2.render(readInput(arg), { title: opt('--title') });
    if (errors.length) { fail(errors); break; }
    const out = opt('-o') || opt('--out');
    if (out) { fs.writeFileSync(out, html); console.log(`wrote ${out} (${html.length} bytes)`); }
    else process.stdout.write(html);
    break;
  }
  case 'json': {
    const { tree, errors } = gu2.parse(readInput(arg));
    if (errors.length) { fail(errors); break; }
    console.log(JSON.stringify(gu2.toJson(tree), null, 2));
    break;
  }
  case 'size': {
    const r = gu2.sizeReport(readInput(arg));
    if (r.errors.length) { fail(r.errors); break; }
    console.log(`DSL : ${r.dslChars} chars (~${r.dslTokensEst} tokens est.)`);
    console.log(`JSON: ${r.jsonChars} chars (~${r.jsonTokensEst} tokens est.)`);
    console.log(`DSL is ${r.savingPct}% smaller by characters (chars/4 estimate, not a real tokenizer).`);
    break;
  }
  case 'prompt':
    console.log(gu2.prompt());
    break;
  case 'components':
    for (const [name, spec] of Object.entries(gu2.COMPONENTS)) {
      const props = Object.entries(spec.props).map(([k, t]) => `${k}=${t}`).join(' ');
      console.log(`${name}${props ? ' ' + props : ''} — ${spec.help}`);
    }
    break;
  case 'serve': {
    const port = Number(arg) || 4173;
    const root = path.join(__dirname, '..');
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/api/render') {
        let body = '';
        req.on('data', c => { body += c; if (body.length > 200000) req.destroy(); });
        req.on('end', () => {
          const { html, errors } = gu2.render(body);
          res.writeHead(errors.length ? 422 : 200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ html, errors }));
        });
        return;
      }
      const file = url.pathname === '/' ? path.join(root, 'public', 'index.html')
        : url.pathname === '/gu2.js' ? path.join(__dirname, 'gu2.js') : null;
      if (!file) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(file));
    });
    server.listen(port, () => console.log(`GU-2 playground: http://localhost:${port}`));
    break;
  }
  default:
    console.log(`GU-2 — generative UI in a compact DSL

Usage:
  gu2 validate <file.gu2|->        Check a document, line-numbered errors
  gu2 render   <file.gu2|-> [-o out.html] [--title T]
  gu2 json     <file.gu2|->        Print the equivalent JSON tree
  gu2 size     <file.gu2|->        DSL vs JSON size comparison
  gu2 prompt                       Print the system prompt for a model
  gu2 components                   List every component and prop
  gu2 serve    [port]              Local playground (default 4173)`);
    if (cmd && cmd !== 'help' && cmd !== '--help') process.exitCode = 1;
}
