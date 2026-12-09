import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getClientNoOpStdout, normalizeHookPayload } from '../src/mcp/hook-probe';
import {
  inspectAllHookClients,
  installHookClient,
  uninstallHookClient,
} from '../src/main/mcp/hook-installer';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

describe('Native Agent Hook Probe & Registry', () => {
  it('normalizes multi-client hook payloads and emits client-safe no-op stdout', () => {
    const agyTool = normalizeHookPayload(
      'antigravity',
      'PreToolUse',
      { tool_name: 'run_command', cwd: '/tmp/worktree-a', conversation_id: 'conv-1' }
    );
    expect(agyTool.phase).toBe('tool_use');
    expect(agyTool.toolName).toBe('run_command');
    expect(agyTool.sessionId).toBe('conv-1');
    expect(getClientNoOpStdout('antigravity', 'PreToolUse')).toBeNull();
    expect(getClientNoOpStdout('antigravity', 'Stop')).toBe('{"decision":""}');

    const claudeStop = normalizeHookPayload('claude', 'Stop', {
      session_id: 'sess-9',
      workspace_root: '/tmp/repo',
    });
    expect(claudeStop.phase).toBe('stopped');
    expect(claudeStop.cwd).toBe('/tmp/repo');
    expect(getClientNoOpStdout('claude', 'Stop')).toBeNull();
  });

  it('installs, inspects, preserves user hooks, and uninstalls across registered clients', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-hooks-'));
    try {
      // Seed an existing user hook in Claude settings.json
      const claudeCfg = path.join(tmpHome, '.claude', 'settings.json');
      fs.mkdirSync(path.dirname(claudeCfg), { recursive: true });
      fs.writeFileSync(
        claudeCfg,
        JSON.stringify({
          model: 'claude-sonnet',
          hooks: {
            Stop: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo user-hook' }] }],
          },
        })
      );

      expect(inspectAllHookClients(tmpHome).every((c) => c.status === 'missing')).toBe(true);

      const agyRes = installHookClient('antigravity', tmpHome);
      expect(agyRes.ok).toBe(true);
      expect(agyRes.status.status).toBe('configured');

      const claudeRes = installHookClient('claude', tmpHome);
      expect(claudeRes.ok).toBe(true);
      expect(claudeRes.status.status).toBe('configured');

      const codexRes = installHookClient('codex', tmpHome);
      expect(codexRes.ok).toBe(true);
      expect(codexRes.status.status).toBe('configured');

      // User's existing Claude setting and hook must stay intact
      const parsedClaude = JSON.parse(fs.readFileSync(claudeCfg, 'utf8')) as {
        model: string;
        hooks: { Stop: Array<{ hooks: Array<{ command: string }> }> };
      };
      expect(parsedClaude.model).toBe('claude-sonnet');
      expect(parsedClaude.hooks.Stop.some((h) => h.hooks[0].command === 'echo user-hook')).toBe(true);

      // Uninstall removes only Ukihashi entries, keeping user hook
      const removed = uninstallHookClient('claude', tmpHome);
      expect(removed.status.status).toBe('missing');
      const afterRemove = JSON.parse(fs.readFileSync(claudeCfg, 'utf8')) as {
        hooks: { Stop: Array<{ hooks: Array<{ command: string }> }> };
      };
      expect(afterRemove.hooks.Stop).toHaveLength(1);
      expect(afterRemove.hooks.Stop[0].hooks[0].command).toBe('echo user-hook');
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('correlates loopback hook events to external agents and clears stuck working status on Stop', async () => {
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
      const token = store.ensureLocalToken();
      const port = await server.start(0);
      const base = `http://127.0.0.1:${port}`;
      const room = seedDefaultTestRoom(store);
      const agy = store.findAgentByName(room.id, 'Antigravity')!;

      // Tool use transitions external agent to working and records toolName
      const resTool = await fetch(`${base}/api/hooks/agent-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          source: 'antigravity',
          phase: 'tool_use',
          toolName: 'edit_file',
          agentName: 'Antigravity',
        }),
      });
      expect(resTool.status).toBe(200);
      expect(store.getAgent(agy.id)?.status).toBe('working');
      expect(server.getRoomActivities(room.id)[0]?.toolName).toBe('edit_file');

      // Stop event with 0ms grace releases stuck working status back to idle while recording stopped phase
      server.handleHookEvent(
        { source: 'antigravity', phase: 'stopped', agentName: 'Antigravity' },
        0
      );
      expect(store.getAgent(agy.id)?.status).toBe('idle');
      expect(server.getRoomActivities(room.id)[0]?.phase).toBe('stopped');

      // Remote caller is rejected on hook endpoint
      const remoteRes = await fetch(`${base}/api/hooks/agent-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${store.ensureRemoteToken()}`,
          'X-Ukihashi-Remote': '1',
        },
        body: JSON.stringify({ source: 'antigravity', phase: 'stopped' }),
      });
      expect(remoteRes.status).toBe(403);
    } finally {
      await server.stop();
      store.close();
    }
  });
});
