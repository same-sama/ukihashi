import { workspaceMessages } from '../i18n/messages/workspace';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  FileDiff,
  Files,
  GitBranch,
  ListTodo,
  SquareTerminal,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApprovalRequest,
  Room,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import type { RightSurfaceKind } from '../utils/workbench';
import { tStatic, useT, type ResolvedLocale } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';
import { OrbitalSpinner } from './MotionPrimitives';

export type SurfaceActionId = 'files' | 'terminal' | 'diff' | 'tasks' | 'runs';

export const SURFACE_POPOVER_WIDTH = 220;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], .xterm'
    )
  );
}

export function getSurfaceTabLabel(surface: RightSurfaceKind, locale?: ResolvedLocale): string {
  if (surface === 'files') return tStatic(navigationMessages, 'surfaceFiles', undefined, locale);
  if (surface === 'tasks') return tStatic(navigationMessages, 'surfaceTasks', undefined, locale);
  return tStatic(navigationMessages, 'surfaceRuns', undefined, locale);
}

export function getSurfaceTabTooltip(
  surface: RightSurfaceKind,
  room: Room | null,
  locale?: ResolvedLocale
): string {
  if (surface === 'files') {
    if (room?.repoPath) {
      return tStatic(
        navigationMessages,
        'surfaceFilesTooltipWithPath',
        { path: room.repoPath },
        locale
      );
    }
    if (room?.scratchPath) {
      return tStatic(
        navigationMessages,
        'surfaceScratchTooltipWithPath',
        { path: room.scratchPath },
        locale
      );
    }
    return tStatic(navigationMessages, 'surfaceFilesTooltip', undefined, locale);
  }
  if (surface === 'tasks') {
    return tStatic(navigationMessages, 'surfaceTasksTooltip', undefined, locale);
  }
  return tStatic(navigationMessages, 'surfaceRunsTooltip', undefined, locale);
}

export function renderSurfaceTabIcon(
  surface: RightSurfaceKind,
  state?: { hasRunningTask?: boolean; hasWorkingAgent?: boolean }
): React.ReactNode {
  if (surface === 'files') {
    return <Files className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />;
  }
  if (surface === 'tasks') {
    return state?.hasRunningTask ? (
      <OrbitalSpinner className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
    ) : (
      <ListTodo className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
    );
  }
  return state?.hasWorkingAgent ? (
    <OrbitalSpinner className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
  ) : (
    <Activity className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
  );
}

export function renderSurfaceTabBadge(
  surface: RightSurfaceKind,
  counts: { openTasksCount: number; pendingCount: number; conflictCount: number }
): React.ReactNode {
  if (surface === 'tasks' && counts.openTasksCount > 0) {
    return (
      <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
        {counts.openTasksCount}
      </span>
    );
  }
  if (surface === 'runs') {
    if (counts.pendingCount > 0) {
      return (
        <span className="shrink-0 rounded-full bg-red-500 px-1 font-mono text-[9.5px] font-semibold tabular-nums text-white">
          {counts.pendingCount}
        </span>
      );
    }
    if (counts.conflictCount > 0) {
      return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-secondary)]" />;
    }
  }
  return null;
}

interface SurfaceOption {
  id: SurfaceActionId;
  label: string;
  shortcut: string;
  disabled: boolean;
  disabledReason?: string;
  isOpen?: boolean;
  hasDropdown?: boolean;
  metaText?: string;
  urgentCount?: number;
  conflictDot?: boolean;
  icon: React.ReactNode;
  onSelect: () => void;
}

