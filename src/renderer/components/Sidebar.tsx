import React, { useState } from 'react';
import {
  Activity,
  BellDot,
  Check,
  ChevronRight,
  Copy,
  Crown,
  FolderGit2,
  Globe,
  Hash,
  Moon,
  PanelLeft,
  Pencil,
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
  Room,
  TaskItem,
} from '../../shared/types';
import { AgentAvatar, type AvatarStatusTone } from './AgentAvatar';
import { Collapsible, LiveEqualizer } from './MotionPrimitives';

interface SidebarProps {
  width?: number;
  rooms: Room[];
  activeRoom: Room | null;
  agents: AgentProfile[];
  mcpTelemetry?: AgentMcpTelemetry[];
  agentActivities?: AgentActivitySnapshot[];
  tasks?: TaskItem[];
  pendingApprovalsCount?: number;
  serverUrl: string;
  resolvedDark?: boolean;
  onToggleSidebar?: () => void;
  onToggleTheme?: () => void;
  onOpenCommandMenu?: () => void;
  onSelectRoom: (roomId: string) => void;
  onOpenCreateRoom: (initialRepoPath?: string | null) => void;
  onOpenRoomSettings?: (room: Room) => void;
  onDeleteRoom: (roomId: string) => void;
  onOpenAgentModal: (agent?: AgentProfile) => void;
  onSetLeadAgent?: (agentId: string | null) => Promise<void>;
  onWakeAgent: (agentId: string) => void;
  onStopAgent?: (agentId: string) => void;
  onResetAgentSession?: (agentId: string) => void;
  onPingMcpAgent?: (agentId: string) => void;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onJumpToApprovals?: () => void;
  onJumpToTasks?: () => void;
  onResumeRoom?: () => void;
  onOpenConnectModal?: () => void;
  onOpenSettings: () => void;
  onOpenJoinRemote: () => void;
}

const PROVIDER_SHORT: Record<string, string> = {
  mcp_external: 'MCP',
  codex_app_server: 'Codex App',
  acp_cli: 'ACP',
  codex_cli: 'Codex CLI',
  antigravity_cli: 'Agy CLI',
  claude_cli: 'Claude CLI',
  openai_api: 'OpenAI',
  gemini_api: 'Gemini',
  custom_cli: 'CLI',
  mock: 'Mock',
};

const CROWN_DRAG_MIME = 'application/x-ukihashi-crown';

