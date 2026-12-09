import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { inspectAntigravityTranscriptPendingTool } from '../src/main/mcp/native-attention-monitor';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import {
  extractUkihashiCliInvocation,
  getClientNoOpStdout,
  normalizeHookPayload,
} from '../src/mcp/hook-probe';
import type { UkihashiEvent } from '../src/shared/types';

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Native attention detection, permission watchdog, and listening presence', () => {
  it('parses Antigravity camelCase toolCall for ask_question and ukihashi-cli.cjs auto-binding', () => {
    const qPayload = normalizeHookPayload('antigravity', 'PreToolUse', {
      hookEventName: 'PreToolUse',
      conversationId: 'conv-agy-1001',
      transcriptPath: '/tmp/conv-agy-1001/transcript.jsonl',
      workspacePaths: ['/Users/k/project'],
      toolCall: {
        id: 'tc-1',
        name: 'ask_question',
        args: {
          questions: [
            {
              question: '接下来要优先改哪一版结构？',
              options: ['(Recommended) 先重写第三章节奏', '先补全人物设定卡'],
            },
          ],
        },
      },
    });

    expect(qPayload.phase).toBe('waiting_user_input');
    expect(qPayload.attentionKind).toBe('question');
    expect(qPayload.attentionPrompt).toContain('接下来要优先改哪一版结构');
    expect(qPayload.attentionOptions).toEqual([
      '(Recommended) 先重写第三章节奏',
      '先补全人物设定卡',
    ]);
    expect(qPayload.sessionId).toBe('conv-agy-1001');
    expect(qPayload.transcriptPath).toBe('/tmp/conv-agy-1001/transcript.jsonl');
    expect(qPayload.cwd).toBe('/Users/k/project');
    expect(getClientNoOpStdout('antigravity', 'PreToolUse')).toBeNull();

    // Shell command invoking ukihashi-cli.cjs auto-binds roomId & agentName and marks fastPermissionTool
    const cliPayload = normalizeHookPayload('antigravity', 'PreToolUse', {
      hookEventName: 'PreToolUse',
      conversationId: 'conv-agy-1001',
      toolCall: {
        id: 'tc-2',
        name: 'run_command',
        args: {
          CommandLine:
            'node ~/.ukihashi/ukihashi-cli.cjs wait "room_abc123" "Antigravity" --timeout 0',
        },
      },
    });

    expect(cliPayload.phase).toBe('tool_use');
    expect(cliPayload.isUkihashiTool).toBe(true);
    expect(cliPayload.isUkihashiCliCommand).toBe(true);
    expect(cliPayload.permissionLikely).toBe(true);
    expect(cliPayload.fastPermissionTool).toBe(true);
    expect(cliPayload.roomId).toBe('room_abc123');
    expect(cliPayload.agentName).toBe('Antigravity');

    expect(
      extractUkihashiCliInvocation('node /Users/k/.ukihashi/ukihashi-cli.cjs post room-9 "DeepSeek Harness" "hi"')
    ).toEqual({
      subcommand: 'post',
      roomId: 'room-9',
      agentName: 'DeepSeek Harness',
    });
  });

  it('normalizes Claude PermissionRequest and Notification hook events', () => {
    const perm = normalizeHookPayload('claude', 'PermissionRequest', {
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf dist && npm run build' },
      session_id: 'claude-sess-1',
    });
    expect(perm.phase).toBe('waiting_permission');
    expect(perm.attentionKind).toBe('permission');
    expect(perm.attentionPrompt).toContain('npm run build');

    const notifChoice = normalizeHookPayload('claude', 'Notification', {
      notification_type: 'elicitation_dialog',
      message: '请选择部署环境',
      session_id: 'claude-sess-1',
    });
    expect(notifChoice.phase).toBe('waiting_user_input');
    expect(notifChoice.attentionKind).toBe('question');
    expect(notifChoice.attentionPrompt).toBe('请选择部署环境');

    const notifPerm = normalizeHookPayload('claude', 'Notification', {
      notification_type: 'permission_prompt',
      message: 'Allow running shell command?',
      session_id: 'claude-sess-1',
    });
    expect(notifPerm.phase).toBe('waiting_permission');
    expect(notifPerm.attentionKind).toBe('permission');
  });

  it('triggers permission watchdog on stalled PreToolUse and cancels cleanly on PostToolUse or dismiss', async () => {
    const store = await UkihashiStore.create(null);
    const events: UkihashiEvent[] = [];
    const emit = (ev: UkihashiEvent) => events.push(ev);
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: emit,
    });

    try {
      const room = seedDefaultTestRoom(store);
      const agy = store.findAgentByName(room.id, 'Antigravity')!;

      // 1. Stalled write_file triggers fast watchdog -> waiting_permission + waiting_approval
      server.handleHookEvent(
        {
          source: 'antigravity',
          phase: 'tool_use',
          toolName: 'write_file',
          toolActionSummary: '/repo/chapters/ch01.md',
          permissionLikely: true,
          fastPermissionTool: true,
          roomId: room.id,
          agentName: agy.name,
          sessionId: 'agy-s1',
        },
        0,
        { fastWatchdogMs: 35, slowWatchdogMs: 80 }
      );
      expect(store.getAgent(agy.id)?.status).toBe('working');
      expect(server.getRoomActivities(room.id)[0]?.phase).toBe('tool_use');

      await sleep(70);

      const actAfterWatchdog = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(actAfterWatchdog?.phase).toBe('waiting_permission');
      expect(actAfterWatchdog?.attentionKind).toBe('permission');
      expect(actAfterWatchdog?.attentionPrompt).toBe('/repo/chapters/ch01.md');
      expect(actAfterWatchdog?.attentionUncertain).toBe(false);
      expect(actAfterWatchdog?.nativeAppName).toBe('Antigravity');
      expect(store.getAgent(agy.id)?.status).toBe('waiting_approval');

      // 2. Dismiss restores status & clears attention banner
      expect(server.dismissNativeAttention(room.id, agy.id)).toBe(true);
      expect(store.getAgent(agy.id)?.status).toBe('working');
      expect(server.getRoomActivities(room.id).find((a) => a.agentId === agy.id)?.attentionKind).toBeNull();

      // 3. PostToolUse arriving before watchdog cancels it completely
      server.handleHookEvent(
        {
          source: 'antigravity',
          phase: 'tool_use',
          toolName: 'edit_file',
          permissionLikely: true,
          fastPermissionTool: true,
          roomId: room.id,
          agentName: agy.name,
          sessionId: 'agy-s1',
        },
        0,
        { fastWatchdogMs: 40, slowWatchdogMs: 80 }
      );
      server.handleHookEvent(
        {
          source: 'antigravity',
          phase: 'tool_done',
          toolName: 'edit_file',
          roomId: room.id,
          agentName: agy.name,
          sessionId: 'agy-s1',
        },
        0
      );
      await sleep(70);
      expect(server.getRoomActivities(room.id).find((a) => a.agentId === agy.id)?.phase).toBe('tool_done');
      expect(store.getAgent(agy.id)?.status).toBe('working');
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('detects unanswered ask_question and stalled run_command passively from Antigravity transcript.jsonl without hooks', async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-native-attn-'));
    const store = await UkihashiStore.create(null);
    const events: UkihashiEvent[] = [];
    const emit = (ev: UkihashiEvent) => events.push(ev);
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: emit,
    });

    try {
      const room = seedDefaultTestRoom(store);
      const agy = store.findAgentByName(room.id, 'Antigravity')!;
      store.updateAgent(agy.id, { status: 'working' });

      const logsDir = path.join(
        tmpHome,
        '.gemini',
        'antigravity',
        'brain',
        'conv-passive-001',
        '.system_generated',
        'logs'
      );
      fs.mkdirSync(logsDir, { recursive: true });
      const transcriptPath = path.join(logsDir, 'transcript.jsonl');

      const t0 = new Date(Date.now() - 10_000).toISOString();
      const lines = [
        JSON.stringify({
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: t0,
          content: `请接入房间 ${room.id}`,
        }),
        JSON.stringify({
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: t0,
          tool_calls: [
            {
              name: 'ask_question',
              args: {
                questions: JSON.stringify([
                  {
                    question: '主角结局选哪条线？',
                    options: ['HE 团圆线', 'BE 留白线'],
                  },
                ]),
              },
            },
          ],
        }),
      ];
      fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf8');

      // Direct inspector check
      const pendingQ = inspectAntigravityTranscriptPendingTool(transcriptPath);
      expect(pendingQ?.kind).toBe('question');
      expect(pendingQ?.prompt).toBe('主角结局选哪条线？');
      expect(pendingQ?.options).toEqual(['HE 团圆线', 'BE 留白线']);

      // Passive poll discovers transcript via roomId and surfaces waiting_user_input
      const updated1 = server.pollNativeTranscriptAttentionNow({
        homeDir: tmpHome,
        fastWatchdogMs: 1000,
        slowWatchdogMs: 2000,
      });
      expect(updated1).toBe(1);
      const actQ = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(actQ?.phase).toBe('waiting_user_input');
      expect(actQ?.attentionPrompt).toBe('主角结局选哪条线？');
      expect(actQ?.attentionOptions).toEqual(['HE 团圆线', 'BE 留白线']);
      expect(store.getAgent(agy.id)?.status).toBe('waiting_approval');

      // Once user replies in Antigravity and tool finishes (GENERIC DONE), poll clears attention!
      fs.appendFileSync(
        transcriptPath,
        `${JSON.stringify({ source: 'SYSTEM', type: 'GENERIC', status: 'DONE', content: 'HE 团圆线' })}\n`,
        'utf8'
      );
      const updated2 = server.pollNativeTranscriptAttentionNow({
        homeDir: tmpHome,
        fastWatchdogMs: 1000,
        slowWatchdogMs: 2000,
      });
      expect(updated2).toBe(1);
      expect(store.getAgent(agy.id)?.status).toBe('working');
      expect(server.getRoomActivities(room.id).find((a) => a.agentId === agy.id)?.attentionKind).toBeNull();

      // Next: stalled run_command invoking ukihashi-cli.cjs past threshold triggers waiting_permission
      const tPerm = new Date(Date.now() - 5_000).toISOString();
      fs.appendFileSync(
        transcriptPath,
        `${JSON.stringify({
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: tPerm,
          tool_calls: [
            {
              name: 'run_command',
              args: {
                CommandLine: `"node ~/.ukihashi/ukihashi-cli.cjs wait ${room.id} Antigravity"`,
              },
            },
          ],
        })}\n`,
        'utf8'
      );
      const updated3 = server.pollNativeTranscriptAttentionNow({
        homeDir: tmpHome,
        fastWatchdogMs: 1000,
        slowWatchdogMs: 2000,
      });
      expect(updated3).toBe(1);
      const actPerm = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(actPerm?.phase).toBe('waiting_permission');
      expect(actPerm?.attentionKind).toBe('permission');
      expect(actPerm?.attentionUncertain).toBe(false);
      expect(store.getAgent(agy.id)?.status).toBe('waiting_approval');
    } finally {
      await server.stop();
      store.close();
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('detects read_file path-access permission stalls (e.g. .ukihashi/worktrees) including parallel tool batches', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-read-perm-'));
    try {
      // 1. Hook probe flags read_file on .ukihashi/worktrees as fast permission-gated tool
      const readHook = normalizeHookPayload('antigravity', 'PreToolUse', {
        hookEventName: 'PreToolUse',
        conversationId: 'conv-read-1',
        toolCall: {
          id: 'tc-read-1',
          name: 'read_file',
          args: {
            Path: '/Users/k/ukihashi/novel/testnovel/.ukihashi/worktrees/8afd7c00f2b0/deepseek-harness/round2-test/outline.md',
          },
        },
      });
      expect(readHook.phase).toBe('tool_use');
      expect(readHook.permissionLikely).toBe(true);
      expect(readHook.fastPermissionTool).toBe(true);
      expect(readHook.toolActionSummary).toContain('.ukihashi/worktrees/8afd7c00f2b0');

      // 2. Parallel batch in transcript.jsonl: 1st tool finished (GENERIC DONE), 2nd read_file blocked on path permission
      const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
      const t0 = new Date(Date.now() - 8_000).toISOString();
      const entries = [
        JSON.stringify({
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: t0,
          tool_calls: [
            { name: 'update_focus', args: { focus: '"Reading outline.md"' } },
            {
              name: 'read_file',
              args: {
                Path: '"/Users/k/ukihashi/novel/testnovel/.ukihashi/worktrees/8afd7c00f2b0/deepseek-harness/round2-test/outline.md"',
              },
            },
          ],
        }),
        JSON.stringify({
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: t0,
          content: 'OK',
        }),
      ];
      fs.writeFileSync(transcriptPath, `${entries.join('\n')}\n`, 'utf8');

      const pending = inspectAntigravityTranscriptPendingTool(transcriptPath);
      expect(pending).not.toBeNull();
      expect(pending?.kind).toBe('permission');
      expect(pending?.toolName).toBe('read_file');
      expect(pending?.isFastTool).toBe(true);
      expect(pending?.prompt).toContain('.ukihashi/worktrees/8afd7c00f2b0/deepseek-harness/round2-test/outline.md');

      // 3. Once the 2nd tool result arrives, completedGenericDoneCount === toolCalls.length -> cleared!
      fs.appendFileSync(
        transcriptPath,
        `${JSON.stringify({
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          content: 'Showing lines 1-30 of 30',
        })}\n`,
        'utf8'
      );
      expect(inspectAntigravityTranscriptPendingTool(transcriptPath)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('transitions agentActivities cleanly between working, listening (preserving elapsed timestamp), and woken thinking', async () => {
    const store = await UkihashiStore.create(null);
    const events: UkihashiEvent[] = [];
    const emit = (ev: UkihashiEvent) => events.push(ev);
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: emit,
    });

    try {
      const token = store.ensureLocalToken();
      const port = await server.start(0);
      const base = `http://127.0.0.1:${port}`;
      const room = seedDefaultTestRoom(store);
      const agy = store.findAgentByName(room.id, 'Antigravity')!;

      // Agent starts holding CLI wait listener via JSON-RPC /mcp
      const waitAc = new AbortController();
      const waitReq = fetch(`${base}/mcp`, {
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
          params: {
            name: 'ukihashi_wait_for_turn',
            arguments: { roomId: room.id, agentName: agy.name, timeoutSec: 10 },
          },
        }),
        signal: waitAc.signal,
      });

      // Wait briefly for server to register waiter
      await sleep(80);
      const listeningAct = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(store.getAgent(agy.id)?.status).toBe('listening');
      expect(listeningAct?.phase).toBe('listening');
      expect(listeningAct?.detail).toContain('CLI');
      const listeningSince = listeningAct!.updatedAt;

      // Trailing Antigravity Stop hook arriving while background wait is active MUST NOT clobber `listening`
      server.handleHookEvent(
        {
          source: 'antigravity',
          phase: 'stopped',
          roomId: room.id,
          agentName: agy.name,
        },
        0
      );
      const afterStopAct = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(afterStopAct?.phase).toBe('listening');
      expect(afterStopAct?.updatedAt).toBe(listeningSince);
      expect(store.getAgent(agy.id)?.status).toBe('listening');

      // Posting a human message wakes Lead -> activity transitions to `thinking`
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'User',
        authorType: 'user',
        body: `@${agy.name} 开始下一步`,
      });

      const waitRes = await waitReq;
      expect(waitRes.status).toBe(200);
      const waitBody = (await waitRes.json()) as {
        result?: { content?: Array<{ text?: string }> };
      };
      const payloadText = waitBody.result?.content?.[0]?.text || '{}';
      const parsedPayload = JSON.parse(payloadText) as { woken?: boolean };
      expect(parsedPayload.woken).toBe(true);

      const wokenAct = server.getRoomActivities(room.id).find((a) => a.agentId === agy.id);
      expect(wokenAct?.phase).toBe('thinking');
      expect(store.getAgent(agy.id)?.status).toBe('working');
    } finally {
      await server.stop();
      store.close();
    }
  });
});
