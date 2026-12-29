import type { AgentActivitySnapshot, AppSettings, AttentionItem, DecisionGatePayload, UkihashiEvent } from '../shared/types';
import type { UkihashiStore } from './db/store';

// Timing and quiet-period rules adapted from Alma Swarm & ux22_awake (THIRD_PARTY_NOTICES.md).
const STALL_MS = 180_000;
const REPEAT_MS = 600_000;
const SETTLE_MS = 45_000;
type Power = { start: (type: 'prevent-app-suspension') => number; stop: (id: number) => unknown };
type Watch = {
  items: AttentionItem[];
  localWork: boolean;
  quiet?: { key: string; since: number; alerts: number; last?: number; item: AttentionItem };
  turns: Map<string, { owner: string; after: number; ended?: number }>;
};

export class AttentionMonitor {
  private rooms = new Map<string, Watch>();
  private dirty = new Set<string>();
  private flushTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setInterval>;
  private releaseTimer?: ReturnType<typeof setTimeout>;
  private hold?: number;
  private last = '';
  private enabled = true;
  private notify = true;
  items: AttentionItem[] = [];

  constructor(
    private store: UkihashiStore,
    private activities: (roomId: string) => AgentActivitySnapshot[],
    private power: Power,
    private publish: (items: AttentionItem[]) => void,
    private alert: (item: AttentionItem) => void
  ) {}

  configure(settings: Pick<AppSettings, 'keepAwakeWhileWorking' | 'notifyOnStall'>) {
    this.enabled = settings.keepAwakeWhileWorking !== false;
    this.notify = settings.notifyOnStall !== false;
    this.syncPower();
  }

  start() {
    for (const room of this.store.listRooms()) this.dirty.add(room.id);
    this.flush();
    this.timer = setInterval(() => this.flush(), 10_000);
  }

  observe(event: UkihashiEvent) {
    switch (event.type) {
      case 'room:updated':
        this.invalidate(event.room.id);
        break;
      case 'approval:created': case 'approval:updated':
        this.invalidate(event.approval.roomId);
        break;
      case 'agent:status': case 'agent:activity': case 'agents:updated':
      case 'message:created': case 'message:updated': case 'task:updated':
        this.invalidate(event.roomId);
    }
  }

