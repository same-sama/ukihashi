import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronRight,
  CircleCheck,
  GitBranch,
  Link2,
  Plus,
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
  GitBranchInfo,
  Room,
  TaskItem,
  TaskStatus,
  WorktreeInfo,
} from '../../shared/types';
import { useT } from '../i18n';
import { tasksMessages } from '../i18n/messages/tasks';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { GitBranchPicker } from './GitBranchPicker';
import { Collapsible, LiveEqualizer, TaskStatusGlyph } from './MotionPrimitives';
import type { NewTask, TaskPatch } from './TaskBoard';

interface TasksTabProps {
  room?: Room | null;
  tasks: TaskItem[];
  agents: AgentProfile[];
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
}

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

export const TasksTab: React.FC<TasksTabProps> = ({
  room = null,
  tasks,
  agents,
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
}) => {
  const { t } = useT(tasksMessages);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState<string>('');
  const [newIsolatedWorktree, setNewIsolatedWorktree] = useState(false);
  const [newBaseBranch, setNewBaseBranch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [statusMenuTaskId, setStatusMenuTaskId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    done: false,
  });

  useEffect(() => {
    if (focusedTaskId) {
      setExpandedTaskId(focusedTaskId);
    }
  }, [focusedTaskId]);

  useEffect(() => {
    if (creating && room?.baseBranch && !newBaseBranch) {
      setNewBaseBranch(room.baseBranch);
    }
  }, [creating, room?.baseBranch, newBaseBranch]);

  const taskCodes = useMemo(() => {
    const sorted = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const map = new Map<string, string>();
    sorted.forEach((t, idx) => map.set(t.id, `T-${idx + 1}`));
    return map;
  }, [tasks]);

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

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) => {
      const code = (taskCodes.get(t.id) ?? '').toLowerCase();
      return (
        t.title.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        code.includes(q)
      );
    });
  }, [tasks, query, taskCodes]);

  const handleCreate = async (andDispatch: boolean) => {
    const title = newTitle.trim();
    if (!title || submitting) return;
    setSubmitting(true);
    try {
      const assignedAgentId = newAssigneeId || null;
      const baseBranch = newIsolatedWorktree
        ? (newBaseBranch.trim() || room?.baseBranch || null)
        : null;
      const created = await onCreateTask({
        title,
        description: newDesc.trim() || undefined,
        assignedAgentId,
        isolatedWorktree: Boolean(room?.repoPath && newIsolatedWorktree),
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
      {/* Top micro toolbar */}
      <div className="shrink-0 space-y-2 border-b border-[var(--ag-border)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--ag-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('tabSearchPlaceholder')}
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

          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            title={t('newTask')}
            className={`ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
              creating
                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                : 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)] hover:opacity-90'
            }`}
          >
            <Plus className={`h-3.5 w-3.5 transition-transform duration-150 ${creating ? 'rotate-45' : ''}`} />
          </button>
        </div>

        {/* Inline Quick Create Box */}
        <Collapsible open={creating}>
          <div className="mt-2 space-y-2 rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-2.5 text-xs shadow-sm">
            <input
              autoFocus={creating}
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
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
            {room?.repoPath && (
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
                className="ukihashi-press rounded-md px-2 py-1 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={!newTitle.trim() || submitting}
                onClick={() => void handleCreate(false)}
                className="ukihashi-press rounded-md border border-[var(--ag-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)] disabled:opacity-40"
              >
                {t('create')}
              </button>
              {newAssigneeId && onDispatchTask && (
                <button
                  type="button"
                  disabled={!newTitle.trim() || submitting}
                  onClick={() => void handleCreate(true)}
                  className="ukihashi-press inline-flex items-center gap-1 rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                >
                  <Send className="h-2.5 w-2.5" />
                  {t('createAndDispatch')}
                </button>
              )}
            </div>
          </div>
        </Collapsible>
      </div>

      {/* Grouped Task List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {tasks.length === 0 ? (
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
              className="mt-3 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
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
              const items = filteredTasks.filter((t) => group.statuses.includes(t.status));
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
                    <TaskStatusGlyph
                      status={group.id}
                      live={group.id === 'in_progress'}
                      className="h-3 w-3"
                    />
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

                        return (
                          <div
                            key={task.id}
                            className={`relative rounded-xl border transition-all duration-150 ${
                              isExpanded
                                ? 'border-[var(--ag-accent)] bg-[var(--ag-elevated)] shadow-sm'
                                : isInProgress
                                  ? 'ukihashi-live-card border-[var(--ag-border)] bg-[var(--ag-elevated)]'
                                  : isQueued
                                    ? 'border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] hover:border-[var(--ag-accent)]'
                                    : 'border-[var(--ag-border)] bg-[var(--ag-elevated)] hover:border-[var(--ag-border-strong)]'
                            }`}
                          >
                            {/* Whisper-quiet top-edge shimmer sweep on in-progress tasks (doesn't clip popovers!) */}
                            {isInProgress && (
                              <span
                                aria-hidden="true"
                                className="ukihashi-live-sheen pointer-events-none absolute inset-x-0 top-0 h-2 rounded-t-xl"
                              />
                            )}
                            <div className="flex items-start gap-2 p-2">
                              {/* Quick Status Popover Trigger */}
                              <div className="relative mt-0.5 shrink-0">
                                <button
                                  type="button"
                                  title={t('statusClickToChangeTitle', { status: t(statusInfo.labelKey) })}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setStatusMenuTaskId((curr) =>
                                      curr === task.id ? null : task.id
                                    );
                                  }}
                                  className="ukihashi-press inline-flex h-4 w-4 items-center justify-center rounded hover:bg-[var(--ag-hover)]"
                                >
                                  <TaskStatusGlyph
                                    status={task.status}
                                    live={isLiveWorking}
                                    className="h-3.5 w-3.5"
                                  />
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
                                            <TaskStatusGlyph status={st} className="h-3 w-3 shrink-0" />
                                            {t(m.labelKey)}
                                          </span>
                                          {active && <Check className="ukihashi-check-pop h-3 w-3 text-[var(--ag-accent)]" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Clickable Task Summary */}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTaskId((curr) => (curr === task.id ? null : task.id))
                                }
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                    {taskCodes.get(task.id)}
                                  </span>
                                  {isQueued && (
                                    <span className="shrink-0 rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-[var(--ag-text-secondary)]">
                                      {t('statusQueuedShort')}
                                    </span>
                                  )}
                                  {isInProgress && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--ag-accent-soft)] px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-[var(--ag-accent)]">
                                      <LiveEqualizer />
                                      <span className={isLiveWorking ? 'ukihashi-shimmer-text' : ''}>
                                        {isLiveWorking ? t('statusRunning') : t('statusInProgress')}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 break-words text-xs font-medium leading-snug text-[var(--ag-text)]">
                                  {task.title}
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--ag-text-muted)]">
                                  <span className="flex min-w-0 items-center gap-1">
                                    {agent ? (
                                      <AgentAvatar
                                        name={agent.name}
                                        provider={agent.provider}
                                        color={agent.color}
                                        size={15}
                                        dark={resolvedDark}
                                        status={agentAvatarTone(agent)}
                                        dimmed={offline}
                                        ringClass="ring-[var(--ag-elevated)]"
                                      />
                                    ) : (
                                      <UserRound className="h-3 w-3 opacity-60" />
                                    )}
                                    <span className="truncate">{agent?.name ?? t('unassigned')}</span>
                                  </span>

                                  <span className="flex shrink-0 items-center gap-1">
                                    {taskPendingApprovals > 0 && agent && onFocusAgentRun && (
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onFocusAgentRun(agent.id);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onFocusAgentRun(agent.id);
                                          }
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
                                      </span>
                                    )}
                                    {wt && wt.exists && wt.changedFiles.length > 0 && onViewAgentDiff && (
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void onViewAgentDiff(
                                            wt.id.startsWith('placeholder:') ? (agent?.id ?? wt.agentId) : wt.id,
                                            agent?.name ?? wt.agentName,
                                            agent?.color ?? wt.agentColor,
                                            wt.branchName
                                          );
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            void onViewAgentDiff(
                                              wt.id.startsWith('placeholder:') ? (agent?.id ?? wt.agentId) : wt.id,
                                              agent?.name ?? wt.agentName,
                                              agent?.color ?? wt.agentColor,
                                              wt.branchName
                                            );
                                          }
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
                                      </span>
                                    )}
                                    {isQueued && offline && agent && (onCopyAgentPrompt || onOpenConnectModal) ? (
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (onCopyAgentPrompt) onCopyAgentPrompt(agent, false);
                                          else onOpenConnectModal?.();
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (onCopyAgentPrompt) onCopyAgentPrompt(agent, false);
                                            else onOpenConnectModal?.();
                                          }
                                        }}
                                        className="inline-flex items-center gap-0.5 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        <Link2 className="h-2.5 w-2.5" />
                                        {t('connect')}
                                      </span>
                                    ) : agent && task.status !== 'done' && onDispatchTask ? (
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void onDispatchTask(task, agent);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            void onDispatchTask(task, agent);
                                          }
                                        }}
                                        title={t('dispatchToTitle', { name: agent.name })}
                                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        <Send className="h-2.5 w-2.5" />
                                        {t('dispatch')}
                                      </span>
                                    ) : null}
                                  </span>
                                </div>
                              </button>
                            </div>

                            {/* Expanded Inline Detail & Assignee Switcher */}
                            <Collapsible open={isExpanded}>
                              <div className="space-y-2 border-t border-[var(--ag-border)] px-2.5 py-2 text-[11px]">
                                {task.description && (
                                  <p className="whitespace-pre-wrap leading-relaxed text-[var(--ag-text-secondary)]">
                                    {task.description}
                                  </p>
                                )}
                                {agents.length > 0 && (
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
                                )}
                                {(task.worktreeBranch || wt?.branchName) && (
                                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--ag-text-muted)]">
                                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                      <GitBranch className="h-2.5 w-2.5 shrink-0" />
                                      <span className="truncate">{wt?.branchName ?? task.worktreeBranch}</span>
                                      {(wt?.baseBranch || task.baseBranch) && (
                                        <span className="shrink-0 opacity-75">
                                          ← {wt?.baseBranch ?? task.baseBranch}
                                        </span>
                                      )}
                                    </span>
                                    {agent && onFocusAgentRun && (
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
                                <div className="flex items-center justify-between pt-0.5">
                                  <span className="text-[10px] text-[var(--ag-text-muted)]">
                                    {t('createdBy', { author: task.createdBy })}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedTaskId(null);
                                      void onDeleteTask(task.id);
                                    }}
                                    className="ukihashi-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    {t('delete')}
                                  </button>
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
        )}
      </div>
    </div>
  );
};
