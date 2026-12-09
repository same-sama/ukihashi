import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { AGENT_CATALOG } from '../src/shared/agent-catalog';
import { discoverInstalledAgents, runAgentAdapter } from '../src/main/a2a/adapters';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { HookDeliveryQueue, isStopHookDeliveryAllowed } from '../src/main/mcp/hook-queue';
import { formatStopHookContinuationStdout } from '../src/mcp/hook-probe';

// Minimal mock ACP JSON-RPC 2.0 server over stdio that exercises:
// initialize -> session/new -> session/prompt -> session/request_permission -> session/update -> result
const MOCK_ACP_SERVER = `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pendingPromptId = null;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'acp_sess_777' } });
  } else if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'plan',
          entries: [
            { content: 'Read files', status: 'completed' },
            { content: 'Run tests', status: 'in_progress' },
          ],
        },
      },
    });
    // Ask client for permission on a risky command
    send({
      jsonrpc: '2.0',
      id: 9001,
      method: 'session/request_permission',
      params: {
        toolCall: { title: 'Run tests', kind: 'execute', rawInput: { command: 'rm -rf ./dist-cache' } },
        options: [
          { optionId: 'allow_once', kind: 'allow_once', name: 'Allow' },
          { optionId: 'reject_once', kind: 'reject_once', name: 'Reject' },
        ],
      },
    });
  } else if (msg.id === 9001 && msg.result) {
    const chosen = msg.result.outcome && msg.result.outcome.optionId;
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Permission=' + chosen + ' -> Done!' },
        },
      },
    });
    send({ jsonrpc: '2.0', id: pendingPromptId, result: { stopReason: 'end_turn' } });
  }
});
`;

describe('Universal ACP Driver, Agent Catalog & Stop-Hook Queue', () => {
  it('runs a full ACP JSON-RPC stdio turn, persists sessionId, and routes permission through ApprovalManager', async () => {
    const store = await UkihashiStore.create(null);
    const approvals = new ApprovalManager(store, (ev) => {
      if (ev.type === 'approval:created' && ev.approval.status === 'pending') {
        setTimeout(() => approvals.resolveApproval(ev.approval.id, 'approved'), 20);
      }
    });

    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id,
        name: 'KimiAcp',
        provider: 'acp_cli',
        command: process.execPath,
        args: ['-e', MOCK_ACP_SERVER],
      });

      const chunks: string[] = [];
      const planSnapshots: Array<Array<{ title: string; status: string }>> = [];
      let capturedSession = '';

      const output = await runAgentAdapter({
        room,
        agent,
        allAgents: [agent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager: approvals,
        onChunk: (c) => chunks.push(c),
        onSessionId: (sid) => {
          capturedSession = sid;
        },
        onPlanUpdate: ({ steps }) => {
          planSnapshots.push(steps);
        },
        registerProcess: () => {},
      });

      expect(capturedSession).toBe('acp_sess_777');
      expect(planSnapshots).toEqual([
        [
          { title: 'Read files', status: 'done' },
          { title: 'Run tests', status: 'in_progress' },
        ],
      ]);
      expect(output).toBe('Permission=allow_once -> Done!');
      expect(chunks.join('')).toBe('Permission=allow_once -> Done!');
      const records = store.listApprovals(room.id);
      expect(records.some((r) => r.command.includes('rm -rf') && r.status === 'approved')).toBe(true);
    } finally {
      store.close();
    }
  });

  it('enforces Stop-Hook continuation compliance policy (allows Claude/Codex/Cursor, blocks Antigravity)', () => {
    expect(isStopHookDeliveryAllowed('claude')).toBe(true);
    expect(isStopHookDeliveryAllowed('codex')).toBe(true);
    expect(isStopHookDeliveryAllowed('cursor')).toBe(true);
    expect(isStopHookDeliveryAllowed('antigravity')).toBe(false);

    const q = new HookDeliveryQueue();
    q.enqueue({
      roomId: 'r1',
      agentId: 'a1',
      agentName: 'Antigravity',
      prompt: 'check message',
      latestMessageId: 10,
    });
    // Blocked for Antigravity, item stays unclaimed
    expect(q.claim('r1', 'a1', 'antigravity')).toBeNull();
    // Allowed for Claude, single-claim atomic removal
    const claimed = q.claim('r1', 'a1', 'claude');
    expect(claimed?.prompt).toBe('check message');
    expect(q.claim('r1', 'a1', 'claude')).toBeNull();

    expect(formatStopHookContinuationStdout('claude', 'hello')).toBe(
      JSON.stringify({ decision: 'block', reason: 'hello' })
    );
    expect(formatStopHookContinuationStdout('codebuddy', 'hello')).toBe(
      JSON.stringify({ decision: 'block', reason: 'hello' })
    );
    expect(formatStopHookContinuationStdout('qoder', 'hello')).toBe(
      JSON.stringify({ decision: 'deny', reason: 'hello' })
    );
    expect(formatStopHookContinuationStdout('cursor', 'hello')).toBe(
      JSON.stringify({ followup_message: 'hello' })
    );
  });

  it('discovers agents from the unified AGENT_CATALOG with compliance metadata', () => {
    const discovered = discoverInstalledAgents();
    expect(discovered.length).toBe(AGENT_CATALOG.length);
    expect(discovered.length).toBeGreaterThanOrEqual(25);
    const agy = discovered.find((d) => d.id === 'antigravity')!;
    expect(agy.capabilities.stopHookDelivery).toBe(false);
    expect(agy.compliance.level).toBe('caution');
    const codebuddy = discovered.find((d) => d.id === 'codebuddy')!;
    expect(codebuddy.capabilities.acpCommand).toBe('codebuddy');
    expect(codebuddy.capabilities.acpArgs).toEqual(['--acp']);
    expect(codebuddy.capabilities.stopHookDelivery).toBe(true);
    const qoder = discovered.find((d) => d.id === 'qoder')!;
    expect(qoder.capabilities.acpCommand).toBe('qodercli');
    expect(qoder.capabilities.acpArgs).toEqual(['--acp']);
    expect(qoder.capabilities.stopHookDelivery).toBe(true);
    const deepseek = discovered.find((d) => d.id === 'deepseek')!;
    expect(deepseek.name).toBe('DeepSeek Harness');
    expect(deepseek.aliases).toContain('dsh');
    expect(deepseek.aliases).toContain('deepseekharness');
    expect(deepseek.capabilities.acpCommand).toBeUndefined();
    expect(discovered.some((d) => d.id === 'kimi' && d.capabilities.cliProvider === 'acp_cli')).toBe(true);
  });
});
