import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

describe('LocalServer HTTP + Streamable MCP', () => {
  it('supports legacy /messages, MCP tools/list, wait_for_turn wake-up, and guarded exec', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-srv-'));
    const store = await UkihashiStore.create(null);
    const emit = () => {};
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
      const localToken = store.ensureLocalToken();
      const authHeaders = {
        Authorization: `Bearer ${localToken}`,
      };
      const jsonHeaders = {
        'Content-Type': 'application/json',
        ...authHeaders,
      };
      const port = await server.start(0);
      const base = `http://127.0.0.1:${port}`;
      const room = seedDefaultTestRoom(store);

      // 1. Legacy POST /messages & GET /messages
      const legacyPost = await fetch(`${base}/messages`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ author: 'Codex', body: 'Hello legacy endpoint' }),
      });
      expect(legacyPost.status).toBe(201);

      const legacyGet = await fetch(`${base}/messages`, {
        headers: authHeaders,
      });
      const legacyRows = (await legacyGet.json()) as Array<{ author: string; body: string }>;
      expect(legacyRows.some((r) => r.body === 'Hello legacy endpoint')).toBe(true);

      // 2. MCP tools/list
      const toolsRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      const toolsJson = (await toolsRes.json()) as { result: { tools: Array<{ name: string }> } };
      expect(toolsJson.result.tools.map((t) => t.name)).toContain('ukihashi_join');
      expect(toolsJson.result.tools.map((t) => t.name)).toContain('ukihashi_wait_for_turn');
      expect(toolsJson.result.tools.map((t) => t.name)).toContain('ukihashi_list_tasks');

      // 2.5 One-call ukihashi_join onboarding + bridge version telemetry check
      const joinRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          'X-Ukihashi-Bridge-Version': '0.2.0',
          'X-Ukihashi-Bridge-Capabilities': 'silent-hold,cancel,runtime-sync',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 9,
          method: 'tools/call',
          params: {
            name: 'ukihashi_join',
            arguments: { roomId: room.id, agentName: 'Codex', sessionTicket: server.issueSessionTicket(room.id, store.findAgentByName(room.id, 'Codex')!.id, true) },
          },
        }),
      });
      const joinJson = (await joinRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const parsedJoin = JSON.parse(joinJson.result.content[0].text) as {
        joined: boolean;
        sessionKey: string;
        me: { name: string };
        recentMessages: Array<{ body: string }>;
        protocol: string;
      };
      expect(parsedJoin.joined).toBe(true);
      expect(parsedJoin.me.name).toBe('Codex');
      expect(parsedJoin.recentMessages.some((m) => m.body === 'Hello legacy endpoint')).toBe(true);
      expect(parsedJoin.protocol).toContain('ukihashi_wait_for_turn');

      const codexTelemetry = server.getRoomTelemetry(room.id).find((t) => t.agentName === 'Codex');
      expect(codexTelemetry?.isLatestBridge).toBe(true);
      expect(codexTelemetry?.silentHoldSupported).toBe(true);

      // Legacy bridge without version header is flagged as outdated
      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 11,
          method: 'tools/call',
          params: {
            name: 'ukihashi_read_messages',
            arguments: { roomId: room.id, agentName: 'Antigravity' },
          },
        }),
      });
      const agyTelemetry = server
        .getRoomTelemetry(room.id)
        .find((t) => t.agentName === 'Antigravity');
      expect(agyTelemetry?.isLatestBridge).toBe(false);
      expect(agyTelemetry?.bridgeVersion).toBeNull();

      // An exact report read must not consume the next delivery or cross room boundaries.
      const exactRead = async (messageId: number, extra = {}) => {
        const res = await fetch(base + '/mcp', {
          method: 'POST', headers: jsonHeaders,
          body: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/call', params: {
            name: 'ukihashi_read_messages',
            arguments: { roomId: room.id, agentName: 'Codex', sessionKey: parsedJoin.sessionKey, messageId, ...extra },
          } }),
        });
        return await res.json() as { result: { isError?: boolean; content: Array<{text:string}> } };
      };
      const before = store.findAgentByName(room.id, 'Codex')!.lastReadMessageId;
      const selected = store.createMessage({roomId:room.id,author:'Antigravity',authorType:'agent',body:'长'.repeat(6000)});
      store.createMessage({roomId:room.id,author:'Antigravity',authorType:'agent',body:'newer'});
      const other = store.createRoom({name:'Other room',mode:'peer'});
      const foreign = store.createMessage({roomId:other.id,author:'Antigravity',authorType:'agent',body:'private'});
      const result = await exactRead(selected.id);
      expect(JSON.parse(result.result.content[0].text).messages).toEqual([selected]);
      expect((await exactRead(foreign.id)).result.isError).toBe(true);
      expect((await exactRead(selected.id, {after:0})).result.isError).toBe(true);
      expect(store.findAgentByName(room.id,'Codex')!.lastReadMessageId).toBe(before);

      // 3. Codex reads existing messages, then waits via ukihashi_wait_for_turn
      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: {
            name: 'ukihashi_read_messages',
            arguments: { roomId: room.id, agentName: 'Codex', sessionKey: parsedJoin.sessionKey },
          },
        }),
      });

      const waitCall = fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'ukihashi_wait_for_turn',
            arguments: { roomId: room.id, agentName: 'Codex', sessionKey: parsedJoin.sessionKey, timeoutSec: 10 },
          },
        }),
      });

      await new Promise((r) => setTimeout(r, 40));

      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'ukihashi_post_message',
            arguments: {
              roomId: room.id,
              author: 'Antigravity',
              body: '请 @Codex 复核这个接口设计',
            },
          },
        }),
      });

      const waitJson = (await (await waitCall).json()) as {
        result: { content: Array<{ text: string }> };
      };
      const parsedWait = JSON.parse(waitJson.result.content[0].text) as {
        woken: boolean;
        unreadMessages: Array<{ author: string; body: string }>;
      };
      expect(parsedWait.woken).toBe(true);
      expect(parsedWait.unreadMessages.some((m) => m.author === 'Antigravity')).toBe(true);

      // 4. MCP ukihashi_exec_guarded pauses for approval and executes upon approval
      const execCall = fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'ukihashi_exec_guarded',
            arguments: {
              roomId: room.id,
              agentName: 'Codex',
              sessionKey: parsedJoin.sessionKey,
              command: 'echo guarded-ok && pwd',
              cwd: tmp,
            },
          },
        }),
      });

      // Wait for the actual approval request even when a packaged UI test is running.
      const [response] = await Promise.all([
        execCall,
        vi.waitFor(() => {
          const pending = store.listApprovals(room.id).find((a) => a.status === 'pending');
          expect(pending).toBeDefined();
          return pending!.id;
        }, { timeout: 2500, interval: 20 }).then(id => appr.resolveApproval(id, 'approved')),
      ]);

      const execJson = (await response.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const parsedExec = JSON.parse(execJson.result.content[0].text) as {
        approved: boolean;
        output: string;
      };
      expect(parsedExec.approved).toBe(true);
      expect(parsedExec.output).toContain('guarded-ok');

      // 5. MCP ukihashi_update_task (including blocked status) & ukihashi_list_tasks
      const createdTaskRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: {
            name: 'ukihashi_update_task',
            arguments: {
              roomId: room.id,
              title: '实现 Diff 评审工作台',
              status: 'blocked',
              assignedAgentName: 'Codex',
            },
          },
        }),
      });
      const createdTaskJson = (await createdTaskRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const createdTaskPayload = JSON.parse(createdTaskJson.result.content[0].text) as {
        ok: boolean;
        task: { id: string; status: string; title: string };
      };
      expect(createdTaskPayload.ok).toBe(true);
      expect(createdTaskPayload.task.status).toBe('blocked');
      expect(createdTaskPayload.task.title).toBe('实现 Diff 评审工作台');

      const listTasksRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 6,
          method: 'tools/call',
          params: {
            name: 'ukihashi_list_tasks',
            arguments: { roomId: room.id, status: 'blocked' },
          },
        }),
      });
      const listTasksJson = (await listTasksRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const listedTasks = JSON.parse(listTasksJson.result.content[0].text) as {
        count: number;
        tasks: Array<{ id: string; status: string; assignedAgentName: string | null }>;
      };
      expect(listedTasks.count).toBe(1);
      expect(listedTasks.tasks[0].id).toBe(createdTaskPayload.task.id);
      expect(listedTasks.tasks[0].assignedAgentName).toBe('Codex');
    } finally {
      await server.stop();
      store.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
