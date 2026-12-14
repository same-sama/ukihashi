import { NativeAccessPicker } from './NativeAccessPicker';
import { MessageComposer } from './MessageComposer';
import { useComposerAttachments } from './useComposerAttachments';
import type { DraggedWorkbenchPayload } from '../utils/workbench';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  Search,
  Check,
  Copy,
  Square,
  X,
} from 'lucide-react';
import type {
  AgentActivitySnapshot,
  AgentProfile,
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  ExecutionPlanPayload,
  Message,
  MessageAttachment,
  Room,
  SendShortcut,
} from '../../shared/types';
import { formatStoredModelLabel } from '../../shared/model-selection';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { filterMessagesForWorker, type DelegationGroup } from '../utils/timeline';
import { AgentAvatar } from './AgentAvatar';
import { DecisionGateCard, DeliverableCard, StepsPlanCard } from './DecisionGateCard';
import {
  ChatMarkdownImage,
  getMessageDisplayAttachments,
  ImageLightbox,
  isAutoAttachmentCaption,
  MessageAttachmentsStrip,
  type LightboxImage,
} from './MessageMedia';
import { LiveElapsedTimer, LiveEqualizer, ThinkingDots } from './MotionPrimitives';

const PREVIEWABLE_FILE_RE =
  /^(?:\.?\.?\/|~\/)?[a-zA-Z0-9_.@\-/]+?\.(?:md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|json|jsonc|yaml|yml|toml|css|scss|less|html|vue|svelte|py|go|rs|java|kt|swift|c|cpp|h|hpp|sh|zsh|bash|sql|txt|log|env|xml|csv|png|jpe?g|gif|webp|svg)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?$/i;

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function isClickableFile(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 220 || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return PREVIEWABLE_FILE_RE.test(trimmed);
}

