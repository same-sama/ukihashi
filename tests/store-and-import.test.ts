import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, UkihashiStore } from '../src/main/db/store';

describe('UkihashiStore & Legacy ReviewRoom Import', () => {
  it('keeps ciphertext during failed reads, including recovery between read and save', async () => {
    const store = await UkihashiStore.create(null);
    try {
      let locked = false;
      const crypt = (s: string) => {
        if (locked) throw new Error('locked');
        return s.split('').reverse().join('');
      };
      store.setSecretCodec({ encrypt: crypt, decrypt: crypt });
      const room = store.createRoom({ name: 'keychain' });
      const agent = store.createAgent({ roomId: room.id, name: 'agent', provider: 'mock', apiKey: 'agent-key' });
      const settings = store.getAppSettings();
      settings.apiDefaults.openaiApiKey = 'openai';
      settings.apiDefaults.geminiApiKey = 'gemini';
      settings.customProviders = [{ id: 'one', name: 'One', type: 'openai_api', apiKey: 'custom' }];
      settings.apiProviders = { test: { baseUrl: '', model: '', apiKey: 'provider' } };
      store.setAppSettings(settings);
      locked = true;
      store.updateAgent(agent.id, { status: 'working' });
      const blank = store.getAppSettings();
      expect(blank.apiDefaults.openaiApiKey).toBe('');
      store.setAppSettings({ ...blank, theme: 'dark' });
      locked = false;
      expect(store.getAgent(agent.id)?.apiKey).toBe('agent-key');
      expect(store.getAppSettings().apiDefaults).toEqual(settings.apiDefaults);
      const saved = store.setAppSettings({ ...blank, theme: 'light' });
      expect(saved).toMatchObject({ apiDefaults: settings.apiDefaults, customProviders: settings.customProviders,
        apiProviders: settings.apiProviders });
      saved.apiDefaults.openaiApiKey = '';
      expect(store.setAppSettings(saved).apiDefaults.openaiApiKey).toBe('');
      expect(store.updateAgent(agent.id, { apiKey: '' })?.apiKey).toBe('');
    } finally { store.close(); }
  });

  it('starts with zero rooms by default and keeps zero rooms after deleting the last room', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-empty-db-'));
    const dbFile = path.join(tmpDir, 'fresh.sqlite3');

    try {
      const store = await UkihashiStore.create(dbFile);
      expect(store.listRooms()).toEqual([]);
      expect(store.getActiveRoomId()).toBeNull();
      store.close();

      // Re-opening an empty DB must stay empty (never auto-seed demo rooms)
      const reopened = await UkihashiStore.create(dbFile);
      expect(reopened.listRooms()).toEqual([]);
      expect(reopened.getActiveRoomId()).toBeNull();

      const room = reopened.createRoom({ name: 'User Room' });
      reopened.setActiveRoomId(room.id);
      expect(reopened.getActiveRoomId()).toBe(room.id);

      reopened.deleteRoom(room.id);
      reopened.setActiveRoomId(null);
      expect(reopened.listRooms()).toEqual([]);
      expect(reopened.getActiveRoomId()).toBeNull();
      reopened.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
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
      const roomId = store.createRoom({ name: 'System Msg Test' }).id;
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

  it('auto-backfills legacy agents.worktree_path rows into first-class worktrees table idempotently', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-legacy-wt-'));
    const dbFile = path.join(tmpDir, 'legacy.sqlite3');

    try {
      const SQL = await initSqlJs();
      const legacyDb = new SQL.Database();
      const now = new Date().toISOString();
      legacyDb.run(`
        CREATE TABLE rooms (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          repo_path TEXT,
          base_branch TEXT NOT NULL DEFAULT 'main',
          auto_worktree INTEGER NOT NULL DEFAULT 1,
          mode TEXT NOT NULL DEFAULT 'peer',
          lead_agent_id TEXT,
          peer_strategy TEXT NOT NULL DEFAULT 'mention',
          max_auto_turns INTEGER NOT NULL DEFAULT 6,
          auto_turn_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE agents (
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'peer',
          provider TEXT NOT NULL DEFAULT 'mcp_external',
          command TEXT NOT NULL DEFAULT '',
          args_json TEXT NOT NULL DEFAULT '[]',
          model TEXT NOT NULL DEFAULT '',
          api_key TEXT NOT NULL DEFAULT '',
          base_url TEXT NOT NULL DEFAULT '',
          system_prompt TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT '#6366F1',
          status TEXT NOT NULL DEFAULT 'idle',
          last_read_message_id INTEGER NOT NULL DEFAULT 0,
          worktree_path TEXT,
          branch_name TEXT,
          session_id TEXT,
          created_at TEXT NOT NULL
        );
      `);
      legacyDb.run(
        `INSERT INTO rooms (id, name, repo_path, base_branch, created_at, updated_at)
         VALUES ('room_old', 'Old Room', '/tmp/demo-repo', 'develop', ?, ?)`,
        [now, now]
      );
      legacyDb.run(
        `INSERT INTO agents (id, room_id, name, worktree_path, branch_name, session_id, created_at)
         VALUES ('agent_old', 'room_old', 'Codex', '/tmp/demo-repo/.ukihashi/worktrees/old/codex', 'ukihashi/old/codex', 'sess_legacy_42', ?)`,
        [now]
      );
      fs.writeFileSync(dbFile, Buffer.from(legacyDb.export()));
      legacyDb.close();

      // First open migrates schema and backfills worktrees row
      const store1 = await UkihashiStore.create(dbFile);
      const wts1 = store1.listWorktrees('room_old');
      expect(wts1).toHaveLength(1);
      expect(wts1[0].agentId).toBe('agent_old');
      expect(wts1[0].baseBranch).toBe('develop');
      expect(wts1[0].branchName).toBe('ukihashi/old/codex');
      expect(wts1[0].sessionId).toBe('sess_legacy_42');
      expect(store1.getAgent('agent_old')?.activeWorktreeId).toBe(wts1[0].id);
      store1.close();

      // Reopen is strictly idempotent (no duplicate worktrees rows)
      const store2 = await UkihashiStore.create(dbFile);
      expect(store2.listWorktrees('room_old')).toHaveLength(1);
      expect(store2.getAgent('agent_old')?.activeWorktreeId).toBe(wts1[0].id);
      store2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
