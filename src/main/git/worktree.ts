import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AgentProfile,
  ConflictNotice,
  DiffFileSummary,
  GitBranchInfo,
  PullRequestResult,
  Room,
  StructuredDiffFile,
  UkihashiEvent,
  WorktreeDiffBundle,
  WorktreeInfo,
  WorktreeRecord,
  WorktreeRemovalCheck,
} from '../../shared/types';
import type { UkihashiStore } from '../db/store';

const execFileAsync = promisify(execFile);

export type WorktreeTarget = AgentProfile | WorktreeRecord | { worktreeId: string } | { agentId: string };

export interface CreateWorktreeInput {
  agentId?: string | null;
  taskId?: string | null;
  baseBranch?: string;
  branchName?: string;
  label?: string;
  activate?: boolean;
}

interface ResolvedWorktreeTarget {
  record: WorktreeRecord | null;
  agent: AgentProfile | null;
  worktreeId: string | null;
  agentId: string;
  displayName: string;
  worktreePath: string | null;
  branchName: string | null;
  baseBranch: string;
}

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned) return cleaned;
  return Buffer.from(input, 'utf8').toString('hex').slice(0, 10);
}

function isSafeRefInput(ref: string): boolean {
  const trimmed = ref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('-')) return false;
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(trimmed)) return false;
  if (trimmed.includes('..') || trimmed.includes('@{')) return false;
  return true;
}

function stripRemotePrefix(branch: string): string {
  const trimmed = branch.trim();
  const match = trimmed.match(/^remotes\/[^/]+\/(.+)$/);
  if (match) return match[1];
  if (trimmed.startsWith('origin/')) return trimmed.slice('origin/'.length);
  return trimmed;
}

function buildCompareUrl(remoteUrl: string, baseBranch: string, headBranch: string): string | null {
  const trimmed = remoteUrl.trim().replace(/\.git$/, '');
  const base = encodeURIComponent(stripRemotePrefix(baseBranch));
  const head = encodeURIComponent(headBranch);
  let httpsBase: string | null = null;
  const sshMatch = trimmed.match(/^git@([^:]+):(.+)$/);
  if (sshMatch) {
    httpsBase = `https://${sshMatch[1]}/${sshMatch[2]}`;
  } else if (/^https?:\/\//i.test(trimmed)) {
    httpsBase = trimmed.replace(/^(https?:\/\/)[^@/]+@/i, '$1');
  }
  if (!httpsBase) return null;
  if (/github\.com/i.test(httpsBase)) {
    return `${httpsBase}/compare/${base}...${head}?expand=1`;
  }
  if (/gitlab\./i.test(httpsBase)) {
    return `${httpsBase}/-/merge_requests/new?merge_request[source_branch]=${head}&merge_request[target_branch]=${base}`;
  }
  return `${httpsBase}/compare/${base}...${head}`;
}

export async function initializeProjectGit(dir: string): Promise<void> {
  const options = { cwd: dir, timeout: 15_000 };
  await execFileAsync('git', ['init'], options);
  // A task worktree needs a commit. An empty initial commit keeps project files out of staging.
  await execFileAsync('git', [
    '-c', 'user.name=Ukihashi', '-c', 'user.email=ukihashi@localhost',
    '-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '--only', '-m', 'Initialize project',
  ], options);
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

async function tryGh(cwd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync('gh', args, {
      cwd,
      maxBuffer: 4 * 1024 * 1024,
      timeout: 30_000,
    });
    return { ok: true, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' };
  }
}

function parsePorcelainZEntries(stdout: string): Array<{ statusCode: string; filePath: string }> {
  const entries: Array<{ statusCode: string; filePath: string }> = [];
  if (!stdout) return entries;
  const tokens = stdout.split('\0').filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    const statusCode = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (filePath) entries.push({ statusCode, filePath });
    if ((statusCode.includes('R') || statusCode.includes('C')) && i + 1 < tokens.length) {
      i += 1;
    }
  }
  return entries;
}

function isIgnorableOsJunkPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalized.split('/').pop() || normalized;
  return (
    base === '.DS_Store' ||
    base === 'Thumbs.db' ||
    base === 'Desktop.ini' ||
    base.startsWith('._')
  );
}

function filterMeaningfulDirtyFiles(stdout: string): {
  dirtyFiles: string[];
  ignoredOsFiles: string[];
} {
  const dirtyFiles: string[] = [];
  const ignoredOsFiles: string[] = [];
  for (const { statusCode, filePath } of parsePorcelainZEntries(stdout)) {
    // Only exempt *untracked* (`??`) OS metadata junk; tracked modifications always count.
    if (statusCode === '??' && isIgnorableOsJunkPath(filePath)) {
      ignoredOsFiles.push(filePath);
    } else {
      dirtyFiles.push(filePath);
    }
  }
  return { dirtyFiles, ignoredOsFiles };
}

function formatDirtyFileSummary(files: string[], maxShown = 5): string {
  if (files.length === 0) return '';
  const shown = files.slice(0, maxShown).join(', ');
  return files.length > maxShown ? `${shown} 等 ${files.length} 个文件` : shown;
}

function parsePorcelainZ(stdout: string): string[] {
  return parsePorcelainZEntries(stdout).map((e) => e.filePath);
}

function isBufferBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}

function isWorktreeRecord(target: WorktreeTarget): target is WorktreeRecord {
  return 'baseBranch' in target && 'roomId' in target && 'status' in target && !('provider' in target);
}

function isAgentProfile(target: WorktreeTarget): target is AgentProfile {
  return 'provider' in target && 'role' in target;
}

