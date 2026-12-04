import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitMerge,
  GitPullRequestArrow,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Room, WorktreeInfo } from '../../shared/types';
import { OrbitalSpinner } from './MotionPrimitives';

interface WorktreesTabProps {
  room: Room | null;
  worktrees: WorktreeInfo[];
  defaultMergeStrategy?: 'squash' | 'merge';
  onBindRepo: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onViewDiff: (agentId: string, agentName: string, agentColor?: string) => Promise<void>;
  onSync: (agentId: string) => Promise<void>;
  onMerge: (agentId: string, strategy: 'merge' | 'squash') => Promise<void>;
  onRemove: (agentId: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
}

export const WorktreesTab: React.FC<WorktreesTabProps> = ({
  room,
  worktrees,
  defaultMergeStrategy = 'squash',
  onBindRepo,
  onRefresh,
  onViewDiff,
  onSync,
  onMerge,
  onRemove,
  onOpenPath,
}) => {
  const [strategy, setStrategy] = useState<'squash' | 'merge'>(defaultMergeStrategy);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setStrategy(defaultMergeStrategy);
  }, [defaultMergeStrategy]);

  if (!room) return null;

  return (
    <div className="divide-y divide-[var(--ag-border)] text-xs">
      {/* Bound Repository Header */}
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
            <FolderGit2 className="h-3.5 w-3.5" />
            代码仓库
          </span>
          <div className="flex items-center gap-1">
            {room.repoPath && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                title="刷新"
                className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => void onBindRepo()}
              className={
                room.repoPath
                  ? 'inline-flex h-6 items-center rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                  : 'ukihashi-press inline-flex h-7 items-center rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90'
              }
            >
              {room.repoPath ? '更换' : '绑定仓库'}
            </button>
          </div>
        </div>

        {room.repoPath ? (
          <div className="mt-2 space-y-1.5 text-[11px] text-[var(--ag-text-secondary)]">
            <div className="truncate font-mono text-[10px] text-[var(--ag-text-muted)]" title={room.repoPath}>
              {room.repoPath}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--ag-text)]">
                <GitBranch className="h-3 w-3 text-[var(--ag-text-muted)]" />
                {room.baseBranch}
              </span>
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as 'squash' | 'merge')}
                className="h-6 rounded-md bg-[var(--ag-elevated)] px-1.5 text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)]"
              >
                <option value="squash">Squash 合入</option>
                <option value="merge">Merge 合入</option>
              </select>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-[var(--ag-text-muted)]">
            为每位成员创建独立分支，支持 Diff 批注与一键合入
          </p>
        )}
      </div>

      {/* Per-agent Worktree Cards */}
      {room.repoPath && (
        <div className="space-y-2.5 p-3.5">
          {worktrees.map((wt) => {
            const dirtyCount = wt.dirtyFiles?.length ?? 0;
            const behindCount = wt.behindCount ?? 0;
            const hasChanges = wt.changedFiles.length > 0 || wt.aheadCount > 0;
            return (
              <div
                key={wt.agentId}
                className={`ukihashi-card ukihashi-card-interactive rounded-xl p-3 ${
                  busyId === wt.agentId || syncingId === wt.agentId ? 'ukihashi-live-sheen' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: wt.agentColor }}
                    />
                    <span className="truncate font-semibold text-[var(--ag-text)]">{wt.agentName}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1 tabular-nums">
                    {!wt.exists ? (
                      <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-surface)] px-2 py-0.5 text-[10px] text-[var(--ag-text-muted)]">
                        未初始化
                      </span>
                    ) : (
                      <>
                        {wt.aheadCount > 0 && (
                          <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                            +{wt.aheadCount} commit
                          </span>
                        )}
                        {dirtyCount > 0 && (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                            {dirtyCount} 未提交
                          </span>
                        )}
                        {behindCount > 0 && (
                          <span className="rounded-full border border-[var(--ag-border-strong)] bg-[var(--ag-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ag-text-secondary)]">
                            落后 {behindCount}
                          </span>
                        )}
                        {wt.aheadCount === 0 && dirtyCount === 0 && behindCount === 0 && (
                          <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-surface)] px-2 py-0.5 text-[10px] text-[var(--ag-text-muted)]">
                            已同步
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {wt.branchName && (
                  <div className="mt-1.5 truncate font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    分支: {wt.branchName}
                  </div>
                )}

                {wt.worktreePath && (
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[var(--ag-text-muted)]">
                    <span className="truncate font-mono" title={wt.worktreePath}>
                      {wt.worktreePath}
                    </span>
                    <button
                      onClick={() => void onOpenPath(wt.worktreePath!)}
                      title="在 Finder 中打开"
                      className="shrink-0 rounded p-1 hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <FolderOpen className="h-3 w-3" />
                    </button>
                  </div>
                )}

                {wt.conflictsWith.length > 0 && (
                  <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.08] p-2 text-[11px] text-amber-600 dark:text-amber-300">
                    <div className="flex items-center gap-1 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      检测到跨 Worktree 文件重叠风险：
                    </div>
                    {wt.conflictsWith.map((c) => (
                      <div key={c.otherAgentId} className="mt-1">
                        与 <strong>{c.otherAgentName}</strong> 同时改动了{' '}
                        <code>{c.files.join(', ')}</code>
                        {c.hasMergeConflict ? '（存在 Git 合并冲突）' : ''}
                      </div>
                    ))}
                  </div>
                )}

                {wt.changedFiles.length > 0 ? (
                  <div className="mt-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-2 font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    <div className="mb-1 flex items-center justify-between text-[var(--ag-text-muted)]">
                      <span>改动文件 ({wt.changedFiles.length})</span>
                      {dirtyCount > 0 && <span>含 {dirtyCount} 未提交</span>}
                    </div>
                    {wt.changedFiles.slice(0, 6).map((f) => (
                      <div key={f} className="truncate">
                        • {f}
                      </div>
                    ))}
                    {wt.changedFiles.length > 6 && (
                      <div className="text-[var(--ag-text-muted)]">…还有 {wt.changedFiles.length - 6} 个文件</div>
                    )}
                  </div>
                ) : (
                  <div className="mt-2 text-[11px] text-[var(--ag-text-muted)]">工作区干净，暂无改动</div>
                )}

                {wt.exists && (
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      onClick={() => void onViewDiff(wt.agentId, wt.agentName, wt.agentColor)}
                      className="ukihashi-press inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--ag-border)] px-2 py-1 text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      评审 Diff
                    </button>
                    <button
                      disabled={busyId === wt.agentId || !hasChanges}
                      onClick={async () => {
                        setBusyId(wt.agentId);
                        try {
                          await onMerge(wt.agentId, strategy);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="ukihashi-press inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--ag-primary-bg)] px-2 py-1 font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-35"
                    >
                      {busyId === wt.agentId ? (
                        <OrbitalSpinner className="h-3.5 w-3.5" />
                      ) : (
                        <GitMerge className="h-3.5 w-3.5" />
                      )}
                      合入 {room.baseBranch}
                    </button>
                    <button
                      disabled={syncingId === wt.agentId}
                      onClick={async () => {
                        setSyncingId(wt.agentId);
                        try {
                          await onSync(wt.agentId);
                        } finally {
                          setSyncingId(null);
                        }
                      }}
                      title={`Rebase 同步最新 ${room.baseBranch}`}
                      className="rounded-lg border border-[var(--ag-border)] p-1 text-[var(--ag-text-muted)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                    >
                      <GitPullRequestArrow
                        className={`h-3.5 w-3.5 ${syncingId === wt.agentId ? 'animate-pulse' : ''}`}
                      />
                    </button>
                    <button
                      onClick={() => void onRemove(wt.agentId)}
                      title="移除 Worktree"
                      className="rounded-lg border border-[var(--ag-border)] p-1 text-[var(--ag-text-muted)] transition hover:border-red-500/40 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
