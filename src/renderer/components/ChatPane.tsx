import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  CornerDownLeft,
  EyeOff,
  Link2,
  MessageSquare,
  MessagesSquare,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentProfile,
  ApprovalRequest,
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  ExecutionPlanPayload,
  Message,
  MessageAttachment,
  Room,
  SendShortcut,
} from '../../shared/types';
import { AgentAvatar } from './AgentAvatar';
import { DecisionGateCard, DeliverableCard, StepsPlanCard } from './DecisionGateCard';
import { MessageComposer } from './MessageComposer';
import { ImageLightbox, MessageAttachmentsStrip, type LightboxImage } from './MessageMedia';
import {
  Collapsible,
  LiveElapsedTimer,
  LiveEqualizer,
  ThinkingDots,
} from './MotionPrimitives';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取文件失败'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

interface ChatPaneProps {
  room: Room | null;
  visible?: boolean;
  resolvedDark?: boolean;
  agents: AgentProfile[];
  agentActivities?: AgentActivitySnapshot[];
  messages: Message[];
  pendingApprovals: ApprovalRequest[];
  streamingByAgent: Record<string, { agentName: string; text: string }>;
  sendShortcut?: SendShortcut;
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
    attachments?: MessageAttachment[]
  ) => Promise<void>;
  onJumpToApprovals: () => void;
  onQuickApprove: (approvalId: string) => void;
  onQuickReject: (approvalId: string) => void;
  onStopAgent?: (agentId: string) => void;
  onRetryAgent?: (agentId: string) => void;
  onContinueRoom?: (mode: 'resume' | 'extend_10' | 'escalate_lead') => Promise<void>;
  onResolveDecisionGate?: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
  onCopyAgentPrompt?: (agent: AgentProfile, resumeOnly: boolean) => void;
  onOpenFile?: (filePath: string, name?: string) => void;
  onOpenConnectModal?: () => void;
  onNotifyError?: (message: string) => void;
}

const PREVIEWABLE_FILE_RE =
  /^(?:\.?\.?\/|~\/)?[a-zA-Z0-9_.@\-/]+?\.(?:md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|json|jsonc|yaml|yml|toml|css|scss|less|html|vue|svelte|py|go|rs|java|kt|swift|c|cpp|h|hpp|sh|zsh|bash|sql|txt|log|env|xml|csv|png|jpe?g|gif|webp|svg)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?$/i;

function isClickableFileToken(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 220 || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return PREVIEWABLE_FILE_RE.test(trimmed);
}

type TimelineItem =
  | { kind: 'message'; message: Message }
  | { kind: 'system_group'; id: string; messages: Message[] };

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

const MarkdownPre: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children, ...props }) => {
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
        {copied ? '已复制' : '复制'}
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
};

function needsConnectHint(msg: Message): boolean {
  return msg.body.includes('尚未挂起') || msg.body.includes('未挂起监听') || msg.body.includes('ukihashi_wait_for_turn');
}

function compactSystemText(body: string): string {
  const unattached = body.match(/已触发唤醒\s*@?([^\s，,]+)[，,]?\s*但外部窗口尚未挂起/);
  if (unattached) {
    return `@${unattached[1]} 尚未挂起监听`;
  }
  return body.replace(/`ukihashi_wait_for_turn`/g, '监听').trim();
}

