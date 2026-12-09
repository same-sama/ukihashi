import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowRightLeft,
  BellDot,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  FolderGit2,
  Globe,
  Moon,
  MoreHorizontal,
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
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { ChessKingIcon } from './ChessKingIcon';
import { MemberModelQuickPicker } from './CodexModelPicker';
import {
  AttentionPulseDot,
  Collapsible,
  ListeningRadar,
  LiveEqualizer,
  OrbitalSpinner,
} from './MotionPrimitives';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';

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
  pendingApprovalsCount?: number;
  serverUrl: string;
  apiDefaults?: ApiDefaults;
  resolvedDark?: boolean;
  onToggleSidebar?: () => void;
  onToggleTheme?: () => void;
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
  onQuickSaveAgentModel?: (
    agent: AgentProfile,
    patch: { model: string; effort?: string }
  ) => Promise<void>;
  onWakeAgent: (agentId: string) => void;
  onStopAgent?: (agentId: string) => void;
  onResetAgentSession?: (agentId: string) => void;
  onPingMcpAgent?: (agentId: string) => void;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onFocusNativeApp?: (agentId: string) => void;
  onTransferHandoff?: (fromAgent: string, toAgent: string) => Promise<void>;
  onCopyHandoffPack?: (agentName: string) => Promise<void>;
  keepOpenAgentIds?: string[];
  onToggleWorkerKeepOpen?: (agentId: string, nextKeepOpen: boolean) => Promise<void>;
  onFocusAgent?: (agentId: string) => void;
  activeCenterAgentName?: string | null;
  onOpenAgentChat?: (agent: AgentProfile, dock?: 'center-tab' | 'center-split') => void;
  onJumpToApprovals?: () => void;
  onJumpToTasks?: () => void;
  onResumeRoom?: () => void;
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
  pendingApprovalsCount = 0,
  serverUrl,
  apiDefaults,
  resolvedDark = false,
  onToggleSidebar,
  onToggleTheme,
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
  onQuickSaveAgentModel,
  onWakeAgent,
  onStopAgent,
  onResetAgentSession,
  onPingMcpAgent,
  onCopyAgentPrompt,
  onFocusNativeApp,
  onTransferHandoff,
  onCopyHandoffPack,
  keepOpenAgentIds = [],
  onToggleWorkerKeepOpen,
  onFocusAgent,
  activeCenterAgentName = null,
  onOpenAgentChat,
  onJumpToApprovals,
  onJumpToTasks,
  onResumeRoom,
  onOpenConnectModal,
  onOpenSettings,
  onOpenJoinRemote,
}) => {
  const { t } = useT(navigationMessages);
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
  } | null>(null);
  const memberMenuRef = useRef<HTMLDivElement>(null);
  const [roomsExpanded, setRoomsExpanded] = useState(true);
  const [membersExpanded, setMembersExpanded] = useState(true);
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

  const openMemberMenuAt = (agentId: string, anchorX: number, anchorY: number) => {
    setTransferMenu(null);
    const menuWidth = 208;
    const estimatedHeight = 236;
    const left = Math.max(8, Math.min(anchorX, window.innerWidth - menuWidth - 8));
    const top =
      anchorY + estimatedHeight > window.innerHeight
        ? Math.max(8, anchorY - estimatedHeight)
        : anchorY;
    setMemberMenu({ agentId, top, left });
  };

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

  const blockedTasksCount = tasks.filter((t) => t.status === 'blocked').length;
  const reviewTasksCount = tasks.filter((t) => t.status === 'review').length;
  const roomPaused = activeRoom?.status === 'paused';
  const detachedMcpAgents = agents.filter(
    (a) =>
      a.provider === 'mcp_external' &&
      a.status !== 'listening' &&
      a.status !== 'working' &&
      (telemetryByName.has(a.name.toLowerCase()) || activityByAgentId.get(a.id)?.phase === 'stopped')
  );

  const needsYouTotal =
    (pendingApprovalsCount > 0 ? 1 : 0) +
    (blockedTasksCount > 0 ? 1 : 0) +
    (reviewTasksCount > 0 ? 1 : 0) +
    (roomPaused ? 1 : 0) +
    detachedMcpAgents.length;

  const triggerCopyPrompt = (agent: AgentProfile, resumeOnly: boolean) => {
    onCopyAgentPrompt?.(agent, resumeOnly);
    setCopiedAgentId(agent.id);
    window.setTimeout(() => {
      setCopiedAgentId((curr) => (curr === agent.id ? null : curr));
    }, 1500);
  };

  const portLabel = serverUrl.replace(/^https?:\/\/127\.0\.0\.1/, '');
  const isMac = navigator.platform.includes('Mac');

  return (
    <aside
      aria-label={t('sidebarAria')}
      style={{ width }}
      className="ukihashi-sidebar-in flex h-full shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] select-none"
    >
      {/* Full-height macOS Titlebar Row (40px, traffic lights live in pl-[92px]) */}
      <div className="drag-region flex h-10 shrink-0 items-center justify-between gap-2 pl-[92px] pr-2">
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

      {/* Quick Search Trigger (Orca-style quiet input bar) */}
      {onOpenCommandMenu && (
        <div className="px-2.5 pb-2 pt-1.5">
          <button
            type="button"
            onClick={onOpenCommandMenu}
            aria-keyshortcuts="Meta+K Control+K"
            className="ukihashi-press flex h-8 w-full items-center justify-between rounded-lg bg-[var(--ag-hover)] px-2.5 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text-secondary)]"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              {t('sidebarSearch')}
            </span>
            <kbd className="font-mono text-[10px] tabular-nums opacity-75">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>
        </div>
      )}

      {/* Needs You (only rendered when actionable items exist) */}
      {needsYouTotal > 0 && (
        <section aria-label={t('sidebarNeedsYou')} className="ukihashi-banner-in mx-2.5 mb-2 shrink-0 rounded-lg bg-[var(--ag-hover)] p-1.5">
          <div className="mb-1 flex items-center justify-between px-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ag-text-secondary)]">
              <BellDot className="h-3 w-3 text-[var(--ag-text-muted)]" />
              {t('sidebarNeedsYou')}
            </span>
            <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--ag-text-muted)]">
              {needsYouTotal}
            </span>
          </div>

          <div className="space-y-0.5">
            {pendingApprovalsCount > 0 && (
              <button
                type="button"
                onClick={onJumpToApprovals}
                className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-xs text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-red-500" />
                  <span className="truncate tabular-nums">
                    {t(
                      pendingApprovalsCount === 1
                        ? 'sidebarPendingApprovalOne'
                        : 'sidebarPendingApprovalMany',
                      { count: pendingApprovalsCount }
                    )}
                  </span>
                </span>
                <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
              </button>
            )}

            {blockedTasksCount > 0 && (
              <button
                type="button"
                onClick={onJumpToTasks}
                className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-xs text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                  <span className="truncate tabular-nums">
                    {t('sidebarBlockedTasks', { count: blockedTasksCount })}
                  </span>
                </span>
                <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
              </button>
            )}

            {reviewTasksCount > 0 && (
              <button
                type="button"
                onClick={onJumpToTasks}
                className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-xs text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-secondary)]" />
                  <span className="truncate tabular-nums">
                    {t('sidebarReviewTasks', { count: reviewTasksCount })}
                  </span>
                </span>
                <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
              </button>
            )}

            {roomPaused && (
              <button
                type="button"
                onClick={onResumeRoom}
                className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-xs text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ag-text-secondary)]" />
                  <span className="truncate">{t('sidebarRelayPaused')}</span>
                </span>
                <span className="shrink-0 text-[11px] font-medium text-[var(--ag-text-secondary)]">
                  {t('sidebarResume')}
                </span>
              </button>
            )}

            {detachedMcpAgents.slice(0, 2).map((agent) => {
              const copied = copiedAgentId === agent.id;
              const act = activityByAgentId.get(agent.id);
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => triggerCopyPrompt(agent, true)}
                  className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-1.5 text-left text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full border border-[var(--ag-text-muted)]" />
                    <span className="truncate">
                      {t(
                        act?.phase === 'stopped'
                          ? 'sidebarAgentTurnEnded'
                          : 'sidebarAgentDetached',
                        { name: agent.name }
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[var(--ag-text-secondary)]">
                    {copied ? t('sidebarCopied') : t('sidebarResumeListening')}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 1: Projects & Rooms (Orca-style collapsible grouping) */}
      <section aria-label={t('sidebarRoomsSectionAria')} className="shrink-0 border-t border-[var(--ag-border)] pt-2">
        <div className="flex items-center justify-between px-2.5 pb-1">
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
            <span className="font-mono text-[10px] tabular-nums opacity-70">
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

        <Collapsible open={roomsExpanded}>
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
                className={`group flex h-7 items-center gap-0.5 rounded-md pr-1 transition-colors duration-150 ${
                  isActive
                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                    : hasUnread
                      ? 'font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                      : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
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
                      <OrbitalSpinner className="h-3 w-3 text-[var(--ag-text-secondary)]" />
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
                  ) : null}
                  <span className="truncate">{room.name}</span>
                  {hasUnread && (
                    <span
                      title={t('sidebarRoomUnreadTitle', { count: unreadCount })}
                      className="ml-auto inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--ag-send-bg)] px-1 font-mono text-[10px] font-semibold leading-none tabular-nums text-white group-hover:hidden group-focus-within:hidden"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
                {(onHandoffRoom || onOpenRoomSettings || rooms.length > 1) && (
                  <div className="hidden shrink-0 items-center gap-0.5 group-focus-within:flex group-hover:flex">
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
                    {rooms.length > 1 && (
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
                    )}
                  </div>
                )}
              </div>
            );
          };

          if (!projectGroups.hasProjects) {
            return (
              <nav className="max-h-[240px] space-y-0.5 overflow-y-auto px-2 pb-2.5">
                {rooms.map((room) => renderRoomRow(room, false))}
              </nav>
            );
          }

          return (
            <nav className="max-h-[250px] space-y-1 overflow-y-auto px-2 pb-2.5">
              {projectGroups.list.map((group) => {
                const isCollapsed = Boolean(collapsedProjects[group.key]);
                const hasActiveRoom = group.rooms.some((r) => r.id === activeRoom?.id);
                return (
                  <div key={group.key}>
                    <div className="group/proj flex h-6 items-center justify-between gap-1 rounded-md px-1.5 text-[11px] transition hover:bg-[var(--ag-hover)]">
                      <button
                        type="button"
                        onClick={() => toggleProjectCollapsed(group.key)}
                        title={group.repoPath ?? t('sidebarUnboundGroupTooltip')}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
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
                        <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)] opacity-75">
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
                        {group.repoPath &&
                          onRemoveEmptyProject &&
                          (group.rooms.length === 0 || rooms.length > group.rooms.length) && (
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
                      <div className="ml-2.5 mt-0.5 space-y-0.5 border-l border-[var(--ag-border)] pl-1.5">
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
            </nav>
          );
        })()}
        </Collapsible>
      </section>

      {/* Section 2: Members (separated cleanly like Orca + Draggable Crown Lead interaction) */}
      <section
        aria-label={t('sidebarMembersSectionAria')}
        className="flex min-h-0 flex-1 flex-col border-t border-[var(--ag-border)] pt-2"
      >
        <div className="flex items-center justify-between px-2.5 pb-1.5 transition">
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
            <span className="font-mono text-[10px] tabular-nums opacity-70">{agents.length}</span>
            {listeningCount > 0 && (
              <span className="inline-flex items-center gap-1 truncate text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                <span>·</span>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/85" />
                <span>{t('sidebarMembersOnline', { count: listeningCount })}</span>
              </span>
            )}
          </button>

          {/* Members Section Top-Right Micro Toolbar (fixed width icons, never shifts or wraps) */}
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
        </div>

        <Collapsible open={membersExpanded} className={membersExpanded ? 'min-h-0 flex-1' : 'shrink-0'}>
          <div className="h-full space-y-0.5 overflow-y-auto px-2 pb-2">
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
              const isExternalWorking = isExternal && agent.status === 'working';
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
              const hasSeenBefore = Boolean(telemetry || activity);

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
              const isStoppedDetached = isExternalDetached && activity?.phase === 'stopped';

              return (
                <div
                  key={agent.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMemberMenuAt(agent.id, e.clientX, e.clientY);
                  }}
                  className={`group relative flex items-center justify-between gap-1 rounded-lg pl-2 pr-1 ${
                    nested ? 'min-h-[30px] py-1' : 'min-h-[34px] py-1.5'
                  } transition-colors duration-150 ${
                    isActiveChat || isMenuOpen
                      ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                      : isBusyStatus
                        ? 'bg-[var(--ag-hover)] hover:bg-[var(--ag-active)]'
                        : 'hover:bg-[var(--ag-hover)] focus-within:bg-[var(--ag-hover)]'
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
                      dimmed={isExternalDetached}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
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

                      {(isWaitingApproval || isBusyStatus || isExternalListening || isStoppedDetached) && (
                        <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap text-[10px] text-[var(--ag-text-muted)]">
                          {isWaitingApproval ? (
                            <span className="inline-flex min-w-0 items-center gap-1 text-[var(--ag-text-secondary)]">
                              <AttentionPulseDot size="xs" />
                              <span className="truncate font-medium">
                                {activity?.phase === 'waiting_user_input'
                                  ? t('sidebarStatusWaitingChoice')
                                  : activity?.phase === 'waiting_permission'
                                    ? t('sidebarStatusWaitingPermission')
                                    : t('sidebarStatusWaitingApproval')}
                              </span>
                            </span>
                          ) : isBusyStatus ? (
                            <span className="inline-flex min-w-0 items-center gap-1 text-[var(--ag-accent)]">
                              <LiveEqualizer className="shrink-0" />
                              <span className="ukihashi-shimmer-text truncate font-medium">
                                {activity?.phase === 'tool_use' && activity.toolName
                                  ? activity.toolName
                                  : agent.status === 'thinking'
                                    ? t('sidebarStatusThinking')
                                    : t('sidebarStatusWorking')}
                              </span>
                            </span>
                          ) : isExternalListening ? (
                            <span className="inline-flex min-w-0 items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <ListeningRadar size="xs" />
                              <span className="truncate font-medium">
                                {t('sidebarStatusListening')}
                              </span>
                            </span>
                          ) : (
                            <span className="shrink-0 text-[var(--ag-text-secondary)]">
                              {t('sidebarStatusEnded')}
                            </span>
                          )}
                        </div>
                      )}
                      {onQuickSaveAgentModel && (
                        <MemberModelQuickPicker
                          agent={agent}
                          apiDefaults={apiDefaults}
                          onSave={(patch) => onQuickSaveAgentModel(agent, patch)}
                          onOpenFullModal={() => onOpenAgentModal(agent)}
                        />
                      )}
                    </div>
                  </div>

                  {/* Right: stable primary action (never shifts/disappears on hover) + quiet `···` slot */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!isExternal && isManagedBusy && onStopAgent && (
                      <button
                        type="button"
                        onClick={() => onStopAgent(agent.id)}
                        aria-label={t('sidebarStopAgentAria', { name: agent.name })}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-500 transition hover:bg-red-500/10"
                      >
                        <Square className="h-3 w-3 fill-current" />
                      </button>
                    )}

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

                    {isExternalDetached && onCopyAgentPrompt && (
                      <button
                        type="button"
                        onClick={() => triggerCopyPrompt(agent, hasSeenBefore)}
                        aria-label={
                          hasSeenBefore
                            ? t('sidebarCopyResumePromptAria')
                            : t('sidebarCopyConnectPromptAria')
                        }
                        className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] group-hover:text-[var(--ag-text-secondary)]"
                      >
                        {copied ? (
                          <>
                            <Check className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {t('sidebarCopied')}
                            </span>
                          </>
                        ) : hasSeenBefore ? (
                          <>
                            <RotateCcw className="h-3 w-3" />
                            {t('sidebarResumeListening')}
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            {t('sidebarConnect')}
                          </>
                        )}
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
                        openMemberMenuAt(agent.id, rect.right - 208, rect.bottom + 4);
                      }}
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${
                        isMenuOpen
                          ? 'bg-[var(--ag-active)] text-[var(--ag-text)] opacity-100'
                          : 'text-[var(--ag-text-muted)] opacity-0 hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover:opacity-100'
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
                      <div className="ml-3 mt-0.5 space-y-0.5 border-l border-[var(--ag-border)] pl-2">
                        {childMembers.map((worker) => renderAgentRow(worker, true))}
                      </div>
                    )}
                  </>
                );
              }
              return agents.map((agent) => renderAgentRow(agent, false));
            })()}
          </div>
        </Collapsible>
      </section>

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
          const isExternalWorking = isExternal && agent.status === 'working';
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
          const statusLabel = isExternalListening
            ? t('sidebarStatusListening')
            : isExternalWorking || isManagedBusy
              ? activity?.toolName ||
                (agent.status === 'thinking'
                  ? t('sidebarStatusThinking')
                  : t('sidebarStatusWorking'))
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
              style={{ top: memberMenu.top, left: memberMenu.left }}
              onMouseDown={(e) => e.stopPropagation()}
              className="ukihashi-popover ukihashi-floating fixed z-50 w-[208px] rounded-xl p-1 text-[12px] text-[var(--ag-text)] select-none"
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
