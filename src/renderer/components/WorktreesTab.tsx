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
import { useT } from '../i18n';
import { runsMessages } from '../i18n/messages/runs';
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
  const { t } = useT(runsMessages);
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
            {t('projectRepoHeading')}
          </span>
          <div className="flex items-center gap-1">
            {room.repoPath && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                title={t('refresh')}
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
              {room.repoPath ? t('change') : t('bindProject')}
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
                <option value="squash">{t('squashMergeOption')}</option>
                <option value="merge">{t('regularMergeOption')}</option>
              </select>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-[var(--ag-text-muted)]">
            {t('worktreesUnboundDesc')}
          </p>
        )}
      </div>

      {/* Per-agent Worktree Cards */}
      {room.repoPath && (
        <div className="space-y-2.5 p-3.5">
          {worktrees.map((wt) => {
            const dirtyCount = wt.dirtyFiles?.length ?? 0;
            const behindCount = wt.behindCount ?? 0;
            const hasChanges = wt.changedFiles.length > 0 || (!wt.contentMerged && wt.aheadCount > 0);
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
                        {t('statusUninitialized')}
                      </span>
                    ) : (
                      <>
                        {wt.contentMerged ? (
                          <span className="text-[var(--ag-text-muted)]">{t('contentMerged')}</span>
                        ) : wt.aheadCount > 0 && (
                          <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                            {t(wt.aheadCount === 1 ? 'aheadCommitChipOne' : 'aheadCommitChip', {
                              count: wt.aheadCount,
                            })}
                          </span>
                        )}
                        {dirtyCount > 0 && (
                          <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                            {t('uncommittedChip', { count: dirtyCount })}
                          </span>
                        )}
                        {behindCount > 0 && (
                          <span className="rounded-full border border-[var(--ag-border-strong)] bg-[var(--ag-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ag-text-secondary)]">
                            {t('behindChip', { count: behindCount })}
                          </span>
                        )}
                        {wt.aheadCount === 0 && dirtyCount === 0 && behindCount === 0 && (
                          <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-surface)] px-2 py-0.5 text-[10px] text-[var(--ag-text-muted)]">
                            {t('statusSynced')}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {wt.branchName && (
                  <div className="mt-1.5 truncate font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    {t('branchLabel', { branch: wt.branchName })}
                  </div>
                )}

                {wt.worktreePath && (
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[var(--ag-text-muted)]">
                    <span className="truncate font-mono" title={wt.worktreePath}>
                      {wt.worktreePath}
                    </span>
                    <button
                      onClick={() => void onOpenPath(wt.worktreePath!)}
                      title={t('openInFinder')}
                      className="shrink-0 rounded p-1 hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <FolderOpen className="h-3 w-3" />
                    </button>
                  </div>
                )}

                {wt.conflictsWith.length > 0 && (
                  <div className="mt-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-subtle)] p-2 text-[11px] text-[var(--ag-text-secondary)]">
                    <div className="flex items-center gap-1 font-medium text-[var(--ag-text)]">
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                      {t('crossWorktreeOverlapHeading')}
                    </div>
                    {wt.conflictsWith.map((c) => {
                      const parts = t('overlapWithAgentDetail', {
                        agent: '\0AGENT\0',
                        files: '\0FILES\0',
                      }).split(/(\0AGENT\0|\0FILES\0)/);
                      return (
                        <div key={c.otherAgentId} className="mt-1">
                          {parts.map((part, idx) =>
                            part === '\0AGENT\0' ? (
                              <strong key={idx}>{c.otherAgentName}</strong>
                            ) : part === '\0FILES\0' ? (
                              <code key={idx}>{c.files.join(', ')}</code>
                            ) : (
                              <React.Fragment key={idx}>{part}</React.Fragment>
                            )
                          )}
                          {c.hasMergeConflict ? t('gitMergeConflictNote') : ''}
                        </div>
                      );
                    })}
                  </div>
                )}

                {wt.changedFiles.length > 0 ? (
                  <div className="mt-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-2 font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    <div className="mb-1 flex items-center justify-between text-[var(--ag-text-muted)]">
                      <span>{t('changedFilesCount', { count: wt.changedFiles.length })}</span>
                      {dirtyCount > 0 && (
                        <span>{t('includingUncommitted', { count: dirtyCount })}</span>
                      )}
                    </div>
                    {wt.changedFiles.slice(0, 6).map((f) => (
                      <div key={f} className="truncate">
                        • {f}
                      </div>
                    ))}
                    {wt.changedFiles.length > 6 && (
                      <div className="text-[var(--ag-text-muted)]">
                        {t(
                          wt.changedFiles.length - 6 === 1
                            ? 'moreFilesEllipsisOne'
                            : 'moreFilesEllipsis',
                          { count: wt.changedFiles.length - 6 }
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-2 text-[11px] text-[var(--ag-text-muted)]">
                    {t('workingDirCleanNoChanges')}
                  </div>
                )}

                {wt.exists && (
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      onClick={() => void onViewDiff(wt.agentId, wt.agentName, wt.agentColor)}
                      className="ukihashi-press inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--ag-border)] px-2 py-1 text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {t('reviewDiff')}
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
                      <span className="truncate">
                        {t('mergeIntoShort', { branch: room.baseBranch })}
                      </span>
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
                      title={t('syncRebaseTitle', { base: room.baseBranch })}
                      className="rounded-lg border border-[var(--ag-border)] p-1 text-[var(--ag-text-muted)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                    >
                      <GitPullRequestArrow
                        className={`h-3.5 w-3.5 ${syncingId === wt.agentId ? 'animate-pulse' : ''}`}
                      />
                    </button>
                    <button
                      onClick={() => void onRemove(wt.agentId)}
                      title={t('removeWorktree')}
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
