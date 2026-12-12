import './DiffReview.css';
import { workspaceMessages } from '../i18n/messages/workspace';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  WrapText,
  Copy,
  FileCode2,
  GitBranch,
  GitMerge,
  LoaderCircle,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Pencil,
  RefreshCw,
  Rows2,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { DiffFileSummary, StructuredDiffFile, WorktreeDiffBundle } from '../../shared/types';
import { useT } from '../i18n';
import { runsMessages } from '../i18n/messages/runs';
import {
  buildSplitRows,
  formatDiffFeedbackMessage,
  parseUnifiedPatch,
  type DiffAnnotation,
  type ParsedDiffLine,
} from '../utils/diff';
import { useImeGuard } from '../utils/ime';

export interface DiffReviewPaneProps {
  roomId: string;
  agentId: string;
  targetId?: string;
  agentName: string;
  agentColor?: string;
  initialFilePath?: string | null;
  focusNonce?: number;
  embedded?: boolean;
  compact?: boolean;
  onToggleFullscreen?: () => void;
  onQuickMerge?: () => Promise<void>;
  reviewDetails?: React.ReactNode;
  onNotesChange?: (dirty: boolean) => void;
  onLoadState?: (loading: boolean) => void;
  onSendFeedback: (message: string) => Promise<void>;
  onClose: () => void;
}

type DiffReviewModalProps = Omit<DiffReviewPaneProps, 'embedded'>;

type FileStatusKey =
  | 'fileStatusAdded'
  | 'fileStatusUntracked'
  | 'fileStatusModified'
  | 'fileStatusDeleted'
  | 'fileStatusRenamed';

const STATUS_BADGE: Record<
  DiffFileSummary['status'],
  { code: string; cls: string; labelKey: FileStatusKey }
> = {
  added: {
    code: 'A',
    cls: 'text-emerald-600 dark:text-emerald-400 border-[var(--ag-border)] bg-[var(--ag-subtle)]',
    labelKey: 'fileStatusAdded',
  },
  untracked: {
    code: '?',
    cls: 'text-[var(--ag-text-muted)] border-[var(--ag-border)] bg-[var(--ag-subtle)]',
    labelKey: 'fileStatusUntracked',
  },
  modified: {
    code: 'M',
    cls: 'text-[var(--ag-text-secondary)] border-[var(--ag-border)] bg-[var(--ag-subtle)]',
    labelKey: 'fileStatusModified',
  },
  deleted: {
    code: 'D',
    cls: 'text-red-500 border-[var(--ag-border)] bg-[var(--ag-subtle)]',
    labelKey: 'fileStatusDeleted',
  },
  renamed: {
    code: 'R',
    cls: 'text-[var(--ag-text-muted)] border-[var(--ag-border)] bg-[var(--ag-subtle)]',
    labelKey: 'fileStatusRenamed',
  },
};

function splitDirAndName(filePath: string): { dir: string; name: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: filePath };
  return { dir: filePath.slice(0, idx + 1), name: filePath.slice(idx + 1) };
}

