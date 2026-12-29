import { WorkspaceActions } from './Workspace';
import { workspaceMessages } from '../i18n/messages/workspace';
import { useImeGuard } from '../utils/ime';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  Clock3,
  Coins,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  Link2,
  ListTodo,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  ApprovalRequest,
  DeliverablePayload,
  GitBranchInfo,
  MemberUsageSummary,
  Message,
  ProjectHistorySnapshot,
  ProjectHistoryTaskEntry,
  Room,
  RoomUsageSummary,
  TaskItem,
  TaskStatus,
  TaskUsageSummary,
  WorktreeInfo,
} from '../../shared/types';
import { formatStoredModelLabel } from '../../shared/model-selection';
import { formatCompactTokens, formatUsdCost } from '../../shared/usage';
import { translateFrom, useT, type ResolvedLocale } from '../i18n';
import { tasksMessages } from '../i18n/messages/tasks';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { GitBranchPicker } from './GitBranchPicker';
import { Collapsible, TaskStatusGlyph } from './MotionPrimitives';
import { OneLightDot, TahoeButton } from './TahoePrimitives';
import type { NewTask, TaskPatch } from './TaskBoard';

interface TasksTabProps {
  room?: Room | null;
  tasks: TaskItem[];
  agents: AgentProfile[];
  messages?: Message[];
  usage?: RoomUsageSummary | null;
  worktrees?: WorktreeInfo[];
  approvals?: ApprovalRequest[];
  branches?: GitBranchInfo[];
  onBranchesLoaded?: (branches: GitBranchInfo[]) => void;
  focusedTaskId?: string | null;
  resolvedDark?: boolean;
  onCreateTask: (input: NewTask) => Promise<TaskItem | null | void>;
  onUpdateTask: (taskId: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDispatchTask?: (
    task: TaskItem,
    agent: AgentProfile,
    options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
  ) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onOpenConnectModal?: () => void;
  onViewAgentDiff?: (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null
  ) => Promise<void>;
  onFocusAgentRun?: (agentId: string) => void;
  onSelectRoom?: (roomId: string) => void;
  onOpenFile?: (relativePath: string, name?: string, worktreeId?: string | null) => void;
}

type TasksPanelMode = 'tasks' | 'history';
type HistoryScope = 'project' | 'room';

type TaskStatusLabelKey =
  | 'statusTodo'
  | 'statusQueued'
  | 'statusInProgress'
  | 'statusBlocked'
  | 'statusReview'
  | 'statusDone';

const STATUS_META: Record<
  TaskStatus,
  { labelKey: TaskStatusLabelKey; color: string }
> = {
  in_progress: { labelKey: 'statusInProgress', color: 'text-[var(--ag-accent)]' },
  queued: { labelKey: 'statusQueued', color: 'text-[var(--ag-text-secondary)]' },
  todo: { labelKey: 'statusTodo', color: 'text-[var(--ag-text-muted)]' },
  review: { labelKey: 'statusReview', color: 'text-[var(--ag-text-secondary)]' },
  blocked: { labelKey: 'statusBlocked', color: 'text-red-500' },
  done: { labelKey: 'statusDone', color: 'text-emerald-500' },
};

const GROUPS: Array<{ id: TaskStatus; labelKey: TaskStatusLabelKey; statuses: TaskStatus[] }> = [
  { id: 'in_progress', labelKey: 'statusInProgress', statuses: ['in_progress'] },
  { id: 'todo', labelKey: 'statusTodo', statuses: ['queued', 'todo'] },
  { id: 'review', labelKey: 'statusReview', statuses: ['review'] },
  { id: 'blocked', labelKey: 'statusBlocked', statuses: ['blocked'] },
  { id: 'done', labelKey: 'statusDone', statuses: ['done'] },
];

const SELECTABLE_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'review', 'blocked', 'done'];

const FALLBACK_MEMBER_COLORS = [
  '#10b981',
  '#3b82f6',
  '#d97706',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#6366f1',
];

function agentAvatarTone(agent: AgentProfile | undefined): AvatarStatusTone {
  if (!agent) return 'none';
  if (agent.status === 'working' || agent.status === 'thinking') return 'working';
  if (agent.status === 'listening') return 'listening';
  if (agent.status === 'waiting_approval') return 'approval';
  if (agent.status === 'error') return 'error';
  return 'idle';
}

function isAgentOffline(agent: AgentProfile | undefined): boolean {
  if (!agent) return false;
  return (
    agent.provider === 'mcp_external' &&
    agent.status !== 'listening' &&
    agent.status !== 'working' &&
    agent.status !== 'thinking'
  );
}

function formatRelativeTime(iso: string | null | undefined, locale: ResolvedLocale): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 45) return translateFrom(tasksMessages, locale, 'relativeJustNow');
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  const days = Math.floor(diffSec / 86_400);
  if (days === 1) return translateFrom(tasksMessages, locale, 'relativeYesterday');
  if (days < 30) return `${days}d`;
  return new Date(ts).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

