import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  FolderGit2,
  FolderOpen,
  History,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApprovalRequest,
  GitBranchInfo,
  PolicyConfig,
  Room,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import { useT } from '../i18n';
import { runsMessages } from '../i18n/messages/runs';
import { GitBranchPicker } from './GitBranchPicker';
import { Collapsible, OrbitalSpinner } from './MotionPrimitives';
import { WorkspaceRunCard, type DeliverAction } from './WorkspaceRunCard';

export interface WorkspaceRunsTabProps {
  room: Room | null;
  agents: AgentProfile[];
  tasks: TaskItem[];
  worktrees: WorktreeInfo[];
  approvals: ApprovalRequest[];
  policy: PolicyConfig;
  agentActivities?: AgentActivitySnapshot[];
  mcpTelemetry?: AgentMcpTelemetry[];
  branches?: GitBranchInfo[];
  onBranchesLoaded?: (branches: GitBranchInfo[]) => void;
  defaultMergeStrategy?: 'squash' | 'merge';
  resolvedDark?: boolean;
  focusedAgentId?: string | null;
  onBindRepo: () => Promise<void>;
  onChangeRoomBaseBranch: (branchName: string) => Promise<void>;
  onCreateWorktree: (input: {
    agentId?: string | null;
    taskId?: string | null;
    baseBranch: string;
    branchName?: string;
    activate?: boolean;
  }) => Promise<void>;
  onSwitchAgentWorktree: (agentId: string, worktreeId: string) => Promise<void>;
  onRefreshWorktrees: () => Promise<void>;
  onOpenDiff: (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null,
    initialFilePath?: string | null
  ) => void;
  onOpenTerminal?: (cwd: string, title: string) => void;
  onSyncWorktree: (targetId: string) => Promise<void>;
  onDeliverWorktree: (
    targetId: string,
    action: DeliverAction,
    options?: { commitMessage?: string; prTitle?: string }
  ) => Promise<void>;
  onRemoveWorktree: (targetId: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
  onResolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onOpenGlobalPolicySettings?: () => void;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onCopySwitchPrompt?: (agent: AgentProfile, worktree: WorktreeInfo) => void;
  onWakeAgent?: (agentId: string) => Promise<void>;
  onStopAgent?: (agentId: string) => Promise<void>;
  onJumpToTask?: (taskId: string) => void;
}

interface RunEntry {
  key: string;
  worktree: WorktreeInfo | null;
  agent: AgentProfile | null;
  pendingApprovals: ApprovalRequest[];
  urgency: number;
}

type HistoryStatusKey =
  | 'approvalStatusApproved'
  | 'approvalStatusRejected'
  | 'approvalStatusExpired';

const HISTORY_STATUS_LABEL: Record<string, { labelKey: HistoryStatusKey; cls: string }> = {
  approved: { labelKey: 'approvalStatusApproved', cls: 'text-emerald-600 dark:text-emerald-400' },
  rejected: { labelKey: 'approvalStatusRejected', cls: 'text-red-500' },
  expired: { labelKey: 'approvalStatusExpired', cls: 'text-[var(--ag-text-muted)]' },
};

const RISK_LEVEL_KEY: Record<string, 'riskCritical' | 'riskHigh' | 'riskMedium' | 'riskLow'> = {
  critical: 'riskCritical',
  high: 'riskHigh',
  medium: 'riskMedium',
  low: 'riskLow',
};

export const WorkspaceRunsTab: React.FC<WorkspaceRunsTabProps> = ({
  room,
  agents,
  tasks,
  worktrees,
  approvals,
  policy,
  agentActivities = [],
  mcpTelemetry = [],
  branches,
  onBranchesLoaded,
  defaultMergeStrategy = 'squash',
  resolvedDark = false,
  focusedAgentId = null,
  onBindRepo,
  onChangeRoomBaseBranch,
  onCreateWorktree,
  onSwitchAgentWorktree,
  onRefreshWorktrees,
  onOpenDiff,
  onOpenTerminal,
  onSyncWorktree,
  onDeliverWorktree,
  onRemoveWorktree,
  onOpenPath,
  onResolveApproval,
  onOpenGlobalPolicySettings,
  onCopyAgentPrompt,
  onCopySwitchPrompt,
  onWakeAgent,
  onStopAgent,
  onJumpToTask,
}) => {
  const { t } = useT(runsMessages);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newBaseBranch, setNewBaseBranch] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newAgentId, setNewAgentId] = useState('');
  const [newTaskId, setNewTaskId] = useState('');
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const openCreateForm = (presetAgentId?: string) => {
    setNewBaseBranch(room?.baseBranch || 'main');
    setNewBranchName('');
    setNewAgentId(presetAgentId ?? '');
    setNewTaskId('');
    setCreating(true);
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshWorktrees();
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreateSubmit = async () => {
    if (!room || submittingCreate) return;
    setSubmittingCreate(true);
    try {
      await onCreateWorktree({
        baseBranch: newBaseBranch.trim() || room.baseBranch,
        branchName: newBranchName.trim() || undefined,
        agentId: newAgentId || null,
        taskId: newTaskId || null,
        activate: Boolean(newAgentId),
      });
      setCreating(false);
      setNewBranchName('');
      setNewTaskId('');
    } finally {
      setSubmittingCreate(false);
    }
  };

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const activityByAgentId = useMemo(
    () => new Map(agentActivities.map((a) => [a.agentId, a])),
    [agentActivities]
  );
  const telemetryByName = useMemo(
    () => new Map(mcpTelemetry.map((t) => [t.agentName.toLowerCase(), t])),
    [mcpTelemetry]
  );

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const taskCodes = useMemo(() => {
    const sorted = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const map = new Map<string, string>();
    sorted.forEach((t, idx) => map.set(t.id, `T-${idx + 1}`));
    return map;
  }, [tasks]);

  const currentLeadId =
    room?.mode === 'coordinator'
      ? (agents.find((a) => a.id === room.leadAgentId)?.id ??
          agents.find((a) => a.role === 'lead')?.id ??
          null)
      : null;

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending' || a.status === 'executing'),
    [approvals]
  );
  const historyApprovals = useMemo(
    () => approvals.filter((a) => a.status !== 'pending' && a.status !== 'executing'),
    [approvals]
  );

  const siblingCountByAgent = useMemo(() => {
    const map = new Map<string, number>();
    for (const wt of worktrees) {
      if (!wt.agentId || !wt.exists) continue;
      map.set(wt.agentId, (map.get(wt.agentId) ?? 0) + 1);
    }
    return map;
  }, [worktrees]);

  const { entries, orphanApprovals } = useMemo(() => {
    const raw: RunEntry[] = [];
    const matchedApprovalIds = new Set<string>();
    const coveredAgentIds = new Set<string>();

    if (room?.repoPath) {
      for (const wt of worktrees) {
        const ag = wt.agentId ? (agentById.get(wt.agentId) ?? null) : null;
        if (ag) coveredAgentIds.add(ag.id);

        const cardApprovals = pendingApprovals.filter((ap) => {
          if (matchedApprovalIds.has(ap.id)) return false;
          if (ap.worktreeId && !wt.id.startsWith('placeholder:') && ap.worktreeId === wt.id) {
            return true;
          }
          if (
            !ap.worktreeId &&
            ag &&
            ap.agentId === ag.id &&
            wt.isActiveForAgent !== false
          ) {
            return true;
          }
          return false;
        });
        cardApprovals.forEach((ap) => matchedApprovalIds.add(ap.id));

        const isWorking = ag?.status === 'working' || ag?.status === 'thinking';
        const hasMergeConflict = wt.conflictsWith.some((c) => c.hasMergeConflict);
        const hasOverlap = wt.conflictsWith.length > 0;
        const hasChanges = wt.changedFiles.length > 0 || wt.aheadCount > 0;
        const urgency =
          (cardApprovals.length > 0 ? 1000 : 0) +
          (hasMergeConflict ? 500 : hasOverlap ? 300 : 0) +
          (isWorking ? 200 : 0) +
          (wt.isActiveForAgent !== false ? 40 : 0) +
          (hasChanges ? 25 : 0) +
          (ag?.status === 'listening' ? 10 : 0);

        raw.push({
          key: wt.id,
          worktree: wt,
          agent: ag,
          pendingApprovals: cardApprovals,
          urgency,
        });
      }
    }

    // Add agents not yet covered (e.g. room without repo, or newly added before refresh)
    for (const ag of agents) {
      if (coveredAgentIds.has(ag.id)) continue;
      const cardApprovals = pendingApprovals.filter(
        (ap) => !matchedApprovalIds.has(ap.id) && ap.agentId === ag.id
      );
      cardApprovals.forEach((ap) => matchedApprovalIds.add(ap.id));
      const isWorking = ag.status === 'working' || ag.status === 'thinking';
      const urgency =
        (cardApprovals.length > 0 ? 1000 : 0) +
        (isWorking ? 200 : 0) +
        (ag.status === 'listening' ? 10 : 0);
      raw.push({
        key: `agent:${ag.id}`,
        worktree: null,
        agent: ag,
        pendingApprovals: cardApprovals,
        urgency,
      });
    }

    raw.sort((a, b) => b.urgency - a.urgency);

    const orphans = pendingApprovals.filter((ap) => !matchedApprovalIds.has(ap.id));
    return { entries: raw, orphanApprovals: orphans };
  }, [agents, agentById, pendingApprovals, room?.repoPath, worktrees]);

  if (!room) return null;

  const localAgents = agents.filter((a) => !a.isRemote && !a.existingSession);
  const unboundTasks = tasks.filter((t) =>
    t.status !== 'done' && !t.worktreeId && !(t.assignedAgentId && agentById.get(t.assignedAgentId)?.existingSession)
  );
  const repoShortName = room.repoPath
    ? room.repoPath.split(/[/\\]/).filter(Boolean).pop() || room.repoPath
    : '';

  return (
    <div className="flex h-full flex-col text-xs select-none">
      {/* Compact single-line repo baseline toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-[var(--ag-border)] px-2.5 py-2">
        {room.repoPath ? (
          <>
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void onBindRepo()}
                title={t('currentProjectTitle', { path: room.repoPath })}
                className="inline-flex h-6 max-w-[92px] items-center gap-1 rounded-md px-1 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <span className="truncate">{repoShortName}</span>
              </button>
              <span className="text-[var(--ag-border-strong)]">/</span>
              <GitBranchPicker
                roomId={room.id}
                value={room.baseBranch}
                branches={branches}
                onBranchesLoaded={onBranchesLoaded}
                onChange={onChangeRoomBaseBranch}
                allowRemote={false}
                title={t('defaultBaseBranchTitle', { branch: room.baseBranch })}
              />
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => (creating ? setCreating(false) : openCreateForm())}
                title={t('createWorktreeBranchTitle')}
                className={`ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md transition ${
                  creating
                    ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Plus className={`h-3.5 w-3.5 transition-transform ${creating ? 'rotate-45' : ''}`} />
              </button>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                title={t('refreshBranchStatusTitle')}
                className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              {onOpenGlobalPolicySettings && (
                <button
                  type="button"
                  onClick={onOpenGlobalPolicySettings}
                  title={
                    policy.enforceWorktreeBoundary
                      ? t('policyGuardTitleEnabled')
                      : t('policyGuardTitleDisabled')
                  }
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <Shield className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5 px-1 text-[11px] text-[var(--ag-text-muted)]">
              <FolderOpen className="h-3.5 w-3.5" />
              {t('unboundProject')}
            </span>
            <div className="flex items-center gap-1">
              {onOpenGlobalPolicySettings && (
                <button
                  type="button"
                  onClick={onOpenGlobalPolicySettings}
                  title={t('approvalPolicySettingsTitle')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <Shield className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void onBindRepo()}
                className="ukihashi-press inline-flex h-6 items-center rounded-md bg-[var(--ag-primary-bg)] px-2 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90"
              >
                {t('bindProject')}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {/* Inline Create Worktree Form (single Primary CTA while open) */}
        <Collapsible open={creating && Boolean(room.repoPath)}>
          <div className="mb-1 rounded-xl bg-[var(--ag-elevated)] p-3 shadow-sm ring-1 ring-[var(--ag-border-strong)]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--ag-text)]">
                {t('createIsolatedBranch')}
              </span>
              <GitBranchPicker
                roomId={room.id}
                value={newBaseBranch || room.baseBranch}
                branches={branches}
                onBranchesLoaded={onBranchesLoaded}
                onChange={setNewBaseBranch}
                align="right"
                title={t('selectBaseBranchTitle')}
              />
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateSubmit();
                  if (e.key === 'Escape') setCreating(false);
                }}
                placeholder={t('branchNamePlaceholder')}
                className="h-7 w-full rounded-md bg-[var(--ag-canvas)] px-2 font-mono text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)] placeholder:font-sans placeholder:text-[var(--ag-text-muted)] focus:ring-[var(--ag-accent)]"
              />

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newAgentId}
                  onChange={(e) => setNewAgentId(e.target.value)}
                  className="h-7 min-w-0 rounded-md bg-[var(--ag-canvas)] px-1.5 text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)]"
                >
                  <option value="">{t('memberUnassignedOption')}</option>
                  {localAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>

                <select
                  value={newTaskId}
                  onChange={(e) => setNewTaskId(e.target.value)}
                  className="h-7 min-w-0 rounded-md bg-[var(--ag-canvas)] px-1.5 text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)]"
                >
                  <option value="">{t('taskUnlinkedOption')}</option>
                  {unboundTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {taskCodes.get(t.id)} {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-6 rounded-md px-2 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={submittingCreate}
                onClick={() => void handleCreateSubmit()}
                className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-50"
              >
                {submittingCreate && <OrbitalSpinner className="h-3 w-3" />}
                {t('createBranch')}
              </button>
            </div>
          </div>
        </Collapsible>

        {/* Unassigned Pending Approvals */}
        {orphanApprovals.length > 0 && (
          <div className="space-y-1.5">
            {orphanApprovals.map((ap) => (
              <div
                key={ap.id}
                className="rounded-xl bg-[var(--ag-subtle)] p-2.5 ring-1 ring-[var(--ag-border-strong)]"
              >
                <div className="flex items-center justify-between gap-2 text-[10.5px] font-medium text-[var(--ag-text)]">
                  <span className="inline-flex items-center gap-1">
                    <ShieldAlert className="h-3.5 w-3.5 text-red-500" />
                    {ap.agentName} · {t('statusPendingApproval')}
                  </span>
                  <span className="text-[10px] text-[var(--ag-text-muted)]">
                    {RISK_LEVEL_KEY[ap.riskLevel] ? t(RISK_LEVEL_KEY[ap.riskLevel]) : ap.riskLevel}
                  </span>
                </div>
                <div className="mt-1 break-all font-mono text-[10.5px] text-[var(--ag-text)]">
                  {ap.command}
                </div>
                <div className="mt-2 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => void onResolveApproval(ap.id, 'rejected')}
                    className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] text-[var(--ag-text-secondary)] hover:bg-red-500/15 hover:text-red-500"
                  >
                    <X className="h-3 w-3" />
                    {t('reject')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onResolveApproval(ap.id, 'approved')}
                    className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-primary-bg)] px-2 text-[10.5px] font-medium text-[var(--ag-primary-text)] hover:opacity-90"
                  >
                    <Check className="h-3 w-3" />
                    {t('approve')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Unified Run / Worktree Cards */}
        {entries.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-[var(--ag-text-muted)]">
            <FolderGit2 className="mx-auto mb-2 h-5 w-5 opacity-60" />
            <p className="font-medium text-[var(--ag-text-secondary)]">{t('emptyRunsTitle')}</p>
            <p className="mt-0.5">{t('emptyRunsHint')}</p>
          </div>
        ) : (
          entries.map((entry) => {
            const linkedTask = entry.worktree?.taskId
              ? (taskById.get(entry.worktree.taskId) ?? null)
              : null;
            const linkedTaskCode = linkedTask ? (taskCodes.get(linkedTask.id) ?? null) : null;
            const isHighlighted = Boolean(
              focusedAgentId &&
                entry.agent?.id === focusedAgentId &&
                entry.worktree?.isActiveForAgent !== false
            );
            return (
              <WorkspaceRunCard
                key={entry.key}
                worktree={entry.worktree}
                agent={entry.agent}
                isLead={Boolean(entry.agent && entry.agent.id === currentLeadId)}
                activity={entry.agent ? activityByAgentId.get(entry.agent.id) : undefined}
                telemetry={
                  entry.agent ? telemetryByName.get(entry.agent.name.toLowerCase()) : undefined
                }
                linkedTask={linkedTask}
                linkedTaskCode={linkedTaskCode}
                siblingWorktreeCount={
                  entry.agent ? (siblingCountByAgent.get(entry.agent.id) ?? 1) : 1
                }
                pendingApprovals={entry.pendingApprovals}
                defaultMergeStrategy={defaultMergeStrategy}
                resolvedDark={resolvedDark}
                highlighted={isHighlighted}
                hasRepo={Boolean(room.repoPath)}
                onOpenDiff={onOpenDiff}
                onOpenTerminal={onOpenTerminal}
                onSync={onSyncWorktree}
                onDeliver={onDeliverWorktree}
                onSwitchToWorktree={onSwitchAgentWorktree}
                onCreateBranchForAgent={room.repoPath ? openCreateForm : undefined}
                onRemoveWorktree={onRemoveWorktree}
                onOpenPath={onOpenPath}
                onResolveApproval={onResolveApproval}
                onCopyAgentPrompt={onCopyAgentPrompt}
                onCopySwitchPrompt={onCopySwitchPrompt}
                onWakeAgent={onWakeAgent}
                onStopAgent={onStopAgent}
                onJumpToTask={onJumpToTask}
              />
            );
          })
        )}

        {/* Collapsible Approval History (replaces standalone Approvals tab cleanly) */}
        {historyApprovals.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="flex h-7 w-full items-center justify-between rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text-secondary)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <History className="h-3 w-3" />
                {t('approvalHistory')}
                <span className="font-mono text-[10px] tabular-nums">
                  {historyApprovals.length}
                </span>
              </span>
              <ChevronRight
                className={`h-3 w-3 transition-transform ${historyOpen ? 'rotate-90' : ''}`}
              />
            </button>

            <Collapsible open={historyOpen}>
              <div className="mt-1 space-y-1">
                {historyApprovals.slice(0, 30).map((ap) => {
                  const st = HISTORY_STATUS_LABEL[ap.status] ?? HISTORY_STATUS_LABEL.expired;
                  const expanded = expandedHistoryId === ap.id;
                  return (
                    <div key={ap.id} className="rounded-lg bg-[var(--ag-subtle)] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedHistoryId(expanded ? null : ap.id)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate font-mono text-[10px] text-[var(--ag-text-secondary)]">
                          {ap.command}
                        </span>
                        <span className={`shrink-0 text-[10px] font-medium ${st.cls}`}>
                          {t(st.labelKey)}
                        </span>
                      </button>
                      {expanded && (
                        <div className="mt-1.5 space-y-1 border-t border-[var(--ag-border)] pt-1.5 text-[10px] text-[var(--ag-text-muted)]">
                          <div>
                            {ap.agentName} ·{' '}
                            {RISK_LEVEL_KEY[ap.riskLevel]
                              ? t(RISK_LEVEL_KEY[ap.riskLevel])
                              : ap.riskLevel}
                            {ap.exitCode !== null
                              ? ` · ${t('approvalExitCode', { code: ap.exitCode })}`
                              : ''}
                          </div>
                          {ap.decisionNote && <div>{ap.decisionNote}</div>}
                          {ap.output && (
                            <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded bg-[var(--ag-canvas)] p-1.5 font-mono text-[9.5px] text-[var(--ag-text-secondary)]">
                              {ap.output.slice(0, 1200)}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Collapsible>
          </div>
        )}
      </div>
    </div>
  );
};
