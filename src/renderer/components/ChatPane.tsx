import { ApiModelPicker, CodexModelPicker } from './CodexModelPicker';
import { extractMentions } from '../../shared/mentions';
import {
  formatStoredModelLabel,
  supportsApiModelSelection,
  supportsCodexSelection,
} from '../../shared/model-selection';
import type { ApiDefaults, ModelSelection } from '../../shared/types';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  ExternalLink,
  EyeOff,
  FolderGit2,
  FolderOpen,
  HelpCircle,
  Link2,
  Lock,
  MessagesSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentProfile,
  AgentProvider,
  ApprovalRequest,
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  DiscoveredAgent,
  ExecutionPlanPayload,
  GitBranchInfo,
  Message,
  MessageAttachment,
  NativeLeadTakeoverState,
  Room,
  SendShortcut,
  WorkspaceHandoffMetadata,
  WorktreeInfo,
} from '../../shared/types';
import { isRoomLeadAgent } from '../../shared/room-locks';
import { tStatic, useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { selectComposerBanner } from '../utils/composer-banner';
import { AgentAvatar } from './AgentAvatar';
import { DecisionGateCard, DeliverableCard, StepsPlanCard } from './DecisionGateCard';
import { GitBranchPicker } from './GitBranchPicker';
import { MessageComposer } from './MessageComposer';
import {
  ChatMarkdownImage,
  getMessageDisplayAttachments,
  ImageLightbox,
  isAutoAttachmentCaption,
  MessageAttachmentsStrip,
  type LightboxImage,
} from './MessageMedia';
import {
  AttentionPulseDot,
  Collapsible,
  LiveElapsedTimer,
  LiveEqualizer,
  ThinkingDots,
} from './MotionPrimitives';
import { SubagentDrawer, type SubagentDrawerState } from './SubagentDrawer';
import {
  buildChatTimeline,
  collectActiveOfflineAgents,
  type ChatViewMode,
  type DelegationGroup,
} from '../utils/timeline';
import type { DraggedWorkbenchPayload } from '../utils/workbench';

function fileToBase64(file: File, readErrorMessage?: string): Promise<string> {
  const errorMsg = readErrorMessage ?? tStatic(chatMessages, 'fileReadFailed');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(errorMsg));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error(errorMsg));
    reader.readAsDataURL(file);
  });
}

interface ChatPaneProps {
  room: Room | null;
  visible?: boolean;
  resolvedDark?: boolean;
  viewMode?: ChatViewMode;
  onChangeViewMode?: (mode: ChatViewMode) => void;
  foldedDelegationCount?: number;
  openSearchNonce?: number;
  activeWorkbenchDrag?: DraggedWorkbenchPayload | null;
  onDropWorkspaceFile?: (payload: DraggedWorkbenchPayload) => void;
  requestedWorkerDrawer?: { workerName: string; nonce: number } | null;
  agents: AgentProfile[];
  agentActivities?: AgentActivitySnapshot[];
  messages: Message[];
  pendingApprovals: ApprovalRequest[];
  streamingByAgent: Record<string, { agentName: string; text: string }>;
  sendShortcut?: SendShortcut;
  apiDefaults?: ApiDefaults;
  drafts?: Record<string, string>;
  onDraftsChange?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  attachmentsByRoom?: Record<string, MessageAttachment[]>;
  onAttachmentsByRoomChange?: React.Dispatch<React.SetStateAction<Record<string, MessageAttachment[]>>>;
  attachmentPreviews?: Record<string, string>;
  onAttachmentPreviewsChange?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  replyToByRoom?: Record<string, number | null>;
  onReplyToByRoomChange?: React.Dispatch<React.SetStateAction<Record<string, number | null>>>;
  onSendMessage: (
    body: string,
    replyTo: number | null,
    attachments?: MessageAttachment[],
    selection?: Partial<ModelSelection> & { agentId: string }
  ) => Promise<void>;
  onConfigureAgent?: (agent: AgentProfile) => void;
  onQuickSaveAgentModel?: (
    agent: AgentProfile,
    patch: { model: string; effort?: string }
  ) => Promise<void>;
  discoveredAgents?: DiscoveredAgent[];
  onQuickSwitchAgentProvider?: (agent: AgentProfile, provider: AgentProvider) => Promise<void>;
  onHandoffToNewRoom?: () => void;
  nativeTakeover?: NativeLeadTakeoverState | null;
  onFocusNativeLead?: () => Promise<void>;
  onFocusNativeApp?: (agentId?: string) => Promise<void>;
  onDismissNativeAttention?: (agentId: string) => Promise<void>;
  onReleaseNativeLead?: () => Promise<void>;
  onSyncNativeLead?: () => Promise<void>;
  onCopyNativeLeadPrompt?: () => Promise<void>;
  onJumpToApprovals: () => void;
  onQuickApprove: (approvalId: string) => void;
  onQuickReject: (approvalId: string) => void;
  onStopAgent?: (agentId: string) => void;
  onRetryAgent?: (agentId: string) => void;
  onContinueRoom?: (mode: 'resume' | 'extend_10' | 'escalate_lead') => Promise<void>;
  onResolveDecisionGate?: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
  onOpenFile?: (filePath: string, name?: string) => void;
  onOpenAgentTab?: (agentName: string, dock?: 'center-tab' | 'center-split') => void;
  onOpenConnectModal?: () => void;
  onNotifyError?: (message: string) => void;
  branches?: GitBranchInfo[];
  worktrees?: WorktreeInfo[];
  onBranchesLoaded?: (branches: GitBranchInfo[]) => void;
  onChangeBaseBranch?: (branchName: string) => Promise<void>;
  onBindRepo?: () => Promise<void>;
  onOpenRunsPanel?: () => void;
}

const PREVIEWABLE_FILE_RE =
  /^(?:\.?\.?\/|~\/)?[a-zA-Z0-9_.@\-/]+?\.(?:md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|json|jsonc|yaml|yml|toml|css|scss|less|html|vue|svelte|py|go|rs|java|kt|swift|c|cpp|h|hpp|sh|zsh|bash|sql|txt|log|env|xml|csv|png|jpe?g|gif|webp|svg)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?$/i;

function isClickableFileToken(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 220 || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return PREVIEWABLE_FILE_RE.test(trimmed);
}

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

