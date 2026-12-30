import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightToLine,
  Columns2,
  FileDiff,
  Maximize2,
  MessagesSquare,
  Minimize2,
  PanelRight,
  Plus,
  SquareTerminal,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApprovalRequest,
  GitBranchInfo,
  Message,
  MessageAttachment,
  PolicyConfig,
  Room,
  RoomUsageSummary,
  SendShortcut,
  TaskItem,
  WorktreeInfo,
} from '../../shared/types';
import {
  hasInternalWorkbenchDrag,
  parseDragPayload,
  serializeDragPayload,
  type DockLocation,
  type DraggedWorkbenchPayload,
  type RightSurfaceKind,
  type RightWorkbenchItem,
  type WorkbenchItem,
} from '../utils/workbench';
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
import { type NewTask, type TaskPatch } from './TaskBoard';
import { TasksTab } from './TasksTab';
import {
  WorkbenchTabBar,
  renderWorkbenchFileIcon,
  type WorkbenchTabItem,
} from './WorkbenchTabBar';
import { type DeliverAction } from './WorkspaceRunCard';
import { WorkspaceRunsTab } from './WorkspaceRunsTab';
import { ThreadPane } from './ThreadPane';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';

export type InspectorTab = 'files' | 'terminal' | 'diff' | 'tasks' | 'runs';

const LazyDiffReviewPane = lazy(() =>
  import('./DiffReviewModal').then((m) => ({ default: m.DiffReviewPane }))
);

const MAX_ROOM_FILE_TREE_STATES = 50;

interface RoomFileTreeState {
  expandedDirs: string[];
  selectedWorktreeId: string | null;
}

const EMPTY_DIRS: string[] = [];

