import { TurnChangesCard } from './TurnChangesCard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpLeft, Check, Copy } from 'lucide-react';
import type {
  AgentProfile,
  DeliverablePayload,
  Message,
  MessageAttachment,
  Room,
  SendShortcut,
} from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { AgentAvatar } from './AgentAvatar';
import { DeliverableCard } from './DecisionGateCard';
import { linkifyMarkdownFileRefs } from './FileTypeIcons';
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
import { StableLabel } from './StableLabel';
import { useComposerAttachments } from './useComposerAttachments';

const REMARK_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [
  [remarkGfm, { singleTilde: false }],
];

const PREVIEWABLE_FILE_RE =
  /^(?:\.?\.?\/|~\/)?[a-zA-Z0-9_.@\-/]+?\.(?:md|mdx|markdown|ts|tsx|js|jsx|mjs|cjs|json|jsonc|yaml|yml|toml|css|scss|less|html|vue|svelte|py|go|rs|java|kt|swift|c|cpp|h|hpp|sh|zsh|bash|sql|txt|log|env|xml|csv|png|jpe?g|gif|webp|svg|avif|bmp|ico|mp4|mov|webm|m4v|ogv|mp3|wav|m4a|aac|ogg|flac|pdf)(?::\d+(?::\d+)?)?(?:#L\d+(?:-L?\d+)?)?$/i;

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

const ThreadCodePre: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children, ...props }) => {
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
        className="ukihashi-btn-tertiary ukihashi-press absolute right-2 top-2 inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:text-[var(--ag-text)] group-hover/code:opacity-100"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
        <StableLabel labels={[t('commonCopy'), t('commonCopied')]} index={copied ? 1 : 0} />
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
};

export interface ThreadPaneProps {
  room: Room;
  rootMessageId: number;
  messages: Message[];
  agents: AgentProfile[];
  resolvedDark?: boolean;
  sendShortcut?: SendShortcut;
  onSendReply: (body: string, replyTo: number, attachments?: MessageAttachment[]) => Promise<void>;
  onOpenFile?: (filePath: string, name?: string) => void;
  onJumpToMainMessage?: (messageId: number) => void;
  onNotifyError?: (message: string) => void;
}