export interface SurfaceLauncherProps {
  mode?: 'empty' | 'popover';
  room: Room | null;
  agents: AgentProfile[];
  tasks: TaskItem[];
  approvals: ApprovalRequest[];
  worktrees: WorktreeInfo[];
  agentActivities?: AgentActivitySnapshot[];
  mcpTelemetry?: AgentMcpTelemetry[];
  /** Surfaces already open in the current dock (renders subtle active indicator in popover mode). */
  openSurfaces?: RightSurfaceKind[];
  /** Enable single-key shortcuts (F / T / D / K / R). Popovers always use capture priority. */
  enableShortcuts?: boolean;
  closeLabel?: string;
  onOpenSurface: (surface: RightSurfaceKind) => void;
  onOpenTerminal: () => void;
  onOpenDiff: (wt: WorktreeInfo) => void;
  onOpenDiffFile?: (wt: WorktreeInfo, path: string) => void;
  onClose?: () => void;
}

export const SurfaceLauncher: React.FC<SurfaceLauncherProps> = ({
  mode = 'empty',
  room,
  agents,
  tasks,
  approvals,
  worktrees,
  agentActivities = [],
  mcpTelemetry = [],
  openSurfaces = [],
  enableShortcuts = true,
  closeLabel,
  onOpenSurface,
  onOpenTerminal,
  onOpenDiff,
  onOpenDiffFile,
  onClose,
}) => {
  const { t } = useT(navigationMessages);
  const { t: label } = useT(workspaceMessages);
  const [diffPickerOpen, setDiffPickerOpen] = useState(false);
  const diffMenuRef = useRef<HTMLDivElement | null>(null);
  const inPopover = mode === 'popover';

  useEffect(() => {
    setDiffPickerOpen(false);
  }, [room?.id, mode]);

  useEffect(() => {
    if (!diffPickerOpen || inPopover) return;
    const onMouseDown = (e: MouseEvent) => {
      if (diffMenuRef.current && !diffMenuRef.current.contains(e.target as Node)) {
        setDiffPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDiffPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [diffPickerOpen, inPopover]);

  const validWorktrees = useMemo(
    () => worktrees.filter((w) => w.exists && !w.id.startsWith('placeholder:')),
    [worktrees]
  );
  const changedWorktrees = useMemo(
    () => validWorktrees.filter((w) => w.changedFiles.length > 0 || w.aheadCount > 0),
    [validWorktrees]
  );
  const totalChangedFiles = useMemo(
    () => changedWorktrees.reduce((sum, wt) => sum + wt.changedFiles.length, 0),
    [changedWorktrees]
  );

  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = worktrees.filter((w) => w.conflictsWith.length > 0).length;
  const hasWorkingAgent = agents.some((a) => a.status === 'working' || a.status === 'thinking');
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const hasRunningTask = tasks.some((t) => t.status === 'in_progress');
  const hasRunsActivity =
    approvals.length > 0 ||
    validWorktrees.length > 0 ||
    agentActivities.length > 0 ||
    mcpTelemetry.length > 0 ||
    hasRunningTask ||
    agents.some(
      (a) => a.status === 'working' || a.status === 'thinking' || a.status === 'listening'
    );

  const openFiles = openSurfaces.includes('files');
  const openTasks = openSurfaces.includes('tasks');
  const openRuns = openSurfaces.includes('runs');

  const launchDiff = (wt: WorktreeInfo) => {
    setDiffPickerOpen(false);
    onOpenDiff(wt);
  };

  const options: SurfaceOption[] = useMemo(
    () => [
      {
        id: 'files',
        label: t('surfaceFiles'),
        shortcut: 'F',
        disabled: !(room?.repoPath || room?.scratchPath),
        disabledReason: room ? t('launcherNoFolderForRoom') : t('launcherSelectRoomFirst'),
        isOpen: openFiles,
        icon: <Files className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />,
        onSelect: () => {
          setDiffPickerOpen(false);
          onOpenSurface('files');
        },
      },
      {
        id: 'terminal',
        label: t('surfaceTerminal'),
        shortcut: 'T',
        disabled: !room,
        disabledReason: t('launcherSelectRoomFirst'),
        icon: <SquareTerminal className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />,
        onSelect: () => {
          setDiffPickerOpen(false);
          onOpenTerminal();
        },
      },
      {
        id: 'diff',
        label: t('surfaceChanges'),
        shortcut: 'D',
        disabled: !room?.repoPath || changedWorktrees.length === 0,
        disabledReason: !room?.repoPath ? t('launcherDiffBindProject') : t('launcherDiffNone'),
        hasDropdown: changedWorktrees.length > 1 || Boolean(onOpenDiffFile && totalChangedFiles),
        metaText: totalChangedFiles > 0 ? String(totalChangedFiles) : undefined,
        icon: <FileDiff className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />,
        onSelect: () => {
          const primary = changedWorktrees[0];
          if (primary) launchDiff(primary);
        },
      },
      {
        id: 'tasks',
        label: t('surfaceTasks'),
        shortcut: 'K',
        disabled: !room,
        disabledReason: t('launcherSelectRoomFirst'),
        isOpen: openTasks,
        metaText: openTasksCount > 0 ? String(openTasksCount) : undefined,
        icon: hasRunningTask ? (
          <OrbitalSpinner className="h-[15px] w-[15px] shrink-0 text-[var(--ag-text-secondary)]" />
        ) : (
          <ListTodo className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />
        ),
        onSelect: () => {
          setDiffPickerOpen(false);
          onOpenSurface('tasks');
        },
      },
      {
        id: 'runs',
        label: t('surfaceRuns'),
        shortcut: 'R',
        disabled: !room || !hasRunsActivity,
        disabledReason: !room ? t('launcherSelectRoomFirst') : t('launcherRunsNone'),
        isOpen: openRuns,
        urgentCount: pendingCount > 0 ? pendingCount : undefined,
        conflictDot: pendingCount === 0 && conflictCount > 0,
        icon: hasWorkingAgent ? (
          <OrbitalSpinner className="h-[15px] w-[15px] shrink-0 text-[var(--ag-text-secondary)]" />
        ) : (
          <Activity className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />
        ),
        onSelect: () => {
          setDiffPickerOpen(false);
          onOpenSurface('runs');
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      t,
      room,
      openFiles,
      openTasks,
      openRuns,
      changedWorktrees,
      totalChangedFiles,
      openTasksCount,
      hasRunningTask,
      hasRunsActivity,
      pendingCount,
      conflictCount,
      hasWorkingAgent,
      onOpenSurface,
      onOpenTerminal,
      onOpenDiffFile,
      onOpenDiff,
    ]
  );

  // Single-key shortcuts (F / T / D / K / R). Popovers bind in capture phase so they take priority
  // over any background empty launcher mounted in another pane.
  useEffect(() => {
    if (!enableShortcuts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (!inPopover) {
        if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
      }
      const key = e.key.toUpperCase();
      const match = options.find((opt) => opt.shortcut === key);
      if (!match || match.disabled) return;
      e.preventDefault();
      if (inPopover) {
        e.stopImmediatePropagation();
      }
      match.onSelect();
    };
    window.addEventListener('keydown', onKeyDown, inPopover);
    return () => window.removeEventListener('keydown', onKeyDown, inPopover);
  }, [enableShortcuts, inPopover, options]);

  const renderRow = (opt: SurfaceOption) => (
    <div
      key={opt.id}
      ref={!inPopover && opt.id === 'diff' ? diffMenuRef : undefined}
      className="relative"
    >
      <div
        title={
          opt.disabled
            ? opt.disabledReason
            : opt.isOpen && inPopover
              ? t('launcherSwitchTo', { label: opt.label })
              : opt.label
        }
        className={`group flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-[12.5px] transition-colors ${
          opt.disabled
            ? 'cursor-default text-[var(--ag-text-muted)] opacity-40'
            : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
        }`}
      >
        <button
          type="button"
          disabled={opt.disabled}
          onClick={opt.onSelect}
          className="flex min-w-0 flex-1 items-center gap-2.5 py-1 text-left disabled:cursor-default"
        >
          <span
            className={
              opt.disabled
                ? 'text-[var(--ag-text-muted)]'
                : 'text-[var(--ag-text-secondary)] transition-colors group-hover:text-[var(--ag-text)]'
            }
          >
            {opt.icon}
          </span>
          <span className="truncate font-[450] tracking-[-0.005em]">{opt.label}</span>
          {inPopover && opt.isOpen && (
            <span
              aria-label={t('launcherAlreadyOpen')}
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-muted)] opacity-70"
            />
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {opt.urgentCount !== undefined && !opt.disabled ? (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 font-mono text-[9.5px] font-semibold tabular-nums text-white">
              {opt.urgentCount}
            </span>
          ) : opt.conflictDot && !opt.disabled ? (
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-text-secondary)]" />
          ) : opt.metaText && !opt.disabled ? (
            <span className="font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
              {opt.metaText}
            </span>
          ) : null}

          {opt.hasDropdown && !opt.disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDiffPickerOpen((v) => !v);
              }}
              aria-expanded={diffPickerOpen}
              aria-label={label('recent')}
              title={t('launcherSelectDiffBranchTitle')}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
            >
              <ChevronDown
                className={`h-3 w-3 transition-transform duration-150 ${
                  diffPickerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] bg-[var(--ag-subtle)] px-1 font-mono text-[10px] font-medium leading-none text-[var(--ag-text-muted)]">
            {opt.shortcut}
          </kbd>
        </div>
      </div>

      {opt.id === 'diff' && opt.hasDropdown && diffPickerOpen && (
        <div
          className={
            inPopover
              ? 'max-h-[30vh] overflow-y-auto rounded-lg bg-[var(--ag-subtle)] p-1'
              : 'ukihashi-floating absolute left-1/2 top-full z-30 mt-1 max-h-[30vh] w-[min(300px,115%)] -translate-x-1/2 overflow-y-auto rounded-xl p-1.5'
          }
        >
          <h3 className="px-2 py-1.5 text-xs font-medium text-[var(--ag-text-secondary)]">{label('recent')}</h3>
          {changedWorktrees.map((wt) => (
            <section key={wt.id} className="border-t border-[var(--ag-border)] py-1">
              <button
                type="button"
                title={wt.branchName || wt.agentName}
                onClick={() => launchDiff(wt)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--ag-hover)]"
              >
                <GitBranch size={13} className="shrink-0" />
                <span className="truncate font-medium">{wt.label || wt.agentName}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--ag-text-secondary)]">{wt.branchName}</span>
                <span className="tabular-nums">{wt.changedFiles.length}</span>
              </button>
              {onOpenDiffFile && wt.changedFiles.map((path) => {
                const stat = wt.fileStats?.find(file => file.path === path);
                const name = path.split('/').pop() || path;
                return (
                  <button
                    type="button"
                    key={path}
                    title={path}
                    onClick={() => { setDiffPickerOpen(false); onOpenDiffFile(wt, path); }}
                    className="flex w-full items-center gap-2 rounded-md py-1.5 pl-7 pr-2 text-left text-xs hover:bg-[var(--ag-hover)]"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {name} <span className="text-[var(--ag-text-muted)]">{path.slice(0, -name.length)}</span>
                    </span>
                    {stat && !stat.isBinary && <>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">+{stat.additions}</span>
                      <span className="font-mono text-red-500">−{stat.deletions}</span>
                    </>}
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  );

  if (inPopover) {
    return (
      <div className="space-y-0.5 select-none">
        <div className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
          {t('openSurface')}
        </div>
        {options.map(renderRow)}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center bg-[var(--ag-canvas)] px-6 pb-10 select-none">
      <div className="w-full max-w-[236px]">
        <h2 className="mb-3.5 text-center text-[12.5px] font-medium tracking-[-0.01em] text-[var(--ag-text)]">
          {t('openSurface')}
        </h2>
        <div className="space-y-0.5">{options.map(renderRow)}</div>
      </div>
      {onClose && closeLabel && (
        <button
          type="button"
          onClick={onClose}
          className="mt-5 rounded-md px-3 py-1.5 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text-secondary)]"
        >
          {closeLabel}
        </button>
      )}
    </div>
  );
};

export const PaneLauncher = SurfaceLauncher;
