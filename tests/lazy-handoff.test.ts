import { describe, expect, it, vi } from 'vitest';
import * as adapters from '../src/main/a2a/adapters';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { buildHandoffPack, truncateAtBoundary } from '../src/main/mcp/handoff';
import { buildNativeLeadKit } from '../src/main/mcp/lead-rules';
import { isToolAllowedForPairingScope } from '../src/main/mcp/pairing';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { normalizeHookPayload } from '../src/mcp/hook-probe';
import { buildChatTimeline } from '../src/renderer/utils/timeline';
import type { DiscoveredAgent, Message } from '../src/shared/types';

async function createTestHarness() {
  const store = await UkihashiStore.create(null);
  let server!: LocalServer;
  const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => {
    server?.pushEvent(ev);
  };
  const wt = new WorktreeManager(store, emit);
  const appr = new ApprovalManager(store, emit);
  const orch = new A2AOrchestrator(store, wt, appr, emit);
  server = new LocalServer({
    store,
    orchestrator: orch,
    worktreeManager: wt,
    approvalManager: appr,
    emitEvent: emit,
  });
  return { store, wt, appr, orch, server };
}

describe('Lazy Lead & Provider Handoff', () => {
  it('folds A -> B -> C crown drags into a single A -> C handoff only when C runs', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'CrownFold', mode: 'coordinator' });
      const a = store.createAgent({ roomId: room.id, name: 'Alice', role: 'lead', provider: 'mcp_external' });
      const b = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'mcp_external' });
      const c = store.createAgent({ roomId: room.id, name: 'Carol', role: 'worker', provider: 'mcp_external' });
      store.updateRoom(room.id, { leadAgentId: a.id });

      // Give Alice substantive work
      store.createMessage({ roomId: room.id, author: 'You', authorType: 'user', body: '设计登录流程' });
      store.createMessage({ roomId: room.id, author: 'Alice', authorType: 'agent', body: '已完成 OAuth 草案和表结构设计' });

      const agents = store.listAgents(room.id);
      // Drag A -> B (no message sent)
      store.updateRoom(room.id, { mode: 'coordinator', leadAgentId: b.id });
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'coordinator',
        nextLeadAgentId: b.id,
        agents,
      });
      // Drag B -> C (no message sent)
      store.updateRoom(room.id, { mode: 'coordinator', leadAgentId: c.id });
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: b.id,
        nextMode: 'coordinator',
        nextLeadAgentId: c.id,
        agents,
      });

      // Zero dividers and zero handoff packs before any turn runs
      expect(server.handoffs.list(room.id)).toHaveLength(0);
      expect(
        store.listMessages(room.id, 0).filter((m) => m.metadata?.noticeType === 'handoff_switch')
      ).toHaveLength(0);
      expect(orch.getPendingLeadHandoff(room.id)?.fromAgentName).toBe('Alice');

      // Non-lead worker Bob running must NOT steal Alice -> Carol pending handoff
      const updatedRoom = store.getRoom(room.id)!;
      const bobRes = await orch.consumePendingHandoffForAgent(updatedRoom, b);
      expect(bobRes.packs).toHaveLength(0);
      expect(orch.getPendingLeadHandoff(room.id)?.fromAgentName).toBe('Alice');

      // Now Carol waits and receives next user message -> triggers A -> C once
      const waitPromise = orch.waitForTurn(room.id, 'Carol', 5);
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'You',
        authorType: 'user',
        body: '继续实现 token 刷新',
      });
      const payload = await waitPromise;

      expect(payload.woken).toBe(true);
      expect(payload.handoffPacks).toHaveLength(1);
      expect(payload.handoffPacks![0].fromAgent).toBe('Alice');
      expect(payload.handoffPacks![0].toAgent).toBe('Carol');
      expect(payload.instructions).toContain('自动上下文交接');
      expect(payload.instructions).toContain('Alice');
      expect(payload.instructions).toContain('OAuth 草案');

      // Saved in registry & exactly 1 divider posted
      expect(server.handoffs.list(room.id)).toHaveLength(1);
      const dividers = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'handoff_switch');
      expect(dividers).toHaveLength(1);
      expect(dividers[0].metadata?.handoffKind).toBe('lead');
      expect(dividers[0].body).toContain('Alice');
      expect(dividers[0].body).toContain('Carol');
      expect(orch.getPendingLeadHandoff(room.id)).toBeNull();
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('cancels pending handoff when dragging A -> B -> A or A -> peer -> A, and preserves origin across A -> peer -> C', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'CrownCancel', mode: 'coordinator' });
      const a = store.createAgent({ roomId: room.id, name: 'Alice', role: 'lead', provider: 'mcp_external' });
      const b = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'mcp_external' });
      const c = store.createAgent({ roomId: room.id, name: 'Carol', role: 'worker', provider: 'mcp_external' });
      const agents = [a, b, c];

      // A -> B -> A cancels
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'coordinator',
        nextLeadAgentId: b.id,
        agents,
      });
      expect(orch.getPendingLeadHandoff(room.id)?.fromAgentId).toBe(a.id);

      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: b.id,
        nextMode: 'coordinator',
        nextLeadAgentId: a.id,
        agents,
      });
      expect(orch.getPendingLeadHandoff(room.id)).toBeNull();

      // A -> peer -> A cancels
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'peer',
        nextLeadAgentId: null,
        agents,
      });
      expect(orch.getPendingLeadHandoff(room.id)?.fromAgentId).toBe(a.id);

      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'peer',
        prevLeadAgentId: null,
        nextMode: 'coordinator',
        nextLeadAgentId: a.id,
        agents,
      });
      expect(orch.getPendingLeadHandoff(room.id)).toBeNull();

      // A -> peer -> C keeps origin A
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'peer',
        nextLeadAgentId: null,
        agents,
      });
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'peer',
        prevLeadAgentId: null,
        nextMode: 'coordinator',
        nextLeadAgentId: c.id,
        agents,
      });
      expect(orch.getPendingLeadHandoff(room.id)?.fromAgentName).toBe('Alice');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('skips creating empty handoff packs when prior lead has no messages or active tasks', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'FreshRoom', mode: 'coordinator' });
      const a = store.createAgent({ roomId: room.id, name: 'Alice', role: 'lead', provider: 'mcp_external' });
      const b = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'mcp_external' });
      store.updateRoom(room.id, { mode: 'coordinator', leadAgentId: b.id });
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'coordinator',
        nextLeadAgentId: b.id,
        agents: [a, b],
      });

      store.createMessage({ roomId: room.id, author: 'You', authorType: 'user', body: '第一句话' });
      const consumed = await orch.consumePendingHandoffForAgent(store.getRoom(room.id)!, b);
      expect(consumed.packs).toHaveLength(0);
      expect(consumed.prelude).toBe('');
      expect(orch.getPendingLeadHandoff(room.id)).toBeNull();
      expect(
        store.listMessages(room.id, 0).filter((m) => m.metadata?.noticeType === 'handoff_switch')
      ).toHaveLength(0);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('supports coordinator -> peer mode handoff once on the first non-origin peer turn', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'CoordToPeer', mode: 'coordinator' });
      const a = store.createAgent({ roomId: room.id, name: 'Alice', role: 'lead', provider: 'mock' });
      const b = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'mock' });
      store.createMessage({ roomId: room.id, author: 'Alice', authorType: 'agent', body: '主控已完成接口定义' });

      store.updateRoom(room.id, { mode: 'peer', leadAgentId: null });
      orch.recordRoomLeadershipChange({
        roomId: room.id,
        prevMode: 'coordinator',
        prevLeadAgentId: a.id,
        nextMode: 'peer',
        nextLeadAgentId: null,
        agents: [a, b],
      });

      const first = await orch.consumePendingHandoffForAgent(store.getRoom(room.id)!, b);
      expect(first.packs).toHaveLength(1);
      expect(first.prelude).toContain('接口定义');
      const dividers = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'handoff_switch');
      expect(dividers).toHaveLength(1);
      expect(dividers[0].metadata?.handoffKind).toBe('mode');

      // Second call is a no-op
      const second = await orch.consumePendingHandoffForAgent(store.getRoom(room.id)!, b);
      expect(second.packs).toHaveLength(0);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('restores original sessionId when toggling provider back before a turn, and clears + injects handoff when running on new provider', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'HotSwitch', mode: 'coordinator' });
      const ag = store.createAgent({
        roomId: room.id,
        name: 'Lead',
        role: 'lead',
        provider: 'claude_cli',
        model: 'claude-sonnet',
        sessionId: 'claude_sess_123',
      });
      store.createMessage({ roomId: room.id, author: 'Lead', authorType: 'agent', body: '已修复路由竞态问题' });

      // Claude -> Codex -> Antigravity -> Claude restores original session
      const r1 = orch.recordAgentProviderChange({
        agentId: ag.id,
        roomId: room.id,
        prevProvider: 'claude_cli',
        prevModel: 'claude-sonnet',
        prevSessionId: 'claude_sess_123',
        nextProvider: 'codex_app_server',
      });
      expect(r1.cancelled).toBe(false);

      const r2 = orch.recordAgentProviderChange({
        agentId: ag.id,
        roomId: room.id,
        prevProvider: 'codex_app_server',
        prevModel: '',
        prevSessionId: null,
        nextProvider: 'antigravity_cli',
      });
      expect(r2.cancelled).toBe(false);

      const r3 = orch.recordAgentProviderChange({
        agentId: ag.id,
        roomId: room.id,
        prevProvider: 'antigravity_cli',
        prevModel: '',
        prevSessionId: null,
        nextProvider: 'claude_cli',
      });
      expect(r3.cancelled).toBe(true);
      expect(r3.restoredSessionId).toBe('claude_sess_123');
      expect(orch.getPendingProviderHandoff(ag.id)).toBeNull();

      // Now switch Claude -> Codex and actually consume a turn (even with stale sessionId still attached)
      orch.recordAgentProviderChange({
        agentId: ag.id,
        roomId: room.id,
        prevProvider: 'claude_cli',
        prevModel: 'claude-sonnet',
        prevSessionId: 'claude_sess_123',
        nextProvider: 'codex_app_server',
      });
      const switched = store.updateAgent(ag.id, { provider: 'codex_app_server', sessionId: 'claude_sess_123' })!;
      const consumed = await orch.consumePendingHandoffForAgent(room, switched);

      expect(consumed.agent.sessionId).toBeNull();
      expect(store.getAgent(ag.id)?.sessionId).toBeNull();
      expect(consumed.packs).toHaveLength(1);
      expect(consumed.prelude).toContain('Claude Code → Codex');
      expect(consumed.prelude).toContain('路由竞态');

      const dividers = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'handoff_switch');
      expect(dividers).toHaveLength(1);
      expect(dividers[0].metadata?.handoffKind).toBe('provider');

      // One-shot consumption
      const again = await orch.consumePendingHandoffForAgent(room, consumed.agent);
      expect(again.packs).toHaveLength(0);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Handoff Prompt Rules, Instruction-Only Delegation & Timeline Divider', () => {
  it('documents ukihashi_handoff across ukihashi_join (peer/lead/worker), buildAgentPrompt, and lead-rules', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const coordRoom = store.createRoom({ name: 'Coord', mode: 'coordinator' });
      const lead = store.createAgent({ roomId: coordRoom.id, name: 'Lead', role: 'lead', provider: 'mcp_external' });
      store.createAgent({ roomId: coordRoom.id, name: 'Worker', role: 'worker', provider: 'mcp_external' });
      store.updateRoom(coordRoom.id, { leadAgentId: lead.id });

      const peerRoom = store.createRoom({ name: 'Peer', mode: 'peer' });
      store.createAgent({ roomId: peerRoom.id, name: 'P1', role: 'peer', provider: 'mcp_external' });

      const asProtocolText = (p: unknown) => (Array.isArray(p) ? p.join('\n') : String(p ?? ''));
      const leadJoin = (await server.handleToolCall('ukihashi_join', {
        roomId: coordRoom.id,
        sessionTicket: server.issueSessionTicket(coordRoom.id, lead.id, false),
        agentName: 'Lead',
      })) as { protocol: string | string[] };
      const workerJoin = (await server.handleToolCall('ukihashi_join', {
        roomId: coordRoom.id,
        agentName: 'Worker',
      })) as { protocol: string | string[] };
      const peerJoin = (await server.handleToolCall('ukihashi_join', {
        roomId: peerRoom.id,
        agentName: 'P1',
      })) as { protocol: string | string[] };

      expect(asProtocolText(leadJoin.protocol)).toContain('ukihashi_handoff');
      expect(asProtocolText(workerJoin.protocol)).toContain('ukihashi_handoff');
      expect(asProtocolText(peerJoin.protocol)).toContain('ukihashi_handoff');

      const kit = buildNativeLeadKit({ room: coordRoom, members: [] });
      expect(kit.quickPrompt).toContain('ukihashi_handoff');
      expect(kit.rulesMarkdown).toContain('ukihashi_handoff');
      expect(kit.rulesMarkdown).toContain('includeRecentContext');

      const rendered = adapters.buildAgentPrompt({
        room: coordRoom,
        agent: lead,
        allAgents: store.listAgents(coordRoom.id),
        unreadMessages: [],
        recentMessages: [],
        handoffPrelude: '交接摘要：继续完善测试',
        worktreePath: '/tmp/wt',
        approvalManager: {} as ApprovalManager,
        onChunk: () => {},
        registerProcess: () => {},
      });
      expect(rendered).toContain('[自动上下文交接');
      expect(rendered).toContain('交接摘要：继续完善测试');
      expect(rendered).not.toContain('[近期上下文]');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('defaults consultAgents (ukihashi_ask_agent) to instruction-only unless includeRecentContext is true', async () => {
    const { store, orch, server } = await createTestHarness();
    const capturedRecentLens: number[] = [];
    const spy = vi.spyOn(adapters, 'runAgentAdapter').mockImplementation(async (ctx) => {
      capturedRecentLens.push(ctx.recentMessages.length);
      return 'done';
    });
    try {
      const room = store.createRoom({ name: 'Consult', mode: 'coordinator' });
      store.createAgent({ roomId: room.id, name: 'Worker', role: 'worker', provider: 'mock' });
      store.createMessage({ roomId: room.id, author: 'You', authorType: 'user', body: '旧对话 1' });
      store.createMessage({ roomId: room.id, author: 'Lead', authorType: 'agent', body: '旧对话 2' });

      await server.handleToolCall('ukihashi_ask_agent', {
        roomId: room.id,
        agentName: 'Worker',
        message: '只检查 auth.ts',
      });
      await server.handleToolCall('ukihashi_ask_agent', {
        roomId: room.id,
        agentName: 'Worker',
        message: '带上下文再检查',
        includeRecentContext: true,
      });

      expect(capturedRecentLens).toEqual([0, expect.any(Number)]);
      expect(capturedRecentLens[1]).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('keeps lead/mode handoff dividers and lead provider dividers visible in coordinator pure-lead timeline', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'TL', mode: 'coordinator' });
      const lead = store.createAgent({ roomId: room.id, name: 'Carol', role: 'lead', provider: 'codex_app_server' });
      const worker = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'claude_cli' });
      const updatedRoom = store.updateRoom(room.id, { leadAgentId: lead.id })!;

      const messages: Message[] = [
        store.createMessage({ roomId: room.id, author: 'Ukihashi', authorType: 'system', body: '普通系统消息 1' }),
        store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: '主控已从 Bob 移交至 Carol · 已交接上下文',
          metadata: { noticeType: 'handoff_switch', handoffKind: 'lead', fromAgent: 'Bob', toAgent: 'Carol' },
        }),
        store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: 'Carol 引擎已切换：Claude Code → Codex · 已交接上下文',
          metadata: { noticeType: 'handoff_switch', handoffKind: 'provider', agentId: lead.id, agentName: lead.name },
        }),
        store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: 'Bob 引擎已切换：Codex → Claude Code · 已交接上下文',
          metadata: { noticeType: 'handoff_switch', handoffKind: 'provider', agentId: worker.id, agentName: worker.name },
        }),
      ];

      const result = buildChatTimeline({
        messages,
        room: updatedRoom,
        agents: [lead, worker],
        viewMode: 'mainline',
      });

      const shownSystemBodies = result.items
        .filter((item): item is { kind: 'message'; message: Message } => item.kind === 'message')
        .map((item) => item.message.body);

      expect(shownSystemBodies).toContain('主控已从 Bob 移交至 Carol · 已交接上下文');
      expect(shownSystemBodies).toContain('Carol 引擎已切换：Claude Code → Codex · 已交接上下文');
      expect(shownSystemBodies).not.toContain('Bob 引擎已切换：Codex → Claude Code · 已交接上下文');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Budgeted Handoff Pack (T3 Code-style Head + Tail & Sentence Boundaries)', () => {
  it('truncates at sentence boundaries and never leaves unclosed inline backticks', () => {
    const sample =
      '第一句定义深色主题变量并完成明暗双主题切换。第二句补充了浅色变量 `#ffffff / #f7f8fa / #e5e7eb / #111214` 的完整映射与对比度验收。';
    const cutSentence = truncateAtBoundary(sample, 40);
    expect(cutSentence.truncated).toBe(true);
    expect(cutSentence.text).toBe('第一句定义深色主题变量并完成明暗双主题切换。');
    expect(cutSentence.text.endsWith('。…')).toBe(false);

    const codeSample =
      '在 index.css 中定义了统一变量，包含浅色 `#ffffff / #f7f8fa / #eef0f3 / #d0d5dd / #111214` 与主按钮样式';
    const cutCode = truncateAtBoundary(codeSample, 36);
    expect(cutCode.truncated).toBe(true);
    const backtickCount = (cutCode.text.match(/`/g) ?? []).length;
    expect(backtickCount % 2).toBe(0);
  });

  it('preserves full ~350-char recent messages without 180-char cutoff, highlights pending @mentions, and avoids old-phase summary', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Frontend', mode: 'peer' });
      store.createAgent({ roomId: room.id, name: 'Antigravity', role: 'peer', provider: 'mcp_external' });
      store.createAgent({ roomId: room.id, name: 'Codex', role: 'peer', provider: 'mcp_external' });
      store.createAgent({ roomId: room.id, name: 'Qoder', role: 'peer', provider: 'mcp_external' });

      store.createMessage({ roomId: room.id, author: 'You', authorType: 'user', body: '重构桌面端前端并完成新图标定稿。' });
      const oldAgyBody =
        '前端改造已完成并通过校验与构建！在 `src/renderer/index.css` 中定义了 `--ag-*` 中性变量（深色 `#111214 / #16171a`、浅色 `#ffffff / #f7f8fa`、克制的点缀蓝与单色主按钮），并补齐了侧边栏与聊天区的视觉对齐与对比度自检。'.repeat(2);
      const mOldAgy = store.createMessage({
        roomId: room.id,
        author: 'Antigravity',
        authorType: 'agent',
        body: oldAgyBody,
      });
      const mCodex = store.createMessage({
        roomId: room.id,
        author: 'Codex',
        authorType: 'agent',
        body: '@Antigravity ChatPane 501/542 行仍直接显示 msg.id，请改为普通消息连续显示序号，系统提示不展示楼层，并落实成员状态视觉区分。',
        mentions: ['Antigravity'],
      });
      const mQoder = store.createMessage({
        roomId: room.id,
        author: 'Qoder',
        authorType: 'agent',
        body: '@Antigravity 已完成第三轮 I/J 两稿图标并提交 deliverable：I 为斜向短跨宽跨空，J 为同桥面配粗浅悬链与短桥肩。自检结论：J 桥自读最强但 16px 下悬链略细，建议微调线宽后定稿。',
        mentions: ['Antigravity'],
      });

      const pack = buildHandoffPack({
        room,
        agents: store.listAgents(room.id),
        tasks: [],
        messages: store.listMessages(room.id, 0),
        fromAgent: 'Antigravity',
        toAgent: 'Claude',
        priorHandoff: {
          id: 'ho_prev_01',
          fromAgent: 'Codex',
          toAgent: 'Antigravity',
          summary: '完成后端 API 联调',
          createdAt: new Date().toISOString(),
        },
      });

      // Full text kept under default 8000-char budget
      expect(pack.promptText).toContain('建议微调线宽后定稿。');
      expect(pack.promptText).toContain('浅色 `#ffffff / #f7f8fa`');
      expect(pack.recentConclusions.every((c) => !c.truncated)).toBe(true);

      // Phase-aware summary & nextSteps prioritize unaddressed inbound messages
      expect(pack.summary).toContain('待响应');
      expect(pack.summary).toContain(`#${mQoder.id}`);
      expect(pack.summary).toContain(`#${mOldAgy.id}`);
      expect(pack.nextSteps.some((s) => s.includes(`#${mQoder.id}`))).toBe(true);
      expect(pack.nextSteps.some((s) => s.includes(`#${mCodex.id}`))).toBe(true);

      // Head goal + prior handoff lineage + message IDs present
      expect(pack.promptText).toContain('初始目标');
      expect(pack.promptText).toContain('重构桌面端前端并完成新图标定稿');
      expect(pack.promptText).toContain('ho_prev_01');
      expect(pack.omittedMessageCount).toBe(0);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('drops older middle messages first under tight maxChars, deduplicates verbatim summary, and collapses huge code blocks', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Budget', mode: 'peer' });
      store.createAgent({ roomId: room.id, name: 'Alice', role: 'peer', provider: 'mock' });

      store.createMessage({ roomId: room.id, author: 'You', authorType: 'user', body: '初始需求：迁移 SQLite 存储层。' });
      for (let i = 1; i <= 8; i += 1) {
        store.createMessage({
          roomId: room.id,
          author: 'Alice',
          authorType: 'agent',
          body: `第 ${i} 轮进展记录：${'完成表结构索引检查与迁移脚本回归测试。'.repeat(12)}`,
        });
      }
      const hugeCode = `\`\`\`ts\n${'const line = 42;\n'.repeat(40)}\`\`\``;
      const latest = store.createMessage({
        roomId: room.id,
        author: 'Alice',
        authorType: 'agent',
        body: `最新收尾进展：全部迁移验证通过。\n${hugeCode}`,
      });

      const tight = buildHandoffPack({
        room,
        agents: store.listAgents(room.id),
        tasks: [],
        messages: store.listMessages(room.id, 0),
        fromAgent: 'Alice',
        maxChars: 1400,
      });

      expect(tight.promptText).toContain('初始需求：迁移 SQLite 存储层');
      expect(tight.promptText).toContain('全部迁移验证通过');
      expect(tight.promptText).toContain('代码片段，共');
      expect(tight.omittedMessageCount).toBeGreaterThan(0);
      expect(tight.promptText).toContain('ukihashi_read_messages');
      // Verbatim short summary source (`latest`) is deduplicated from `recentConclusions`
      expect(tight.recentConclusions.some((c) => c.messageId === latest.id)).toBe(false);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Session-Scoped Hook Correlation & One-Click Handoff Transfer', () => {
  it('unwraps lazy MCP call_mcp_tool payloads and isolates unrelated Antigravity sessions across and within repos', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({
        name: 'UkihashiRoom',
        mode: 'peer',
        repoPath: '/Users/k/ukihashi',
      });
      store.setActiveRoomId(room.id);
      const agy = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'peer',
        provider: 'mcp_external',
      });

      // 1. Unrelated conversation in a DIFFERENT directory must be ignored (no active-room fallback!)
      const otherRepo = server.handleHookEvent({
        source: 'antigravity',
        phase: 'tool_use',
        toolName: 'edit_file',
        cwd: '/Users/k/gemini/coagents',
        sessionId: 'conv_unrelated_other_repo',
      });
      expect(otherRepo.matched).toBe(0);
      expect(store.getAgent(agy.id)?.status).toBe('idle');
      expect(server.getRoomActivities(room.id)).toHaveLength(0);

      // 2. Unrelated conversation in the SAME directory that never called `ukihashi_*` must also be ignored
      const sameRepoUnbound = server.handleHookEvent({
        source: 'antigravity',
        phase: 'thinking',
        cwd: '/Users/k/ukihashi',
        sessionId: 'conv_unrelated_same_repo',
      });
      expect(sameRepoUnbound.matched).toBe(0);
      expect(store.getAgent(agy.id)?.status).toBe('idle');

      // 3. Probe unwraps lazy `call_mcp_tool` for `ukihashi_join`
      const normalized = normalizeHookPayload('antigravity', 'PreToolUse', {
        tool_name: 'default_api:call_mcp_tool',
        tool_input: {
          ServerName: 'ukihashi',
          ToolName: 'ukihashi_join',
          Arguments: { roomId: room.id, agentName: 'Antigravity' },
        },
        cwd: '/Users/k/ukihashi',
        conversation_id: 'conv_joined_1',
      });
      expect(normalized.isUkihashiTool).toBe(true);
      expect(normalized.toolName).toBe('ukihashi_join');
      expect(normalized.roomId).toBe(room.id);
      expect(normalized.agentName).toBe('Antigravity');

      // A requested name alone cannot bind a conversation. Bind after the first verified call.
      const joinHook = server.handleHookEvent(normalized as unknown as Record<string, unknown>);
      expect(joinHook.matched).toBe(0);
      expect(server.getBoundHookSession('antigravity', 'conv_joined_1')).toBeNull();
      const {sessionKey} = await server.handleToolCall('ukihashi_join', {
        roomId: room.id, agentName: agy.name, sessionTicket: server.issueSessionTicket(room.id, agy.id),
      }) as {sessionKey:string};
      const verified = normalizeHookPayload('antigravity', 'PreToolUse', {
        tool_name: 'default_api:call_mcp_tool',
        tool_input: {
          ServerName: 'ukihashi',
          ToolName: 'ukihashi_wait_for_turn',
          Arguments: { roomId: room.id, agentName: agy.name, sessionKey },
        },
        conversation_id: 'conv_joined_1',
      });
      expect(server.handleHookEvent({...verified}).matched).toBe(1);
      expect(server.getBoundHookSession('antigravity', 'conv_joined_1')?.agentId).toBe(agy.id);

      // Subsequent normal tool event from `conv_joined_1` updates status
      const normalFromJoined = server.handleHookEvent({
        source: 'antigravity',
        phase: 'tool_use',
        toolName: 'run_command',
        cwd: '/tmp', // even after cd elsewhere, exact sessionId still matches!
        sessionId: 'conv_joined_1',
      });
      expect(normalFromJoined.matched).toBe(1);
      expect(store.getAgent(agy.id)?.status).toBe('working');

      // Concurrent unrelated conversation in the same repo STILL cannot hijack or stop Antigravity
      const stopFromOther = server.handleHookEvent(
        {
          source: 'antigravity',
          phase: 'stopped',
          cwd: '/Users/k/ukihashi',
          sessionId: 'conv_unrelated_same_repo',
        },
        0
      );
      expect(stopFromOther.matched).toBe(0);
      expect(store.getAgent(agy.id)?.status).toBe('working');

      // 5. Reconnecting with the same credential retires the old hook binding.
      const rebind = server.handleHookEvent({
        source: 'antigravity',
        phase: 'tool_use',
        toolName: 'ukihashi_wait_for_turn',
        isUkihashiTool: true,
        roomId: room.id,
        agentName: 'Antigravity',
        sessionId: 'conv_joined_2',
        sessionKey,
      });
      expect(rebind.matched).toBe(1);
      expect(server.getBoundHookSession('antigravity', 'conv_joined_1')).toBeNull();
      expect(
        server.handleHookEvent(
          { source: 'antigravity', phase: 'stopped', sessionId: 'conv_joined_1' },
          0
        ).matched
      ).toBe(0);

      // 6. Stop-only client (`cursor`) never leaks across repos or without telemetry
      store.createAgent({ roomId: room.id, name: 'Cursor', role: 'peer', provider: 'mcp_external' });
      expect(
        server.handleHookEvent({
          source: 'cursor',
          phase: 'stopped',
          cwd: '/Users/k/other-project',
        }).matched
      ).toBe(0);
      expect(
        server.handleHookEvent({
          source: 'cursor',
          phase: 'stopped',
          cwd: '/Users/k/ukihashi',
        }).matched
      ).toBe(0);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('transfers handoff directly to listening teammate, reassigns active task, and queues offline targets for instant wakeup on reconnect', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'DirectTransfer', mode: 'coordinator' });
      const alice = store.createAgent({
        roomId: room.id,
        name: 'Alice',
        role: 'lead',
        provider: 'mcp_external',
        systemPrompt: '负责前端 React 组件与设计规范把关',
      });
      const bob = store.createAgent({ roomId: room.id, name: 'Bob', role: 'worker', provider: 'mcp_external' });
      const carol = store.createAgent({ roomId: room.id, name: 'Carol', role: 'worker', provider: 'mcp_external' });
      store.updateRoom(room.id, { leadAgentId: alice.id });

      const task = store.createTask({
        roomId: room.id,
        title: '补齐 OAuth 刷新单测',
        createdBy: 'You',
        assignedAgentId: alice.id,
      });
      store.updateTask(task.id, { status: 'in_progress' });
      store.createMessage({
        roomId: room.id,
        author: 'Alice',
        authorType: 'agent',
        body: '已完成 token 解析，接下来只差 401 刷新重试单测。',
      });

      // Self-transfer rejected
      await expect(
        server.transferHandoff({ roomId: room.id, fromAgent: 'Alice', toAgent: 'Alice' })
      ).rejects.toThrow('不能把任务转交给自己');

      // Listening Bob gets woken immediately with structured HandoffPack, source role scope, and reassigned task,
      // while Lead identity remains locked to Alice (changing Lead requires handing off to a new workspace).
      const bobWait = orch.waitForTurn(room.id, 'Bob', 5);
      const resBob = await server.transferHandoff({
        roomId: room.id,
        fromAgent: 'Alice',
        toAgent: 'Bob',
      });
      expect(resBob.delivered).toBe(true);
      expect(resBob.deliveryMode).toBe('woken');
      expect(resBob.transferredLead).toBe(false);
      expect(store.getRoom(room.id)?.leadAgentId).toBe(alice.id);
      expect(store.getAgent(alice.id)?.role).toBe('lead');
      expect(store.getAgent(bob.id)?.role).toBe('worker');
      expect(resBob.reassignedTaskId).toBe(task.id);
      expect(store.listTasks(room.id).find((t) => t.id === task.id)?.assignedAgentId).toBe(bob.id);

      const bobPayload = await bobWait;
      expect(bobPayload.woken).toBe(true);
      expect(bobPayload.handoffPacks).toHaveLength(1);
      expect(bobPayload.instructions).toContain('401 刷新重试单测');
      expect(bobPayload.instructions).toContain('移交方原职责');
      expect(bobPayload.instructions).toContain('前端 React 组件');

      // Worker-to-worker transfer (Bob -> offline Carol) keeps Alice as Lead and queues Carol
      const resCarol = await server.transferHandoff({
        roomId: room.id,
        fromAgent: 'Bob',
        toAgent: 'Carol',
      });
      expect(resCarol.transferredLead).toBe(false);
      expect(store.getRoom(room.id)?.leadAgentId).toBe(alice.id);
      expect(resCarol.delivered).toBe(false);
      expect(resCarol.deliveryMode).toBe('queued_offline');
      expect(orch.hasPendingDirectHandoff(carol.id)).toBe(true);

      const carolPayload = await orch.waitForTurn(room.id, 'Carol', 5);
      expect(carolPayload.woken).toBe(true);
      expect(carolPayload.handoffPacks).toHaveLength(1);
      expect(carolPayload.handoffPacks![0].id).toBe(resCarol.pack.id);
      expect(orch.hasPendingDirectHandoff(carol.id)).toBe(false);

      // Coordinator pure-Lead timeline (Bob is Lead) shows Alice->Bob lead transfer, hides worker-to-worker Alice->Carol transfer
      const tl = buildChatTimeline({
        messages: store.listMessages(room.id, 0),
        room: store.getRoom(room.id)!,
        agents: store.listAgents(room.id),
        viewMode: 'mainline',
      });
      const shownBodies = tl.items
        .filter((it): it is { kind: 'message'; message: Message } => it.kind === 'message')
        .map((it) => it.message.body);
      expect(shownBodies.some((b) => b.includes('Alice') && b.includes('Bob'))).toBe(true);
      expect(shownBodies.some((b) => b.includes('Alice') && b.includes('Carol'))).toBe(false);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('does not auto-bind Hook session on passive read-only discovery tool ukihashi_list_rooms', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({
        name: 'DiscoveryGuard',
        mode: 'peer',
        repoPath: '/Users/k/ukihashi',
      });
      store.setActiveRoomId(room.id);
      store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'peer',
        provider: 'mcp_external',
      });

      const res = server.handleHookEvent({
        source: 'antigravity',
        phase: 'tool_use',
        toolName: 'ukihashi_list_rooms',
        isUkihashiTool: true,
        cwd: '/Users/k/ukihashi',
        sessionId: 'conv_just_browsing',
      });
      expect(res.matched).toBe(0);
      expect(server.getBoundHookSession('antigravity', 'conv_just_browsing')).toBeNull();
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Historical Lead Timeline Preservation, Offline Lead Guard & Auto-Recruit', () => {
  it('preserves former Lead replies and prior peer history when switching Lead instead of turning chat into self-talk', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'HistorySegments', mode: 'peer' });
      const codex = store.createAgent({ roomId: room.id, name: 'Codex', role: 'peer', provider: 'mcp_external' });
      const agy = store.createAgent({ roomId: room.id, name: 'Antigravity', role: 'peer', provider: 'mcp_external' });
      const qoder = store.createAgent({ roomId: room.id, name: 'Qoder', role: 'peer', provider: 'mcp_external' });

      // Era 1: Peer mode messages
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'You', authorType: 'user', body: '平级讨论：选框架', skipWake: true });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'Qoder', authorType: 'agent', body: '平级回复：建议 React', skipWake: true });

      // Era 2: Codex becomes Lead; Qoder acts as Worker
      store.updateRoom(room.id, { mode: 'coordinator', leadAgentId: codex.id });
      store.updateAgent(codex.id, { role: 'lead' });
      store.updateAgent(agy.id, { role: 'worker' });
      store.updateAgent(qoder.id, { role: 'worker' });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'You', authorType: 'user', body: 'Codex 做登录页', skipWake: true });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'Qoder', authorType: 'agent', body: 'Codex 时期 Qoder 内部汇报', skipWake: true });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'Codex', authorType: 'agent', body: 'Codex 主控已完成登录页', skipWake: true });

      // Era 3: Switch Lead to Antigravity; Codex is now Worker
      store.updateRoom(room.id, { mode: 'coordinator', leadAgentId: agy.id });
      store.updateAgent(agy.id, { role: 'lead' });
      store.updateAgent(codex.id, { role: 'worker' });
      store.createMessage({
        roomId: room.id,
        author: 'Ukihashi',
        authorType: 'system',
        body: '主控已从 Codex 移交至 Antigravity · 已交接上下文',
        metadata: { noticeType: 'handoff_switch', handoffKind: 'lead', fromAgent: 'Codex', toAgent: 'Antigravity' },
      });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'You', authorType: 'user', body: 'Antigravity 优化动画', skipWake: true });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'Codex', authorType: 'agent', body: '降级后 Codex 内部汇报', skipWake: true });
      await orch.postMessageAndDispatch({ roomId: room.id, author: 'Antigravity', authorType: 'agent', body: 'Antigravity 主控已完成动画', skipWake: true });

      const res = buildChatTimeline({
        messages: store.listMessages(room.id, 0),
        room: store.getRoom(room.id)!,
        agents: store.listAgents(room.id),
        viewMode: 'mainline',
      });
      const visibleBodies = res.items
        .filter((it): it is { kind: 'message'; message: Message } => it.kind === 'message')
        .map((it) => it.message.body);

      // Peer history & Codex's former Lead reply MUST stay visible
      expect(visibleBodies).toContain('平级回复：建议 React');
      expect(visibleBodies).toContain('Codex 主控已完成登录页');
      expect(visibleBodies).toContain('Antigravity 主控已完成动画');
      // Worker chatter in BOTH coordinator eras stays strictly hidden
      expect(visibleBodies).not.toContain('Codex 时期 Qoder 内部汇报');
      expect(visibleBodies).not.toContain('降级后 Codex 内部汇报');

      // Legacy unstamped room dragged immediately from Codex -> Antigravity (no divider yet, Antigravity never spoke)
      const legacyRoom = store.createRoom({ name: 'Legacy', mode: 'coordinator' });
      const lCodex = store.createAgent({ roomId: legacyRoom.id, name: 'Codex', role: 'worker', provider: 'mcp_external' });
      const lAgy = store.createAgent({ roomId: legacyRoom.id, name: 'Antigravity', role: 'lead', provider: 'mcp_external' });
      const lUpdated = store.updateRoom(legacyRoom.id, { leadAgentId: lAgy.id })!;
      store.createMessage({ roomId: legacyRoom.id, author: 'You', authorType: 'user', body: '旧问题 1' });
      store.createMessage({ roomId: legacyRoom.id, author: 'Codex', authorType: 'agent', body: '旧主控回复 1' });

      const legacyRes = buildChatTimeline({
        messages: store.listMessages(legacyRoom.id, 0),
        room: lUpdated,
        agents: [lCodex, lAgy],
        viewMode: 'mainline',
      });
      const legacyBodies = legacyRes.items
        .filter((it): it is { kind: 'message'; message: Message } => it.kind === 'message')
        .map((it) => it.message.body);
      expect(legacyBodies).toEqual(['旧问题 1', '旧主控回复 1']);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('never falls back to waking a random Worker when the configured Lead is offline', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'OfflineLead', mode: 'coordinator' });
      const lead = store.createAgent({ roomId: room.id, name: 'Antigravity', role: 'lead', provider: 'mcp_external' });
      store.createAgent({ roomId: room.id, name: 'Qoder', role: 'worker', provider: 'mcp_external' });
      const updatedRoom = store.updateRoom(room.id, { leadAgentId: lead.id })!;
      store.updateAgent(lead.id, { status: 'offline' });

      const userMsg = store.createMessage({
        roomId: room.id,
        author: 'You',
        authorType: 'user',
        body: '继续推进需求',
      });
      const targets = orch.resolveWakeTargets(updatedRoom, store.listAgents(room.id), userMsg);
      expect(targets).toEqual([]);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('persists coordinatorWorkerMode and enforces manual vs auto agent recruitment rules', async () => {
    const { store, orch, server } = await createTestHarness();
    const fakeCatalog: DiscoveredAgent[] = [
      {
        id: 'codex',
        name: 'OpenAI Codex',
        color: '#10b981',
        installed: true,
        binaryPath: '/usr/local/bin/codex',
        acpAvailable: false,
        acpBinaryPath: null,
        capabilities: { mcpNative: true, hookProbe: true, stopHookDelivery: true, cliProvider: 'codex_app_server' },
        compliance: { level: 'official' },
      },
      {
        id: 'claude',
        name: 'Claude Code',
        color: '#d97706',
        installed: false,
        binaryPath: null,
        acpAvailable: false,
        acpBinaryPath: null,
        capabilities: { mcpNative: true, hookProbe: true, stopHookDelivery: true, cliProvider: 'claude_cli' },
        compliance: { level: 'official' },
      },
    ];
    try {
      const manualRoom = store.createRoom({ name: 'ManualCoord', mode: 'coordinator' });
      expect(manualRoom.coordinatorWorkerMode).toBe('manual');
      const mLead = store.createAgent({ roomId: manualRoom.id, name: 'Antigravity', role: 'lead', provider: 'mcp_external' });
      store.updateRoom(manualRoom.id, { leadAgentId: mLead.id });

      expect(() =>
        orch.recruitWorkerAgent({
          roomId: manualRoom.id,
          caller: 'Antigravity',
          agent: 'codex',
          discoveredOverride: fakeCatalog,
        })
      ).toThrow('用户指定执行代理');

      // Flip to auto via updateRoom
      const autoRoom = store.updateRoom(manualRoom.id, { coordinatorWorkerMode: 'auto' })!;
      expect(autoRoom.coordinatorWorkerMode).toBe('auto');

      const pool = orch.listRecruitableAgents(autoRoom.id, fakeCatalog);
      expect(pool.map((p) => p.id)).toEqual(['codex']);

      const first = orch.recruitWorkerAgent({
        roomId: autoRoom.id,
        caller: 'Antigravity',
        agent: 'codex',
        systemPrompt: '负责后端重构',
        discoveredOverride: fakeCatalog,
      });
      expect(first.created).toBe(true);
      expect(first.agent.role).toBe('worker');
      expect(first.agent.provider).toBe('codex_app_server');
      expect(first.agent.systemPrompt).toBe('负责后端重构');

      // Idempotent duplicate recruitment returns existing agent
      const dup = orch.recruitWorkerAgent({
        roomId: autoRoom.id,
        caller: 'Antigravity',
        agent: 'Codex',
        discoveredOverride: fakeCatalog,
      });
      expect(dup.created).toBe(false);
      expect(dup.agent.id).toBe(first.agent.id);

      // Non-Lead worker cannot recruit
      expect(() =>
        orch.recruitWorkerAgent({
          roomId: autoRoom.id,
          caller: 'Codex',
          agent: 'claude',
          discoveredOverride: fakeCatalog,
        })
      ).toThrow('仅主控 Antigravity');

      // Unknown hallucinated agent rejected
      expect(() =>
        orch.recruitWorkerAgent({
          roomId: autoRoom.id,
          caller: 'Antigravity',
          agent: 'nonexistent-bot-999',
          discoveredOverride: fakeCatalog,
        })
      ).toThrow('未找到可招募的内置代理');

      // Pairing scope guard
      expect(isToolAllowedForPairingScope('ukihashi_recruit_agent', 'read_only')).toBe(false);
      expect(isToolAllowedForPairingScope('ukihashi_recruit_agent', 'supervised')).toBe(false);
      expect(isToolAllowedForPairingScope('ukihashi_recruit_agent', 'full_access')).toBe(true);

      // Rules & ukihashi_join mention auto recruitment when enabled
      const kit = buildNativeLeadKit({ room: autoRoom, members: [] });
      expect(kit.rulesMarkdown).toContain('ukihashi_recruit_agent');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

it('keeps direct user replies in the worker tab without suppressing explicit lead reviews', async () => {
  const { store, orch, server } = await createTestHarness();
  try {
    const room = store.createRoom({ name: 'Direct', mode: 'coordinator' });
    const lead = store.createAgent({ roomId: room.id, name: 'Codex', role: 'lead', provider: 'codex_app_server' });
    const worker = store.createAgent({ roomId: room.id, name: 'Antigravity', role: 'worker', provider: 'mcp_external' });
    const active = store.updateRoom(room.id, { leadAgentId: lead.id, status: 'active' })!;
    const wake = vi.spyOn(orch, 'wakeAgent').mockResolvedValue(true);
    const post = (body: string, replyTo?: number) => orch.postMessageAndDispatch({
      roomId: room.id, author: worker.name, authorType: 'agent', body, replyTo,
    });
    const ask = (body: string) => orch.postMessageAndDispatch({
      roomId: room.id, author: 'You', authorType: 'user', body,
    });
    const first = await ask('@Antigravity 改动一下');
    const second = await ask('@Antigravity 还有一处');
    expect(wake.mock.calls.map(c => c[1].id)).toEqual([worker.id, worker.id]);
    wake.mockClear();
    const reply = await post('已修改', first.id);
    await post('第二处也改了', second.id);
    expect(wake).not.toHaveBeenCalled();
    expect(store.getRoom(room.id)?.autoTurnCount).toBe(0);
    expect(orch.resolveWakeTargets(active, store.listAgents(room.id), reply)).toEqual([]);
    await post('@Codex 请检查', first.id);
    await post('独立汇报');
    await post('[DONE]\n已交付', second.id);
    expect(wake.mock.calls.map(c => c[1].id)).toEqual([lead.id, lead.id, lead.id]);
  } finally {
    orch.dispose();
    await server.stop();
    store.close();
  }
});
