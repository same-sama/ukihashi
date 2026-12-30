import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRightToLine,
  GitBranch,
  Maximize2,
  MoreHorizontal,
  Plus,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApprovalRequest,
  DecisionGateResolution,
  Message,
  Room,
  SendShortcut,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import {
  serializeDragPayload,
  type DockLocation,
  type DraggedWorkbenchPayload,
  type RightSurfaceKind,
  type SplitSide,
  type WorkbenchItem,
} from '../utils/workbench';
import { AgentAvatar } from './AgentAvatar';
import { PaneSkeleton, TerminalPane } from './DeferredPanes';
import { FilePreviewPane } from './FilePreviewPane';
import { FileTreeTab } from './FileTreeTab';
import { PresenceTransition } from './MotionPrimitives';
import {
  SURFACE_POPOVER_WIDTH,
  SurfaceLauncher,
  getSurfaceTabLabel,
  getSurfaceTabTooltip,
  renderSurfaceTabBadge,
  renderSurfaceTabIcon,
} from './PaneLauncher';
import { SubagentThreadView } from './SubagentDrawer';
import { TahoeMenu, type TahoeMenuEntry } from './TahoeMenu';
import {
  WorkbenchTabBar,
  renderWorkbenchFileIcon,
  type WorkbenchTabItem,
} from './WorkbenchTabBar';
import type { DeliverAction } from './WorkspaceRunCard';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';

const LazyDiffReviewPane = lazy(() =>
  import('./DiffReviewModal').then((m) => ({ default: m.DiffReviewPane }))
);

const MAX_ROOM_FILE_TREE_STATES = 50;

interface RoomFileTreeState {
  expandedDirs: string[];
  selectedWorktreeId: string | null;
}

const EMPTY_DIRS: string[] = [];

export type SplitWorkbenchItem = Extract<
  WorkbenchItem,
  { kind: 'file' | 'terminal' | 'diff' | 'surface' | 'agent' | 'launcher' }
>;

function renderSplitTabIcon(
  item: SplitWorkbenchItem,
  agents: AgentProfile[],
  resolvedDark: boolean,
  surfaceState: { hasRunningTask: boolean; hasWorkingAgent: boolean }
) {
  if (item.kind === 'launcher') {
    return <Plus className="h-3.5 w-3.5 shrink-0 opacity-70" />;
  }
  if (item.kind === 'surface') {
    return renderSurfaceTabIcon(item.surface, surfaceState);
  }
  if (item.kind === 'agent') {
    const profile = agents.find(
      (a) => a.name.trim().toLowerCase() === item.agentName.trim().toLowerCase()
    );
    return (
      <AgentAvatar
        name={item.agentName}
        provider={profile?.provider}
        command={profile?.command}
        color={profile?.color}
        size={15}
        dark={resolvedDark}
      />
    );
  }
  if (item.kind === 'terminal') {
    return (
      <span className="relative inline-flex shrink-0 items-center">
        <TerminalIcon className="h-3.5 w-3.5 opacity-80" />
        {item.session.alive && (
          <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-[var(--ag-success-text)] ring-1 ring-[var(--ag-canvas)]" />
        )}
      </span>
    );
  }
  if (item.kind === 'diff') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1">
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: item.agentColor ?? 'var(--ag-success-text)' }}
        />
        <GitBranch className="h-3 w-3 opacity-80" />
      </span>
    );
  }
  return renderWorkbenchFileIcon(item.name);
}

