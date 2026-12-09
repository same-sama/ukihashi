import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getAntigravityMutexState,
  isAntigravityBinary,
  withAntigravityMutex,
} from '../src/main/a2a/agy-mutex';
import { scanLocalAgentSessions } from '../src/main/a2a/session-scanner';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';

describe('Local Session Scanner & Antigravity Concurrency Mutex', () => {
  it('scans Codex and Claude local JSONL sessions, prioritizes current repo, and skips subagents', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-sessions-'));
    try {
      const repoDir = path.join(tmpHome, 'workspace', 'my-app');
      const otherDir = path.join(tmpHome, 'workspace', 'other-app');
      fs.mkdirSync(repoDir, { recursive: true });
      fs.mkdirSync(otherDir, { recursive: true });

      // 1. Seed Codex rollout file + session_index.jsonl
      const codexDayDir = path.join(tmpHome, '.codex', 'sessions', '2026', '12', '04');
      fs.mkdirSync(codexDayDir, { recursive: true });
      const codexFile = path.join(
        codexDayDir,
        'rollout-2026-12-04T02-00-00-11111111-2222-3333-4444-555555555555.jsonl'
      );
      fs.writeFileSync(
        codexFile,
        [
          JSON.stringify({
            timestamp: '2026-12-04T02:00:00.000Z',
            type: 'session_meta',
            payload: {
              id: '11111111-2222-3333-4444-555555555555',
              cwd: repoDir,
              git: { branch: 'feat/app-server' },
            },
          }),
          JSON.stringify({
            timestamp: '2026-12-04T02:00:02.000Z',
            type: 'event_msg',
            payload: {
              type: 'user_message',
              message: '帮我把 Codex app-server 的 turn/steer 接进来',
            },
          }),
        ].join('\n')
      );
      fs.writeFileSync(
        path.join(tmpHome, '.codex', 'session_index.jsonl'),
        `${JSON.stringify({
          id: '11111111-2222-3333-4444-555555555555',
          thread_name: '接入 Codex App Server',
        })}\n`
      );

      // 2. Seed Claude project files (one matching otherDir, one subagent that must be ignored)
      const claudeProjDir = path.join(tmpHome, '.claude', 'projects', '-tmp-other-app');
      fs.mkdirSync(claudeProjDir, { recursive: true });
      const claudeSessionFile = path.join(claudeProjDir, 'aaaa1111-bbbb-cccc-dddd-eeee22222222.jsonl');
      fs.writeFileSync(
        claudeSessionFile,
        [
          JSON.stringify({
            type: 'user',
            sessionId: 'aaaa1111-bbbb-cccc-dddd-eeee22222222',
            cwd: otherDir,
            gitBranch: 'main',
            timestamp: '2026-12-04T02:30:00.000Z',
            message: { role: 'user', content: 'Review auth middleware security boundaries' },
          }),
        ].join('\n')
      );
      fs.writeFileSync(
        path.join(claudeProjDir, 'agent-sub123.jsonl'),
        JSON.stringify({
          type: 'user',
          sessionId: 'sub-ignored',
          cwd: repoDir,
          message: { role: 'user', content: 'Subagent internal trace' },
        })
      );

      // Give Claude a newer mtime so repo-match priority is genuinely exercised!
      const older = new Date('2026-12-04T01:00:00Z');
      const newer = new Date('2026-12-04T03:00:00Z');
      fs.utimesSync(codexFile, older, older);
      fs.utimesSync(claudeSessionFile, newer, newer);

      const sessions = scanLocalAgentSessions({
        homeDir: tmpHome,
        codexHome: path.join(tmpHome, '.codex'),
        roomRepoPath: repoDir,
      });

      expect(sessions).toHaveLength(2);
      // Repo-matching Codex session floats to index 0 despite older mtime
      expect(sessions[0]).toMatchObject({
        id: '11111111-2222-3333-4444-555555555555',
        client: 'codex',
        provider: 'codex_app_server',
        title: '接入 Codex App Server',
        gitBranch: 'feat/app-server',
        matchesRoomRepo: true,
      });
      expect(sessions[1]).toMatchObject({
        id: 'aaaa1111-bbbb-cccc-dddd-eeee22222222',
        client: 'claude',
        provider: 'claude_cli',
        title: 'Review auth middleware security boundaries',
        matchesRoomRepo: false,
      });
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('persists initial sessionId when creating an agent in UkihashiStore', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);
      const ag = store.createAgent({
        roomId: room.id,
        name: 'ImportedCodex',
        provider: 'codex_app_server',
        sessionId: 'thr_imported_999',
      });
      expect(ag.sessionId).toBe('thr_imported_999');
      expect(store.getAgent(ag.id)?.sessionId).toBe('thr_imported_999');
    } finally {
      store.close();
    }
  });

  it('serializes concurrent Antigravity invocations and cancels queued waiters on AbortSignal', async () => {
    expect(isAntigravityBinary('/Users/alice/.antigravity/bin/agy')).toBe(true);
    expect(isAntigravityBinary('antigravity')).toBe(true);
    expect(isAntigravityBinary('codex')).toBe(false);

    const events: string[] = [];
    let releaseFirst!: () => void;

    const first = withAntigravityMutex(undefined, async () => {
      events.push('first:start');
      await new Promise<void>((r) => {
        releaseFirst = r;
      });
      events.push('first:end');
      return 'one';
    });

    const ac = new AbortController();
    const cancelledSecond = withAntigravityMutex(ac.signal, async () => {
      events.push('cancelled:should-not-run');
      return 'never';
    });

    const third = withAntigravityMutex(undefined, async () => {
      events.push('third:start');
      await new Promise((r) => setTimeout(r, 15));
      events.push('third:end');
      return 'three';
    });

    expect(getAntigravityMutexState()).toEqual({ active: 1, queued: 2 });
    ac.abort();
    await expect(cancelledSecond).rejects.toThrow('已手动停止');
    expect(getAntigravityMutexState()).toEqual({ active: 1, queued: 1 });

    releaseFirst();
    const [r1, r3] = await Promise.all([first, third]);
    expect(r1).toBe('one');
    expect(r3).toBe('three');
    expect(events).toEqual(['first:start', 'first:end', 'third:start', 'third:end']);
    expect(getAntigravityMutexState()).toEqual({ active: 0, queued: 0 });
  });
});
