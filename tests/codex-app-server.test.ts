import os from 'node:os';
import type { UkihashiEvent } from '../src/shared/types';
import { describe, expect, it, vi } from 'vitest';
import { runAgentAdapter } from '../src/main/a2a/adapters';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';

// Minimal mock Codex App Server JSONL stdio server exercising:
// initialize -> initialized -> thread/start | thread/resume -> turn/start ->
// item/commandExecution/requestApproval -> turn/steer -> item/agentMessage/delta -> turn/completed
const MOCK_CODEX_APP_SERVER = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');

let threadId = null;
let turnId = 'turn_101';
let steeredTexts = [];
let mode = process.env.MOCK_CODEX_MODE || 'normal';

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { useragent: 'CodexAppServer/test' } });
  } else if (msg.method === 'initialized') {
    // notification, no reply
  } else if (msg.method === 'config/read') {
    send({ id: msg.id, result: { config: { model: 'quick', model_reasoning_effort: 'low' } } });
  } else if (msg.method === 'model/list') {
    const second = msg.params.cursor === 'next';
    send({ id: msg.id, result: {
      data: [{ model: second ? 'deep' : 'quick', defaultReasoningEffort: 'low',
        supportedReasoningEfforts: (second ? ['low', 'high'] : ['low']).map(reasoningEffort => ({ reasoningEffort })) },
        { model: 'private', hidden: true }],
      nextCursor: second ? null : 'next',
    } });
  } else if (msg.method === 'thread/start') {
    threadId = 'thr_fresh_001';
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'thread/resume') {
    if (msg.params.threadId === 'missing-history') {
      return send({ id: msg.id, error: { code: -32000, message: 'thread not found' } });
    }
    threadId = msg.params.threadId;
    send({ id: msg.id, result: { thread: { id: threadId }, model: threadId === 'thr_fresh_001' ? 'deep' : undefined } });
  } else if (msg.method === 'turn/start') {
    send({ id: msg.id, result: { turn: { id: turnId } } });
    send({ method: 'turn/started', params: { threadId, turn: { id: turnId } } });

    if (msg.params.model) {
      send({ method: 'item/agentMessage/delta', params: {
        threadId, turnId, delta: [threadId, msg.params.model, msg.params.effort].join('/')
      } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
    } else if (mode === 'approval') {
      send({
        id: 7001,
        method: 'item/commandExecution/requestApproval',
        params: {
          threadId,
          turnId,
          itemId: 'item_cmd_1',
          command: 'rm -rf ./tmp-codex-cache',
        },
      });
    } else if (mode === 'steer') {
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, delta: 'Working... ' },
      });
    } else if (mode === 'plan') {
      send({
        method: 'turn/plan/updated',
        params: {
          threadId,
          turnId,
          explanation: '重构鉴权模块',
          plan: [
            { step: '分析现有中间件', status: 'completed' },
            { step: '实现 Token 校验', status: 'inProgress' },
            { step: '补齐单元测试', status: 'pending' },
          ],
        },
      });
      setTimeout(() => {
        send({
          method: 'turn/plan/updated',
          params: {
            threadId,
            turnId,
            explanation: '重构鉴权模块',
            plan: [
              { step: '分析现有中间件', status: 'completed' },
              { step: '实现 Token 校验', status: 'completed' },
              { step: '补齐单元测试', status: 'completed' },
            ],
          },
        });
        send({
          method: 'item/agentMessage/delta',
          params: { threadId, turnId, delta: '全部步骤已完成。[DONE]' },
        });
        send({
          method: 'turn/completed',
          params: { threadId, turn: { id: turnId, status: 'completed' } },
        });
      }, 60);
    } else if (mode === 'slow') {
      // Wait for turn/interrupt
    } else {
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, delta: 'Hello from ' },
      });
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, delta: threadId },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed' } },
      });
    }
  } else if (msg.method === 'turn/steer') {
    if (msg.params.expectedTurnId !== turnId) {
      send({ id: msg.id, error: { code: -32000, message: 'turn mismatch' } });
    } else {
      const txt = (msg.params.input || []).map((x) => x.text || '').join('');
      steeredTexts.push(txt);
      send({ id: msg.id, result: { turnId } });
      if (mode === 'steer') {
        send({ method: 'item/agentMessage/delta', params: { threadId, turnId, delta: 'Steered=' + steeredTexts.join('|') } });
        send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
      }
    }
  } else if (msg.method === 'turn/interrupt') {
    send({ id: msg.id, result: {} });
    send({
      method: 'turn/completed',
      params: { threadId, turn: { id: turnId, status: 'interrupted' } },
    });
  } else if (msg.id === 7001 && msg.result) {
    send({
      method: 'item/agentMessage/delta',
      params: { threadId, turnId, delta: 'Approval=' + msg.result.decision + ' on ' + threadId },
    });
    send({
      method: 'turn/completed',
      params: { threadId, turn: { id: turnId, status: 'completed' } },
    });
  }
});
`;

describe('Codex App Server Driver (JSON-RPC + Approvals + Live Steer)', () => {
  it('validates paginated model options, switches one turn and restores the member default on resume', async () => {
    const store = await UkihashiStore.create(null);
    const emit = () => {};
    const orch = new A2AOrchestrator(store, new WorktreeManager(store, emit), new ApprovalManager(store, emit), emit);
    try {
      const room = store.createRoom({ name: 'Model test' });
      const agent = store.createAgent({
        roomId: room.id, name: 'GPT', provider: 'codex_app_server',
        command: process.execPath, args: ['-e', MOCK_CODEX_APP_SERVER], model: 'quick', effort: 'low',
      });
      const request = { roomId: room.id, caller: 'CLI', targets: ['GPT'], message: 'test' };
      for (const model of ['private', 'quick']) {
        await expect(orch.consultAgents({ ...request, selection: { model, effort: 'high' } })).rejects.toThrow('不支持');
      }
      expect(store.listMessages(room.id, 0)).toHaveLength(0);
      const first = await orch.consultAgents(request);
      expect(first.job.results[0].reply).toBe('thr_fresh_001/quick/low');
      const selection = { model: 'deep', effort: 'high' };
      const second = await orch.consultAgents({ ...request, selection });
      expect(second.job.results[0]).toMatchObject({ requested: selection, reply: 'thr_fresh_001/deep/high' });
      expect(store.getAgent(agent.id)).toMatchObject({ model: 'quick', effort: 'low', sessionId: 'thr_fresh_001' });
      store.updateAgent(agent.id, { model: '', effort: '' });
      const next = await orch.consultAgents(request);
      expect(next.job.results[0].reply).toBe('thr_fresh_001/quick/low');
      await orch.postMessageAndDispatch({
        roomId: room.id, author: '用户', authorType: 'user', body: '@GPT test',
        selection: { agentId: agent.id, model: 'deep', effort: 'high' },
      });
      await vi.waitFor(() => {
        const reply = store.listMessages(room.id, 0).at(-1)!;
        expect(reply.body).toBe('thr_fresh_001/deep/high');
        expect(reply.metadata.modelRequest).toBe('deep · high');
      });

      // Effort-only override resolves target's configured model and validates capability
      store.updateAgent(agent.id, { model: 'deep', effort: 'low' });
      const effortOnly = await orch.consultAgents({
        ...request,
        selection: { effort: 'high' },
      });
      expect(effortOnly.job.results[0]).toMatchObject({
        requested: { model: 'deep', effort: 'high' },
        reply: 'thr_fresh_001/deep/high',
      });
      expect(store.getAgent(agent.id)).toMatchObject({ model: 'deep', effort: 'low' });

      // Dispatched task gets resolved modelRequest written back (and stays requested-only if executor doesn't report actual)
      store.updateAgent(agent.id, { model: 'deep', effort: '' });
      const task = store.createTask({
        roomId: room.id,
        title: 'Run model sync check',
        assignedAgentId: agent.id,
        createdBy: 'Gemini',
      });
      await orch.dispatchTask(room.id, task.id, agent.id);
      await vi.waitFor(() => {
        const updatedTask = store.listTasks(room.id).find((t) => t.id === task.id);
        expect(updatedTask?.modelRequest).toBe('deep · low');
        expect(updatedTask?.modelActual).toBe('');
      });
    } finally {
      orch.dispose();
      store.close();
    }
  }, 15000);

  it('ignores non-JSON stdout banner lines during probeCodex and captures actual model when reported', async () => {
    const noisyMock = `
