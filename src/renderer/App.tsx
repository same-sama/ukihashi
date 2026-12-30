import { ModalBackdrop } from './components/ModalBackdrop';
import { TitlebarNavControls } from './components/TitlebarNavControls';
import { confirmAction } from './utils/confirm';
import { chatFontSize, workspaceLayout } from './utils/layout';
import {
  EMPTY_NAV_HISTORY,
  canGoBack as canNavGoBack,
  canGoForward as canNavGoForward,
  pruneNavHistory,
  pushNavHistory,
  stepNavHistory,
  type NavHistoryState,
  type NavLocation,
} from './utils/navHistory';
import { buildMemberReconnectPrompt } from '../shared/connect-modal';
import { WorkspaceActions } from './components/Workspace';
import { taskCodes } from './utils/workspace';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Inbox,
  AlertCircle,
  ArrowRightLeft,
  ArrowRightToLine,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Columns3,
  Copy,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  Info,
  Link2,
  MessageSquare,
  Moon,
  OctagonX,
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
  Trash2,
  UserRound,
  Workflow,
} from 'lucide-react';
import type {
  AgentProfile,
  AttentionItem,
  AppSettings,
  ApprovalRequest,
  DetectedCli,
  DiscoveredAgent,
  GitBranchInfo,
  Message,
  MessageAttachment,
  PolicyConfig,
  ProjectDirInfo,
  RemoteBridgeStatus,
  Room,
  RoomActivityTone,
  RoomLiveSummary,
  RoomSnapshot,
  ScratchDirInfo,
  StorageInfo,
  UkihashiEvent,
  WorkspaceHandoffDraft,
  WorkspaceHandoffPreview,
  WorktreeInfo,
} from '../shared/types';
import { isRoomLeadAgent, localizeRoomLockError } from '../shared/room-locks';
import { useT } from './i18n';
import { appMessages } from './i18n/messages/app';
import { attentionMessages } from './i18n/messages/attention';
import { AgentAvatar } from './components/AgentAvatar';
import { CenterSplitPane, type SplitWorkbenchItem } from './components/CenterSplitPane';
import { ChatPane } from './components/ChatPane';
import type { CommandItem } from './components/CommandMenu';
import { FilePreviewPane } from './components/FilePreviewPane';
import { FileTreeTab } from './components/FileTreeTab';
import { InspectorPane, type InspectorTab } from './components/InspectorPane';
import {
  SURFACE_POPOVER_WIDTH,
  SurfaceLauncher,
  getSurfaceTabLabel,
  getSurfaceTabTooltip,
  renderSurfaceTabBadge,
  renderSurfaceTabIcon,
} from './components/PaneLauncher';
import { StableLabel } from './components/StableLabel';
import { SubagentThreadView } from './components/SubagentDrawer';
import { TahoeMenu, type TahoeMenuEntry } from './components/TahoeMenu';
import { TasksTab } from './components/TasksTab';
import {
  WorkbenchTabBar,
  renderWorkbenchFileIcon,
  type WorkbenchTabItem,
} from './components/WorkbenchTabBar';
import { type DeliverAction } from './components/WorkspaceRunCard';
import { WorkspaceRunsTab } from './components/WorkspaceRunsTab';
import { OneLightDot, TahoeButton } from './components/TahoePrimitives';
import type { AgentPresetDraft, ManagedAgentProvider } from './components/Modals';
import {
  extractParentDirs,
  getFolderBaseName,
  getProjectDisplayName,
  normalizeProjectPath,
} from '../shared/project-dir';
import { removeProjectRooms } from './utils/project-removal';
import type { RemoteSession } from './components/RemoteRoomView';
import type { SettingsCategory } from './components/SettingsView';
import {
  DeferredAgentModal,
  DeferredAttentionCenter,
  DeferredCommandMenu,
  DeferredConnectModal,
  DeferredCreateProjectModal,
  DeferredCreateRoomWizard,
  DeferredDiffReviewModal,
  DeferredJoinRemoteModal,
  DeferredPromoteScratchModal,
  DeferredRemoteRoomView,
  DeferredRoomSettingsModal,
  DeferredTaskReview,
  DeferredWorkspaceHandoffModal,
  PaneSkeleton,
  SettingsView,
  TerminalPane,
} from './components/DeferredPanes';
import { Sidebar } from './components/Sidebar';
import type { NewTask, TaskPatch } from './components/TaskBoard';
import {
  resolveLeadAgent,
  type ChatViewMode,
} from './utils/timeline';
import { useStabilizedDisplayAgents } from './utils/agent-status-stability';
import {
  appendRoomDraftToken,
  clearRoomDraftState,
  setAttachmentPreviews,
  setAttachmentsByRoom,
  setDrafts,
  setReplyToByRoom,
  useDraftStore,
} from './stores/draftStore';
import {
  clearAgentStream,
  clearRoomStreams,
  handleAgentStatusForStream,
  handleAgentStream,
  handleAgentsUpdatedForStream,
  setActiveStreamingRoom,
  useRoomStreaming,
  useStreamingRoomIds,
} from './stores/streamingStore';
import {
  EMPTY_WORKBENCH_STATE,
  closeSplitPaneInWorkbench,
  closeWorkbenchItem,
  hasInternalWorkbenchDrag,
  markTerminalExitedInWorkbench,
  moveWorkbenchItem,
  openAgentInWorkbench,
  openDiffInWorkbench,
  openFileInWorkbench,
  openLauncherInWorkbench,
  openRightSurfaceInWorkbench,
  openSurfaceInWorkbench,
  openTerminalInWorkbench,
  openThreadInWorkbench,
  parseDragPayload,
  replaceFilePathInWorkbench,
  replaceTerminalSessionInWorkbench,
  serializeDragPayload,
  type DockLocation,
  type DraggedWorkbenchPayload,
  type RightSurfaceKind,
  type RightWorkbenchItem,
  type RoomWorkbenchState,
  type SplitSide,
  type WorkbenchItem,
} from './utils/workbench';

type ToastTone = 'info' | 'success' | 'error';

const DEFAULT_INSPECTOR_WIDTH = 340;
const MIN_INSPECTOR_WIDTH = 280;
const COMFORTABLE_PREVIEW_WIDTH = 468;
const CENTER_CHAT_TAB_ID = '__center_chat__';
const EMPTY_DRAFTS: Record<string, string> = Object.freeze({});
const EMPTY_ATTACHMENTS: Record<string, MessageAttachment[]> = Object.freeze({});
const EMPTY_PREVIEWS: Record<string, string> = Object.freeze({});
const EMPTY_STREAMING: Record<string, { agentName: string; text: string }> = Object.freeze({});
const EMPTY_EXPANDED_DIRS: string[] = [];

const LazyDiffReviewPane = lazy(() =>
  import('./components/DiffReviewModal').then((m) => ({ default: m.DiffReviewPane }))
);

function DeferredDiffReviewPane(props: React.ComponentProps<typeof LazyDiffReviewPane>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <LazyDiffReviewPane {...props} />
    </Suspense>
  );
}

type ConnectedChatPaneProps = Omit<
  React.ComponentProps<typeof ChatPane>,
  | 'streamingByAgent'
  | 'drafts'
  | 'onDraftsChange'
  | 'attachmentsByRoom'
  | 'onAttachmentsByRoomChange'
  | 'attachmentPreviews'
  | 'onAttachmentPreviewsChange'
  | 'replyToByRoom'
  | 'onReplyToByRoomChange'
>;

const ConnectedChatPane = React.memo(function ConnectedChatPane(props: ConnectedChatPaneProps) {
  const { drafts, attachmentsByRoom, attachmentPreviews, replyToByRoom } = useDraftStore();
  const streamingByAgent = useRoomStreaming(props.room?.id ?? null);
  return (
    <ChatPane
      {...props}
      streamingByAgent={streamingByAgent}
      drafts={drafts}
      onDraftsChange={setDrafts}
      attachmentsByRoom={attachmentsByRoom}
      onAttachmentsByRoomChange={setAttachmentsByRoom}
      attachmentPreviews={attachmentPreviews}
      onAttachmentPreviewsChange={setAttachmentPreviews}
      replyToByRoom={replyToByRoom}
      onReplyToByRoomChange={setReplyToByRoom}
    />
  );
});

type ConnectedSubagentThreadViewProps = Omit<
  React.ComponentProps<typeof SubagentThreadView>,
  'streamingByAgent' | 'composerState' | 'activeWorkbenchDrag' | 'onSendDirectToWorker'
> & {
  activeWorkbenchDrag: DraggedWorkbenchPayload | null;
  onSendDirectToWorker: (
    workerName: string,
    text: string,
    attachments?: MessageAttachment[]
  ) => Promise<void>;
};

const ConnectedSubagentThreadView = React.memo(function ConnectedSubagentThreadView({
  activeWorkbenchDrag,
  onSendDirectToWorker,
  ...props
}: ConnectedSubagentThreadViewProps) {
  const { drafts, attachmentsByRoom, attachmentPreviews } = useDraftStore();
  const streamingByAgent = useRoomStreaming(props.room?.id ?? null);
  const composerState = useMemo(
    () => ({
      drafts,
      setDrafts,
      attachmentsByRoom,
      setAttachmentsByRoom,
      attachmentPreviews,
      setAttachmentPreviews,
    }),
    [drafts, attachmentsByRoom, attachmentPreviews]
  );
  return (
    <SubagentThreadView
      {...props}
      streamingByAgent={streamingByAgent}
      composerState={composerState}
      activeWorkbenchDrag={activeWorkbenchDrag}
      onSendDirectToWorker={onSendDirectToWorker}
    />
  );
});

type ConnectedCenterSplitPaneProps = Omit<
  React.ComponentProps<typeof CenterSplitPane>,
  'streamingByAgent' | 'memberComposer'
> & {
  activeWorkbenchDrag: DraggedWorkbenchPayload | null;
  onSendDirectToWorker: (
    workerName: string,
    text: string,
    attachments?: MessageAttachment[]
  ) => Promise<void>;
};

const ConnectedCenterSplitPaneWithAgent = React.memo(function ConnectedCenterSplitPaneWithAgent({
  activeWorkbenchDrag,
  onSendDirectToWorker,
  ...props
}: ConnectedCenterSplitPaneProps) {
  const { drafts, attachmentsByRoom, attachmentPreviews } = useDraftStore();
  const streamingByAgent = useRoomStreaming(props.room.id);
  const memberComposer = useMemo(
    () => ({
      activeWorkbenchDrag,
      composerState: {
        drafts,
        setDrafts,
        attachmentsByRoom,
        setAttachmentsByRoom,
        attachmentPreviews,
        setAttachmentPreviews,
      },
      onSendDirectToWorker,
    }),
    [activeWorkbenchDrag, drafts, attachmentsByRoom, attachmentPreviews, onSendDirectToWorker]
  );
  return (
    <CenterSplitPane
      {...props}
      streamingByAgent={streamingByAgent}
      memberComposer={memberComposer}
    />
  );
});

const ConnectedCenterSplitPane = React.memo(function ConnectedCenterSplitPane({
  activeWorkbenchDrag,
  onSendDirectToWorker,
  ...props
}: ConnectedCenterSplitPaneProps) {
  const activeItem =
    (props.activeId ? props.items.find((i) => i.id === props.activeId) : null) ??
    props.items[0] ??
    null;
  const idleMemberComposer = useMemo(
    () => ({
      activeWorkbenchDrag,
      composerState: {
        drafts: EMPTY_DRAFTS,
        setDrafts,
        attachmentsByRoom: EMPTY_ATTACHMENTS,
        setAttachmentsByRoom,
        attachmentPreviews: EMPTY_PREVIEWS,
        setAttachmentPreviews,
      },
      onSendDirectToWorker,
    }),
    [activeWorkbenchDrag, onSendDirectToWorker]
  );

  if (activeItem?.kind === 'agent') {
    return (
      <ConnectedCenterSplitPaneWithAgent
        {...props}
        activeWorkbenchDrag={activeWorkbenchDrag}
        onSendDirectToWorker={onSendDirectToWorker}
      />
    );
  }
  return (
    <CenterSplitPane
      {...props}
      streamingByAgent={EMPTY_STREAMING}
      memberComposer={idleMemberComposer}
    />
  );
});

function mergeMessagesById(existing: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return existing;
  if (existing.length === 0) return [...incoming].sort((a, b) => a.id - b.id);
  const byId = new Map<number, Message>();
  for (const msg of existing) byId.set(msg.id, msg);
  for (const msg of incoming) byId.set(msg.id, msg);
  return Array.from(byId.values()).sort((a, b) => a.id - b.id);
}

function isPendingDecisionGateMessage(msg: Message): boolean {
  const gate = msg.metadata?.decisionGate as { status?: string } | undefined;
  return gate?.status === 'pending';
}

function getMaxInspectorWidth(): number {
  if (typeof window === 'undefined') return 720;
  return Math.max(460, Math.round(window.innerWidth * 0.6));
}

function formatSplitWidthCss(ratio: number): string {
  return `clamp(280px, ${Math.round(ratio * 1000) / 10}%, 100% - 300px)`;
}