interface InspectorPaneProps {
  width?: number;
  expanded?: boolean;
  leadingTrafficLightPad?: boolean;
  leadingControl?: React.ReactNode;
  onToggleExpand?: () => void;
  onCollapse?: () => void;
  visible?: boolean;
  enableEmptyShortcuts?: boolean;
  room: Room | null;
  agents: AgentProfile[];
  tasks: TaskItem[];
  messages?: Message[];
  usage?: RoomUsageSummary | null;
  resolvedDark?: boolean;
  activeFilePath?: string | null;
  fileTreeRefreshToken?: number;
  rightItems: RightWorkbenchItem[];
  activeRightItemId: string | null;
  onSelectRightItem: (id: string) => void;
  onOpenSurface: (surface: RightSurfaceKind) => void;
  onCloseWorkbenchItem: (itemId: string) => void;
  onMoveWorkbenchItem: (itemId: string, dock: DockLocation) => void;
  onCreateTerminal: (options?: { cwd?: string; title?: string }) => Promise<void>;
  onRestartTerminal: (roomId: string, oldSessionId: string, cwd?: string) => Promise<void>;
  onSavedFileToWorkspace: (oldId: string, relativePath: string, name: string) => void;
  onToggleDiffFullscreen: (diffItem: Extract<WorkbenchItem, { kind: 'diff' }>) => void;
  onSendDiffFeedback: (agentName: string, message: string) => Promise<void>;
  onRevealPath: (p: string) => Promise<void>;
  activeWorkbenchDrag?: DraggedWorkbenchPayload | null;
  onDragStartItem?: (payload: DraggedWorkbenchPayload) => void;
  onDragEndItem?: () => void;
  onDropItemToRight?: (payload: DraggedWorkbenchPayload) => void;
  approvals: ApprovalRequest[];
  worktrees: WorktreeInfo[];
  agentActivities?: AgentActivitySnapshot[];
  mcpTelemetry?: AgentMcpTelemetry[];
  branches?: GitBranchInfo[];
  onBranchesLoaded?: (branches: GitBranchInfo[]) => void;
  focusedAgentId?: string | null;
  focusedTaskId?: string | null;
  policy: PolicyConfig;
  defaultMergeStrategy?: 'squash' | 'merge';
  onCreateTask: (input: NewTask) => Promise<TaskItem | null | void>;
  onUpdateTask: (taskId: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onDispatchTask?: (
    task: TaskItem,
    agent: AgentProfile,
    options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
  ) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onWakeAgent?: (agentId: string) => Promise<void>;
  onStopAgent?: (agentId: string) => Promise<void>;
  onOpenConnectModal?: () => void;
  onResolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onOpenGlobalPolicySettings?: () => void;
  onBindRepo: () => Promise<void>;
  onPromoteScratch?: () => void;
  onChangeRoomBaseBranch: (branchName: string) => Promise<void>;
  onCreateWorktree: (input: {
    agentId?: string | null;
    taskId?: string | null;
    baseBranch: string;
    branchName?: string;
    activate?: boolean;
  }) => Promise<void>;
  onSwitchAgentWorktree: (agentId: string, worktreeId: string) => Promise<void>;
  onOpenFile: (relativePath: string, name?: string, worktreeId?: string | null) => void;
  onMentionFile?: (relativePath: string) => void;
  onOpenTerminal?: (cwd: string, title: string) => void;
  onRefreshWorktrees: () => Promise<void>;
  onOpenDiff: (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null,
    initialFilePath?: string | null
  ) => void;
  onSyncWorktree: (targetId: string) => Promise<void>;
  onDeliverWorktree: (
    targetId: string,
    action: DeliverAction,
    options?: { commitMessage?: string; prTitle?: string }
  ) => Promise<void>;
  onRemoveWorktree: (targetId: string) => Promise<void>;
  onOpenPath: (p: string) => Promise<void>;
  onSelectRoom?: (roomId: string) => void;
  onJumpToTask?: (taskId: string) => void;
  onFocusAgentRun?: (agentId: string) => void;
  sendShortcut?: SendShortcut;
  onSendThreadReply?: (body: string, replyTo: number, attachments?: MessageAttachment[]) => Promise<void>;
  onJumpToMainMessage?: (messageId: number) => void;
  onNotifyError?: (message: string) => void;
  fileTreeExpandedDirs?: string[];
  onFileTreeExpandedDirsChange?: (dirs: string[]) => void;
  fileTreeSelectedWorktreeId?: string | null;
  onFileTreeSelectedWorktreeIdChange?: (id: string | null) => void;
}

const InspectorPaneInner: React.FC<InspectorPaneProps> = ({
  width = 340,
  expanded = false,
  leadingTrafficLightPad = false,
  leadingControl,
  onToggleExpand,
  onCollapse,
  visible = true,
  enableEmptyShortcuts = true,
  room,
  agents,
  tasks,
  messages = [],
  usage = null,
  resolvedDark = false,
  activeFilePath = null,
  fileTreeRefreshToken = 0,
  rightItems,
  activeRightItemId,
  onSelectRightItem,
  onOpenSurface,
  onCloseWorkbenchItem,
  onMoveWorkbenchItem,
  onCreateTerminal,
  onRestartTerminal,
  onSavedFileToWorkspace,
  onToggleDiffFullscreen,
  onSendDiffFeedback,
  onRevealPath,
  activeWorkbenchDrag = null,
  onDragStartItem,
  onDragEndItem,
  onDropItemToRight,
  approvals,
  worktrees,
  agentActivities = [],
  mcpTelemetry = [],
  branches,
  onBranchesLoaded,
  focusedAgentId = null,
  focusedTaskId = null,
  policy,
  defaultMergeStrategy,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onDispatchTask,
  onCopyAgentPrompt,
  onWakeAgent,
  onStopAgent,
  onOpenConnectModal,
  onResolveApproval,
  onOpenGlobalPolicySettings,
  onBindRepo,
  onPromoteScratch,
  onChangeRoomBaseBranch,
  onCreateWorktree,
  onSwitchAgentWorktree,
  onOpenFile,
  onMentionFile,
  onOpenTerminal,
  onRefreshWorktrees,
  onOpenDiff,
  onSyncWorktree,
  onDeliverWorktree,
  onRemoveWorktree,
  onOpenPath,
  onSelectRoom,
  onJumpToTask,
  onFocusAgentRun,
  sendShortcut,
  onSendThreadReply,
  onJumpToMainMessage,
  onNotifyError,
  fileTreeExpandedDirs,
  onFileTreeExpandedDirsChange,
  fileTreeSelectedWorktreeId,
  onFileTreeSelectedWorktreeIdChange,
}) => {
  const { t, locale } = useT(navigationMessages);
  const asideRef = useRef<HTMLElement | null>(null);
  const plusBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [dropActive, setDropActive] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLeft, setMenuLeft] = useState(8);
  const [fileTreeStateByRoom, setFileTreeStateByRoom] = useState<
    Record<string, RoomFileTreeState>
  >({});

