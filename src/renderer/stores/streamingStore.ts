import { useCallback, useSyncExternalStore } from 'react';
import type { AgentProfile, AgentStatus } from '../../shared/types';

export interface AgentStreamEntry {
  agentName: string;
  text: string;
}

export type RoomStreamingMap = Record<string, AgentStreamEntry>;

export interface AgentStreamPayload {
  roomId: string;
  agentId: string;
  agentName: string;
  chunk: string;
  done?: boolean;
}

const EMPTY_ROOM_STREAMING: RoomStreamingMap = Object.freeze({});
const TERMINAL_STREAM_STATUSES = new Set<AgentStatus>(['idle', 'listening', 'error', 'offline']);

let activeRoomId: string | null = null;
let streamingByRoom: Record<string, RoomStreamingMap> = {};
let streamingRoomIds: ReadonlySet<string> = new Set();

const roomListeners = new Map<string, Set<() => void>>();
const roomIdsListeners = new Set<() => void>();

function notifyRoom(roomId: string): void {
  const listeners = roomListeners.get(roomId);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

function notifyRoomIds(): void {
  for (const listener of roomIdsListeners) {
    listener();
  }
}

function rebuildRoomIdsIfChanged(): void {
  const activeKeys = Object.keys(streamingByRoom).filter(
    (rid) => Object.keys(streamingByRoom[rid]).length > 0
  );
  if (
    activeKeys.length === streamingRoomIds.size &&
    activeKeys.every((rid) => streamingRoomIds.has(rid))
  ) {
    return;
  }
  streamingRoomIds = new Set(activeKeys);
  notifyRoomIds();
}

export function getActiveStreamingRoom(): string | null {
  return activeRoomId;
}

/**
 * Sets the currently visible room. When switching away from a previously active room
 * that still has in-flight streams, accumulated text buffers are stripped down to
 * lightweight indicators (`text: ''`) so background rooms consume minimal memory.
 */
export function setActiveStreamingRoom(nextRoomId: string | null): void {
  if (activeRoomId === nextRoomId) return;
  const prevRoomId = activeRoomId;
  activeRoomId = nextRoomId;

  if (prevRoomId && streamingByRoom[prevRoomId]) {
    const prevMap = streamingByRoom[prevRoomId];
    let stripped = false;
    const compactMap: RoomStreamingMap = {};
    for (const [agentId, entry] of Object.entries(prevMap)) {
      if (entry.text.length > 0) {
        stripped = true;
      }
      compactMap[agentId] = { agentName: entry.agentName, text: '' };
    }
    if (stripped) {
      streamingByRoom = { ...streamingByRoom, [prevRoomId]: compactMap };
      notifyRoom(prevRoomId);
    }
  }
}

export function handleAgentStream(event: AgentStreamPayload): void {
  const { roomId, agentId, agentName, chunk, done } = event;
  if (done) {
    clearAgentStream(roomId, agentId);
    return;
  }

  const roomMap = streamingByRoom[roomId] ?? EMPTY_ROOM_STREAMING;
  const isActive = roomId === activeRoomId;

  if (!isActive) {
    // Background room: store lightweight indicator only (no text accumulation).
    const existing = roomMap[agentId];
    if (existing && existing.agentName === agentName && existing.text === '') {
      return;
    }
    const nextRoomMap: RoomStreamingMap = {
      ...roomMap,
      [agentId]: { agentName, text: '' },
    };
    streamingByRoom = { ...streamingByRoom, [roomId]: nextRoomMap };
    rebuildRoomIdsIfChanged();
    notifyRoom(roomId);
    return;
  }

  const existingText = roomMap[agentId]?.text ?? '';
  const nextText = existingText + chunk;
  const nextRoomMap: RoomStreamingMap = {
    ...roomMap,
    [agentId]: { agentName, text: nextText },
  };
  streamingByRoom = { ...streamingByRoom, [roomId]: nextRoomMap };
  rebuildRoomIdsIfChanged();
  notifyRoom(roomId);
}

export function clearAgentStream(roomId: string, agentId: string): void {
  const roomMap = streamingByRoom[roomId];
  if (!roomMap || !(agentId in roomMap)) return;

  const nextRoomMap: RoomStreamingMap = { ...roomMap };
  delete nextRoomMap[agentId];

  if (Object.keys(nextRoomMap).length === 0) {
    const nextAll = { ...streamingByRoom };
    delete nextAll[roomId];
    streamingByRoom = nextAll;
  } else {
    streamingByRoom = { ...streamingByRoom, [roomId]: nextRoomMap };
  }

  rebuildRoomIdsIfChanged();
  notifyRoom(roomId);
}

export function clearRoomStreams(roomId: string): void {
  if (!(roomId in streamingByRoom)) return;
  const nextAll = { ...streamingByRoom };
  delete nextAll[roomId];
  streamingByRoom = nextAll;
  rebuildRoomIdsIfChanged();
  notifyRoom(roomId);
}

export function handleAgentStatusForStream(
  roomId: string,
  agentId: string,
  status: AgentStatus
): void {
  if (TERMINAL_STREAM_STATUSES.has(status)) {
    clearAgentStream(roomId, agentId);
  }
}

export function handleAgentsUpdatedForStream(
  roomId: string,
  agents: ReadonlyArray<Pick<AgentProfile, 'id' | 'status'>>
): void {
  const roomMap = streamingByRoom[roomId];
  if (!roomMap) return;

  const statusById = new Map<string, AgentStatus>();
  for (const agent of agents) {
    statusById.set(agent.id, agent.status);
  }

  let changed = false;
  const nextRoomMap: RoomStreamingMap = { ...roomMap };
  for (const agentId of Object.keys(roomMap)) {
    const status = statusById.get(agentId);
    if (!status || TERMINAL_STREAM_STATUSES.has(status)) {
      delete nextRoomMap[agentId];
      changed = true;
    }
  }

  if (!changed) return;

  if (Object.keys(nextRoomMap).length === 0) {
    const nextAll = { ...streamingByRoom };
    delete nextAll[roomId];
    streamingByRoom = nextAll;
  } else {
    streamingByRoom = { ...streamingByRoom, [roomId]: nextRoomMap };
  }

  rebuildRoomIdsIfChanged();
  notifyRoom(roomId);
}

export function getRoomStreamingSnapshot(roomId: string | null): RoomStreamingMap {
  if (!roomId) return EMPTY_ROOM_STREAMING;
  return streamingByRoom[roomId] ?? EMPTY_ROOM_STREAMING;
}

export function getStreamingRoomIdsSnapshot(): ReadonlySet<string> {
  return streamingRoomIds;
}

export function subscribeRoomStreaming(roomId: string | null, listener: () => void): () => void {
  if (!roomId) return () => {};
  let set = roomListeners.get(roomId);
  if (!set) {
    set = new Set();
    roomListeners.set(roomId, set);
  }
  set.add(listener);
  return () => {
    const curr = roomListeners.get(roomId);
    if (!curr) return;
    curr.delete(listener);
    if (curr.size === 0) {
      roomListeners.delete(roomId);
    }
  };
}

export function subscribeStreamingRoomIds(listener: () => void): () => void {
  roomIdsListeners.add(listener);
  return () => {
    roomIdsListeners.delete(listener);
  };
}

export function resetStreamingStore(): void {
  const prevRooms = Object.keys(streamingByRoom);
  const hadRoomIds = streamingRoomIds.size > 0;
  activeRoomId = null;
  streamingByRoom = {};
  streamingRoomIds = new Set();
  if (hadRoomIds) notifyRoomIds();
  for (const rid of prevRooms) {
    notifyRoom(rid);
  }
}

/**
 * Fine-grained hook subscribed ONLY to streaming updates for `roomId`.
 * Intended for `ConnectedChatPane` / worker thread views so 30Hz chunks
 * never re-render `App` or sibling panes.
 */
export function useRoomStreaming(roomId: string | null): RoomStreamingMap {
  const subscribe = useCallback(
    (listener: () => void) => subscribeRoomStreaming(roomId, listener),
    [roomId]
  );
  const getSnapshot = useCallback(() => getRoomStreamingSnapshot(roomId), [roomId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Coarse-grained hook subscribed ONLY to the set of room IDs with ≥1 active stream.
 * Changes ONLY on stream start/finish — NEVER on individual 30Hz text chunks!
 */
export function useStreamingRoomIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribeStreamingRoomIds,
    getStreamingRoomIdsSnapshot,
    getStreamingRoomIdsSnapshot
  );
}

export function useIsRoomStreaming(roomId: string | null): boolean {
  const streamingIds = useStreamingRoomIds();
  return Boolean(roomId && streamingIds.has(roomId));
}
