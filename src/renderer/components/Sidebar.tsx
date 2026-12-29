import { WorkspaceActions } from './Workspace';
import { tasksMessages } from '../i18n/messages/tasks';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Inbox,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  FolderGit2,
  Globe,
  MessageSquare,
  Moon,
  Link2,
  Link2Off,
  MoreHorizontal,
  Radio,
  PanelLeft,
  Pencil,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentMcpTelemetry,
  AgentProfile,
  ApiDefaults,
  Room,
  RoomActivityTone,
  TaskItem,
} from '../../shared/types';
import { getProjectDisplayName, normalizeProjectPath } from '../../shared/project-dir';
import {
  effectiveApiModel,
  formatEffortLabel,
  supportsApiModelSelection,
  supportsCodexSelection,
} from '../../shared/model-selection';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { ChessKingIcon } from './ChessKingIcon';
import {
  AttentionPulseDot,
  Collapsible,
  ListeningRadar,
} from './MotionPrimitives';
import { FluidHoverList, KeyCap, OneLightDot } from './TahoePrimitives';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';
import { toolsMessages } from '../i18n/messages/tools';

interface SidebarProps {
  width?: number;
  rooms: Room[];
  activeRoom: Room | null;
  roomActivityToneById?: Record<string, RoomActivityTone>;
  unreadCountByRoom?: Record<string, number>;
  agents: AgentProfile[];
  mcpTelemetry?: AgentMcpTelemetry[];
  agentActivities?: AgentActivitySnapshot[];
  tasks?: TaskItem[];
  serverUrl: string;
  apiDefaults?: ApiDefaults;
  resolvedDark?: boolean;
  onToggleSidebar?: () => void;
  onToggleTheme?: () => void;
  attentionCount?: number;
  onOpenAttention?: () => void;
  onOpenCommandMenu?: () => void;
  onSelectRoom: (roomId: string) => void;
  onOpenCreateRoom: (initialRepoPath?: string | null) => void;
  registeredProjects?: string[];
  projectNames?: Record<string, string>;
  expandedProjectSignal?: { path: string; seq: number } | null;
  onAddProject?: () => void;
  onRemoveEmptyProject?: (repoPath: string) => void;
  onOpenRoomSettings?: (room: Room) => void;
  onHandoffRoom?: (room: Room) => void;
  onDeleteRoom: (roomId: string) => void;
  onOpenAgentModal: (agent?: AgentProfile) => void;
  onWakeAgent: (agentId: string) => void;
  onStopAgent?: (agentId: string) => void;
  onResetAgentSession?: (agentId: string) => void;
  onPingMcpAgent?: (agentId: string) => void;
  onDisconnectMember?: (agent: AgentProfile, busy: boolean) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean, takeover?: boolean) => Promise<boolean>;
  onFocusNativeApp?: (agentId: string) => void;
  onTransferHandoff?: (fromAgent: string, toAgent: string) => Promise<void>;
  onCopyHandoffPack?: (agentName: string) => Promise<void>;
  keepOpenAgentIds?: string[];
  onToggleWorkerKeepOpen?: (agentId: string, nextKeepOpen: boolean) => Promise<void>;
  onFocusAgent?: (agentId: string) => void;
  activeCenterAgentName?: string | null;
  onOpenAgentChat?: (agent: AgentProfile, dock?: 'center-tab' | 'center-split') => void;
  onOpenConnectModal?: () => void;
  onOpenSettings: () => void;
  onOpenJoinRemote: () => void;
}

const PROVIDER_SHORT: Record<string, string> = {
  codex_app_server: 'Codex App',
  acp_cli: 'ACP',
  codex_cli: 'Codex CLI',
  antigravity_cli: 'Agy CLI',
  claude_cli: 'Claude CLI',
  deepseek_cli: 'DeepSeek CLI',
  openai_api: 'OpenAI',
  gemini_api: 'Gemini',
  custom_cli: 'CLI',
  mock: 'Mock',
};

