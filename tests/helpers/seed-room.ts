import { UkihashiStore } from '../../src/main/db/store';
import type { Room } from '../../src/shared/types';

/**
 * Test-only helper that seeds a standard peer room with Codex and Antigravity
 * external MCP agents. Production `UkihashiStore.create()` starts empty.
 */
export function seedDefaultTestRoom(store: UkihashiStore): Room {
  const existing = store.listRooms()[0];
  if (existing) return existing;

  const room = store.createRoom({
    name: 'Test Room',
    description: 'Seeded test room with Codex and Antigravity',
    mode: 'peer',
    peerStrategy: 'mention',
    maxAutoTurns: 12,
    autoWorktree: true,
  });

  store.createAgent({
    roomId: room.id,
    name: 'Codex',
    role: 'peer',
    provider: 'mcp_external',
    color: '#10B981',
    systemPrompt: 'Codex test agent',
  });

  store.createAgent({
    roomId: room.id,
    name: 'Antigravity',
    role: 'peer',
    provider: 'mcp_external',
    color: '#6366F1',
    systemPrompt: 'Antigravity test agent',
  });

  return room;
}

export async function createSeededStore(dbPath?: string | null): Promise<UkihashiStore> {
  const store = await UkihashiStore.create(dbPath);
  seedDefaultTestRoom(store);
  return store;
}