export const DiffReviewPane: React.FC<DiffReviewPaneProps> = ({
  roomId,
  agentId,
  targetId,
  agentName,
  agentColor = '#10B981',
  initialFilePath = null,
  focusNonce = 0,
  embedded = false,
  compact = false,
  onToggleFullscreen,
  onQuickMerge,
  reviewDetails,
  onNotesChange,
  onLoadState,
  onSendFeedback,
  onClose,
}) => {
  const { t, locale } = useT(runsMessages);
  const effectiveTargetId = targetId || agentId;
  const [bundle, setBundle] = useState<WorktreeDiffBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(true);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialFilePath);
  const [fileCache, setFileCache] = useState<Record<string, StructuredDiffFile>>({});
  const [loadingFile, setLoadingFile] = useState(false);
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const [fileQuery, setFileQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);
  const [merging, setMerging] = useState(false);
  const fileListRef = useRef<HTMLDivElement | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const pickerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => {
    setPickerOpen(false);
    setFileQuery('');
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    if (!compact) {
      closePicker();
      return;
    }
    const dismiss = (e: Event) => {
      if (
        e.target instanceof Node &&
        !pickerRef.current?.contains(e.target) &&
        !triggerRef.current?.contains(e.target)
      )
        closePicker();
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [pickerOpen, compact, closePicker]);

  React.useLayoutEffect(() => {
    viewportRef.current?.scrollTo(0, 0);
    setCopiedPath(false);
  }, [selectedPath]);

  const [annotations, setAnnotations] = useState<DiffAnnotation[]>([]);
  const [draftTarget, setDraftTarget] = useState<{
    filePath: string;
    lineNumber: number;
    side: 'old' | 'new';
    codeSnippet: string;
    editingId?: string;
  } | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState('');
  const { t: label } = useT(workspaceMessages);
  React.useLayoutEffect(
    () => onNotesChange?.(!!(annotations.length || draftTarget || sending)),
    [annotations.length, draftTarget, sending, onNotesChange]
  );
  React.useLayoutEffect(
    () => onLoadState?.(loadingBundle || loadingFile || loadError),
    [loadingBundle, loadingFile, loadError, onLoadState]
  );
  const { compositionProps, isImeEvent } = useImeGuard();

  useEffect(() => {
    if (pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (draftTarget) {
          e.preventDefault();
          setDraftTarget(null);
          setDraftBody('');
        } else if (!embedded) {
          e.preventDefault();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draftTarget, embedded, onClose, pickerOpen]);

  const loadBundle = useCallback(
    async (preferredPath?: string | null) => {
      setLoadError(false);
      setLoadingBundle(true);
      setFileCache({});

      try {
        const res = await window.ukihashi.listWorktreeDiffFiles(roomId, effectiveTargetId);
        setBundle(res);
        setSelectedPath((curr) => {
          const want = preferredPath !== undefined ? preferredPath : curr;
          if (want && res.files.some((f) => f.path === want)) return want;
          return res.files[0]?.path ?? null;
        });
      } catch {
        setLoadError(true);
      } finally {
        setLoadingBundle(false);
      }
    },
    [roomId, effectiveTargetId]
  );

  useEffect(() => {
    void loadBundle(initialFilePath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, effectiveTargetId]);

  useEffect(() => {
    if (!initialFilePath) return;
    setSelectedPath(initialFilePath);
    if (bundle && !bundle.files.some((f) => f.path === initialFilePath)) {
      void loadBundle(initialFilePath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFilePath, focusNonce]);

  useEffect(() => {
    if (!selectedPath || !fileListRef.current) return;
    const escaped = selectedPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const el = fileListRef.current.querySelector<HTMLElement>(`[data-diff-file="${escaped}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedPath, bundle, pickerOpen]);

  useEffect(() => {
    if (loadingBundle || !selectedPath || fileCache[selectedPath]) {
      setLoadingFile(false);
      return;
    }
    let cancelled = false;
    setLoadingFile(true);
    void window.ukihashi
      .getWorktreeFileDiff(roomId, effectiveTargetId, selectedPath)
      .then((file) => {
        if (cancelled) return;
        setFileCache((prev) => ({ ...prev, [selectedPath]: file }));
        setLoadingFile(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          setLoadingFile(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, effectiveTargetId, selectedPath, fileCache, loadingBundle]);

  const filteredFiles = useMemo(() => {
    const files = bundle?.files ?? [];
    const q = fileQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [bundle, fileQuery]);

  const activeFile = selectedPath ? (fileCache[selectedPath] ?? null) : null;
  const parsedLines = useMemo(
    () => (activeFile?.patch ? parseUnifiedPatch(activeFile.patch) : []),
    [activeFile?.patch]
  );
  const splitRows = useMemo(
    () => (viewMode === 'split' ? buildSplitRows(parsedLines) : []),
    [viewMode, parsedLines]
  );

  const noteCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of annotations) {
      map.set(a.filePath, (map.get(a.filePath) ?? 0) + 1);
    }
    return map;
  }, [annotations]);

  const openDraftForLine = (line: ParsedDiffLine, preferSide?: 'old' | 'new') => {
    if (!selectedPath || line.kind === 'hunk') return;
    const side: 'old' | 'new' = preferSide ?? (line.kind === 'del' ? 'old' : 'new');
    const lineNumber =
      side === 'old' ? (line.oldLine ?? line.newLine ?? 1) : (line.newLine ?? line.oldLine ?? 1);
    setDraftTarget({
      filePath: selectedPath,
      lineNumber,
      side,
      codeSnippet: line.text,
    });
    setDraftBody('');
  };

  const commitDraft = () => {
    if (!draftTarget || !draftBody.trim()) return;
    if (draftTarget.editingId) {
      setAnnotations((prev) =>
        prev.map((a) => (a.id === draftTarget.editingId ? { ...a, body: draftBody.trim() } : a))
      );
    } else {
      setAnnotations((prev) => [
        ...prev,
        {
          id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          filePath: draftTarget.filePath,
          lineNumber: draftTarget.lineNumber,
          side: draftTarget.side,
          codeSnippet: draftTarget.codeSnippet,
          body: draftBody.trim(),
        },
      ]);
    }
    setDraftTarget(null);
    setDraftBody('');
  };

  const handleSendAllFeedback = async () => {
    if (annotations.length === 0 || sending) return;
    setSending(true);
    try {
      const msg = formatDiffFeedbackMessage(agentName, bundle?.branchName ?? null, annotations, locale);
      setSendError('');
      await onSendFeedback(msg);
      if (onNotesChange) setAnnotations([]);
      else onClose();
    } catch (e) {
      setSendError(String(e));
    } finally {
      setSending(false);
    }
  };

  const renderInlineNotes = (filePath: string, lineNumber: number, side: 'old' | 'new') => {
    const matching = annotations.filter(
      (a) => a.filePath === filePath && a.lineNumber === lineNumber && a.side === side
    );
    const isDraftHere =
      draftTarget &&
      draftTarget.filePath === filePath &&
      draftTarget.lineNumber === lineNumber &&
      draftTarget.side === side;

    if (matching.length === 0 && !isDraftHere) return null;

    return (
      <div className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-2.5 font-sans">
        <div className="max-w-2xl space-y-2">
          {matching.map((note) => {
            if (draftTarget?.editingId === note.id) return null;
            return (
              <div
                key={note.id}
                className="rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] px-3 py-2 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ag-text-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-accent)]" />
                    {note.side === 'old'
                      ? t('oldLineNumber', { line: note.lineNumber })
                      : `L${note.lineNumber}`}{' '}
                    · {t('reviewNoteLabel')}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftTarget({
                          filePath: note.filePath,
                          lineNumber: note.lineNumber,
                          side: note.side,
                          codeSnippet: note.codeSnippet,
                          editingId: note.id,
                        });
                        setDraftBody(note.body);
                      }}
                      title={t('editNoteTitle')}
                      className="rounded p-1 hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnnotations((prev) => prev.filter((a) => a.id !== note.id))}
                      title={t('deleteNoteTitle')}
                      className="rounded p-1 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--ag-text)]">
                  {note.body}
                </p>
              </div>
            );
          })}

          {isDraftHere && (
            <div className="rounded-xl border border-[var(--ag-accent)] bg-[var(--ag-elevated)] p-2.5 shadow-sm">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
                <span className="font-mono">
                  {draftTarget.side === 'old'
                    ? t('oldLineNumber', { line: draftTarget.lineNumber })
                    : `L${draftTarget.lineNumber}`}{' '}
                  · {t('addNoteForAgent', { agent: agentName })}
                </span>
                <span className="text-[10px] text-[var(--ag-text-muted)]">{t('saveShortcutHint')}</span>
              </div>
              <textarea
                autoFocus
                rows={2}
                placeholder={t('notePlaceholder')}
                value={draftBody}
                {...compositionProps}
                onChange={(e) => setDraftBody(e.target.value)}
                onKeyDown={(e) => {
                  if (isImeEvent(e)) return;
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  }
                }}
                className="w-full resize-y rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
              />
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraftTarget(null);
                    setDraftBody('');
                  }}
                  className="rounded-md px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!draftBody.trim()}
                  onClick={commitDraft}
                  className="ukihashi-press rounded-md bg-[var(--ag-primary-bg)] px-3 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                >
                  {draftTarget.editingId ? t('updateNote') : t('addNote')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const fileSummary = bundle?.files.find((file) => file.path === selectedPath);
  const workspaceInfo = (
    <div className="flex min-w-0 items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: agentColor }} />
      <h2 className="min-w-0 truncate text-xs font-semibold" title={agentName}>
        {agentName}
      </h2>
      {bundle?.branchName && (
        <span
          title={bundle.branchName + ' → ' + bundle.baseBranch}
          className={`inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-[var(--ag-subtle)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ag-text-secondary)] ${
            compact ? 'max-w-[140px]' : 'max-w-[260px]'
          }`}
        >
          <GitBranch className="h-3 w-3 shrink-0" />
          <span className="truncate">{bundle.branchName}</span>
          {!compact && (
            <span className="shrink-0 text-[var(--ag-text-muted)]">→ {bundle.baseBranch}</span>
          )}
        </span>
      )}
      {bundle && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums">
          <span className="text-[var(--ag-text-muted)]">
            {t(bundle.files.length === 1 ? 'fileCountOne' : 'fileCount', {
              count: bundle.files.length,
            })}
          </span>
          <span className="font-mono font-medium text-emerald-500">+{bundle.totalAdditions}</span>
          <span className="font-mono font-medium text-red-500">-{bundle.totalDeletions}</span>
        </span>
      )}
    </div>
  );
  const copyButton = selectedPath && (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(selectedPath);
        setCopiedPath(true);
        setTimeout(() => setCopiedPath(false), 1400);
      }}
      title={t('copyFilePathTitle')}
      className="shrink-0 rounded p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
    >
      {copiedPath ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
    </button>
  );

  const paneBody = (
    <div
      className={
        embedded
          ? 'flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-[var(--ag-canvas)] text-[var(--ag-text)]'
          : 'flex h-[88vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] text-[var(--ag-text)] shadow-2xl'
      }
    >
      {/* Top Chrome Header (single compact h-10 toolbar when docked) */}
      <header
        className={
          compact
            ? 'diff-toolbar'
            : `flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] ${
                embedded ? 'min-h-[40px] px-3 py-1.5' : 'px-4 py-3'
              }`
        }
      >
        {compact ? (
          <div className="flex min-w-0 flex-1 items-center">
            <button
              ref={triggerRef}
              type="button"
              aria-label={t('selectChangedFileAria')}
              aria-expanded={pickerOpen}
              title={selectedPath ?? t('selectChangedFileAria')}
              disabled={!bundle?.files.length}
              onClick={() => (pickerOpen ? closePicker() : setPickerOpen(true))}
              className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-[var(--ag-hover)]"
            >
              {fileSummary && (
                <span
                  className={`shrink-0 rounded border px-1 font-mono text-[10px] font-semibold ${STATUS_BADGE[fileSummary.status].cls}`}
                  title={t(STATUS_BADGE[fileSummary.status].labelKey)}
                >
                  {STATUS_BADGE[fileSummary.status].code}
                </span>
              )}
              <span className="truncate font-medium">
                {selectedPath ? splitDirAndName(selectedPath).name : agentName}
              </span>
              <ChevronDown size={13} className="shrink-0 text-[var(--ag-text-muted)]" />
            </button>
            {selectedPath && copyButton}
            {fileSummary && !fileSummary.isBinary && !fileSummary.tooLarge && (
              <span className="diff-totals ml-1.5 inline-flex shrink-0 gap-1 font-mono text-[11px]">
                {fileSummary.additions > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    +{fileSummary.additions}
                  </span>
                )}
                {fileSummary.deletions > 0 && (
                  <span className="text-red-500">−{fileSummary.deletions}</span>
                )}
              </span>
            )}
          </div>
        ) : (
          workspaceInfo
        )}

        <div className={compact ? 'flex shrink-0 items-center' : 'flex items-center gap-1.5'}>
          {compact && (
            <button
              type="button"
              title={t('wrapDiffLines')}
              aria-pressed={wrapLines}
              onClick={() => setWrapLines((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] aria-pressed:bg-[var(--ag-active)] aria-pressed:text-[var(--ag-text)]"
            >
              <WrapText size={15} />
            </button>
          )}
          {/* Unified / Split Segmented Toggle (hidden in compact sidebar/split view) */}
          {!compact && (
            <div className="inline-flex rounded-md bg-[var(--ag-subtle)] p-0.5 text-[11px]">
              <button
                type="button"
                aria-pressed={viewMode === 'unified'}
                onClick={() => setViewMode('unified')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
                  viewMode === 'unified'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-xs'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Rows2 className="h-3 w-3" />
                Unified
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'split'}
                onClick={() => setViewMode('split')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
                  viewMode === 'split'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-xs'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Columns2 className="h-3 w-3" />
                Split
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={loadingBundle}
            onClick={() => void loadBundle()}
            title={t('refreshDiffTitle')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingBundle ? 'animate-spin' : ''}`} />
          </button>

          {onQuickMerge && (bundle?.files.length ?? 0) > 0 && (
            <button
              type="button"
              disabled={merging}
              onClick={async () => {
                setMerging(true);
                try {
                  await onQuickMerge();
                  await loadBundle();
                } finally {
                  setMerging(false);
                }
              }}
              title={t('mergeIntoTitle', { branch: bundle?.baseBranch ?? '' })}
              className="ukihashi-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
            >
              {merging ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitMerge className="h-3.5 w-3.5" />
              )}
              {compact ? <span className="diff-merge-label">{t('mergeShort')}</span> : t('mergeShort')}
            </button>
          )}

          {(!compact || annotations.length > 0) && (
            <button
              type="button"
              disabled={annotations.length === 0 || sending || !!draftTarget}
              onClick={() => void handleSendAllFeedback()}
              className="ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-35"
            >
              {sending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3 w-3" />
              )}
              {annotations.length > 0
                ? compact
                  ? t('sendNotesCompact', { count: annotations.length })
                  : t(annotations.length === 1 ? 'sendNotesOne' : 'sendNotes', {
                      count: annotations.length,
                    })
                : t('clickLineToAnnotate')}
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={embedded ? t('fullscreenReviewTitle') : t('dockToTabTitle')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {embedded ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
            </button>
          )}

          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('closeDiffReviewAria')}
              className="rounded-md p-1.5 text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {(loadError || sendError) && (
        <div role="alert" className="px-3 py-2 text-sm text-red-500">
          {sendError || label('diffFail')}
        </div>
      )}
      {/* Main Split Body: File Tree + Code Diff */}
      <div className={`relative flex min-h-0 flex-1 ${reviewDetails ? 'flex-row-reverse' : ''}`}>
        {/* File sidebar */}
        {(!compact || pickerOpen) && (
          <aside
            ref={pickerRef}
            onKeyDown={(e) => {
              if (!compact || e.key !== 'Escape' || e.nativeEvent.isComposing) return;
              e.stopPropagation();
              closePicker();
              triggerRef.current?.focus();
            }}
            className={
              compact
                ? 'diff-picker'
                : `flex shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] ${
                    reviewDetails
                      ? 'w-[26%] min-w-[246px] overflow-y-auto'
                      : embedded
                        ? 'w-[220px]'
                        : 'w-[264px]'
                  }`
            }
          >
            {compact && <div className="px-3 pt-2">{workspaceInfo}</div>}
            {reviewDetails && <h3 className="px-4 pt-4 text-sm font-semibold">{label('files')}</h3>}
            <div className="border-b border-[var(--ag-border)] p-2.5">
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs focus-within:border-[var(--ag-accent)]">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <input
                  type="text"
                  autoFocus={compact}
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder={t('filterChangedFilesPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
                />
              </div>
            </div>

            <div
              ref={fileListRef}
              className={
                reviewDetails
                  ? 'max-h-[32vh] shrink-0 overflow-y-auto p-1.5'
                  : 'min-h-0 flex-1 overflow-y-auto p-1.5'
              }
            >
              {loadingBundle ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--ag-text-muted)]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  {t('loadingChangedFiles')}
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-[var(--ag-text-muted)]">
                  {(bundle?.files.length ?? 0) === 0 ? t('workingDirCleanNoDiff') : t('noMatchingFiles')}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredFiles.map((file) => {
                    const isSelected = file.path === selectedPath;
                    const badge = STATUS_BADGE[file.status];
                    const { dir, name } = splitDirAndName(file.path);
                    const notesHere = noteCountByFile.get(file.path) ?? 0;
                    return (
                      <button
                        key={file.path}
                        data-diff-file={file.path}
                        type="button"
                        title={file.path}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedPath(file.path);
                          if (compact) {
                            closePicker();
                            triggerRef.current?.focus();
                          }
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                          isSelected
                            ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                            : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-bold ${badge.cls}`}
                          title={t(badge.labelKey)}
                        >
                          {badge.code}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-[11px] font-medium text-[var(--ag-text)]">
                            {name}
                          </div>
                          {dir && (
                            <div className="truncate font-mono text-[10px] text-[var(--ag-text-muted)]">
                              {dir}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums">
                          {notesHere > 0 && (
                            <span className="rounded-full bg-[var(--ag-primary-bg)] px-1.5 py-0 text-[9px] font-semibold text-[var(--ag-primary-text)]">
                              {notesHere}
                            </span>
                          )}
                          {!file.isBinary && !file.tooLarge ? (
                            <>
                              {file.additions > 0 && (
                                <span className="text-emerald-500">+{file.additions}</span>
                              )}
                              {file.deletions > 0 && (
                                <span className="text-red-500">-{file.deletions}</span>
                              )}
                            </>
                          ) : (
                            <span className="text-[var(--ag-text-muted)]">
                              {file.isBinary ? 'BIN' : 'BIG'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {annotations.length > 0 && (
              <div className="border-t border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                {t(annotations.length === 1 ? 'stagedNotesHintOne' : 'stagedNotesHint', {
                  count: '\0COUNT\0',
                  agent: agentName,
                })
                  .split(/(\0COUNT\0)/)
                  .map((part, idx) =>
                    part === '\0COUNT\0' ? (
                      <strong key={idx} className="text-[var(--ag-text)]">
                        {annotations.length}
                      </strong>
                    ) : (
                      <React.Fragment key={idx}>{part}</React.Fragment>
                    )
                  )}
              </div>
            )}
            {reviewDetails}
          </aside>
        )}

        {/* Right Diff Viewport */}
        <div className="flex min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
          {!compact && selectedPath && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <span className="truncate font-mono text-[11px] font-medium text-[var(--ag-text)]">
                  {selectedPath}
                </span>
                {copyButton}
              </div>
              <span className="hidden text-[11px] text-[var(--ag-text-muted)] md:inline">
                {t('inlineHintBanner', { plus: '\0PLUS\0' })
                  .split(/(\0PLUS\0)/)
                  .map((part, idx) =>
                    part === '\0PLUS\0' ? (
                      <span key={idx} className="font-mono">
                        +
                      </span>
                    ) : (
                      <React.Fragment key={idx}>{part}</React.Fragment>
                    )
                  )}
              </span>
            </div>
          )}

          <div
            ref={viewportRef}
            className={`min-h-0 flex-1 overflow-auto font-mono leading-[1.6] ${reviewDetails ? 'text-sm' : 'text-[12px]'}`}
          >
            {!selectedPath ? (
              <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                {loadingBundle ? t('loading') : t('noCodeChangesVsBase')}
              </div>
            ) : loadingFile && !activeFile ? (
              <div className="flex h-full items-center justify-center gap-2 font-sans text-xs text-[var(--ag-text-muted)]">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                {t('loadingFileDiff')}
              </div>
            ) : activeFile?.isBinary ? (
              <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                {t('binaryFileSkipped', { path: selectedPath })}
              </div>
            ) : activeFile?.tooLarge ? (
              <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                {t('largeFileSkipped')}
              </div>
            ) : parsedLines.length === 0 ? (
              <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                {t('noTextDiff')}
              </div>
            ) : compact || viewMode === 'unified' ? (
              <div className={compact && wrapLines ? 'diff-wrapped' : 'min-w-fit'}>
                {parsedLines.map((line) => {
                  if (line.kind === 'hunk') {
                    return (
                      <div
                        key={line.key}
                        className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]"
                      >
                        {line.text}
                      </div>
                    );
                  }
                  const side: 'old' | 'new' = line.kind === 'del' ? 'old' : 'new';
                  const anchorLine =
                    side === 'old' ? (line.oldLine ?? 1) : (line.newLine ?? line.oldLine ?? 1);
                  const rowBg =
                    line.kind === 'add'
                      ? 'bg-emerald-500/[0.09]'
                      : line.kind === 'del'
                        ? 'bg-red-500/[0.09]'
                        : '';
                  const prefixColor =
                    line.kind === 'add'
                      ? 'text-emerald-500'
                      : line.kind === 'del'
                        ? 'text-red-500'
                        : 'text-[var(--ag-text-muted)]';

                  return (
                    <React.Fragment key={line.key}>
                      <div className={`group flex items-stretch hover:bg-[var(--ag-hover)] ${rowBg}`}>
                        <button
                          type="button"
                          onClick={() => openDraftForLine(line, side)}
                          title={t('addNoteOnLineTitle')}
                          className="flex w-6 shrink-0 items-start justify-center pt-0.5 text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--ag-accent-soft)]"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                        </button>
                        {compact ? (
                          <span className="min-w-7 shrink-0 select-none border-r border-[var(--ag-border)] pr-1.5 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                            {line.newLine ?? line.oldLine}
                          </span>
                        ) : (
                          <>
                            <span className="w-11 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                              {line.oldLine ?? ''}
                            </span>
                            <span className="w-11 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                              {line.newLine ?? ''}
                            </span>
                          </>
                        )}
                        <span className={`w-5 shrink-0 select-none text-center ${prefixColor}`}>
                          {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
                        </span>
                        <span
                          className={`flex-1 pr-3 text-[var(--ag-text)] ${compact && wrapLines ? 'min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'}`}
                        >
                          {line.text}
                        </span>
                      </div>
                      {renderInlineNotes(selectedPath, anchorLine, side)}
                    </React.Fragment>
                  );
                })}
              </div>
            ) : (
              <div className="min-w-[760px]">
                {splitRows.map((row) => {
                  if (row.hunkHeader) {
                    return (
                      <div
                        key={row.key}
                        className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]"
                      >
                        {row.hunkHeader}
                      </div>
                    );
                  }
                  return (
                    <React.Fragment key={row.key}>
                      <div className="grid grid-cols-2 divide-x divide-[var(--ag-border)]">
                        {/* Left (Old) */}
                        <div
                          className={`group flex min-w-0 items-stretch ${
                            row.left?.kind === 'del' ? 'bg-red-500/[0.09]' : ''
                          }`}
                        >
                          {row.left ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openDraftForLine(row.left!, 'old')}
                                title={t('addNoteOnOldLineTitle')}
                                className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100"
                              >
                                <MessageSquarePlus className="h-3 w-3" />
                              </button>
                              <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                                {row.left.oldLine ?? ''}
                              </span>
                              <span className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-2 text-[var(--ag-text)]">
                                {row.left.text}
                              </span>
                            </>
                          ) : (
                            <span className="h-full w-full bg-[var(--ag-surface)]" />
                          )}
                        </div>
                        {/* Right (New) */}
                        <div
                          className={`group flex min-w-0 items-stretch ${
                            row.right?.kind === 'add' ? 'bg-emerald-500/[0.09]' : ''
                          }`}
                        >
                          {row.right ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openDraftForLine(row.right!, 'new')}
                                title={t('addNoteOnNewLineTitle')}
                                className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100"
                              >
                                <MessageSquarePlus className="h-3 w-3" />
                              </button>
                              <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                                {row.right.newLine ?? ''}
                              </span>
                              <span className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-2 text-[var(--ag-text)]">
                                {row.right.text}
                              </span>
                            </>
                          ) : (
                            <span className="h-full w-full bg-[var(--ag-surface)]" />
                          )}
                        </div>
                      </div>
                      {row.left?.kind === 'del' &&
                        row.left.oldLine !== null &&
                        renderInlineNotes(selectedPath, row.left.oldLine, 'old')}
                      {row.right &&
                        row.right.newLine !== null &&
                        renderInlineNotes(selectedPath, row.right.newLine, 'new')}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (embedded) return paneBody;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      {paneBody}
    </div>
  );
};

export const DiffReviewModal: React.FC<DiffReviewModalProps> = (props) => (
  <DiffReviewPane {...props} embedded={false} />
);
