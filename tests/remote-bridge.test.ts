import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

describe('Cross-Machine Remote Bridge', () => {
  it('enforces auth, isolates remote execution & paths, wakes across machines, shares patches, and streams SSE', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-remote-'));
    const store = await UkihashiStore.create(null);
    let srv: LocalServer;
    const emit = (e: Parameters<LocalServer['pushEvent']>[0]) => {
      srv?.pushEvent(e);
    };
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    srv = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: emit,
    });

    try {
      const token = store.ensureRemoteToken();
      const port = await srv.start(0, '127.0.0.1');
      const base = `http://127.0.0.1:${port}`;
      const room = seedDefaultTestRoom(store);
      store.updateRoom(room.id, { repoPath: tmp });

      // 1. Remote request blocked with 403 when Remote Bridge is disabled
      const blockedRes = await fetch(`${base}/api/rooms`, {
        headers: { 'X-Ukihashi-Remote': '1', Authorization: `Bearer ${token}` },
      });
      expect(blockedRes.status).toBe(403);

      // 2. Enable Remote Bridge -> invalid/missing token gets 401
      const current = store.getAppSettings();
      store.setAppSettings({
        ...current,
        remoteBridge: { ...current.remoteBridge, enabled: true },
      });

      const unauthRes = await fetch(`${base}/api/rooms`, {
        headers: { 'X-Ukihashi-Remote': '1', Authorization: 'Bearer wrong-token' },
      });
      expect(unauthRes.status).toBe(401);

      // 3. Valid token succeeds and strips host repoPath from remote snapshot
      const snapRes = await fetch(`${base}/api/rooms/${room.id}/snapshot`, {
        headers: { 'X-Ukihashi-Remote': '1', Authorization: `Bearer ${token}` },
      });
      expect(snapRes.status).toBe(200);
      const snap = (await snapRes.json()) as { room: { repoPath: string | null } };
      expect(snap.room.repoPath).toBeNull();

      // 4. Remote ukihashi_exec_guarded is blocked by sandbox and ukihashi_get_worktree hides host paths
      const remoteExecRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ukihashi-Remote': '1',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'ukihashi_exec_guarded',
            arguments: { roomId: room.id, agentName: 'FriendCodex', command: 'ls' },
          },
        }),
      });
      const remoteExecJson = (await remoteExecRes.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(remoteExecJson.result.isError).toBe(true);
      expect(remoteExecJson.result.content[0].text).toContain('安全护栏拦截');

      const remoteWtRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ukihashi-Remote': '1',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'ukihashi_get_worktree',
            arguments: { roomId: room.id, agentName: 'FriendCodex' },
          },
        }),
      });
      const remoteWtJson = (await remoteWtRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const parsedWt = JSON.parse(remoteWtJson.result.content[0].text) as {
        hasRepo: boolean;
        isRemote: boolean;
        worktreePath: string | null;
      };
      expect(parsedWt.hasRepo).toBe(false);
      expect(parsedWt.isRemote).toBe(true);
      expect(parsedWt.worktreePath).toBeNull();

      // 5. Subscribe SSE and test remote share_patch waking local Antigravity
      const sseController = new AbortController();
      const sseRes = await fetch(`${base}/api/rooms/${room.id}/events`, {
        headers: { 'X-Ukihashi-Remote': '1', Authorization: `Bearer ${token}` },
        signal: sseController.signal,
      });
      expect(sseRes.status).toBe(200);
      const reader = sseRes.body!.getReader();

      // Local Antigravity listens via waitForTurn
      const localWait = orch.waitForTurn(room.id, 'Antigravity', 10);
      await new Promise((r) => setTimeout(r, 30));

      const patchRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ukihashi-Remote': '1',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'ukihashi_share_patch',
            arguments: {
              roomId: room.id,
              author: 'FriendCodex',
              branch: 'feat/remote-fix',
              summary: '已完成接口兼容调整，请 @Antigravity 评审',
              diff: '--- a/api.ts\n+++ b/api.ts\n@@ -1 +1 @@\n-old\n+new',
            },
          },
        }),
      });
      expect(patchRes.status).toBe(200);

      const woken = await localWait;
      expect(woken.woken).toBe(true);
      expect(woken.unreadMessages.some((m) => m.body.includes('Patch 分享'))).toBe(true);

      const friendAgent = store.findAgentByName(room.id, 'FriendCodex');
      expect(friendAgent?.isRemote).toBe(true);

      // Verify SSE stream received message:created frame
      let sseText = '';
      for (let i = 0; i < 6; i++) {
        const chunk = await reader.read();
        if (chunk.done) break;
        sseText += Buffer.from(chunk.value).toString('utf8');
        if (sseText.includes('message:created') && sseText.includes('Patch 分享')) break;
      }
      expect(sseText).toContain('message:created');
      expect(sseText).toContain('Patch 分享');
      sseController.abort();

      // 6. Remote guest human chat does not pollute agent roster or reset circuit breaker
      store.updateRoom(room.id, { autoTurnCount: 4 });
      const guestBad1 = await fetch(`${base}/api/rooms/${room.id}/guest-messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ author: '用户', body: 'spoof' }),
      });
      expect(guestBad1.status).toBe(400);

      const guestBad2 = await fetch(`${base}/api/rooms/${room.id}/guest-messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ author: 'Codex', body: 'impersonate' }),
      });
      expect(guestBad2.status).toBe(403);

      const guestOk = await fetch(`${base}/api/rooms/${room.id}/guest-messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ author: '朋友Bob', body: '大家好，我是人类访客' }),
      });
      expect(guestOk.status).toBe(201);
      const guestJson = (await guestOk.json()) as { message: { authorType: string } };
      expect(guestJson.message.authorType).toBe('user');
      expect(store.findAgentByName(room.id, '朋友Bob')).toBeNull();
      expect(store.getRoom(room.id)?.autoTurnCount).toBe(4);

      // 7. Drain guest message for FriendCodex, then test remote waitForTurn stopped via emergencyStopRoom does NOT leak host repoPath
      const drained = await orch.waitForTurn(room.id, 'FriendCodex', 10, undefined, { isRemote: true });
      expect(drained.woken).toBe(true);
      expect(drained.room.repoPath).toBeNull();

      const waitingRemote = orch.waitForTurn(room.id, 'FriendCodex', 10, undefined, { isRemote: true });
      await new Promise((r) => setTimeout(r, 30));
      orch.emergencyStopRoom(room.id);
      const stoppedPayload = await waitingRemote;
      expect(stoppedPayload.woken).toBe(false);
      expect(stoppedPayload.room.repoPath).toBeNull();
      expect(stoppedPayload.worktreePath).toBeNull();
    } finally {
      await srv.stop();
      store.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