const DrawerCodePre: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children, ...props }) => {
  const { t } = useT(chatMessages);
  const [copied, setCopied] = useState(false);
  return (
    <div className="group/code relative my-2">
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(extractText(children).replace(/\n$/, ''));
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
        className="ukihashi-press absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:text-[var(--ag-text)] group-hover/code:opacity-100"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
        {copied ? t('commonCopied') : t('commonCopy')}
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
};

export interface SubagentDrawerState {
  groupId: string | null;
  workerName: string | null;
  scope: 'group' | 'all';
}

interface SubagentDrawerProps {
  room: Room | null;
  agents: AgentProfile[];
  leadAgent: AgentProfile | null;
  allMessages: Message[];
  activeGroup: DelegationGroup | null;
  drawer: SubagentDrawerState;
  resolvedDark?: boolean;
  sendShortcut?: SendShortcut;
  streamingByAgent: Record<string, { agentName: string; text: string }>;
  agentActivities: AgentActivitySnapshot[];
  onChangeDrawer?: (next: SubagentDrawerState) => void;
  onClose?: () => void;
  embedded?: boolean;
  onOpenFile?: (filePath: string, name?: string) => void;
  onZoomImage?: (img: LightboxImage) => void;
  onStopAgent?: (agentId: string) => void;
  onResolveDecisionGate?: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
  composerState: {
    drafts: Record<string, string>;
    setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    attachmentsByRoom: Record<string, MessageAttachment[]>;
    setAttachmentsByRoom: React.Dispatch<React.SetStateAction<Record<string, MessageAttachment[]>>>;
    attachmentPreviews: Record<string, string>;
    setAttachmentPreviews: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  };
  activeWorkbenchDrag?: DraggedWorkbenchPayload | null;
  onSendDirectToWorker?: (workerName: string, text: string, attachments?: MessageAttachment[]) => Promise<void>;
}

export const SubagentThreadView: React.FC<SubagentDrawerProps> = ({
  room,
  agents,
  leadAgent,
  allMessages,
  activeGroup,
  drawer,
  resolvedDark = false,
  sendShortcut = 'enter',
  streamingByAgent,
  agentActivities,
  onChangeDrawer,
  onClose,
  embedded = false,
  onOpenFile,
  onZoomImage,
  onStopAgent,
  onResolveDecisionGate,
  composerState,
  activeWorkbenchDrag,
  onSendDirectToWorker,
}) => {
  const { t, locale, formatTime } = useT(chatMessages);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const key = JSON.stringify([room?.id, drawer.workerName]);
  const { drafts, setDrafts, attachmentsByRoom, setAttachmentsByRoom, attachmentPreviews, setAttachmentPreviews } = composerState;
  const replyDraft = drafts[key] ?? '';
  const attachments = attachmentsByRoom[key] ?? [];
  const setReplyDraft = (value: string) => setDrafts(prev => ({ ...prev, [key]: value }));
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const { uploading, handlePickFiles, handleDropFiles, handleRemoveAttachment, caption } =
    useComposerAttachments(room?.id, key, setAttachmentsByRoom, setAttachmentPreviews, setError);
  useEffect(() => { setQuery(null); setError(null); }, [key]);
  const [sending, setSending] = useState(false);
  const [localLightbox, setLocalLightbox] = useState<LightboxImage | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const handleZoomImage = (img: LightboxImage) => {
    if (onZoomImage) onZoomImage(img);
    else setLocalLightbox(img);
  };

  useEffect(() => {
    if (embedded || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [embedded, onClose]);

  const agentByName = useMemo(
    () => new Map(agents.map((a) => [a.name.trim().toLowerCase(), a])),
    [agents]
  );

  const workerOptions = useMemo(() => {
    const names = new Set<string>();
    const result: string[] = [];
    const push = (name: string) => {
      const lower = name.trim().toLowerCase();
      if (!lower || names.has(lower)) return;
      if (leadAgent && lower === leadAgent.name.trim().toLowerCase()) return;
      names.add(lower);
      result.push(name);
    };
    if (drawer.scope === 'group' && activeGroup) {
      for (const w of activeGroup.workerSummaries) push(w.agentName);
    } else {
      for (const a of agents) push(a.name);
      if (activeGroup) {
        for (const w of activeGroup.workerSummaries) push(w.agentName);
      }
    }
    if (drawer.workerName) push(drawer.workerName);
    return result;
  }, [activeGroup, agents, drawer.scope, drawer.workerName, leadAgent]);

  const effectiveScope: 'group' | 'all' = activeGroup ? drawer.scope : 'all';
  const baseMessages = useMemo(() => {
    if (effectiveScope === 'group' && activeGroup) {
      return activeGroup.messages.filter((m) => m.authorType !== 'system');
    }
    return allMessages.filter((m) => m.authorType !== 'system');
  }, [effectiveScope, activeGroup, allMessages]);

  const visibleMessages = useMemo(() => {
    if (!drawer.workerName) return baseMessages;
    const messages = filterMessagesForWorker(baseMessages, drawer.workerName);
    const term = query?.trim().toLowerCase();
    return term ? messages.filter(m => m.body.toLowerCase().includes(term)) : messages;
  }, [baseMessages, drawer.workerName, query]);

  const focusedAgent = drawer.workerName
    ? (agentByName.get(drawer.workerName.trim().toLowerCase()) ?? null)
    : null;

  const liveStreams = useMemo(() => {
    return Object.entries(streamingByAgent)
      .map(([agentId, stream]) => ({
        agentId,
        stream,
        agent: agents.find((a) => a.id === agentId),
      }))
      .filter(({ stream, agent }) => {
        if (drawer.workerName) {
          return stream.agentName.trim().toLowerCase() === drawer.workerName.trim().toLowerCase();
        }
        if (leadAgent && agent?.id === leadAgent.id) return false;
        return true;
      });
  }, [agents, drawer.workerName, leadAgent, streamingByAgent]);

  const activityByAgentId = useMemo(
    () => new Map(agentActivities.map((a) => [a.agentId, a])),
    [agentActivities]
  );

  const liveWorkingOnly = useMemo(() => {
    return agents.filter((a) => {
      if (a.status !== 'working' && a.status !== 'thinking') return false;
      if (a.id in streamingByAgent) return false;
      if (drawer.workerName) {
        return a.name.trim().toLowerCase() === drawer.workerName.trim().toLowerCase();
      }
      if (leadAgent && a.id === leadAgent.id) return false;
      return true;
    });
  }, [agents, drawer.workerName, leadAgent, streamingByAgent]);

  const isFocusedBusy = Boolean(
    focusedAgent &&
      (focusedAgent.status === 'working' ||
        focusedAgent.status === 'thinking' ||
        focusedAgent.id in streamingByAgent)
  );

  useEffect(() => {
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }));
  }, [drawer.workerName, drawer.groupId, effectiveScope, visibleMessages.length, liveStreams.length]);

  const handleSend = async () => {
    const trimmed = caption(replyDraft.trim(), attachments);
    if (!trimmed || !drawer.workerName || !onSendDirectToWorker || sending) return;
    setSending(true);
    try {
      setError(null);
      await onSendDirectToWorker(drawer.workerName, trimmed, attachments.length ? attachments : undefined);
      setDrafts(prev => prev[key] === replyDraft ? { ...prev, [key]: '' } : prev);
      setAttachmentsByRoom(prev => ({ ...prev, [key]: (prev[key] ?? []).filter(a => !attachments.includes(a)) }));
      setQuery(null);
      // Switch to full worker history so the newly sent message is immediately visible
      if (effectiveScope === 'group' && onChangeDrawer) {
        onChangeDrawer({ ...drawer, scope: 'all' });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const panelBody = (
      <div
        className={
          embedded
            ? 'flex h-full min-h-0 flex-1 flex-col bg-[var(--ag-canvas)]'
            : 'ukihashi-detail-panel flex h-full w-full max-w-[540px] flex-col border-l border-[var(--ag-border)] bg-[var(--ag-canvas)] shadow-2xl'
        }
      >
        {/* Single compact header (only rendered in drawer mode; embedded tab already shows header in tab bar) */}
        {!embedded && (
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] px-3">
          <div className="flex min-w-0 items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title={t('drawerBackToMainline')}
                className="ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            )}

            {drawer.workerName ? (
              <AgentAvatar
                name={drawer.workerName}
                provider={focusedAgent?.provider}
                command={focusedAgent?.command}
                color={focusedAgent?.color}
                size={20}
                dark={resolvedDark}
                status={isFocusedBusy ? 'working' : undefined}
                ringClass="ring-[var(--ag-surface)]"
              />
            ) : null}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-semibold text-[var(--ag-text)]">
                  {drawer.workerName ?? t('drawerSubtaskTitle')}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
                  {t(visibleMessages.length === 1 ? 'countShortSingle' : 'countShortPlural', {
                    count: visibleMessages.length,
                  })}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {activeGroup && onChangeDrawer && (
              <div className="inline-flex items-center rounded-md border border-[var(--ag-border)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onChangeDrawer({ ...drawer, scope: 'group' })}
                  className={`h-6 rounded px-2 font-medium transition ${
                    effectiveScope === 'group'
                      ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                      : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  {t('drawerScopeCurrent')}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeDrawer({ ...drawer, scope: 'all' })}
                  className={`h-6 rounded px-2 font-medium transition ${
                    effectiveScope === 'all'
                      ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                      : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  {t('commonAll')}
                </button>
              </div>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={t('drawerCloseAria')}
                className="ukihashi-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>
        )}

        {/* Worker Switcher Pills (only in drawer mode when >1 worker available) */}
        {!embedded && onChangeDrawer && workerOptions.length > 1 && (
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--ag-border)] px-3 py-1.5">
            <button
              type="button"
              onClick={() => onChangeDrawer({ ...drawer, workerName: null })}
              className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[11px] font-medium transition ${
                drawer.workerName === null
                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              {t('drawerAllMembers')}
            </button>
            {workerOptions.map((name) => {
              const profile = agentByName.get(name.trim().toLowerCase());
              const selected =
                drawer.workerName?.trim().toLowerCase() === name.trim().toLowerCase();
              const busy = Boolean(
                profile &&
                  (profile.status === 'working' ||
                    profile.status === 'thinking' ||
                    profile.id in streamingByAgent)
              );
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => onChangeDrawer({ ...drawer, workerName: name })}
                  className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition ${
                    selected
                      ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                      : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  <AgentAvatar
                    name={name}
                    provider={profile?.provider}
                    command={profile?.command}
                    color={profile?.color}
                    size={14}
                    dark={resolvedDark}
                    status={busy ? 'working' : undefined}
                  />
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Messages */}
        <div
          className={
            embedded
              ? 'min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-6'
              : 'min-h-0 flex-1 overflow-y-auto px-4 py-4'
          }
        >
          <div
            className={`mx-auto flex w-full flex-col ${
              embedded ? 'max-w-[48rem] gap-6' : 'gap-3.5'
            }`}
          >
            {visibleMessages.length === 0 && liveStreams.length === 0 && liveWorkingOnly.length === 0 ? (
              <div className="my-24 flex flex-col items-center justify-center px-6 text-center">
                {drawer.workerName && (
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)]">
                    <AgentAvatar
                      name={drawer.workerName}
                      provider={focusedAgent?.provider}
                      command={focusedAgent?.command}
                      color={focusedAgent?.color}
                      size={28}
                      dark={resolvedDark}
                    />
                  </div>
                )}
                <div className="text-[18px] font-semibold tracking-tight text-[var(--ag-text)]">
                  {drawer.workerName || t('drawerEmptyTitle')}
                </div>
                {drawer.workerName && (
                  <p className="mt-1.5 text-[13px] text-[var(--ag-text-muted)]">
                    {t('drawerEmptyWorkerHint', { name: drawer.workerName })}
                  </p>
                )}
              </div>
            ) : (
              visibleMessages.map((msg) => {
                const isUser = msg.authorType === 'user';
                const profile = !isUser
                  ? agentByName.get(msg.author.trim().toLowerCase())
                  : undefined;
                const isLeadMsg = Boolean(
                  leadAgent &&
                    !isUser &&
                    msg.author.trim().toLowerCase() === leadAgent.name.trim().toLowerCase()
                );
                const timeText = formatTime(msg.createdAt, {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                if (isUser) {
                  const userAttachments = getMessageDisplayAttachments(msg);
                  const hideAutoCaption =
                    userAttachments.some((a) => a.explicit) && isAutoAttachmentCaption(msg.body);
                  return (
                    <div key={msg.id} className="group flex flex-col items-end">
                      {!hideAutoCaption && (
                        <div
                          className={`rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] leading-relaxed text-[var(--ag-text)] shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] ${
                            embedded
                              ? 'max-w-[82%] px-4 py-2.5 text-[13.5px]'
                              : 'max-w-[86%] px-3.5 py-2 text-[12.5px]'
                          }`}
                        >
                          <div className="prose-ukihashi">
                            <ReactMarkdown
                              remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
                              components={{
                                pre: DrawerCodePre,
                                img: ({ src, alt }) => (
                                  <ChatMarkdownImage src={src} alt={alt} onZoom={handleZoomImage} />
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
                                        onOpenFile(href.replace(/^file:\/\//i, ''));
                                      }
                                    }}
                                  >
                                    {children}
                                  </a>
                                ),
                                code: ({ className, children, ...props }) => {
                                  const raw = extractText(children);
                                  const isBlock = Boolean(className) || raw.includes('\n');
                                  if (!isBlock && onOpenFile && (room?.repoPath || room?.scratchPath) && isClickableFile(raw)) {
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
                        </div>
                      )}
                      <MessageAttachmentsStrip
                        roomId={room?.id ?? null}
                        message={msg}
                        align="right"
                        className={hideAutoCaption ? '' : 'mt-1.5'}
                        onZoomImage={handleZoomImage}
                        onOpenFile={onOpenFile}
                      />
                      <span
                        className={`mt-1 px-1 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)] ${
                          embedded ? 'opacity-0 transition group-hover:opacity-100' : ''
                        }`}
                      >
                        {timeText}
                      </span>
                    </div>
                  );
                }

                return (
                  <article
                    key={msg.id}
                    className={
                      isLeadMsg
                        ? 'rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5'
                        : ''
                    }
                  >
                    <div className="flex items-center gap-2">
                      <AgentAvatar
                        name={msg.author}
                        provider={profile?.provider}
                        command={profile?.command}
                        color={profile?.color}
                        size={18}
                        dark={resolvedDark}
                      />
                      <span className="text-xs font-semibold text-[var(--ag-text)]">
                        {msg.author}
                      </span>
                      {isLeadMsg && (
                        <span className="rounded border border-[var(--ag-border)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--ag-text-secondary)]">
                          {t('drawerDispatchBadge')}
                        </span>
                      )}
                      {typeof msg.metadata?.modelActual === 'string' && msg.metadata.modelActual && (
                        <span className="text-[10.5px] text-[var(--ag-text-muted)]">
                          {formatStoredModelLabel(msg.metadata.modelActual, locale)}
                        </span>
                      )}
                      <span className="font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
                        {timeText}
                      </span>
                    </div>

                    <div className={`mt-1.5 pl-6 ${embedded ? 'text-[13.5px] leading-[1.65]' : 'text-[13px] leading-[1.6]'}`}>
                      {msg.metadata?.decisionGate ? (
                        <DecisionGateCard
                          gate={msg.metadata.decisionGate as DecisionGatePayload}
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
                              pre: DrawerCodePre,
                              img: ({ src, alt }) => (
                                <ChatMarkdownImage src={src} alt={alt} onZoom={handleZoomImage} />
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
                                      onOpenFile(href.replace(/^file:\/\//i, ''));
                                    }
                                  }}
                                >
                                  {children}
                                </a>
                              ),
                              code: ({ className, children, ...props }) => {
                                const raw = extractText(children);
                                const isBlock = Boolean(className) || raw.includes('\n');
                                if (!isBlock && onOpenFile && (room?.repoPath || room?.scratchPath) && isClickableFile(raw)) {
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
                        roomId={room?.id ?? null}
                        message={msg}
                        align="left"
                        excludePaths={
                          msg.metadata?.deliverable
                            ? (msg.metadata.deliverable as DeliverablePayload).filesModified
                            : undefined
                        }
                        onZoomImage={handleZoomImage}
                        onOpenFile={onOpenFile}
                      />
                    </div>
                  </article>
                );
              })
            )}

            {/* Live streaming inside drawer */}
            {liveStreams.map(({ agentId, stream, agent }) => (
              <div
                key={agentId}
                className="ukihashi-live-sheen ukihashi-live-card rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <AgentAvatar
                      name={stream.agentName}
                      provider={agent?.provider}
                      command={agent?.command}
                      color={agent?.color}
                      size={18}
                      dark={resolvedDark}
                      status="working"
                      ringClass="ring-[var(--ag-canvas)]"
                    />
                    <span className="font-semibold text-[var(--ag-text)]">{stream.agentName}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ag-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--ag-accent)]">
                      <LiveEqualizer />
                      {t('statusStreaming')}
                    </span>
                  </span>
                  {onStopAgent && (
                    <button
                      type="button"
                      onClick={() => onStopAgent(agentId)}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--ag-text-secondary)] hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      {t('commonStop')}
                    </button>
                  )}
                </div>
                <pre className="mt-2 whitespace-pre-wrap break-words pl-6 font-sans text-[13px] leading-[1.6] text-[var(--ag-text)] [overflow-wrap:anywhere]">
                  {stream.text}
                  <span
                    aria-hidden="true"
                    className="ukihashi-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] rounded-full bg-[var(--ag-accent)]"
                  />
                </pre>
              </div>
            ))}

            {liveWorkingOnly.map((agent) => {
              const act = activityByAgentId.get(agent.id);
              const label = act?.toolName
                ? t('statusCallingTool', { tool: act.toolName })
                : agent.status === 'thinking'
                  ? t('statusThinking')
                  : t('statusWorking');
              return (
                <div
                  key={agent.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AgentAvatar
                      name={agent.name}
                      provider={agent.provider}
                      command={agent.command}
                      color={agent.color}
                      size={18}
                      dark={resolvedDark}
                      status="working"
                      ringClass="ring-[var(--ag-canvas)]"
                    />
                    <span className="font-medium text-[var(--ag-text)]">{agent.name}</span>
                    <span className="ukihashi-shimmer-text truncate text-[11.5px]">{label}</span>
                    <ThinkingDots className="text-[var(--ag-accent)]" />
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <LiveElapsedTimer
                      since={act?.updatedAt}
                      className="text-[10px] text-[var(--ag-text-muted)]"
                    />
                    {agent.provider !== 'mcp_external' && onStopAgent && (
                      <button
                        type="button"
                        onClick={() => onStopAgent(agent.id)}
                        title={t('stopAgentTitle', { name: agent.name })}
                        aria-label={t('stopAgentTitle', { name: agent.name })}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Direct interjection composer when focused on a single Worker */}
        {drawer.workerName && onSendDirectToWorker && room && room.status !== 'stopped' && (
          <div className={`shrink-0 bg-[var(--ag-canvas)] ${embedded ? 'px-6 pb-4 pt-1' : 'border-t border-[var(--ag-border)] p-3'}`}>
            <div className={embedded ? 'mx-auto w-full max-w-[48rem]' : ''}>
              {query !== null && (
                <input autoFocus type="search" value={query} placeholder={t('searchMessagesPlaceholder')}
                  className="mb-2 w-full rounded-lg bg-[var(--ag-subtle)] px-3 py-1.5 text-sm"
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQuery(null); } }} />
              )}
              {error && <div role="alert" className="mb-2 text-xs text-red-500">{error}</div>}
              <MessageComposer
                key={key}
                inputRef={inputRef}
                agents={agents}
                resolvedDark={resolvedDark}
                draft={replyDraft}
                onDraftChange={setReplyDraft}
                sendShortcut={sendShortcut}
                sending={sending}
                uploading={uploading}
                onSend={() => void handleSend()}
                placeholder={t('drawerReplyPlaceholder', { name: drawer.workerName })}
                attachments={attachments}
                attachmentPreviews={attachmentPreviews}
                onPickFiles={() => void handlePickFiles()}
                onDropFiles={files => void handleDropFiles(files)}
                onRemoveAttachment={handleRemoveAttachment}
                activeWorkbenchDrag={activeWorkbenchDrag}
                onDropWorkspaceFile={({ path }) => {
                  if (path) setReplyDraft(replyDraft + (replyDraft && !/\s$/.test(replyDraft) ? ' ' : '') + '`' + path + '` ');
                }}
                action={<>
                  {focusedAgent && <NativeAccessPicker key={focusedAgent.id} agent={focusedAgent} />}
                  <button type="button" aria-label={t('searchToggleAria')} title={t('searchToggleTitle')}
                    aria-pressed={query !== null} onClick={() => setQuery(query === null ? '' : null)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] aria-pressed:text-[var(--ag-accent)]">
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </>}
              />
            </div>
          </div>
        )}
        {localLightbox && !onZoomImage && (
          <ImageLightbox image={localLightbox} onClose={() => setLocalLightbox(null)} />
        )}
      </div>
  );

  if (embedded) return panelBody;

  return (
    <div
      role="dialog"
      aria-label={
        drawer.workerName
          ? t('drawerWorkerDialogAria', { name: drawer.workerName })
          : t('drawerDialogAriaFallback')
      }
      className="absolute inset-0 z-30 flex justify-end"
    >
      <div
        onClick={onClose}
        className="flex-1 bg-black/15 backdrop-blur-[1px] transition-opacity dark:bg-black/35"
      />
      {panelBody}
    </div>
  );
};

export const SubagentDrawer: React.FC<SubagentDrawerProps> = (props) => (
  <SubagentThreadView {...props} embedded={false} />
);
