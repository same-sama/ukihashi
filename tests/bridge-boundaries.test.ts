import { describe, expect, it } from 'vitest';
import { UkihashiStore } from '../src/main/db/store';
import { networkAgent, networkEvent } from '../src/main/server/network-view';
import { isReadOnlyBridgeRequest } from '../src/main/mcp/pairing';

describe('Bridge public representations and scope', () => {
  it('projects the same safe agent fields for snapshots and updates', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'Demo' });
      const agent = store.createAgent({ roomId: room.id, name: 'User', provider: 'mock' });
      const internal = { ...agent, apiKey: 'fixture-private', args: ['fixture-private'], futureCredential: 'fixture-private' };
      for (const remote of [true, false]) {
        const event = networkEvent({ type: 'agents:updated', roomId: room.id, agents: [internal] }, remote);
        expect(event).toEqual({ type: 'agents:updated', roomId: room.id, agents: [networkAgent(internal, remote)] });
        expect(JSON.stringify(event)).not.toContain('fixture-private');
      }
      expect(networkEvent({ type: 'terminal:data', roomId: room.id, sessionId: 'local', chunk: 'local' }, true)).toBeNull();
    } finally { store.close(); }
  });

  it('allows only observational REST requests for read-only clients', () => {
    for (const path of ['/messages', '/api/rooms', '/api/rooms/test/snapshot', '/api/rooms/test/messages', '/api/rooms/test/events']) {
      expect(isReadOnlyBridgeRequest('GET', path)).toBe(true);
      expect(isReadOnlyBridgeRequest('POST', path)).toBe(false);
    }
    expect(isReadOnlyBridgeRequest('GET', '/api/rooms/test/wait')).toBe(false);
    expect(isReadOnlyBridgeRequest('POST', '/api/unknown')).toBe(false);
    expect(isReadOnlyBridgeRequest('POST', '/mcp')).toBe(true);
  });
});
