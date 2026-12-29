import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { DEFAULT_POLICY_CONFIG, UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { buildHandoffPack } from '../src/main/mcp/handoff';
import {
  getClientKeepaliveProfile,
  KeepaliveRenewalTracker,
} from '../src/main/mcp/keepalive-guard';
import {
  isToolAllowedForPairingScope,
  McpPairingManager,
  type StoredPairedToken,
} from '../src/main/mcp/pairing';
import { ApprovalManager, clampSubagentPolicy } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

async function createTestHarness() {
  const store = await UkihashiStore.create(null);
  let server!: LocalServer;
  const events: Parameters<LocalServer['pushEvent']>[0][] = [];
  const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => {
    events.push(ev);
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
  return { store, wt, appr, orch, server, events };
}

describe('Multi-GUI Keepalive Guardrails & Disconnect Alert', () => {
  it('provides per-client keepalive profiles and enforces renewal count, duration, and cooldown caps', () => {
    const agy = getClientKeepaliveProfile('antigravity');
    expect(agy.recommendedHoldSec).toBe(45);
    expect(agy.strictToolTimeout).toBe(true);
    expect(agy.stopHookWaitSec).toBe(0);

    const codex = getClientKeepaliveProfile('codex');
    expect(codex.stopHookWaitSec).toBe(240);
    expect(codex.stopHookTimeoutSec).toBe(270);

    const tracker = new KeepaliveRenewalTracker();
    const baseNow = 1_000_000;

    // Rejected when no teammate is working
    const idleRes = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: false,
      maxRenewals: 2,
      maxTotalWaitSec: 600,
      nowMs: baseNow,
    });
    expect(idleRes.allowed).toBe(false);
    if (!idleRes.allowed) expect(idleRes.reason).toBe('no_busy_teammate');

    // Allowed up to maxRenewals = 2 when teammate is working
    const r1 = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: true,
      maxRenewals: 2,
      maxTotalWaitSec: 600,
      nowMs: baseNow,
    });
    expect(r1.allowed).toBe(true);
    if (r1.allowed) expect(r1.attempt).toBe(1);

    const r2 = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: true,
      maxRenewals: 2,
      maxTotalWaitSec: 600,
      nowMs: baseNow + 100_000,
    });
    expect(r2.allowed).toBe(true);
    if (r2.allowed) expect(r2.attempt).toBe(2);

    const r3 = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: true,
      maxRenewals: 2,
      maxTotalWaitSec: 600,
      nowMs: baseNow + 200_000,
    });
    expect(r3.allowed).toBe(false);
    if (!r3.allowed) expect(r3.reason).toBe('max_renewals');

    // Reset allows starting fresh, duration cap still stops long waits
    const d1 = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: true,
      maxRenewals: 5,
      maxTotalWaitSec: 300,
      nowMs: baseNow,
    });
    expect(d1.allowed).toBe(true);
    const d2 = tracker.tryConsumeRenewal('r1', 'a1', {
      hasBusyTeammate: true,
      maxRenewals: 5,
      maxTotalWaitSec: 300,
      nowMs: baseNow + 310_000,
    });
    expect(d2.allowed).toBe(false);
    if (!d2.allowed) expect(d2.reason).toBe('max_duration');

    // Offline notice cooldown deduplicates bursts
    expect(tracker.shouldEmitOfflineNotice('r1', 'a1', 60_000, baseNow)).toBe(true);
    expect(tracker.shouldEmitOfflineNotice('r1', 'a1', 60_000, baseNow + 10_000)).toBe(false);
    expect(tracker.shouldEmitOfflineNotice('r1', 'a1', 60_000, baseNow + 61_000)).toBe(true);
  });

  it('alerts room and immediately wakes waiting Lead when an external worker listener aborts unexpectedly', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({
        name: 'Coord Room',
        mode: 'coordinator',
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'GeminiLead',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'CodexGUI',
        role: 'worker',
        provider: 'mcp_external',
      });

      // Give the room active context (an open task assigned to CodexGUI)
      const task = store.createTask({
        roomId: room.id,
        title: 'Implement backend API',
        assignedAgentId: worker.id,
        createdBy: 'You',
      });
      store.updateTask(task.id, { status: 'in_progress' });

      const leadWaitPromise = orch.waitForTurn(room.id, lead.name, 10);
      const workerAc = new AbortController();
      const workerWaitPromise = orch.waitForTurn(room.id, worker.name, 10, workerAc.signal, {
        disconnectGraceMs: 25,
      });

      await new Promise((r) => setTimeout(r, 15));
      // Simulate CodexGUI's client hard-killing the tool call
      workerAc.abort();
      await workerWaitPromise;

      const leadPayload = await leadWaitPromise;
      expect(leadPayload.woken).toBe(true);
      expect(leadPayload.instructions).toContain('CodexGUI');
      expect(leadPayload.instructions).toContain('ukihashi_handoff');

      const offlineNotices = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'agent_offline');
      expect(offlineNotices).toHaveLength(1);
      expect(offlineNotices[0].metadata?.handoffRecommended).toBe(true);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('suppresses offline notice when an external worker reconnects before disconnectGraceMs expires', async () => {
    const { store, orch, server, events } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Reconnect Room', mode: 'coordinator' });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'AgyGUI',
        role: 'worker',
        provider: 'mcp_external',
      });
      const t = store.createTask({
        roomId: room.id,
        title: 'Active task',
        assignedAgentId: worker.id,
        createdBy: 'You',
      });
      store.updateTask(t.id, { status: 'in_progress' });

      const ac1 = new AbortController();
      const w1 = orch.waitForTurn(room.id, worker.name, 10, ac1.signal, {
        disconnectGraceMs: 80,
      });
      await new Promise((r) => setTimeout(r, 10));
      ac1.abort();
      await w1;

      // Reconnect within 20ms (< 80ms grace)
      await new Promise((r) => setTimeout(r, 20));
      const ac2 = new AbortController();
      const w2 = orch.waitForTurn(room.id, worker.name, 10, ac2.signal, {
        disconnectGraceMs: 500,
      });
      await new Promise((r) => setTimeout(r, 90));

      const idleEvents = events.filter(
        (ev) => ev.type === 'agent:status' && ev.agentId === worker.id && ev.status === 'idle'
      );
      expect(idleEvents).toHaveLength(0);
      expect(store.getAgent(worker.id)?.status).toBe('listening');

      const offlineNotices = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'agent_offline');
      expect(offlineNotices).toHaveLength(0);

      orch.dispose();
      await w2;
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('keeps non-silent poll loops seamlessly listening across timeout reconnects and defers offline notices until grace expires', async () => {
    const { store, orch, server, events } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Curl Poll Room', mode: 'peer' });
      const dsh = store.createAgent({
        roomId: room.id,
        name: 'DeepSeek CLI (dsh)',
        role: 'peer',
        provider: 'mcp_external',
      });

      // 1. Non-silent wait (e.g. HTTP /wait curl loop or direct MCP wait without _silentPoll) times out
      const first = await orch.waitForTurn(room.id, dsh.name, 1, undefined, {
        silentPoll: false,
        disconnectGraceMs: 120,
      });
      expect(first.woken).toBe(false);
      expect(first.reason).toBe('timeout');
      expect(store.getAgent(dsh.id)?.status).toBe('listening');

      // 2. Message arrives during the brief 30ms gap before the next poll arrives:
      // must NOT spam a premature agent_offline notice, and the next waitForTurn immediately wakes!
      await new Promise((r) => setTimeout(r, 30));
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'You',
        authorType: 'user',
        body: '@DeepSeek CLI (dsh) 收到吗',
      });
      expect(
        store
          .listMessages(room.id, 0)
          .filter((m) => m.metadata?.noticeType === 'agent_offline')
      ).toHaveLength(0);

      const second = await orch.waitForTurn(room.id, dsh.name, 5, undefined, {
        silentPoll: false,
        disconnectGraceMs: 120,
      });
      expect(second.woken).toBe(true);
      expect(second.unreadMessages.some((m) => m.body.includes('收到吗'))).toBe(true);

      const idleEventsSoFar = events.filter(
        (ev) => ev.type === 'agent:status' && ev.agentId === dsh.id && ev.status === 'idle'
      );
      expect(idleEventsSoFar).toHaveLength(0);

      // 3. When the listener truly stops polling and a message is sent during grace,
      // status cleanly flips to idle AND the deferred offline notice is emitted once grace expires.
      const thirdAc = new AbortController();
      const thirdWait = orch.waitForTurn(room.id, dsh.name, 10, thirdAc.signal, {
        silentPoll: false,
        disconnectGraceMs: 50,
      });
      await new Promise((r) => setTimeout(r, 15));
      thirdAc.abort();
      await thirdWait;

      // Clear notifyOnWorkerDisconnect so we specifically verify deferred wake offline notice emission
      const cfg = store.getAppSettings();
      store.setAppSettings({
        ...cfg,
        orchestration: { ...cfg.orchestration, notifyOnWorkerDisconnect: false },
      });
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'You',
        authorType: 'user',
        body: '@DeepSeek CLI (dsh) 还在吗',
      });
      expect(store.getAgent(dsh.id)?.status).toBe('listening');
      expect(
        store
          .listMessages(room.id, 0)
          .filter((m) => m.metadata?.noticeType === 'agent_offline')
      ).toHaveLength(0);

      await new Promise((r) => setTimeout(r, 90));
      expect(store.getAgent(dsh.id)?.status).toBe('idle');
      const finalOffline = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'agent_offline');
      expect(finalOffline).toHaveLength(1);
      expect(finalOffline[0].metadata?.agentId).toBe(dsh.id);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('auto-renews Stop-Hook only while a teammate is busy and stops cleanly at maxKeepaliveRenewals', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const curSettings = store.getAppSettings();
      store.setAppSettings({
        ...curSettings,
        orchestration: {
          ...curSettings.orchestration,
          maxKeepaliveRenewals: 1,
          maxKeepaliveWaitSec: 600,
        },
      });

      const room = seedDefaultTestRoom(store);
      const claude = store.createAgent({
        roomId: room.id,
        name: 'ClaudeGUI',
        role: 'peer',
        provider: 'mcp_external',
      });
      const codex = store.findAgentByName(room.id, 'Codex')!;
      store.updateAgent(codex.id, { status: 'working' });

      // 1st Stop-Hook timeout (waitSec = 0.02 -> clamped in handleHookEventAsync? Use 1s? Wait: line 851 clamps [0, 300], supports fractional numbers!)
      const first = await server.handleHookEventAsync(
        { source: 'claude', phase: 'stopped', agentName: claude.name, waitSec: 0.03 },
        { stopGraceMs: 0 }
      );
      expect(first.waited).toBe(true);
      expect(first.continuationPrompt).toContain('ukihashi_wait_for_turn');
      expect(first.continuationPrompt).toContain('1/1');

      // 2nd Stop-Hook timeout exceeds maxKeepaliveRenewals (1) -> releases cleanly & posts notice
      const second = await server.handleHookEventAsync(
        { source: 'claude', phase: 'stopped', agentName: claude.name, waitSec: 0.03 },
        { stopGraceMs: 0 }
      );
      expect(second.waited).toBe(true);
      expect(second.continuationPrompt).toBeUndefined();
      expect(store.getAgent(claude.id)?.status).toBe('idle');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Standardized Handoff Pack & MCP Tool', () => {
  it('builds structured handoff pack and supports MCP create/get/list round-trip with remote path redaction', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const room = seedDefaultTestRoom(store);
      const codex = store.findAgentByName(room.id, 'Codex')!;
      const task = store.createTask({
        roomId: room.id,
        title: '重构鉴权中间件',
        description: '补充 refresh token 轮换逻辑',
        assignedAgentId: codex.id,
        createdBy: 'You',
      });
      store.updateTask(task.id, { status: 'in_progress' });
      store.createMessage({
        roomId: room.id,
        author: 'Codex',
        authorType: 'agent',
        body: '已完成 token 解析部分，还差 refresh 接口单测。',
      });

      const direct = buildHandoffPack({
        room,
        agents: store.listAgents(room.id),
        tasks: store.listTasks(room.id),
        messages: store.listMessages(room.id, 0),
        fromAgent: 'Codex',
        toAgent: 'Claude',
        worktreeInfo: {
          branchName: 'feat/auth',
          baseBranch: 'main',
          worktreePath: '/tmp/wt/codex',
          changedFiles: ['src/auth.ts'],
          diffStat: '1 file changed, 42 insertions(+)',
        },
        isRemote: true,
      });
      expect(direct.taskId).toBe(task.id);
      expect(direct.worktree.worktreePath).toBeNull(); // redacted for remote
      expect(direct.worktree.changedFiles).toEqual(['src/auth.ts']);
      expect(direct.promptText).toContain('重构鉴权中间件');
      expect(direct.promptText).toContain('feat/auth');

      const created = (await server.handleToolCall('ukihashi_handoff', {
        action: 'create',
        roomId: room.id,
        fromAgent: 'Codex',
        toAgent: 'Claude',
        summary: '鉴权主干已完成，交接补测',
        nextSteps: ['补齐 401 过期测试', '运行 npm test'],
      })) as { ok: boolean; pack: { id: string; summary: string }; promptText: string };
      expect(created.ok).toBe(true);
      expect(created.pack.summary).toBe('鉴权主干已完成，交接补测');
      expect(created.promptText).toContain('补齐 401 过期测试');

      const fetched = (await server.handleToolCall('ukihashi_handoff', {
        action: 'get',
        roomId: room.id,
        handoffId: created.pack.id,
      })) as { ok: boolean; pack: { id: string } };
      expect(fetched.pack.id).toBe(created.pack.id);

      const listed = (await server.handleToolCall('ukihashi_handoff', {
        action: 'list',
        roomId: room.id,
        toAgent: 'Claude',
      })) as { ok: boolean; handoffs: Array<{ id: string }> };
      expect(listed.handoffs.map((h) => h.id)).toContain(created.pack.id);
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('Orchestration Guardrails Trio', () => {
  it('clamps subagent policy so workers can never exceed parent permissions', () => {
    const parent = {
      ...DEFAULT_POLICY_CONFIG,
      autoApproveLow: true,
      autoApproveMedium: false,
      enforceWorktreeBoundary: true,
      safeCommandPrefixes: ['git status', 'ls'],
      blockedPatterns: ['prod-db'],
      approvalTimeoutMs: 60_000,
      commandTimeoutMs: 30_000,
    };
    const overlyPermissiveChild = {
      ...DEFAULT_POLICY_CONFIG,
      autoApproveLow: true,
      autoApproveMedium: true,
      enforceWorktreeBoundary: false,
      safeCommandPrefixes: ['git status', 'rm'],
      blockedPatterns: ['secret-key'],
      approvalTimeoutMs: 300_000,
      commandTimeoutMs: 120_000,
    };

    const effective = clampSubagentPolicy(overlyPermissiveChild, parent);
    expect(effective.autoApproveMedium).toBe(false);
    expect(effective.enforceWorktreeBoundary).toBe(true);
    expect(effective.safeCommandPrefixes).toEqual(['git status']);
    expect(effective.blockedPatterns).toEqual(['prod-db', 'secret-key']);
    expect(effective.approvalTimeoutMs).toBe(60_000);
    expect(effective.commandTimeoutMs).toBe(30_000);
  });

  it('supports coordinator proxy approval with reason, blocks self/critical approval, and enforces first-decision-wins', async () => {
    const { store, appr, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Guard Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Lead',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'Worker',
        role: 'worker',
        provider: 'mcp_external',
      });

      const bind = async (agent: typeof lead) => {
        const sessionTicket = server.issueSessionTicket(room.id, agent.id, true);
        const joined = await server.handleToolCall('ukihashi_join', {
          roomId: room.id, agentName: agent.name, sessionTicket,
        }) as { sessionKey: string };
        return joined.sessionKey;
      };
      const leadKey = await bind(lead);
      const workerKey = await bind(worker);
      const mediumAppr = store.createApproval({
        roomId: room.id,
        agentId: worker.id,
        agentName: worker.name,
        command: 'npm install zod',
        cwd: '/tmp',
        actionType: 'shell_exec',
        riskLevel: 'medium',
        riskReasons: ['安装依赖'],
        status: 'pending',
      });

      // Blocked while toggle is off (default false)
      await expect(
        server.handleToolCall('ukihashi_resolve_approval', {
          roomId: room.id,
          approvalId: mediumAppr.id,
          coordinatorName: 'Lead', sessionKey: leadKey,
          decision: 'approved',
          reason: '任务需要 zod 校验',
        })
      ).rejects.toThrow('未开启');

      // Enable coordinator approval
      const s = store.getAppSettings();
      store.setAppSettings({
        ...s,
        orchestration: { ...s.orchestration, allowCoordinatorApprove: true },
      });

      // Blocked for non-lead worker
      await expect(
        server.handleToolCall('ukihashi_resolve_approval', {
          roomId: room.id,
          approvalId: mediumAppr.id,
          coordinatorName: 'Worker', sessionKey: workerKey,
          decision: 'approved',
          reason: '尝试越权',
        })
      ).rejects.toThrow('Lead');

      // Blocked for remote caller
      await expect(
        server.handleToolCall(
          'ukihashi_resolve_approval',
          {
            roomId: room.id,
            approvalId: mediumAppr.id,
            coordinatorName: 'Lead',
            decision: 'approved',
            reason: '远端尝试',
          },
          undefined,
          { isRemote: true }
        )
      ).rejects.toThrow('跨机访客');

      // Blocked for self-approval
      const leadOwn = store.createApproval({
        roomId: room.id,
        agentId: lead.id,
        agentName: "Previous name", // renamed since submission
        command: 'npm install foo',
        cwd: '/tmp',
        actionType: 'shell_exec',
        riskLevel: 'medium',
        riskReasons: ['安装依赖'],
        status: 'pending',
      });
      const selfRes = appr.resolveApprovalByCoordinator({
        roomId: room.id,
        approvalId: leadOwn.id,
        coordinatorName: 'Lead',
        decision: 'approved',
        reason: '批自己',
      });
      expect(selfRes.ok).toBe(false);
      expect(selfRes.error).toContain('不能代批自己');

      // Critical commands cannot be approved by coordinator, but CAN be rejected
      const critAppr = store.createApproval({
        roomId: room.id,
        agentId: worker.id,
        agentName: worker.name,
        command: 'rm -rf /tmp/demo',
        cwd: '/tmp',
        actionType: 'shell_exec',
        riskLevel: 'critical',
        riskReasons: ['递归删除'],
        status: 'pending',
      });
      const critApprove = appr.resolveApprovalByCoordinator({
        roomId: room.id,
        approvalId: critAppr.id,
        coordinatorName: 'Lead',
        decision: 'approved',
        reason: '应该被拦截',
      });
      expect(critApprove.ok).toBe(false);
      expect(critApprove.error).toContain('CRITICAL');

      const critReject = appr.resolveApprovalByCoordinator({
        roomId: room.id,
        approvalId: critAppr.id,
        coordinatorName: 'Lead',
        decision: 'rejected',
        reason: '过于危险，拒绝执行',
      });
      expect(critReject.ok).toBe(true);
      expect(critReject.approval?.status).toBe('rejected');

      // Legitimate medium approval with reason succeeds, late human decision does not overwrite
      const okRes = (await server.handleToolCall('ukihashi_resolve_approval', {
        roomId: room.id,
        approvalId: mediumAppr.id,
        coordinatorName: 'Lead', sessionKey: leadKey,
        decision: 'approved',
        reason: '接口 schema 需要 zod',
      })) as { ok: boolean; approval: { status: string; decisionNote: string } };
      expect(okRes.ok).toBe(true);
      expect(okRes.approval.status).toBe('approved');
      expect(okRes.approval.decisionNote).toContain('主控 Lead 代批允许');

      const lateHuman = appr.resolveApproval(mediumAppr.id, 'rejected', { note: '晚了一步' });
      expect(lateHuman?.status).toBe('approved');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });

  it('enforces maxDelegationDepth and honors worker auto-recycle + keepOpen exemption', async () => {
    const { store, orch, server } = await createTestHarness();
    try {
      const s = store.getAppSettings();
      store.setAppSettings({
        ...s,
        orchestration: {
          ...s.orchestration,
          maxDelegationDepth: 1,
          autoCloseCompletedWorkers: true,
          workerAutoCloseMinutes: 1,
        },
      });
      const room = store.createRoom({ name: 'Depth Room', mode: 'coordinator' });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'WorkerA',
        role: 'worker',
        provider: 'mock',
      });

      await expect(
        orch.consultAgents({
          roomId: room.id,
          caller: 'WorkerA',
          targets: ['WorkerA'],
          message: 'spawn grandchild',
          depth: 1, // nextDepth = 2 > maxDelegationDepth (1)
        })
      ).rejects.toThrow('嵌套派发深度上限 (1)');

      // Keep-open skips scheduling auto-recycle
      orch.setWorkerKeepOpen(room.id, worker.id, true);
      expect(orch.isWorkerKeepOpen(room.id, worker.id)).toBe(true);
      expect(orch.scheduleWorkerAutoRecycle(room.id, worker.id, 15)).toBe(false);

      // Disabling keep-open allows auto-recycle to fire
      orch.setWorkerKeepOpen(room.id, worker.id, false);
      expect(orch.scheduleWorkerAutoRecycle(room.id, worker.id, 15)).toBe(true);
      await new Promise((r) => setTimeout(r, 40));
      expect(orch.getWorkerRecycledAt(room.id, worker.id)).not.toBeNull();
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});

describe('T3-style MCP One-Time Pairing Codes & OAuth 2.1 PKCE', () => {
  it('issues single-use pairing codes, hashes tokens at rest, enforces scopes, and supports OAuth PKCE', async () => {
    let persisted: StoredPairedToken[] = [];
    const manager = new McpPairingManager({
      onPersist: (tokens) => {
        persisted = tokens;
      },
    });

    const codeInfo = manager.createPairingCode({
      label: 'Terminal Claude',
      scope: 'read_only',
      mcpUrl: 'http://127.0.0.1:18761/mcp',
    });
    expect(codeInfo.code).toMatch(/^UKI-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Exchange works once (case-insensitive), second use fails
    const exchanged = manager.exchangePairingCode(codeInfo.code.toLowerCase());
    expect(exchanged).not.toBeNull();
    expect(manager.exchangePairingCode(codeInfo.code)).toBeNull();

    // Token is hashed at rest
    expect(persisted).toHaveLength(1);
    expect(persisted[0].tokenHash).not.toBe(exchanged!.token);
    expect(manager.verifyToken(exchanged!.token)?.scope).toBe('read_only');

    // Scope checks
    expect(isToolAllowedForPairingScope('ukihashi_list_rooms', 'read_only')).toBe(true);
    expect(isToolAllowedForPairingScope('ukihashi_handoff', 'read_only', { action: 'list' })).toBe(
      true
    );
    expect(
      isToolAllowedForPairingScope('ukihashi_handoff', 'read_only', { action: 'create' })
    ).toBe(false);
    expect(isToolAllowedForPairingScope('ukihashi_post_message', 'read_only')).toBe(false);
    expect(isToolAllowedForPairingScope('ukihashi_post_message', 'supervised')).toBe(true);
    expect(isToolAllowedForPairingScope('ukihashi_resolve_approval', 'supervised')).toBe(false);
    expect(isToolAllowedForPairingScope('ukihashi_resolve_approval', 'full_access')).toBe(true);

    // Revocation invalidates token immediately
    expect(manager.revokeToken(exchanged!.info.id)).toBe(true);
    expect(manager.verifyToken(exchanged!.token)).toBeNull();

    // OAuth 2.1 Dynamic Client Registration + PKCE S256
    const reg = manager.registerOAuthClient({
      clientName: 'ChatGPT Web',
      redirectUris: ['https://chatgpt.com/connector/oauth/callback'],
    });
    const oauthPair = manager.createPairingCode({
      label: 'ChatGPT',
      scope: 'supervised',
      mcpUrl: 'https://demo.trycloudflare.com/mcp',
    });
    const verifier = 'ukihashi_pkce_verifier_secret_1234567890_abcdef';
    const challenge = crypto
      .createHash('sha256')
      .update(verifier, 'utf8')
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    // Mismatched redirect_uri is rejected without consuming pairing code
    expect(
      manager.approveOAuthAuthorize({
        clientId: reg.client_id,
        redirectUri: 'https://evil.example/cb',
        codeChallenge: challenge,
        pairingCode: oauthPair.code,
      })
    ).toBeNull();

    const auth = manager.approveOAuthAuthorize({
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector/oauth/callback',
      codeChallenge: challenge,
      pairingCode: oauthPair.code,
    });
    expect(auth).not.toBeNull();

    // Wrong verifier fails and consumes single-use auth code
    const oauthPair2 = manager.createPairingCode({
      label: 'ChatGPT 2',
      scope: 'supervised',
      mcpUrl: 'https://demo.trycloudflare.com/mcp',
    });
    expect(
      manager.exchangeOAuthCode({
        code: auth!.code,
        clientId: reg.client_id,
        redirectUri: 'https://chatgpt.com/connector/oauth/callback',
        codeVerifier: 'wrong_verifier',
      })
    ).toBeNull();

    const auth2 = manager.approveOAuthAuthorize({
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector/oauth/callback',
      codeChallenge: challenge,
      pairingCode: oauthPair2.code,
    })!;
    const tok = manager.exchangeOAuthCode({
      code: auth2.code,
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector/oauth/callback',
      codeVerifier: verifier,
    });
    expect(tok).not.toBeNull();
    expect(tok!.token_type).toBe('Bearer');
    expect(tok!.scope).toBe('supervised');
    expect(manager.verifyToken(tok!.access_token)?.clientType).toBe('oauth');

    // Reading as an observer must leave the member's unread messages untouched.
    const { store, orch, server } = await createTestHarness();
    try {
      const room = store.createRoom({ name: 'Observers' });
      const member = store.createAgent({ roomId: room.id, name: 'Worker', provider: 'mock' });
      const task = store.createTask({ roomId: room.id, title: 'Queued task', createdBy: 'User', assignedAgentId: member.id });
      store.updateTask(task.id, { status: 'queued' });
      const message = store.createMessage({ roomId: room.id, author: 'User', authorType: 'user', body: 'Fixture',
        metadata: { dispatchedTaskId: task.id, targetAgentId: member.id } });
      await expect(server.handleToolCall('ukihashi_read_messages', { roomId: room.id, agentName: member.name },
        undefined, { isRemote: true, pairingScope: 'read_only' })).rejects.toThrow('会话凭证');
      const observed = await server.handleToolCall('ukihashi_read_messages', { roomId: room.id },
        undefined, { isRemote: true, pairingScope: 'read_only' });
      expect(observed).toMatchObject({ messages: [expect.objectContaining({ id: message.id })] });
      expect(store.getAgent(member.id)?.lastReadMessageId).toBe(member.lastReadMessageId);
      expect(store.getTask(task.id)?.status).toBe('queued');

      await expect(
        server.handleToolCall(
          'ukihashi_post_message',
          { author: 'ChatGPT', body: 'hello' },
          undefined,
          { isRemote: false, pairingScope: 'read_only' }
        )
      ).rejects.toThrow('权限范围受限');
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});