function formatShortDateTime(iso: string | null | undefined, locale: ResolvedLocale): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleString(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationCompact(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function pickMemberColor(
  memberName: string,
  agentByName: Map<string, AgentProfile>,
  index: number
): string {
  const found = agentByName.get(memberName.trim().toLowerCase());
  if (found?.color) return found.color;
  return FALLBACK_MEMBER_COLORS[index % FALLBACK_MEMBER_COLORS.length];
}

function extractDeliverablesForTask(
  task: TaskItem,
  assignee: AgentProfile | undefined,
  messages: Message[]
): Array<{
  messageId: number;
  author: string;
  summary: string;
  filesModified: string[];
  verification: string;
  knownIssues?: string | null;
  createdAt: string;
}> {
  const createdMs = Date.parse(task.createdAt);
  const endMs = Date.parse(task.completedAt || task.updatedAt);
  const titleNeedle = task.title.trim();
  const out: Array<{
    messageId: number;
    author: string;
    summary: string;
    filesModified: string[];
    verification: string;
    knownIssues?: string | null;
    createdAt: string;
  }> = [];

  for (const msg of messages) {
    if (msg.authorType === 'system') continue;
    const meta = msg.metadata ?? {};
    const rawDeliv =
      meta.deliverable && typeof meta.deliverable === 'object'
        ? (meta.deliverable as DeliverablePayload)
        : null;
    if (!rawDeliv) continue;

    const explicitMatch =
      meta.dispatchedTaskId === task.id ||
      meta.taskId === task.id ||
      (Array.isArray(meta.dispatchedTaskIds) && meta.dispatchedTaskIds.includes(task.id));
    const titleMatch = titleNeedle.length >= 3 && msg.body.includes(titleNeedle);
    let windowMatch = false;
    if (assignee && !explicitMatch) {
      const msgMs = Date.parse(msg.createdAt);
      if (
        msg.author.trim().toLowerCase() === assignee.name.trim().toLowerCase() &&
        Number.isFinite(msgMs) &&
        Number.isFinite(createdMs) &&
        msgMs >= createdMs - 60_000 &&
        (!Number.isFinite(endMs) || msgMs <= endMs + 5 * 60_000)
      ) {
        windowMatch = true;
      }
    }
    if (!explicitMatch && !titleMatch && !windowMatch) continue;
    out.push({
      messageId: msg.id,
      author: rawDeliv.author || msg.author,
      summary: rawDeliv.summary || '',
      filesModified: Array.isArray(rawDeliv.filesModified) ? rawDeliv.filesModified : [],
      verification: rawDeliv.verification || '',
      knownIssues: rawDeliv.knownIssues ?? null,
      createdAt: msg.createdAt,
    });
  }
  return out.slice(-3);
}

const MemberUsageBarAndRows: React.FC<{
  members: MemberUsageSummary[];
  totalTokens: number;
  agentByName: Map<string, AgentProfile>;
  showTaskCount?: boolean;
}> = ({ members, totalTokens, agentByName, showTaskCount = false }) => {
  const { t } = useT(tasksMessages);
  if (members.length === 0) return null;
  const denom = Math.max(1, totalTokens);

  return (
    <div className="space-y-1.5">
      {totalTokens > 0 && (
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--ag-hover)]">
          {members.map((m, idx) => {
            const pct = Math.max(2, (m.totalTokens / denom) * 100);
            const color = pickMemberColor(m.agentName, agentByName, idx);
            return (
              <div
                key={`${m.agentName}-${idx}`}
                style={{ width: `${pct}%`, backgroundColor: color }}
                title={`${m.agentName}: ${formatCompactTokens(m.totalTokens)} (${Math.round((m.totalTokens / denom) * 100)}%)`}
                className="h-full transition-all duration-200"
              />
            );
          })}
        </div>
      )}
      <div className="space-y-1">
        {members.map((m, idx) => {
          const color = pickMemberColor(m.agentName, agentByName, idx);
          const pct = totalTokens > 0 ? Math.round((m.totalTokens / denom) * 100) : 0;
          const costStr = formatUsdCost(m.costUsd);
          const quotaDelta = m.quotaPrimaryDeltaPct ?? m.quotaSecondaryDeltaPct;
          return (
            <div
              key={`${m.agentName}-${idx}`}
              className="flex items-center justify-between gap-2 text-[10.5px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate font-medium text-[var(--ag-text)]">{m.agentName}</span>
                {showTaskCount && m.taskCount > 0 ? (
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                    {t('historyMemberTasksTurns', { tasks: m.taskCount, turns: m.turnCount })}
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                    {t('historyMemberTurnsOnly', { turns: m.turnCount })}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-secondary)]">
                <span>{formatCompactTokens(m.totalTokens)}</span>
                {totalTokens > 0 && (
                  <span className="text-[var(--ag-text-muted)]">{pct}%</span>
                )}
                {quotaDelta !== null && quotaDelta > 0 && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {t('historyQuotaDelta', { pct: quotaDelta })}
                  </span>
                )}
                {costStr && <span className="text-[var(--ag-text-muted)]">{costStr}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const TaskUsagePanel: React.FC<{
  usage: TaskUsageSummary;
  agentByName: Map<string, AgentProfile>;
}> = ({ usage, agentByName }) => {
  const { t } = useT(tasksMessages);
  const costStr = formatUsdCost(usage.costUsd);
  const quotaDelta = usage.quotaPrimaryDeltaPct ?? usage.quotaSecondaryDeltaPct;

  return (
    <div className="space-y-1.5 border-t border-[var(--ag-border)] pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ag-text-secondary)]">
          <Coins className="h-2.5 w-2.5 opacity-75" />
          {t('historyTokenUsageHeading')}
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ag-text)]">
          <span>{t('historyTokensCompact', { tokens: formatCompactTokens(usage.totalTokens) })}</span>
          {quotaDelta !== null && quotaDelta > 0 && (
            <span className="text-amber-600 dark:text-amber-400">
              {t('historyQuotaDelta', { pct: quotaDelta })}
            </span>
          )}
          {costStr && <span className="text-[var(--ag-text-muted)]">{costStr}</span>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
        <span>
          {t('historyTokenInOut', {
            input: formatCompactTokens(usage.inputTokens),
            output: formatCompactTokens(usage.outputTokens),
          })}
        </span>
        {usage.cachedInputTokens > 0 && (
          <span>
            {t('historyTokenCached', { cached: formatCompactTokens(usage.cachedInputTokens) })}
          </span>
        )}
      </div>
      {usage.byMember.length > 0 && (
        <MemberUsageBarAndRows
          members={usage.byMember}
          totalTokens={usage.totalTokens}
          agentByName={agentByName}
        />
      )}
    </div>
  );
};

export const TasksTab: React.FC<TasksTabProps> = ({
  room = null,
  tasks,
  agents,
  messages = [],
  usage = null,
  worktrees = [],
  approvals = [],
  branches,
  onBranchesLoaded,
  focusedTaskId = null,
  resolvedDark = false,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onDispatchTask,
  onCopyAgentPrompt,
  onOpenConnectModal,
  onViewAgentDiff,
  onFocusAgentRun,
  onSelectRoom,
  onOpenFile,
}) => {
  const { t, locale } = useT(tasksMessages);
  const actions = React.useContext(WorkspaceActions);
  const { t: label } = useT(workspaceMessages);
  const { compositionProps, isImeEvent } = useImeGuard();
  const [panelMode, setPanelMode] = useState<TasksPanelMode>('tasks');
  const [historyScope, setHistoryScope] = useState<HistoryScope>('project');
  const [historyDoneOnly, setHistoryDoneOnly] = useState(false);
  const [historyData, setHistoryData] = useState<ProjectHistorySnapshot | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState<string>('');
  const [newIsolatedWorktree, setNewIsolatedWorktree] = useState(false);
  const canIsolate = Boolean(room?.repoPath && !agents.find(a => a.id === newAssigneeId)?.existingSession);
  const [newBaseBranch, setNewBaseBranch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [statusMenuTaskId, setStatusMenuTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const createTitleRef = useRef<HTMLInputElement | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    done: false,
  });

  useEffect(() => {
    if (focusedTaskId) {
      setPanelMode('tasks');
      setExpandedTaskId(focusedTaskId);
    }
  }, [focusedTaskId]);

  useEffect(() => {
    if (creating && panelMode === 'tasks') {
      const raf = requestAnimationFrame(() => createTitleRef.current?.focus());
      return () => cancelAnimationFrame(raf);
    }
  }, [creating, panelMode]);

  useEffect(() => {
    if (editingTaskId && editingTaskId !== expandedTaskId) {
      setEditingTaskId(null);
    }
    if (confirmDeleteTaskId && confirmDeleteTaskId !== expandedTaskId) {
      setConfirmDeleteTaskId(null);
    }
  }, [expandedTaskId, editingTaskId, confirmDeleteTaskId]);

  useEffect(() => {
    if (creating && room?.baseBranch && !newBaseBranch) {
      setNewBaseBranch(room.baseBranch);
    }
  }, [creating, room?.baseBranch, newBaseBranch]);

  const effectiveScope: HistoryScope = room?.repoPath ? historyScope : 'room';

  const loadHistory = useCallback(async () => {
    if (!room?.id || !window.ukihashi?.getProjectHistory) {
      setHistoryData(null);
      return;
    }
    setHistoryLoading(true);
    try {
      const snap = await window.ukihashi.getProjectHistory(room.id, effectiveScope);
      setHistoryData(snap);
    } catch {
      // keep previous snapshot on transient failure
    } finally {
      setHistoryLoading(false);
    }
  }, [room?.id, effectiveScope]);

  const usageRefreshKey = usage?.totals.totalTokens ?? 0;
  const tasksRefreshKey = `${tasks.length}:${tasks.map((tk) => `${tk.id}:${tk.status}:${tk.updatedAt}`).join('|')}`;

  useEffect(() => {
    if (panelMode !== 'history') return;
    void loadHistory();
  }, [panelMode, loadHistory, usageRefreshKey, tasksRefreshKey]);

  const taskCodes = useMemo(() => {
    const sorted = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const map = new Map<string, string>();
    sorted.forEach((tk, idx) => map.set(tk.id, `T-${idx + 1}`));
    return map;
  }, [tasks]);

  const agentByName = useMemo(
    () => new Map(agents.map((a) => [a.name.trim().toLowerCase(), a])),
    [agents]
  );

  const worktreeById = useMemo(
    () => new Map(worktrees.map((w) => [w.id, w])),
    [worktrees]
  );

  const worktreeByAgentId = useMemo(() => {
    const map = new Map<string, WorktreeInfo>();
    for (const w of worktrees) {
      if (!w.agentId) continue;
      if (!map.has(w.agentId) || w.isActiveForAgent) {
        map.set(w.agentId, w);
      }
    }
    return map;
  }, [worktrees]);

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals]
  );

  const openTasksCount = useMemo(
    () => tasks.filter((tk) => tk.status !== 'done').length,
    [tasks]
  );
  const doneTasksCount = useMemo(
    () => tasks.filter((tk) => tk.status === 'done').length,
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((tk) => {
      const code = (taskCodes.get(tk.id) ?? '').toLowerCase();
      return (
        tk.title.toLowerCase().includes(q) ||
        (tk.description || '').toLowerCase().includes(q) ||
        code.includes(q)
      );
    });
  }, [tasks, query, taskCodes]);

  const filteredHistoryEntries = useMemo<ProjectHistoryTaskEntry[]>(() => {
    if (!historyData) return [];
    const q = query.trim().toLowerCase();
    return historyData.entries.filter((entry) => {
      if (historyDoneOnly && entry.task.status !== 'done') return false;
      if (!q) return true;
      const inTitle = entry.task.title.toLowerCase().includes(q);
      const inDesc = (entry.task.description || '').toLowerCase().includes(q);
      const inCode = entry.taskCode.toLowerCase().includes(q);
      const inRoom = entry.roomName.toLowerCase().includes(q);
      const inAssignee = (entry.assigneeName || '').toLowerCase().includes(q);
      const inDeliv = entry.deliverables.some(
        (d) =>
          d.summary.toLowerCase().includes(q) ||
          d.filesModified.some((f) => f.toLowerCase().includes(q))
      );
      const inMembers = entry.usage?.byMember.some((m) =>
        m.agentName.toLowerCase().includes(q)
      );
      return Boolean(inTitle || inDesc || inCode || inRoom || inAssignee || inDeliv || inMembers);
    });
  }, [historyData, query, historyDoneOnly]);

  const filteredStandaloneDeliverables = useMemo(() => {
    if (!historyData) return [];
    const q = query.trim().toLowerCase();
    if (!q) return historyData.standaloneDeliverables;
    return historyData.standaloneDeliverables.filter(
      (item) =>
        item.deliverable.summary.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.roomName.toLowerCase().includes(q) ||
        item.deliverable.filesModified.some((f) => f.toLowerCase().includes(q))
    );
  }, [historyData, query]);

  const handleCreate = async (andDispatch: boolean) => {
    const title = newTitle.trim();
    if (!title || submitting) return;
    setSubmitting(true);
    try {
      const assignedAgentId = newAssigneeId || null;
      const baseBranch = canIsolate && newIsolatedWorktree
        ? (newBaseBranch.trim() || room?.baseBranch || null)
        : null;
      const created = await onCreateTask({
        title,
        description: newDesc.trim() || undefined,
        assignedAgentId,
        isolatedWorktree: canIsolate && newIsolatedWorktree,
        baseBranch,
      });
      if (andDispatch && created && assignedAgentId && onDispatchTask) {
        const target = agents.find((a) => a.id === assignedAgentId);
        if (target) await onDispatchTask(created, target);
      }
      setNewTitle('');
      setNewDesc('');
      setNewIsolatedWorktree(false);
      setNewBaseBranch('');
      setCreating(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => setStatusMenuTaskId(null)}
      className="flex h-full flex-col select-none"
    >
      {/* Top Segmented Mode Switch + Compact Toolbar */}
      <div className="shrink-0 space-y-2 border-b border-[var(--ag-border)] px-2.5 py-2">
        <div
          role="tablist"
          aria-label={t('tabViewSwitchAria')}
          className="relative grid grid-cols-2 items-center rounded-lg bg-[var(--ag-subtle)] p-0.5 text-[11.5px]"
        >
          <span
            aria-hidden="true"
            className="ukihashi-tab-active pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: panelMode === 'history' ? 'translateX(100%)' : 'translateX(0%)',
            }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={panelMode === 'tasks'}
            onClick={() => setPanelMode('tasks')}
            className={`relative z-10 inline-flex h-6 items-center justify-center gap-1.5 rounded-md px-2 font-medium transition-colors ${
              panelMode === 'tasks'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
            }`}
          >
            <ListTodo className="h-3 w-3 shrink-0" />
            <span>{t('tabViewTasks')}</span>
            {openTasksCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums opacity-75">
                {openTasksCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelMode === 'history'}
            onClick={() => setPanelMode('history')}
            className={`relative z-10 inline-flex h-6 items-center justify-center gap-1.5 rounded-md px-2 font-medium transition-colors ${
              panelMode === 'history'
                ? 'text-[var(--ag-text)]'
                : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
            }`}
          >
            <History className="h-3 w-3 shrink-0" />
            <span>{t('tabViewHistory')}</span>
            {(historyData?.usageTotals.doneCount ?? doneTasksCount) > 0 && (
              <span className="font-mono text-[10px] tabular-nums opacity-75">
                {historyData?.usageTotals.doneCount ?? doneTasksCount}
              </span>
            )}
          </button>
        </div>

        {/* Search + Primary Action / Scope Controls */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--ag-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                panelMode === 'history' ? t('historySearchPlaceholder') : t('tabSearchPlaceholder')
              }
              className="h-7 w-full rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-6 pr-5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('clearSearchAria')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {panelMode === 'tasks' ? (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              title={t('newTask')}
              className={`ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                creating
                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                  : 'ukihashi-btn-primary'
              }`}
            >
              <Plus
                className={`h-3.5 w-3.5 transition-transform duration-150 ${creating ? 'rotate-45' : ''}`}
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={historyLoading}
              title={t('historyRefreshTitle')}
              aria-label={t('historyRefreshTitle')}
              className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>

        {/* History Scope & Status Filter Row */}
        {panelMode === 'history' && (
          <div className="flex items-center justify-between gap-1.5 text-[11px]">
            {room?.repoPath ? (
              <div className="inline-flex items-center gap-0.5 rounded-md bg-[var(--ag-subtle)] p-0.5">
                <button
                  type="button"
                  onClick={() => setHistoryScope('project')}
                  className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition ${
                    effectiveScope === 'project'
                      ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                      : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  <FolderGit2 className="h-2.5 w-2.5 opacity-75" />
                  <span>{t('historyScopeProject')}</span>
                  {historyData && historyData.scope === 'project' && historyData.roomCount > 1 && (
                    <span className="font-mono text-[9.5px] tabular-nums opacity-70">
                      {t('historyRoomCount', { count: historyData.roomCount })}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryScope('room')}
                  className={`inline-flex h-5 items-center rounded px-1.5 text-[10.5px] font-medium transition ${
                    effectiveScope === 'room'
                      ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                      : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  {t('historyScopeRoom')}
                </button>
              </div>
            ) : (
              <span className="text-[10.5px] text-[var(--ag-text-muted)]">
                {t('historyScopeRoom')}
              </span>
            )}

            <button
              type="button"
              onClick={() => setHistoryDoneOnly((v) => !v)}
              className={`rounded-md px-1.5 py-0.5 text-[10.5px] transition ${
                historyDoneOnly
                  ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              {historyDoneOnly ? t('historyFilterDoneOnly') : t('historyFilterAllTasks')}
            </button>
          </div>
        )}

        {/* Inline Quick Create Box (Tasks mode only) */}
        {panelMode === 'tasks' && (
          <Collapsible open={creating}>
            <div className="ukihashi-card mt-2 space-y-2 rounded-2xl p-3 text-xs">
              <input
                ref={createTitleRef}
                {...compositionProps}
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (isImeEvent(e)) return;
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleCreate(false);
                  } else if (e.key === 'Escape') {
                    setCreating(false);
                  }
                }}
                placeholder={t('tabNewTitlePlaceholder')}
                className="w-full bg-transparent text-xs font-medium text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
              />
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={t('tabNewDescPlaceholder')}
                className="w-full resize-none rounded-md bg-[var(--ag-canvas)] px-2 py-1.5 text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
              />
              {agents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setNewAssigneeId('')}
                    className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] transition ${
                      !newAssigneeId
                        ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                        : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    {t('unassigned')}
                  </button>
                  {agents.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setNewAssigneeId(a.id)}
                      className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] transition ${
                        newAssigneeId === a.id
                          ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                          : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                      }`}
                    >
                      <AgentAvatar
                        name={a.name}
                        provider={a.provider}
                        color={a.color}
                        size={14}
                        dark={resolvedDark}
                      />
                      <span className="max-w-[72px] truncate">{a.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {canIsolate && room && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10.5px] text-[var(--ag-text-secondary)]">
                    <input
                      type="checkbox"
                      checked={newIsolatedWorktree}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setNewIsolatedWorktree(next);
                        if (next && !newBaseBranch) {
                          setNewBaseBranch(room.baseBranch);
                        }
                      }}
                      className="h-3 w-3 rounded accent-[var(--ag-accent)]"
                    />
                    <span>{t('createIsolatedBranch')}</span>
                  </label>
                  {newIsolatedWorktree && (
                    <GitBranchPicker
                      roomId={room.id}
                      value={newBaseBranch || room.baseBranch}
                      branches={branches}
                      onBranchesLoaded={onBranchesLoaded}
                      onChange={setNewBaseBranch}
                      align="right"
                      title={t('selectBaseBranchTitle')}
                    />
                  )}
                </div>
              )}
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="ukihashi-press rounded-lg px-2 py-1 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!newTitle.trim() || submitting}
                  onClick={() => void handleCreate(false)}
                  className="ukihashi-btn-secondary ukihashi-press rounded-lg px-2.5 py-1 text-[11px] font-medium disabled:opacity-40"
                >
                  {t('create')}
                </button>
                {newAssigneeId && onDispatchTask && room?.status !== 'stopped' && (
                  <button
                    type="button"
                    disabled={!newTitle.trim() || submitting}
                    aria-busy={submitting || undefined}
                    onClick={() => void handleCreate(true)}
                    className="ukihashi-btn-primary ukihashi-press inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                  >
                    <Send className="h-2.5 w-2.5" />
                    {t('createAndDispatch')}
                  </button>
                )}
              </div>
            </div>
          </Collapsible>
        )}
      </div>

      {/* Main Scroll Area */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {panelMode === 'tasks' ? (
          tasks.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-4 text-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
                <CircleCheck className="h-4 w-4" />
              </div>
              <p className="mt-2.5 text-xs font-medium text-[var(--ag-text)]">{t('tabEmptyTitle')}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                {t('tabEmptyDesc')}
              </p>
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="ukihashi-btn-primary ukihashi-press mt-3 inline-flex h-7 items-center gap-1 rounded-lg px-3 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('newTask')}
              </button>
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--ag-text-muted)]">
              {t('tabNoMatchingTasks', { query })}
            </div>
          ) : (
            <div className="space-y-3">
              {GROUPS.map((group) => {
                const items = filteredTasks.filter((tk) => group.statuses.includes(tk.status));
                if (items.length === 0) return null;
                const isCollapsed = Boolean(collapsedGroups[group.id]);

                return (
                  <div key={group.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [group.id]: !isCollapsed }))
                      }
                      className="mb-1 flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                    >
                      <ChevronRight
                        className={`h-3 w-3 opacity-70 transition-transform duration-150 ${
                          isCollapsed ? '' : 'rotate-90'
                        }`}
                      />
                      {group.id === 'in_progress' ? (
                        <Circle className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
                      ) : (
                        <TaskStatusGlyph status={group.id} className="h-3 w-3" />
                      )}
                      <span>{t(group.labelKey)}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-75">
                        {items.length}
                      </span>
                    </button>

                    <Collapsible open={!isCollapsed}>
                      <div className="space-y-1.5 py-0.5">
                        {items.map((task) => {
                          const agent = agents.find((a) => a.id === task.assignedAgentId);
                          const offline = isAgentOffline(agent);
                          const isDone = task.status === 'done';
                          const isQueued = task.status === 'queued';
                          const isInProgress = task.status === 'in_progress';
                          const isLiveWorking =
                            isInProgress &&
                            Boolean(agent) &&
                            (agent!.status === 'working' || agent!.status === 'thinking');
                          const isExpanded = expandedTaskId === task.id;
                          const statusInfo = STATUS_META[task.status] ?? STATUS_META.todo;
                          const wt =
                            (task.worktreeId ? worktreeById.get(task.worktreeId) : undefined) ??
                            (agent ? worktreeByAgentId.get(agent.id) : undefined);
                          const taskPendingApprovals = pendingApprovals.filter(
                            (ap) =>
                              (task.worktreeId && ap.worktreeId === task.worktreeId) ||
                              (!task.worktreeId && agent && ap.agentId === agent.id)
                          ).length;
                          const taskUsage = usage?.byTask[task.id] ?? null;
                          const modelDisplay = formatStoredModelLabel(
                            task.modelActual || task.modelRequest || '',
                            locale
                          );
                          const completedTimeIso = task.completedAt || task.updatedAt;
                          const durationMs =
                            isDone &&
                            Number.isFinite(Date.parse(task.createdAt)) &&
                            Number.isFinite(Date.parse(completedTimeIso))
                              ? Math.max(0, Date.parse(completedTimeIso) - Date.parse(task.createdAt))
                              : null;
                          const deliverables = isExpanded
                            ? extractDeliverablesForTask(task, agent, messages)
                            : [];

                          return (
                            <div
                              key={task.id}
                              className={`ukihashi-task-row ukihashi-card ukihashi-card-interactive relative rounded-2xl ${
                                isExpanded
                                  ? 'ring-1 ring-[var(--ag-border-strong)]'
                                  : ''
                              }`}
                            >
                              <div className="flex items-start gap-2 p-2">
                                {/* Status Trigger (locked for completed tasks so history isn't mutated accidentally) */}
                                <div className="relative mt-0.5 shrink-0">
                                  {isDone ? (
                                    <span
                                      title={t('historyLockedDoneTitle')}
                                      className="inline-flex h-4 w-4 items-center justify-center"
                                    >
                                      <TaskStatusGlyph status="done" className="h-3.5 w-3.5" />
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        title={t('statusClickToChangeTitle', {
                                          status: t(statusInfo.labelKey),
                                        })}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setStatusMenuTaskId((curr) =>
                                            curr === task.id ? null : task.id
                                          );
                                        }}
                                        className="ukihashi-press inline-flex h-4 w-4 items-center justify-center rounded hover:bg-[var(--ag-hover)]"
                                      >
                                        {isInProgress ? (
                                          <OneLightDot />
                                        ) : (
                                          <TaskStatusGlyph
                                            status={task.status}
                                            className="h-3.5 w-3.5"
                                          />
                                        )}
                                      </button>
                                      {statusMenuTaskId === task.id && (
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          className="ukihashi-popover ukihashi-floating absolute left-0 top-full z-30 mt-1 w-32 rounded-xl p-1 text-xs"
                                        >
                                          {SELECTABLE_STATUSES.map((st) => {
                                            const m = STATUS_META[st];
                                            const active = task.status === st;
                                            return (
                                              <button
                                                key={st}
                                                type="button"
                                                onClick={() => {
                                                  setStatusMenuTaskId(null);
                                                  void onUpdateTask(task.id, { status: st });
                                                }}
                                                className={`flex h-7 w-full items-center justify-between gap-1.5 rounded-lg px-2 text-left text-[11.5px] transition ${
                                                  active
                                                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                                                    : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                                                }`}
                                              >
                                                <span className="flex items-center gap-1.5 whitespace-nowrap">
                                                  <TaskStatusGlyph
                                                    status={st}
                                                    className="h-3 w-3 shrink-0"
                                                  />
                                                  {t(m.labelKey)}
                                                </span>
                                                {active && (
                                                  <Check className="ukihashi-check-pop h-3 w-3 text-[var(--ag-accent)]" />
                                                )}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>

                                {/* Clickable Task Summary */}
                                <div className="min-w-0 flex-1 text-left">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedTaskId((curr) =>
                                        curr === task.id ? null : task.id
                                      )
                                    }
                                    aria-expanded={expandedTaskId === task.id}
                                    className="block w-full text-left"
                                  >
                                    <span className="flex items-center justify-between gap-1.5">
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                          {taskCodes.get(task.id)}
                                        </span>
                                        {isQueued && (
                                          <span className="shrink-0 rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-[var(--ag-text-secondary)]">
                                            {t('statusQueuedShort')}
                                          </span>
                                        )}
                                        {isInProgress && (
                                          <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--ag-subtle)] px-2 py-0.5 text-[9.5px] font-medium leading-none text-[var(--ag-text-secondary)]">
                                            {isLiveWorking
                                              ? t('statusRunning')
                                              : t('statusInProgress')}
                                          </span>
                                        )}
                                      </span>
                                      <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                        {taskUsage && taskUsage.totalTokens > 0 && (
                                          <span>
                                            {t('historyTokensCompact', {
                                              tokens: formatCompactTokens(taskUsage.totalTokens),
                                            })}
                                          </span>
                                        )}
                                        {isDone && (
                                          <span>{formatRelativeTime(completedTimeIso, locale)}</span>
                                        )}
                                      </span>
                                    </span>

                                    <span className="mt-0.5 block break-words text-xs font-medium leading-snug text-[var(--ag-text)]">
                                      {task.title}
                                    </span>

                                  </button>
                                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ag-text-muted)]">
                                    <span className="flex min-w-0 items-center gap-1">
                                      {agent ? (
                                        <AgentAvatar
                                          name={agent.name}
                                          provider={agent.provider}
                                          color={agent.color}
                                          size={15}
                                          dark={resolvedDark}
                                          status={isDone || isInProgress ? 'none' : agentAvatarTone(agent)}
                                          dimmed={!isDone && offline}
                                          ringClass="ring-[var(--ag-elevated)]"
                                        />
                                      ) : (
                                        <UserRound className="h-3 w-3 opacity-60" />
                                      )}
                                      <span className="truncate">
                                        {agent?.name ?? t('unassigned')}
                                      </span>
                                      {isDone && modelDisplay && (
                                        <span className="truncate font-mono text-[10px] opacity-70">
                                          · {modelDisplay}
                                        </span>
                                      )}
                                    </span>

                                    <span className="flex shrink-0 items-center gap-1">
                                      {taskPendingApprovals > 0 && agent && onFocusAgentRun && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onFocusAgentRun(agent.id);
                                          }}
                                          title={t(
                                            taskPendingApprovals === 1
                                              ? 'pendingApprovalCommandsOne'
                                              : 'pendingApprovalCommandsMany',
                                            { count: taskPendingApprovals }
                                          )}
                                          className="inline-flex items-center gap-0.5 rounded bg-red-500/10 px-1 py-0.5 font-mono text-[10px] font-medium tabular-nums text-red-500"
                                        >
                                          <ShieldAlert className="h-2.5 w-2.5" />
                                          {taskPendingApprovals}
                                        </button>
                                      )}
                                      {wt && wt.exists && wt.changedFiles.length > 0 && onViewAgentDiff && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void onViewAgentDiff(
                                              wt.id.startsWith('placeholder:')
                                                ? (agent?.id ?? wt.agentId)
                                                : wt.id,
                                              agent?.name ?? wt.agentName,
                                              agent?.color ?? wt.agentColor,
                                              wt.branchName
                                            );
                                          }}
                                          title={
                                            wt.branchName
                                              ? t('viewBranchDiffTitle', { branch: wt.branchName })
                                              : t('viewDiff')
                                          }
                                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[10px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                        >
                                          <GitBranch className="h-2.5 w-2.5" />
                                          {wt.changedFiles.length}
                                        </button>
                                      )}
                                      {isQueued &&
                                      offline &&
                                      agent &&
                                      (onCopyAgentPrompt || onOpenConnectModal) ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (onCopyAgentPrompt) onCopyAgentPrompt(agent, false);
                                            else onOpenConnectModal?.();
                                          }}
                                          className="inline-flex items-center gap-0.5 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                        >
                                          <Link2 className="h-2.5 w-2.5" />
                                          {t('connect')}
                                        </button>
                                      ) : task.status === 'review' && actions && room?.status !== 'stopped' ? (
                                        <button
                                          type="button"
                                          className="inline-flex items-center gap-1 rounded bg-[var(--ag-active)] px-2 py-1 text-xs text-[var(--ag-text)]"
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            actions.open(task);
                                          }}
                                        >
                                          {label('review')}
                                        </button>
                                      ) : agent && !isDone && onDispatchTask && room?.status !== 'stopped' ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void onDispatchTask(task, agent);
                                          }}
                                          title={t('dispatchToTitle', { name: agent.name })}
                                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                        >
                                          <Send className="h-2.5 w-2.5" />
                                          {t('dispatch')}
                                        </button>
                                      ) : null}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Expanded Inline Detail */}
                              <Collapsible open={isExpanded}>
                                <div className="space-y-2 border-t border-[var(--ag-border)] px-2.5 py-2 text-[11px]">
                                  {editingTaskId === task.id && !isDone ? (
                                    <div className="space-y-2">
                                      <input
                                        type="text"
                                        autoFocus
                                        aria-label={t('editTaskTitleAria')}
                                        value={editTitle}
                                        {...compositionProps}
                                        onChange={(e) => setEditTitle(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (isImeEvent(e)) return;
                                          if (e.key === 'Escape') {
                                            e.stopPropagation();
                                            setEditingTaskId(null);
                                          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                            e.preventDefault();
                                            const trimmed = editTitle.trim();
                                            if (!trimmed || savingEdit) return;
                                            setSavingEdit(true);
                                            void onUpdateTask(task.id, {
                                              title: trimmed,
                                              description: editDesc.trim(),
                                            }).finally(() => {
                                              setSavingEdit(false);
                                              setEditingTaskId(null);
                                            });
                                          }
                                        }}
                                        placeholder={t('tabNewTitlePlaceholder')}
                                        className="h-7 w-full rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-xs font-medium text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
                                      />
                                      <textarea
                                        rows={3}
                                        aria-label={t('editTaskDescAria')}
                                        value={editDesc}
                                        {...compositionProps}
                                        onChange={(e) => setEditDesc(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (isImeEvent(e)) return;
                                          if (e.key === 'Escape') {
                                            e.stopPropagation();
                                            setEditingTaskId(null);
                                          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                            e.preventDefault();
                                            const trimmed = editTitle.trim();
                                            if (!trimmed || savingEdit) return;
                                            setSavingEdit(true);
                                            void onUpdateTask(task.id, {
                                              title: trimmed,
                                              description: editDesc.trim(),
                                            }).finally(() => {
                                              setSavingEdit(false);
                                              setEditingTaskId(null);
                                            });
                                          }
                                        }}
                                        placeholder={t('editTaskDescPlaceholder')}
                                        className="w-full resize-y rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-1.5 text-[11px] leading-relaxed text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
                                      />
                                      <div className="flex items-center justify-end gap-1.5">
                                        <TahoeButton
                                          variant="ghost"
                                          size="compact"
                                          disabled={savingEdit}
                                          onClick={() => setEditingTaskId(null)}
                                        >
                                          {t('cancel')}
                                        </TahoeButton>
                                        <TahoeButton
                                          variant="secondary"
                                          size="compact"
                                          loading={savingEdit}
                                          disabled={!editTitle.trim()}
                                          onClick={async () => {
                                            const trimmed = editTitle.trim();
                                            if (!trimmed || savingEdit) return;
                                            setSavingEdit(true);
                                            try {
                                              await onUpdateTask(task.id, {
                                                title: trimmed,
                                                description: editDesc.trim(),
                                              });
                                              setEditingTaskId(null);
                                            } finally {
                                              setSavingEdit(false);
                                            }
                                          }}
                                        >
                                          {t('save')}
                                        </TahoeButton>
                                      </div>
                                    </div>
                                  ) : (
                                    task.description && (
                                      <p className="whitespace-pre-wrap leading-relaxed text-[var(--ag-text-secondary)]">
                                        {task.description}
                                      </p>
                                    )
                                  )}

                                  {isDone ? (
                                    /* Completed task: locked read-only archive metadata */
                                    <div className="space-y-1.5 border-t border-[var(--ag-border)] pt-2 text-[10.5px]">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1 text-[var(--ag-text-muted)]">
                                          <Lock className="h-2.5 w-2.5 opacity-70" />
                                          {t('historyExecutorLabel')}
                                        </span>
                                        <span className="flex min-w-0 items-center gap-1 font-medium text-[var(--ag-text)]">
                                          {agent && (
                                            <AgentAvatar
                                              name={agent.name}
                                              provider={agent.provider}
                                              color={agent.color}
                                              size={13}
                                              dark={resolvedDark}
                                            />
                                          )}
                                          <span className="truncate">
                                            {agent?.name ?? t('unassigned')}
                                          </span>
                                        </span>
                                      </div>
                                      {modelDisplay && (
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-[var(--ag-text-muted)]">
                                            {t('historyModelLabel')}
                                          </span>
                                          <span className="truncate font-mono text-[10px] text-[var(--ag-text-secondary)]">
                                            {modelDisplay}
                                          </span>
                                        </div>
                                      )}
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1 text-[var(--ag-text-muted)]">
                                          <Clock3 className="h-2.5 w-2.5 opacity-70" />
                                          {t('historyCompletedLabel')}
                                        </span>
                                        <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-secondary)]">
                                          {formatShortDateTime(completedTimeIso, locale)}
                                          {durationMs !== null && durationMs > 0
                                            ? ` · ${t('historyDurationLabel', {
                                                duration: formatDurationCompact(durationMs),
                                              })}`
                                            : ''}
                                        </span>
                                      </div>
                                    </div>
                                  ) : (
                                    /* Active task: editable assignee switcher */
                                    agents.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1">
                                        <span className="text-[10px] text-[var(--ag-text-muted)]">
                                          {t('assigneeColon')}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void onUpdateTask(task.id, { assignedAgentId: null })
                                          }
                                          className={`rounded px-1.5 py-0.5 text-[10.5px] transition ${
                                            !task.assignedAgentId
                                              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                                              : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]'
                                          }`}
                                        >
                                          {t('unassigned')}
                                        </button>
                                        {agents.map((a) => (
                                          <button
                                            key={a.id}
                                            type="button"
                                            onClick={() =>
                                              void onUpdateTask(task.id, { assignedAgentId: a.id })
                                            }
                                            className={`rounded px-1.5 py-0.5 text-[10.5px] transition ${
                                              task.assignedAgentId === a.id
                                                ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                                                : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                                            }`}
                                          >
                                            {a.name}
                                          </button>
                                        ))}
                                      </div>
                                    )
                                  )}

                                  {/* Deliverables matched from messages */}
                                  {deliverables.length > 0 && (
                                    <div className="space-y-1.5 border-t border-[var(--ag-border)] pt-2">
                                      <div className="text-[10px] font-medium text-[var(--ag-text-secondary)]">
                                        {t('historyDeliverableHeading')}
                                      </div>
                                      {deliverables.map((d) => (
                                        <div key={d.messageId} className="space-y-1">
                                          {d.summary && (
                                            <p className="text-[11px] leading-snug text-[var(--ag-text)]">
                                              {d.summary}
                                            </p>
                                          )}
                                          {d.verification && (
                                            <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                              {t('historyVerificationPrefix', {
                                                text: d.verification,
                                              })}
                                            </p>
                                          )}
                                          {d.knownIssues && (
                                            <p className="text-[10px] text-amber-600 dark:text-amber-400">
                                              {t('historyKnownIssuesPrefix', {
                                                text: d.knownIssues,
                                              })}
                                            </p>
                                          )}
                                          {d.filesModified.length > 0 && (
                                            <div className="flex flex-wrap gap-1 pt-0.5">
                                              {d.filesModified.slice(0, 8).map((fp) => (
                                                <button
                                                  key={fp}
                                                  type="button"
                                                  onClick={() => onOpenFile?.(fp)}
                                                  disabled={!onOpenFile}
                                                  className="inline-flex max-w-full items-center gap-0.5 rounded bg-[var(--ag-hover)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)] disabled:cursor-default"
                                                >
                                                  <FileText className="h-2.5 w-2.5 shrink-0 opacity-70" />
                                                  <span className="truncate">{fp}</span>
                                                </button>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {/* Per-task Token & Member Breakdown */}
                                  {taskUsage && taskUsage.totalTokens > 0 && (
                                    <TaskUsagePanel usage={taskUsage} agentByName={agentByName} />
                                  )}

                                  {(task.worktreeBranch || wt?.branchName) && (
                                    <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--ag-text-muted)]">
                                      <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                        <GitBranch className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">
                                          {wt?.branchName ?? task.worktreeBranch}
                                        </span>
                                        {(wt?.baseBranch || task.baseBranch) && (
                                          <span className="shrink-0 opacity-75">
                                            ← {wt?.baseBranch ?? task.baseBranch}
                                          </span>
                                        )}
                                      </span>
                                      {!isDone && agent && onFocusAgentRun && (
                                        <button
                                          type="button"
                                          onClick={() => onFocusAgentRun(agent.id)}
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-sans text-[10px] text-[var(--ag-accent)] hover:bg-[var(--ag-accent-soft)]"
                                        >
                                          <Activity className="h-2.5 w-2.5" />
                                          {t('runState')}
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  <div className="flex items-center justify-between gap-2 border-t border-[var(--ag-border)] pt-2">
                                    <span className="truncate text-[10px] text-[var(--ag-text-muted)]">
                                      {t('createdBy', { author: task.createdBy })}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1">
                                      {isDone ? (
                                        <button
                                          type="button"
                                          title={t('historyReopenTaskTitle')}
                                          onClick={() =>
                                            void onUpdateTask(task.id, { status: 'todo' })
                                          }
                                          className="ukihashi-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                        >
                                          <RotateCcw className="h-2.5 w-2.5" />
                                          {t('historyReopenTask')}
                                        </button>
                                      ) : (
                                        editingTaskId !== task.id &&
                                        confirmDeleteTaskId !== task.id && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setConfirmDeleteTaskId(null);
                                              setEditingTaskId(task.id);
                                              setEditTitle(task.title);
                                              setEditDesc(task.description ?? '');
                                            }}
                                            className="ukihashi-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                          >
                                            <Pencil className="h-2.5 w-2.5" />
                                            {t('editTask')}
                                          </button>
                                        )
                                      )}
                                      {confirmDeleteTaskId === task.id ? (
                                        <>
                                          <button
                                            type="button"
                                            disabled={deletingTaskId === task.id}
                                            onClick={() => setConfirmDeleteTaskId(null)}
                                            className="rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                          >
                                            {t('cancel')}
                                          </button>
                                          <TahoeButton
                                            variant="destructive"
                                            size="compact"
                                            loading={deletingTaskId === task.id}
                                            onClick={async () => {
                                              if (deletingTaskId) return;
                                              setDeletingTaskId(task.id);
                                              try {
                                                await onDeleteTask(task.id);
                                                setConfirmDeleteTaskId(null);
                                                setExpandedTaskId(null);
                                              } finally {
                                                setDeletingTaskId(null);
                                              }
                                            }}
                                            className="!h-6 !rounded-md !px-2 !text-[10.5px]"
                                          >
                                            {t('confirmDelete')}
                                          </TahoeButton>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingTaskId(null);
                                            setConfirmDeleteTaskId(task.id);
                                          }}
                                          className="ukihashi-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                          {t('delete')}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </Collapsible>
                            </div>
                          );
                        })}
                      </div>
                    </Collapsible>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* Project / Room History View */
          <div className="space-y-3">
            {historyLoading && !historyData ? (
              <div className="py-10 text-center text-xs text-[var(--ag-text-muted)]">
                {t('historyLoading')}
              </div>
            ) : !historyData ||
              (historyData.entries.length === 0 &&
                historyData.standaloneDeliverables.length === 0 &&
                historyData.usageTotals.totalTokens === 0) ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
                  <History className="h-4 w-4" />
                </div>
                <p className="mt-2.5 text-xs font-medium text-[var(--ag-text)]">
                  {t('historyEmptyTitle')}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                  {t('historyEmptyDesc')}
                </p>
              </div>
            ) : (
              <>
                {/* Quiet Project / Room Summary & Member Allocation Ledger */}
                <section className="ukihashi-card space-y-2 rounded-2xl p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--ag-text)] tabular-nums">
                      {t('historySummaryDone', {
                        done: historyData.usageTotals.doneCount,
                        total: historyData.usageTotals.taskCount,
                      })}
                    </span>
                    <span className="flex items-center gap-1.5 font-mono text-[10.5px] font-medium tabular-nums text-[var(--ag-text)]">
                      {historyData.usageTotals.totalTokens > 0 ? (
                        <>
                          <span>
                            {t('historySummaryTotalTokens', {
                              tokens: formatCompactTokens(historyData.usageTotals.totalTokens),
                            })}
                          </span>
                          {formatUsdCost(historyData.usageTotals.costUsd) && (
                            <span className="text-[var(--ag-text-muted)]">
                              {formatUsdCost(historyData.usageTotals.costUsd)}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="font-sans font-normal text-[var(--ag-text-muted)]">
                          {t('historyNoUsageRecorded')}
                        </span>
                      )}
                    </span>
                  </div>

                  {historyData.usageTotals.totalTokens > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                      <span>
                        {t('historyTokenInOut', {
                          input: formatCompactTokens(historyData.usageTotals.inputTokens),
                          output: formatCompactTokens(historyData.usageTotals.outputTokens),
                        })}
                      </span>
                      {historyData.usageTotals.cachedInputTokens > 0 && (
                        <span>
                          {t('historyTokenCached', {
                            cached: formatCompactTokens(historyData.usageTotals.cachedInputTokens),
                          })}
                        </span>
                      )}
                      {(historyData.usageTotals.quotaPrimaryDeltaPct ??
                        historyData.usageTotals.quotaSecondaryDeltaPct) !== null &&
                        (historyData.usageTotals.quotaPrimaryDeltaPct ??
                          historyData.usageTotals.quotaSecondaryDeltaPct)! > 0 && (
                          <span className="text-amber-600 dark:text-amber-400">
                            {t('historyQuotaDelta', {
                              pct:
                                historyData.usageTotals.quotaPrimaryDeltaPct ??
                                historyData.usageTotals.quotaSecondaryDeltaPct ??
                                0,
                            })}
                          </span>
                        )}
                    </div>
                  )}

                  {historyData.memberBreakdown.length > 0 && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="text-[10px] font-medium text-[var(--ag-text-muted)]">
                        {t('historyMemberBreakdown')}
                      </div>
                      <MemberUsageBarAndRows
                        members={historyData.memberBreakdown}
                        totalTokens={historyData.usageTotals.totalTokens}
                        agentByName={agentByName}
                        showTaskCount
                      />
                    </div>
                  )}

                  {historyData.unassignedUsage.totalTokens > 0 && (
                    <div className="pt-0.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                      {t('historyUnassignedUsage', {
                        tokens: formatCompactTokens(historyData.unassignedUsage.totalTokens),
                      })}
                    </div>
                  )}
                </section>

                {/* Chronological Task History Records */}
                {filteredHistoryEntries.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="px-1 text-[11px] font-medium text-[var(--ag-text-muted)] tabular-nums">
                      {t('historyTasksTimeline', { count: filteredHistoryEntries.length })}
                    </div>
                    {filteredHistoryEntries.map((entry) => {
                      const isExpanded = expandedHistoryId === entry.task.id;
                      const isDone = entry.task.status === 'done';
                      const modelDisplay = formatStoredModelLabel(
                        entry.task.modelActual || entry.task.modelRequest || '',
                        locale
                      );
                      const endIso = entry.task.completedAt || entry.task.updatedAt;
                      const fileCount = entry.deliverables.reduce(
                        (acc, d) => acc + d.filesModified.length,
                        0
                      );

                      return (
                        <div
                          key={entry.task.id}
                          className={`ukihashi-task-row ukihashi-card ukihashi-card-interactive rounded-2xl ${
                            isExpanded ? 'ring-1 ring-[var(--ag-border-strong)]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId((curr) =>
                                curr === entry.task.id ? null : entry.task.id
                              )
                            }
                            className="w-full p-2 text-left"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <TaskStatusGlyph
                                  status={entry.task.status}
                                  className="h-3.5 w-3.5 shrink-0"
                                />
                                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                  {entry.taskCode}
                                </span>
                                {historyData.scope === 'project' && historyData.roomCount > 1 && (
                                  <span
                                    className={`max-w-[100px] truncate rounded px-1 py-0.5 text-[9.5px] ${
                                      entry.isCurrentRoom
                                        ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                                        : 'bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]'
                                    }`}
                                  >
                                    {entry.roomName}
                                  </span>
                                )}
                              </div>
                              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                {entry.usage && entry.usage.totalTokens > 0 && (
                                  <span className="text-[var(--ag-text-secondary)]">
                                    {t('historyTokensCompact', {
                                      tokens: formatCompactTokens(entry.usage.totalTokens),
                                    })}
                                  </span>
                                )}
                                <span>{formatRelativeTime(endIso, locale)}</span>
                              </span>
                            </div>

                            <div className="mt-0.5 break-words text-xs font-medium leading-snug text-[var(--ag-text)]">
                              {entry.task.title}
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-[var(--ag-text-muted)]">
                              <span className="flex min-w-0 items-center gap-1">
                                {entry.assigneeName && entry.assigneeProvider ? (
                                  <AgentAvatar
                                    name={entry.assigneeName}
                                    provider={entry.assigneeProvider}
                                    color={entry.assigneeColor ?? '#6366f1'}
                                    size={14}
                                    dark={resolvedDark}
                                  />
                                ) : (
                                  <UserRound className="h-3 w-3 opacity-60" />
                                )}
                                <span className="truncate">
                                  {entry.assigneeName ?? t('unassigned')}
                                </span>
                                {modelDisplay && (
                                  <span className="truncate font-mono text-[10px] opacity-75">
                                    · {modelDisplay}
                                  </span>
                                )}
                              </span>
                              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums">
                                {fileCount > 0 && (
                                  <span>
                                    {t(fileCount === 1 ? 'fileCountOne' : 'fileCountMany', {
                                      count: fileCount,
                                    })}
                                  </span>
                                )}
                                {entry.durationMs !== null && entry.durationMs > 0 && (
                                  <span>{formatDurationCompact(entry.durationMs)}</span>
                                )}
                              </span>
                            </div>
                          </button>

                          <Collapsible open={isExpanded}>
                            <div className="space-y-2 border-t border-[var(--ag-border)] px-2.5 py-2 text-[11px]">
                              {entry.task.description && (
                                <p className="whitespace-pre-wrap leading-relaxed text-[var(--ag-text-secondary)]">
                                  {entry.task.description}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ag-border)] pt-2 font-mono text-[10px] tabular-nums text-[var(--ag-text-secondary)]">
                                <span>
                                  {formatShortDateTime(entry.task.createdAt, locale)} →{' '}
                                  {formatShortDateTime(endIso, locale)}
                                </span>
                                {entry.durationMs !== null && entry.durationMs > 0 && (
                                  <span>
                                    {t('historyDurationLabel', {
                                      duration: formatDurationCompact(entry.durationMs),
                                    })}
                                  </span>
                                )}
                              </div>

                              {entry.deliverables.length > 0 && (
                                <div className="space-y-1.5 border-t border-[var(--ag-border)] pt-2">
                                  <div className="text-[10px] font-medium text-[var(--ag-text-secondary)]">
                                    {t('historyDeliverableHeading')}
                                  </div>
                                  {entry.deliverables.map((d) => (
                                    <div key={d.messageId} className="space-y-1">
                                      {d.summary && (
                                        <p className="text-[11px] leading-snug text-[var(--ag-text)]">
                                          {d.summary}
                                        </p>
                                      )}
                                      {d.verification && (
                                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                          {t('historyVerificationPrefix', {
                                            text: d.verification,
                                          })}
                                        </p>
                                      )}
                                      {d.knownIssues && (
                                        <p className="text-[10px] text-amber-600 dark:text-amber-400">
                                          {t('historyKnownIssuesPrefix', {
                                            text: d.knownIssues,
                                          })}
                                        </p>
                                      )}
                                      {d.filesModified.length > 0 && (
                                        <div className="flex flex-wrap gap-1 pt-0.5">
                                          {d.filesModified.slice(0, 8).map((fp) => (
                                            <button
                                              key={fp}
                                              type="button"
                                              onClick={() => {
                                                if (entry.isCurrentRoom) onOpenFile?.(fp);
                                              }}
                                              disabled={!entry.isCurrentRoom || !onOpenFile}
                                              className="inline-flex max-w-full items-center gap-0.5 rounded bg-[var(--ag-hover)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)] disabled:cursor-default"
                                            >
                                              <FileText className="h-2.5 w-2.5 shrink-0 opacity-70" />
                                              <span className="truncate">{fp}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {entry.usage && entry.usage.totalTokens > 0 && (
                                <TaskUsagePanel usage={entry.usage} agentByName={agentByName} />
                              )}

                              {entry.relatedMessages.length > 0 && (
                                <div className="space-y-1 border-t border-[var(--ag-border)] pt-2">
                                  <div className="text-[10px] font-medium text-[var(--ag-text-muted)]">
                                    {t('historyRelatedSnippets', {
                                      count: entry.relatedMessages.length,
                                    })}
                                  </div>
                                  <div className="divide-y divide-[var(--ag-border)]">
                                    {entry.relatedMessages.slice(0, 3).map((m) => (
                                      <div
                                        key={m.id}
                                        className="py-1 text-[10.5px] leading-snug text-[var(--ag-text-secondary)]"
                                      >
                                        <span className="font-medium text-[var(--ag-text)]">
                                          {m.author}
                                        </span>
                                        <span className="mx-1 opacity-50">·</span>
                                        <span className="break-words">{m.snippet}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span className="truncate text-[10px] text-[var(--ag-text-muted)]">
                                  {entry.task.worktreeBranch ? (
                                    <span className="inline-flex items-center gap-1 font-mono">
                                      <GitBranch className="h-2.5 w-2.5" />
                                      {entry.task.worktreeBranch}
                                    </span>
                                  ) : (
                                    t('createdBy', { author: entry.task.createdBy })
                                  )}
                                </span>
                                <div className="flex shrink-0 items-center gap-1">
                                  {!entry.isCurrentRoom && onSelectRoom && (
                                    <button
                                      type="button"
                                      onClick={() => onSelectRoom(entry.roomId)}
                                      className="ukihashi-press inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-accent)] hover:bg-[var(--ag-accent-soft)]"
                                    >
                                      {t('historySwitchToRoom')}
                                      <ArrowUpRight className="h-3 w-3" />
                                    </button>
                                  )}
                                  {entry.isCurrentRoom && isDone && (
                                    <button
                                      type="button"
                                      title={t('historyReopenTaskTitle')}
                                      onClick={() =>
                                        void onUpdateTask(entry.task.id, { status: 'todo' })
                                      }
                                      className="ukihashi-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                    >
                                      <RotateCcw className="h-2.5 w-2.5" />
                                      {t('historyReopenTask')}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </Collapsible>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Standalone Deliverables */}
                {filteredStandaloneDeliverables.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="px-1 text-[11px] font-medium text-[var(--ag-text-muted)] tabular-nums">
                      {t('historyStandaloneDeliverables', {
                        count: filteredStandaloneDeliverables.length,
                      })}
                    </div>
                    {filteredStandaloneDeliverables.map((item) => (
                      <div
                        key={`${item.roomId}:${item.messageId}`}
                        className="ukihashi-task-row ukihashi-card space-y-1 rounded-2xl p-2 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-[var(--ag-text)]">
                              {item.author}
                            </span>
                            {historyData.scope === 'project' && historyData.roomCount > 1 && (
                              <span className="truncate rounded bg-[var(--ag-subtle)] px-1 py-0.5">
                                {item.roomName}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {formatRelativeTime(item.createdAt, locale)}
                          </span>
                        </div>
                        <p className="leading-snug text-[var(--ag-text)]">
                          {item.deliverable.summary}
                        </p>
                        {item.deliverable.filesModified.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {item.deliverable.filesModified.slice(0, 6).map((fp) => (
                              <span
                                key={fp}
                                className="inline-flex max-w-full items-center gap-0.5 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ag-text-secondary)]"
                              >
                                <FileText className="h-2.5 w-2.5 shrink-0 opacity-70" />
                                <span className="truncate">{fp}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
