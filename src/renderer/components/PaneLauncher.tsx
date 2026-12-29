import { workspaceMessages } from '../i18n/messages/workspace';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { TahoeMenu, type TahoeMenuEntry } from './TahoeMenu';
import { FluidHoverList, KeyCap, OneLightDot } from './TahoePrimitives';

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
    return state?.hasRunningTask && !state?.hasWorkingAgent ? (
      <span className="inline-grid h-3.5 w-3.5 shrink-0 place-items-center"><OneLightDot /></span>
    ) : (
      <ListTodo className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
    );
  }
  return state?.hasWorkingAgent ? (
    <span className="inline-grid h-3.5 w-3.5 shrink-0 place-items-center"><OneLightDot /></span>
  ) : (
    <Activity className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
  );
}

export function renderSurfaceTabBadge(
  surface: RightSurfaceKind,
  counts: { openTasksCount: number; pendingCount: number; conflictCount: number }
): React.ReactNode {
  if (surface !== 'tasks' && surface !== 'runs') return null;
  const count = surface === 'tasks' ? counts.openTasksCount : counts.pendingCount;
  return (
    <span className="inline-flex w-5 shrink-0 items-center justify-center text-[10px] tabular-nums">
      {count > 0 ? (
        <span title={String(count)} className={surface === 'tasks'
          ? 'text-[var(--ag-text-muted)]'
          : 'rounded-full bg-[var(--ag-danger-bg)] px-1 font-semibold text-[var(--ag-danger-text)]'}>
          {count > 99 ? '99+' : count}
        </span>
      ) : surface === 'runs' && counts.conflictCount > 0 ? (
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-text-secondary)]" />
      ) : null}
    </span>
  );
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