  useEffect(() => {
    if (!activeWorkbenchDrag && dropActive) {
      setDropActive(false);
    }
  }, [activeWorkbenchDrag, dropActive]);

  // Close transient popover on room change
  useEffect(() => {
    setMenuOpen(false);
  }, [room?.id]);

  // Click-outside & Escape handling for `+` surface popover
  useEffect(() => {
    if (!menuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!plusBtnRef.current || !plusBtnRef.current.contains(target))
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const roomId = room?.id ?? '';
  const localRoomFileTree = roomId ? fileTreeStateByRoom[roomId] : undefined;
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
      if (!roomId) return;
      setFileTreeStateByRoom((prev) => {
        const current = prev[roomId] ?? { expandedDirs: EMPTY_DIRS, selectedWorktreeId: null };
        const next: Record<string, RoomFileTreeState> = {
          ...prev,
          [roomId]: { ...current, expandedDirs: dirs },
        };
        const keys = Object.keys(next);
        if (keys.length > MAX_ROOM_FILE_TREE_STATES) {
          delete next[keys[0]];
        }
        return next;
      });
    },
    [onFileTreeExpandedDirsChange, roomId]
  );

  const handleSelectedWorktreeIdChange = useCallback(
    (id: string | null) => {
      if (onFileTreeSelectedWorktreeIdChange) {
        onFileTreeSelectedWorktreeIdChange(id);
        return;
      }
      if (!roomId) return;
      setFileTreeStateByRoom((prev) => {
        const current = prev[roomId] ?? { expandedDirs: EMPTY_DIRS, selectedWorktreeId: null };
        const next: Record<string, RoomFileTreeState> = {
          ...prev,
          [roomId]: { ...current, selectedWorktreeId: id },
        };
        const keys = Object.keys(next);
        if (keys.length > MAX_ROOM_FILE_TREE_STATES) {
          delete next[keys[0]];
        }
        return next;
      });
    },
    [onFileTreeSelectedWorktreeIdChange, roomId]
  );

  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = worktrees.filter((w) => w.conflictsWith.length > 0).length;
  const hasWorkingAgent = agents.some((a) => a.status === 'working' || a.status === 'thinking');
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const hasRunningTask = tasks.some((t) => t.status === 'in_progress');

  const hasTabs = rightItems.length > 0;
  const activeItem: RightWorkbenchItem | null = hasTabs
    ? ((activeRightItemId ? rightItems.find((t) => t.id === activeRightItemId) : null) ??
      rightItems[rightItems.length - 1] ??
      null)
    : null;

  const openSurfaces = useMemo<RightSurfaceKind[]>(
    () =>
      rightItems
        .filter((t): t is Extract<RightWorkbenchItem, { kind: 'surface' }> => t.kind === 'surface')
        .map((t) => t.surface),
    [rightItems]
  );
  const hasOpenRunsSurface = openSurfaces.includes('runs');
  const rightTerminals = useMemo(
    () =>
      rightItems.filter(
        (t): t is Extract<WorkbenchItem, { kind: 'terminal' }> => t.kind === 'terminal'
      ),
    [rightItems]
  );

