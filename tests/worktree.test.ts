import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

describe('Git Worktree Isolation & Conflict Pre-check', () => {
  it('isolates Codex and Antigravity edits, detects overlapping files, and merges cleanly', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-git-'));
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});

    try {
      git(repo, ['init', '-b', 'main']);
      git(repo, ['config', 'user.email', 'test@ukihashi.dev']);
      git(repo, ['config', 'user.name', 'Ukihashi Test']);
      fs.writeFileSync(path.join(repo, 'app.ts'), 'export const v = 1;\n');
      fs.writeFileSync(path.join(repo, 'shared.ts'), 'export const shared = 0;\n');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      const room = store.createRoom({
        name: 'Git Test Room',
        repoPath: repo,
        baseBranch: 'main',
      });
      const codex = store.createAgent({ roomId: room.id, name: 'Codex', provider: 'mcp_external' });
      const agy = store.createAgent({ roomId: room.id, name: 'Antigravity', provider: 'mcp_external' });

      const codexWt = await wt.ensureWorktree(room, codex);
      const agyWt = await wt.ensureWorktree(room, agy);

      expect(codexWt.worktreePath).toBeTruthy();
      expect(agyWt.worktreePath).toBeTruthy();
      expect(codexWt.worktreePath).not.toBe(agyWt.worktreePath);

      // Codex modifies codex.ts and shared.ts inside its own worktree
      fs.writeFileSync(path.join(codexWt.worktreePath!, 'codex.ts'), 'export const c = true;\n');
      fs.writeFileSync(path.join(codexWt.worktreePath!, 'shared.ts'), 'export const shared = 1;\n');
      // Antigravity also modifies shared.ts in its own isolated worktree
      fs.writeFileSync(path.join(agyWt.worktreePath!, 'shared.ts'), 'export const shared = 2;\n');

      // Main repo stays untouched!
      expect(fs.readFileSync(path.join(repo, 'shared.ts'), 'utf8')).toContain('shared = 0');

      const infos = await wt.inspectRoomWorktrees(room, store.listAgents(room.id));
      const codexInfo = infos.find((i) => i.agentName === 'Codex')!;
      expect(codexInfo.changedFiles).toContain('shared.ts');
      expect(codexInfo.conflictsWith.length).toBe(1);
      expect(codexInfo.conflictsWith[0].otherAgentName).toBe('Antigravity');
      expect(codexInfo.conflictsWith[0].files).toContain('shared.ts');

      const diff = await wt.getDiff(room, codexWt);
      expect(diff).toContain('shared = 1');

      const merged = await wt.mergeWorktree(room, codexWt, { strategy: 'squash' });
      expect(merged.ok).toBe(true);
      expect(fs.existsSync(path.join(repo, 'codex.ts'))).toBe(true);
      expect(fs.readFileSync(path.join(repo, 'shared.ts'), 'utf8')).toContain('shared = 1');
    } finally {
      store.close();
      fs.rmSync(repo, { recursive: true, force: true });
    }
  }, 15_000);

  it('lists structured diff files, detects untracked & binary files, syncs rebase, and preserves main repo branch on merge', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-git-p2-'));
    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});

    try {
      git(repo, ['init', '-b', 'main']);
      git(repo, ['config', 'user.email', 'test@ukihashi.dev']);
      git(repo, ['config', 'user.name', 'Ukihashi Test']);
      fs.writeFileSync(path.join(repo, 'index.ts'), 'export const a = 1;\n');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      const room = store.createRoom({
        name: 'Phase2 Git Test',
        repoPath: repo,
        baseBranch: 'main',
      });
      const codex = store.createAgent({ roomId: room.id, name: 'Codex', provider: 'mcp_external' });
      const codexWt = await wt.ensureWorktree(room, codex);
      const wtPath = codexWt.worktreePath!;

      // Modify tracked file + add untracked text file + add untracked binary file
      fs.writeFileSync(path.join(wtPath, 'index.ts'), 'export const a = 2;\nexport const b = 3;\n');
      fs.writeFileSync(path.join(wtPath, 'notes.md'), '# hello\nworld\n');
      fs.writeFileSync(path.join(wtPath, 'icon.bin'), Buffer.from([0, 1, 2, 0, 255, 128]));

      const bundle = await wt.listDiffFiles(room, codexWt);
      expect(bundle.baseBranch).toBe('main');
      expect(bundle.files.map((f) => f.path)).toEqual(
        expect.arrayContaining(['index.ts', 'notes.md', 'icon.bin'])
      );
      const indexSummary = bundle.files.find((f) => f.path === 'index.ts')!;
      expect(indexSummary.status).toBe('modified');
      expect(indexSummary.additions).toBe(2);
      expect(indexSummary.deletions).toBe(1);

      const notesDiff = await wt.getFileDiff(room, codexWt, 'notes.md');
      expect(notesDiff.status).toBe('untracked');
      expect(notesDiff.isBinary).toBe(false);
      expect(notesDiff.patch).toContain('+# hello');

      const binDiff = await wt.getFileDiff(room, codexWt, 'icon.bin');
      expect(binDiff.isBinary).toBe(true);
      expect(binDiff.patch).toBe('');

      // Commit worktree changes so rebase sync can proceed
      git(wtPath, ['add', 'index.ts', 'notes.md']);
      fs.unlinkSync(path.join(wtPath, 'icon.bin'));
      git(wtPath, ['commit', '-m', 'codex work']);

      // Advance main branch by 1 non-conflicting commit
      fs.writeFileSync(path.join(repo, 'upstream.ts'), 'export const up = true;\n');
      git(repo, ['add', 'upstream.ts']);
      git(repo, ['commit', '-m', 'upstream change']);

      const beforeSync = (await wt.inspectRoomWorktrees(room, store.listAgents(room.id)))[0];
      expect(beforeSync.behindCount).toBe(1);
      expect(beforeSync.aheadCount).toBe(1);

      const synced = await wt.syncWorktreeWithBase(room, codexWt);
      expect(synced.ok).toBe(true);
      expect(fs.existsSync(path.join(wtPath, 'upstream.ts'))).toBe(true);

      const afterSync = (await wt.inspectRoomWorktrees(room, store.listAgents(room.id)))[0];
      expect(afterSync.behindCount).toBe(0);

      // Switch main repo to a separate feature branch before merging into main
      git(repo, ['checkout', '-b', 'user-wip']);
      expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('user-wip');

      const merged = await wt.mergeWorktree(room, codexWt, { strategy: 'squash' });
      expect(merged.ok).toBe(true);
      // Main repo's original checked-out branch must be restored!
      expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('user-wip');
      // And main branch received the squashed commit
      expect(git(repo, ['show', 'main:notes.md'])).toContain('# hello');
    } finally {
      store.close();
      fs.rmSync(repo, { recursive: true, force: true });
    }
  }, 15_000);

  it('reconciles agent worktrees on repo rebind/detach, uses merge-base diff, and blocks detached-HEAD merges', async () => {
    const repoA = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-repo-a-'));
    const repoB = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-repo-b-'));
    const initRepo = (dir: string, seedFile: string) => {
      git(dir, ['init', '-b', 'main']);
      git(dir, ['config', 'user.email', 'test@ukihashi.local']);
      git(dir, ['config', 'user.name', 'Ukihashi Tester']);
      fs.writeFileSync(path.join(dir, seedFile), 'seed\n');
      git(dir, ['add', '.']);
      git(dir, ['commit', '-m', 'init']);
    };
    initRepo(repoA, 'a.txt');
    initRepo(repoB, 'b.txt');

    const store = await UkihashiStore.create(null);
    const wt = new WorktreeManager(store, () => {});
    try {
      const room = store.createRoom({
        name: 'Rebind & Merge Guard Room',
        repoPath: repoA,
        baseBranch: 'main',
      });
      const codex = store.createAgent({ roomId: room.id, name: 'Codex', provider: 'mcp_external' });
      const wtA = await wt.ensureWorktree(room, codex);
      expect(wtA.worktreePath).toBeTruthy();
      expect(await wt.belongsToRepo(wtA.worktreePath!, repoA)).toBe(true);

      // P2 #6 + P2 #4: File added only on main after branch creation must NOT appear as deleted or cause false overlap in overview!
      const agy = store.createAgent({ roomId: room.id, name: 'Antigravity', provider: 'mcp_external' });
      const wtAgy = await wt.ensureWorktree(room, agy);
      fs.writeFileSync(path.join(wtA.worktreePath!, 'codex-only.txt'), 'codex\n');
      git(wtA.worktreePath!, ['add', 'codex-only.txt']);
      git(wtA.worktreePath!, ['commit', '-m', 'codex work']);
      fs.writeFileSync(path.join(wtAgy.worktreePath!, 'agy-only.txt'), 'agy\n');
      git(wtAgy.worktreePath!, ['add', 'agy-only.txt']);
      git(wtAgy.worktreePath!, ['commit', '-m', 'agy work']);

      fs.writeFileSync(path.join(repoA, 'main-only.txt'), 'from main\n');
      git(repoA, ['add', 'main-only.txt']);
      git(repoA, ['commit', '-m', 'main only file']);

      const diffBundle = await wt.listDiffFiles(room, wtA);
      expect(diffBundle.files.map((f) => f.path)).toEqual(['codex-only.txt']);

      const overview = await wt.inspectRoomWorktrees(room, store.listAgents(room.id));
      const codexOverview = overview.find((w) => w.agentId === codex.id)!;
      const agyOverview = overview.find((w) => w.agentId === agy.id)!;
      expect(codexOverview.changedFiles).toEqual(['codex-only.txt']);
      expect(agyOverview.changedFiles).toEqual(['agy-only.txt']);
      expect(codexOverview.conflictsWith).toEqual([]);
      expect(agyOverview.conflictsWith).toEqual([]);

      // P1 #3: Detached HEAD in main repo must reject merge and NOT falsely report success
      fs.writeFileSync(path.join(wtA.worktreePath!, 'feature.txt'), 'new feature\n');
      git(wtA.worktreePath!, ['add', 'feature.txt']);
      git(wtA.worktreePath!, ['commit', '-m', 'member feature']);
      const mainShaBefore = git(repoA, ['rev-parse', 'main']);
      git(repoA, ['checkout', '--detach', 'HEAD']);
      expect(git(repoA, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('HEAD');

      const detachedRes = await wt.mergeWorktree(room, wtA, { strategy: 'squash' });
      expect(detachedRes.ok).toBe(false);
      expect(detachedRes.message).toContain('游离 HEAD');
      expect(git(repoA, ['rev-parse', 'main'])).toBe(mainShaBefore);
      git(repoA, ['checkout', 'main']);

      // P1 #2 (preflight order): Rejected merge with mismatched repo must NOT auto-commit dirty files in old repo!
      fs.writeFileSync(path.join(wtA.worktreePath!, 'unsaved-in-a.txt'), 'keep me uncommitted\n');
      const headABeforeRejectedMerge = git(wtA.worktreePath!, ['rev-parse', 'HEAD']);
      const roomB = store.updateRoom(room.id, { repoPath: repoB, baseBranch: 'main' })!;
      const rejectedWrongRepoMerge = await wt.mergeWorktree(roomB, wtA, { strategy: 'squash' });
      expect(rejectedWrongRepoMerge.ok).toBe(false);
      expect(rejectedWrongRepoMerge.message).toContain('不属于当前房间');
      // Old worktree HEAD must be untouched and unsaved file must still be uncommitted!
      expect(git(wtA.worktreePath!, ['rev-parse', 'HEAD'])).toBe(headABeforeRejectedMerge);
      expect(git(wtA.worktreePath!, ['status', '--porcelain'])).toContain('unsaved-in-a.txt');

      // Reconciling room from A -> B points member worktree to B while preserving A on disk
      await wt.reconcileRoomAgentsForRepo(roomB);
      const codexB = store.getAgent(codex.id)!;
      expect(codexB.worktreePath).toBeTruthy();
      expect(await wt.belongsToRepo(codexB.worktreePath!, repoB)).toBe(true);
      expect(await wt.belongsToRepo(codexB.worktreePath!, repoA)).toBe(false);
      // Old worktree directory in A with uncommitted file is preserved
      expect(fs.existsSync(path.join(wtA.worktreePath!, 'unsaved-in-a.txt'))).toBe(true);

      // Detaching repo clears agent worktreePath and branchName
      const detachedRoom = store.updateRoom(room.id, { repoPath: null })!;
      await wt.reconcileRoomAgentsForRepo(detachedRoom);
      const codexDetached = store.getAgent(codex.id)!;
      expect(codexDetached.worktreePath).toBeNull();
      expect(codexDetached.branchName).toBeNull();

      // Legacy DB upgrade scenario: room already points to repoB while DB still holds repoA worktreePath
      store.updateRoom(room.id, { repoPath: repoB, baseBranch: 'main' });
      store.updateAgent(codex.id, { worktreePath: wtA.worktreePath, branchName: wtA.branchName });
      expect(wt.isWorktreeValidForRoomSync(store.getRoom(room.id)!, wtA.worktreePath)).toBe(false);
      await wt.reconcileAllRooms();
      const healed = store.getAgent(codex.id)!;
      expect(healed.worktreePath).toBeTruthy();
      expect(await wt.belongsToRepo(healed.worktreePath!, repoB)).toBe(true);
    } finally {
      store.close();
      fs.rmSync(repoA, { recursive: true, force: true });
      fs.rmSync(repoB, { recursive: true, force: true });
    }
  }, 15_000);
});