export const ThreadPane: React.FC<ThreadPaneProps> = ({
  room,
  rootMessageId,
  messages,
  agents,
  resolvedDark = false,
  sendShortcut = 'enter',
  onSendReply,
  onOpenFile,
  onJumpToMainMessage,
  onNotifyError,
}) => {
  const { t, formatTime } = useT(chatMessages);
  const [fetchedThread, setFetchedThread] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [localLightbox, setLocalLightbox] = useState<LightboxImage | null>(null);
  const [attachmentsMap, setAttachmentsMap] = useState<Record<string, MessageAttachment[]>>({});
  const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({});
  const threadKey = `${room.id}:thread:${rootMessageId}`;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;
  const hasWorkspacePath = Boolean(room.repoPath || room.scratchPath);

  const {
    uploading,
    handlePickFiles,
    handleDropFiles,
    handleRemoveAttachment,
    clearAttachmentPreviews,
    caption,
  } = useComposerAttachments(room.id, threadKey, setAttachmentsMap, setAttachmentPreviews, onNotifyError);

  const pendingAttachments = attachmentsMap[threadKey] ?? [];

  // Hydrate full thread history from SQLite so older paginated messages are included
  useEffect(() => {
    let cancelled = false;
    setFetchedThread([]);
    if (typeof window !== 'undefined' && typeof window.ukihashi?.getThreadMessages === 'function') {
      void window.ukihashi
        .getThreadMessages(room.id, rootMessageId)
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setFetchedThread(rows);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [room.id, rootMessageId]);

  // Merge fetched history + live snapshot messages to build complete chronological thread
  const threadMessages = useMemo(() => {
    const byId = new Map<number, Message>();
    for (const m of fetchedThread) byId.set(m.id, m);
    for (const m of messages) byId.set(m.id, m);
    const all = Array.from(byId.values()).sort((a, b) => a.id - b.id);

    const rootById = new Map<number, number>();
    for (const m of all) {
      const root = (m.replyTo !== null ? rootById.get(m.replyTo) : undefined) ?? m.id;
      rootById.set(m.id, root);
    }

    const effectiveRoot = rootById.get(rootMessageId) ?? rootMessageId;
    return all.filter((m) => m.id === effectiveRoot || rootById.get(m.id) === effectiveRoot);
  }, [fetchedThread, messages, rootMessageId]);

  const rootMessage = threadMessages.find((m) => m.id === rootMessageId) ?? threadMessages[0] ?? null;
  const replies = useMemo(
    () => (rootMessage ? threadMessages.filter((m) => m.id !== rootMessage.id) : []),
    [threadMessages, rootMessage]
  );

  const agentByNameLower = useMemo(
    () => new Map(agents.map((a) => [a.name.trim().toLowerCase(), a])),
    [agents]
  );

  const handlePreviewMedia = useCallback((img: LightboxImage) => {
    const targetPath = img.path || img.dataUrl;
    if (onOpenFileRef.current && targetPath) {
      onOpenFileRef.current(targetPath, img.name);
      return;
    }
    setLocalLightbox(img);
  }, []);

  const markdownComponents = useMemo<React.ComponentProps<typeof ReactMarkdown>['components']>(
    () => ({
      pre: ThreadCodePre,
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
        const raw = extractText(children);
        const isBlock = Boolean(className) || raw.includes('\n');
        const canResolvePath = hasWorkspacePath || raw.startsWith('/') || raw.startsWith('~/');
        if (!isBlock && onOpenFileRef.current && canResolvePath && isClickableFile(raw)) {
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
    [handlePreviewMedia, hasWorkspacePath, t]
  );

  const handleSend = async () => {
    const body = caption(draft.trim(), pendingAttachments);
    if (!body || sending) return;
    setSending(true);
    try {
      await onSendReply(
        body,
        rootMessage?.id ?? rootMessageId,
        pendingAttachments.length > 0 ? pendingAttachments : undefined
      );
      setDraft('');
      if (pendingAttachments.length > 0) {
        setAttachmentsMap((prev) => ({ ...prev, [threadKey]: [] }));
        clearAttachmentPreviews(pendingAttachments.map((a) => a.id));
      }
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      });
    } catch (err) {
      onNotifyError?.((err as Error).message || t('sendMessageFailed'));
    } finally {
      setSending(false);
    }
  };

  const renderMessageBody = (msg: Message, isRoot = false) => {
    const isUser = msg.authorType === 'user';
    const profile = !isUser ? agentByNameLower.get(msg.author.trim().toLowerCase()) : undefined;
    const deliverable = msg.metadata?.deliverable as DeliverablePayload | undefined;
    const attachments = getMessageDisplayAttachments(
      msg,
      !isUser && deliverable ? deliverable.filesModified : undefined
    );
    const hideAutoCaption = attachments.some((a) => a.explicit) && isAutoAttachmentCaption(msg.body);
    const timeText = formatTime(msg.createdAt, { hour: '2-digit', minute: '2-digit' });

    return (
      <article
        key={msg.id}
        className={
          isRoot
            ? 'rounded-xl bg-[var(--ag-subtle)] px-3 py-2.5'
            : 'group'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isUser ? (
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--ag-active)] text-[10.5px] font-semibold text-[var(--ag-text)]">
                {t('scrollRailYou').slice(0, 1)}
              </span>
            ) : (
              <AgentAvatar
                name={msg.author}
                provider={profile?.provider}
                command={profile?.command}
                color={profile?.color}
                size={20}
                dark={resolvedDark}
              />
            )}
            <span className="truncate text-[12.5px] font-semibold text-[var(--ag-text)]">
              {isUser ? t('scrollRailYou') : msg.author}
            </span>
            {isRoot && (
              <span className="rounded bg-[var(--ag-canvas)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-muted)]">
                {t('threadRootBadge')}
              </span>
            )}
          </div>
          {onJumpToMainMessage ? (
            <button
              type="button"
              onClick={() => onJumpToMainMessage(msg.id)}
              title={t('threadLocateInMain')}
              className="shrink-0 rounded px-1 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {timeText}
            </button>
          ) : (
            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
              {timeText}
            </span>
          )}
        </div>

        <div className="mt-1.5 pl-7 text-[13px] leading-[1.68] text-[var(--ag-text)]">
          {deliverable ? (
            <DeliverableCard deliverable={deliverable} onOpenFile={onOpenFile} />
          ) : !hideAutoCaption ? (
            <div className="prose-ukihashi">
              <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={markdownComponents}>
                {linkifyMarkdownFileRefs(msg.body, hasWorkspacePath)}
              </ReactMarkdown>
            </div>
          ) : null}
          {msg.metadata?.turnChanges ? <TurnChangesCard message={msg} key={msg.id}/> : null}
          <MessageAttachmentsStrip
            roomId={room.id}
            message={msg}
            items={attachments}
            align="left"
            className={hideAutoCaption ? '' : 'mt-2'}
            onZoomImage={handlePreviewMedia}
            onOpenFile={onOpenFile}
          />
        </div>
      </article>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--ag-canvas)]">
      {/* Quiet compact context strip */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] px-3 text-xs">
        <span className="font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
          {t(replies.length === 1 ? 'replyCountSingle' : 'replyCountPlural', {
            count: replies.length,
          })}
        </span>
        {onJumpToMainMessage && rootMessage && (
          <button
            type="button"
            onClick={() => onJumpToMainMessage(rootMessage.id)}
            className="ukihashi-btn-ghost inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
          >
            <ArrowUpLeft className="h-3 w-3" />
            <span>{t('threadLocateInMain')}</span>
          </button>
        )}
      </div>

      {/* Thread messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5">
        {rootMessage && renderMessageBody(rootMessage, true)}

        {replies.length > 0 ? (
          <div className="space-y-4">
            {replies.map((reply) => renderMessageBody(reply, false))}
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-[var(--ag-text-muted)]">
            {t('threadEmptyReplies')}
          </div>
        )}
      </div>

      {/* Compact bottom thread reply composer */}
      <div className="shrink-0 bg-[var(--ag-canvas)] px-3 pb-3 pt-1">
        <MessageComposer
          inputRef={inputRef}
          agents={agents}
          resolvedDark={resolvedDark}
          draft={draft}
          onDraftChange={setDraft}
          onSend={() => void handleSend()}
          sendShortcut={sendShortcut}
          sending={sending}
          uploading={uploading}
          disabled={room.status === 'stopped'}
          placeholder={t('threadComposerPlaceholder')}
          attachments={pendingAttachments}
          attachmentPreviews={attachmentPreviews}
          onPickFiles={() => void handlePickFiles()}
          onDropFiles={(files) => void handleDropFiles(files)}
          onRemoveAttachment={handleRemoveAttachment}
          onPreviewImage={handlePreviewMedia}
        />
      </div>

      {localLightbox && (
        <ImageLightbox image={localLightbox} onClose={() => setLocalLightbox(null)} />
      )}
    </div>
  );
};
