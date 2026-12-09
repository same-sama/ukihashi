import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  A2AOrchestrator,
  extractDispatchControlTags,
} from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

function initGitRepo(dir: string, withInitialCommit: boolean): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@ukihashi.local'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Ukihashi Test'], { cwd: dir, stdio: 'pipe' });
  if (withInitialCommit) {
    fs.writeFileSync(path.join(dir, 'README.md'), '# Test Repo\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'chore: initial commit'], { cwd: dir, stdio: 'pipe' });
  }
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

describe('Workflow bug regressions (P0-1 through P2-7)', () => {
  it('P0-1: parses control tags strictly at trailing end of final paragraph and ignores prose mentions', async () => {
    // Mid-sentence prose mentions MUST NOT match
    expect(
      extractDispatchControlTags(
        '协议控制标记是「正文任意位置子串匹配」：我上一条消息里只是举例提到 [DONE]，系统就误判本轮完成（#642）。同一个 [NO_ACTION] 也会误吞消息。'
      )
    ).toEqual({ isDone: false, isNeedUser: false, isNoAction: false });

    expect(
      extractDispatchControlTags('我正在排查 [NEED_USER] 和 [DONE] 在日志里的表现。')
    ).toEqual({ isDone: false, isNeedUser: false, isNoAction: false });

    // Code blocks, inline code, blockquotes, lists, and non-final paragraphs MUST NOT match
    expect(extractDispatchControlTags('```\n[DONE]\n```')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('> [DONE]')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('- 示例 [DONE]')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('请不要输出 `[DONE]`')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('示例：\n\n[DONE]\n\n以上仅为说明，尚未完成。')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: false,
    });

    // Valid trailing / standalone control tags DO match
    expect(extractDispatchControlTags('全部验收通过。\n[DONE]')).toEqual({
      isDone: true,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('全部步骤已完成。[DONE]')).toEqual({
      isDone: true,
      isNeedUser: false,
      isNoAction: false,
    });
    expect(extractDispatchControlTags('收到，无需回复 [NO_ACTION]')).toEqual({
      isDone: false,
      isNeedUser: false,
      isNoAction: true,
    });
    expect(extractDispatchControlTags('请确认方案 A 还是 B [NEED_USER]')).toEqual({
      isDone: false,
      isNeedUser: true,
      isNoAction: false,
    });

    // End-to-end dispatch check: Lead quoting [DONE] and [NO_ACTION] in prose MUST still wake Worker
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});
    try {
      const room = store.createRoom({ name: 'P0-1 Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Lead',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.createAgent({
        roomId: room.id,
        name: 'Worker',
        role: 'worker',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const workerWait = orch.waitForTurn(room.id, 'Worker', 5);
      await waitUntilListening(orch, room.id, 'Worker');

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Lead',
        authorType: 'agent',
        body: '@Worker 我上一条消息里只是举例提到 [DONE]，系统就误判本轮完成；同一个 [NO_ACTION] 也会误吞消息。请你继续排查。',
      });

      const woken = await workerWait;
      expect(woken.woken).toBe(true);
      const msgs = store.listMessages(room.id, 0);
      expect(msgs.some((m) => m.body.includes('标记本轮协作完成'))).toBe(false);

      // Human message ending with [DONE] must also never trigger agent completion gate
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '帮我看一下为什么这里写了 [DONE]',
      });
      expect(
        store.listMessages(room.id, 0).some((m) => m.body.includes('标记本轮协作完成'))
      ).toBe(false);
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('P0-2: supports partial ukihashi_update_task (status-only) without wiping title/description and returns non-empty MCP errors', async () => {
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
      const room = seedDefaultTestRoom(store);

      const callMcp = async (id: number, name: string, args: Record<string, unknown>) => {
        const res = await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        });
        return (await res.json()) as {
          result: { isError?: boolean; content: Array<{ type: string; text: string }> };
        };
      };

      // Create task with title + description
      const createRes = await callMcp(1, 'ukihashi_update_task', {
        roomId: room.id,
        title: '实现 novel-stat CLI',
        description: '支持字数与重复段落统计',
        status: 'in_progress',
      });
      expect(createRes.result.isError).toBeFalsy();
      const created = JSON.parse(createRes.result.content[0].text) as {
        ok: boolean;
        task: { id: string; title: string; description: string; status: string };
      };
      expect(created.ok).toBe(true);
      expect(created.task.status).toBe('in_progress');

      // Partial update: ONLY status passed (title & description omitted!)
      const partialRes = await callMcp(2, 'ukihashi_update_task', {
        roomId: room.id,
        taskId: created.task.id,
        status: 'review',
      });
      expect(partialRes.result.isError).toBeFalsy();
      const updated = JSON.parse(partialRes.result.content[0].text) as {
        ok: boolean;
        task: { id: string; title: string; description: string; status: string };
      };
      expect(updated.ok).toBe(true);
      expect(updated.task.status).toBe('review');
      expect(updated.task.title).toBe('实现 novel-stat CLI');
      expect(updated.task.description).toBe('支持字数与重复段落统计');

      // Invalid status returns isError: true with clear non-empty text
      const invalidStatusRes = await callMcp(3, 'ukihashi_update_task', {
        roomId: room.id,
        taskId: created.task.id,
        status: 'invalid_state',
      });
      expect(invalidStatusRes.result.isError).toBe(true);
      expect(invalidStatusRes.result.content[0].text.trim().length).toBeGreaterThan(0);
      expect(invalidStatusRes.result.content[0].text).toContain('无效的任务状态');

      // Non-existent taskId returns isError: true with clear non-empty text
      const missingRes = await callMcp(4, 'ukihashi_update_task', {
        roomId: room.id,
        taskId: 'task-does-not-exist',
        status: 'done',
      });
      expect(missingRes.result.isError).toBe(true);
      expect(missingRes.result.content[0].text).toContain('找不到任务');
    } finally {
      await server.stop();
      orch.dispose();
      store.close();
    }
  });

  it('P1-3: transitions [TASK: ... | @Worker] from queued -> in_progress on claim -> review on submitDeliverable', async () => {
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});

    try {
      const room = store.createRoom({ name: 'P1-3 Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Lead',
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

      // Lead dispatches task via [TASK: ...] while Qoder is not listening yet
      const dispatchMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Lead',
        authorType: 'agent',
        body: '[TASK: 实现 novel-stat.mjs 与单测 | @Qoder]\n@Qoder 请在隔离 worktree 内完成实现与测试。',
      });

      const tasksAfterDispatch = store.listTasks(room.id);
      expect(tasksAfterDispatch).toHaveLength(1);
      expect(tasksAfterDispatch[0].assignedAgentId).toBe(worker.id);
      expect(tasksAfterDispatch[0].status).toBe('queued');
      expect(dispatchMsg.metadata?.dispatchedTaskIds).toEqual([tasksAfterDispatch[0].id]);

      // Qoder comes online via waitForTurn -> automatically claims task to in_progress
      const woken = await orch.waitForTurn(room.id, 'Qoder', 5);
      expect(woken.woken).toBe(true);
      expect(store.listTasks(room.id)[0].status).toBe('in_progress');

      // Qoder submits deliverable -> automatically advances task to review
      const leadWait = orch.waitForTurn(room.id, 'Lead', 5);
      await waitUntilListening(orch, room.id, 'Lead');

      const delivered = await orch.submitDeliverable({
        roomId: room.id,
        author: 'Qoder',
        summary: '已完成 tools/novel-stat.mjs 与 9 个单测',
        filesModified: ['tools/novel-stat.mjs', 'tools/novel-stat.test.mjs'],
        verification: 'node --test 9/9 通过',
      });
      expect(delivered.updatedTaskIds).toEqual([tasksAfterDispatch[0].id]);
      expect(store.listTasks(room.id)[0].status).toBe('review');

      const leadWoken = await leadWait;
      expect(leadWoken.woken).toBe(true);
      expect(leadWoken.instructions).toContain('强制验收提醒');
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('P1-4: Worker [DONE] in coordinator mode never closes the room round and wakes Lead to verify', async () => {
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});

    try {
      const room = store.createRoom({ name: 'P1-4 Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'dsh',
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

      const task = store.createTask({
        roomId: room.id,
        title: '返工修改 duplicates[].text',
        assignedAgentId: worker.id,
        createdBy: 'dsh',
      });
      store.updateTask(task.id, { status: 'in_progress' });

      const leadWait = orch.waitForTurn(room.id, 'dsh', 5);
      await waitUntilListening(orch, room.id, 'dsh');

      // Worker posts [DONE]
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Qoder',
        authorType: 'agent',
        body: '已按要求修改完成，9/9 测试通过。\n[DONE]',
      });

      // Must wake Lead, NOT mark the whole room round completed!
      const leadWoken = await leadWait;
      expect(leadWoken.woken).toBe(true);
      expect(
        store.listMessages(room.id, 0).some((m) => m.body.includes('标记本轮协作完成'))
      ).toBe(false);
      expect(store.listTasks(room.id)[0].status).toBe('review');

      // Only when Lead posts [DONE] does the room round close
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'dsh',
        authorType: 'agent',
        body: '全部复核通过，本轮收口。\n[DONE]',
      });
      expect(
        store
          .listMessages(room.id, 0)
          .some((m) => m.body.includes('dsh 标记本轮协作完成 ([DONE])'))
      ).toBe(true);
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('P1-5: deduplicates worktree failure notices, reports honest non-abort wording for mcp_external, and emits recovery notice', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-empty-git-'));
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});

    try {
      // Git repo with NO initial commit -> ensureWorktree fails until baseline commit exists
      initGitRepo(tmpRepo, false);

      const room = store.createRoom({
        name: 'P1-5 Repo',
        repoPath: tmpRepo,
        autoWorktree: true,
        mode: 'peer',
      });
      const extAgent = store.createAgent({
        roomId: room.id,
        name: 'Qoder',
        role: 'peer',
        provider: 'mcp_external',
      });
      const managedAgent = store.createAgent({
        roomId: room.id,
        name: 'ManagedBot',
        role: 'peer',
        provider: 'mock',
      });

      // Wake external agent twice while waiting:
      // 1st wake succeeds (does NOT abort), emits honest notice once
      const wait1 = orch.waitForTurn(room.id, 'Qoder', 5);
      await waitUntilListening(orch, room.id, 'Qoder');
      const woke1 = await orch.wakeAgent(room, extAgent, 'manual');
      expect(woke1).toBe(true);
      await wait1;

      const failNotices1 = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'worktree_failed' && m.metadata?.agentId === extAgent.id);
      expect(failNotices1).toHaveLength(1);
      expect(failNotices1[0].body).not.toContain('已中止运行');
      expect(failNotices1[0].body).toContain('外部窗口将继续沿用主仓库目录运行');

      // 2nd wake MUST NOT spam duplicate worktree failure notices
      const wait2 = orch.waitForTurn(room.id, 'Qoder', 5);
      await waitUntilListening(orch, room.id, 'Qoder');
      const woke2 = await orch.wakeAgent(room, extAgent, 'manual');
      expect(woke2).toBe(true);
      await wait2;

      const failNotices2 = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'worktree_failed' && m.metadata?.agentId === extAgent.id);
      expect(failNotices2).toHaveLength(1);

      // Managed agent truly aborts with honest abort wording
      const managedWoke = await orch.wakeAgent(room, managedAgent, 'manual');
      expect(managedWoke).toBe(false);
      const managedNotices = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'worktree_failed' && m.metadata?.agentId === managedAgent.id);
      expect(managedNotices).toHaveLength(1);
      expect(managedNotices[0].body).toContain('已中止运行以保护主工作区');

      // Add baseline commit -> next wake creates worktree AND emits recovery notice!
      fs.writeFileSync(path.join(tmpRepo, 'README.md'), '# Baseline\n', 'utf8');
      execFileSync('git', ['add', 'README.md'], { cwd: tmpRepo, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'chore: baseline'], { cwd: tmpRepo, stdio: 'pipe' });

      const wait3 = orch.waitForTurn(room.id, 'Qoder', 5);
      await waitUntilListening(orch, room.id, 'Qoder');
      await orch.wakeAgent(room, store.getAgent(extAgent.id)!, 'manual');
      const payload3 = await wait3;
      expect(payload3.worktreePath).toBeTruthy();
      expect(payload3.worktreePath).not.toBe(tmpRepo);

      const recoveryNotices = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'worktree_recovered' && m.metadata?.agentId === extAgent.id);
      expect(recoveryNotices).toHaveLength(1);
      expect(recoveryNotices[0].body).toContain('恢复隔离 Git Worktree');
    } finally {
      orch.dispose();
      store.close();
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it('P1-6: surfaces uncommitted/untracked files in ukihashi_inspect_worktree diffStat and provides external CWD note', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-wt-inspect-'));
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
      initGitRepo(tmpRepo, true);
      const room = store.createRoom({
        name: 'P1-6 Repo',
        repoPath: tmpRepo,
        autoWorktree: true,
        mode: 'coordinator',
      });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'dsh',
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

      const ensuredWorker = await wt.ensureWorktree(room, worker);
      expect(ensuredWorker.worktreePath).toBeTruthy();

      // Create an UNCOMMITTED, UNTRACKED file in Qoder's worktree
      const toolDir = path.join(ensuredWorker.worktreePath!, 'tools');
      fs.mkdirSync(toolDir, { recursive: true });
      fs.writeFileSync(
        path.join(toolDir, 'novel-stat.mjs'),
        'export function countWords(s) {\n  return s.trim().length;\n}\n',
        'utf8'
      );

      // Call ukihashi_inspect_worktree via MCP
      const token = store.ensureLocalToken();
      const port = await server.start(0);
      const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'ukihashi_inspect_worktree',
            arguments: { roomId: room.id, agentName: 'Qoder' },
          },
        }),
      });
      const rpc = (await res.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(rpc.result.isError).toBeFalsy();
      const inspected = JSON.parse(rpc.result.content[0].text) as {
        ok: boolean;
        hasWorktree: boolean;
        worktreePath: string;
        hasUncommittedChanges: boolean;
        dirtyFiles: string[];
        diffStat: string;
        files: Array<{ path: string; status: string; additions: number }>;
        hint?: string;
      };
      expect(inspected.ok).toBe(true);
      expect(inspected.hasWorktree).toBe(true);
      expect(inspected.worktreePath).toBe(ensuredWorker.worktreePath);
      expect(inspected.hasUncommittedChanges).toBe(true);
      expect(inspected.dirtyFiles).toContain('tools/novel-stat.mjs');
      expect(inspected.files.some((f) => f.path === 'tools/novel-stat.mjs' && f.status === 'untracked')).toBe(
        true
      );
      expect(inspected.diffStat).toContain('tools/novel-stat.mjs');
      expect(inspected.diffStat).toContain('(untracked)');
      expect(inspected.hint).toContain(ensuredWorker.worktreePath!);

      // External waiter payload includes explicit cwdNote explaining shell CWD != worktreePath
      await wt.ensureWorktree(room, lead);
      const leadWait = orch.waitForTurn(room.id, 'dsh', 5);
      await waitUntilListening(orch, room.id, 'dsh');
      await orch.wakeAgent(room, store.getAgent(lead.id)!, 'manual');
      const leadPayload = await leadWait;
      expect(leadPayload.workspace?.cwdNote).toContain('不会自动切换');
      expect(leadPayload.workspace?.cwdNote).toContain('ukihashi_inspect_worktree');
      expect(leadPayload.instructions).toContain('ukihashi_inspect_worktree');
    } finally {
      await server.stop();
      orch.dispose();
      store.close();
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it('P2-7: never echoes sender own messages back in unreadMessages while advancing read cursor cleanly', async () => {
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    const appr = new ApprovalManager(store, () => {});
    const orch = new A2AOrchestrator(store, wt, appr, () => {});

    try {
      const room = store.createRoom({ name: 'P2-7 Room', mode: 'peer' });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'dsh',
        role: 'peer',
        provider: 'mcp_external',
      });
      store.createAgent({
        roomId: room.id,
        name: 'Qoder',
        role: 'peer',
        provider: 'mcp_external',
      });

      // Qoder sends #1 (unread by dsh)
      const qoderMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Qoder',
        authorType: 'agent',
        body: '第一版交付已完成，请查收。',
      });

      // dsh sends #2 before reading #1 (reproduces #649)
      const selfMsg = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'dsh',
        authorType: 'agent',
        body: '我补充一下验收标准。',
      });

      // Cursor intentionally stayed before qoderMsg so qoderMsg is not skipped
      expect(store.getAgent(lead.id)!.lastReadMessageId).toBeLessThan(qoderMsg.id);

      // When dsh calls waitForTurn: receives Qoder's msg, NEVER receives its own msg, cursor advances past selfMsg
      const woken = await orch.waitForTurn(room.id, 'dsh', 5);
      expect(woken.woken).toBe(true);
      expect(woken.unreadMessages.some((m) => m.id === qoderMsg.id)).toBe(true);
      expect(woken.unreadMessages.some((m) => m.id === selfMsg.id)).toBe(false);
      expect(store.getAgent(lead.id)!.lastReadMessageId).toBe(selfMsg.id);

      // Also verify live wakeAgent waiter path filters out self-authored messages
      const liveWait = orch.waitForTurn(room.id, 'dsh', 5);
      await waitUntilListening(orch, room.id, 'dsh');
      const qoderMsg2 = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Qoder',
        authorType: 'agent',
        body: '已按新标准返工。',
        skipWake: true,
      });
      const selfMsg2 = await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'dsh',
        authorType: 'agent',
        body: '收到，准备开始核查。',
        skipWake: true,
      });
      await orch.wakeAgent(room, store.getAgent(lead.id)!, 'manual');
      const liveWoken = await liveWait;
      expect(liveWoken.woken).toBe(true);
      expect(liveWoken.unreadMessages.some((m) => m.id === qoderMsg2.id)).toBe(true);
      expect(liveWoken.unreadMessages.some((m) => m.id === selfMsg2.id)).toBe(false);
      expect(store.getAgent(lead.id)!.lastReadMessageId).toBe(selfMsg2.id);
    } finally {
      orch.dispose();
      store.close();
    }
  });
});