export const ChatPane: React.FC<ChatPaneProps> = ({
  room,
  visible = true,
  resolvedDark = false,
  agents,
  agentActivities = [],
  messages,
  pendingApprovals,
  streamingByAgent,
  sendShortcut = 'enter',
  drafts: externalDrafts,
  onDraftsChange,
  attachmentsByRoom: externalAttachmentsByRoom,
  onAttachmentsByRoomChange,
  attachmentPreviews: externalAttachmentPreviews,
  onAttachmentPreviewsChange,
  replyToByRoom: externalReplyToByRoom,
  onReplyToByRoomChange,
  onSendMessage,
  onJumpToApprovals,
  onQuickApprove,
  onQuickReject,
  onStopAgent,
  onRetryAgent,
  onContinueRoom,
  onResolveDecisionGate,
  onCopyAgentPrompt,
  onOpenFile,
  onOpenConnectModal,
  onNotifyError,
}) => {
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
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);
  const roomId = room?.id;
  const draft = roomId ? drafts[roomId] ?? '' : '';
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
      prevMsgCountRef.current = messages.length;
      initialMaxMsgIdRef.current =
        messages.length > 0 ? messages[messages.length - 1].id : 0;
      setThreadRootId(null);
      setSearchOpen(false);
      setSearchQuery('');
      setAuthorFilter('all');
      setSendError(null);
      setUnseenCount(0);
      setIsNearBottom(true);
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }));
      return;
    }

    if (!visible) return;
    const delta = messages.length - prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    if (threadRootId !== null) return;

    if (isNearBottom) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      setUnseenCount(0);
    } else if (delta > 0) {
      setUnseenCount((n) => n + delta);
    }
  }, [room?.id, messages.length, Object.keys(streamingByAgent).length, isNearBottom, threadRootId, visible]);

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
    ? `#${messageNumbers.get(id)}` : '系统提示';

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

  const timelineItems = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    let sysBuffer: Message[] = [];

    const flushSystem = () => {
      if (sysBuffer.length === 0) return;
      if (sysBuffer.length === 1) {
        items.push({ kind: 'message', message: sysBuffer[0] });
      } else {
        items.push({
          kind: 'system_group',
          id: `sys-${sysBuffer[0].id}-${sysBuffer[sysBuffer.length - 1].id}`,
          messages: sysBuffer,
        });
      }
      sysBuffer = [];
    };

    for (const msg of filteredMessages) {
      const isActionableSystem =
        msg.authorType === 'system' &&
        (msg.metadata?.noticeType === 'agent_offline' ||
          needsConnectHint(msg) ||
          Boolean(msg.metadata?.retryable));
      if (msg.authorType === 'system' && !isActionableSystem) {
        sysBuffer.push(msg);
      } else {
        flushSystem();
        items.push({ kind: 'message', message: msg });
      }
    }
    flushSystem();
    return items;
  }, [filteredMessages]);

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
    const picked = await window.ukihashi.pickFiles();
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
      onNotifyError?.((err as Error).message || '添加附件失败');
    } finally {
      setUploading(false);
    }
  };

  const handleDropFiles = async (files: File[]) => {
    if (!roomId || files.length === 0 || uploading) return;
    setUploading(true);
    try {
      for (const file of files) {
        const dataUrl = await fileToBase64(file);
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
      onNotifyError?.((err as Error).message || '添加附件失败');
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
    const content =
      rawContent ||
      (sendAttachments.length > 0
        ? `发送了 ${sendAttachments.length} 个${sendAttachments.every((a) => a.kind === 'image') ? '图片' : '附件'}`
        : '');
    if (!content || !roomId || sendInFlight.current) return;
    sendInFlight.current = true;
    setSending(true);
    setSendError(null);
    try {
      await onSendMessage(
        content,
        replyTo ?? threadRootId,
        sendAttachments.length > 0 ? sendAttachments : undefined
      );
      if (textOverride === undefined) {
        setDrafts((current) => current[roomId] === draft ? { ...current, [roomId]: '' } : current);
        if (sendAttachments.length > 0) {
          setAttachmentsByRoom((current) => ({ ...current, [roomId]: [] }));
        }
      }
      if (prevRoomIdRef.current === roomId) {
        setReplyTo((current) => current === replyTo ? null : current);
        scrollToBottom('smooth');
      }
    } catch (err) {
      const message = (err as Error).message || '消息发送失败';
      if (prevRoomIdRef.current === roomId) setSendError(message);
      onNotifyError?.(message);
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  };

  const replyLabel = replyTo !== null
    ? `回复 ${messages.find((message) => message.id === replyTo)?.author ?? ''} ${messageLabel(replyTo)}`
    : threadRootId !== null ? `回复串 ${messageLabel(threadRootId)}` : undefined;

  const topApproval = pendingApprovals[0];
  const hasActiveFilter = Boolean(searchQuery.trim()) || authorFilter !== 'all' || hideSystem;

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
      {/* Sticky High-Risk Approval Banner */}
      {topApproval && (
          <div className="ukihashi-banner-in flex flex-wrap items-center justify-between gap-2 border-b border-red-500/25 bg-red-500/[0.06] px-4 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[var(--ag-text)]">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" />
              <span className="font-medium">
                [{topApproval.riskLevel.toUpperCase()}] {topApproval.agentName} 请求执行：
              </span>
              <code className="truncate rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ag-text)]">
                {topApproval.command}
              </code>
              {pendingApprovals.length > 1 && (
                <span className="rounded-full bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-500">
                  +{pendingApprovals.length - 1}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onQuickApprove(topApproval.id)}
                className="rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
              >
                批准执行
              </button>
              <button
                onClick={() => onQuickReject(topApproval.id)}
                className="rounded-md border border-red-500/35 px-2.5 py-1 font-medium text-red-500 transition hover:bg-red-500/10"
              >
                拒绝
              </button>
              <button
                onClick={onJumpToApprovals}
                className="rounded-md border border-[var(--ag-border-strong)] px-2 py-1 text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)]"
              >
                详情
              </button>
            </div>
          </div>
        )}

        {/* Contextual Thread / On-Demand Search Bar (Hidden by default -> Zero Chrome Bloat!) */}
        {threadRootId !== null ? (
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)]/70 px-4 text-xs">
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
              <ArrowLeft className="h-3.5 w-3.5" /> 返回讨论
            </button>
            <span className="flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
              <MessagesSquare className="h-3.5 w-3.5" />
              回复串 {messageLabel(threadRootId)} · {threads.replies.get(threadRootId) ?? 0} 条
            </span>
          </div>
        ) : (searchOpen || hasActiveFilter) ? (
          <div className="ukihashi-banner-in flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-subtle)] px-2.5 focus-within:ring-1 focus-within:ring-[var(--ag-accent)]">
                <Search className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                <input
                  ref={searchInputRef}
                  aria-label="搜索房间消息"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchOpen(false);
                      setSearchQuery('');
                    }
                  }}
                  placeholder="搜索消息…"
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
                  { id: 'all', label: '全部', color: undefined as string | undefined },
                  { id: 'user', label: '我', color: undefined as string | undefined },
                  ...agents.map((a) => ({ id: a.name, label: a.name, color: a.color })),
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
                隐藏系统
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
                    重置
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="关闭筛选"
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

      {/* Messages Timeline */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-5"
      >
        <div className="mx-auto flex w-full max-w-[740px] flex-col gap-4">
          {(() => {
            const hasReadyAgent = agents.some(
              (a) =>
                a.status === 'listening' ||
                a.status === 'working' ||
                a.status === 'thinking' ||
                a.provider !== 'mcp_external'
            );
            const hasSubstantiveMessages = messages.some((m) => m.authorType !== 'system');
            const showFirstRunOnboarding =
              threadRootId === null && !hasSubstantiveMessages && !hasReadyAgent;
            if (timelineItems.length === 0 || showFirstRunOnboarding) {
              return (
                <div className="my-20 flex flex-col items-center justify-center px-6 text-center">
                  <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
                    {showFirstRunOnboarding ? (
                      <img src="./ukihashi.png" alt="" className="h-7 w-7 rounded-lg" />
                    ) : (
                      <MessageSquare className="h-5 w-5" />
                    )}
                  </div>
                  <div className="text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
                    {showFirstRunOnboarding
                      ? '接入第一个协作 Agent'
                      : !hasSubstantiveMessages
                        ? `开始在「${room?.name ?? '房间'}」协作`
                        : '没有匹配的消息'}
                  </div>
                  <p className="mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-[var(--ag-text-secondary)]">
                    {showFirstRunOnboarding
                      ? '支持原生 MCP 窗口直连、本地 CLI / ACP 或 API Key，连上后即可直接 @点名 协作。'
                      : !hasSubstantiveMessages
                        ? '直接输入需求，或使用 @ 提及指定成员开始协作'
                        : '调整搜索关键词或筛选条件'}
                  </p>
                  {showFirstRunOnboarding && onOpenConnectModal && (
                    <button
                      type="button"
                      onClick={onOpenConnectModal}
                      className="ukihashi-press mt-5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      接入第一个 Agent
                    </button>
                  )}
                </div>
              );
            }
            return timelineItems.map((item) => {
              if (item.kind === 'system_group') {
                const expanded = Boolean(expandedGroups[item.id]);
                const hasConnect = item.messages.some(needsConnectHint);
                return (
                  <div key={item.id} className="py-0.5 text-[11px] text-[var(--ag-text-muted)]">
                    <div className="flex items-center gap-2">
                      <div className="h-px flex-1 bg-[var(--ag-border)]/60" />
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
                        <span className="tabular-nums">{item.messages.length} 条系统动态</span>
                      </button>
                      {hasConnect && onOpenConnectModal && (
                        <button
                          type="button"
                          onClick={onOpenConnectModal}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                        >
                          <Link2 className="h-3 w-3" />
                          接入
                        </button>
                      )}
                      <div className="h-px flex-1 bg-[var(--ag-border)]/60" />
                    </div>

                    <Collapsible open={expanded}>
                      <div className="mx-auto mt-2 max-w-xl space-y-1 rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                        {item.messages.map((m) => (
                          <div key={m.id} id={`msg-${m.id}`} className="flex items-baseline gap-2">
                            <span className="shrink-0 font-mono text-[10px] text-[var(--ag-text-muted)]">
                              {new Date(m.createdAt).toLocaleTimeString('zh-CN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span className="min-w-0 flex-1">{compactSystemText(m.body)}</span>
                          </div>
                        ))}
                      </div>
                    </Collapsible>
                  </div>
                );
              }

              const msg = item.message;
              if (msg.authorType === 'system') {
                const retryAgentId =
                  typeof msg.metadata?.retryAgentId === 'string' && msg.metadata?.retryable
                    ? msg.metadata.retryAgentId
                    : null;
                const isError =
                  typeof msg.metadata?.errorCode === 'string' &&
                  msg.metadata.errorCode !== 'aborted';
                const isOfflineAction =
                  msg.metadata?.noticeType === 'agent_offline' || needsConnectHint(msg);
                const summary = compactSystemText(msg.body);

                if (isOfflineAction) {
                  const offlineAgentId =
                    typeof msg.metadata?.agentId === 'string' ? msg.metadata.agentId : null;
                  const offlineAgentName =
                    typeof msg.metadata?.agentName === 'string'
                      ? msg.metadata.agentName
                      : summary.match(/@([^\s，,]+)/)?.[1] ?? null;
                  const matchedAgent =
                    (offlineAgentId ? agents.find((a) => a.id === offlineAgentId) : undefined) ??
                    (offlineAgentName
                      ? agents.find(
                          (a) => a.name.toLowerCase() === offlineAgentName.toLowerCase()
                        )
                      : undefined);
                  const isNowOnline =
                    matchedAgent &&
                    (matchedAgent.status === 'listening' || matchedAgent.status === 'working');
                  return (
                    <div
                      key={msg.id}
                      id={`msg-${msg.id}`}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-2.5 text-[13px] text-[var(--ag-text)]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isNowOnline ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        <span className="min-w-0 leading-snug">
                          {isNowOnline
                            ? `${matchedAgent.name} 已恢复在线监听`
                            : `${summary} · 派发的消息与任务将保持等待领取`}
                        </span>
                      </div>
                      {!isNowOnline && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {matchedAgent && onCopyAgentPrompt && (
                            <button
                              type="button"
                              onClick={() => onCopyAgentPrompt(matchedAgent, false)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--ag-elevated)] px-2.5 text-xs font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border)] transition hover:bg-[var(--ag-hover)]"
                            >
                              <Copy className="h-3 w-3" />
                              复制接入指令
                            </button>
                          )}
                          {onOpenConnectModal && (
                            <button
                              type="button"
                              onClick={onOpenConnectModal}
                              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-amber-700 transition hover:bg-amber-500/15 dark:text-amber-300"
                            >
                              <Link2 className="h-3 w-3" />
                              打开接入面板
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={`flex items-center gap-2 py-0.5 text-[11px] ${
                      isError ? 'text-red-500' : 'text-[var(--ag-text-muted)]'
                    }`}
                  >
                    <div className="h-px flex-1 bg-[var(--ag-border)]/60" />
                    <span className="max-w-[75%] truncate text-center" title={msg.body}>
                      {summary}
                    </span>
                    {retryAgentId && onRetryAgent && (
                      <button
                        type="button"
                        onClick={() => onRetryAgent(retryAgentId)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        重试
                      </button>
                    )}
                    <div className="h-px flex-1 bg-[var(--ag-border)]/60" />
                  </div>
                );
              }

              const isUser = msg.authorType === 'user';
              const threadCount = threads.replies.get(msg.id) ?? 0;
              const badgeColor = isUser
                ? 'var(--ag-accent)'
                : agentColorMap.get(msg.author.toLowerCase()) || '#6b7280';
              const timeText = new Date(msg.createdAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
              });

              const isFreshMsg = msg.id > initialMaxMsgIdRef.current;

              /* User Message: Clean right-aligned soft-surface bubble (Orca/Claude style) */
              if (isUser) {
                return (
                  <article
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={`group flex scroll-mt-4 flex-col items-end ${
                      isFreshMsg ? 'ukihashi-msg-in' : ''
                    }`}
                  >
                    <div className="max-w-[80%] rounded-2xl bg-[var(--ag-subtle)] px-4 py-2.5 text-[13.5px] leading-relaxed text-[var(--ag-text)]">
                      {msg.replyTo !== null && threads.rootById.has(msg.replyTo) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (threadRootId === null) openThread(msg.replyTo!);
                            else document.getElementById(`msg-${msg.replyTo}`)?.scrollIntoView({ block: 'center' });
                          }}
                          className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                        >
                          <CornerDownLeft className="h-3 w-3" />
                          回复 {messageLabel(msg.replyTo)}
                        </button>
                      )}
                      <div className="prose-ukihashi">
                        <ReactMarkdown
                          remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
                          components={{
                            pre: MarkdownPre,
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
                              if (!isBlock && onOpenFile && room?.repoPath && isClickableFileToken(raw)) {
                                return (
                                  <code
                                    {...props}
                                    role="button"
                                    tabIndex={0}
                                    title={`在标签页中预览：${raw}`}
                                    onClick={() => onOpenFile(raw)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onOpenFile(raw);
                                      }
                                    }}
                                    className="cursor-pointer transition hover:border-[var(--ag-accent)] hover:text-[var(--ag-accent)]"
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
                      <MessageAttachmentsStrip
                        roomId={roomId ?? null}
                        message={msg}
                        align="right"
                        onZoomImage={setLightboxImage}
                        onOpenFile={onOpenFile}
                      />
                    </div>

                    <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-[var(--ag-text-muted)]">
                      {threadRootId === null && threadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => openThread(msg.id)}
                          className="inline-flex items-center gap-1 font-medium text-[var(--ag-accent)] hover:underline"
                        >
                          <MessagesSquare className="h-3 w-3" />
                          {threadCount} 条回复
                        </button>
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
                        回复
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
                      <span className="font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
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
                      {msg.mentions.map((m) => (
                        <span
                          key={m}
                          className="rounded-full bg-[var(--ag-accent-soft)] px-1.5 py-0.2 text-[11px] font-medium text-[var(--ag-accent)]"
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
                      回复
                    </button>
                  </div>

                  <div className="mt-1.5 pl-7 text-[13.5px] leading-[1.65]">
                    {msg.metadata?.decisionGate ? (
                      <DecisionGateCard
                        gate={msg.metadata.decisionGate as DecisionGatePayload}
                        disabled={room?.status === 'stopped'}
                        onResolve={
                          onResolveDecisionGate
                            ? (res) => onResolveDecisionGate(msg.id, res)
                            : undefined
                        }
                      />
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
                              if (!isBlock && onOpenFile && room?.repoPath && isClickableFileToken(raw)) {
                                return (
                                  <code
                                    {...props}
                                    role="button"
                                    tabIndex={0}
                                    title={`在标签页中预览：${raw}`}
                                    onClick={() => onOpenFile(raw)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onOpenFile(raw);
                                      }
                                    }}
                                    className="cursor-pointer transition hover:border-[var(--ag-accent)] hover:text-[var(--ag-accent)]"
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
                      onZoomImage={setLightboxImage}
                      onOpenFile={onOpenFile}
                    />
                  </div>

                  {threadRootId === null && threadCount > 0 && (
                    <div className="mt-2 pl-7">
                      <button
                        type="button"
                        onClick={() => openThread(msg.id)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ag-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                      >
                        <MessagesSquare className="h-3 w-3" />
                        {threadCount} 条回复
                      </button>
                    </div>
                  )}
                </article>
              );
            });
          })()}

          {/* Active streaming bubbles (Orca-grade live output card with shimmer & live caret) */}
          {threadRootId === null && Object.entries(streamingByAgent).map(([agentId, stream]) => {
            const streamAgent = agents.find((a) => a.id === agentId);
            return (
              <div
                key={agentId}
                className="ukihashi-msg-in ukihashi-live-sheen ukihashi-live-card my-1 rounded-2xl bg-[var(--ag-subtle)] px-3.5 py-3"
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
                      ringClass="ring-[var(--ag-subtle)]"
                    />
                    <span className="font-semibold text-[var(--ag-text)]">
                      {stream.agentName}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ag-accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-accent)]">
                      <LiveEqualizer />
                      <span className="ukihashi-shimmer-text">正在输出</span>
                    </span>
                  </span>
                  {onStopAgent && (
                    <button
                      type="button"
                      onClick={() => onStopAgent(agentId)}
                      className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      停止
                    </button>
                  )}
                </div>
                <pre className="mt-2 whitespace-pre-wrap pl-7 font-sans text-[13.5px] leading-[1.6] text-[var(--ag-text)]">
                  {stream.text}
                  <span
                    aria-hidden="true"
                    className="ukihashi-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] rounded-full bg-[var(--ag-accent)]"
                  />
                </pre>
              </div>
            );
          })}

          {/* Live Working / Thinking Agents (before text starts streaming, or external MCP agents editing) */}
          {threadRootId === null && (() => {
            const activityByAgentId = new Map(agentActivities.map((a) => [a.agentId, a]));
            const workingOnly = agents.filter(
              (a) =>
                (a.status === 'working' || a.status === 'thinking') &&
                !(a.id in streamingByAgent)
            );
            if (workingOnly.length === 0) return null;
            return (
              <div className="space-y-1.5">
                {workingOnly.map((agent) => {
                  const act = activityByAgentId.get(agent.id);
                  const statusLabel = act?.toolName
                    ? `正在调用 ${act.toolName}`
                    : agent.status === 'thinking'
                      ? '正在思考'
                      : '正在处理任务';
                  return (
                    <div
                      key={agent.id}
                      className="ukihashi-msg-in flex items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)] px-3 py-2 text-xs"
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
                          ringClass="ring-[var(--ag-subtle)]"
                        />
                        <span className="shrink-0 font-medium text-[var(--ag-text)]">
                          {agent.name}
                        </span>
                        <span className="ukihashi-shimmer-text truncate text-[12px]">
                          {statusLabel}
                        </span>
                        <ThinkingDots className="shrink-0 text-[var(--ag-accent)]" />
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
                            title={`停止 ${agent.name}`}
                            className="ukihashi-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Square className="h-2.5 w-2.5 fill-current" />
                            停止
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="relative shrink-0 bg-[var(--ag-canvas)] px-5 pb-4 pt-1">
        {!isNearBottom && (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-3 flex justify-center">
            <button
              type="button"
              onClick={() => scrollToBottom('smooth')}
              className="ukihashi-popover ukihashi-floating ukihashi-press pointer-events-auto inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              回到底部
              {unseenCount > 0 && (
                <span className="rounded-full bg-[var(--ag-accent)] px-1.5 font-mono text-[10px] font-semibold text-white">
                  {unseenCount}
                </span>
              )}
            </button>
          </div>
        )}

        <div className="mx-auto w-full max-w-[740px]">
          {room?.status === 'stopped' && (
            <div className="ukihashi-banner-in mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <span className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                房间已急停 · 发送消息仅保存备注，不会唤醒成员
              </span>
              {onContinueRoom && (
                <button
                  type="button"
                  onClick={() => void onContinueRoom('resume')}
                  className="rounded-md bg-[var(--ag-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ag-text)] shadow-sm ring-1 ring-[var(--ag-border)] transition hover:bg-[var(--ag-hover)]"
                >
                  恢复接力
                </button>
              )}
            </div>
          )}

          {room?.status === 'paused' && (() => {
            const lastGateMsg = [...messages]
              .reverse()
              .find((m) => m.authorType === 'system' && typeof m.metadata?.gateReason === 'string');
            const gateReason = String(lastGateMsg?.metadata?.gateReason || '');
            const pendingGateMsgs = messages.filter((m) => {
              const g = m.metadata?.decisionGate as DecisionGatePayload | undefined;
              return g?.status === 'pending';
            });
            const hasPendingDecisionCard = pendingGateMsgs.length > 0;
            const explicitReplyGate =
              replyTo !== null ? pendingGateMsgs.find((m) => m.id === replyTo) ?? null : null;
            const targetGateMsg =
              explicitReplyGate ?? (pendingGateMsgs.length === 1 ? pendingGateMsgs[0] : null);
            const targetGate = targetGateMsg
              ? (targetGateMsg.metadata.decisionGate as DecisionGatePayload)
              : null;
            const gateText =
              hasPendingDecisionCard
                ? targetGate
                  ? `直接发送将答复并关闭拍板卡「${targetGate.question}」，或在上方点选`
                  : `有 ${pendingGateMsgs.length} 张待拍板卡片，请在上方卡片点选，或点击对应卡片的「回复」指定答复`
                : gateReason === 'need_user'
                  ? `${String(lastGateMsg?.metadata?.requestedBy || '成员')} 等待你的确认`
                  : gateReason === 'turn_limit'
                    ? `已达本批回合上限 (${room.maxAutoTurns})`
                    : gateReason === 'circuit_broken'
                      ? '连续执行异常已熔断'
                      : '自动接力已暂停';
            const leadAgent =
              room.mode === 'coordinator'
                ? (agents.find((a) => a.id === room.leadAgentId) ??
                    agents.find((a) => a.role === 'lead') ??
                    null)
                : null;
            return (
              <div className="ukihashi-banner-in mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/[0.08] px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {gateText}
                </span>
                {onContinueRoom && !hasPendingDecisionCard && (
                  <div className="flex items-center gap-1.5">
                    {gateReason === 'need_user' && roomId && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const targetName =
                              leadAgent?.name || String(lastGateMsg?.metadata?.requestedBy || '');
                            const prefix = targetName ? `@${targetName} ` : '';
                            setDrafts((curr) => ({
                              ...curr,
                              [roomId]: `${prefix}这版质量不够，请按高标准自查并打回返工：`,
                            }));
                            requestAnimationFrame(() => textareaRef.current?.focus());
                          }}
                          className="rounded-md px-2 py-0.5 font-medium text-amber-800 transition hover:bg-amber-500/15 dark:text-amber-200"
                        >
                          打回返工
                        </button>
                        <button
                          type="button"
                          onClick={() => void onContinueRoom(leadAgent ? 'escalate_lead' : 'resume')}
                          className="rounded-md bg-[var(--ag-elevated)] px-2.5 py-0.5 font-medium text-[var(--ag-text)] shadow-sm transition hover:bg-[var(--ag-hover)]"
                        >
                          确认，继续推进
                        </button>
                      </>
                    )}
                    {gateReason === 'turn_limit' && (
                      <button
                        type="button"
                        onClick={() => void onContinueRoom('extend_10')}
                        className="rounded-md bg-[var(--ag-elevated)] px-2.5 py-0.5 font-medium text-[var(--ag-text)] shadow-sm transition hover:bg-[var(--ag-hover)]"
                      >
                        继续 +10 轮
                      </button>
                    )}
                    {gateReason !== 'need_user' && gateReason !== 'turn_limit' && (
                      <button
                        type="button"
                        onClick={() => void onContinueRoom('resume')}
                        className="rounded-md bg-[var(--ag-elevated)] px-2.5 py-0.5 font-medium text-[var(--ag-text)] shadow-sm transition hover:bg-[var(--ag-hover)]"
                      >
                        恢复接力
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {sendError && (
            <div role="alert" className="mb-1.5 flex items-center justify-between gap-2 rounded-lg bg-red-500/10 px-2.5 py-1 text-xs text-red-500">
              <span>发送失败：{sendError}</span>
              <button type="button" aria-label="关闭发送错误" onClick={() => setSendError(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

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
            placeholder={replyLabel ? '写回复…' : '发消息，输入 @ 提及成员，可粘贴截图或拖入文件'}
            replyLabel={replyLabel}
            onCancelReply={replyTo === null ? undefined : () => setReplyTo(null)}
            attachments={pendingAttachments}
            attachmentPreviews={attachmentPreviews}
            onPickFiles={() => void handlePickFiles()}
            onDropFiles={(files) => void handleDropFiles(files)}
            onRemoveAttachment={handleRemoveAttachment}
            action={
              <>
                {threadRootId === null && (
                  <button
                    type="button"
                    aria-label="筛选与搜索消息"
                    title="搜索与筛选消息 (⌘F)"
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
                    aria-label="触发护栏演练"
                    title="护栏演练"
                    disabled={sending}
                    onClick={() => void handleSend(
                      `@${agents[0]?.name || 'Codex'} 请先检查模块并测试执行审批护栏 (deploy / force)`
                    )}
                    className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            }
          />
        </div>
      </div>
      {lightboxImage && (
        <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
      )}
    </section>
  );
};
