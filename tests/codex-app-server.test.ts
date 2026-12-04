import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { runAgentAdapter } from '../src/main/a2a/adapters';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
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
  } else if (msg.method === 'thread/start') {
    threadId = 'thr_fresh_001';
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'thread/resume') {
    threadId = msg.params.threadId;
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'turn/start') {
    send({ id: msg.id, result: { turn: { id: turnId } } });
    send({ method: 'turn/started', params: { threadId, turn: { id: turnId } } });

    if (mode === 'approval') {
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
      setTimeout(() => {
        send({
          method: 'item/agentMessage/delta',
          params: { threadId, turnId, delta: 'Steered=' + steeredTexts.join('|') },
        });
        send({
          method: 'turn/completed',
          params: { threadId, turn: { id: turnId, status: 'completed' } },
        });
      }, 220);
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
  it('runs initialize -> thread/start -> turn/start with delta streaming and persists threadId', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, () => {});
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'normal';

    try {
      const room = store.listRooms()[0];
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
      const room = store.listRooms()[0];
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
    const emit = () => {};
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'steer';

    try {
      const room = store.listRooms()[0];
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

      // Wait briefly for turn/start to register activeTurnId + steerHandler
      await new Promise((r) => setTimeout(r, 80));

      // Send a mid-turn correction targeting the same running CodexSteer
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@CodexSteer 别忘了顺手加上单元测试',
      });

      // Wait for the turn to complete
      await new Promise((r) => setTimeout(r, 400));

      const messages = store.listMessages(room.id, 0);
      const codexReplies = messages.filter((m) => m.author === 'CodexSteer');
      expect(codexReplies).toHaveLength(1);
      expect(codexReplies[0].body).toContain('别忘了顺手加上单元测试');
      expect(store.getAgent(agent.id)?.sessionId).toBe('thr_fresh_001');
    } finally {
      if (prevMode === undefined) delete process.env.MOCK_CODEX_MODE;
      else process.env.MOCK_CODEX_MODE = prevMode;
      store.close();
    }
  });

  it('interrupts an active turn cleanly on AbortSignal', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, () => {});
    const prevMode = process.env.MOCK_CODEX_MODE;
    process.env.MOCK_CODEX_MODE = 'slow';

    try {
      const room = store.listRooms()[0];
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
      const room = store.listRooms()[0];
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
