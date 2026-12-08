#!/usr/bin/env node
'use strict';
/* Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited). Zero dependencies. */
const readline = require('readline');
const gu2 = require('./gu2');

const TOOLS = [
  { name: 'gu2_prompt', description: 'Get the system prompt that teaches a model the GU-2 DSL.', inputSchema: { type: 'object', properties: {} } },
  { name: 'gu2_validate', description: 'Validate GU-2 DSL text; returns line-numbered errors.', inputSchema: { type: 'object', properties: { source: { type: 'string' } }, required: ['source'] } },
  { name: 'gu2_render', description: 'Render GU-2 DSL text to a standalone, escaped HTML document.', inputSchema: { type: 'object', properties: { source: { type: 'string' }, title: { type: 'string' } }, required: ['source'] } },
  { name: 'gu2_components', description: 'List all GU-2 components, props and help text.', inputSchema: { type: 'object', properties: {} } },
];

function callTool(name, args = {}) {
  switch (name) {
    case 'gu2_prompt': return gu2.prompt();
    case 'gu2_validate': {
      const { errors } = gu2.parse(String(args.source || ''));
      return errors.length ? errors.map(e => `line ${e.line}: ${e.message}`).join('\n') : 'valid';
    }
    case 'gu2_render': {
      const { html, errors } = gu2.render(String(args.source || ''), { title: args.title });
      if (errors.length) throw new Error(errors.map(e => `line ${e.line}: ${e.message}`).join('; '));
      return html;
    }
    case 'gu2_components':
      return Object.entries(gu2.COMPONENTS).map(([n, s]) =>
        `${n} ${Object.entries(s.props).map(([k, t]) => `${k}=${t}`).join(' ')} — ${s.help}`).join('\n');
    default: throw new Error(`unknown tool ${name}`);
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const reply = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  const replyError = (code, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code, message } }) + '\n');
  if (msg.id === undefined) return; // notification
  try {
    switch (msg.method) {
      case 'initialize':
        reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'gu2', version: '1.0.0' } });
        break;
      case 'ping': reply({}); break;
      case 'tools/list': reply({ tools: TOOLS }); break;
      case 'tools/call': {
        const text = callTool(msg.params.name, msg.params.arguments);
        reply({ content: [{ type: 'text', text }], isError: false });
        break;
      }
      default: replyError(-32601, `method not found: ${msg.method}`);
    }
  } catch (err) {
    if (msg.method === 'tools/call') reply({ content: [{ type: 'text', text: String(err.message || err) }], isError: true });
    else replyError(-32603, String(err.message || err));
  }
});
