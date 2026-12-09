import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  Clock3,
  Eye,
  GitBranch,
  LayoutGrid,
  Link2,
  List,
  MessageSquare,
  Plus,
  Search,
  Send,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  Message,
  TaskItem,
  TaskStatus,
  WorktreeInfo,
} from '../../shared/types';
import { formatStoredModelLabel } from '../../shared/model-selection';
import { translateFrom, useT, type ResolvedLocale } from '../i18n';
import { tasksMessages } from '../i18n/messages/tasks';
import { useImeGuard } from '../utils/ime';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { Collapsible, LiveEqualizer, TaskStatusGlyph } from './MotionPrimitives';

export type NewTask = {
  title: string;
  description?: string;
  assignedAgentId?: string | null;
  status?: TaskStatus;
  baseBranch?: string | null;
  isolatedWorktree?: boolean;
  branchName?: string;
};
export type TaskPatch = {
  title?: string;
  description?: string;
  status?: TaskStatus;
  assignedAgentId?: string | null;
  baseBranch?: string | null;
  worktreeId?: string | null;
};

type TaskViewMode = 'list' | 'board';

type TaskStatusLabelKey =
  | 'statusTodo'
  | 'statusQueued'
  | 'statusInProgress'
  | 'statusBlocked'
  | 'statusReview'
  | 'statusDone';

const BOARD_STAGES: Array<{
  id: TaskStatus;
  labelKey: TaskStatusLabelKey;
  icon: typeof Circle;
  color: string;
  dotColor: string;
}> = [
  {
    id: 'todo',
    labelKey: 'statusTodo',
    icon: CircleDashed,
    color: 'text-[var(--ag-text-muted)]',
    dotColor: 'bg-[var(--ag-text-muted)]',
  },
  {
    id: 'in_progress',
    labelKey: 'statusInProgress',
    icon: Clock3,
    color: 'text-[var(--ag-accent)]',
    dotColor: 'bg-[var(--ag-accent)]',
  },
  {
    id: 'blocked',
    labelKey: 'statusBlocked',
    icon: AlertOctagon,
    color: 'text-red-500',
    dotColor: 'bg-red-500',
  },
  {
    id: 'review',
    labelKey: 'statusReview',
    icon: Circle,
    color: 'text-[var(--ag-text-secondary)]',
    dotColor: 'bg-[var(--ag-text-secondary)]',
  },
  {
    id: 'done',
    labelKey: 'statusDone',
    icon: CircleCheck,
    color: 'text-emerald-500',
    dotColor: 'bg-emerald-500',
  },
];

const ALL_STATUSES: Array<{
  id: TaskStatus;
  labelKey: TaskStatusLabelKey;
  icon: typeof Circle;
  color: string;
}> = [
  { id: 'todo', labelKey: 'statusTodo', icon: CircleDashed, color: 'text-[var(--ag-text-muted)]' },
  { id: 'queued', labelKey: 'statusQueued', icon: Clock3, color: 'text-[var(--ag-text-secondary)]' },
  { id: 'in_progress', labelKey: 'statusInProgress', icon: Clock3, color: 'text-[var(--ag-accent)]' },
  { id: 'blocked', labelKey: 'statusBlocked', icon: AlertOctagon, color: 'text-red-500' },
  { id: 'review', labelKey: 'statusReview', icon: Circle, color: 'text-[var(--ag-text-secondary)]' },
  { id: 'done', labelKey: 'statusDone', icon: CircleCheck, color: 'text-emerald-500' },
];

function agentAvatarTone(agent: AgentProfile): AvatarStatusTone {
  if (agent.status === 'working' || agent.status === 'thinking') return 'working';
  if (agent.status === 'waiting_approval') return 'approval';
  if (agent.status === 'listening') return 'listening';
  if (agent.status === 'error') return 'error';
  return 'idle';
}

function isAgentOfflineForClaim(agent: AgentProfile | undefined): boolean {
  if (!agent) return false;
  return (
    agent.provider === 'mcp_external' &&
    agent.status !== 'listening' &&
    agent.status !== 'working'
  );
}

function formatRelativeTime(iso: string, locale: ResolvedLocale): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 45) return translateFrom(tasksMessages, locale, 'relativeJustNow');
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  const days = Math.floor(diffSec / 86_400);
  if (days === 1) return translateFrom(tasksMessages, locale, 'relativeYesterday');
  if (days < 30) return `${days}d`;
  return new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

function StatusGlyph({
  status,
  live = false,
  className = 'h-3.5 w-3.5',
}: {
  status: TaskStatus;
  live?: boolean;
  className?: string;
}) {
  return <TaskStatusGlyph status={status} live={live} className={className} />;
}

