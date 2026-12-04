import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  CircleCheck,
  GitBranch,
  Link2,
  Maximize2,
  Plus,
  Search,
  Send,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { AgentProfile, TaskItem, TaskStatus, WorktreeInfo } from '../../shared/types';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { Collapsible, LiveEqualizer, TaskStatusGlyph } from './MotionPrimitives';
import type { NewTask, TaskPatch } from './TaskBoard';

interface TasksTabProps {
  tasks: TaskItem[];
  agents: AgentProfile[];
  worktrees?: WorktreeInfo[];
  resolvedDark?: boolean;
  onCreateTask: (input: NewTask) => Promise<TaskItem | null | void>;
  onUpdateTask: (taskId: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDispatchTask?: (task: TaskItem, agent: AgentProfile) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onOpenConnectModal?: () => void;
  onViewAgentDiff?: (agentId: string, agentName: string, agentColor?: string) => Promise<void>;
  onExpandBoard?: () => void;
}

const STATUS_META: Record<
  TaskStatus,
  { label: string; color: string }
> = {
  in_progress: { label: '进行中', color: 'text-[var(--ag-accent)]' },
  queued: { label: '等待领取', color: 'text-amber-500' },
  todo: { label: '待办', color: 'text-[var(--ag-text-muted)]' },
  review: { label: '待验收', color: 'text-amber-500' },
  blocked: { label: '阻塞', color: 'text-red-500' },
  done: { label: '已完成', color: 'text-emerald-500' },
};

const GROUPS: Array<{ id: TaskStatus; label: string; statuses: TaskStatus[] }> = [
  { id: 'in_progress', label: '进行中', statuses: ['in_progress'] },
  { id: 'todo', label: '待办', statuses: ['queued', 'todo'] },
  { id: 'review', label: '待验收', statuses: ['review'] },
  { id: 'blocked', label: '阻塞', statuses: ['blocked'] },
  { id: 'done', label: '已完成', statuses: ['done'] },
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
  tasks,
  agents,
  worktrees = [],
  resolvedDark = false,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onDispatchTask,
  onCopyAgentPrompt,
  onOpenConnectModal,
  onViewAgentDiff,
  onExpandBoard,
}) => {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [statusMenuTaskId, setStatusMenuTaskId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    done: false,
  });

  const taskCodes = useMemo(() => {
    const sorted = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const map = new Map<string, string>();
    sorted.forEach((t, idx) => map.set(t.id, `T-${idx + 1}`));
    return map;
  }, [tasks]);

  const worktreeByAgentId = useMemo(
    () => new Map(worktrees.map((w) => [w.agentId, w])),
    [worktrees]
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
      const created = await onCreateTask({
        title,
        description: newDesc.trim() || undefined,
        assignedAgentId,
      });
      if (andDispatch && created && assignedAgentId && onDispatchTask) {
        const target = agents.find((a) => a.id === assignedAgentId);
        if (target) await onDispatchTask(created, target);
      }
      setNewTitle('');
      setNewDesc('');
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
              placeholder="筛选任务…"
              className="h-7 w-full rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-6 pr-5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            title="新建任务"
            className={`ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
              creating
                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                : 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)] hover:opacity-90'
            }`}
          >
            <Plus className={`h-3.5 w-3.5 transition-transform duration-150 ${creating ? 'rotate-45' : ''}`} />
          </button>

          {onExpandBoard && (
            <button
              type="button"
              onClick={onExpandBoard}
              title="在主画布展开完整 5 列看板"
              aria-label="展开完整看板"
              className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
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
              placeholder="输入任务标题…"
              className="w-full bg-transparent text-xs font-medium text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
            />
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="补充验收标准或上下文（可选）"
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
                  未指派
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
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="ukihashi-press rounded-md px-2 py-1 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!newTitle.trim() || submitting}
                onClick={() => void handleCreate(false)}
                className="ukihashi-press rounded-md border border-[var(--ag-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)] disabled:opacity-40"
              >
                创建
              </button>
              {newAssigneeId && onDispatchTask && (
                <button
                  type="button"
                  disabled={!newTitle.trim() || submitting}
                  onClick={() => void handleCreate(true)}
                  className="ukihashi-press inline-flex items-center gap-1 rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                >
                  <Send className="h-2.5 w-2.5" />
                  创建并派发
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
            <p className="mt-2.5 text-xs font-medium text-[var(--ag-text)]">当前房间暂无任务</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
              拆解任务并指派给成员，或让主控在讨论中自动创建。
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-3 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              新建任务
            </button>
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--ag-text-muted)]">
            没有匹配「{query}」的任务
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
                    <span>{group.label}</span>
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
                        const wt = agent ? worktreeByAgentId.get(agent.id) : undefined;

                        return (
                          <div
                            key={task.id}
                            className={`relative rounded-xl border transition-all duration-150 ${
                              isExpanded
                                ? 'border-[var(--ag-accent)] bg-[var(--ag-elevated)] shadow-sm'
                                : isInProgress
                                  ? 'ukihashi-live-card border-[var(--ag-border)] bg-[var(--ag-elevated)]'
                                  : isQueued
                                    ? 'border-amber-500/30 bg-[var(--ag-elevated)] hover:border-amber-500/50'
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
                                  title={`状态：${statusInfo.label}（点击切换）`}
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
                                    className="ukihashi-popover ukihashi-floating absolute left-0 top-full z-30 mt-1 w-28 rounded-xl p-1 text-xs"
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
                                          <span className="flex items-center gap-1.5">
                                            <TaskStatusGlyph status={st} className="h-3 w-3" />
                                            {m.label}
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
                                    <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[9.5px] font-medium text-amber-600 dark:text-amber-300">
                                      待领取
                                    </span>
                                  )}
                                  {isInProgress && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--ag-accent-soft)] px-1.5 py-0.2 text-[9.5px] font-medium text-[var(--ag-accent)]">
                                      <LiveEqualizer />
                                      <span className={isLiveWorking ? 'ukihashi-shimmer-text' : ''}>
                                        {isLiveWorking ? '执行中' : '进行中'}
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
                                    <span className="truncate">{agent?.name ?? '未指派'}</span>
                                  </span>

                                  <span className="flex shrink-0 items-center gap-1">
                                    {wt && wt.exists && wt.changedFiles.length > 0 && agent && onViewAgentDiff && (
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void onViewAgentDiff(agent.id, agent.name, agent.color);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            void onViewAgentDiff(agent.id, agent.name, agent.color);
                                          }
                                        }}
                                        title="查看改动 Diff"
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
                                        className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                                      >
                                        <Link2 className="h-2.5 w-2.5" />
                                        接入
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
                                        title={`派发给 @${agent.name}`}
                                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        <Send className="h-2.5 w-2.5" />
                                        派发
                                      </span>
                                    ) : null}
                                  </span>
                                </div>
                              </button>
                            </div>

                            {/* Expanded Inline Detail & Assignee Switcher */}
                            <Collapsible open={isExpanded}>
                              <div className="space-y-2 border-t border-[var(--ag-border)]/70 px-2.5 py-2 text-[11px]">
                                {task.description && (
                                  <p className="whitespace-pre-wrap leading-relaxed text-[var(--ag-text-secondary)]">
                                    {task.description}
                                  </p>
                                )}
                                {agents.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[10px] text-[var(--ag-text-muted)]">
                                      负责人:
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
                                      未指派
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
                                <div className="flex items-center justify-between pt-0.5">
                                  <span className="text-[10px] text-[var(--ag-text-muted)]">
                                    {task.createdBy} 创建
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
                                    删除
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
