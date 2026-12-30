import { TurnChangesCard } from './TurnChangesCard';
import { retryTime, runReason } from '../../shared/runNotice';
import { LiveAgentRows, useConcurrentRows } from './LiveAgentRows';
import {
  nextJumpPillVisible,
  TIMELINE_PIN_THRESHOLD_PX,
  useFollowTimeline,
} from './useFollowTimeline';
import { ChatScrollRail } from './ChatScrollRail';
import { StableLabel } from './StableLabel';
import { NativeAccessPicker } from './NativeAccessPicker';
import { ApiModelPicker, CodexModelPicker } from './CodexModelPicker';
import { extractMentions } from '../../shared/mentions';
import {
  formatStoredModelLabel,
  supportsApiModelSelection,
  supportsCodexSelection,
} from '../../shared/model-selection';
import type { ApiDefaults, ModelSelection } from '../../shared/types';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  Info,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  EyeOff,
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
  Message,
  MessageAttachment,
  NativeLeadTakeoverState,
  Room,
  SendShortcut,
  WorkspaceHandoffMetadata,
} from '../../shared/types';
import { isRoomLeadAgent } from '../../shared/room-locks';
import { useComposerAttachments } from './useComposerAttachments';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { selectComposerBanner } from '../utils/composer-banner';
import { AgentAvatar } from './AgentAvatar';
import { DecisionGateCard, DeliverableCard, StepsPlanCard } from './DecisionGateCard';
import { MessageComposer } from './MessageComposer';
import {
  ChatMarkdownImage,
  FileTypeIcon,
  getMessageDisplayAttachments,
  ImageLightbox,
  isAutoAttachmentCaption,
  MessageAttachmentsStrip,
  splitFilePath,
  type LightboxImage,
} from './MessageMedia';
import { linkifyMarkdownFileRefs } from './FileTypeIcons';
import {
  AttentionPulseDot,
  Collapsible,
  LiveElapsedTimer,
  OrbitalSpinner,
} from './MotionPrimitives';
import { OneLightDot, TahoeButton } from './TahoePrimitives';
import { SubagentDrawer, type SubagentDrawerState } from './SubagentDrawer';
import {
  buildChatTimeline,
  collectActiveOfflineAgents,
  extractMessageSnippet,
  formatDurationCompact,
  type ChatViewMode,
  type DelegationGroup,
} from '../utils/timeline';
import type { DraggedWorkbenchPayload } from '../utils/workbench';

const REMARK_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [
  [remarkGfm, { singleTilde: false }],
];

const ROW_CONTENT_VISIBILITY_STYLE: React.CSSProperties = {
  contentVisibility: 'auto',
  containIntrinsicSize: 'auto 120px',
};

const JUMP_HIGHLIGHT_CLASS =
  'rounded-2xl ring-2 ring-[var(--ag-focus-ring)]/35 ring-offset-4 ring-offset-[var(--ag-canvas)] transition-shadow duration-300';

interface ChatPaneProps {
  room: Room | null;
  visible?: boolean;
  resolvedDark?: boolean;
  viewMode?: ChatViewMode;
  onChangeViewMode?: (mode: ChatViewMode) => void;
  /** @deprecated Unused; kept optional for App.tsx compatibility */
  foldedDelegationCount?: number;
  hasMoreMessages?: boolean;
  loadingOlderMessages?: boolean;
  onLoadOlderMessages?: () => Promise<void> | void;
  replyCountsByMessageId?: Record<number, number>;
  totalMessageCount?: number;
  onSearchRoomMessages?: (query: string) => Promise<Message[]>;
  onJumpToMessage?: (messageId: number) => Promise<void> | void;
  jumpToMessageRequest?: { messageId: number; nonce: number } | null;
  onOpenThreadInRight?: (rootMessageId: number, label: string) => void;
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
  onJumpToApprovals: (agentId: string | null) => void;
  onQuickApprove: (approvalId: string) => Promise<void> | void;
  onQuickReject: (approvalId: string) => Promise<void> | void;
  onStopAgent?: (agentId: string) => void;
  onRetryAgent?: (agentId: string) => void;
  onContinueRoom?: (mode: 'resume' | 'extend_10' | 'escalate_lead') => Promise<void>;
  onResolveDecisionGate?: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
  onOpenFile?: (filePath: string, name?: string) => void;
  onOpenAgentTab?: (agentName: string, dock?: 'center-tab' | 'center-split') => void;
  onOpenConnectModal?: () => void;
  onNotifyError?: (message: string) => void;
}

function ComposerAlert({
  agent, name, dark, isChoice, title, meta, actions, children,
}: React.PropsWithChildren<{
  agent?: AgentProfile;
  name: string;
  dark: boolean;
  isChoice?: boolean;
  title: string;
  meta: React.ReactNode;
  actions: React.ReactNode;
}>) {
  const Icon = isChoice ? HelpCircle : ShieldAlert;
  return (
    <div role="alert" className="ukihashi-banner-in ukihashi-card rounded-2xl px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-2">
          {isChoice ? <AttentionPulseDot /> : <OneLightDot />}
          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
          <AgentAvatar
            name={name}
            provider={agent?.provider}
            command={agent?.command}
            color={agent?.color}
            size={18}
            dark={dark}
            status="none"
            ringClass="ring-[var(--ag-elevated)]"
          />
          <span title={title} className="truncate font-medium text-[var(--ag-text)]">
            {title}
          </span>
          {meta}
        </div>
        <div className="flex flex-wrap items-center gap-1">{actions}</div>
      </div>
      {children}
    </div>
  );
}

