import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRightToLine,
  File,
  FileCode2,
  FileText,
  GitBranch,
  Image as ImageIcon,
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
import { DiffReviewPane } from './DiffReviewModal';
import { FilePreviewPane } from './FilePreviewPane';
import {
  SURFACE_POPOVER_WIDTH,
  SurfaceLauncher,
  getSurfaceTabLabel,
  getSurfaceTabTooltip,
  renderSurfaceTabBadge,
  renderSurfaceTabIcon,
} from './PaneLauncher';
import { SubagentThreadView } from './SubagentDrawer';
import { TerminalPane } from './DeferredPanes';
import type { DeliverAction } from './WorkspaceRunCard';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';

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
          <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-1 ring-[var(--ag-surface)]" />
        )}
      </span>
    );
  }
  if (item.kind === 'diff') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1">
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: item.agentColor ?? '#10B981' }}
        />
        <GitBranch className="h-3 w-3 opacity-80" />
      </span>
    );
  }
  const lower = item.name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.mdx') || lower.endsWith('.markdown')) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />;
  }
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(lower)) {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />;
  }
  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|css|scss|html|json|yaml|yml|toml|sh|sql)$/i.test(lower)) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" />;
  }
  return <File className="h-3.5 w-3.5 shrink-0 opacity-70" />;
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
}