function isRunning(agent: AgentProfile): boolean {
  return ['working', 'thinking', 'waiting_approval'].includes(agent.status);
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

  resolveTarget(room: Room, target: WorktreeTarget): ResolvedWorktreeTarget {
    if (isWorktreeRecord(target)) {
      const agent = target.agentId ? this.store.getAgent(target.agentId) : null;
      return {
        record: target,
        agent,
        worktreeId: target.id,
        agentId: agent?.id ?? target.agentId ?? '',
        displayName: target.label || agent?.name || target.branchName || 'Worktree',
        worktreePath: target.worktreePath || null,
        branchName: target.branchName || null,
        baseBranch: target.baseBranch || room.baseBranch,
      };
    }

    if ('worktreeId' in target) {
      const rec = this.store.getWorktree(target.worktreeId);
      if (rec && rec.roomId === room.id) {
        return this.resolveTarget(room, rec);
      }
      // Also allow passing agent_placeholder:<agentId>
      if (target.worktreeId.startsWith('placeholder:')) {
        const agId = target.worktreeId.slice('placeholder:'.length);
        const ag = this.store.getAgent(agId);
        if (ag && ag.roomId === room.id) {
          return this.resolveTarget(room, ag);
        }
      }
      return {
        record: null,
        agent: null,
        worktreeId: null,
        agentId: '',
        displayName: '',
        worktreePath: null,
        branchName: null,
        baseBranch: room.baseBranch,
      };
    }

    const agent = isAgentProfile(target)
      ? (this.store.getAgent(target.id) ?? target)
      : this.store.getAgent(target.agentId);

    if (!agent) {
      return {
        record: null,
        agent: null,
        worktreeId: null,
        agentId: '',
        displayName: '',
        worktreePath: null,
        branchName: null,
        baseBranch: room.baseBranch,
      };
    }

    let record: WorktreeRecord | null = null;
    if (agent.activeWorktreeId) {
      const candidate = this.store.getWorktree(agent.activeWorktreeId);
      if (candidate && candidate.roomId === room.id && candidate.status !== 'archived') {
        record = candidate;
      }
    }
    if (!record && agent.worktreePath) {
      const byPath = this.store.findWorktreeByPath(room.id, agent.worktreePath);
      if (byPath && byPath.status !== 'archived') {
        record = byPath;
      }
    }

    return {
      record,
      agent,
      worktreeId: record?.id ?? null,
      agentId: agent.id,
      displayName: agent.name,
      worktreePath: agent.worktreePath ?? record?.worktreePath ?? null,
      branchName: agent.branchName ?? record?.branchName ?? null,
      baseBranch: record?.baseBranch || room.baseBranch,
    };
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

  async listBranches(repoPath: string): Promise<GitBranchInfo[]> {
    const check = await this.validateGitRepo(repoPath);
    if (!check.valid) return [];

    const headRes = await tryGit(check.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const currentHead = headRes.ok ? headRes.stdout.trim() : '';

    const originHeadRes = await tryGit(check.root, [
      'symbolic-ref',
      '--quiet',
      '--short',
      'refs/remotes/origin/HEAD',
    ]);
    const originDefault = originHeadRes.ok ? stripRemotePrefix(originHeadRes.stdout.trim()) : '';

    const refRes = await tryGit(check.root, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname)%09%(refname:short)%09%(objectname:short)%09%(committerdate:iso-strict)',
      'refs/heads',
      'refs/remotes',
    ]);
    if (!refRes.ok || !refRes.stdout.trim()) return [];

    const locals: GitBranchInfo[] = [];
    const remotes: GitBranchInfo[] = [];

    for (const line of refRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [fullRef, shortName, commitSha, updatedAt] = line.split('\t');
      if (!fullRef || !shortName) continue;
      if (fullRef.endsWith('/HEAD') || shortName.endsWith('/HEAD')) continue;

      const isLocal = fullRef.startsWith('refs/heads/');
      const isDefault = isLocal
        ? originDefault
          ? shortName === originDefault
          : shortName === 'main' || shortName === 'master'
        : false;
      const info: GitBranchInfo = {
        name: shortName,
        kind: isLocal ? 'local' : 'remote',
        isCurrent: isLocal && shortName === currentHead,
        isDefault,
        commitSha: commitSha ?? '',
        updatedAt: updatedAt ?? '',
      };
      if (isLocal) {
        locals.push(info);
      } else {
        remotes.push(info);
      }
    }

    locals.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    return [...locals, ...remotes];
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

  // Adapted from Alma's mergesToNothing (see THIRD_PARTY_NOTICES.md). Never
  // use this presentation hint to delete a branch or relax merge safeguards.
  private readonly diffBases = new Map<string, string>();

  private async resolveDiffBaseRef(cwd: string, base: string, source = 'HEAD'): Promise<string> {
    const refs = await tryGit(cwd, ['rev-parse', '--revs-only', '--end-of-options', base, source, base + '^{tree}']);
    const [target, head, tree] = refs.stdout.trim().split(/\s+/);
    if (!refs.ok || !target || !head || !tree) return base;
    const key = cwd + ':' + target + ':' + head;
    const cached = this.diffBases.get(key);
    if (cached) return cached;

    const mb = await tryGit(cwd, ['merge-base', target, head]);
    if (!mb.ok || !mb.stdout.trim()) return base;
    const common = mb.stdout.trim();
    const integrated = async (commit: string) => {
      const result = await tryGit(cwd, ['merge-tree', '--write-tree', target, commit]);
      return result.ok && result.stdout.trim() === tree;
    };
    let ref = common;
    if (head !== common && await integrated(head)) {
      ref = 'HEAD';
    } else if (common !== head && common !== target) {
      // A reused branch may contain a squashed prefix followed by new commits.
      // Probe first-parent history logarithmically. Only advance to a commit
      // whose entire merge is proven to leave the target unchanged.
      const log = await tryGit(cwd, ['rev-list', '--first-parent', '--reverse', common + '..' + head]);
      const commits = log.ok ? log.stdout.trim().split(/\s+/) : [];
      let lo = 0, hi = commits.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (await integrated(commits[mid])) {
          ref = commits[mid];
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
    }
    if (this.diffBases.size >= 256) this.diffBases.clear();
    this.diffBases.set(key, ref);
    return ref;
  }

  private async listCheckedOutBranches(repoRoot: string): Promise<Set<string>> {
    const res = await tryGit(repoRoot, ['worktree', 'list', '--porcelain']);
    const branches = new Set<string>();
    if (!res.ok) return branches;
    for (const line of res.stdout.split(/\r?\n/)) {
      if (line.startsWith('branch refs/heads/')) {
        branches.add(line.slice('branch refs/heads/'.length).trim());
      }
    }
    return branches;
  }

  private async computeDiffFileSummaries(
    worktreePath: string,
    baseBranch: string,
    knownBase?: string
  ): Promise<DiffFileSummary[]> {
    if (!worktreePath || !fs.existsSync(worktreePath)) return [];
    const fileMap = new Map<string, DiffFileSummary>();
    const diffBaseRef = knownBase ?? await this.resolveDiffBaseRef(worktreePath, baseBranch);

    const nameStatus = await tryGit(worktreePath, [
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

    const numstat = await tryGit(worktreePath, [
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

    const untracked = await tryGit(worktreePath, [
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
        const abs = path.join(worktreePath, relPath);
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

    return Array.from(fileMap.values()).sort((a, b) => a.path.localeCompare(b.path));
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
   * Startup self-healing for legacy/upgraded databases: clears any agent/worktree record
   * that no longer belongs to its room's current repoPath (without deleting files on disk).
   */
  async reconcileAllRooms(): Promise<void> {
    for (const room of this.store.listRooms()) {
      const agents = this.store.listAgents(room.id);
      const records = this.store.listWorktrees(room.id);
      for (const agent of agents) {
        const record = records.find(r => r.id === agent.activeWorktreeId || r.worktreePath === agent.worktreePath);
        if (record?.agentId && record.agentId !== agent.id) {
          this.store.updateAgent(agent.id, { activeWorktreeId: null, worktreePath: null, branchName: null, sessionId: null });
        }
      }
      const hasStaleAgent = agents.some(
        (a) => Boolean(a.worktreePath) && !this.isWorktreeValidForRoomSync(room, a.worktreePath)
      );
      const hasStaleRecord = records.some(
        (w) => Boolean(w.worktreePath) && !this.isWorktreeValidForRoomSync(room, w.worktreePath)
      );
      if (hasStaleAgent || hasStaleRecord) {
        await this.reconcileRoomAgentsForRepo(room);
      }
    }
  }

  /**
   * Reconcile every agent & worktree record whenever a room rebinds to a different repo
   * or detaches from its repo. Preserves old worktree directories on disk so uncommitted
   * work in the previous repo is never lost.
   */
  async reconcileRoomAgentsForRepo(room: Room): Promise<void> {
    const agents = this.store.listAgents(room.id);
    const records = this.store.listWorktrees(room.id);
    if (!room.repoPath) {
      let changed = false;
      for (const rec of records) {
        this.store.updateWorktreeRecord(rec.id, { status: 'archived' });
      }
      for (const agent of agents) {
        if (agent.worktreePath !== null || agent.branchName !== null || agent.activeWorktreeId !== null) {
          this.store.updateAgent(agent.id, {
            worktreePath: null,
            branchName: null,
            activeWorktreeId: null,
          });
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

    for (const rec of records) {
      const matchesNewRepo =
        check.valid && Boolean(rec.worktreePath) && (await this.belongsToRepo(rec.worktreePath, check.root));
      if (!matchesNewRepo) {
        this.store.updateWorktreeRecord(rec.id, { status: 'archived' });
      }
    }

    for (const agent of agents) {
      if (agent.worktreePath || agent.activeWorktreeId) {
        const matchesNewRepo =
          check.valid &&
          Boolean(agent.worktreePath) &&
          (await this.belongsToRepo(agent.worktreePath!, check.root));
        if (!matchesNewRepo) {
          this.store.updateAgent(agent.id, {
            worktreePath: null,
            branchName: null,
            activeWorktreeId: null,
          });
          changed = true;
        }
      }
    }

    if (check.valid && room.autoWorktree) {
      for (const freshAgent of this.store.listAgents(room.id)) {
        if (freshAgent.isRemote || freshAgent.existingSession) continue;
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

  async ensureWorktree(
    room: Room,
    agent: AgentProfile,
    options?: { baseBranch?: string }
  ): Promise<AgentProfile> {
    const freshAgent = this.store.getAgent(agent.id) ?? agent;
    // The external GUI owns its original directory. Refresh and reconciliation
    // must never create a branch, initialize a repository or move its files.
    if (freshAgent.existingSession) return freshAgent;
    if (!room.repoPath) {
      if (
        freshAgent.worktreePath !== null ||
        freshAgent.branchName !== null ||
        freshAgent.activeWorktreeId !== null
      ) {
        return this.store.updateAgent(freshAgent.id, {
          worktreePath: null,
          branchName: null,
          activeWorktreeId: null,
        })!;
      }
      return freshAgent;
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      throw new Error(check.error ?? '无效的 Git 仓库');
    }

    const baseBranch = (options?.baseBranch || room.baseBranch || check.baseBranch || 'main').trim();
    if (!isSafeRefInput(baseBranch)) {
      throw new Error(`无效的基准分支名：${baseBranch}`);
    }

    return this.runRepoLocked(check.root, async () => {
      await this.ensureGitExclude(check.root);
      const freshAgent = this.store.getAgent(agent.id);
      if (!freshAgent) throw new Error('找不到目标成员');

      const roomSlug = slugify(room.id.replace(/^room_/, ''));
      const agentSlug = slugify(freshAgent.name);

      // Prefer reusing activeWorktreeId record if valid on disk for this repo
      const existingRec = freshAgent.activeWorktreeId
        ? this.store.getWorktree(freshAgent.activeWorktreeId)
        : null;
      const canReuseActiveRecord =
        Boolean(
          existingRec &&
            existingRec.roomId === room.id && existingRec.agentId === agent.id &&
            existingRec.status !== 'archived' &&
            existingRec.worktreePath &&
            fs.existsSync(existingRec.worktreePath)
        ) && (await this.belongsToRepo(existingRec!.worktreePath, check.root));

      if (canReuseActiveRecord && existingRec) {
        if (
          freshAgent.worktreePath !== existingRec.worktreePath ||
          freshAgent.branchName !== existingRec.branchName
        ) {
          return this.store.updateAgent(freshAgent.id, {
            activeWorktreeId: existingRec.id,
            worktreePath: existingRec.worktreePath,
            branchName: existingRec.branchName,
          })!;
        }
        return freshAgent;
      }

      const pathOwner = freshAgent.worktreePath && this.store.findWorktreeByPath(room.id, freshAgent.worktreePath)?.agentId;
      const reuse = freshAgent.worktreePath && (!pathOwner || pathOwner === agent.id) &&
        fs.existsSync(freshAgent.worktreePath) && await this.belongsToRepo(freshAgent.worktreePath, check.root);
      const baseDir = path.join(check.root, '.ukihashi', 'worktrees', roomSlug);
      let suffix = agentSlug;
      let worktreePath = reuse ? freshAgent.worktreePath! : path.join(baseDir, suffix);
      let index = 1;
      let owner = this.store.findWorktreeByPath(room.id, worktreePath)?.agentId;
      while (owner && owner !== agent.id) {
        suffix = `${agentSlug}-${++index}`;
        worktreePath = path.join(baseDir, suffix);
        owner = this.store.findWorktreeByPath(room.id, worktreePath)?.agentId;
      }
      const branchName = reuse && freshAgent.branchName ? freshAgent.branchName : `ukihashi/${roomSlug}/${suffix}`;

      if (!fs.existsSync(worktreePath)) {
        fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
        await tryGit(check.root, ['worktree', 'prune']);
        const branchExists = await tryGit(check.root, ['rev-parse', '--verify', `refs/heads/${branchName}`]);
        if (branchExists.ok) {
          await runGit(check.root, ['worktree', 'add', worktreePath, branchName]);
        } else {
          const baseRef = await tryGit(check.root, ['rev-parse', '--verify', `${baseBranch}^{commit}`]);
          if (!baseRef.ok) {
            throw new Error(
              `Git 仓库尚无有效基线提交（分支 ${baseBranch} 尚无首个 commit），无法创建隔离 Worktree；请先提交一次初始 commit 或在房间设置中关闭自动 Worktree 隔离。`
            );
          }
          await runGit(check.root, ['worktree', 'add', '-b', branchName, worktreePath, baseBranch]);
        }
      }

      let record = this.store.findWorktreeByPath(room.id, worktreePath);
      if (record) {
        record = this.store.updateWorktreeRecord(record.id, {
          agentId: freshAgent.id,
          branchName,
          status: 'active',
          sessionId: record.sessionId ?? freshAgent.sessionId,
        })!;
      } else {
        record = this.store.createWorktreeRecord({
          roomId: room.id,
          agentId: freshAgent.id,
          label: freshAgent.name,
          baseBranch,
          branchName,
          worktreePath,
          sessionId: freshAgent.sessionId,
          status: 'active',
        });
      }

      const updated = this.store.updateAgent(freshAgent.id, {
        activeWorktreeId: record.id,
        worktreePath,
        branchName,
      })!;
      return updated;
    });
  }

  async createWorktree(room: Room, input: CreateWorktreeInput): Promise<WorktreeRecord> {
    if (!room.repoPath) {
      throw new Error('当前房间尚未绑定 Git 仓库');
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      throw new Error(check.error ?? '无效的 Git 仓库');
    }

    const baseBranch = (input.baseBranch?.trim() || room.baseBranch || check.baseBranch || 'main').trim();
    if (!isSafeRefInput(baseBranch)) {
      throw new Error(`无效的基准分支：${baseBranch}`);
    }

    const agent = input.agentId ? this.store.getAgent(input.agentId) : null;
    if (input.agentId && (!agent || agent.roomId !== room.id)) {
      throw new Error('找不到目标成员');
    }
    if (agent?.existingSession) throw new Error('已有会话保留原工作目录，无法分配隔离分支。');
    if (agent?.isRemote) {
      throw new Error('远端跨机成员不支持在宿主机创建本地 Worktree');
    }

    const task = input.taskId ? this.store.getTask(input.taskId) : null;
    if (input.taskId && (!task || task.roomId !== room.id)) {
      throw new Error('找不到目标任务');
    }

    if (task?.assignedAgentId && this.store.getAgent(task.assignedAgentId)?.existingSession) {
      throw new Error('该任务由已有会话处理，无法绑定隔离分支。');
    }
    const wantsActivate = Boolean(agent && input.activate !== false);
    if (
      wantsActivate &&
      agent &&
      input.activate === true &&
      (agent.status === 'working' || agent.status === 'thinking')
    ) {
      throw new Error(`${agent.name} 正在执行中，请先停止当前回合再切换分支`);
    }

    const record = await this.runRepoLocked(check.root, async () => {
      await this.ensureGitExclude(check.root);
      await tryGit(check.root, ['worktree', 'prune']);

      const baseCommit = await tryGit(check.root, ['rev-parse', '--verify', `${baseBranch}^{commit}`]);
      if (!baseCommit.ok) {
        throw new Error(`基准分支 ${baseBranch} 不存在或尚无提交`);
      }

      const roomSlug = slugify(room.id.replace(/^room_/, ''));
      const rawCustomBranch = (input.branchName ?? '').trim();
      let branchName = '';

      if (rawCustomBranch) {
        if (!isSafeRefInput(rawCustomBranch)) {
          throw new Error(`分支名包含非法字符：${rawCustomBranch}`);
        }
        const refValid = await tryGit(check.root, ['check-ref-format', '--branch', rawCustomBranch]);
        if (!refValid.ok) {
          throw new Error(`分支名格式无效：${rawCustomBranch}`);
        }
        branchName = rawCustomBranch;
      } else {
        const seed =
          input.label?.trim() ||
          task?.title?.trim() ||
          agent?.name?.trim() ||
          `wt-${crypto.randomBytes(2).toString('hex')}`;
        const baseSlug = slugify(seed).slice(0, 36);
        let candidate = `ukihashi/${roomSlug}/${baseSlug}`;
        const checkedOut = await this.listCheckedOutBranches(check.root);
        let suffix = 2;
        while (
          checkedOut.has(candidate) ||
          this.store.findWorktreeByBranch(room.id, candidate) ||
          (await tryGit(check.root, ['rev-parse', '--verify', `refs/heads/${candidate}`])).ok
        ) {
          candidate = `ukihashi/${roomSlug}/${baseSlug}-${suffix}`;
          suffix += 1;
          if (suffix > 50) {
            candidate = `ukihashi/${roomSlug}/${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
            break;
          }
        }
        branchName = candidate;
      }

      const checkedOut = await this.listCheckedOutBranches(check.root);
      if (checkedOut.has(branchName)) {
        throw new Error(`分支 ${branchName} 已被其他 Worktree 检出`);
      }

      const dirBase = slugify(branchName.replace(/^ukihashi\/[^/]+\//, '').replace(/\//g, '-')).slice(0, 48);
      let worktreePath = path.join(check.root, '.ukihashi', 'worktrees', roomSlug, dirBase || 'branch');
      let dirIdx = 2;
      while (fs.existsSync(worktreePath)) {
        worktreePath = path.join(check.root, '.ukihashi', 'worktrees', roomSlug, `${dirBase || 'branch'}-${dirIdx}`);
        dirIdx += 1;
      }

      fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
      const localBranchExists = await tryGit(check.root, ['rev-parse', '--verify', `refs/heads/${branchName}`]);
      if (localBranchExists.ok) {
        await runGit(check.root, ['worktree', 'add', worktreePath, branchName]);
      } else {
        await runGit(check.root, ['worktree', 'add', '-b', branchName, worktreePath, baseBranch]);
      }

      const label =
        input.label?.trim() ||
        task?.title?.trim() ||
        (agent ? `${agent.name} · ${branchName.split('/').pop()}` : branchName);

      return this.store.createWorktreeRecord({
        roomId: room.id,
        agentId: agent?.id ?? null,
        taskId: task?.id ?? null,
        label,
        baseBranch,
        branchName,
        worktreePath,
        sessionId: null,
        status: 'active',
      });
    });

    if (task) {
      this.store.updateTask(task.id, {
        worktreeId: record.id,
        worktreeBranch: record.branchName,
        baseBranch: record.baseBranch,
        ...(agent && !task.assignedAgentId ? { assignedAgentId: agent.id } : {}),
      });
      this.emitEvent({ type: 'task:updated', roomId: room.id, tasks: this.store.listTasks(room.id) });
    }

    const canAutoActivate =
      wantsActivate &&
      agent &&
      agent.status !== 'working' &&
      agent.status !== 'thinking';

    if (canAutoActivate && agent) {
      await this.switchAgentWorktree(room, agent.id, record.id);
    } else {
      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
    }

    return this.store.getWorktree(record.id) ?? record;
  }

  async isTaskWorktreeReady(room: Room, record: WorktreeRecord): Promise<boolean> {
    if (record.roomId !== room.id || record.status === 'archived' || !room.repoPath ||
        !await this.belongsToRepo(record.worktreePath, room.repoPath)) return false;
    const head = await tryGit(record.worktreePath, ['symbolic-ref', '--short', 'HEAD']);
    return head.ok && head.stdout.trim() === record.branchName;
  }

  getTransferableOwners(record: WorktreeRecord, nextAgentId: string): AgentProfile[] {
    const previous = this.store.listAgents(record.roomId).filter(agent => agent.id !== nextAgentId &&
      (agent.activeWorktreeId === record.id || agent.worktreePath === record.worktreePath));
    if (previous.some(isRunning)) throw new Error('工作树的原成员正在执行中，请先停止当前回合再转派');
    return previous;
  }

  async switchAgentWorktree(
    room: Room,
    agentId: string,
    worktreeId: string,
    externalWaitBoundary = false
  ): Promise<{ agent: AgentProfile; worktree: WorktreeRecord }> {
    const agent = this.store.getAgent(agentId);
    if (!agent || agent.roomId !== room.id) {
      throw new Error('找不到目标成员');
    }
    if (agent.existingSession) throw new Error('已有会话保留原工作目录，无法切换分支。');
    if (agent.isRemote) {
      throw new Error('远端跨机成员不支持切换本地 Worktree');
    }
    const canSwitchAtWait = externalWaitBoundary && agent.provider === 'mcp_external';
    if (!canSwitchAtWait && isRunning(agent)) {
      throw new Error(`${agent.name} 正在执行中，请先停止当前回合再切换分支`);
    }

    const target = this.store.getWorktree(worktreeId);
    if (!target || target.roomId !== room.id || target.status === 'archived') {
      throw new Error('找不到目标 Worktree');
    }
    if (!room.repoPath || !target.worktreePath || !fs.existsSync(target.worktreePath)) {
      throw new Error('目标 Worktree 目录不存在，请刷新或重新派生');
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid || !(await this.belongsToRepo(target.worktreePath, check.root))) {
      throw new Error('目标 Worktree 不属于当前房间绑定的 Git 仓库');
    }

    const { updatedTarget, updatedAgent } = await this.runRepoLocked(check.root, async () => {
      // Re-read ownership after the asynchronous repository validation. No await occurs inside the transfer.
      const liveAgent = this.store.getAgent(agentId);
      const liveTarget = this.store.getWorktree(worktreeId);
      if (!liveAgent || !liveTarget || liveTarget.status === 'archived' || liveTarget.worktreePath !== target.worktreePath) {
        throw new Error('成员或目标 Worktree 已变更，请刷新');
      }
      const priorUsers = this.getTransferableOwners(liveTarget, agentId);
      if (!canSwitchAtWait && isRunning(liveAgent)) throw new Error('成员正在执行中，请先停止当前回合再切换分支');

      return this.store.transaction(() => {
        if (liveAgent.activeWorktreeId && liveAgent.activeWorktreeId !== worktreeId) {
          const previous = this.store.getWorktree(liveAgent.activeWorktreeId);
          if (previous?.agentId === agentId) this.store.updateWorktreeRecord(previous.id, { sessionId: liveAgent.sessionId });
        }
        for (const other of priorUsers) {
          this.store.updateAgent(other.id, { activeWorktreeId: null, worktreePath: null, branchName: null, sessionId: null });
        }
        const updatedTarget = liveTarget.agentId === agentId ? liveTarget :
          this.store.updateWorktreeRecord(worktreeId, { agentId, sessionId: null })!;
        const updatedAgent = this.store.updateAgent(agentId, {
          activeWorktreeId: worktreeId, worktreePath: updatedTarget.worktreePath,
          branchName: updatedTarget.branchName, sessionId: updatedTarget.sessionId,
        })!;
        return { updatedTarget, updatedAgent };
      });
    });

    const agents = this.store.listAgents(room.id);
    this.emitEvent({ type: 'agents:updated', roomId: room.id, agents });
    const worktrees = await this.inspectRoomWorktrees(room, agents);
    this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });

    return { agent: updatedAgent, worktree: updatedTarget };
  }

  private async reconcileLegacyWorktreeBindings(room: Room, repoRoot: string): Promise<void> {
    // Ensure any legacy agent holding a direct worktreePath is reflected in worktrees table
    for (const agent of this.store.listAgents(room.id)) {
      if (agent.isRemote || !agent.worktreePath) continue;
      if (agent.activeWorktreeId && this.store.getWorktree(agent.activeWorktreeId)) continue;
      const existing = this.store.findWorktreeByPath(room.id, agent.worktreePath);
      if (existing?.agentId && existing.agentId !== agent.id) continue;
      if (existing) {
        if (existing.status === 'archived' && (await this.belongsToRepo(agent.worktreePath, repoRoot))) {
          this.store.updateWorktreeRecord(existing.id, { status: 'active', agentId: agent.id });
        }
        this.store.updateAgent(agent.id, { activeWorktreeId: existing.id });
      } else if (fs.existsSync(agent.worktreePath) && (await this.belongsToRepo(agent.worktreePath, repoRoot))) {
        const created = this.store.createWorktreeRecord({
          roomId: room.id,
          agentId: agent.id,
          label: agent.name,
          baseBranch: room.baseBranch,
          branchName: agent.branchName || '',
          worktreePath: agent.worktreePath,
          sessionId: agent.sessionId,
          status: 'active',
        });
        this.store.updateAgent(agent.id, { activeWorktreeId: created.id });
      }
    }
  }

  async inspectRoomWorktrees(
    room: Room, agents: AgentProfile[], options: { readOnly?: boolean } = {}
  ): Promise<WorktreeInfo[]> {
    if (!room.repoPath) return [];
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) return [];

    const agentById = new Map(agents.map((a) => [a.id, a]));

    if (!options.readOnly) await this.reconcileLegacyWorktreeBindings(room, check.root);

    const freshAgents = this.store.listAgents(room.id);
    for (const fa of freshAgents) agentById.set(fa.id, fa);

    const records = this.store.listWorktrees(room.id);
    const coveredAgentIds = new Set<string>();
    const infos: WorktreeInfo[] = [];
    const touchedFilesByWtId = new Map<string, Set<string>>();

    for (const rec of records) {
      const owner = rec.agentId ? agentById.get(rec.agentId) ?? null : null;
      if (owner) coveredAgentIds.add(owner.id);
      const baseBranch = rec.baseBranch || room.baseBranch;
      const isActiveForAgent = Boolean(owner && owner.activeWorktreeId === rec.id);
      const exists =
        Boolean(rec.worktreePath && fs.existsSync(rec.worktreePath)) &&
        (await this.belongsToRepo(rec.worktreePath, check.root));

      if (!exists || !rec.worktreePath) {
        infos.push({
          id: rec.id,
          agentId: owner?.id ?? rec.agentId ?? '',
          agentName: owner?.name ?? (rec.label || '未指派'),
          agentColor: owner?.color ?? '#64748B',
          label: rec.label,
          baseBranch,
          taskId: rec.taskId,
          sessionId: rec.sessionId,
          isActiveForAgent,
          status: rec.status,
          worktreePath: rec.worktreePath || null,
          branchName: rec.branchName || null,
          exists: false,
          aheadCount: 0,
          behindCount: 0,
          changedFiles: [],
          dirtyFiles: [],
          committedFiles: [],
          fileStats: [],
          totalAdditions: 0,
          totalDeletions: 0,
          diffStat: '',
          conflictsWith: [],
        });
        continue;
      }

      const statusRes = await tryGit(rec.worktreePath, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
        '--untracked-files=all',
      ]);
      const dirtyFiles = statusRes.ok ? parsePorcelainZ(statusRes.stdout) : [];

      const countsRes = rec.branchName
        ? await tryGit(check.root, [
            'rev-list',
            '--left-right',
            '--count',
            `${baseBranch}...${rec.branchName}`,
          ])
        : { ok: false, stdout: '0\t0', stderr: '' };
      let behindCount = 0;
      let aheadCount = 0;
      if (countsRes.ok) {
        const [left, right] = countsRes.stdout.trim().split(/\s+/);
        behindCount = Number.parseInt(left || '0', 10) || 0;
        aheadCount = Number.parseInt(right || '0', 10) || 0;
      }

      const diffBaseRef = await this.resolveDiffBaseRef(rec.worktreePath, baseBranch, rec.branchName || 'HEAD');
      const contentMerged = statusRes.ok && aheadCount > 0 && diffBaseRef === 'HEAD';
      const committedFilesRes =
        rec.branchName && aheadCount > 0 && !contentMerged
          ? await tryGit(check.root, [
              '-c',
              'core.quotepath=false',
              'diff',
              '--name-only',
              diffBaseRef, rec.branchName,
            ])
          : { ok: false, stdout: '', stderr: '' };
      const committedFiles = committedFilesRes.ok
        ? committedFilesRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        : [];

      const allFiles = Array.from(new Set([...committedFiles, ...dirtyFiles]));
      touchedFilesByWtId.set(rec.id, new Set(allFiles));

      const fileStats =
        allFiles.length > 0 ? await this.computeDiffFileSummaries(rec.worktreePath, baseBranch, diffBaseRef) : [];
      const totalAdditions = fileStats.reduce((sum, f) => sum + f.additions, 0);
      const totalDeletions = fileStats.reduce((sum, f) => sum + f.deletions, 0);

      const statRes = await tryGit(rec.worktreePath, ['diff', '--stat', diffBaseRef]);
      const trackedStat = statRes.ok ? statRes.stdout.trim() : '';
      const untrackedStats = fileStats.filter((f) => f.status === 'untracked');
      let diffStat = trackedStat;
      if (untrackedStats.length > 0) {
        const untrackedLines = untrackedStats.map((f) =>
          f.isBinary
            ? ` ${f.path} | Bin (untracked)`
            : ` ${f.path} | +${f.additions} (untracked)`
        );
        const untrackedAdditions = untrackedStats.reduce((sum, f) => sum + f.additions, 0);
        const untrackedSummary = ` ${untrackedStats.length} untracked file${untrackedStats.length === 1 ? '' : 's'} (+${untrackedAdditions} lines)`;
        diffStat = [trackedStat, ...untrackedLines, untrackedSummary].filter(Boolean).join('\n');
      }

      infos.push({
        id: rec.id,
        agentId: owner?.id ?? rec.agentId ?? '',
        agentName: owner?.name ?? (rec.label || '未指派'),
        agentColor: owner?.color ?? '#64748B',
        label: rec.label,
        baseBranch,
        taskId: rec.taskId,
        sessionId: owner && isActiveForAgent ? owner.sessionId : rec.sessionId,
        isActiveForAgent,
        status: rec.status,
        worktreePath: rec.worktreePath,
        branchName: rec.branchName || null,
        exists: true,
        aheadCount,
        behindCount,
        contentMerged,
        changedFiles: allFiles,
        dirtyFiles,
        committedFiles,
        fileStats,
        totalAdditions,
        totalDeletions,
        diffStat,
        conflictsWith: [],
      });
    }

    // Keep uninitialized placeholder entries for agents without any worktree record yet
    for (const agent of agents) {
      if (coveredAgentIds.has(agent.id)) continue;
      infos.push({
        id: `placeholder:${agent.id}`,
        agentId: agent.id,
        agentName: agent.name,
        agentColor: agent.color,
        label: agent.name,
        baseBranch: room.baseBranch,
        taskId: null,
        sessionId: agent.sessionId,
        isActiveForAgent: true,
        status: 'active',
        worktreePath: agent.worktreePath,
        branchName: agent.branchName,
        exists: false,
        aheadCount: 0,
        behindCount: 0,
        changedFiles: [],
        dirtyFiles: [],
        committedFiles: [],
        fileStats: [],
        totalAdditions: 0,
        totalDeletions: 0,
        diffStat: '',
        conflictsWith: [],
      });
    }

    // Pairwise overlap & merge-tree conflict check across all existing worktrees (including same-agent sibling trees)
    for (let i = 0; i < infos.length; i++) {
      for (let j = i + 1; j < infos.length; j++) {
        const a = infos[i];
        const b = infos[j];
        if (!a.exists || !b.exists) continue;
        if (a.worktreePath && b.worktreePath && path.resolve(a.worktreePath) === path.resolve(b.worktreePath)) {
          continue;
        }
        const filesA = touchedFilesByWtId.get(a.id);
        const filesB = touchedFilesByWtId.get(b.id);
        if (!filesA || !filesB) continue;

        const overlap = Array.from(filesA).filter((f) => filesB.has(f));
        if (overlap.length === 0) continue;

        let hasMergeConflict = false;
        if (!a.contentMerged && !b.contentMerged && a.branchName && b.branchName && a.aheadCount > 0 && b.aheadCount > 0) {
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

        const labelA =
          a.agentId && a.agentId === b.agentId && a.branchName
            ? `${a.agentName} (${a.branchName.split('/').pop()})`
            : a.agentName;
        const labelB =
          a.agentId && a.agentId === b.agentId && b.branchName
            ? `${b.agentName} (${b.branchName.split('/').pop()})`
            : b.agentName;

        const noticeForA: ConflictNotice = {
          otherWorktreeId: b.id,
          otherBranchName: b.branchName,
          otherAgentId: b.agentId,
          otherAgentName: labelB,
          files: overlap,
          hasMergeConflict,
        };
        const noticeForB: ConflictNotice = {
          otherWorktreeId: a.id,
          otherBranchName: a.branchName,
          otherAgentId: a.agentId,
          otherAgentName: labelA,
          files: overlap,
          hasMergeConflict,
        };
        a.conflictsWith.push(noticeForA);
        b.conflictsWith.push(noticeForB);
      }
    }

    return infos;
  }

  async listDiffFiles(room: Room, target: WorktreeTarget): Promise<WorktreeDiffBundle> {
    const resolved = this.resolveTarget(room, target);
    const empty: WorktreeDiffBundle = {
      worktreeId: resolved.worktreeId,
      agentId: resolved.agentId,
      agentName: resolved.displayName,
      branchName: resolved.branchName,
      baseBranch: resolved.baseBranch,
      files: [],
      totalAdditions: 0,
      totalDeletions: 0,
    };
    if (!resolved.worktreePath || !fs.existsSync(resolved.worktreePath)) {
      return empty;
    }

    const files = await this.computeDiffFileSummaries(resolved.worktreePath, resolved.baseBranch);
    return {
      ...empty,
      files,
      totalAdditions: files.reduce((sum, f) => sum + f.additions, 0),
      totalDeletions: files.reduce((sum, f) => sum + f.deletions, 0),
    };
  }

  async getFileDiff(room: Room, target: WorktreeTarget, filePath: string): Promise<StructuredDiffFile> {
    const resolved = this.resolveTarget(room, target);
    const bundle = await this.listDiffFiles(room, target);
    const meta: DiffFileSummary = bundle.files.find((f) => f.path === filePath) ?? {
      path: filePath,
      status: 'modified',
      additions: 0,
      deletions: 0,
      isBinary: false,
      tooLarge: false,
    };

    if (!resolved.worktreePath || !fs.existsSync(resolved.worktreePath)) {
      return { ...meta, patch: '' };
    }
    if (meta.isBinary || meta.tooLarge) {
      return { ...meta, patch: '' };
    }

    if (meta.status === 'untracked') {
      const abs = path.join(resolved.worktreePath, filePath);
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

    const diffBaseRef = await this.resolveDiffBaseRef(resolved.worktreePath, resolved.baseBranch);
    const res = await tryGit(resolved.worktreePath, [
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
    target: WorktreeTarget
  ): Promise<{ ok: boolean; message: string; conflicts?: string[] }> {
    const resolved = this.resolveTarget(room, target);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return { ok: false, message: '尚未初始化 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    return this.runRepoLocked(check.root, async () => {
      const dirty = await tryGit(resolved.worktreePath!, [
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

      const rebase = await tryGit(resolved.worktreePath!, ['rebase', resolved.baseBranch]);
      if (!rebase.ok) {
        const conflicted = await this.listConflictedFiles(resolved.worktreePath!);
        await tryGit(resolved.worktreePath!, ['rebase', '--abort']);
        return {
          ok: false,
          message: `Rebase 到 ${resolved.baseBranch} 发生冲突（${conflicted.join(', ') || rebase.stderr.trim()}），已自动回滚。`,
          conflicts: conflicted,
        };
      }

      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return {
        ok: true,
        message: `已将 ${resolved.displayName} (${resolved.branchName}) 同步至最新 ${resolved.baseBranch}。`,
      };
    });
  }

  async getDiff(room: Room, target: WorktreeTarget): Promise<string> {
    const resolved = this.resolveTarget(room, target);
    if (!resolved.worktreePath || !fs.existsSync(resolved.worktreePath)) {
      return '';
    }
    const diffBaseRef = await this.resolveDiffBaseRef(resolved.worktreePath, resolved.baseBranch);
    const committedAndWorking = await tryGit(resolved.worktreePath, ['diff', diffBaseRef]);
    const untracked = await tryGit(resolved.worktreePath, ['ls-files', '--others', '--exclude-standard']);
    const parts: string[] = [];
    if (committedAndWorking.ok && committedAndWorking.stdout.trim()) {
      parts.push(committedAndWorking.stdout.trim());
    }
    const untrackedList = untracked.ok
      ? untracked.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];
    for (const relPath of untrackedList.slice(0, 20)) {
      const abs = path.join(resolved.worktreePath, relPath);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile() && fs.statSync(abs).size < 64_000) {
        const content = fs.readFileSync(abs, 'utf8');
        parts.push(
          `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${content.split('\n').length} @@\n${content
            .split('\n')
            .map((l) => '+' + l)
            .join('\n')}`
        );
      }
    }
    return parts.join('\n\n');
  }

  async commitWorktree(
    room: Room,
    target: WorktreeTarget,
    commitMessage?: string
  ): Promise<{ ok: boolean; message: string; commitSha?: string }> {
    const resolved = this.resolveTarget(room, target);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return { ok: false, message: '尚未分配有效的 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    return this.runRepoLocked(check.root, async () => {
      if (!(await this.belongsToRepo(resolved.worktreePath!, check.root))) {
        return { ok: false, message: '该工作树不属于当前房间绑定的 Git 仓库。' };
      }
      const dirty = await tryGit(resolved.worktreePath!, ['status', '--porcelain']);
      if (!dirty.ok || !dirty.stdout.trim()) {
        return { ok: false, message: '工作区干净，没有可提交的改动。' };
      }
      const msg =
        commitMessage?.trim() || `feat(${resolved.displayName}): commit changes on ${resolved.branchName}`;
      await runGit(resolved.worktreePath!, ['add', '-A']);
      const commitRes = await tryGit(resolved.worktreePath!, ['commit', '-m', msg]);
      if (!commitRes.ok) {
        return { ok: false, message: `提交失败：${commitRes.stderr.trim() || commitRes.stdout.trim()}` };
      }
      const shaRes = await tryGit(resolved.worktreePath!, ['rev-parse', '--short', 'HEAD']);
      const commitSha = shaRes.ok ? shaRes.stdout.trim() : undefined;
      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return {
        ok: true,
        commitSha,
        message: `已在 ${resolved.branchName} 提交改动${commitSha ? ` (${commitSha})` : ''}。`,
      };
    });
  }

  async pushWorktree(
    room: Room,
    target: WorktreeTarget,
    options?: { autoCommitMessage?: string }
  ): Promise<{ ok: boolean; message: string; remoteUrl?: string }> {
    const resolved = this.resolveTarget(room, target);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return { ok: false, message: '尚未分配有效的 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    return this.runRepoLocked(check.root, async () => {
      if (!(await this.belongsToRepo(resolved.worktreePath!, check.root))) {
        return { ok: false, message: '该工作树不属于当前房间绑定的 Git 仓库。' };
      }
      const remoteRes = await tryGit(check.root, ['remote', 'get-url', 'origin']);
      if (!remoteRes.ok || !remoteRes.stdout.trim()) {
        return { ok: false, message: '主仓库尚未配置 origin 远程仓库，无法推送。' };
      }
      const remoteUrl = remoteRes.stdout.trim();

      if (options?.autoCommitMessage?.trim()) {
        const dirty = await tryGit(resolved.worktreePath!, ['status', '--porcelain']);
        if (dirty.ok && dirty.stdout.trim()) {
          await runGit(resolved.worktreePath!, ['add', '-A']);
          await runGit(resolved.worktreePath!, ['commit', '-m', options.autoCommitMessage.trim()]);
        }
      }

      const pushRes = await tryGit(resolved.worktreePath!, ['push', '-u', 'origin', resolved.branchName!]);
      if (!pushRes.ok) {
        return {
          ok: false,
          remoteUrl,
          message: `推送失败：${pushRes.stderr.trim() || pushRes.stdout.trim()}`,
        };
      }

      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return {
        ok: true,
        remoteUrl,
        message: `已推送分支 ${resolved.branchName} 到 origin。`,
      };
    });
  }

  async createPullRequest(
    room: Room,
    target: WorktreeTarget,
    input: { title?: string; body?: string; draft?: boolean } = {}
  ): Promise<PullRequestResult> {
    const resolved = this.resolveTarget(room, target);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return { ok: false, message: '尚未分配有效的 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    const remoteRes = await tryGit(check.root, ['remote', 'get-url', 'origin']);
    if (!remoteRes.ok || !remoteRes.stdout.trim()) {
      return { ok: false, message: '主仓库尚未配置 origin 远程仓库，无法创建 PR。' };
    }
    const remoteUrl = remoteRes.stdout.trim();
    const baseShort = stripRemotePrefix(resolved.baseBranch);
    const compareUrl = buildCompareUrl(remoteUrl, baseShort, resolved.branchName);

    // Ensure branch is pushed before opening PR
    const pushRes = await this.pushWorktree(room, target);
    if (!pushRes.ok) {
      return {
        ok: false,
        message: pushRes.message,
        url: compareUrl ?? undefined,
      };
    }

    const isGithub = /github\.com/i.test(remoteUrl);
    if (isGithub) {
      const auth = await tryGh(resolved.worktreePath, ['auth', 'status']);
      if (auth.ok) {
        const title = input.title?.trim() || `${resolved.displayName}: ${resolved.branchName}`;
        const body = input.body?.trim() || `Created from Ukihashi workspace (${resolved.branchName} → ${baseShort}).`;
        const args = [
          'pr',
          'create',
          '--base',
          baseShort,
          '--head',
          resolved.branchName,
          '--title',
          title,
          '--body',
          body,
        ];
        if (input.draft) args.push('--draft');
        const created = await tryGh(resolved.worktreePath, args);
        if (created.ok) {
          const urlMatch = created.stdout.match(/https?:\/\/\S+/);
          const prUrl = urlMatch ? urlMatch[0] : compareUrl ?? undefined;
          return {
            ok: true,
            mode: 'gh',
            ghAvailable: true,
            url: prUrl,
            message: prUrl ? `已创建 PR：${prUrl}` : '已通过 gh 创建 PR。',
          };
        }
        if (compareUrl) {
          return {
            ok: true,
            mode: 'compare_url',
            ghAvailable: true,
            url: compareUrl,
            message: `gh 创建 PR 未完成（${created.stderr.trim() || '请检查仓库权限'}），已生成浏览器 PR 链接。`,
          };
        }
        return {
          ok: false,
          ghAvailable: true,
          message: `gh 创建 PR 失败：${created.stderr.trim() || created.stdout.trim()}`,
        };
      }
    }

    if (compareUrl) {
      return {
        ok: true,
        mode: 'compare_url',
        ghAvailable: false,
        url: compareUrl,
        message: '已推送分支，请在浏览器中完成 PR 创建。',
      };
    }
    return {
      ok: false,
      ghAvailable: false,
      message: '已推送分支，但无法识别该远程仓库的 PR 链接格式。',
    };
  }

  async previewMergeWorktree(
    room: Room,
    target: WorktreeTarget
  ): Promise<{
    ok: boolean;
    canMergeCleanly: boolean;
    hasNewChanges: boolean;
    branchName: string | null;
    baseBranch: string;
    aheadCount: number;
    behindCount: number;
    dirtyFiles: string[];
    mainRepoDirty: boolean;
    mainRepoDirtyFiles: string[];
    conflicts: string[];
    message: string;
  }> {
    const resolved = this.resolveTarget(room, target);
    const targetBaseBranch = stripRemotePrefix(resolved.baseBranch);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return {
        ok: false,
        canMergeCleanly: false,
        hasNewChanges: false,
        branchName: resolved.branchName,
        baseBranch: targetBaseBranch,
        aheadCount: 0,
        behindCount: 0,
        dirtyFiles: [],
        mainRepoDirty: false,
        mainRepoDirtyFiles: [],
        conflicts: [],
        message: '该 Agent 尚未分配有效的 Git Worktree。',
      };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return {
        ok: false,
        canMergeCleanly: false,
        hasNewChanges: false,
        branchName: resolved.branchName,
        baseBranch: targetBaseBranch,
        aheadCount: 0,
        behindCount: 0,
        dirtyFiles: [],
        mainRepoDirty: false,
        mainRepoDirtyFiles: [],
        conflicts: [],
        message: check.error ?? '主仓库无效',
      };
    }
    if (!(await this.belongsToRepo(resolved.worktreePath, check.root))) {
      return {
        ok: false,
        canMergeCleanly: false,
        hasNewChanges: false,
        branchName: resolved.branchName,
        baseBranch: targetBaseBranch,
        aheadCount: 0,
        behindCount: 0,
        dirtyFiles: [],
        mainRepoDirty: false,
        mainRepoDirtyFiles: [],
        conflicts: [],
        message: '该成员的工作树不属于当前房间绑定的 Git 仓库。',
      };
    }

    const [mainDirtyRes, baseExistsRes, wtDirtyRes, countRes] = await Promise.all([
      tryGit(check.root, ['-c', 'core.quotepath=false', 'status', '--porcelain', '-z']),
      tryGit(check.root, ['rev-parse', '--verify', `refs/heads/${targetBaseBranch}`]),
      tryGit(resolved.worktreePath, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
      ]),
      tryGit(check.root, [
        'rev-list',
        '--left-right',
        '--count',
        `${targetBaseBranch}...${resolved.branchName}`,
      ]),
    ]);

    const mainRepoDirtyFiles = mainDirtyRes.ok
      ? filterMeaningfulDirtyFiles(mainDirtyRes.stdout).dirtyFiles
      : [];
    const mainRepoDirty = mainRepoDirtyFiles.length > 0;
    const dirtyFiles = wtDirtyRes.ok ? filterMeaningfulDirtyFiles(wtDirtyRes.stdout).dirtyFiles : [];
    let behindCount = 0;
    let aheadCount = 0;
    if (countRes.ok && countRes.stdout.trim()) {
      const [behindStr, aheadStr] = countRes.stdout.trim().split(/\s+/);
      behindCount = Number.parseInt(behindStr || '0', 10) || 0;
      aheadCount = Number.parseInt(aheadStr || '0', 10) || 0;
    }

    if (!baseExistsRes.ok) {
      return {
        ok: false,
        canMergeCleanly: false,
        hasNewChanges: aheadCount > 0 || dirtyFiles.length > 0,
        branchName: resolved.branchName,
        baseBranch: targetBaseBranch,
        aheadCount,
        behindCount,
        dirtyFiles,
        mainRepoDirty,
        mainRepoDirtyFiles,
        conflicts: [],
        message: `主仓库不存在本地目标分支 ${targetBaseBranch}。`,
      };
    }

    const hasNewChanges = dirtyFiles.length > 0 || (aheadCount > 0 &&
      (await this.resolveDiffBaseRef(check.root, targetBaseBranch, resolved.branchName)) !== 'HEAD');
    if (!hasNewChanges) {
      return {
        ok: true,
        canMergeCleanly: !mainRepoDirty,
        hasNewChanges: false,
        branchName: resolved.branchName,
        baseBranch: targetBaseBranch,
        aheadCount,
        behindCount,
        dirtyFiles,
        mainRepoDirty,
        mainRepoDirtyFiles,
        conflicts: [],
        message: `${resolved.branchName} 没有相对于 ${targetBaseBranch} 的新改动。`,
      };
    }

    let conflicts: string[] = [];
    if (aheadCount > 0) {
      const mergeTree = await tryGit(check.root, [
        'merge-tree',
        '--write-tree',
        targetBaseBranch,
        resolved.branchName,
      ]);
      if (!mergeTree.ok) {
        const conflictSet = new Set<string>();
        const combined = `${mergeTree.stdout}\n${mergeTree.stderr}`;
        for (const line of combined.split(/\r?\n/)) {
          const m = /CONFLICT \([^)]+\):.*? in (.+)$/.exec(line.trim());
          if (m && m[1]?.trim()) {
            conflictSet.add(m[1].trim());
          }
        }
        conflicts = Array.from(conflictSet);
        if (conflicts.length === 0) {
          conflicts = ['(unknown conflict)'];
        }
      }
    }

    const blockers: string[] = [];
    if (mainRepoDirty) {
      blockers.push(`主仓库工作区有未提交改动（${formatDirtyFileSummary(mainRepoDirtyFiles)}）`);
    }
    if (dirtyFiles.length > 0) {
      blockers.push(`Worktree 有 ${dirtyFiles.length} 个未提交改动（合入前需提交或开启 autoCommitDirty）`);
    }
    if (conflicts.length > 0) blockers.push(`预计存在合入冲突：${conflicts.join(', ')}`);

    const canMergeCleanly = !mainRepoDirty && conflicts.length === 0;
    return {
      ok: true,
      canMergeCleanly,
      hasNewChanges,
      branchName: resolved.branchName,
      baseBranch: targetBaseBranch,
      aheadCount,
      behindCount,
      dirtyFiles,
      mainRepoDirty,
      mainRepoDirtyFiles,
      conflicts,
      message:
        blockers.length > 0
          ? `预检提示：${blockers.join('；')}。`
          : `预检通过：${resolved.branchName}（领先 ${aheadCount} 个提交）可干净合入 ${targetBaseBranch}。`,
    };
  }

  async mergeWorktree(
    room: Room,
    target: WorktreeTarget,
    options?: { strategy?: 'merge' | 'squash'; commitMessage?: string; autoCommitDirty?: boolean }
  ): Promise<{ ok: boolean; message: string; conflicts?: string[]; mainRepoDirtyFiles?: string[] }> {
    const resolved = this.resolveTarget(room, target);
    if (!room.repoPath || !resolved.worktreePath || !resolved.branchName) {
      return { ok: false, message: '该 Agent 尚未分配有效的 Git Worktree。' };
    }
    const check = await this.validateGitRepo(room.repoPath);
    if (!check.valid) {
      return { ok: false, message: check.error ?? '主仓库无效' };
    }

    const targetBaseBranch = stripRemotePrefix(resolved.baseBranch);

    return this.runRepoLocked(check.root, async () => {
      // Preflight read-only validations MUST run BEFORE any write/commit side effect!
      if (!(await this.belongsToRepo(resolved.worktreePath!, check.root))) {
        return {
          ok: false,
          message: '该成员的工作树不属于当前房间绑定的 Git 仓库，已拒绝合入。',
        };
      }

      const mainDirty = await tryGit(check.root, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
      ]);
      const mainRepoDirtyFiles = mainDirty.ok
        ? filterMeaningfulDirtyFiles(mainDirty.stdout).dirtyFiles
        : [];
      if (mainRepoDirtyFiles.length > 0) {
        return {
          ok: false,
          mainRepoDirtyFiles,
          message: `主仓库工作区有未提交改动（${formatDirtyFileSummary(mainRepoDirtyFiles)}），为防止冲突已暂停合入，请先清理或暂存主仓库改动。`,
        };
      }

      const baseBranchExists = await tryGit(check.root, [
        'rev-parse',
        '--verify',
        `refs/heads/${targetBaseBranch}`,
      ]);
      if (!baseBranchExists.ok) {
        return {
          ok: false,
          message: `主仓库不存在本地目标分支 ${targetBaseBranch}，无法直接本地合入（可先检出该分支或改为 Push / PR）。`,
        };
      }
      const beforeBaseSha = baseBranchExists.stdout.trim();

      const currentBranchRes = await tryGit(check.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      const originalBranch = currentBranchRes.ok ? currentBranchRes.stdout.trim() : '';
      if (!originalBranch || originalBranch === 'HEAD') {
        return {
          ok: false,
          message: `主仓库当前处于游离 HEAD（detached HEAD）状态，无法合入 ${targetBaseBranch}。请先在主仓库切回 ${targetBaseBranch} 后再重试。`,
        };
      }

      const autoCommit = options?.autoCommitDirty !== false;
      const dirtyCheck = await tryGit(resolved.worktreePath!, [
        '-c',
        'core.quotepath=false',
        'status',
        '--porcelain',
        '-z',
      ]);
      const wtParsed = dirtyCheck.ok
        ? filterMeaningfulDirtyFiles(dirtyCheck.stdout)
        : { dirtyFiles: [], ignoredOsFiles: [] };
      if (wtParsed.dirtyFiles.length > 0) {
        if (!autoCommit) {
          return { ok: false, message: 'Agent Worktree 内存在未提交修改，请先提交或勾选自动提交。' };
        }
        if (wtParsed.ignoredOsFiles.length > 0) {
          await runGit(resolved.worktreePath!, ['add', '--', ...wtParsed.dirtyFiles]);
        } else {
          await runGit(resolved.worktreePath!, ['add', '-A']);
        }
        await runGit(resolved.worktreePath!, [
          'commit',
          '-m',
          options?.commitMessage?.trim() || `feat(${resolved.displayName}): apply changes from Ukihashi room`,
        ]);
      }

      const switchedBranch = originalBranch !== targetBaseBranch;

      if (switchedBranch) {
        await runGit(check.root, ['checkout', targetBaseBranch]);
      }

      const activeBranchCheck = await tryGit(check.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      if (!activeBranchCheck.ok || activeBranchCheck.stdout.trim() !== targetBaseBranch) {
        if (switchedBranch) {
          await tryGit(check.root, ['checkout', originalBranch]);
        }
        return {
          ok: false,
          message: `未能切换到目标分支 ${targetBaseBranch}，已取消合入。`,
        };
      }

      let hadNewChanges = true;
      try {
        const strategy = options?.strategy ?? 'squash';
        if (strategy === 'squash') {
          const mergeRes = await tryGit(check.root, ['merge', '--squash', resolved.branchName!]);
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
              options?.commitMessage?.trim() || `merge(${resolved.displayName}): squash ${resolved.branchName}`,
            ]);
          }
        } else {
          const mergeRes = await tryGit(check.root, [
            'merge',
            '--no-ff',
            resolved.branchName!,
            '-m',
            options?.commitMessage?.trim() || `merge(${resolved.displayName}): ${resolved.branchName}`,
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
        return { ok: true, message: `${resolved.branchName} 没有相对于 ${targetBaseBranch} 的新改动。` };
      }

      const afterBaseRes = await tryGit(check.root, [
        'rev-parse',
        '--verify',
        `refs/heads/${targetBaseBranch}`,
      ]);
      const afterBaseSha = afterBaseRes.ok ? afterBaseRes.stdout.trim() : '';
      if (!afterBaseSha || afterBaseSha === beforeBaseSha) {
        return {
          ok: false,
          message: `合入后目标分支 ${targetBaseBranch} 提交号未更新，请检查主仓库分支状态。`,
        };
      }

      const worktrees = await this.inspectRoomWorktrees(room, this.store.listAgents(room.id));
      this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
      return {
        ok: true,
        message: `已成功将 ${resolved.displayName} (${resolved.branchName}) 合入 ${targetBaseBranch}。`,
      };
    });
  }

  private async listConflictedFiles(repoRoot: string): Promise<string[]> {
    const res = await tryGit(repoRoot, ['diff', '--name-only', '--diff-filter=U']);
    return res.ok ? res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
  }

  async checkWorktreeRemoval(room: Room, target: WorktreeTarget): Promise<WorktreeRemovalCheck> {
    const resolved = this.resolveTarget(room, target);
    const exists = Boolean(resolved.worktreePath && fs.existsSync(resolved.worktreePath));
    if (!exists || !resolved.worktreePath) {
      return {
        worktreeId: resolved.worktreeId,
        baseBranch: resolved.baseBranch,
        exists: false,
        dirtyFiles: [],
        aheadCount: 0,
        branchName: resolved.branchName,
      };
    }

    const statusRes = await tryGit(resolved.worktreePath, [
      '-c',
      'core.quotepath=false',
      'status',
      '--porcelain',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=none',
    ]);
    const dirtyFiles = statusRes.ok ? parsePorcelainZ(statusRes.stdout) : [];

    let aheadCount = 0;
    if (room.repoPath && resolved.branchName) {
      const aheadRes = await tryGit(room.repoPath, [
        'rev-list',
        '--count',
        `${resolved.baseBranch}..${resolved.branchName}`,
      ]);
      aheadCount = aheadRes.ok ? Number.parseInt(aheadRes.stdout.trim(), 10) || 0 : 0;
    }

    return {
      worktreeId: resolved.worktreeId,
      baseBranch: resolved.baseBranch,
      exists: true,
      dirtyFiles,
      aheadCount,
      branchName: resolved.branchName,
    };
  }

  async removeWorktree(room: Room, target: WorktreeTarget, deleteBranch = false): Promise<void> {
    const resolved = this.resolveTarget(room, target);
    if (room.repoPath) {
      await this.runRepoLocked(room.repoPath, async () => {
        if (resolved.worktreePath && fs.existsSync(resolved.worktreePath)) {
          await tryGit(room.repoPath!, ['worktree', 'remove', '--force', resolved.worktreePath]);
          await tryGit(room.repoPath!, ['worktree', 'prune']);
        }
        if (deleteBranch && resolved.branchName) {
          await tryGit(room.repoPath!, ['branch', '-D', resolved.branchName]);
        }
      });
    }

    if (resolved.record) {
      const ownerId = resolved.record.agentId;
      const wasActive = Boolean(
        ownerId && this.store.getAgent(ownerId)?.activeWorktreeId === resolved.record.id
      );
      this.store.deleteWorktreeRecord(resolved.record.id);
      if (wasActive && ownerId) {
        const fallback = this.store
          .listWorktrees(room.id)
          .find((w) => w.agentId === ownerId && w.worktreePath && fs.existsSync(w.worktreePath));
        if (fallback) {
          this.store.updateAgent(ownerId, {
            activeWorktreeId: fallback.id,
            worktreePath: fallback.worktreePath,
            branchName: fallback.branchName,
            sessionId: fallback.sessionId,
          });
        }
      }
    } else if (resolved.agent) {
      this.store.updateAgent(resolved.agent.id, {
        activeWorktreeId: null,
        worktreePath: null,
        branchName: null,
      });
    }

    const agents = this.store.listAgents(room.id);
    this.emitEvent({ type: 'agents:updated', roomId: room.id, agents });
    const worktrees = await this.inspectRoomWorktrees(room, agents);
    this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
  }

  async removeRoomWorktrees(room: Room, deleteBranches = false, beforeRemoval?: () => void): Promise<void> {
    if (!room.repoPath) {
      beforeRemoval?.();
      return;
    }
    const repo = room.repoPath;
    await this.runRepoLocked(repo, async () => {
      const records = this.store.listWorktrees(room.id);
      const agents = this.store.listAgents(room.id);
      const paths = new Set([...records, ...agents].map(r => r.worktreePath).filter((p): p is string => Boolean(p)));
      const branches = new Map<string, string>();
      for (const r of records) if (r.branchName) branches.set(r.branchName, r.baseBranch || room.baseBranch);
      for (const a of agents) if (a.branchName && !branches.has(a.branchName)) branches.set(a.branchName, room.baseBranch);
      const metadata = new Map<string, string[]>();
      for (const dir of paths) {
        if (!fs.existsSync(dir)) continue;
        if (fs.realpathSync(dir) === fs.realpathSync(repo) || !(await this.belongsToRepo(dir, repo))) {
          throw new Error('工作树路径与项目不匹配，已保留本地文件');
        }
        const status = await runGit(dir, ['status', '--porcelain', '-z', '--untracked-files=all']);
        const { dirtyFiles, ignoredOsFiles } = filterMeaningfulDirtyFiles(status.stdout);
        metadata.set(dir, ignoredOsFiles);
        if (dirtyFiles.length) throw new Error(`工作树含本地文件或未提交改动，已保留：${dir}`);
        if (!(await tryGit(dir, ['symbolic-ref', '--quiet', 'HEAD'])).ok) {
          throw new Error(`工作树处于分离的 HEAD 状态，已保留：${dir}`);
        }
      }
      const presentBranches = new Map<string, { ref: string; base: string; target: string }>();
      if (deleteBranches) {
        for (const [branch, base] of branches) {
          const source = 'refs/heads/' + branch;
          if (!(await tryGit(repo, ['show-ref', '--verify', '--quiet', source])).ok) continue;
          const ref = (await runGit(repo, ['rev-parse', '--verify', source])).stdout.trim();
          const target = (await runGit(repo, ['rev-parse', '--verify', '--end-of-options', base])).stdout.trim();
          if (branch === base || source === base) throw new Error('分支仍用作基准，已保留：' + branch);
          if (!(await tryGit(repo, ['merge-base', '--is-ancestor', ref, target])).ok) {
            // Revalidate the complete tip against the base tree, never the cached diff hint
            // (which can describe only a squashed prefix of a reused branch).
            const change = await runGit(repo, ['diff-tree', '--no-commit-id', '--name-only', '-r', ref]);
            if (!change.stdout.trim()) throw new Error('分支含尚未合并的提交，已保留：' + branch);
            const merged = await tryGit(repo, ['merge-tree', '--write-tree', target, ref]);
            const tree = (await runGit(repo, ['rev-parse', target + '^{tree}'])).stdout.trim();
            if (!merged.ok || merged.stdout.trim() !== tree) {
              throw new Error('分支尚未合并或仍用作基准，已保留：' + branch);
            }
          }
          presentBranches.set(branch, { ref, base, target });
        }
      }
      beforeRemoval?.();
      for (const [dir, junk] of metadata) {
        // Keep git's own dirty-worktree protection, even when OS metadata is present.
        for (const file of junk) {
          if (path.basename(file) === '.DS_Store') fs.rmSync(path.join(dir, file), { force: true });
        }
        await runGit(repo, ['worktree', 'remove', dir]);
      }
      for (const [branch, { ref, base, target }] of presentBranches) {
        const current = await runGit(repo, ['rev-parse', '--revs-only', '--end-of-options', 'refs/heads/' + branch, base]);
        if (current.stdout.trim() !== ref + '\n' + target) throw new Error('分支已变化，已保留：' + branch);
        await runGit(repo, ['branch', '-D', '--', branch]);
      }
    });
  }
}