  invalidate(id: string) {
    this.dirty.add(id);
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 80);
  }

  private inspect(id: string, now: number) {
    const room = this.store.getRoom(id);
    if (!room || room.status === 'stopped') {
      this.rooms.delete(id);
      return;
    }
    const prev = this.rooms.get(id);
    const watch: Watch = { items: [], localWork: false, turns: new Map() };
    this.rooms.set(id, watch);
    const { agents, approvals, gates, tasks } = this.store.getAttentionState(id);
    const activities = this.activities(id);
    const base = { roomId: id, roomName: room.name };
    const waiting = new Set(approvals.map(a => a.agentId));
    for (const approval of approvals) {
      watch.items.push({ ...base, kind: 'approval', id: approval.id, agentName: approval.agentName,
        since: approval.createdAt, approval });
    }
    for (const message of gates) {
      const gate = message.metadata.decisionGate as DecisionGatePayload;
      watch.items.push({ ...base, kind: 'decision', id: 'gate-' + message.id, agentName: gate.author,
        since: message.createdAt, messageId: message.id, gate });
    }
    for (const activity of activities) {
      if (activity.phase !== 'waiting_permission' && activity.phase !== 'waiting_user_input') continue;
      if (waiting.has(activity.agentId) || !agents.some(a => a.id === activity.agentId && !a.disconnected)) continue;
      waiting.add(activity.agentId);
      watch.items.push({ ...base, kind: 'native', id: 'native-' + activity.agentId + '-' + activity.updatedAt,
        agentName: activity.agentName, since: activity.updatedAt, activity });
    }

    const working = new Set<string>();
    for (const a of agents) {
      if (a.disconnected || waiting.has(a.id)) continue;
      if (a.status === 'working' || a.status === 'thinking') {
        working.add(a.id);
        if (!a.remote) watch.localWork = true;
      }
    }
    // Paused rooms may still need a decision, but never generate stall reminders.
    if (room.status !== 'active') {
      if (room.maxAutoTurns > 0 && room.autoTurnCount >= room.maxAutoTurns) {
        watch.items.push({ ...base, kind: 'turnLimit', id: 'limit-' + id, agentName: '',
          since: room.updatedAt, limit: room.maxAutoTurns });
      }
      watch.localWork = false;
      return;
    }
    const waitingForPerson = waiting.size > 0 || gates.length > 0 || agents.some(a => a.status === 'waiting_approval');
    let candidate: AttentionItem | undefined;
    for (const task of tasks) {
      const owner = agents.find(a => a.id === task.assignedAgentId);
      const row = { ...base, taskId: task.id, title: task.title, agentName: owner?.name ?? '', since: task.updatedAt };
      if (task.status === 'blocked') {
        watch.items.push({ ...row, id: 'blocked-' + task.id, kind: 'blocked' });
        continue;
      }
      if (!owner || owner.disconnected || owner.status === 'offline' || owner.status === 'error') {
        watch.items.push({ ...row, id: 'unavailable-' + task.id, kind: 'unavailable' });
        continue;
      }
      if (waitingForPerson) continue;
      if (task.status === 'in_progress') {
        const previous = prev?.turns.get(task.id);
        const turn = previous?.owner === owner.id ? previous : undefined;
        if (working.has(owner.id)) {
          watch.turns.set(task.id, turn && !turn.ended ? turn : { owner: owner.id, after: this.store.latestMessageId(id) });
          continue;
        }
        if (turn && this.store.latestDirectPostId(id, owner.name) <= turn.after) {
          const ended = turn.ended ?? now;
          watch.turns.set(task.id, { ...turn, ended });
          watch.items.push({ ...row, since: new Date(ended).toISOString(), kind: 'unreported', id: 'silent-' + task.id });
          continue;
        }
      }
      candidate ??= { ...row, kind: 'stalled', id: 'stalled-' + id };
    }
    if (working.size || waitingForPerson) return;
    // A whole-room reminder is anchored to the oldest actionable task. Repeated status
    // heartbeats don't restart the clock. New work, a new message or task progress does.
    const item = watch.items.find(i => i.kind === 'unreported') ?? candidate;
    if (!item) return;
    const key = JSON.stringify([item.id, item.since, this.store.latestMessageId(id), tasks.map(t => [t.id, t.updatedAt])]);
    watch.quiet = prev?.quiet?.key === key ? { ...prev.quiet, item } : { key, item, since: now, alerts: 0 };
  }

  flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (this.store.isClosed()) return;
    const now = Date.now();
    for (const id of this.dirty) this.inspect(id, now);
    this.dirty.clear();
    const items: AttentionItem[] = [];
    for (const { items: rows, quiet } of this.rooms.values()) {
      for (const row of rows) {
        if (row.kind !== 'unreported' || now - Date.parse(row.since) >= 15_000) items.push(row);
      }
      if (!quiet || now - quiet.since < STALL_MS) continue;
      if (quiet.item.kind === 'stalled') items.push({ ...quiet.item, since: new Date(quiet.since).toISOString() });
      const maxAlerts = quiet.item.kind === 'unreported' ? 1 : 3;
      if (quiet.alerts < maxAlerts && (quiet.last === undefined || now - quiet.last >= REPEAT_MS)) {
        quiet.alerts++;
        quiet.last = now;
        if (this.notify) this.alert(quiet.item);
      }
    }
    this.syncPower();
    const priority = { approval: 0, decision: 1, native: 1, turnLimit: 2, blocked: 2, unavailable: 2, unreported: 3, stalled: 3 };
    items.sort((a, b) => priority[a.kind] - priority[b.kind] || a.since.localeCompare(b.since) || a.id.localeCompare(b.id));
    const next = JSON.stringify(items);
    if (next !== this.last) {
      this.last = next;
      this.items = items;
      this.publish(items);
    }
  }

  private syncPower() {
    if (!this.enabled) return this.release();
    if ([...this.rooms.values()].some(w => w.localWork)) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = undefined;
      this.hold ??= this.power.start('prevent-app-suspension');
    } else if (this.hold !== undefined && !this.releaseTimer) {
      this.releaseTimer = setTimeout(() => this.release(), SETTLE_MS);
    }
  }

  private release() {
    clearTimeout(this.releaseTimer);
    this.releaseTimer = undefined;
    if (this.hold !== undefined) this.power.stop(this.hold);
    this.hold = undefined;
  }

  dispose() {
    clearTimeout(this.flushTimer);
    clearInterval(this.timer);
    this.rooms.clear();
    this.dirty.clear();
    this.release();
  }
}