export const Sidebar: React.FC<SidebarProps> = ({
  width = 232,
  rooms,
  activeRoom,
  agents,
  mcpTelemetry = [],
  agentActivities = [],
  tasks = [],
  pendingApprovalsCount = 0,
  serverUrl,
  resolvedDark = false,
  onToggleSidebar,
  onToggleTheme,
  onOpenCommandMenu,
  onSelectRoom,
  onOpenCreateRoom,
  onOpenRoomSettings,
  onDeleteRoom,
  onOpenAgentModal,
  onSetLeadAgent,
  onWakeAgent,
  onStopAgent,
  onResetAgentSession,
  onPingMcpAgent,
  onCopyAgentPrompt,
  onJumpToApprovals,
  onJumpToTasks,
  onResumeRoom,
  onOpenConnectModal,
  onOpenSettings,
  onOpenJoinRemote,
}) => {
  const [copiedAgentId, setCopiedAgentId] = useState<string | null>(null);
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
  const [crownDragging, setCrownDragging] = useState(false);
  const [crownShake, setCrownShake] = useState(false);
  const [dropTargetAgentId, setDropTargetAgentId] = useState<string | null>(null);
  const [dropOnHeader, setDropOnHeader] = useState(false);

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

  const projectGroups = React.useMemo(() => {
    const groups = new Map<
      string,
      { key: string; label: string; repoPath: string | null; rooms: Room[] }
    >();
    const unbound: Room[] = [];
    for (const room of rooms) {
      const normalized = room.repoPath?.trim().replace(/[/\\]+$/, '') || '';
      if (!normalized) {
        unbound.push(room);
        continue;
      }
      const existing = groups.get(normalized);
      if (existing) {
        existing.rooms.push(room);
      } else {
        const label = normalized.split(/[/\\]/).filter(Boolean).pop() || normalized;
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
        label: '自由讨论',
        repoPath: null,
        rooms: unbound,
      });
    }
    return {
      hasProjects: groups.size > 0,
      list,
    };
  }, [rooms]);

  const isRoomBusy =
    pendingApprovalsCount > 0 ||
    agents.some(
      (a) => a.status === 'working' || a.status === 'thinking' || a.status === 'waiting_approval'
    );

  const triggerCrownShake = () => {
    setCrownShake(false);
    requestAnimationFrame(() => {
      setCrownShake(true);
      window.setTimeout(() => setCrownShake(false), 300);
    });
  };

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

  const handleCrownDragStart = (e: React.DragEvent) => {
    if (isRoomBusy) {
      e.preventDefault();
      triggerCrownShake();
      return;
    }
    e.dataTransfer.setData(CROWN_DRAG_MIME, 'lead-crown');
    e.dataTransfer.effectAllowed = 'move';
    setCrownDragging(true);
  };

  const handleCrownDragEnd = () => {
    setCrownDragging(false);
    setDropTargetAgentId(null);
    setDropOnHeader(false);
  };

  const isCrownDragEvent = (e: React.DragEvent) =>
    crownDragging || e.dataTransfer.types.includes(CROWN_DRAG_MIME);

  const portLabel = serverUrl.replace(/^https?:\/\/127\.0\.0\.1/, '');
  const isMac = navigator.platform.includes('Mac');

  return (
    <aside
      aria-label="房间和成员"
      style={{ width }}
      className="ukihashi-sidebar-in flex h-full shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] select-none"
    >
      {/* Full-height Orca-style macOS Titlebar Row (40px, traffic lights live in pl-[78px]) */}
      <div className="drag-region flex h-10 shrink-0 items-center justify-between gap-2 pl-[78px] pr-2">
        <span className="truncate text-[12.5px] font-semibold tracking-tight text-[var(--ag-text)]">
          Ukihashi
        </span>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title="收起侧边栏"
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
              搜索
            </span>
            <kbd className="font-mono text-[10px] tabular-nums opacity-75">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>
        </div>
      )}

      {/* Needs You (only rendered when actionable items exist) */}
      {needsYouTotal > 0 && (
        <section aria-label="待我处理" className="ukihashi-banner-in mx-2.5 mb-2 shrink-0 rounded-lg bg-[var(--ag-hover)]/80 p-1.5">
          <div className="mb-1 flex items-center justify-between px-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ag-text-secondary)]">
              <BellDot className="h-3 w-3 text-amber-500" />
              待我处理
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
                  <span className="truncate tabular-nums">{pendingApprovalsCount} 项待审批</span>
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
                  <span className="truncate tabular-nums">{blockedTasksCount} 项阻塞</span>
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
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="truncate tabular-nums">{reviewTasksCount} 项待验收</span>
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
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="truncate">接力已暂停</span>
                </span>
                <span className="shrink-0 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  恢复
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
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full border border-amber-500" />
                    <span className="truncate">
                      {agent.name} {act?.phase === 'stopped' ? '回合已结束' : '已退听'}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[var(--ag-text-secondary)]">
                    {copied ? '已复制' : '续听'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 1: Projects & Rooms (Orca-style collapsible grouping) */}
      <section aria-label="协作房间" className="shrink-0 border-t border-[var(--ag-border)]/80 pt-2">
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
            {projectGroups.hasProjects ? '项目与房间' : '房间'}
            <span className="font-mono text-[10px] tabular-nums opacity-70">{rooms.length}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCreateRoom(null)}
            title="新建房间"
            className="ukihashi-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <Collapsible open={roomsExpanded}>
        {(() => {
          const renderRoomRow = (room: Room, inProjectGroup: boolean) => {
            const isActive = room.id === activeRoom?.id;
            return (
              <div
                key={room.id}
                className={`group relative flex h-7 items-center justify-between rounded-md transition-colors duration-150 ${
                  isActive
                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="ukihashi-chip-in absolute left-0 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[var(--ag-accent)]"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onSelectRoom(room.id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={room.repoPath ? `${room.name} · ${room.repoPath}` : room.name}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-accent)]"
                >
                  {inProjectGroup ? (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-150 ${
                        isActive ? 'bg-[var(--ag-accent)]' : 'bg-[var(--ag-text-muted)]/45'
                      }`}
                    />
                  ) : room.repoPath ? (
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  ) : (
                    <Hash className="h-3.5 w-3.5 shrink-0 opacity-65" />
                  )}
                  <span className="truncate">{room.name}</span>
                  {room.status === 'paused' && (
                    <span
                      title="已暂停"
                      className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                    />
                  )}
                  {room.status === 'stopped' && (
                    <span
                      title="已急停"
                      className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                    />
                  )}
                </button>
                <div
                  className={`pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 translate-x-1 items-center gap-0.5 rounded-md pl-1 opacity-0 backdrop-blur-sm transition-all duration-150 group-focus-within:pointer-events-auto group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 ${
                    isActive ? 'bg-[var(--ag-active)]' : 'bg-[var(--ag-surface)]'
                  }`}
                >
                  {onOpenRoomSettings && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRoomSettings(room);
                      }}
                      aria-label={`房间设置 ${room.name}`}
                      title="房间设置与共享规范"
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
                      aria-label={`删除房间 ${room.name}`}
                      title="删除房间"
                      className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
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
                    <div className="group/proj flex h-6 items-center justify-between gap-1 rounded-md px-1.5 text-[11px] transition hover:bg-[var(--ag-hover)]/70">
                      <button
                        type="button"
                        onClick={() => toggleProjectCollapsed(group.key)}
                        title={group.repoPath ?? '未绑定本地仓库的讨论房间'}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                      >
                        <ChevronRight
                          className={`h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${
                            isCollapsed ? '' : 'rotate-90'
                          }`}
                        />
                        {group.repoPath ? (
                          <FolderGit2
                            className={`h-3 w-3 shrink-0 transition-colors ${
                              hasActiveRoom ? 'text-[var(--ag-accent)]' : 'opacity-70'
                            }`}
                          />
                        ) : (
                          <Hash className="h-3 w-3 shrink-0 opacity-60" />
                        )}
                        <span className="truncate">{group.label}</span>
                        <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)] opacity-75">
                          {group.rooms.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenCreateRoom(group.repoPath);
                        }}
                        title={
                          group.repoPath
                            ? `在 ${group.label} 下新建协作室`
                            : '新建自由讨论房间'
                        }
                        aria-label={`在 ${group.label} 下新建房间`}
                        className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] opacity-0 transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)] group-focus-within/proj:opacity-100 group-hover/proj:opacity-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <Collapsible open={!isCollapsed}>
                      <div className="ml-2.5 mt-0.5 space-y-0.5 border-l border-[var(--ag-border)] pl-1.5">
                        {group.rooms.map((room) => renderRoomRow(room, true))}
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
        aria-label="房间成员"
        className="flex min-h-0 flex-1 flex-col border-t border-[var(--ag-border)]/80 pt-2"
      >
        <div
          onDragOver={(e) => {
            if (!onSetLeadAgent || !currentLeadId || !isCrownDragEvent(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropOnHeader(true);
            setDropTargetAgentId(null);
          }}
          onDragLeave={() => setDropOnHeader(false)}
          onDrop={(e) => {
            if (!onSetLeadAgent || !isCrownDragEvent(e)) return;
            e.preventDefault();
            setDropOnHeader(false);
            setCrownDragging(false);
            setDropTargetAgentId(null);
            if (currentLeadId) {
              void onSetLeadAgent(null);
            }
          }}
          className={`flex items-center justify-between px-2.5 pb-1.5 transition ${
            dropOnHeader ? 'rounded-md bg-amber-500/10' : ''
          }`}
        >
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
            <span>成员</span>
            <span className="font-mono text-[10px] tabular-nums opacity-70">{agents.length}</span>
            {listeningCount > 0 && (
              <span className="truncate text-[10px] tabular-nums text-emerald-600 dark:text-emerald-400">
                · {listeningCount} 在线
              </span>
            )}
          </button>

          {/* Members Section Top-Right Micro Toolbar (fixed width icons, never shifts or wraps) */}
          <div className="flex shrink-0 items-center gap-0.5">
            {onSetLeadAgent && agents.length > 0 && !currentLeadId && (
              <div
                draggable={!isRoomBusy}
                onDragStart={handleCrownDragStart}
                onDragEnd={handleCrownDragEnd}
                onMouseDown={() => {
                  if (isRoomBusy) triggerCrownShake();
                }}
                title={isRoomBusy ? undefined : '拖到成员身上设为主控'}
                className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition ${
                  isRoomBusy
                    ? 'cursor-not-allowed text-[var(--ag-text-muted)] opacity-40'
                    : 'cursor-grab text-amber-600 hover:bg-amber-500/15 active:cursor-grabbing dark:text-amber-400'
                } ${crownDragging ? 'bg-amber-500/20 ring-1 ring-amber-500/50' : ''} ${
                  crownShake ? 'ukihashi-shake' : ''
                }`}
              >
                <Crown className="h-3.5 w-3.5" />
              </div>
            )}

            {onSetLeadAgent && currentLeadId && crownDragging && (
              <span
                title="松开取消主控"
                className="inline-flex h-6 items-center whitespace-nowrap rounded-md bg-amber-500/15 px-1.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
              >
                取消主控
              </span>
            )}

            <button
              type="button"
              onClick={() => (onOpenConnectModal ? onOpenConnectModal() : onOpenAgentModal())}
              title="添加协作 Agent"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {membersExpanded && (
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
            {agents.map((agent) => {
              const isExternal = agent.provider === 'mcp_external';
              const telemetry = isExternal
                ? telemetryByName.get(agent.name.toLowerCase())
                : undefined;
              const activity = activityByAgentId.get(agent.id);
              const isExternalListening = isExternal && agent.status === 'listening';
              const isExternalWorking = isExternal && agent.status === 'working';
              const isExternalDetached =
                isExternal && !isExternalListening && !isExternalWorking;
              const isManagedBusy =
                !isExternal && (agent.status === 'working' || agent.status === 'thinking');

              const isLead = currentLeadId === agent.id;
              const isDropTarget = dropTargetAgentId === agent.id;
              const copied = copiedAgentId === agent.id;
              const hasSeenBefore = Boolean(telemetry || activity);

              const avatarStatus: AvatarStatusTone =
                agent.status === 'waiting_approval'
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

              return (
                <div
                  key={agent.id}
                  onDragOver={(e) => {
                    if (!onSetLeadAgent || !isCrownDragEvent(e)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropTargetAgentId !== agent.id) setDropTargetAgentId(agent.id);
                    setDropOnHeader(false);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropTargetAgentId((curr) => (curr === agent.id ? null : curr));
                    }
                  }}
                  onDrop={(e) => {
                    if (!onSetLeadAgent || !isCrownDragEvent(e)) return;
                    e.preventDefault();
                    setCrownDragging(false);
                    setDropTargetAgentId(null);
                    setDropOnHeader(false);
                    if (!isLead) {
                      void onSetLeadAgent(agent.id);
                    }
                  }}
                  className={`group relative flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-all duration-150 ${
                    isDropTarget
                      ? 'bg-amber-500/12 ring-1 ring-amber-500/80'
                      : crownDragging && !isLead
                        ? 'bg-amber-500/[0.03] ring-1 ring-dashed ring-amber-500/35'
                        : isExternalWorking || isManagedBusy
                          ? 'bg-[var(--ag-accent-soft)] hover:bg-[var(--ag-accent-soft)]'
                          : 'hover:bg-[var(--ag-hover)] focus-within:bg-[var(--ag-hover)]'
                  }`}
                >
                  {/* Left: Brand Avatar + status corner badge + full-width identity */}
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <AgentAvatar
                      name={agent.name}
                      provider={agent.provider}
                      command={agent.command}
                      color={agent.color}
                      size={22}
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
                          title={agent.branchName ?? undefined}
                        >
                          {agent.name}
                        </span>
                        {agent.isRemote && (
                          <Globe className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                        )}
                        {isLead && onSetLeadAgent && (
                          <button
                            type="button"
                            draggable={!isRoomBusy}
                            onDragStart={handleCrownDragStart}
                            onDragEnd={handleCrownDragEnd}
                            onClick={() => {
                              if (isRoomBusy) {
                                triggerCrownShake();
                                return;
                              }
                              void onSetLeadAgent(null);
                            }}
                            title={isRoomBusy ? undefined : '拖给其他成员移交主控，或点击取消主控'}
                            className={`inline-flex h-4 shrink-0 items-center rounded px-1 transition ${
                              isRoomBusy
                                ? 'cursor-not-allowed bg-amber-500/10 text-amber-600/50 dark:text-amber-400/50'
                                : 'cursor-grab bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 active:cursor-grabbing dark:text-amber-400'
                            } ${crownShake ? 'ukihashi-shake' : ''}`}
                          >
                            <Crown className="h-2.5 w-2.5 shrink-0" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap text-[10px] text-[var(--ag-text-muted)]">
                        <span className="shrink-0">{PROVIDER_SHORT[agent.provider] ?? agent.provider}</span>
                        {isExternalListening && (
                          <span className="shrink-0 text-emerald-600 dark:text-emerald-400">· 挂起中</span>
                        )}
                        {(isExternalWorking || isManagedBusy) && (
                          <span className="inline-flex min-w-0 items-center gap-1 text-[var(--ag-accent)]">
                            <span className="shrink-0">·</span>
                            <LiveEqualizer className="shrink-0" />
                            <span className="ukihashi-shimmer-text truncate font-medium">
                              {activity?.toolName
                                ? activity.toolName
                                : agent.status === 'thinking'
                                  ? '思考中'
                                  : '处理中'}
                            </span>
                          </span>
                        )}
                        {isExternalDetached && activity?.phase === 'stopped' && (
                          <span className="shrink-0 text-amber-600 dark:text-amber-400">· 已结束</span>
                        )}
                        {!isExternal && agent.status === 'idle' && <span className="shrink-0">· 直启</span>}
                        {telemetry && !telemetry.isLatestBridge && (
                          <span
                            title="旧版 MCP，请在接入面板重配并重启客户端"
                            className="shrink-0 text-amber-500"
                          >
                            · 旧版
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Persistent inline chip ONLY when immediately actionable (Stop or Copy Join/Resume) */}
                  {!isExternal && isManagedBusy && onStopAgent && (
                    <button
                      type="button"
                      onClick={() => onStopAgent(agent.id)}
                      title={`停止 ${agent.name}`}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-500 transition hover:bg-red-500/10"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  )}

                  {isExternalDetached && onCopyAgentPrompt && (
                    <button
                      type="button"
                      onClick={() => triggerCopyPrompt(agent, hasSeenBefore)}
                      title={hasSeenBefore ? '复制「继续监听」' : '复制接入命令'}
                      className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] group-hover:opacity-0"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">已复制</span>
                        </>
                      ) : hasSeenBefore ? (
                        <>
                          <RotateCcw className="h-3 w-3" />
                          续听
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          接入
                        </>
                      )}
                    </button>
                  )}

                  {/* Hover Action Overlay: takes ZERO width when not hovered (Linear/Orca pattern) */}
                  <div className="pointer-events-none absolute right-1.5 top-1/2 flex -translate-y-1/2 translate-x-1 items-center gap-0.5 rounded-md bg-[var(--ag-surface)] pl-1.5 opacity-0 shadow-sm backdrop-blur-sm transition-all duration-150 group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-x-0 group-focus-within:opacity-100">
                    {isExternalDetached && onCopyAgentPrompt && (
                      <button
                        type="button"
                        onClick={() => triggerCopyPrompt(agent, hasSeenBefore)}
                        title={hasSeenBefore ? '复制「继续监听」' : '复制接入命令'}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                      >
                        {copied ? (
                          <Check className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
                        ) : hasSeenBefore ? (
                          <RotateCcw className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    )}

                    {isExternalListening && onPingMcpAgent && (
                      <button
                        type="button"
                        onClick={() => onPingMcpAgent(agent.id)}
                        title="测连通"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-emerald-500"
                      >
                        <Activity className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {isExternalListening && (
                      <button
                        type="button"
                        onClick={() => onWakeAgent(agent.id)}
                        title={`唤醒 ${agent.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-emerald-500"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {!isExternal && !isManagedBusy && agent.sessionId && onResetAgentSession && (
                      <button
                        type="button"
                        onClick={() => onResetAgentSession(agent.id)}
                        title="重置上下文会话"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}

                    {!isExternal && !isManagedBusy && (
                      <button
                        type="button"
                        onClick={() => onWakeAgent(agent.id)}
                        title={`运行 ${agent.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {onSetLeadAgent && !isLead && !isRoomBusy && (
                      <button
                        type="button"
                        onClick={() => void onSetLeadAgent(agent.id)}
                        title={`设 ${agent.name} 为主控`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400"
                      >
                        <Crown className="h-3 w-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenAgentModal(agent)}
                      title={`配置 ${agent.name}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Single-Row Quiet Footer (36px, Orca-style) */}
      <div className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--ag-border)] px-2">
        <button
          type="button"
          onClick={onOpenConnectModal}
          title="MCP 连接与诊断"
          className="ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] tabular-nums text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <span className="relative flex h-1.5 w-1.5 items-center justify-center">
            <span className="ukihashi-ping-soft absolute inset-0 rounded-full bg-emerald-500" />
            <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </span>
          MCP {portLabel}
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenJoinRemote}
            title="加入远端联机"
            className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Globe className="h-3.5 w-3.5" />
          </button>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={resolvedDark ? '切换到浅色' : '切换到深色'}
              className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title={isMac ? '设置 (⌘,)' : '设置 (Ctrl+,)'}
            className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
