import type { AgentProfile, Room, UkihashiEvent } from '../../shared/types';

// Network clients receive display data. Execution configuration stays in the host process.
export function networkAgent(a: AgentProfile, remote: boolean): AgentProfile {
  return {
    id: a.id, roomId: a.roomId, name: a.name, role: a.role, provider: a.provider,
    model: a.model, effort: a.effort, color: a.color, status: a.status,
    lastReadMessageId: a.lastReadMessageId, isRemote: a.isRemote, createdAt: a.createdAt,
    apiKey: '', command: '', args: [], baseUrl: '', systemPrompt: '',
    worktreePath: remote ? null : a.worktreePath, branchName: remote ? null : a.branchName,
    activeWorktreeId: remote ? null : a.activeWorktreeId, sessionId: null,
  };
}

export function networkRoom(room: Room, remote: boolean): Room {
  return remote ? { ...room, repoPath: null, scratchPath: null } : room;
}

export function networkEvent(event: UkihashiEvent, remote: boolean): UkihashiEvent | null {
  switch (event.type) {
    case 'agents:updated':
      return { type: event.type, roomId: event.roomId, agents: event.agents.map(a => networkAgent(a, remote)) };
    case 'room:updated':
      return { type: event.type, room: networkRoom(event.room, remote) };
    case 'message:created':
    case 'message:updated':
    case 'agent:status':
    case 'agent:stream':
    case 'task:updated':
    case 'usage:updated':
      return event;
    default:
      return remote ? null : event;
  }
}
