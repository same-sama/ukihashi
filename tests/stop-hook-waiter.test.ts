import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { installHookClient } from '../src/main/mcp/hook-installer';
import { HookDeliveryQueue } from '../src/main/mcp/hook-queue';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { parseHookCliArgs } from '../src/mcp/hook-probe';

describe('Collaborative Stop-Hook Long-Wait Waiter', () => {
  it('parses --wait-sec CLI option and installs 120s Stop-Hook timeout only for eligible clients', () => {
    expect(parseHookCliArgs(['--source', 'claude', '--event', 'Stop', '--wait-sec', '90'])).toEqual({
      source: 'claude',
      event: 'Stop',
      waitSec: 90,
    });
    expect(parseHookCliArgs(['--source', 'antigravity', '--event', 'Stop'])).toEqual({
      source: 'antigravity',
      event: 'Stop',
      waitSec: 0,
    });

    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-hook-wait-'));
    try {
      installHookClient('claude', tmpHome);
      installHookClient('antigravity', tmpHome);

      const claudeCfg = JSON.parse(
        fs.readFileSync(path.join(tmpHome, '.claude', 'settings.json'), 'utf8')
      ) as {
        hooks: Record<string, Array<{ hooks: Array<{ command: string; timeout: number }> }>>;
      };
      const claudeStop = claudeCfg.hooks.Stop[0].hooks[0];
      const claudePre = claudeCfg.hooks.PreToolUse[0].hooks[0];
      expect(claudeStop.command).toContain('--wait-sec 240');
      expect(claudeStop.timeout).toBe(270);
      expect(claudePre.command).not.toContain('--wait-sec');
      expect(claudePre.timeout).toBe(5);

      const agyCfg = JSON.parse(
        fs.readFileSync(path.join(tmpHome, '.gemini', 'config', 'hooks.json'), 'utf8')
      ) as {
        'ukihashi-status': Record<string, Array<{ command?: string; timeout?: number }>>;
      };
      const agyStop = agyCfg['ukihashi-status'].Stop[0];
      expect(agyStop.command).not.toContain('--wait-sec');
      expect(agyStop.timeout).toBe(5);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('wakes a waiting Stop-Hook immediately on teammate message without posting offline spam', async () => {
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

    try {
      const room = seedDefaultTestRoom(store);
      const claude = store.createAgent({
        roomId: room.id,
        name: 'Claude',
        role: 'peer',
        provider: 'mcp_external',
      });
      const codex = store.findAgentByName(room.id, 'Codex')!;
      // Simulate Codex actively working on a turn
      store.updateAgent(codex.id, { status: 'working' });

      // Claude's turn ends -> Stop hook connects with waitSec=10
      const stopPromise = server.handleHookEventAsync(
        {
          source: 'claude',
          phase: 'stopped',
          agentName: 'Claude',
          waitSec: 10,
        },
        { stopGraceMs: 0 }
      );

      // Give microtask a moment to register waiter
      await new Promise((r) => setTimeout(r, 20));
      expect(server.hookQueue.hasWaiter(room.id, claude.id)).toBe(true);
      expect(store.getAgent(claude.id)?.status).toBe('listening');

      // Codex finishes and @mentions Claude
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Codex',
        authorType: 'agent',
        body: '@Claude 我已经改完接口了，请你 review 一下边界条件。',
      });

      const res = await stopPromise;
      expect(res.waited).toBe(true);
      expect(res.continuationPrompt).toContain('我已经改完接口了');
      expect(store.getAgent(claude.id)?.status).toBe('working');

      // Must NOT emit annoying "尚未挂起监听" system notice when Stop-Hook waiter caught it!
      const offlineNotices = store
        .listMessages(room.id, 0)
        .filter((m) => m.metadata?.noticeType === 'agent_offline');
      expect(offlineNotices).toHaveLength(0);
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('releases waiting Stop-Hook immediately on [DONE] and never holds Antigravity or idle rooms', async () => {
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

    try {
      const room = seedDefaultTestRoom(store);
      const claude = store.createAgent({
        roomId: room.id,
        name: 'Claude',
        role: 'peer',
        provider: 'mcp_external',
      });
      const codex = store.findAgentByName(room.id, 'Codex')!;

      // 1. Idle room (no busy peer, no recent message) -> returns immediately without waiting
      const idleStart = Date.now();
      const idleRes = await server.handleHookEventAsync(
        { source: 'claude', phase: 'stopped', agentName: 'Claude', waitSec: 10 },
        { stopGraceMs: 0 }
      );
      expect(idleRes.waited).toBeUndefined();
      expect(Date.now() - idleStart).toBeLessThan(500);

      // 2. Antigravity is strictly blocked from Stop-Hook waiting even when peer is busy
      store.updateAgent(codex.id, { status: 'working' });
      const agyRes = await server.handleHookEventAsync(
        { source: 'antigravity', phase: 'stopped', agentName: 'Antigravity', waitSec: 10 },
        { stopGraceMs: 0 }
      );
      expect(agyRes.waited).toBeUndefined();

      // 3. Active hold releases instantaneously when [DONE] is posted
      const waitPromise = server.handleHookEventAsync(
        { source: 'claude', phase: 'stopped', agentName: 'Claude', waitSec: 15 },
        { stopGraceMs: 0 }
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(server.hookQueue.hasWaiter(room.id, claude.id)).toBe(true);

      const doneStart = Date.now();
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'Codex',
        authorType: 'agent',
        body: '全部验收通过。[DONE]',
      });

      const waitRes = await waitPromise;
      expect(waitRes.waited).toBe(true);
      expect(waitRes.continuationPrompt).toBeUndefined();
      expect(Date.now() - doneStart).toBeLessThan(500);
      expect(store.getAgent(claude.id)?.status).toBe('idle');
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('supports HookDeliveryQueue releaseRoom and AbortSignal cleanly', async () => {
    const q = new HookDeliveryQueue();
    const ac = new AbortController();
    const p = q.waitForDelivery({
      roomId: 'r1',
      agentId: 'a1',
      source: 'claude',
      timeoutMs: 5000,
      signal: ac.signal,
    });
    expect(q.hasWaiter('r1', 'a1')).toBe(true);
    ac.abort();
    expect(await p).toBeNull();
    expect(q.hasWaiter('r1', 'a1')).toBe(false);
  });
});
