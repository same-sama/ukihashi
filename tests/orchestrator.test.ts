import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { A2AOrchestrator, extractMentions } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';

describe('A2A Orchestrator & Auto Wake-Up', () => {
  it('supports peer @mention auto handoff, waitForTurn wake-up, and circuit breaker', async () => {
    const store = await UkihashiStore.create(null);
    const events: string[] = [];
    const emit = (e: { type: string }) => events.push(e.type);
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);

    try {
      const room = seedDefaultTestRoom(store);
      const agents = store.listAgents(room.id);
      const codex = agents.find((a) => a.name === 'Codex')!;
      const agy = agents.find((a) => a.name === 'Antigravity')!;

      expect(extractMentions('请 @Antigravity 审阅', agents)).toEqual(['Antigravity']);
      expect(extractMentions('请 @CodexExtra 审阅', agents)).toEqual([]);
      const namedAgent = { ...codex, name: 'Code.x+' };
      expect(extractMentions('@Code.x+ 请继续', [namedAgent])).toEqual(['Code.x+']);
      expect(extractMentions('@CodeZx 请继续', [namedAgent])).toEqual([]);

      // Antigravity waits for turn via MCP long-poll
      const waitPromise = orch.waitForTurn(room.id, agy.name, 10);
      await new Promise((r) => setTimeout(r, 20));
      expect(store.getAgent(agy.id)?.status).toBe('listening');

      // User posts @Antigravity -> wakes waiting Antigravity immediately!
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '请 @Antigravity 审阅架构并转交给 Codex。',
      });

      const woken = await waitPromise;
      expect(woken.woken).toBe(true);
      expect(woken.unreadMessages.some((m) => m.body.includes('@Antigravity'))).toBe(true);

      // Now test mock round-robin with maxAutoTurns = 2 circuit breaker
      const mockRoom = store.createRoom({
        name: 'Mock Circuit Room',
        mode: 'peer',
        peerStrategy: 'round_robin',
        maxAutoTurns: 2,
      });
      store.createAgent({ roomId: mockRoom.id, name: 'MockA', provider: 'mock', role: 'peer' });
      store.createAgent({ roomId: mockRoom.id, name: 'MockB', provider: 'mock', role: 'peer' });

      await orch.postMessageAndDispatch({
        roomId: mockRoom.id,
        author: '用户',
        authorType: 'user',
        body: '开始讨论并发安全问题',
      });

      await vi.waitFor(
        () => {
          const msgs = store.listMessages(mockRoom.id, 0);
          expect(msgs.some((m) => m.author === 'MockA')).toBe(true);
          expect(msgs.some((m) => m.author === 'MockB')).toBe(true);
        },
        { timeout: 5000, interval: 25 }
      );
      expect(codex.name).toBe('Codex');
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('supports coordinator mode task creation and Lead->Worker->Lead loop', async () => {
    const store = await UkihashiStore.create(null);
    const emit = () => {};
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);

    try {
      const room = store.createRoom({
        name: 'Coordinator Room',
        mode: 'coordinator',
        maxAutoTurns: 6,
      });
      const lead = store.createAgent({ roomId: room.id, name: 'Antigravity', role: 'lead', provider: 'mock' });
      store.createAgent({ roomId: room.id, name: 'Codex', role: 'worker', provider: 'mock' });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '请拆解任务并实现缓存模块',
      });

      await vi.waitFor(
        () => {
          const tasks = store.listTasks(room.id);
          expect(tasks.length).toBeGreaterThanOrEqual(1);
          const msgs = store.listMessages(room.id, 0);
          expect(msgs.some((m) => m.author === 'Antigravity' && m.body.includes('[DONE]'))).toBe(true);
          expect(msgs.some((m) => m.author === 'Codex')).toBe(true);
        },
        { timeout: 5000, interval: 25 }
      );
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('sender read cursor does not skip unseen messages', async () => {
    const store = await UkihashiStore.create(null);
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, () => {}),
      new ApprovalManager(store, () => {}),
      () => {}
    );
    try {
      const room = seedDefaultTestRoom(store);
      const codex = store.listAgents(room.id).find((a) => a.name === 'Codex')!;

      const msgX = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Antigravity',
        authorType: 'agent',
        body: 'Message X without mention',
      });
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Codex',
        authorType: 'agent',
        body: 'Message Y without mention',
      });

      expect(store.getAgent(codex.id)!.lastReadMessageId).toBeLessThan(msgX.id);

      const woken = await orch.waitForTurn(room.id, 'Codex', 5);
      expect(woken.woken).toBe(true);
      expect(woken.unreadMessages.some((m) => m.id === msgX.id)).toBe(true);
    } finally {
      store.close();
    }
  });

  it('supersedes stale waiters, ignores code-fenced [DONE], and avoids spurious @other wakeups', async () => {
    const store = await UkihashiStore.create(null);
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, () => {}),
      new ApprovalManager(store, () => {}),
      () => {}
    );
    try {
      const room = seedDefaultTestRoom(store);
      const agents = store.listAgents(room.id);
      const codex = agents.find((a) => a.name === 'Codex')!;
      const agy = agents.find((a) => a.name === 'Antigravity')!;

      // Markdown emphasis mentions should match, while inline code & fenced code blocks must NOT match
      expect(extractMentions('请 *@Antigravity* 和 **@Codex** 一起看一下', agents)).toEqual([
        'Codex',
        'Antigravity',
      ]);
      expect(extractMentions('请不要在行内代码 `@Antigravity` 里误触发，通知 **@Codex**', agents)).toEqual([
        'Codex',
      ]);

      // Code-fenced [DONE] should NOT falsely stop dispatch
      const staleWait = orch.waitForTurn(room.id, 'Codex', 10);
      await new Promise((r) => setTimeout(r, 15));
      // Newer waiter supersedes older waiter cleanly
      const liveWait = orch.waitForTurn(room.id, 'Codex', 10);
      const staleRes = await staleWait;
      expect(staleRes.woken).toBe(false);
      expect(staleRes.reason).toBe('superseded');
      expect(store.getAgent(codex.id)?.status).toBe('listening');

      // Message mentions @Codex and includes `[DONE]` inside a code block
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '请 **@Codex** 修复解析器，不要输出 `[DONE]` 示例：\n```\n[DONE]\n```',
      });

      const liveRes = await liveWait;
      expect(liveRes.woken).toBe(true);
      expect(liveRes.unreadMessages.some((m) => m.body.includes('@Codex'))).toBe(true);

      // Antigravity calling waitForTurn should NOT be spuriously woken by a message addressed only to @Codex
      const agyAc = new AbortController();
      const agyWait = orch.waitForTurn(room.id, 'Antigravity', 10, agyAc.signal);
      await new Promise((r) => setTimeout(r, 25));
      expect(store.getAgent(agy.id)?.status).toBe('listening');
      agyAc.abort();
      const agyRes = await agyWait;
      expect(agyRes.woken).toBe(false);
      expect(agyRes.reason).toBe('stopped');
    } finally {
      store.close();
    }
  });

  it('supports unlimited smart mode (maxAutoTurns=0), [NO_ACTION] silent exit, A<->B escalation to Lead, and Decision Gate continueRoom', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, () => {});

      const room = store.createRoom({
        name: 'Smart Lead Room',
        mode: 'coordinator',
        maxAutoTurns: 0,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Lead',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const workerA = store.createAgent({
        roomId: room.id,
        name: 'WorkerA',
        role: 'worker',
        provider: 'mcp_external',
      });
      const workerB = store.createAgent({
        roomId: room.id,
        name: 'WorkerB',
        role: 'worker',
        provider: 'mcp_external',
      });

      // 1. Worker A <-> B direct handoff works for 3 rounds, then 4th round escalates automatically to Lead!
      for (let i = 1; i <= 3; i++) {
        const sender = i % 2 === 1 ? workerA : workerB;
        const receiver = i % 2 === 1 ? workerB : workerA;
        const w = orch.waitForTurn(room.id, receiver.name, 5);
        await new Promise((r) => setTimeout(r, 15));
        await orch.postMessageAndDispatch({
          roomId: room.id,
          author: sender.name,
          authorType: 'agent',
          body: `@${receiver.name} ping round ${i}`,
        });
        const res = await w;
        expect(res.woken).toBe(true);
        expect(res.agent.name).toBe(receiver.name);
      }

      // 4th round triggers escalation to Lead instead of waking WorkerA!
      const leadWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: workerB.name,
        authorType: 'agent',
        body: `@${workerA.name} ping round 4 should escalate`,
      });
      const escalated = await leadWait;
      expect(escalated.woken).toBe(true);
      expect(escalated.agent.name).toBe(lead.name);
      expect(escalated.instructions).toContain('仲裁介入');
      expect(store.getRoom(room.id)?.status).toBe('active');

      // 2. [NO_ACTION] silently exits without waking Lead or pausing room
      const leadNoActionAc = new AbortController();
      const leadSilentWait = orch.waitForTurn(room.id, lead.name, 5, leadNoActionAc.signal);
      await new Promise((r) => setTimeout(r, 15));
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: workerA.name,
        authorType: 'agent',
        body: '收到，无需回复 [NO_ACTION]',
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(store.getAgent(lead.id)?.status).toBe('listening');
      expect(store.getRoom(room.id)?.status).toBe('active');
      leadNoActionAc.abort();
      await leadSilentWait;

      // 3a. Worker [NEED_USER] in coordinator mode routes quietly to Lead without pausing room
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: workerA.name,
        authorType: 'agent',
        body: '请确认方案 A 还是 B [NEED_USER]',
      });
      expect(store.getRoom(room.id)?.status).toBe('active');
      const leadQueuedWake = await orch.waitForTurn(room.id, lead.name, 5);
      expect(leadQueuedWake.woken).toBe(true);
      expect(leadQueuedWake.unreadMessages.some((m) => m.body.includes('方案 A 还是 B'))).toBe(true);

      // 3b. Lead [NEED_USER] pauses room as Decision Gate, and continueRoom('escalate_lead') resumes & wakes Lead
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: lead.name,
        authorType: 'agent',
        body: '已收口，请拍板方案 A 还是 B [NEED_USER]',
      });
      expect(store.getRoom(room.id)?.status).toBe('paused');

      const leadResumeWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      const cont = await orch.continueRoom(room.id, 'escalate_lead');
      expect(cont.room?.status).toBe('active');
      expect(cont.wokenAgents).toEqual([lead.name]);
      const resumed = await leadResumeWait;
      expect(resumed.woken).toBe(true);
      expect(resumed.instructions).toContain('人类交回主控');
    } finally {
      store.close();
    }
  });

  it('enforces structured Decision Gate (ukihashi_ask_user), deliverable receipts (ukihashi_submit_deliverable), and room acceptance rules', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, () => {});

      const room = store.createRoom({
        name: 'Strict QA Room',
        description: '极简 macOS 审美；改完必须跑单测；不达标直接打回返工',
        mode: 'coordinator',
        maxAutoTurns: 0,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'Qoder',
        role: 'worker',
        provider: 'mcp_external',
      });
      const reviewer = store.createAgent({
        roomId: room.id,
        name: 'Claude',
        role: 'worker',
        provider: 'mcp_external',
      });

      // 1. Rejects vague Decision Gate missing whatHappens
      expect(() =>
        orch.openDecisionGate({
          roomId: room.id,
          author: lead.name,
          summary: '图标出了两版',
          question: '选哪版？',
          options: [
            { label: '方案 A', whatHappens: '' },
            { label: '方案 B', whatHappens: '用纯白图标' },
          ],
        })
      ).toThrow(/whatHappens/);

      // 2. Opens valid structured Decision Gate -> pauses room
      const opened = orch.openDecisionGate({
        roomId: room.id,
        author: lead.name,
        summary: '图标已经做好实心版和斜纹版两套图',
        question: '正式应用图标用哪一版？',
        options: [
          {
            label: '实心白桥',
            whatHappens: '直接把实心纯白剪影替换成 App 正式图标，小尺寸下最清晰',
            tradeoff: '风格更稳重，少一点手工纹理感',
            recommended: true,
          },
          {
            label: '斜纹木刻桥',
            whatHappens: '采用带斜纹质感的桥身替换 App 图标',
            tradeoff: '大尺寸精致，小图标下细节偏碎',
          },
        ],
      });
      expect(store.getRoom(room.id)?.status).toBe('paused');
      expect((opened.message.metadata.decisionGate as { status: string }).status).toBe('pending');

      // 3. Resolve Decision Gate by clicking option -> updates gate metadata, resumes room & wakes Lead with resolution + room rules
      const leadWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      const resolved = await orch.resolveDecisionGate(room.id, opened.message.id, {
        kind: 'option',
        optionId: 'opt_1',
        note: '顺便把暗色模式也一起适配',
      });
      expect(resolved.wokenAgents).toEqual([lead.name]);
      await expect(orch.resolveDecisionGate(room.id, opened.message.id, {
        kind: 'option', optionId: 'opt_2',
      })).rejects.toThrow(/已处理/);
      expect((resolved.updatedMessage?.metadata.decisionGate as { status: string }).status).toBe('resolved');
      expect(store.getRoom(room.id)?.status).toBe('active');
      const woken = await leadWait;
      expect(woken.woken).toBe(true);
      expect(woken.instructions).toContain('DECISION GATE RESOLVED');
      expect(woken.instructions).toContain('实心白桥');
      expect(woken.instructions).toContain('极简 macOS 审美');

      // 4. Structured deliverable submission wakes Lead with mandatory verification & cross-review hint
      const leadVerifyWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      const deliv = await orch.submitDeliverable({
        roomId: room.id,
        author: worker.name,
        summary: '已替换实心白桥图标并完成构建',
        filesModified: ['public/ukihashi.png', 'src/renderer/App.tsx'],
        verification: '已跑 npm run build 通过，32px 下检查清晰无锯齿',
        knownIssues: '尚未在深色顶栏下截图确认',
      });
      expect(deliv.deliverable.filesModified).toHaveLength(2);
      const verifyWake = await leadVerifyWait;
      expect(verifyWake.woken).toBe(true);
      expect(verifyWake.instructions).toContain('强制验收提醒');
      expect(verifyWake.instructions).toContain(`@${reviewer.name}`);
      expect(verifyWake.instructions).toContain('尚未在深色顶栏下截图确认');
    } finally {
      store.close();
    }
  });

  it('supports multi-select Decision Gate and in-place ukihashi_update_steps plan checklists', async () => {
    const store = await UkihashiStore.create(null);
    const events: string[] = [];
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, (e) => {
        events.push(e.type);
      });

      const room = store.createRoom({
        name: 'Steps & Multi-Select Room',
        mode: 'coordinator',
        maxAutoTurns: 0,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
        systemPrompt: '专攻极简 macOS 前端视觉与交互细节',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      // 1. Multi-select Decision Gate resolves multiple chosen options together
      const multiGate = orch.openDecisionGate({
        roomId: room.id,
        author: lead.name,
        summary: '要同步开启哪些安全护栏？',
        question: '请选择需要开启的功能（可多选）',
        multiSelect: true,
        options: [
          { label: '多选拍板', whatHappens: '支持复选框同时选多项' },
          { label: '其他自定义', whatHappens: '在卡片里直接输入自定义意见' },
          { label: '步骤进度条', whatHappens: '原地更新任务步骤清单' },
        ],
      });
      expect((multiGate.message.metadata.decisionGate as { multiSelect?: boolean }).multiSelect).toBe(true);

      const leadWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      const multiRes = await orch.resolveDecisionGate(room.id, multiGate.message.id, {
        kind: 'option',
        optionIds: ['opt_1', 'opt_3'],
      });
      const resolvedGate = multiRes.updatedMessage?.metadata.decisionGate as {
        status: string;
        chosenOptionIds?: string[] | null;
        chosenLabel?: string | null;
      };
      expect(resolvedGate.status).toBe('resolved');
      expect(resolvedGate.chosenOptionIds).toEqual(['opt_1', 'opt_3']);
      expect(resolvedGate.chosenLabel).toBe('多选拍板 + 步骤进度条');
      const woken = await leadWait;
      expect(woken.instructions).toContain('多选拍板');
      expect(woken.instructions).toContain('步骤进度条');
      expect(woken.instructions).toContain('专攻极简 macOS 前端视觉与交互细节');

      // 2. ukihashi_update_steps creates once and updates in place without spamming messages
      const first = orch.updateExecutionPlan({
        roomId: room.id,
        author: lead.name,
        steps: [
          { title: '调研代码结构', status: 'in_progress' },
          { title: '实现核心逻辑', status: 'pending', owner: 'Codex' },
        ],
      });
      expect(first.created).toBe(true);
      const countAfterFirst = store.listMessages(room.id, 0).length;

      const second = orch.updateExecutionPlan({
        roomId: room.id,
        author: lead.name,
        steps: [
          { title: '调研代码结构', status: 'done' },
          { title: '实现核心逻辑', status: 'in_progress', owner: 'Codex' },
        ],
      });
      expect(second.created).toBe(false);
      expect(second.message.id).toBe(first.message.id);
      expect(second.plan.id).toBe(first.plan.id);
      expect(store.listMessages(room.id, 0).length).toBe(countAfterFirst);
      expect(events).toContain('message:updated');

      // 3. New user message starts a fresh plan checklist card on next updateExecutionPlan
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '开始下一轮任务',
        skipWake: true,
      });
      const third = orch.updateExecutionPlan({
        roomId: room.id,
        author: lead.name,
        steps: [{ title: '下一轮验证', status: 'in_progress' }],
      });
      expect(third.created).toBe(true);
      expect(third.message.id).not.toBe(first.message.id);
      // Verify fallback body is also kept in sync on in-place update (P2 #9)
      const thirdDone = orch.updateExecutionPlan({
        roomId: room.id,
        author: lead.name,
        steps: [{ title: '下一轮验证', status: 'done' }],
      });
      expect(thirdDone.message.body).toContain('1/1 steps');
      expect(thirdDone.message.body).toContain('- [x] 下一轮验证');
    } finally {
      store.close();
    }
  });

  it('keeps stopped rooms locked on user remarks, queues offline task dispatches until claimed, and closes Decision Gate on chat reply', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, () => {});

      const room = store.createRoom({
        name: 'Audit Regression Room',
        mode: 'peer',
        maxAutoTurns: 0,
      });
      const codex = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'peer',
        provider: 'mcp_external',
      });

      // P1 #4 + Edge Case: Multiple queued tasks for same agent must NOT all flip to in_progress on an unrelated reply
      const oldMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '旧讨论话题：先记一下背景',
        skipWake: true,
      });
      const task1 = store.createTask({
        roomId: room.id,
        title: '核对发布说明',
        assignedAgentId: codex.id,
        createdBy: '用户',
      });
      const task2 = store.createTask({
        roomId: room.id,
        title: '补跑回归截图',
        assignedAgentId: codex.id,
        createdBy: '用户',
      });
      const d1 = await orch.dispatchTask(room.id, task1.id, codex.id);
      const d2 = await orch.dispatchTask(room.id, task2.id, codex.id);
      expect(d1.woken).toBe(false);
      expect(d1.task.status).toBe('queued');
      expect(d2.task.status).toBe('queued');

      // Replying to the older unrelated discussion must leave BOTH queued tasks untouched!
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: codex.name,
        authorType: 'agent',
        body: '收到旧讨论的背景说明 [NO_ACTION]',
        replyTo: oldMsg.id,
      });
      expect(store.listTasks(room.id).find((t) => t.id === task1.id)?.status).toBe('queued');
      expect(store.listTasks(room.id).find((t) => t.id === task2.id)?.status).toBe('queued');

      // Replying specifically to task1's dispatch promotes ONLY task1, leaving task2 still 'queued'
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: codex.name,
        authorType: 'agent',
        body: '我先认领核对发布说明 [NO_ACTION]',
        replyTo: d1.message.id,
      });
      expect(store.listTasks(room.id).find((t) => t.id === task1.id)?.status).toBe('in_progress');
      expect(store.listTasks(room.id).find((t) => t.id === task2.id)?.status).toBe('queued');

      // Once Codex connects and receives unread dispatch d2 via waitForTurn, task2 promotes to 'in_progress'
      const wokenOnReconnect = await orch.waitForTurn(room.id, codex.name, 5);
      expect(wokenOnReconnect.woken).toBe(true);
      expect(store.listTasks(room.id).find((t) => t.id === task2.id)?.status).toBe('in_progress');

      // P2 #7: Replying in chat while a Decision Gate is pending resolves & closes the card
      const openedGate = orch.openDecisionGate({
        roomId: room.id,
        author: codex.name,
        summary: '发布说明有两种版本',
        question: '这次要交哪一版？',
        options: [
          { label: '摘要版', whatHappens: '输出一段发布摘要' },
          { label: '完整版', whatHappens: '列出逐项改动' },
        ],
      });
      expect(store.getRoom(room.id)?.status).toBe('paused');

      const codexGateWait = orch.waitForTurn(room.id, codex.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '交摘要版，按这个选择继续。',
      });
      const updatedGateMsg = store.getMessage(openedGate.message.id)!;
      const gateState = updatedGateMsg.metadata.decisionGate as {
        status: string;
        resolutionText?: string | null;
      };
      expect(gateState.status).toBe('resolved');
      expect(gateState.resolutionText).toBe('交摘要版，按这个选择继续。');
      expect(store.getRoom(room.id)?.status).toBe('active');
      const gateWake = await codexGateWait;
      expect(gateWake.woken).toBe(true);
      expect(gateWake.instructions).toContain('DECISION GATE RESOLVED');

      // P1 #5: Emergency stop MUST remain 'stopped' on both plain remarks and @mentions until explicit resume
      orch.emergencyStopRoom(room.id);
      expect(store.getRoom(room.id)?.status).toBe('stopped');

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '补充一条备注，等我确认再继续。',
      });
      expect(store.getRoom(room.id)?.status).toBe('stopped');

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@Codex 也先别动，等我点恢复。',
      });
      expect(store.getRoom(room.id)?.status).toBe('stopped');

      const resumed = await orch.continueRoom(room.id, 'resume');
      expect(resumed.room?.status).toBe('active');

      // P2 #3: Explicitly replying to a normal non-gate message while multiple Decision Gates are pending
      // must NOT close any Decision Gate or resume the room!
      const typoMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '旧排版建议：先记一下字体大小',
        skipWake: true,
      });
      const gateA = orch.openDecisionGate({
        roomId: room.id,
        author: codex.name,
        summary: '颜色方案二选一',
        question: '主题色用深蓝还是深灰？',
        options: [
          { label: '深蓝', whatHappens: '切换为深蓝强调色' },
          { label: '深灰', whatHappens: '保持中性深灰' },
        ],
      });
      const gateB = orch.openDecisionGate({
        roomId: room.id,
        author: codex.name,
        summary: '发布节奏二选一',
        question: '今晚发 beta 还是明天发正式版？',
        options: [
          { label: '今晚 beta', whatHappens: '立即打包测试版' },
          { label: '明天正式版', whatHappens: '复测后再发正式版' },
        ],
      });
      expect(store.getRoom(room.id)?.status).toBe('paused');

      // Reply explicitly to the unrelated typography message -> BOTH gates stay pending, room stays paused!
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '字体放大一点',
        replyTo: typoMsg.id,
      });
      expect((store.getMessage(gateA.message.id)?.metadata.decisionGate as { status: string }).status).toBe('pending');
      expect((store.getMessage(gateB.message.id)?.metadata.decisionGate as { status: string }).status).toBe('pending');
      expect(store.getRoom(room.id)?.status).toBe('paused');

      // P1 #1 & P2 #5: While emergency-stopped, submitting an old Decision Gate MUST be rejected without waking,
      // and claiming queued tasks while stopped MUST be a no-op!
      const taskWhileStopped = store.createTask({
        roomId: room.id,
        title: '急停前挂起任务',
        assignedAgentId: codex.id,
        createdBy: '用户',
      });
      store.updateTask(taskWhileStopped.id, { status: 'queued' });
      orch.emergencyStopRoom(room.id);
      expect(store.getRoom(room.id)?.status).toBe('stopped');

      await expect(
        orch.resolveDecisionGate(room.id, gateA.message.id, { kind: 'option', optionId: 'opt_1' })
      ).rejects.toThrow(/急停/);
      expect(store.getRoom(room.id)?.status).toBe('stopped');
      expect((store.getMessage(gateA.message.id)?.metadata.decisionGate as { status: string }).status).toBe('pending');

      // Attempting to claim queued task while stopped must keep it 'queued'
      expect(orch.claimQueuedTasksForAgent(room.id, codex.id, [taskWhileStopped.id])).toBe(0);
      expect(store.listTasks(room.id).find((t) => t.id === taskWhileStopped.id)?.status).toBe('queued');
    } finally {
      store.close();
    }
  });

  it('locks deliverables to bound plain folder and skips noisy Git worktree errors', async () => {
    const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-plain-ws-'));
    const store = await UkihashiStore.create(null);
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, () => {});

      const room = store.createRoom({
        name: 'Plain Workspace Room',
        repoPath: plainDir,
        autoWorktree: true,
        mode: 'peer',
      });
      const codex = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'peer',
        provider: 'mcp_external',
      });

      const waitPromise = orch.waitForTurn(room.id, codex.name, 5);
      await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, codex.name)).toBe(true), {
        interval: 10,
        timeout: 4000,
      });

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@Codex 创建一份设计思路的md',
      });

      const woken = await waitPromise;
      expect(woken.woken).toBe(true);
      expect(woken.workspace?.yourWorkDir).toBe(plainDir);
      expect(woken.instructions).toContain(`必须直接保存在 ${plainDir} 内`);
      expect(woken.instructions).toContain('严禁把新文件写入 ~/.ukihashi 隐藏目录');

      // Must NOT spam "准备 Git Worktree 失败" for a plain non-Git directory
      const messages = store.listMessages(room.id);
      expect(messages.some((m) => m.body.includes('准备 Git Worktree 失败'))).toBe(false);
    } finally {
      store.close();
      fs.rmSync(plainDir, { recursive: true, force: true });
    }
  });

  it('routes worker openDecisionGate to Lead (online wake & offline quiet queue) and supports escalate_lead on legacy worker gates', async () => {
    const store = await UkihashiStore.create(null);
    const events: unknown[] = [];
    try {
      const worktreeManager = new WorktreeManager(store, () => {});
      const approvalManager = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, worktreeManager, approvalManager, (e) =>
        events.push(e)
      );

      const room = store.createRoom({
        name: 'Coordinator Guard Room',
        mode: 'coordinator',
        maxAutoTurns: 0,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'Qoder',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      // 1. Offline Lead: worker openDecisionGate does NOT pause room or create pending decisionGate card
      const offlineResult = orch.openDecisionGate({
        roomId: room.id,
        author: worker.name,
        summary: '图标粗拱主体已出稿',
        question: '能不能定为浮桥图标形状？',
        options: [
          { label: '定稿', whatHappens: '直接导出各尺寸图标' },
          { label: '返工', whatHappens: '继续修整白缝' },
        ],
      });
      expect(offlineResult.escalatedToLead).toBe(true);
      expect(offlineResult.leadAgentName).toBe('Antigravity');
      expect(offlineResult.leadOnline).toBe(false);
      expect(store.getRoom(room.id)?.status).toBe('active');
      expect(offlineResult.message.metadata.decisionGate).toBeUndefined();
      expect(offlineResult.message.metadata.escalatedToLead).toBe(true);
      expect(offlineResult.message.body).toContain('@Antigravity');

      // When Lead later comes online via waitForTurn, it immediately picks up the unread escalation
      const catchUp = await orch.waitForTurn(room.id, lead.name, 5);
      expect(catchUp.woken).toBe(true);
      expect(catchUp.unreadMessages.some((m) => m.id === offlineResult.message.id)).toBe(true);

      // 2. Online Lead: worker openDecisionGate wakes Lead immediately while room remains active
      const liveWait = orch.waitForTurn(room.id, lead.name, 5);
      await new Promise((r) => setTimeout(r, 15));
      const onlineResult = orch.openDecisionGate({
        roomId: room.id,
        author: worker.name,
        summary: '导出格式确认',
        question: '是否同时输出 icns 和 png？',
        options: [
          { label: '都要', whatHappens: '同时生成两种格式' },
          { label: '只要 icns', whatHappens: '仅更新 macOS 图标' },
        ],
      });
      expect(onlineResult.escalatedToLead).toBe(true);
      expect(onlineResult.leadOnline).toBe(true);
      expect(store.getRoom(room.id)?.status).toBe('active');
      const liveWake = await liveWait;
      expect(liveWake.woken).toBe(true);
      expect(liveWake.unreadMessages.some((m) => m.id === onlineResult.message.id)).toBe(true);

      // 3. Historical legacy pending worker gate: resolveDecisionGate({ kind: 'escalate_lead' }) clears & resumes
      const legacyGateMsg = store.createMessage({
        roomId: room.id,
        author: worker.name,
        authorType: 'agent',
        body: '【历史遗留拍板卡】返工稿 K 能不能定稿？',
        metadata: {
          decisionGate: {
            id: 'gate_legacy_1',
            author: worker.name,
            summary: '返工稿 K',
            question: '能不能定为浮桥图标形状？',
            options: [
              { id: 'opt_1', label: '可以', whatHappens: '直接定稿' },
              { id: 'opt_2', label: '不行', whatHappens: '继续改' },
            ],
            status: 'pending',
          },
        },
      });
      store.updateRoom(room.id, { status: 'paused' });

      // Lead is offline right now -> should resolve gate, resume room, queue to Lead cleanly (wokenAgents = [])
      const escalated = await orch.resolveDecisionGate(room.id, legacyGateMsg.id, {
        kind: 'escalate_lead',
      });
      expect(store.getRoom(room.id)?.status).toBe('active');
      const updatedGate = store.getMessage(legacyGateMsg.id)?.metadata.decisionGate as {
        status: string;
        chosenLabel?: string;
      };
      expect(updatedGate.status).toBe('resolved');
      expect(updatedGate.chosenLabel).toContain('Antigravity');
      expect(escalated.replyMessage?.body).toContain('@Antigravity');
      expect(escalated.wokenAgents).toEqual([]);
      const laterLead = await orch.waitForTurn(room.id, lead.name, 5);
      expect(laterLead.woken).toBe(true);
      expect(
        laterLead.unreadMessages.some((m) => m.id === escalated.replyMessage?.id)
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it.each(['dispose', 'close'] as const)('cancels wake and listener setup when %s happens during the Git check', async (shutdown) => {
    const store = await UkihashiStore.create(null);
    const emit = vi.fn();
    const worktrees = new WorktreeManager(store, emit);
    const orch = new A2AOrchestrator(store, worktrees, new ApprovalManager(store, emit), emit);
    let finishGit!: () => void;
    const gitPending = new Promise<void>((resolve) => { finishGit = resolve; });
    const check = vi.spyOn(worktrees, 'validateGitRepo').mockImplementation(async (root) => {
      await gitPending;
      return { valid: false, root, baseBranch: 'main' };
    });

    try {
      const room = store.createRoom({ name: 'Slow Git', repoPath: os.tmpdir(), autoWorktree: true });
      const agent = store.createAgent({ roomId: room.id, name: 'External', provider: 'mcp_external' });
      const wake = orch.wakeAgent(room, agent, 'message');
      const listen = orch.waitForTurn(room.id, agent.name, 1);
      expect(check).toHaveBeenCalledTimes(2);
      if (shutdown === 'dispose') orch.dispose();
      else store.close();
      emit.mockClear();
      finishGit();

      const [woken, listener] = await Promise.all([wake, listen]);
      expect(woken).toBe(false);
      expect(listener).toMatchObject({ woken: false, reason: 'stopped' });
      expect(orch.isAgentWaiting(room.id, agent.name)).toBe(false);
      expect(emit).not.toHaveBeenCalled();
    } finally {
      finishGit();
      orch.dispose();
      store.close();
    }
  });
});
