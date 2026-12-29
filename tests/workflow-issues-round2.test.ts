import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  A2AOrchestrator,
  extractDispatchControlTags,
  extractMentions,
  resolveAgentByNameOrAlias,
} from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { NativeLeadBridge, type NativeGuiLauncher } from '../src/main/mcp/native-lead-bridge';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { isTransientError, runCli, runWaitLoop, USAGE } from '../src/mcp/cli-client';

function initGitRepo(dir: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@ukihashi.local'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Ukihashi Test'], { cwd: dir, stdio: 'pipe' });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Test Repo\n', 'utf8');
  execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: initial commit'], { cwd: dir, stdio: 'pipe' });
}

async function waitUntilListening(
  orch: A2AOrchestrator,
  roomId: string,
  agentName: string,
  timeoutMs = 5000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!orch.isAgentWaiting(roomId, agentName)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${agentName} to enter listening state`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

function makeFakeLauncher(): NativeGuiLauncher {
  return {
    openUrl: async () => {},
    openApp: async () => {},
    spawnClaudeDesktopResume: async () => true,
  };
}

describe('Ukihashi workflow實測回归测试 (#1 - #9)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('#1 & #7: native mirroring skips historical turns, join prompts, duplicate post acks, respects toggle, keeps monotonic timestamps, and never swallows unread cursor', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-issue1-'));
    tempDirs.push(tmp);
    const appsDir = path.join(tmp, 'Applications');
    fs.mkdirSync(path.join(appsDir, 'Antigravity.app'), { recursive: true });

    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: () => {},
      launcher: makeFakeLauncher(),
      homeDir: tmp,
      appSearchDirs: [appsDir],
      platform: 'darwin',
      pollIntervalMs: 60_000,
    });

    try {
      const room = store.createRoom({ name: 'Issue1 Room', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateAgent(lead.id, { status: 'listening' });
      store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      await bridge.openNativeLead(room.id);

      // Lead actively posts into the room via CLI/MCP after takeover started
      const directLeadPost = store.createMessage({
        roomId: room.id,
        author: 'Antigravity',
        authorType: 'agent',
        body: '[TASK: 写第一章 | @DeepSeek Harness] @DeepSeek Harness 请开工',
      });
      store.updateAgent(lead.id, { lastReadMessageId: directLeadPost.id });

      const logsDir = path.join(
        tmp,
        '.gemini',
        'antigravity',
        'brain',
        'agy-conv-issue1',
        '.system_generated',
        'logs'
      );
      fs.mkdirSync(logsDir, { recursive: true });
      const transcript = path.join(logsDir, 'transcript.jsonl');

      const oneHourAgo = new Date(Date.now() - 3600_000).toISOString();
      const nowIso = new Date().toISOString();

      // Write:
      // 1) 1-hour-old historical turn (must be skipped -> no timeline inversion!)
      // 2) Ukihashi CLI join prompt + local status ack (must both be skipped!)
      // 3) Lead direct room post already happened at directLeadPost -> local status reply must be skipped!
      fs.writeFileSync(
        transcript,
        [
          JSON.stringify({
            step_index: 1,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: oneHourAgo,
            content: `<USER_REQUEST>\n1小时前的旧对话 ${room.id}\n</USER_REQUEST>`,
          }),
          JSON.stringify({
            step_index: 2,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: nowIso,
            content: `<USER_REQUEST>\n接入 Ukihashi 房间「Issue1 Room」（成员名: Antigravity）：\n1) 运行 node ~/.ukihashi/ukihashi-cli.cjs join "${room.id}" "Antigravity"\n</USER_REQUEST>`,
          }),
          JSON.stringify({
            step_index: 3,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: nowIso,
            content: '已接入房间，后台监听已启动。',
          }),
          JSON.stringify({
            step_index: 4,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: nowIso,
            content: '已派发任务给 DeepSeek Harness。',
          }),
        ].join('\n') + '\n',
        'utf8'
      );

      const firstSync = bridge.syncNow(room.id);
      expect(firstSync.syncedCount).toBe(0);
      expect(store.listMessages(room.id, 0)).toHaveLength(1);

      // Now Worker replies and a system gate pauses the room while Lead hasn't read them yet
      const workerReply = store.createMessage({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '已完成初稿，请验收。',
      });
      const gateMsg = store.createMessage({
        roomId: room.id,
        author: 'Ukihashi',
        authorType: 'system',
        body: '已达到本批自动回合上限 (6)，已挂起等待确认。',
        metadata: { gateReason: 'turn_limit' },
      });

      // Human types a genuine new message directly in Antigravity GUI (with slightly older timestamp to test clamping)
      const slightlyEarlier = new Date(Date.parse(gateMsg.createdAt) - 1000).toISOString();
      const slightlyLater = new Date(Date.now() + 2000).toISOString();
      fs.appendFileSync(
        transcript,
        [
          JSON.stringify({
            step_index: 5,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: slightlyEarlier,
            content: '<USER_REQUEST>\n帮我顺手检查下排版风格\n</USER_REQUEST>',
          }),
          JSON.stringify({
            step_index: 6,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: slightlyLater,
            content: '好的，排版整体统一。',
          }),
        ].join('\n') + '\n',
        'utf8'
      );

      const secondSync = bridge.syncNow(room.id);
      expect(secondSync.syncedCount).toBe(2);

      const allMsgs = store.listMessages(room.id, 0);
      // Timestamps MUST be monotonically non-decreasing with message ID
      for (let i = 1; i < allMsgs.length; i += 1) {
        expect(Date.parse(allMsgs[i].createdAt)).toBeGreaterThanOrEqual(
          Date.parse(allMsgs[i - 1].createdAt)
        );
      }

      // CRITICAL (#7): Lead's lastReadMessageId MUST NOT have jumped past unread workerReply / gateMsg!
      expect(store.getAgent(lead.id)!.lastReadMessageId).toBe(directLeadPost.id);
      expect(store.getAgent(lead.id)!.lastReadMessageId).toBeLessThan(workerReply.id);

      // Disabling mirrorNativeLeadTranscript in settings stops mirroring cleanly
      const settings = store.getAppSettings();
      store.setAppSettings({
        ...settings,
        orchestration: { ...settings.orchestration, mirrorNativeLeadTranscript: false },
      });
      fs.appendFileSync(
        transcript,
        `${JSON.stringify({
          step_index: 7,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(Date.now() + 4000).toISOString(),
          content: '关闭镜像后这条不应该进入房间。',
        })}\n`,
        'utf8'
      );
      const pausedSync = bridge.syncNow(room.id);
      expect(pausedSync.syncedCount).toBe(0);
      expect(pausedSync.state?.mirrorStatus).toBe('idle');
      expect(store.listMessages(room.id, 0).some((m) => m.body.includes('关闭镜像后'))).toBe(false);
    } finally {
      bridge.dispose();
      store.close();
    }
  });

  it('#3: extractMentions ignores inline code, fenced code blocks, and self-mentions; progress message with fenced @Lead does not wake Lead', async () => {
    const store = await UkihashiStore.create(null);
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, () => {}),
      new ApprovalManager(store, () => {}),
      () => {}
    );
    try {
      const room = store.createRoom({ name: 'Issue3 Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const agents = store.listAgents(room.id);

      // Inline code & multi-backtick code spans ignored
      expect(extractMentions('示例：`@Antigravity` 和 ``@DeepSeek Harness`` 不要触发', agents)).toEqual([]);
      // Fenced code blocks (``` and ~~~ and list-nested) ignored
      expect(
        extractMentions(
          '正文无提及：\n```md\n@Antigravity 请看这里\n```\n~~~txt\n@DeepSeek Harness\n~~~',
          agents
        )
      ).toEqual([]);
      // Self-mention excluded when excludeAuthor is passed
      expect(
        extractMentions('@Antigravity 自己提到自己，同时通知 @DeepSeek Harness', agents, {
          excludeAuthor: 'Antigravity',
        })
      ).toEqual(['DeepSeek Harness']);
      // Emphasis outside code still works
      expect(extractMentions('请 **@DeepSeek Harness** 确认', agents)).toEqual(['DeepSeek Harness']);

      // Exact Round-3 controlled experiment: Worker sends --progress with @Antigravity ONLY in fenced code block
      const leadAc = new AbortController();
      const leadWait = orch.waitForTurn(room.id, 'Antigravity', 10, leadAc.signal);
      await waitUntilListening(orch, room.id, 'Antigravity');

      const progMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '正在测试围栏代码块对照实验：\n```text\n@Antigravity\n```',
        metadata: { isProgress: true },
      });

      expect(progMsg.mentions).toEqual([]);
      await new Promise((r) => setTimeout(r, 40));
      // Lead MUST still be peacefully listening (NOT woken!)
      expect(orch.isAgentWaiting(room.id, 'Antigravity')).toBe(true);
      leadAc.abort();
      const leadRes = await leadWait;
      expect(leadRes.woken).toBe(false);
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('#2 & #4: Lead [DONE] [NO_ACTION] (without --final) closes active tasks, emits gateReason:done, and never wakes Worker', async () => {
    // Control tag parser checks for leading, trailing, and post-list standalone tags
    expect(extractDispatchControlTags('[DONE] [NO_ACTION]\n第一轮验收通过。')).toEqual({
      isDone: true,
      isNeedUser: false,
      isNoAction: true,
    });
    expect(extractDispatchControlTags('[NO_ACTION] 收到，无需回复。')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: true,
    });
    expect(extractDispatchControlTags('- 合并完成\n- 测试通过\n[DONE] [NO_ACTION]')).toEqual({
      isDone: true,
      isNeedUser: false,
      isNoAction: true,
    });

    const store = await UkihashiStore.create(null);
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, () => {}),
      new ApprovalManager(store, () => {}),
      () => {}
    );
    try {
      const room = store.createRoom({ name: 'Issue4 Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      // Seed active in_progress task + backlog todo task
      const activeTask = store.createTask({
        roomId: room.id,
        title: '第一轮主线任务',
        assignedAgentId: worker.id,
        createdBy: 'Antigravity',
      });
      store.updateTask(activeTask.id, { status: 'in_progress' });
      const todoTask = store.createTask({
        roomId: room.id,
        title: '远期规划待办',
        assignedAgentId: null,
        createdBy: 'Antigravity',
      });

      const workerAc = new AbortController();
      const workerWait = orch.waitForTurn(room.id, 'DeepSeek Harness', 10, workerAc.signal);
      await waitUntilListening(orch, room.id, 'DeepSeek Harness');

      // Lead posts [DONE] [NO_ACTION] WITHOUT --final, even quoting `[TASK: ... | @DeepSeek Harness]` in code
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Antigravity',
        authorType: 'agent',
        body: '第一轮 `[TASK: 历史任务 | @DeepSeek Harness]` 全部验收通过，无需回复。\n[DONE] [NO_ACTION]',
      });

      await new Promise((r) => setTimeout(r, 40));
      // Worker MUST NOT be woken!
      expect(orch.isAgentWaiting(room.id, 'DeepSeek Harness')).toBe(true);
      workerAc.abort();
      await workerWait;

      // Active task auto-closed to done; backlog todo task stays todo
      const tasksAfter = store.listTasks(room.id);
      expect(tasksAfter.find((t) => t.id === activeTask.id)?.status).toBe('done');
      expect(tasksAfter.find((t) => t.id === todoTask.id)?.status).toBe('todo');
      expect(
        store.listMessages(room.id, 0).some((m) => m.metadata?.gateReason === 'done')
      ).toBe(true);

      // Even if Worker reconnects waitForTurn right after, Lead's [DONE] [NO_ACTION] must NOT wake Worker!
      const workerAc2 = new AbortController();
      const workerWait2 = orch.waitForTurn(room.id, 'DeepSeek Harness', 10, workerAc2.signal);
      await waitUntilListening(orch, room.id, 'DeepSeek Harness');
      expect(orch.isAgentWaiting(room.id, 'DeepSeek Harness')).toBe(true);
      workerAc2.abort();
      const res2 = await workerWait2;
      expect(res2.woken).toBe(false);
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('#5 & #6 & #7: no agent_offline spam while working, --progress does not consume autoTurnCount, coordinator defaults to 16 turns, and manual continue returns missed unreadMessages', async () => {
    const store = await UkihashiStore.create(null);
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, () => {}),
      new ApprovalManager(store, () => {}),
      () => {}
    );
    try {
      // #6 Default coordinator maxAutoTurns raised from 6 -> 16
      const defaultCoord = store.createRoom({ name: 'Default Coord', mode: 'coordinator' });
      expect(defaultCoord.maxAutoTurns).toBe(16);

      const room = store.createRoom({ name: 'Issue567 Room', mode: 'coordinator', maxAutoTurns: 2 });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      // Simulate Lead actively working in its own worktree (status: 'working', not inside waitForTurn)
      store.updateAgent(lead.id, { status: 'working' });

      // Worker posts 2 silent --progress updates -> must NOT increment autoTurnCount AND must NOT emit agent_offline!
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '进度 1/2：正在编写核心模块',
        metadata: { isProgress: true },
      });
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '进度 2/2：正在跑单测',
        metadata: { isProgress: true },
      });
      expect(store.getRoom(room.id)!.autoTurnCount).toBe(0);

      // Worker posts real delivery while Lead is still working -> increments autoTurnCount to 1, still NO agent_offline!
      const delivery1 = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '第二轮交付已完成，请验收。',
      });
      expect(store.getRoom(room.id)!.autoTurnCount).toBe(1);
      expect(
        store.listMessages(room.id, 0).filter((m) => m.metadata?.noticeType === 'agent_offline')
      ).toHaveLength(0);

      // Lead finishes working and calls waitForTurn -> immediately gets all missed messages + turnBudget
      const caughtUp = await orch.waitForTurn(room.id, 'Antigravity', 5);
      expect(caughtUp.woken).toBe(true);
      expect(caughtUp.unreadMessages.some((m) => m.id === delivery1.id)).toBe(true);
      expect(caughtUp.turnBudget).toEqual({ used: 1, limit: 2, remaining: 1 });

      // Now hit turn limit (autoTurnCount: 2/2) -> pauses room with gate notice
      const delivery2 = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'DeepSeek Harness',
        authorType: 'agent',
        body: '补充一条消息导致撞上限。',
      });
      expect(store.getRoom(room.id)!.status).toBe('paused');
      const gateNotice = store
        .listMessages(room.id, 0)
        .find((m) => m.metadata?.gateReason === 'turn_limit');
      expect(gateNotice).toBeDefined();

      // #7: Click "一键继续" while Lead is NOT waiting yet -> next waitForTurn wakes with reason:'manual' AND missed messages!
      await orch.continueRoom(room.id, 'resume');
      const manualWake = await orch.waitForTurn(room.id, 'Antigravity', 5);
      expect(manualWake.woken).toBe(true);
      expect(manualWake.reason).toBe('manual');
      expect(manualWake.unreadMessages.some((m) => m.id === delivery2.id)).toBe(true);
      expect(manualWake.unreadMessages.some((m) => m.id === gateNotice!.id)).toBe(true);
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('#2 & #9: CLI transport receives CLI-native protocol, full CLI subcommands work, and merge-worktree lands verified branch to main with dry-run & role guard', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-issue29-'));
    tempDirs.push(tmpRepo);
    initGitRepo(tmpRepo);

    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: () => {},
    });

    try {
      const token = store.ensureLocalToken();
      const port = await server.start(0);
      const base = `http://127.0.0.1:${port}`;
      const room = store.createRoom({
        name: 'CLI & Merge Room',
        mode: 'coordinator',
        repoPath: tmpRepo,
        autoWorktree: true,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const callAsCli = async (name: string, args: Record<string, unknown>) => {
        const res = await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Ukihashi-Bridge-Capabilities': 'cli-wait,silent-hold,runtime-sync',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        });
        const rpc = (await res.json()) as {
          result: { isError?: boolean; content: Array<{ text: string }> };
        };
        if (rpc.result.isError) throw new Error(rpc.result.content[0].text);
        return JSON.parse(rpc.result.content[0].text) as Record<string, unknown>;
      };

      // 1) CLI join receives CLI-native protocol (ukihashi-cli.cjs, NOT ukihashi_post_message / ukihashi_wait_for_turn)
      const joinOut = (await runCli(['join', room.id, 'Antigravity', '--ticket', server.issueSessionTicket(room.id, lead.id, false)], {
        callTool: callAsCli,
        log: () => {},
      })) as { sessionKey: string; clientMode: string; protocol: string; turnBudget: { limit: number } };
      expect(joinOut.clientMode).toBe('cli');
      expect(joinOut.protocol).toContain('ukihashi-cli.cjs post');
      expect(joinOut.protocol).toContain('ukihashi-cli.cjs merge-worktree');
      expect(joinOut.protocol).not.toContain('ukihashi_post_message');
      expect(joinOut.protocol).not.toContain('ukihashi_wait_for_turn');
      expect(joinOut.turnBudget.limit).toBe(16);

      // 2) CLI task create / list / update / done + steps + handoff + inspect-worktree
      const createdTask = (await runCli(
        ['task', 'create', room.id, '实现 CLI 结单', '--session', joinOut.sessionKey, '--assignee', 'DeepSeek Harness', '--status', 'in_progress'],
        { callTool: callAsCli, log: () => {} }
      )) as { ok: boolean; task: { id: string; status: string } };
      expect(createdTask.ok).toBe(true);
      expect(createdTask.task.status).toBe('in_progress');

      const listed = (await runCli(['tasks', room.id], {
        callTool: callAsCli,
        log: () => {},
      })) as { count: number };
      expect(listed.count).toBe(1);

      const doneRes = (await runCli(['task', 'done', room.id, createdTask.task.id, '--session', joinOut.sessionKey], {
        callTool: callAsCli,
        log: () => {},
      })) as { ok: boolean; task: { status: string } };
      expect(doneRes.ok).toBe(true);
      expect(doneRes.task.status).toBe('done');

      const stepsRes = (await runCli(
        ['steps', room.id, 'Antigravity', '--session', joinOut.sessionKey, '--title', '验收计划', '--step', '检查代码:done', '--step', '合入主分支:in_progress'],
        { callTool: callAsCli, log: () => {} }
      )) as { ok: boolean; plan: { steps: Array<{ title: string; status: string }> } };
      expect(stepsRes.ok).toBe(true);
      expect(stepsRes.plan.steps).toHaveLength(2);

      // 3) Create real commit in Worker's worktree and test merge-worktree (guardrail, dry-run, actual land)
      const ensuredWorker = await wt.ensureWorktree(room, worker);
      fs.writeFileSync(path.join(ensuredWorker.worktreePath!, 'chapter1.md'), '# 第一章\n你好浮桥。\n', 'utf8');
      execFileSync('git', ['add', 'chapter1.md'], { cwd: ensuredWorker.worktreePath!, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'feat: add chapter 1'], {
        cwd: ensuredWorker.worktreePath!,
        stdio: 'pipe',
      });

      const workerSession = await callAsCli('ukihashi_join', { roomId: room.id, agentName: worker.name,
        sessionTicket: server.issueSessionTicket(room.id, worker.id, true) });
      // Worker trying to land directly to main is rejected
      await expect(
        runCli(
          ['merge-worktree', room.id, 'DeepSeek Harness', '--caller', 'DeepSeek Harness', '--session', String(workerSession.sessionKey)],
          { callTool: callAsCli, log: () => {} }
        )
      ).rejects.toThrow(/仅主控/);

      // Lead runs --dry-run preview: clean, main not mutated yet
      const dryRun = (await runCli(
        ['land', room.id, 'DeepSeek Harness', '--caller', 'Antigravity', '--session', joinOut.sessionKey, '--dry-run'],
        { callTool: callAsCli, log: () => {} }
      )) as { ok: boolean; dryRun: boolean; canMergeCleanly: boolean; aheadCount: number; conflicts: string[] };
      expect(dryRun.ok).toBe(true);
      expect(dryRun.dryRun).toBe(true);
      expect(dryRun.canMergeCleanly).toBe(true);
      expect(dryRun.aheadCount).toBe(1);
      expect(dryRun.conflicts).toEqual([]);
      expect(fs.existsSync(path.join(tmpRepo, 'chapter1.md'))).toBe(false);

      // Lead lands Worker's branch into main
      const landed = (await runCli(
        ['land', room.id, 'DeepSeek Harness', '--caller', 'Antigravity', '--session', joinOut.sessionKey, '--strategy', 'merge'],
        { callTool: callAsCli, log: () => {} }
      )) as { ok: boolean; merged: boolean; baseBranch: string; nextStepHint?: string };
      expect(landed.ok).toBe(true);
      expect(landed.merged).toBe(true);
      expect(landed.baseBranch).toBe('main');
      expect(landed.nextStepHint).toContain('回归检查');
      expect(fs.existsSync(path.join(tmpRepo, 'chapter1.md'))).toBe(true);
      expect(
        store.listMessages(room.id, 0).some((m) => m.metadata?.noticeType === 'worktree_merged')
      ).toBe(true);
    } finally {
      await server.stop();
      orch.dispose();
      store.close();
    }
  });

  it('#8: ukihashi-cli wait --timeout 0 persists through long disconnects & OS sleep clock jumps with capped exponential backoff', async () => {
    expect(isTransientError(new Error('fetch failed'))).toBe(true);
    expect(isTransientError(new Error('找不到 Ukihashi 本地运行凭据（~/.ukihashi/runtime.json）'))).toBe(true);
    expect(isTransientError(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }))).toBe(true);

    let fakeNow = 1_000_000;
    const recordedDelays: number[] = [];
    const stderrLogs: string[] = [];
    let calls = 0;

    const ac = new AbortController();
    const res = (await runWaitLoop('room_test', 'Antigravity', 0, ac.signal, {
      callTool: async () => {
        calls += 1;
        if (calls === 5) {
          // Simulate a 1-hour laptop sleep jump between attempts!
          fakeNow += 3_600_000;
        }
        if (calls <= 12) {
          throw new Error('fetch failed');
        }
        return { woken: true, reason: 'message', unreadMessages: [{ id: 99, body: 'hi' }] };
      },
      sleepFn: async (ms) => {
        recordedDelays.push(ms);
        fakeNow += ms;
      },
      nowFn: () => fakeNow,
      logStderr: (msg) => stderrLogs.push(msg),
    })) as { woken: boolean; reason: string };

    expect(res.woken).toBe(true);
    expect(res.reason).toBe('message');
    expect(calls).toBe(13);
    // Exponential backoff capped at 15_000ms: 500, 1000, 2000, 4000, 8000, 15000, 15000...
    expect(recordedDelays.slice(0, 7)).toEqual([500, 1000, 2000, 4000, 8000, 15000, 15000]);
    // Logged disconnect once and recovery once (no stderr spam)
    expect(stderrLogs).toHaveLength(2);
  });

  it('Round 2 polish #1: ask-user --help documents option object schema and CLI supports string shorthand options', async () => {
    expect(USAGE).toContain('"label"');
    expect(USAGE).toContain('"whatHappens"');

    const captured: Array<{ tool: string; args: Record<string, unknown> }> = [];
    await runCli(
      [
        'ask-user',
        'room_1',
        'Antigravity',
        '--summary',
        '二选一收尾',
        '--question',
        '选择哪种结尾？',
        '--options',
        JSON.stringify(['（推荐）开放结局：直接合入基线', '温暖尾声 | 补写 100 字后再合入']),
      ],
      {
        callTool: async (tool, args) => {
          captured.push({ tool, args });
          return { ok: true };
        },
        log: () => {},
      }
    );

    expect(captured).toHaveLength(1);
    expect(captured[0].tool).toBe('ukihashi_ask_user');
    expect(captured[0].args.options).toEqual([
      { label: '开放结局', whatHappens: '直接合入基线', recommended: true },
      { label: '温暖尾声', whatHappens: '补写 100 字后再合入' },
    ]);
  });

  it('Round 2 polish #2 & #3: merge-worktree ignores untracked .DS_Store, returns mainRepoDirtyFiles on real dirty files, and resolves unambiguous short member aliases', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-r2-polish-'));
    tempDirs.push(tmpRepo);
    initGitRepo(tmpRepo);

    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: () => {},
    });

    try {
      const token = store.ensureLocalToken();
      const port = await server.start(0);
      const base = `http://127.0.0.1:${port}`;
      const room = store.createRoom({
        name: 'Polish Room',
        mode: 'coordinator',
        repoPath: tmpRepo,
        baseBranch: 'main',
        autoWorktree: true,
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      const worker = store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Harness',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const agents = store.listAgents(room.id);
      // Unambiguous short mentions resolve to canonical full name
      expect(extractMentions('请 @DeepSeek 检查并回复', agents)).toEqual(['DeepSeek Harness']);
      expect(extractMentions('请 @dsh 补充大纲', agents)).toEqual(['DeepSeek Harness']);
      expect(extractMentions('`代码里的 @DeepSeek` 不算', agents)).toEqual([]);

      // Ensure worktree and commit a file on worker branch
      const ensured = await wt.ensureWorktree(room, worker);
      fs.writeFileSync(path.join(ensured.worktreePath!, 'outline.md'), '# Outline\n', 'utf8');
      execFileSync('git', ['add', 'outline.md'], { cwd: ensured.worktreePath!, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'feat: outline'], { cwd: ensured.worktreePath!, stdio: 'pipe' });

      const callAsCli = async (toolName: string, args: Record<string, unknown>) => {
        const res = await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Ukihashi-Bridge-Capabilities': 'cli-wait,silent-hold',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: toolName, arguments: args },
          }),
        });
        const rpc = (await res.json()) as {
          result?: { isError?: boolean; content?: Array<{ text?: string }> };
        };
        const text = rpc.result?.content?.[0]?.text ?? '';
        if (rpc.result?.isError) throw new Error(text);
        return JSON.parse(text);
      };

      const { sessionKey } = await callAsCli('ukihashi_join', { roomId: room.id, agentName: lead.name,
        sessionTicket: server.issueSessionTicket(room.id, lead.id, true) });
      // 1. Short alias `DeepSeek` works in inspect-worktree
      const inspected = (await runCli(['inspect-worktree', room.id, 'DeepSeek'], {
        callTool: callAsCli,
        log: () => {},
      })) as { ok: boolean; agentName: string };
      expect(inspected.ok).toBe(true);
      expect(inspected.agentName).toBe('DeepSeek Harness');

      // 2. Untracked .DS_Store in main repo MUST NOT block --dry-run
      fs.writeFileSync(path.join(tmpRepo, '.DS_Store'), 'junk', 'utf8');
      const dryClean = (await runCli(
        ['merge-worktree', room.id, 'DeepSeek', '--caller', 'agy', '--session', sessionKey, '--dry-run'],
        { callTool: callAsCli, log: () => {} }
      )) as {
        ok: boolean;
        canMergeCleanly: boolean;
        mainRepoDirty: boolean;
        mainRepoDirtyFiles: string[];
      };
      expect(dryClean.ok).toBe(true);
      expect(dryClean.mainRepoDirty).toBe(false);
      expect(dryClean.mainRepoDirtyFiles).toEqual([]);
      expect(dryClean.canMergeCleanly).toBe(true);

      // 3. Real untracked/modified file in main repo DOES block and explicitly lists mainRepoDirtyFiles
      fs.writeFileSync(path.join(tmpRepo, 'local-notes.txt'), 'wip\n', 'utf8');
      const dryBlocked = (await runCli(
        ['merge-worktree', room.id, 'DeepSeek', '--caller', 'agy', '--session', sessionKey, '--dry-run'],
        { callTool: callAsCli, log: () => {} }
      )) as {
        ok: boolean;
        canMergeCleanly: boolean;
        mainRepoDirty: boolean;
        mainRepoDirtyFiles: string[];
        message: string;
      };
      expect(dryBlocked.mainRepoDirty).toBe(true);
      expect(dryBlocked.mainRepoDirtyFiles).toEqual(['local-notes.txt']);
      expect(dryBlocked.canMergeCleanly).toBe(false);
      expect(dryBlocked.message).toContain('local-notes.txt');

      // Remove real dirty file (leaving .DS_Store present!) -> formal merge succeeds with short aliases!
      fs.unlinkSync(path.join(tmpRepo, 'local-notes.txt'));
      const merged = (await runCli(
        ['merge-worktree', room.id, 'DeepSeek', '--caller', 'agy', '--session', sessionKey],
        { callTool: callAsCli, log: () => {} }
      )) as { ok: boolean; merged: boolean; agentName: string };
      expect(merged.ok).toBe(true);
      expect(merged.merged).toBe(true);
      expect(merged.agentName).toBe('DeepSeek Harness');
      expect(fs.existsSync(path.join(tmpRepo, 'outline.md'))).toBe(true);

      // 4. Ambiguity guard: when a 2nd DeepSeek agent exists, `DeepSeek` is rejected cleanly
      store.createAgent({
        roomId: room.id,
        name: 'DeepSeek Coder',
        role: 'worker',
        provider: 'mcp_external',
      });
      const updatedAgents = store.listAgents(room.id);
      const amb = resolveAgentByNameOrAlias(updatedAgents, 'DeepSeek');
      expect(amb.agent).toBeNull();
      expect(amb.ambiguousMatches.map((a) => a.name).sort()).toEqual([
        'DeepSeek Coder',
        'DeepSeek Harness',
      ]);
      expect(extractMentions('请 @DeepSeek 看看', updatedAgents)).toEqual([]);
      await expect(
        runCli(['inspect-worktree', room.id, 'DeepSeek'], {
          callTool: callAsCli,
          log: () => {},
        })
      ).rejects.toThrow(/有多个匹配/);
    } finally {
      await server.stop();
      orch.dispose();
      store.close();
    }
  });
});
