import { WorkspaceActions } from './Workspace';
import { tasksMessages } from '../i18n/messages/tasks';
import React, { useEffect, useRef, useState } from 'react';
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
  Folder,
  FolderOpen,
  Globe,
  Moon,
  Link2,
  Link2Off,
  MoreHorizontal,
  Radio,
  Pencil,
  Pin,
  Play,
  Plus,
  RotateCcw,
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
} from './MotionPrimitives';
import { TahoeMenu, type TahoeMenuEntry } from './TahoeMenu';
import { FluidHoverList, OneLightDot } from './TahoePrimitives';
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

const SidebarInner: React.FC<SidebarProps> = ({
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
  const copiedTimerRef = useRef<number | null>(null);
  const [transferMenu, setTransferMenu] = useState<{
    fromAgent: string;
    top: number;
    left: number;
    placedUp: boolean;
  } | null>(null);
  const lastTransferMenuRef = useRef<typeof transferMenu>(null);
  if (transferMenu) lastTransferMenuRef.current = transferMenu;
  const transferMenuTriggerRef = useRef<HTMLElement | null>(null);

  const [memberMenu, setMemberMenu] = useState<{
    agentId: string;
    top: number;
    left: number;
    anchorTop: number;
    anchorBottom: number;
    placedUp: boolean;
  } | null>(null);
  const lastMemberMenuRef = useRef<typeof memberMenu>(null);
  if (memberMenu) lastMemberMenuRef.current = memberMenu;
  const memberMenuTriggerRef = useRef<HTMLElement | null>(null);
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

  const roomsScrollRef = useRef<HTMLElement | null>(null);
  const membersScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncFade = (el: HTMLElement | null) => {
      if (!el) return;
      const top = el.scrollTop > 2;
      const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
      el.dataset.fadeTop = top ? 'true' : 'false';
      el.dataset.fadeBottom = bottom ? 'true' : 'false';
    };

    const attach = (el: HTMLElement | null) => {
      if (!el) return () => {};
      let raf: number | null = null;
      const schedule = () => {
        if (raf !== null) return;
        raf = window.requestAnimationFrame(() => {
          raf = null;
          syncFade(el);
        });
      };
      syncFade(el);
      el.addEventListener('scroll', schedule, { passive: true });
      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(schedule);
        observer.observe(el);
        if (el.firstElementChild) observer.observe(el.firstElementChild);
      }
      return () => {
        el.removeEventListener('scroll', schedule);
        observer?.disconnect();
        if (raf !== null) window.cancelAnimationFrame(raf);
      };
    };

    const detachRooms = attach(roomsScrollRef.current);
    const detachMembers = attach(membersScrollRef.current);
    return () => {
      detachRooms();
      detachMembers();
    };
  }, [
    rooms.length,
    agents.length,
    roomsExpanded,
    membersExpanded,
    collapsedProjects,
    customMembersHeight,
    activeRoom?.id,
  ]);

  useEffect(() => {
    lastTransferMenuRef.current = null;
    lastMemberMenuRef.current = null;
    setTransferMenu(null);
    setMemberMenu(null);
  }, [activeRoom?.id]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const openMemberMenuAt = (
    agentId: string,
    anchorX: number,
    anchorTop: number,
    anchorBottom = anchorTop,
    triggerEl?: HTMLElement | null
  ) => {
    lastTransferMenuRef.current = null;
    setTransferMenu(null);
    memberMenuTriggerRef.current = triggerEl ?? null;
    const menuWidth = 208;
    const left = Math.max(8, Math.min(anchorX, window.innerWidth - menuWidth - 8));
    const gap = anchorBottom > anchorTop ? 4 : 2;
    const estimatedHeight = 280;
    const fitsBelow = anchorBottom + gap + estimatedHeight <= window.innerHeight - 8;
    const fitsAbove = anchorTop - gap - estimatedHeight >= 8;
    const placedUp = !fitsBelow && fitsAbove;
    const top = placedUp
      ? Math.max(8, anchorTop - gap)
      : Math.max(8, Math.min(anchorBottom + gap, window.innerHeight - 8));
    setMemberMenu({
      agentId,
      top,
      left,
      anchorTop,
      anchorBottom,
      placedUp,
    });
  };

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
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setCopiedAgentId((curr) => (curr === agent.id ? null : curr));
    }, 1500);
  };

  const portLabel = serverUrl.replace(/^https?:\/\/127\.0\.0\.1/, '');
  const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac');

  return (
    <aside
      aria-label={t('sidebarAria')}
      style={{ width }}
      className="ukihashi-sidebar-in flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-[var(--ag-surface)] select-none"
    >
      {/* Full-height macOS Titlebar Row (40px, non-draggable under TitlebarNavControls so macOS drag never steals clicks) */}
      <div aria-hidden="true" className="flex h-10 shrink-0">
        <div className="titlebar-nav-zone no-drag h-full shrink-0" />
        <div className="drag-region h-full min-w-0 flex-1" />
      </div>

      {onOpenAttention && (
        <button
          type="button"
          aria-label={t('sidebarNeedsYou')}
          onClick={onOpenAttention}
          className="ukihashi-press ukihashi-squircle mx-2 mb-1 mt-1 flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] font-medium text-[var(--ag-text)] transition-colors hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <Inbox size={15} className="opacity-80" />
          <span>{t('sidebarNeedsYou')}</span>
          {attentionCount > 0 && (
            <span className="ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--ag-highlight)] px-1.5 font-mono text-[10px] font-semibold tabular-nums leading-none text-[var(--ag-on-highlight)]">
              {attentionCount}
            </span>
          )}
        </button>
      )}

      {/* Adaptive Resizable Split: Projects (flex-1) + Invisible Draggable Gap + Members (auto-fit to bottom) */}
      <div ref={splitContainerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Section 1: Projects & Rooms (fills all available height, no rigid 250px cap) */}
      <section
        aria-label={t('sidebarRoomsSectionAria')}
        className={roomsExpanded ? 'flex min-h-0 flex-1 flex-col pt-2' : 'shrink-0 pt-2'}
      >
        <div className="flex shrink-0 items-center justify-between px-2.5 pb-1">
          <button
            type="button"
            onClick={() => setRoomsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            <ChevronRight
              className={`h-3 w-3 opacity-80 transition-transform duration-150 ${
                roomsExpanded ? 'rotate-90' : ''
              }`}
            />
            {projectGroups.hasProjects || onAddProject
              ? t('sidebarProjectsHeading')
              : t('sidebarRoomsHeading')}
            <span className="text-[11px] tabular-nums">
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

        {roomsExpanded && (() => {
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
                className={`group relative z-10 flex h-[30px] items-center rounded-md pr-1 transition-colors duration-100 ${
                  isActive
                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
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
                  className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 pr-1 text-left text-[13px] leading-5"
                >
                  <span className="truncate">{room.name}</span>
                </button>
                {!hasUnread && tone !== 'idle' && (
                  <span
                    title={toneTitle}
                    className="pointer-events-none mr-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center group-hover:hidden group-has-[:focus-visible]:hidden"
                  >
                    {tone === 'attention' ? (
                      <AttentionPulseDot size="xs" />
                    ) : tone === 'working' ? (
                      <OneLightDot />
                    ) : tone === 'listening' ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-success-text)]" />
                    ) : tone === 'stopped' ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-danger-text)]" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full border border-[var(--ag-text-muted)]" />
                    )}
                  </span>
                )}
                {hasUnread && (
                  <span
                    title={t('sidebarRoomUnreadTitle', { count: unreadCount })}
                    className="pointer-events-none mr-1 inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--ag-highlight)] px-1 font-mono text-[10px] font-semibold leading-none tabular-nums text-[var(--ag-on-highlight)] group-hover:hidden group-has-[:focus-visible]:hidden"
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
                <div className="hidden shrink-0 items-center gap-0.5 group-has-[:focus-visible]:flex group-hover:flex">
                  {onHandoffRoom && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onHandoffRoom(room);
                      }}
                      aria-label={t('sidebarHandoffRoomAria', { name: room.name })}
                      title={t('sidebarHandoffRoomTitle')}
                      className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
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
                      className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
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
                    className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-danger-bg)] hover:text-[var(--ag-danger-text)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          };

          if (!projectGroups.hasProjects) {
            return (
              <nav
                ref={roomsScrollRef}
                className="ukihashi-scroll-fade min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 [scrollbar-gutter:stable]"
              >
                <FluidHoverList pillClassName="rounded-md" className="space-y-0.5">
                  {rooms.map((room) => renderRoomRow(room, false))}
                </FluidHoverList>
              </nav>
            );
          }

          return (
            <nav
              ref={roomsScrollRef}
              className="ukihashi-scroll-fade min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 [scrollbar-gutter:stable]"
            >
              <FluidHoverList pillClassName="rounded-md" className="space-y-1">
              {projectGroups.list.map((group) => {
                const isCollapsed = Boolean(collapsedProjects[group.key]);
                const hasActiveRoom = group.rooms.some((r) => r.id === activeRoom?.id);
                return (
                  <div key={group.key}>
                    <div
                      data-fluid-item=""
                      className="group/proj relative z-10 flex h-[30px] items-center justify-between gap-1 rounded-md px-1.5 text-[13px] transition-colors"
                    >
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleProjectCollapsed(group.key)}
                        title={group.repoPath ?? t('sidebarUnboundGroupTooltip')}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left font-medium text-[var(--ag-text-secondary)] transition-colors hover:text-[var(--ag-text)]"
                      >
                        {isCollapsed ? (
                          <Folder
                            className={`h-[15px] w-[15px] shrink-0 transition-colors ${
                              hasActiveRoom
                                ? 'text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)]'
                            }`}
                            strokeWidth={1.65}
                          />
                        ) : (
                          <FolderOpen
                            className={`h-[15px] w-[15px] shrink-0 transition-colors ${
                              hasActiveRoom
                                ? 'text-[var(--ag-text)]'
                                : 'text-[var(--ag-text-muted)]'
                            }`}
                            strokeWidth={1.65}
                          />
                        )}
                        <span className={`truncate ${hasActiveRoom ? 'text-[var(--ag-text)]' : ''}`}>
                          {group.label}
                        </span>
                      </button>
                      <div className="hidden shrink-0 items-center gap-0.5 group-has-[:focus-visible]/proj:flex group-hover/proj:flex">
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
                          className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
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
                            className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-danger-bg)] hover:text-[var(--ag-danger-text)]"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <Collapsible open={!isCollapsed}>
                      <div className="mt-0.5 space-y-0.5 pl-[21px]">
                        {group.rooms.length > 0 ? (
                          group.rooms.map((room) => renderRoomRow(room, true))
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenCreateRoom(group.repoPath)}
                            className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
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
      </section>

      {/* Borderless Draggable Horizontal Splitter (invisible at rest; reveals subtle grab pill on hover/drag) */}
      {roomsExpanded && membersExpanded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('sidebarResizeSplitAria')}
          title={t('sidebarResizeSplitTitle')}
          tabIndex={0}
          onPointerDown={handleSplitPointerDown}
          onDoubleClick={resetMembersSplit}
          onKeyDown={handleSplitKeyDown}
          className="group/split relative z-20 -my-[3px] flex h-[8px] shrink-0 cursor-row-resize items-center justify-center focus-visible:outline-none"
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none h-[3px] w-7 rounded-full transition-opacity duration-100 ${
              draggingSplit
                ? 'bg-[var(--ag-text)] opacity-100'
                : 'bg-[var(--ag-text-muted)] opacity-0 group-hover/split:opacity-65 group-focus-visible/split:opacity-85'
            }`}
          />
        </div>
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
            className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-xs font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            <ChevronRight
              className={`h-3 w-3 shrink-0 opacity-80 transition-transform duration-150 ${
                membersExpanded ? 'rotate-90' : ''
              }`}
            />
            <span>{t('sidebarMembersHeading')}</span>
            <span className="text-[11px] tabular-nums">{agents.length}</span>
            {listeningCount > 0 && (
              <span className="inline-flex items-center gap-1 truncate text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                <span>·</span>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-success-text)]" />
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

        {membersExpanded && (
          <div
            ref={membersScrollRef}
            className="ukihashi-scroll-fade min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 [scrollbar-gutter:stable]"
          >
          <FluidHoverList pillClassName="rounded-md" className="space-y-0.5">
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

              const isCodexModel = supportsCodexSelection(agent);
              const isApiModel = supportsApiModelSelection(agent);
              const modelSummary = isCodexModel
                ? [
                    agent.model || tTools('cliDefaultLabel'),
                    formatEffortLabel(agent.effort, locale) || tTools('defaultEffortLabel'),
                  ].join(' · ')
                : isApiModel
                  ? effectiveApiModel(agent, apiDefaults) || tTools('defaultModelLabel')
                  : null;

              const statusText = isWaitingApproval
                ? activity?.phase === 'waiting_user_input'
                  ? t('sidebarStatusWaitingChoice')
                  : activity?.phase === 'waiting_permission'
                    ? t('sidebarStatusWaitingPermission')
                    : t('sidebarStatusWaitingApproval')
                : isBusyStatus
                  ? activity?.phase === 'tool_use' && activity.toolName
                    ? activity.toolName
                    : agent.status === 'thinking'
                      ? t('sidebarStatusThinking')
                      : t('sidebarStatusWorking')
                  : isExternalListening && (!assigned || activeRoom?.status === 'stopped')
                    ? t('sidebarStatusListening')
                    : isStoppedDetached
                      ? t(disconnected ? 'sidebarDisconnected' : 'sidebarStatusEnded')
                      : activeRoom?.status !== 'stopped' && assigned
                        ? `${actions?.codes.get(assigned.id) ?? ''} · ${taskLabel(
                            assigned.status === 'review'
                              ? 'statusReview'
                              : assigned.status === 'blocked'
                                ? 'statusBlocked'
                                : assigned.status === 'queued'
                                  ? 'statusQueued'
                                  : 'statusInProgress'
                          )}`
                        : agent.existingSession && isExternalDetached
                          ? t('sidebarExistingSession')
                          : null;

              const hasSecondaryActions =
                (isExternal && isWaitingApproval && Boolean(onFocusNativeApp)) ||
                (isExternal &&
                  !agent.isRemote &&
                  activeRoom?.status !== 'stopped' &&
                  Boolean(canDisconnect ? onDisconnectMember : onCopyAgentPrompt));
              const forceShowActions =
                isMenuOpen || (isExternal && isWaitingApproval && Boolean(onFocusNativeApp));
              const compactMeta = statusText ?? modelSummary;
              const fullMetaTitle = [statusText, modelSummary].filter(Boolean).join(' · ');

              return (
                <div
                  key={agent.id}
                  data-fluid-item=""
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMemberMenuAt(agent.id, e.clientX, e.clientY, e.clientY, e.currentTarget);
                  }}
                  className={`group/member relative z-10 flex h-8 items-center gap-1 rounded-md px-2 transition-colors duration-100 ${
                    isActiveChat || isMenuOpen
                      ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                      : isBusyStatus
                        ? 'bg-[var(--ag-hover)]'
                        : ''
                  }`}
                >
                  {/* Left: Brand Avatar (corner status dot preserved) + Name + right-aligned compact status/model */}
                  <button
                    type="button"
                    onClick={handleRowClick}
                    title={fullMetaTitle ? `${agent.name} · ${fullMetaTitle}` : agent.name}
                    className={`flex h-full min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ag-focus-ring)] ${
                      (isCoordinatorTree && onOpenAgentChat) || onFocusAgent ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <AgentAvatar
                      name={agent.name}
                      provider={agent.provider}
                      command={agent.command}
                      color={agent.color}
                      size={18}
                      dark={resolvedDark}
                      status={avatarStatus}
                      dimmed={isExternalDetached && (!agent.existingSession || disconnected)}
                    />

                    <span
                      className={`min-w-0 shrink truncate text-[13px] font-medium leading-5 ${
                        isExternalDetached
                          ? 'text-[var(--ag-text-secondary)]'
                          : 'text-[var(--ag-text)]'
                      }`}
                    >
                      {agent.name}
                    </span>

                    {agent.isRemote && (
                      <Globe className="h-3 w-3 shrink-0 text-[var(--ag-success-text)]" />
                    )}
                    {isLead && activeRoom?.mode === 'coordinator' && (
                      <span
                        title={t('sidebarLeadTooltip')}
                        className="inline-flex shrink-0 items-center text-[var(--ag-text-muted)]"
                      >
                        <ChessKingIcon className="h-3 w-3 shrink-0" />
                      </span>
                    )}

                    {compactMeta && (
                      <span
                        title={fullMetaTitle}
                        className={`ml-auto min-w-0 max-w-[52%] truncate text-right leading-4 ${
                          forceShowActions
                            ? 'hidden'
                            : 'group-hover/member:hidden group-has-[:focus-visible]/member:hidden'
                        } ${
                          statusText
                            ? isWaitingApproval || isBusyStatus || isExternalListening
                              ? 'text-[11px] font-medium text-[var(--ag-text-secondary)]'
                              : isStoppedDetached
                                ? 'text-[11px] text-[var(--ag-text-muted)]'
                                : 'text-[11px] tabular-nums text-[var(--ag-text-muted)]'
                            : 'font-mono text-[10px] text-[var(--ag-text-muted)]'
                        }`}
                      >
                        {compactMeta}
                      </span>
                    )}
                  </button>

                  {/* Right actions: replace right-aligned meta cleanly on hover / keyboard focus / menu-open */}
                  <div
                    className={`flex shrink-0 items-center justify-end gap-0.5 ${
                      forceShowActions
                        ? 'w-auto opacity-100'
                        : 'w-0 overflow-hidden opacity-0 group-has-[:focus-visible]/member:w-auto group-has-[:focus-visible]/member:overflow-visible group-has-[:focus-visible]/member:opacity-100 group-hover/member:w-auto group-hover/member:overflow-visible group-hover/member:opacity-100'
                    }`}
                  >
                    {hasSecondaryActions && (
                      <>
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
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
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
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${
                              canDisconnect
                                ? 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-danger-bg)] hover:text-[var(--ag-danger-text)]'
                                : copied ? 'text-[var(--ag-success-text)]'
                                : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]'
                            }`}
                          >
                            <ConnectionIcon aria-hidden="true" className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      aria-label={t('sidebarMoreActionsAria', { name: agent.name })}
                      aria-expanded={isMenuOpen}
                      aria-haspopup="menu"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isMenuOpen) {
                          setMemberMenu(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        openMemberMenuAt(
                          agent.id,
                          rect.right - 208,
                          rect.top,
                          rect.bottom,
                          e.currentTarget
                        );
                      }}
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${
                        isMenuOpen
                          ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                          : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]'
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
                    {childMembers.map((worker) => renderAgentRow(worker, false))}
                  </>
                );
              }
              return agents.map((agent) => renderAgentRow(agent, false));
            })()}
          </FluidHoverList>
          </div>
        )}
      </section>
      </div>

      {/* Single-Row Quiet Footer (36px, borderless Codex-style) */}
      <div className="flex h-9 shrink-0 items-center justify-between px-2">
        <button
          type="button"
          onClick={onOpenConnectModal}
          title={t('sidebarMcpConnectTitle')}
          className="ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] tabular-nums text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-success-text)]"
          />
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

      {(() => {
        const activeMemberMenu = memberMenu ?? lastMemberMenuRef.current;
        if (!activeMemberMenu || typeof document === 'undefined') return null;
        const agent = agents.find((a) => a.id === activeMemberMenu.agentId);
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

        const menuItems: TahoeMenuEntry[] = [];
        if (
          agent.existingSession &&
          agent.memberBinding !== 'disconnected' &&
          isExternalDetached &&
          activeRoom?.status !== 'stopped' &&
          onCopyAgentPrompt
        ) {
          menuItems.push({
            id: 'reconnect-existing',
            label: t('sidebarReconnectExisting'),
            icon: <Copy className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onCopyAgentPrompt(agent, true);
            },
          });
        }
        if (isExternal && !agent.isRemote && activeRoom?.status !== 'stopped' && onCopyAgentPrompt) {
          menuItems.push({
            id: 'copy-takeover',
            label: t('sidebarCopyTakeover'),
            icon: <RotateCcw className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onCopyAgentPrompt(agent, true, true);
            },
          });
        }
        if (isExternalListening) {
          menuItems.push({
            id: 'wake-external',
            label: t('sidebarWakeAgent', { name: agent.name }),
            icon: <Play className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onWakeAgent(agent.id);
            },
          });
        }
        if (isExternalListening && onPingMcpAgent) {
          menuItems.push({
            id: 'ping-mcp',
            label: t('sidebarPingAgent'),
            icon: <Activity className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onPingMcpAgent(agent.id);
            },
          });
        }
        if (!isExternal && isManagedBusy && onStopAgent) {
          menuItems.push({
            id: 'stop-running',
            label: t('sidebarStopRunning'),
            icon: <Square className="h-3 w-3 fill-current" />,
            tone: 'danger',
            onSelect: () => {
              void onStopAgent(agent.id);
            },
          });
        }
        if (!isExternal && !isManagedBusy) {
          menuItems.push({
            id: 'run-now',
            label: t('sidebarRunNow'),
            icon: <Play className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onWakeAgent(agent.id);
            },
          });
        }
        if (!isExternal && !isManagedBusy && agent.sessionId && onResetAgentSession) {
          menuItems.push({
            id: 'reset-session',
            label: t('sidebarResetSession'),
            icon: <RotateCcw className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onResetAgentSession(agent.id);
            },
          });
        }
        if (isCoordinatorTree && !isLead && onOpenAgentChat) {
          menuItems.push({
            id: 'open-chat-split',
            label: t('sidebarOpenChatSplit'),
            icon: <Columns2 className="h-3.5 w-3.5" />,
            onSelect: () => {
              onOpenAgentChat(agent, 'center-split');
            },
          });
        }
        if (!isExternal && !isLead && onToggleWorkerKeepOpen) {
          menuItems.push({
            id: 'toggle-keep-open',
            label: pinned ? t('sidebarUnpinKeepOpen') : t('sidebarPinKeepOpen'),
            icon: <Pin className="h-3.5 w-3.5" />,
            onSelect: () => {
              void onToggleWorkerKeepOpen(agent.id, !pinned);
            },
          });
        }
        if (!isLead && (onTransferHandoff || onCopyHandoffPack)) {
          menuItems.push({
            id: 'transfer-task',
            label: t('sidebarTransferTask'),
            icon: <ArrowRightLeft className="h-3.5 w-3.5" />,
            trailing: onTransferHandoff ? (
              <ChevronRight className="h-3 w-3 text-[var(--ag-text-muted)] opacity-70" />
            ) : undefined,
            onSelect: () => {
              if (!onTransferHandoff && onCopyHandoffPack) {
                void onCopyHandoffPack(agent.name);
                return;
              }
              transferMenuTriggerRef.current = memberMenuTriggerRef.current;
              lastMemberMenuRef.current = null;
              const menuWidth = 212;
              const estimatedHeight = Math.min(260, 72 + Math.max(1, agents.length - 1) * 32);
              const fitsBelow =
                activeMemberMenu.anchorBottom + 4 + estimatedHeight <= window.innerHeight - 8;
              const fitsAbove = activeMemberMenu.anchorTop - 4 - estimatedHeight >= 8;
              const placedUp = !fitsBelow && fitsAbove;
              const top = placedUp
                ? Math.max(8, activeMemberMenu.anchorTop - 4)
                : Math.max(8, Math.min(activeMemberMenu.anchorBottom + 4, window.innerHeight - 8));
              const left = Math.max(
                8,
                Math.min(activeMemberMenu.left, window.innerWidth - menuWidth - 8)
              );
              setTransferMenu({ fromAgent: agent.name, top, left, placedUp });
            },
          });
        }
        menuItems.push({
          id: 'configure-member',
          label: t('sidebarConfigureMember'),
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => {
            onOpenAgentModal(agent);
          },
        });

        const header = (
          <>
            <div className="px-2.5 py-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ag-text-muted)]">
                <span className="truncate">
                  {providerLabel} ·{' '}
                  <span
                    className={
                      isExternalListening
                        ? 'text-[var(--ag-success-text)]'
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
          </>
        );

        return createPortal(
          <div
            style={{ top: activeMemberMenu.top, left: activeMemberMenu.left }}
            className="fixed z-50 h-0 w-0 select-none"
          >
            <TahoeMenu
              open={Boolean(memberMenu)}
              onClose={() => setMemberMenu(null)}
              items={menuItems}
              header={header}
              triggerRef={memberMenuTriggerRef}
              ariaLabel={t('sidebarMemberMenuAria', { name: agent.name })}
              align="left"
              side={activeMemberMenu.placedUp ? 'top' : 'bottom'}
              widthClassName="w-[208px]"
              maxHeightClassName="max-h-[calc(100vh-16px)]"
              className="!mb-0 !mt-0"
            />
          </div>,
          document.body
        );
      })()}

      {(() => {
        const activeTransferMenu = transferMenu ?? lastTransferMenuRef.current;
        if (!activeTransferMenu || typeof document === 'undefined') return null;

        const targets = agents.filter(
          (a) => a.name.toLowerCase() !== activeTransferMenu.fromAgent.toLowerCase()
        );
        const transferItems: TahoeMenuEntry[] = [
          {
            type: 'label',
            id: 'transfer-header',
            label: t('sidebarTransferHeader', { name: activeTransferMenu.fromAgent }),
          },
        ];

        if (targets.length === 0) {
          transferItems.push({
            type: 'label',
            id: 'transfer-empty',
            label: t('sidebarNoOtherMembers'),
          });
        } else {
          for (const target of targets) {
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
            transferItems.push({
              id: `transfer:${target.id}`,
              label: target.name,
              icon: (
                <AgentAvatar
                  name={target.name}
                  provider={target.provider}
                  command={target.command}
                  color={target.color}
                  size={16}
                  dark={resolvedDark}
                />
              ),
              trailing: (
                <span
                  className={`shrink-0 text-[10px] ${
                    isExt && isOnline
                      ? 'text-[var(--ag-success-text)]'
                      : 'text-[var(--ag-text-muted)]'
                  }`}
                >
                  {statusLabel}
                </span>
              ),
              onSelect: () => {
                const from = activeTransferMenu.fromAgent;
                void onTransferHandoff?.(from, target.name);
              },
            });
          }
        }

        if (onCopyHandoffPack) {
          transferItems.push({ type: 'separator', id: 'sep-handoff-pack' });
          transferItems.push({
            id: 'copy-handoff-pack',
            label: t('sidebarCopyHandoffPack'),
            icon: <Copy className="h-3.5 w-3.5" />,
            onSelect: () => {
              const from = activeTransferMenu.fromAgent;
              void onCopyHandoffPack(from);
            },
          });
        }

        return createPortal(
          <div
            style={{ top: activeTransferMenu.top, left: activeTransferMenu.left }}
            className="fixed z-50 h-0 w-0 select-none"
          >
            <TahoeMenu
              open={Boolean(transferMenu)}
              onClose={() => setTransferMenu(null)}
              items={transferItems}
              triggerRef={transferMenuTriggerRef}
              ariaLabel={t('sidebarTransferHeader', { name: activeTransferMenu.fromAgent })}
              align="left"
              side={activeTransferMenu.placedUp ? 'top' : 'bottom'}
              widthClassName="w-[212px]"
              maxHeightClassName="max-h-[240px]"
              className="!mb-0 !mt-0"
            />
          </div>,
          document.body
        );
      })()}

    </aside>
  );
};

export const Sidebar = React.memo(SidebarInner);
Sidebar.displayName = 'Sidebar';
