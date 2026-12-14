import fs from 'node:fs';
import path from 'node:path';
import { savedCodexSandbox } from '../src/main/a2a/session-scanner';
import { CLI_DRIVERS } from '../src/main/a2a/cli-drivers';
import { readCodexAccess } from '../src/main/a2a/codex-models';
import { codexPermissions } from '../src/shared/native-access';

import { describe, it, expect, vi } from 'vitest';
import os from 'node:os';
import { UkihashiStore } from '../src/main/db/store';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { createTurnClock } from '../src/main/a2a/turn-clock';
import { runAgentAdapter } from '../src/main/a2a/adapters';

describe('native permissions', () => {
  it('forwards native requests even on a safe command and never applies the local timer', async () => {
    const db = await UkihashiStore.create(null);
    try {
      const room = db.createRoom({ name: 'Test' });
      const agent = db.createAgent({ roomId: room.id, name: 'A', provider: 'codex_app_server' });
      const manager = new ApprovalManager(db, () => {});
      db.setPolicyConfig({ ...db.getPolicyConfig(), approvalTimeoutMs: 5 });
      const base = { roomId: room.id, agentId: agent.id, agentName: agent.name,
        command: 'pwd', cwd: os.tmpdir(), allowedWorktreePath: os.tmpdir() };
      const pending = manager.requestPermissionDecision(base);
      await new Promise(resolve => setTimeout(resolve, 30));
      const record = db.listApprovals(room.id)[0];
      expect(record.status).toBe('pending');
      manager.resolveApproval(record.id, 'approved');
      expect((await pending).approved).toBe(true);
      const controller = new AbortController();
      const aborted = manager.requestPermissionDecision({ ...base, signal: controller.signal });
      controller.abort();
      expect((await aborted).approval.status).toBe('expired');
      db.updateRoom(room.id, { status: 'stopped' });
      await expect(manager.requestPermissionDecision(base)).rejects.toThrow(/急停/);
    } finally { db.close(); }
  });

  it('pauses idle and total time while overlapping approvals wait, retaining elapsed time', () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const abort = vi.fn();
    const clock = createTurnClock(80, 100, 'test', abort);
    try {
      vi.advanceTimersByTime(50);
      const a = clock.pause();
      const b = clock.pause();
      vi.advanceTimersByTime(400);
      a();
      clock.activity();
      vi.advanceTimersByTime(400);
      b();
      vi.advanceTimersByTime(49);
      expect(abort).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(abort).toHaveBeenCalledWith(expect.stringContaining('总运行'));
    } finally {
      clock.dispose();
      vi.useRealTimers();
    }
  });
});

const mock = `
const lines = require('readline').createInterface({input:process.stdin});
const send = msg => console.log(JSON.stringify(msg));
const params = JSON.parse(process.argv[1]);
let overrides = [];
lines.on('line', line => {
  const m = JSON.parse(line);
  if(m.method==='config/read') send({id:m.id,result:{config:{}}});
  if(m.method==='initialize') send({id:m.id,result:{}});
  if(m.method==='thread/resume'||m.method==='thread/start'){
    overrides = Object.keys(m.params).filter(key=>!['cwd','threadId'].includes(key));
    send({id:m.id,result:{thread:{id:'t'}}});
  }
  if(m.method==='turn/start'){
    overrides.push(...Object.keys(m.params).filter(key=>!['threadId','input'].includes(key)));
    send({id:m.id,result:{turn:{id:'x'}}});
    send({id:901,method:'mcpServer/elicitation/request',params});
  }
  if(m.id===901){
    send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'x',delta:overrides.join(',')+'/'+m.result.action}});
    send({method:'turn/completed',params:{threadId:'t',turn:{id:'x',status:'completed'}}});
  }
});
`;

it('leaves Codex permissions alone on start, resume and turn, forwarding native MCP decisions', async () => {
  const db = await UkihashiStore.create(null);
  try {
    const room = db.createRoom({ name: 'Demo' });
    const created = db.createAgent({ roomId: room.id, name: 'A', provider: 'codex_app_server', command: process.execPath });
    const prompts: string[] = [];
    const approvalManager = new ApprovalManager(db, ev => {
      if (ev.type === 'approval:created' && ev.approval.status === 'pending') {
        prompts.push(ev.approval.command);
        queueMicrotask(() => approvalManager.resolveApproval(ev.approval.id, prompts.length === 1 ? 'approved' : 'rejected'));
      }
    });
    const call = async (sessionId: string | null, form = false) => {
      const params = { mode: 'form', serverName: 'ukihashi', message: 'Delegate',
        requestedSchema: { type: 'object', properties: form ? { answer: { type: 'string' } } : {} },
        _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'ukihashi_ask_agent', tool_params: { roomId: room.id } } };
      const agent = db.updateAgent(created.id, { sessionId,
        args: ['-e', mock, JSON.stringify(params)] })!;
      return runAgentAdapter({ room, agent, allAgents: [agent], recentMessages: [], unreadMessages: [],
        approvalManager, worktreePath: os.tmpdir(), registerProcess: () => {}, onChunk: () => {}, totalTimeoutMs: 2500 });
    };
    expect(await call(null)).toBe('/accept');
    expect(await call('t')).toBe('/decline');
    expect(await call('t', true)).toBe('/cancel');
    expect(prompts).toHaveLength(2);
  } finally { db.close(); }
});

