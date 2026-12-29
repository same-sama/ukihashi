import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UkihashiEvent } from '../src/shared/types';
import { TerminalManager } from '../src/main/terminal-manager';

describe('TerminalManager (PTY interactive sessions)', () => {
  it('spawns a real interactive PTY in the room workspace, echoes commands, resizes, and cleans up', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-pty-test-'));
    const events: UkihashiEvent[] = [];
    const manager = new TerminalManager((ev) => events.push(ev));

    try {
      const session = manager.createSession({
        roomId: 'room_test',
        cwd: tmpDir,
        cols: 90,
        rows: 24,
      });
      expect(session.alive).toBe(true);
      expect(session.cwd).toBe(path.resolve(tmpDir));
      expect(manager.listRoomSessions('room_test')).toHaveLength(1);

      // Resize and send a command printing a unique marker + pwd
      expect(manager.resize(session.id, 110, 30)).toBe(true);
      expect(manager.write(session.id, 'echo UKIHASHI_PTY_OK && pwd\n')).toBe(true);

      // Wait up to 5s for actual pwd output (not just PTY input echo)
      const expectedDirName = path.basename(tmpDir);
      const deadline = Date.now() + 5000;
      let output = '';
      while (Date.now() < deadline) {
        output = manager.getBuffer(session.id);
        if (output.includes(expectedDirName)) break;
        await new Promise((r) => setTimeout(r, 80));
      }

      expect(output).toContain('UKIHASHI_PTY_OK');
      expect(output).toContain(expectedDirName);
      expect(events.some((e) => e.type === 'terminal:data' && e.sessionId === session.id)).toBe(true);

      // Clean close must NOT emit late terminal:exit after explicit close/dispose
      const stdin = manager['sessions'].get(session.id)!.proc.stdin;
      const eventsBeforeClose = events.length;
      expect(manager.closeSession(session.id)).toBe(true);
      expect(() => stdin.emit('error', new Error('EPIPE'))).not.toThrow();
      expect(manager.listRoomSessions('room_test')).toHaveLength(0);
      await new Promise((r) => setTimeout(r, 250));
      expect(
        events.slice(eventsBeforeClose).some((e) => e.type === 'terminal:exit' && e.sessionId === session.id)
      ).toBe(false);
    } finally {
      manager.disposeAll();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 15_000);
});
