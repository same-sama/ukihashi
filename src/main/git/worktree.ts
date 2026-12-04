import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AgentProfile,
  ConflictNotice,
  DiffFileSummary,
  Room,
  StructuredDiffFile,
  UkihashiEvent,
  WorktreeDiffBundle,
  WorktreeInfo,
  WorktreeRemovalCheck,
} from '../../shared/types';
import type { UkihashiStore } from '../db/store';

const execFileAsync = promisify(execFile);

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned) return cleaned;
  return Buffer.from(input, 'utf8').toString('hex').slice(0, 10);
}

async function runGit(cwd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('git', args, {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function tryGit(cwd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await runGit(cwd, args);
    return { ok: true, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' };
  }
}

function parsePorcelainZ(stdout: string): string[] {
  const files: string[] = [];
  if (!stdout) return files;
  const tokens = stdout.split('\0').filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    const statusCode = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (filePath) files.push(filePath);
    if ((statusCode.includes('R') || statusCode.includes('C')) && i + 1 < tokens.length) {
      i += 1;
    }
  }
  return files;
}

function isBufferBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}

export class WorktreeManager {
  private readonly store: UkihashiStore;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private readonly repoLocks = new Map<string, Promise<unknown>>();

  constructor(store: UkihashiStore, emitEvent: (event: UkihashiEvent) => void) {
    this.store = store;
    this.emitEvent = emitEvent;
  }

  private runRepoLocked<T>(repoKey: string, task: () => Promise<T>): Promise<T> {
    const key = path.resolve(repoKey);
    const prev = this.repoLocks.get(key) ?? Promise.resolve();
    const next = prev.then(task, task);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    this.repoLocks.set(key, tail);
    void tail.finally(() => {
      if (this.repoLocks.get(key) === tail) {
        this.repoLocks.delete(key);
      }
    });
    return next;
  }

  async validateGitRepo(repoPath: string): Promise<{ valid: boolean; root: string; baseBranch: string; error?: string }> {
    if (!fs.existsSync(repoPath)) {
      return { valid: false, root: repoPath, baseBranch: 'main', error: '目录不存在' };
    }
    const top = await tryGit(repoPath, ['rev-parse', '--show-toplevel']);
    if (!top.ok) {
      return { valid: false, root: repoPath, baseBranch: 'main', error: '该目录不是有效的 Git 仓库' };
    }
    const root = top.stdout.trim();
    const head = await tryGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    let baseBranch = head.ok ? head.stdout.trim() : 'main';
    if (!baseBranch || baseBranch === 'HEAD') {
      const mainExists = await tryGit(root, ['rev-parse', '--verify', 'main']);
      if (mainExists.ok) {
        baseBranch = 'main';
      } else {
        const masterExists = await tryGit(root, ['rev-parse', '--verify', 'master']);
        baseBranch = masterExists.ok ? 'master' : 'HEAD';
      }
    }
    return { valid: true, root, baseBranch };
  }

  private async ensureGitExclude(repoPath: string): Promise<void> {
    const common = await tryGit(repoPath, ['rev-parse', '--git-common-dir']);
    const gitCommonDir = common.ok
      ? path.resolve(repoPath, common.stdout.trim())
      : path.join(repoPath, '.git');
    const excludePath = path.join(gitCommonDir, 'info', 'exclude');
    if (!fs.existsSync(path.dirname(excludePath))) {
      fs.mkdirSync(path.dirname(excludePath), { recursive: true });
    }
    const current = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
    if (!current.split(/\r?\n/).includes('.ukihashi/')) {
      const prefix = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
      fs.appendFileSync(excludePath, `${prefix}.ukihashi/\n`);
    }
  }

  private async resolveGitCommonDir(dirPath: string): Promise<string | null> {
    if (!dirPath || !fs.existsSync(dirPath)) return null;
    const res = await tryGit(dirPath, ['rev-parse', '--git-common-dir']);
    if (!res.ok || !res.stdout.trim()) return null;
    const raw = res.stdout.trim();
    const resolved = path.isAbsolute(raw) ? raw : path.resolve(dirPath, raw);
    try {
      return fs.realpathSync(resolved);
    } catch {
      return path.resolve(resolved);
    }
  }

  async belongsToRepo(worktreePath: string, repoRoot: string): Promise<boolean> {
    const [wtCommon, repoCommon] = await Promise.all([
      this.resolveGitCommonDir(worktreePath),
      this.resolveGitCommonDir(repoRoot),
    ]);
    return Boolean(wtCommon && repoCommon && wtCommon === repoCommon);
  }

  private async resolveDiffBaseRef(worktreePath: string, baseBranch: string): Promise<string> {
    const mb = await tryGit(worktreePath, ['merge-base', baseBranch, 'HEAD']);
    if (mb.ok && mb.stdout.trim()) {
      return mb.stdout.trim();
    }
    return baseBranch;
  }

  isWorktreeValidForRoomSync(room: Room, worktreePath: string | null): boolean {
    if (!room.repoPath || !worktreePath) return false;
    if (!fs.existsSync(worktreePath) || !fs.existsSync(room.repoPath)) return false;
    const realSafe = (p: string) => {
      try {
        return fs.realpathSync(p);
      } catch {
        return path.resolve(p);
      }
    };
    const wtReal = realSafe(worktreePath);
    const repoReal = realSafe(room.repoPath);
    const insideRepo = wtReal === repoReal || wtReal.startsWith(`${repoReal}${path.sep}`);
    if (insideRepo) return true;

    // Also allow external git worktrees whose .git pointer targets <repoReal>/.git/...
    const dotGit = path.join(wtReal, '.git');
    try {
      if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
        const raw = fs.readFileSync(dotGit, 'utf8').trim();
        const match = raw.match(/^gitdir:\s*(.+)$/im);
        if (match) {
          const gitDirAbs = realSafe(path.resolve(wtReal, match[1].trim()));
          const repoGitDir = realSafe(path.join(repoReal, '.git'));
          if (gitDirAbs === repoGitDir || gitDirAbs.startsWith(`${repoGitDir}${path.sep}`)) {
            return true;
          }
        }
      }
    } catch {
      // ignore unreadable .git
    }
    return false;
  }

  /**
   * Startup self-healing for legacy/upgraded databases: clears any agent worktreePath
   * that no longer belongs to its room's current repoPath (without deleting files on disk).
   */
  async reconcileAllRooms(): Promise<void> {
    for (const room of this.store.listRooms()) {
      const agents = this.store.listAgents(room.id);
      const hasStale = agents.some((a) => {
        if (!a.worktreePath) return false;
        return !this.isWorktreeValidForRoomSync(room, a.worktreePath);
      });
      if (hasStale) {
        await this.reconcileRoomAgentsForRepo(room);
      }
    }
  }

  /**
   * Reconcile every agent's worktree binding whenever a room rebinds to a different repo
   * or detaches from its repo. Preserves old worktree directories on disk so uncommitted
   * work in the previous repo is never lost.
   */
  async reconcileRoomAgentsForRepo(room: Room): Promise<void> {
    const agents = this.store.listAgents(room.id);
    if (!room.repoPath) {
      let changed = false;
      for (const agent of agents) {
        if (agent.worktreePath !== null || agent.branchName !== null) {
          this.store.updateAgent(agent.id, { worktreePath: null, branchName: null });
          changed = true;
        }
      }
      if (changed) {
        this.emitEvent({ type: 'agents:updated', roomId: room.id, agents: this.store.listAgents(room.id) });
      }
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees: [] });
      return;
    }

    const check = await this.validateGitRepo(room.repoPath);
    let changed = false;
    for (const agent of agents) {
      if (agent.worktreePath) {
        const matchesNewRepo =
          check.valid && (await this.belongsToRepo(agent.worktreePath, check.root));
        if (!matchesNewRepo) {
          this.store.updateAgent(agent.id, { worktreePath: null, branchName: null });
          changed = true;
        }
      }
    }

    if (check.valid && room.autoWorktree) {
      for (const freshAgent of this.store.listAgents(room.id)) {
        if (freshAgent.isRemote) continue;
        await this.ensureWorktree(room, freshAgent).catch(() => null);
        changed = true;
      }
    }

    if (changed) {
      this.emitEvent({ type: 'agents:updated', roomId: room.id, agents: this.store.listAgents(room.id) });
    }
    const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
    this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
  }

  async ensureWorktree(room: Room, agent: AgentProfile): Promise<AgentProfile> {
    if (!room.repoPath) {
      if (agent.worktreePath !== null || agent.branchName !== null) {
        return this.store.updateAgent(agent.id, { worktreePath: null, branchName: null })!;
      }
      return agent;
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      throw new Error(check.error ?? '无效的 Git 仓库');
    }

    return this.runRepoLocked(check.root, async () => {
      await this.ensureGitExclude(check.root);

      const roomSlug = slugify(room.id.replace(/^room_/, ''));
      const agentSlug = slugify(agent.name);
      const canReuseExisting =
        Boolean(agent.worktreePath && fs.existsSync(agent.worktreePath)) &&
        (await this.belongsToRepo(agent.worktreePath!, check.root));
      const worktreePath = canReuseExisting
        ? agent.worktreePath!
        : path.join(check.root, '.ukihashi', 'worktrees', roomSlug, agentSlug);
      const branchName =
        canReuseExisting && agent.branchName
          ? agent.branchName
          : `ukihashi/${roomSlug}/${agentSlug}`;

      if (!fs.existsSync(worktreePath)) {
        fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
        await tryGit(check.root, ['worktree', 'prune']);
        const branchExists = await tryGit(check.root, ['rev-parse', '--verify', branchName]);
        if (branchExists.ok) {
          await runGit(check.root, ['worktree', 'add', worktreePath, branchName]);
        } else {
          const baseRef = await tryGit(check.root, ['rev-parse', '--verify', `${room.baseBranch}^{commit}`]);
          if (!baseRef.ok) {
            throw new Error(
              `Git 仓库尚无有效基线提交（分支 ${room.baseBranch} 尚无首个 commit），无法创建隔离 Worktree；请先提交一次初始 commit 或在房间设置中关闭自动 Worktree 隔离。`
            );
          }
          await runGit(check.root, ['worktree', 'add', '-b', branchName, worktreePath, room.baseBranch]);
        }
      }

      const updated = this.store.updateAgent(agent.id, {
        worktreePath,
        branchName,
      })!;
      return updated;
    });
  }

  async inspectRoomWorktrees(room: Room, agents: AgentProfile[]): Promise<WorktreeInfo[]> {
    if (!room.repoPath) return [];
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) return [];

    const infos: WorktreeInfo[] = [];
    const touchedFilesByAgent = new Map<string, Set<string>>();

    for (const agent of agents) {
      const exists =
        Boolean(agent.worktreePath && fs.existsSync(agent.worktreePath)) &&
        (await this.belongsToRepo(agent.worktreePath!, check.root));
      if (!exists || !agent.worktreePath) {
        infos.push({
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          worktreePath: agent.worktreePath,
          branchName: agent.branchName,
          exists: false,
          aheadCount: 0,
          behindCount: 0,
          changedFiles: [],
          dirtyFiles: [],
          committedFiles: [],
          diffStat: '',
          conflictsWith: [],
        });
        continue;
      }

      const statusRes = await tryGit(agent.worktreePath, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
        '--untracked-files=all',
      ]);
      const dirtyFiles = statusRes.ok ? parsePorcelainZ(statusRes.stdout) : [];

      const countsRes = agent.branchName
        ? await tryGit(check.root, [
            'rev-list',
            '--left-right',
            '--count',
            `${room.baseBranch}...${agent.branchName}`,
          ])
        : { ok: false, stdout: '0\t0', stderr: '' };
      let behindCount = 0;
      let aheadCount = 0;
      if (countsRes.ok) {
        const [left, right] = countsRes.stdout.trim().split(/\s+/);
        behindCount = Number.parseInt(left || '0', 10) || 0;
        aheadCount = Number.parseInt(right || '0', 10) || 0;
      }

      const committedFilesRes =
        agent.branchName && aheadCount > 0
          ? await tryGit(check.root, [
              '-c',
              'core.quotepath=false',
              'diff',
              '--name-only',
              `${room.baseBranch}...${agent.branchName}`,
            ])
          : { ok: false, stdout: '', stderr: '' };
      const committedFiles = committedFilesRes.ok
        ? committedFilesRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        : [];

      const allFiles = Array.from(new Set([...committedFiles, ...dirtyFiles]));
      touchedFilesByAgent.set(agent.id, new Set(allFiles));

      const diffBaseRef = await this.resolveDiffBaseRef(agent.worktreePath, room.baseBranch);
      const statRes = await tryGit(agent.worktreePath, ['diff', '--stat', diffBaseRef]);
      infos.push({
        agentId: agent.id,
        agentName: agent.name,
        agentColor: agent.color,
        worktreePath: agent.worktreePath,
        branchName: agent.branchName,
        exists: true,
        aheadCount,
        behindCount,
        changedFiles: allFiles,
        dirtyFiles,
        committedFiles,
        diffStat: statRes.ok ? statRes.stdout.trim() : '',
        conflictsWith: [],
      });
    }

    for (let i = 0; i < infos.length; i++) {
      for (let j = i + 1; j < infos.length; j++) {
        const a = infos[i];
        const b = infos[j];
        const filesA = touchedFilesByAgent.get(a.agentId);
        const filesB = touchedFilesByAgent.get(b.agentId);
        if (!filesA || !filesB) continue;

        const overlap = Array.from(filesA).filter((f) => filesB.has(f));
        if (overlap.length === 0) continue;

        let hasMergeConflict = false;
        if (a.branchName && b.branchName && a.aheadCount > 0 && b.aheadCount > 0) {
          const mergeTree = await tryGit(check.root, [
            'merge-tree',
            '--write-tree',
            a.branchName,
            b.branchName,
          ]);
          if (!mergeTree.ok) {
            hasMergeConflict = true;
          }
        }

        const noticeForA: ConflictNotice = {
          otherAgentId: b.agentId,
          otherAgentName: b.agentName,
          files: overlap,
          hasMergeConflict,
        };
        const noticeForB: ConflictNotice = {
          otherAgentId: a.agentId,
          otherAgentName: a.agentName,
          files: overlap,
          hasMergeConflict,
        };
        a.conflictsWith.push(noticeForA);
        b.conflictsWith.push(noticeForB);
      }
    }

    return infos;
  }

  async listDiffFiles(room: Room, agent: AgentProfile): Promise<WorktreeDiffBundle> {
    const empty: WorktreeDiffBundle = {
      agentId: agent.id,
      agentName: agent.name,
      branchName: agent.branchName,
      baseBranch: room.baseBranch,
      files: [],
      totalAdditions: 0,
      totalDeletions: 0,
    };
    if (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) {
      return empty;
    }

    const fileMap = new Map<string, DiffFileSummary>();
    const diffBaseRef = await this.resolveDiffBaseRef(agent.worktreePath, room.baseBranch);

    const nameStatus = await tryGit(agent.worktreePath, [
      '-c',
      'core.quotepath=false',
      'diff',
      '--name-status',
      '-z',
      diffBaseRef,
    ]);
    if (nameStatus.ok && nameStatus.stdout) {
      const parts = nameStatus.stdout.split('\0').filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const code = parts[i];
        const letter = code[0];
        if ((letter === 'R' || letter === 'C') && i + 2 < parts.length) {
          const newPath = parts[i + 2];
          fileMap.set(newPath, {
            path: newPath,
            status: 'renamed',
            additions: 0,
            deletions: 0,
            isBinary: false,
            tooLarge: false,
          });
          i += 2;
        } else if (i + 1 < parts.length) {
          const filePath = parts[i + 1];
          const status: DiffFileSummary['status'] =
            letter === 'A' ? 'added' : letter === 'D' ? 'deleted' : 'modified';
          fileMap.set(filePath, {
            path: filePath,
            status,
            additions: 0,
            deletions: 0,
            isBinary: false,
            tooLarge: false,
          });
          i += 1;
        }
      }
    }

    const numstat = await tryGit(agent.worktreePath, [
      '-c',
      'core.quotepath=false',
      'diff',
      '--numstat',
      '-z',
      diffBaseRef,
    ]);
    if (numstat.ok && numstat.stdout) {
      const tokens = numstat.stdout.split('\0');
      for (let i = 0; i < tokens.length; i++) {
        const entry = tokens[i];
        if (!entry) continue;
        const tabParts = entry.split('\t');
        if (tabParts.length < 3) continue;
        const [addStr, delStr] = tabParts;
        let filePath = tabParts.slice(2).join('\t');
        if (!filePath && i + 2 < tokens.length) {
          // Rename format in numstat -z: "add\tdel\t\0old\0new\0"
          filePath = tokens[i + 2];
          i += 2;
        }
        if (!filePath) continue;
        const isBinary = addStr === '-' || delStr === '-';
        const additions = isBinary ? 0 : Number.parseInt(addStr, 10) || 0;
        const deletions = isBinary ? 0 : Number.parseInt(delStr, 10) || 0;
        const existing = fileMap.get(filePath) ?? {
          path: filePath,
          status: 'modified' as const,
          additions: 0,
          deletions: 0,
          isBinary: false,
          tooLarge: false,
        };
        existing.additions = additions;
        existing.deletions = deletions;
        existing.isBinary = isBinary;
        fileMap.set(filePath, existing);
      }
    }

    const untracked = await tryGit(agent.worktreePath, [
      '-c',
      'core.quotepath=false',
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ]);
    if (untracked.ok && untracked.stdout) {
      for (const relPath of untracked.stdout.split('\0').filter(Boolean)) {
        if (fileMap.has(relPath)) continue;
        const abs = path.join(agent.worktreePath, relPath);
        if (!fs.existsSync(abs)) continue;
        try {
          const stat = fs.statSync(abs);
          if (!stat.isFile()) continue;
          const tooLarge = stat.size > 256_000;
          let isBinary = false;
          let additions = 0;
          if (!tooLarge) {
            const buf = fs.readFileSync(abs);
            isBinary = isBufferBinary(buf);
            if (!isBinary) {
              additions = buf.toString('utf8').split('\n').length;
            }
          }
          fileMap.set(relPath, {
            path: relPath,
            status: 'untracked',
            additions,
            deletions: 0,
            isBinary,
            tooLarge,
          });
        } catch {
          // ignore unreadable files
        }
      }
    }

    const files = Array.from(fileMap.values()).sort((a, b) => a.path.localeCompare(b.path));
    return {
      ...empty,
      files,
      totalAdditions: files.reduce((sum, f) => sum + f.additions, 0),
      totalDeletions: files.reduce((sum, f) => sum + f.deletions, 0),
    };
  }

  async getFileDiff(room: Room, agent: AgentProfile, filePath: string): Promise<StructuredDiffFile> {
    const bundle = await this.listDiffFiles(room, agent);
    const meta: DiffFileSummary = bundle.files.find((f) => f.path === filePath) ?? {
      path: filePath,
      status: 'modified',
      additions: 0,
      deletions: 0,
      isBinary: false,
      tooLarge: false,
    };

    if (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) {
      return { ...meta, patch: '' };
    }
    if (meta.isBinary || meta.tooLarge) {
      return { ...meta, patch: '' };
    }

    if (meta.status === 'untracked') {
      const abs = path.join(agent.worktreePath, filePath);
      if (!fs.existsSync(abs)) return { ...meta, patch: '' };
      const buf = fs.readFileSync(abs);
      if (isBufferBinary(buf)) {
        return { ...meta, isBinary: true, patch: '' };
      }
      const lines = buf.toString('utf8').split('\n');
      const patch = [
        `--- /dev/null`,
        `+++ b/${filePath}`,
        `@@ -0,0 +1,${lines.length} @@`,
        ...lines.map((l) => `+${l}`),
      ].join('\n');
      return { ...meta, patch };
    }

    const diffBaseRef = await this.resolveDiffBaseRef(agent.worktreePath, room.baseBranch);
    const res = await tryGit(agent.worktreePath, [
      '-c',
      'core.quotepath=false',
      'diff',
      diffBaseRef,
      '--',
      filePath,
    ]);
    const patch = res.ok ? res.stdout : '';
    if (patch.length > 512_000) {
      return { ...meta, tooLarge: true, patch: '' };
    }
    return { ...meta, patch };
  }

  async syncWorktreeWithBase(
    room: Room,
    agent: AgentProfile
  ): Promise<{ ok: boolean; message: string; conflicts?: string[] }> {
    if (!room.repoPath || !agent.worktreePath || !agent.branchName) {
      return { ok: false, message: '该 Agent 尚未初始化 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    return this.runRepoLocked(check.root, async () => {
      const dirty = await tryGit(agent.worktreePath!, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
      ]);
      if (dirty.ok && dirty.stdout.trim()) {
        return {
          ok: false,
          message: 'Worktree 内存在未提交修改，为防丢代码请先提交或暂存后再同步基线分支。',
        };
      }

      const rebase = await tryGit(agent.worktreePath!, ['rebase', room.baseBranch]);
      if (!rebase.ok) {
        const conflicted = await this.listConflictedFiles(agent.worktreePath!);
        await tryGit(agent.worktreePath!, ['rebase', '--abort']);
        return {
          ok: false,
          message: `Rebase 到 ${room.baseBranch} 发生冲突（${conflicted.join(', ') || rebase.stderr.trim()}），已自动回滚。`,
          conflicts: conflicted,
        };
      }

      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return { ok: true, message: `已将 ${agent.name} (${agent.branchName}) 同步至最新 ${room.baseBranch}。` };
    });
  }

  async getDiff(room: Room, agent: AgentProfile): Promise<string> {
    if (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) {
      return '';
    }
    const diffBaseRef = await this.resolveDiffBaseRef(agent.worktreePath, room.baseBranch);
    const committedAndWorking = await tryGit(agent.worktreePath, ['diff', diffBaseRef]);
    const untracked = await tryGit(agent.worktreePath, ['ls-files', '--others', '--exclude-standard']);
    const parts: string[] = [];
    if (committedAndWorking.ok && committedAndWorking.stdout.trim()) {
      parts.push(committedAndWorking.stdout.trim());
    }
    const untrackedList = untracked.ok
      ? untracked.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];
    for (const relPath of untrackedList.slice(0, 20)) {
      const abs = path.join(agent.worktreePath, relPath);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile() && fs.statSync(abs).size < 64_000) {
        const content = fs.readFileSync(abs, 'utf8');
        parts.push(`--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${content.split('\n').length} @@\n${content.split('\n').map((l) => '+' + l).join('\n')}`);
      }
    }
    return parts.join('\n\n');
  }

  async mergeWorktree(
    room: Room,
    agent: AgentProfile,
    options?: { strategy?: 'merge' | 'squash'; commitMessage?: string; autoCommitDirty?: boolean }
  ): Promise<{ ok: boolean; message: string; conflicts?: string[] }> {
    if (!room.repoPath || !agent.worktreePath || !agent.branchName) {
      return { ok: false, message: '该 Agent 尚未分配有效的 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    return this.runRepoLocked(check.root, async () => {
      // Preflight read-only validations MUST run BEFORE any write/commit side effect!
      if (!(await this.belongsToRepo(agent.worktreePath!, check.root))) {
        return {
          ok: false,
          message: '该成员的工作树不属于当前房间绑定的 Git 仓库，已拒绝合入。',
        };
      }

      const mainDirty = await tryGit(check.root, ['status', '--porcelain']);
      if (mainDirty.ok && mainDirty.stdout.trim()) {
        return {
          ok: false,
          message: '主仓库工作区有未提交改动，为防止冲突已暂停合入，请先清理或暂存主仓库改动。',
        };
      }

      const baseBranchExists = await tryGit(check.root, [
        'rev-parse',
        '--verify',
        `refs/heads/${room.baseBranch}`,
      ]);
      if (!baseBranchExists.ok) {
        return {
          ok: false,
          message: `主仓库不存在目标分支 ${room.baseBranch}，无法合入。`,
        };
      }
      const beforeBaseSha = baseBranchExists.stdout.trim();

      const currentBranchRes = await tryGit(check.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      const originalBranch = currentBranchRes.ok ? currentBranchRes.stdout.trim() : '';
      if (!originalBranch || originalBranch === 'HEAD') {
        return {
          ok: false,
          message: `主仓库当前处于游离 HEAD（detached HEAD）状态，无法合入 ${room.baseBranch}。请先在主仓库切回 ${room.baseBranch} 后再重试。`,
        };
      }

      const autoCommit = options?.autoCommitDirty !== false;
      const dirtyCheck = await tryGit(agent.worktreePath!, ['status', '--porcelain']);
      if (dirtyCheck.ok && dirtyCheck.stdout.trim()) {
        if (!autoCommit) {
          return { ok: false, message: 'Agent Worktree 内存在未提交修改，请先提交或勾选自动提交。' };
        }
        await runGit(agent.worktreePath!, ['add', '-A']);
        await runGit(agent.worktreePath!, [
          'commit',
          '-m',
          options?.commitMessage || `feat(${agent.name}): apply changes from Ukihashi room`,
        ]);
      }

      const switchedBranch = originalBranch !== room.baseBranch;

      if (switchedBranch) {
        await runGit(check.root, ['checkout', room.baseBranch]);
      }

      const activeBranchCheck = await tryGit(check.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      if (!activeBranchCheck.ok || activeBranchCheck.stdout.trim() !== room.baseBranch) {
        if (switchedBranch) {
          await tryGit(check.root, ['checkout', originalBranch]);
        }
        return {
          ok: false,
          message: `未能切换到目标分支 ${room.baseBranch}，已取消合入。`,
        };
      }

      let hadNewChanges = true;
      try {
        const strategy = options?.strategy ?? 'squash';
        if (strategy === 'squash') {
          const mergeRes = await tryGit(check.root, ['merge', '--squash', agent.branchName!]);
          if (!mergeRes.ok) {
            const conflicted = await this.listConflictedFiles(check.root);
            await tryGit(check.root, ['merge', '--abort']);
            await tryGit(check.root, ['reset', '--hard', 'HEAD']);
            return {
              ok: false,
              message: `合入发生冲突 (${conflicted.join(', ') || mergeRes.stderr})，已自动回滚保持主仓库干净。`,
              conflicts: conflicted,
            };
          }
          const staged = await tryGit(check.root, ['diff', '--cached', '--name-only']);
          if (!staged.stdout.trim()) {
            hadNewChanges = false;
          } else {
            await runGit(check.root, [
              'commit',
              '-m',
              options?.commitMessage || `merge(${agent.name}): squash ${agent.branchName}`,
            ]);
          }
        } else {
          const mergeRes = await tryGit(check.root, [
            'merge',
            '--no-ff',
            agent.branchName!,
            '-m',
            options?.commitMessage || `merge(${agent.name}): ${agent.branchName}`,
          ]);
          if (!mergeRes.ok) {
            const conflicted = await this.listConflictedFiles(check.root);
            await tryGit(check.root, ['merge', '--abort']);
            return {
              ok: false,
              message: `合入发生冲突 (${conflicted.join(', ') || mergeRes.stderr})，已自动取消合入。`,
              conflicts: conflicted,
            };
          }
        }
      } finally {
        if (switchedBranch) {
          await tryGit(check.root, ['checkout', originalBranch]);
        }
      }

      if (!hadNewChanges) {
        return { ok: true, message: `${agent.branchName} 没有相对于 ${room.baseBranch} 的新改动。` };
      }

      const afterBaseRes = await tryGit(check.root, [
        'rev-parse',
        '--verify',
        `refs/heads/${room.baseBranch}`,
      ]);
      const afterBaseSha = afterBaseRes.ok ? afterBaseRes.stdout.trim() : '';
      if (!afterBaseSha || afterBaseSha === beforeBaseSha) {
        return {
          ok: false,
          message: `合入后目标分支 ${room.baseBranch} 提交号未更新，请检查主仓库分支状态。`,
        };
      }

      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return { ok: true, message: `已成功将 ${agent.name} (${agent.branchName}) 合入 ${room.baseBranch}。` };
    });
  }

  private async listConflictedFiles(repoRoot: string): Promise<string[]> {
    const res = await tryGit(repoRoot, ['diff', '--name-only', '--diff-filter=U']);
    return res.ok ? res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
  }

  async checkWorktreeRemoval(room: Room, agent: AgentProfile): Promise<WorktreeRemovalCheck> {
    const exists = Boolean(agent.worktreePath && fs.existsSync(agent.worktreePath));
    if (!exists || !agent.worktreePath) {
      return {
        exists: false,
        dirtyFiles: [],
        aheadCount: 0,
        branchName: agent.branchName,
      };
    }

    const statusRes = await tryGit(agent.worktreePath, [
      '-c',
      'core.quotepath=false',
      'status',
      '--porcelain',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=none',
    ]);
    const dirtyFiles: string[] = [];
    if (statusRes.ok && statusRes.stdout) {
      const tokens = statusRes.stdout.split('\0').filter(Boolean);
      for (let i = 0; i < tokens.length; i++) {
        const entry = tokens[i];
        const statusCode = entry.slice(0, 2);
        const filePath = entry.slice(3);
        if (filePath) dirtyFiles.push(filePath);
        // Renamed/copied entries emit an extra NUL-terminated original path token in -z mode
        if ((statusCode.includes('R') || statusCode.includes('C')) && i + 1 < tokens.length) {
          i += 1;
        }
      }
    }

    let aheadCount = 0;
    if (room.repoPath && agent.branchName) {
      const aheadRes = await tryGit(room.repoPath, [
        'rev-list',
        '--count',
        `${room.baseBranch}..${agent.branchName}`,
      ]);
      aheadCount = aheadRes.ok ? Number.parseInt(aheadRes.stdout.trim(), 10) || 0 : 0;
    }

    return {
      exists: true,
      dirtyFiles,
      aheadCount,
      branchName: agent.branchName,
    };
  }

  async removeWorktree(room: Room, agent: AgentProfile, deleteBranch = false): Promise<void> {
    if (room.repoPath) {
      await this.runRepoLocked(room.repoPath, async () => {
        if (agent.worktreePath && fs.existsSync(agent.worktreePath)) {
          await tryGit(room.repoPath!, ['worktree', 'remove', '--force', agent.worktreePath]);
          await tryGit(room.repoPath!, ['worktree', 'prune']);
        }
        if (deleteBranch && agent.branchName) {
          await tryGit(room.repoPath!, ['branch', '-D', agent.branchName]);
        }
      });
    }
    this.store.updateAgent(agent.id, { worktreePath: null, branchName: null });
    const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
    this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
  }

  async removeRoomWorktrees(room: Room, agents: AgentProfile[], deleteBranches = false): Promise<void> {
    if (!room.repoPath) return;
    await this.runRepoLocked(room.repoPath, async () => {
      for (const agent of agents) {
        if (agent.worktreePath && fs.existsSync(agent.worktreePath)) {
          await tryGit(room.repoPath!, ['worktree', 'remove', '--force', agent.worktreePath]);
        }
        if (deleteBranches && agent.branchName) {
          await tryGit(room.repoPath!, ['branch', '-D', agent.branchName]);
        }
      }
      await tryGit(room.repoPath!, ['worktree', 'prune']);
    });
  }
}