export function TaskBoard({
  tasks,
  agents,
  messages = [],
  worktrees = [],
  resolvedDark = false,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onDispatchTask,
  onViewAgentDiff,
  onCopyAgentPrompt,
  onOpenConnectModal,
  onOpenDiscussion,
}: {
  tasks: TaskItem[];
  agents: AgentProfile[];
  messages?: Message[];
  worktrees?: WorktreeInfo[];
  resolvedDark?: boolean;
  onCreateTask: (input: NewTask) => Promise<TaskItem | null | void>;
  onUpdateTask: (taskId: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDispatchTask?: (task: TaskItem, agent: AgentProfile) => Promise<void>;
  onViewAgentDiff?: (agentId: string, agentName: string, agentColor?: string) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onOpenConnectModal?: () => void;
  onOpenDiscussion?: () => void;
}) {
  const { t, locale } = useT(tasksMessages);
  const [viewMode, setViewMode] = useState<TaskViewMode>(() => {
    const saved = window.localStorage.getItem('ukihashi:taskViewMode');
    return saved === 'list' || saved === 'board' ? saved : 'board';
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createStage, setCreateStage] = useState<TaskStatus>('todo');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');

  // In-column / in-group instant quick-add
  const [quickAddStage, setQuickAddStage] = useState<TaskStatus | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');

  // Status quick popover on list rows / board cards
  const [statusMenuTaskId, setStatusMenuTaskId] = useState<string | null>(null);
  const [assigneeMenuOpen, setAssigneeMenuOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const [query, setQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<TaskStatus | null>(null);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const draggedTask = useRef<string | null>(null);
  const { compositionProps, isImeEvent } = useImeGuard();

  const changeViewMode = (mode: TaskViewMode) => {
    setViewMode(mode);
    window.localStorage.setItem('ukihashi:taskViewMode', mode);
  };

  // Close quick status or member filter popover on outside click or Escape
  useEffect(() => {
    if (!statusMenuTaskId && !assigneeMenuOpen) return;
    const onDown = () => {
      setStatusMenuTaskId(null);
      setAssigneeMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatusMenuTaskId(null);
        setAssigneeMenuOpen(false);
      }
    };
    window.addEventListener('click', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [statusMenuTaskId, assigneeMenuOpen]);

  // Stable sequential task identifiers (T-1, T-2...) ordered by createdAt
  const taskCodes = useMemo(() => {
    const ordered = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const map = new Map<string, string>();
    ordered.forEach((t, idx) => map.set(t.id, `T-${idx + 1}`));
    return map;
  }, [tasks]);

  const worktreeByAgentId = useMemo(
    () => new Map(worktrees.map((w) => [w.agentId, w])),
    [worktrees]
  );

  const detail = tasks.find((task) => task.id === detailId) ?? null;

  useEffect(() => {
    if (detail) {
      setEditTitle(detail.title);
      setEditDescription(detail.description);
      setConfirmDeleteId(null);
    }
  }, [detail?.id, detail?.title, detail?.description]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (assigneeFilter === 'unassigned' && t.assignedAgentId !== null) return false;
      if (
        assigneeFilter !== 'all' &&
        assigneeFilter !== 'unassigned' &&
        t.assignedAgentId !== assigneeFilter
      ) {
        return false;
      }
      if (q) {
        const code = (taskCodes.get(t.id) ?? '').toLowerCase();
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchDesc = t.description.toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !code.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, query, assigneeFilter, taskCodes]);

  const detailRelatedMessages = useMemo(() => {
    if (!detail) return [];
    const titleNeedle = detail.title.trim();
    return messages
      .filter((m) => {
        if (m.metadata?.dispatchedTaskId === detail.id) return true;
        if (titleNeedle.length >= 2 && m.body.includes(titleNeedle)) return true;
        return false;
      })
      .slice(-8)
      .reverse();
  }, [detail, messages]);

  const mutate = async (action: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message || t('operationFailed'));
    } finally {
      setSaving(false);
    }
  };

  const openCreateModal = (stage: TaskStatus = 'todo') => {
    setDetailId(null);
    setQuickAddStage(null);
    setCreateStage(stage);
    setTitle('');
    setDescription('');
    setAssignee(
      assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' ? assigneeFilter : ''
    );
    setError(null);
    setCreateModalOpen(true);
  };

  const submitQuickAdd = async (stage: TaskStatus) => {
    const trimmed = quickAddTitle.trim();
    if (!trimmed) {
      setQuickAddStage(null);
      return;
    }
    setQuickAddTitle('');
    setQuickAddStage(null);
    await mutate(() =>
      onCreateTask({
        title: trimmed,
        description: '',
        assignedAgentId:
          assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' ? assigneeFilter : null,
        status: stage,
      })
    );
  };

  const submitCreateModal = async (dispatchAfter: boolean) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const targetAgent = assignee ? agents.find((a) => a.id === assignee) : undefined;
    await mutate(async () => {
      const created = await onCreateTask({
        title: trimmed,
        description: description.trim(),
        assignedAgentId: assignee || null,
        status: dispatchAfter ? 'todo' : createStage,
      });
      setCreateModalOpen(false);
      setTitle('');
      setDescription('');
      setAssignee('');
      if (dispatchAfter && created && targetAgent && onDispatchTask) {
        await onDispatchTask(created, targetAgent);
      }
    });
  };

  const detailAgent = detail ? agents.find((m) => m.id === detail.assignedAgentId) : undefined;
  const detailWorktree = detailAgent ? worktreeByAgentId.get(detailAgent.id) : undefined;
  const detailDirty =
    Boolean(detail) &&
    (editTitle.trim() !== detail!.title || editDescription.trim() !== detail!.description);
  const hasFilter = query.trim().length > 0 || assigneeFilter !== 'all';

  const getStageGroup = (stageId: TaskStatus) =>
    stageId === 'todo'
      ? filteredTasks
          .filter((task) => task.status === 'queued' || task.status === 'todo')
          .sort((a, b) => Number(b.status === 'queued') - Number(a.status === 'queued'))
      : filteredTasks.filter((task) => task.status === stageId);

  const renderStatusPopover = (task: TaskItem) => {
    if (statusMenuTaskId !== task.id) return null;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="ukihashi-popover ukihashi-floating absolute left-0 top-full z-30 mt-1 w-36 rounded-xl p-1 text-xs"
      >
        {ALL_STATUSES.map((st) => {
          const active = task.status === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setStatusMenuTaskId(null);
                if (!active) void mutate(() => onUpdateTask(task.id, { status: st.id }));
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                active
                  ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <TaskStatusGlyph status={st.id} className="h-3.5 w-3.5" />
              <span>{t(st.labelKey)}</span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <section
      aria-label={t('boardAria')}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]"
    >
      {/* Slim Linear-Style Single-Row Toolbar (responsive & overlap-free at 1080×700) */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] px-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div className="flex h-7 min-w-[96px] max-w-[188px] flex-1 items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-xs transition focus-within:border-[var(--ag-border-strong)]">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('boardSearchPlaceholder')}
              className="w-full min-w-0 bg-transparent text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
            />
            {query && (
              <button
                type="button"
                aria-label={t('clearSearchAria')}
                onClick={() => setQuery('')}
                className="shrink-0 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {agents.length > 0 && (() => {
            const selectedAgent =
              assigneeFilter === 'all'
                ? null
                : agents.find((a) => a.id === assigneeFilter) ?? null;
            return (
              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={assigneeMenuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setStatusMenuTaskId(null);
                    setAssigneeMenuOpen((open) => !open);
                  }}
                  className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition ${
                    selectedAgent
                      ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                      : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  {selectedAgent ? (
                    <>
                      <AgentAvatar
                        name={selectedAgent.name}
                        provider={selectedAgent.provider}
                        color={selectedAgent.color}
                        size={15}
                        dark={resolvedDark}
                      />
                      <span className="max-w-[72px] truncate">{selectedAgent.name}</span>
                    </>
                  ) : (
                    <>
                      <UserRound className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span>{t('allMembers')}</span>
                    </>
                  )}
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-65" />
                </button>

                {assigneeMenuOpen && (
                  <div
                    role="listbox"
                    aria-label={t('filterByMemberAria')}
                    onClick={(e) => e.stopPropagation()}
                    className="ukihashi-popover ukihashi-floating absolute left-0 top-full z-30 mt-1 w-44 rounded-xl p-1 text-xs"
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={assigneeFilter === 'all'}
                      onClick={() => {
                        setAssigneeFilter('all');
                        setAssigneeMenuOpen(false);
                      }}
                      className={`flex h-7 w-full items-center justify-between gap-2 rounded-lg px-2 text-left transition ${
                        assigneeFilter === 'all'
                          ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                          : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <UserRound className="h-3.5 w-3.5 opacity-70" />
                        {t('allMembers')}
                      </span>
                      {assigneeFilter === 'all' && <Check className="h-3 w-3 text-[var(--ag-accent)]" />}
                    </button>
                    {agents.map((a) => {
                      const active = assigneeFilter === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => {
                            setAssigneeFilter(active ? 'all' : a.id);
                            setAssigneeMenuOpen(false);
                          }}
                          className={`flex h-7 w-full items-center justify-between gap-2 rounded-lg px-2 text-left transition ${
                            active
                              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <AgentAvatar
                              name={a.name}
                              provider={a.provider}
                              color={a.color}
                              size={16}
                              dark={resolvedDark}
                              status={agentAvatarTone(a)}
                            />
                            <span className="truncate">{a.name}</span>
                          </span>
                          {active && <Check className="h-3 w-3 shrink-0 text-[var(--ag-accent)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {hasFilter && (
            <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--ag-text-secondary)]">
              <span className="hidden whitespace-nowrap tabular-nums xl:inline">
                {t('matchedCount', { matched: filteredTasks.length, total: tasks.length })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setAssigneeFilter('all');
                }}
                className="whitespace-nowrap rounded-md bg-[var(--ag-subtle)] px-2 py-0.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
              >
                {t('clearFilters')}
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* List / Board Segmented View Switcher (macOS / Orca sliding thumb) */}
          <div
            role="group"
            aria-label={t('viewSwitchAria')}
            className="relative grid shrink-0 grid-cols-2 items-center rounded-lg bg-[var(--ag-subtle)] p-0.5 text-xs"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-[var(--ag-elevated)] shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                transform: viewMode === 'board' ? 'translateX(100%)' : 'translateX(0%)',
              }}
            />
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => changeViewMode('list')}
              title={t('listViewTitle')}
              className={`relative z-10 inline-flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium transition-colors ${
                viewMode === 'list'
                  ? 'text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
              }`}
            >
              <List className="h-3.5 w-3.5 shrink-0" />
              {t('listView')}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'board'}
              onClick={() => changeViewMode('board')}
              title={t('boardViewTitle')}
              className={`relative z-10 inline-flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium transition-colors ${
                viewMode === 'board'
                  ? 'text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
              {t('boardView')}
            </button>
          </div>

          {tasks.length > 0 && (
            <button
              type="button"
              onClick={() => openCreateModal('todo')}
              className="ukihashi-press inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--ag-primary-bg)] px-2.5 text-xs font-medium text-[var(--ag-primary-text)] hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              {t('newTask')}
            </button>
          )}
        </div>
      </div>

      {error && !detail && !createModalOpen && (
        <p role="alert" className="border-b border-[var(--ag-border)] px-4 py-2 text-xs text-red-500">
          {error}
        </p>
      )}

      {/* Main Content Area: Grouped List View OR Airy 5-Column Board View */}
      <div className="relative min-h-0 flex-1 overflow-auto">
        {viewMode === 'list' ? (
          <div key="view-list" className="ukihashi-tab-panel-in mx-auto w-full max-w-5xl px-4 py-3">
            {tasks.length > 0 && (
              <div className="space-y-2.5">
                {BOARD_STAGES.map(({ id, labelKey }) => {
                  const label = t(labelKey);
                  const group = getStageGroup(id);
                  const queuedCount =
                    id === 'todo' ? group.filter((t) => t.status === 'queued').length : 0;
                  const isCollapsed = Boolean(collapsedGroups[id]);
                  const showQuickAddHere = quickAddStage === id;

                  if (group.length === 0 && !showQuickAddHere && hasFilter) {
                    return null;
                  }

                  return (
                    <section
                      key={id}
                      aria-label={label}
                      className="overflow-visible rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)]"
                    >
                      {/* Group Header */}
                      <div className="flex h-9 items-center justify-between gap-2 px-3 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedGroups((prev) => ({ ...prev, [id]: !isCollapsed }))
                          }
                          className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ag-text)]"
                        >
                          <ChevronRight
                            className={`h-3.5 w-3.5 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                              isCollapsed ? '' : 'rotate-90'
                            }`}
                          />
                          <TaskStatusGlyph
                            status={id}
                            live={id === 'in_progress' && group.length > 0}
                            className="h-3.5 w-3.5"
                          />
                          <span>{label}</span>
                          <span className="font-mono text-[11px] font-normal tabular-nums text-[var(--ag-text-muted)]">
                            {group.length}
                          </span>
                          {queuedCount > 0 && (
                            <span className="rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--ag-text-secondary)]">
                              {t('queuedCount', { count: queuedCount })}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          title={t('quickAddStageTitle', { stage: label })}
                          onClick={() => {
                            setCollapsedGroups((prev) => ({ ...prev, [id]: false }));
                            setQuickAddStage(id);
                            setQuickAddTitle('');
                          }}
                          className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <Collapsible open={!isCollapsed}>
                        <div className="divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)] bg-[var(--ag-canvas)]">
                          {showQuickAddHere && (
                            <div className="flex h-10 items-center gap-2 px-3">
                              <TaskStatusGlyph status={id} className="h-3.5 w-3.5 opacity-60" />
                              <input
                                autoFocus
                                type="text"
                                value={quickAddTitle}
                                {...compositionProps}
                                onChange={(e) => setQuickAddTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (isImeEvent(e)) return;
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void submitQuickAdd(id);
                                  } else if (e.key === 'Escape') {
                                    setQuickAddStage(null);
                                  }
                                }}
                                onBlur={() => {
                                  if (!quickAddTitle.trim()) setQuickAddStage(null);
                                }}
                                placeholder={t('quickAddStagePlaceholder', { stage: label })}
                                className="flex-1 bg-transparent text-[13px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void submitQuickAdd(id)}
                                disabled={!quickAddTitle.trim()}
                                className="rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] disabled:opacity-40"
                              >
                                {t('create')}
                              </button>
                            </div>
                          )}

                          {group.map((task) => {
                            const agent = agents.find((m) => m.id === task.assignedAgentId);
                            const wt = agent ? worktreeByAgentId.get(agent.id) : undefined;
                            const isWaitingClaim = task.status === 'queued';
                            const offline = isAgentOfflineForClaim(agent);
                            const isLiveWorking =
                              task.status === 'in_progress' &&
                              Boolean(agent) &&
                              (agent!.status === 'working' || agent!.status === 'thinking');
                            return (
                              <div
                                key={task.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  setError(null);
                                  setDetailId(task.id);
                                }}
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setDetailId(task.id);
                                  }
                                }}
                                className={`group/row flex min-h-11 items-center gap-3 px-3 py-2 text-left transition ${
                                  detailId === task.id
                                    ? 'bg-[var(--ag-accent-soft)]'
                                    : 'hover:bg-[var(--ag-hover)]'
                                }`}
                              >
                                {/* Clickable Status Picker */}
                                <div className="relative shrink-0">
                                  <button
                                    type="button"
                                    title={t('switchStatusTitle')}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setStatusMenuTaskId((curr) =>
                                        curr === task.id ? null : task.id
                                      );
                                    }}
                                    className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-[var(--ag-hover)]"
                                  >
                                    <StatusGlyph status={task.status} live={isLiveWorking} />
                                  </button>
                                  {renderStatusPopover(task)}
                                </div>

                                {/* Task Code */}
                                <span className="w-9 shrink-0 font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                                  {taskCodes.get(task.id)}
                                </span>

                                {/* Title + Inline Status Chips */}
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <span className="truncate text-[13px] font-medium text-[var(--ag-text)]">
                                    {task.title}
                                  </span>
                                  {task.modelActual ? (
                                    <span
                                      title={t('modelActualTitle')}
                                      className="truncate text-[11px] text-[var(--ag-text-muted)]"
                                    >
                                      {formatStoredModelLabel(task.modelActual, locale)}
                                    </span>
                                  ) : task.modelRequest ? (
                                    <span
                                      title={t('modelRequestTitle')}
                                      className="truncate text-[11px] text-[var(--ag-text-muted)]"
                                    >
                                      {t('modelRequestPrefix', {
                                        model: formatStoredModelLabel(task.modelRequest, locale),
                                      })}
                                    </span>
                                  ) : null}
                                  {isWaitingClaim && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--ag-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-text-muted)]" />
                                      {t('statusQueued')}
                                    </span>
                                  )}
                                  {task.status === 'in_progress' && (
                                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--ag-accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-accent)]">
                                      <LiveEqualizer />
                                      <span className={isLiveWorking ? 'ukihashi-shimmer-text' : ''}>
                                        {isLiveWorking ? t('statusRunning') : t('statusInProgress')}
                                      </span>
                                    </span>
                                  )}
                                </div>

                                {/* Right Meta: Reconnect / Branch Diff / Brand Avatar / Time / Quick Dispatch */}
                                <div className="flex shrink-0 items-center gap-2.5 text-xs">
                                  {isWaitingClaim &&
                                    offline &&
                                    agent &&
                                    (onCopyAgentPrompt || onOpenConnectModal) && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (onCopyAgentPrompt) onCopyAgentPrompt(agent, false);
                                          else onOpenConnectModal?.();
                                        }}
                                        className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        <Link2 className="h-3 w-3" />
                                        {t('reconnect')}
                                      </button>
                                    )}

                                  {wt && wt.exists && wt.changedFiles.length > 0 && agent && onViewAgentDiff && (
                                    <button
                                      type="button"
                                      title={t(
                                        wt.changedFiles.length === 1
                                          ? 'viewChangedFilesTitleOne'
                                          : 'viewChangedFilesTitleMany',
                                        { name: agent.name, count: wt.changedFiles.length }
                                      )}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void onViewAgentDiff(agent.id, agent.name, agent.color);
                                      }}
                                      className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-subtle)] px-2 font-mono text-[10.5px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                    >
                                      <GitBranch className="h-3 w-3 opacity-70" />
                                      {wt.changedFiles.length}
                                    </button>
                                  )}

                                  {agent && onDispatchTask && task.status !== 'done' && (
                                    <button
                                      type="button"
                                      title={t('dispatchToTitle', { name: agent.name })}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void mutate(() => onDispatchTask(task, agent));
                                      }}
                                      className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] group-hover/row:opacity-100"
                                    >
                                      <Send className="h-3 w-3" />
                                      {t('dispatch')}
                                    </button>
                                  )}

                                  <div className="flex w-24 items-center justify-end gap-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
                                    {agent ? (
                                      <>
                                        <AgentAvatar
                                          name={agent.name}
                                          provider={agent.provider}
                                          color={agent.color}
                                          size={18}
                                          dark={resolvedDark}
                                          status={agentAvatarTone(agent)}
                                          dimmed={offline}
                                          ringClass="ring-[var(--ag-canvas)]"
                                        />
                                        <span className="truncate">{agent.name}</span>
                                      </>
                                    ) : (
                                      <span className="text-[var(--ag-text-muted)]">{t('unassigned')}</span>
                                    )}
                                  </div>

                                  <span className="min-w-10 shrink-0 whitespace-nowrap text-right font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
                                    {formatRelativeTime(task.updatedAt, locale)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}

                          {group.length === 0 && !showQuickAddHere && (
                            <div className="px-3 py-2.5 text-[11.5px] text-[var(--ag-text-muted)]">
                              {t('noTasksInGroup')}
                            </div>
                          )}
                        </div>
                      </Collapsible>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Airy Linear/Multica 5-Column Board View (comfortable min column width + horizontal scroll) */
          <div key="view-board" className="ukihashi-tab-panel-in h-full p-3.5">
            <div className="grid min-h-full min-w-[1120px] grid-cols-5 gap-3">
              {BOARD_STAGES.map(({ id, labelKey }) => {
                const label = t(labelKey);
                const group = getStageGroup(id);
                const queuedCount =
                  id === 'todo' ? group.filter((t) => t.status === 'queued').length : 0;
                const showQuickAddHere = quickAddStage === id;

                return (
                  <section
                    key={id}
                    aria-label={label}
                    onDragOver={(event) => {
                      if (draggedTask.current === null) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setDropStage(id);
                    }}
                    onDragLeave={(event) => {
                      if (
                        !(event.relatedTarget instanceof Node) ||
                        !event.currentTarget.contains(event.relatedTarget)
                      ) {
                        setDropStage((stage) => (stage === id ? null : stage));
                      }
                    }}
                    onDrop={(event) => {
                      const taskId = draggedTask.current;
                      if (!taskId) return;
                      event.preventDefault();
                      const task = tasks.find((item) => item.id === taskId);
                      draggedTask.current = null;
                      setDraggingTaskId(null);
                      setDropStage(null);
                      if (task && task.status !== id) {
                        void mutate(() => onUpdateTask(task.id, { status: id }));
                      }
                    }}
                    className={`group/col flex min-w-0 flex-col rounded-xl p-2 transition-all duration-200 ${
                      dropStage === id
                        ? 'bg-[var(--ag-accent-soft)] ring-1 ring-[var(--ag-accent)]'
                        : 'bg-[var(--ag-subtle)]'
                    }`}
                  >
                    <div className="flex h-7 items-center gap-1.5 px-1.5 pb-1 text-xs font-medium text-[var(--ag-text)]">
                      <TaskStatusGlyph
                        status={id}
                        live={id === 'in_progress' && group.length > 0}
                        className="h-3.5 w-3.5"
                      />
                      <span className="whitespace-nowrap">{label}</span>
                      <span className="shrink-0 font-mono text-[11px] font-normal tabular-nums text-[var(--ag-text-muted)]">
                        {group.length}
                      </span>
                      {queuedCount > 0 && (
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--ag-text-secondary)]">
                          {t('queuedCount', { count: queuedCount })}
                        </span>
                      )}
                      <button
                        type="button"
                        title={t('quickAddColumnTitle', { stage: label })}
                        onClick={() => {
                          setQuickAddStage(id);
                          setQuickAddTitle('');
                        }}
                        className="ukihashi-press ml-auto inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] group-hover/col:opacity-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-2 pt-1">
                      {/* In-column instant quick-add card */}
                      {showQuickAddHere && (
                        <div className="ukihashi-popover rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-2.5 shadow-sm">
                          <input
                            autoFocus
                            type="text"
                            value={quickAddTitle}
                            {...compositionProps}
                            onChange={(e) => setQuickAddTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (isImeEvent(e)) return;
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void submitQuickAdd(id);
                              } else if (e.key === 'Escape') {
                                setQuickAddStage(null);
                              }
                            }}
                            placeholder={t('quickAddCardPlaceholder')}
                            className="w-full bg-transparent text-[13px] font-medium text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
                          />
                          <div className="mt-2 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setQuickAddStage(null)}
                              className="rounded-md px-2 py-0.5 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
                            >
                              {t('cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={!quickAddTitle.trim()}
                              onClick={() => void submitQuickAdd(id)}
                              className="ukihashi-press rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ag-primary-text)] disabled:opacity-40"
                            >
                              {t('add')}
                            </button>
                          </div>
                        </div>
                      )}

                      {group.map((task) => {
                        const agent = agents.find((member) => member.id === task.assignedAgentId);
                        const wt = agent ? worktreeByAgentId.get(agent.id) : undefined;
                        const isWaitingClaim = task.status === 'queued';
                        const isInProgress = task.status === 'in_progress';
                        const assigneeOffline = isAgentOfflineForClaim(agent);
                        const isLiveWorking =
                          isInProgress &&
                          Boolean(agent) &&
                          (agent!.status === 'working' || agent!.status === 'thinking');
                        const isDragging = draggingTaskId === task.id;

                        return (
                          <div
                            key={task.id}
                            draggable={!saving}
                            onDragStart={(event) => {
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', task.id);
                              draggedTask.current = task.id;
                              setDraggingTaskId(task.id);
                            }}
                            onDragEnd={() => {
                              draggedTask.current = null;
                              setDraggingTaskId(null);
                              setDropStage(null);
                            }}
                            onClick={() => {
                              setError(null);
                              setDetailId(task.id);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setDetailId(task.id);
                              }
                            }}
                            className={`ukihashi-card-interactive group/card relative cursor-grab rounded-xl border bg-[var(--ag-elevated)] p-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] active:cursor-grabbing ${
                              isDragging ? 'scale-[0.97] opacity-45' : ''
                            } ${
                              detailId === task.id
                                ? 'border-[var(--ag-accent)] ring-1 ring-[var(--ag-accent)]'
                                : isInProgress
                                  ? 'ukihashi-live-card border-[var(--ag-accent)]'
                                  : isWaitingClaim
                                    ? 'border-[var(--ag-border-strong)] hover:border-[var(--ag-accent)]'
                                    : 'border-[var(--ag-border)] hover:border-[var(--ag-border-strong)]'
                            }`}
                          >
                            {isInProgress && (
                              <span
                                aria-hidden="true"
                                className="ukihashi-live-sheen pointer-events-none absolute inset-x-0 top-0 h-2 rounded-t-xl"
                              />
                            )}
                            {/* Row 1: Task Code + Live/Claim State */}
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
                                  {taskCodes.get(task.id)}
                                </span>
                                {isWaitingClaim && (
                                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--ag-text-secondary)]">
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-muted)]" />
                                    {t('statusQueued')}
                                  </span>
                                )}
                                {isInProgress && (
                                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--ag-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--ag-accent)]">
                                    <LiveEqualizer />
                                    <span className={isLiveWorking ? 'ukihashi-shimmer-text' : ''}>
                                      {isLiveWorking ? t('statusRunning') : t('statusInProgress')}
                                    </span>
                                  </span>
                                )}
                              </div>

                              {isWaitingClaim &&
                              assigneeOffline &&
                              agent &&
                              (onCopyAgentPrompt || onOpenConnectModal) ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (onCopyAgentPrompt) onCopyAgentPrompt(agent, false);
                                    else onOpenConnectModal?.();
                                  }}
                                  title={t('copyConnectPromptTitle', { name: agent.name })}
                                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                >
                                  <Link2 className="h-3 w-3 shrink-0" />
                                  {t('connect')}
                                </button>
                              ) : (
                                <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                                  {formatRelativeTime(task.updatedAt, locale)}
                                </span>
                              )}
                            </div>

                            {/* Row 2: Title & Description Preview */}
                            <div className="mt-1.5 line-clamp-2 break-words text-[13px] font-medium leading-snug text-[var(--ag-text)]">
                              {task.title}
                            </div>
                            {task.modelActual ? (
                              <div
                                title={t('modelActualTitle')}
                                className="mt-1 truncate text-[11px] text-[var(--ag-text-muted)]"
                              >
                                {formatStoredModelLabel(task.modelActual, locale)}
                              </div>
                            ) : task.modelRequest ? (
                              <div
                                title={t('modelRequestTitle')}
                                className="mt-1 truncate text-[11px] text-[var(--ag-text-muted)]"
                              >
                                {t('modelRequestPrefix', {
                                  model: formatStoredModelLabel(task.modelRequest, locale),
                                })}
                              </div>
                            ) : null}
                            {task.description && (
                              <p className="mt-1 line-clamp-1 text-[11px] leading-snug text-[var(--ag-text-muted)]">
                                {task.description}
                              </p>
                            )}

                            {/* Row 3: Brand Avatar + Branch Badge / Hover Dispatch */}
                            <div className="mt-2.5 flex items-center justify-between gap-1.5 text-[11px] text-[var(--ag-text-secondary)]">
                              <span className="flex min-w-0 items-center gap-1.5">
                                {agent ? (
                                  <AgentAvatar
                                    name={agent.name}
                                    provider={agent.provider}
                                    color={agent.color}
                                    size={18}
                                    dark={resolvedDark}
                                    status={agentAvatarTone(agent)}
                                    dimmed={assigneeOffline}
                                    ringClass="ring-[var(--ag-elevated)]"
                                  />
                                ) : (
                                  <UserRound className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                                )}
                                <span className="truncate">{agent?.name ?? t('unassigned')}</span>
                              </span>

                              <div className="flex shrink-0 items-center gap-1">
                                {wt &&
                                  wt.exists &&
                                  wt.changedFiles.length > 0 &&
                                  agent &&
                                  onViewAgentDiff && (
                                    <button
                                      type="button"
                                      title={t('viewAgentBranchDiffTitle', { name: agent.name })}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void onViewAgentDiff(agent.id, agent.name, agent.color);
                                      }}
                                      className="inline-flex h-5 items-center gap-0.5 rounded bg-[var(--ag-subtle)] px-1.5 font-mono text-[10px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                    >
                                      <GitBranch className="h-2.5 w-2.5" />
                                      {wt.changedFiles.length}
                                    </button>
                                  )}
                                {agent && onDispatchTask && task.status !== 'done' && (
                                  <button
                                    type="button"
                                    title={t('dispatchToTitle', { name: agent.name })}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void mutate(() => onDispatchTask(task, agent));
                                    }}
                                    className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-accent)] group-hover/card:opacity-100"
                                  >
                                    <Send className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {/* First-Run Empty State */}
        {tasks.length === 0 && !createModalOpen && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pointer-events-auto flex flex-col items-center rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-8 py-6 text-center backdrop-blur-sm ukihashi-floating">
              <div className="text-[14px] font-semibold text-[var(--ag-text)]">{t('boardEmptyTitle')}</div>
              <p className="mt-1 max-w-xs text-xs text-[var(--ag-text-muted)]">
                {t('boardEmptyDesc')}
              </p>
              <button
                type="button"
                onClick={() => openCreateModal('todo')}
                className="ukihashi-press mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('createFirstTask')}
              </button>
            </div>
          </div>
        )}

        {/* Filter Zero-Match State */}
        {tasks.length > 0 && filteredTasks.length === 0 && !createModalOpen && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pointer-events-auto flex flex-col items-center rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-7 py-5 text-center backdrop-blur-sm ukihashi-floating">
              <div className="text-sm font-semibold text-[var(--ag-text)]">{t('noMatchedTasksTitle')}</div>
              <p className="mt-1 text-xs text-[var(--ag-text-muted)]">
                {t(tasks.length === 1 ? 'noMatchedTasksDescOne' : 'noMatchedTasksDescMany', {
                  count: tasks.length,
                })}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setAssigneeFilter('all');
                }}
                className="ukihashi-press mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-xs font-medium text-[var(--ag-primary-text)] hover:opacity-90"
              >
                {t('clearFilters')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Centered Linear/Multica Quick-Create Modal */}
      {createModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('newTask')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateModalOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setCreateModalOpen(false);
            }
          }}
          className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitCreateModal(Boolean(assignee && onDispatchTask));
            }}
            className="ukihashi-floating w-full max-w-[500px] overflow-hidden rounded-2xl text-[var(--ag-text)]"
          >
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <span className="text-xs font-medium text-[var(--ag-text-muted)]">{t('newTask')}</span>
              <button
                type="button"
                aria-label={t('closeAria')}
                onClick={() => setCreateModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-5 pb-4">
              <input
                required
                autoFocus
                aria-label={t('taskTitleAria')}
                value={title}
                {...compositionProps}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && isImeEvent(e)) e.preventDefault();
                }}
                placeholder={t('taskTitleModalPlaceholder')}
                className="w-full bg-transparent text-[15px] font-semibold tracking-tight text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
              />
              <textarea
                aria-label={t('taskDescAria')}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && title.trim()) {
                    e.preventDefault();
                    void submitCreateModal(Boolean(assignee && onDispatchTask));
                  }
                }}
                placeholder={t('taskDescModalPlaceholder')}
                className="w-full resize-none rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-border-strong)]"
              />

              {/* Assignee Brand Pills */}
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-medium text-[var(--ag-text-muted)]">{t('assignTo')}</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAssignee('')}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                      assignee === ''
                        ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                        : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    <UserRound className="h-3 w-3 opacity-70" />
                    {t('leaveUnassigned')}
                  </button>
                  {agents.map((a) => {
                    const selected = assignee === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setAssignee(selected ? '' : a.id)}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                          selected
                            ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                            : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                        }`}
                      >
                        <AgentAvatar
                          name={a.name}
                          provider={a.provider}
                          color={a.color}
                          size={16}
                          dark={resolvedDark}
                          status={agentAvatarTone(a)}
                          ringClass="ring-[var(--ag-subtle)]"
                        />
                        <span>{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {error && (
              <p role="alert" className="px-5 pb-2 text-xs text-red-500">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-[var(--ag-border)] px-5 py-3">
              <div className="flex items-center gap-1">
                {BOARD_STAGES.slice(0, 3).map((st) => {
                  const Icon = st.icon;
                  const active = createStage === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setCreateStage(st.id)}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] transition ${
                        active
                          ? 'bg-[var(--ag-elevated)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border)]'
                          : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                      }`}
                    >
                      <Icon className={`h-3 w-3 ${st.color}`} />
                      {t(st.labelKey)}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {assignee && onDispatchTask ? (
                  <>
                    <button
                      type="button"
                      disabled={saving || !title.trim()}
                      onClick={() => void submitCreateModal(false)}
                      className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                    >
                      {t('createOnly')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !title.trim()}
                      className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-xs font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                    >
                      <Send className="h-3 w-3" />
                      {t('createAndDispatch')}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setCreateModalOpen(false)}
                      className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !title.trim()}
                      className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                    >
                      {t('createTask')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Multica-Inspired Slide-Over Issue Detail Drawer */}
      {detail && (
        <aside
          aria-label={t('taskDetailAria')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDetailId(null);
          }}
          className="ukihashi-detail-panel absolute inset-y-0 right-0 z-20 flex w-full max-w-[440px] flex-col border-l border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] shadow-2xl"
        >
          {/* Drawer Header */}
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--ag-border)] px-4">
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--ag-text-secondary)]">
                {taskCodes.get(detail.id)}
              </span>
              <span className="text-[11px] text-[var(--ag-text-muted)]">
                {t('updatedAt', { time: formatRelativeTime(detail.updatedAt, locale) })}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {confirmDeleteId === detail.id ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void mutate(async () => {
                        await onDeleteTask(detail.id);
                        setDetailId(null);
                      })
                    }
                    className="rounded-md bg-red-500 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-600"
                  >
                    {t('confirmDelete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="rounded-md px-1.5 py-1 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
                  >
                    {t('cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  title={t('deleteTaskTitle')}
                  onClick={() => setConfirmDeleteId(detail.id)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                aria-label={t('closeDetailAria')}
                onClick={() => setDetailId(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            {/* Title + Description Editor */}
            <div className="space-y-2.5">
              <input
                aria-label={t('editTaskTitleAria')}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-[15px] font-semibold tracking-tight text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-hover)] focus:border-[var(--ag-border-strong)] focus:bg-[var(--ag-canvas)] focus:px-2.5"
              />
              <textarea
                aria-label={t('editTaskDescAria')}
                rows={3}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder={t('editTaskDescPlaceholder')}
                className="w-full resize-none rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-border-strong)]"
              />
              {detailDirty && (
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditTitle(detail.title);
                      setEditDescription(detail.description);
                    }}
                    className="rounded-lg px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
                  >
                    {t('revert')}
                  </button>
                  <button
                    type="button"
                    disabled={saving || !editTitle.trim()}
                    onClick={() =>
                      void mutate(() =>
                        onUpdateTask(detail.id, {
                          title: editTitle.trim(),
                          description: editDescription.trim(),
                        })
                      )
                    }
                    className="ukihashi-press rounded-lg bg-[var(--ag-primary-bg)] px-3 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                  >
                    {t('saveChanges')}
                  </button>
                </div>
              )}
            </div>

            {/* Properties Section (Icon Pills, zero raw HTML selects) */}
            <div className="space-y-3.5 border-t border-[var(--ag-border)] pt-4">
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--ag-text-muted)]">{t('statusLabel')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_STATUSES.map((st) => {
                    const Icon = st.icon;
                    const active = detail.status === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          if (!active) void mutate(() => onUpdateTask(detail.id, { status: st.id }));
                        }}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                          active
                            ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                            : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                        }`}
                      >
                        <Icon className={`h-3.5 w-3.5 ${st.color}`} />
                        <span>{t(st.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--ag-text-muted)]">{t('assigneeLabel')}</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void mutate(() => onUpdateTask(detail.id, { assignedAgentId: null }))
                    }
                    className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                      detail.assignedAgentId === null
                        ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                        : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    <UserRound className="h-3 w-3 opacity-70" />
                    {t('unassigned')}
                  </button>
                  {agents.map((a) => {
                    const active = detail.assignedAgentId === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void mutate(() => onUpdateTask(detail.id, { assignedAgentId: a.id }))
                        }
                        className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                          active
                            ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                            : 'border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                        }`}
                      >
                        <AgentAvatar
                          name={a.name}
                          provider={a.provider}
                          color={a.color}
                          size={16}
                          dark={resolvedDark}
                          status={agentAvatarTone(a)}
                          ringClass="ring-[var(--ag-subtle)]"
                        />
                        <span>{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(detail.modelActual || detail.modelRequest) && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[var(--ag-text-muted)]">
                    {t('modelAndEffort')}
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-xs text-[var(--ag-text-secondary)]">
                    <span className="font-mono">
                      {detail.modelActual
                        ? formatStoredModelLabel(detail.modelActual, locale)
                        : t('modelRequestPrefix', {
                            model: formatStoredModelLabel(detail.modelRequest, locale),
                          })}
                    </span>
                    {!detail.modelActual && (
                      <span className="text-[10.5px] text-[var(--ag-text-muted)]">
                        {t('modelUnreportedNote')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Associated Worktree Branch & Diff */}
              {(detail.worktreeBranch || detailAgent?.branchName) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5 text-[var(--ag-text-secondary)]">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate font-mono text-[11px]">
                      {detail.worktreeBranch || detailAgent?.branchName}
                    </span>
                    {detailWorktree && detailWorktree.changedFiles.length > 0 && (
                      <span className="shrink-0 rounded bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--ag-text)]">
                        {t(
                          detailWorktree.changedFiles.length === 1
                            ? 'fileCountOne'
                            : 'fileCountMany',
                          { count: detailWorktree.changedFiles.length }
                        )}
                      </span>
                    )}
                  </span>
                  {detailAgent && onViewAgentDiff && (
                    <button
                      type="button"
                      onClick={() =>
                        void onViewAgentDiff(detailAgent.id, detailAgent.name, detailAgent.color)
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--ag-accent)] transition hover:bg-[var(--ag-accent-soft)]"
                    >
                      <Eye className="h-3 w-3" />
                      {t('viewDiff')}
                    </button>
                  )}
                </div>
              )}

              {/* Primary Dispatch / Reconnect CTA */}
              {detailAgent && onDispatchTask && detail.status !== 'done' && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void mutate(() => onDispatchTask(detail, detailAgent))}
                    className="ukihashi-press inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-45"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {detail.status === 'queued'
                      ? t('remindAgent', { name: detailAgent.name })
                      : t('dispatchNowTo', { name: detailAgent.name })}
                  </button>
                  {detail.status === 'queued' &&
                    isAgentOfflineForClaim(detailAgent) &&
                    onCopyAgentPrompt && (
                      <button
                        type="button"
                        onClick={() => onCopyAgentPrompt(detailAgent, false)}
                        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-3 text-xs font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {t('copyConnect')}
                      </button>
                    )}
                </div>
              )}
            </div>

            {/* Related Discussion Activity Feed (Multica Issue Activity feel) */}
            <div className="space-y-2.5 border-t border-[var(--ag-border)] pt-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {t('relatedActivity')}
                  <span className="font-mono tabular-nums">{detailRelatedMessages.length}</span>
                </span>
                {onOpenDiscussion && (
                  <button
                    type="button"
                    onClick={onOpenDiscussion}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)]"
                  >
                    {t('openDiscussion')}
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              {detailRelatedMessages.length === 0 ? (
                <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-3 text-center text-[11.5px] text-[var(--ag-text-muted)]">
                  {t('noRelatedActivity')}
                </div>
              ) : (
                <div className="space-y-2">
                  {detailRelatedMessages.map((msg) => {
                    const msgAgent = agents.find(
                      (a) => a.name.toLowerCase() === msg.author.toLowerCase()
                    );
                    return (
                      <div
                        key={msg.id}
                        className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium text-[var(--ag-text)]">
                            {msgAgent ? (
                              <AgentAvatar
                                name={msgAgent.name}
                                provider={msgAgent.provider}
                                color={msgAgent.color}
                                size={16}
                                dark={resolvedDark}
                              />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-accent)]" />
                            )}
                            {msg.author}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ag-text-muted)]">
                            {formatRelativeTime(msg.createdAt, locale)}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                          {msg.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">
                {error}
              </p>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
