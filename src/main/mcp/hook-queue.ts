import { AGENT_CATALOG } from '../../shared/agent-catalog';

export interface QueuedHookDelivery {
  id: string;
  roomId: string;
  agentId: string;
  agentName: string;
  prompt: string;
  latestMessageId: number;
  createdAt: number;
  expiresAt: number;
}

interface PendingHookWaiter {
  roomId: string;
  agentId: string;
  source: string;
  resolve: (item: QueuedHookDelivery | null) => void;
  cleanup: () => void;
}

const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour

export function isStopHookDeliveryAllowed(source: string): boolean {
  const s = source.trim().toLowerCase();
  const entry = AGENT_CATALOG.find(
    (c) => c.id === s || c.capabilities.hookClientId === s
  );
  return Boolean(entry?.capabilities.stopHookDelivery);
}

/**
 * Single-claim atomic queue + reactive long-wait waiter registry for delivering room wake prompts
 * to native clients that support Stop-hook turn continuation (e.g. Claude Code, Codex, Cursor).
 * Clients with `stopHookDelivery: false` (such as Antigravity) are strictly excluded.
 */
export class HookDeliveryQueue {
  private readonly queue = new Map<string, QueuedHookDelivery>();
  private readonly waiters = new Map<string, PendingHookWaiter>();

  private key(roomId: string, agentId: string): string {
    return `${roomId}:${agentId}`;
  }

  hasWaiter(roomId: string, agentId: string): boolean {
    return this.waiters.has(this.key(roomId, agentId));
  }

  enqueue(params: {
    roomId: string;
    agentId: string;
    agentName: string;
    prompt: string;
    latestMessageId: number;
    ttlMs?: number;
  }): QueuedHookDelivery {
    const k = this.key(params.roomId, params.agentId);
    const now = Date.now();
    const item: QueuedHookDelivery = {
      id: `hk_${now}_${Math.random().toString(36).slice(2, 8)}`,
      roomId: params.roomId,
      agentId: params.agentId,
      agentName: params.agentName,
      prompt: params.prompt,
      latestMessageId: params.latestMessageId,
      createdAt: now,
      expiresAt: now + (params.ttlMs ?? DEFAULT_TTL_MS),
    };

    const waiter = this.waiters.get(k);
    if (waiter && isStopHookDeliveryAllowed(waiter.source)) {
      this.waiters.delete(k);
      waiter.cleanup();
      waiter.resolve(item);
      return item;
    }

    this.queue.set(k, item);
    return item;
  }

  claim(roomId: string, agentId: string, source: string): QueuedHookDelivery | null {
    if (!isStopHookDeliveryAllowed(source)) return null;
    const k = this.key(roomId, agentId);
    const item = this.queue.get(k);
    if (!item) return null;
    this.queue.delete(k);
    if (Date.now() > item.expiresAt) return null;
    return item;
  }

  /**
   * Wait reactively for a wake prompt to arrive for this agent during an active collaboration cycle.
   * Resolves immediately if a prompt is already queued or as soon as enqueue() fires,
   * and releases immediately with null when the room pauses/completes/stops or times out.
   */
  waitForDelivery(params: {
    roomId: string;
    agentId: string;
    source: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<QueuedHookDelivery | null> {
    if (!isStopHookDeliveryAllowed(params.source)) {
      return Promise.resolve(null);
    }
    const existing = this.claim(params.roomId, params.agentId, params.source);
    if (existing) {
      return Promise.resolve(existing);
    }
    if (params.timeoutMs <= 0 || params.signal?.aborted) {
      return Promise.resolve(null);
    }

    const k = this.key(params.roomId, params.agentId);
    const previous = this.waiters.get(k);
    if (previous) {
      this.waiters.delete(k);
      previous.cleanup();
      previous.resolve(null);
    }

    return new Promise<QueuedHookDelivery | null>((resolve) => {
      let settled = false;
      const finish = (item: QueuedHookDelivery | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (this.waiters.get(k) === waiter) {
          this.waiters.delete(k);
        }
        resolve(item);
      };

      const onAbort = () => finish(null);
      const timer = setTimeout(() => finish(null), params.timeoutMs);
      timer.unref?.();

      const cleanup = () => {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
      };

      const waiter: PendingHookWaiter = {
        roomId: params.roomId,
        agentId: params.agentId,
        source: params.source,
        resolve: finish,
        cleanup,
      };

      if (params.signal?.aborted) {
        finish(null);
        return;
      }
      params.signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.set(k, waiter);
    });
  }

  releaseAgent(roomId: string, agentId: string): boolean {
    const k = this.key(roomId, agentId);
    const waiter = this.waiters.get(k);
    if (!waiter) return false;
    this.waiters.delete(k);
    waiter.cleanup();
    waiter.resolve(null);
    return true;
  }

  releaseRoom(roomId: string): number {
    let released = 0;
    for (const [k, waiter] of this.waiters.entries()) {
      if (waiter.roomId !== roomId) continue;
      this.waiters.delete(k);
      waiter.cleanup();
      waiter.resolve(null);
      released += 1;
    }
    return released;
  }

  releaseAll(): void {
    for (const [k, waiter] of this.waiters.entries()) {
      this.waiters.delete(k);
      waiter.cleanup();
      waiter.resolve(null);
    }
  }

  clearForAgent(roomId: string, agentId: string): void {
    this.releaseAgent(roomId, agentId);
    this.queue.delete(this.key(roomId, agentId));
  }

  clearForRoom(roomId: string): void {
    this.releaseRoom(roomId);
    for (const [k, item] of this.queue.entries()) {
      if (item.roomId === roomId) this.queue.delete(k);
    }
  }

  size(): number {
    const now = Date.now();
    for (const [k, item] of this.queue.entries()) {
      if (now > item.expiresAt) this.queue.delete(k);
    }
    return this.queue.size;
  }
}
