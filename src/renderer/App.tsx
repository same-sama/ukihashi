import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Columns3,
  File,
  FileCode2,
  FileText,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  Image as ImageIcon,
  Info,
  Link2,
  MessageSquare,
  Moon,
  OctagonX,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Sliders,
  Sun,
  Terminal as TerminalIcon,
  UserRound,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  AppSettings,
  ApprovalRequest,
  DetectedCli,
  DiscoveredAgent,
  MessageAttachment,
  PolicyConfig,
  RemoteBridgeStatus,
  Room,
  RoomSnapshot,
  StorageInfo,
  TerminalSessionInfo,
  UkihashiEvent,
} from '../shared/types';
import { ChatPane } from './components/ChatPane';
import { CommandMenu, type CommandItem } from './components/CommandMenu';
import { DiffReviewModal } from './components/DiffReviewModal';
import { FilePreviewPane } from './components/FilePreviewPane';
import { InspectorPane, type InspectorTab } from './components/InspectorPane';
import { OrbitalSpinner } from './components/MotionPrimitives';
import {
  AgentModal,
  type AgentPresetDraft,
  type ManagedAgentProvider,
  ConnectModal,
  CreateRoomModal,
  JoinRemoteModal,
  RoomSettingsModal,
} from './components/Modals';
import { RemoteRoomView, type RemoteSession } from './components/RemoteRoomView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TaskBoard, type NewTask, type TaskPatch } from './components/TaskBoard';
import { TerminalPane } from './components/TerminalPane';

type ToastTone = 'info' | 'success' | 'error';

type CenterTab =
  | { kind: 'file'; id: string; path: string; name: string }
  | { kind: 'terminal'; id: string; session: TerminalSessionInfo }
  | { kind: 'board'; id: '__board__' };

function renderTabFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.mdx') || lower.endsWith('.markdown')) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />;
  }
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(lower)) {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-500/80" />;
  }
  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|css|scss|html|json|yaml|yml|toml|sh|sql)$/i.test(lower)) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" />;
  }
  return <File className="h-3.5 w-3.5 shrink-0 opacity-70" />;
}

