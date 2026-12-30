import { WorkspaceActions } from './Workspace';
import { workspaceMessages } from '../i18n/messages/workspace';
import { useDictation } from './useDictation';
import { useContext, useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  Hash,
  Image as ImageIcon,
  LoaderCircle,
  Mic,
  Paperclip,
  X,
} from 'lucide-react';
import type { AgentProfile, MessageAttachment, SendShortcut } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { AgentAvatar } from './AgentAvatar';
import { OrbitalSpinner } from './MotionPrimitives';
import { FileTypeBadge, ImageLightbox, type LightboxImage } from './MessageMedia';
import { FluidHoverList } from './TahoePrimitives';
import { findMentionRange, insertMention, isSendShortcut, type MentionRange } from '../utils/composer';
import { useImeGuard } from '../utils/ime';
import {
  hasInternalWorkbenchDrag,
  parseDragPayload,
  type DraggedWorkbenchPayload,
} from '../utils/workbench';

const TOOL_BUTTON = 'ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--ag-focus-ring)] disabled:opacity-40';

const MENU_ITEM = 'flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-[var(--ag-text)] hover:bg-[var(--ag-hover)] focus-visible:bg-[var(--ag-hover)] focus-visible:outline-none disabled:opacity-40';

function ComposerAddMenu({ disabled, uploading, onPickFiles, onMention, onReference, onOpen, agentMenu }: {
  agentMenu?: (close: () => void) => ReactNode;
  disabled: boolean;
  uploading?: boolean;
  onPickFiles?: () => void;
  onMention?: () => void;
  onReference: (text: string) => void;
  onOpen: () => void;
}) {
  const { t } = useT(chatMessages);
  const { t: label } = useT(workspaceMessages);
  const actions = useContext(WorkspaceActions);
  const [page, setPage] = useState<'main' | 'tasks' | 'agent' | null>(null);
  const pageLabel = page === 'tasks' ? label('taskRef') : page === 'agent' ? t('composerAgentSettings') : t('composerAdd');
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (disabled) setPage(null);
    else if (page) popup.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
  }, [page, disabled]);
  if (!onPickFiles && !onMention && !actions?.tasks.length && !agentMenu) return null;
  return (
    <div onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPage(null);
    }}>
      <button ref={trigger} type="button" disabled={disabled} aria-label={t('composerAdd')}
        title={t('composerAdd')} aria-expanded={!!page} aria-controls={page ? id : undefined}
        className={`${TOOL_BUTTON} rounded-full aria-expanded:bg-[var(--ag-active)]`}
        onClick={() => { onOpen(); setPage(page ? null : 'main'); }}>
        <Plus size={18} />
      </button>
      {page && (
        <div id={id} ref={popup} role="group" aria-label={pageLabel}
          className="ukihashi-popover ukihashi-floating absolute bottom-full left-0 z-30 mb-2 max-h-[min(15rem,40vh)] w-56 max-w-full overflow-y-auto rounded-xl p-1"
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setPage(null);
              trigger.current?.focus();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
            }
          }}>
          {page === 'main' ? <>
            {onPickFiles && (
              <button type="button" disabled={uploading} className={MENU_ITEM} onClick={() => { setPage(null); onPickFiles(); }}>
                <Paperclip size={15} />{t('composerAttachAria')}
              </button>
            )}
            {onMention && (
              <button type="button" className={MENU_ITEM} onClick={() => { setPage(null); onMention(); }}>
                <AtSign size={15} />{t('composerMentionButtonAria')}
              </button>
            )}
            {!!actions?.tasks.length && (
              <button type="button" className={MENU_ITEM} onClick={() => setPage('tasks')}>
                <Hash size={15} />{label('taskRef')}<ChevronRight size={14} className="ml-auto text-[var(--ag-text-muted)]" />
              </button>
            )}
            {agentMenu && (
              <button type="button" className={MENU_ITEM} onClick={() => setPage('agent')}>
                <SlidersHorizontal size={15} />{t('composerAgentSettings')}<ChevronRight size={14} className="ml-auto text-[var(--ag-text-muted)]" />
              </button>
            )}
          </> : <>
            <button type="button" className={MENU_ITEM} onClick={() => setPage('main')}>
              <ChevronLeft size={15} />{pageLabel}
            </button>
            {page === 'agent' ? agentMenu?.(() => setPage(null)) : actions?.tasks.map(task => (
              <button key={task.id} type="button" className={MENU_ITEM} title={task.title}
                onClick={() => { setPage(null); onReference('#' + actions.codes.get(task.id) + '「' + task.title + '」 '); }}>
                <span className="shrink-0 text-xs text-[var(--ag-text-muted)]">{actions.codes.get(task.id)}</span>
                <span className="truncate">{task.title}</span>
              </button>
            ))}
          </>}
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface MessageComposerProps {
  inputRef: RefObject<HTMLTextAreaElement>;
  agents: AgentProfile[];
  resolvedDark?: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sendShortcut?: SendShortcut;
  sending: boolean;
  uploading?: boolean;
  disabled?: boolean;
  placeholder?: string;
  replyLabel?: string;
  onCancelReply?: () => void;
  attachments?: MessageAttachment[];
  attachmentPreviews?: Record<string, string>;
  onPickFiles?: () => void;
  onDropFiles?: (files: File[]) => void;
  onDropWorkspaceFile?: (payload: DraggedWorkbenchPayload) => void;
  activeWorkbenchDrag?: DraggedWorkbenchPayload | null;
  onRemoveAttachment?: (attachmentId: string) => void;
  onPreviewImage?: (image: LightboxImage) => void;
  demoteSend?: boolean;
  action?: ReactNode;
  agentMenu?: (close: () => void) => ReactNode;
}

