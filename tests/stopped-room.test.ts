import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { seedDefaultTestRoom } from './helpers/seed-room';
import type { UkihashiEvent } from '../src/shared/types';

async function setup() {
  const store = await UkihashiStore.create(null);
  const emit = (event: UkihashiEvent) => server.pushEvent(event);
  const wt = new WorktreeManager(store, emit);
  const appr = new ApprovalManager(store, emit);
  const orch = new A2AOrchestrator(store, wt, appr, emit);
  const server: LocalServer = new LocalServer({
    store,
    orchestrator: orch,
    worktreeManager: wt,
    approvalManager: appr,
    emitEvent: emit,
  });
  const room = seedDefaultTestRoom(store);
  const agent = store.findAgentByName(room.id, 'Antigravity')!;
  const other = store.createRoom({ name: 'test3' });
  store.createAgent({ roomId: other.id, name: agent.name, role: 'peer', provider: 'mcp_external' });
  store.setActiveRoomId(other.id);
  const args = { roomId: room.id, author: agent.name, agentName: agent.name };
  const close = async () => {
    await server.stop();
    store.close();
  };
  return { server, store, orch, appr, room, other, agent, args, close };
}

describe('emergency stop is a room boundary', () => {
  it('rejects plans, progress, tasks and rejoining while another room has the same member', async () => {
    const { server, store, orch, room, other, args, close } = await setup();
    try {
      orch.emergencyStopRoom(room.id);
      const before = store.listMessages(room.id, 0);
      for (const [name, params] of [
        ['update_steps', { title: 'Plan', steps: [{ title: 'Check', status: 'pending' }] }],
        ['post_message', { body: 'progress', isProgress: true }],
        ['update_task', { title: 'Regression', status: 'in_progress' }],
        ['join', {}],
        ['exec_guarded', { command: 'echo should-not-run' }],
      ] as const) {
        await expect
          .soft(server.handleToolCall('ukihashi_' + name, { ...args, ...params }))
          .rejects.toThrow(/急停/);
      }
      expect(store.listMessages(room.id, 0)).toEqual(before);
      expect(store.listTasks(room.id)).toHaveLength(0);
      expect(store.listApprovals(room.id)).toHaveLength(0);
      expect(store.getRoom(room.id)?.status).toBe('stopped');
      await server.handleToolCall('ukihashi_update_task', {
        ...args,
        roomId: other.id,
        title: 'Allowed',
      });
      expect(store.listTasks(other.id)).toHaveLength(1);
      await orch.continueRoom(room.id, 'resume');
      await server.handleToolCall('ukihashi_update_task', { ...args, title: 'Resumed' });
      expect(store.listTasks(room.id)).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it('drops late hooks, clears existing activity and never reroutes an explicit stopped target', async () => {
    const { server, store, orch, room, other, agent, args, close } = await setup();
    try {
      const hook = {
        ...args,
        source: 'antigravity',
        phase: 'tool_use',
        toolName: 'edit_file',
        sessionId: 'test',
      };
      expect(server.handleHookEvent(hook).matched).toBe(1);
      orch.emergencyStopRoom(room.id);
      expect.soft(server.handleHookEvent({ ...hook, phase: 'waiting_permission' }).matched).toBe(0);
      expect.soft(server.handleHookEvent({ ...hook, roomId: null, agentName: null }).matched).toBe(0);
      expect.soft(server.getRoomActivities(room.id)).toEqual([]);
      expect.soft(store.getAgent(agent.id)?.status).toBe('idle');
      expect(store.findAgentByName(other.id, agent.name)?.status).toBe('idle');
    } finally {
      await close();
    }
  });
});

it('does not reattach a waiter or accept a stale manual wake, task ID or approval after stop', async () => {
  const { server, store, orch, appr, room, other, agent, args, close } = await setup();
  try {
    const task = store.createTask({ roomId: room.id, title: 'original', createdBy: 'user' });
    const attaching = orch.waitForTurn(room.id, agent.name, 1);
    orch.emergencyStopRoom(room.id);
    expect(await attaching).toMatchObject({ woken: false, reason: 'stopped' });
    expect(await server.handleToolCall('ukihashi_wait_for_turn', args)).toMatchObject({
      woken: false,
      reason: 'stopped',
      unreadMessages: [],
    });
    expect(orch.isAgentWaiting(room.id, agent.name)).toBe(false);
    expect(await orch.wakeAgent(room, agent, 'manual')).toBe(false);
    await expect(orch.dispatchTask(room.id, task.id, agent.id)).rejects.toThrow(/急停/);
    await expect(
      server.handleToolCall('ukihashi_update_task', {
        roomId: other.id,
        taskId: task.id,
        status: 'in_progress',
      })
    ).rejects.toThrow(/任务/);
    expect(store.getTask(task.id)?.status).toBe('todo');
    await expect(
      appr.executeWithGuardrail({
        roomId: room.id,
        agentId: agent.id,
        agentName: agent.name,
        command: 'echo stopped',
        cwd: process.cwd(),
        allowedWorktreePath: null,
      })
    ).rejects.toThrow(/急停/);
    expect(store.listApprovals(room.id)).toHaveLength(0);
    expect(store.getAgent(agent.id)?.status).toBe('idle');
  } finally {
    await close();
  }
});

it('rejects late REST writes and keeps human notes and read-only history available', async () => {
  const { server, store, orch, room, agent, close } = await setup();
  try {
    const port = await server.start(0);
    const headers = {
      Authorization: 'Bearer ' + store.ensureLocalToken(),
      'Content-Type': 'application/json',
    };
    orch.emergencyStopRoom(room.id);
    await orch.postMessageAndDispatch({
      roomId: room.id,
      body: 'note',
      author: '用户',
      authorType: 'user',
    });
    const before = store.listMessages(room.id, 0);
    for (const route of ['/messages', '/api/rooms/' + room.id + '/messages']) {
      const response = await fetch('http://127.0.0.1:' + port + route, {
        method: 'POST',
        headers,
        body: JSON.stringify({ roomId: room.id, body: 'late', author: agent.name }),
      });
      expect(response.ok).toBe(false);
    }
    expect(
      await server.handleToolCall('ukihashi_read_messages', { roomId: room.id, agentName: agent.name })
    ).toMatchObject({ messages: before });
    expect(store.getAgent(agent.id)?.lastReadMessageId).toBe(agent.lastReadMessageId);
    expect(store.getRoom(room.id)?.status).toBe('stopped');
  } finally {
    await close();
  }
});