const readline = require('node:readline');
process.stdout.write('WARNING: non-json startup line\\n');
const rl = readline.createInterface({ input: process.stdin });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { useragent: 'CodexAppServer/noisy' } });
  } else if (msg.method === 'model/list') {
    send({ id: msg.id, result: {
      data: [{ model: 'deep', defaultReasoningEffort: 'medium',
        supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }] }],
      nextCursor: null,
    } });
  } else if (msg.method === 'thread/start') {
    send({ id: msg.id, result: { thread: { id: 'thr_actual_001' } } });
  } else if (msg.method === 'thread/resume') {
    send({ id: msg.id, result: { thread: { id: msg.params.threadId } } });
  } else if (msg.method === 'turn/start') {
    send({ id: msg.id, result: { turn: { id: 'turn_a1', model: 'deep-2026', effort: 'high' } } });
    send({ method: 'turn/started', params: { threadId: 'thr_actual_001', turn: { id: 'turn_a1', model: 'deep-2026', effort: 'high' } } });
    send({ method: 'item/agentMessage/delta', params: { threadId: 'thr_actual_001', turnId: 'turn_a1', delta: 'ok' } });
    send({ method: 'turn/completed', params: { threadId: 'thr_actual_001', turn: { id: 'turn_a1', status: 'completed', model: 'deep-2026', effort: 'high' } } });
  }
});
`;
    const store = await UkihashiStore.create(null);
    const emit = () => {};
    const orch = new A2AOrchestrator(store, new WorktreeManager(store, emit), new ApprovalManager(store, emit), emit);
    try {
      const room = store.createRoom({ name: 'Actual model test' });
      const agent = store.createAgent({
        roomId: room.id,
        name: 'GPT',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', noisyMock],
        model: 'deep',
        effort: 'high',
      });
      const res = await orch.consultAgents({
        roomId: room.id,
        caller: 'CLI',
        targets: ['GPT'],
        message: 'verify actual',
      });
      expect(res.job.results[0].actual).toEqual({ model: 'deep-2026', effort: 'high' });
      const reply = store.listMessages(room.id, 0).at(-1)!;
      expect(reply.metadata.modelActual).toBe('deep-2026 · high');

      const task = store.createTask({
        roomId: room.id,
        title: 'Track actual model on task card',
        assignedAgentId: agent.id,
        createdBy: 'Gemini',
      });
      await orch.dispatchTask(room.id, task.id, agent.id);
      await vi.waitFor(() => {
        const updatedTask = store.listTasks(room.id).find((t) => t.id === task.id);
        expect(updatedTask?.modelActual).toBe('deep-2026 · high');
      });
    } finally {
      orch.dispose();
      store.close();
    }
  }, 15000);

  it('runs initialize -> thread/start -> turn/start with delta streaming and persists threadId', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, () => {});
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'normal';

    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id,
        name: 'CodexApp',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER],
      });

      const chunks: string[] = [];
      let capturedSid = '';

      const output = await runAgentAdapter({
        room,
        agent,
        allAgents: [agent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager: approvals,
        onChunk: (c) => chunks.push(c),
        onSessionId: (sid) => {
          capturedSid = sid;
        },
        registerProcess: () => {},
      });

      expect(capturedSid).toBe('thr_fresh_001');
      expect(output).toBe('Hello from thr_fresh_001');
      expect(chunks.join('')).toBe('Hello from thr_fresh_001');
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      store.close();
    }
  });

  it('keeps the selected history and never starts a blank conversation on resume failure', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id, name: 'History', provider: 'codex_app_server', command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER], sessionId: 'missing-history',
      });
      const onSessionId = vi.fn();
      await expect(runAgentAdapter({
        room, agent, allAgents: [agent], unreadMessages: [], recentMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        onChunk: () => {}, registerProcess: () => {}, onSessionId,
      })).rejects.toThrow('未启动新会话');
      expect(onSessionId).not.toHaveBeenCalled();
    } finally {
      store.close();
    }
  });

  it('resumes existing threadId and bridges server approval requests through ApprovalManager', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, (ev) => {
      if (ev.type === 'approval:created' && ev.approval.status === 'pending') {
        setTimeout(() => approvals.resolveApproval(ev.approval.id, 'approved'), 20);
      }
    });
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'approval';

    try {
      const room = seedDefaultTestRoom(store);
      const created = store.createAgent({
        roomId: room.id,
        name: 'CodexResume',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER],
      });
      const agent = store.updateAgent(created.id, { sessionId: 'thr_existing_888' })!;

      const output = await runAgentAdapter({
        room,
        agent,
        allAgents: [agent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager: approvals,
        onChunk: () => {},
        registerProcess: () => {},
      });

      expect(output).toBe('Approval=accept on thr_existing_888');
      const records = store.listApprovals(room.id);
      expect(records.some((r) => r.command.includes('rm -rf') && r.status === 'approved')).toBe(true);
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      store.close();
    }
  });

  it('steers an in-flight Codex turn live via A2AOrchestrator when a new message arrives mid-turn', async () => {
    const store = await UkihashiStore.create(null);
    let streaming = false;
    const emit = (event: UkihashiEvent) => {
      if (event.type === 'agent:stream' && event.chunk.includes('Working...')) streaming = true;
    };
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'steer';

    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id,
        name: 'CodexSteer',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER],
      });

      // Kick off first message targeting CodexSteer
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@CodexSteer 开始重构模块 A',
      });

      await vi.waitFor(() => expect(streaming).toBe(true), { timeout: 5000 });

      // Send a mid-turn correction targeting the same running CodexSteer
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@CodexSteer 别忘了顺手加上单元测试',
      });

      await vi.waitFor(() => expect(store.listMessages(room.id).some(m => m.author === 'CodexSteer')).toBe(true), { timeout: 5000 });

      const messages = store.listMessages(room.id, 0);
      const codexReplies = messages.filter((m) => m.author === 'CodexSteer');
      expect(codexReplies).toHaveLength(1);
      expect(codexReplies[0].body).toContain('别忘了顺手加上单元测试');
      expect(store.getAgent(agent.id)?.sessionId).toBe('thr_fresh_001');
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      orch.dispose();
      store.close();
    }
  });

  it('interrupts an active turn cleanly on AbortSignal', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, () => {});
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'slow';

    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id,
        name: 'CodexSlow',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER],
      });

      const ac = new AbortController();
      const promise = runAgentAdapter({
        room,
        agent,
        allAgents: [agent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager: approvals,
        signal: ac.signal,
        onChunk: () => {},
        registerProcess: () => {},
      });

      setTimeout(() => ac.abort(), 80);
      await expect(promise).rejects.toThrow('已手动停止');
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      store.close();
    }
  });

  it('maps Codex turn/plan/updated notifications into a single live in-place StepsPlanCard message', async () => {
    const store = await UkihashiStore.create(null);
    const events: string[] = [];
    const emit = (ev: { type: string }) => {
      events.push(ev.type);
    };
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'plan';

    try {
      const room = seedDefaultTestRoom(store);
      store.createAgent({
        roomId: room.id,
        name: 'CodexPlan',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', MOCK_CODEX_APP_SERVER],
      });

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@CodexPlan 帮我重构鉴权模块',
      });

      await new Promise((r) => setTimeout(r, 350));

      const planMessages = store
        .listMessages(room.id, 0)
        .filter((m) => Boolean(m.metadata?.executionPlan));
      // Updated in place -> strictly 1 plan checklist card, zero spam!
      expect(planMessages).toHaveLength(1);
      const plan = planMessages[0].metadata.executionPlan as {
        title?: string;
        steps: Array<{ title: string; status: string }>;
      };
      expect(plan.title).toBe('重构鉴权模块');
      expect(plan.steps).toEqual([
        { title: '分析现有中间件', status: 'done' },
        { title: '实现 Token 校验', status: 'done' },
        { title: '补齐单元测试', status: 'done' },
      ]);
      expect(events).toContain('message:updated');
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      store.close();
    }
  });
});
