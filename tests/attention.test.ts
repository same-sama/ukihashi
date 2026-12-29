import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttentionMonitor } from '../src/main/attention';
import { UkihashiStore } from '../src/main/db/store';
import type { AgentActivitySnapshot, AgentProfile, AgentStatus, Room } from '../src/shared/types';

describe('local attention monitor', () => {
  let store: UkihashiStore, monitor: AttentionMonitor, room: Room, local: AgentProfile;
  let activities: AgentActivitySnapshot[];
  const power = { start: vi.fn(() => 0), stop: vi.fn() };
  const notify = vi.fn(), publish = vi.fn();
  const refresh = (roomId = room.id) => {
    monitor.invalidate(roomId);
    monitor.flush();
  };
  const change = (agent: AgentProfile, status: AgentStatus) => {
    store.updateAgent(agent.id, { status });
    monitor.observe({ type: 'agent:status', roomId: agent.roomId, agentId: agent.id, status });
    monitor.flush();
  };
  const task = () => {
    const record = store.createTask({ roomId: room.id, title: 'Review', assignedAgentId: local.id, createdBy: 'user' });
    return store.updateTask(record.id, { status: 'in_progress' })!;
  };

  beforeEach(async () => {
    store = await UkihashiStore.create(null);
    vi.clearAllMocks();
    vi.useFakeTimers();
    room = store.createRoom({ name: 'Design' });
    local = store.createAgent({ roomId: room.id, name: 'Codex', provider: 'mcp_external' });
    activities = [];
    monitor = new AttentionMonitor(store, id => activities.filter(a => a.roomId === id), power, publish, notify);
    monitor.start();
  });
  afterEach(() => {
    monitor.dispose();
    vi.useRealTimers();
    store.close();
  });

  it('holds one idle-sleep assertion across rooms and releases it after a quiet 45s', () => {
    const other = store.createRoom({ name: 'Build' });
    const worker = store.createAgent({ roomId: other.id, name: 'Worker', provider: 'mock' });
    const remote = store.createAgent({ roomId: room.id, name: 'Remote', provider: 'mcp_external', isRemote: true });
    change(local, 'listening');
    change(remote, 'working');
    expect(power.start).not.toHaveBeenCalled();
    change(local, 'working');
    change(local, 'waiting_approval');
    vi.advanceTimersByTime(44_999);
    change(worker, 'thinking');
    vi.advanceTimersByTime(50_000);
    expect(power.start).toHaveBeenCalledTimes(1);
    expect(power.start).toHaveBeenCalledWith('prevent-app-suspension');
    expect(power.stop).not.toHaveBeenCalled();
    store.deleteRoom(other.id);
    refresh(other.id);
    vi.advanceTimersByTime(45_000);
    expect(power.stop).toHaveBeenCalledWith(0);
    change(local, 'working');
    monitor.configure({ keepAwakeWhileWorking: false });
    expect(power.stop).toHaveBeenCalledTimes(2);
    monitor.configure({ keepAwakeWhileWorking: true });
    monitor.dispose();
    expect(power.stop).toHaveBeenCalledTimes(3);
  });

  it('only alerts active rooms with unfinished work, at 3, 13 and 23 minutes', () => {
    change(local, 'listening');
    vi.advanceTimersByTime(600_000);
    expect(notify).not.toHaveBeenCalled();
    const entry = task();
    refresh();
    vi.advanceTimersByTime(179_999);
    refresh();
    expect(monitor.items).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(monitor.items[0]).toMatchObject({ kind: 'stalled', taskId: entry.id });
    expect(notify).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(599_999);
    expect(notify).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(notify).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(3_600_000);
    expect(notify).toHaveBeenCalledTimes(3);
    store.updateRoom(room.id, { status: 'paused' });
    refresh();
    expect(monitor.items).toEqual([]);
    store.updateRoom(room.id, { status: 'active' });
    monitor.configure({ notifyOnStall: false });
    refresh();
    vi.advanceTimersByTime(180_000);
    expect(notify).toHaveBeenCalledTimes(3);
    expect(monitor.items).toHaveLength(1);
    store.updateTask(entry.id, { status: 'review' });
    refresh();
    expect(monitor.items).toEqual([]);
  });

  it('surfaces a paused turn limit without sending a stall notification or resuming the room', () => {
    task();
    store.updateRoom(room.id, { status: 'paused', autoTurnCount: 4, maxAutoTurns: 4 });
    refresh();
    vi.advanceTimersByTime(300_000);
    expect(monitor.items).toMatchObject([{ roomId: room.id, kind: 'turnLimit', limit: 4 }]);
    expect(notify).not.toHaveBeenCalled();
    expect(store.getRoom(room.id)?.status).toBe('paused');
    store.updateRoom(room.id, { status: 'active', autoTurnCount: 0 });
    refresh();
    expect(monitor.items).toEqual([]);
  });

  it('separates missing reports from regular waiting and clears them on real progress', () => {
    task();
    change(local, 'working');
    change(local, 'listening');
    vi.advanceTimersByTime(10_000);
    expect(monitor.items).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(monitor.items.map(i => i.kind)).toEqual(['unreported']);
    const message = store.createMessage({ roomId: room.id, author: local.name, authorType: 'agent', body: 'reviewed' });
    monitor.observe({ type: 'message:created', roomId: room.id, message });
    vi.advanceTimersByTime(100);
    expect(monitor.items).toEqual([]);
    change(local, 'error');
    expect(monitor.items[0].kind).toBe('unavailable');
    store.updateRoom(room.id, { status: 'stopped' });
    refresh();
    vi.advanceTimersByTime(900_000);
    expect(monitor.items).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('aggregates other rooms, de-duplicates permissions and suppresses false stalls while waiting on a person', () => {
    task();
    const other = store.createRoom({ name: 'Decisions' });
    const message = store.createMessage({ roomId: other.id, author: 'Claude', authorType: 'agent', body: 'ask',
      metadata: { decisionGate: { id: 'gate', status: 'pending', author: 'Claude', question: 'Which?', options: [] } } });
    refresh(other.id);
    activities.push({ roomId: room.id, agentId: local.id, agentName: local.name, phase: 'waiting_permission',
      source: 'hook', toolName: 'read', detail: null, updatedAt: new Date().toISOString() });
    const appr = store.createApproval({ roomId: room.id, agentId: local.id, agentName: local.name,
      actionType: 'shell', command: 'example', cwd: '/tmp', riskLevel: 'high', riskReasons: [] });
    refresh();
    expect(monitor.items.map(i => i.kind).sort()).toEqual(['approval', 'decision']);
    store.updateApproval(appr.id, { status: 'approved' });
    store.updateMessageMetadata(message.id, { decisionGate: { status: 'resolved' } });
    refresh(other.id);
    refresh();
    vi.advanceTimersByTime(400_000);
    expect(monitor.items.map(i => i.kind)).toEqual(['native']);
    expect(notify).not.toHaveBeenCalled();
    activities = [];
    refresh();
    expect(monitor.items).toEqual([]);
  });
});