export function MessageComposer({
  inputRef,
  agents,
  resolvedDark = false,
  draft,
  onDraftChange,
  onSend,
  sendShortcut = 'enter',
  sending,
  uploading = false,
  disabled = false,
  placeholder,
  replyLabel,
  onCancelReply,
  attachments = [],
  attachmentPreviews = {},
  onPickFiles,
  onDropFiles,
  onDropWorkspaceFile,
  activeWorkbenchDrag = null,
  onRemoveAttachment,
  onPreviewImage,
  demoteSend = false,
  action,
  agentMenu,
}: MessageComposerProps) {
  const { t } = useT(chatMessages);
  const resolvedPlaceholder = placeholder ?? t('composerPlaceholderDefault');
  const menuId = useId();
  const [mention, setMention] = useState<MentionRange | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [mentionKeyboardDriven, setMentionKeyboardDriven] = useState(false);
  const [dismissedVoiceError, setDismissedVoiceError] = useState<string | null>(null);
  const [localPreviewImage, setLocalPreviewImage] = useState<LightboxImage | null>(null);
  const [dragMode, setDragMode] = useState<'none' | 'external' | 'workspace'>('none');
  const activeOption = useRef<HTMLButtonElement>(null);
  const { compositionProps, isImeEvent } = useImeGuard();

  useEffect(() => {
    if (!activeWorkbenchDrag && dragMode === 'workspace') {
      setDragMode('none');
    }
  }, [activeWorkbenchDrag, dragMode]);

  const query = mention?.query.toLowerCase() ?? '';
  const mentionFinished = /\s$/.test(query) && agents.some((agent) => agent.name.toLowerCase() === query.trimEnd());
  const candidates = mention && !mentionFinished
    ? agents.filter((agent) => agent.name.toLowerCase().includes(query))
    : [];
  const activeIndex = Math.min(highlight, candidates.length - 1);
  const active = candidates[activeIndex];
  const popupOpen = Boolean(active) && !disabled;
  const voice = useDictation(inputRef, disabled, value => {
    setMention(null);
    onDraftChange(value);
  });
  useEffect(() => {
    if (!voice.error) setDismissedVoiceError(null);
  }, [voice.error]);
  const visibleVoiceError = voice.error && voice.error !== dismissedVoiceError ? voice.error : '';
  const dictating = voice.phase !== 'idle';
  const canSend = !dictating && !disabled && !sending && !uploading && (Boolean(draft.trim()) || attachments.length > 0);
  const shortcut = sendShortcut === 'cmd_enter'
    ? (typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘↵' : 'Ctrl↵')
    : '↵';

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: 'nearest' });
  }, [active?.id]);

  const updateMention = (input: HTMLTextAreaElement) => {
    setMention(findMentionRange(input.value, input.selectionStart, input.selectionEnd));
    setHighlight(0);
    setMentionKeyboardDriven(false);
  };

  const chooseMention = (name: string) => {
    if (!mention) return;
    const next = insertMention(draft, mention, name);
    onDraftChange(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const toggleMentionMenu = () => {
    const input = inputRef.current;
    if (!input) return;
    const { selectionStart: start, selectionEnd: end } = input;
    if (popupOpen) {
      setMention(null);
    } else {
      const range = findMentionRange(draft, start, end);
      const hasCandidates = range && agents.some((agent) => agent.name.toLowerCase().includes(range.query.toLowerCase()));
      setMention(hasCandidates ? range : { start, end, query: '' });
      setHighlight(0);
    }
    input.focus({ preventScroll: true });
  };

  const openAttachmentPreview = (img: LightboxImage) => {
    if (onPreviewImage) onPreviewImage(img);
    else setLocalPreviewImage(img);
  };

  const submit = () => {
    if (!canSend) return;
    setMention(null);
    onSend();
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (disabled || !onDropFiles) return;
    const items = Array.from(event.clipboardData?.items ?? []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      event.preventDefault();
      onDropFiles(files);
    }
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (
      onDropWorkspaceFile &&
      hasInternalWorkbenchDrag(event.dataTransfer) &&
      (!activeWorkbenchDrag || Boolean(activeWorkbenchDrag.path))
    ) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'copy';
      if (dragMode !== 'workspace') setDragMode('workspace');
      return;
    }
    if (onDropFiles && event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (dragMode !== 'external') setDragMode('external');
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragMode('none');
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (onDropWorkspaceFile && hasInternalWorkbenchDrag(event.dataTransfer)) {
      const payload = parseDragPayload(event.dataTransfer, activeWorkbenchDrag);
      if (payload?.path) {
        event.preventDefault();
        event.stopPropagation();
        setDragMode('none');
        onDropWorkspaceFile(payload);
        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
        return;
      }
    }
    event.preventDefault();
    setDragMode('none');
    if (!onDropFiles) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      onDropFiles(files);
    }
  };

  return (
    <div
      data-drop-zone="composer"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`ukihashi-composer relative rounded-2xl px-3.5 py-2.5 ${
        dragMode !== 'none'
          ? 'ring-2 ring-[var(--ag-accent)]'
          : ''
      }`}
    >
      {dragMode === 'workspace' && (
        <div className="pointer-events-none absolute inset-x-0 -top-8 z-20 flex justify-center">
          <span className="ukihashi-floating inline-flex items-center gap-1.5 rounded-full bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] shadow-md">
            <AtSign className="h-3 w-3" />
            {t('composerDropFileRef', {
              name: activeWorkbenchDrag?.name ?? t('composerFilePathFallback'),
            })}
          </span>
        </div>
      )}
      {dragMode === 'external' && (
        <div className="ukihashi-popover pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-2xl bg-[var(--ag-elevated)] text-xs font-medium text-[var(--ag-accent)] opacity-95 backdrop-blur-[2px]">
          <Paperclip className="h-4 w-4" />
          <span>{t('composerDropExternalOverlay')}</span>
        </div>
      )}
      {popupOpen && (
        <div
          id={menuId}
          role="listbox"
          aria-label={t('composerMentionListboxAria')}
          onMouseMove={() => {
            if (mentionKeyboardDriven) setMentionKeyboardDriven(false);
          }}
          className="ukihashi-popover ukihashi-floating absolute bottom-full left-0 z-30 mb-1.5 w-56 overflow-hidden rounded-xl p-1"
        >
          <div className="max-h-48 overflow-y-auto">
            <FluidHoverList
              activeId={active?.id ?? null}
              keyboardDriven={mentionKeyboardDriven}
              pillClassName="rounded-lg bg-[var(--ag-active)]"
            >
              {candidates.map((candidate, index) => {
                const isListening = candidate.status === 'listening';
                const isBusy = candidate.status === 'working' || candidate.status === 'thinking';
                const isErr = candidate.status === 'error';
                const statusDotClass = isListening
                  ? 'bg-emerald-500'
                  : isBusy
                    ? 'bg-[var(--ag-highlight-dot)]'
                    : isErr
                      ? 'bg-red-500'
                      : 'border border-[var(--ag-text-muted)] bg-transparent';
                return (
                  <button
                    key={candidate.id}
                    ref={index === activeIndex ? activeOption : null}
                    id={`${menuId}-${index}`}
                    data-fluid-item=""
                    data-fluid-id={candidate.id}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerEnter={() => {
                      if (!mentionKeyboardDriven) setHighlight(index);
                    }}
                    onMouseMove={() => {
                      if (mentionKeyboardDriven) setMentionKeyboardDriven(false);
                      if (index !== activeIndex) setHighlight(index);
                    }}
                    onClick={() => chooseMention(candidate.name)}
                    className="relative z-10 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--ag-text)]"
                  >
                    <AgentAvatar
                      name={candidate.name}
                      provider={candidate.provider}
                      command={candidate.command}
                      color={candidate.color}
                      size={18}
                      dark={resolvedDark}
                    />
                    <span className="min-w-0 flex-1 truncate">{candidate.name}</span>
                    {candidate.role === 'lead' && (
                      <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1 py-0.5 text-[9.5px] font-medium leading-none text-[var(--ag-text-muted)]">
                        {t('composerMentionLeadBadge')}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
                    />
                  </button>
                );
              })}
            </FluidHoverList>
          </div>
        </div>
      )}

      {replyLabel && (
        <div className="ukihashi-banner-in mb-1.5 flex min-w-0 items-center gap-2 border-b border-[var(--ag-border)] pb-1.5 text-xs text-[var(--ag-text-secondary)]">
          <span aria-hidden="true" className="h-3.5 w-[2px] shrink-0 rounded-full bg-[var(--ag-text-muted)]" />
          <span className="min-w-0 flex-1 truncate">{replyLabel}</span>
          {onCancelReply && (
            <button
              type="button"
              aria-label={t('composerCancelReplyAria')}
              onClick={() => {
                onCancelReply();
                inputRef.current?.focus({ preventScroll: true });
              }}
              className="ukihashi-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {(attachments.length > 0 || uploading) && (
        <div className="mb-2 flex items-center gap-2 overflow-x-auto py-0.5 ukihashi-no-scrollbar">
          {attachments.map((att) => {
            const previewUrl = attachmentPreviews[att.id];
            const canPreviewImage = att.kind === 'image' && Boolean(previewUrl);
            if (canPreviewImage) {
              return (
                <div
                  key={att.id}
                  title={att.path}
                  className="ukihashi-chip-in group/att relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--ag-subtle)] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                >
                  <button
                    type="button"
                    aria-label={t('composerPreviewAttachmentAria', { name: att.name })}
                    onClick={() =>
                      openAttachmentPreview({
                        dataUrl: previewUrl!,
                        name: att.name,
                        path: att.path,
                        sizeBytes: att.sizeBytes,
                      })
                    }
                    className="block h-full w-full cursor-zoom-in focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-[var(--ag-focus-ring)]"
                  >
                    <img
                      src={previewUrl}
                      alt={att.name}
                      className="block h-full w-full object-cover transition-transform duration-150 group-hover/att:scale-[1.04]"
                    />
                  </button>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.08] dark:ring-white/[0.12]"
                  />
                  {onRemoveAttachment && (
                    <button
                      type="button"
                      aria-label={t('composerRemoveAttachmentAria', { name: att.name })}
                      onClick={() => onRemoveAttachment(att.id)}
                      className="absolute right-1 top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white opacity-0 backdrop-blur-sm transition hover:bg-black/80 focus-visible:opacity-100 group-hover/att:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div
                key={att.id}
                title={att.path}
                className="ukihashi-chip-in group/att relative flex h-12 max-w-[240px] shrink-0 items-center gap-2 rounded-xl bg-[var(--ag-subtle)] px-2 py-1.5 text-xs text-[var(--ag-text)] shadow-[inset_0_0_0_1px_var(--ag-border)]"
              >
                {att.kind === 'image' ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] shadow-[inset_0_0_0_1px_var(--ag-border)]">
                    <ImageIcon className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <FileTypeBadge
                    nameOrPath={att.path || att.name}
                    kind={att.kind === 'folder' ? 'folder' : 'file'}
                    size="sm"
                  />
                )}
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate text-[12px] font-medium leading-tight text-[var(--ag-text)]">
                    {att.name}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] leading-tight text-[var(--ag-text-muted)]">
                    {att.kind === 'folder' ? t('composerFolderLabel') : formatBytes(att.sizeBytes)}
                  </div>
                </div>
                {onRemoveAttachment && (
                  <button
                    type="button"
                    aria-label={t('composerRemoveAttachmentAria', { name: att.name })}
                    onClick={() => onRemoveAttachment(att.id)}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {uploading && (
            <span className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--ag-subtle)] px-3 text-[11.5px] text-[var(--ag-text-muted)] shadow-[inset_0_0_0_1px_var(--ag-border)]">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              {t('composerProcessingAttachments')}
            </span>
          )}
        </div>
      )}

      <textarea
        ref={inputRef}
        rows={1}
        aria-label={t('composerTextareaAria')}
        aria-autocomplete="list"
        aria-controls={popupOpen ? menuId : undefined}
        aria-activedescendant={popupOpen ? `${menuId}-${activeIndex}` : undefined}
        disabled={disabled}
        value={draft}
        placeholder={
          dragMode === 'workspace'
            ? t('composerDropWorkspacePlaceholder')
            : dragMode === 'external'
              ? t('composerDropExternalPlaceholder')
              : resolvedPlaceholder
        }
        {...compositionProps}
        onPaste={handlePaste}
        onChange={(event) => {
          onDraftChange(event.currentTarget.value);
          updateMention(event.currentTarget);
        }}
        onClick={(event) => updateMention(event.currentTarget)}
        onKeyUp={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) && !isImeEvent(event)) {
            updateMention(event.currentTarget);
          }
        }}
        onKeyDown={(event) => {
          if (isImeEvent(event)) return;
          if (dictating && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            voice.cancel();
            return;
          }
          if (dictating && event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            if (voice.phase === 'recording') voice.finish();
            return;
          }
          const plainKey = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
          if (popupOpen && active && plainKey) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setMentionKeyboardDriven(true);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setHighlight((activeIndex + step + candidates.length) % candidates.length);
              return;
            }
            if (event.key === 'Tab' || event.key === 'Enter') {
              event.preventDefault();
              chooseMention(active.name);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setMention(null);
              return;
            }
          }
          if (isSendShortcut(event, sendShortcut)) {
            event.preventDefault();
            submit();
          }
        }}
        className="ukihashi-composer-input block w-full resize-none bg-transparent leading-[1.45] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] disabled:opacity-60"
      />

      {visibleVoiceError && (
        <div role="alert" className="my-1 flex items-center justify-between gap-2 text-xs text-red-500">
          <span className="min-w-0 flex-1">{visibleVoiceError}</span>
          <button
            type="button"
            aria-label={t('voiceErrorDismissAria')}
            onClick={() => setDismissedVoiceError(visibleVoiceError)}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {dictating && (
        <div className="mt-1 flex h-8 items-center gap-2 text-xs text-[var(--ag-text-secondary)]">
          <button type="button" aria-label={t('voiceCancel')} title={t('voiceCancel')} onClick={voice.cancel} className={TOOL_BUTTON}>
            <X size={16} />
          </button>
          {voice.phase === 'recording' ? (
            <>
              <span className="flex min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden" aria-hidden="true">
                {voice.levels.map((height, i) => <span key={i} className="w-0.5 rounded-full bg-current" style={{ height }} />)}
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
              <span className="tabular-nums">{Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, '0')}</span>
              <button type="button" title={t('voiceStop')} aria-label={t('voiceStop')} onClick={voice.finish}
                className="ukihashi-btn-primary ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
                <Check size={16} />
              </button>
            </>
          ) : (
            <span role="status" className="ml-auto flex items-center gap-2">
              <LoaderCircle size={14} className="animate-spin" />
              {t(voice.phase === 'starting' ? 'voiceWait' : 'voiceBusy')}
            </span>
          )}
        </div>
      )}
      <div className={dictating ? 'hidden' : 'mt-1 flex flex-wrap items-center justify-between gap-2'}>
        <div className="flex min-w-0 flex-wrap items-center gap-0.5">
          <ComposerAddMenu
            agentMenu={agentMenu}
            disabled={disabled}
            uploading={uploading}
            onPickFiles={onPickFiles}
            onOpen={() => setMention(null)}
            onMention={agents.length ? toggleMentionMenu : undefined}
            onReference={text => {
              const input = inputRef.current;
              if (!input) return;
              const start = input.selectionStart;
              onDraftChange(draft.slice(0, start) + text + draft.slice(input.selectionEnd));
              requestAnimationFrame(() => {
                input.focus({ preventScroll: true });
                input.setSelectionRange(start + text.length, start + text.length);
              });
            }}
          />
          {action}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {typeof window !== 'undefined' && window.ukihashi?.dictate && (
            <button type="button" className={TOOL_BUTTON} disabled={disabled || sending}
              title={t('voiceStart')} aria-label={t('voiceStart')}
              onMouseDown={event => event.preventDefault()}
              onClick={() => { setMention(null); setDismissedVoiceError(null); void voice.start(); }}>
              <Mic size={16} />
            </button>
          )}
          <button
            type="button"
            disabled={!canSend}
            aria-busy={sending || undefined}
            aria-label={sending ? t('composerSendingAria') : t('composerSendAria')}
            aria-keyshortcuts={sendShortcut === 'cmd_enter' ? 'Meta+Enter Control+Enter' : 'Enter Meta+Enter Control+Enter'}
            title={t('composerSendShortcutTitle', {
              shortcut: sendShortcut === 'cmd_enter' ? shortcut : 'Enter',
            })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={submit}
            className={`${demoteSend ? 'ukihashi-btn-secondary' : 'ukihashi-btn-primary'} ukihashi-press group/send inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full`}
          >
            {sending ? (
              <OrbitalSpinner className="h-3.5 w-3.5" />
            ) : (
              <ArrowUp
                aria-hidden="true"
                className="h-3.5 w-3.5 transition-transform duration-100 group-hover/send:-translate-y-[1px]"
                strokeWidth={2.4}
              />
            )}
          </button>
        </div>
      </div>
      {localPreviewImage && !onPreviewImage && (
        <ImageLightbox image={localPreviewImage} onClose={() => setLocalPreviewImage(null)} />
      )}
    </div>
  );
}
