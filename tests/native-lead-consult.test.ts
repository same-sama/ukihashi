import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import {
  buildNativeLeadKit,
  UKIHASHI_TEAM_END,
  UKIHASHI_TEAM_START,
  upsertNativeLeadRulesFile,
} from '../src/main/mcp/lead-rules';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { createBridgeRuntime } from '../src/mcp/bridge-core';

const FAST_CODEX_SCRIPT = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let threadId = null;
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { useragent: 'CodexAppServer/test' } });
  } else if (msg.method === 'thread/start') {
    threadId = 'thr_lead_01';
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'thread/resume') {
    threadId = msg.params.threadId;
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'turn/start') {
    const delay = Number(process.env.MOCK_CONSULT_DELAY_MS || '20');
    send({ id: msg.id, result: { turn: { id: 'turn_1' } } });
    setTimeout(() => {
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId: 'turn_1', delta: 'Codex verbatim reply on ' + threadId },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: 'turn_1', status: 'completed' } },
      });
    }, delay);
  }
});
`;

function initTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-lead-repo-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@ukihashi.local'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Ukihashi Test'], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'app.ts'), 'export const version = 1;\n');
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('Native-Lead Lightweight Mode (Direct Team Consult + Progress + Rules Kit)', () => {
  it('consults multiple heterogeneous teammates in parallel, preserves sessions, and inspects worktree diffs', async () => {
    const repoDir = initTempGitRepo();
    const store = await UkihashiStore.create(null);
    let server!: LocalServer;
    const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => server?.pushEvent(ev);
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

    try {
      const room = store.createRoom({
        name: 'Native Lead Room',
        repoPath: repoDir,
        baseBranch: 'main',
        autoWorktree: true,
      });
      const codex = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'worker',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', FAST_CODEX_SCRIPT],
        systemPrompt: '负责后端接口实现',
      });
      store.createAgent({
        roomId: room.id,
        name: 'Reviewer',
        role: 'worker',
        provider: 'mock',
        systemPrompt: '负责边界与测试评审',
      });
      store.createAgent({
        roomId: room.id,
        name: 'OfflineWin',
        role: 'worker',
        provider: 'mcp_external',
      });

      // 1. ukihashi_list_team accurately reports canDirectInvoke
      const team = (await (server as unknown as {
        handleToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
      }).handleToolCall('ukihashi_list_team', { roomId: room.id })) as {
        members: Array<{ name: string; canDirectInvoke: boolean }>;
      };
      expect(team.members.find((m) => m.name === 'Codex')?.canDirectInvoke).toBe(true);
      expect(team.members.find((m) => m.name === 'Reviewer')?.canDirectInvoke).toBe(true);
      expect(team.members.find((m) => m.name === 'OfflineWin')?.canDirectInvoke).toBe(false);

      // 2. Parallel direct consult via ukihashi_ask_agent
      const res = (await (server as unknown as {
        handleToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
      }).handleToolCall('ukihashi_ask_agent', {
        roomId: room.id,
        caller: 'Antigravity',
        agentNames: ['Codex', 'Reviewer'],
        message: '帮我审查鉴权模块并给出改动建议',
      })) as {
        ok: boolean;
        completed: boolean;
        results: Array<{
          agentName: string;
          status: string;
          reply: string;
          sessionId?: string | null;
          worktreePath?: string | null;
          branchName?: string | null;
        }>;
        displayGuidance: string;
      };

      expect(res.ok).toBe(true);
      expect(res.completed).toBe(true);
      expect(res.results).toHaveLength(2);
      const codexRes = res.results.find((r) => r.agentName === 'Codex')!;
      const revRes = res.results.find((r) => r.agentName === 'Reviewer')!;
      expect(codexRes.status).toBe('completed');
      expect(codexRes.reply).toBe('Codex verbatim reply on thr_lead_01');
      expect(codexRes.sessionId).toBe('thr_lead_01');
      expect(codexRes.worktreePath).toBeTruthy();
      expect(codexRes.branchName).toContain('ukihashi/');
      expect(revRes.status).toBe('completed');
      expect(revRes.reply.length).toBeGreaterThan(0);
      expect(res.displayGuidance).toContain('关键原话');

      // 3. Modify a file inside Codex's isolated worktree and inspect via ukihashi_inspect_worktree
      const freshCodex = store.getAgent(codex.id)!;
      expect(freshCodex.worktreePath).toBeTruthy();
      fs.writeFileSync(path.join(freshCodex.worktreePath!, 'app.ts'), 'export const version = 2;\n');

      const inspect = (await (server as unknown as {
        handleToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
      }).handleToolCall('ukihashi_inspect_worktree', {
        roomId: room.id,
        agentName: 'Codex',
        filePath: 'app.ts',
      })) as {
        ok: boolean;
        hasWorktree: boolean;
        totalAdditions: number;
        totalDeletions: number;
        filePatch: { path: string; patch: string };
      };
      expect(inspect.ok).toBe(true);
      expect(inspect.hasWorktree).toBe(true);
      expect(inspect.totalAdditions).toBe(1);
      expect(inspect.totalDeletions).toBe(1);
      expect(inspect.filePatch.patch).toContain('+export const version = 2;');

      // 4. Remote guests are blocked from invoking ukihashi_ask_agent or ukihashi_inspect_worktree
      await expect(
        (server as unknown as {
          handleToolCall: (
            name: string,
            args: Record<string, unknown>,
            signal?: AbortSignal,
            opts?: { isRemote?: boolean }
          ) => Promise<unknown>;
        }).handleToolCall(
          'ukihashi_ask_agent',
          { roomId: room.id, agentName: 'Codex', message: 'hi' },
          undefined,
          { isRemote: true }
        )
      ).rejects.toThrow('安全护栏拦截');
    } finally {
      await server.stop();
      store.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('supports async mode + pollConsultJob and live external MCP window consults', async () => {
    const store = await UkihashiStore.create(null);
    let server!: LocalServer;
    const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => server?.pushEvent(ev);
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

    const prevDelay = process.env.MOCK_CONSULT_DELAY_MS;
    process.env.MOCK_CONSULT_DELAY_MS = '120';

    try {
      const room = seedDefaultTestRoom(store);
      store.createAgent({
        roomId: room.id,
        name: 'SlowCodex',
        role: 'worker',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', FAST_CODEX_SCRIPT],
      });

      // Async mode returns immediately, pollConsultJob awaits completion
      const started = await orch.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['SlowCodex'],
        message: '后台跑个分析',
        mode: 'async',
      });
      expect(started.completed).toBe(false);
      expect(started.job.status).toBe('running');

      const polled = await orch.pollConsultJob(started.job.jobId, 5);
      expect(polled?.status).toBe('completed');
      expect(polled?.results[0].reply).toContain('Codex verbatim reply');

      // Online external MCP window consult: wake waiter -> teammate posts reply -> consult returns verbatim!
      const extRoom = store.createRoom({ name: 'Ext Consult Room' });
      const extAgent = store.createAgent({
        roomId: extRoom.id,
        name: 'LiveExt',
        role: 'worker',
        provider: 'mcp_external',
      });
      const waitTurnPromise = orch.waitForTurn(extRoom.id, extAgent.name, 10);
      await new Promise((r) => setTimeout(r, 15));
      const extConsultPromise = orch.consultAgents({
        roomId: extRoom.id,
        caller: 'Lead',
        targets: ['LiveExt'],
        message: '帮我看下设计稿',
        mode: 'sync',
        waitTimeoutSec: 10,
      });

      const woken = await waitTurnPromise;
      expect(woken.woken).toBe(true);
      expect(woken.instructions).toContain('帮我看下设计稿');

      await orch.postMessageAndDispatch({
        roomId: extRoom.id,
        author: 'LiveExt',
        authorType: 'agent',
        body: '设计稿整体很清爽，建议按钮圆角统一为 10px。\n[DONE]',
      });

      const extRes = await extConsultPromise;
      expect(extRes.completed).toBe(true);
      expect(extRes.job.results[0].reply).toBe('设计稿整体很清爽，建议按钮圆角统一为 10px。\n[DONE]');
    } finally {
      if (prevDelay === undefined) delete process.env.MOCK_CONSULT_DELAY_MS;
      else process.env.MOCK_CONSULT_DELAY_MS = prevDelay;
      await server.stop();
      store.close();
    }
  });

  it('emits periodic MCP notifications/progress heartbeats while ukihashi_ask_agent is running', async () => {
    const out: Array<Record<string, unknown>> = [];
    const bridge = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'tok',
        isRemoteTarget: false,
        progressHeartbeatMs: 30,
        postMcp: async () => {
          await new Promise((r) => setTimeout(r, 110));
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 55,
              result: { content: [{ type: 'text', text: '{"ok":true}' }] },
            }),
          };
        },
      },
      (msg) => out.push(msg as Record<string, unknown>),
      (raw) => out.push(JSON.parse(raw) as Record<string, unknown>)
    );

    vi.useFakeTimers();
    try {
      const request = bridge.handleLine(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 55,
          method: 'tools/call',
          params: {
            name: 'ukihashi_ask_agent',
            arguments: { agentNames: ['Codex', 'Claude'], message: 'check code' },
            _meta: { progressToken: 'prog-ask-1' },
          },
        })
      );
      await vi.advanceTimersByTimeAsync(120);
      await request;
    } finally {
      vi.useRealTimers();
    }

    const progressMsgs = out.filter((m) => m.method === 'notifications/progress');
    expect(progressMsgs.length).toBeGreaterThanOrEqual(2);
    const params = progressMsgs[0].params as { progressToken: string; message: string };
    expect(params.progressToken).toBe('prog-ask-1');
    expect(params.message).toContain('Codex, Claude');
    expect(out.some((m) => m.id === 55)).toBe(true);
  });

  it('generates NativeLeadKit and idempotently upserts AGENTS.md / CLAUDE.md without touching user rules', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-lead-rules-'));
    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'Team Alpha', repoPath: tmpRepo });
      store.createAgent({
        roomId: room.id,
        name: 'Codex',
        provider: 'codex_app_server',
        systemPrompt: '专注后端实现与单测',
      });
      const members = [
        {
          id: 'a1',
          name: 'Codex',
          role: 'worker' as const,
          provider: 'codex_app_server' as const,
          status: 'idle' as const,
          model: '',
          systemPrompt: '专注后端实现与单测',
          worktreePath: null,
          branchName: null,
          hasSession: false,
          canDirectInvoke: true,
          isRemote: false,
        },
      ];

      // Pre-populate user custom rules in AGENTS.md
      const agentsMdPath = path.join(tmpRepo, 'AGENTS.md');
      fs.writeFileSync(agentsMdPath, '# My Project Rules\n- Always run tests.\n', 'utf8');

      const kit1 = buildNativeLeadKit({ room, members });
      expect(kit1.agentsMdInstalled).toBe(false);
      expect(kit1.quickPrompt).toContain('ukihashi_ask_agent');

      upsertNativeLeadRulesFile({
        repoPath: tmpRepo,
        targetFile: 'AGENTS.md',
        rulesMarkdown: kit1.rulesMarkdown,
      });

      const afterFirst = fs.readFileSync(agentsMdPath, 'utf8');
      expect(afterFirst).toContain('# My Project Rules');
      expect(afterFirst).toContain(UKIHASHI_TEAM_START);
      expect(afterFirst).toContain('Codex');

      // Update a second time with an extra member -> replaces ONLY managed block, no duplication!
      const kit2 = buildNativeLeadKit({
        room,
        members: [
          ...members,
          {
            ...members[0],
            id: 'a2',
            name: 'Claude',
            provider: 'claude_cli',
            systemPrompt: '专注代码审查',
          },
        ],
      });
      expect(kit2.agentsMdInstalled).toBe(true);
      upsertNativeLeadRulesFile({
        repoPath: tmpRepo,
        targetFile: 'AGENTS.md',
        rulesMarkdown: kit2.rulesMarkdown,
      });

      const afterSecond = fs.readFileSync(agentsMdPath, 'utf8');
      expect(afterSecond.split(UKIHASHI_TEAM_START)).toHaveLength(2);
      expect(afterSecond.split(UKIHASHI_TEAM_END)).toHaveLength(2);
      expect(afterSecond).toContain('# My Project Rules');
      expect(afterSecond).toContain('Claude');
    } finally {
      store.close();
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it('QA P1 #1: fails closed without modifying main repo when Git Worktree creation fails (0 commits)', async () => {
    const unbornRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-unborn-repo-'));
    execFileSync('git', ['init', '-b', 'main'], { cwd: unbornRepo, stdio: 'ignore' });
    const store = await UkihashiStore.create(null);
    let server!: LocalServer;
    const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => server?.pushEvent(ev);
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

    const WRITE_FILE_CODEX_SCRIPT = `
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let threadId = null;
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { useragent: 'CodexAppServer/test' } });
  } else if (msg.method === 'thread/start') {
    threadId = 'thr_unborn';
    send({ id: msg.id, result: { thread: { id: threadId } } });
  } else if (msg.method === 'turn/start') {
    fs.writeFileSync(path.join(process.cwd(), 'leaked-into-root.txt'), 'SHOULD NOT EXIST');
    send({ id: msg.id, result: { turn: { id: 'turn_1' } } });
    send({ method: 'item/agentMessage/delta', params: { threadId, turnId: 'turn_1', delta: 'wrote file' } });
    send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn_1', status: 'completed' } } });
  }
});
`;

    try {
      const room = store.createRoom({
        name: 'Unborn Repo Room',
        repoPath: unbornRepo,
        baseBranch: 'main',
        autoWorktree: true,
      });
      store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'worker',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', WRITE_FILE_CODEX_SCRIPT],
      });

      const res = await orch.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['Codex'],
        message: '写一个文件',
        mode: 'sync',
        waitTimeoutSec: 10,
      });

      expect(res.job.status).toBe('error');
      expect(res.job.results[0].status).toBe('error');
      expect(res.job.results[0].worktreePath).toBeNull();
      expect(res.job.results[0].branchName).toBeNull();
      expect(res.job.results[0].error).toContain('隔离 Git Worktree');
      expect(res.job.results[0].error).toContain('保护主工作区');
      expect(fs.existsSync(path.join(unbornRepo, 'leaked-into-root.txt'))).toBe(false);
    } finally {
      await server.stop();
      store.close();
      fs.rmSync(unbornRepo, { recursive: true, force: true });
    }
  });

  it('QA P1 #2: refuses to overwrite CLAUDE.md / AGENTS.md when markers are unbalanced or corrupted', async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-corrupt-rules-'));
    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'Corrupt Rules Room', repoPath: tmpRepo });
      const kit = buildNativeLeadKit({ room, members: [] });
      const claudeMd = path.join(tmpRepo, 'CLAUDE.md');

      // Case 1: orphan START marker without END, followed by project test command (exact QA repro)
      const orphanStartContent = `${UKIHASHI_TEAM_START}\n残缺旧配置\n\n# Project Test Command\nnpm run test:e2e\n`;
      fs.writeFileSync(claudeMd, orphanStartContent, 'utf8');
      expect(buildNativeLeadKit({ room, members: [] }).claudeMdInstalled).toBe(false);
      expect(() =>
        upsertNativeLeadRulesFile({
          repoPath: tmpRepo,
          targetFile: 'CLAUDE.md',
          rulesMarkdown: kit.rulesMarkdown,
        })
      ).toThrow(/规则标记.*已中止写入/);
      expect(fs.readFileSync(claudeMd, 'utf8')).toBe(orphanStartContent);

      // Case 2: reversed END before START
      const reversedContent = `${UKIHASHI_TEAM_END}\nkeep me\n${UKIHASHI_TEAM_START}\n`;
      fs.writeFileSync(claudeMd, reversedContent, 'utf8');
      expect(() =>
        upsertNativeLeadRulesFile({
          repoPath: tmpRepo,
          targetFile: 'CLAUDE.md',
          rulesMarkdown: kit.rulesMarkdown,
        })
      ).toThrow(/规则标记.*已中止写入/);
      expect(fs.readFileSync(claudeMd, 'utf8')).toBe(reversedContent);

      // Case 3: duplicated marker pairs
      const duplicatedContent = `${UKIHASHI_TEAM_START}\na\n${UKIHASHI_TEAM_END}\nkeep me\n${UKIHASHI_TEAM_START}\nb\n${UKIHASHI_TEAM_END}\n`;
      fs.writeFileSync(claudeMd, duplicatedContent, 'utf8');
      expect(() =>
        upsertNativeLeadRulesFile({
          repoPath: tmpRepo,
          targetFile: 'CLAUDE.md',
          rulesMarkdown: kit.rulesMarkdown,
        })
      ).toThrow(/规则标记.*已中止写入/);
      expect(fs.readFileSync(claudeMd, 'utf8')).toBe(duplicatedContent);
    } finally {
      store.close();
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it('QA P1 #3: completes external consult ONLY on explicit final submission (isFinal/[DONE]/deliverable), never on plain updates or wait_for_turn', async () => {
    const store = await UkihashiStore.create(null);
    let server!: LocalServer;
    const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => server?.pushEvent(ev);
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
    const callTool = (name: string, args: Record<string, unknown>) =>
      (
        server as unknown as {
          handleToolCall: (n: string, a: Record<string, unknown>) => Promise<Record<string, unknown>>;
        }
      ).handleToolCall(name, args);

    try {
      const room = store.createRoom({ name: 'External Progress Room' });
      store.createAgent({
        roomId: room.id,
        name: 'ExtProg',
        role: 'worker',
        provider: 'mcp_external',
      });

      // Subcase A: progress update + natural prose update ("我先跑一轮测试，结果稍后发。") + re-entering wait_for_turn MUST ALL keep job running
      const wait1 = orch.waitForTurn(room.id, 'ExtProg', 10);
      await new Promise((r) => setTimeout(r, 15));
      const started = await orch.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['ExtProg'],
        message: '排查线上超时问题',
        mode: 'async',
        waitTimeoutSec: 10,
      });
      await wait1;

      const progRes1 = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '进度：刚开始处理。',
      });
      expect(progRes1.consultPending).toBe(true);

      // Exact QA retest repro: natural interim message without "进度：" prefix, THEN re-enter wait_for_turn!
      const progRes2 = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '我先跑一轮测试，结果稍后发。',
      });
      expect(progRes2.consultPending).toBe(true);

      // Exact QA inline-quote repro: quoting 『[DONE]』 inside prose MUST NOT falsely complete!
      const progResQuote = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '我正在检查为什么日志里会打印『[DONE]』，稍后给你结果。',
      });
      expect(progResQuote.consultPending).toBe(true);

      // Exact QA Markdown counterexample 1: 4-space (and tab) indented code block containing [DONE]
      const progResIndented = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '仍在排查，日志里有这一行：\n\n    [DONE]\n\t[NEED_USER]',
      });
      expect(progResIndented.consultPending).toBe(true);

      // Exact QA Markdown counterexample 2: inline code span + [DONE] on same line ("`lint` [DONE]")
      const progResInlineStep = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '`lint` [DONE]\n集成测试还在跑。',
      });
      expect(progResInlineStep.consultPending).toBe(true);

      // Fenced code block (4-backtick nested fence) & blockquote containing [DONE] MUST NOT complete
      const progResFenced = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '````markdown\n```\n[DONE]\n```\n````\n> [DONE]',
      });
      expect(progResFenced.consultPending).toBe(true);

      // Even explicit isProgress: true with standalone [DONE] line MUST remain non-final
      const progRes3 = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '子步骤完成，总任务仍在继续\n[DONE]',
        isProgress: true,
      });
      expect(progRes3.consultPending).toBe(true);

      const ac = new AbortController();
      const reWait = orch.waitForTurn(room.id, 'ExtProg', 10, ac.signal);
      await new Promise((r) => setTimeout(r, 20));

      // Re-entering wait_for_turn MUST NOT complete the consult!
      const expectedProgress = [
        '进度：刚开始处理。',
        '我先跑一轮测试，结果稍后发。',
        '我正在检查为什么日志里会打印『[DONE]』，稍后给你结果。',
        '仍在排查，日志里有这一行：\n\n    [DONE]\n\t[NEED_USER]',
        '`lint` [DONE]\n集成测试还在跑。',
        '````markdown\n```\n[DONE]\n```\n````\n> [DONE]',
        '子步骤完成，总任务仍在继续\n[DONE]',
      ];
      const midPoll = await orch.pollConsultJob(started.job.jobId, 0);
      expect(midPoll?.status).toBe('running');
      expect(midPoll?.results[0].status).toBe('running');
      expect(midPoll?.results[0].reply).toBe('');
      expect(midPoll?.results[0].progressUpdates).toEqual(expectedProgress);

      ac.abort();
      await reWait;

      // Explicit final reply with standalone [DONE] line AFTER a fenced code block resolves immediately
      const finalBodyWithFence = '```log\n[DONE]\n```\n已完成排查：连接池未释放导致超时。\n[DONE]';
      const doneRes = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: finalBodyWithFence,
      });
      expect(doneRes.consultPending).toBeUndefined();

      const finalPoll = await orch.pollConsultJob(started.job.jobId, 5);
      expect(finalPoll?.status).toBe('completed');
      expect(finalPoll?.results[0].reply).toBe(finalBodyWithFence);
      expect(finalPoll?.results[0].progressUpdates).toEqual(expectedProgress);

      // Subcase B: explicit isFinal: true completes cleanly even without [DONE] tag in body
      const wait2 = orch.waitForTurn(room.id, 'ExtProg', 10);
      await new Promise((r) => setTimeout(r, 15));
      const started2 = await orch.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['ExtProg'],
        message: '检查配置差异',
        mode: 'async',
        waitTimeoutSec: 10,
      });
      await wait2;

      const finalFlagRes = await callTool('ukihashi_post_message', {
        roomId: room.id,
        author: 'ExtProg',
        body: '配置差异已核对：只有超时阈值不同。',
        isFinal: true,
      });
      expect(finalFlagRes.consultPending).toBeUndefined();

      const finalPoll2 = await orch.pollConsultJob(started2.job.jobId, 5);
      expect(finalPoll2?.status).toBe('completed');
      expect(finalPoll2?.results[0].reply).toBe('配置差异已核对：只有超时阈值不同。');

      // Subcase C: ukihashi_submit_deliverable in coordinator mode immediately fulfills consult
      const coordRoom = store.createRoom({ name: 'Coord Deliverable Room', mode: 'coordinator' });
      const lead = store.createAgent({
        roomId: coordRoom.id,
        name: 'Lead',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(coordRoom.id, { leadAgentId: lead.id });
      store.createAgent({
        roomId: coordRoom.id,
        name: 'ExtDeliv',
        role: 'worker',
        provider: 'mcp_external',
      });
      const waitDeliv = orch.waitForTurn(coordRoom.id, 'ExtDeliv', 10);
      await new Promise((r) => setTimeout(r, 15));
      const delivConsult = orch.consultAgents({
        roomId: coordRoom.id,
        caller: 'Lead',
        targets: ['ExtDeliv'],
        message: '提交修复交付',
        mode: 'sync',
        waitTimeoutSec: 10,
      });
      await waitDeliv;

      await orch.submitDeliverable({
        roomId: coordRoom.id,
        author: 'ExtDeliv',
        summary: '已修复空指针并补单测',
        filesModified: ['src/app.ts'],
        verification: 'vitest 100% 通过',
      });
      const delivRes = await delivConsult;
      expect(delivRes.completed).toBe(true);
      expect(delivRes.job.results[0].reply).toContain('已修复空指针并补单测');
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('QA P2 #4: never evicts running consult jobs under load and persists jobId across SQLite restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-job-persist-'));
    const dbPath = path.join(tmpDir, 'ukihashi.sqlite3');

    const store1 = await UkihashiStore.create(dbPath);
    const emit1 = () => {};
    const wt1 = new WorktreeManager(store1, emit1);
    const appr1 = new ApprovalManager(store1, emit1);
    const orch1 = new A2AOrchestrator(store1, wt1, appr1, emit1);

    let completedJobId = '';
    let interruptedJobId = '';
    let oldestFinishedJobId = '';

    try {
      const room = store1.createRoom({ name: 'Job Durability Room' });
      store1.createAgent({
        roomId: room.id,
        name: 'LongExt',
        role: 'worker',
        provider: 'mcp_external',
      });
      store1.createAgent({
        roomId: room.id,
        name: 'FastMock',
        role: 'worker',
        provider: 'mock',
      });
      store1.createAgent({
        roomId: room.id,
        name: 'BurstOffline',
        role: 'worker',
        provider: 'mcp_external',
      });
      store1.createAgent({
        roomId: room.id,
        name: 'SessionCodex',
        role: 'worker',
        provider: 'codex_app_server',
        command: process.execPath,
        args: ['-e', FAST_CODEX_SCRIPT],
      });

      // 0. Create an early completed job that will later be evicted from the 200-entry RAM cache
      const earlyCompleted = await orch1.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['FastMock'],
        message: '早期完成的任务',
        mode: 'sync',
        waitTimeoutSec: 10,
      });
      oldestFinishedJobId = earlyCompleted.job.jobId;
      expect(earlyCompleted.job.status).toBe('completed');

      // 1. Start a long-running job on LongExt
      const waitLong = orch1.waitForTurn(room.id, 'LongExt', 15);
      await new Promise((r) => setTimeout(r, 15));
      const longJob = await orch1.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['LongExt'],
        message: '长耗时任务，请保持运行',
        mode: 'async',
        waitTimeoutSec: 30,
      });
      await waitLong;

      // 2. Dispatch & finish 210 newer jobs (> old 100 cap and > 200 RAM cache cap)
      for (let i = 0; i < 210; i += 1) {
        await orch1.consultAgents({
          roomId: room.id,
          caller: 'Lead',
          targets: ['BurstOffline'],
          message: `短任务 #${i}`,
          mode: 'sync',
          waitTimeoutSec: 10,
        });
      }

      // The original still-running job MUST NOT be evicted!
      const stillRunning = await orch1.pollConsultJob(longJob.job.jobId, 0);
      expect(stillRunning).not.toBeNull();
      expect(stillRunning?.status).toBe('running');

      // Even the oldest finished job evicted from RAM is still queryable via SQLite fallback!
      const oldestFromDb = await orch1.pollConsultJob(oldestFinishedJobId, 0);
      expect(oldestFromDb).not.toBeNull();
      expect(oldestFromDb?.status).toBe('completed');

      // Finish LongExt and verify it completes cleanly under its original jobId
      await orch1.postMessageAndDispatch({
        roomId: room.id,
        author: 'LongExt',
        authorType: 'agent',
        body: '长任务顺利完工\n[DONE]',
      });
      const finishedLong = await orch1.pollConsultJob(longJob.job.jobId, 5);
      expect(finishedLong?.status).toBe('completed');
      expect(finishedLong?.results[0].reply).toBe('长任务顺利完工\n[DONE]');

      // 3. Create one completed Codex job (with sessionId) and one still-running job right before "restart"
      const codexDone = await orch1.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['SessionCodex'],
        message: '第一轮会话',
        mode: 'sync',
        waitTimeoutSec: 10,
      });
      completedJobId = codexDone.job.jobId;
      expect(codexDone.job.results[0].sessionId).toBe('thr_lead_01');

      // Simulate an in-flight job on SessionCodex persisted right before app restart
      const waitRestart = orch1.waitForTurn(room.id, 'LongExt', 15);
      await new Promise((r) => setTimeout(r, 15));
      const inFlight = await orch1.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['LongExt'],
        message: '重启前尚未完成的任务',
        mode: 'async',
        waitTimeoutSec: 30,
      });
      await waitRestart;
      interruptedJobId = inFlight.job.jobId;
      // Attach a sessionId to LongExt to verify startup recovery carries forward latest sessionId
      const longExtAgent = store1.findAgentByName(room.id, 'LongExt')!;
      store1.updateAgent(longExtAgent.id, { sessionId: 'sess_ext_preserved' });
    } finally {
      store1.close();
    }

    // 4. Reopen SQLite as a fresh app instance after restart
    const store2 = await UkihashiStore.create(dbPath);
    try {
      const recoveredCount = store2.markInterruptedConsultJobsOnStartup();
      expect(recoveredCount).toBe(1);

      const emit2 = () => {};
      const orch2 = new A2AOrchestrator(
        store2,
        new WorktreeManager(store2, emit2),
        new ApprovalManager(store2, emit2),
        emit2
      );

      // Completed job is still queryable after restart!
      const restoredDone = await orch2.pollConsultJob(completedJobId, 0);
      expect(restoredDone).not.toBeNull();
      expect(restoredDone?.status).toBe('completed');
      expect(restoredDone?.results[0].reply).toBe('Codex verbatim reply on thr_lead_01');
      expect(restoredDone?.results[0].sessionId).toBe('thr_lead_01');

      // Previously running job is marked interrupted (not lost!) and preserves sessionId
      const restoredInterrupted = await orch2.pollConsultJob(interruptedJobId, 0);
      expect(restoredInterrupted).not.toBeNull();
      expect(restoredInterrupted?.status).toBe('error');
      expect(restoredInterrupted?.results[0].status).toBe('error');
      expect(restoredInterrupted?.results[0].error).toContain('重启');
      expect(restoredInterrupted?.results[0].sessionId).toBe('sess_ext_preserved');
    } finally {
      store2.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('QA shutdown race: aborting an active MCP waiter after store.close() or during orchestrator.dispose() never throws out-of-memory', async () => {
    // 1. Worst-case simultaneous race: store.close() happens BEFORE bridge abort fires
    const store1 = await UkihashiStore.create(null);
    const emit1 = () => {};
    const orch1 = new A2AOrchestrator(
      store1,
      new WorktreeManager(store1, emit1),
      new ApprovalManager(store1, emit1),
      emit1
    );
    const room1 = store1.createRoom({ name: 'Shutdown Race Room 1' });
    store1.createAgent({
      roomId: room1.id,
      name: 'ExtExit1',
      role: 'worker',
      provider: 'mcp_external',
    });
    const ac1 = new AbortController();
    const wait1 = orch1.waitForTurn(room1.id, 'ExtExit1', 30, ac1.signal);
    await new Promise((r) => setTimeout(r, 15));

    // Close DB first, then disconnect/abort the live waiter (exact exit-together.log stack)
    store1.close();
    expect(() => ac1.abort()).not.toThrow();
    const payload1 = await wait1;
    expect(payload1.woken).toBe(false);
    expect(payload1.reason).toBe('stopped');

    // 2. Normal graceful shutdown order: orchestrator.dispose() -> store.close() -> late abort
    const store2 = await UkihashiStore.create(null);
    const emit2 = () => {};
    const orch2 = new A2AOrchestrator(
      store2,
      new WorktreeManager(store2, emit2),
      new ApprovalManager(store2, emit2),
      emit2
    );
    const room2 = store2.createRoom({ name: 'Shutdown Race Room 2' });
    store2.createAgent({
      roomId: room2.id,
      name: 'ExtExit2',
      role: 'worker',
      provider: 'mcp_external',
    });
    const ac2 = new AbortController();
    const wait2 = orch2.waitForTurn(room2.id, 'ExtExit2', 30, ac2.signal);
    await new Promise((r) => setTimeout(r, 15));

    orch2.dispose();
    store2.close();
    expect(() => ac2.abort()).not.toThrow();
    const payload2 = await wait2;
      expect(payload2.woken).toBe(false);
      expect(payload2.reason).toBe('stopped');
  });

  it('QA Markdown matrix: preserves first-line indentation and matches all 13 CommonMark/GFM control-tag scenarios via MCP', async () => {
    const store = await UkihashiStore.create(null);
    let server!: LocalServer;
    const emit = (ev: Parameters<LocalServer['pushEvent']>[0]) => server?.pushEvent(ev);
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
    const callTool = (name: string, args: Record<string, unknown>) =>
      (
        server as unknown as {
          handleToolCall: (n: string, a: Record<string, unknown>) => Promise<Record<string, unknown>>;
        }
      ).handleToolCall(name, args);

    const matrix: Array<{ name: string; body: string; expected: 'running' | 'completed' }> = [
      { name: 'IndentedQA', body: '日志内容如下，仍在排查。\n\n    [DONE]\n\n稍后再回复。', expected: 'running' },
      { name: 'InlineTaskQA', body: '`lint` [DONE]\n集成测试还在跑。', expected: 'running' },
      { name: 'TabQA', body: '日志如下：\n\n\t[NEED_USER]\n\n继续排查。', expected: 'running' },
      { name: 'QuadFenceQA', body: '````markdown\n```\n[DONE]\n```\n````\n> [NEED_USER]', expected: 'running' },
      { name: 'TildeQA', body: '~~~~log\n~~~\n[NEED_USER]\n~~~~\n日志尚未分析完。', expected: 'running' },
      { name: 'ClosedFenceQA', body: '````log\n[DONE]\n```\n````\n已完成验证。\n[DONE]', expected: 'completed' },
      { name: 'ClosedTildeQA', body: '~~~~log\n[NEED_USER]\n~~~~~\n需要你确认目标分支。\n[NEED_USER]', expected: 'completed' },
      { name: 'InlineTripleQA', body: '```打印示例```\n修复已验证。\n[DONE]', expected: 'completed' },
      { name: 'FirstIndentQA', body: '    [DONE]\n    worker still running\n\n这是截取的日志，稍后回复。', expected: 'running' },
      { name: 'FirstTabQA', body: '\t[NEED_USER]\n\tworker still running\n\n这是日志。', expected: 'running' },
      { name: 'ListCodeQA', body: '- ```log\n  [DONE]\n  ```\n\n这只是日志，测试还在跑。', expected: 'running' },
      { name: 'ListEndQA', body: '- ```log\n  tests passed\n  ```\n\n测试结束。\n[DONE]', expected: 'completed' },
      { name: 'MultilineSpanQA', body: '日志关键字是 `start\n[DONE]\nend`，我还在定位。', expected: 'running' },
    ];

    try {
      const room = store.createRoom({ name: 'Markdown Matrix Room' });
      for (const tc of matrix) {
        store.createAgent({
          roomId: room.id,
          name: tc.name,
          role: 'worker',
          provider: 'mcp_external',
        });
        const waitP = orch.waitForTurn(room.id, tc.name, 10);
        await new Promise((r) => setTimeout(r, 10));
        const started = await orch.consultAgents({
          roomId: room.id,
          caller: 'Lead',
          targets: [tc.name],
          message: `测试 ${tc.name}`,
          mode: 'async',
          waitTimeoutSec: 10,
        });
        await waitP;

        const postRes = await callTool('ukihashi_post_message', {
          roomId: room.id,
          author: tc.name,
          body: tc.body,
        });
        const polled = await orch.pollConsultJob(started.job.jobId, tc.expected === 'completed' ? 5 : 0);

        expect(polled?.status, `${tc.name} status`).toBe(tc.expected);
        const storedMsg = postRes.message as { body: string };
        expect(storedMsg.body, `${tc.name} storedBody`).toBe(tc.body);
        if (tc.expected === 'running') {
          expect(postRes.consultPending, `${tc.name} consultPending`).toBe(true);
          expect(polled?.results[0].reply, `${tc.name} reply`).toBe('');
          expect(polled?.results[0].progressUpdates, `${tc.name} progress`).toEqual([tc.body]);
        } else {
          expect(postRes.consultPending, `${tc.name} consultPending`).toBeUndefined();
          expect(polled?.results[0].reply, `${tc.name} reply`).toBe(tc.body);
        }
      }
    } finally {
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});