  // Disambiguate duplicate terminal tab titles (e.g. zsh, zsh 2)
  const terminalDisplayTitles = useMemo(() => {
    const totals = new Map<string, number>();
    for (const t of rightTerminals) {
      totals.set(t.session.title, (totals.get(t.session.title) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    const map = new Map<string, string>();
    for (const t of rightTerminals) {
      const base = t.session.title;
      const count = totals.get(base) ?? 1;
      if (count <= 1) {
        map.set(t.id, base);
      } else {
        const idx = (seen.get(base) ?? 0) + 1;
        seen.set(base, idx);
        map.set(t.id, idx === 1 ? base : `${base} ${idx}`);
      }
    }
    return map;
  }, [rightTerminals]);

  const tabBarItems = useMemo<WorkbenchTabItem[]>(
    () =>
      rightItems.map((item) => {
        if (item.kind === 'surface') {
          return {
            id: item.id,
            label: getSurfaceTabLabel(item.surface, locale),
            tooltip: t('inspectorSurfaceTabTooltip', {
              tooltip: getSurfaceTabTooltip(item.surface, room, locale),
            }),
            icon: renderSurfaceTabIcon(item.surface, { hasRunningTask, hasWorkingAgent }),
            badge: renderSurfaceTabBadge(item.surface, {
              openTasksCount,
              pendingCount,
              conflictCount,
            }),
            closable: true,
            draggable: true,
            maxWidthClassName: 'max-w-[144px]',
          };
        }
        if (item.kind === 'file') {
          return {
            id: item.id,
            label: item.name,
            tooltip: t('inspectorFileTabTooltip', { path: item.path }),
            icon: renderWorkbenchFileIcon(item.name),
            closable: true,
            draggable: true,
            maxWidthClassName: 'max-w-[144px]',
          };
        }
        if (item.kind === 'terminal') {
          const label = terminalDisplayTitles.get(item.id) ?? item.session.title;
          return {
            id: item.id,
            label,
            tooltip: t('inspectorTerminalTabTooltip', { label, cwd: item.session.cwd }),
            icon: (
              <span className="relative inline-flex shrink-0 items-center">
                <SquareTerminal className="h-3.5 w-3.5 opacity-75" strokeWidth={1.65} />
                {item.session.alive && (
                  <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-[var(--ag-success-text)] ring-1 ring-[var(--ag-canvas)]" />
                )}
              </span>
            ),
            closable: true,
            draggable: true,
            maxWidthClassName: 'max-w-[144px]',
          };
        }
        if (item.kind === 'thread') {
          return {
            id: item.id,
            label: item.label,
            tooltip: item.label,
            icon: <MessagesSquare className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />,
            closable: true,
            draggable: false,
            maxWidthClassName: 'max-w-[152px]',
          };
        }
        return {
          id: item.id,
          label: t('agentChangesTabLabel', { name: item.agentName }),
          tooltip: t('inspectorDiffTabTooltip', { name: item.agentName }),
          icon: <FileDiff className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />,
          closable: true,
          draggable: true,
          maxWidthClassName: 'max-w-[144px]',
        };
      }),
    [
      rightItems,
      locale,
      t,
      room,
      hasRunningTask,
      hasWorkingAgent,
      openTasksCount,
      pendingCount,
      conflictCount,
      terminalDisplayTitles,
    ]
  );

  const launchDiffWorktree = (wt: WorktreeInfo) => {
    setMenuOpen(false);
    onOpenDiff(wt.id, wt.agentName, wt.agentColor, wt.branchName, null);
  };

  const launchDiffFile = (wt: WorktreeInfo, path: string) => {
    setMenuOpen(false);
    onOpenDiff(wt.id, wt.agentName, wt.agentColor, wt.branchName, path);
  };

  const togglePlusMenu = () => {
    setMenuOpen((prev) => {
      const next = !prev;
      if (next && asideRef.current && plusBtnRef.current) {
        const asideRect = asideRef.current.getBoundingClientRect();
        const btnRect = plusBtnRef.current.getBoundingClientRect();
        const rawLeft = btnRect.left - asideRect.left;
        const clamped = Math.max(8, Math.min(rawLeft, asideRect.width - SURFACE_POPOVER_WIDTH - 8));
        setMenuLeft(clamped);
      }
      return next;
    });
  };

  const canAcceptRightDrop = Boolean(
    onDropItemToRight &&
      activeWorkbenchDrag &&
      activeWorkbenchDrag.source === 'item' &&
      activeWorkbenchDrag.kind !== 'agent' &&
      activeWorkbenchDrag.sourceDock !== 'right'
  );

  const startItemDrag = (e: React.DragEvent, item: RightWorkbenchItem) => {
    if (!room || item.kind === 'thread') return;
    const payload: DraggedWorkbenchPayload = {
      source: 'item',
      roomId: room.id,
      kind: item.kind,
      id: item.id,
      path: item.kind === 'file' ? item.path : undefined,
      name:
        item.kind === 'surface'
          ? getSurfaceTabLabel(item.surface, locale)
          : item.kind === 'file'
            ? item.name
            : item.kind === 'terminal'
              ? terminalDisplayTitles.get(item.id) ?? item.session.title
              : t('agentChangesTabLabel', { name: item.agentName }),
      worktreeId: item.kind === 'file' ? item.worktreeId : undefined,
      sourceDock: 'right',
    };
    serializeDragPayload(e.dataTransfer, payload);
    onDragStartItem?.(payload);
  };

  const showPendingDotOnPlus = pendingCount > 0 && !hasOpenRunsSurface && hasTabs;
  const canMoveActiveToSplit = Boolean(activeItem && activeItem.kind !== 'thread' && !expanded);

  return (
    <aside
      ref={asideRef}
      aria-label={t('inspectorAsideAria')}
      style={expanded ? undefined : { width }}
      onDragOver={(e) => {
        if (
          !canAcceptRightDrop &&
          !(onDropItemToRight && hasInternalWorkbenchDrag(e.dataTransfer))
        ) {
          return;
        }
        if (
          activeWorkbenchDrag &&
          (activeWorkbenchDrag.sourceDock === 'right' || activeWorkbenchDrag.kind === 'agent')
        ) {
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropActive(false);
        }
      }}
      onDrop={(e) => {
        if (!onDropItemToRight) return;
        const payload = parseDragPayload(e.dataTransfer, activeWorkbenchDrag);
        setDropActive(false);
        if (!payload || payload.sourceDock === 'right' || payload.kind === 'agent') return;
        e.preventDefault();
        onDropItemToRight(payload);
      }}
      className={`ukihashi-inspector-in relative flex h-full flex-col bg-[var(--ag-canvas)] ${
        expanded
          ? leadingTrafficLightPad
            ? 'min-w-0 flex-1'
            : 'min-w-0 flex-1 border-l border-[var(--ag-border)]'
          : 'shrink-0 border-l border-[var(--ag-border)]'
      }`}
    >
      {/* Single h-10 column header aligned with macOS titlebar (zero chrome when empty) */}
      <div
        className={`relative flex h-10 shrink-0 items-center justify-between gap-1 pr-2 select-none ${
          leadingTrafficLightPad ? '' : 'drag-region pl-2'
        } ${
          hasTabs ? 'border-b border-[var(--ag-border)]' : 'border-b border-transparent'
        }`}
      >
        {leadingTrafficLightPad && (
          <div aria-hidden="true" className="titlebar-nav-spacer no-drag h-full shrink-0" />
        )}
        <div
          className={`flex h-full min-w-0 flex-1 items-center gap-0.5 ${
            leadingTrafficLightPad ? 'drag-region' : ''
          }`}
        >
          {leadingControl && <div className="no-drag mr-0.5 flex shrink-0 items-center">{leadingControl}</div>}
          {hasTabs && (
            <WorkbenchTabBar
              items={tabBarItems}
              activeId={activeItem?.id ?? null}
              ariaLabel={t('inspectorTablistAria')}
              onSelect={onSelectRightItem}
              onClose={onCloseWorkbenchItem}
              defaultCloseAriaLabel={(label) => t('closeTabAria', { label })}
              onDragStart={(e, tab) => {
                const found = rightItems.find((item) => item.id === tab.id);
                if (found) startItemDrag(e, found);
              }}
              onDragEnd={() => onDragEndItem?.()}
              tabMaxWidthClassName="max-w-[144px]"
            />
          )}

          <button
            ref={plusBtnRef}
            type="button"
            onClick={togglePlusMenu}
            title={t('openSurface')}
            aria-label={t('openSurface')}
            aria-expanded={menuOpen}
            className={`ukihashi-press relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
              menuOpen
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

        {/* Quiet T3 Code top-right controls: optional Split, Expand/Restore, Collapse */}
        <div className="no-drag flex shrink-0 items-center gap-0.5">
          {canMoveActiveToSplit && activeItem && (
            <button
              type="button"
              onClick={() => onMoveWorkbenchItem(activeItem.id, 'center-split')}
              title={t('inspectorMoveToSplit')}
              aria-label={t('inspectorMoveToSplit')}
              className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <Columns2 className="h-3.5 w-3.5" strokeWidth={1.65} />
            </button>
          )}
          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? t('inspectorRestoreWidth') : t('inspectorExpandWidth')}
              aria-label={expanded ? t('inspectorRestoreWidth') : t('inspectorExpandWidth')}
              aria-pressed={expanded}
              className={`ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                expanded
                  ? 'bg-[var(--ag-subtle)] text-[var(--ag-text)] hover:bg-[var(--ag-active)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.65} />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.65} />
              )}
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title={t('inspectorCollapse')}
              aria-label={t('inspectorCollapse')}
              aria-expanded={true}
              className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)]"
            >
              <PanelRight className="h-3.5 w-3.5" strokeWidth={1.65} />
            </button>
          )}
        </div>

        {/* `+` Surface Picker Popover */}
        <PresenceTransition open={menuOpen} variant="popover">
          {({ className: animClass }) => (
            <div
              ref={menuRef}
              style={{ left: menuLeft, width: SURFACE_POPOVER_WIDTH }}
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
                  setMenuOpen(false);
                  onOpenSurface(surface);
                }}
                onOpenTerminal={() => {
                  setMenuOpen(false);
                  void onCreateTerminal();
                }}
                onOpenDiff={launchDiffWorktree}
                onOpenDiffFile={launchDiffFile}
              />
            </div>
          )}
        </PresenceTransition>
      </div>

      {/* Pane Body */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* Empty Zero-Chrome Surface Launcher (T3 Code pattern) */}
        {!hasTabs && (
          <SurfaceLauncher
            mode="empty"
            room={room}
            agents={agents}
            tasks={tasks}
            approvals={approvals}
            worktrees={worktrees}
            agentActivities={agentActivities}
            mcpTelemetry={mcpTelemetry}
            enableShortcuts={visible && enableEmptyShortcuts && !menuOpen}
            onOpenSurface={onOpenSurface}
            onOpenTerminal={() => void onCreateTerminal()}
            onOpenDiff={launchDiffWorktree}
            onOpenDiffFile={launchDiffFile}
          />
        )}

        {/* File Tree: unmounted when hidden while preserving expandedDirs & selectedWorktreeId per room */}
        {activeItem?.kind === 'surface' && activeItem.surface === 'files' && (
          <div className="ukihashi-tab-panel-in flex h-full min-h-0 flex-col overflow-hidden">
            <FileTreeTab
              room={room}
              worktrees={worktrees}
              activeFilePath={activeFilePath}
              refreshToken={fileTreeRefreshToken}
              expandedDirs={resolvedExpandedDirs}
              onExpandedDirsChange={handleExpandedDirsChange}
              selectedWorktreeId={resolvedSelectedWorktreeId}
              onSelectedWorktreeIdChange={handleSelectedWorktreeIdChange}
              onBindRepo={onBindRepo}
              onPromoteScratch={onPromoteScratch}
              onOpenFile={onOpenFile}
              onDragStartFile={onDragStartItem}
              onDragEndFile={onDragEndItem}
              onOpenDiff={onOpenDiff}
              onMentionFile={onMentionFile}
              onOpenPath={onOpenPath}
            />
          </div>
        )}

        {/* Active Terminal: inactive terminals unmount cleanly and rehydrate via terminalBufferWithSeq */}
        {room && activeItem?.kind === 'terminal' && (
          <div key={activeItem.id} className="flex h-full min-h-0 flex-col">
            <TerminalPane
              session={activeItem.session}
              visible={visible}
              resolvedDark={resolvedDark}
              onRestart={() => onRestartTerminal(room.id, activeItem.id, activeItem.session.cwd)}
              onOpenPath={onOpenPath}
            />
          </div>
        )}

        {/* Active Thread Reply View */}
        {activeItem && room && activeItem.kind === 'thread' && onSendThreadReply && (
          <div className="ukihashi-tab-panel-in flex h-full min-h-0 flex-col overflow-hidden">
            <ThreadPane
              key={`${room.id}:thread:${activeItem.rootMessageId}`}
              room={room}
              rootMessageId={activeItem.rootMessageId}
              messages={messages}
              agents={agents}
              resolvedDark={resolvedDark}
              sendShortcut={sendShortcut}
              onSendReply={onSendThreadReply}
              onOpenFile={(filePath, name) => onOpenFile(filePath, name)}
              onJumpToMainMessage={onJumpToMainMessage}
              onNotifyError={onNotifyError}
            />
          </div>
        )}

        {/* Active File Preview */}
        {activeItem && room && activeItem.kind === 'file' && (
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            <FilePreviewPane
              key={`${room.id}:right:${activeItem.id}`}
              roomId={room.id}
              filePath={activeItem.path}
              worktreeId={activeItem.worktreeId}
              hasWorkspace={Boolean(room.repoPath || room.scratchPath)}
              compact={!expanded}
              onMentionFile={onMentionFile}
              onSavedToWorkspace={(relativePath, name) =>
                onSavedFileToWorkspace(activeItem.id, relativePath, name)
              }
              onOpenLinkedFile={onOpenFile}
              onOpenExternal={onOpenPath}
              onRevealPath={onRevealPath}
            />
          </div>
        )}

        {/* Active Diff Review (lazy chunk; auto-upgrades to full split layout when expanded!) */}
        {activeItem && room && activeItem.kind === 'diff' && (
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            <Suspense fallback={<PaneSkeleton />}>
              <LazyDiffReviewPane
                key={`${room.id}:right:${activeItem.id}`}
                roomId={room.id}
                agentId={activeItem.targetId}
                targetId={activeItem.targetId}
                agentName={activeItem.agentName}
                agentColor={activeItem.agentColor}
                initialFilePath={activeItem.initialFilePath}
                focusNonce={activeItem.focusNonce}
                embedded
                compact={!expanded}
                onToggleFullscreen={() => onToggleDiffFullscreen(activeItem)}
                onQuickMerge={() =>
                  onDeliverWorktree(activeItem.targetId, defaultMergeStrategy ?? 'squash')
                }
                onSendFeedback={(msg) => onSendDiffFeedback(activeItem.agentName, msg)}
                onClose={() => onCloseWorkbenchItem(activeItem.id)}
              />
            </Suspense>
          </div>
        )}

        {/* Tasks Surface */}
        {activeItem?.kind === 'surface' && activeItem.surface === 'tasks' && (
          <div className="ukihashi-tab-panel-in h-full min-h-0 overflow-hidden">
            <TasksTab
              room={room}
              tasks={tasks}
              agents={agents}
              messages={messages}
              usage={usage}
              worktrees={worktrees}
              approvals={approvals}
              branches={branches}
              onBranchesLoaded={onBranchesLoaded}
              focusedTaskId={focusedTaskId}
              resolvedDark={resolvedDark}
              onCreateTask={onCreateTask}
              onUpdateTask={onUpdateTask}
              onDeleteTask={onDeleteTask}
              onDispatchTask={onDispatchTask}
              onCopyAgentPrompt={onCopyAgentPrompt}
              onOpenConnectModal={onOpenConnectModal}
              onViewAgentDiff={
                room?.repoPath
                  ? async (targetId, agentName, agentColor, branchName) =>
                      onOpenDiff(targetId, agentName, agentColor, branchName ?? null, null)
                  : undefined
              }
              onFocusAgentRun={onFocusAgentRun}
              onSelectRoom={onSelectRoom}
              onOpenFile={onOpenFile}
            />
          </div>
        )}

        {/* Runs Surface */}
        {activeItem?.kind === 'surface' && activeItem.surface === 'runs' && (
          <div className="ukihashi-tab-panel-in h-full min-h-0 overflow-hidden">
            <WorkspaceRunsTab
              room={room}
              agents={agents}
              tasks={tasks}
              worktrees={worktrees}
              approvals={approvals}
              policy={policy}
              agentActivities={agentActivities}
              mcpTelemetry={mcpTelemetry}
              branches={branches}
              onBranchesLoaded={onBranchesLoaded}
              defaultMergeStrategy={defaultMergeStrategy}
              resolvedDark={resolvedDark}
              focusedAgentId={focusedAgentId}
              onBindRepo={onBindRepo}
              onChangeRoomBaseBranch={onChangeRoomBaseBranch}
              onCreateWorktree={onCreateWorktree}
              onSwitchAgentWorktree={onSwitchAgentWorktree}
              onRefreshWorktrees={onRefreshWorktrees}
              onOpenDiff={onOpenDiff}
              onOpenTerminal={onOpenTerminal}
              onSyncWorktree={onSyncWorktree}
              onDeliverWorktree={onDeliverWorktree}
              onRemoveWorktree={onRemoveWorktree}
              onOpenPath={onOpenPath}
              onResolveApproval={onResolveApproval}
              onOpenGlobalPolicySettings={onOpenGlobalPolicySettings}
              onCopyAgentPrompt={onCopyAgentPrompt}
              onWakeAgent={onWakeAgent}
              onStopAgent={onStopAgent}
              onJumpToTask={onJumpToTask}
            />
          </div>
        )}
      </div>

      {/* Drop overlay when dragging a center tab / split pane back to right workbench */}
      {dropActive && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-accent-soft)] backdrop-blur-[2px]">
          <div className="ukihashi-card flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ag-elevated)] text-[var(--ag-text)]">
            <ArrowRightToLine className="h-4 w-4" />
          </div>
          <span className="text-xs font-medium text-[var(--ag-text)]">
            {t('inspectorDropToDock')}
          </span>
          {activeWorkbenchDrag?.name && (
            <span className="max-w-[80%] truncate font-mono text-[11px] text-[var(--ag-text-secondary)]">
              {activeWorkbenchDrag.name}
            </span>
          )}
        </div>
      )}
    </aside>
  );
};

export const InspectorPane = React.memo(InspectorPaneInner);
InspectorPane.displayName = 'InspectorPane';