const PREVIEWABLE_FILE_RE =
  /^(?:\.?\.?\/|~\/)?[a-zA-Z0-9_.@\-/]+?\.(?:md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|json|jsonc|yaml|yml|toml|css|scss|less|html|vue|svelte|py|go|rs|java|kt|swift|c|cpp|h|hpp|sh|zsh|bash|sql|txt|log|env|xml|csv|png|jpe?g|gif|webp|svg|avif|bmp|ico|mp4|mov|webm|m4v|ogv|mp3|wav|m4a|aac|ogg|flac|pdf)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?$/i;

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
        className="ukihashi-btn-tertiary ukihashi-press absolute right-2 top-2 inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:text-[var(--ag-text)] group-hover/code:opacity-100"
      >
        {copied ? (
          <Check className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
        <StableLabel labels={[t('commonCopy'), t('commonCopied')]} index={copied ? 1 : 0} />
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

interface ChatMessageRowProps {
  msg: Message;
  roomId: string | null;
  roomStatus?: Room['status'];
  roomMode?: Room['mode'];
  leadAgentName?: string | null;
  authorAgent?: AgentProfile;
  badgeColor: string;
  timeText: string;
  msgLabelText: string;
  replyRefLabel?: string | null;
  replyQuote?: { author: string; snippet: string } | null;
  threadCount: number;
  inThreadView: boolean;
  isPureLeadMode: boolean;
  isFreshMsg: boolean;
  isHighlighted: boolean;
  isNativeTakeoverActive: boolean;
  hasWorkspacePath: boolean;
  resolvedDark: boolean;
  locale: 'zh-CN' | 'en-US' | 'ja-JP';
  markdownComponents: React.ComponentProps<typeof ReactMarkdown>['components'];
  onOpenThread: (messageId: number) => void;
  onJumpToReply: (messageId: number) => void;
  onReply: (messageId: number) => void;
  onZoomImage: (img: LightboxImage) => void;
  onOpenFile?: (filePath: string, name?: string) => void;
  onResolveDecisionGate?: (messageId: number, resolution: DecisionGateResolution) => Promise<void>;
}

const ChatMessageRow = React.memo(function ChatMessageRow({
  msg,
  roomId,
  roomStatus,
  roomMode,
  leadAgentName,
  authorAgent,
  badgeColor,
  timeText,
  msgLabelText,
  replyRefLabel,
  replyQuote,
  threadCount,
  inThreadView,
  isPureLeadMode,
  isFreshMsg,
  isHighlighted,
  isNativeTakeoverActive,
  hasWorkspacePath,
  resolvedDark,
  locale,
  markdownComponents,
  onOpenThread,
  onJumpToReply,
  onReply,
  onZoomImage,
  onOpenFile,
  onResolveDecisionGate,
}: ChatMessageRowProps) {
  const { t } = useT(chatMessages);
  const isUser = msg.authorType === 'user';
  const excludePaths = msg.metadata?.deliverable
    ? (msg.metadata.deliverable as DeliverablePayload).filesModified
    : undefined;
  const displayAttachments = useMemo(
    () => getMessageDisplayAttachments(msg, isUser ? undefined : excludePaths),
    [msg, isUser, excludePaths]
  );

  if (isUser) {
    const hasExplicitAttachments = displayAttachments.some((a) => a.explicit);
    const hideAutoCaption = hasExplicitAttachments && isAutoAttachmentCaption(msg.body);
    const hasReplyRef = Boolean(replyRefLabel && msg.replyTo !== null);
    const showTextBubble = !hideAutoCaption || hasReplyRef;

    return (
      <article
        id={`msg-${msg.id}`}
        style={ROW_CONTENT_VISIBILITY_STYLE}
        className={`group flex scroll-mt-4 flex-col items-end ${
          isFreshMsg ? 'ukihashi-msg-in' : ''
        } ${isHighlighted ? JUMP_HIGHLIGHT_CLASS : ''}`}
      >
        {showTextBubble && (
          <div className="max-w-[82%] rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-4 py-2.5 text-[13.5px] leading-relaxed text-[var(--ag-text)] shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)]">
            {hasReplyRef && (
              <button
                type="button"
                title={t('threadQuoteJumpTitle')}
                onClick={() => onJumpToReply(msg.replyTo!)}
                className="mb-1.5 flex max-w-full items-center gap-2 rounded-lg bg-[var(--ag-subtle)] px-2 py-1 text-left text-[11.5px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
              >
                <span
                  aria-hidden="true"
                  className="h-3 w-[2px] shrink-0 rounded-full bg-[var(--ag-border-strong)]"
                />
                {replyQuote ? (
                  <span className="truncate">
                    <strong className="font-medium text-[var(--ag-text-secondary)]">
                      {replyQuote.author}
                    </strong>
                    <span className="mx-1 opacity-55">·</span>
                    <span>{replyQuote.snippet}</span>
                  </span>
                ) : (
                  <span className="truncate">{t('msgReplyRef', { ref: replyRefLabel! })}</span>
                )}
              </button>
            )}
            {!hideAutoCaption && (
              <div className="prose-ukihashi">
                <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={markdownComponents}>
                  {linkifyMarkdownFileRefs(msg.body, hasWorkspacePath)}
                </ReactMarkdown>
              </div>
            )}
          </div>
        )}
        <MessageAttachmentsStrip
          roomId={roomId}
          message={msg}
          items={displayAttachments}
          align="right"
          className={showTextBubble ? 'mt-1.5' : ''}
          onZoomImage={onZoomImage}
          onOpenFile={onOpenFile}
        />

        <div
          className={`mt-1 flex items-center gap-2 px-1 text-[11px] text-[var(--ag-text-muted)] ${
            (!inThreadView && threadCount > 0) || msg.metadata?.mirroredFromNative === true
              ? ''
              : '-mb-2'
          }`}
        >
          {!inThreadView && threadCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenThread(msg.id)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-[var(--ag-link)] transition hover:bg-[var(--ag-link-hover-bg)]"
            >
              <MessagesSquare className="h-3 w-3" />
              <span>
                {t(threadCount === 1 ? 'replyCountSingle' : 'replyCountPlural', {
                  count: threadCount,
                })}
              </span>
              <ChevronRight className="h-3 w-3 opacity-75" />
            </button>
          )}
          {msg.metadata?.mirroredFromNative === true && (
            <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--ag-text-muted)]">
              <ExternalLink className="h-2.5 w-2.5 opacity-70" />
              {t('mirroredFromNativeBadge', {
                app:
                  typeof msg.metadata?.nativeAppName === 'string' && msg.metadata.nativeAppName
                    ? msg.metadata.nativeAppName
                    : String(msg.metadata?.nativeClient || 'Native'),
              })}
            </span>
          )}
          <span className="font-mono text-[10px] tabular-nums opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
            {msgLabelText} · {timeText}
          </span>
          <button
            type="button"
            onClick={() => onReply(msg.id)}
            className="rounded px-1.5 py-0.5 text-[11px] text-[var(--ag-text-secondary)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
          >
            {t('commonReply')}
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      id={`msg-${msg.id}`}
      style={ROW_CONTENT_VISIBILITY_STYLE}
      className={`group scroll-mt-4 ${isFreshMsg ? 'ukihashi-msg-in' : ''} ${
        isHighlighted ? JUMP_HIGHLIGHT_CLASS : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-7">
          <span className="-ml-7 shrink-0">
            <AgentAvatar
              name={msg.author}
              provider={authorAgent?.provider}
              command={authorAgent?.command}
              color={badgeColor}
              size={20}
              dark={resolvedDark}
            />
          </span>
          <span
            className="max-w-full truncate text-[13px] font-semibold text-[var(--ag-text)]"
            title={msg.author}
          >
            {msg.author}
          </span>
          {typeof msg.metadata?.modelActual === 'string' && msg.metadata.modelActual ? (
            <span title={t('modelActualTitle')} className="text-[11px] text-[var(--ag-text-muted)]">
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
                  typeof msg.metadata?.nativeAppName === 'string' && msg.metadata.nativeAppName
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
            {msgLabelText}
          </span>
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
          onClick={() => onReply(msg.id)}
          className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-[var(--ag-text-secondary)] opacity-0 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          {t('commonReply')}
        </button>
      </div>

      <div className="mt-1.5 pl-7 text-[13px] leading-[1.72]">
        {replyRefLabel && msg.replyTo !== null && (
          <button
            type="button"
            title={t('threadQuoteJumpTitle')}
            onClick={() => onJumpToReply(msg.replyTo!)}
            className="mb-1.5 inline-flex max-w-full items-center gap-2 rounded-lg bg-[var(--ag-subtle)] px-2 py-1 text-left text-[11.5px] leading-snug text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
          >
            <span
              aria-hidden="true"
              className="h-3 w-[2px] shrink-0 rounded-full bg-[var(--ag-border-strong)]"
            />
            {replyQuote ? (
              <span className="truncate">
                <strong className="font-medium text-[var(--ag-text-secondary)]">
                  {replyQuote.author}
                </strong>
                <span className="mx-1 opacity-55">·</span>
                <span>{replyQuote.snippet}</span>
              </span>
            ) : (
              <span className="truncate">{t('msgReplyRef', { ref: replyRefLabel })}</span>
            )}
          </button>
        )}
        {msg.metadata?.decisionGate ? (
          (() => {
            const gate = msg.metadata.decisionGate as DecisionGatePayload;
            const isDockedAboveComposer =
              gate.status === 'pending' && !inThreadView && !isNativeTakeoverActive;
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
                disabled={roomStatus === 'stopped'}
                escalateLeadName={
                  roomMode === 'coordinator' &&
                  leadAgentName &&
                  msg.author.toLowerCase() !== leadAgentName.toLowerCase()
                    ? leadAgentName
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
          <StepsPlanCard plan={msg.metadata.executionPlan as ExecutionPlanPayload} />
        ) : msg.metadata?.deliverable ? (
          <DeliverableCard
            deliverable={msg.metadata.deliverable as DeliverablePayload}
            onOpenFile={onOpenFile}
          />
        ) : (
          <div className="prose-ukihashi">
            <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={markdownComponents}>
              {linkifyMarkdownFileRefs(msg.body, hasWorkspacePath)}
            </ReactMarkdown>
          </div>
        )}
        {msg.metadata?.turnChanges ? <TurnChangesCard message={msg} key={msg.id}/> : null}
        <MessageAttachmentsStrip
          roomId={roomId}
          message={msg}
          items={displayAttachments}
          align="left"
          onZoomImage={onZoomImage}
          onOpenFile={onOpenFile}
        />
      </div>

      {!inThreadView && threadCount > 0 && (
        <div className="mt-1.5 pl-7">
          <button
            type="button"
            onClick={() => onOpenThread(msg.id)}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--ag-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ag-link)] transition hover:bg-[var(--ag-link-hover-bg)]"
          >
            <MessagesSquare className="h-3 w-3" />
            <span>
              {t(threadCount === 1 ? 'replyCountSingle' : 'replyCountPlural', {
                count: threadCount,
              })}
            </span>
            <ChevronRight className="h-3 w-3 opacity-75" />
          </button>
        </div>
      )}
    </article>
  );
});

export const ChatPane: React.FC<ChatPaneProps> = React.memo(function ChatPane({
  room,
  visible = true,
  resolvedDark = false,
  viewMode = 'mainline',
  hasMoreMessages = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
  replyCountsByMessageId,
  totalMessageCount,
  onSearchRoomMessages,
  onJumpToMessage,
  jumpToMessageRequest = null,
  onOpenThreadInRight,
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
}) {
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

  const [escalatingGateId, setEscalatingGateId] = useState<number | null>(null);
  const [syncingNative, setSyncingNative] = useState(false);
  const [releasingNative, setReleasingNative] = useState(false);
  const [copiedNativeTag, setCopiedNativeTag] = useState<'session' | 'prompt' | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);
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
  const {
    uploading,
    handlePickFiles,
    handleDropFiles,
    handleRemoveAttachment,
    clearAttachmentPreviews,
    caption,
  } = useComposerAttachments(roomId, roomId ?? '', setAttachmentsByRoom, setAttachmentPreviews, onNotifyError);
  const pendingAttachments = roomId ? attachmentsByRoom[roomId] ?? [] : [];
  const replyTo = roomId ? replyToByRoom[roomId] ?? null : null;
  const setReplyTo = useCallback(
    (next: number | null | ((curr: number | null) => number | null)) => {
      if (!roomId) return;
      setReplyToByRoom((prev) => {
        const curr = prev[roomId] ?? null;
        const resolved = typeof next === 'function' ? next(curr) : next;
        return { ...prev, [roomId]: resolved };
      });
    },
    [roomId, setReplyToByRoom]
  );
  const [threadRootId, setThreadRootId] = useState<number | null>(null);
  const [subsessionDrawer, setSubsessionDrawer] = useState<SubagentDrawerState | null>(null);
  const [sending, setSending] = useState(false);
  const sendInFlight = useRef(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Quick-approval & docked decision gate double-click guard + smooth Collapsible settled state
  const [submittingApproval, setSubmittingApproval] = useState<{
    id: string;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [settledApproval, setSettledApproval] = useState<{
    id: string;
    agentName: string;
    decision: 'approved' | 'rejected';
    open: boolean;
  } | null>(null);
  const settledApprovalTimerRef = useRef<number | null>(null);
  const settledApprovalUnmountRef = useRef<number | null>(null);
  const [settledGate, setSettledGate] = useState<{
    id: number;
    label: string;
    rejected: boolean;
    open: boolean;
  } | null>(null);
  const settledGateTimerRef = useRef<number | null>(null);
  const settledGateUnmountRef = useRef<number | null>(null);

  // Jump-to-message brief highlight state
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  // Search & filter state (+ optional remote history search)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [authorFilter, setAuthorFilter] = useState<string>('all');
  const [hideSystem, setHideSystem] = useState(false);
  const [remoteSearchResults, setRemoteSearchResults] = useState<Message[] | null>(null);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Collapsed system group state
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [dismissedOfflineNoticeId, setDismissedOfflineNoticeId] = useState<number>(0);

  // Smart scroll state with hysteresis (<=28px pinned, >72px jump pill) + scroll-to-top button
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showJumpPill, setShowJumpPill] = useState(false);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const showScrollTop = showJumpPill && canScrollUp;
  const [unseenCount, setUnseenCount] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollingToBottomRef = useRef(false);
  const scrollingToBottomTimerRef = useRef<number | null>(null);
  const prependAnchorRef = useRef<{
    anchorMsgId: number | null;
    anchorOffsetTop: number;
    scrollHeight: number;
    scrollTop: number;
    firstMsgId: number | null;
    count: number;
  } | null>(null);

  useFollowTimeline(
    scrollRef,
    visible && threadRootId === null && !searchQuery.trim() && authorFilter === 'all',
    room?.id,
    {
      onPinnedChange: (pinned) => {
        setIsNearBottom(pinned);
        if (pinned) {
          setShowJumpPill(false);
          setUnseenCount(0);
        }
      },
    }
  );

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevRoomIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const initialMaxMsgIdRef = useRef<number>(
    messages.length > 0 ? messages[messages.length - 1].id : 0
  );

  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;
  const onJumpToMessageRef = useRef(onJumpToMessage);
  onJumpToMessageRef.current = onJumpToMessage;
  const hasWorkspacePath = Boolean(room?.repoPath || room?.scratchPath);

  const handlePreviewMedia = useCallback((img: LightboxImage) => {
    const targetPath = img.path || img.dataUrl;
    if (onOpenFileRef.current && targetPath) {
      onOpenFileRef.current(targetPath, img.name);
      return;
    }
    setLightboxImage(img);
  }, []);

  const markdownComponents = useMemo<React.ComponentProps<typeof ReactMarkdown>['components']>(
    () => ({
      pre: MarkdownPre,
      img: ({ src, alt }) => <ChatMarkdownImage src={src} alt={alt} onZoom={handlePreviewMedia} />,
      table: ({ children, ...props }) => (
        <div className="ukihashi-table-wrap">
          <table {...props}>{children}</table>
        </div>
      ),
      a: ({ href, children, ...props }) => {
        const isExternal = Boolean(href && /^https?:\/\//i.test(href));
        const isLocalFile = Boolean(href && !isExternal && !href.startsWith('#'));
        const cleaned = isLocalFile && href ? href.replace(/^file:\/\//i, '') : '';
        return (
          <a
            {...props}
            href={href}
            title={isLocalFile ? t('clickToPreviewFile', { path: cleaned }) : props.title}
            className={isLocalFile ? 'ukihashi-file-link' : props.className}
            onClick={(e) => {
              if (!href) return;
              e.preventDefault();
              if (isExternal) {
                window.open(href, '_blank', 'noopener,noreferrer');
                return;
              }
              if (onOpenFileRef.current && isLocalFile) {
                onOpenFileRef.current(cleaned);
              }
            }}
          >
            {isLocalFile && (
              <FileTypeIcon
                nameOrPath={cleaned}
                className="h-[0.95em] w-[0.95em] shrink-0 translate-y-[0.5px]"
              />
            )}
            <span>{children}</span>
          </a>
        );
      },
      code: ({ className, children, ...props }) => {
        const raw = extractTextFromChildren(children);
        const isBlock = Boolean(className) || raw.includes('\n');
        const canResolvePath = hasWorkspacePath || raw.startsWith('/') || raw.startsWith('~/');
        if (!isBlock && onOpenFileRef.current && canResolvePath && isClickableFileToken(raw)) {
          const displayLabel =
            raw.startsWith('/') || raw.startsWith('~/')
              ? splitFilePath(raw).name || raw
              : raw;
          return (
            <code
              {...props}
              role="button"
              tabIndex={0}
              title={t('clickToPreviewFile', { path: raw })}
              onClick={() => onOpenFileRef.current?.(raw)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenFileRef.current?.(raw);
                }
              }}
              className="ukihashi-file-link"
            >
              <FileTypeIcon
                nameOrPath={raw}
                className="h-[0.95em] w-[0.95em] shrink-0 translate-y-[0.5px]"
              />
              <span>{displayLabel}</span>
            </code>
          );
        }
        return (
          <code className={className} {...props}>
            {children}
          </code>
        );
      },
    }),
    [handlePreviewMedia, hasWorkspacePath, roomId, t]
  );

  const pulseMessageHighlight = useCallback((messageId: number) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedMsgId(messageId);
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedMsgId((curr) => (curr === messageId ? null : curr));
    }, 1200);
  }, []);

  const jumpToMessage = useCallback(
    (
      messageId: number,
      options?: { behavior?: ScrollBehavior; highlight?: boolean }
    ) => {
      const behavior = options?.behavior ?? 'smooth';
      const shouldHighlight = options?.highlight !== false;
      const scrollAndPulse = () => {
        const target = document.getElementById(`msg-${messageId}`);
        if (!target) return false;
        target.scrollIntoView({ behavior, block: 'center' });
        if (shouldHighlight) pulseMessageHighlight(messageId);
        return true;
      };
      if (scrollAndPulse()) return;
      if (onJumpToMessageRef.current) {
        void Promise.resolve(onJumpToMessageRef.current(messageId)).then(() => {
          requestAnimationFrame(() => {
            scrollAndPulse();
          });
        });
      }
    },
    [pulseMessageHighlight]
  );

  const handleLoadOlderMessages = useCallback(async () => {
    if (!onLoadOlderMessages || loadingOlderMessages) return;
    const el = scrollRef.current;
    if (el) {
      const containerRect = el.getBoundingClientRect();
      let anchorMsgId: number | null = null;
      let anchorOffsetTop = 0;
      const nodes = el.querySelectorAll<HTMLElement>('[id^="msg-"]');
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.height === 0 && rect.width === 0) continue;
        if (rect.bottom > containerRect.top + 4) {
          const parsedId = Number(node.id.slice(4));
          if (Number.isFinite(parsedId)) {
            anchorMsgId = parsedId;
            anchorOffsetTop = rect.top - containerRect.top;
            break;
          }
        }
      }
      prependAnchorRef.current = {
        anchorMsgId,
        anchorOffsetTop,
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
        firstMsgId: messages[0]?.id ?? null,
        count: messages.length,
      };
    }
    await onLoadOlderMessages();
  }, [onLoadOlderMessages, loadingOlderMessages, messages]);

  // Preserve reading position tightly on the anchored message when older messages prepend
  useLayoutEffect(() => {
    const anchor = prependAnchorRef.current;
    if (!anchor) return;
    const firstId = messages[0]?.id ?? null;
    if (firstId === anchor.firstMsgId && messages.length <= anchor.count) return;
    prependAnchorRef.current = null;
    const el = scrollRef.current;
    if (!el) return;

    const applyAnchor = () => {
      if (anchor.anchorMsgId !== null) {
        const anchorEl = document.getElementById(`msg-${anchor.anchorMsgId}`);
        if (anchorEl) {
          const nextOffsetTop =
            anchorEl.getBoundingClientRect().top - el.getBoundingClientRect().top;
          const shift = nextOffsetTop - anchor.anchorOffsetTop;
          if (Math.abs(shift) > 0.5) {
            el.scrollTop += shift;
          }
          return true;
        }
      }
      return false;
    };

    if (!applyAnchor()) {
      const delta = el.scrollHeight - anchor.scrollHeight;
      if (delta > 0) {
        el.scrollTop = anchor.scrollTop + delta;
      }
    } else {
      // Secondary post-paint correction in case content-visibility: auto refines item heights
      requestAnimationFrame(() => {
        applyAnchor();
      });
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      if (settledApprovalTimerRef.current !== null) {
        window.clearTimeout(settledApprovalTimerRef.current);
      }
      if (settledApprovalUnmountRef.current !== null) {
        window.clearTimeout(settledApprovalUnmountRef.current);
      }
      if (settledGateTimerRef.current !== null) {
        window.clearTimeout(settledGateTimerRef.current);
      }
      if (settledGateUnmountRef.current !== null) {
        window.clearTimeout(settledGateUnmountRef.current);
      }
      if (scrollingToBottomTimerRef.current !== null) {
        window.clearTimeout(scrollingToBottomTimerRef.current);
      }
    };
  }, []);

  const clearScrollingToBottom = useCallback(() => {
    scrollingToBottomRef.current = false;
    if (scrollingToBottomTimerRef.current !== null) {
      window.clearTimeout(scrollingToBottomTimerRef.current);
      scrollingToBottomTimerRef.current = null;
    }
  }, []);

  const scrollToTop = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const el = scrollRef.current;
      if (!el) return;
      clearScrollingToBottom();
      setIsNearBottom(false);
      el.scrollTo({ top: 0, behavior });
    },
    [clearScrollingToBottom]
  );

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (behavior === 'smooth') {
      scrollingToBottomRef.current = true;
      if (scrollingToBottomTimerRef.current !== null) {
        window.clearTimeout(scrollingToBottomTimerRef.current);
      }
      scrollingToBottomTimerRef.current = window.setTimeout(() => {
        scrollingToBottomRef.current = false;
        scrollingToBottomTimerRef.current = null;
      }, 900);
    } else {
      clearScrollingToBottom();
    }
    el?.scrollTo({ top: el.scrollHeight, behavior });
    setUnseenCount(0);
    setIsNearBottom(true);
    setShowJumpPill(false);
  };

  useEffect(() => {
    const roomId = room?.id ?? null;
    if (roomId !== prevRoomIdRef.current) {
      prevRoomIdRef.current = roomId;
      prevMsgCountRef.current = -1;
      initialMaxMsgIdRef.current =
        messages.length > 0 ? messages[messages.length - 1].id : 0;
      prependAnchorRef.current = null;
      setThreadRootId(null);
      setSubsessionDrawer(null);
      setDismissedOfflineNoticeId(0);
      setSearchOpen(false);
      setSearchQuery('');
      setAuthorFilter('all');
      setHideSystem(false);
      setRemoteSearchResults(null);
      setSendError(null);
      setUnseenCount(0);
      setIsNearBottom(true);
      setShowJumpPill(false);
      setCanScrollUp(false);
      clearScrollingToBottom();
      setHighlightedMsgId(null);
      setSettledApproval(null);
      setSettledGate(null);
    }
  }, [room?.id, messages]);

  // Optional remote history search when paginated messages don't include full room history
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || !onSearchRoomMessages || threadRootId !== null) {
      setRemoteSearchResults(null);
      setSearchingRemote(false);
      return;
    }
    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      void onSearchRoomMessages(trimmed)
        .then((hits) => {
          if (!cancelled) setRemoteSearchResults(hits);
        })
        .catch(() => {
          if (!cancelled) setRemoteSearchResults(null);
        })
        .finally(() => {
          if (!cancelled) setSearchingRemote(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, onSearchRoomMessages, threadRootId]);

  useEffect(() => {
    if (!visible || threadRootId !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f' || event.isComposing) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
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
    if (!jumpToMessageRequest) return;
    jumpToMessage(jumpToMessageRequest.messageId);
  }, [jumpToMessageRequest, jumpToMessage]);

  useEffect(() => {
    if (openSearchNonce > 0 && visible && threadRootId === null) {
      setSearchOpen(true);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [openSearchNonce, visible, threadRootId]);

  useEffect(() => {
    if (searchOpen && visible && threadRootId === null) searchInputRef.current?.focus();
  }, [searchOpen, visible, threadRootId]);

  const hasActiveFilter = Boolean(searchQuery.trim()) || authorFilter !== 'all' || hideSystem;

  const syncScrollControls = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.dataset.fadeTop = el.scrollTop > 4 ? 'true' : 'false';
    const overflow = el.scrollHeight - el.clientHeight;
    const distance = Math.max(0, overflow - el.scrollTop);
    const near = distance <= TIMELINE_PIN_THRESHOLD_PX;
    if (near && scrollingToBottomRef.current) {
      clearScrollingToBottom();
    }
    setIsNearBottom((prev) => (prev === near ? prev : near));
    if (!scrollingToBottomRef.current) {
      setShowJumpPill((prev) => nextJumpPillVisible(distance, prev));
    }
    const nextCanScrollUp = overflow > 200 && el.scrollTop > 160;
    setCanScrollUp((prev) => (prev === nextCanScrollUp ? prev : nextCanScrollUp));
    if (near) {
      setUnseenCount(0);
    }
  }, [clearScrollingToBottom]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !visible) return;
    const raf = requestAnimationFrame(() => syncScrollControls());
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf);
    }
    const observer = new ResizeObserver(() => syncScrollControls());
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [visible, room?.id, messages.length, syncScrollControls]);

  const handleScroll = () => {
    syncScrollControls();
    const el = scrollRef.current;
    if (
      el &&
      hasMoreMessages &&
      !loadingOlderMessages &&
      threadRootId === null &&
      !hasActiveFilter &&
      onLoadOlderMessages &&
      el.scrollTop <= 420
    ) {
      void handleLoadOlderMessages();
    }
  };

  const agentColorMap = useMemo(
    () => new Map(agents.map((a) => [a.name.toLowerCase(), a.color])),
    [agents]
  );

  const agentByNameLower = useMemo(
    () => new Map(agents.map((a) => [a.name.toLowerCase(), a])),
    [agents]
  );

  const searchableMessages = useMemo(() => {
    if (!remoteSearchResults || remoteSearchResults.length === 0) return messages;
    const byId = new Map<number, Message>();
    for (const m of messages) byId.set(m.id, m);
    for (const m of remoteSearchResults) {
      if (!byId.has(m.id)) byId.set(m.id, m);
    }
    return Array.from(byId.values()).sort((a, b) => a.id - b.id);
  }, [messages, remoteSearchResults]);

  const messageNumbers = useMemo(() => new Map(
    searchableMessages.filter((message) => message.authorType !== 'system')
      .map((message, index) => [message.id, index + 1])
  ), [searchableMessages]);
  const messageLabel = useCallback(
    (id: number) =>
      messageNumbers.has(id) ? `#${messageNumbers.get(id)}` : t('systemNoticeLabel'),
    [messageNumbers, t]
  );

  const threads = useMemo(() => {
    const rootById = new Map<number, number>();
    const replies = new Map<number, number>();
    // Stored messages are ordered by ID. A reply can only reference a message that already exists.
    for (const message of searchableMessages) {
      const root = (message.replyTo !== null ? rootById.get(message.replyTo) : undefined) ?? message.id;
      rootById.set(message.id, root);
      if (root !== message.id) replies.set(root, (replies.get(root) ?? 0) + 1);
    }
    return { rootById, replies };
  }, [searchableMessages]);

  const messageById = useMemo(
    () => new Map(searchableMessages.map((m) => [m.id, m])),
    [searchableMessages]
  );

  const openThread = useCallback(
    (messageId: number) => {
      const root = threads.rootById.get(messageId) ?? messageId;
      if (onOpenThreadInRight) {
        onOpenThreadInRight(root, t('replyThreadLabel', { ref: messageLabel(root) }));
        return;
      }
      setReplyTo(null);
      setThreadRootId(root);
      setUnseenCount(0);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }));
    },
    [threads, onOpenThreadInRight, t, messageLabel, setReplyTo]
  );

  const handleReplyToMessage = useCallback(
    (messageId: number) => {
      setReplyTo(messageId);
      textareaRef.current?.focus();
    },
    [setReplyTo]
  );

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return searchableMessages.filter((msg) => {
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
  }, [searchableMessages, hideSystem, authorFilter, searchQuery, threadRootId, threads]);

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

  const railMessages = useMemo(() => {
    const list: Message[] = [];
    for (const item of timelineItems) {
      if (item.kind === 'message' && item.message.authorType !== 'system') {
        list.push(item.message);
      }
    }
    return list;
  }, [timelineItems]);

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
      setUnseenCount(0);
    } else if (delta > 0) {
      setUnseenCount((n) => n + delta);
    }
  }, [
    room?.id,
    visibleChatMsgCount,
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

  const activeDrawerGroup = subsessionDrawer?.groupId
    ? (delegationGroupsById.get(subsessionDrawer.groupId) ?? null)
    : null;

  const offlineState = useMemo(
    () => collectActiveOfflineAgents(messages, agents),
    [messages, agents]
  );
  const visibleOfflineAgents =
    offlineState.latestNoticeId > dismissedOfflineNoticeId ? offlineState.agents : [];

  const handleSend = async (textOverride?: string) => {
    const rawContent = (textOverride ?? draft).trim();
    const sendAttachments = textOverride === undefined ? pendingAttachments : [];
    const content = caption(rawContent, sendAttachments);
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
          clearAttachmentPreviews(sendAttachments.map((a) => a.id));
        }
      }
      if (prevRoomIdRef.current === roomId) {
        setReplyTo((current) => current === replyTo ? null : current);
        scrollToBottom('smooth');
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

  // New requests arrive newest first. Keep the current decision under the pointer.
  const topApproval = pendingApprovals.at(-1);
  const handleQuickApprovalAction = useCallback(
    async (approval: ApprovalRequest, decision: 'approved' | 'rejected') => {
      if (submittingApproval) return;
      setSubmittingApproval({ id: approval.id, decision });
      try {
        if (decision === 'approved') {
          await Promise.resolve(onQuickApprove(approval.id));
        } else {
          await Promise.resolve(onQuickReject(approval.id));
        }
        if (settledApprovalTimerRef.current !== null) {
          window.clearTimeout(settledApprovalTimerRef.current);
        }
        if (settledApprovalUnmountRef.current !== null) {
          window.clearTimeout(settledApprovalUnmountRef.current);
        }
        setSettledApproval({
          id: approval.id,
          agentName: approval.agentName,
          decision,
          open: true,
        });
        settledApprovalTimerRef.current = window.setTimeout(() => {
          settledApprovalTimerRef.current = null;
          setSettledApproval((curr) =>
            curr?.id === approval.id ? { ...curr, open: false } : curr
          );
          settledApprovalUnmountRef.current = window.setTimeout(() => {
            settledApprovalUnmountRef.current = null;
            setSettledApproval((curr) => (curr?.id === approval.id ? null : curr));
          }, 180);
        }, 1200);
      } finally {
        setSubmittingApproval(null);
      }
    },
    [submittingApproval, onQuickApprove, onQuickReject]
  );

  const handleResolveDockedGate = useCallback(
    async (msgId: number, gate: DecisionGatePayload, res: DecisionGateResolution) => {
      if (!onResolveDecisionGate) return;
      await onResolveDecisionGate(msgId, res);
      const chosenLabel =
        res.kind === 'option'
          ? (gate.options.find((o) => o.id === res.optionId)?.label ?? t('gateAnsweredFallback'))
          : res.kind === 'custom'
            ? res.text
            : res.kind === 'escalate_lead'
              ? (leadAgent?.name ?? t('bannerEscalateLead'))
              : '';
      if (settledGateTimerRef.current !== null) {
        window.clearTimeout(settledGateTimerRef.current);
      }
      if (settledGateUnmountRef.current !== null) {
        window.clearTimeout(settledGateUnmountRef.current);
      }
      setSettledGate({ id: msgId, label: chosenLabel, rejected: res.kind === 'reject', open: true });
      settledGateTimerRef.current = window.setTimeout(() => {
        settledGateTimerRef.current = null;
        setSettledGate((curr) => (curr?.id === msgId ? { ...curr, open: false } : curr));
        settledGateUnmountRef.current = window.setTimeout(() => {
          settledGateUnmountRef.current = null;
          setSettledGate((curr) => (curr?.id === msgId ? null : curr));
        }, 180);
      }, 1200);
    },
    [onResolveDecisionGate, leadAgent?.name, t]
  );

  const attentionAlerts = agentActivities.filter(
    (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
  );

  const liveAgents = threadRootId !== null ? [] : agents.filter(a =>
    (!isPureLeadMode || !leadAgent || a.id === leadAgent.id) &&
    (a.status === 'working' || a.status === 'thinking' || a.id in streamingByAgent)
  );
  const concurrent = useConcurrentRows(agents, liveAgents, roomId ?? '');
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
  const latest = timelineItems.at(-1);
  const paused = banner?.kind === 'paused_reason' && banner.gateReason === 'circuit_broken';
  const composerNotice = latest?.kind === 'message' && latest.failures &&
    !hasActiveFilter && threadRootId === null && latest.message.metadata?.errorCode !== 'aborted' &&
    ((!banner && room?.status === 'active') || (paused && latest.pause)) ? latest : null;
  const isDockedDecisionGateActive = Boolean(
    !composerNotice &&
      banner?.kind === 'visible_decision_gate' &&
      !nativeTakeover?.active &&
      (() => {
        const target = messages.find((m) => m.id === banner.targetMsgId);
        const gate = target?.metadata?.decisionGate as DecisionGatePayload | undefined;
        return gate?.status === 'pending';
      })()
  );

  function renderNotice(item: Extract<typeof timelineItems[number], { kind: 'message' }>, inline = false) {
    const { failures, message: msg } = item;
    if (!failures) return null;
    const agent = agents.find(a => a.id === msg.metadata?.retryAgentId);
    const name = String(msg.metadata?.retryAgentName || agent?.name || t('memberFallback'));
    const reason = runReason(msg);
    const time = reason === 'runQuota' ? retryTime(msg.body) : undefined;
    const noticeKey = 'run-' + failures[0].id;
    const current = latest === item && !hasActiveFilter;
    const canRetry = current && agent && onRetryAgent && msg.metadata?.retryable === true &&
      room?.status === 'active' && !liveAgents.includes(agent) && reason !== 'runQuota';
    return (
      <div key={failures[0].id} id={`msg-${msg.id}`} data-run-notice={reason}
        className="min-w-0 text-[13px] leading-5 text-[var(--ag-text-secondary)]">
        <div className="flex min-h-7 items-center gap-2">
          <Info aria-hidden className="h-4 w-4 shrink-0 text-[var(--ag-text-muted)]" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t(reason, { name })}
            {time && <> · {t('runRetryTime', { time })}</>}
            {paused && inline && <> · {t('runPaused')}</>}
          </span>
          {canRetry && (
            <button type="button" onClick={() => onRetryAgent(agent.id)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]">
              <RotateCcw className="h-3 w-3" />{t('commonRetry')}
            </button>
          )}
          {reason !== 'runStopped' && (
            <button type="button" title={t('commonDetails')} aria-label={t('commonDetails')}
              aria-expanded={Boolean(expandedGroups[noticeKey])}
              onClick={() => {
                setExpandedGroups(prev => ({ ...prev, [noticeKey]: !prev[noticeKey] }));
              }}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] aria-expanded:rotate-180">
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          )}
          {inline && paused && onContinueRoom && (
            <button type="button" onClick={() => void onContinueRoom('resume')}
              className="ml-auto h-7 shrink-0 rounded-md px-2 text-xs font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]">
              {t('bannerResumeRelay')}
            </button>
          )}
        </div>
        {expandedGroups[noticeKey] && (
          <pre className="ml-6 mt-1 max-h-44 select-text overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[var(--ag-text-muted)] [overflow-wrap:anywhere]">
            {(item.pause ? [...failures, item.pause] : failures).map(m => m.body).join('\n\n')}
          </pre>
        )}
      </div>
    );
  }

  const hotSwitchTarget = recipient ?? (agents.length === 1 ? agents[0] : undefined);
  const isTargetLockedLead = Boolean(room && hotSwitchTarget && isRoomLeadAgent(room, hotSwitchTarget));
  const canSwitchTargetProvider = !isTargetLockedLead && onQuickSwitchAgentProvider;
  const agentMenu = room && hotSwitchTarget &&
    (canSwitchTargetProvider || onConfigureAgent || (isTargetLockedLead && onHandoffToNewRoom))
    ? (close: () => void) => {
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
        return (
          <>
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
              <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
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
                      close();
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
                  close();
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
                  close();
                  onHandoffToNewRoom();
                }}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowRightLeft className="h-3 w-3 shrink-0 opacity-75" />
                <span>{t('hotSwitchHandoffRoom')}</span>
              </button>
            )}
          </>
        );
      }
    : undefined;

  const liveRows = (
    <LiveAgentRows agents={concurrent.length ? concurrent : liveAgents} streamingByAgent={streamingByAgent}
      agentActivities={agentActivities} resolvedDark={resolvedDark} onStopAgent={onStopAgent} />
  );

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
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
                requestAnimationFrame(() => jumpToMessage(root));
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
              {searchingRemote && <span>{t('searchRemoteLoading')}</span>}
              {hasActiveFilter && (
                <>
                  <span className="font-mono tabular-nums">
                    {filteredMessages.length}/{Math.max(messages.length, totalMessageCount ?? 0)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setAuthorFilter('all');
                      setHideSystem(false);
                      setRemoteSearchResults(null);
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
                  setHideSystem(false);
                  setRemoteSearchResults(null);
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}

      {concurrent.length > 0 && (
        <div className="max-h-[32vh] shrink-0 overflow-y-auto overscroll-contain px-5 [scrollbar-gutter:stable]">
          <div className="mx-auto max-w-[48rem]">{liveRows}</div>
        </div>
      )}

      {/* Messages Timeline + Codex-Style Left Scroll Rail */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={(e) => {
            if (e.deltaY < 0 && scrollingToBottomRef.current) {
              clearScrollingToBottom();
            }
          }}
          className="ukihashi-timeline ukihashi-scroll-fade min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-3 min-[520px]:pl-12 min-[520px]:pr-8"
        >
          <div className={`mx-auto flex w-full max-w-[48rem] flex-col ${isPureLeadMode ? 'gap-6' : 'gap-5'}`}>
            {loadingOlderMessages && threadRootId === null && !hasActiveFilter && (
              <div
                role="status"
                aria-label={t('loadingEarlierMessages')}
                className="flex items-center justify-center gap-1.5 py-1 text-[11px] text-[var(--ag-text-muted)]"
              >
                <OrbitalSpinner className="h-3 w-3" />
                <span>{t('loadingEarlierMessages')}</span>
              </div>
            )}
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
            const showFirstRunOnboarding =
              threadRootId === null && !messages.some((m) => m.authorType !== 'system') && !hasReadyAgent;
            if (!liveAgents.length && (timelineItems.length === 0 || showFirstRunOnboarding)) {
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
                    <TahoeButton
                      variant="primary"
                      size="default"
                      leadingIcon={<Link2 className="h-3.5 w-3.5" />}
                      onClick={onOpenConnectModal}
                      className="mt-5"
                    >
                      {t('emptyConnectButton')}
                    </TahoeButton>
                  )}
                </div>
              );
            }
            return timelineItems.map((item) => {
              if (item.kind === 'delegation_group') {
                const workerCount = item.group.workerSummaries.length || 1;
                const firstWorker = item.group.workerSummaries[0]?.agentName ?? null;
                const duration = formatDurationCompact(item.group.startedAt, item.group.endedAt);
                return (
                  <div
                    key={item.group.id}
                    className="flex items-center gap-2 py-0.5 text-[11px] text-[var(--ag-text-muted)]"
                  >
                    <div className="h-px flex-1 bg-[var(--ag-border)]" />
                    <button
                      type="button"
                      onClick={() => {
                        if (workerCount === 1 && firstWorker && onOpenAgentTab) {
                          onOpenAgentTab(firstWorker, 'center-tab');
                        } else {
                          setSubsessionDrawer({
                            groupId: item.group.id,
                            workerName: firstWorker,
                            scope: 'group',
                          });
                        }
                      }}
                      className="ukihashi-press inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <span className="tabular-nums">
                        {t(workerCount === 1 ? 'delegationPillSingle' : 'delegationPillPlural', {
                          count: workerCount,
                        })}
                      </span>
                      {duration && (
                        <span className="font-mono text-[10px] text-[var(--ag-text-muted)]">
                          · {duration}
                        </span>
                      )}
                      <ChevronRight className="h-3 w-3 opacity-70" />
                    </button>
                    <div className="h-px flex-1 bg-[var(--ag-border)]" />
                  </div>
                );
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

                if (item.failures) return item === composerNotice ? null : renderNotice(item);
                const isHandoffSwitch = msg.metadata?.noticeType === 'handoff_switch';
                const summary = compactSystemText(msg.body, t);

                return (
                  <div
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    className={`flex items-center gap-2 py-0.5 text-[11px] ${
                      isHandoffSwitch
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
                    <div className="h-px flex-1 bg-[var(--ag-border)]" />
                  </div>
                );
              }

              const isUser = msg.authorType === 'user';
              const threadCount = Math.max(
                threads.replies.get(msg.id) ?? 0,
                replyCountsByMessageId?.[msg.id] ?? 0
              );
              const badgeColor = isUser
                ? 'var(--ag-accent)'
                : agentColorMap.get(msg.author.toLowerCase()) || '#737373';
              const timeText = formatTime(msg.createdAt, {
                hour: '2-digit',
                minute: '2-digit',
              });
              const isFreshMsg = msg.id > initialMaxMsgIdRef.current;
              const authorAgent = isUser
                ? undefined
                : agentByNameLower.get(msg.author.toLowerCase());
              const replyRefLabel =
                msg.replyTo !== null && threads.rootById.has(msg.replyTo)
                  ? messageLabel(msg.replyTo)
                  : null;
              const quotedMsg = msg.replyTo !== null ? messageById.get(msg.replyTo) : undefined;
              const replyQuote = quotedMsg
                ? {
                    author: quotedMsg.authorType === 'user' ? t('scrollRailYou') : quotedMsg.author,
                    snippet: extractMessageSnippet(quotedMsg, 56, locale),
                  }
                : null;

              return (
                <ChatMessageRow
                  key={msg.id}
                  msg={msg}
                  roomId={roomId ?? null}
                  roomStatus={room?.status}
                  roomMode={room?.mode}
                  leadAgentName={leadAgent?.name ?? null}
                  authorAgent={authorAgent}
                  badgeColor={badgeColor}
                  timeText={timeText}
                  msgLabelText={messageLabel(msg.id)}
                  replyRefLabel={replyRefLabel}
                  replyQuote={replyQuote}
                  threadCount={threadCount}
                  inThreadView={threadRootId !== null}
                  isPureLeadMode={isPureLeadMode}
                  isFreshMsg={isFreshMsg}
                  isHighlighted={highlightedMsgId === msg.id}
                  isNativeTakeoverActive={Boolean(nativeTakeover?.active)}
                  hasWorkspacePath={hasWorkspacePath}
                  resolvedDark={resolvedDark}
                  locale={locale}
                  markdownComponents={markdownComponents}
                  onOpenThread={openThread}
                  onJumpToReply={jumpToMessage}
                  onReply={handleReplyToMessage}
                  onZoomImage={handlePreviewMedia}
                  onOpenFile={onOpenFile}
                  onResolveDecisionGate={onResolveDecisionGate}
                />
              );
            });
          })()}

          {!concurrent.length && liveRows}
          </div>
        </div>

        <ChatScrollRail
          scrollContainerRef={scrollRef}
          messages={railMessages}
          messageNumbers={messageNumbers}
          hasMoreMessages={false}
          onJumpToMessage={jumpToMessage}
          onLoadOlderMessages={handleLoadOlderMessages}
        />

        {showScrollTop && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center">
            <button
              type="button"
              aria-label={t('scrollToTop')}
              title={t('scrollToTop')}
              onClick={() => scrollToTop('smooth')}
              className="ukihashi-popover ukihashi-floating ukihashi-press pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </div>
        )}

        {showJumpPill && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
            <button
              type="button"
              aria-label={t('scrollToBottom')}
              title={t('scrollToBottom')}
              onClick={() => scrollToBottom('smooth')}
              className={`ukihashi-popover ukihashi-floating ukihashi-press pointer-events-auto inline-flex h-8 items-center justify-center gap-1 rounded-full text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] ${
                unseenCount > 0 ? 'px-2.5 text-xs font-medium text-[var(--ag-text)]' : 'w-8'
              }`}
            >
              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.9} />
              {unseenCount > 0 && (
                <span className="rounded-full bg-[var(--ag-primary-bg)] px-1.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--ag-primary-text)]">
                  {unseenCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* T3 Code Pinned Bottom Composer Stack with gentle scroll fade + BranchToolbar */}
      <div
        data-chat-composer-stack=""
        className="relative shrink-0 bg-[var(--ag-canvas)] px-5 pb-3 pt-1"
      >
        {/* Whisper-soft gradient fade so scrolling messages glide smoothly into the composer */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-full h-7 bg-gradient-to-t from-[var(--ag-canvas)] to-transparent"
        />

        <div className="mx-auto w-full max-w-[48rem]">
          {settledApproval && !topApproval && (
            <Collapsible open={settledApproval.open} className="mb-1.5">
              <div
                role="status"
                className="flex h-7 items-center gap-1.5 rounded-xl bg-[var(--ag-subtle)] px-3 text-[11.5px] text-[var(--ag-text-secondary)]"
              >
                {settledApproval.decision === 'approved' ? (
                  <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <X className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                )}
                <span className="truncate font-medium text-[var(--ag-text)]">
                  {t(
                    settledApproval.decision === 'approved'
                      ? 'approvalSettledApproved'
                      : 'approvalSettledRejected',
                    { name: settledApproval.agentName }
                  )}
                </span>
              </div>
            </Collapsible>
          )}
          {settledGate && !isDockedDecisionGateActive && (
            <Collapsible open={settledGate.open} className="mb-1.5">
              <div
                role="status"
                className="flex h-7 items-center gap-1.5 rounded-xl bg-[var(--ag-subtle)] px-3 text-[11.5px] text-[var(--ag-text-secondary)]"
              >
                {settledGate.rejected ? (
                  <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                ) : (
                  <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-emerald-500" />
                )}
                <span className="truncate font-medium text-[var(--ag-text)]">
                  {settledGate.rejected
                    ? t('gateRejected')
                    : t('gateDecided', { label: settledGate.label || t('gateAnsweredFallback') })}
                </span>
              </div>
            </Collapsible>
          )}
          {(topApproval || attentionAlerts.length > 0) && (
            <div className="-mx-1 mb-1.5 max-h-[38vh] space-y-1.5 overflow-y-auto overscroll-contain px-1 py-0.5">
              {topApproval && (
                <ComposerAlert
                  key={topApproval.id}
                  agent={agents.find((agent) => agent.id === topApproval.agentId)}
                  name={topApproval.agentName}
                  dark={resolvedDark}
                  title={t(topApproval.actionType === 'acp_tool' ? 'nativeApprovalRequest' : 'approvalRequestExec', { name: topApproval.agentName })}
                  meta={
                    <>
                      {topApproval.actionType !== 'acp_tool' && <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        topApproval.riskLevel === 'high' || topApproval.riskLevel === 'critical'
                          ? 'border-red-500/30 text-red-600 dark:text-red-400'
                          : 'border-[var(--ag-border)] text-[var(--ag-text-secondary)]'
                      }`}>
                        {topApproval.riskLevel}
                      </span>}
                      {pendingApprovals.length > 1 && (
                        <span className="shrink-0 rounded-full bg-[var(--ag-active)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-secondary)]">
                          +{pendingApprovals.length - 1}
                        </span>
                      )}
                    </>
                  }
                  actions={
                    <>
                      <TahoeButton
                        variant="primary"
                        size="compact"
                        loading={
                          submittingApproval?.id === topApproval.id &&
                          submittingApproval.decision === 'approved'
                        }
                        disabled={Boolean(submittingApproval)}
                        onClick={() => void handleQuickApprovalAction(topApproval, 'approved')}
                      >
                        {t('approvalApproveExec')}
                      </TahoeButton>
                      <TahoeButton
                        variant="ghost"
                        size="compact"
                        loading={
                          submittingApproval?.id === topApproval.id &&
                          submittingApproval.decision === 'rejected'
                        }
                        disabled={Boolean(submittingApproval)}
                        onClick={() => void handleQuickApprovalAction(topApproval, 'rejected')}
                        className="hover:bg-red-500/10 hover:text-red-500"
                      >
                        {t('approvalReject')}
                      </TahoeButton>
                      <TahoeButton
                        variant="ghost"
                        size="compact"
                        disabled={Boolean(submittingApproval)}
                        onClick={() => onJumpToApprovals(topApproval.agentId)}
                        className="px-2 text-[var(--ag-text-muted)]"
                      >
                        {t('commonDetails')}
                      </TahoeButton>
                    </>
                  }
                >
                  <pre className="mt-1.5 max-h-16 overflow-y-auto whitespace-pre-wrap pl-5 font-mono text-[11.5px] leading-snug text-[var(--ag-text-secondary)] [overflow-wrap:anywhere]">
                    {topApproval.command}
                  </pre>
                </ComposerAlert>
              )}
              {attentionAlerts.map((act, alertIdx) => {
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
                const usePrimaryAlertBtn =
                  !topApproval && !isDockedDecisionGateActive && alertIdx === 0;

                return (
                  <ComposerAlert
                    key={`${act.roomId}:${act.agentId}`}
                    agent={ag}
                    name={act.agentName}
                    dark={resolvedDark}
                    isChoice={isChoice}
                    title={titleText}
                    meta={
                      <LiveElapsedTimer
                        since={act.updatedAt}
                        className="shrink-0 text-[10.5px] text-[var(--ag-text-muted)]"
                      />
                    }
                    actions={
                      <>
                        {onFocusNativeApp && (
                          <TahoeButton
                            variant={usePrimaryAlertBtn ? 'primary' : 'secondary'}
                            size="compact"
                            leadingIcon={<ExternalLink className="h-3 w-3" />}
                            onClick={() => void onFocusNativeApp(act.agentId)}
                          >
                            {actionText}
                          </TahoeButton>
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
                      </>
                    }
                  >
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
                  </ComposerAlert>
                );
              })}
            </div>
          )}

          {room?.status === 'stopped' && (
            <div className="ukihashi-banner-in mb-1.5 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
              <span className="flex items-center gap-2 font-medium text-[var(--ag-text)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                {t('bannerRoomStopped')}
              </span>
              {onContinueRoom && (
                <button
                  type="button"
                  onClick={() => void onContinueRoom('resume')}
                  className="inline-flex h-6 items-center rounded-md px-2.5 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  {t('bannerResumeRelay')}
                </button>
              )}
            </div>
          )}

          {(() => {
            if (composerNotice) return <div className="mb-1.5 px-2.5">{renderNotice(composerNotice, true)}</div>;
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
                  className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 px-2.5 text-[11px] text-[var(--ag-text-secondary)]"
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
                        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)] disabled:opacity-50"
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
                        ? (res) => handleResolveDockedGate(targetMsg.id, focusGate, res)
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
                  className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 px-2.5 text-[11px] text-[var(--ag-text-secondary)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ag-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                    <span className="truncate">{visibleBannerText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => jumpToMessage(banner.targetMsgId)}
                    className="inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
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
                <div className="ukihashi-banner-in mb-1.5 flex h-8 items-center justify-between gap-2 px-2.5 text-[11px] text-[var(--ag-text-secondary)]">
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
                            className="inline-flex h-6 items-center rounded-md px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                          >
                            {t('bannerConfirmContinue')}
                          </button>
                        </>
                      )}
                      {banner.gateReason === 'turn_limit' && (
                        <button
                          type="button"
                          onClick={() => void onContinueRoom('extend_10')}
                          className="inline-flex h-6 items-center rounded-md px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                        >
                          {t('bannerExtend10Turns')}
                        </button>
                      )}
                      {banner.gateReason !== 'need_user' && banner.gateReason !== 'turn_limit' && (
                        <button
                          type="button"
                          onClick={() => void onContinueRoom('resume')}
                          className="inline-flex h-6 items-center rounded-md px-2.5 font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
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
              <div className="ukihashi-banner-in mb-1.5 flex h-7 items-center justify-between gap-2 px-2.5 text-[11px] text-[var(--ag-text-secondary)]">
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
              agentMenu={agentMenu}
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
            onPreviewImage={handlePreviewMedia}
            demoteSend={Boolean(topApproval) || attentionAlerts.length > 0 || isDockedDecisionGateActive}
            action={
              <>
                {recipient && supportsCodexSelection(recipient) && (
                  <CodexModelPicker
                    key={recipient.id}
                    agent={recipient}
                    override={selection}
                    onChange={(v) => setOverride(v ? { ...v, agentId: recipient.id } : undefined)}
                  />
                )}
                {recipient && <NativeAccessPicker key={`access-${recipient.id}`} agent={recipient} />}
                {recipient && supportsApiModelSelection(recipient) && (
                  <ApiModelPicker
                    key={recipient.id}
                    agent={recipient}
                    apiDefaults={apiDefaults}
                    onSaveModel={
                      onQuickSaveAgentModel
                        ? (model) => onQuickSaveAgentModel(recipient, { model })
                        : undefined
                    }
                  />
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
          onZoomImage={handlePreviewMedia}
          onStopAgent={onStopAgent}
          onResolveDecisionGate={onResolveDecisionGate}
          composerState={{ drafts, setDrafts, attachmentsByRoom, setAttachmentsByRoom, attachmentPreviews, setAttachmentPreviews }}
          activeWorkbenchDrag={activeWorkbenchDrag}
          onSendDirectToWorker={async (workerName, text, attachments) => {
            await onSendMessage(`@${workerName} ${text}`, null, attachments);
          }}
        />
      )}
      {lightboxImage && (
        <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
      )}
    </section>
  );
});