const SurfaceLauncherInner: React.FC<SurfaceLauncherProps> = ({
  mode = 'empty',
  room,
  agents,
  tasks,
  approvals,
  worktrees,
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
  const diffTriggerRef = useRef<HTMLButtonElement | null>(null);
  const inPopover = mode === 'popover';

  useEffect(() => {
    setDiffPickerOpen(false);
  }, [room?.id, mode]);

  const validWorktrees = useMemo(
    () => worktrees.filter((w) => w.exists && !w.id.startsWith('placeholder:')),
    [worktrees]
  );
  const changedWorktrees = useMemo(
    () => validWorktrees.filter((w) => w.changedFiles.length > 0 || (!w.contentMerged && w.aheadCount > 0)),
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
  const openFiles = openSurfaces.includes('files');
  const openTasks = openSurfaces.includes('tasks');
  const openRuns = openSurfaces.includes('runs');

  const launchDiff = useCallback(
    (wt: WorktreeInfo) => {
      setDiffPickerOpen(false);
      onOpenDiff(wt);
    },
    [onOpenDiff]
  );

  const diffMenuEntries = useMemo<TahoeMenuEntry[]>(() => {
    const entries: TahoeMenuEntry[] = [{ type: 'label', id: 'recent-label', label: label('recent') }];
    changedWorktrees.forEach((wt, idx) => {
      if (idx > 0) {
        entries.push({ type: 'separator', id: `sep-${wt.id}` });
      }
      entries.push({
        id: `wt:${wt.id}`,
        label: wt.label || wt.agentName,
        description: wt.branchName || undefined,
        icon: <GitBranch className="h-3.5 w-3.5" />,
        trailing: (
          <span className="font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
            {wt.changedFiles.length}
          </span>
        ),
        onSelect: () => launchDiff(wt),
      });
      if (onOpenDiffFile) {
        for (const path of wt.changedFiles) {
          const stat = wt.fileStats?.find((file) => file.path === path);
          const name = path.split('/').pop() || path;
          const dir = path.slice(0, -name.length);
          entries.push({
            id: `file:${wt.id}:${path}`,
            label: name,
            description: dir || undefined,
            trailing:
              stat && !stat.isBinary ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--ag-success-text)]">+{stat.additions}</span>
                  <span className="text-[var(--ag-danger-text)]">−{stat.deletions}</span>
                </span>
              ) : undefined,
            onSelect: () => {
              setDiffPickerOpen(false);
              onOpenDiffFile(wt, path);
            },
          });
        }
      }
    });
    return entries;
  }, [changedWorktrees, label, launchDiff, onOpenDiffFile]);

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
        icon:
          hasRunningTask && !hasWorkingAgent ? (
            <span className="inline-grid h-[15px] w-[15px] shrink-0 place-items-center">
              <OneLightDot />
            </span>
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
        disabled: !room,
        disabledReason: t('launcherSelectRoomFirst'),
        isOpen: openRuns,
        urgentCount: pendingCount > 0 ? pendingCount : undefined,
        conflictDot: pendingCount === 0 && conflictCount > 0,
        icon: hasWorkingAgent ? (
          <span className="inline-grid h-[15px] w-[15px] shrink-0 place-items-center">
            <OneLightDot />
          </span>
        ) : (
          <Activity className="h-[15px] w-[15px] shrink-0" strokeWidth={1.6} />
        ),
        onSelect: () => {
          setDiffPickerOpen(false);
          onOpenSurface('runs');
        },
      },
    ],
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
      pendingCount,
      conflictCount,
      hasWorkingAgent,
      onOpenSurface,
      onOpenTerminal,
      onOpenDiffFile,
      launchDiff,
    ]
  );

  // Single-key shortcuts (F / T / D / K / R). Popovers bind in capture phase so they take priority
  // over any background empty launcher mounted in another pane.
  useEffect(() => {
    if (!enableShortcuts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      if (!inPopover && (isEditableElement(e.target) || isEditableElement(document.activeElement))) return;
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
    <div key={opt.id} className="relative">
      <div
        data-fluid-item={!opt.disabled ? '' : undefined}
        data-disabled={opt.disabled ? '' : undefined}
        title={
          opt.disabled
            ? opt.disabledReason
            : opt.isOpen && inPopover
              ? t('launcherSwitchTo', { label: opt.label })
              : opt.label
        }
        className={`group relative z-10 flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-xs transition-colors ${
          opt.disabled
            ? 'cursor-default text-[var(--ag-text-muted)] opacity-40'
            : 'text-[var(--ag-text)]'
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
          <span className="truncate text-xs font-medium">{opt.label}</span>
          {inPopover && opt.isOpen && (
            <span
              aria-label={t('launcherAlreadyOpen')}
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-muted)] opacity-70"
            />
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {opt.urgentCount !== undefined && !opt.disabled ? (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--ag-danger-bg)] px-1 font-mono text-[10px] font-semibold tabular-nums text-[var(--ag-danger-text)]">
              {opt.urgentCount}
            </span>
          ) : opt.conflictDot && !opt.disabled ? (
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-text-secondary)]" />
          ) : opt.metaText && !opt.disabled ? (
            <span className="font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
              {opt.metaText}
            </span>
          ) : null}

          {opt.hasDropdown && !opt.disabled && (
            <button
              ref={opt.id === 'diff' ? diffTriggerRef : undefined}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDiffPickerOpen((v) => !v);
              }}
              aria-expanded={diffPickerOpen}
              aria-haspopup="menu"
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

          <KeyCap>{opt.shortcut}</KeyCap>
        </div>
      </div>

      {opt.id === 'diff' && opt.hasDropdown && (
        <TahoeMenu
          open={diffPickerOpen}
          onClose={() => setDiffPickerOpen(false)}
          items={diffMenuEntries}
          triggerRef={diffTriggerRef}
          ariaLabel={t('launcherSelectDiffBranchTitle')}
          align="right"
          side="bottom"
          widthClassName={inPopover ? 'w-[248px]' : 'w-[min(300px,115%)]'}
          maxHeightClassName="max-h-[30vh]"
        />
      )}
    </div>
  );

  if (inPopover) {
    return (
      <div className="space-y-0.5 select-none">
        <div className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
          {t('openSurface')}
        </div>
        <FluidHoverList pillClassName="rounded-lg" className="space-y-0.5">
          {options.map(renderRow)}
        </FluidHoverList>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center bg-[var(--ag-canvas)] px-6 pb-10 select-none">
      <div className="w-full max-w-[236px]">
        <h2 className="mb-2 px-2.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
          {t('openSurface')}
        </h2>
        <FluidHoverList pillClassName="rounded-lg" className="space-y-0.5">
          {options.map(renderRow)}
        </FluidHoverList>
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

export const SurfaceLauncher = React.memo(SurfaceLauncherInner);
SurfaceLauncher.displayName = 'SurfaceLauncher';

export const PaneLauncher = SurfaceLauncher;