export default function App() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<RemoteBridgeStatus | null>(null);
  const [detectedClis, setDetectedClis] = useState<DetectedCli[]>([]);
  const [discoveredAgents, setDiscoveredAgents] = useState<DiscoveredAgent[]>([]);
  const [serverUrl, setServerUrl] = useState('http://127.0.0.1:18761');
  const [activeTab, setActiveTab] = useState<InspectorTab>('tasks');
  const [centerTabsByRoom, setCenterTabsByRoom] = useState<Record<string, CenterTab[]>>({});
  const [activeCenterTabByRoom, setActiveCenterTabByRoom] = useState<Record<string, string | null>>({});
  const [fileTreeRefreshToken, setFileTreeRefreshToken] = useState(0);
  const [commandOpen, setCommandOpen] = useState(false);
  const [streamingByRoom, setStreamingByRoom] = useState<
    Record<string, Record<string, { agentName: string; text: string }>>
  >({});
  const [portFallbackBanner, setPortFallbackBanner] = useState<{
    from: number;
    actualUrl: string;
  } | null>(null);
  const [deleteRoomConfirm, setDeleteRoomConfirm] = useState<{
    room: Room;
    cleanupWorktrees: boolean;
  } | null>(null);
  const [removeWorktreeConfirm, setRemoveWorktreeConfirm] = useState<{
    roomId: string;
    agentId: string;
    agentName: string;
    dirtyFiles: string[];
    aheadCount: number;
    branchName: string | null;
    deleteBranch: boolean;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    const saved = window.localStorage.getItem('ukihashi:inspectorOpen');
    return saved === null ? true : saved === 'true';
  });
  const toggleInspector = (next?: boolean) => {
    setInspectorOpen((prev) => {
      const val = typeof next === 'boolean' ? next : !prev;
      window.localStorage.setItem('ukihashi:inspectorOpen', String(val));
      return val;
    });
  };
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem('ukihashi:sidebarWidth'));
    return Number.isFinite(saved) && saved >= 196 && saved <= 360 ? saved : 232;
  });
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem('ukihashi:inspectorWidth'));
    return Number.isFinite(saved) && saved >= 260 && saved <= 460 ? saved : 308;
  });

  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);

  const startResize = (side: 'left' | 'right', startX: number) => {
    const initial = side === 'left' ? sidebarWidth : inspectorWidth;
    const min = side === 'left' ? 196 : 260;
    const max = side === 'left' ? 360 : 460;
    setResizingSide(side);
    const onMove = (ev: MouseEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      const next = Math.max(min, Math.min(max, Math.round(initial + delta)));
      if (side === 'left') setSidebarWidth(next);
      else setInspectorWidth(next);
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingSide(null);
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      const finalWidth = Math.max(min, Math.min(max, Math.round(initial + delta)));
      window.localStorage.setItem(
        side === 'left' ? 'ukihashi:sidebarWidth' : 'ukihashi:inspectorWidth',
        String(finalWidth)
      );
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const [remoteSession, setRemoteSession] = useState<RemoteSession | null>(null);
  const [joinRemoteOpen, setJoinRemoteOpen] = useState(false);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  );
  const [toast, setToast] = useState<{ id: number; text: string; tone: ToastTone } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [connectOpen, setConnectOpen] = useState(false);
  const [agentModal, setAgentModal] = useState<{
    open: boolean;
    agent?: AgentProfile;
    provider?: ManagedAgentProvider;
    preset?: AgentPresetDraft;
  }>({ open: false });
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [createRoomInitialRepo, setCreateRoomInitialRepo] = useState<string | null>(null);
  const [roomSettingsTarget, setRoomSettingsTarget] = useState<Room | null>(null);
  const [roomDrafts, setRoomDrafts] = useState<Record<string, string>>({});
  const [roomAttachments, setRoomAttachments] = useState<Record<string, MessageAttachment[]>>({});
  const [roomAttachmentPreviews, setRoomAttachmentPreviews] = useState<Record<string, string>>({});
  const [roomReplyTo, setRoomReplyTo] = useState<Record<string, number | null>>({});
  const [diffReviewTarget, setDiffReviewTarget] = useState<{
    agentId: string;
    agentName: string;
    agentColor?: string;
  } | null>(null);

  const showToast = (text: string, tone: ToastTone = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const resolvedDark =
    appSettings?.theme === 'light'
      ? false
      : appSettings?.theme === 'system'
        ? systemDark
        : true;

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedDark);
  }, [resolvedDark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (commandOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((open) => !open);
      } else if (e.key === 'Escape' && settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, settingsOpen]);

  useEffect(() => {
    if (!window.ukihashi?.onMenuAction) return;
    return window.ukihashi.onMenuAction((action) => {
      if (action === 'open-settings') {
        setCommandOpen(false);
        setSettingsOpen((open) => !open);
      } else if (action === 'new-room') {
        setSettingsOpen(false);
        setCommandOpen(false);
        setCreateRoomInitialRepo(null);
        setCreateRoomOpen(true);
      } else if (action === 'open-command') {
        setCommandOpen((open) => !open);
      }
    });
  }, []);

  const otherModalOpen =
    connectOpen ||
    agentModal.open ||
    createRoomOpen ||
    Boolean(roomSettingsTarget) ||
    joinRemoteOpen ||
    Boolean(diffReviewTarget) ||
    Boolean(deleteRoomConfirm) ||
    Boolean(removeWorktreeConfirm);
  useEffect(() => {
    if (remoteSession || otherModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!event.repeat) setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [otherModalOpen, remoteSession]);

  useEffect(() => {
    void window.ukihashi.bootstrap().then((state) => {
      setRooms(state.rooms);
      setSnapshot(state.snapshot);
      setPolicy(state.policy);
      setAppSettings(state.appSettings);
      setStorageInfo(state.storageInfo);
      setRemoteStatus(state.remoteStatus);
      setDetectedClis(state.detectedClis);
      setDiscoveredAgents(state.discoveredAgents ?? []);
      setServerUrl(state.serverUrl);
      if (state.portFallbackFrom) {
        setPortFallbackBanner({ from: state.portFallbackFrom, actualUrl: state.serverUrl });
      }
    });
  }, []);

  useEffect(() => {
    return window.ukihashi.onEvent((event: UkihashiEvent) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        switch (event.type) {
          case 'message:created':
            if (event.roomId !== prev.room.id) return prev;
            if (prev.messages.some((m) => m.id === event.message.id)) return prev;
            return { ...prev, messages: [...prev.messages, event.message] };

          case 'message:updated':
            if (event.roomId !== prev.room.id) return prev;
            return {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === event.message.id ? event.message : m
              ),
            };

          case 'agent:status':
            if (event.roomId !== prev.room.id) return prev;
            return {
              ...prev,
              agents: prev.agents.map((a) =>
                a.id === event.agentId ? { ...a, status: event.status } : a
              ),
            };

          case 'agents:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, agents: event.agents };

          case 'room:updated':
            setRooms((list) => list.map((r) => (r.id === event.room.id ? event.room : r)));
            if (event.room.id !== prev.room.id) return prev;
            return { ...prev, room: event.room };

          case 'approval:created':
            if (event.approval.roomId !== prev.room.id) return prev;
            if (event.approval.status === 'pending') {
              setActiveTab('approvals');
              toggleInspector(true);
            }
            return {
              ...prev,
              approvals: [
                event.approval,
                ...prev.approvals.filter((a) => a.id !== event.approval.id),
              ],
            };

          case 'approval:updated':
            if (event.approval.roomId !== prev.room.id) return prev;
            return {
              ...prev,
              approvals: prev.approvals.map((a) =>
                a.id === event.approval.id ? event.approval : a
              ),
            };

          case 'task:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, tasks: event.tasks };

          case 'worktree:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, worktrees: event.worktrees };

          case 'mcp:telemetry':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, mcpTelemetry: event.telemetry };

          case 'agent:activity':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, agentActivities: event.activities };

          default:
            return prev;
        }
      });

      if (event.type === 'agent:stream') {
        setStreamingByRoom((prev) => {
          const roomMap = prev[event.roomId] ?? {};
          if (event.done) {
            if (!(event.agentId in roomMap)) return prev;
            const nextRoomMap = { ...roomMap };
            delete nextRoomMap[event.agentId];
            return { ...prev, [event.roomId]: nextRoomMap };
          }
          const existing = roomMap[event.agentId]?.text ?? '';
          return {
            ...prev,
            [event.roomId]: {
              ...roomMap,
              [event.agentId]: {
                agentName: event.agentName,
                text: existing + event.chunk,
              },
            },
          };
        });
      }

      if (event.type === 'terminal:exit') {
        setCenterTabsByRoom((prev) => {
          const list = prev[event.roomId];
          if (!list) return prev;
          return {
            ...prev,
            [event.roomId]: list.map((t) =>
              t.kind === 'terminal' && t.id === event.sessionId
                ? { ...t, session: { ...t.session, alive: false, exitCode: event.exitCode } }
                : t
            ),
          };
        });
      }
    });
  }, []);

  const activeRoom = snapshot?.room ?? null;
  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = activeRoom?.id ?? null;
  const selectRoomSeqRef = useRef(0);

  const applyRoomSnapshot = (roomId: string, next: RoomSnapshot | null) => {
    if (!next) return;
    setSnapshot((prev) => (prev && prev.room.id === roomId ? next : prev));
  };

  const patchRoomSnapshot = (
    roomId: string,
    updater: (prev: RoomSnapshot) => RoomSnapshot
  ) => {
    setSnapshot((prev) => (prev && prev.room.id === roomId ? updater(prev) : prev));
  };

  const activeStreamingByAgent = activeRoom ? (streamingByRoom[activeRoom.id] ?? {}) : {};
  const activeRoomTabs = activeRoom ? (centerTabsByRoom[activeRoom.id] ?? []) : [];
  const activeCenterTabId = activeRoom ? (activeCenterTabByRoom[activeRoom.id] ?? null) : null;
  const activeCenterTab = activeCenterTabId
    ? activeRoomTabs.find((t) => t.id === activeCenterTabId) ?? null
    : null;
  const activeFileTab = activeCenterTab?.kind === 'file' ? activeCenterTab : null;
  const showingChat = !activeCenterTab;
  const showingBoard = activeCenterTab?.kind === 'board';
  const showingFilePreview = activeCenterTab?.kind === 'file';
  const activeRoomTerminalTabs = activeRoomTabs.filter(
    (t): t is Extract<CenterTab, { kind: 'terminal' }> => t.kind === 'terminal'
  );
  const pendingApprovals: ApprovalRequest[] = (snapshot?.approvals ?? []).filter(
    (a) => a.status === 'pending'
  );

  const showRoomDiscussion = () => {
    setSettingsOpen(false);
    if (activeRoom) {
      setActiveCenterTabByRoom((prev) =>
        prev[activeRoom.id] ? { ...prev, [activeRoom.id]: null } : prev
      );
    }
  };

  const handleOpenFileTab = (rawPath: string, preferredName?: string) => {
    if (!activeRoom) return;
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const roomId = activeRoom.id;
    const id = trimmed;
    const name = preferredName?.trim() || trimmed.split(/[/\\]/).filter(Boolean).pop() || trimmed;
    setSettingsOpen(false);
    setCenterTabsByRoom((prev) => {
      const existing = prev[roomId] ?? [];
      if (existing.some((t) => t.id === id)) return prev;
      return { ...prev, [roomId]: [...existing, { kind: 'file', id, path: trimmed, name }] };
    });
    setActiveCenterTabByRoom((prev) => ({ ...prev, [roomId]: id }));
  };

  const handleCreateTerminal = async () => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    try {
      const session = await window.ukihashi.terminalCreate(roomId);
      setSettingsOpen(false);
      setCenterTabsByRoom((prev) => {
        const existing = prev[roomId] ?? [];
        return { ...prev, [roomId]: [...existing, { kind: 'terminal', id: session.id, session }] };
      });
      setActiveCenterTabByRoom((prev) => ({ ...prev, [roomId]: session.id }));
    } catch (err) {
      showToast(`打开终端失败：${(err as Error).message}`, 'error');
    }
  };

  const handleRestartTerminal = async (roomId: string, oldSessionId: string, cwd?: string) => {
    await window.ukihashi.terminalClose(oldSessionId).catch(() => null);
    try {
      const fresh = await window.ukihashi.terminalCreate(roomId, { cwd });
      setCenterTabsByRoom((prev) => {
        const list = prev[roomId] ?? [];
        return {
          ...prev,
          [roomId]: list.map((t) =>
            t.kind === 'terminal' && t.id === oldSessionId
              ? { kind: 'terminal', id: fresh.id, session: fresh }
              : t
          ),
        };
      });
      setActiveCenterTabByRoom((prev) =>
        prev[roomId] === oldSessionId ? { ...prev, [roomId]: fresh.id } : prev
      );
    } catch (err) {
      showToast(`重启终端失败：${(err as Error).message}`, 'error');
    }
  };

  const handleOpenBoardTab = () => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    setSettingsOpen(false);
    setCenterTabsByRoom((prev) => {
      const existing = prev[roomId] ?? [];
      if (existing.some((t) => t.id === '__board__')) return prev;
      return { ...prev, [roomId]: [...existing, { kind: 'board', id: '__board__' }] };
    });
    setActiveCenterTabByRoom((prev) => ({ ...prev, [roomId]: '__board__' }));
  };

  const handleCloseCenterTab = (roomId: string, tabId: string) => {
    const existing = centerTabsByRoom[roomId] ?? [];
    const target = existing.find((t) => t.id === tabId);
    const idx = existing.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    if (target?.kind === 'terminal') {
      void window.ukihashi.terminalClose(target.id);
    }
    const nextTabs = existing.filter((t) => t.id !== tabId);
    setCenterTabsByRoom((prev) => ({ ...prev, [roomId]: nextTabs }));
    setActiveCenterTabByRoom((prev) => {
      if (prev[roomId] !== tabId) return prev;
      const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)]?.id ?? null;
      return { ...prev, [roomId]: fallback };
    });
  };

  const handleMentionFile = (relativePath: string) => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    const token = `\`${relativePath}\``;
    setRoomDrafts((prev) => {
      const curr = prev[roomId] ?? '';
      const sep = curr.length > 0 && !/\s$/.test(curr) ? ' ' : '';
      return { ...prev, [roomId]: `${curr}${sep}${token} ` };
    });
    showRoomDiscussion();
    showToast(`已引用 ${relativePath} 到输入框`, 'info');
  };

  const handleSelectRoom = async (roomId: string) => {
    const seq = ++selectRoomSeqRef.current;
    const next = await window.ukihashi.selectRoom(roomId);
    if (selectRoomSeqRef.current !== seq) return;
    setSnapshot(next);
  };

  const createTask = async (input: NewTask) => {
    if (!activeRoom) return null;
    const targetRoomId = activeRoom.id;
    const prevIds = new Set((snapshot?.tasks ?? []).map((t) => t.id));
    const tasks = await window.ukihashi.createTask(targetRoomId, {
      title: input.title,
      description: input.description,
      assignedAgentId: input.assignedAgentId,
    });
    const created =
      tasks.find((t) => !prevIds.has(t.id)) ??
      tasks.find((t) => t.title === input.title) ??
      null;
    if (created && input.status && input.status !== 'todo') {
      const updated = await window.ukihashi.updateTask(targetRoomId, created.id, {
        status: input.status,
      });
      patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks: updated }));
      return updated.find((t) => t.id === created.id) ?? created;
    }
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks }));
    return created;
  };

  const updateTask = async (taskId: string, patch: TaskPatch) => {
    if (activeRoom) await window.ukihashi.updateTask(activeRoom.id, taskId, patch);
  };

  const deleteTask = async (taskId: string) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const tasks = await window.ukihashi.deleteTask(targetRoomId, taskId);
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks }));
    showToast('已删除任务', 'info');
  };

  const handleDispatchTask = async (
    task: NonNullable<RoomSnapshot['tasks']>[number],
    agent: AgentProfile
  ) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const res = await window.ukihashi.dispatchTask(targetRoomId, task.id, agent.id);
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks: res.tasks }));
    if (activeRoomIdRef.current === targetRoomId) {
      showRoomDiscussion();
    }
    if (res.woken) {
      showToast(`已派发并唤醒 @${agent.name}`, 'success');
    } else {
      showToast(`已排入等待领取：@${agent.name} 尚未挂起监听`, 'info');
    }
  };

  const handleCopyAgentPrompt = (agent: AgentProfile, resumeOnly: boolean) => {
    if (!activeRoom) return;
    const text = resumeOnly
      ? '继续监听'
      : `调用 ukihashi_join(roomId: "${activeRoom.id}", agentName: "${agent.name}") 接入浮橋室「${activeRoom.name}」，看完上下文后按协议回复或直接调用 ukihashi_wait_for_turn 静默待命。`;
    void navigator.clipboard.writeText(text);
    const repoFolder = activeRoom.repoPath
      ? activeRoom.repoPath.split(/[/\\]/).filter(Boolean).pop() || activeRoom.repoPath
      : null;
    showToast(
      resumeOnly
        ? `已复制「继续监听」，粘贴到 ${agent.name} 窗口即可恢复挂起`
        : repoFolder
          ? `已复制 ${agent.name} 接入指令，请在打开 ${repoFolder} 目录的窗口中粘贴`
          : `已复制 ${agent.name} 的接入命令，粘贴到外部窗口即可加入`,
      'success'
    );
  };

  const openInspector = (tab: InspectorTab) => {
    setSettingsOpen(false);
    setActiveTab(tab);
    toggleInspector(true);
  };

  const commands: CommandItem[] = [
    ...rooms.map((room) => ({
      id: room.id, group: '房间', label: room.name,
      hint: room.id === activeRoom?.id ? '当前房间' : undefined,
      icon: MessageSquare,
      run: () => {
        showRoomDiscussion();
        if (room.id !== activeRoom?.id) void handleSelectRoom(room.id);
      },
    })),
    ...(activeRoom ? [
      { id: 'discussion', group: '当前房间', label: '返回讨论', icon: MessageSquare, run: () => showRoomDiscussion() },
      { id: 'new-terminal', group: '当前房间', label: '打开新终端', icon: TerminalIcon, run: () => void handleCreateTerminal() },
      { id: 'tasks-panel', group: '当前房间', label: '查看房间任务', icon: Columns3, run: () => openInspector('tasks') },
      { id: 'tasks-board', group: '当前房间', label: '展开完整 5 列任务看板', icon: Columns3, run: () => handleOpenBoardTab() },
      { id: 'files', group: '当前房间', label: '浏览项目文件', icon: FolderTree, run: () => openInspector('files') },
      { id: 'worktrees', group: '当前房间', label: '查看 Worktrees', icon: FolderGit2, run: () => openInspector('worktrees') },
      { id: 'approvals', group: '当前房间', label: '查看命令审批', icon: ShieldAlert, run: () => openInspector('approvals') },
      { id: 'room-settings', group: '当前房间', label: '房间设置与共享规范', icon: Sliders, run: () => setRoomSettingsTarget(activeRoom) },
      ...(snapshot?.agents ?? []).map((agent) => ({
        id: agent.id, group: '房间成员', label: agent.name, hint: '打开配置', icon: UserRound,
        run: () => {
          setSettingsOpen(false);
          setAgentModal({ open: true, agent });
        },
      })),
    ] : []),
    { id: 'create-room', group: '操作', label: '新建房间', icon: Plus, run: () => { setCreateRoomInitialRepo(null); setCreateRoomOpen(true); } },
    { id: 'connect', group: '操作', label: '接入 Agent', hint: 'MCP / API Key / CLI', icon: Link2, run: () => setConnectOpen(true) },
    { id: 'settings', group: '操作', label: '打开设置', icon: Settings, run: () => setSettingsOpen(true) },
  ];

  const handleBindRepo = async () => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const dir = await window.ukihashi.pickDirectory();
    if (!dir) return;
    try {
      const next = await window.ukihashi.updateRoom(targetRoomId, { repoPath: dir });
      applyRoomSnapshot(targetRoomId, next);
      showToast('已绑定 Git 仓库并初始化隔离 Worktree', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleUpdateAppSettings = async (next: AppSettings) => {
    setAppSettings(next);
    const res = await window.ukihashi.updateAppSettings(next);
    setAppSettings(res.appSettings);
    setDetectedClis(res.detectedClis);
    setRemoteStatus(res.remoteStatus);
  };

  const densityClass =
    appSettings?.fontSize === 'compact'
      ? 'text-[13px]'
      : appSettings?.fontSize === 'comfortable'
        ? 'text-[15px]'
        : 'text-sm';

  const toggleTheme = () => {
    if (!appSettings) return;
    void handleUpdateAppSettings({
      ...appSettings,
      theme: resolvedDark ? 'light' : 'dark',
    });
  };

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[var(--ag-canvas)] text-[var(--ag-text)] ${densityClass}`}
    >
      {/* Topbar ONLY shown for full-page Settings or Remote Client (normal workspace uses Orca 3-column full-height layout) */}
      {(settingsOpen || remoteSession) && (
        <header className="drag-region flex h-10 shrink-0 items-center justify-between gap-3 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] pl-[78px] pr-3 select-none">
          <div className="no-drag flex items-center gap-2 text-xs">
            <img src="./ukihashi.png" alt="" className="h-5 w-5 rounded" />
            <span className="font-semibold text-[var(--ag-text)]">Ukihashi</span>
            {settingsOpen && (
              <>
                <span className="text-[var(--ag-text-muted)]">/</span>
                <span className="font-medium text-[var(--ag-text-secondary)]">设置</span>
              </>
            )}
          </div>

          <div className="no-drag flex items-center gap-1">
            {!remoteSession && (
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                title="搜索 (⌘K)"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title="切换明暗主题"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              title="设置 (⌘,)"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                settingsOpen
                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
      )}

      {portFallbackBanner && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-600 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>
              首选端口 <code>{portFallbackBanner.from}</code> 已被占用，本地 MCP 网桥已切换至{' '}
              <code>{portFallbackBanner.actualUrl}</code>。静态 MCP 配置（如 Codex / Antigravity）需更新端口或释放原端口后重启。
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setConnectOpen(true)}
              className="rounded border border-amber-500/40 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-500/15"
            >
              查看新配置
            </button>
            <button
              type="button"
              onClick={() => setPortFallbackBanner(null)}
              className="text-[11px] opacity-75 hover:opacity-100"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* Main Content, Settings Page, or Remote Room Client */}
      <main className="flex min-h-0 flex-1">
        {settingsOpen && appSettings && policy && storageInfo && remoteStatus ? (
          <SettingsView
            appSettings={appSettings}
            policy={policy}
            detectedClis={detectedClis}
            storageInfo={storageInfo}
            remoteStatus={remoteStatus}
            activeRoomId={activeRoom?.id ?? null}
            onUpdateAppSettings={handleUpdateAppSettings}
            onUpdatePolicy={async (nextPolicy) => {
              const saved = await window.ukihashi.updatePolicy(nextPolicy);
              setPolicy(saved);
            }}
            onRescanClis={async () => {
              const nextClis = await window.ukihashi.detectClis();
              setDetectedClis(nextClis);
              showToast('已完成本地 CLI 路径重新探测', 'success');
            }}
            onInstallCodexMcp={async () => {
              const res = await window.ukihashi.installCodexMcp();
              setStorageInfo(res.storageInfo);
              showToast(res.message, res.ok ? 'success' : 'error');
            }}
            onInstallAntigravityMcp={async () => {
              const res = await window.ukihashi.installAntigravityMcp();
              setStorageInfo(res.storageInfo);
              showToast(res.message, res.ok ? 'success' : 'error');
            }}
            onRotateRemoteToken={async () => {
              const res = await window.ukihashi.rotateRemoteToken();
              setAppSettings(res.appSettings);
              setRemoteStatus(res.remoteStatus);
              showToast('已重置 Remote Bridge 访问密钥', 'success');
            }}
            onOpenDataDir={() => window.ukihashi.openPath(storageInfo.userDataDir)}
            onClose={() => setSettingsOpen(false)}
          />
        ) : remoteSession ? (
          <RemoteRoomView
            session={remoteSession}
            sendShortcut={appSettings?.sendShortcut}
            onSelectRoom={(roomId) =>
              setRemoteSession((prev) => (prev ? { ...prev, activeRoomId: roomId } : prev))
            }
            onDisconnect={() => {
              setRemoteSession(null);
              showToast('已断开远端浮橋室联机', 'info');
            }}
          />
        ) : (
          <>
            {sidebarOpen && (
              <>
                <Sidebar
                  width={sidebarWidth}
                  rooms={rooms}
                activeRoom={activeRoom}
                agents={snapshot?.agents ?? []}
                mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                agentActivities={snapshot?.agentActivities ?? []}
                tasks={snapshot?.tasks ?? []}
                pendingApprovalsCount={pendingApprovals.length}
                serverUrl={serverUrl}
                resolvedDark={resolvedDark}
                onToggleSidebar={() => setSidebarOpen(false)}
                onToggleTheme={toggleTheme}
                onOpenCommandMenu={() => setCommandOpen(true)}
                onSelectRoom={(id) => void handleSelectRoom(id)}
                onOpenCreateRoom={(repoPath) => {
                  setCreateRoomInitialRepo(repoPath ?? null);
                  setCreateRoomOpen(true);
                }}
                onOpenRoomSettings={(room) => setRoomSettingsTarget(room)}
                onDeleteRoom={(id) => {
                  const target = rooms.find((r) => r.id === id);
                  if (!target) return;
                  setDeleteRoomConfirm({
                    room: target,
                    cleanupWorktrees: Boolean(target.repoPath),
                  });
                }}
                onOpenAgentModal={(agent) => setAgentModal({ open: true, agent })}
                onSetLeadAgent={async (agentId) => {
                  if (!activeRoom) return;
                  const targetRoomId = activeRoom.id;
                  try {
                    if (agentId) {
                      const target = snapshot?.agents.find((a) => a.id === agentId);
                      const next = await window.ukihashi.updateRoom(targetRoomId, {
                        mode: 'coordinator',
                        leadAgentId: agentId,
                        ...(activeRoom.maxAutoTurns === 6 ? { maxAutoTurns: 0 } : {}),
                      });
                      applyRoomSnapshot(targetRoomId, next);
                      showToast(`👑 已将 ${target?.name ?? '该成员'} 设为主控（智能收口）`, 'success');
                    } else {
                      const next = await window.ukihashi.updateRoom(targetRoomId, {
                        mode: 'peer',
                        leadAgentId: null,
                      });
                      applyRoomSnapshot(targetRoomId, next);
                      showToast('已收回皇冠，切回平级模式', 'info');
                    }
                  } catch (err) {
                    if (String((err as Error)?.message ?? '').includes('ROOM_BUSY_LEAD_LOCKED')) {
                      return;
                    }
                    throw err;
                  }
                }}
                onWakeAgent={async (agentId) => {
                  if (!activeRoom) return;
                  const target = snapshot?.agents.find((a) => a.id === agentId);
                  await window.ukihashi.wakeAgent(activeRoom.id, agentId);
                  showToast(
                    target?.provider === 'mcp_external'
                      ? `已向 ${target.name} 发送实时唤醒信号`
                      : `已触发 ${target?.name ?? 'Agent'} 立即运行`,
                    'info'
                  );
                }}
                onStopAgent={async (agentId) => {
                  if (!activeRoom) return;
                  await window.ukihashi.stopAgent(activeRoom.id, agentId);
                  showToast('已停止当前 Agent', 'info');
                }}
                onResetAgentSession={async (agentId) => {
                  if (!activeRoom) return;
                  await window.ukihashi.resetAgentSession(activeRoom.id, agentId);
                  showToast('已重置会话上下文', 'success');
                }}
                onPingMcpAgent={async (agentId) => {
                  if (!activeRoom) return;
                  const res = await window.ukihashi.pingMcpAgent(activeRoom.id, agentId);
                  showToast(res.message, res.ok ? 'success' : 'error');
                }}
                onCopyAgentPrompt={handleCopyAgentPrompt}
                onJumpToApprovals={() => openInspector('approvals')}
                onJumpToTasks={() => openInspector('tasks')}
                onResumeRoom={async () => {
                  if (!activeRoom || activeRoom.status === 'active') return;
                  await window.ukihashi.togglePause(activeRoom.id);
                  showToast('已恢复房间自动接力', 'success');
                }}
                onOpenConnectModal={() => setConnectOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenJoinRemote={() => setJoinRemoteOpen(true)}
              />
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="调整侧边栏宽度"
                  title="拖拽调整宽度（双击复位）"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    startResize('left', e.clientX);
                  }}
                  onDoubleClick={() => {
                    setSidebarWidth(232);
                    window.localStorage.setItem('ukihashi:sidebarWidth', '232');
                  }}
                  className={`relative z-20 -mx-[2px] w-[4px] shrink-0 cursor-col-resize bg-[var(--ag-accent)] transition-opacity duration-150 ${
                    resizingSide === 'left'
                      ? 'opacity-65'
                      : 'opacity-0 hover:opacity-45'
                  }`}
                />
              </>
            )}

            <div className="flex min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
              {/* Orca-Style Strictly Left-Aligned Top Tab Bar (40px, never shifts when opening tabs!) */}
              <div
                className={`drag-region flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] pr-2.5 select-none ${
                  sidebarOpen ? 'pl-2' : 'pl-[78px]'
                }`}
              >
                {/* Left-aligned Tab Strip: Pinned Chat Tab + Rightward Dynamic Tabs + "+" New Terminal */}
                <div
                  role="tablist"
                  aria-label="主画布标签页"
                  className="no-drag flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
                >
                  {!sidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      title="展开侧边栏"
                      aria-expanded="false"
                      className="ukihashi-press mr-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                  )}

                  {activeRoom && (() => {
                    const hasWorkingAgent =
                      Object.keys(activeStreamingByAgent).length > 0 ||
                      (snapshot?.agents ?? []).some(
                        (a) => a.status === 'working' || a.status === 'thinking'
                      );
                    return (
                    <>
                      {/* Pinned Far-Left Room Chat Tab (NEVER jumps!) */}
                      <button
                        type="button"
                        role="tab"
                        aria-selected={showingChat}
                        onClick={showRoomDiscussion}
                        title={
                          hasWorkingAgent ? `${activeRoom.name} · Agent 正在执行` : activeRoom.name
                        }
                        className={`ukihashi-press inline-flex h-7 max-w-[200px] shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs transition ${
                          showingChat
                            ? 'bg-[var(--ag-elevated)] font-medium text-[var(--ag-text)] shadow-sm ring-1 ring-[var(--ag-border)]'
                            : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        {hasWorkingAgent ? (
                          <OrbitalSpinner className="h-3.5 w-3.5 text-[var(--ag-accent)]" />
                        ) : (
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        )}
                        <span className="truncate">{activeRoom.name}</span>
                      </button>

                      {/* Dynamic Tabs Opened Rightward (Files / Terminals / Expanded Task Board) */}
                      {activeRoomTabs.map((tab) => {
                        const isActive = activeCenterTab?.id === tab.id;
                        const label =
                          tab.kind === 'file'
                            ? tab.name
                            : tab.kind === 'terminal'
                              ? tab.session.title
                              : '任务看板';
                        const titleText =
                          tab.kind === 'file'
                            ? tab.path
                            : tab.kind === 'terminal'
                              ? `${tab.session.title} · ${tab.session.cwd}`
                              : '完整 5 列任务看板';

                        return (
                          <div
                            key={tab.id}
                            role="tab"
                            aria-selected={isActive}
                            onMouseDown={(e) => {
                              if (e.button === 1) {
                                e.preventDefault();
                                handleCloseCenterTab(activeRoom.id, tab.id);
                              }
                            }}
                            className={`ukihashi-tab-in group flex h-7 max-w-[176px] shrink-0 items-center gap-1 rounded-md pl-2 pr-1 text-xs transition ${
                              isActive
                                ? 'bg-[var(--ag-elevated)] font-medium text-[var(--ag-text)] shadow-sm ring-1 ring-[var(--ag-border)]'
                                : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setActiveCenterTabByRoom((prev) => ({
                                  ...prev,
                                  [activeRoom.id]: tab.id,
                                }))
                              }
                              title={titleText}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            >
                              {tab.kind === 'file' ? (
                                renderTabFileIcon(tab.name)
                              ) : tab.kind === 'terminal' ? (
                                <span className="relative inline-flex shrink-0 items-center">
                                  <TerminalIcon className="h-3.5 w-3.5 opacity-80" />
                                  {tab.session.alive && (
                                    <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-1 ring-[var(--ag-surface)]" />
                                  )}
                                </span>
                              ) : (
                                <Columns3 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                              )}
                              <span className="truncate">{label}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCloseCenterTab(activeRoom.id, tab.id);
                              }}
                              aria-label={`关闭 ${label}`}
                              title="关闭标签页"
                              className={`ukihashi-press inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] ${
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

                      {/* Orca-style "+" Button Right After Tabs: Opens New Interactive Terminal */}
                      <button
                        type="button"
                        onClick={() => void handleCreateTerminal()}
                        title={
                          activeRoom.repoPath
                            ? `在 ${activeRoom.repoPath} 中打开新终端`
                            : '打开新终端'
                        }
                        aria-label="打开新终端"
                        className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </>
                    );
                  })()}
                </div>

                {/* Right-side Quiet Room Controls */}
                <div className="no-drag flex shrink-0 items-center gap-1">
                  {activeRoom && (
                    activeRoom.repoPath ? (
                      <button
                        type="button"
                        onClick={() => openInspector('files')}
                        title={`当前工作目录：${activeRoom.repoPath}`}
                        className="hidden h-6 items-center gap-1 rounded-md px-1.5 font-mono text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] xl:inline-flex"
                      >
                        <FolderOpen className="h-3 w-3 shrink-0" />
                        <span className="max-w-28 truncate">
                          {activeRoom.repoPath.split(/[/\\]/).filter(Boolean).pop() || activeRoom.repoPath}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleBindRepo()}
                        title="绑定房间工作目录"
                        className="hidden h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-amber-600 transition hover:bg-amber-500/10 dark:text-amber-400 xl:inline-flex"
                      >
                        <FolderOpen className="h-3 w-3 shrink-0" />
                        绑定目录
                      </button>
                    )
                  )}

                  {pendingApprovals.length > 0 && !inspectorOpen && (
                    <button
                      type="button"
                      onClick={() => openInspector('approvals')}
                      title="查看待审批命令"
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-red-500/10 px-2 text-xs font-medium tabular-nums text-red-500 transition hover:bg-red-500/15"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {pendingApprovals.length}
                    </button>
                  )}

                  {activeRoom && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await window.ukihashi.togglePause(activeRoom.id);
                        }}
                        title={activeRoom.status === 'active' ? '暂停自动接力' : '恢复自动接力'}
                        className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition ${
                          activeRoom.status === 'paused'
                            ? 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400'
                            : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        {activeRoom.status === 'active' ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            恢复
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await window.ukihashi.emergencyStop(activeRoom.id);
                          showToast('已急停所有自动唤醒与执行', 'info');
                        }}
                        title="急停"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                      >
                        <OctagonX className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {!sidebarOpen && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCommandOpen(true)}
                        title="搜索 (⌘K)"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <Search className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={toggleTheme}
                        title="切换明暗主题"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        title="设置 (⌘,)"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleInspector()}
                    title={inspectorOpen ? '收起右侧面板' : '展开右侧面板（任务 / 文件 / 分支 / 审批）'}
                    aria-expanded={inspectorOpen}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                      inspectorOpen
                        ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                        : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                    }`}
                  >
                    <PanelRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Center Tab Content Area */}
              <div className={showingChat ? 'flex min-h-0 flex-1' : 'hidden'}>
                  <ChatPane
                  room={activeRoom}
                  visible={showingChat && !settingsOpen && !remoteSession}
                  resolvedDark={resolvedDark}
                  agents={snapshot?.agents ?? []}
                  agentActivities={snapshot?.agentActivities ?? []}
                  messages={snapshot?.messages ?? []}
                  pendingApprovals={pendingApprovals}
                  streamingByAgent={activeStreamingByAgent}
                  sendShortcut={appSettings?.sendShortcut}
                  drafts={roomDrafts}
                  onDraftsChange={setRoomDrafts}
                  attachmentsByRoom={roomAttachments}
                  onAttachmentsByRoomChange={setRoomAttachments}
                  attachmentPreviews={roomAttachmentPreviews}
                  onAttachmentPreviewsChange={setRoomAttachmentPreviews}
                  replyToByRoom={roomReplyTo}
                  onReplyToByRoomChange={setRoomReplyTo}
                  onCopyAgentPrompt={handleCopyAgentPrompt}
                  onOpenFile={handleOpenFileTab}
                  onSendMessage={async (body, replyTo, attachments) => {
                    if (!activeRoom) return;
                    await window.ukihashi.postMessage({
                      roomId: activeRoom.id,
                      body,
                      replyTo,
                      attachments,
                    });
                  }}
                  onJumpToApprovals={() => openInspector('approvals')}
                  onQuickApprove={(id) => void window.ukihashi.resolveApproval(id, 'approved')}
                  onQuickReject={(id) =>
                    void window.ukihashi.resolveApproval(id, 'rejected', { note: '顶部横幅快捷拒绝' })
                  }
                  onStopAgent={async (agentId) => {
                    if (!activeRoom) return;
                    await window.ukihashi.stopAgent(activeRoom.id, agentId);
                    showToast('已停止当前 Agent', 'info');
                  }}
                  onRetryAgent={async (agentId) => {
                    if (!activeRoom) return;
                    await window.ukihashi.wakeAgent(activeRoom.id, agentId);
                    showToast('已重新触发执行', 'info');
                  }}
                  onContinueRoom={async (mode) => {
                    if (!activeRoom) return;
                    const targetRoomId = activeRoom.id;
                    const res = await window.ukihashi.continueRoom(targetRoomId, mode);
                    if (res.room) {
                      patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, room: res.room! }));
                    }
                    showToast(
                      res.wokenAgents.length > 0
                        ? `已恢复接力并唤醒 ${res.wokenAgents.join('、')}`
                        : '已恢复房间自动接力',
                      'success'
                    );
                  }}
                  onResolveDecisionGate={async (messageId, resolution) => {
                    if (!activeRoom) return;
                    const res = await window.ukihashi.resolveDecisionGate(
                      activeRoom.id,
                      messageId,
                      resolution
                    );
                    showToast(
                      resolution.kind === 'reject'
                        ? `已打回返工${res.wokenAgents.length > 0 ? `并唤醒 ${res.wokenAgents.join('、')}` : ''}`
                        : `已拍板确认${res.wokenAgents.length > 0 ? `并唤醒 ${res.wokenAgents.join('、')}` : ''}`,
                      resolution.kind === 'reject' ? 'info' : 'success'
                    );
                  }}
                  onOpenConnectModal={() => setConnectOpen(true)}
                  onNotifyError={(msg) => showToast(msg, 'error')}
                />
              </div>

              {showingBoard && activeRoom && (
                <TaskBoard
                  key={activeRoom.id}
                  tasks={snapshot?.tasks ?? []}
                  agents={snapshot?.agents ?? []}
                  messages={snapshot?.messages ?? []}
                  worktrees={snapshot?.worktrees ?? []}
                  resolvedDark={resolvedDark}
                  onCreateTask={createTask}
                  onUpdateTask={updateTask}
                  onDeleteTask={deleteTask}
                  onDispatchTask={handleDispatchTask}
                  onCopyAgentPrompt={handleCopyAgentPrompt}
                  onOpenConnectModal={() => setConnectOpen(true)}
                  onOpenDiscussion={() => showRoomDiscussion()}
                  onViewAgentDiff={
                    activeRoom.repoPath
                      ? async (agentId, agentName, agentColor) => {
                          setDiffReviewTarget({ agentId, agentName, agentColor });
                        }
                      : undefined
                  }
                />
              )}

              {showingFilePreview && activeRoom && activeFileTab && (
                <FilePreviewPane
                  key={`${activeRoom.id}:${activeFileTab.path}`}
                  roomId={activeRoom.id}
                  filePath={activeFileTab.path}
                  hasWorkspace={Boolean(activeRoom.repoPath)}
                  onSavedToWorkspace={(relativePath, name) => {
                    const roomId = activeRoom.id;
                    const oldId = activeFileTab.id;
                    setFileTreeRefreshToken((n) => n + 1);
                    setCenterTabsByRoom((prev) => {
                      const list = prev[roomId] ?? [];
                      const deduped = list.filter((t) => t.id !== oldId && t.id !== relativePath);
                      return {
                        ...prev,
                        [roomId]: [
                          ...deduped,
                          { kind: 'file', id: relativePath, path: relativePath, name },
                        ],
                      };
                    });
                    setActiveCenterTabByRoom((prev) => ({ ...prev, [roomId]: relativePath }));
                    showToast(`已保存到工作区：${relativePath}`, 'success');
                  }}
                  onOpenLinkedFile={handleOpenFileTab}
                  onOpenExternal={(p) => window.ukihashi.openPath(p)}
                  onRevealPath={(p) => window.ukihashi.revealPath(p)}
                />
              )}

              {/* Keep room terminals mounted so switching tabs never loses live shell state */}
              {activeRoom &&
                activeRoomTerminalTabs.map((tab) => {
                  const isVisible =
                    activeCenterTab?.kind === 'terminal' && activeCenterTab.id === tab.id;
                  return (
                    <div
                      key={tab.id}
                      className={isVisible ? 'flex min-h-0 flex-1' : 'hidden'}
                    >
                      <TerminalPane
                        session={tab.session}
                        visible={isVisible && !settingsOpen && !remoteSession}
                        resolvedDark={resolvedDark}
                        onRestart={() =>
                          handleRestartTerminal(activeRoom.id, tab.id, tab.session.cwd)
                        }
                        onOpenPath={(p) => window.ukihashi.openPath(p)}
                      />
                    </div>
                  );
                })}
            </div>

            {inspectorOpen && policy && (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="调整检查面板宽度"
                  title="拖拽调整宽度（双击复位）"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    startResize('right', e.clientX);
                  }}
                  onDoubleClick={() => {
                    setInspectorWidth(308);
                    window.localStorage.setItem('ukihashi:inspectorWidth', '308');
                  }}
                  className={`relative z-20 -mx-[2px] w-[4px] shrink-0 cursor-col-resize bg-[var(--ag-accent)] transition-opacity duration-150 ${
                    resizingSide === 'right'
                      ? 'opacity-65'
                      : 'opacity-0 hover:opacity-45'
                  }`}
                />
                <InspectorPane
                  width={inspectorWidth}
                  activeTab={activeTab}
                  onChangeTab={setActiveTab}
                  room={activeRoom}
                  agents={snapshot?.agents ?? []}
                  tasks={snapshot?.tasks ?? []}
                  resolvedDark={resolvedDark}
                  activeFilePath={activeFileTab?.path ?? null}
                  fileTreeRefreshToken={fileTreeRefreshToken}
                  approvals={snapshot?.approvals ?? []}
                  worktrees={snapshot?.worktrees ?? []}
                  policy={policy}
                  defaultMergeStrategy={appSettings?.defaultMergeStrategy}
                  onCreateTask={createTask}
                  onUpdateTask={updateTask}
                  onDeleteTask={deleteTask}
                  onDispatchTask={handleDispatchTask}
                  onCopyAgentPrompt={handleCopyAgentPrompt}
                  onOpenConnectModal={() => setConnectOpen(true)}
                  onExpandTaskBoard={handleOpenBoardTab}
                  onResolveApproval={async (id, decision, opts) => {
                    await window.ukihashi.resolveApproval(id, decision, opts);
                  }}
                  onOpenGlobalPolicySettings={() => setSettingsOpen(true)}
                  onBindRepo={handleBindRepo}
                  onOpenFile={handleOpenFileTab}
                  onMentionFile={handleMentionFile}
                  onRefreshWorktrees={async () => {
                    if (!activeRoom) return;
                    const targetRoomId = activeRoom.id;
                    const worktrees = await window.ukihashi.refreshWorktrees(targetRoomId);
                    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, worktrees }));
                  }}
                  onViewDiff={async (agentId, agentName, agentColor) => {
                    if (!activeRoom) return;
                    setDiffReviewTarget({ agentId, agentName, agentColor });
                  }}
                  onSyncWorktree={async (agentId) => {
                    if (!activeRoom) return;
                    const targetRoomId = activeRoom.id;
                    const res = await window.ukihashi.syncWorktree(targetRoomId, agentId);
                    applyRoomSnapshot(targetRoomId, res.snapshot);
                    showToast(res.message, res.ok ? 'success' : 'error');
                  }}
                  onMergeWorktree={async (agentId, strategy) => {
                    if (!activeRoom) return;
                    const targetRoomId = activeRoom.id;
                    const res = await window.ukihashi.mergeWorktree(targetRoomId, agentId, strategy);
                    applyRoomSnapshot(targetRoomId, res.snapshot);
                    showToast(res.message, res.ok ? 'success' : 'error');
                  }}
                  onRemoveWorktree={async (agentId) => {
                    if (!activeRoom) return;
                    const wt = snapshot?.worktrees.find((w) => w.agentId === agentId);
                    const check = await window.ukihashi.checkWorktreeRemoval(activeRoom.id, agentId);
                    setRemoveWorktreeConfirm({
                      roomId: activeRoom.id,
                      agentId,
                      agentName: wt?.agentName ?? 'Agent',
                      dirtyFiles: check.dirtyFiles,
                      aheadCount: check.aheadCount,
                      branchName: check.branchName,
                      deleteBranch: false,
                    });
                  }}
                  onOpenPath={(p) => window.ukihashi.openPath(p)}
                />
              </>
            )}
          </>
        )}
      </main>

      {/* Modals & Toast */}
      {commandOpen && <CommandMenu items={commands} onClose={() => setCommandOpen(false)} />}
      {connectOpen && (
        <ConnectModal
          key={activeRoom?.id ?? ''}
          roomId={activeRoom?.id ?? null}
          roomRepoPath={activeRoom?.repoPath ?? null}
          resolvedDark={resolvedDark}
          agents={snapshot?.agents ?? []}
          mcpTelemetry={snapshot?.mcpTelemetry ?? []}
          discoveredAgents={discoveredAgents}
          storageInfo={storageInfo}
          onInstallCodexMcp={async () => {
            const res = await window.ukihashi.installCodexMcp();
            setStorageInfo(res.storageInfo);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onInstallAntigravityMcp={async () => {
            const res = await window.ukihashi.installAntigravityMcp();
            setStorageInfo(res.storageInfo);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onInstallMcpClient={async (clientId) => {
            const res = await window.ukihashi.installMcpClient(clientId);
            setStorageInfo(res.storageInfo);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onRefreshDiscovery={async () => {
            const [nextStorage, nextDiscovered] = await Promise.all([
              window.ukihashi.getStorageInfo(),
              window.ukihashi.discoverAgents(),
            ]);
            setStorageInfo(nextStorage);
            setDiscoveredAgents(nextDiscovered);
          }}
          onInstallHookClient={async (clientId) => {
            const res = await window.ukihashi.installHookClient(clientId);
            setStorageInfo(res.storageInfo);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onUninstallHookClient={async (clientId) => {
            const res = await window.ukihashi.uninstallHookClient(clientId);
            setStorageInfo(res.storageInfo);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onPingMcpAgent={async (agentId) => {
            if (!activeRoom) return;
            const res = await window.ukihashi.pingMcpAgent(activeRoom.id, agentId);
            showToast(res.message, res.ok ? 'success' : 'error');
          }}
          onQuickAddAgent={async (preset) => {
            if (!activeRoom) return;
            const targetRoomId = activeRoom.id;
            const baseName = (preset.name || '').trim() || preset.provider;
            const existingAgents = snapshot?.agents ?? [];
            const sameName = existingAgents.find(
              (a) => a.name.trim().toLowerCase() === baseName.toLowerCase()
            );

            // Upgrade an existing external MCP placeholder in-place to zero-paste managed mode
            if (sameName && sameName.provider === 'mcp_external') {
              const next = await window.ukihashi.upsertAgent({
                id: sameName.id,
                roomId: targetRoomId,
                name: sameName.name,
                role: sameName.role,
                provider: preset.provider,
                command: preset.command,
                args: preset.args,
                color: sameName.color || preset.color,
                systemPrompt: sameName.systemPrompt,
                sessionId: preset.sessionId ?? sameName.sessionId,
              });
              applyRoomSnapshot(targetRoomId, next);
              showToast(
                preset.sessionId
                  ? `已将 ${sameName.name} 切换为免切窗续聊模式`
                  : `已将 ${sameName.name} 升级为免切窗自动运行`,
                'success'
              );
              return;
            }

            let agentName = baseName;
            if (sameName) {
              let suffix = 2;
              while (
                existingAgents.some(
                  (a) => a.name.trim().toLowerCase() === `${baseName}-${suffix}`.toLowerCase()
                )
              ) {
                suffix += 1;
              }
              agentName = `${baseName}-${suffix}`;
            }

            const next = await window.ukihashi.upsertAgent({
              roomId: targetRoomId,
              name: agentName,
              role: activeRoom.mode === 'coordinator' ? 'worker' : 'peer',
              provider: preset.provider,
              command: preset.command,
              args: preset.args,
              color: preset.color,
              sessionId: preset.sessionId ?? null,
            });
            applyRoomSnapshot(targetRoomId, next);
            showToast(
              preset.sessionId ? `已导入 ${agentName} 历史会话并加入房间` : `已将 ${agentName} 加入房间`,
              'success'
            );
          }}
          onAddManagedAgent={(provider, preset) => {
            setConnectOpen(false);
            setAgentModal({ open: true, provider, preset });
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => setConnectOpen(false)}
        />
      )}

      {joinRemoteOpen && (
        <JoinRemoteModal
          onConnected={(session) => {
            setSettingsOpen(false);
            setRemoteSession(session);
            showToast(`已接入远端房间 (${session.baseUrl})`, 'success');
          }}
          onClose={() => setJoinRemoteOpen(false)}
        />
      )}

      {agentModal.open && activeRoom && (
        <AgentModal
          roomId={activeRoom.id}
          roomMode={activeRoom.mode}
          isLead={
            activeRoom.mode === 'coordinator' &&
            Boolean(agentModal.agent) &&
            agentModal.agent?.id === activeRoom.leadAgentId
          }
          resolvedDark={resolvedDark}
          initial={agentModal.agent}
          initialProvider={agentModal.provider}
          initialPreset={agentModal.preset}
          onSave={async (payload) => {
            const next = await window.ukihashi.upsertAgent(payload);
            applyRoomSnapshot(payload.roomId, next);
          }}
          onDelete={async (agentId) => {
            const targetRoomId = activeRoom.id;
            const next = await window.ukihashi.deleteAgent(targetRoomId, agentId);
            applyRoomSnapshot(targetRoomId, next);
          }}
          onClose={() => setAgentModal({ open: false })}
        />
      )}

      {createRoomOpen && (
        <CreateRoomModal
          defaultMode={appSettings?.defaultMode}
          defaultPeerStrategy={appSettings?.defaultPeerStrategy}
          initialRepoPath={createRoomInitialRepo}
          existingProjects={rooms
            .map((r) => r.repoPath)
            .filter((p): p is string => Boolean(p && p.trim()))}
          onCreate={async (input) => {
            const res = await window.ukihashi.createRoom({
              ...input,
              maxAutoTurns: appSettings?.defaultMaxAutoTurns ?? 6,
            });
            setRooms(res.rooms);
            setSnapshot(res.snapshot);
          }}
          onPickDirectory={() => window.ukihashi.pickDirectory()}
          onClose={() => {
            setCreateRoomOpen(false);
            setCreateRoomInitialRepo(null);
          }}
        />
      )}

      {roomSettingsTarget && (
        <RoomSettingsModal
          room={roomSettingsTarget}
          onPickDirectory={() => window.ukihashi.pickDirectory()}
          onScanProjectRules={(dir) => window.ukihashi.scanProjectRules(dir)}
          onSave={async (patch) => {
            const targetRoomId = roomSettingsTarget.id;
            const next = await window.ukihashi.updateRoom(targetRoomId, patch);
            if (next) {
              setRooms((prev) => prev.map((r) => (r.id === next.room.id ? next.room : r)));
              applyRoomSnapshot(targetRoomId, next);
            }
            showToast('房间设置已保存', 'success');
          }}
          onClose={() => setRoomSettingsTarget(null)}
        />
      )}

      {diffReviewTarget && activeRoom && (
        <DiffReviewModal
          roomId={activeRoom.id}
          agentId={diffReviewTarget.agentId}
          agentName={diffReviewTarget.agentName}
          agentColor={diffReviewTarget.agentColor}
          onSendFeedback={async (message) => {
            await window.ukihashi.postMessage({ roomId: activeRoom.id, body: message });
            setDiffReviewTarget(null);
            showRoomDiscussion();
            showToast(`已将 Diff 评审批注发回给 @${diffReviewTarget.agentName}`, 'success');
          }}
          onClose={() => setDiffReviewTarget(null)}
        />
      )}

      {deleteRoomConfirm && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteRoomConfirm(null);
          }}
          className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div className="ukihashi-floating w-full max-w-md rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ag-text)]">确认删除房间？</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ag-text-secondary)]">
              将永久删除房间 <strong className="text-[var(--ag-text)]">「{deleteRoomConfirm.room.name}」</strong> 的所有消息、任务与审批记录，并中止进行中的 Agent 监听。
            </p>
            {deleteRoomConfirm.room.repoPath && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
                <input
                  type="checkbox"
                  checked={deleteRoomConfirm.cleanupWorktrees}
                  onChange={(e) =>
                    setDeleteRoomConfirm((prev) =>
                      prev ? { ...prev, cleanupWorktrees: e.target.checked } : prev
                    )
                  }
                />
                <span>同时清理该房间在磁盘上的 Git Worktree 与临时分支</span>
              </label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRoomConfirm(null)}
                className="ukihashi-press rounded-lg px-3 py-1.5 text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = deleteRoomConfirm;
                  setDeleteRoomConfirm(null);
                  const res = await window.ukihashi.deleteRoom(
                    target.room.id,
                    target.cleanupWorktrees
                  );
                  setRooms(res.rooms);
                  setSnapshot(res.snapshot);
                  showToast(`已删除房间「${target.room.name}」`, 'info');
                }}
                className="ukihashi-press rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {removeWorktreeConfirm && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setRemoveWorktreeConfirm(null);
          }}
          className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div className="ukihashi-floating w-full max-w-md rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ag-text)]">
              移除 {removeWorktreeConfirm.agentName} 的 Worktree？
            </h2>
            {removeWorktreeConfirm.dirtyFiles.length > 0 ? (
              <div className="mt-2.5 rounded-lg border border-red-500/35 bg-red-500/[0.08] p-2.5 text-xs text-red-500">
                <div className="font-semibold">
                  警告：检测到 {removeWorktreeConfirm.dirtyFiles.length} 个未提交/未跟踪文件，移除将永久丢弃这些改动！
                </div>
                <div className="mt-1.5 max-h-28 space-y-0.5 overflow-y-auto font-mono text-[11px]">
                  {removeWorktreeConfirm.dirtyFiles.slice(0, 12).map((f) => (
                    <div key={f} className="truncate">
                      • {f}
                    </div>
                  ))}
                  {removeWorktreeConfirm.dirtyFiles.length > 12 && (
                    <div>…还有 {removeWorktreeConfirm.dirtyFiles.length - 12} 个文件</div>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--ag-text-secondary)]">
                工作区干净，没有未提交修改。
                {removeWorktreeConfirm.aheadCount > 0 &&
                  `（分支尚有 ${removeWorktreeConfirm.aheadCount} 个未合入 commit）`}
              </p>
            )}
            {removeWorktreeConfirm.branchName && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
                <input
                  type="checkbox"
                  checked={removeWorktreeConfirm.deleteBranch}
                  onChange={(e) =>
                    setRemoveWorktreeConfirm((prev) =>
                      prev ? { ...prev, deleteBranch: e.target.checked } : prev
                    )
                  }
                />
                <span className="truncate">
                  同时强制删除分支 <code>{removeWorktreeConfirm.branchName}</code>
                </span>
              </label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemoveWorktreeConfirm(null)}
                className="ukihashi-press rounded-lg px-3 py-1.5 text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = removeWorktreeConfirm;
                  setRemoveWorktreeConfirm(null);
                  const next = await window.ukihashi.removeWorktree(
                    target.roomId,
                    target.agentId,
                    target.deleteBranch
                  );
                  applyRoomSnapshot(target.roomId, next);
                  showToast('已清理 Worktree', 'info');
                }}
                className="ukihashi-press rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
              >
                {removeWorktreeConfirm.dirtyFiles.length > 0 ? '强制移除（丢弃改动）' : '确认移除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="ukihashi-toast-in ukihashi-floating fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--ag-text)] backdrop-blur-md"
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : toast.tone === 'error' ? (
            <AlertCircle className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-red-500" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