export const CenterSplitPane: React.FC<CenterSplitPaneProps> = ({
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
}) => {
  const { t, locale } = useT(navigationMessages);
  const [menuOpen, setMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusMenuLeft, setPlusMenuLeft] = useState(8);
  const sectionRef = useRef<HTMLElement | null>(null);
  const plusBtnRef = useRef<HTMLButtonElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setPlusMenuOpen(false);
  }, [room.id]);

  useEffect(() => {
    if (!menuOpen && !plusMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (
        plusMenuOpen &&
        plusMenuRef.current &&
        !plusMenuRef.current.contains(target) &&
        (!plusBtnRef.current || !plusBtnRef.current.contains(target))
      ) {
        setPlusMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setPlusMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, plusMenuOpen]);

  const openSurfaces = useMemo<RightSurfaceKind[]>(
    () =>
      items
        .filter((t): t is Extract<SplitWorkbenchItem, { kind: 'surface' }> => t.kind === 'surface')
        .map((t) => t.surface),
    [items]
  );
  const hasOpenFilesSurface = openSurfaces.includes('files');
  const hasOpenRunsSurface = openSurfaces.includes('runs');
  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const conflictCount = worktrees.filter((w) => w.conflictsWith.length > 0).length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const hasRunningTask = tasks.some((t) => t.status === 'in_progress');
  const hasWorkingAgent = agents.some((a) => a.status === 'working' || a.status === 'thinking');

  const activeItem =
    (activeId ? items.find((t) => t.id === activeId) : null) ?? items[0] ?? null;
  if (!activeItem) return null;

  const isBareLauncher = items.length === 1 && items[0].kind === 'launcher';
  const replaceIdForPlus = activeItem.kind === 'launcher' ? activeItem.id : undefined;
  const showPendingDotOnPlus = pendingCount > 0 && !hasOpenRunsSurface && !isBareLauncher;
  const terminalItems = items.filter(
    (t): t is Extract<WorkbenchItem, { kind: 'terminal' }> => t.kind === 'terminal'
  );

  const openPlusMenu = () => {
    if (sectionRef.current && plusBtnRef.current) {
      const paneRect = sectionRef.current.getBoundingClientRect();
      const btnRect = plusBtnRef.current.getBoundingClientRect();
      const rawLeft = btnRect.left - paneRect.left;
      setPlusMenuLeft(Math.max(8, Math.min(rawLeft, paneRect.width - SURFACE_POPOVER_WIDTH - 8)));
    }
    setPlusMenuOpen(true);
  };

  const togglePlusMenu = () => {
    if (plusMenuOpen) setPlusMenuOpen(false);
    else openPlusMenu();
  };

  const getItemLabel = (item: SplitWorkbenchItem) => {
    if (item.kind === 'surface') return getSurfaceTabLabel(item.surface, locale);
    if (item.kind === 'file') return item.name;
    if (item.kind === 'terminal') return item.session.title;
    if (item.kind === 'agent') return item.agentName;
    if (item.kind === 'launcher') return t('openSurface');
    return t('agentDiffTabLabel', { name: item.agentName });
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
        className={`drag-region relative flex h-10 shrink-0 items-center justify-between gap-2 bg-[var(--ag-canvas)] px-2.5 select-none ${
          isBareLauncher ? 'border-b border-transparent' : 'border-b border-[var(--ag-border)]'
        } ${
          leadingTrafficLightPad ? 'pl-[92px]' : ''
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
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
              <div
                role="tablist"
                aria-label={t('splitTablistAria')}
                className="no-drag ukihashi-no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto"
              >
              {items.map((item) => {
                const isActive = item.id === activeItem.id;
                const label = getItemLabel(item);
                const badge =
                  item.kind === 'surface'
                    ? renderSurfaceTabBadge(item.surface, {
                        openTasksCount,
                        pendingCount,
                        conflictCount,
                      })
                    : null;
                const title =
                  item.kind === 'file'
                    ? t('splitMultiFileTooltip', { path: item.path })
                    : item.kind === 'surface'
                      ? t('splitMultiSurfaceTooltip', {
                          tooltip: getSurfaceTabTooltip(item.surface, room, locale),
                        })
                      : item.kind === 'launcher'
                        ? t('openSurface')
                        : t('splitMultiDefaultTooltip', { label });

                return (
                  <div
                    key={item.id}
                    role="tab"
                    aria-selected={isActive}
                    draggable={item.kind !== 'launcher'}
                    onDragStart={(e) => startDrag(e, item)}
                    onDragEnd={onDragEndItem}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        onClose(item.id);
                      }
                    }}
                    className={`group flex h-7 max-w-[176px] shrink-0 items-center gap-1 rounded-md pl-2 pr-1 text-xs transition-colors ${
                      item.kind !== 'launcher' ? 'cursor-grab active:cursor-grabbing' : ''
                    } ${
                      isActive
                        ? 'bg-[var(--ag-subtle)] font-medium text-[var(--ag-text)]'
                        : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(item.id)}
                      title={title}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      {renderSplitTabIcon(item, agents, resolvedDark, {
                        hasRunningTask,
                        hasWorkingAgent,
                      })}
                      <span className="truncate">{label}</span>
                      {badge}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose(item.id);
                      }}
                      aria-label={t('closeTabAria', { label })}
                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] ${
                        isActive
                          ? 'text-[var(--ag-text-muted)]'
                          : 'text-[var(--ag-text-muted)] opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
              </div>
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
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-red-500" />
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
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title={t('splitPaneActions')}
              aria-label={t('splitPaneActions')}
              aria-expanded={menuOpen}
              className={`ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                menuOpen
                  ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {menuOpen && (
              <div className="ukihashi-popover ukihashi-floating absolute right-0 top-full z-50 mt-1.5 w-48 rounded-xl p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openPlusMenu();
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                  <span>{t('openSurface')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTerminalInSplit(
                      activeItem.kind === 'launcher' ? activeItem.id : undefined
                    );
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <TerminalIcon className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                  <span>{t('splitOpenTerminalHere')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSwapSide();
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                  <span>{splitSide === 'right' ? t('splitMoveLeft') : t('splitMoveRight')}</span>
                </button>

                {activeItem.kind !== 'launcher' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onMove(activeItem.id, 'center-tab');
                      }}
                      className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                    >
                      <Maximize2 className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                      <span>{t('splitMoveToMainTabs')}</span>
                    </button>
                    {activeItem.kind !== 'agent' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onMove(activeItem.id, 'right');
                        }}
                        className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                      >
                        <ArrowRightToLine className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                        <span>{t('splitDockToRightMenu')}</span>
                      </button>
                    )}
                  </>
                )}

                <div className="my-1 h-px bg-[var(--ag-border)]" />

                {!isBareLauncher && items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onClose(activeItem.id);
                    }}
                    className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t('splitCloseCurrentTab')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onClosePane();
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('splitClosePane')}</span>
                </button>
              </div>
            )}
          </div>

          {trailingControls}
        </div>

        {/* `+` Surface Picker Popover (identical to right workbench) */}
        {plusMenuOpen && (
          <div
            ref={plusMenuRef}
            style={{ left: plusMenuLeft, width: SURFACE_POPOVER_WIDTH }}
            className="ukihashi-popover ukihashi-floating no-drag absolute top-full z-40 mt-1 rounded-xl p-1.5"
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

      {/* Keep files surface mounted while open in split so expanded folders persist */}
      {hasOpenFilesSurface && (
        <div
          className={
            activeItem.kind === 'surface' && activeItem.surface === 'files'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'hidden'
          }
        >
          {renderSurface('files')}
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
        <DiffReviewPane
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
      )}

      {terminalItems.map((tab) => {
        const isVisible = activeItem.kind === 'terminal' && activeItem.id === tab.id;
        return (
          <div key={tab.id} className={isVisible ? 'flex min-h-0 flex-1' : 'hidden'}>
            <TerminalPane
              session={tab.session}
              visible={isVisible && visible}
              resolvedDark={resolvedDark}
              onRestart={() => onRestartTerminal(room.id, tab.id, tab.session.cwd)}
              onOpenPath={onOpenPath}
            />
          </div>
        );
      })}
    </section>
  );
};