it('only accepts member-specific CLI choices and clears grants when the executable changes', async () => {
  const db = await UkihashiStore.create(null);
  try {
    const roomId = db.createRoom({ name: 'Test' }).id;
    const a = db.createAgent({ roomId, name: 'A', provider: 'codex_app_server' });
    expect(a.nativeAccess).toBeNull();
    expect(() => db.setNativeAccess('other', a.id, a.provider, 'danger-full-access')).toThrow();
    expect(() => db.setNativeAccess(roomId, a.id, a.provider, 'turbo')).toThrow();
    db.setNativeAccess(roomId, a.id, a.provider, 'danger-full-access');
    expect(db.updateAgent(a.id, { sessionId: 't' })?.nativeAccess).toBe('danger-full-access');
    db.setNativeAccess(roomId, a.id, a.provider, null);
    expect(db.getAgent(a.id)?.nativeAccess).toBe('default');
    db.setNativeAccess(roomId, a.id, a.provider, 'workspace-write');
    expect(db.updateAgent(a.id, { command: 'other' })?.nativeAccess).toBeNull();
    for (const patch of [{ args: ['custom'] }, { args: [], isRemote: true }, { provider: 'mcp_external' as const, isRemote: false }]) {
      const b = db.updateAgent(a.id, patch)!;
      expect(() => db.setNativeAccess(roomId, b.id, b.provider, 'danger-full-access')).toThrow();
    }
  } finally { db.close(); }
});

it('resets resumed Codex from fresh native defaults and fails closed on an unknown sandbox', async () => {
  expect(codexPermissions(null)).toEqual({});
  expect(codexPermissions('danger-full-access')).toEqual({ sandbox: 'danger-full-access', approvalPolicy: 'never' });
  expect(codexPermissions('workspace-write')).toEqual({ sandbox: 'workspace-write', approvalPolicy: 'on-request' });
  const rpc = vi.fn(async () => ({ sandbox: { type: 'readOnly' }, approvalPolicy: 'on-request' }));
  expect(await readCodexAccess(rpc, '/project')).toEqual({ sandbox: 'read-only', approvalPolicy: 'on-request' });
  expect(rpc).toHaveBeenCalledWith('thread/start', { cwd: '/project', ephemeral: true });
  await expect(readCodexAccess(async () => ({}), '/project')).rejects.toThrow();
});

it('passes provider flags for new and resumed CLI runs without changing custom invocations', () => {
  for (const sessionId of [null, 'session']) {
    const base = { worktreePath: '/project', prompt: 'test', agentName: 'A', roomName: 'R', sessionId, customArgs: [] };
    for (const [provider, nativeAccess, flag] of [
      ['codex_cli', 'read-only', '--sandbox'], ['claude_cli', 'plan', '--permission-mode'],
      ['deepseek_cli', 'workspace-write', '--permission-mode'], ['antigravity_cli', 'sandbox', '--sandbox'],
    ] as const) {
      const driver = CLI_DRIVERS[provider];
      const args = driver.buildInvocation({ ...base, nativeAccess }).args;
      expect(args).toContain(flag);
      if (provider !== 'antigravity_cli') expect(args[args.indexOf(flag) + 1]).toBe(nativeAccess);
      expect(driver.buildInvocation({ ...base, nativeAccess, customArgs: ['custom'] }).args).toEqual(['custom']);
    }
  }
});

it('reads the latest saved sandbox without reopening a Codex thread or guessing a missing mode', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-access-'));
  try {
    const dir = path.join(home, 'sessions', '2026', '12', '14');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'rollout-date-example.jsonl');
    const turn = (type: string) => JSON.stringify({ type: 'turn_context', payload: { sandbox_policy: { type } } });
    fs.writeFileSync(file, [turn('danger-full-access'), turn('workspace-write'), 'x'.repeat(65500), '{"type":"turn_context"'].join('\n'));
    expect(await savedCodexSandbox('example', home)).toBe('workspace-write');
    expect(await savedCodexSandbox('missing', home)).toBeNull();
    fs.appendFileSync(file, '\n' + turn('unknown'));
    expect(await savedCodexSandbox('example', home)).toBeNull();
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