const MarkdownPre: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children, ...props }) => {
  const { t } = useT(chatMessages);
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    const text = extractTextFromChildren(children).replace(/\n$/, '');
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="group/code relative my-2">
      <button
        type="button"
        onClick={handleCopy}
        className="ukihashi-press absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)] group-hover/code:opacity-100"
      >
        {copied ? (
          <Check className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
        {copied ? t('commonCopied') : t('commonCopy')}
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
};

function compactSystemText(
  body: string,
  t: (key: keyof typeof chatMessages, params?: { name?: string }) => string
): string {
  const unattached =
    body.match(/已触发唤醒\s*@?([^\s，,]+)[，,]?\s*但外部窗口尚未挂起/) ??
    body.match(/wake\s+triggered\s+for\s+@?([^\s,]+),?\s*but\s+external\s+window\s+is\s+not\s+listening/i) ??
    body.match(/@?([^\s、,]+)\s*の起動をトリガーしましたが、外部ウィンドウが待機していません/);
  if (unattached) {
    return t('systemAgentNotListening', { name: unattached[1] });
  }
  return body.replace(/`ukihashi_wait_for_turn`/g, t('systemWaitForTurnLabel')).trim();
}

export const ChatPane: React.FC<ChatPaneProps> = ({
  room,
  visible = true,
  resolvedDark = false,
  viewMode = 'mainline',
  onChangeViewMode,
  foldedDelegationCount = 0,
  openSearchNonce = 0,
  activeWorkbenchDrag = null,
  onDropWorkspaceFile,
  requestedWorkerDrawer = null,
  agents,
  agentActivities = [],
  messages,
  pendingApprovals,
  streamingByAgent,
  sendShortcut = 'enter',
  apiDefaults,
  drafts: externalDrafts,
  onDraftsChange,
  attachmentsByRoom: externalAttachmentsByRoom,
  onAttachmentsByRoomChange,
  attachmentPreviews: externalAttachmentPreviews,
  onAttachmentPreviewsChange,
  replyToByRoom: externalReplyToByRoom,
  onReplyToByRoomChange,
  onSendMessage,
  onConfigureAgent,
  onQuickSaveAgentModel,
  discoveredAgents = [],
  onQuickSwitchAgentProvider,
  onHandoffToNewRoom,
  nativeTakeover = null,
  onFocusNativeLead,
  onFocusNativeApp,
  onDismissNativeAttention,
  onReleaseNativeLead,
  onSyncNativeLead,
  onCopyNativeLeadPrompt,
  onJumpToApprovals,
  onQuickApprove,
  onQuickReject,
  onStopAgent,
  onRetryAgent,
  onContinueRoom,
  onResolveDecisionGate,
  onOpenFile,
  onOpenAgentTab,
  onOpenConnectModal,
  onNotifyError,
  branches,
  worktrees = [],
  onBranchesLoaded,
  onChangeBaseBranch,
  onBindRepo,
  onOpenRunsPanel,
}) => {
  const { t, locale, formatTime } = useT(chatMessages);
  const [localDrafts, setLocalDrafts] = useState<Record<string, string>>({});
  const [localAttachmentsByRoom, setLocalAttachmentsByRoom] = useState<
    Record<string, MessageAttachment[]>
  >({});
  const [localAttachmentPreviews, setLocalAttachmentPreviews] = useState<Record<string, string>>({});
  const [localReplyToByRoom, setLocalReplyToByRoom] = useState<Record<string, number | null>>({});

  const drafts = externalDrafts ?? localDrafts;
  const setDrafts = onDraftsChange ?? setLocalDrafts;
  const attachmentsByRoom = externalAttachmentsByRoom ?? localAttachmentsByRoom;
  const setAttachmentsByRoom = onAttachmentsByRoomChange ?? setLocalAttachmentsByRoom;
  const attachmentPreviews = externalAttachmentPreviews ?? localAttachmentPreviews;
  const setAttachmentPreviews = onAttachmentPreviewsChange ?? setLocalAttachmentPreviews;
  const replyToByRoom = externalReplyToByRoom ?? localReplyToByRoom;
  const setReplyToByRoom = onReplyToByRoomChange ?? setLocalReplyToByRoom;

  const [uploading, setUploading] = useState(false);
  const [escalatingGateId, setEscalatingGateId] = useState<number | null>(null);
  const [syncingNative, setSyncingNative] = useState(false);
  const [releasingNative, setReleasingNative] = useState(false);
  const [copiedNativeTag, setCopiedNativeTag] = useState<'session' | 'prompt' | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);
  const [hotSwitchOpen, setHotSwitchOpen] = useState(false);
  const hotSwitchRef = useRef<HTMLDivElement>(null);
  const roomId = room?.id;
  const draft = roomId ? drafts[roomId] ?? '' : '';
  const mentions = extractMentions(draft, agents);
  const leadAgent =
    room?.mode === 'coordinator'
      ? (agents.find((a) => a.id === room.leadAgentId) ?? agents.find((a) => a.role === 'lead'))
      : undefined;
  const isPureLeadMode = Boolean(room?.mode === 'coordinator' && leadAgent);
  const recipient =
    mentions.length === 1
      ? agents.find((a) => a.name === mentions[0])
      : !mentions.length
        ? leadAgent
        : undefined;
  const [override, setOverride] = useState<(Partial<ModelSelection> & { agentId: string }) | undefined>();
  const selection = override && recipient?.id === override.agentId ? override : undefined;
  useEffect(() => { setOverride(undefined); }, [recipient?.id, roomId]);
  useEffect(() => {
    setHotSwitchOpen(false);
  }, [roomId]);
  useEffect(() => {
    if (!hotSwitchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!hotSwitchRef.current?.contains(e.target as Node)) {
        setHotSwitchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHotSwitchOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [hotSwitchOpen]);
  const pendingAttachments = roomId ? attachmentsByRoom[roomId] ?? [] : [];
  const replyTo = roomId ? replyToByRoom[roomId] ?? null : null;
  const setReplyTo = (next: number | null | ((curr: number | null) => number | null)) => {
    if (!roomId) return;
    setReplyToByRoom((prev) => {
      const curr = prev[roomId] ?? null;
      const resolved = typeof next === 'function' ? next(curr) : next;
      return { ...prev, [roomId]: resolved };
    });
  };
  const [threadRootId, setThreadRootId] = useState<number | null>(null);
  const [subsessionDrawer, setSubsessionDrawer] = useState<SubagentDrawerState | null>(null);
  const [sending, setSending] = useState(false);
  const sendInFlight = useRef(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Search & filter state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [authorFilter, setAuthorFilter] = useState<string>('all');
  const [hideSystem, setHideSystem] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Collapsed system group state
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [dismissedOfflineNoticeId, setDismissedOfflineNoticeId] = useState<number>(0);

  // Smart scroll state
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevRoomIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const initialMaxMsgIdRef = useRef<number>(
    messages.length > 0 ? messages[messages.length - 1].id : 0
  );

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    bottomRef.current?.scrollIntoView({ behavior });
    setUnseenCount(0);
    setIsNearBottom(true);
  };

  useEffect(() => {
    const roomId = room?.id ?? null;
    if (roomId !== prevRoomIdRef.current) {
      prevRoomIdRef.current = roomId;
      prevMsgCountRef.current = -1;
      initialMaxMsgIdRef.current =
        messages.length > 0 ? messages[messages.length - 1].id : 0;
      setThreadRootId(null);
      setSubsessionDrawer(null);
      setDismissedOfflineNoticeId(0);
      setSearchOpen(false);
      setSearchQuery('');
      setAuthorFilter('all');
      setSendError(null);
      setUnseenCount(0);
      setIsNearBottom(true);
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }));
    }
  }, [room?.id, messages]);

  useEffect(() => {
    if (!visible || threadRootId !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f' || event.isComposing) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setSearchOpen(true);
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, threadRootId]);

  useEffect(() => {
    if (!requestedWorkerDrawer) return;
    setSubsessionDrawer({
      groupId: null,
      workerName: requestedWorkerDrawer.workerName,
      scope: 'all',
    });
  }, [requestedWorkerDrawer]);

  useEffect(() => {
    if (openSearchNonce > 0 && visible && threadRootId === null) {
      setSearchOpen(true);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [openSearchNonce, visible, threadRootId]);

  useEffect(() => {
    if (searchOpen && visible && threadRootId === null) searchInputRef.current?.focus();
  }, [searchOpen, visible, threadRootId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const overflow = el.scrollHeight - el.clientHeight;
    const distance = overflow - el.scrollTop;
    const near = overflow <= 60 || distance < 96;
    setIsNearBottom(near);
    if (near) {
      setUnseenCount(0);
    }
  };

  const agentColorMap = useMemo(
    () => new Map(agents.map((a) => [a.name.toLowerCase(), a.color])),
    [agents]
  );

  const messageNumbers = useMemo(() => new Map(
    messages.filter((message) => message.authorType !== 'system')
      .map((message, index) => [message.id, index + 1])
  ), [messages]);
  const messageLabel = (id: number) => messageNumbers.has(id)
    ? `#${messageNumbers.get(id)}` : t('systemNoticeLabel');

  const threads = useMemo(() => {
    const rootById = new Map<number, number>();
    const replies = new Map<number, number>();
    // Stored messages are ordered by ID. A reply can only reference a message that already exists.
    for (const message of messages) {
      const root = (message.replyTo !== null ? rootById.get(message.replyTo) : undefined) ?? message.id;
      rootById.set(message.id, root);
      if (root !== message.id) replies.set(root, (replies.get(root) ?? 0) + 1);
    }
    return { rootById, replies };
  }, [messages]);

  const openThread = (messageId: number) => {
    const root = threads.rootById.get(messageId);
    if (root === undefined) return;
    setReplyTo(null);
    setThreadRootId(root);
    setUnseenCount(0);
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }));
  };

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((msg) => {
      if (threadRootId !== null) return threads.rootById.get(msg.id) === threadRootId;
      if (hideSystem && msg.authorType === 'system') return false;
      if (authorFilter === 'user' && msg.authorType !== 'user') return false;
      if (
        authorFilter !== 'all' &&
        authorFilter !== 'user' &&
        msg.author.toLowerCase() !== authorFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const matchBody = msg.body.toLowerCase().includes(q);
        const matchAuthor = msg.author.toLowerCase().includes(q);
        if (!matchBody && !matchAuthor) return false;
      }
      return true;
    });
  }, [messages, hideSystem, authorFilter, searchQuery, threadRootId, threads]);

  const timelineResult = useMemo(
    () =>
      buildChatTimeline({
        messages: filteredMessages,
        room,
        agents,
        viewMode: isPureLeadMode ? 'mainline' : viewMode,
        disableDelegationFolding:
          threadRootId !== null || Boolean(searchQuery.trim()) || authorFilter !== 'all',
      }),
    [filteredMessages, room, agents, isPureLeadMode, viewMode, threadRootId, searchQuery, authorFilter]
  );
  const timelineItems = timelineResult.items;

  // Count only visible messages in the current timeline so hidden Worker chatter in
  // coordinator pure-Lead view never inflates the "N 条新消息" pill.
  const visibleChatMsgCount = useMemo(() => {
    let count = 0;
    for (const item of timelineItems) {
      if (item.kind === 'message') {
        if (item.message.authorType !== 'system' || item.message.metadata?.noticeType === 'handoff_switch') {
          count += 1;
        }
      }
    }
    return count;
  }, [timelineItems]);

  const hasActiveStreamForView = useMemo(() => {
    if (!isPureLeadMode || !leadAgent) {
      return Object.keys(streamingByAgent).length > 0;
    }
    return leadAgent.id in streamingByAgent;
  }, [isPureLeadMode, leadAgent, streamingByAgent]);

  useEffect(() => {
    if (!visible || threadRootId !== null) return;
    if (searchQuery.trim() || authorFilter !== 'all') {
      prevMsgCountRef.current = visibleChatMsgCount;
      return;
    }
    if (prevMsgCountRef.current < 0) {
      prevMsgCountRef.current = visibleChatMsgCount;
      return;
    }
    const delta = visibleChatMsgCount - prevMsgCountRef.current;
    prevMsgCountRef.current = visibleChatMsgCount;
    if (isNearBottom) {
      if (delta > 0 || hasActiveStreamForView) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
      setUnseenCount(0);
    } else if (delta > 0) {
      setUnseenCount((n) => n + delta);
    }
  }, [
    room?.id,
    visibleChatMsgCount,
    hasActiveStreamForView,
    isNearBottom,
    threadRootId,
    visible,
    searchQuery,
    authorFilter,
  ]);

  useEffect(() => {
    if (
      isPureLeadMode &&
      leadAgent &&
      authorFilter !== 'all' &&
      authorFilter !== 'user' &&
      authorFilter.toLowerCase() !== leadAgent.name.toLowerCase()
    ) {
      setAuthorFilter('all');
    }
  }, [isPureLeadMode, leadAgent, authorFilter]);

  const delegationGroupsById = useMemo(() => {
    const map = new Map<string, DelegationGroup>();
    for (const item of timelineItems) {
      if (item.kind === 'delegation_group') {
        map.set(item.group.id, item.group);
      }
    }
    return map;
  }, [timelineItems]);

  const activeWorkerAgents = useMemo(() => {
    if (!isPureLeadMode || !leadAgent) return [];
    return agents.filter(
      (a) =>
        a.id !== leadAgent.id &&
        (a.status === 'working' || a.status === 'thinking' || a.id in streamingByAgent)
    );
  }, [isPureLeadMode, leadAgent, agents, streamingByAgent]);

  const activeDrawerGroup = subsessionDrawer?.groupId
    ? (delegationGroupsById.get(subsessionDrawer.groupId) ?? null)
    : null;

  const offlineState = useMemo(
    () => collectActiveOfflineAgents(messages, agents),
    [messages, agents]
  );
  const visibleOfflineAgents =
    offlineState.latestNoticeId > dismissedOfflineNoticeId ? offlineState.agents : [];

  const addSavedAttachment = async (att: MessageAttachment) => {
    if (!roomId) return;
    setAttachmentsByRoom((prev) => ({
      ...prev,
      [roomId]: [...(prev[roomId] ?? []), att],
    }));
    if (att.kind === 'image') {
      const preview = await window.ukihashi.readMediaPreview(roomId, att.path).catch(() => null);
      if (preview?.ok && preview.dataUrl) {
        setAttachmentPreviews((prev) => ({ ...prev, [att.id]: preview.dataUrl! }));
      }
    }
  };

  const handlePickFiles = async () => {
    if (!roomId || uploading) return;
    const picked = await window.ukihashi.pickFiles({ roomId });
    if (picked.length === 0) return;
    setUploading(true);
    try {
      for (const filePath of picked) {
        const fileName = filePath.split(/[/\\]/).pop() || 'file';
        const saved = await window.ukihashi.saveAttachment({
          roomId,
          fileName,
          sourcePath: filePath,
        });
        await addSavedAttachment(saved);
      }
    } catch (err) {
      onNotifyError?.((err as Error).message || t('attachmentAddFailed'));
    } finally {
      setUploading(false);
    }
  };

  const handleDropFiles = async (files: File[]) => {
    if (!roomId || files.length === 0 || uploading) return;
    setUploading(true);
    try {
      for (const file of files) {
        const dataUrl = await fileToBase64(file, t('fileReadFailed'));
        const fallbackExt = file.type.startsWith('image/')
          ? `.${file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`
          : '';
        const fileName = file.name?.trim() || `clipboard_${Date.now()}${fallbackExt}`;
        const saved = await window.ukihashi.saveAttachment({
          roomId,
          fileName,
          dataBase64: dataUrl,
          mimeType: file.type || undefined,
        });
        setAttachmentsByRoom((prev) => ({
          ...prev,
          [roomId]: [...(prev[roomId] ?? []), saved],
        }));
        if (saved.kind === 'image') {
          setAttachmentPreviews((prev) => ({ ...prev, [saved.id]: dataUrl }));
        }
      }
    } catch (err) {
      onNotifyError?.((err as Error).message || t('attachmentAddFailed'));
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!roomId) return;
    setAttachmentsByRoom((prev) => ({
      ...prev,
      [roomId]: (prev[roomId] ?? []).filter((a) => a.id !== attId),
    }));
  };

  const handleSend = async (textOverride?: string) => {
    const rawContent = (textOverride ?? draft).trim();
    const sendAttachments = textOverride === undefined ? pendingAttachments : [];
    const allImages = sendAttachments.every((a) => a.kind === 'image');
    const content =
      rawContent ||
      (sendAttachments.length > 0
        ? t(
            allImages
              ? sendAttachments.length === 1
                ? 'autoCaptionImageSingle'
                : 'autoCaptionImages'
              : sendAttachments.length === 1
                ? 'autoCaptionAttachmentSingle'
                : 'autoCaptionAttachments',
            { count: sendAttachments.length }
          )
        : '');
    if (!content || !roomId || sendInFlight.current) return;
    sendInFlight.current = true;
    setSending(true);
    setSendError(null);
    try {
      await onSendMessage(
        content,
        replyTo ?? threadRootId,
        sendAttachments.length > 0 ? sendAttachments : undefined,
        textOverride === undefined ? selection : undefined
      );
      if (textOverride === undefined) {
        setOverride(current => current === selection ? undefined : current);
        setDrafts((current) => current[roomId] === draft ? { ...current, [roomId]: '' } : current);
        if (sendAttachments.length > 0) {
          setAttachmentsByRoom((current) => ({ ...current, [roomId]: [] }));
        }
      }
      if (prevRoomIdRef.current === roomId) {
        setReplyTo((current) => current === replyTo ? null : current);
        if (isPureLeadMode && leadAgent && onOpenAgentTab) {
          const sentMentions = extractMentions(content, agents);
          const leadLower = leadAgent.name.trim().toLowerCase();
          const hasLead = sentMentions.some((m) => m.trim().toLowerCase() === leadLower);
          const workerTargets = sentMentions.filter((m) => m.trim().toLowerCase() !== leadLower);
          if (!hasLead && workerTargets.length > 0) {
            onOpenAgentTab(workerTargets[0], 'center-tab');
          } else {
            scrollToBottom('smooth');
          }
        } else {
          scrollToBottom('smooth');
        }
      }
    } catch (err) {
      const message = (err as Error).message || t('sendMessageFailed');
      if (prevRoomIdRef.current === roomId) setSendError(message);
      onNotifyError?.(message);
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  };

  const replyAuthor = replyTo !== null ? messages.find((message) => message.id === replyTo)?.author?.trim() : '';
  const replyLabel = replyTo !== null
    ? (replyAuthor
        ? t('replyToAuthorLabel', { author: replyAuthor, ref: messageLabel(replyTo) })
        : t('replyToRefLabel', { ref: messageLabel(replyTo) }))
    : threadRootId !== null
      ? t('replyThreadLabel', { ref: messageLabel(threadRootId) })
      : undefined;

  const topApproval = pendingApprovals[0];
  const hasActiveFilter = Boolean(searchQuery.trim()) || authorFilter !== 'all' || hideSystem;

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
      {/* Sticky High-Risk Approval Banner */}
      {topApproval && (
          <div className="ukihashi-banner-in flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[var(--ag-text)]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-500" />
              <span className="font-medium">
                {t('approvalRequestExec', { name: topApproval.agentName })}
              </span>
              <span className="rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--ag-text-secondary)]">
                {topApproval.riskLevel}
              </span>
              <code className="truncate rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ag-text)]">
                {topApproval.command}
              </code>
              {pendingApprovals.length > 1 && (
                <span className="rounded-full bg-[var(--ag-active)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ag-text-secondary)]">
                  +{pendingApprovals.length - 1}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onQuickApprove(topApproval.id)}
                className="rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
              >
                {t('approvalApproveExec')}
              </button>
              <button
                onClick={() => onQuickReject(topApproval.id)}
                className="rounded-md border border-[var(--ag-border-strong)] px-2.5 py-1 font-medium text-[var(--ag-text-secondary)] transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500"
              >
                {t('approvalReject')}
              </button>
              <button
                onClick={onJumpToApprovals}
                className="rounded-md px-2 py-1 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                {t('commonDetails')}
              </button>
            </div>
          </div>
        )}

        {/* Contextual Thread / On-Demand Search Bar (Hidden by default -> Zero Chrome Bloat!) */}
        {threadRootId !== null ? (
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 text-xs">
            <button
              type="button"
              onClick={() => {
                const root = threadRootId;
                setThreadRootId(null);
                setReplyTo(null);
                setIsNearBottom(false);
                requestAnimationFrame(() => document.getElementById(`msg-${root}`)?.scrollIntoView({ block: 'center' }));
              }}
              className="inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {t('threadBackToChat')}
            </button>
            <span className="flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
              <MessagesSquare className="h-3.5 w-3.5" />
              {(() => {
                const count = threads.replies.get(threadRootId) ?? 0;
                return t(count === 1 ? 'threadHeaderSummarySingle' : 'threadHeaderSummaryPlural', {
                  ref: messageLabel(threadRootId),
                  count,
                });
              })()}
            </span>
          </div>
        ) : (searchOpen || hasActiveFilter) ? (
          <div className="ukihashi-banner-in flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 focus-within:border-[var(--ag-accent)]">
                <Search className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                <input
                  ref={searchInputRef}
                  aria-label={t('searchMessagesAria')}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchOpen(false);
                      setSearchQuery('');
                    }
                  }}
                  placeholder={t('searchMessagesPlaceholder')}
                  className="w-40 bg-transparent text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-0.5">
                {[
                  { id: 'all', label: t('commonAll'), color: undefined as string | undefined },
                  { id: 'user', label: t('filterAuthorMe'), color: undefined as string | undefined },
                  ...(isPureLeadMode && leadAgent ? [leadAgent] : agents).map((a) => ({
                    id: a.name,
                    label: a.name,
                    color: a.color,
                  })),
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAuthorFilter(authorFilter === opt.id ? 'all' : opt.id)}
                    className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] transition ${
                      authorFilter === opt.id
                        ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                        : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    {opt.color && (
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: opt.color }} />
                    )}
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setHideSystem((h) => !h)}
                className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] transition ${
                  hideSystem
                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                }`}
              >
                <EyeOff className="h-3 w-3" />
                {t('filterHideSystem')}
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[var(--ag-text-muted)]">
              {hasActiveFilter && (
                <>
                  <span className="font-mono tabular-nums">
                    {filteredMessages.length}/{messages.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setAuthorFilter('all');
                      setHideSystem(false);
                    }}
                    className="text-[var(--ag-accent)] hover:underline"
                  >
                    {t('filterReset')}
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label={t('filterCloseAria')}
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                  setAuthorFilter('all');
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}

      {/* Messages Timeline (T3 Code single centered 48rem reading column) */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-6"
      >
        <div className={`mx-auto flex w-full max-w-[48rem] flex-col ${isPureLeadMode ? 'gap-6' : 'gap-5'}`}>
          {(() => {
            const hasReadyAgent = agents.some(
              (a) =>
                a.status === 'listening' ||
                a.status === 'working' ||
                a.status === 'thinking' ||
                a.provider !== 'mcp_external'
            );
            const hasSubstantiveMessages = isPureLeadMode
              ? timelineItems.some((it) => it.kind === 'message' && it.message.authorType !== 'system')
              : messages.some((m) => m.authorType !== 'system');
            const isLeadBusy = Boolean(
              isPureLeadMode &&
                leadAgent &&
                (leadAgent.status === 'working' ||
                  leadAgent.status === 'thinking' ||
                  leadAgent.id in streamingByAgent)
            );
            const showFirstRunOnboarding =
              threadRootId === null && !messages.some((m) => m.authorType !== 'system') && !hasReadyAgent;
            if ((timelineItems.length === 0 && !isLeadBusy) || showFirstRunOnboarding) {
              return (
                <div className="my-28 flex flex-col items-center justify-center px-6 text-center">
                  {showFirstRunOnboarding ? (
                    <img src="./ukihashi.png" alt="" className="mb-4 h-9 w-9 rounded-xl opacity-90" />
                  ) : isPureLeadMode && leadAgent && !hasActiveFilter ? (
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)]">
                      <AgentAvatar
                        name={leadAgent.name}
                        provider={leadAgent.provider}
                        command={leadAgent.command}
                        color={leadAgent.color}
                        size={28}
                        dark={resolvedDark}
                      />
                    </div>
                  ) : null}
                  <div className="text-[20px] font-semibold tracking-tight text-[var(--ag-text)]">
                    {showFirstRunOnboarding
                      ? t('emptyFirstRunTitle')
                      : !hasSubstantiveMessages && !hasActiveFilter
                        ? leadAgent
                          ? leadAgent.name
                          : room?.name ?? t('emptyRoomFallbackTitle')
                        : t('emptyNoMatchesTitle')}
                  </div>
                  <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[var(--ag-text-muted)]">
                    {showFirstRunOnboarding
                      ? t('emptyFirstRunDesc')
                      : !hasSubstantiveMessages && !hasActiveFilter
                        ? leadAgent
                          ? t('emptyLeadHint', { name: leadAgent.name })
                          : t('emptyPeerHint')
                        : t('emptyNoMatchesHint')}
                  </p>
                  {showFirstRunOnboarding && onOpenConnectModal && (
                    <button
                      type="button"
                      onClick={onOpenConnectModal}
                      className="ukihashi-press mt-5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {t('emptyConnectButton')}
                    </button>
                  )}
                </div>
              );
            }
            return timelineItems.map((item) => {
              if (item.kind === 'delegation_group') {
                return null;
              }

              if (item.kind === 'system_group') {
                const expanded = Boolean(expandedGroups[item.id]);
                return (
                  <div key={item.id} className="py-0.5 text-[11px] text-[var(--ag-text-muted)]">
                    <div className="flex items-center gap-2">
                      <div className="h-px flex-1 bg-[var(--ag-border)]" />
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [item.id]: !expanded }))
                        }
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text-secondary)]"
                      >
                        <ChevronRight
                          className={`h-3 w-3 transition-transform duration-150 ${
                            expanded ? 'rotate-90' : ''
                          }`}
                        />
                        <span className="tabular-nums">
                          {t(
                            item.messages.length === 1
                              ? 'systemGroupCountSingle'
                              : 'systemGroupCountPlural',
                            { count: item.messages.length }
                          )}
                        </span>
                      </button>
                      <div className="h-px flex-1 bg-[var(--ag-border)]" />
                    </div>

                    <Collapsible open={expanded}>
                      <div className="mx-auto mt-2 max-w-xl space-y-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                        {item.messages.map((m) => (
                          <div key={m.id} id={`msg-${m.id}`} className="flex items-baseline gap-2">
                            <span className="shrink-0 font-mono text-[10px] text-[var(--ag-text-muted)]">
                              {formatTime(m.createdAt, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span className="min-w-0 flex-1">{compactSystemText(m.body, t)}</span>
                          </div>
                        ))}
                      </div>
                    </Collapsible>
                  </div>
                );
              }

              const msg = item.message;
              if (msg.authorType === 'system') {
                const wsHandoff = msg.metadata?.workspaceHandoff as
                  | WorkspaceHandoffMetadata
                  | undefined;
                if (wsHandoff) {
                  const srcModeLabel =
                    wsHandoff.sourceMode === 'coordinator'
                      ? t('modeCoordinator')
                      : t('modePeer');
                  const dstModeLabel =
                    wsHandoff.targetMode === 'coordinator'
                      ? t('modeCoordinator')
                      : t('modePeer');
                  return (
                    <div
                      key={msg.id}
                      id={`msg-${msg.id}`}
                      className="my-2 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-3 text-[12px] text-[var(--ag-text-secondary)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--ag-text)]">
                          <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                          <span className="truncate">
                            {t('handoffFromRoom', { name: wsHandoff.sourceRoomName })}
                          </span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--ag-text-muted)]">
                          <span className="rounded-md border border-[var(--ag-border)] px-1.5 py-0.5">
                            {srcModeLabel} → {dstModeLabel}
                          </span>
                          {wsHandoff.transferredTaskCount > 0 && (
                            <span className="rounded-md border border-[var(--ag-border)] px-1.5 py-0.5">
                              {t(
                                wsHandoff.transferredTaskCount === 1
                                  ? 'handoffTaskCountSingle'
                                  : 'handoffTaskCountPlural',
                                { count: wsHandoff.transferredTaskCount }
                              )}
                            </span>
                          )}
                          {wsHandoff.copiedScratchFileCount > 0 && (
                            <span className="rounded-md border border-[var(--ag-border)] px-1.5 py-0.5">
                              {t(
                                wsHandoff.copiedScratchFileCount === 1
                                  ? 'fileCountSingle'
                                  : 'fileCountPlural',
                                { count: wsHandoff.copiedScratchFileCount }
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                      {wsHandoff.summary && (
                        <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--ag-text-secondary)]">
                          {wsHandoff.summary}
                        </p>
                      )}
                      {wsHandoff.nextSteps.length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-[11.5px] text-[var(--ag-text-secondary)]">
                          {wsHandoff.nextSteps.map((step, idx) => (
                            <li key={idx} className="flex gap-1.5">
                              <span className="font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                                {idx + 1}.
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <details className="mt-2">
                        <summary className="cursor-pointer select-none text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]">
                          {t('handoffViewBrief')}
                        </summary>
                        <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
                          {msg.body}
                        </pre>
                      </details>
                    </div>
                  );
                }

                const retryAgentId =
                  typeof msg.metadata?.retryAgentId === 'string' && msg.metadata?.retryable
                    ? msg.metadata.retryAgentId
                    : null;
                const isError =
                  typeof msg.metadata?.errorCode === 'string' &&
                  msg.metadata.errorCode !== 'aborted';
                const isHandoffSwitch = msg.metadata?.noticeType === 'handoff_switch';
                const summary = compactSystemText(msg.body, t);

                return (
                  <div
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={`flex items-center gap-2 py-0.5 text-[11px] ${
                      isError
                        ? 'text-red-500'
                        : isHandoffSwitch
                          ? 'py-1.5 text-[var(--ag-text-secondary)]'
                          : 'text-[var(--ag-text-muted)]'
                    }`}
                  >
                    <div className="h-px flex-1 bg-[var(--ag-border)]" />
                    <span
                      className="inline-flex max-w-[78%] items-center gap-1.5 truncate text-center"
                      title={msg.body}
                    >
                      {isHandoffSwitch && (
                        <ArrowRightLeft className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
                      )}
                      <span className="truncate">{summary}</span>
                    </span>
                    {retryAgentId && onRetryAgent && (
                      <button
                        type="button"
                        onClick={() => onRetryAgent(retryAgentId)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('commonRetry')}
                      </button>
                    )}
                    <div className="h-px flex-1 bg-[var(--ag-border)]" />
                  </div>
                );
              }

              const isUser = msg.authorType === 'user';
              const threadCount = threads.replies.get(msg.id) ?? 0;
              const badgeColor = isUser
                ? 'var(--ag-accent)'
                : agentColorMap.get(msg.author.toLowerCase()) || '#737373';
              const timeText = formatTime(msg.createdAt, {
                hour: '2-digit',
                minute: '2-digit',
              });

              const isFreshMsg = msg.id > initialMaxMsgIdRef.current;

              /* User Message: Clean right-aligned soft-surface bubble (Orca/Claude style) */
              if (isUser) {
                const userAttachments = getMessageDisplayAttachments(msg);
                const hasExplicitAttachments = userAttachments.some((a) => a.explicit);
                const hideAutoCaption =
                  hasExplicitAttachments && isAutoAttachmentCaption(msg.body);
                const hasReplyRef = msg.replyTo !== null && threads.rootById.has(msg.replyTo);
                const showTextBubble = !hideAutoCaption || hasReplyRef;

                return (
                  <article
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={`group flex scroll-mt-4 flex-col items-end ${
                      isFreshMsg ? 'ukihashi-msg-in' : ''
                    }`}
                  >
                    {showTextBubble && (
                      <div className="max-w-[82%] rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-4 py-2.5 text-[13.5px] leading-relaxed text-[var(--ag-text)] shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)]">
                        {hasReplyRef && (
                          <button
                            type="button"
                            onClick={() => {
                              if (threadRootId === null) openThread(msg.replyTo!);
                              else document.getElementById(`msg-${msg.replyTo}`)?.scrollIntoView({ block: 'center' });
                            }}
                            className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                          >
                            <CornerDownLeft className="h-3 w-3" />
                            {t('msgReplyRef', { ref: messageLabel(msg.replyTo!) })}
                          </button>
                        )}
                        {!hideAutoCaption && (
                          <div className="prose-ukihashi">
                            <ReactMarkdown
                              remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
                              components={{
                                pre: MarkdownPre,
                                img: ({ src, alt }) => (
                                  <ChatMarkdownImage src={src} alt={alt} onZoom={setLightboxImage} />
                                ),
                                table: ({ children, ...props }) => (
                                  <div className="ukihashi-table-wrap">
                                    <table {...props}>{children}</table>
                                  </div>
                                ),
                                a: ({ href, children, ...props }) => (
                                  <a
                                    {...props}
                                    href={href}
                                    onClick={(e) => {
                                      if (!href) return;
                                      e.preventDefault();
                                      if (/^https?:\/\//i.test(href)) {
                                        window.open(href, '_blank', 'noopener,noreferrer');
                                        return;
                                      }
                                      if (onOpenFile && !href.startsWith('#')) {
                                        const cleaned = href.replace(/^file:\/\//i, '');
                                        onOpenFile(cleaned);
                                      }
                                    }}
                                  >
                                    {children}
                                  </a>
                                ),
                                code: ({ className, children, ...props }) => {
                                  const raw = extractTextFromChildren(children);
                                  const isBlock = Boolean(className) || raw.includes('\n');
                                  if (!isBlock && onOpenFile && (room?.repoPath || room?.scratchPath) && isClickableFileToken(raw)) {
                                    return (
                                      <code
                                        {...props}
                                        role="button"
                                        tabIndex={0}
                                        title={t('clickToPreviewFile', { path: raw })}
                                        onClick={() => onOpenFile(raw)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            onOpenFile(raw);
                                          }
                                        }}
                                        className="cursor-pointer transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                                      >
                                        {children}
                                      </code>
                                    );
                                  }
                                  return (
                                    <code className={className} {...props}>
                                      {children}
                                    </code>
                                  );
                                },
                              }}
                            >
                              {msg.body}
                            </ReactMarkdown>
                          </div>
                        )}
                      </div>
                    )}
                    <MessageAttachmentsStrip
                      roomId={roomId ?? null}
                      message={msg}
                      align="right"
                      className={showTextBubble ? 'mt-1.5' : ''}
                      onZoomImage={setLightboxImage}
                      onOpenFile={onOpenFile}
                    />

                    <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-[var(--ag-text-muted)]">
                      {threadRootId === null && threadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => openThread(msg.id)}
                          className="inline-flex items-center gap-1 font-medium text-[var(--ag-accent)] hover:underline"
                        >
                          <MessagesSquare className="h-3 w-3" />
                          {t(threadCount === 1 ? 'replyCountSingle' : 'replyCountPlural', {
                            count: threadCount,
                          })}
                        </button>
                      )}
                      {msg.metadata?.mirroredFromNative === true && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--ag-text-muted)]">
                          <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          {t('mirroredFromNativeBadge', {
                            app:
                              typeof msg.metadata?.nativeAppName === 'string' &&
                              msg.metadata.nativeAppName
                                ? msg.metadata.nativeAppName
                                : String(msg.metadata?.nativeClient || 'Native'),
                          })}
                        </span>
                      )}
                      <span className="font-mono text-[10px] opacity-0 transition group-hover:opacity-100">
                        {messageLabel(msg.id)} · {timeText}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(msg.id);
                          textareaRef.current?.focus();
                        }}
                        className="rounded px-1.5 py-0.5 text-[11px] text-[var(--ag-text-secondary)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                      >
                        {t('commonReply')}
                      </button>
                    </div>
                  </article>
                );
              }

              /* Agent Message: Clean borderless editorial prose on white canvas */
              const authorAgent = agents.find(
                (a) => a.name.toLowerCase() === msg.author.toLowerCase()
              );
              return (
                <article
                  key={msg.id}
                  id={`msg-${msg.id}`}
                  className={`group scroll-mt-4 ${isFreshMsg ? 'ukihashi-msg-in' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <AgentAvatar
                        name={msg.author}
                        provider={authorAgent?.provider}
                        command={authorAgent?.command}
                        color={badgeColor}
                        size={20}
                        dark={resolvedDark}
                      />
                      <span className="text-[13px] font-semibold text-[var(--ag-text)]">
                        {msg.author}
                      </span>
                      {typeof msg.metadata?.modelActual === 'string' && msg.metadata.modelActual ? (
                        <span
                          title={t('modelActualTitle')}
                          className="text-[11px] text-[var(--ag-text-muted)]"
                        >
                          {formatStoredModelLabel(msg.metadata.modelActual, locale)}
                        </span>
                      ) : typeof msg.metadata?.modelRequest === 'string' && msg.metadata.modelRequest ? (
                        <span
                          title={t('modelRequestTitle')}
                          className="text-[11px] text-[var(--ag-text-muted)]"
                        >
                          {t('modelRequestedBadge', {
                            model: formatStoredModelLabel(msg.metadata.modelRequest, locale),
                          })}
                        </span>
                      ) : null}
                      {msg.metadata?.mirroredFromNative === true && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--ag-text-muted)]">
                          <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          {t('mirroredFromNativeBadge', {
                            app:
                              typeof msg.metadata?.nativeAppName === 'string' &&
                              msg.metadata.nativeAppName
                                ? msg.metadata.nativeAppName
                                : String(msg.metadata?.nativeClient || 'Native'),
                          })}
                        </span>
                      )}
                      <span
                        className={`font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)] ${
                          isPureLeadMode ? 'opacity-0 transition group-hover:opacity-100' : ''
                        }`}
                      >
                        {timeText}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ag-text-muted)] opacity-0 transition group-hover:opacity-100">
                        {messageLabel(msg.id)}
                      </span>
                      {msg.replyTo !== null && threads.rootById.has(msg.replyTo) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (threadRootId === null) openThread(msg.replyTo!);
                            else document.getElementById(`msg-${msg.replyTo}`)?.scrollIntoView({ block: 'center' });
                          }}
                          className="inline-flex items-center gap-1 rounded px-1 text-[11px] text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                        >
                          <CornerDownLeft className="h-3 w-3" />
                          {messageLabel(msg.replyTo)}
                        </button>
                      )}
                      {!isPureLeadMode &&
                        msg.mentions.map((m) => (
                          <span
                            key={m}
                            className="rounded-full bg-[var(--ag-accent-soft)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ag-text-secondary)]"
                          >
                            @{m}
                          </span>
                        ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setReplyTo(msg.id);
                        textareaRef.current?.focus();
                      }}
                      className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-[var(--ag-text-secondary)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                    >
                      {t('commonReply')}
                    </button>
                  </div>

                  <div className="mt-1.5 pl-7 text-[13.5px] leading-[1.65]">
                    {msg.metadata?.decisionGate ? (
                      (() => {
                        const gate = msg.metadata.decisionGate as DecisionGatePayload;
                        const isDockedAboveComposer =
                          gate.status === 'pending' &&
                          threadRootId === null &&
                          !nativeTakeover?.active;
                        if (isDockedAboveComposer) {
                          return (
                            <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--ag-text-secondary)]">
                              <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                              <span className="truncate">{gate.question}</span>
                            </div>
                          );
                        }
                        return (
                          <DecisionGateCard
                            gate={gate}
                            disabled={room?.status === 'stopped'}
                            escalateLeadName={
                              room?.mode === 'coordinator' &&
                              leadAgent &&
                              msg.author.toLowerCase() !== leadAgent.name.toLowerCase()
                                ? leadAgent.name
                                : null
                            }
                            onResolve={
                              onResolveDecisionGate
                                ? (res) => onResolveDecisionGate(msg.id, res)
                                : undefined
                            }
                          />
                        );
                      })()
                    ) : msg.metadata?.executionPlan ? (
                      <StepsPlanCard
                        plan={msg.metadata.executionPlan as ExecutionPlanPayload}
                      />
                    ) : msg.metadata?.deliverable ? (
                      <DeliverableCard
                        deliverable={msg.metadata.deliverable as DeliverablePayload}
                        onOpenFile={onOpenFile}
                      />
                    ) : (
                      <div className="prose-ukihashi">
                        <ReactMarkdown
                          remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
                          components={{
                            pre: MarkdownPre,
                            img: ({ src, alt }) => (
                              <ChatMarkdownImage src={src} alt={alt} onZoom={setLightboxImage} />
                            ),
                            table: ({ children, ...props }) => (
                              <div className="ukihashi-table-wrap">
                                <table {...props}>{children}</table>
                              </div>
                            ),
                            a: ({ href, children, ...props }) => (
                              <a
                                {...props}
                                href={href}
                                onClick={(e) => {
                                  if (!href) return;
                                  e.preventDefault();
                                  if (/^https?:\/\//i.test(href)) {
                                    window.open(href, '_blank', 'noopener,noreferrer');
                                    return;
                                  }
                                  if (onOpenFile && !href.startsWith('#')) {
                                    const cleaned = href.replace(/^file:\/\//i, '');
                                    onOpenFile(cleaned);
                                  }
                                }}
                              >
                                {children}
                              </a>
                            ),
                            code: ({ className, children, ...props }) => {
                              const raw = extractTextFromChildren(children);
                              const isBlock = Boolean(className) || raw.includes('\n');
                              if (!isBlock && onOpenFile && (room?.repoPath || room?.scratchPath) && isClickableFileToken(raw)) {
                                return (
                                  <code
                                    {...props}
                                    role="button"
                                    tabIndex={0}
                                    title={t('clickToPreviewFile', { path: raw })}
                                    onClick={() => onOpenFile(raw)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onOpenFile(raw);
                                      }
                                    }}
                                    className="cursor-pointer transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                                  >
                                    {children}
                                  </code>
                                );
                              }
                              return (
                                <code className={className} {...props}>
                                  {children}
                                </code>
                              );
                            },
                          }}
                        >
                          {msg.body}
                        </ReactMarkdown>
                      </div>
                    )}
                    <MessageAttachmentsStrip
                      roomId={roomId ?? null}
                      message={msg}
                      align="left"
                      excludePaths={
                        msg.metadata?.deliverable
                          ? (msg.metadata.deliverable as DeliverablePayload).filesModified
                          : undefined
                      }
                      onZoomImage={setLightboxImage}
                      onOpenFile={onOpenFile}
                    />
                  </div>

                  {threadRootId === null && threadCount > 0 && (
                    <div className="mt-2 pl-7">
                      <button
                        type="button"
                        onClick={() => openThread(msg.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ag-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <MessagesSquare className="h-3 w-3" />
                        {t(threadCount === 1 ? 'replyCountSingle' : 'replyCountPlural', {
                          count: threadCount,
                        })}
                      </button>
                    </div>
                  )}
                </article>
              );
            });
          })()}

          {/* Active streaming & working states (pure Lead only in coordinator mode; all agents in peer mode) */}
          {threadRootId === null && (() => {
            const activityByAgentId = new Map(agentActivities.map((a) => [a.agentId, a]));
            const isHiddenWorker = (agent: AgentProfile | undefined, name: string) => {
              if (!isPureLeadMode || !leadAgent) return false;
              const lower = name.trim().toLowerCase();
              return agent?.id !== leadAgent.id && lower !== leadAgent.name.trim().toLowerCase();
            };

            const streamEntries = Object.entries(streamingByAgent);
            const mainlineStreams = streamEntries.filter(([agentId, stream]) => {
              const ag = agents.find((a) => a.id === agentId);
              return !isHiddenWorker(ag, stream.agentName);
            });

            const workingOnly = agents.filter(
              (a) =>
                (a.status === 'working' || a.status === 'thinking') &&
                !(a.id in streamingByAgent)
            );
            const mainlineWorking = workingOnly.filter((a) => !isHiddenWorker(a, a.name));

            return (
              <>
                {mainlineStreams.map(([agentId, stream]) => {
                  const streamAgent = agents.find((a) => a.id === agentId);
                  return (
                    <div
                      key={agentId}
                      className={
                        isPureLeadMode
                          ? 'ukihashi-msg-in py-1'
                          : 'ukihashi-msg-in ukihashi-live-sheen ukihashi-live-card my-1 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3.5 py-3'
                      }
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2">
                          <AgentAvatar
                            name={stream.agentName}
                            provider={streamAgent?.provider}
                            command={streamAgent?.command}
                            color={streamAgent?.color}
                            size={20}
                            dark={resolvedDark}
                            status="working"
                            ringClass="ring-[var(--ag-canvas)]"
                          />
                          <span className="text-[13px] font-semibold text-[var(--ag-text)]">
                            {stream.agentName}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
                            <LiveEqualizer />
                            <span className="ukihashi-shimmer-text">{t('statusStreaming')}</span>
                          </span>
                        </span>
                        {onStopAgent && (
                          <button
                            type="button"
                            onClick={() => onStopAgent(agentId)}
                            className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Square className="h-2.5 w-2.5 fill-current" />
                            {t('commonStop')}
                          </button>
                        )}
                      </div>
                      <pre className="mt-2 whitespace-pre-wrap break-words pl-7 font-sans text-[13.5px] leading-[1.65] text-[var(--ag-text)] [overflow-wrap:anywhere]">
                        {stream.text}
                        <span
                          aria-hidden="true"
                          className="ukihashi-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] rounded-full bg-[var(--ag-accent)]"
                        />
                      </pre>
                    </div>
                  );
                })}

                {mainlineWorking.length > 0 && (
                  <div className="space-y-1.5">
                    {mainlineWorking.map((agent) => {
                      const act = activityByAgentId.get(agent.id);
                      const statusLabel =
                        act?.phase === 'tool_use' && act.toolName
                          ? t('statusCallingTool', { tool: act.toolName })
                          : agent.status === 'thinking'
                            ? t('statusThinking')
                            : t('statusWorking');
                      return (
                        <div
                          key={agent.id}
                          className={`ukihashi-msg-in flex items-center justify-between gap-2 text-xs ${
                            isPureLeadMode
                              ? 'py-1.5'
                              : 'rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <AgentAvatar
                              name={agent.name}
                              provider={agent.provider}
                              command={agent.command}
                              color={agent.color}
                              size={20}
                              dark={resolvedDark}
                              status="working"
                              ringClass="ring-[var(--ag-canvas)]"
                            />
                            <span className="shrink-0 text-[13px] font-medium text-[var(--ag-text)]">
                              {agent.name}
                            </span>
                            <span className="ukihashi-shimmer-text truncate text-[12px] text-[var(--ag-text-muted)]">
                              {statusLabel}
                            </span>
                            <ThinkingDots className="shrink-0 text-[var(--ag-text-muted)]" />
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <LiveElapsedTimer
                              since={act?.updatedAt}
                              className="text-[10.5px] text-[var(--ag-text-muted)]"
                            />
                            {agent.provider !== 'mcp_external' && onStopAgent && (
                              <button
                                type="button"
                                onClick={() => onStopAgent(agent.id)}
                                title={t('stopAgentTitle', { name: agent.name })}
                                className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Square className="h-2.5 w-2.5 fill-current" />
                                {t('commonStop')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* T3 Code Pinned Bottom Composer Stack with gentle scroll fade + BranchToolbar */}
      <div
        data-chat-composer-stack=""
        className="relative shrink-0 bg-[var(--ag-canvas)] px-6 pb-3 pt-1"
      >
        {/* Whisper-soft gradient fade so scrolling messages glide smoothly into the composer */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-full h-7 bg-gradient-to-t from-[var(--ag-canvas)] to-transparent"
        />

        {!isNearBottom && (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-3 flex justify-center">
            <button
              type="button"
              onClick={() => scrollToBottom('smooth')}
              className="ukihashi-popover ukihashi-floating ukihashi-press pointer-events-auto inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {t('scrollToBottom')}
              {unseenCount > 0 && (
                <span className="rounded-full bg-[var(--ag-primary-bg)] px-1.5 font-mono text-[10px] font-semibold text-[var(--ag-primary-text)]">
                  {unseenCount}
                </span>
              )}
            </button>
          </div>
        )}

        <div className="mx-auto w-full max-w-[48rem]">
          {/* Native GUI Attention Banner: surfaces hidden choice prompts (`ask_question`) & permission approvals */}
          {(() => {
            const attentionAlerts = agentActivities.filter(
              (act) =>
                act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
            );
            if (attentionAlerts.length === 0) return null;
            return (
              <div className="mb-2 space-y-1.5">
                {attentionAlerts.map((act) => {
                  const ag = agents.find((a) => a.id === act.agentId);
                  const isChoice = act.phase === 'waiting_user_input';
                  const appLabel = act.nativeAppName || ag?.name || act.agentName;
                  const titleText = isChoice
                    ? t('nativeAttentionQuestionTitle', {
                        agent: act.agentName,
                        app: appLabel,
                      })
                    : act.attentionUncertain
                      ? t('nativeAttentionPermissionUncertainTitle', {
                          agent: act.agentName,
                          app: appLabel,
                        })
                      : t('nativeAttentionPermissionTitle', {
                          agent: act.agentName,
                          app: appLabel,
                        });
                  const actionText = isChoice
                    ? t('nativeAttentionFocusChoice', { app: appLabel })
                    : t('nativeAttentionFocusApprove', { app: appLabel });

                  return (
                    <div
                      key={`${act.roomId}:${act.agentId}`}
                      role="alert"
                      className="ukihashi-banner-in ukihashi-card rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <AttentionPulseDot />
                          {isChoice ? (
                            <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                          )}
                          <AgentAvatar
                            name={act.agentName}
                            provider={ag?.provider}
                            command={ag?.command}
                            color={ag?.color}
                            size={17}
                            dark={resolvedDark}
                            status="none"
                            ringClass="ring-[var(--ag-canvas)]"
                          />
                          <span className="truncate font-medium text-[var(--ag-text)]">
                            {titleText}
                          </span>
                          <LiveElapsedTimer
                            since={act.updatedAt}
                            className="shrink-0 text-[10.5px] text-[var(--ag-text-muted)]"
                          />
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {onFocusNativeApp && (
                            <button
                              type="button"
                              onClick={() => void onFocusNativeApp(act.agentId)}
                              className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] transition hover:opacity-85"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>{actionText}</span>
                            </button>
                          )}
                          {onDismissNativeAttention && (
                            <button
                              type="button"
                              aria-label={t('nativeAttentionDismissAria')}
                              title={t('nativeAttentionDismissAria')}
                              onClick={() => void onDismissNativeAttention(act.agentId)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {act.attentionPrompt && (
                        <p className="mt-1.5 line-clamp-2 pl-5 text-[11.5px] leading-snug text-[var(--ag-text-secondary)]">
                          {act.attentionPrompt}
                        </p>
                      )}

                      {act.attentionOptions && act.attentionOptions.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-5">
                          {act.attentionOptions.map((opt, idx) => (
                            <span
                              key={`${idx}-${opt}`}
                              className="inline-flex max-w-[16rem] truncate rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]"
                            >
                              {opt}
                            </span>
                          ))}
                        </div>
                      )}

                      {!isChoice && (
                        <p className="mt-1 pl-5 text-[10.5px] text-[var(--ag-text-muted)]">
                          {t('nativeAttentionAutoModeTip', { app: appLabel })}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {room?.status === 'stopped' && (
            <div className="ukihashi-banner-in mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
              <span className="flex items-center gap-2 font-medium text-[var(--ag-text)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                {t('bannerRoomStopped')}
              </span>
              {onContinueRoom && (
                <button
                  type="button"
                  onClick={() => void onContinueRoom('resume')}
                  className="inline-flex h-6 items-center rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  {t('bannerResumeRelay')}
                </button>
              )}
            </div>
          )}

          {(() => {
            const banner = selectComposerBanner({
              room,
              agents,
              messages,
              replyTo,
              isPureLeadMode,
              pendingWorkerGates: timelineResult.pendingWorkerGates,
              visibleOfflineAgents,
              nativeTakeover,
              locale,
            });
            if (!banner) return null;

            if (banner.kind === 'folded_worker_gate') {
              const gateAgent = agents.find(
                (a) => a.name.toLowerCase() === banner.gateAuthor.toLowerCase()
              );
              const firstGate = banner.firstGateMsg.metadata?.decisionGate as
                | DecisionGatePayload
                | undefined;
              const gateTooltip =
                firstGate?.question?.trim() ||
                t('bannerWorkerPendingGate', { author: banner.gateAuthor });
              const isEscalating = escalatingGateId === banner.firstGateMsg.id;
              return (
                <div
                  title={gateTooltip}
                  className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[11px] text-[var(--ag-text-secondary)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <AgentAvatar
                      name={banner.gateAuthor}
                      provider={gateAgent?.provider}
                      command={gateAgent?.command}
                      color={gateAgent?.color}
                      size={16}
                      dark={resolvedDark}
                    />
                    <span className="truncate font-medium text-[var(--ag-text)]">
                      {banner.extraCount > 0
                        ? t('bannerWorkerPendingGateExtra', {
                            author: banner.gateAuthor,
                            count: banner.extraCount,
                          })
                        : t('bannerWorkerPendingGate', { author: banner.gateAuthor })}
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {banner.leadAgentName && onResolveDecisionGate && room?.status !== 'stopped' && (
                      <button
                        type="button"
                        disabled={isEscalating}
                        title={t('gateEscalateLeadTitle', { name: banner.leadAgentName })}
                        onClick={async () => {
                          if (isEscalating) return;
                          setEscalatingGateId(banner.firstGateMsg.id);
                          try {
                            await onResolveDecisionGate(banner.firstGateMsg.id, {
                              kind: 'escalate_lead',
                            });
                          } finally {
                            setEscalatingGateId(null);
                          }
                        }}
                        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)] disabled:opacity-50"
                      >
                        <ArrowRightLeft className="h-3 w-3 opacity-75" />
                        <span>{isEscalating ? t('bannerEscalating') : t('bannerEscalateLead')}</span>
                      </button>
                    )}
                    {onOpenAgentTab && (
                      <button
                        type="button"
                        onClick={() => onOpenAgentTab(banner.gateAuthor, 'center-tab')}
                        className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <span>{t('bannerViewSession')}</span>
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            if (banner.kind === 'visible_decision_gate') {
              const targetMsg = messages.find((m) => m.id === banner.targetMsgId);
              const focusGate = targetMsg?.metadata?.decisionGate as
                | DecisionGatePayload
                | undefined;
              if (targetMsg && focusGate && focusGate.status === 'pending' && !nativeTakeover?.active) {
                return (
                  <DecisionGateCard
                    key={targetMsg.id}
                    gate={focusGate}
                    docked
                    queueBadge={
                      banner.visibleCount > 1 ? `1 / ${banner.visibleCount}` : null
                    }
                    disabled={room?.status === 'stopped'}
                    escalateLeadName={
                      room?.mode === 'coordinator' &&
                      leadAgent &&
                      targetMsg.author.toLowerCase() !== leadAgent.name.toLowerCase()
                        ? leadAgent.name
                        : null
                    }
                    onResolve={
                      onResolveDecisionGate
                        ? (res) => onResolveDecisionGate(targetMsg.id, res)
                        : undefined
                    }
                  />
                );
              }
              const singleFocus = Boolean(
                (replyTo !== null && replyTo === banner.targetMsgId) || banner.visibleCount === 1
              );
              const visibleBannerText = singleFocus
                ? banner.foldedExtraCount > 0
                  ? t('bannerVisibleGateSingleExtra', { count: banner.foldedExtraCount })
                  : t('bannerVisibleGateSingle')
                : banner.foldedExtraCount > 0
                  ? t('bannerVisibleGateMultiExtra', {
                      count: banner.visibleCount,
                      extra: banner.foldedExtraCount,
                    })
                  : t('bannerVisibleGateMulti', { count: banner.visibleCount });
              const visibleBannerTooltip =
                focusGate?.question?.trim() || t('bannerVisibleGateTooltipFallback');
              return (
                <div
                  title={visibleBannerTooltip}
                  className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[11px] text-[var(--ag-text-secondary)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ag-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                    <span className="truncate">{visibleBannerText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById(`msg-${banner.targetMsgId}`);
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className="inline-flex h-6 shrink-0 items-center rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                  >
                    {t('bannerLocateCard')}
                  </button>
                </div>
              );
            }

            if (banner.kind === 'paused_reason') {
              const lastGateMsg = [...messages]
                .reverse()
                .find((m) => m.authorType === 'system' && typeof m.metadata?.gateReason === 'string');
              const requestedByRaw =
                typeof lastGateMsg?.metadata?.requestedBy === 'string' &&
                lastGateMsg.metadata.requestedBy.trim()
                  ? lastGateMsg.metadata.requestedBy.trim()
                  : '';
              const requestedByDisplay = requestedByRaw || t('memberFallback');
              const pausedBannerText =
                banner.gateReason === 'need_user'
                  ? t('bannerPausedNeedUser', { name: requestedByDisplay })
                  : banner.gateReason === 'turn_limit'
                    ? t('bannerPausedTurnLimit', { max: room?.maxAutoTurns ?? 0 })
                    : banner.gateReason === 'circuit_broken'
                      ? t('bannerPausedCircuitBroken')
                      : t('bannerPausedManual');
              return (
                <div className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[11px] text-[var(--ag-text-secondary)]">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ag-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                    <span className="truncate">{pausedBannerText}</span>
                  </span>
                  {onContinueRoom && (
                    <div className="flex shrink-0 items-center gap-1">
                      {banner.gateReason === 'need_user' && roomId && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const targetName = banner.leadAgentName || requestedByRaw;
                              const prefix = targetName ? `@${targetName} ` : '';
                              setDrafts((curr) => ({
                                ...curr,
                                [roomId]: t('reworkDraftPrompt', { prefix }),
                              }));
                              requestAnimationFrame(() => textareaRef.current?.focus());
                            }}
                            className="inline-flex h-6 items-center rounded-md px-2 font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                          >
                            {t('bannerRework')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onContinueRoom(banner.leadAgentName ? 'escalate_lead' : 'resume')
                            }
                            className="inline-flex h-6 items-center rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                          >
                            {t('bannerConfirmContinue')}
                          </button>
                        </>
                      )}
                      {banner.gateReason === 'turn_limit' && (
                        <button
                          type="button"
                          onClick={() => void onContinueRoom('extend_10')}
                          className="inline-flex h-6 items-center rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                        >
                          {t('bannerExtend10Turns')}
                        </button>
                      )}
                      {banner.gateReason !== 'need_user' && banner.gateReason !== 'turn_limit' && (
                        <button
                          type="button"
                          onClick={() => void onContinueRoom('resume')}
                          className="inline-flex h-6 items-center rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                        >
                          {t('bannerResumeRelay')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            const offlineNames = visibleOfflineAgents
              .map((a) => `@${a.name}`)
              .join(t('listSeparator'));
            return (
              <div className="ukihashi-banner-in mb-1.5 flex h-7 items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[11px] text-[var(--ag-text-secondary)]">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full border border-[var(--ag-text-muted)]" />
                  <span className="truncate">
                    {t('bannerOfflineNotListening', { names: offlineNames || banner.namesText })}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {onOpenConnectModal && (
                    <button
                      type="button"
                      onClick={onOpenConnectModal}
                      className="inline-flex h-5 items-center rounded px-1.5 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      {t('bannerConnectPanel')}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('bannerDismissOfflineAria')}
                    onClick={() => setDismissedOfflineNoticeId(offlineState.latestNoticeId)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })()}

          {sendError && (
            <div role="alert" className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs text-[var(--ag-text)]">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                <span className="truncate">{t('sendErrorBanner', { error: sendError })}</span>
              </span>
              <button
                type="button"
                aria-label={t('sendErrorDismissAria')}
                onClick={() => setSendError(null)}
                className="shrink-0 text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {nativeTakeover?.active ? (
            (() => {
              const isWatching = nativeTakeover.mirrorStatus === 'watching';
              const isMirrorOff = nativeTakeover.mirrorStatus === 'idle';
              const shortSid = nativeTakeover.sessionId
                ? nativeTakeover.sessionId.slice(0, 8)
                : null;
              return (
                <div
                  role="region"
                  aria-label={t('takeoverDockTitle', { app: nativeTakeover.appName })}
                  className="ukihashi-takeover-in ukihashi-composer relative overflow-hidden rounded-2xl px-4 py-3"
                >
                  {/* Subtle animated top shimmer line while actively mirroring */}
                  {isWatching && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] overflow-hidden bg-emerald-500/10"
                    >
                      <div className="ukihashi-takeover-sheen h-full w-1/3 bg-gradient-to-r from-transparent via-emerald-500/60 to-transparent" />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Left: Clean Lead avatar + compact 2-line status */}
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <AgentAvatar
                        name={leadAgent?.name ?? nativeTakeover.agentName}
                        provider={leadAgent?.provider}
                        command={leadAgent?.command}
                        color={leadAgent?.color}
                        size={28}
                        dark={resolvedDark}
                        status={isWatching ? 'listening' : 'detached'}
                        ringClass="ring-[var(--ag-elevated)]"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-medium text-[var(--ag-text)]">
                            {t('takeoverDockTitle', { app: nativeTakeover.appName })}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium ${
                              isWatching
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-[var(--ag-text-muted)]'
                            }`}
                          >
                            {isWatching ? (
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                            ) : (
                              <span aria-hidden="true">·</span>
                            )}
                            <span>
                              {isWatching
                                ? nativeTakeover.mirroredCount > 0
                                  ? t('takeoverDockStatusCount', {
                                      count: nativeTakeover.mirroredCount,
                                    })
                                  : t('takeoverDockStatusLive')
                                : isMirrorOff
                                  ? t('takeoverDockStatusPaused')
                                  : t('takeoverDockStatusWaiting')}
                            </span>
                          </span>
                          {shortSid && nativeTakeover.sessionId && (
                            <button
                              type="button"
                              title={t('takeoverDockSessionCopyTitle', {
                                id: nativeTakeover.sessionId,
                              })}
                              onClick={() => {
                                void navigator.clipboard
                                  .writeText(nativeTakeover.sessionId!)
                                  .catch(() => {});
                                setCopiedNativeTag('session');
                                window.setTimeout(
                                  () =>
                                    setCopiedNativeTag((c) => (c === 'session' ? null : c)),
                                  1500
                                );
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 font-mono text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              {copiedNativeTag === 'session' ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-emerald-500" />
                                  <span>{t('takeoverDockCopied')}</span>
                                </>
                              ) : (
                                <>
                                  <span>#{shortSid}</span>
                                  <Copy className="h-2.5 w-2.5 opacity-60" />
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-[var(--ag-text-muted)]">
                          <span className="truncate">
                            {isWatching
                              ? t('takeoverDockSubtitleLive')
                              : isMirrorOff
                                ? t('takeoverDockSubtitlePaused')
                                : t('takeoverDockSubtitleWaiting', {
                                    app: nativeTakeover.appName,
                                  })}
                          </span>
                          {!isWatching && onCopyNativeLeadPrompt && (
                            <button
                              type="button"
                              onClick={async () => {
                                await onCopyNativeLeadPrompt();
                                setCopiedNativeTag('prompt');
                                window.setTimeout(
                                  () =>
                                    setCopiedNativeTag((c) => (c === 'prompt' ? null : c)),
                                  1500
                                );
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              {copiedNativeTag === 'prompt' ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" />
                                  <span>{t('takeoverDockCopied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3 opacity-70" />
                                  <span>{t('takeoverDockCopyPrompt')}</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Quiet ghost sync + quiet ghost take-back + refined soft-surface focus */}
                    <div className="flex shrink-0 items-center gap-1">
                      {onSyncNativeLead && (
                        <button
                          type="button"
                          disabled={syncingNative}
                          aria-label={t('bannerNativeTakeoverSyncAria')}
                          title={t('bannerNativeTakeoverSyncAria')}
                          onClick={async () => {
                            if (syncingNative) return;
                            setSyncingNative(true);
                            try {
                              await onSyncNativeLead();
                            } finally {
                              window.setTimeout(() => setSyncingNative(false), 320);
                            }
                          }}
                          className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncingNative ? 'animate-spin' : ''}`}
                          />
                        </button>
                      )}
                      {onReleaseNativeLead && (
                        <button
                          type="button"
                          disabled={releasingNative}
                          onClick={async () => {
                            if (releasingNative) return;
                            setReleasingNative(true);
                            try {
                              await onReleaseNativeLead();
                            } finally {
                              setReleasingNative(false);
                            }
                          }}
                          className="ukihashi-press inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
                        >
                          {releasingNative
                            ? t('takeoverDockReleasing')
                            : t('bannerNativeTakeoverRelease')}
                        </button>
                      )}
                      {onFocusNativeLead && (
                        <button
                          type="button"
                          onClick={() => void onFocusNativeLead()}
                          className="ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--ag-subtle)] px-3 text-xs font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
                        >
                          <span>
                            {t('bannerNativeTakeoverFocus', { app: nativeTakeover.appName })}
                          </span>
                          <ExternalLink className="h-3 w-3 opacity-70" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <MessageComposer
              key={roomId}
              inputRef={textareaRef}
              agents={agents}
              resolvedDark={resolvedDark}
              draft={draft}
              onDraftChange={(value) => {
                if (roomId) setDrafts((current) => ({ ...current, [roomId]: value }));
              }}
              onSend={() => void handleSend()}
              sendShortcut={sendShortcut}
              sending={sending}
              uploading={uploading}
              disabled={!room}
              placeholder={
                replyLabel
                  ? t('composerPlaceholderReply')
                  : leadAgent
                    ? t('composerPlaceholderLead', { name: leadAgent.name })
                    : t('composerPlaceholderPeer')
              }
            replyLabel={replyLabel}
            onCancelReply={replyTo === null ? undefined : () => setReplyTo(null)}
            attachments={pendingAttachments}
            attachmentPreviews={attachmentPreviews}
            onPickFiles={() => void handlePickFiles()}
            onDropFiles={(files) => void handleDropFiles(files)}
            onDropWorkspaceFile={onDropWorkspaceFile}
            activeWorkbenchDrag={activeWorkbenchDrag}
            onRemoveAttachment={handleRemoveAttachment}
            action={
              <>
                {recipient && supportsCodexSelection(recipient) && (
                  <CodexModelPicker
                    key={recipient.id}
                    agent={recipient}
                    isLead={leadAgent?.id === recipient.id}
                    override={selection}
                    onChange={(v) => setOverride(v ? { ...v, agentId: recipient.id } : undefined)}
                    onSaveDefault={
                      onQuickSaveAgentModel
                        ? (patch) => onQuickSaveAgentModel(recipient, patch)
                        : undefined
                    }
                    onConfigureAgent={onConfigureAgent}
                  />
                )}
                {recipient && supportsApiModelSelection(recipient) && (
                  <ApiModelPicker
                    key={recipient.id}
                    agent={recipient}
                    isLead={leadAgent?.id === recipient.id}
                    apiDefaults={apiDefaults}
                    onSaveModel={
                      onQuickSaveAgentModel
                        ? (model) => onQuickSaveAgentModel(recipient, { model })
                        : undefined
                    }
                    onConfigureAgent={onConfigureAgent}
                  />
                )}
                {threadRootId === null && (
                  <button
                    type="button"
                    aria-label={t('searchToggleAria')}
                    title={t('searchToggleTitle')}
                    onClick={() => setSearchOpen((o) => !o)}
                    className={`ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
                      searchOpen || hasActiveFilter
                        ? 'bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]'
                        : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                    }`}
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                )}
                {agents.some((agent) => agent.provider === 'mock') && (
                  <button
                    type="button"
                    aria-label={t('mockGuardrailAria')}
                    title={t('mockGuardrailTitle')}
                    disabled={sending}
                    onClick={() =>
                      void handleSend(
                        t('mockGuardrailMessage', { name: agents[0]?.name || 'Codex' })
                      )
                    }
                    className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            }
          />
          )}

          {/* T3 Code Signature Subtle Branch & Target Footer Strip */}
          {room && (
            <div className="mt-1.5 flex h-6 items-center justify-between gap-2 px-1 text-[11px] text-[var(--ag-text-muted)] select-none">
              <div className="flex min-w-0 items-center gap-1.5">
                {room.repoPath && onChangeBaseBranch ? (
                  <>
                    <GitBranchPicker
                      roomId={room.id}
                      value={room.baseBranch}
                      branches={branches}
                      onBranchesLoaded={onBranchesLoaded}
                      onChange={onChangeBaseBranch}
                      placement="top"
                      tone="muted"
                      size="xs"
                      title={t('branchPickerTitle', { branch: room.baseBranch })}
                    />
                    {(() => {
                      const activeWtCount = worktrees.filter(
                        (w) => w.exists && !w.id.startsWith('placeholder:')
                      ).length;
                      return (
                        <button
                          type="button"
                          onClick={onOpenRunsPanel}
                          title={t('runsPanelTitle')}
                          className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                        >
                          <FolderGit2 className="h-3 w-3 shrink-0 opacity-75" />
                          <span className="truncate">
                            {activeWtCount > 0
                              ? `${activeWtCount} Worktree`
                              : room.autoWorktree
                                ? 'Worktree'
                                : t('branchModeLocal')}
                          </span>
                        </button>
                      );
                    })()}
                  </>
                ) : onBindRepo ? (
                  <button
                    type="button"
                    onClick={() => void onBindRepo()}
                    className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <FolderOpen className="h-3 w-3 shrink-0" />
                    <span>{t('bindProjectFolder')}</span>
                  </button>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isPureLeadMode && activeWorkerAgents.length > 0 && onOpenAgentTab && (
                  <div className="hidden items-center gap-1 sm:flex">
                    {activeWorkerAgents.slice(0, 2).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => onOpenAgentTab(w.name, 'center-tab')}
                        title={t('openWorkerSessionTitle', { name: w.name })}
                        className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                        <span className="max-w-[80px] truncate">{w.name}</span>
                      </button>
                    ))}
                    {activeWorkerAgents.length > 2 && (
                      <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                        +{activeWorkerAgents.length - 2}
                      </span>
                    )}
                  </div>
                )}
                {(() => {
                  const hotSwitchTarget =
                    recipient ?? (agents.length === 1 ? agents[0] : undefined);
                  const isTargetLockedLead = Boolean(
                    hotSwitchTarget && isRoomLeadAgent(room, hotSwitchTarget)
                  );
                  const canSwitchTargetProvider = Boolean(
                    hotSwitchTarget && !isTargetLockedLead && onQuickSwitchAgentProvider
                  );
                  const canHotSwitch =
                    agents.length > 0 &&
                    Boolean(
                      hotSwitchTarget &&
                        (canSwitchTargetProvider ||
                          onConfigureAgent ||
                          (isTargetLockedLead && onHandoffToNewRoom))
                    );

                  if (!canHotSwitch || !hotSwitchTarget) {
                    return (
                      <span className="truncate text-[11px] text-[var(--ag-text-muted)]">
                        {mentions.length > 0
                          ? t('footerSendTo', { targets: mentions.map((m) => `@${m}`).join(' ') })
                          : leadAgent
                            ? t('footerLeadTarget', { name: leadAgent.name })
                            : t('footerPeerMode')}
                      </span>
                    );
                  }

                  const hasCodex = discoveredAgents.some((d) => d.id === 'codex' && d.installed);
                  const hasClaude = discoveredAgents.some((d) => d.id === 'claude' && d.installed);
                  const hasDeepSeek = discoveredAgents.some((d) => d.id === 'deepseek' && d.installed);
                  const hasAgy = discoveredAgents.some((d) => d.id === 'antigravity' && d.installed);
                  const hasOpenAi = Boolean(
                    apiDefaults?.openaiApiKey?.trim() || hotSwitchTarget.apiKey?.trim()
                  );
                  const hasGemini = Boolean(
                    apiDefaults?.geminiApiKey?.trim() || hotSwitchTarget.apiKey?.trim()
                  );
                  const providerLabels: Record<AgentProvider, string> = {
                    codex_app_server: 'Codex',
                    codex_cli: 'Codex CLI',
                    claude_cli: 'Claude Code',
                    deepseek_cli: 'DeepSeek Harness',
                    antigravity_cli: 'Antigravity CLI',
                    acp_cli: 'ACP CLI',
                    openai_api: 'OpenAI API',
                    gemini_api: 'Gemini API',
                    custom_cli: t('providerCustomCli'),
                    mcp_external: t('providerMcpExternal'),
                    mock: 'Mock',
                  };
                  const rawProviderOptions: Array<{
                    id: AgentProvider;
                    label: string;
                    ready: boolean;
                  }> = [
                    { id: 'codex_app_server', label: 'Codex', ready: hasCodex || hotSwitchTarget.provider === 'codex_app_server' },
                    { id: 'claude_cli', label: 'Claude Code', ready: hasClaude || hotSwitchTarget.provider === 'claude_cli' },
                    { id: 'deepseek_cli', label: 'DeepSeek Harness', ready: hasDeepSeek || hotSwitchTarget.provider === 'deepseek_cli' },
                    { id: 'antigravity_cli', label: 'Antigravity CLI', ready: hasAgy || hotSwitchTarget.provider === 'antigravity_cli' },
                    { id: 'openai_api', label: 'OpenAI API', ready: hasOpenAi || hotSwitchTarget.provider === 'openai_api' },
                    { id: 'gemini_api', label: 'Gemini API', ready: hasGemini || hotSwitchTarget.provider === 'gemini_api' },
                    { id: 'mcp_external', label: t('providerMcpExternal'), ready: true },
                  ];
                  const providerOptions = rawProviderOptions.filter((opt) => opt.ready);
                  const targetBusy =
                    hotSwitchTarget.status === 'working' ||
                    hotSwitchTarget.status === 'thinking' ||
                    hotSwitchTarget.status === 'waiting_approval';

                  const footerLabel =
                    mentions.length > 0
                      ? t('footerSendTo', { targets: mentions.map((m) => `@${m}`).join(' ') })
                      : leadAgent
                        ? t('footerLeadTarget', { name: leadAgent.name })
                        : t('footerPeerMode');

                  return (
                    <div ref={hotSwitchRef} className="relative">
                      <button
                        type="button"
                        aria-expanded={hotSwitchOpen}
                        title={
                          isTargetLockedLead
                            ? t('hotSwitchLeadLockedTitle')
                            : t('hotSwitchWorkerTitle')
                        }
                        onClick={() => setHotSwitchOpen((o) => !o)}
                        className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] transition ${
                          hotSwitchOpen
                            ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                            : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        <span className="max-w-[140px] truncate">{footerLabel}</span>
                        <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
                      </button>

                      {hotSwitchOpen && (
                        <div className="ukihashi-popover ukihashi-floating absolute bottom-full right-0 z-30 mb-1.5 w-56 rounded-lg p-1 text-[12px] text-[var(--ag-text)]">
                          <div className="flex items-center justify-between gap-2 px-2 py-1 text-[10px] font-medium text-[var(--ag-text-muted)]">
                            <span className="truncate">
                              {t('hotSwitchEngineHeading', { name: hotSwitchTarget.name })}
                            </span>
                            {isTargetLockedLead ? (
                              <span className="inline-flex shrink-0 items-center gap-0.5">
                                <Lock className="h-2.5 w-2.5" />
                                {t('hotSwitchLockedBadge')}
                              </span>
                            ) : targetBusy ? (
                              <span>{t('hotSwitchRunningBadge')}</span>
                            ) : null}
                          </div>

                          {isTargetLockedLead ? (
                            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
                              <span className="truncate">
                                {providerLabels[hotSwitchTarget.provider] ?? hotSwitchTarget.provider}
                              </span>
                              <Check className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
                            </div>
                          ) : (
                            canSwitchTargetProvider &&
                            onQuickSwitchAgentProvider &&
                            providerOptions.map((opt) => {
                              const active = hotSwitchTarget.provider === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={targetBusy || active}
                                  onClick={() => {
                                    setHotSwitchOpen(false);
                                    void onQuickSwitchAgentProvider(
                                      hotSwitchTarget,
                                      opt.id
                                    );
                                  }}
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition hover:bg-[var(--ag-hover)] disabled:opacity-60 disabled:hover:bg-transparent"
                                >
                                  <span className="truncate">{opt.label}</span>
                                  {active && (
                                    <Check className="h-3 w-3 shrink-0 text-[var(--ag-text)]" />
                                  )}
                                </button>
                              );
                            })
                          )}

                          {onConfigureAgent && (
                            <button
                              type="button"
                              onClick={() => {
                                setHotSwitchOpen(false);
                                onConfigureAgent(hotSwitchTarget);
                              }}
                              className="mt-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              <SlidersHorizontal className="h-3 w-3 shrink-0 opacity-75" />
                              <span>
                                {isTargetLockedLead
                                  ? t('hotSwitchConfigLead')
                                  : t('hotSwitchConfigWorker')}
                              </span>
                            </button>
                          )}

                          {isTargetLockedLead && onHandoffToNewRoom && (
                            <button
                              type="button"
                              onClick={() => {
                                setHotSwitchOpen(false);
                                onHandoffToNewRoom();
                              }}
                              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                            >
                              <ArrowRightLeft className="h-3 w-3 shrink-0 opacity-75" />
                              <span>{t('hotSwitchHandoffRoom')}</span>
                            </button>
                          )}

                          <div className="mt-1 border-t border-[var(--ag-border)] px-2 pt-1 pb-0.5 text-[10px] text-[var(--ag-text-muted)]">
                            {isTargetLockedLead
                              ? t('hotSwitchLeadFooterHint')
                              : t('hotSwitchWorkerFooterHint')}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>
      {subsessionDrawer && (
        <SubagentDrawer
          room={room}
          agents={agents}
          leadAgent={leadAgent ?? null}
          allMessages={messages}
          activeGroup={activeDrawerGroup}
          drawer={subsessionDrawer}
          resolvedDark={resolvedDark}
          sendShortcut={sendShortcut}
          streamingByAgent={streamingByAgent}
          agentActivities={agentActivities}
          onChangeDrawer={setSubsessionDrawer}
          onClose={() => setSubsessionDrawer(null)}
          onOpenFile={onOpenFile}
          onZoomImage={setLightboxImage}
          onStopAgent={onStopAgent}
          onResolveDecisionGate={onResolveDecisionGate}
          onSendDirectToWorker={async (workerName, text) => {
            await onSendMessage(`@${workerName} ${text}`, null);
          }}
        />
      )}
      {lightboxImage && (
        <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
      )}
    </section>
  );
};