interface CenterSplitPaneProps {
  room: Room;
  agents: AgentProfile[];
  leadAgent: AgentProfile | null;
  messages: Message[];
  tasks: TaskItem[];
  approvals: ApprovalRequest[];
  worktrees: WorktreeInfo[];
  streamingByAgent: Record<string, { agentName: string; text: string }>;
  agentActivities: AgentActivitySnapshot[];
  mcpTelemetry?: AgentMcpTelemetry[];
  sendShortcut?: SendShortcut;
  items: SplitWorkbenchItem[];
  activeId: string | null;
  splitSide: SplitSide;
  visible: boolean;
  enableEmptyShortcuts?: boolean;
  resolvedDark: boolean;
  defaultMergeStrategy?: 'squash' | 'merge';
  leadingTrafficLightPad?: boolean;
  leadingControls?: React.ReactNode;
  trailingControls?: React.ReactNode;
  style?: React.CSSProperties;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onClosePane: () => void;
  onMove: (id: string, dock: DockLocation) => void;
  onSwapSide: () => void;
  onOpenSurfaceInSplit: (surface: RightSurfaceKind, replaceLauncherId?: string) => void;
  onOpenTerminalInSplit: (replaceLauncherId?: string) => void;
  onOpenFileInSplit: (path: string, name?: string, replaceLauncherId?: string) => void;
  onOpenDiffInSplit: (wt: WorktreeInfo, replaceLauncherId?: string) => void;
  renderSurface: (surface: RightSurfaceKind) => React.ReactNode;
  memberComposer: Pick<React.ComponentProps<typeof SubagentThreadView>, 'composerState' | 'activeWorkbenchDrag' | 'onSendDirectToWorker'>;
  onStopAgent: (agentId: string) => void;
  onResolveDecisionGate: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
  onDragStartItem: (payload: DraggedWorkbenchPayload) => void;
  onDragEndItem: () => void;
  onOpenFileInRight: (path: string, name?: string) => void;
  onMentionFile: (token: string) => void;
  onSavedFileToWorkspace: (oldId: string, relativePath: string, name: string) => void;
  onRestartTerminal: (roomId: string, oldSessionId: string, cwd?: string) => Promise<void>;
  onToggleDiffFullscreen: (item: Extract<WorkbenchItem, { kind: 'diff' }>) => void;
  onDeliverWorktree: (targetId: string, action: DeliverAction) => Promise<void>;
  onSendDiffFeedback: (agentName: string, message: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
  onRevealPath: (p: string) => Promise<void>;
  fileTreeExpandedDirs?: string[];
  onFileTreeExpandedDirsChange?: (dirs: string[]) => void;
  fileTreeSelectedWorktreeId?: string | null;
  onFileTreeSelectedWorktreeIdChange?: (id: string | null) => void;
}

const CenterSplitPaneInner: React.FC<CenterSplitPaneProps> = ({
  room,
  agents,
  leadAgent,
  messages,
  tasks,
  approvals,
  worktrees,
  streamingByAgent,
  agentActivities,
  mcpTelemetry = [],
  sendShortcut = 'enter',
  items,
  activeId,
  splitSide,
  visible,
  enableEmptyShortcuts = true,
  resolvedDark,
  defaultMergeStrategy = 'squash',
  leadingTrafficLightPad = false,
  leadingControls,
  trailingControls,
  style,
  onSelect,
  onClose,
  onClosePane,
  onMove,
  onSwapSide,
  onOpenSurfaceInSplit,
  onOpenTerminalInSplit,
  onOpenFileInSplit,
  onOpenDiffInSplit,
  renderSurface,
  memberComposer,
  onStopAgent,
  onResolveDecisionGate,
  onDragStartItem,
  onDragEndItem,
  onOpenFileInRight,
  onMentionFile,
  onSavedFileToWorkspace,
  onRestartTerminal,
  onToggleDiffFullscreen,
  onDeliverWorktree,
  onSendDiffFeedback,
  onOpenPath,
  onRevealPath,
  fileTreeExpandedDirs,
  onFileTreeExpandedDirsChange,
  fileTreeSelectedWorktreeId,
  onFileTreeSelectedWorktreeIdChange,
}) => {
  const { t, locale } = useT(navigationMessages);
  const [menuOpen, setMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusMenuLeft, setPlusMenuLeft] = useState(8);
  const [fileTreeStateByRoom, setFileTreeStateByRoom] = useState<
    Record<string, RoomFileTreeState>
  >({});
  const sectionRef = useRef<HTMLElement | null>(null);
  const plusBtnRef = useRef<HTMLButtonElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setPlusMenuOpen(false);
  }, [room.id]);

  useEffect(() => {
    if (!plusMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        plusMenuRef.current &&
        !plusMenuRef.current.contains(target) &&
        (!plusBtnRef.current || !plusBtnRef.current.contains(target))
      ) {
        setPlusMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setPlusMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [plusMenuOpen]);

  const localRoomFileTree = fileTreeStateByRoom[room.id];
  const resolvedExpandedDirs =
    fileTreeExpandedDirs !== undefined
      ? fileTreeExpandedDirs
      : (localRoomFileTree?.expandedDirs ?? EMPTY_DIRS);
  const resolvedSelectedWorktreeId =
    fileTreeSelectedWorktreeId !== undefined
      ? fileTreeSelectedWorktreeId
      : (localRoomFileTree?.selectedWorktreeId ?? null);

  const handleExpandedDirsChange = useCallback(
    (dirs: string[]) => {
      if (onFileTreeExpandedDirsChange) {
        onFileTreeExpandedDirsChange(dirs);
        return;
      }
      setFileTreeStateByRoom((prev) => {
        const current = prev[room.id] ?? { expandedDirs: EMPTY_DIRS, selectedWorktreeId: null };
        const next: Record<string, RoomFileTreeState> = {
          ...prev,
          [room.id]: { ...current, expandedDirs: dirs },
        };
        const keys = Object.keys(next);
        if (keys.length > MAX_ROOM_FILE_TREE_STATES) {
          delete next[keys[0]];
        }
        return next;
      });
    },
    [onFileTreeExpandedDirsChange, room.id]
  );

  const handleSelectedWorktreeIdChange = useCallback(
    (id: string | null) => {
      if (onFileTreeSelectedWorktreeIdChange) {
        onFileTreeSelectedWorktreeIdChange(id);
        return;
      }
      setFileTreeStateByRoom((prev) => {
        const current = prev[room.id] ?? { expandedDirs: EMPTY_DIRS, selectedWorktreeId: null };
        const next: Record<string, RoomFileTreeState> = {
          ...prev,
          [room.id]: { ...current, selectedWorktreeId: id },
        };
        const keys = Object.keys(next);
        if (keys.length > MAX_ROOM_FILE_TREE_STATES) {
          delete next[keys[0]];
        }
        return next;
      });
    },
    [onFileTreeSelectedWorktreeIdChange, room.id]
  );

  const openSurfaces = useMemo<RightSurfaceKind[]>(
    () =>
      items
        .filter((t): t is Extract<SplitWorkbenchItem, { kind: 'surface' }> => t.kind === 'surface')
        .map((t) => t.surface),
    [items]
  );
  const hasOpenRunsSurface = openSurfaces.includes('runs');
  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = worktrees.filter((w) => w.conflictsWith.length > 0).length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const hasRunningTask = tasks.some((t) => t.status === 'in_progress');
  const hasWorkingAgent = agents.some((a) => a.status === 'working' || a.status === 'thinking');

  const activeItem =
    (activeId ? items.find((t) => t.id === activeId) : null) ?? items[0] ?? null;

  const isBareLauncher = items.length === 1 && items[0].kind === 'launcher';

  const openPlusMenu = useCallback(() => {
    if (sectionRef.current && plusBtnRef.current) {
      const paneRect = sectionRef.current.getBoundingClientRect();
      const btnRect = plusBtnRef.current.getBoundingClientRect();
      const rawLeft = btnRect.left - paneRect.left;
      setPlusMenuLeft(Math.max(8, Math.min(rawLeft, paneRect.width - SURFACE_POPOVER_WIDTH - 8)));
    }
    setPlusMenuOpen(true);
  }, []);

  const getItemLabel = useCallback(
    (item: SplitWorkbenchItem) => {
      if (item.kind === 'surface') return getSurfaceTabLabel(item.surface, locale);
      if (item.kind === 'file') return item.name;
      if (item.kind === 'terminal') return item.session.title;
      if (item.kind === 'agent') return item.agentName;
      if (item.kind === 'launcher') return t('openSurface');
      return t('agentDiffTabLabel', { name: item.agentName });
    },
    [locale, t]
  );

  const tabBarItems = useMemo<WorkbenchTabItem[]>(
    () =>
      items.map((item) => {
        const label = getItemLabel(item);
        const badge =
          item.kind === 'surface'
            ? renderSurfaceTabBadge(item.surface, {
                openTasksCount,
                pendingCount,
                conflictCount,
              })
            : null;
        const tooltip =
          item.kind === 'file'
            ? t('splitMultiFileTooltip', { path: item.path })
            : item.kind === 'surface'
              ? t('splitMultiSurfaceTooltip', {
                  tooltip: getSurfaceTabTooltip(item.surface, room, locale),
                })
              : item.kind === 'launcher'
                ? t('openSurface')
                : t('splitMultiDefaultTooltip', { label });
        return {
          id: item.id,
          label,
          tooltip,
          icon: renderSplitTabIcon(item, agents, resolvedDark, {
            hasRunningTask,
            hasWorkingAgent,
          }),
          badge,
          closable: true,
          draggable: item.kind !== 'launcher',
          maxWidthClassName: 'max-w-[176px]',
        };
      }),
    [
      items,
      getItemLabel,
      openTasksCount,
      pendingCount,
      conflictCount,
      t,
      room,
      locale,
      agents,
      resolvedDark,
      hasRunningTask,
      hasWorkingAgent,
    ]
  );

  const overflowMenuItems = useMemo<TahoeMenuEntry[]>(() => {
    if (!activeItem) return [];
    const entries: TahoeMenuEntry[] = [
      {
        id: 'open-surface',
        label: t('openSurface'),
        icon: <Plus className="h-3.5 w-3.5" />,
        onSelect: () => openPlusMenu(),
      },
      {
        id: 'open-terminal',
        label: t('splitOpenTerminalHere'),
        icon: <TerminalIcon className="h-3.5 w-3.5" />,
        onSelect: () =>
          onOpenTerminalInSplit(activeItem.kind === 'launcher' ? activeItem.id : undefined),
      },
      {
        id: 'swap-side',
        label: splitSide === 'right' ? t('splitMoveLeft') : t('splitMoveRight'),
        icon: <ArrowLeftRight className="h-3.5 w-3.5" />,
        onSelect: onSwapSide,
      },
    ];

    if (activeItem.kind !== 'launcher') {
      entries.push({
        id: 'move-main',
        label: t('splitMoveToMainTabs'),
        icon: <Maximize2 className="h-3.5 w-3.5" />,
        onSelect: () => onMove(activeItem.id, 'center-tab'),
      });
      if (activeItem.kind !== 'agent') {
        entries.push({
          id: 'dock-right',
          label: t('splitDockToRightMenu'),
          icon: <ArrowRightToLine className="h-3.5 w-3.5" />,
          onSelect: () => onMove(activeItem.id, 'right'),
        });
      }
    }

    entries.push({ type: 'separator', id: 'sep-close' });

    if (!isBareLauncher && items.length > 1) {
      entries.push({
        id: 'close-tab',
        label: t('splitCloseCurrentTab'),
        icon: <X className="h-3.5 w-3.5" />,
        onSelect: () => onClose(activeItem.id),
      });
    }
    entries.push({
      id: 'close-pane',
      label: t('splitClosePane'),
      icon: <X className="h-3.5 w-3.5" />,
      onSelect: onClosePane,
    });

    return entries;
  }, [
    activeItem,
    isBareLauncher,
    items.length,
    onClose,
    onClosePane,
    onMove,
    onOpenTerminalInSplit,
    onSwapSide,
    openPlusMenu,
    splitSide,
    t,
  ]);

  if (!activeItem) return null;

  const replaceIdForPlus = activeItem.kind === 'launcher' ? activeItem.id : undefined;
  const showPendingDotOnPlus = pendingCount > 0 && !hasOpenRunsSurface && !isBareLauncher;

  const togglePlusMenu = () => {
    if (plusMenuOpen) setPlusMenuOpen(false);
    else openPlusMenu();
  };

  const startDrag = (e: React.DragEvent, item: SplitWorkbenchItem) => {
    if (item.kind === 'launcher') return;
    const payload: DraggedWorkbenchPayload = {
      source: 'item',
      roomId: room.id,
      kind: item.kind,
      id: item.id,
      path: item.kind === 'file' ? item.path : undefined,
      name: getItemLabel(item),
      worktreeId: item.kind === 'file' ? item.worktreeId : undefined,
      sourceDock: 'center-split',
    };
    serializeDragPayload(e.dataTransfer, payload);
    onDragStartItem(payload);
  };

  const renderFilesSurface = () => {
    const node = renderSurface('files');
    if (
      React.isValidElement<{
        expandedDirs?: string[];
        onExpandedDirsChange?: (dirs: string[]) => void;
        selectedWorktreeId?: string | null;
        onSelectedWorktreeIdChange?: (id: string | null) => void;
      }>(node) &&
      node.type === FileTreeTab &&
      node.props.expandedDirs === undefined
    ) {
      return React.cloneElement(node, {
        expandedDirs: resolvedExpandedDirs,
        onExpandedDirsChange: handleExpandedDirsChange,
        selectedWorktreeId: resolvedSelectedWorktreeId,
        onSelectedWorktreeIdChange: handleSelectedWorktreeIdChange,
      });
    }
    return node;
  };

  return (
    <section
      ref={sectionRef}
      aria-label={t('splitSectionAria')}
      style={style}
      className={`relative flex h-full min-h-0 min-w-0 flex-col bg-[var(--ag-canvas)] ${
        splitSide === 'left'
          ? 'border-r border-[var(--ag-border)]'
          : 'border-l border-[var(--ag-border)]'
      }`}
    >
      {/* T3 Code calm canvas-blended single h-10 header */}
      <div
        className={`relative flex h-10 shrink-0 items-center justify-between gap-2 bg-[var(--ag-canvas)] pr-2.5 select-none ${
          isBareLauncher ? 'border-b border-transparent' : 'border-b border-[var(--ag-border)]'
        } ${
          leadingTrafficLightPad ? '' : 'drag-region pl-2.5'
        }`}
      >
        {leadingTrafficLightPad && (
          <div aria-hidden="true" className="titlebar-nav-spacer no-drag h-full shrink-0" />
        )}
        <div
          className={`flex h-full min-w-0 flex-1 items-center gap-1 ${
            leadingTrafficLightPad ? 'drag-region' : ''
          }`}
        >
          {leadingControls && <div className="no-drag mr-0.5 flex shrink-0 items-center">{leadingControls}</div>}

          {!isBareLauncher &&
            (items.length === 1 ? (
              (() => {
                const item = items[0];
                const label = getItemLabel(item);
                const subLabel =
                  item.kind === 'file' && item.path.includes('/')
                    ? item.path.slice(0, item.path.lastIndexOf('/'))
                    : null;
                const badge =
                  item.kind === 'surface'
                    ? renderSurfaceTabBadge(item.surface, {
                        openTasksCount,
                        pendingCount,
                        conflictCount,
                      })
                    : null;
                return (
                  <div
                    draggable={item.kind !== 'launcher'}
                    onDragStart={(e) => startDrag(e, item)}
                    onDragEnd={onDragEndItem}
                    title={
                      item.kind === 'file'
                        ? t('splitSingleFileTooltip', { path: item.path })
                        : item.kind === 'surface'
                          ? t('splitSurfaceTooltip', {
                              tooltip: getSurfaceTabTooltip(item.surface, room, locale),
                            })
                          : label
                    }
                    className={`flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-xs ${
                      item.kind !== 'launcher' ? 'cursor-grab active:cursor-grabbing' : ''
                    }`}
                  >
                    {renderSplitTabIcon(item, agents, resolvedDark, {
                      hasRunningTask,
                      hasWorkingAgent,
                    })}
                    <span className="truncate font-semibold text-[var(--ag-text)]">{label}</span>
                    {badge}
                    {subLabel && (
                      <span className="hidden truncate font-mono text-[11px] text-[var(--ag-text-muted)] xl:inline">
                        {subLabel}
                      </span>
                    )}
                  </div>
                );
              })()
            ) : (
              <WorkbenchTabBar
                items={tabBarItems}
                activeId={activeItem.id}
                ariaLabel={t('splitTablistAria')}
                onSelect={onSelect}
                onClose={onClose}
                defaultCloseAriaLabel={(label) => t('closeTabAria', { label })}
                onDragStart={(e, tab) => {
                  const found = items.find((item) => item.id === tab.id);
                  if (found) startDrag(e, found);
                }}
                onDragEnd={() => onDragEndItem()}
                tabMaxWidthClassName="max-w-[176px]"
              />
            ))}

          <button
            ref={plusBtnRef}
            type="button"
            onClick={togglePlusMenu}
            title={t('openSurface')}
            aria-label={t('openSurface')}
            aria-expanded={plusMenuOpen}
            className={`ukihashi-press relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
              plusMenuOpen
                ? 'bg-[var(--ag-subtle)] text-[var(--ag-text)]'
                : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
            }`}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            {showPendingDotOnPlus && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--ag-danger-text)]" />
            )}
          </button>
        </div>

        {/* Right end: quiet quick-dock / close + ··· menu + optional window-edge controls */}
        <div className="no-drag flex shrink-0 items-center gap-0.5">
          {!isBareLauncher && activeItem.kind !== 'launcher' && activeItem.kind !== 'agent' && (
            <button
              type="button"
              onClick={() => onMove(activeItem.id, 'right')}
              title={t('splitDockToRightTitle')}
              className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <ArrowRightToLine className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClosePane}
            title={t('splitClose')}
            aria-label={t('splitClose')}
            className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <div className="relative">
            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title={t('splitPaneActions')}
              aria-label={t('splitPaneActions')}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className={`ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                menuOpen
                  ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            <TahoeMenu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              items={overflowMenuItems}
              triggerRef={menuBtnRef}
              ariaLabel={t('splitPaneActions')}
              align="right"
              side="bottom"
              widthClassName="w-48"
            />
          </div>

          {trailingControls}
        </div>

        {/* `+` Surface Picker Popover (identical to right workbench) */}
        <PresenceTransition open={plusMenuOpen} variant="popover">
          {({ className: animClass }) => (
            <div
              ref={plusMenuRef}
              style={{ left: plusMenuLeft, width: SURFACE_POPOVER_WIDTH }}
              className={`${animClass} ukihashi-floating no-drag absolute top-full z-40 mt-1 rounded-xl p-1.5`}
            >
              <SurfaceLauncher
                mode="popover"
                room={room}
                agents={agents}
                tasks={tasks}
                approvals={approvals}
                worktrees={worktrees}
                agentActivities={agentActivities}
                mcpTelemetry={mcpTelemetry}
                openSurfaces={openSurfaces}
                enableShortcuts={visible}
                onOpenSurface={(surface) => {
                  setPlusMenuOpen(false);
                  onOpenSurfaceInSplit(surface, replaceIdForPlus);
                }}
                onOpenTerminal={() => {
                  setPlusMenuOpen(false);
                  onOpenTerminalInSplit(replaceIdForPlus);
                }}
                onOpenDiff={(wt) => {
                  setPlusMenuOpen(false);
                  onOpenDiffInSplit(wt, replaceIdForPlus);
                }}
              />
            </div>
          )}
        </PresenceTransition>
      </div>

      {/* Pane Body */}
      {activeItem.kind === 'launcher' && (
        <SurfaceLauncher
          mode="empty"
          room={room}
          agents={agents}
          tasks={tasks}
          approvals={approvals}
          worktrees={worktrees}
          agentActivities={agentActivities}
          mcpTelemetry={mcpTelemetry}
          enableShortcuts={visible && enableEmptyShortcuts && !plusMenuOpen}
          closeLabel={items.length > 1 ? t('splitCloseThisTab') : t('splitClosePane')}
          onOpenSurface={(surface) => onOpenSurfaceInSplit(surface, activeItem.id)}
          onOpenTerminal={() => onOpenTerminalInSplit(activeItem.id)}
          onOpenDiff={(wt) => onOpenDiffInSplit(wt, activeItem.id)}
          onClose={() => (items.length > 1 ? onClose(activeItem.id) : onClosePane())}
        />
      )}

      {/* Unmount hidden FileTreeTab cleanly while preserving expandedDirs/selectedWorktreeId per room */}
      {activeItem.kind === 'surface' && activeItem.surface === 'files' && (
        <div className="ukihashi-tab-panel-in flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderFilesSurface()}
        </div>
      )}

      {activeItem.kind === 'surface' && activeItem.surface === 'tasks' && (
        <div className="ukihashi-tab-panel-in flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderSurface('tasks')}
        </div>
      )}

      {activeItem.kind === 'surface' && activeItem.surface === 'runs' && (
        <div className="ukihashi-tab-panel-in flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderSurface('runs')}
        </div>
      )}

      {activeItem.kind === 'agent' && (
        <SubagentThreadView
          room={room}
          agents={agents}
          leadAgent={leadAgent}
          allMessages={messages}
          activeGroup={null}
          drawer={{ groupId: null, workerName: activeItem.agentName, scope: 'all' }}
          resolvedDark={resolvedDark}
          sendShortcut={sendShortcut}
          streamingByAgent={streamingByAgent}
          agentActivities={agentActivities}
          embedded
          onOpenFile={onOpenFileInRight}
          onStopAgent={onStopAgent}
          onResolveDecisionGate={onResolveDecisionGate}
          {...memberComposer}
        />
      )}

      {activeItem.kind === 'file' && (
        <FilePreviewPane
          key={`${room.id}:split:${activeItem.id}`}
          roomId={room.id}
          filePath={activeItem.path}
          worktreeId={activeItem.worktreeId}
          hasWorkspace={Boolean(room.repoPath || room.scratchPath)}
          compact
          onMentionFile={onMentionFile}
          onSavedToWorkspace={(relativePath, name) =>
            onSavedFileToWorkspace(activeItem.id, relativePath, name)
          }
          onOpenLinkedFile={(path, name) => onOpenFileInSplit(path, name)}
          onOpenExternal={onOpenPath}
          onRevealPath={onRevealPath}
        />
      )}

      {activeItem.kind === 'diff' && (
        <Suspense fallback={<PaneSkeleton />}>
          <LazyDiffReviewPane
            key={`${room.id}:split:${activeItem.id}`}
            roomId={room.id}
            agentId={activeItem.targetId}
            targetId={activeItem.targetId}
            agentName={activeItem.agentName}
            agentColor={activeItem.agentColor}
            initialFilePath={activeItem.initialFilePath}
            focusNonce={activeItem.focusNonce}
            embedded
            compact
            onToggleFullscreen={() => onToggleDiffFullscreen(activeItem)}
            onQuickMerge={() => onDeliverWorktree(activeItem.targetId, defaultMergeStrategy)}
            onSendFeedback={(msg) => onSendDiffFeedback(activeItem.agentName, msg)}
            onClose={() => onClose(activeItem.id)}
          />
        </Suspense>
      )}

      {activeItem.kind === 'terminal' && (
        <div key={activeItem.id} className="flex min-h-0 flex-1">
          <TerminalPane
            session={activeItem.session}
            visible={visible}
            resolvedDark={resolvedDark}
            onRestart={() => onRestartTerminal(room.id, activeItem.id, activeItem.session.cwd)}
            onOpenPath={onOpenPath}
          />
        </div>
      )}
    </section>
  );
};

export const CenterSplitPane = React.memo(CenterSplitPaneInner);
CenterSplitPane.displayName = 'CenterSplitPane';
