#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { join } from 'node:path';

const usage = `ukihashi rooms
ukihashi models <room name or ID> <agent>
ukihashi send <room name or ID> <task for coordinator>
ukihashi ask <room name or ID> <agent> <task> [--model ID] [--effort LEVEL]
ukihashi poll <job ID>
ukihashi messages <room name or ID>`;

async function main([command, ...args]) {
  if (!command || ['help', '--help', '-h'].includes(command)) return console.log(usage);
  let options = {};
  if (command === 'ask') {
    const parsed = parseArgs({ args, allowPositionals: true, options: {
      model: { type: 'string' }, effort: { type: 'string' },
    } });
    args = parsed.positionals;
    options = parsed.values;
    if (options.model !== undefined && !options.model.trim()) throw new Error('--model 不能为空');
    if (options.effort !== undefined && !options.effort.trim()) throw new Error('--effort 不能为空');
  }
  const arity = { rooms: 0, models: 2, send: 2, ask: 3, poll: 1, messages: 1 };
  if (!Object.hasOwn(arity, command) || args.length !== arity[command] || args.some(s => !s.trim())) {
    throw new Error(usage);
  }
  const { port, token } = JSON.parse(await readFile(join(homedir(), '.ukihashi/runtime.json'), 'utf8'));
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) throw new Error('Invalid Ukihashi runtime configuration');
  async function request(path, body) {
    const response = await fetch('http://127.0.0.1:' + port + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(65000),
      redirect: 'error',
    });
    if (!response.ok) {
      let detail = '';
      try {
        const payload = await response.json();
        detail = payload?.error || payload?.message || '';
      } catch {
        // ignore non-JSON error body
      }
      throw new Error(detail || 'Ukihashi HTTP ' + response.status);
    }
    return response.json();
  }
  async function tool(name, params) {
    const rpc = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: params } });
    if (rpc.error || rpc.result?.isError) throw new Error(rpc.error?.message || rpc.result.content[0].text);
    const result = JSON.parse(rpc.result.content[0].text);
    if (result.ok === false) process.exitCode = 1;
    return result;
  }
  if (command === 'poll') return tool('ukihashi_poll_job', { jobId: args[0], waitSec: 15 });
  const { rooms, codexModelSelection } = await request('/api/rooms');
  if ((options.model !== undefined || options.effort !== undefined || command === 'models') && !codexModelSelection) {
    throw new Error('请重启并更新 Ukihashi，当前服务不支持模型选择');
  }
  if (command === 'rooms') return rooms.map(({ id, name, agents, leadAgentId }) => ({
    id, name, members: agents.map(a => ({ name: a.name, provider: a.provider, lead: a.id === leadAgentId })),
  }));
  const matches = rooms.filter(r => r.id === args[0] || r.name === args[0]);
  if (matches.length !== 1) throw new Error('房间不存在或名称重复，请用 ukihashi rooms 查询 ID');
  const roomId = matches[0].id;
  const base = '/api/rooms/' + encodeURIComponent(roomId);
  if (command === 'models') return (await request(base + '/codex-models?agent=' + encodeURIComponent(args[1]))).models;
  if (command === 'messages') return (await request(base + '/messages')).messages.map(({ id, author, body }) => ({ id, author, body }));
  if (command === 'send') return (await request(base + '/guest-messages', { author: 'CLI', body: args[1] })).message.id;
  return tool('ukihashi_ask_agent', { roomId, caller: 'CLI', agentName: args[1], message: args[2], mode: 'async', ...options });
}

try {
  const result = await main(process.argv.slice(2));
  if (result !== undefined) console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
