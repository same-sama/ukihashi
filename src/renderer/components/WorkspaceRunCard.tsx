import { StableLabel } from './StableLabel';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApprovalRequest,
  DiffFileSummary,
  RiskLevel,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import { useT } from '../i18n';
import { runsMessages } from '../i18n/messages/runs';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { OrbitalSpinner } from './MotionPrimitives';
import { FluidHoverList, OneLightDot, TahoeButton } from './TahoePrimitives';

export type DeliverAction = 'commit' | 'squash' | 'merge' | 'push' | 'pr';

export interface WorkspaceRunCardProps {
  worktree: WorktreeInfo | null;
  agent: AgentProfile | null;
  isLead?: boolean;
  activity?: AgentActivitySnapshot;
  telemetry?: AgentMcpTelemetry;
  linkedTask?: TaskItem | null;
  linkedTaskCode?: string | null;
  siblingWorktreeCount?: number;
  pendingApprovals: ApprovalRequest[];
  defaultMergeStrategy?: 'squash' | 'merge';
  resolvedDark?: boolean;
  highlighted?: boolean;
  hasRepo: boolean;
  onOpenDiff: (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null,
    initialFilePath?: string | null
  ) => void;
  onOpenTerminal?: (cwd: string, title: string) => void;
  onSync?: (targetId: string) => Promise<void>;
  onDeliver?: (
    targetId: string,
    action: DeliverAction,
    options?: { commitMessage?: string; prTitle?: string }
  ) => Promise<void>;
  onSwitchToWorktree?: (agentId: string, worktreeId: string) => Promise<void>;
  onCreateBranchForAgent?: (agentId: string) => void;
  onRemoveWorktree?: (targetId: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
  onResolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onWakeAgent?: (agentId: string) => Promise<void>;
  onStopAgent?: (agentId: string) => Promise<void>;
  onJumpToTask?: (taskId: string) => void;
}

const FILE_STATUS_STYLE: Record<DiffFileSummary['status'], { code: string; cls: string }> = {
  added: { code: 'A', cls: 'text-emerald-600 dark:text-emerald-400' },
  untracked: { code: '?', cls: 'text-[var(--ag-text-muted)]' },
  modified: { code: 'M', cls: 'text-[var(--ag-text-secondary)]' },
  deleted: { code: 'D', cls: 'text-red-500' },
  renamed: { code: 'R', cls: 'text-[var(--ag-text-muted)]' },
};

type ApprovalRiskKey =
  | 'approvalRiskCritical'
  | 'approvalRiskHigh'
  | 'approvalRiskMedium'
  | 'approvalRiskLow';

const RISK_META: Record<
  RiskLevel,
  { labelKey: ApprovalRiskKey; dot: string; text: string; bg: string }
> = {
  critical: {
    labelKey: 'approvalRiskCritical',
    dot: 'bg-red-500',
    text: 'text-[var(--ag-text)]',
    bg: 'bg-[var(--ag-subtle)]',
  },
  high: {
    labelKey: 'approvalRiskHigh',
    dot: 'bg-red-500/80',
    text: 'text-[var(--ag-text)]',
    bg: 'bg-[var(--ag-subtle)]',
  },
  medium: {
    labelKey: 'approvalRiskMedium',
    dot: 'bg-[var(--ag-text-secondary)]',
    text: 'text-[var(--ag-text-secondary)]',
    bg: 'bg-[var(--ag-subtle)]',
  },
  low: {
    labelKey: 'approvalRiskLow',
    dot: 'bg-[var(--ag-text-muted)]',
    text: 'text-[var(--ag-text-secondary)]',
    bg: 'bg-[var(--ag-subtle)]',
  },
};

function stripRemotePrefix(branch: string): string {
  return branch.replace(/^origin\//, '').replace(/^remotes\/[^/]+\//, '');
}

function shortBranchLabel(branch: string): string {
  const m = branch.match(/^ukihashi\/[^/]+\/(.+)$/);
  return m ? m[1] : branch;
}

function splitDirAndName(filePath: string): { dir: string; name: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: filePath };
  return { dir: filePath.slice(0, idx + 1), name: filePath.slice(idx + 1) };
}

function resolveAvatarTone(agent: AgentProfile | null, hasPendingApproval: boolean): AvatarStatusTone {
  if (!agent) return 'none';
  if (hasPendingApproval || agent.status === 'waiting_approval') return 'approval';
  if (agent.status === 'working' || agent.status === 'thinking') return 'working';
  if (agent.status === 'listening') return 'listening';
  if (agent.status === 'error') return 'error';
  if (agent.provider === 'mcp_external') return 'detached';
  return 'idle';
}

export const WorkspaceRunCard: React.FC<WorkspaceRunCardProps> = ({
  worktree,
  agent,
  isLead = false,
  activity,
  telemetry,
  linkedTask,
  linkedTaskCode,
  siblingWorktreeCount = 1,
  pendingApprovals,
  defaultMergeStrategy = 'squash',
  resolvedDark = false,
  highlighted = false,
  hasRepo,
  onOpenDiff,
  onOpenTerminal,
  onSync,
  onDeliver,
  onSwitchToWorktree,
  onCreateBranchForAgent,
  onRemoveWorktree,
  onOpenPath,
  onResolveApproval,
  onCopyAgentPrompt,
  onWakeAgent,
  onStopAgent,
  onJumpToTask,
}) => {
  const { t } = useT(runsMessages);
  const [filesExpanded, setFilesExpanded] = useState(false);
  const [conflictsExpanded, setConflictsExpanded] = useState(false);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deliverStrategy, setDeliverStrategy] = useState<'squash' | 'merge'>(defaultMergeStrategy);
  const [commitMessage, setCommitMessage] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editedCommand, setEditedCommand] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [copiedHint, setCopiedHint] = useState(false);

  const deliverRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDeliverStrategy(defaultMergeStrategy);
  }, [defaultMergeStrategy]);

  const hasApprovals = pendingApprovals.length > 0;
  useEffect(() => {
    if (!hasApprovals) setApprovalOpen(false);
  }, [hasApprovals]);
  useEffect(() => {
    if (highlighted && hasApprovals) setApprovalOpen(true);
  }, [highlighted]);
  useEffect(() => {
    if (highlighted && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [highlighted, approvalOpen]);

  useEffect(() => {
    if (!deliverOpen && !menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (deliverOpen && deliverRef.current && !deliverRef.current.contains(e.target as Node)) {
        setDeliverOpen(false);
      }
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeliverOpen(false);
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [deliverOpen, menuOpen]);

  const targetId = worktree && !worktree.id.startsWith('placeholder:')
    ? worktree.id
    : (agent?.id ?? worktree?.agentId ?? '');
  const displayName = agent?.name ?? worktree?.agentName ?? worktree?.label ?? t('unassigned');
  const displayColor = agent?.color ?? worktree?.agentColor ?? '#737373';
  const isWorking = agent?.status === 'working' || agent?.status === 'thinking';
  const isMcpExternal = agent?.provider === 'mcp_external';
  const isDetachedMcp =
    Boolean(agent && isMcpExternal && agent.status !== 'listening' && !isWorking);
  const hasSeenBefore = Boolean(agent?.memberBinding || agent?.existingSession || telemetry || activity?.phase === 'stopped');
  const isActiveBranch = worktree ? worktree.isActiveForAgent !== false : true;
  const dirtyCount = worktree?.dirtyFiles?.length ?? 0;
  const aheadCount = worktree?.aheadCount ?? 0;
  const behindCount = worktree?.behindCount ?? 0;
  const hasRealWorktree = Boolean(worktree?.exists && worktree.worktreePath);
  const hasAnyChanges = Boolean(
    worktree && (worktree.changedFiles.length > 0 || (!worktree.contentMerged && aheadCount > 0) || dirtyCount > 0)
  );
  const baseBranch = worktree?.baseBranch ?? 'main';
  const baseShort = stripRemotePrefix(baseBranch);
  const hasMergeConflict = Boolean(worktree?.conflictsWith.some((c) => c.hasMergeConflict));

  const conflictFileSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of worktree?.conflictsWith ?? []) {
      for (const f of c.files) set.add(f);
    }
    return set;
  }, [worktree?.conflictsWith]);

  const fileRows: DiffFileSummary[] = useMemo(() => {
    if (!worktree || !worktree.exists) return [];
    if (worktree.fileStats && worktree.fileStats.length > 0) {
      return worktree.fileStats;
    }
    return worktree.changedFiles.map((p) => ({
      path: p,
      status: 'modified' as const,
      additions: 0,
      deletions: 0,
      isBinary: false,
      tooLarge: false,
    }));
  }, [worktree]);

  const visibleFiles = filesExpanded ? fileRows : fileRows.slice(0, 5);
  const hiddenFileCount = Math.max(0, fileRows.length - 5);

  const statusText = useMemo(() => {
    if (pendingApprovals.length > 0 || agent?.status === 'waiting_approval') {
      return { text: t('statusPendingApproval'), cls: 'text-red-500' };
    }
    if (!agent) {
      return { text: t('unassigned'), cls: 'text-[var(--ag-text-muted)]' };
    }
    if (agent.isRemote) {
      return { text: t('statusRemote'), cls: 'text-[var(--ag-text-muted)]' };
    }
    if (isWorking) {
      if (activity?.toolName) {
        return { text: activity.toolName, cls: 'text-[var(--ag-accent)] font-mono' };
      }
      return {
        text: agent.status === 'thinking' ? t('statusThinking') : t('statusRunning'),
        cls: 'text-[var(--ag-accent)]',
      };
    }
    if (agent.status === 'listening') {
      return { text: t('statusListening'), cls: 'text-emerald-600 dark:text-emerald-400' };
    }
    if (agent.status === 'error') {
      return { text: t('statusError'), cls: 'text-red-500' };
    }
    if (agent.memberBinding === 'disconnected') {
      return { text: t('statusDisconnected'), cls: 'text-[var(--ag-text-muted)]' };
    }
    if (agent.existingSession) {
      return { text: t('statusExistingSession'), cls: 'text-[var(--ag-text-muted)]' };
    }
    if (isDetachedMcp) {
      return {
        text: hasSeenBefore ? t('statusDisconnected') : t('statusNotConnected'),
        cls: 'text-[var(--ag-text-muted)]',
      };
    }
    return { text: t('statusIdle'), cls: 'text-[var(--ag-text-muted)]' };
  }, [agent, activity?.toolName, hasSeenBefore, isDetachedMcp, isWorking, pendingApprovals.length, t]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproval = async (
    appr: ApprovalRequest,
    decision: 'approved' | 'rejected',
    cmdOverride?: string
  ) => {
    setResolvingId(appr.id);
    try {
      await onResolveApproval(appr.id, decision, {
        editedCommand: cmdOverride?.trim() || undefined,
      });
      if (editingApprovalId === appr.id) {
        setEditingApprovalId(null);
        setEditedCommand('');
      }
    } finally {
      setResolvingId(null);
    }
  };

  const triggerCopied = () => {
    setCopiedHint(true);
    window.setTimeout(() => setCopiedHint(false), 1400);
  };

  const cardRing = highlighted
    ? 'ring-2 ring-[var(--ag-focus-ring)]'
    : '';

  return (
    <div
      ref={cardRef}
      data-run-card-id={worktree?.id ?? agent?.id ?? ''}
      className={`ukihashi-card rounded-2xl transition-shadow duration-200 ${cardRing} ${
        busyAction ? 'ukihashi-live-sheen' : ''
      } ${!isActiveBranch && siblingWorktreeCount > 1 ? 'opacity-90' : ''}`}
    >
      {/* Row 1: Identity + Live Status + Counters */}
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentAvatar
            name={displayName}
            provider={agent?.provider}
            command={agent?.command}
            color={displayColor}
            size={20}
            dark={resolvedDark}
            status={resolveAvatarTone(agent, pendingApprovals.length > 0)}
            ringClass="ring-[var(--ag-elevated)]"
          />
          <div className="min-w-0">
            <div className="flex h-5 items-center gap-1.5">
              <span title={displayName} className="truncate text-xs font-semibold text-[var(--ag-text)]">
                {displayName}
              </span>
              {isLead && (
                <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1 py-0.5 text-[9px] font-medium text-[var(--ag-text-muted)]">
                  {t('badgeLead')}
                </span>
              )}
              {linkedTask && linkedTaskCode && (
                <button
                  type="button"
                  onClick={() => onJumpToTask?.(linkedTask.id)}
                  title={linkedTask.title}
                  className="shrink-0 rounded bg-[var(--ag-subtle)] px-1 py-0.5 font-mono text-[9.5px] tabular-nums text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {linkedTaskCode}
                </button>
              )}
            </div>
            <div className={`flex h-4 items-center gap-1.5 truncate text-[10px] leading-tight ${statusText.cls}`}>
              <span className="truncate">{statusText.text}</span>
              {!isActiveBranch && siblingWorktreeCount > 1 && (
                <span className="ml-1 font-sans text-[var(--ag-text-muted)]">
                  · {t('backgroundBranch')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact numeric status chips */}
        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums">
          {hasRealWorktree ? (
            <>
              {worktree?.contentMerged ? (
                <span className="text-[var(--ag-text-muted)]">{t('contentMerged')}</span>
              ) : aheadCount > 0 && (
                <span
                  title={t(aheadCount === 1 ? 'aheadOfBaseTitleOne' : 'aheadOfBaseTitle', {
                    base: baseBranch,
                    count: aheadCount,
                  })}
                  className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 font-medium text-emerald-600 dark:text-emerald-400"
                >
                  +{aheadCount}
                </span>
              )}
              {dirtyCount > 0 && (
                <span
                  title={t(dirtyCount === 1 ? 'dirtyChangesTitleOne' : 'dirtyChangesTitle', {
                    count: dirtyCount,
                  })}
                  className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 font-medium text-[var(--ag-text-secondary)]"
                >
                  {t('uncommittedChip', { count: dirtyCount })}
                </span>
              )}
              {behindCount > 0 && (
                <span
                  title={t(behindCount === 1 ? 'behindBaseTitleOne' : 'behindBaseTitle', {
                    base: baseBranch,
                    count: behindCount,
                  })}
                  className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[var(--ag-text-muted)]"
                >
                  ↓{behindCount}
                </span>
              )}
              {aheadCount === 0 && dirtyCount === 0 && behindCount === 0 && (
                <span className="text-[10px] font-sans text-[var(--ag-text-muted)]">
                  {t('statusSynced')}
                </span>
              )}
            </>
          ) : hasRepo && !agent?.isRemote && !agent?.existingSession ? (
            <span className="text-[10px] font-sans text-[var(--ag-text-muted)]">
              {t('statusUninitialized')}
            </span>
          ) : null}

          <div className="flex h-6 min-w-6 shrink-0 items-center justify-center">
            {hasApprovals && (
              <button
                type="button"
                aria-label={t('statusPendingApproval') + ' · ' + displayName}
                title={t('statusPendingApproval')}
                data-approval-toggle=""
                aria-expanded={approvalOpen}
                onClick={() => setApprovalOpen(open => !open)}
                className="inline-flex h-6 items-center justify-center gap-0.5 rounded px-1 text-red-500 hover:bg-[var(--ag-hover)]"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span className="font-mono text-[10px] font-semibold leading-none tabular-nums">
                  {pendingApprovals.length}
                </span>
              </button>
            )}
            {!hasApprovals && agent && isActiveBranch && isDetachedMcp && !hasSeenBefore && !agent.sessionId && !agent.isRemote && onCopyAgentPrompt && (
              <button
                type="button"
                title={t('copyConnectPromptTitle')}
                aria-label={copiedHint ? t('copied') : t('copyConnect')}
                onClick={() => {
                  onCopyAgentPrompt(agent, false);
                  triggerCopied();
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                {copiedHint ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            )}
            {agent && !agent.isRemote && isWorking && onStopAgent && (
              <button
                type="button"
                onClick={() => void onStopAgent(agent.id)}
                title={t('stopExecutionTitle')}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-red-500/10 hover:text-red-500"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            )}
            {!hasApprovals && agent && !agent.isRemote && !isWorking && !isMcpExternal && onWakeAgent && (
              <button
                type="button"
                onClick={() => void onWakeAgent(agent.id)}
                title={t('wakeAgentTitle')}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <Play className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Branch ← Base meta (flat hairline feel, no nested box) */}
      {worktree?.branchName && (
        <div className="flex items-center justify-between gap-1.5 px-3 pb-2 font-mono text-[10px] text-[var(--ag-text-secondary)]">
          <div className="flex min-w-0 items-center gap-1" title={`${worktree.branchName} ← ${baseBranch}`}>
            <GitBranch className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
            <span className="truncate font-medium text-[var(--ag-text)]">
              {shortBranchLabel(worktree.branchName)}
            </span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0 rotate-180 text-[var(--ag-text-muted)] opacity-70" />
            <span className="truncate text-[var(--ag-text-muted)]">{baseBranch}</span>
          </div>

          {agent && !isActiveBranch && hasRealWorktree && onSwitchToWorktree && (
            <button
              type="button"
              disabled={isWorking || busyAction === 'switch'}
              title={isWorking ? t('cannotSwitchWhileWorking') : t('setActiveWorktreeTitle')}
              onClick={() =>
                void runAction('switch', () => onSwitchToWorktree(agent.id, worktree.id))
              }
              className="shrink-0 rounded px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--ag-accent)] transition hover:bg-[var(--ag-accent-soft)] disabled:opacity-40"
            >
              <StableLabel labels={[t('setActive'), t('switching')]} index={busyAction === 'switch' ? 1 : 0} />
            </button>
          )}
        </div>
      )}

      {/* Linked task title (if distinct from default agent label) */}
      {linkedTask && (
        <div className="truncate px-3 pb-1.5 text-[11px] text-[var(--ag-text-secondary)]" title={linkedTask.title}>
          {linkedTask.title}
        </div>
      )}

      {/* Inline Pending Approvals (surface wash, zero nested heavy borders) */}
      {hasApprovals && approvalOpen && (
        <div className="max-h-52 space-y-1.5 overflow-y-auto px-2.5 pb-2">
          {pendingApprovals.map((appr) => {
            const meta = RISK_META[appr.riskLevel] ?? RISK_META.medium;
            const isEditing = editingApprovalId === appr.id;
            const isExecuting = appr.status === 'executing';
            const isSubmitting = resolvingId === appr.id;

            return (
              <div key={appr.id} className={`rounded-lg px-2.5 py-2 ${meta.bg}`}>
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className={`inline-flex items-center gap-1 font-medium ${meta.text}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                    <ShieldAlert className="h-3 w-3" />
                    {t(meta.labelKey)}
                  </span>
                  {appr.riskReasons[0] && (
                    <span
                      className="truncate text-[var(--ag-text-muted)]"
                      title={appr.riskReasons.join(t('listSepSemi'))}
                    >
                      {appr.riskReasons[0]}
                    </span>
                  )}
                </div>

                {isEditing ? (
                  <input
                    type="text"
                    autoFocus
                    value={editedCommand}
                    onChange={(e) => setEditedCommand(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && editedCommand.trim()) {
                        void handleApproval(appr, 'approved', editedCommand);
                      } else if (e.key === 'Escape') {
                        setEditingApprovalId(null);
                      }
                    }}
                    className="mt-1.5 w-full rounded-md bg-[var(--ag-canvas)] px-2 py-1 font-mono text-[10.5px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-accent)]"
                  />
                ) : (
                  <div
                    className="mt-1 break-all font-mono text-[10.5px] leading-snug text-[var(--ag-text)]"
                    title={appr.command}
                  >
                    {appr.command}
                  </div>
                )}

                <div className="mt-2 flex min-h-6 items-center justify-end gap-1">
                  {isExecuting ? (
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--ag-text-secondary)]">
                      <OneLightDot />
                      <span className="ukihashi-shimmer-text">{t('approvalExecuting')}</span>
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleApproval(appr, 'rejected')}
                        className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-red-500/15 hover:text-red-500 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                        {t('reject')}
                      </button>
                      {!isEditing && (
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            setEditingApprovalId(appr.id);
                            setEditedCommand(appr.command);
                          }}
                          className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          {t('approvalEditCmd')}
                        </button>
                      )}
                      <TahoeButton
                        variant="secondary"
                        size="compact"
                        loading={isSubmitting}
                        disabled={isEditing && !editedCommand.trim()}
                        leadingIcon={<Check className="h-3 w-3" />}
                        onClick={() =>
                          void handleApproval(
                            appr,
                            'approved',
                            isEditing ? editedCommand : undefined
                          )
                        }
                        className="h-6 rounded-md px-2 text-[10.5px]"
                      >
                        {isEditing ? t('approvalApproveEdit') : t('approve')}
                      </TahoeButton>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cross-worktree conflict notice (flat surface wash) */}
      {worktree && worktree.conflictsWith.length > 0 && (
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => setConflictsExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-2 py-1.5 text-left text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <AlertTriangle
                className={`h-3 w-3 shrink-0 ${
                  hasMergeConflict ? 'text-red-500' : 'text-[var(--ag-text-muted)]'
                }`}
              />
              <span className="truncate">
                {t(conflictFileSet.size === 1 ? 'overlapSummaryOne' : 'overlapSummary', {
                  agents: worktree.conflictsWith
                    .map((c) => c.otherAgentName)
                    .join(t('listSepComma')),
                  count: conflictFileSet.size,
                })}
                {hasMergeConflict ? t('mergeConflictSuffix') : ''}
              </span>
            </span>
            <ChevronRight
              className={`h-3 w-3 shrink-0 transition-transform ${conflictsExpanded ? 'rotate-90' : ''}`}
            />
          </button>
          {conflictsExpanded && (
            <div className="mt-1 space-y-0.5 px-1 font-mono text-[10px]">
              {Array.from(conflictFileSet).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() =>
                    onOpenDiff(targetId, displayName, displayColor, worktree.branchName, f)
                  }
                  className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <span className="truncate">{f}</span>
                  <span className="shrink-0 font-sans text-[9.5px] text-[var(--ag-accent)]">
                    {t('viewDiffShort')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clickable Changed Files (Tahoe Fluid Hover flat rows, click opens exact file diff!) */}
      {hasRealWorktree && fileRows.length > 0 && (
        <div className="border-t border-[var(--ag-border)] px-1.5 py-1.5">
          <FluidHoverList pillClassName="rounded-md">
          {visibleFiles.map((file) => {
            const st = FILE_STATUS_STYLE[file.status] ?? FILE_STATUS_STYLE.modified;
            const { dir, name } = splitDirAndName(file.path);
            const isOverlapping = conflictFileSet.has(file.path);
            return (
              <button
                key={file.path}
                data-fluid-item=""
                type="button"
                title={t('clickToReviewFile', { path: file.path })}
                onClick={() =>
                  onOpenDiff(targetId, displayName, displayColor, worktree?.branchName ?? null, file.path)
                }
                className="group relative z-10 flex h-6 w-full items-center justify-between gap-1.5 rounded-md px-1.5 text-left font-mono text-[10.5px]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={`w-2.5 shrink-0 text-center text-[10px] font-semibold ${st.cls}`}>
                    {st.code}
                  </span>
                  <span className="truncate text-[var(--ag-text)] group-hover:text-[var(--ag-text)]">
                    {name}
                  </span>
                  {dir && (
                    <span className="hidden truncate text-[9.5px] text-[var(--ag-text-muted)] sm:inline">
                      {dir}
                    </span>
                  )}
                  {isOverlapping && (
                    <span
                      title={t('overlappingFileTitle')}
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-secondary)]"
                    />
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[9.5px] tabular-nums">
                  {file.isBinary ? (
                    <span className="font-sans text-[var(--ag-text-muted)]">BIN</span>
                  ) : (
                    <>
                      {file.additions > 0 && (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{file.additions}
                        </span>
                      )}
                      {file.deletions > 0 && (
                        <span className="text-red-500">-{file.deletions}</span>
                      )}
                    </>
                  )}
                </span>
              </button>
            );
          })}
          </FluidHoverList>
          {hiddenFileCount > 0 && (
            <button
              type="button"
              onClick={() => setFilesExpanded((v) => !v)}
              className="mt-0.5 flex h-5 w-full items-center justify-center rounded text-[10px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text-secondary)]"
            >
              {filesExpanded
                ? t('collapseFileList')
                : t(hiddenFileCount === 1 ? 'expandMoreFilesOne' : 'expandMoreFiles', {
                    count: hiddenFileCount,
                  })}
            </button>
          )}
        </div>
      )}

      {/* Footer Quiet Ghost Action Bar (NO repeated primary CTA buttons!) */}
      {hasRealWorktree && worktree && (
        <div className="flex items-center justify-between gap-0.5 border-t border-[var(--ag-border)] px-1.5 py-1 text-[11px]">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() =>
                onOpenDiff(targetId, displayName, displayColor, worktree.branchName, null)
              }
              title={t('reviewFullDiffTitle')}
              className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <Eye className="h-3 w-3" />
              <span>Diff</span>
            </button>

            {onOpenTerminal && worktree.worktreePath && (
              <button
                type="button"
                onClick={() =>
                  onOpenTerminal(
                    worktree.worktreePath!,
                    worktree.branchName ? shortBranchLabel(worktree.branchName) : displayName
                  )
                }
                title={t('openTerminalAtTitle', { path: worktree.worktreePath })}
                className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <TerminalIcon className="h-3 w-3" />
                <span>{t('terminal')}</span>
              </button>
            )}

            {onSync && (
              <button
                type="button"
                disabled={busyAction !== null || dirtyCount > 0}
                onClick={() => void runAction('sync', () => onSync(targetId))}
                title={
                  dirtyCount > 0
                    ? t(dirtyCount === 1 ? 'syncBlockedByDirtyOne' : 'syncBlockedByDirty', {
                        count: dirtyCount,
                      })
                    : t('syncRebaseTitle', { base: baseBranch })
                }
                className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-35"
              >
                <RefreshCw className={`h-3 w-3 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5">
            {onDeliver && (
              <div ref={deliverRef} className="relative">
                <button
                  type="button"
                  disabled={busyAction !== null || !hasAnyChanges}
                  onClick={() => setDeliverOpen((v) => !v)}
                  title={
                    hasAnyChanges
                      ? t('deliverTitle', { base: baseShort })
                      : t('noDeliverableChanges')
                  }
                  className={`ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-medium transition disabled:opacity-35 ${
                    deliverOpen
                      ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                      : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                  }`}
                >
                  {busyAction && busyAction !== 'sync' && busyAction !== 'switch' ? (
                    <OrbitalSpinner className="h-3 w-3" />
                  ) : (
                    <GitMerge className="h-3 w-3" />
                  )}
                  <span>{t('deliver')}</span>
                  <ChevronDown className="h-2.5 w-2.5 text-[var(--ag-text-muted)]" />
                </button>

                {deliverOpen && (
                  <div className="ukihashi-popover ukihashi-floating absolute right-0 bottom-full z-40 mb-1.5 w-60 rounded-xl p-2.5">
                    <div className="mb-2 flex items-center justify-between text-[10.5px] text-[var(--ag-text-muted)]">
                      <span className="truncate font-mono">→ {baseShort}</span>
                      <div className="inline-flex rounded-md bg-[var(--ag-subtle)] p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setDeliverStrategy('squash')}
                          className={`rounded px-1.5 py-0.5 transition ${
                            deliverStrategy === 'squash'
                              ? 'ukihashi-tab-active font-medium'
                              : 'text-[var(--ag-text-muted)]'
                          }`}
                        >
                          Squash
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeliverStrategy('merge')}
                          className={`rounded px-1.5 py-0.5 transition ${
                            deliverStrategy === 'merge'
                              ? 'ukihashi-tab-active font-medium'
                              : 'text-[var(--ag-text-muted)]'
                          }`}
                        >
                          Merge
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      placeholder={t('commitMessagePlaceholder')}
                      className="mb-2 h-7 w-full rounded-md bg-[var(--ag-subtle)] px-2 text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--ag-focus-ring)]"
                    />

                    <TahoeButton
                      variant="primary"
                      size="compact"
                      leadingIcon={<GitMerge className="h-3.5 w-3.5 shrink-0" />}
                      onClick={() => {
                        setDeliverOpen(false);
                        const msg = commitMessage.trim() || undefined;
                        setCommitMessage('');
                        void runAction(deliverStrategy, () =>
                          onDeliver(targetId, deliverStrategy, { commitMessage: msg })
                        );
                      }}
                      className="w-full text-[11px]"
                    >
                      <span className="truncate">
                        {t(deliverStrategy === 'squash' ? 'squashIntoBase' : 'mergeIntoBase', {
                          base: baseShort,
                        })}
                      </span>
                    </TahoeButton>

                    <div className="mt-1.5 border-t border-[var(--ag-border)] pt-1.5">
                      <FluidHoverList pillClassName="rounded-md" className="space-y-0.5">
                      {dirtyCount > 0 && (
                        <button
                          type="button"
                          data-fluid-item=""
                          onClick={() => {
                            setDeliverOpen(false);
                            const msg = commitMessage.trim() || undefined;
                            setCommitMessage('');
                            void runAction('commit', () =>
                              onDeliver(targetId, 'commit', { commitMessage: msg })
                            );
                          }}
                          className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                        >
                          <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0" />
                          {t('commitDirtyOnly', { count: dirtyCount })}
                        </button>
                      )}
                      <button
                        type="button"
                        data-fluid-item=""
                        onClick={() => {
                          setDeliverOpen(false);
                          const msg = commitMessage.trim() || undefined;
                          setCommitMessage('');
                          void runAction('push', () =>
                            onDeliver(targetId, 'push', { commitMessage: msg })
                          );
                        }}
                        className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                      >
                        <Upload className="h-3.5 w-3.5 shrink-0" />
                        {t('pushBranchToOrigin')}
                      </button>
                      <button
                        type="button"
                        data-fluid-item=""
                        onClick={() => {
                          setDeliverOpen(false);
                          const title = commitMessage.trim() || linkedTask?.title || undefined;
                          setCommitMessage('');
                          void runAction('pr', () => onDeliver(targetId, 'pr', { prTitle: title }));
                        }}
                        className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                      >
                        <GitPullRequest className="h-3.5 w-3.5 shrink-0" />
                        {t('pushAndCreatePr')}
                      </button>
                      </FluidHoverList>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label={t('moreActionsAria')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>

              {menuOpen && (
                <div className="ukihashi-popover ukihashi-floating absolute right-0 bottom-full z-40 mb-1 w-44 rounded-xl p-1">
                  <FluidHoverList pillClassName="rounded-md">
                  {agent && !isActiveBranch && onSwitchToWorktree && (
                    <button
                      type="button"
                      data-fluid-item=""
                      disabled={isWorking}
                      onClick={() => {
                        setMenuOpen(false);
                        void runAction('switch', () => onSwitchToWorktree(agent.id, worktree.id));
                      }}
                      className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)] disabled:opacity-40"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t('setActiveBranch')}
                    </button>
                  )}
                  {agent && !agent.isRemote && !agent.existingSession && onCreateBranchForAgent && (
                    <button
                      type="button"
                      data-fluid-item=""
                      onClick={() => {
                        setMenuOpen(false);
                        onCreateBranchForAgent(agent.id);
                      }}
                      className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('forkNewBranch')}
                    </button>
                  )}
                  {worktree.worktreePath && (
                    <button
                      type="button"
                      data-fluid-item=""
                      onClick={() => {
                        setMenuOpen(false);
                        void onOpenPath(worktree.worktreePath!);
                      }}
                      className="relative z-10 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      {t('openInFinder')}
                    </button>
                  )}
                  {onRemoveWorktree && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void onRemoveWorktree(targetId);
                      }}
                      className="relative z-10 mt-0.5 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('removeWorktree')}
                    </button>
                  )}
                  </FluidHoverList>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