export const Sidebar: React.FC<SidebarProps> = ({
  width = 232,
  rooms,
  activeRoom,
  roomActivityToneById = {},
  unreadCountByRoom = {},
  agents,
  mcpTelemetry = [],
  agentActivities = [],
  tasks = [],
  serverUrl,
  apiDefaults,
  resolvedDark = false,
  onToggleSidebar,
  onToggleTheme,
  attentionCount = 0,
  onOpenAttention,
  onOpenCommandMenu,
  onSelectRoom,
  onOpenCreateRoom,
  registeredProjects = [],
  projectNames,
  expandedProjectSignal = null,
  onAddProject,
  onRemoveEmptyProject,
  onOpenRoomSettings,
  onHandoffRoom,
  onDeleteRoom,
  onOpenAgentModal,
  onWakeAgent,
  onStopAgent,
  onResetAgentSession,
  onPingMcpAgent,
  onDisconnectMember,
  onCopyAgentPrompt,
  onFocusNativeApp,
  onTransferHandoff,
  onCopyHandoffPack,
  keepOpenAgentIds = [],
  onToggleWorkerKeepOpen,
  onFocusAgent,
  activeCenterAgentName = null,
  onOpenAgentChat,
  onOpenConnectModal,
  onOpenSettings,
  onOpenJoinRemote,
}) => {
  const { t, locale } = useT(navigationMessages);
  const { t: tTools } = useT(toolsMessages);
  const [copiedAgentId, setCopiedAgentId] = useState<string | null>(null);
  const [transferMenu, setTransferMenu] = useState<{
    fromAgent: string;
    top: number;
    left: number;
  } | null>(null);
  const transferMenuRef = useRef<HTMLDivElement>(null);
  const [memberMenu, setMemberMenu] = useState<{
    agentId: string;
    top: number;
    left: number;
    anchorTop: number;
    anchorBottom: number;
    placedUp: boolean;
    measured: boolean;
  } | null>(null);
  const memberMenuRef = useRef<HTMLDivElement>(null);
  const [roomsExpanded, setRoomsExpanded] = useState(true);
  const [membersExpanded, setMembersExpanded] = useState(true);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const membersSectionRef = useRef<HTMLElement>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [customMembersHeight, setCustomMembersHeight] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem('ukihashi:sidebarMembersHeight');
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num >= 84 ? num : null;
    } catch {
      return null;
    }
  });

  const persistMembersHeight = (next: number | null) => {
    setCustomMembersHeight(next);
    try {
      if (next === null) {
        window.localStorage.removeItem('ukihashi:sidebarMembersHeight');
      } else {
        window.localStorage.setItem('ukihashi:sidebarMembersHeight', String(Math.round(next)));
      }
    } catch {
      // ignore storage quota errors
    }
  };

  const resetMembersSplit = () => {
    persistMembersHeight(null);
  };

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const container = splitContainerRef.current;
    const membersEl = membersSectionRef.current;
    if (!container || !membersEl) return;
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = membersEl.getBoundingClientRect().height;
    const containerHeight = container.getBoundingClientRect().height;
    const minH = 84;
    const maxH = Math.max(minH, containerHeight - 96);
    let latestHeight = Math.min(maxH, Math.max(minH, startHeight));

    setDraggingSplit(true);
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      latestHeight = Math.min(maxH, Math.max(minH, startHeight + delta));
      setCustomMembersHeight(latestHeight);
    };
    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setDraggingSplit(false);
      persistMembersHeight(latestHeight);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const handleSplitKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const container = splitContainerRef.current;
    const membersEl = membersSectionRef.current;
    if (!container || !membersEl) return;
    if (e.key === 'Home' || e.key === 'Enter') {
      e.preventDefault();
      resetMembersSplit();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const step = e.shiftKey ? 48 : 24;
    const current = membersEl.getBoundingClientRect().height;
    const maxH = Math.max(84, container.getBoundingClientRect().height - 96);
    const next = Math.min(maxH, Math.max(84, current + (e.key === 'ArrowUp' ? step : -step)));
    persistMembersHeight(next);
  };
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem('ukihashi:collapsedProjects');
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    setTransferMenu(null);
    setMemberMenu(null);
  }, [activeRoom?.id]);

  useEffect(() => {
    if (!memberMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!memberMenuRef.current?.contains(e.target as Node)) {
        setMemberMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMemberMenu(null);
    };
    const onScroll = (e: Event) => {
      if (memberMenuRef.current?.contains(e.target as Node)) return;
      setMemberMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [memberMenu]);

  const openMemberMenuAt = (
    agentId: string,
    anchorX: number,
    anchorTop: number,
    anchorBottom = anchorTop
  ) => {
    setTransferMenu(null);
    const menuWidth = 208;
    const left = Math.max(8, Math.min(anchorX, window.innerWidth - menuWidth - 8));
    setMemberMenu({
      agentId,
      top: anchorBottom,
      left,
      anchorTop,
      anchorBottom,
      placedUp: false,
      measured: false,
    });
  };

  useLayoutEffect(() => {
    if (!memberMenu || memberMenu.measured) return;
    const el = memberMenuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = memberMenu.anchorBottom > memberMenu.anchorTop ? 4 : 2;
    const fitsBelow = memberMenu.anchorBottom + gap + rect.height <= window.innerHeight - 8;
    const fitsAbove = memberMenu.anchorTop - gap - rect.height >= 8;
    const placedUp = !fitsBelow && fitsAbove;
    const top = placedUp
      ? Math.max(8, memberMenu.anchorTop - gap - rect.height)
      : Math.max(8, Math.min(memberMenu.anchorBottom + gap, window.innerHeight - rect.height - 8));
    const left = Math.max(8, Math.min(memberMenu.left, window.innerWidth - rect.width - 8));
    setMemberMenu((curr) =>
      curr && curr.agentId === memberMenu.agentId
        ? { ...curr, top, left, placedUp, measured: true }
        : curr
    );
  }, [memberMenu]);

  useEffect(() => {
    if (!transferMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!transferMenuRef.current?.contains(e.target as Node)) {
        setTransferMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTransferMenu(null);
    };
    const onScroll = () => setTransferMenu(null);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [transferMenu]);

  const toggleProjectCollapsed = (key: string) => {
    setCollapsedProjects((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem('ukihashi:collapsedProjects', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!expandedProjectSignal?.path) return;
    const key = normalizeProjectPath(expandedProjectSignal.path);
    if (!key) return;
    setRoomsExpanded(true);
    setCollapsedProjects((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev, [key]: false };
      try {
        window.localStorage.setItem('ukihashi:collapsedProjects', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [expandedProjectSignal]);

  const projectGroups = React.useMemo(() => {
    const groups = new Map<
      string,
      { key: string; label: string; repoPath: string | null; rooms: Room[] }
    >();
    const unbound: Room[] = [];

    // Include newly registered empty projects first so adding a project displays it right away
    for (const rawProj of registeredProjects) {
      const normalized = normalizeProjectPath(rawProj);
      if (!normalized || groups.has(normalized)) continue;
      const label = getProjectDisplayName(normalized, projectNames);
      groups.set(normalized, {
        key: normalized,
        label,
        repoPath: normalized,
        rooms: [],
      });
    }

    for (const room of rooms) {
      const normalized = room.repoPath ? normalizeProjectPath(room.repoPath) : '';
      if (!normalized) {
        unbound.push(room);
        continue;
      }
      const existing = groups.get(normalized);
      if (existing) {
        existing.rooms.push(room);
      } else {
        const label = getProjectDisplayName(normalized, projectNames);
        groups.set(normalized, {
          key: normalized,
          label,
          repoPath: normalized,
          rooms: [room],
        });
      }
    }
    const list = Array.from(groups.values());
    if (list.length > 0 && unbound.length > 0) {
      list.push({
        key: '__unbound__',
        label: t('sidebarUnboundGroupLabel'),
        repoPath: null,
        rooms: unbound,
      });
    }
    return {
      hasProjects: groups.size > 0,
      projectCount: groups.size,
      list,
    };
  }, [rooms, registeredProjects, projectNames, t]);

  const listeningCount = agents.filter((a) => a.status === 'listening').length;
  const telemetryByName = new Map(
    mcpTelemetry.map((t) => [t.agentName.toLowerCase(), t])
  );
  const activityByAgentId = new Map(agentActivities.map((a) => [a.agentId, a]));

  const currentLeadId =
    activeRoom?.mode === 'coordinator'
      ? (agents.find((a) => a.id === activeRoom.leadAgentId)?.id ??
          agents.find((a) => a.role === 'lead')?.id ??
          null)
      : null;

  const actions = React.useContext(WorkspaceActions);
  const { t: taskLabel } = useT(tasksMessages);
  const triggerCopyPrompt = async (agent: AgentProfile, resumeOnly: boolean) => {
    if (!(await onCopyAgentPrompt?.(agent, resumeOnly))) return;
    setCopiedAgentId(agent.id);
    window.setTimeout(() => {
      setCopiedAgentId((curr) => (curr === agent.id ? null : curr));
    }, 1500);
  };

  const portLabel = serverUrl.replace(/^https?:\/\/127\.0\.0\.1/, '');
  const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac');

  return (
    <aside
      aria-label={t('sidebarAria')}
      style={{ width }}
      className="ukihashi-sidebar-in flex h-full shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] select-none"
    >
      {/* Full-height macOS Titlebar Row (40px, traffic lights live in titlebar-pad) */}
      <div className="drag-region flex h-10 shrink-0 items-center justify-between gap-2 titlebar-pad pr-2">
        <span className="truncate text-[12.5px] font-semibold tracking-tight text-[var(--ag-text)]">
          Ukihashi
        </span>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title={t('sidebarCollapse')}
            aria-expanded="true"
            className="no-drag ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Quick Search Trigger (Tahoe quiet recessed input bar) */}
      {onOpenCommandMenu && (
        <div className="px-2 pb-1 pt-1">
          <button
            type="button"
            onClick={onOpenCommandMenu}
            aria-keyshortcuts="Meta+K Control+K"
            className="ukihashi-press ukihashi-squircle flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs text-[var(--ag-text-secondary)] transition-colors hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] dark:bg-[var(--ag-hover)] dark:hover:bg-[var(--ag-active)]"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5 opacity-80" />
              {t('sidebarSearch')}
            </span>
            <KeyCap>{isMac ? '⌘K' : 'Ctrl K'}</KeyCap>
          </button>
        </div>
      )}

      {onOpenAttention && (
        <button
          type="button"
          aria-label={t('sidebarNeedsYou')}
          onClick={onOpenAttention}
          className="ukihashi-press ukihashi-squircle mx-2 mb-1 flex h-7 shrink-0 items-center gap-2 rounded-md px-2.5 text-xs font-medium text-[var(--ag-text)] transition-colors hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <Inbox size={15} className="opacity-80" />
          <span>{t('sidebarNeedsYou')}</span>
          {attentionCount > 0 && (
            <span className="ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--ag-highlight)] px-1.5 font-mono text-[10.5px] font-semibold tabular-nums leading-none text-[var(--ag-on-highlight)]">
              {attentionCount}
            </span>
          )}
        </button>
      )}

      {/* Adaptive Resizable Split: Projects (flex-1) + Draggable Hairline + Members (auto-fit to bottom) */}
      <div ref={splitContainerRef} className="flex min-h-0 flex-1 flex-col">
      {/* Section 1: Projects & Rooms (fills all available height, no rigid 250px cap) */}
      <section
        aria-label={t('sidebarRoomsSectionAria')}
        className={roomsExpanded ? 'flex min-h-0 flex-1 flex-col pt-2' : 'shrink-0 pt-2'}
      >
        <div className="flex shrink-0 items-center justify-between px-2.5 pb-1">
          <button
            type="button"
            onClick={() => setRoomsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            <ChevronRight
              className={`h-3 w-3 opacity-80 transition-transform duration-150 ${
                roomsExpanded ? 'rotate-90' : ''
              }`}
            />
            {projectGroups.hasProjects || onAddProject
              ? t('sidebarProjectsHeading')
              : t('sidebarRoomsHeading')}
            <span className="text-[10px] tabular-nums">
              {projectGroups.hasProjects ? projectGroups.projectCount : rooms.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!onAddProject) {
                onOpenCreateRoom(null);
                return;
              }
              onAddProject();
            }}
            title={onAddProject ? t('sidebarAddOrImportProject') : t('sidebarNewRoom')}
            aria-label={onAddProject ? t('sidebarNewProjectAria') : t('sidebarNewRoom')}
            className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <Collapsible open={roomsExpanded} className={roomsExpanded ? 'min-h-0 flex-1' : 'shrink-0'}>
        {(() => {
          const renderRoomRow = (room: Room, inProjectGroup: boolean) => {
            const isActive = room.id === activeRoom?.id;
            const tone: RoomActivityTone =
              roomActivityToneById[room.id] ??
              (room.status === 'stopped'
                ? 'stopped'
                : room.status === 'paused'
                  ? 'paused'
                  : 'idle');
            const unreadCount = isActive ? 0 : (unreadCountByRoom[room.id] ?? 0);
            const hasUnread = unreadCount > 0;
            const toneTitle =
              tone === 'attention'
                ? t('sidebarRoomAttentionTitle')
                : tone === 'working'
                  ? t('sidebarRoomWorkingTitle')
                  : tone === 'listening'
                    ? t('sidebarRoomListeningTitle')
                    : tone === 'paused'
                      ? t('sidebarRoomPausedTitle')
                      : tone === 'stopped'
                        ? t('sidebarRoomStoppedTitle')
                        : undefined;
            return (
              <div
                key={room.id}
                data-fluid-item=""
                className={`group relative z-10 flex h-7 items-center gap-0.5 rounded-md pr-1 transition-colors duration-100 ${
                  isActive
                    ? 'bg-[var(--ag-active)] font-semibold text-[var(--ag-text)]'
                    : hasUnread
                      ? 'font-medium text-[var(--ag-text)]'
                      : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectRoom(room.id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={
                    [room.name, toneTitle, room.repoPath].filter(Boolean).join(' · ')
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 pr-1 text-left text-xs"
                >
                  {tone === 'attention' ? (
                    <span title={toneTitle} className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <AttentionPulseDot size="xs" />
                    </span>
                  ) : tone === 'working' ? (
                    <span title={toneTitle} className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <OneLightDot />
                    </span>
                  ) : tone === 'listening' ? (
                    <span title={toneTitle} className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <ListeningRadar size="xs" />
                    </span>
                  ) : tone === 'stopped' ? (
                    <span
                      title={toneTitle}
                      className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500/80" />
                    </span>
                  ) : tone === 'paused' ? (
                    <span
                      title={toneTitle}
                      className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                    >
                      <span className="h-1.5 w-1.5 rounded-full border border-[var(--ag-text-muted)]" />
                    </span>
                  ) : !inProjectGroup && room.repoPath ? (
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  ) : (
                    <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" strokeWidth={1.65} />
                  )}
                  <span className="truncate">{room.name}</span>
                  {hasUnread && (
                    <span
                      title={t('sidebarRoomUnreadTitle', { count: unreadCount })}
                      className="absolute right-2 inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--ag-highlight)] px-1 font-mono text-[10px] font-semibold leading-none tabular-nums text-[var(--ag-on-highlight)] group-hover:hidden group-focus-within:hidden"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
                <div className="pointer-events-none flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                    {onHandoffRoom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onHandoffRoom(room);
                        }}
                        aria-label={t('sidebarHandoffRoomAria', { name: room.name })}
                        title={t('sidebarHandoffRoomTitle')}
                        className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)]"
                      >
                        <ArrowRightLeft className="h-3 w-3" />
                      </button>
                    )}
                    {onOpenRoomSettings && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenRoomSettings(room);
                        }}
                        aria-label={t('sidebarRoomSettingsAria', { name: room.name })}
                        title={t('sidebarRoomSettingsTitle')}
                        className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)]"
                      >
                        <Settings className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRoom(room.id);
                      }}
                      aria-label={t('sidebarDeleteRoomAria', { name: room.name })}
                      title={t('sidebarDeleteRoomTitle')}
                      className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
              </div>
            );
          };

          if (!projectGroups.hasProjects) {
            return (
              <nav className="h-full overflow-y-auto px-2 pb-2.5 [scrollbar-gutter:stable]">
                <FluidHoverList pillClassName="rounded-md" className="space-y-0.5">
                  {rooms.map((room) => renderRoomRow(room, false))}
                </FluidHoverList>
              </nav>
            );
          }

          return (
            <nav className="h-full overflow-y-auto px-2 pb-2.5 [scrollbar-gutter:stable]">
              <FluidHoverList pillClassName="rounded-md" className="space-y-1">
              {projectGroups.list.map((group) => {
                const isCollapsed = Boolean(collapsedProjects[group.key]);
                const hasActiveRoom = group.rooms.some((r) => r.id === activeRoom?.id);
                return (
                  <div key={group.key}>
                    <div
                      data-fluid-item=""
                      className="group/proj relative z-10 flex h-7 items-center justify-between gap-1 rounded-md px-1.5 text-xs transition-colors"
                    >
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleProjectCollapsed(group.key)}
                        title={group.repoPath ?? t('sidebarUnboundGroupTooltip')}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-[var(--ag-text)]"
                      >
                        <ChevronRight
                          className={`h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${
                            isCollapsed ? '' : 'rotate-90'
                          }`}
                        />
                        {group.repoPath && (
                          <FolderGit2
                            className={`h-3 w-3 shrink-0 transition-colors ${
                              hasActiveRoom
                                ? 'text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)]'
                            }`}
                          />
                        )}
                        <span className="truncate">{group.label}</span>
                        <span className="text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                          {group.rooms.length}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-focus-within/proj:opacity-100 group-hover/proj:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCreateRoom(group.repoPath);
                          }}
                          title={
                            group.repoPath
                              ? t('sidebarNewRoomInProject', { project: group.label })
                              : t('sidebarNewUnboundRoom')
                          }
                          aria-label={
                            group.repoPath
                              ? t('sidebarNewRoomInProject', { project: group.label })
                              : t('sidebarNewUnboundRoom')
                          }
                          className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)]"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        {group.repoPath && onRemoveEmptyProject && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveEmptyProject(group.repoPath!);
                            }}
                            title={t('sidebarRemoveEmptyProjectTitle', { project: group.label })}
                            aria-label={t('sidebarRemoveEmptyProjectAria', { project: group.label })}
                            className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <Collapsible open={!isCollapsed}>
                      <div className="ukihashi-branches ml-3 mt-0.5">
                        {group.rooms.length > 0 ? (
                          group.rooms.map((room) => renderRoomRow(room, true))
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenCreateRoom(group.repoPath)}
                            className="flex h-6 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                          >
                            <Plus className="h-3 w-3 shrink-0 opacity-75" />
                            <span className="truncate">{t('sidebarNewRoom')}</span>
                          </button>
                        )}
                      </div>
                    </Collapsible>
                  </div>
                );
              })}
              </FluidHoverList>
            </nav>
          );
        })()}
        </Collapsible>
      </section>

      {/* Quiet Draggable Horizontal Divider (hover-reveal grab pill, double-click to auto-fit) */}
      {roomsExpanded && membersExpanded ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('sidebarResizeSplitAria')}
          title={t('sidebarResizeSplitTitle')}
          tabIndex={0}
          onPointerDown={handleSplitPointerDown}
          onDoubleClick={resetMembersSplit}
          onKeyDown={handleSplitKeyDown}
          className="group/split relative z-20 -my-[4px] flex h-[9px] shrink-0 cursor-row-resize items-center justify-center focus-visible:outline-none"
        >
          <div
            className={`h-px w-full transition-colors duration-100 ${
              draggingSplit
                ? 'bg-[var(--ag-text-muted)]'
                : 'bg-[var(--ag-border)] group-hover/split:bg-[var(--ag-border-strong)] group-focus-visible/split:bg-[var(--ag-focus-ring)]'
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute h-[3px] w-7 rounded-full transition-opacity duration-100 ${
              draggingSplit
                ? 'bg-[var(--ag-text)] opacity-100'
                : 'bg-[var(--ag-text-muted)] opacity-0 group-hover/split:opacity-80 group-focus-visible/split:opacity-90'
            }`}
          />
        </div>
      ) : (
        <div className="h-px shrink-0 bg-[var(--ag-border)]" />
      )}

      {/* Section 2: Members (auto-fits content above footer up to 45%, or uses user-dragged height) */}
      <section
        ref={membersSectionRef}
        aria-label={t('sidebarMembersSectionAria')}
        style={
          membersExpanded && roomsExpanded
            ? customMembersHeight !== null
              ? { height: customMembersHeight, minHeight: 84, maxHeight: 'calc(100% - 96px)' }
              : { maxHeight: '45%' }
            : undefined
        }
        className={`flex min-h-0 flex-col pt-2 ${
          !membersExpanded
            ? 'shrink-0'
            : !roomsExpanded
              ? 'flex-1'
              : 'shrink-0'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between px-2.5 pb-1.5 transition">
          <button
            type="button"
            onClick={() => setMembersExpanded((v) => !v)}
            className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            <ChevronRight
              className={`h-3 w-3 shrink-0 opacity-80 transition-transform duration-150 ${
                membersExpanded ? 'rotate-90' : ''
              }`}
            />
            <span>{t('sidebarMembersHeading')}</span>
            <span className="text-[10px] tabular-nums">{agents.length}</span>
            {listeningCount > 0 && (
              <span className="inline-flex items-center gap-1 truncate text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                <span>·</span>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/85" />
                <span>{t('sidebarMembersOnline', { count: listeningCount })}</span>
              </span>
            )}
          </button>

          {/* Members Section Top-Right Micro Toolbar (fixed width icons, never shifts or wraps) */}
          {activeRoom && (
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => (onOpenConnectModal ? onOpenConnectModal() : onOpenAgentModal())}
                title={t('sidebarAddAgentTitle')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <Collapsible
          open={membersExpanded}
          className={
            !membersExpanded
              ? 'shrink-0'
              : !roomsExpanded || customMembersHeight !== null
                ? 'min-h-0 flex-1'
                : 'min-h-0 shrink'
          }
        >
          <div className="h-full overflow-y-auto px-2 pb-2 [scrollbar-gutter:stable]">
          <FluidHoverList pillClassName="rounded-lg" className="space-y-0.5">
            {(() => {
              const isCoordinatorTree = Boolean(
                activeRoom?.mode === 'coordinator' && currentLeadId
              );
              const leadMember = isCoordinatorTree
                ? agents.find((a) => a.id === currentLeadId) ?? null
                : null;
              const childMembers = leadMember
                ? agents.filter((a) => a.id !== leadMember.id)
                : agents;

              const renderAgentRow = (agent: AgentProfile, nested: boolean) => {
              const isExternal = agent.provider === 'mcp_external';
              const telemetry = isExternal
                ? telemetryByName.get(agent.name.toLowerCase())
                : undefined;
              const activity = activityByAgentId.get(agent.id);
              const isExternalListening = isExternal && agent.status === 'listening';
              const isExternalWorking = isExternal && (agent.status === 'working' || agent.status === 'thinking');
              const isWaitingApproval =
                agent.status === 'waiting_approval' ||
                activity?.phase === 'waiting_user_input' ||
                activity?.phase === 'waiting_permission';
              const isExternalDetached =
                isExternal && !isExternalListening && !isExternalWorking && !isWaitingApproval;
              const isManagedBusy =
                !isExternal && (agent.status === 'working' || agent.status === 'thinking');

              const isLead = currentLeadId === agent.id;
              const isActiveChat = Boolean(
                isCoordinatorTree &&
                  activeCenterAgentName &&
                  activeCenterAgentName.trim().toLowerCase() === agent.name.trim().toLowerCase()
              );
              const copied = copiedAgentId === agent.id;
              const disconnected = agent.memberBinding === 'disconnected';
              const hasSeenBefore = Boolean(agent.memberBinding || agent.existingSession || telemetry || activity || agent.sessionId);
              // An existing conversation can stay connected without entering a wait.
              const canDisconnect = !disconnected && (!isExternalDetached ||
                (agent.existingSession && agent.memberBinding === 'bound'));
              const connectionLabel = t(canDisconnect ? 'sidebarDisconnectAria'
                : hasSeenBefore ? 'sidebarCopyResumePromptAria' : 'sidebarCopyConnectPromptAria',
                { name: agent.name });
              const ConnectionIcon = canDisconnect ? Link2Off : copied ? Check : hasSeenBefore ? Radio : Link2;

              const avatarStatus: AvatarStatusTone =
                isWaitingApproval
                  ? 'approval'
                  : agent.status === 'error'
                    ? 'error'
                    : isExternalWorking || isManagedBusy
                      ? 'working'
                      : isExternalListening
                        ? 'listening'
                        : isExternalDetached
                          ? 'detached'
                          : 'idle';

              const handleRowClick = () => {
                if (isCoordinatorTree && onOpenAgentChat) {
                  onOpenAgentChat(agent, 'center-tab');
                } else {
                  onFocusAgent?.(agent.id);
                }
              };

              const isMenuOpen = memberMenu?.agentId === agent.id;
              const isBusyStatus = isExternalWorking || isManagedBusy;
              const assigned = tasks.find(task=>task.assignedAgentId===agent.id && task.status==='in_progress') ??
                tasks.find(task=>task.assignedAgentId===agent.id && ['review','queued','blocked'].includes(task.status));
              const isStoppedDetached = isExternalDetached && (disconnected || activity?.phase === 'stopped');

              return (
                <div
                  key={agent.id}
                  data-fluid-item=""
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMemberMenuAt(agent.id, e.clientX, e.clientY);
                  }}
                  className={`group/member relative z-10 flex items-center justify-between gap-1 rounded-lg pl-2 pr-1 ${
                    nested ? 'min-h-[42px] py-1' : 'min-h-[46px] py-1.5'
                  } transition-colors duration-100 ${
                    isActiveChat || isMenuOpen
                      ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                      : isBusyStatus
                        ? 'bg-[var(--ag-hover)]'
                        : 'focus-within:bg-[var(--ag-hover)]'
                  }`}
                >
                  {/* Left: Brand Avatar (corner status dot preserved) + clean identity */}
                  <div
                    onClick={handleRowClick}
                    className={`flex min-w-0 flex-1 items-center gap-2 ${
                      (isCoordinatorTree && onOpenAgentChat) || onFocusAgent ? 'cursor-pointer' : ''
                    }`}
                  >
                    <AgentAvatar
                      name={agent.name}
                      provider={agent.provider}
                      command={agent.command}
                      color={agent.color}
                      size={nested ? 19 : 22}
                      dark={resolvedDark}
                      status={avatarStatus}
                      dimmed={isExternalDetached && (!agent.existingSession || disconnected)}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex h-[18px] items-center gap-1">
                        <span
                          className={`truncate text-xs font-medium ${
                            isExternalDetached
                              ? 'text-[var(--ag-text-secondary)]'
                              : 'text-[var(--ag-text)]'
                          }`}
                        >
                          {agent.name}
                        </span>
                        {agent.isRemote && (
                          <Globe className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                        )}
                        {isLead && activeRoom?.mode === 'coordinator' && (
                          <span
                            title={t('sidebarLeadTooltip')}
                            className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded bg-[var(--ag-active)] text-[var(--ag-text-secondary)]"
                          >
                            <ChessKingIcon className="h-3 w-3 shrink-0" />
                          </span>
                        )}
                      </div>

                      <div className="flex h-4 min-w-0 flex-col justify-center">
                        {agent.existingSession && isExternalDetached && !assigned && !isStoppedDetached && (
                          <div className="truncate text-[11px] text-[var(--ag-text-muted)]">
                            {t('sidebarExistingSession')}
                          </div>
                        )}
                        {activeRoom?.status !== 'stopped' && assigned && !isWaitingApproval && !isBusyStatus && !isStoppedDetached && <div className="truncate text-[11px] tabular-nums text-[var(--ag-text-muted)]" title={assigned.title}>
                          {actions?.codes.get(assigned.id)} · {taskLabel(assigned.status==='review'?'statusReview':assigned.status==='blocked'?'statusBlocked':assigned.status==='queued'?'statusQueued':'statusInProgress')}
                        </div>}
                        {(isWaitingApproval || isBusyStatus || (isExternalListening && (!assigned || activeRoom?.status === 'stopped')) || isStoppedDetached) && (
                          <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap text-[11px] text-[var(--ag-text-muted)]">
                            {isWaitingApproval ? (
                              <span className="inline-flex min-w-0 items-center gap-1 text-[var(--ag-text-secondary)]">
                                <span className="truncate font-medium">
                                  {activity?.phase === 'waiting_user_input'
                                    ? t('sidebarStatusWaitingChoice')
                                    : activity?.phase === 'waiting_permission'
                                      ? t('sidebarStatusWaitingPermission')
                                      : t('sidebarStatusWaitingApproval')}
                                </span>
                              </span>
                            ) : isBusyStatus ? (
                              <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--ag-text-secondary)]">
                                <span className="truncate font-medium">
                                  {activity?.phase === 'tool_use' && activity.toolName
                                    ? activity.toolName
                                    : agent.status === 'thinking'
                                      ? t('sidebarStatusThinking')
                                      : t('sidebarStatusWorking')}
                                </span>
                              </span>
                            ) : isExternalListening ? (
                              <span className="inline-flex min-w-0 items-center text-[var(--ag-text-secondary)]">
                                <span className="truncate font-medium">
                                  {t('sidebarStatusListening')}
                                </span>
                              </span>
                            ) : (
                              <span className="shrink-0 text-[var(--ag-text-secondary)]">
                                {t(disconnected ? 'sidebarDisconnected' : 'sidebarStatusEnded')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {(() => {
                        const isCodex = supportsCodexSelection(agent);
                        const isApi = supportsApiModelSelection(agent);
                        if (!isCodex && !isApi) return null;
                        const summary = isCodex
                          ? [
                              agent.model || tTools('cliDefaultLabel'),
                              formatEffortLabel(agent.effort, locale) ||
                                tTools('defaultEffortLabel'),
                            ].join(' · ')
                          : effectiveApiModel(agent, apiDefaults) || tTools('defaultModelLabel');
                        return (
                          <div
                            title={summary}
                            className="mt-0.5 truncate font-mono text-[10px] text-[var(--ag-text-muted)]"
                          >
                            {summary}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <div className={`flex shrink-0 items-center justify-end gap-0.5 ${isExternal && onFocusNativeApp ? 'w-[76px]' : ''}`}>
                    {isExternal && isWaitingApproval && onFocusNativeApp && (
                      <button
                        type="button"
                        onClick={() => onFocusNativeApp(agent.id)}
                        title={t('sidebarFocusNativeAppTitle', {
                          app: activity?.nativeAppName || agent.name,
                        })}
                        aria-label={t('sidebarFocusNativeAppTitle', {
                          app: activity?.nativeAppName || agent.name,
                        })}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}

                    {isExternal && !agent.isRemote && activeRoom?.status !== 'stopped' &&
                      (canDisconnect ? onDisconnectMember : onCopyAgentPrompt) && (
                      <button
                        type="button"
                        key={canDisconnect ? 'disconnect' : 'connect'}
                        title={connectionLabel}
                        aria-label={connectionLabel}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (canDisconnect) {
                            void onDisconnectMember?.(agent, isExternalWorking || isWaitingApproval);
                          } else {
                            void triggerCopyPrompt(agent, hasSeenBefore);
                          }
                        }}
                        className={`pointer-events-none inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-0 transition group-hover/member:pointer-events-auto group-hover/member:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 ${
                          canDisconnect
                            ? 'text-[var(--ag-text-secondary)] hover:bg-red-500/10 hover:text-red-500'
                            : copied ? 'text-emerald-500'
                            : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        <ConnectionIcon aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={t('sidebarMoreActionsAria', { name: agent.name })}
                      aria-expanded={isMenuOpen}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isMenuOpen) {
                          setMemberMenu(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        openMemberMenuAt(agent.id, rect.right - 208, rect.top, rect.bottom);
                      }}
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${
                        isMenuOpen
                          ? 'bg-[var(--ag-active)] text-[var(--ag-text)] opacity-100'
                          : 'text-[var(--ag-text-muted)] opacity-0 hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover/member:opacity-100'
                      }`}
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
              };

              if (leadMember) {
                return (
                  <>
                    {renderAgentRow(leadMember, false)}
                    {childMembers.length > 0 && (
                      <div className="ukihashi-branches ml-[19px] mt-0.5">
                        {childMembers.map((worker) => renderAgentRow(worker, true))}
                      </div>
                    )}
                  </>
                );
              }
              return agents.map((agent) => renderAgentRow(agent, false));
            })()}
          </FluidHoverList>
          </div>
        </Collapsible>
      </section>
      </div>

      {/* Single-Row Quiet Footer (36px, Orca-style) */}
      <div className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--ag-border)] px-2">
        <button
          type="button"
          onClick={onOpenConnectModal}
          title={t('sidebarMcpConnectTitle')}
          className="ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] tabular-nums text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <span className="relative flex h-1.5 w-1.5 items-center justify-center">
            <span className="ukihashi-ping-soft absolute inset-0 rounded-full bg-emerald-500" />
            <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </span>
          {portLabel ? `:${portLabel.replace(/^:/, '')}` : t('sidebarLocalDirect')}
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenJoinRemote}
            title={t('sidebarJoinRemoteTitle')}
            className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Globe className="h-3.5 w-3.5" />
          </button>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={resolvedDark ? t('sidebarSwitchToLight') : t('sidebarSwitchToDark')}
              className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title={t('sidebarSettingsTitle', { shortcut: isMac ? '⌘,' : 'Ctrl+,' })}
            className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {memberMenu &&
        (() => {
          const agent = agents.find((a) => a.id === memberMenu.agentId);
          if (!agent) return null;
          const isExternal = agent.provider === 'mcp_external';
          const telemetry = isExternal
            ? telemetryByName.get(agent.name.toLowerCase())
            : undefined;
          const activity = activityByAgentId.get(agent.id);
          const isExternalListening = isExternal && agent.status === 'listening';
          const isExternalWorking = isExternal && (agent.status === 'working' || agent.status === 'thinking');
          const isExternalDetached = isExternal && !isExternalListening && !isExternalWorking;
          const isManagedBusy =
            !isExternal && (agent.status === 'working' || agent.status === 'thinking');
          const isLead = currentLeadId === agent.id;
          const isCoordinatorTree = Boolean(
            activeRoom?.mode === 'coordinator' && currentLeadId
          );
          const isLegacyBridge = Boolean(telemetry && !telemetry.isLatestBridge);
          const providerLabel =
            agent.provider === 'mcp_external'
              ? t('sidebarProviderExternalWindow')
              : (PROVIDER_SHORT[agent.provider] ?? agent.provider);
          const statusLabel = agent.memberBinding === 'disconnected'
            ? t('sidebarDisconnected')
            : isExternalListening
            ? t('sidebarStatusListening')
            : isExternalWorking || isManagedBusy
              ? activity?.toolName ||
                (agent.status === 'thinking'
                  ? t('sidebarStatusThinking')
                  : t('sidebarStatusWorking'))
              : isExternalDetached && agent.existingSession
                ? t('sidebarExistingSession')
              : isExternalDetached
                ? activity?.phase === 'stopped'
                  ? t('sidebarStatusEnded')
                  : t('sidebarStatusNotListening')
                : agent.status === 'idle'
                  ? t('sidebarStatusDirect')
                  : agent.status === 'error'
                    ? t('sidebarStatusError')
                    : t('sidebarStatusStandby');
          const pinned = keepOpenAgentIds.includes(agent.id);

          return createPortal(
            <div
              ref={memberMenuRef}
              role="menu"
              aria-label={t('sidebarMemberMenuAria', { name: agent.name })}
              style={{
                top: memberMenu.top,
                left: memberMenu.left,
                visibility: memberMenu.measured ? 'visible' : 'hidden',
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className={`${memberMenu.placedUp ? 'ukihashi-ag-menu-up' : 'ukihashi-ag-menu-down'} ukihashi-floating fixed z-50 max-h-[calc(100vh-16px)] w-[208px] overflow-y-auto rounded-xl p-1 text-[12px] text-[var(--ag-text)] select-none`}
            >
              {/* Connection type & status summary header */}
              <div className="px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--ag-text-muted)]">
                  <span className="truncate">
                    {providerLabel} ·{' '}
                    <span
                      className={
                        isExternalListening
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[var(--ag-text-secondary)]'
                      }
                    >
                      {statusLabel}
                    </span>
                  </span>
                  {isLegacyBridge &&
                    (onOpenConnectModal ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMemberMenu(null);
                          onOpenConnectModal();
                        }}
                        className="shrink-0 rounded px-1 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        {t('sidebarLegacyReconfigure')}
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] text-[var(--ag-text-secondary)]">
                        {t('sidebarLegacyBadge')}
                      </span>
                    ))}
                </div>
                {agent.branchName && (
                  <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--ag-text-muted)] opacity-80">
                    {agent.branchName}
                  </div>
                )}
              </div>

              <div className="my-1 h-px bg-[var(--ag-border)]" />

              {agent.existingSession && agent.memberBinding !== 'disconnected' && isExternalDetached && activeRoom?.status !== 'stopped' && onCopyAgentPrompt && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onCopyAgentPrompt(agent, true);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarReconnectExisting')}</span>
                </button>
              )}
              {isExternal && !agent.isRemote && activeRoom?.status !== 'stopped' && onCopyAgentPrompt && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onCopyAgentPrompt(agent, true, true);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarCopyTakeover')}</span>
                </button>
              )}

              {isExternalListening && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onWakeAgent(agent.id);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarWakeAgent', { name: agent.name })}</span>
                </button>
              )}

              {isExternalListening && onPingMcpAgent && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onPingMcpAgent(agent.id);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Activity className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarPingAgent')}</span>
                </button>
              )}

              {!isExternal && isManagedBusy && onStopAgent && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onStopAgent(agent.id);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-red-500 transition hover:bg-red-500/10"
                >
                  <Square className="h-3 w-3 shrink-0 fill-current" />
                  <span className="truncate">{t('sidebarStopRunning')}</span>
                </button>
              )}

              {!isExternal && !isManagedBusy && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onWakeAgent(agent.id);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarRunNow')}</span>
                </button>
              )}

              {!isExternal && !isManagedBusy && agent.sessionId && onResetAgentSession && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onResetAgentSession(agent.id);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarResetSession')}</span>
                </button>
              )}

              {isCoordinatorTree && !isLead && onOpenAgentChat && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    onOpenAgentChat(agent, 'center-split');
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Columns2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">{t('sidebarOpenChatSplit')}</span>
                </button>
              )}

              {!isExternal && !isLead && onToggleWorkerKeepOpen && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMemberMenu(null);
                    void onToggleWorkerKeepOpen(agent.id, !pinned);
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate">
                    {pinned ? t('sidebarUnpinKeepOpen') : t('sidebarPinKeepOpen')}
                  </span>
                </button>
              )}

              {!isLead && (onTransferHandoff || onCopyHandoffPack) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const anchorTop = memberMenu.top;
                    const anchorLeft = memberMenu.left;
                    setMemberMenu(null);
                    if (!onTransferHandoff && onCopyHandoffPack) {
                      void onCopyHandoffPack(agent.name);
                      return;
                    }
                    const menuWidth = 212;
                    const estimatedHeight = Math.min(
                      260,
                      72 + Math.max(1, agents.length - 1) * 32
                    );
                    const top =
                      anchorTop + estimatedHeight > window.innerHeight
                        ? Math.max(8, window.innerHeight - estimatedHeight - 8)
                        : anchorTop;
                    const left = Math.max(
                      8,
                      Math.min(anchorLeft, window.innerWidth - menuWidth - 8)
                    );
                    setTransferMenu({ fromAgent: agent.name, top, left });
                  }}
                  className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                    <span className="truncate">{t('sidebarTransferTask')}</span>
                  </span>
                  {onTransferHandoff && (
                    <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)] opacity-70" />
                  )}
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMemberMenu(null);
                  onOpenAgentModal(agent);
                }}
                className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
              >
                <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <span className="truncate">{t('sidebarConfigureMember')}</span>
              </button>
            </div>,
            document.body
          );
        })()}

      {transferMenu &&
        createPortal(
          <div
            ref={transferMenuRef}
            style={{ top: transferMenu.top, left: transferMenu.left }}
            onMouseDown={(e) => e.stopPropagation()}
            className="ukihashi-popover ukihashi-floating fixed z-50 w-[212px] rounded-lg p-1 text-[12px] text-[var(--ag-text)]"
          >
            <div className="px-2 py-1 text-[10px] font-medium text-[var(--ag-text-muted)]">
              {t('sidebarTransferHeader', { name: transferMenu.fromAgent })}
            </div>
            {(() => {
              const targets = agents.filter(
                (a) => a.name.toLowerCase() !== transferMenu.fromAgent.toLowerCase()
              );
              if (targets.length === 0) {
                return (
                  <div className="px-2 py-1.5 text-[11px] text-[var(--ag-text-muted)]">
                    {t('sidebarNoOtherMembers')}
                  </div>
                );
              }
              return (
                <div className="max-h-44 overflow-y-auto">
                  {targets.map((target) => {
                    const isExt = target.provider === 'mcp_external';
                    const isOnline =
                      !isExt ||
                      target.status === 'listening' ||
                      target.status === 'working' ||
                      target.status === 'thinking';
                    const statusLabel = !isExt
                      ? t('sidebarStatusDirect')
                      : isOnline
                        ? t('sidebarStatusOnline')
                        : t('sidebarStatusOffline');
                    return (
                      <button
                        key={target.id}
                        type="button"
                        onClick={() => {
                          const from = transferMenu.fromAgent;
                          setTransferMenu(null);
                          void onTransferHandoff?.(from, target.name);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition hover:bg-[var(--ag-hover)]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <AgentAvatar
                            name={target.name}
                            provider={target.provider}
                            command={target.command}
                            color={target.color}
                            size={16}
                            dark={resolvedDark}
                          />
                          <span className="truncate">{target.name}</span>
                        </span>
                        <span
                          className={`shrink-0 text-[10px] ${
                            isExt && isOnline
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[var(--ag-text-muted)]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            {onCopyHandoffPack && (
              <>
                <div className="my-1 h-px bg-[var(--ag-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    const from = transferMenu.fromAgent;
                    setTransferMenu(null);
                    void onCopyHandoffPack(from);
                  }}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <Copy className="h-3 w-3 shrink-0 opacity-75" />
                  <span>{t('sidebarCopyHandoffPack')}</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}

    </aside>
  );
};
