import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, UkihashiStore } from '../src/main/db/store';

describe('UkihashiStore & Legacy ReviewRoom Import', () => {
  it('persists rooms/agents/messages and imports a legacy ReviewRoom SQLite file faithfully', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-db-'));
    const dbFile = path.join(tmpDir, 'test.sqlite3');
    const legacyPath = path.join(tmpDir, 'legacy-discussion.sqlite3');

    try {
      // Build a self-contained legacy ReviewRoom SQLite fixture so tests pass on any fresh clone
      const SQL = await initSqlJs();
      const fixtureDb = new SQL.Database();
      fixtureDb.run(`
        CREATE TABLE messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          author TEXT NOT NULL,
          body TEXT NOT NULL,
          reply INTEGER,
          created TEXT NOT NULL
        );
      `);
      fixtureDb.run(
        'INSERT INTO messages (id, author, body, reply, created) VALUES (?, ?, ?, ?, ?)',
        [1, '用户', '请一起评审本次架构变更', null, '2026-01-01T00:00:00.000Z']
      );
      fixtureDb.run(
        'INSERT INTO messages (id, author, body, reply, created) VALUES (?, ?, ?, ?, ?)',
        [2, 'Codex', '已检查路由与类型定义', 1, '2026-01-01T00:01:00.000Z']
      );
      fixtureDb.run(
        'INSERT INTO messages (id, author, body, reply, created) VALUES (?, ?, ?, ?, ?)',
        [3, 'Gemini', '补充了边界用例建议', 2, '2026-01-01T00:02:00.000Z']
      );
      fs.writeFileSync(legacyPath, Buffer.from(fixtureDb.export()));
      fixtureDb.close();

      const store = await UkihashiStore.create(dbFile);
      const imported = store.importLegacyReviewRoom(legacyPath, '旧评审室迁移');
      expect(imported.importedCount).toBe(3);

      const agents = store.listAgents(imported.room.id);
      expect(agents.map((a) => a.name).sort()).toEqual(['Codex', 'Gemini']);

      const msgs = store.listMessages(imported.room.id, 0);
      expect(msgs.length).toBe(3);
      expect(msgs.some((m) => m.replyTo !== null)).toBe(true);
      store.close();

      // Re-open persisted DB to verify atomic write
      const reopened = await UkihashiStore.create(dbFile);
      const loadedMsgs = reopened.listMessages(imported.room.id, 0);
      expect(loadedMsgs.length).toBe(3);
      reopened.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('removes emoji from new and historical system messages', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-system-messages-'));
    const dbFile = path.join(tmpDir, 'test.sqlite3');
    const body = '⏸ 暂停\n**等待**：👩🏽‍💻\n进度 🇨🇳 1️⃣。';
    const cleanBody = '暂停\n**等待**：\n进度  。';

    try {
      const store = await UkihashiStore.create(dbFile);
      const roomId = store.listRooms()[0].id;
      const system = store.createMessage({ roomId, author: 'Ukihashi', authorType: 'system', body });
      const agent = store.createMessage({ roomId, author: 'Codex', authorType: 'agent', body });
      expect(system.body).toBe(cleanBody);
      store.close();

      const SQL = await initSqlJs();
      const oldDb = new SQL.Database(fs.readFileSync(dbFile));
      const savedSystem = oldDb.prepare('SELECT body FROM messages WHERE id = ?', [system.id]);
      expect(savedSystem.step()).toBe(true);
      expect(savedSystem.getAsObject().body).toBe(cleanBody);
      savedSystem.free();
      oldDb.run('UPDATE messages SET body = ? WHERE id = ?', [body, system.id]);
      fs.writeFileSync(dbFile, oldDb.export());
      oldDb.close();

      const reopened = await UkihashiStore.create(dbFile);
      try {
        expect(reopened.listMessages(roomId, system.id - 1).map((message) => message.body)).toEqual([cleanBody, body]);
        expect(reopened.getMessage(agent.id)?.body).toBe(body);
      } finally {
        reopened.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('persists AppSettings with nested defaults across reopen', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-settings-'));
    const dbFile = path.join(tmpDir, 'settings.sqlite3');

    try {
      const store = await UkihashiStore.create(dbFile);
      const initial = store.getAppSettings();
      expect(initial.theme).toBe('dark');
      expect(initial.localBridgePort).toBe(18761);
      expect(initial.apiDefaults.openaiModel).toBe('gpt-4.1');

      store.setAppSettings({
        ...DEFAULT_APP_SETTINGS,
        theme: 'system',
        sendShortcut: 'cmd_enter',
        defaultMode: 'coordinator',
        localBridgePort: 19999,
        cliOverrides: { ...DEFAULT_APP_SETTINGS.cliOverrides, codex: '/usr/local/bin/codex' },
        apiDefaults: { ...DEFAULT_APP_SETTINGS.apiDefaults, openaiModel: 'gpt-5' },
      });
      store.close();

      const reopened = await UkihashiStore.create(dbFile);
      const loaded = reopened.getAppSettings();
      expect(loaded.theme).toBe('system');
      expect(loaded.sendShortcut).toBe('cmd_enter');
      expect(loaded.defaultMode).toBe('coordinator');
      expect(loaded.localBridgePort).toBe(19999);
      expect(loaded.cliOverrides.codex).toBe('/usr/local/bin/codex');
      expect(loaded.apiDefaults.openaiModel).toBe('gpt-5');
      expect(loaded.apiDefaults.geminiModel).toBe('gemini-2.5-pro');
      reopened.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('flushes debounced writes on flush() without close() and enforces exclusive per-db write lock', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-flush-'));
    const dbFile = path.join(tmpDir, 'flush.sqlite3');
    const copyFile = path.join(tmpDir, 'flush-copy.sqlite3');
    const otherDbFile = path.join(tmpDir, 'separate-profile.sqlite3');

    try {
      const store = await UkihashiStore.create(dbFile);
      store.setPolicyConfig({ ...store.getPolicyConfig(), approvalTimeoutMs: 12345 });
      store.flush();

      // Verify flush() actually wrote to disk before close() by inspecting a snapshot copy
      fs.copyFileSync(dbFile, copyFile);
      const snapshotStore = await UkihashiStore.create(copyFile);
      expect(snapshotStore.getPolicyConfig().approvalTimeoutMs).toBe(12345);
      snapshotStore.close();

      // P1 #1: Second writer on the SAME dbPath must be rejected to prevent silent overwrite
      await expect(UkihashiStore.create(dbFile)).rejects.toThrow(/DB_LOCKED_BY_OTHER_PROCESS/);

      // Distinct data directory / dbPath can still run concurrently
      const otherStore = await UkihashiStore.create(otherDbFile);
      otherStore.close();

      // Closing first store releases lock cleanly so reopening succeeds
      store.close();
      const reopened = await UkihashiStore.create(dbFile);
      expect(reopened.getPolicyConfig().approvalTimeoutMs).toBe(12345);
      reopened.close();

      // Stale lockfile left by a dead PID is cleanly reclaimed
      fs.writeFileSync(
        `${dbFile}.lock`,
        JSON.stringify({ pid: 9999999, token: 'dead-token', startedAt: new Date().toISOString() })
      );
      const recovered = await UkihashiStore.create(dbFile);
      expect(recovered.getPolicyConfig().approvalTimeoutMs).toBe(12345);
      recovered.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
