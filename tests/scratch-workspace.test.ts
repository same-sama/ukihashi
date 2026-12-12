import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAgentPrompt } from '../src/main/a2a/adapters';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import {
  buildRoomScratchPath,
  copyScratchContentsToDir,
  ensureRoomScratchDir,
  inspectScratchDir,
  isSafeScratchDirToDelete,
  removeScratchDirIfSafe,
} from '../src/main/scratch';
import { LocalServer } from '../src/main/server/local-server';
import { copyFileToWorkspace, readWorkspaceFile } from '../src/main/workspace-files';

const cleanupDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('T3-style scratch workspaces', () => {
  it('builds deterministic T3-style scratch paths with date, slug, and id fallback for non-ASCII names', () => {
    const root = makeTempDir('ukihashi-scratch-root-');
    const asciiPath = buildRoomScratchPath(
      {
        id: 'room_123456abcdef',
        name: 'MCP Protocol Design!!',
        createdAt: '2026-12-07T10:20:30.000Z',
      },
      root
    );
    expect(asciiPath).toBe(path.join(root, '2026-12-07-mcp-protocol-design-123456abcdef'));

    const cjkPath = buildRoomScratchPath(
      {
        id: 'room_deadbeef0011',
        name: '无工作区临时讨论',
        createdAt: '2026-12-07T10:20:30.000Z',
      },
      root
    );
    expect(cjkPath).toBe(path.join(root, '2026-12-07-deadbeef0011'));
  });

  it('assigns scratchPath lazily on room creation, keeps it stable on rename, clears on bind, and reassigns on detach', async () => {
    const prevEnv = process.env.UKIHASHI_SCRATCH_DIR;
    const scratchRoot = makeTempDir('ukihashi-store-scratch-');
    const formalDir = makeTempDir('ukihashi-formal-repo-');
    process.env.UKIHASHI_SCRATCH_DIR = scratchRoot;
    const store = await UkihashiStore.create(null);

    try {
      const room = store.createRoom({ name: 'Quick Idea' });
      expect(room.repoPath).toBeNull();
      expect(room.scratchPath).toBeTruthy();
      expect(path.dirname(room.scratchPath!)).toBe(path.resolve(scratchRoot));
      // Lazy creation: creating the room record must NOT touch the filesystem
      expect(fs.existsSync(room.scratchPath!)).toBe(false);

      // Renaming keeps the exact same persisted scratchPath so existing files stay linked
      const renamed = store.updateRoom(room.id, { name: 'Totally Renamed Topic' })!;
      expect(renamed.scratchPath).toBe(room.scratchPath);

      // Binding a formal project clears scratchPath
      const bound = store.updateRoom(room.id, { repoPath: formalDir })!;
      expect(bound.repoPath).toBe(formalDir);
      expect(bound.scratchPath).toBeNull();

      // Detaching formal project automatically reassigns a scratchPath
      const detached = store.updateRoom(room.id, { repoPath: null })!;
      expect(detached.repoPath).toBeNull();
      expect(detached.scratchPath).toBeTruthy();
      expect(path.dirname(detached.scratchPath!)).toBe(path.resolve(scratchRoot));
      expect(fs.existsSync(detached.scratchPath!)).toBe(false);
    } finally {
      store.close();
      if (prevEnv === undefined) delete process.env.UKIHASHI_SCRATCH_DIR;
      else process.env.UKIHASHI_SCRATCH_DIR = prevEnv;
    }
  });

  it('migrates legacy DB rooms without scratch_path column and backfills unbound rooms lazily', async () => {
    const prevEnv = process.env.UKIHASHI_SCRATCH_DIR;
    const scratchRoot = makeTempDir('ukihashi-migrate-scratch-');
    const dbDir = makeTempDir('ukihashi-migrate-db-');
    const dbPath = path.join(dbDir, 'legacy.sqlite3');
    process.env.UKIHASHI_SCRATCH_DIR = scratchRoot;

    const SQL = await initSqlJs({
      locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm'),
    });
    const legacyDb = new SQL.Database();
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
      INSERT INTO rooms (id, name, description, repo_path, created_at, updated_at)
      VALUES
        ('room_legacy_unbound', 'Legacy Draft', '', NULL, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'),
        ('room_legacy_bound', 'Bound App', '', '/tmp/bound-app', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');
    `);
    fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
    legacyDb.close();

    const store = await UkihashiStore.create(dbPath);
    try {
      const unbound = store.getRoom('room_legacy_unbound')!;
      expect(unbound.repoPath).toBeNull();
      expect(unbound.scratchPath).toBe(
        path.join(path.resolve(scratchRoot), '2026-11-01-legacy-draft-legacy_unbound')
      );
      expect(fs.existsSync(unbound.scratchPath!)).toBe(false);

      const bound = store.getRoom('room_legacy_bound')!;
      expect(bound.repoPath).toBe('/tmp/bound-app');
      expect(bound.scratchPath).toBeNull();
    } finally {
      store.close();
      if (prevEnv === undefined) delete process.env.UKIHASHI_SCRATCH_DIR;
      else process.env.UKIHASHI_SCRATCH_DIR = prevEnv;
    }
  });

  it('routes managed mock turns and external waitForTurn to isolated scratchPath instead of os.tmpdir() and strips it for remote guests', async () => {
    const prevEnv = process.env.UKIHASHI_SCRATCH_DIR;
    const scratchRoot = makeTempDir('ukihashi-orch-scratch-');
    process.env.UKIHASHI_SCRATCH_DIR = scratchRoot;
    const store = await UkihashiStore.create(null);

    try {
      const wt = new WorktreeManager(store, () => {});
      const approvals = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, wt, approvals, () => {});

      const room = store.createRoom({ name: 'Scratch Experiment', mode: 'peer' });
      const localMock = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'peer',
        provider: 'mock',
      });
      const localExt = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'peer',
        provider: 'mcp_external',
      });
      const remoteExt = store.createAgent({
        roomId: room.id,
        name: 'RemoteGuest',
        role: 'peer',
        provider: 'mcp_external',
        isRemote: true,
      });

      expect(fs.existsSync(room.scratchPath!)).toBe(false);

      // 1. External local waiter wakes up with scratchPath lazily created on disk
      const localWait = orch.waitForTurn(room.id, localExt.name, 5);
      const remoteWait = orch.waitForTurn(room.id, remoteExt.name, 5);
      await vi.waitFor(
        () =>
          expect(
            orch.isAgentWaiting(room.id, localExt.name) &&
              orch.isAgentWaiting(room.id, remoteExt.name)
          ).toBe(true),
        { interval: 10, timeout: 4000 }
      );

      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@Antigravity @RemoteGuest 写一份草稿',
      });

      const localPayload = await localWait;
      expect(localPayload.woken).toBe(true);
      expect(localPayload.workspace?.projectDir).toBeNull();
      expect(localPayload.workspace?.isScratch).toBe(true);
      expect(localPayload.workspace?.scratchDir).toBe(room.scratchPath);
      expect(localPayload.workspace?.yourWorkDir).toBe(room.scratchPath);
      expect(localPayload.instructions).toContain('【临时工作区硬约束】');
      expect(localPayload.instructions).toContain(room.scratchPath!);
      expect(fs.existsSync(room.scratchPath!)).toBe(true);

      const remotePayload = await remoteWait;
      expect(remotePayload.woken).toBe(true);
      expect(remotePayload.room.repoPath).toBeNull();
      expect(remotePayload.room.scratchPath).toBeNull();
      expect(remotePayload.workspace?.yourWorkDir).toBeNull();
      expect(remotePayload.workspace?.scratchDir).toBeNull();
      expect(remotePayload.workspace?.isScratch).toBe(false);

      // 2. Managed agent prompt labels scratch directory clearly
      const prompt = buildAgentPrompt({
        room,
        agent: localMock,
        allAgents: [localMock, localExt],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: room.scratchPath!,
        approvalManager: approvals,
        onChunk: () => {},
        registerProcess: () => {},
      });
      expect(prompt).toContain(`[临时工作目录 (Scratch，非 Git 仓库)]: ${room.scratchPath}`);

      // 3. Managed mock turn uses room.scratchPath (not os.tmpdir())
      await orch.postMessageAndDispatch({
        roomId: room.id,
        author: '用户',
        authorType: 'user',
        body: '@Codex 检查工作目录',
      });
      await vi.waitFor(
        () => {
          const reply = store.listMessages(room.id, 0).find((m) => m.author === 'Codex');
          expect(reply?.body).toContain(room.scratchPath!);
        },
        { interval: 20, timeout: 5000 }
      );
      orch.dispose();
    } finally {
      store.close();
      if (prevEnv === undefined) delete process.env.UKIHASHI_SCRATCH_DIR;
      else process.env.UKIHASHI_SCRATCH_DIR = prevEnv;
    }
  });

  it('wires ukihashi_join, ukihashi_get_worktree, and ukihashi_exec_guarded guardrail boundary to scratchPath', async () => {
    const prevEnv = process.env.UKIHASHI_SCRATCH_DIR;
    const scratchRoot = makeTempDir('ukihashi-mcp-scratch-');
    const outsideDir = makeTempDir('ukihashi-outside-');
    process.env.UKIHASHI_SCRATCH_DIR = scratchRoot;
    const store = await UkihashiStore.create(null);

    try {
      const wt = new WorktreeManager(store, () => {});
      const approvals = new ApprovalManager(store, () => {});
      const orch = new A2AOrchestrator(store, wt, approvals, () => {});
      const server = new LocalServer({
        store,
        orchestrator: orch,
        worktreeManager: wt,
        approvalManager: approvals,
        emitEvent: () => {},
      });

      const room = store.createRoom({ name: 'MCP Scratch' });

      const joinRes = (await server.handleToolCall('ukihashi_join', {
        roomId: room.id,
        agentName: 'Codex',
      })) as {
        sessionKey: string;
        room: { repoPath: string | null; scratchPath: string | null };
        workspace: { projectDir: string | null; yourWorkDir: string | null; isScratch: boolean };
        protocol: string;
      };
      expect(joinRes.room.repoPath).toBeNull();
      expect(joinRes.room.scratchPath).toBe(room.scratchPath);
      expect(joinRes.workspace.projectDir).toBeNull();
      expect(joinRes.workspace.yourWorkDir).toBe(room.scratchPath);
      expect(joinRes.workspace.isScratch).toBe(true);
      expect(joinRes.protocol).toContain('【临时工作区硬约束】');
      expect(fs.existsSync(room.scratchPath!)).toBe(true);

      const wtRes = (await server.handleToolCall('ukihashi_get_worktree', {
        roomId: room.id,
        agentName: 'Codex',
        sessionKey: joinRes.sessionKey,
      })) as { hasRepo: boolean; isScratch: boolean; worktreePath: string | null };
      expect(wtRes.hasRepo).toBe(false);
      expect(wtRes.isScratch).toBe(true);
      expect(wtRes.worktreePath).toBe(room.scratchPath);

      // Remote ukihashi_join strips scratchPath completely
      const remoteJoin = (await server.handleToolCall(
        'ukihashi_join',
        { roomId: room.id, agentName: 'Guest' },
        undefined,
        { isRemote: true }
      )) as {
        room: { scratchPath: string | null };
        workspace: { yourWorkDir: string | null; isScratch: boolean };
      };
      expect(remoteJoin.room.scratchPath).toBeNull();
      expect(remoteJoin.workspace.yourWorkDir).toBeNull();
      expect(remoteJoin.workspace.isScratch).toBe(false);

      // Low-risk command inside scratch dir runs with cwd === scratchPath
      const okExec = (await server.handleToolCall('ukihashi_exec_guarded', {
        roomId: room.id,
        agentName: 'Codex',
        sessionKey: joinRes.sessionKey,
        command: 'pwd',
      })) as { approved: boolean; output: string };
      expect(okExec.approved).toBe(true);
      expect(fs.realpathSync(okExec.output.trim())).toBe(fs.realpathSync(room.scratchPath!));

      // Guardrail flags escaping command outside scratchPath as high risk requiring approval
      const policy = store.getPolicyConfig();
      store.setPolicyConfig({ ...policy, enforceWorktreeBoundary: true, approvalTimeoutMs: 120 });
      const escapedExec = (await server.handleToolCall('ukihashi_exec_guarded', {
        roomId: room.id,
        agentName: 'Codex',
        sessionKey: joinRes.sessionKey,
        command: 'ls',
        cwd: outsideDir,
      })) as { approved: boolean; riskLevel: string; riskReasons: string[] };
      expect(escapedExec.approved).toBe(false);
      expect(escapedExec.riskLevel).toBe('high');
      expect(escapedExec.riskReasons.some((r) => r.includes('超出分配的 Worktree'))).toBe(true);

      orch.dispose();
    } finally {
      store.close();
      if (prevEnv === undefined) delete process.env.UKIHASHI_SCRATCH_DIR;
      else process.env.UKIHASHI_SCRATCH_DIR = prevEnv;
    }
  });

  it('previews files inside scratchPath as in-workspace and copies external artifacts into scratchPath', () => {
    const scratchRoot = makeTempDir('ukihashi-preview-scratch-');
    const artifactRoot = makeTempDir('ukihashi-artifact-');
    const scratchDir = ensureRoomScratchDir(
      {
        id: 'room_preview01',
        name: 'Notes',
        createdAt: '2026-12-07T00:00:00.000Z',
        repoPath: null,
        scratchPath: null,
      },
      scratchRoot
    )!;
    const notePath = path.join(scratchDir, 'plan.md');
    fs.writeFileSync(notePath, '# Scratch Plan\n');

    const resIn = readWorkspaceFile('plan.md', [scratchDir], scratchDir, [artifactRoot]);
    expect(resIn.ok).toBe(true);
    expect(resIn.outsideWorkspace).toBe(false);
    expect(resIn.content).toContain('Scratch Plan');

    const externalDoc = path.join(artifactRoot, 'spec.md');
    fs.writeFileSync(externalDoc, '# External Spec\n');
    const resOut = readWorkspaceFile(externalDoc, [scratchDir], scratchDir, [artifactRoot]);
    expect(resOut.ok).toBe(true);
    expect(resOut.outsideWorkspace).toBe(true);

    const copied = copyFileToWorkspace(externalDoc, [scratchDir], scratchDir, [artifactRoot]);
    expect(copied.ok).toBe(true);
    expect(copied.relativePath).toBe('spec.md');
    expect(fs.existsSync(path.join(scratchDir, 'spec.md'))).toBe(true);
  });

  it('copies scratch files without clobbering and blocks unsafe scratch deletion targets', () => {
    const scratchRoot = makeTempDir('ukihashi-copy-root-');
    const targetDir = makeTempDir('ukihashi-copy-target-');
    const scratchDir = path.join(scratchRoot, '2026-12-07-demo-abc123');
    fs.mkdirSync(path.join(scratchDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(scratchDir, '.DS_Store'), 'ignored');
    fs.writeFileSync(path.join(scratchDir, 'same.txt'), 'identical');
    fs.writeFileSync(path.join(scratchDir, 'conflict.txt'), 'from-scratch');
    fs.writeFileSync(path.join(scratchDir, 'nested', 'app.ts'), 'export const x = 1;\n');

    fs.writeFileSync(path.join(targetDir, 'same.txt'), 'identical');
    fs.writeFileSync(path.join(targetDir, 'conflict.txt'), 'existing-content');

    const info = inspectScratchDir(scratchDir);
    expect(info.exists).toBe(true);
    expect(info.nonEmpty).toBe(true);
    expect(info.fileCount).toBe(3);

    const copied = copyScratchContentsToDir(scratchDir, targetDir);
    expect(copied.copiedCount).toBe(2);
    expect(copied.skippedCount).toBe(1);
    expect(copied.renamed).toEqual([{ from: 'conflict.txt', to: 'conflict-2.txt' }]);
    expect(fs.readFileSync(path.join(targetDir, 'conflict.txt'), 'utf8')).toBe('existing-content');
    expect(fs.readFileSync(path.join(targetDir, 'conflict-2.txt'), 'utf8')).toBe('from-scratch');
    expect(fs.readFileSync(path.join(targetDir, 'nested', 'app.ts'), 'utf8')).toContain('x = 1');

    // Refuse copying into a subdirectory of scratch itself
    expect(() => copyScratchContentsToDir(scratchDir, path.join(scratchDir, 'nested'))).toThrow();

    // Delete safety checks
    expect(isSafeScratchDirToDelete(scratchRoot, scratchRoot)).toBe(false);
    expect(isSafeScratchDirToDelete(targetDir, scratchRoot)).toBe(false);
    expect(isSafeScratchDirToDelete(path.join(scratchDir, 'nested'), scratchRoot)).toBe(false);
    expect(isSafeScratchDirToDelete(path.join(scratchRoot, '..'), scratchRoot)).toBe(false);

    const symlinkEscape = path.join(scratchRoot, '2026-12-07-symlink');
    fs.symlinkSync(targetDir, symlinkEscape);
    expect(isSafeScratchDirToDelete(symlinkEscape, scratchRoot)).toBe(false);
    expect(removeScratchDirIfSafe(symlinkEscape, scratchRoot)).toBe(false);
    expect(fs.existsSync(targetDir)).toBe(true);

    expect(isSafeScratchDirToDelete(scratchDir, scratchRoot)).toBe(true);
    expect(removeScratchDirIfSafe(scratchDir, scratchRoot)).toBe(true);
    expect(fs.existsSync(scratchDir)).toBe(false);
  });
});
