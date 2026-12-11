import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UkihashiStore } from '../src/main/db/store';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { initializeProjectGit, WorktreeManager } from '../src/main/git/worktree';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { removeProjectRooms } from '../src/renderer/utils/project-removal';

describe('Task and project worktree boundaries', () => {
  let dir: string, repo: string, store: UkihashiStore, wt: WorktreeManager, orch: A2AOrchestrator;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  beforeEach(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-isolation-')));
    repo = path.join(dir, 'project');
    fs.mkdirSync(repo);
    git(repo, 'init', '-b', 'main');
    git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'baseline');
    store = await UkihashiStore.create(null);
    wt = new WorktreeManager(store, () => {});
    orch = new A2AOrchestrator(store, wt, new ApprovalManager(store, () => {}), () => {});
  });
  afterEach(() => { orch.dispose(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  it('runs the first managed task after initializing a new project without staging existing files', async () => {
    const fresh = path.join(dir, 'new');
    fs.mkdirSync(fresh);
    fs.writeFileSync(path.join(fresh, 'draft.txt'), 'local');
    await initializeProjectGit(fresh);
    expect(git(fresh, 'ls-tree', '-r', '--name-only', 'HEAD')).toBe('');
    expect(git(fresh, 'status', '--porcelain')).toContain('?? draft.txt');
    const { baseBranch } = await wt.validateGitRepo(fresh);
    const room = store.createRoom({ name: 'New', repoPath: fresh, baseBranch });
    const member = store.createAgent({ roomId: room.id, name: 'Worker', provider: 'mock' });
    const task = store.createTask({ roomId: room.id, title: 'First', createdBy: 'QA' });
    const result = await orch.dispatchTask(room.id, task.id, member.id);
    expect(result.woken).toBe(true);
    expect(store.getAgent(member.id)?.worktreePath).toBeTruthy();
  });

  it('keeps drafts and branches on default removal and rejects unsafe explicit cleanup', async () => {
    const room = store.createRoom({ name: 'Demo', repoPath: repo });
    const member = store.createAgent({ roomId: room.id, name: 'Worker', provider: 'mock' });
    const active = await wt.ensureWorktree(room, member);
    const draft = path.join(active.worktreePath!, 'draft.txt');
    fs.writeFileSync(draft, 'draft');
    const stop = vi.fn();
    await expect(wt.removeRoomWorktrees(room, true, stop)).rejects.toThrow(/未提交/);
    expect(stop).not.toHaveBeenCalled();
    await removeProjectRooms([room.id], async (id, clean) => {
      if (clean) await wt.removeRoomWorktrees(room, true);
      store.deleteRoom(id);
    });
    expect(store.getRoom(room.id)).toBeNull();
    expect(fs.readFileSync(draft, 'utf8')).toBe('draft');
    expect(git(repo, 'branch', '--list', active.branchName!)).toContain(active.branchName);
  });

  it('preserves every worktree when any branch has unmerged commits', async () => {
    const room = store.createRoom({ name: 'Unmerged', repoPath: repo });
    const agent = store.createAgent({ roomId: room.id, name: 'Worker', provider: 'mock' });
    const clean = await wt.ensureWorktree(room, agent);
    const unmerged = await wt.createWorktree(room, { agentId: agent.id, label: 'unmerged', activate: false });
    git(unmerged.worktreePath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'Do not delete');
    await expect(wt.removeRoomWorktrees(room, true)).rejects.toThrow(/尚未合并/);
    expect(fs.existsSync(clean.worktreePath!)).toBe(true);
    expect(git(unmerged.worktreePath, 'log', '-1', '--format=%s')).toBe('Do not delete');
  });

  it('does not transfer a busy owner and gives the previous owner a different directory on reuse', async () => {
    const room = store.createRoom({ name: 'Demo', repoPath: repo });
    const original = store.createAgent({ roomId: room.id, name: 'A', provider: 'mock' });
    const next = store.createAgent({ roomId: room.id, name: 'B', provider: 'mock' });
    const active = await wt.ensureWorktree(room, original);
    store.updateAgent(original.id, { status: 'working', sessionId: 'owner-A' });
    await expect(wt.switchAgentWorktree(room, next.id, active.activeWorktreeId!)).rejects.toThrow(/正在执行/);
    store.updateAgent(original.id, { status: 'idle' });
    await wt.switchAgentWorktree(room, next.id, active.activeWorktreeId!);
    expect(store.getAgent(original.id)).toMatchObject({ activeWorktreeId: null, worktreePath: null, sessionId: null });
    expect(store.getAgent(next.id)).toMatchObject({ activeWorktreeId: active.activeWorktreeId, sessionId: null });
    expect((await wt.ensureWorktree(room, original)).worktreePath).not.toBe(active.worktreePath);
    expect(store.getWorktree(active.activeWorktreeId!)?.agentId).toBe(next.id);
  });

  it('keeps the task assignee and inbox unchanged when its active branch is busy', async () => {
    const room = store.createRoom({ name: 'Busy transfer', repoPath: repo });
    const original = store.createAgent({ roomId: room.id, name: 'Original', provider: 'mock' });
    const next = store.createAgent({ roomId: room.id, name: 'Next', provider: 'mock' });
    const task = store.createTask({ roomId: room.id, title: 'In use', createdBy: 'User', assignedAgentId: original.id });
    const tree = await wt.createWorktree(room, { agentId: original.id, taskId: task.id, activate: true });
    store.updateTask(task.id, { status: 'in_progress' });
    store.updateAgent(original.id, { status: 'working' });
    const messages = store.listMessages(room.id);
    await expect(orch.dispatchTask(room.id, task.id, next.id)).rejects.toThrow(/正在执行/);
    expect(store.getTask(task.id)).toMatchObject({ assignedAgentId: original.id, status: 'in_progress' });
    expect(store.getWorktree(tree.id)?.agentId).toBe(original.id);
    expect(store.listMessages(room.id)).toEqual(messages);
  });

  it('excludes a withdrawn dispatch from the previous assignee’s next delivery', async () => {
    const room = store.createRoom({ name: 'Reassigned queue', autoWorktree: false });
    const first = store.createAgent({ roomId: room.id, name: 'First', provider: 'mcp_external' });
    const next = store.createAgent({ roomId: room.id, name: 'Next', provider: 'mcp_external' });
    const task = store.createTask({ roomId: room.id, title: 'Transfer', createdBy: 'User' });
    const original = await orch.dispatchTask(room.id, task.id, first.id);
    await orch.dispatchTask(room.id, task.id, next.id);
    const followup = store.createMessage({ roomId: room.id, author: 'User', authorType: 'user', body: '@First review the summary' });
    const turn = await orch.waitForTurn(room.id, first.name, 1);
    expect(turn.woken).toBe(true);
    expect(turn.unreadMessages.map(m => m.id)).toContain(followup.id);
    expect(turn.unreadMessages.map(m => m.id)).not.toContain(original.message.id);
    expect(store.getTask(task.id)).toMatchObject({ assignedAgentId: next.id, status: 'queued' });
  });

  it('runs three overlapping dispatches on their recorded branches and claims each only on delivery', async () => {
    const room = store.createRoom({ name: 'Queue', repoPath: repo, autoWorktree: true });
    const script = path.join(dir, 'runner.cjs'), log = path.join(dir, 'runs'), release = path.join(dir, 'release');
    fs.writeFileSync(script, `const fs = require('node:fs');
      let input = ''; process.stdin.on('data', c => { input += c });
      process.stdin.on('end', async () => {
        const [log, release] = process.argv.slice(2);
        fs.appendFileSync(log, JSON.stringify({cwd: process.cwd(), input}) + '\\n');
        while (!fs.existsSync(release)) await new Promise(r => setTimeout(r, 20));
        console.log('Done');
      });`);
    const agent = store.createAgent({ roomId: room.id, name: 'Fixture', provider: 'custom_cli', command: process.execPath, args: [script, log, release] });
    const tasks = [];
    for (const title of ['first-task', 'second-task', 'third-task']) {
      const task = store.createTask({ roomId: room.id, title, createdBy: 'QA' });
      const tree = await wt.createWorktree(room, { agentId: agent.id, taskId: task.id, label: title, activate: false });
      tasks.push({ task, tree });
    }
    const first = orch.dispatchTask(room.id, tasks[0].task.id, agent.id);
    try {
      await vi.waitFor(() => expect(fs.existsSync(log)).toBe(true), { timeout: 9000 });
      for (const { task } of tasks.slice(1)) {
        const result = await orch.dispatchTask(room.id, task.id, agent.id);
        expect(result.task.status).toBe('queued');
      }
    } finally { fs.writeFileSync(release, 'go'); await first; }
    const rows = () => fs.readFileSync(log, 'utf8').trim().split('\n').map(s => JSON.parse(s));
    await vi.waitFor(() => expect(rows()).toHaveLength(3), { timeout: 9000 });
    await vi.waitFor(() => expect(store.getAgent(agent.id)?.status).toBe('idle'));
    for (const [i, row] of rows().entries()) {
      expect(git(row.cwd, 'branch', '--show-current')).toBe(tasks[i].tree.branchName);
      expect(row.input).toContain(tasks[i].task.title);
      if (i + 1 < tasks.length) expect(row.input).not.toContain(tasks[i + 1].task.title);
    }
  }, 25_000);
});
