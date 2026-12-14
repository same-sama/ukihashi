import { useEffect, useRef, useState } from 'react';
import type { AgentProfile, AgentStatus, RoomStatus } from '../../shared/types';

export const EXTERNAL_DETACH_UI_GRACE_MS = 1800;

export interface DetachHoldTrackerState {
  roomId: string | null;
  prevStatuses: Map<string, AgentStatus>;
  /** agentId -> expiry timestamp (ms) while holding displayed status as 'listening' */
  holdUntilByAgentId: Map<string, number>;
}

export function createDetachHoldTrackerState(): DetachHoldTrackerState {
  return {
    roomId: null,
    prevStatuses: new Map(),
    holdUntilByAgentId: new Map(),
  };
}

/**
 * Pure transition step for external listener detach hysteresis:
 * - Room switch or room 'stopped' clears all holds immediately.
 * - Initial render with an already-'idle' agent shows 'idle' immediately (zero delay).
 * - Transitioning an `mcp_external` agent from 'listening' -> 'idle' holds its displayed
 *   status as 'listening' until `nowMs + graceMs` so brief reconnect blips never flash
 *   detach banners or cause sidebar/composer layout jumps.
 * - Returning to 'listening' / 'working' / 'thinking' / 'error' / 'waiting_approval'
 *   immediately clears the hold.
 */
export function advanceDetachHoldState(
  prev: DetachHoldTrackerState,
  roomId: string | null,
  roomStatus: RoomStatus | null | undefined,
  agents: AgentProfile[],
  nowMs: number,
  graceMs = EXTERNAL_DETACH_UI_GRACE_MS
): { state: DetachHoldTrackerState; nextExpiryMs: number | null } {
  const nextPrevStatuses = new Map<string, AgentStatus>();
  for (const agent of agents) {
    nextPrevStatuses.set(agent.id, agent.status);
  }

  if (!roomId || roomId !== prev.roomId || roomStatus === 'stopped' || graceMs <= 0) {
    return {
      state: {
        roomId,
        prevStatuses: nextPrevStatuses,
        holdUntilByAgentId: new Map(),
      },
      nextExpiryMs: null,
    };
  }

  const nextHolds = new Map<string, number>();
  let nextExpiryMs: number | null = null;

  for (const agent of agents) {
    if (agent.provider !== 'mcp_external' || agent.memberBinding === 'disconnected') continue;
    if (agent.status !== 'idle') continue;

    const existingExpiry = prev.holdUntilByAgentId.get(agent.id);
    if (existingExpiry !== undefined) {
      if (existingExpiry > nowMs) {
        nextHolds.set(agent.id, existingExpiry);
        if (nextExpiryMs === null || existingExpiry < nextExpiryMs) {
          nextExpiryMs = existingExpiry;
        }
      }
      continue;
    }

    const prevStatus = prev.prevStatuses.get(agent.id);
    if (prevStatus === 'listening') {
      const expiry = nowMs + graceMs;
      nextHolds.set(agent.id, expiry);
      if (nextExpiryMs === null || expiry < nextExpiryMs) {
        nextExpiryMs = expiry;
      }
    }
  }

  return {
    state: {
      roomId,
      prevStatuses: nextPrevStatuses,
      holdUntilByAgentId: nextHolds,
    },
    nextExpiryMs,
  };
}

export function applyDetachHoldToAgents(
  agents: AgentProfile[],
  holdUntilByAgentId: ReadonlyMap<string, number>,
  nowMs: number
): AgentProfile[] {
  if (holdUntilByAgentId.size === 0) return agents;
  let changed = false;
  const next = agents.map((agent) => {
    if (agent.provider !== 'mcp_external' || agent.status !== 'idle' || agent.memberBinding === 'disconnected') return agent;
    const expiry = holdUntilByAgentId.get(agent.id);
    if (expiry !== undefined && expiry > nowMs) {
      changed = true;
      return { ...agent, status: 'listening' as const };
    }
    return agent;
  });
  return changed ? next : agents;
}

/**
 * Stabilizes transient `listening -> idle` blips for external listeners in UI views
 * without introducing any 1-frame flash or delaying initial/reconnect/emergency-stop states.
 */
export function useStabilizedDisplayAgents(
  roomId: string | null,
  roomStatus: RoomStatus | null | undefined,
  agents: AgentProfile[],
  graceMs = EXTERNAL_DETACH_UI_GRACE_MS
): AgentProfile[] {
  const trackerRef = useRef<DetachHoldTrackerState>(createDetachHoldTrackerState());
  const [tick, setTick] = useState(0);

  const nowMs = Date.now();
  const computed = advanceDetachHoldState(
    trackerRef.current,
    roomId,
    roomStatus,
    agents,
    nowMs,
    graceMs
  );
  const stabilized = applyDetachHoldToAgents(
    agents,
    computed.state.holdUntilByAgentId,
    nowMs
  );

  useEffect(() => {
    trackerRef.current = computed.state;
  }, [roomId, roomStatus, agents, tick, graceMs]);

  useEffect(() => {
    if (computed.nextExpiryMs === null) return;
    const delayMs = Math.max(16, computed.nextExpiryMs - Date.now());
    const timer = window.setTimeout(() => {
      setTick((t) => t + 1);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [computed.nextExpiryMs, tick]);

  return stabilized;
}
