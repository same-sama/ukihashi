import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UkihashiEvent } from '../src/shared/types';
import { MAX_BUFFER_CHARS, TerminalManager } from '../src/main/terminal-manager';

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
      let snap = { data: '', seq: 0 };
      while (Date.now() < deadline) {
        snap = manager.getBufferWithSeq(session.id);
        if (snap.data.includes(expectedDirName)) break;
        await new Promise((r) => setTimeout(r, 80));
      }

      expect(snap.data).toContain('UKIHASHI_PTY_OK');
      expect(snap.data).toContain(expectedDirName);
      expect(snap.seq).toBeGreaterThan(0);

      // Every terminal:data event carries a strictly monotonic seq matching getBufferWithSeq
      const dataEvents = events.filter(
        (e): e is Extract<UkihashiEvent, { type: 'terminal:data' }> =>
          e.type === 'terminal:data' && e.sessionId === session.id
      );
      expect(dataEvents.length).toBeGreaterThan(0);
      let prevSeq = 0;
      for (const ev of dataEvents) {
        expect(typeof ev.seq).toBe('number');
        expect(ev.seq!).toBeGreaterThan(prevSeq);
        prevSeq = ev.seq!;
      }
      expect(prevSeq).toBe(snap.seq);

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

  it('caps ring buffer at 128 KB and prunes naturally exited sessions after grace period', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-pty-prune-'));
    const events: UkihashiEvent[] = [];
    const manager = new TerminalManager((ev) => events.push(ev), {
      coalesceMs: 25,
      exitedGraceMs: 120,
    });

    try {
      const session = manager.createSession({
        roomId: 'room_prune',
        cwd: tmpDir,
        cols: 80,
        rows: 24,
      });

      // Emit > 160 KB of output, then exit naturally
      const script = `python3 -c "print('A' * 165000); print('TAIL_MARKER_999')" && exit 0\n`;
      manager.write(session.id, script);

      // Wait for natural terminal:exit
      const exitDeadline = Date.now() + 8000;
      while (Date.now() < exitDeadline) {
        if (events.some((e) => e.type === 'terminal:exit' && e.sessionId === session.id)) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(events.some((e) => e.type === 'terminal:exit' && e.sessionId === session.id)).toBe(true);

      // Ring buffer stays <= 128 KB and preserves the tail marker
      const beforePrune = manager.getBufferWithSeq(session.id);
      expect(beforePrune.data.length).toBeLessThanOrEqual(MAX_BUFFER_CHARS);
      expect(beforePrune.data).toContain('TAIL_MARKER_999');

      // Wait past exitedGraceMs: session & buffer must be pruned cleanly
      await new Promise((r) => setTimeout(r, 260));
      expect(manager.listRoomSessions('room_prune')).toHaveLength(0);
      expect(manager.getBufferWithSeq(session.id)).toEqual({ data: '', seq: 0 });
    } finally {
      manager.disposeAll();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 15_000);
});