export default function App() {
  const { t, locale, setPreference } = useT(appMessages);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<RemoteBridgeStatus | null>(null);
  const [detectedClis, setDetectedClis] = useState<DetectedCli[]>([]);
  const [discoveredAgents, setDiscoveredAgents] = useState<DiscoveredAgent[]>([]);
  const [serverUrl, setServerUrl] = useState('http://127.0.0.1:18761');
  const [inspectorExpanded, setInspectorExpanded] = useState(false);
  const [chatViewModeByRoom, setChatViewModeByRoom] = useState<Record<string, ChatViewMode>>({});
  const [registeredProjects, setRegisteredProjects] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('ukihashi:registeredProjects');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
    } catch {
      return [];
    }
  });
  const [projectNames, setProjectNames] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem('ukihashi:projectNames');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim()) {
          const nk = normalizeProjectPath(k);
          if (nk) clean[nk] = v.trim();
        }
      }
      return clean;
    } catch {
      return {};
    }
  });
  const [lastProjectParentDir, setLastProjectParentDir] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('ukihashi:lastProjectParentDir') || null;
    } catch {
      return null;
    }
  });
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [expandedProjectSignal, setExpandedProjectSignal] = useState<{
    path: string;
    seq: number;
  } | null>(null);
  const [branchesByRoom, setBranchesByRoom] = useState<Record<string, GitBranchInfo[]>>({});
  const [focusedAgentId, setFocusedAgentId] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const [workbenchByRoom, setWorkbenchByRoom] = useState<Record<string, RoomWorkbenchState>>({});
  const [activeWorkbenchDrag, setActiveWorkbenchDrag] = useState<DraggedWorkbenchPayload | null>(null);
  const [centerDropSide, setCenterDropSide] = useState<SplitSide | null>(null);
  const [tabBarDropActive, setTabBarDropActive] = useState(false);
  const [roomHeaderMenuOpen, setRoomHeaderMenuOpen] = useState(false);
  const roomHeaderMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const shellRootRef = useRef<HTMLDivElement | null>(null);
  const activeResizeCleanupRef = useRef<(() => void) | null>(null);
  const [centerPlusMenuOpen, setCenterPlusMenuOpen] = useState(false);
  const [centerPlusMenuLeft, setCenterPlusMenuLeft] = useState(8);
  const centerHeaderRef = useRef<HTMLElement | null>(null);
  const centerPlusBtnRef = useRef<HTMLButtonElement | null>(null);
  const centerPlusMenuRef = useRef<HTMLDivElement | null>(null);
  const [openChatSearchNonce, setOpenChatSearchNonce] = useState(0);
  const [jumpMessageRequest, setJumpMessageRequest] = useState<{
    messageId: number;
    nonce: number;
  } | null>(null);
  const centerCanvasRef = useRef<HTMLDivElement | null>(null);
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem('ukihashi:centerSplitRatio'));
    return Number.isFinite(saved) && saved >= 0.28 && saved <= 0.72 ? saved : 0.48;
  });
  const [fileTreeRefreshToken, setFileTreeRefreshToken] = useState(0);
  const [fileTreeStateByRoom, setFileTreeStateByRoom] = useState<
    Record<string, { expandedDirs: string[]; selectedWorktreeId: string | null }>
  >({});
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const loadingOlderRef = useRef(false);
  const { t: attentionLabel } = useT(attentionMessages);
  const [attentionItems, setAttentionItems] = useState<AttentionItem[]>([]);
  const [attentionOpen, setAttentionOpen] = useState(false);
  useEffect(() => {
    let current = true;
    const off = window.ukihashi.onAttention(items => {
      current = false;
      setAttentionItems(items);
    });
    void window.ukihashi.getAttention().then(items => { if (current) setAttentionItems(items); });
    return () => { current = false; off(); };
  }, []);
  const [commandOpen, setCommandOpen] = useState(false);
  const streamingRoomIds = useStreamingRoomIds();
  const [portFallbackBanner, setPortFallbackBanner] = useState<{
    from: number;
    actualUrl: string;
  } | null>(null);
  const [deleteRoomConfirm, setDeleteRoomConfirm] = useState<{
    room: Room;
    cleanupWorktrees: boolean;
    cleanupScratch: boolean;
    scratchInfo: ScratchDirInfo | null;
  } | null>(null);
  const [deleteProjectConfirm, setDeleteProjectConfirm] = useState<{
    repoPath: string;
    label: string;
    roomIds: string[];
    deleteLocalFiles: boolean;
    dirInfo: ProjectDirInfo | null;
    loading: boolean;
    deleting: boolean;
    error: string | null;
  } | null>(null);
  const [promoteScratchTarget, setPromoteScratchTarget] = useState<{
    room: Room;
    scratchInfo: ScratchDirInfo;
    initialMode?: 'in_place' | 'target_dir';
    initialTargetDir?: string | null;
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
  const [keepOpenByRoom, setKeepOpenByRoom] = useState<Record<string, string[]>>({});
  const [settingsInitialCategory, setSettingsInitialCategory] = useState<SettingsCategory | undefined>(undefined);
  useEffect(() => {
    if (!settingsOpen) {
      setSettingsInitialCategory(undefined);
    }
  }, [settingsOpen]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [navHistory, setNavHistory] = useState<NavHistoryState>(EMPTY_NAV_HISTORY);
  const navHistoryRef = useRef<NavHistoryState>(EMPTY_NAV_HISTORY);
  const navApplyingTargetRef = useRef<NavLocation | null>(null);
  const handleNavigateHistoryRef = useRef<(delta: -1 | 1) => void>(() => {});
  const updateNavHistory = useCallback(
    (updater: (prev: NavHistoryState) => NavHistoryState) => {
      const next = updater(navHistoryRef.current);
      if (next !== navHistoryRef.current) {
        navHistoryRef.current = next;
        setNavHistory(next);
      }
    },
    []
  );
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Keep panel width across launches, but always start with the conversation in focus.
  const [inspectorPinned, setInspectorPinned] = useState(false);
  const toggleInspector = (next?: boolean) => {
    if (layout.drawer) {
      setDrawerOpen(next ?? !drawerOpen);
      setInspectorExpanded(false);
      return;
    }
    setInspectorPinned((prev) => {
      const val = typeof next === 'boolean' ? next : !prev;
      if (!val) setInspectorExpanded(false);
      return val;
    });
  };
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem('ukihashi:sidebarWidth'));
    return Number.isFinite(saved) && saved >= 216 && saved <= 360 ? saved : 232;
  });
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem('ukihashi:inspectorWidth'));
    const maxW = getMaxInspectorWidth();
    return Number.isFinite(saved) && saved >= MIN_INSPECTOR_WIDTH && saved <= maxW
      ? saved
      : DEFAULT_INSPECTOR_WIDTH;
  });

  const [resizingSide, setResizingSide] = useState<'left' | 'right' | 'split' | null>(null);

  const ensureRightPreviewWidth = (minWidth = COMFORTABLE_PREVIEW_WIDTH) => {
    setInspectorWidth((curr) => {
      const target = Math.min(minWidth, Math.round(window.innerWidth * 0.44), getMaxInspectorWidth());
      return curr < target ? Math.max(MIN_INSPECTOR_WIDTH, target) : curr;
    });
  };

  useEffect(() => {
    const onResize = () => {
      setWindowWidth(window.innerWidth);
      const maxW = getMaxInspectorWidth();
      setInspectorWidth((curr) => (curr > maxW ? maxW : curr));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Ensure drag overlay states never get stuck when drag ends outside window or via Escape
  useEffect(() => {
    const clearDrag = () => {
      setActiveWorkbenchDrag(null);
      setCenterDropSide(null);
      setTabBarDropActive(false);
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
    };
  }, []);

  useEffect(() => {
    return () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
    };
  }, []);

  const commitSidebarWidth = (next: number) => {
    const clamped = Math.max(216, Math.min(360, Math.round(next)));
    shellRootRef.current?.style.setProperty('--ag-sidebar-w', `${clamped}px`);
    setSidebarWidth(clamped);
    window.localStorage.setItem('ukihashi:sidebarWidth', String(clamped));
  };

  const commitInspectorWidth = (next: number) => {
    const max = getMaxInspectorWidth();
    const clamped = Math.max(MIN_INSPECTOR_WIDTH, Math.min(max, Math.round(next)));
    shellRootRef.current?.style.setProperty('--ag-inspector-w', `${clamped}px`);
    setInspectorWidth(clamped);
    window.localStorage.setItem('ukihashi:inspectorWidth', String(clamped));
  };

  const commitSplitRatio = (next: number) => {
    const clamped = Math.max(0.28, Math.min(0.72, Number(next.toFixed(3))));
    shellRootRef.current?.style.setProperty('--ag-split-w', formatSplitWidthCss(clamped));
    setSplitRatio(clamped);
    window.localStorage.setItem('ukihashi:centerSplitRatio', String(clamped));
  };

  const startResize = (
    side: 'left' | 'right',
    e: React.PointerEvent<HTMLDivElement>,
    initialWidth: number
  ) => {
    e.preventDefault();
    activeResizeCleanupRef.current?.();
    const handle = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const min = side === 'left' ? 216 : MIN_INSPECTOR_WIDTH;
    const max = side === 'left' ? 360 : getMaxInspectorWidth();
    const cssVar = side === 'left' ? '--ag-sidebar-w' : '--ag-inspector-w';
    let latest = initialWidth;

    handle.setPointerCapture?.(pointerId);
    setResizingSide(side);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      latest = Math.max(min, Math.min(max, Math.round(initialWidth + delta)));
      shellRootRef.current?.style.setProperty(cssVar, `${latest}px`);
    };

    const cleanup = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (handle.hasPointerCapture?.(pointerId)) {
        try {
          handle.releasePointerCapture(pointerId);
        } catch {
          // ignore
        }
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingSide(null);
      if (activeResizeCleanupRef.current === cleanup) {
        activeResizeCleanupRef.current = null;
      }
    };

    const onUp = (ev: PointerEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      latest = Math.max(min, Math.min(max, Math.round(initialWidth + delta)));
      cleanup();
      if (side === 'left') commitSidebarWidth(latest);
      else commitInspectorWidth(latest);
    };

    activeResizeCleanupRef.current = cleanup;
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startSplitResize = (splitSide: SplitSide, e: React.PointerEvent<HTMLDivElement>) => {
    const container = centerCanvasRef.current;
    if (!container) return;
    const totalWidth = container.getBoundingClientRect().width;
    if (totalWidth <= 0) return;

    e.preventDefault();
    activeResizeCleanupRef.current?.();
    const handle = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const initial = splitRatio;
    let latest = initial;

    handle.setPointerCapture?.(pointerId);
    setResizingSide('split');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const computeNext = (clientX: number) => {
      const delta = splitSide === 'left' ? clientX - startX : startX - clientX;
      const raw = initial + delta / totalWidth;
      return Math.max(0.28, Math.min(0.72, Number(raw.toFixed(3))));
    };

    const onMove = (ev: PointerEvent) => {
      latest = computeNext(ev.clientX);
      shellRootRef.current?.style.setProperty('--ag-split-w', formatSplitWidthCss(latest));
    };

    const cleanup = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (handle.hasPointerCapture?.(pointerId)) {
        try {
          handle.releasePointerCapture(pointerId);
        } catch {
          // ignore
        }
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingSide(null);
      if (activeResizeCleanupRef.current === cleanup) {
        activeResizeCleanupRef.current = null;
      }
    };

    const onUp = (ev: PointerEvent) => {
      latest = computeNext(ev.clientX);
      cleanup();
      commitSplitRatio(latest);
    };

    activeResizeCleanupRef.current = cleanup;
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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
  const [handoffSourceRoom, setHandoffSourceRoom] = useState<Room | null>(null);
  const [pendingHandoff, setPendingHandoff] = useState<{
    sourceRoom: Room;
    preview: WorkspaceHandoffPreview;
    draft: WorkspaceHandoffDraft;
  } | null>(null);
  const [roomSettingsTarget, setRoomSettingsTarget] = useState<Room | null>(null);
  const [roomSummariesById, setRoomSummariesById] = useState<Record<string, RoomLiveSummary>>({});
  const [unreadCountByRoom, setUnreadCountByRoom] = useState<Record<string, number>>({});
  const [diffReviewTarget, setDiffReviewTarget] = useState<{
    targetId: string;
    agentName: string;
    agentColor?: string;
    branchName?: string | null;
    initialFilePath?: string | null;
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
    if (!appSettings) return;
    document.documentElement.classList.toggle('dark', resolvedDark);
    try {
      window.localStorage.setItem('ukihashi:theme', resolvedDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [appSettings, resolvedDark]);

  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.classList.toggle('ukihashi-window-hidden', document.hidden);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      document.documentElement.classList.remove('ukihashi-window-hidden');
    };
  }, []);

  useEffect(() => {
    if (!centerPlusMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (centerPlusMenuRef.current?.contains(target)) return;
      if (centerPlusBtnRef.current?.contains(target)) return;
      setCenterPlusMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setCenterPlusMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [centerPlusMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (commandOpen || attentionOpen || document.querySelector('[role="dialog"], dialog[open]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((open) => !open);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === '\\') {
        const rid = activeRoomIdRef.current;
        if (!rid || settingsOpen) return;
        e.preventDefault();
        setInspectorExpanded(false);
        setWorkbenchByRoom((prev) => {
          const curr = prev[rid] ?? EMPTY_WORKBENCH_STATE;
          const splits = curr.items.filter((t) => t.dock === 'center-split');
          if (splits.length === 1 && splits[0].kind === 'launcher') {
            return { ...prev, [rid]: closeSplitPaneInWorkbench(curr).state };
          }
          return { ...prev, [rid]: openLauncherInWorkbench(curr, 'center-split', 'right') };
        });
      } else if (
        !e.isComposing &&
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        !settingsOpen &&
        !remoteSession &&
        (e.key === '[' || e.key === ']')
      ) {
        e.preventDefault();
        handleNavigateHistoryRef.current(e.key === '[' ? -1 : 1);
      } else if (e.key === 'Escape' && settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, settingsOpen, attentionOpen, remoteSession]);

  useEffect(() => {
    if (!window.ukihashi?.onMenuAction) return;
    return window.ukihashi.onMenuAction((action) => {
      if (action === 'open-attention') {
        setCommandOpen(false);
        setAttentionOpen(true);
        return;
      }
      setAttentionOpen(false);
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
    attentionOpen ||
    connectOpen ||
    agentModal.open ||
    createProjectOpen ||
    createRoomOpen ||
    Boolean(handoffSourceRoom) ||
    Boolean(roomSettingsTarget) ||
    Boolean(promoteScratchTarget) ||
    joinRemoteOpen ||
    Boolean(diffReviewTarget) ||
    Boolean(deleteRoomConfirm) ||
    Boolean(deleteProjectConfirm) ||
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
    if (settingsOpen || remoteSession || otherModalOpen || commandOpen) return;
    const onMouseUp = (event: MouseEvent) => {
      if (event.button === 3) {
        event.preventDefault();
        handleNavigateHistoryRef.current(-1);
      } else if (event.button === 4) {
        event.preventDefault();
        handleNavigateHistoryRef.current(1);
      }
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [settingsOpen, remoteSession, otherModalOpen, commandOpen]);

  useEffect(() => {
    void window.ukihashi.bootstrap().then((state) => {
      setActiveStreamingRoom(state.snapshot?.room.id ?? null);
      setRooms(state.rooms);
      setSnapshot(state.snapshot);
      if (state.roomSummaries) {
        setRoomSummariesById(state.roomSummaries);
      }
      setPolicy(state.policy);
      setAppSettings(state.appSettings);
      setPreference(state.appSettings.language);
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
      if (event.type === 'agent:stream') {
        handleAgentStream(event);
        return;
      }

      if (event.type === 'room:updated') {
        setRooms((list) => list.map((r) => (r.id === event.room.id ? event.room : r)));
        if (event.room.status === 'stopped') {
          clearRoomStreams(event.room.id);
        }
      } else if (event.type === 'agent:status') {
        handleAgentStatusForStream(event.roomId, event.agentId, event.status);
      } else if (event.type === 'agents:updated') {
        handleAgentsUpdatedForStream(event.roomId, event.agents);
      }

      setSnapshot((prev) => {
        if (!prev) return prev;
        switch (event.type) {
          case 'message:created': {
            if (event.roomId !== prev.room.id) return prev;
            if (prev.messages.some((m) => m.id === event.message.id)) return prev;
            const nextReplyCounts =
              event.message.replyTo != null
                ? {
                    ...(prev.replyCountsByMessageId ?? {}),
                    [event.message.replyTo]:
                      ((prev.replyCountsByMessageId ?? {})[event.message.replyTo] ?? 0) + 1,
                  }
                : prev.replyCountsByMessageId;
            const nextPendingGates = isPendingDecisionGateMessage(event.message)
              ? prev.pendingDecisionGateMessages?.some((m) => m.id === event.message.id)
                ? prev.pendingDecisionGateMessages
                : [...(prev.pendingDecisionGateMessages ?? []), event.message]
              : prev.pendingDecisionGateMessages;
            return {
              ...prev,
              messages: [...prev.messages, event.message],
              oldestMessageId: prev.oldestMessageId ?? event.message.id,
              totalMessageCount: (prev.totalMessageCount ?? prev.messages.length) + 1,
              replyCountsByMessageId: nextReplyCounts,
              pendingDecisionGateMessages: nextPendingGates,
            };
          }

          case 'message:updated': {
            if (event.roomId !== prev.room.id) return prev;
            const hasInMessages = prev.messages.some((m) => m.id === event.message.id);
            const nextMessages = hasInMessages
              ? prev.messages.map((m) => (m.id === event.message.id ? event.message : m))
              : prev.messages;
            const prevPending = prev.pendingDecisionGateMessages;
            let nextPending = prevPending;
            if (isPendingDecisionGateMessage(event.message)) {
              const list = prevPending ?? [];
              nextPending = list.some((m) => m.id === event.message.id)
                ? list.map((m) => (m.id === event.message.id ? event.message : m))
                : [...list, event.message];
            } else if (prevPending?.some((m) => m.id === event.message.id)) {
              nextPending = prevPending.filter((m) => m.id !== event.message.id);
            }
            if (nextMessages === prev.messages && nextPending === prevPending) return prev;
            return {
              ...prev,
              messages: nextMessages,
              pendingDecisionGateMessages: nextPending,
            };
          }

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
            if (event.room.id !== prev.room.id) return prev;
            return { ...prev, room: event.room };

          case 'approval:created':
            if (event.approval.roomId !== prev.room.id) return prev;
            // Notify in place. Only explicit navigation may change the active workbench.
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

          case 'usage:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, usage: event.usage };

          case 'worktree:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, worktrees: event.worktrees };

          case 'mcp:telemetry':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, mcpTelemetry: event.telemetry };

          case 'agent:activity':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, agentActivities: event.activities };

          case 'native-takeover:updated':
            if (event.roomId !== prev.room.id) return prev;
            return { ...prev, nativeTakeover: event.state };

          default:
            return prev;
        }
      });

      if (event.type === 'message:created') {
        const isBackgroundRoom =
          Boolean(activeRoomIdRef.current) && event.roomId !== activeRoomIdRef.current;
        const noticeType =
          typeof event.message.metadata?.noticeType === 'string'
            ? event.message.metadata.noticeType
            : '';
        const shouldCountUnread =
          isBackgroundRoom &&
          event.message.authorType !== 'user' &&
          (event.message.authorType === 'agent' ||
            Boolean(event.message.metadata?.decisionGate) ||
            Boolean(event.message.metadata?.gateReason) ||
            noticeType === 'worktree_merged');
        if (shouldCountUnread) {
          setUnreadCountByRoom((prev) => ({
            ...prev,
            [event.roomId]: (prev[event.roomId] ?? 0) + 1,
          }));
        }
      }

      if (
        event.type === 'agent:status' ||
        event.type === 'agents:updated' ||
        event.type === 'agent:activity' ||
        event.type === 'approval:created' ||
        event.type === 'approval:updated'
      ) {
        const rid =
          event.type === 'approval:created' || event.type === 'approval:updated'
            ? event.approval.roomId
            : event.roomId;
        setRoomSummariesById((prev) => {
          const base: RoomLiveSummary = prev[rid] ?? {
            roomId: rid,
            agentStatuses: {},
            pendingApprovalsCount: 0,
            hasNativeAttention: false,
          };
          if (event.type === 'agent:status') {
            return {
              ...prev,
              [rid]: {
                ...base,
                agentStatuses: { ...base.agentStatuses, [event.agentId]: event.status },
              },
            };
          }
          if (event.type === 'agents:updated') {
            const nextStatuses: Record<string, import('../shared/types').AgentStatus> = {};
            for (const ag of event.agents) {
              nextStatuses[ag.id] = ag.status;
            }
            return { ...prev, [rid]: { ...base, agentStatuses: nextStatuses } };
          }
          if (event.type === 'agent:activity') {
            const hasNativeAttention = event.activities.some(
              (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
            );
            return { ...prev, [rid]: { ...base, hasNativeAttention } };
          }
          if (event.type === 'approval:created') {
            if (event.approval.status !== 'pending') return prev;
            return {
              ...prev,
              [rid]: { ...base, pendingApprovalsCount: base.pendingApprovalsCount + 1 },
            };
          }
          if (event.type === 'approval:updated') {
            if (event.approval.status === 'pending') return prev;
            return {
              ...prev,
              [rid]: {
                ...base,
                pendingApprovalsCount: Math.max(0, base.pendingApprovalsCount - 1),
              },
            };
          }
          return prev;
        });
      }

      if (event.type === 'terminal:exit') {
        setWorkbenchByRoom((prev) => {
          const roomWb = prev[event.roomId];
          if (!roomWb) return prev;
          const next = markTerminalExitedInWorkbench(roomWb, event.sessionId, event.exitCode);
          return next === roomWb ? prev : { ...prev, [event.roomId]: next };
        });
      }
    });
  }, []);

  const activeRoom = snapshot?.room ?? null;
  const snapshotRef = useRef<RoomSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const currentReview = snapshot?.tasks.find(task => task.id === reviewId && task.status === 'review');
  const codes = useMemo(() => taskCodes(snapshot?.tasks ?? []), [snapshot?.tasks]);
  useEffect(() => { if (!currentReview) setReviewId(null); }, [currentReview]);
  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = activeRoom?.id ?? null;
  const selectRoomSeqRef = useRef(0);

  useEffect(() => {
    setActiveStreamingRoom(activeRoom?.id ?? null);
    loadingOlderRef.current = false;
    setLoadingOlderMessages(false);
    setRoomHeaderMenuOpen(false);
  }, [activeRoom?.id]);

  const requestDeleteRoom = useCallback(
    (id: string) => {
      const target = rooms.find((r) => r.id === id);
      if (!target) return;
      setDeleteRoomConfirm({
        room: target,
        cleanupWorktrees: false,
        cleanupScratch: false,
        scratchInfo: null,
      });
      if (!target.repoPath && target.scratchPath) {
        void window.ukihashi
          .inspectScratchDir(target.id)
          .then((info) => {
            setDeleteRoomConfirm((prev) =>
              prev && prev.room.id === target.id ? { ...prev, scratchInfo: info } : prev
            );
          })
          .catch(() => null);
      }
    },
    [rooms]
  );

  useEffect(() => {
    if (!activeRoom?.id) return;
    setUnreadCountByRoom((prev) => {
      if (!prev[activeRoom.id]) return prev;
      const next = { ...prev };
      delete next[activeRoom.id];
      return next;
    });
  }, [activeRoom?.id]);

  const roomActivityToneById = useMemo(() => {
    const map: Record<string, RoomActivityTone> = {};
    for (const r of rooms) {
      if (r.status === 'stopped') {
        map[r.id] = 'stopped';
        continue;
      }
      const isCurrent = r.id === snapshot?.room.id;
      const summary = roomSummariesById[r.id];
      const statuses = isCurrent
        ? (snapshot?.agents ?? []).map((a) => a.status)
        : Object.values(summary?.agentStatuses ?? {});
      const hasNativeAttention = isCurrent
        ? (snapshot?.agentActivities ?? []).some(
            (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
          )
        : Boolean(summary?.hasNativeAttention);
      const pendingAppCount = isCurrent
        ? (snapshot?.approvals ?? []).filter((a) => a.status === 'pending').length
        : (summary?.pendingApprovalsCount ?? 0);
      const hasStreaming = streamingRoomIds.has(r.id);

      if (attentionItems.some(item => item.roomId === r.id) || hasNativeAttention || pendingAppCount > 0 || statuses.includes('waiting_approval')) {
        map[r.id] = 'attention';
      } else if (
        hasStreaming ||
        statuses.includes('working') ||
        statuses.includes('thinking')
      ) {
        map[r.id] = 'working';
      } else if (statuses.includes('listening')) {
        map[r.id] = 'listening';
      } else if (r.status === 'paused') {
        map[r.id] = 'paused';
      } else {
        map[r.id] = 'idle';
      }
    }
    return map;
  }, [rooms, roomSummariesById, snapshot, streamingRoomIds, attentionItems]);

  const applyRoomSnapshot = (roomId: string, next: RoomSnapshot | null) => {
    if (!next) return;
    setSnapshot((prev) => {
      if (!prev || prev.room.id !== roomId) return prev;
      // Preserve older paginated history if the user already loaded earlier pages.
      if (
        prev.messages.length > 0 &&
        next.messages.length > 0 &&
        prev.oldestMessageId != null &&
        next.oldestMessageId != null &&
        prev.oldestMessageId < next.oldestMessageId
      ) {
        const mergedMessages = mergeMessagesById(prev.messages, next.messages);
        return {
          ...next,
          messages: mergedMessages,
          hasMoreMessages: prev.hasMoreMessages,
          oldestMessageId: prev.oldestMessageId,
          totalMessageCount: Math.max(
            prev.totalMessageCount ?? mergedMessages.length,
            next.totalMessageCount ?? mergedMessages.length
          ),
          replyCountsByMessageId: {
            ...(prev.replyCountsByMessageId ?? {}),
            ...(next.replyCountsByMessageId ?? {}),
          },
        };
      }
      return next;
    });
  };

  const patchRoomSnapshot = (
    roomId: string,
    updater: (prev: RoomSnapshot) => RoomSnapshot
  ) => {
    setSnapshot((prev) => (prev && prev.room.id === roomId ? updater(prev) : prev));
  };

  const chatMessages = useMemo(() => {
    const base = snapshot?.messages ?? [];
    const pendingGates = snapshot?.pendingDecisionGateMessages;
    if (!pendingGates || pendingGates.length === 0) return base;
    const existingIds = new Set(base.map((m) => m.id));
    const missingPending = pendingGates.filter(
      (m) => !existingIds.has(m.id) && isPendingDecisionGateMessage(m)
    );
    if (missingPending.length === 0) return base;
    return mergeMessagesById(missingPending, base);
  }, [snapshot?.messages, snapshot?.pendingDecisionGateMessages]);

  const handleLoadOlderMessages = useCallback(async () => {
    const current = snapshotRef.current;
    if (!current || !current.hasMoreMessages || loadingOlderRef.current) return;
    if (!window.ukihashi?.listMessagesPage) return;
    const targetRoomId = current.room.id;
    const beforeId = current.oldestMessageId ?? current.messages[0]?.id;
    if (beforeId == null) return;

    loadingOlderRef.current = true;
    setLoadingOlderMessages(true);
    try {
      const page = await window.ukihashi.listMessagesPage(targetRoomId, {
        beforeId,
        limit: 200,
      });
      setSnapshot((prev) => {
        if (!prev || prev.room.id !== targetRoomId) return prev;
        const mergedMessages = mergeMessagesById(page.messages, prev.messages);
        return {
          ...prev,
          messages: mergedMessages,
          hasMoreMessages: page.hasMore,
          oldestMessageId: page.oldestMessageId ?? prev.oldestMessageId,
          totalMessageCount: Math.max(
            prev.totalMessageCount ?? mergedMessages.length,
            page.totalCount
          ),
          replyCountsByMessageId: {
            ...(prev.replyCountsByMessageId ?? {}),
            ...(page.replyCounts ?? {}),
          },
        };
      });
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlderMessages(false);
    }
  }, []);

  const handleSearchRoomMessages = useCallback(async (query: string): Promise<Message[]> => {
    const targetRoomId = activeRoomIdRef.current;
    if (!targetRoomId || !window.ukihashi?.searchRoomMessages) return [];
    return window.ukihashi.searchRoomMessages(targetRoomId, query, 50);
  }, []);

  const handleJumpToMessage = useCallback(async (messageId: number): Promise<void> => {
    const current = snapshotRef.current;
    if (!current) return;
    if (current.messages.some((m) => m.id === messageId)) return;
    if (!window.ukihashi?.getMessageContext) return;
    const targetRoomId = current.room.id;
    const ctx = await window.ukihashi.getMessageContext(targetRoomId, messageId, 40);
    if (!ctx || ctx.messages.length === 0) return;

    setSnapshot((prev) => {
      if (!prev || prev.room.id !== targetRoomId) return prev;
      const mergedMessages = mergeMessagesById(prev.messages, ctx.messages);
      const maxCtxId = ctx.messages[ctx.messages.length - 1]?.id;
      const minCtxId = ctx.messages[0]?.id;
      const contiguousWithTail =
        !ctx.hasMoreAfter ||
        (prev.oldestMessageId != null && maxCtxId != null && maxCtxId >= prev.oldestMessageId);
      return {
        ...prev,
        messages: mergedMessages,
        oldestMessageId:
          contiguousWithTail && minCtxId != null
            ? Math.min(prev.oldestMessageId ?? minCtxId, minCtxId)
            : prev.oldestMessageId,
        hasMoreMessages: contiguousWithTail ? ctx.hasMoreBefore : prev.hasMoreMessages,
        replyCountsByMessageId: {
          ...(prev.replyCountsByMessageId ?? {}),
          ...(ctx.replyCounts ?? {}),
        },
      };
    });
  }, []);

  const pruneDeletedRooms = useCallback((deletedIds: string[]) => {
    if (deletedIds.length === 0) return;
    const idSet = new Set(deletedIds);
    const omitDeleted = <T,>(prev: Record<string, T>): Record<string, T> => {
      let changed = false;
      const next = { ...prev };
      for (const id of idSet) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    };
    setWorkbenchByRoom(omitDeleted);
    setBranchesByRoom(omitDeleted);
    setKeepOpenByRoom(omitDeleted);
    setChatViewModeByRoom(omitDeleted);
    setRoomSummariesById(omitDeleted);
    setUnreadCountByRoom(omitDeleted);
    setFileTreeStateByRoom(omitDeleted);
    for (const id of idSet) {
      clearRoomDraftState(id);
      clearRoomStreams(id);
    }
  }, []);

  const rawAgents = useMemo(() => snapshot?.agents ?? [], [snapshot?.agents]);
  const displayAgents = useStabilizedDisplayAgents(
    activeRoom?.id ?? null,
    activeRoom?.status,
    rawAgents
  );
  const activeWorkbench: RoomWorkbenchState = activeRoom
    ? (workbenchByRoom[activeRoom.id] ?? EMPTY_WORKBENCH_STATE)
    : EMPTY_WORKBENCH_STATE;

  const updateRoomWorkbench = (
    roomId: string,
    updater: (prev: RoomWorkbenchState) => RoomWorkbenchState
  ) => {
    setWorkbenchByRoom((prev) => {
      const curr = prev[roomId] ?? EMPTY_WORKBENCH_STATE;
      const next = updater(curr);
      return next === curr ? prev : { ...prev, [roomId]: next };
    });
  };

  const centerTabItems = activeWorkbench.items.filter(
    (t): t is SplitWorkbenchItem => t.dock === 'center-tab'
  );
  const centerSplitItems = activeWorkbench.items.filter(
    (t): t is SplitWorkbenchItem => t.dock === 'center-split'
  );
  const rightItems = activeWorkbench.items.filter(
    (t): t is RightWorkbenchItem => t.dock === 'right'
  );

  const activeCenterTab = activeWorkbench.activeCenterTabId
    ? (centerTabItems.find((t) => t.id === activeWorkbench.activeCenterTabId) ?? null)
    : null;
  const activeCenterSplit =
    centerSplitItems.length > 0
      ? ((activeWorkbench.activeCenterSplitId
          ? centerSplitItems.find((t) => t.id === activeWorkbench.activeCenterSplitId)
          : null) ?? centerSplitItems[0])
      : null;

  const activeFileTab = activeCenterTab?.kind === 'file' ? activeCenterTab : null;
  const activeDiffTab = activeCenterTab?.kind === 'diff' ? activeCenterTab : null;
  const activeAgentTab = activeCenterTab?.kind === 'agent' ? activeCenterTab : null;
  const activeLauncherTab = activeCenterTab?.kind === 'launcher' ? activeCenterTab : null;
  const activeRightItem = activeWorkbench.activeRightItemId
    ? (rightItems.find((t) => t.id === activeWorkbench.activeRightItemId) ?? null)
    : null;
  const highlightedFilePath =
    (activeRightItem?.kind === 'file' ? activeRightItem.path : null) ??
    (activeCenterSplit?.kind === 'file' ? activeCenterSplit.path : null) ??
    activeFileTab?.path ??
    null;

  const showingChat = !activeCenterTab;
  const showingFilePreview = activeCenterTab?.kind === 'file';
  const showingDiffTab = activeCenterTab?.kind === 'diff';
  const showingAgentTab = activeCenterTab?.kind === 'agent';
  const showingLauncherTab = activeCenterTab?.kind === 'launcher';
  const splitVisible = Boolean(activeRoom && activeCenterSplit);
  const layout = workspaceLayout(windowWidth, sidebarOpen ? sidebarWidth : 0, inspectorWidth, splitVisible);
  const inspectorOpen = layout.drawer ? drawerOpen : inspectorPinned;
  const drawerVisible = Boolean(layout.drawer && drawerOpen && activeRoom && policy);
  const effectiveInspectorWidth = layout.drawer
    ? Math.min(inspectorWidth, Math.max(260, windowWidth - 24))
    : layout.inspectorWidth;
  const centerHiddenByExpandedInspector = Boolean(
    activeRoom && inspectorOpen && inspectorExpanded && policy
  );
  useEffect(() => {
    setDrawerOpen(false);
    if (layout.drawer) setInspectorExpanded(false);
  }, [layout.drawer, activeRoom?.id]);
  useEffect(() => {
    if (!drawerOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"], dialog[open]')) {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [drawerOpen]);
  const pendingApprovals: ApprovalRequest[] = (snapshot?.approvals ?? []).filter(
    (a) => a.status === 'pending'
  );
  const centerOpenSurfaces = useMemo<RightSurfaceKind[]>(
    () =>
      activeWorkbench.items
        .filter(
          (t): t is Extract<WorkbenchItem, { kind: 'surface' }> =>
            t.dock === 'center-tab' && t.kind === 'surface'
        )
        .map((t) => t.surface),
    [activeWorkbench.items]
  );
  const hasOpenCenterRunsSurface = centerOpenSurfaces.includes('runs');
  const openTasksCount = (snapshot?.tasks ?? []).filter((t) => t.status !== 'done').length;
  const hasRunningTask = (snapshot?.tasks ?? []).some((t) => t.status === 'in_progress');
  const conflictCount = (snapshot?.worktrees ?? []).filter(
    (w) => w.conflictsWith.length > 0
  ).length;
  const showPendingDotOnCenterPlus =
    pendingApprovals.length > 0 && !hasOpenCenterRunsSurface && !showingLauncherTab;

  useEffect(() => {
    setCenterPlusMenuOpen(false);
  }, [activeRoom?.id]);

  useEffect(() => {
    if (centerTabItems.length === 0 && centerPlusMenuOpen) {
      setCenterPlusMenuOpen(false);
    }
  }, [centerTabItems.length, centerPlusMenuOpen]);

  const toggleCenterPlusMenu = () => {
    setRoomHeaderMenuOpen(false);
    setCenterPlusMenuOpen((prev) => {
      const next = !prev;
      if (next && centerHeaderRef.current && centerPlusBtnRef.current) {
        const headerRect = centerHeaderRef.current.getBoundingClientRect();
        const btnRect = centerPlusBtnRef.current.getBoundingClientRect();
        const rawLeft = btnRect.left - headerRect.left;
        const clamped = Math.max(
          8,
          Math.min(rawLeft, headerRect.width - SURFACE_POPOVER_WIDTH - 8)
        );
        setCenterPlusMenuLeft(clamped);
      }
      return next;
    });
  };

  const activeLeadAgent = useMemo(
    () => resolveLeadAgent(activeRoom, snapshot?.agents ?? []),
    [activeRoom, snapshot?.agents]
  );
  const activeCenterAgentName = activeLeadAgent
    ? showingChat
      ? activeLeadAgent.name
      : showingAgentTab && activeAgentTab
        ? activeAgentTab.agentName
        : null
    : null;
  const activeChatViewMode: ChatViewMode = activeLeadAgent
    ? 'mainline'
    : activeRoom
      ? (chatViewModeByRoom[activeRoom.id] ?? 'mainline')
      : 'mainline';

  const showRoomDiscussion = () => {
    setSettingsOpen(false);
    setInspectorExpanded(false);
    if (activeRoom) {
      updateRoomWorkbench(activeRoom.id, (curr) =>
        curr.activeCenterTabId ? { ...curr, activeCenterTabId: null } : curr
      );
    }
  };

  const handleOpenThreadInRight = (rootMessageId: number, label: string) => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    setSettingsOpen(false);
    setWorkbenchByRoom((prev) => {
      const currWb = prev[roomId] ?? EMPTY_WORKBENCH_STATE;
      const result = openThreadInWorkbench(currWb, { rootMessageId, label });
      return { ...prev, [roomId]: result.state };
    });
    toggleInspector(true);
    ensureRightPreviewWidth(COMFORTABLE_PREVIEW_WIDTH);
  };

  const handleLocateMessageFromThread = (messageId: number) => {
    showRoomDiscussion();
    setJumpMessageRequest({ messageId, nonce: Date.now() });
  };

  const handleOpenFileTab = (
    rawPath: string,
    preferredName?: string,
    worktreeId?: string | null,
    options?: { dock?: DockLocation; splitSide?: SplitSide; replaceLauncherId?: string | null }
  ) => {
    if (!activeRoom) return;
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const roomId = activeRoom.id;
    setSettingsOpen(false);

    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    const result = openFileInWorkbench(currWb, {
      path: trimmed,
      name: preferredName,
      worktreeId: worktreeId ?? null,
      dock: options?.dock,
      splitSide: options?.splitSide,
      replaceLauncherId: options?.replaceLauncherId,
    });
    setWorkbenchByRoom((prev) => ({ ...prev, [roomId]: result.state }));

    if (result.targetDock === 'right') {
      toggleInspector(true);
      ensureRightPreviewWidth(COMFORTABLE_PREVIEW_WIDTH);
    } else {
      setInspectorExpanded(false);
    }
  };

  const handleOpenDiffTab = (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null,
    initialFilePath?: string | null,
    dock?: DockLocation,
    replaceLauncherId?: string | null
  ) => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    const nonce = Date.now();
    setSettingsOpen(false);
    setDiffReviewTarget(null);

    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    const result = openDiffInWorkbench(currWb, {
      targetId,
      agentName,
      agentColor,
      branchName,
      initialFilePath,
      focusNonce: nonce,
      dock,
      replaceLauncherId,
    });
    setWorkbenchByRoom((prev) => ({ ...prev, [roomId]: result.state }));

    if (result.targetDock === 'right') {
      toggleInspector(true);
      ensureRightPreviewWidth(500);
    } else {
      setInspectorExpanded(false);
    }
  };

  const handleOpenAgentTab = (
    agentName: string,
    dock: 'center-split' | 'center-tab',
    replaceLauncherId?: string | null
  ) => {
    if (!activeRoom) return;
    setSettingsOpen(false);
    setInspectorExpanded(false);
    if (
      dock === 'center-tab' &&
      activeLeadAgent &&
      agentName.trim().toLowerCase() === activeLeadAgent.name.trim().toLowerCase()
    ) {
      updateRoomWorkbench(activeRoom.id, (curr) => {
        const cleaned = replaceLauncherId
          ? closeWorkbenchItem(curr, replaceLauncherId).state
          : curr;
        return { ...cleaned, activeCenterTabId: null };
      });
      return;
    }
    updateRoomWorkbench(activeRoom.id, (curr) =>
      openAgentInWorkbench(curr, { agentName, dock, replaceLauncherId })
    );
  };

  const handleOpenLauncher = (
    dock: 'center-split' | 'center-tab',
    splitSide?: SplitSide
  ) => {
    if (!activeRoom) return;
    setSettingsOpen(false);
    setInspectorExpanded(false);
    updateRoomWorkbench(activeRoom.id, (curr) =>
      openLauncherInWorkbench(curr, dock, splitSide)
    );
  };

  const handleOpenSurface = (
    surface: RightSurfaceKind,
    options?: { dock?: DockLocation; splitSide?: SplitSide; replaceLauncherId?: string | null }
  ) => {
    const dock: DockLocation = options?.dock ?? 'right';
    setSettingsOpen(false);
    if (dock === 'right') {
      toggleInspector(true);
    } else {
      setInspectorExpanded(false);
    }
    if (!activeRoom) return;
    updateRoomWorkbench(activeRoom.id, (curr) =>
      openSurfaceInWorkbench(curr, surface, {
        dock,
        splitSide: options?.splitSide,
        replaceLauncherId: options?.replaceLauncherId,
      })
    );
  };

  const handleCloseSplitPane = (roomId: string) => {
    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    const { state, closedTerminals } = closeSplitPaneInWorkbench(currWb);
    for (const sid of closedTerminals) {
      void window.ukihashi.terminalClose(sid);
    }
    setWorkbenchByRoom((prev) => ({ ...prev, [roomId]: state }));
  };

  const handleMoveWorkbenchItem = (
    roomId: string,
    itemId: string,
    targetDock: DockLocation,
    splitSide?: SplitSide
  ) => {
    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    const { state, moved } = moveWorkbenchItem(currWb, itemId, targetDock, splitSide);
    if (!moved) return;
    setSettingsOpen(false);
    setWorkbenchByRoom((prev) => ({ ...prev, [roomId]: state }));
    if (targetDock === 'right') {
      toggleInspector(true);
      if (moved.kind === 'terminal') {
        ensureRightPreviewWidth(420);
      } else if (moved.kind === 'file' || moved.kind === 'diff') {
        ensureRightPreviewWidth(moved.kind === 'diff' ? 500 : COMFORTABLE_PREVIEW_WIDTH);
      }
    } else {
      setInspectorExpanded(false);
    }
  };

  const handleDropToCenter = (
    payload: DraggedWorkbenchPayload,
    targetDock: 'center-split' | 'center-tab',
    splitSide?: SplitSide
  ) => {
    if (!activeRoom || payload.roomId !== activeRoom.id) return;
    setActiveWorkbenchDrag(null);
    setCenterDropSide(null);
    setTabBarDropActive(false);

    if (payload.source === 'tree' && payload.path) {
      handleOpenFileTab(payload.path, payload.name, payload.worktreeId ?? null, {
        dock: targetDock,
        splitSide,
      });
      return;
    }
    if (payload.id) {
      handleMoveWorkbenchItem(activeRoom.id, payload.id, targetDock, splitSide);
    }
  };

  const handleDropToRight = (payload: DraggedWorkbenchPayload) => {
    if (!activeRoom || payload.roomId !== activeRoom.id || !payload.id) return;
    setActiveWorkbenchDrag(null);
    setCenterDropSide(null);
    setTabBarDropActive(false);
    handleMoveWorkbenchItem(activeRoom.id, payload.id, 'right');
  };

  const handleFocusAgentRun = (agentId: string, dock: DockLocation = 'right') => {
    handleOpenSurface('runs', { dock });
    setFocusedAgentId(agentId);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      setFocusedAgentId((curr) => (curr === agentId ? null : curr));
    }, 2200);
  };

  const handleJumpToTask = (taskId: string, dock: DockLocation = 'right') => {
    handleOpenSurface('tasks', { dock });
    setFocusedTaskId(taskId);
    window.setTimeout(() => setFocusedTaskId(id => id === taskId ? null : id), 650);
  };

  const clearWorkbenchDrag = () => {
    setActiveWorkbenchDrag(null);
    setCenterDropSide(null);
    setTabBarDropActive(false);
  };

  const handleBranchesLoaded = (list: GitBranchInfo[]) => {
    if (!activeRoom) return;
    setBranchesByRoom((prev) => ({ ...prev, [activeRoom.id]: list }));
  };

  const handleWakeAgent = async (agentId: string) => {
    if (!activeRoom) return;
    const target = snapshot?.agents.find((a) => a.id === agentId);
    if (activeRoom.status === 'stopped') {
      showToast(t('headerStoppedBadge'), 'info');
      return;
    }
    await window.ukihashi.wakeAgent(activeRoom.id, agentId);
    showToast(t('toastAgentTriggered', { name: target?.name ?? 'Agent' }), 'info');
  };

  const handleStopAgent = async (agentId: string) => {
    if (!activeRoom) return;
    clearAgentStream(activeRoom.id, agentId);
    await window.ukihashi.stopAgent(activeRoom.id, agentId);
    showToast(t('toastAgentStopped'), 'info');
  };

  const handleResolveApproval = async (
    id: string,
    decision: 'approved' | 'rejected',
    opts?: { note?: string; editedCommand?: string }
  ) => {
    await window.ukihashi.resolveApproval(id, decision, opts);
  };

  const handleCreateWorktree = async (input: {
    agentId?: string | null;
    taskId?: string | null;
    baseBranch: string;
    branchName?: string;
    activate?: boolean;
  }) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    try {
      const res = await window.ukihashi.createWorktree(targetRoomId, input);
      applyRoomSnapshot(targetRoomId, res.snapshot);
      showToast(
        t('toastWorktreeCreated', {
          baseBranch: res.record.baseBranch,
          branchName: res.record.branchName,
        }),
        'success'
      );
    } catch (err) {
      showToast(t('toastWorktreeCreateFailed', { message: (err as Error).message }), 'error');
      throw err;
    }
  };

  const handleSwitchAgentWorktree = async (agentId: string, worktreeId: string) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    try {
      const res = await window.ukihashi.switchAgentWorktree(
        targetRoomId,
        agentId,
        worktreeId
      );
      applyRoomSnapshot(targetRoomId, res.snapshot);
      const isDetachedMcp =
        res.agent.provider === 'mcp_external' && res.agent.status !== 'listening';
      showToast(
        isDetachedMcp
          ? t('toastWorktreeSwitchedDetached', {
              name: res.agent.name,
              branchName: res.worktree.branchName,
            })
          : t('toastWorktreeSwitched', {
              name: res.agent.name,
              branchName: res.worktree.branchName,
            }),
        'success'
      );
    } catch (err) {
      showToast(t('toastSwitchFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleRefreshWorktrees = async () => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const worktrees = await window.ukihashi.refreshWorktrees(targetRoomId);
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, worktrees }));
  };

  const handleSyncWorktree = async (targetId: string) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const res = await window.ukihashi.syncWorktree(targetRoomId, targetId);
    applyRoomSnapshot(targetRoomId, res.snapshot);
    showToast(res.message, res.ok ? 'success' : 'error');
  };

  const handleRemoveWorktree = async (targetId: string) => {
    if (!activeRoom) return;
    const wt = snapshot?.worktrees.find(
      (w) => w.id === targetId || w.agentId === targetId
    );
    const check = await window.ukihashi.checkWorktreeRemoval(
      activeRoom.id,
      targetId
    );
    setRemoveWorktreeConfirm({
      roomId: activeRoom.id,
      agentId: targetId,
      agentName: wt?.agentName ?? wt?.label ?? 'Worktree',
      dirtyFiles: check.dirtyFiles,
      aheadCount: check.aheadCount,
      branchName: check.branchName,
      deleteBranch: false,
    });
  };

  const renderCenterSurface = (
    surface: RightSurfaceKind,
    dock: 'center-tab' | 'center-split'
  ): React.ReactNode => {
    if (!activeRoom) return null;
    const openDiffInDock = (
      targetId: string,
      agentName: string,
      agentColor?: string,
      branchName?: string | null,
      initialFilePath?: string | null
    ) => {
      handleOpenDiffTab(targetId, agentName, agentColor, branchName, initialFilePath, dock);
    };

    if (surface === 'files') {
      const roomId = activeRoom.id;
      const roomTreeState = fileTreeStateByRoom[roomId];
      return (
        <FileTreeTab
          room={activeRoom}
          worktrees={snapshot?.worktrees ?? []}
          activeFilePath={highlightedFilePath}
          refreshToken={fileTreeRefreshToken}
          expandedDirs={roomTreeState?.expandedDirs ?? EMPTY_EXPANDED_DIRS}
          onExpandedDirsChange={(dirs) => {
            setFileTreeStateByRoom((prev) => ({
              ...prev,
              [roomId]: {
                expandedDirs: dirs,
                selectedWorktreeId: prev[roomId]?.selectedWorktreeId ?? null,
              },
            }));
          }}
          selectedWorktreeId={roomTreeState?.selectedWorktreeId ?? null}
          onSelectedWorktreeIdChange={(wtId) => {
            setFileTreeStateByRoom((prev) => ({
              ...prev,
              [roomId]: {
                expandedDirs: prev[roomId]?.expandedDirs ?? EMPTY_EXPANDED_DIRS,
                selectedWorktreeId: wtId,
              },
            }));
          }}
          onBindRepo={handleBindRepo}
          onPromoteScratch={() => void openPromoteScratchModal(activeRoom)}
          onOpenFile={(relativePath, name, worktreeId) =>
            handleOpenFileTab(relativePath, name, worktreeId, { dock })
          }
          onDragStartFile={setActiveWorkbenchDrag}
          onDragEndFile={clearWorkbenchDrag}
          onOpenDiff={openDiffInDock}
          onMentionFile={handleMentionFile}
          onOpenPath={(p) => window.ukihashi.openPath(p)}
        />
      );
    }

    if (surface === 'tasks') {
      return (
        <TasksTab
          room={activeRoom}
          tasks={snapshot?.tasks ?? []}
          agents={displayAgents}
          messages={snapshot?.messages ?? []}
          usage={snapshot?.usage ?? null}
          worktrees={snapshot?.worktrees ?? []}
          approvals={snapshot?.approvals ?? []}
          branches={branchesByRoom[activeRoom.id]}
          onBranchesLoaded={handleBranchesLoaded}
          focusedTaskId={focusedTaskId}
          resolvedDark={resolvedDark}
          onCreateTask={createTask}
          onUpdateTask={updateTask}
          onDeleteTask={deleteTask}
          onDispatchTask={handleDispatchTask}
          onCopyAgentPrompt={handleCopyAgentPrompt}
          onOpenConnectModal={() => setConnectOpen(true)}
          onViewAgentDiff={
            activeRoom.repoPath
              ? async (targetId, agentName, agentColor, branchName) =>
                  openDiffInDock(targetId, agentName, agentColor, branchName ?? null, null)
              : undefined
          }
          onFocusAgentRun={(agentId) => handleFocusAgentRun(agentId, dock)}
          onSelectRoom={(id) => void handleSelectRoom(id)}
          onOpenFile={(relativePath, name, worktreeId) =>
            handleOpenFileTab(relativePath, name, worktreeId)
          }
        />
      );
    }

    if (!policy) return null;
    return (
      <WorkspaceRunsTab
        room={activeRoom}
        agents={displayAgents}
        tasks={snapshot?.tasks ?? []}
        worktrees={snapshot?.worktrees ?? []}
        approvals={snapshot?.approvals ?? []}
        policy={policy}
        agentActivities={snapshot?.agentActivities ?? []}
        mcpTelemetry={snapshot?.mcpTelemetry ?? []}
        branches={branchesByRoom[activeRoom.id]}
        onBranchesLoaded={handleBranchesLoaded}
        defaultMergeStrategy={appSettings?.defaultMergeStrategy}
        resolvedDark={resolvedDark}
        focusedAgentId={focusedAgentId}
        onBindRepo={handleBindRepo}
        onChangeRoomBaseBranch={handleChangeRoomBaseBranch}
        onCreateWorktree={handleCreateWorktree}
        onSwitchAgentWorktree={handleSwitchAgentWorktree}
        onRefreshWorktrees={handleRefreshWorktrees}
        onOpenDiff={openDiffInDock}
        onOpenTerminal={(cwd, title) => void handleCreateTerminal({ cwd, title, dock })}
        onSyncWorktree={handleSyncWorktree}
        onDeliverWorktree={handleDeliverWorktree}
        onRemoveWorktree={handleRemoveWorktree}
        onOpenPath={(p) => window.ukihashi.openPath(p)}
        onResolveApproval={handleResolveApproval}
        onOpenGlobalPolicySettings={() => setSettingsOpen(true)}
        onCopyAgentPrompt={handleCopyAgentPrompt}
        onWakeAgent={handleWakeAgent}
        onStopAgent={handleStopAgent}
        onJumpToTask={(taskId) => handleJumpToTask(taskId, dock)}
      />
    );
  };

  const handleCreateTerminal = async (options?: {
    cwd?: string;
    title?: string;
    dock?: DockLocation;
    replaceLauncherId?: string | null;
  }) => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    const dock: DockLocation = options?.dock ?? 'right';
    try {
      const session = await window.ukihashi.terminalCreate(roomId, {
        cwd: options?.cwd,
        title: options?.title,
      });
      setSettingsOpen(false);
      updateRoomWorkbench(roomId, (curr) =>
        openTerminalInWorkbench(curr, session, dock, options?.replaceLauncherId)
      );
      if (dock === 'right') {
        toggleInspector(true);
        ensureRightPreviewWidth(420);
      } else {
        setInspectorExpanded(false);
      }
    } catch (err) {
      showToast(t('toastTerminalOpenFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleDeliverWorktree = async (
    targetId: string,
    action: DeliverAction,
    options?: { commitMessage?: string; prTitle?: string }
  ) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    try {
      if (action === 'commit') {
        const res = await window.ukihashi.commitWorktree(
          targetRoomId,
          targetId,
          options?.commitMessage
        );
        applyRoomSnapshot(targetRoomId, res.snapshot);
        showToast(res.message, res.ok ? 'success' : 'error');
      } else if (action === 'squash' || action === 'merge') {
        const res = await window.ukihashi.mergeWorktree(targetRoomId, targetId, action, {
          commitMessage: options?.commitMessage,
        });
        applyRoomSnapshot(targetRoomId, res.snapshot);
        showToast(res.message, res.ok ? 'success' : 'error');
      } else if (action === 'push') {
        const res = await window.ukihashi.pushWorktree(targetRoomId, targetId, {
          autoCommitMessage: options?.commitMessage,
        });
        applyRoomSnapshot(targetRoomId, res.snapshot);
        showToast(res.message, res.ok ? 'success' : 'error');
      } else if (action === 'pr') {
        const res = await window.ukihashi.createPullRequest(targetRoomId, targetId, {
          title: options?.prTitle,
        });
        applyRoomSnapshot(targetRoomId, res.snapshot);
        if (res.ok && res.url && res.mode === 'gh') {
          void window.ukihashi.openExternal(res.url);
        }
        showToast(res.message, res.ok ? 'success' : 'error');
      }
    } catch (err) {
      showToast(t('toastDeliverFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleRestartTerminal = async (roomId: string, oldSessionId: string, cwd?: string) => {
    await window.ukihashi.terminalClose(oldSessionId).catch(() => null);
    try {
      const fresh = await window.ukihashi.terminalCreate(roomId, { cwd });
      updateRoomWorkbench(roomId, (curr) =>
        replaceTerminalSessionInWorkbench(curr, oldSessionId, fresh)
      );
    } catch (err) {
      showToast(t('toastTerminalRestartFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleCopyHandoffPack = async (agentName: string) => {
    if (!activeRoom) return;
    try {
      const pack = await window.ukihashi.buildHandoff({
        roomId: activeRoom.id,
        fromAgent: agentName,
      });
      await navigator.clipboard.writeText(pack.promptText);
      showToast(t('toastHandoffPackCopied', { name: agentName }), 'success');
    } catch (err) {
      showToast(t('toastHandoffPackFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleTransferHandoff = async (fromAgent: string, toAgent: string) => {
    if (!activeRoom) return;
    try {
      const res = await window.ukihashi.transferHandoff({
        roomId: activeRoom.id,
        fromAgent,
        toAgent,
      });
      const taskTitle = res.reassignedTaskTitle;
      if (res.delivered) {
        showToast(
          taskTitle
            ? t('toastTransferDeliveredWithTask', {
                from: fromAgent,
                to: res.toAgent,
                task: taskTitle,
              })
            : t('toastTransferDelivered', { from: fromAgent, to: res.toAgent }),
          'success'
        );
      } else if (res.deliveryMode === 'queued_offline') {
        await navigator.clipboard.writeText(res.pack.promptText).catch(() => {});
        showToast(
          taskTitle
            ? t('toastTransferQueuedOfflineWithTask', { to: res.toAgent, task: taskTitle })
            : t('toastTransferQueuedOffline', { to: res.toAgent }),
          'info'
        );
      } else {
        showToast(
          taskTitle
            ? t('toastTransferStagedWithTask', { to: res.toAgent, task: taskTitle })
            : t('toastTransferStaged', { to: res.toAgent }),
          'info'
        );
      }
    } catch (err) {
      showToast(t('toastTransferFailed', { message: (err as Error).message }), 'error');
    }
  };

  const handleToggleWorkerKeepOpen = async (agentId: string, nextKeepOpen: boolean) => {
    if (!activeRoom) return;
    const res = await window.ukihashi.setWorkerKeepOpen(activeRoom.id, agentId, nextKeepOpen);
    setKeepOpenByRoom((prev) => ({ ...prev, [activeRoom.id]: res.keepOpenAgentIds }));
    showToast(
      nextKeepOpen ? t('toastWorkerKeepOpenOn') : t('toastWorkerKeepOpenOff'),
      'info'
    );
  };

  useEffect(() => {
    if (!activeRoom?.id) return;
    const rid = activeRoom.id;
    let cancelled = false;
    void window.ukihashi
      .listKeepOpenWorkers(rid)
      .then((ids) => {
        if (!cancelled) {
          setKeepOpenByRoom((prev) => ({ ...prev, [rid]: ids }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeRoom?.id]);

  const handleCloseWorkbenchItem = (roomId: string, itemId: string) => {
    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    const { state, closed } = closeWorkbenchItem(currWb, itemId);
    if (!closed) return;
    if (closed.kind === 'terminal') {
      void window.ukihashi.terminalClose(closed.id);
    }
    setWorkbenchByRoom((prev) => ({ ...prev, [roomId]: state }));
  };

  const handleSavedFileToWorkspace = (
    roomId: string,
    oldId: string,
    relativePath: string,
    name: string
  ) => {
    setFileTreeRefreshToken((n) => n + 1);
    updateRoomWorkbench(roomId, (curr) =>
      replaceFilePathInWorkbench(curr, oldId, relativePath, name)
    );
    const targetRoom = rooms.find((r) => r.id === roomId) ?? activeRoom;
    showToast(
      targetRoom?.repoPath
        ? t('toastSavedToProject', { path: relativePath })
        : t('toastSavedToScratch', { path: relativePath }),
      'success'
    );
  };

  const handleSendDirectToWorker = useCallback(
    async (workerName: string, text: string, attachments?: MessageAttachment[]) => {
      const roomId = activeRoomIdRef.current;
      if (!roomId) return;
      await window.ukihashi.postMessage({
        roomId,
        body: `@${workerName} ${text}`,
        attachments,
        replyTo: null,
      });
    },
    []
  );

  const handleMentionFile = (relativePath: string) => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    const token = `\`${relativePath}\``;
    appendRoomDraftToken(roomId, token);
    if (!showingChat) showRoomDiscussion();
    showToast(t('toastFileMentioned', { path: relativePath }), 'info');
  };

  const handleSelectRoom = async (roomId: string): Promise<string | null> => {
    setInspectorExpanded(false);
    setUnreadCountByRoom((prev) => {
      if (!prev[roomId]) return prev;
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
    const seq = ++selectRoomSeqRef.current;
    const next = await window.ukihashi.selectRoom(roomId);
    if (selectRoomSeqRef.current !== seq) return null;
    setActiveStreamingRoom(next?.room.id ?? null);
    setSnapshot(next);
    if (next) {
      const nextStatuses: Record<string, import('../shared/types').AgentStatus> = {};
      for (const ag of next.agents) {
        nextStatuses[ag.id] = ag.status;
      }
      setRoomSummariesById((prev) => ({
        ...prev,
        [next.room.id]: {
          roomId: next.room.id,
          agentStatuses: nextStatuses,
          pendingApprovalsCount: next.approvals.filter((a) => a.status === 'pending').length,
          hasNativeAttention: (next.agentActivities ?? []).some(
            (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
          ),
        },
      }));
    }
    return next?.room.id ?? null;
  };

  const workbenchByRoomRef = useRef(workbenchByRoom);
  workbenchByRoomRef.current = workbenchByRoom;
  const handleSelectRoomRef = useRef(handleSelectRoom);
  handleSelectRoomRef.current = handleSelectRoom;

  const handleNavigateHistory = useCallback((delta: -1 | 1) => {
    const { state: nextState, target } = stepNavHistory(navHistoryRef.current, delta);
    if (!target) return;
    navHistoryRef.current = nextState;
    setNavHistory(nextState);
    setSettingsOpen(false);
    setInspectorExpanded(false);

    const targetWb = workbenchByRoomRef.current[target.roomId];
    const tabStillExists = Boolean(
      target.centerTabId &&
        targetWb?.items.some(
          (item) => item.dock === 'center-tab' && item.id === target.centerTabId
        )
    );
    const resolvedTabId = tabStillExists ? target.centerTabId : null;

    if (targetWb && (targetWb.activeCenterTabId ?? null) !== resolvedTabId) {
      setWorkbenchByRoom((prev) => {
        const curr = prev[target.roomId] ?? EMPTY_WORKBENCH_STATE;
        if ((curr.activeCenterTabId ?? null) === resolvedTabId) return prev;
        return {
          ...prev,
          [target.roomId]: { ...curr, activeCenterTabId: resolvedTabId },
        };
      });
    }

    const currRoomId = activeRoomIdRef.current;
    const currTabId =
      currRoomId && workbenchByRoomRef.current[currRoomId]
        ? (workbenchByRoomRef.current[currRoomId].activeCenterTabId ?? null)
        : null;

    if (target.roomId !== currRoomId) {
      navApplyingTargetRef.current = { roomId: target.roomId, centerTabId: resolvedTabId };
      void handleSelectRoomRef.current(target.roomId).then((loadedRoomId) => {
        if (
          loadedRoomId !== target.roomId &&
          navApplyingTargetRef.current?.roomId === target.roomId
        ) {
          navApplyingTargetRef.current = null;
        }
      });
    } else if (resolvedTabId !== currTabId) {
      navApplyingTargetRef.current = { roomId: target.roomId, centerTabId: resolvedTabId };
    }
  }, []);

  handleNavigateHistoryRef.current = handleNavigateHistory;

  const navCurrentRoomId = activeRoom?.id ?? null;
  const navCurrentCenterTabId =
    activeCenterTab && activeCenterTab.kind !== 'launcher' ? activeCenterTab.id : null;

  useEffect(() => {
    if (!navCurrentRoomId) return;
    const loc: NavLocation = {
      roomId: navCurrentRoomId,
      centerTabId: navCurrentCenterTabId,
    };
    const applying = navApplyingTargetRef.current;
    if (applying) {
      if (applying.roomId === loc.roomId) {
        navApplyingTargetRef.current = null;
      }
      return;
    }
    updateNavHistory((prev) => pushNavHistory(prev, loc));
  }, [navCurrentRoomId, navCurrentCenterTabId, updateNavHistory]);

  useEffect(() => {
    if (rooms.length === 0) {
      updateNavHistory(() => EMPTY_NAV_HISTORY);
      return;
    }
    const validIds = new Set(rooms.map((r) => r.id));
    updateNavHistory((prev) => pruneNavHistory(prev, validIds));
  }, [rooms, updateNavHistory]);

  const createTask = async (input: NewTask) => {
    if (!activeRoom) return null;
    const targetRoomId = activeRoom.id;
    const prevIds = new Set((snapshot?.tasks ?? []).map((t) => t.id));
    try {
      const tasks = await window.ukihashi.createTask(targetRoomId, {
        title: input.title,
        description: input.description,
        assignedAgentId: input.assignedAgentId,
        baseBranch: input.baseBranch,
        isolatedWorktree: input.isolatedWorktree,
        branchName: input.branchName,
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
      if (input.isolatedWorktree && created?.worktreeBranch) {
        showToast(t('toastTaskBranchCreated', { branch: created.worktreeBranch }), 'success');
      }
      return created;
    } catch (err) {
      showToast(t('toastTaskCreateFailed', { message: (err as Error).message }), 'error');
      return null;
    }
  };

  const updateTask = async (taskId: string, patch: TaskPatch) => {
    if (activeRoom) await window.ukihashi.updateTask(activeRoom.id, taskId, patch);
  };

  const deleteTask = async (taskId: string) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const tasks = await window.ukihashi.deleteTask(targetRoomId, taskId);
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks }));
    showToast(t('toastTaskDeleted'), 'info');
  };

  const handleDispatchTask = async (
    task: NonNullable<RoomSnapshot['tasks']>[number],
    agent: AgentProfile,
    options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
  ) => {
    if (!activeRoom) return;
    if (activeRoom.status === 'stopped') {
      showToast(t('headerStoppedBadge'), 'info');
      return;
    }
    const targetRoomId = activeRoom.id;
    const res = await window.ukihashi.dispatchTask(targetRoomId, task.id, agent.id, options).catch(error => {
      showToast(String((error as Error).message ?? error), 'error');
      return null;
    });
    if (!res) return;
    patchRoomSnapshot(targetRoomId, (prev) => ({ ...prev, tasks: res.tasks }));
    if (activeRoomIdRef.current === targetRoomId) {
      showRoomDiscussion();
    }
    if (res.woken) {
      showToast(t('toastTaskDispatchedWoken', { name: agent.name }), 'success');
    } else {
      showToast(t(agent.existingSession ? 'toastTaskDeferred' : 'toastTaskDispatchedQueued', { name: agent.name }), 'info');
    }
  };

  const handleCopyAgentPrompt = async (
    agent: AgentProfile, resumeOnly: boolean, takeover = false
  ) => {
    if (!activeRoom || agent.roomId !== activeRoom.id) return false;
    try {
      const ticket = await window.ukihashi.issueSessionTicket(activeRoom.id, agent.id, takeover);
      const wt = resumeOnly && !takeover && !agent.existingSession
        ? snapshot?.worktrees.find(w => w.agentId === agent.id && w.isActiveForAgent !== false && w.exists && w.worktreePath)
        : undefined;
      const prompt = buildMemberReconnectPrompt({
        roomId: activeRoom.id, agentName: agent.name, ticket, locale, worktreePath: wt?.worktreePath,
        existingSession: agent.existingSession,
      });
      await navigator.clipboard.writeText(prompt);
      const key = takeover ? 'toastTakeoverCopied' : wt ? 'toastSwitchPromptCopied'
        : resumeOnly ? 'toastResumePromptCopied' : 'toastJoinPromptCopied';
      showToast(t(key, { name: agent.name }), 'success');
      return true;
    } catch (error) {
      showToast(String((error as Error).message ?? error), 'error');
      return false;
    }
  };

  const openInspector = (tab: InspectorTab) => {
    setSettingsOpen(false);
    toggleInspector(true);
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    if (tab === 'files' || tab === 'tasks' || tab === 'runs') {
      updateRoomWorkbench(roomId, (curr) => openRightSurfaceInWorkbench(curr, tab));
      return;
    }
    const currWb = workbenchByRoom[roomId] ?? EMPTY_WORKBENCH_STATE;
    if (tab === 'terminal') {
      const existingTerm =
        currWb.items.find(
          (t) => t.dock === 'right' && t.kind === 'terminal' && t.id === currWb.activeRightTerminalId
        ) ?? currWb.items.find((t) => t.dock === 'right' && t.kind === 'terminal');
      if (existingTerm) {
        updateRoomWorkbench(roomId, (curr) => ({
          ...curr,
          activeRightItemId: existingTerm.id,
          activeRightTerminalId: existingTerm.id,
        }));
      } else {
        void handleCreateTerminal({ dock: 'right' });
      }
      return;
    }
    const existingDiff = currWb.items.find((t) => t.dock === 'right' && t.kind === 'diff');
    if (existingDiff) {
      updateRoomWorkbench(roomId, (curr) => ({
        ...curr,
        activeRightItemId: existingDiff.id,
        activeRightFileId: existingDiff.id,
      }));
      return;
    }
    const changedWt = (snapshot?.worktrees ?? []).find(
      (w) =>
        w.exists &&
        !w.id.startsWith('placeholder:') &&
        (w.changedFiles.length > 0 || (!w.contentMerged && w.aheadCount > 0))
    );
    if (changedWt) {
      handleOpenDiffTab(
        changedWt.id,
        changedWt.agentName,
        changedWt.agentColor,
        changedWt.branchName,
        null
      );
    }
  };

  const visitAttention = async (item: AttentionItem) => {
    setAttentionOpen(false);
    setSettingsOpen(false);
    if (activeRoom?.id !== item.roomId) {
      const expected = selectRoomSeqRef.current + 1;
      await handleSelectRoom(item.roomId);
      if (selectRoomSeqRef.current !== expected) return;
    }
    const taskId = 'taskId' in item ? item.taskId : null;
    updateRoomWorkbench(item.roomId, curr => {
      const chat = { ...curr, activeCenterTabId: null };
      return taskId ? openRightSurfaceInWorkbench(chat, 'tasks') : chat;
    });
    if (taskId) {
      toggleInspector(true);
      setFocusedTaskId(taskId);
      window.setTimeout(() => setFocusedTaskId(id => id === taskId ? null : id), 1200);
    }
  };

  const commands = useMemo<CommandItem[]>(() => {
    if (!commandOpen) return [];
    return [
      { id: 'attention', group: t('cmdGroupRooms'), label: attentionLabel('title'), icon: Inbox, run: () => setAttentionOpen(true) },
      ...rooms.map((room) => ({
        id: room.id, group: t('cmdGroupRooms'), label: room.name,
        hint: room.id === activeRoom?.id ? t('cmdHintCurrentRoom') : undefined,
        icon: MessageSquare,
        run: () => {
          showRoomDiscussion();
          if (room.id !== activeRoom?.id) void handleSelectRoom(room.id);
        },
      })),
      ...(activeRoom ? [
        {
          id: 'discussion',
          group: t('cmdGroupCurrentRoom'),
          label: activeLeadAgent
            ? t('cmdSwitchToLead', { name: activeLeadAgent.name })
            : t('cmdBackToDiscussion'),
          icon: MessageSquare,
          run: () => showRoomDiscussion(),
        },
        { id: 'split-pane', group: t('cmdGroupCurrentRoom'), label: activeCenterSplit ? t('menuCloseSplit') : t('cmdOpenSplitPane'), icon: Columns2, run: () => {
          if (activeCenterSplit) handleCloseSplitPane(activeRoom.id);
          else handleOpenLauncher('center-split', 'right');
        } },
        { id: 'new-terminal', group: t('cmdGroupCurrentRoom'), label: t('cmdNewTerminalRight'), icon: TerminalIcon, run: () => void handleCreateTerminal() },
        { id: 'terminal-panel', group: t('cmdGroupCurrentRoom'), label: t('cmdSwitchTerminalRight'), icon: TerminalIcon, run: () => openInspector('terminal') },
        ...((snapshot?.worktrees ?? []).some(
          (w) =>
            w.exists &&
            !w.id.startsWith('placeholder:') &&
            (w.changedFiles.length > 0 || (!w.contentMerged && w.aheadCount > 0))
        )
          ? [{ id: 'diff-panel', group: t('cmdGroupCurrentRoom'), label: t('cmdViewGitDiff'), icon: GitBranch, run: () => openInspector('diff') }]
          : []),
        { id: 'runs-panel', group: t('cmdGroupCurrentRoom'), label: t('cmdViewRuns'), icon: FolderGit2, run: () => openInspector('runs') },
        { id: 'tasks-panel', group: t('cmdGroupCurrentRoom'), label: t('cmdViewTasks'), icon: Columns3, run: () => openInspector('tasks') },
        { id: 'files', group: t('cmdGroupCurrentRoom'), label: t('cmdBrowseFiles'), icon: FolderTree, run: () => openInspector('files') },
        { id: 'room-settings', group: t('cmdGroupCurrentRoom'), label: t('cmdRoomSettings'), icon: Sliders, run: () => setRoomSettingsTarget(activeRoom) },
        ...(snapshot?.agents ?? []).map((agent) => ({
          id: agent.id, group: t('cmdGroupMembers'), label: agent.name, hint: t('cmdHintConfigure'), icon: UserRound,
          run: () => {
            setSettingsOpen(false);
            setAgentModal({ open: true, agent });
          },
        })),
      ] : []),
      { id: 'create-room', group: t('cmdGroupActions'), label: t('cmdNewRoom'), icon: Plus, run: () => { setCreateRoomInitialRepo(null); setCreateRoomOpen(true); } },
      { id: 'connect', group: t('cmdGroupActions'), label: t('cmdConnectAgent'), hint: 'Provider / API / CLI', icon: Link2, run: () => setConnectOpen(true) },
      {
        id: 'settings-providers',
        group: t('cmdGroupActions'),
        label: t('cmdOpenOrchestration'),
        icon: Workflow,
        run: () => {
          setSettingsInitialCategory('providers');
          setSettingsOpen(true);
        },
      },
      { id: 'settings', group: t('cmdGroupActions'), label: t('cmdOpenSettings'), icon: Settings, run: () => setSettingsOpen(true) },
    ];
  }, [commandOpen, rooms, activeRoom, activeLeadAgent, activeCenterSplit, snapshot?.worktrees, snapshot?.agents, t, attentionLabel]);

  const handleChangeRoomBaseBranch = async (branchName: string) => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const next = await window.ukihashi.updateRoom(targetRoomId, {
      baseBranch: branchName,
    });
    if (next) applyRoomSnapshot(targetRoomId, next);
    showToast(t('toastBaseBranchChanged', { branch: branchName }), 'success');
  };

  const openPromoteScratchModal = async (
    targetRoom?: Room | null,
    opts?: { initialMode?: 'in_place' | 'target_dir'; initialTargetDir?: string | null }
  ) => {
    const room = targetRoom ?? activeRoom;
    if (!room || room.repoPath) return;
    const scratchInfo = await window.ukihashi
      .inspectScratchDir(room.id)
      .catch(() => ({
        scratchPath: room.scratchPath,
        exists: false,
        fileCount: 0,
        nonEmpty: false,
      }));
    setPromoteScratchTarget({
      room,
      scratchInfo,
      initialMode: opts?.initialMode ?? 'in_place',
      initialTargetDir: opts?.initialTargetDir ?? null,
    });
  };

  const handleBindRepo = async () => {
    if (!activeRoom) return;
    const targetRoomId = activeRoom.id;
    const dir = await window.ukihashi.pickDirectory();
    if (!dir) return;
    try {
      if (!activeRoom.repoPath && activeRoom.scratchPath) {
        const scratchInfo = await window.ukihashi
          .inspectScratchDir(targetRoomId)
          .catch(() => ({
            scratchPath: activeRoom.scratchPath,
            exists: false,
            fileCount: 0,
            nonEmpty: false,
          }));
        if (scratchInfo.nonEmpty) {
          setPromoteScratchTarget({
            room: activeRoom,
            scratchInfo,
            initialMode: 'target_dir',
            initialTargetDir: dir,
          });
          return;
        }
      }
      const next = await window.ukihashi.updateRoom(targetRoomId, { repoPath: dir });
      if (next) {
        setRooms((prev) => prev.map((r) => (r.id === next.room.id ? next.room : r)));
        applyRoomSnapshot(targetRoomId, next);
      }
      showToast(t('toastRepoBound'), 'success');
    } catch (err) {
      const rawMsg = (err as Error).message;
      showToast(localizeRoomLockError(rawMsg, locale) ?? rawMsg, 'error');
    }
  };

  const handleUpdateAppSettings = async (next: AppSettings) => {
    setAppSettings(next);
    setPreference(next.language);
    const res = await window.ukihashi.updateAppSettings(next);
    setAppSettings(res.appSettings);
    setPreference(res.appSettings.language);
    setDetectedClis(res.detectedClis);
    setRemoteStatus(res.remoteStatus);
  };

  const toggleTheme = () => {
    if (!appSettings) return;
    void handleUpdateAppSettings({
      ...appSettings,
      theme: resolvedDark ? 'light' : 'dark',
    });
  };

  const handleQuickSwitchAgentProvider = async (
    agent: AgentProfile,
    provider: AgentProfile['provider']
  ) => {
    if (agent.provider === provider) return;
    if (isRoomLeadAgent(activeRoom, agent)) {
      showToast(t('toastLeadProviderLocked'), 'info');
      return;
    }
    try {
      const next = await window.ukihashi.upsertAgent({
        id: agent.id,
        roomId: agent.roomId,
        name: agent.name,
        role: agent.role,
        provider,
        command: '',
        args: [],
        model: '',
        effort: '',
        apiKey: agent.apiKey,
        baseUrl: agent.baseUrl,
        systemPrompt: agent.systemPrompt,
        color: agent.color,
        sessionId: agent.sessionId,
      });
      applyRoomSnapshot(agent.roomId, next);
      const labelMap: Record<AgentProfile['provider'], string> = {
        codex_app_server: 'Codex',
        codex_cli: 'Codex CLI',
        claude_cli: 'Claude Code',
        deepseek_cli: 'DeepSeek Harness',
        antigravity_cli: 'Antigravity CLI',
        acp_cli: 'ACP',
        openai_api: 'OpenAI API',
        gemini_api: 'Gemini API',
        custom_cli: t('providerCustomCli'),
        mcp_external: t('providerMcpExternal'),
        mock: 'Mock',
      };
      showToast(
        t('toastProviderSwitched', {
          name: agent.name,
          provider: labelMap[provider] ?? provider,
        }),
        'success'
      );
    } catch (err) {
      const lockMsg = localizeRoomLockError(String((err as Error)?.message ?? ''), locale);
      if (lockMsg) {
        showToast(lockMsg, 'info');
        return;
      }
      throw err;
    }
  };

  const handleQuickSaveAgentModel = async (
    agent: AgentProfile,
    patch: { model: string; effort?: string }
  ) => {
    const next = await window.ukihashi.upsertAgent({
      id: agent.id,
      roomId: agent.roomId,
      name: agent.name,
      role: agent.role,
      provider: agent.provider,
      command: agent.command,
      args: agent.args,
      model: patch.model,
      effort: patch.effort !== undefined ? patch.effort : (agent.effort ?? ''),
      apiKey: agent.apiKey,
      baseUrl: agent.baseUrl,
      systemPrompt: agent.systemPrompt,
      color: agent.color,
      sessionId: agent.sessionId,
    });
    applyRoomSnapshot(agent.roomId, next);
    showToast(t('toastModelConfigUpdated', { name: agent.name }), 'success');
  };

  const formatDecisionToast = (kind: string, wokenAgents: string[]) => {
    const agentsText = wokenAgents.join(t('listSeparator'));
    if (kind === 'reject') {
      return wokenAgents.length > 0
        ? t('toastDecisionRejectedWoken', { agents: agentsText })
        : t('toastDecisionRejected');
    }
    return wokenAgents.length > 0
      ? t('toastDecisionApprovedWoken', { agents: agentsText })
      : t('toastDecisionApproved');
  };

  const handleJumpToTaskRef = useRef(handleJumpToTask);
  handleJumpToTaskRef.current = handleJumpToTask;

  const workspaceActionsValue = useMemo(
    () =>
      !snapshot || remoteSession
        ? null
        : {
            tasks: snapshot.tasks,
            codes,
            open: (task: RoomSnapshot['tasks'][number]) => {
              if (task.status === 'review') setReviewId(task.id);
              else handleJumpToTaskRef.current(task.id);
            },
          },
    [snapshot?.tasks, remoteSession, codes]
  );

  const portFallbackBannerNode = portFallbackBanner ? (
    <div className="flex min-h-9 shrink-0 items-center justify-between gap-3 border-b border-[var(--ag-border)] bg-[var(--ag-subtle)] px-4 py-1.5 text-xs text-[var(--ag-text-secondary)]">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
        <span className="truncate">
          {t('portFallbackBeforePort')}
          <code className="font-mono">{portFallbackBanner.from}</code>
          {t('portFallbackBetween')}
          <code className="font-mono">{portFallbackBanner.actualUrl}</code>
          {t('portFallbackAfterUrl')}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <TahoeButton
          variant="tertiary"
          size="compact"
          onClick={() => setConnectOpen(true)}
        >
          {t('portFallbackViewConfig')}
        </TahoeButton>
        <TahoeButton
          variant="ghost"
          size="compact"
          onClick={() => setPortFallbackBanner(null)}
        >
          {t('close')}
        </TahoeButton>
      </div>
    </div>
  ) : null;

  return (
    <WorkspaceActions.Provider value={workspaceActionsValue}>
    <div
      ref={shellRootRef}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--ag-canvas)] text-sm text-[var(--ag-text)]"
      data-mac={navigator.platform.includes('Mac') || undefined}
      style={
        {
          '--ag-chat-font-size': chatFontSize(appSettings?.fontSize),
          '--ag-sidebar-w': `${layout.sidebarWidth}px`,
          '--ag-inspector-w': `${effectiveInspectorWidth}px`,
          '--ag-split-w': formatSplitWidthCss(splitRatio),
        } as React.CSSProperties
      }
    >
      {/* Topbar ONLY shown for full-page Settings or Remote Client (normal workspace uses Orca 3-column full-height layout) */}
      {(settingsOpen || remoteSession) && (
        <header className="drag-region flex h-10 shrink-0 items-center justify-between gap-3 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] titlebar-pad pr-3 select-none">
          <div className="no-drag flex items-center gap-2 text-xs">
            <img src="./ukihashi.png" alt="" className="h-5 w-5 rounded" />
            <span className="font-semibold text-[var(--ag-text)]">Ukihashi</span>
            {settingsOpen && (
              <>
                <span className="text-[var(--ag-text-muted)]">/</span>
                <span className="font-medium text-[var(--ag-text-secondary)]">
                  {t('settingsBreadcrumb')}
                </span>
              </>
            )}
          </div>

          <div className="no-drag flex items-center gap-1">
            {!remoteSession && (
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                title={t('searchShortcutTitle')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title={t('toggleThemeTitle')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              title={t('settingsShortcutTitle')}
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

      {/* Main Content, Settings Page, or Remote Room Client */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--ag-surface)]">
        {settingsOpen && appSettings && policy && storageInfo && remoteStatus ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {portFallbackBannerNode}
            <div className="flex min-h-0 flex-1">
              <SettingsView
                agents={displayAgents}
                mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                appSettings={appSettings}
                policy={policy}
                detectedClis={detectedClis}
                discoveredAgents={discoveredAgents}
                storageInfo={storageInfo}
                remoteStatus={remoteStatus}
                activeRoomId={activeRoom?.id ?? null}
                initialCategory={settingsInitialCategory}
                resolvedDark={resolvedDark}
                onStorageInfoChange={setStorageInfo}
                onNotify={showToast}
                onUpdateAppSettings={handleUpdateAppSettings}
                onUpdatePolicy={async (nextPolicy) => {
                  const saved = await window.ukihashi.updatePolicy(nextPolicy);
                  setPolicy(saved);
                }}
                onRescanClis={async () => {
                  const [nextClis, nextDiscovered] = await Promise.all([
                    window.ukihashi.detectClis(),
                    window.ukihashi.discoverAgents().catch(() => discoveredAgents),
                  ]);
                  setDetectedClis(nextClis);
                  setDiscoveredAgents(nextDiscovered);
                  showToast(t('toastCliRescanned'), 'success');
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
                  setPreference(res.appSettings.language);
                  setRemoteStatus(res.remoteStatus);
                  showToast(t('toastRemoteTokenRotated'), 'success');
                }}
                onOpenDataDir={() => window.ukihashi.openPath(storageInfo.userDataDir)}
                onClose={() => {
                  setSettingsOpen(false);
                  setSettingsInitialCategory(undefined);
                }}
              />
            </div>
          </div>
        ) : remoteSession ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {portFallbackBannerNode}
            <div className="flex min-h-0 flex-1">
              <DeferredRemoteRoomView
                session={remoteSession}
                sendShortcut={appSettings?.sendShortcut}
                onSelectRoom={(roomId) =>
                  setRemoteSession((prev) => (prev ? { ...prev, activeRoomId: roomId } : prev))
                }
                onDisconnect={() => {
                  setRemoteSession(null);
                  showToast(t('toastRemoteDisconnected'), 'info');
                }}
              />
            </div>
          </div>
        ) : (
          <>
            <div className="contents" {...(drawerVisible ? { inert: '' } : {})}>
            {sidebarOpen && (
              <>
                <div
                  className="flex h-full shrink-0 [&>aside]:!w-full"
                  style={{ width: 'var(--ag-sidebar-w)' }}
                >
                <Sidebar
                  width={layout.sidebarWidth}
                  attentionCount={attentionItems.length}
                  onOpenAttention={() => setAttentionOpen(true)}
                  rooms={rooms}
                activeRoom={activeRoom}
                roomActivityToneById={roomActivityToneById}
                unreadCountByRoom={unreadCountByRoom}
                agents={displayAgents}
                mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                agentActivities={snapshot?.agentActivities ?? []}
                tasks={snapshot?.tasks ?? []}
                serverUrl={serverUrl}
                apiDefaults={appSettings?.apiDefaults}
                resolvedDark={resolvedDark}
                onToggleSidebar={() => setSidebarOpen(false)}
                onToggleTheme={toggleTheme}
                onOpenCommandMenu={() => setCommandOpen(true)}
                onSelectRoom={(id) => void handleSelectRoom(id)}
                onOpenCreateRoom={(repoPath) => {
                  setCreateRoomInitialRepo(repoPath ?? null);
                  setCreateRoomOpen(true);
                }}
                registeredProjects={registeredProjects}
                projectNames={projectNames}
                expandedProjectSignal={expandedProjectSignal}
                onAddProject={() => setCreateProjectOpen(true)}
                onRemoveEmptyProject={(repoPath) => {
                  const normalized = normalizeProjectPath(repoPath);
                  if (!normalized) return;
                  const label = getProjectDisplayName(normalized, projectNames);
                  const roomIds = rooms
                    .filter((r) => r.repoPath && normalizeProjectPath(r.repoPath) === normalized)
                    .map((r) => r.id);
                  setDeleteProjectConfirm({
                    repoPath: normalized,
                    label,
                    roomIds,
                    deleteLocalFiles: false,
                    dirInfo: null,
                    loading: true,
                    deleting: false,
                    error: null,
                  });
                  void window.ukihashi
                    .inspectProjectDir(normalized)
                    .then((info) => {
                      setDeleteProjectConfirm((prev) =>
                        prev && prev.repoPath === normalized
                          ? { ...prev, dirInfo: info, loading: false }
                          : prev
                      );
                    })
                    .catch(() => {
                      setDeleteProjectConfirm((prev) =>
                        prev && prev.repoPath === normalized ? { ...prev, loading: false } : prev
                      );
                    });
                }}
                onOpenRoomSettings={(room) => setRoomSettingsTarget(room)}
                onHandoffRoom={(room) => {
                  setPendingHandoff(null);
                  setHandoffSourceRoom(room);
                }}
                onDeleteRoom={requestDeleteRoom}
                onOpenAgentModal={(agent) => setAgentModal({ open: true, agent })}
                onFocusNativeApp={async (agentId) => {
                  if (!activeRoom) return;
                  const res = await window.ukihashi.focusNativeApp(activeRoom.id, agentId);
                  if (!res.ok && res.error) {
                    showToast(res.error, 'error');
                  }
                }}
                onWakeAgent={async (agentId) => {
                  if (!activeRoom) return;
                  const target = snapshot?.agents.find((a) => a.id === agentId);
                  if (activeRoom.status === 'stopped') {
                    showToast(t('headerStoppedBadge'), 'info');
                    return;
                  }
                  await window.ukihashi.wakeAgent(activeRoom.id, agentId);
                  showToast(
                    target?.provider === 'mcp_external'
                      ? t('toastAgentWakeSignal', { name: target.name })
                      : t('toastAgentTriggeredNow', { name: target?.name ?? 'Agent' }),
                    'info'
                  );
                }}
                onStopAgent={async (agentId) => {
                  if (!activeRoom) return;
                  clearAgentStream(activeRoom.id, agentId);
                  await window.ukihashi.stopAgent(activeRoom.id, agentId);
                  showToast(t('toastAgentStopped'), 'info');
                }}
                onResetAgentSession={async (agentId) => {
                  if (!activeRoom) return;
                  clearAgentStream(activeRoom.id, agentId);
                  await window.ukihashi.resetAgentSession(activeRoom.id, agentId);
                  showToast(t('toastAgentSessionReset'), 'success');
                }}
                onPingMcpAgent={async (agentId) => {
                  if (!activeRoom) return;
                  const res = await window.ukihashi.pingMcpAgent(activeRoom.id, agentId);
                  showToast(res.message, res.ok ? 'success' : 'error');
                }}
                onDisconnectMember={async (agent, busy) => {
                  if (activeRoom?.id !== agent.roomId) return;
                  const confirmBusy = () => confirmAction(t('disconnectBusy', { name: agent.name }));
                  if (busy && !(await confirmBusy())) return;
                  try {
                    // The member may have started work between the last render and this click.
                    if (!await window.ukihashi.disconnectMember(agent.roomId, agent.id, busy)) {
                      if (!(await confirmBusy())) return;
                      await window.ukihashi.disconnectMember(agent.roomId, agent.id, true);
                    }
                    showToast(t('toastMemberDisconnected', { name: agent.name }), 'info');
                    clearAgentStream(agent.roomId, agent.id);
                  } catch (error) {
                    showToast(String((error as Error).message ?? error), 'error');
                  }
                }}
                onCopyAgentPrompt={handleCopyAgentPrompt}
                onTransferHandoff={handleTransferHandoff}
                onCopyHandoffPack={handleCopyHandoffPack}
                keepOpenAgentIds={activeRoom ? (keepOpenByRoom[activeRoom.id] ?? []) : []}
                onToggleWorkerKeepOpen={handleToggleWorkerKeepOpen}
                onFocusAgent={handleFocusAgentRun}
                activeCenterAgentName={activeCenterAgentName}
                onOpenAgentChat={(agent, dock = 'center-tab') => {
                  handleOpenAgentTab(agent.name, dock);
                }}
                onOpenConnectModal={() => setConnectOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenJoinRemote={() => setJoinRemoteOpen(true)}
              />
                </div>
                <div
                  role="separator"
                  tabIndex={0}
                  aria-orientation="vertical"
                  aria-label={t('resizeSidebarAria')}
                  aria-valuemin={216}
                  aria-valuemax={360}
                  aria-valuenow={layout.sidebarWidth}
                  title={t('resizeWidthTooltip')}
                  onPointerDown={(e) => startResize('left', e, layout.sidebarWidth)}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 48 : 16;
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      commitSidebarWidth(sidebarWidth + step);
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      commitSidebarWidth(sidebarWidth - step);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      commitSidebarWidth(232);
                    }
                  }}
                  onDoubleClick={() => commitSidebarWidth(232)}
                  className={`relative z-20 -mx-[2px] my-3.5 h-[calc(100%-28px)] w-[4px] shrink-0 cursor-col-resize rounded-full bg-[var(--ag-accent)] transition-opacity duration-150 focus-visible:opacity-65 focus-visible:outline-none ${
                    resizingSide === 'left'
                      ? 'opacity-65'
                      : 'opacity-0 hover:opacity-45'
                  }`}
                />
              </>
            )}

            {/* Orca-Style Full-Height Center Workspace (Flush h-10 Tab Bars + Seamless Split Panes) */}
            {(() => {
              const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac');
              const splitOnLeft = splitVisible && activeWorkbench.splitSide === 'left';
              const splitOnRight = splitVisible && activeWorkbench.splitSide === 'right';
              const primaryLeadingPad = !sidebarOpen && !splitOnLeft;
              const compactHeader = splitVisible || windowWidth - layout.sidebarWidth -
                (inspectorOpen && !layout.drawer ? effectiveInspectorWidth : 0) < 540;
              const hasWorkingAgent =
                Boolean(activeRoom && streamingRoomIds.has(activeRoom.id)) ||
                (snapshot?.agents ?? []).some(
                  (a) => a.status === 'working' || a.status === 'thinking'
                );

              const diffSummary = (() => {
                const valid = (snapshot?.worktrees ?? []).filter(
                  (w) => w.exists && !w.id.startsWith('placeholder:')
                );
                let additions = 0;
                let deletions = 0;
                let changedFiles = 0;
                let primaryWt: WorktreeInfo | null = null;
                for (const wt of valid) {
                  const filesCount = wt.changedFiles.length;
                  additions += wt.totalAdditions ?? 0;
                  deletions += wt.totalDeletions ?? 0;
                  changedFiles += filesCount;
                  if (!primaryWt && (filesCount > 0 || (!wt.contentMerged && wt.aheadCount > 0))) {
                    primaryWt = wt;
                  }
                }
                return { additions, deletions, changedFiles, primaryWt };
              })();

              const repoLabel = activeRoom?.repoPath
                ? getProjectDisplayName(activeRoom.repoPath, projectNames)
                : null;

              const nativeLeadTarget = snapshot?.nativeLeadTarget ?? null;
              const nativeTakeover = snapshot?.nativeTakeover ?? null;
              const isNativeLeadConnected = activeLeadAgent
                ? activeLeadAgent.provider !== 'mcp_external' ||
                  activeLeadAgent.status === 'listening' ||
                  activeLeadAgent.status === 'working' ||
                  activeLeadAgent.status === 'thinking' ||
                  Boolean(activeLeadAgent.sessionId?.trim())
                : Boolean(nativeLeadTarget?.leadConnected);
              const canOpenNativeLead = Boolean(
                nativeLeadTarget?.supported &&
                  nativeLeadTarget.installed &&
                  (nativeTakeover?.active || isNativeLeadConnected)
              );

              const handleOpenNativeLead = async () => {
                if (!activeRoom || !nativeLeadTarget?.supported) return;
                if (!nativeLeadTarget.installed) {
                  showToast(
                    t('toastNativeLeadMissingApp', { app: nativeLeadTarget.appName }),
                    'info'
                  );
                  return;
                }
                if (!nativeTakeover?.active && !isNativeLeadConnected) {
                  showToast(
                    t('toastNativeLeadNotConnected', {
                      name: activeLeadAgent?.name ?? nativeLeadTarget.appName,
                      app: nativeLeadTarget.appName,
                    }),
                    'info'
                  );
                  return;
                }
                try {
                  const res = await window.ukihashi.openNativeLead(activeRoom.id);
                  setSnapshot((prev) =>
                    prev && prev.room.id === activeRoom.id
                      ? { ...prev, nativeTakeover: res.state }
                      : prev
                  );
                  if (res.launchMethod === 'refocus') {
                    showToast(
                      t('toastNativeLeadRefocused', { app: res.state.appName }),
                      'info'
                    );
                  } else if (res.resumedExactSession) {
                    showToast(
                      t('toastNativeLeadResumed', { app: res.state.appName }),
                      'success'
                    );
                  } else if (res.promptCopied) {
                    showToast(
                      t('toastNativeLeadOpenedWithPrompt', { app: res.state.appName }),
                      'success'
                    );
                  } else {
                    showToast(
                      t('toastNativeLeadOpened', { app: res.state.appName }),
                      'success'
                    );
                  }
                } catch (err) {
                  const raw = String((err as Error)?.message ?? '');
                  if (raw.includes('NATIVE_APP_NOT_INSTALLED')) {
                    showToast(
                      t('toastNativeLeadMissingApp', { app: nativeLeadTarget.appName }),
                      'info'
                    );
                    return;
                  }
                  if (raw.includes('NATIVE_LEAD_NOT_CONNECTED')) {
                    showToast(
                      t('toastNativeLeadNotConnected', {
                        name: activeLeadAgent?.name ?? nativeLeadTarget.appName,
                        app: nativeLeadTarget.appName,
                      }),
                      'info'
                    );
                    return;
                  }
                  showToast(raw || 'Failed to open native app', 'error');
                }
              };

              const handleReleaseNativeLead = async () => {
                if (!activeRoom) return;
                const res = await window.ukihashi.releaseNativeLead(activeRoom.id);
                setSnapshot((prev) =>
                  prev && prev.room.id === activeRoom.id
                    ? { ...prev, nativeTakeover: null }
                    : prev
                );
                showToast(
                  res.syncedCount > 0
                    ? t('toastNativeLeadReleasedSynced', { count: res.syncedCount })
                    : t('toastNativeLeadReleased'),
                  'info'
                );
              };

              const handleSyncNativeLead = async () => {
                if (!activeRoom) return;
                const res = await window.ukihashi.syncNativeLead(activeRoom.id);
                if (res.state) {
                  setSnapshot((prev) =>
                    prev && prev.room.id === activeRoom.id
                      ? { ...prev, nativeTakeover: res.state }
                      : prev
                  );
                }
                showToast(
                  res.syncedCount > 0
                    ? t('toastNativeLeadSynced', { count: res.syncedCount })
                    : t('toastNativeLeadSyncEmpty'),
                  res.syncedCount > 0 ? 'success' : 'info'
                );
              };

              const handleCopyNativeLeadPrompt = async () => {
                if (!activeRoom || !nativeLeadTarget?.supported) return;
                const kit = await window.ukihashi.getLeadKit(activeRoom.id);
                if (kit?.quickPrompt) {
                  await navigator.clipboard.writeText(kit.quickPrompt).catch(() => {});
                  showToast(
                    t('toastNativeLeadPromptCopied', { app: nativeLeadTarget.appName }),
                    'success'
                  );
                }
              };

              const nativeLeadOpenButton =
                activeRoom?.mode === 'coordinator' &&
                nativeLeadTarget?.supported &&
                !nativeTakeover?.active ? (
                  <span
                    className="inline-flex"
                    title={
                      !nativeLeadTarget.installed
                        ? t('headerOpenInNativeAppMissingTitle', {
                            app: nativeLeadTarget.appName,
                          })
                        : !isNativeLeadConnected
                          ? t('headerOpenInNativeAppNotConnectedTitle', {
                              name: activeLeadAgent?.name ?? nativeLeadTarget.appName,
                              app: nativeLeadTarget.appName,
                            })
                          : t('headerOpenInNativeAppTitle', {
                              app: nativeLeadTarget.appName,
                            })
                    }
                  >
                    <button
                      type="button"
                      disabled={!canOpenNativeLead}
                      aria-label={t('headerOpenInNativeApp', { app: nativeLeadTarget.appName })}
                      onClick={() => void handleOpenNativeLead()}
                      className={`ukihashi-press relative inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                        canOpenNativeLead
                          ? 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                          : 'cursor-not-allowed text-[var(--ag-text-muted)] opacity-40'
                      }`}
                    >
                      <AgentAvatar
                        name={nativeLeadTarget.appName}
                        provider={activeLeadAgent?.provider}
                        command={activeLeadAgent?.command}
                        size={16}
                        dark={resolvedDark}
                        status="none"
                      />
                      <ArrowUpRight
                        aria-hidden="true"
                        className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-sm bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)]"
                        strokeWidth={2.5}
                      />
                    </button>
                  </span>
                ) : null;

              const roomStatusControls = (
                <>
                  {pendingApprovals.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openInspector('runs')}
                      title={t('headerPendingApprovalsTitle')}
                      className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md bg-[var(--ag-danger-bg)] px-2 text-xs font-medium tabular-nums text-[var(--ag-danger-text)] transition hover:opacity-90"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {pendingApprovals.length > 99 ? '99+' : pendingApprovals.length}
                    </button>
                  )}
                  {activeRoom && (activeRoom.status === 'paused' || hasWorkingAgent) && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await window.ukihashi.togglePause(activeRoom.id);
                        }}
                        title={
                          activeRoom.status === 'active'
                            ? t('headerPauseRelayTitle')
                            : t('headerResumeRelayTitle')
                        }
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-medium transition ${
                          activeRoom.status === 'paused'
                            ? 'bg-[var(--ag-subtle)] text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                            : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        {activeRoom.status === 'active' ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span className="sr-only">{t('headerResumeButton')}</span>
                          </>
                        )}
                      </button>
                      {hasWorkingAgent && (
                        <button
                          type="button"
                          onClick={async () => {
                            clearRoomStreams(activeRoom.id);
                            await window.ukihashi.emergencyStop(activeRoom.id);
                            showToast(t('toastEmergencyStopped'), 'info');
                          }}
                          title={t('headerEmergencyStopTitle')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-danger-bg)] hover:text-[var(--ag-danger-text)]"
                        >
                          <OctagonX className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  {!compactHeader && activeRoom && diffSummary.primaryWt && (
                    <button
                      type="button"
                      onClick={() => {
                        const wt = diffSummary.primaryWt!;
                        handleOpenDiffTab(wt.id, wt.agentName, wt.agentColor, wt.branchName, null);
                      }}
                      title={
                        diffSummary.changedFiles === 1
                          ? t('headerReviewChangesTitleSingle', {
                              name: diffSummary.primaryWt.agentName,
                            })
                          : t('headerReviewChangesTitle', {
                              name: diffSummary.primaryWt.agentName,
                              count: diffSummary.changedFiles,
                            })
                      }
                      className="ukihashi-press inline-flex h-6 max-w-[96px] shrink-0 items-center gap-1 rounded-md bg-[var(--ag-subtle)] px-2 font-mono text-[11px] font-medium tabular-nums transition hover:bg-[var(--ag-hover)]"
                    >
                      {diffSummary.additions > 0 || diffSummary.deletions > 0 ? (
                        <>
                          <span className="truncate text-[var(--ag-success-text)]">
                            +{diffSummary.additions}
                          </span>
                          <span className="truncate text-[var(--ag-danger-text)]">
                            -{diffSummary.deletions}
                          </span>
                        </>
                      ) : (
                        <span className="truncate text-[var(--ag-text-secondary)]">
                          {t('headerChangedCount', { count: diffSummary.changedFiles })}
                        </span>
                      )}
                    </button>
                  )}
                </>
              );

              const windowEdgeControls = (
                <>
                  {!compactHeader && !sidebarOpen && (
                    <>
                      <button
                        type="button"
                        onClick={toggleTheme}
                        title={t('toggleThemeTitle')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        title={t('settingsShortcutTitle')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {activeRoom && !inspectorOpen && (
                    <button
                      type="button"
                      onClick={() => toggleInspector(true)}
                      title={t('expandRightPanelTitle')}
                      aria-expanded={false}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <PanelRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              );

              return (
                <div
                  ref={centerCanvasRef}
                  onDragOverCapture={(e) => {
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest('[data-drop-zone="composer"]') ||
                      target?.closest('[data-drop-zone="tablist"]')
                    ) {
                      if (centerDropSide !== null) setCenterDropSide(null);
                    }
                  }}
                  onDragOver={(e) => {
                    if (!activeRoom) return;
                    if (!activeWorkbenchDrag && !hasInternalWorkbenchDrag(e.dataTransfer)) return;
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest('[data-drop-zone="composer"]') ||
                      target?.closest('[data-drop-zone="tablist"]')
                    ) {
                      return;
                    }
                    e.preventDefault();
                    e.dataTransfer.dropEffect =
                      activeWorkbenchDrag?.source === 'tree' ? 'copy' : 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
                    const nextSide: SplitSide = relX < 0.5 ? 'left' : 'right';
                    if (centerDropSide !== nextSide) setCenterDropSide(nextSide);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setCenterDropSide(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!activeRoom) return;
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest('[data-drop-zone="composer"]') ||
                      target?.closest('[data-drop-zone="tablist"]')
                    ) {
                      return;
                    }
                    const payload = parseDragPayload(e.dataTransfer, activeWorkbenchDrag);
                    const side = centerDropSide ?? 'right';
                    setCenterDropSide(null);
                    if (!payload) return;
                    e.preventDefault();
                    handleDropToCenter(payload, 'center-split', side);
                  }}
                  className={`relative h-full min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--ag-canvas)] ${
                    sidebarOpen
                      ? 'rounded-l-[14px] shadow-[0_0_0_1px_var(--ag-border),-3px_0_10px_-6px_rgba(0,0,0,0.06)] dark:shadow-[0_0_0_1px_var(--ag-border),-3px_0_12px_-6px_rgba(0,0,0,0.35)]'
                      : ''
                  } ${
                    centerHiddenByExpandedInspector
                      ? 'hidden'
                      : `flex ${splitOnLeft ? 'flex-row-reverse' : 'flex-row'}`
                  }`}
                >
                  {/* Primary Center Column */}
                  <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
                    {/* Borderless Calm Canvas-Blended Single h-10 Thread Header */}
                    <header
                      ref={centerHeaderRef}
                      data-chat-header=""
                      className={`relative flex h-10 shrink-0 items-center justify-between gap-2 bg-[var(--ag-canvas)] pr-3 select-none ${
                        primaryLeadingPad ? '' : 'drag-region pl-4'
                      }`}
                    >
                      {primaryLeadingPad && (
                        <div aria-hidden="true" className="titlebar-nav-spacer no-drag h-full shrink-0" />
                      )}
                      <div
                        data-drop-zone="tablist"
                        aria-label={t('headerBarAria')}
                        onDragOver={(e) => {
                          if (!activeRoom) return;
                          if (!activeWorkbenchDrag && !hasInternalWorkbenchDrag(e.dataTransfer)) return;
                          if (activeWorkbenchDrag && activeWorkbenchDrag.sourceDock === 'center-tab') return;
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = 'move';
                          if (!tabBarDropActive) setTabBarDropActive(true);
                          if (centerDropSide !== null) setCenterDropSide(null);
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setTabBarDropActive(false);
                          }
                        }}
                        onDrop={(e) => {
                          if (!activeRoom) return;
                          const payload = parseDragPayload(e.dataTransfer, activeWorkbenchDrag);
                          setTabBarDropActive(false);
                          if (!payload || payload.sourceDock === 'center-tab') return;
                          e.preventDefault();
                          e.stopPropagation();
                          handleDropToCenter(payload, 'center-tab');
                        }}
                        className={`flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 transition ${
                          primaryLeadingPad ? 'drag-region' : ''
                        } ${
                          activeWorkbenchDrag ? 'no-drag' : ''
                        } ${tabBarDropActive ? 'bg-[var(--ag-accent-soft)] px-1.5' : ''}`}
                      >
                        {activeRoom &&
                          (() => {
                            const roomPath = activeRoom.repoPath || activeRoom.scratchPath;
                            const roomHeaderMenuItems: TahoeMenuEntry[] = [
                              {
                                id: 'hdr-room-settings',
                                label: t('menuRoomSettings'),
                                icon: <Sliders className="h-3.5 w-3.5" />,
                                onSelect: () => setRoomSettingsTarget(activeRoom),
                              },
                              {
                                id: 'hdr-handoff-room',
                                label: t('menuHandoffRoom'),
                                icon: <ArrowRightLeft className="h-3.5 w-3.5" />,
                                onSelect: () => {
                                  setPendingHandoff(null);
                                  setHandoffSourceRoom(activeRoom);
                                },
                              },
                              {
                                id: 'hdr-connect-agent',
                                label: t('menuConnectAgent'),
                                icon: <Link2 className="h-3.5 w-3.5" />,
                                onSelect: () => setConnectOpen(true),
                              },
                              {
                                id: 'hdr-search-messages',
                                label: t('menuSearchMessages'),
                                icon: <Search className="h-3.5 w-3.5" />,
                                shortcut: isMac ? '⌘F' : 'Ctrl F',
                                onSelect: () => setOpenChatSearchNonce((n) => n + 1),
                              },
                              { type: 'separator', id: 'hdr-sep-view' },
                              {
                                id: 'hdr-split-toggle',
                                label: activeCenterSplit
                                  ? t('menuCloseSplit')
                                  : t('menuSplitRight'),
                                icon: <Columns2 className="h-3.5 w-3.5" />,
                                shortcut: isMac ? '⌘\\' : 'Ctrl \\',
                                onSelect: () => {
                                  if (activeCenterSplit) {
                                    handleCloseSplitPane(activeRoom.id);
                                  } else {
                                    handleOpenLauncher('center-split', 'right');
                                  }
                                },
                              },
                              {
                                id: 'hdr-new-terminal',
                                label: t('menuNewTerminalRight'),
                                icon: <TerminalIcon className="h-3.5 w-3.5" />,
                                onSelect: () => {
                                  void handleCreateTerminal({ dock: 'right' });
                                },
                              },
                            ];

                            if (activeCenterTab && activeCenterTab.kind !== 'launcher') {
                              roomHeaderMenuItems.push({
                                id: 'hdr-move-split',
                                label: t('menuMoveToSplit'),
                                icon: <Columns2 className="h-3.5 w-3.5" />,
                                onSelect: () =>
                                  handleMoveWorkbenchItem(
                                    activeRoom.id,
                                    activeCenterTab.id,
                                    'center-split'
                                  ),
                              });
                              if (activeCenterTab.kind !== 'agent') {
                                roomHeaderMenuItems.push({
                                  id: 'hdr-dock-right',
                                  label: t('menuDockToRight'),
                                  icon: <ArrowRightToLine className="h-3.5 w-3.5" />,
                                  onSelect: () =>
                                    handleMoveWorkbenchItem(
                                      activeRoom.id,
                                      activeCenterTab.id,
                                      'right'
                                    ),
                                });
                              }
                            }

                            if (roomPath) {
                              roomHeaderMenuItems.push({ type: 'separator', id: 'hdr-sep-workspace' });
                              roomHeaderMenuItems.push(
                                {
                                  id: 'hdr-browse-files',
                                  label: t('menuBrowseFiles'),
                                  icon: <Folder className="h-3.5 w-3.5" />,
                                  onSelect: () => openInspector('files'),
                                },
                                {
                                  id: 'hdr-reveal-finder',
                                  label: t('menuRevealInFinder'),
                                  icon: <FolderOpen className="h-3.5 w-3.5" />,
                                  onSelect: () => {
                                    void window.ukihashi.revealPath(roomPath);
                                  },
                                },
                                {
                                  id: 'hdr-copy-path',
                                  label: t('menuCopyPath'),
                                  icon: <Copy className="h-3.5 w-3.5" />,
                                  onSelect: () => {
                                    void navigator.clipboard
                                      ?.writeText(roomPath)
                                      .then(() => showToast(t('toastPathCopied'), 'success'))
                                      .catch(() => {});
                                  },
                                }
                              );
                            }

                            roomHeaderMenuItems.push({ type: 'separator', id: 'hdr-sep-control' });
                            roomHeaderMenuItems.push(
                              {
                                id: 'hdr-toggle-pause',
                                label:
                                  activeRoom.status === 'paused'
                                    ? t('menuResumeRelay')
                                    : t('menuPauseRelay'),
                                icon:
                                  activeRoom.status === 'paused' ? (
                                    <Play className="h-3.5 w-3.5" />
                                  ) : (
                                    <Pause className="h-3.5 w-3.5" />
                                  ),
                                onSelect: () => {
                                  void window.ukihashi.togglePause(activeRoom.id);
                                },
                              },
                              {
                                id: 'hdr-app-settings',
                                label: t('menuAppSettings'),
                                icon: <Settings className="h-3.5 w-3.5" />,
                                shortcut: isMac ? '⌘,' : 'Ctrl ,',
                                onSelect: () => setSettingsOpen(true),
                              }
                            );

                            if (compactHeader && !sidebarOpen) {
                              roomHeaderMenuItems.push(
                                {
                                  id: 'hdr-compact-search',
                                  label: t('searchShortcutTitle'),
                                  icon: <Search className="h-3.5 w-3.5" />,
                                  shortcut: isMac ? '⌘K' : 'Ctrl K',
                                  onSelect: () => setCommandOpen(true),
                                },
                                {
                                  id: 'hdr-compact-theme',
                                  label: t('toggleThemeTitle'),
                                  icon: resolvedDark ? (
                                    <Sun className="h-3.5 w-3.5" />
                                  ) : (
                                    <Moon className="h-3.5 w-3.5" />
                                  ),
                                  onSelect: toggleTheme,
                                }
                              );
                            }

                            roomHeaderMenuItems.push({ type: 'separator', id: 'hdr-sep-danger' });
                            if (activeRoom.status !== 'stopped') {
                              roomHeaderMenuItems.push({
                                id: 'hdr-emergency-stop',
                                label: t('menuEmergencyStopRoom'),
                                icon: <OctagonX className="h-3.5 w-3.5" />,
                                tone: 'danger',
                                onSelect: () => {
                                  clearRoomStreams(activeRoom.id);
                                  void window.ukihashi.emergencyStop(activeRoom.id).then(() => {
                                    showToast(t('toastEmergencyStopped'), 'info');
                                  });
                                },
                              });
                            }
                            roomHeaderMenuItems.push({
                              id: 'hdr-delete-room',
                              label: t('menuDeleteRoom'),
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              tone: 'danger',
                              onSelect: () => requestDeleteRoom(activeRoom.id),
                            });

                            const roomHeaderDropdown = (
                              <TahoeMenu
                                open={roomHeaderMenuOpen}
                                onClose={() => setRoomHeaderMenuOpen(false)}
                                triggerRef={roomHeaderMenuBtnRef}
                                ariaLabel={t('roomHeaderMenuAria')}
                                align="left"
                                side="bottom"
                                widthClassName="w-[228px]"
                                items={roomHeaderMenuItems}
                              />
                            );

                            if (centerTabItems.length === 0) {
                              return (
                                /* Antigravity Project / Room Breadcrumb + Codex-Style Room Settings Dropdown */
                                <div className="flex min-w-0 items-center gap-1">
                                  {!compactHeader && (repoLabel ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openInspector('files')}
                                        title={t('headerBrowsePathTitle', { path: activeRoom.repoPath })}
                                        className="no-drag inline-flex max-w-[160px] shrink-0 items-center truncate rounded-md px-1.5 py-0.5 text-[12px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        <span className="truncate">{repoLabel}</span>
                                      </button>
                                      <span
                                        aria-hidden="true"
                                        className="text-[12px] text-[var(--ag-text-muted)] opacity-45"
                                      >
                                        /
                                      </span>
                                    </>
                                  ) : activeRoom.scratchPath ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openInspector('files')}
                                        title={t('headerBrowseScratchTitle', {
                                          path: activeRoom.scratchPath,
                                        })}
                                        className="no-drag inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[12px] font-medium text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                                      >
                                        {t('headerScratchPill')}
                                      </button>
                                      <span
                                        aria-hidden="true"
                                        className="text-[12px] text-[var(--ag-text-muted)] opacity-45"
                                      >
                                        /
                                      </span>
                                    </>
                                  ) : null)}
                                  <div className="relative flex min-w-0 items-center">
                                    <button
                                      ref={roomHeaderMenuBtnRef}
                                      type="button"
                                      aria-label={t('roomHeaderMenuAria')}
                                      aria-expanded={roomHeaderMenuOpen}
                                      aria-haspopup="menu"
                                      title={activeRoom.name}
                                      onClick={() => {
                                        setCenterPlusMenuOpen(false);
                                        setRoomHeaderMenuOpen((v) => !v);
                                      }}
                                      className={`no-drag inline-flex h-7 max-w-[260px] min-w-0 items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold tracking-tight text-[var(--ag-text)] transition ${
                                        roomHeaderMenuOpen
                                          ? 'bg-[var(--ag-hover)]'
                                          : 'hover:bg-[var(--ag-hover)]'
                                      }`}
                                    >
                                      <span className="truncate">{activeRoom.name}</span>
                                      <ChevronDown
                                        aria-hidden="true"
                                        className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                                          roomHeaderMenuOpen ? 'rotate-180 text-[var(--ag-text)]' : ''
                                        }`}
                                      />
                                    </button>
                                    {roomHeaderDropdown}
                                  </div>
                                  {activeRoom.status === 'paused' && (
                                    <span
                                      title={t('headerPausedTooltip')}
                                      className="ml-1 inline-flex items-center gap-1 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]"
                                    >
                                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-warning-text)]" />
                                      {t('headerPausedBadge')}
                                    </span>
                                  )}
                                  {activeRoom.status === 'stopped' && (
                                    <span className="ml-1 inline-flex items-center gap-1 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-danger-text)]" />
                                      {t('headerStoppedBadge')}
                                    </span>
                                  )}
                                  {tabBarDropActive && (
                                    <span className="ml-2 shrink-0 text-[11px] font-medium text-[var(--ag-accent)]">
                                      {t('headerDropOpenCenter')}
                                    </span>
                                  )}
                                </div>
                              );
                            }

                            /* Shared Tahoe WorkbenchTabBar ONLY shown when extra center tabs are open */
                            const centerWorkbenchTabItems: WorkbenchTabItem[] = [
                              {
                                id: CENTER_CHAT_TAB_ID,
                                label: activeRoom.name,
                                tooltip: activeRoom.name,
                                icon: hasWorkingAgent ? (
                                  <OneLightDot />
                                ) : (
                                  <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                ),
                                closable: false,
                                draggable: false,
                                maxWidthClassName: 'max-w-[180px]',
                              },
                              ...centerTabItems.map((tab): WorkbenchTabItem => {
                                const label =
                                  tab.kind === 'surface'
                                    ? getSurfaceTabLabel(tab.surface, locale)
                                    : tab.kind === 'file'
                                      ? tab.name
                                      : tab.kind === 'terminal'
                                        ? tab.session.title
                                        : tab.kind === 'agent'
                                          ? tab.agentName
                                          : tab.kind === 'launcher'
                                            ? t('openSurface')
                                            : t('tabDiffLabel', { name: tab.agentName });
                                const tooltip =
                                  tab.kind === 'surface'
                                    ? t('tabSurfaceTooltip', {
                                        tooltip: getSurfaceTabTooltip(tab.surface, activeRoom, locale),
                                      })
                                    : tab.kind === 'file'
                                      ? t('tabFileTooltip', { path: tab.path })
                                      : tab.kind === 'terminal'
                                        ? t('tabTerminalTooltip', {
                                            title: tab.session.title,
                                            cwd: tab.session.cwd,
                                          })
                                        : tab.kind === 'agent'
                                          ? t('tabAgentTooltip', { name: tab.agentName })
                                          : tab.kind === 'launcher'
                                            ? t('openSurface')
                                            : tab.branchName
                                              ? t('tabDiffTooltipWithBranch', {
                                                  name: tab.agentName,
                                                  branch: tab.branchName,
                                                })
                                              : t('tabDiffTooltip', { name: tab.agentName });
                                const icon =
                                  tab.kind === 'surface' ? (
                                    renderSurfaceTabIcon(tab.surface, {
                                      hasRunningTask,
                                      hasWorkingAgent,
                                    })
                                  ) : tab.kind === 'file' ? (
                                    renderWorkbenchFileIcon(tab.name)
                                  ) : tab.kind === 'terminal' ? (
                                    <span className="relative inline-flex shrink-0 items-center">
                                      <TerminalIcon className="h-3.5 w-3.5 opacity-80" />
                                      {tab.session.alive && (
                                        <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-[var(--ag-success-text)] ring-1 ring-[var(--ag-canvas)]" />
                                      )}
                                    </span>
                                  ) : tab.kind === 'agent' ? (
                                    (() => {
                                      const ag = snapshot?.agents.find(
                                        (a) => a.name.toLowerCase() === tab.agentName.toLowerCase()
                                      );
                                      return (
                                        <AgentAvatar
                                          name={tab.agentName}
                                          provider={ag?.provider}
                                          command={ag?.command}
                                          color={ag?.color}
                                          size={15}
                                          dark={resolvedDark}
                                        />
                                      );
                                    })()
                                  ) : tab.kind === 'launcher' ? (
                                    <Plus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                  ) : (
                                    <span className="inline-flex shrink-0 items-center gap-1">
                                      <span
                                        className="h-1.5 w-1.5 rounded-full"
                                        style={{
                                          backgroundColor:
                                            tab.agentColor ?? 'var(--ag-success-text)',
                                        }}
                                      />
                                      <GitBranch className="h-3 w-3 opacity-80" />
                                    </span>
                                  );
                                const badge =
                                  tab.kind === 'surface'
                                    ? renderSurfaceTabBadge(tab.surface, {
                                        openTasksCount,
                                        pendingCount: pendingApprovals.length,
                                        conflictCount,
                                      })
                                    : null;
                                return {
                                  id: tab.id,
                                  label,
                                  tooltip,
                                  icon,
                                  badge,
                                  closable: true,
                                  closeAriaLabel: t('closeItemAria', { label }),
                                  draggable: tab.kind !== 'launcher',
                                  maxWidthClassName: 'max-w-[172px]',
                                };
                              }),
                            ];
                            return (
                              <div className="flex min-w-0 flex-1 items-center gap-1">
                                <div className="relative flex shrink-0 items-center">
                                  <button
                                    ref={roomHeaderMenuBtnRef}
                                    type="button"
                                    aria-label={t('roomHeaderMenuAria')}
                                    aria-expanded={roomHeaderMenuOpen}
                                    aria-haspopup="menu"
                                    title={t('roomHeaderMenuAria')}
                                    onClick={() => {
                                      setCenterPlusMenuOpen(false);
                                      setRoomHeaderMenuOpen((v) => !v);
                                    }}
                                    className={`no-drag inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition ${
                                      roomHeaderMenuOpen
                                        ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                                        : 'hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                                    }`}
                                  >
                                    <ChevronDown
                                      aria-hidden="true"
                                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                        roomHeaderMenuOpen ? 'rotate-180' : ''
                                      }`}
                                    />
                                  </button>
                                  {roomHeaderDropdown}
                                </div>
                                <WorkbenchTabBar
                                  items={centerWorkbenchTabItems}
                                  activeId={activeCenterTab ? activeCenterTab.id : CENTER_CHAT_TAB_ID}
                                  ariaLabel={t('centerTablistAria')}
                                  onSelect={(id) => {
                                    if (id === CENTER_CHAT_TAB_ID) {
                                      showRoomDiscussion();
                                    } else {
                                      updateRoomWorkbench(activeRoom.id, (curr) => ({
                                        ...curr,
                                        activeCenterTabId: id,
                                      }));
                                    }
                                  }}
                                  onClose={(id) => {
                                    if (id !== CENTER_CHAT_TAB_ID) {
                                      handleCloseWorkbenchItem(activeRoom.id, id);
                                    }
                                  }}
                                  onDragStart={(e, item) => {
                                    const tab = centerTabItems.find((t) => t.id === item.id);
                                    if (!tab || tab.kind === 'launcher') return;
                                    const payload: DraggedWorkbenchPayload = {
                                      source: 'item',
                                      roomId: activeRoom.id,
                                      kind: tab.kind,
                                      id: tab.id,
                                      path: tab.kind === 'file' ? tab.path : undefined,
                                      name: item.label,
                                      worktreeId: tab.kind === 'file' ? tab.worktreeId : undefined,
                                      sourceDock: 'center-tab',
                                    };
                                    serializeDragPayload(e.dataTransfer, payload);
                                    setActiveWorkbenchDrag(payload);
                                  }}
                                  onDragEnd={clearWorkbenchDrag}
                                  trailing={
                                    tabBarDropActive ? (
                                      <span className="inline-flex h-6 shrink-0 items-center px-1.5 text-[11px] font-medium text-[var(--ag-accent)]">
                                        {t('headerDropOpenShort')}
                                      </span>
                                    ) : (
                                      <button
                                        ref={centerPlusBtnRef}
                                        type="button"
                                        onClick={toggleCenterPlusMenu}
                                        title={t('openSurface')}
                                        aria-label={t('openSurface')}
                                        aria-expanded={centerPlusMenuOpen}
                                        className={`ukihashi-press relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
                                          centerPlusMenuOpen
                                            ? 'bg-[var(--ag-subtle)] text-[var(--ag-text)]'
                                            : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                                        }`}
                                      >
                                        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                        {showPendingDotOnCenterPlus && (
                                          <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--ag-danger-text)]" />
                                        )}
                                      </button>
                                    )
                                  }
                                />
                              </div>
                            );
                          })()}
                      </div>

                      {/* Quiet Thread Actions: Urgent status controls + Native Lead app icon (+ window-edge controls when primary is rightmost) */}
                      <div className="no-drag flex shrink-0 items-center gap-0.5">
                        {!splitOnRight && roomStatusControls}
                        {nativeLeadOpenButton}
                        {!splitOnRight && windowEdgeControls}
                      </div>

                      {centerPlusMenuOpen && activeRoom && (
                        <div
                          ref={centerPlusMenuRef}
                          style={{ left: centerPlusMenuLeft, width: SURFACE_POPOVER_WIDTH }}
                          className="ukihashi-popover ukihashi-floating no-drag absolute top-full z-40 mt-1 rounded-xl p-1.5"
                        >
                          <SurfaceLauncher
                            mode="popover"
                            room={activeRoom}
                            agents={displayAgents}
                            tasks={snapshot?.tasks ?? []}
                            approvals={snapshot?.approvals ?? []}
                            worktrees={snapshot?.worktrees ?? []}
                            agentActivities={snapshot?.agentActivities ?? []}
                            mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                            openSurfaces={centerOpenSurfaces}
                            enableShortcuts={!drawerVisible && !settingsOpen && !remoteSession}
                            onOpenSurface={(surface) => {
                              setCenterPlusMenuOpen(false);
                              handleOpenSurface(surface, {
                                dock: 'center-tab',
                                replaceLauncherId: activeLauncherTab?.id,
                              });
                            }}
                            onOpenTerminal={() => {
                              setCenterPlusMenuOpen(false);
                              void handleCreateTerminal({
                                dock: 'center-tab',
                                replaceLauncherId: activeLauncherTab?.id,
                              });
                            }}
                            onOpenDiff={(wt) => {
                              setCenterPlusMenuOpen(false);
                              handleOpenDiffTab(
                                wt.id,
                                wt.agentName,
                                wt.agentColor,
                                wt.branchName,
                                null,
                                'center-tab',
                                activeLauncherTab?.id
                              );
                            }}
                          />
                        </div>
                      )}
                    </header>

                    {portFallbackBannerNode}

                    {/* Primary Pane Body */}
                    <div className="relative flex min-h-0 flex-1 overflow-hidden">
                      {!activeRoom ? (
                        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                          <img
                            src="./ukihashi.png"
                            alt="Ukihashi"
                            className="ukihashi-card h-11 w-11 rounded-2xl bg-[var(--ag-surface)] p-1"
                          />
                          <h1 className="mt-4 text-base font-semibold tracking-tight text-[var(--ag-text)]">
                            {t('emptyRoomsTitle')}
                          </h1>
                          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--ag-text-muted)]">
                            {t('emptyRoomsSubtitle')}
                          </p>
                          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                            <TahoeButton
                              variant="primary"
                              size="default"
                              leadingIcon={<Plus className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setCreateRoomInitialRepo(null);
                                setCreateRoomOpen(true);
                              }}
                            >
                              {t('emptyRoomsNewRoomBtn')}
                            </TahoeButton>
                            <TahoeButton
                              variant="secondary"
                              size="default"
                              leadingIcon={<FolderGit2 className="h-3.5 w-3.5" />}
                              onClick={() => setCreateProjectOpen(true)}
                            >
                              {t('emptyRoomsAddProjectBtn')}
                            </TahoeButton>
                          </div>
                          <TahoeButton
                            variant="ghost"
                            size="compact"
                            leadingIcon={<Link2 className="h-3 w-3" />}
                            onClick={() => setJoinRemoteOpen(true)}
                            className="mt-3 text-[11px] text-[var(--ag-text-muted)]"
                          >
                            {t('emptyRoomsJoinRemoteBtn')}
                          </TahoeButton>
                        </div>
                      ) : !centerHiddenByExpandedInspector ? (
                        <>
                      {showingChat && (
                        <div className="flex min-h-0 min-w-0 flex-1">
                          <ConnectedChatPane
                            room={activeRoom}
                            visible={!settingsOpen && !remoteSession}
                            resolvedDark={resolvedDark}
                            viewMode={activeChatViewMode}
                            onChangeViewMode={(mode) => {
                              if (!activeRoom) return;
                              setChatViewModeByRoom((prev) => ({ ...prev, [activeRoom.id]: mode }));
                            }}
                            hasMoreMessages={snapshot?.hasMoreMessages}
                            loadingOlderMessages={loadingOlderMessages}
                            onLoadOlderMessages={handleLoadOlderMessages}
                            replyCountsByMessageId={snapshot?.replyCountsByMessageId}
                            totalMessageCount={snapshot?.totalMessageCount}
                            onSearchRoomMessages={handleSearchRoomMessages}
                            onJumpToMessage={handleJumpToMessage}
                            jumpToMessageRequest={jumpMessageRequest}
                            onOpenThreadInRight={handleOpenThreadInRight}
                            openSearchNonce={openChatSearchNonce}
                            activeWorkbenchDrag={activeWorkbenchDrag}
                            onDropWorkspaceFile={(payload) => {
                              setActiveWorkbenchDrag(null);
                              setCenterDropSide(null);
                              setTabBarDropActive(false);
                              if (payload.path) handleMentionFile(payload.path);
                            }}
                            agents={displayAgents}
                            agentActivities={snapshot?.agentActivities ?? []}
                            messages={chatMessages}
                            pendingApprovals={pendingApprovals}
                            sendShortcut={appSettings?.sendShortcut}
                            apiDefaults={appSettings?.apiDefaults}
                            onOpenFile={(filePath, name) =>
                              handleOpenFileTab(filePath, name, null, { dock: 'right' })
                            }
                            onOpenAgentTab={(agentName, dock = 'center-tab') =>
                              handleOpenAgentTab(agentName, dock)
                            }
                            onConfigureAgent={(agent) => setAgentModal({ open: true, agent })}
                            onQuickSaveAgentModel={handleQuickSaveAgentModel}
                            discoveredAgents={discoveredAgents}
                            onQuickSwitchAgentProvider={handleQuickSwitchAgentProvider}
                            onHandoffToNewRoom={
                              activeRoom
                                ? () => {
                                    setPendingHandoff(null);
                                    setHandoffSourceRoom(activeRoom);
                                  }
                                : undefined
                            }
                            nativeTakeover={nativeTakeover}
                            onFocusNativeLead={
                              nativeTakeover?.active ? handleOpenNativeLead : undefined
                            }
                            onFocusNativeApp={async (agentId) => {
                              if (!activeRoom) return;
                              const res = await window.ukihashi.focusNativeApp(
                                activeRoom.id,
                                agentId ?? null
                              );
                              if (!res.ok && res.error) {
                                showToast(res.error, 'error');
                              }
                            }}
                            onDismissNativeAttention={async (agentId) => {
                              if (!activeRoom) return;
                              await window.ukihashi.dismissNativeAttention(activeRoom.id, agentId);
                            }}
                            onReleaseNativeLead={
                              nativeTakeover?.active ? handleReleaseNativeLead : undefined
                            }
                            onSyncNativeLead={
                              nativeTakeover?.active ? handleSyncNativeLead : undefined
                            }
                            onCopyNativeLeadPrompt={
                              nativeTakeover?.active ? handleCopyNativeLeadPrompt : undefined
                            }
                            onSendMessage={async (body, replyTo, attachments, selection) => {
                              if (!activeRoom) return;
                              try {
                                await window.ukihashi.postMessage({
                                  roomId: activeRoom.id,
                                  body,
                                  fromMainChat: true,
                                  replyTo,
                                  selection,
                                  attachments,
                                });
                              } catch (err) {
                                if (
                                  String((err as Error)?.message ?? '').includes(
                                    'NATIVE_TAKEOVER_ACTIVE'
                                  )
                                ) {
                                  throw new Error(
                                    t('errorNativeTakeoverSendBlocked', {
                                      app:
                                        nativeTakeover?.appName ||
                                        nativeLeadTarget?.appName ||
                                        'Native',
                                    })
                                  );
                                }
                                throw err;
                              }
                            }}
                            onJumpToApprovals={(agentId) => agentId ? handleFocusAgentRun(agentId) : openInspector('runs')}
                            onQuickApprove={(id) => void window.ukihashi.resolveApproval(id, 'approved')}
                            onQuickReject={(id) =>
                              void window.ukihashi.resolveApproval(id, 'rejected', {
                                note: t('approvalQuickRejectNote'),
                              })
                            }
                            onStopAgent={async (agentId) => {
                              if (!activeRoom) return;
                              clearAgentStream(activeRoom.id, agentId);
                              await window.ukihashi.stopAgent(activeRoom.id, agentId);
                              showToast(t('toastAgentStopped'), 'info');
                            }}
                            onRetryAgent={async (agentId) => {
                              if (!activeRoom) return;
                              if (activeRoom.status === 'stopped') {
                                showToast(t('headerStoppedBadge'), 'info');
                                return;
                              }
                              await window.ukihashi.wakeAgent(activeRoom.id, agentId);
                              showToast(t('toastAgentRetried'), 'info');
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
                                  ? t('toastRoomResumedWoken', {
                                      agents: res.wokenAgents.join(t('listSeparator')),
                                    })
                                  : t('toastRoomResumed'),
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
                                formatDecisionToast(resolution.kind, res.wokenAgents),
                                resolution.kind === 'reject' ? 'info' : 'success'
                              );
                            }}
                            onOpenConnectModal={() => setConnectOpen(true)}
                            onNotifyError={(msg) => showToast(msg, 'error')}
                          />
                        </div>
                      )}

                      {showingLauncherTab && activeRoom && activeLauncherTab && (
                        <SurfaceLauncher
                          mode="empty"
                          room={activeRoom}
                          agents={displayAgents}
                          tasks={snapshot?.tasks ?? []}
                          approvals={snapshot?.approvals ?? []}
                          worktrees={snapshot?.worktrees ?? []}
                          agentActivities={snapshot?.agentActivities ?? []}
                          mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                          enableShortcuts={!drawerVisible && !settingsOpen && !remoteSession && !centerPlusMenuOpen}
                          closeLabel={t('closeTabLabel')}
                          onOpenSurface={(surface) =>
                            handleOpenSurface(surface, {
                              dock: 'center-tab',
                              replaceLauncherId: activeLauncherTab.id,
                            })
                          }
                          onOpenTerminal={() =>
                            void handleCreateTerminal({
                              dock: 'center-tab',
                              replaceLauncherId: activeLauncherTab.id,
                            })
                          }
                          onOpenDiff={(wt) =>
                            handleOpenDiffTab(
                              wt.id,
                              wt.agentName,
                              wt.agentColor,
                              wt.branchName,
                              null,
                              'center-tab',
                              activeLauncherTab.id
                            )
                          }
                          onClose={() =>
                            handleCloseWorkbenchItem(activeRoom.id, activeLauncherTab.id)
                          }
                        />
                      )}

                      {activeRoom &&
                        activeCenterTab?.kind === 'surface' &&
                        activeCenterTab.surface === 'files' && (
                          <div className="ukihashi-tab-panel-in flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            {renderCenterSurface('files', 'center-tab')}
                          </div>
                        )}

                      {activeRoom &&
                        activeCenterTab?.kind === 'surface' &&
                        activeCenterTab.surface === 'tasks' && (
                          <div className="ukihashi-tab-panel-in flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            {renderCenterSurface('tasks', 'center-tab')}
                          </div>
                        )}

                      {activeRoom &&
                        activeCenterTab?.kind === 'surface' &&
                        activeCenterTab.surface === 'runs' && (
                          <div className="ukihashi-tab-panel-in flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            {renderCenterSurface('runs', 'center-tab')}
                          </div>
                        )}

                      {showingAgentTab && activeRoom && activeAgentTab && (
                        <ConnectedSubagentThreadView
                          room={activeRoom}
                          agents={displayAgents}
                          leadAgent={activeLeadAgent}
                          allMessages={snapshot?.messages ?? []}
                          activeGroup={null}
                          drawer={{ groupId: null, workerName: activeAgentTab.agentName, scope: 'all' }}
                          resolvedDark={resolvedDark}
                          sendShortcut={appSettings?.sendShortcut}
                          agentActivities={snapshot?.agentActivities ?? []}
                          embedded
                          onOpenFile={(filePath, name) =>
                            handleOpenFileTab(filePath, name, null, { dock: 'right' })
                          }
                          onStopAgent={async (agentId) => {
                            clearAgentStream(activeRoom.id, agentId);
                            await window.ukihashi.stopAgent(activeRoom.id, agentId);
                            showToast(t('toastAgentStopped'), 'info');
                          }}
                          onResolveDecisionGate={async (messageId, resolution) => {
                            const res = await window.ukihashi.resolveDecisionGate(
                              activeRoom.id,
                              messageId,
                              resolution
                            );
                            showToast(
                              formatDecisionToast(resolution.kind, res.wokenAgents),
                              resolution.kind === 'reject' ? 'info' : 'success'
                            );
                          }}
                          activeWorkbenchDrag={activeWorkbenchDrag}
                          onSendDirectToWorker={handleSendDirectToWorker}
                        />
                      )}

                      {showingDiffTab && activeRoom && activeDiffTab && (
                        <DeferredDiffReviewPane
                          key={`${activeRoom.id}:center:${activeDiffTab.id}`}
                          roomId={activeRoom.id}
                          agentId={activeDiffTab.targetId}
                          targetId={activeDiffTab.targetId}
                          agentName={activeDiffTab.agentName}
                          agentColor={activeDiffTab.agentColor}
                          initialFilePath={activeDiffTab.initialFilePath}
                          focusNonce={activeDiffTab.focusNonce}
                          embedded
                          onToggleFullscreen={() => {
                            setDiffReviewTarget({
                              targetId: activeDiffTab.targetId,
                              agentName: activeDiffTab.agentName,
                              agentColor: activeDiffTab.agentColor,
                              branchName: activeDiffTab.branchName,
                              initialFilePath: activeDiffTab.initialFilePath,
                            });
                          }}
                          onQuickMerge={() =>
                            handleDeliverWorktree(
                              activeDiffTab.targetId,
                              appSettings?.defaultMergeStrategy ?? 'squash'
                            )
                          }
                          onSendFeedback={async (message) => {
                            await window.ukihashi.postMessage({ roomId: activeRoom.id, body: message });
                            showRoomDiscussion();
                            showToast(
                              t('toastDiffFeedbackSent', { name: activeDiffTab.agentName }),
                              'success'
                            );
                          }}
                          onClose={() => handleCloseWorkbenchItem(activeRoom.id, activeDiffTab.id)}
                        />
                      )}

                      {showingFilePreview && activeRoom && activeFileTab && (
                        <FilePreviewPane
                          key={`${activeRoom.id}:center:${activeFileTab.id}`}
                          roomId={activeRoom.id}
                          filePath={activeFileTab.path}
                          worktreeId={activeFileTab.worktreeId}
                          hasWorkspace={Boolean(activeRoom.repoPath || activeRoom.scratchPath)}
                          onMentionFile={handleMentionFile}
                          onSavedToWorkspace={(relativePath, name) =>
                            handleSavedFileToWorkspace(activeRoom.id, activeFileTab.id, relativePath, name)
                          }
                          onOpenLinkedFile={(filePath, name) =>
                            handleOpenFileTab(filePath, name, null, { dock: 'center-tab' })
                          }
                          onOpenExternal={(p) => window.ukihashi.openPath(p)}
                          onRevealPath={(p) => window.ukihashi.revealPath(p)}
                        />
                      )}

                      {/* Unmount inactive center-tab terminals (TerminalPane rehydrates via terminalBufferWithSeq) */}
                      {activeRoom && activeCenterTab?.kind === 'terminal' && (
                        <div key={activeCenterTab.id} className="flex min-h-0 flex-1">
                          <TerminalPane
                            session={activeCenterTab.session}
                            visible={!settingsOpen && !remoteSession}
                            resolvedDark={resolvedDark}
                            fontSize={appSettings?.fontSize}
                            onRestart={() =>
                              handleRestartTerminal(
                                activeRoom.id,
                                activeCenterTab.id,
                                activeCenterTab.session.cwd
                              )
                            }
                            onOpenPath={(p) => window.ukihashi.openPath(p)}
                          />
                        </div>
                      )}
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Full-Height Vertical Divider + Secondary Split Pane (Orca layout) */}
                  {splitVisible && activeRoom && activeCenterSplit && !centerHiddenByExpandedInspector && (
                    <>
                      <div
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={t('resizeSplitAria')}
                        aria-valuemin={28}
                        aria-valuemax={72}
                        aria-valuenow={Math.round(splitRatio * 100)}
                        title={t('resizeSplitTooltip')}
                        onPointerDown={(e) => startSplitResize(activeWorkbench.splitSide, e)}
                        onKeyDown={(e) => {
                          const step = e.shiftKey ? 0.08 : 0.04;
                          const dir = activeWorkbench.splitSide === 'left' ? 1 : -1;
                          if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            commitSplitRatio(splitRatio + dir * step);
                          } else if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            commitSplitRatio(splitRatio - dir * step);
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            commitSplitRatio(0.5);
                          }
                        }}
                        onDoubleClick={() => commitSplitRatio(0.5)}
                        className={`relative z-20 -mx-[2px] w-[4px] shrink-0 cursor-col-resize bg-[var(--ag-accent)] transition-opacity duration-150 focus-visible:opacity-65 focus-visible:outline-none ${
                          resizingSide === 'split'
                            ? 'opacity-65'
                            : 'opacity-0 hover:opacity-45'
                        }`}
                      />
                      <ConnectedCenterSplitPane
                        room={activeRoom}
                        agents={displayAgents}
                        leadAgent={activeLeadAgent}
                        messages={snapshot?.messages ?? []}
                        tasks={snapshot?.tasks ?? []}
                        approvals={snapshot?.approvals ?? []}
                        worktrees={snapshot?.worktrees ?? []}
                        agentActivities={snapshot?.agentActivities ?? []}
                        mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                        sendShortcut={appSettings?.sendShortcut}
                        items={centerSplitItems}
                        activeId={activeCenterSplit.id}
                        splitSide={activeWorkbench.splitSide}
                        visible={!settingsOpen && !remoteSession}
                        enableEmptyShortcuts={!drawerVisible && !showingLauncherTab && !centerPlusMenuOpen}
                        resolvedDark={resolvedDark}
                        defaultMergeStrategy={appSettings?.defaultMergeStrategy}
                        leadingTrafficLightPad={!sidebarOpen && splitOnLeft}
                        trailingControls={splitOnRight ? <>{roomStatusControls}{windowEdgeControls}</> : undefined}
                        style={{ width: 'var(--ag-split-w)', flexShrink: 0 }}
                        onSelect={(id) =>
                          updateRoomWorkbench(activeRoom.id, (curr) => ({
                            ...curr,
                            activeCenterSplitId: id,
                          }))
                        }
                        onClose={(id) => handleCloseWorkbenchItem(activeRoom.id, id)}
                        onClosePane={() => handleCloseSplitPane(activeRoom.id)}
                        onMove={(id, dock) => handleMoveWorkbenchItem(activeRoom.id, id, dock)}
                        onSwapSide={() =>
                          updateRoomWorkbench(activeRoom.id, (curr) => ({
                            ...curr,
                            splitSide: curr.splitSide === 'right' ? 'left' : 'right',
                          }))
                        }
                        onOpenSurfaceInSplit={(surface, replaceId) =>
                          handleOpenSurface(surface, {
                            dock: 'center-split',
                            replaceLauncherId: replaceId,
                          })
                        }
                        onOpenTerminalInSplit={(replaceId) =>
                          void handleCreateTerminal({
                            dock: 'center-split',
                            replaceLauncherId: replaceId,
                          })
                        }
                        onOpenFileInSplit={(filePath, name, replaceId) =>
                          handleOpenFileTab(filePath, name, null, {
                            dock: 'center-split',
                            replaceLauncherId: replaceId,
                          })
                        }
                        onOpenDiffInSplit={(wt, replaceId) =>
                          handleOpenDiffTab(
                            wt.id,
                            wt.agentName,
                            wt.agentColor,
                            wt.branchName,
                            null,
                            'center-split',
                            replaceId
                          )
                        }
                        renderSurface={(surface) => renderCenterSurface(surface, 'center-split')}
                        activeWorkbenchDrag={activeWorkbenchDrag}
                        onSendDirectToWorker={handleSendDirectToWorker}
                        onStopAgent={async (agentId) => {
                          clearAgentStream(activeRoom.id, agentId);
                          await window.ukihashi.stopAgent(activeRoom.id, agentId);
                          showToast(t('toastAgentStopped'), 'info');
                        }}
                        onResolveDecisionGate={async (messageId, resolution) => {
                          const res = await window.ukihashi.resolveDecisionGate(
                            activeRoom.id,
                            messageId,
                            resolution
                          );
                          showToast(
                            formatDecisionToast(resolution.kind, res.wokenAgents),
                            resolution.kind === 'reject' ? 'info' : 'success'
                          );
                        }}
                        onDragStartItem={setActiveWorkbenchDrag}
                        onDragEndItem={() => {
                          setActiveWorkbenchDrag(null);
                          setCenterDropSide(null);
                          setTabBarDropActive(false);
                        }}
                        onOpenFileInRight={(filePath, name) =>
                          handleOpenFileTab(filePath, name, null, { dock: 'right' })
                        }
                        onMentionFile={handleMentionFile}
                        onSavedFileToWorkspace={(oldId, relativePath, name) =>
                          handleSavedFileToWorkspace(activeRoom.id, oldId, relativePath, name)
                        }
                        onRestartTerminal={handleRestartTerminal}
                        onToggleDiffFullscreen={(diffItem) =>
                          setDiffReviewTarget({
                            targetId: diffItem.targetId,
                            agentName: diffItem.agentName,
                            agentColor: diffItem.agentColor,
                            branchName: diffItem.branchName,
                            initialFilePath: diffItem.initialFilePath,
                          })
                        }
                        onDeliverWorktree={(targetId, action) =>
                          handleDeliverWorktree(targetId, action)
                        }
                        onSendDiffFeedback={async (agentName, message) => {
                          await window.ukihashi.postMessage({ roomId: activeRoom.id, body: message });
                          showToast(t('toastDiffFeedbackSent', { name: agentName }), 'success');
                        }}
                        onOpenPath={(p) => window.ukihashi.openPath(p)}
                        onRevealPath={(p) => window.ukihashi.revealPath(p)}
                      />
                    </>
                  )}

                  {/* Smart Left / Right Split Drop Overlay */}
                  {centerDropSide && (
                    <div
                      className={`pointer-events-none absolute inset-y-2 z-40 flex w-[calc(50%-12px)] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--ag-accent)] bg-[var(--ag-accent-soft)] backdrop-blur-[2px] transition-all duration-150 ${
                        centerDropSide === 'left' ? 'left-2' : 'right-2'
                      }`}
                    >
                      <div className="ukihashi-card flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ag-elevated)] text-[var(--ag-accent)]">
                        <Columns2 className="h-5 w-5" />
                      </div>
                      <span className="text-xs font-semibold text-[var(--ag-text)]">
                        {centerDropSide === 'left' ? t('dropSplitLeft') : t('dropSplitRight')}
                      </span>
                      {activeWorkbenchDrag?.name && (
                        <span className="max-w-[80%] truncate font-mono text-[11px] text-[var(--ag-text-secondary)]">
                          {activeWorkbenchDrag.name}
                        </span>
                      )}
                      <span className="text-[11px] text-[var(--ag-text-muted)]">
                        {activeWorkbenchDrag?.path
                          ? t('dropSplitHintWithFile')
                          : t('dropSplitHintTabOnly')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            </div>
            {activeRoom && inspectorOpen && policy && (
              <>
                {layout.drawer && (
                  <button aria-label={t('close')} onClick={() => toggleInspector(false)}
                    className="absolute inset-0 z-30 bg-black/20" />
                )}
                {!layout.drawer && !inspectorExpanded && (
                  <div
                    role="separator"
                    tabIndex={0}
                    aria-orientation="vertical"
                    aria-label={t('resizeRightPanelAria')}
                    aria-valuemin={MIN_INSPECTOR_WIDTH}
                    aria-valuemax={getMaxInspectorWidth()}
                    aria-valuenow={effectiveInspectorWidth}
                    title={t('resizeWidthTooltip')}
                    onPointerDown={(e) => startResize('right', e, effectiveInspectorWidth)}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 48 : 16;
                      if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        commitInspectorWidth(inspectorWidth + step);
                      } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        commitInspectorWidth(inspectorWidth - step);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        commitInspectorWidth(DEFAULT_INSPECTOR_WIDTH);
                      }
                    }}
                    onDoubleClick={() => commitInspectorWidth(DEFAULT_INSPECTOR_WIDTH)}
                    className={`relative z-20 -mx-[2px] w-[4px] shrink-0 cursor-col-resize bg-[var(--ag-accent)] transition-opacity duration-150 focus-visible:opacity-65 focus-visible:outline-none ${
                      resizingSide === 'right'
                        ? 'opacity-65'
                        : 'opacity-0 hover:opacity-45'
                    }`}
                  />
                )}
                <div
                  className={
                    inspectorExpanded
                      ? sidebarOpen
                        ? 'relative flex h-full min-w-0 flex-1 overflow-hidden rounded-l-[14px] shadow-[0_0_0_1px_var(--ag-border),-3px_0_10px_-6px_rgba(0,0,0,0.06)] dark:shadow-[0_0_0_1px_var(--ag-border),-3px_0_12px_-6px_rgba(0,0,0,0.35)] [&>aside]:!border-l-0'
                        : 'contents'
                      : layout.drawer
                        ? 'ukihashi-floating absolute inset-y-0 right-0 z-40 flex [&>aside]:!w-full'
                        : 'relative z-10 flex h-full shrink-0 [&>aside]:!w-full'
                  }
                  style={inspectorExpanded ? undefined : { width: 'var(--ag-inspector-w)' }}
                >
                <InspectorPane
                  width={effectiveInspectorWidth}
                  expanded={inspectorExpanded}
                  leadingTrafficLightPad={inspectorExpanded && !sidebarOpen}
                  onToggleExpand={layout.drawer ? undefined : () => setInspectorExpanded((v) => !v)}
                  onCollapse={() => toggleInspector(false)}
                  visible={inspectorOpen && !settingsOpen && !remoteSession}
                  enableEmptyShortcuts={drawerVisible || (
                    !showingLauncherTab &&
                    !(splitVisible && activeCenterSplit?.kind === 'launcher') &&
                    !centerPlusMenuOpen
                  )}
                  room={activeRoom}
                  agents={displayAgents}
                  tasks={snapshot?.tasks ?? []}
                  messages={snapshot?.messages ?? []}
                  usage={snapshot?.usage ?? null}
                  resolvedDark={resolvedDark}
                  activeFilePath={highlightedFilePath}
                  fileTreeRefreshToken={fileTreeRefreshToken}
                  rightItems={rightItems}
                  activeRightItemId={activeWorkbench.activeRightItemId}
                  onSelectRightItem={(id) => {
                    if (!activeRoom) return;
                    const target = rightItems.find((item) => item.id === id);
                    updateRoomWorkbench(activeRoom.id, (curr) => ({
                      ...curr,
                      activeRightItemId: id,
                      ...(target?.kind === 'file' || target?.kind === 'diff'
                        ? { activeRightFileId: id }
                        : {}),
                      ...(target?.kind === 'terminal' ? { activeRightTerminalId: id } : {}),
                    }));
                    if (target?.kind === 'file') ensureRightPreviewWidth(COMFORTABLE_PREVIEW_WIDTH);
                    else if (target?.kind === 'diff') ensureRightPreviewWidth(500);
                  }}
                  onOpenSurface={(surface) => {
                    if (!activeRoom) return;
                    updateRoomWorkbench(activeRoom.id, (curr) =>
                      openRightSurfaceInWorkbench(curr, surface)
                    );
                  }}
                  onCloseWorkbenchItem={(itemId) => {
                    if (activeRoom) handleCloseWorkbenchItem(activeRoom.id, itemId);
                  }}
                  onMoveWorkbenchItem={(itemId, dock) => {
                    if (activeRoom) handleMoveWorkbenchItem(activeRoom.id, itemId, dock);
                  }}
                  onCreateTerminal={(opts) => handleCreateTerminal({ ...opts, dock: 'right' })}
                  onRestartTerminal={handleRestartTerminal}
                  onSavedFileToWorkspace={(oldId, relativePath, name) => {
                    if (activeRoom) {
                      handleSavedFileToWorkspace(activeRoom.id, oldId, relativePath, name);
                    }
                  }}
                  onToggleDiffFullscreen={(diffItem) =>
                    setDiffReviewTarget({
                      targetId: diffItem.targetId,
                      agentName: diffItem.agentName,
                      agentColor: diffItem.agentColor,
                      branchName: diffItem.branchName,
                      initialFilePath: diffItem.initialFilePath,
                    })
                  }
                  onSendDiffFeedback={async (agentName, message) => {
                    if (!activeRoom) return;
                    await window.ukihashi.postMessage({ roomId: activeRoom.id, body: message });
                    showToast(t('toastDiffFeedbackSent', { name: agentName }), 'success');
                  }}
                  onRevealPath={(p) => window.ukihashi.revealPath(p)}
                  activeWorkbenchDrag={activeWorkbenchDrag}
                  onDragStartItem={setActiveWorkbenchDrag}
                  onDragEndItem={clearWorkbenchDrag}
                  onDropItemToRight={handleDropToRight}
                  approvals={snapshot?.approvals ?? []}
                  worktrees={snapshot?.worktrees ?? []}
                  agentActivities={snapshot?.agentActivities ?? []}
                  mcpTelemetry={snapshot?.mcpTelemetry ?? []}
                  branches={activeRoom ? branchesByRoom[activeRoom.id] : undefined}
                  onBranchesLoaded={handleBranchesLoaded}
                  focusedAgentId={focusedAgentId}
                  focusedTaskId={focusedTaskId}
                  policy={policy}
                  defaultMergeStrategy={appSettings?.defaultMergeStrategy}
                  onCreateTask={createTask}
                  onUpdateTask={updateTask}
                  onDeleteTask={deleteTask}
                  onDispatchTask={handleDispatchTask}
                  onCopyAgentPrompt={handleCopyAgentPrompt}
                  onWakeAgent={handleWakeAgent}
                  onStopAgent={handleStopAgent}
                  onOpenConnectModal={() => setConnectOpen(true)}
                  onResolveApproval={handleResolveApproval}
                  onOpenGlobalPolicySettings={() => setSettingsOpen(true)}
                  onBindRepo={handleBindRepo}
                  onPromoteScratch={() => void openPromoteScratchModal(activeRoom)}
                  onChangeRoomBaseBranch={handleChangeRoomBaseBranch}
                  onCreateWorktree={handleCreateWorktree}
                  onSwitchAgentWorktree={handleSwitchAgentWorktree}
                  onOpenFile={(relativePath, name, worktreeId) =>
                    handleOpenFileTab(relativePath, name, worktreeId)
                  }
                  onMentionFile={handleMentionFile}
                  onOpenTerminal={(cwd, title) =>
                    void handleCreateTerminal({ cwd, title, dock: 'right' })
                  }
                  onRefreshWorktrees={handleRefreshWorktrees}
                  onOpenDiff={handleOpenDiffTab}
                  onSyncWorktree={handleSyncWorktree}
                  onDeliverWorktree={handleDeliverWorktree}
                  onRemoveWorktree={handleRemoveWorktree}
                  onOpenPath={(p) => window.ukihashi.openPath(p)}
                  onSelectRoom={(id) => void handleSelectRoom(id)}
                  onJumpToTask={handleJumpToTask}
                  onFocusAgentRun={handleFocusAgentRun}
                  sendShortcut={appSettings?.sendShortcut}
                  onSendThreadReply={async (body, replyTo, attachments) => {
                    if (!activeRoom) return;
                    await window.ukihashi.postMessage({
                      roomId: activeRoom.id,
                      body,
                      fromMainChat: true,
                      replyTo,
                      attachments,
                    });
                  }}
                  onJumpToMainMessage={handleLocateMessageFromThread}
                  onNotifyError={(msg) => showToast(msg, 'error')}
                />
                </div>
              </>
            )}
            <TitlebarNavControls
              sidebarOpen={sidebarOpen}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              canGoBack={canNavGoBack(navHistory)}
              canGoForward={canNavGoForward(navHistory)}
              onGoBack={() => handleNavigateHistory(-1)}
              onGoForward={() => handleNavigateHistory(1)}
              onOpenSearch={() => setCommandOpen(true)}
            />
          </>
        )}
      </main>

      {/* Modals & Toast */}
      {attentionOpen && policy && !remoteSession && (
        <DeferredAttentionCenter items={attentionItems} policy={policy} onClose={() => setAttentionOpen(false)}
          onVisit={item => void visitAttention(item)} />
      )}
      {commandOpen && <DeferredCommandMenu items={commands} onClose={() => setCommandOpen(false)} />}
      {connectOpen && (
        <DeferredConnectModal
          roomName={activeRoom?.name}
          key={activeRoom?.id ?? ''}
          roomId={activeRoom?.id ?? null}
          roomRepoPath={activeRoom?.repoPath ?? null}
          resolvedDark={resolvedDark}
          agents={displayAgents}
          discoveredAgents={discoveredAgents}
          appSettings={appSettings}
          storageInfo={storageInfo}
          onSaveAppSettings={handleUpdateAppSettings}
          onRefreshDiscovery={async () => {
            const [nextStorage, nextDiscovered] = await Promise.all([
              window.ukihashi.getStorageInfo(),
              window.ukihashi.discoverAgents(),
            ]);
            setStorageInfo(nextStorage);
            setDiscoveredAgents(nextDiscovered);
          }}
          onQuickAddAgent={async (preset) => {
            if (!activeRoom) return;
            const targetRoomId = activeRoom.id;
            const baseName = (preset.name || '').trim() || preset.provider;
            const existingAgents = snapshot?.agents ?? [];
            const sameName = existingAgents.find(
              (a) => a.name.trim().toLowerCase() === baseName.toLowerCase()
            );

            // A CLI session gets its own member, even if an external conversation shares its name.
            const apiPreset = preset.provider === 'openai_api' || preset.provider === 'gemini_api';
            if (apiPreset && sameName?.provider === 'mcp_external' && !sameName.existingSession) {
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
                sessionId: null,
              });
              applyRoomSnapshot(targetRoomId, next);
              showToast(t('toastAgentUpgradedManaged', { name: sameName.name }), 'success');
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
              model: preset.model,
              apiKey: preset.apiKey,
              baseUrl: preset.baseUrl,
              color: preset.color,
              sessionId: preset.sessionId ?? null,
            });
            applyRoomSnapshot(targetRoomId, next);
            showToast(
              preset.sessionId
                ? t('toastAgentImportedSession', { name: agentName })
                : t('toastAgentAddedToRoom', { name: agentName }),
              'success'
            );
          }}
          onAddManagedAgent={(provider, preset) => {
            setConnectOpen(false);
            setAgentModal({ open: true, provider, preset });
          }}
          onOpenSettings={(section) => {
            setSettingsInitialCategory(section);
            setSettingsOpen(true);
          }}
          onClose={() => setConnectOpen(false)}
        />
      )}

      {joinRemoteOpen && (
        <DeferredJoinRemoteModal
          onConnected={(session) => {
            setSettingsOpen(false);
            setRemoteSession(session);
            showToast(t('toastRemoteConnected', { url: session.baseUrl }), 'success');
          }}
          onClose={() => setJoinRemoteOpen(false)}
        />
      )}

      {agentModal.open && activeRoom && (
        <DeferredAgentModal
          roomId={activeRoom.id}
          roomMode={activeRoom.mode}
          isLead={isRoomLeadAgent(activeRoom, agentModal.agent)}
          resolvedDark={resolvedDark}
          initial={agentModal.agent}
          initialProvider={agentModal.provider}
          initialPreset={agentModal.preset}
          discoveredAgents={discoveredAgents}
          appSettings={appSettings}
          storageInfo={storageInfo}
          onSave={async (payload) => {
            const next = await window.ukihashi.upsertAgent(payload);
            applyRoomSnapshot(payload.roomId, next);
          }}
          onDelete={
            isRoomLeadAgent(activeRoom, agentModal.agent)
              ? undefined
              : async (agentId) => {
                  const targetRoomId = activeRoom.id;
                  clearAgentStream(targetRoomId, agentId);
                  const next = await window.ukihashi.deleteAgent(targetRoomId, agentId);
                  applyRoomSnapshot(targetRoomId, next);
                }
          }
          onHandoffToNewRoom={() => {
            setPendingHandoff(null);
            setHandoffSourceRoom(activeRoom);
          }}
          onClose={() => setAgentModal({ open: false })}
        />
      )}

      {createProjectOpen && (
        <DeferredCreateProjectModal
          existingProjects={[
            ...registeredProjects,
            ...rooms
              .map((r) => r.repoPath)
              .filter((p): p is string => Boolean(p && p.trim())),
          ]}
          defaultParentDir={lastProjectParentDir}
          onPickDirectory={(opts) => window.ukihashi.pickDirectory(opts)}
          onInspectProjectDir={(dir, opts) => window.ukihashi.inspectProjectDir(dir, opts)}
          onCreateProjectDir={(input) => window.ukihashi.createProjectDir(input)}
          onComplete={({ repoPath, displayName, gitInitialized, openCreateRoom }) => {
            const normalized = normalizeProjectPath(repoPath);
            if (!normalized) return;
            const folderLabel = getFolderBaseName(normalized);
            const cleanDisplay = displayName.trim() || folderLabel;
            const existed =
              rooms.some((r) => r.repoPath && normalizeProjectPath(r.repoPath) === normalized) ||
              registeredProjects.some((p) => normalizeProjectPath(p) === normalized);

            setRegisteredProjects((prev) => {
              const next = [normalized, ...prev.filter((p) => normalizeProjectPath(p) !== normalized)];
              try {
                window.localStorage.setItem('ukihashi:registeredProjects', JSON.stringify(next));
              } catch {
                // ignore
              }
              return next;
            });

            setProjectNames((prev) => {
              const next = { ...prev };
              if (cleanDisplay !== folderLabel) {
                next[normalized] = cleanDisplay;
              } else {
                delete next[normalized];
              }
              try {
                window.localStorage.setItem('ukihashi:projectNames', JSON.stringify(next));
              } catch {
                // ignore
              }
              return next;
            });

            const parent = extractParentDirs([normalized])[0];
            if (parent) {
              setLastProjectParentDir(parent);
              try {
                window.localStorage.setItem('ukihashi:lastProjectParentDir', parent);
              } catch {
                // ignore
              }
            }

            setExpandedProjectSignal((prev) => ({
              path: normalized,
              seq: (prev?.seq ?? 0) + 1,
            }));

            if (openCreateRoom) {
              setCreateRoomInitialRepo(normalized);
              setCreateRoomOpen(true);
              showToast(
                gitInitialized
                  ? t('toastProjectReadyContinueRoom', { name: cleanDisplay })
                  : existed
                    ? t('toastProjectUpdatedContinueRoom', { name: cleanDisplay })
                    : t('toastProjectAddedContinueRoom', { name: cleanDisplay }),
                'success'
              );
            } else {
              showToast(
                gitInitialized
                  ? t('toastProjectCreatedGit', { name: cleanDisplay })
                  : existed
                    ? t('toastProjectUpdated', { name: cleanDisplay })
                    : t('toastProjectAddedHint', { name: cleanDisplay }),
                'success'
              );
            }
          }}
          onClose={() => setCreateProjectOpen(false)}
        />
      )}

      {handoffSourceRoom && (
        <DeferredWorkspaceHandoffModal
          room={handoffSourceRoom}
          initialDraft={
            pendingHandoff?.sourceRoom.id === handoffSourceRoom.id ? pendingHandoff.draft : null
          }
          onLoadPreview={(id) => window.ukihashi.previewWorkspaceHandoff(id)}
          onContinue={({ preview, draft }) => {
            const src = handoffSourceRoom;
            setPendingHandoff({ sourceRoom: src, preview, draft });
            setHandoffSourceRoom(null);
            setCreateRoomInitialRepo(src.repoPath);
            setCreateRoomOpen(true);
          }}
          onClose={() => {
            setHandoffSourceRoom(null);
            setPendingHandoff(null);
          }}
        />
      )}

      {createRoomOpen && (
        <DeferredCreateRoomWizard
          defaultMode={
            pendingHandoff
              ? pendingHandoff.sourceRoom.mode === 'coordinator'
                ? 'peer'
                : 'coordinator'
              : appSettings?.defaultMode
          }
          defaultPeerStrategy={appSettings?.defaultPeerStrategy}
          defaultMaxAutoTurns={appSettings?.defaultMaxAutoTurns ?? 12}
          initialRepoPath={createRoomInitialRepo}
          initialName={
            pendingHandoff
              ? t('handoffRoomNameTemplate', { name: pendingHandoff.sourceRoom.name })
              : ''
          }
          handoffMeta={
            pendingHandoff
              ? {
                  sourceRoomName: pendingHandoff.sourceRoom.name,
                  sourceMode: pendingHandoff.sourceRoom.mode,
                  taskCount: pendingHandoff.draft.taskIds.length,
                  copyScratchCount: pendingHandoff.draft.copyScratchFiles
                    ? pendingHandoff.preview.scratchFileCount
                    : 0,
                }
              : null
          }
          onBackToHandoff={
            pendingHandoff
              ? () => {
                  setCreateRoomOpen(false);
                  setHandoffSourceRoom(pendingHandoff.sourceRoom);
                }
              : undefined
          }
          existingProjects={[
            ...registeredProjects,
            ...rooms
              .map((r) => r.repoPath)
              .filter((p): p is string => Boolean(p && p.trim())),
          ]}
          discoveredAgents={discoveredAgents}
          appSettings={appSettings}
          resolvedDark={resolvedDark}
          isFirstRoom={rooms.length === 0}
          onCreate={async (input) => {
            const activeHandoff = pendingHandoff;
            const res = await window.ukihashi.createRoom({
              ...input,
              ...(activeHandoff ? { handoff: activeHandoff.draft } : {}),
            });
            setActiveStreamingRoom(res.snapshot?.room.id ?? null);
            setRooms(res.rooms);
            setSnapshot(res.snapshot);
            if (activeHandoff) {
              setPendingHandoff(null);
              const transferredCount = activeHandoff.draft.taskIds.length;
              showToast(
                transferredCount === 0
                  ? t('toastHandoffCreated', {
                      source: activeHandoff.sourceRoom.name,
                      target: input.name,
                    })
                  : transferredCount === 1
                    ? t('toastHandoffCreatedWithOneTask', {
                        source: activeHandoff.sourceRoom.name,
                        target: input.name,
                      })
                    : t('toastHandoffCreatedWithTasks', {
                        source: activeHandoff.sourceRoom.name,
                        target: input.name,
                        count: transferredCount,
                      }),
                'success'
              );
            }
          }}
          onPickDirectory={() => window.ukihashi.pickDirectory()}
          onClose={() => {
            setCreateRoomOpen(false);
            setCreateRoomInitialRepo(null);
            setPendingHandoff(null);
          }}
        />
      )}

      {roomSettingsTarget && (
        <DeferredRoomSettingsModal
          room={roomSettingsTarget}
          onPickDirectory={() => window.ukihashi.pickDirectory()}
          onOpenPath={(p) => window.ukihashi.openPath(p)}
          onPromoteScratch={() => void openPromoteScratchModal(roomSettingsTarget)}
          onHandoffToNewRoom={() => {
            const src = roomSettingsTarget;
            setPendingHandoff(null);
            setHandoffSourceRoom(src);
          }}
          onScanProjectRules={(dir) => window.ukihashi.scanProjectRules(dir)}
          onSave={async (patch) => {
            const targetRoomId = roomSettingsTarget.id;
            const next = await window.ukihashi.updateRoom(targetRoomId, patch);
            if (next) {
              setRooms((prev) => prev.map((r) => (r.id === next.room.id ? next.room : r)));
              applyRoomSnapshot(targetRoomId, next);
            }
            showToast(t('toastRoomSettingsSaved'), 'success');
          }}
          onClose={() => setRoomSettingsTarget(null)}
        />
      )}

      {promoteScratchTarget && (
        <DeferredPromoteScratchModal
          room={promoteScratchTarget.room}
          scratchInfo={promoteScratchTarget.scratchInfo}
          initialMode={promoteScratchTarget.initialMode}
          initialTargetDir={promoteScratchTarget.initialTargetDir}
          onPickDirectory={() => window.ukihashi.pickDirectory()}
          onConfirm={async (options) => {
            const targetRoomId = promoteScratchTarget.room.id;
            const res = await window.ukihashi.promoteScratchRoom(targetRoomId, options);
            setRooms(res.rooms);
            if (res.snapshot) {
              applyRoomSnapshot(targetRoomId, res.snapshot);
            }
            const extras: string[] = [];
            if (res.copiedCount === 1) {
              extras.push(t('promoteExtraCopiedSingle'));
            } else if (res.copiedCount > 1) {
              extras.push(t('promoteExtraCopied', { count: res.copiedCount }));
            }
            if (res.gitInitialized) extras.push(t('promoteExtraGitInit'));
            showToast(
              extras.length > 0
                ? t('toastPromotedToProjectWithExtras', {
                    extras: extras.join(t('commaSeparator')),
                  })
                : t('toastPromotedToProject'),
              'success'
            );
          }}
          onClose={() => setPromoteScratchTarget(null)}
        />
      )}

      {diffReviewTarget && activeRoom && (
        <DeferredDiffReviewModal
          roomId={activeRoom.id}
          agentId={diffReviewTarget.targetId}
          targetId={diffReviewTarget.targetId}
          agentName={diffReviewTarget.agentName}
          agentColor={diffReviewTarget.agentColor}
          initialFilePath={diffReviewTarget.initialFilePath}
          onToggleFullscreen={() => {
            handleOpenDiffTab(
              diffReviewTarget.targetId,
              diffReviewTarget.agentName,
              diffReviewTarget.agentColor,
              diffReviewTarget.branchName,
              diffReviewTarget.initialFilePath
            );
          }}
          onQuickMerge={() =>
            handleDeliverWorktree(
              diffReviewTarget.targetId,
              appSettings?.defaultMergeStrategy ?? 'squash'
            )
          }
          onSendFeedback={async (message) => {
            await window.ukihashi.postMessage({ roomId: activeRoom.id, body: message });
            setDiffReviewTarget(null);
            showRoomDiscussion();
            showToast(
              t('toastDiffFeedbackSent', { name: diffReviewTarget.agentName }),
              'success'
            );
          }}
          onClose={() => setDiffReviewTarget(null)}
        />
      )}

      {deleteProjectConfirm && (
        <ModalBackdrop label={t('deleteProjectTitle')} onClose={() => { if (!deleteProjectConfirm.deleting) setDeleteProjectConfirm(null); }}>
          <div className="ukihashi-floating w-full max-w-md rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ag-text)]">
              {t('deleteProjectTitle')}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ag-text-secondary)]">
              {deleteProjectConfirm.roomIds.length > 0
                ? t('deleteProjectBodyWithRooms', {
                    name: deleteProjectConfirm.label,
                    count: deleteProjectConfirm.roomIds.length,
                  })
                : t('deleteProjectBodyEmpty', { name: deleteProjectConfirm.label })}
            </p>
            <p
              title={deleteProjectConfirm.repoPath}
              className="mt-1.5 truncate rounded-lg bg-[var(--ag-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--ag-text-muted)]"
            >
              {deleteProjectConfirm.repoPath.replace(/^(\/Users\/[^/]+|\/home\/[^/]+)/, '~')}
            </p>

            {deleteProjectConfirm.loading ? (
              <p className="mt-3 text-[11px] text-[var(--ag-text-muted)]">
                {t('deleteProjectInspecting')}
              </p>
            ) : deleteProjectConfirm.dirInfo?.exists && deleteProjectConfirm.dirInfo.isDirectory ? (
              deleteProjectConfirm.dirInfo.canTrash ? (
                <div
                  className={`mt-3 space-y-1.5 rounded-lg px-3 py-2 transition ${
                    deleteProjectConfirm.deleteLocalFiles
                      ? 'bg-[var(--ag-danger-bg)]'
                      : 'bg-[var(--ag-subtle)]'
                  }`}
                >
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ag-text)]">
                    <input
                      type="checkbox"
                      disabled={deleteProjectConfirm.deleting}
                      checked={deleteProjectConfirm.deleteLocalFiles}
                      onChange={(e) =>
                        setDeleteProjectConfirm((prev) =>
                          prev
                            ? { ...prev, deleteLocalFiles: e.target.checked, error: null }
                            : prev
                        )
                      }
                    />
                    <span className="font-medium">
                      {deleteProjectConfirm.dirInfo.nonEmpty
                        ? t('deleteProjectTrashNonEmpty', {
                            count: `${deleteProjectConfirm.dirInfo.fileCount ?? 0}${
                              deleteProjectConfirm.dirInfo.truncated ? '+' : ''
                            }`,
                          })
                        : t('deleteProjectTrashEmpty')}
                    </span>
                  </label>
                  <p className="pl-5 text-[11px] text-[var(--ag-text-muted)]">
                    {deleteProjectConfirm.deleteLocalFiles
                      ? t('deleteProjectTrashRecoverableHint')
                      : t('deleteProjectKeepDefaultHint')}
                  </p>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-[11px] text-[var(--ag-text-muted)]">
                  {t('deleteProjectProtectedDirHint')}
                </p>
              )
            ) : (
              <p className="mt-3 text-[11px] text-[var(--ag-text-muted)]">
                {t('deleteProjectDirMissingHint')}
              </p>
            )}

            {deleteProjectConfirm.error && (
              <p role="alert" className="mt-2.5 rounded-lg bg-[var(--ag-danger-bg)] px-3 py-1.5 text-[11px] text-[var(--ag-danger-text)]">
                {deleteProjectConfirm.error}
              </p>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <TahoeButton
                variant="ghost"
                size="compact"
                disabled={deleteProjectConfirm.deleting}
                onClick={() => setDeleteProjectConfirm(null)}
              >
                {t('cancel')}
              </TahoeButton>
              <TahoeButton
                variant="destructive"
                size="compact"
                loading={deleteProjectConfirm.deleting}
                onClick={async () => {
                  const target = deleteProjectConfirm;
                  setDeleteProjectConfirm((prev) =>
                    prev ? { ...prev, deleting: true, error: null } : prev
                  );
                  try {
                    const result = await removeProjectRooms(target.roomIds, window.ukihashi.deleteRoom);
                    pruneDeletedRooms(target.roomIds);
                    if (result) {
                      setActiveStreamingRoom(result.snapshot?.room.id ?? null);
                      setRooms(result.rooms);
                      setSnapshot(result.snapshot);
                    }
                    let trashed = false;
                    if (target.deleteLocalFiles && target.dirInfo?.canTrash) {
                      const trashRes = await window.ukihashi.trashProjectDir(target.repoPath);
                      trashed = Boolean(trashRes.trashed);
                    }
                    setRegisteredProjects((prev) => {
                      const next = prev.filter(
                        (p) => normalizeProjectPath(p) !== target.repoPath
                      );
                      try {
                        window.localStorage.setItem(
                          'ukihashi:registeredProjects',
                          JSON.stringify(next)
                        );
                      } catch {
                        // ignore
                      }
                      return next;
                    });
                    setProjectNames((prev) => {
                      if (!(target.repoPath in prev)) return prev;
                      const next = { ...prev };
                      delete next[target.repoPath];
                      try {
                        window.localStorage.setItem(
                          'ukihashi:projectNames',
                          JSON.stringify(next)
                        );
                      } catch {
                        // ignore
                      }
                      return next;
                    });
                    setDeleteProjectConfirm(null);
                    showToast(
                      trashed
                        ? t('toastProjectRemovedAndTrashed', { name: target.label })
                        : t('toastEmptyProjectRemoved', { name: target.label }),
                      'info'
                    );
                  } catch (err) {
                    setDeleteProjectConfirm((prev) =>
                      prev
                        ? {
                            ...prev,
                            deleting: false,
                            error: (err as Error)?.message || t('deleteProjectFailed'),
                          }
                        : prev
                    );
                  }
                }}
              >
                <StableLabel
                  labels={[
                    t('deleteProjectDeleting'),
                    t('deleteProjectConfirmWithTrash'),
                    t('confirmDelete'),
                  ]}
                  index={
                    deleteProjectConfirm.deleting
                      ? 0
                      : deleteProjectConfirm.deleteLocalFiles
                        ? 1
                        : 2
                  }
                />
              </TahoeButton>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {deleteRoomConfirm && (
        <ModalBackdrop label={t('deleteRoomTitle')} onClose={() => { setDeleteRoomConfirm(null); }}>
          <div className="ukihashi-floating w-full max-w-md rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ag-text)]">{t('deleteRoomTitle')}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ag-text-secondary)]">
              {t('deleteRoomBodyBefore')}
              <strong className="text-[var(--ag-text)]">
                {t('deleteRoomQuotedName', { name: deleteRoomConfirm.room.name })}
              </strong>
              {t('deleteRoomBodyAfter')}
            </p>
            {deleteRoomConfirm.room.repoPath && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
                <input
                  type="checkbox"
                  checked={deleteRoomConfirm.cleanupWorktrees}
                  onChange={(e) =>
                    setDeleteRoomConfirm((prev) =>
                      prev ? { ...prev, cleanupWorktrees: e.target.checked } : prev
                    )
                  }
                />
                <span>{t('deleteRoomCleanupWorktrees')}</span>
              </label>
            )}
            {!deleteRoomConfirm.room.repoPath && deleteRoomConfirm.scratchInfo?.exists && (
              <div className="mt-3 space-y-1.5 rounded-lg bg-[var(--ag-subtle)] px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ag-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={deleteRoomConfirm.cleanupScratch}
                    onChange={(e) =>
                      setDeleteRoomConfirm((prev) =>
                        prev ? { ...prev, cleanupScratch: e.target.checked } : prev
                      )
                    }
                  />
                  <span>
                    {deleteRoomConfirm.scratchInfo.nonEmpty
                      ? deleteRoomConfirm.scratchInfo.fileCount === 1 &&
                        !deleteRoomConfirm.scratchInfo.truncated
                        ? t('deleteRoomScratchSingle')
                        : t('deleteRoomScratchNonEmpty', {
                            count: `${deleteRoomConfirm.scratchInfo.fileCount}${deleteRoomConfirm.scratchInfo.truncated ? '+' : ''}`,
                          })
                      : t('deleteRoomScratchEmpty')}
                  </span>
                </label>
                <p
                  title={deleteRoomConfirm.room.scratchPath ?? undefined}
                  className="truncate pl-5 font-mono text-[10px] text-[var(--ag-text-muted)]"
                >
                  {t('deleteRoomScratchKeepDefault', {
                    path: (deleteRoomConfirm.room.scratchPath ?? '').replace(
                      /^(\/Users\/[^/]+|\/home\/[^/]+)/,
                      '~'
                    ),
                  })}
                </p>
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <TahoeButton
                variant="ghost"
                size="compact"
                onClick={() => setDeleteRoomConfirm(null)}
              >
                {t('cancel')}
              </TahoeButton>
              <TahoeButton
                variant="destructive"
                size="compact"
                onClick={async () => {
                  const target = deleteRoomConfirm;
                  setDeleteRoomConfirm(null);
                  const res = await window.ukihashi.deleteRoom(
                    target.room.id,
                    target.cleanupWorktrees,
                    target.cleanupScratch
                  );
                  pruneDeletedRooms([target.room.id]);
                  setActiveStreamingRoom(res.snapshot?.room.id ?? null);
                  setRooms(res.rooms);
                  setSnapshot(res.snapshot);
                  showToast(t('toastRoomDeleted', { name: target.room.name }), 'info');
                }}
              >
                {t('confirmDelete')}
              </TahoeButton>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {removeWorktreeConfirm && (
        <ModalBackdrop label={t('removeWorktreeTitle', { name: removeWorktreeConfirm.agentName })} onClose={() => { setRemoveWorktreeConfirm(null); }}>
          <div className="ukihashi-floating w-full max-w-md rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ag-text)]">
              {t('removeWorktreeTitle', { name: removeWorktreeConfirm.agentName })}
            </h2>
            {removeWorktreeConfirm.dirtyFiles.length > 0 ? (
              <div className="mt-2.5 rounded-xl bg-[var(--ag-subtle)] p-3 text-xs text-[var(--ag-text-secondary)]">
                <div className="font-medium text-[var(--ag-danger-text)]">
                  {removeWorktreeConfirm.dirtyFiles.length === 1
                    ? t('removeWorktreeDirtyWarnSingle')
                    : t('removeWorktreeDirtyWarn', {
                        count: removeWorktreeConfirm.dirtyFiles.length,
                      })}
                </div>
                <div className="mt-1.5 max-h-28 space-y-0.5 overflow-y-auto font-mono text-[11px]">
                  {removeWorktreeConfirm.dirtyFiles.slice(0, 12).map((f) => (
                    <div key={f} className="truncate">
                      • {f}
                    </div>
                  ))}
                  {removeWorktreeConfirm.dirtyFiles.length > 12 && (
                    <div>
                      {removeWorktreeConfirm.dirtyFiles.length - 12 === 1
                        ? t('removeWorktreeMoreFilesSingle')
                        : t('removeWorktreeMoreFiles', {
                            count: removeWorktreeConfirm.dirtyFiles.length - 12,
                          })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--ag-text-secondary)]">
                {removeWorktreeConfirm.aheadCount === 0
                  ? t('removeWorktreeClean')
                  : removeWorktreeConfirm.aheadCount === 1
                    ? t('removeWorktreeCleanAheadSingle')
                    : t('removeWorktreeCleanAhead', {
                        count: removeWorktreeConfirm.aheadCount,
                      })}
              </p>
            )}
            {removeWorktreeConfirm.branchName && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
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
                  {t('removeWorktreeDeleteBranchBefore')}
                  <code>{removeWorktreeConfirm.branchName}</code>
                  {t('removeWorktreeDeleteBranchAfter')}
                </span>
              </label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <TahoeButton
                variant="ghost"
                size="compact"
                onClick={() => setRemoveWorktreeConfirm(null)}
              >
                {t('cancel')}
              </TahoeButton>
              <TahoeButton
                variant="destructive"
                size="compact"
                onClick={async () => {
                  const target = removeWorktreeConfirm;
                  setRemoveWorktreeConfirm(null);
                  const next = await window.ukihashi.removeWorktree(
                    target.roomId,
                    target.agentId,
                    target.deleteBranch
                  );
                  handleCloseWorkbenchItem(target.roomId, `diff:${target.agentId}`);
                  applyRoomSnapshot(target.roomId, next);
                  showToast(t('toastWorktreeRemoved'), 'info');
                }}
              >
                <StableLabel
                  labels={[t('removeWorktreeForceConfirm'), t('removeWorktreeConfirmBtn')]}
                  index={removeWorktreeConfirm.dirtyFiles.length > 0 ? 0 : 1}
                />
              </TahoeButton>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="ukihashi-toast-in ukihashi-floating fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--ag-text)] backdrop-blur-md"
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-success-text)]" />
          ) : toast.tone === 'error' ? (
            <AlertCircle className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-danger-text)]" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
      {snapshot && currentReview && <DeferredTaskReview key={currentReview.id} task={currentReview} snapshot={snapshot} onClose={() => setReviewId(null)} />}
    </div>
    </WorkspaceActions.Provider>
  );
}
