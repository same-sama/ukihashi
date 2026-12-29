import { ModalBackdrop } from './ModalBackdrop';
import './DiffReview.css';
import { workspaceMessages } from '../i18n/messages/workspace';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
import { toolsMessages } from '../i18n/messages/tools';
import {
  buildSplitRows,
  formatDiffFeedbackMessage,
  parseUnifiedPatch,
  type DiffAnnotation,
  type ParsedDiffLine,
  type SplitDiffRow,
  diffAnchor,
} from '../utils/diff';
import { useImeGuard } from '../utils/ime';
import { TahoeButton } from './TahoePrimitives';

export const DIFF_FILE_CACHE_MAX = 10;
export const GIANT_HUNK_LINE_LIMIT = 400;

export function touchLruDiffCache<V>(
  cache: Map<string, V>,
  key: string,
  value: V,
  maxSize = DIFF_FILE_CACHE_MAX
): Map<string, V> {
  const next = new Map(cache);
  next.delete(key);
  next.set(key, value);
  while (next.size > maxSize) {
    const oldest = next.keys().next().value;
    if (oldest !== undefined) next.delete(oldest);
    else break;
  }
  return next;
}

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

type DraftTarget = {
  filePath: string;
  lineNumber: number;
  side: 'old' | 'new';
  codeSnippet: string;
  editingId?: string;
  initialBody?: string;
};

interface UnifiedHunkBlockData {
  key: string;
  hunkIndex: number;
  header: ParsedDiffLine | null;
  lines: ParsedDiffLine[];
}

interface SplitHunkBlockData {
  key: string;
  hunkIndex: number;
  header: string | null;
  rows: SplitDiffRow[];
}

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

const EMPTY_ANNOTATIONS: DiffAnnotation[] = [];

function splitDirAndName(filePath: string): { dir: string; name: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: filePath };
  return { dir: filePath.slice(0, idx + 1), name: filePath.slice(idx + 1) };
}

function anchorKey(side: 'old' | 'new', lineNumber: number): string {
  return `${side}:${lineNumber}`;
}

function groupUnifiedHunks(lines: ParsedDiffLine[]): UnifiedHunkBlockData[] {
  const hunks: UnifiedHunkBlockData[] = [];
  let current: UnifiedHunkBlockData | null = null;
  for (const line of lines) {
    if (line.kind === 'hunk') {
      current = {
        key: line.key,
        hunkIndex: hunks.length,
        header: line,
        lines: [],
      };
      hunks.push(current);
    } else {
      if (!current) {
        current = {
          key: `hunk-implicit-${hunks.length}`,
          hunkIndex: hunks.length,
          header: null,
          lines: [],
        };
        hunks.push(current);
      }
      current.lines.push(line);
    }
  }
  return hunks;
}

function groupSplitHunks(rows: SplitDiffRow[]): SplitHunkBlockData[] {
  const hunks: SplitHunkBlockData[] = [];
  let current: SplitHunkBlockData | null = null;
  for (const row of rows) {
    if (row.hunkHeader !== undefined) {
      current = {
        key: row.key,
        hunkIndex: hunks.length,
        header: row.hunkHeader,
        rows: [],
      };
      hunks.push(current);
    } else {
      if (!current) {
        current = {
          key: `split-hunk-implicit-${hunks.length}`,
          hunkIndex: hunks.length,
          header: null,
          rows: [],
        };
        hunks.push(current);
      }
      current.rows.push(row);
    }
  }
  return hunks;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

interface InlineDraftEditorProps {
  target: DraftTarget;
  agentName: string;
  onCommit: (body: string) => void;
  onCancel: () => void;
}

/**
 * Memoized inline note editor owning `draftBody` locally so typing never
 * re-renders `DiffReviewPane` or any diff lines/hunks.
 */
const InlineDraftEditor = React.memo<InlineDraftEditorProps>(function InlineDraftEditor({
  target,
  agentName,
  onCommit,
  onCancel,
}) {
  const { t } = useT(runsMessages);
  const { compositionProps, isImeEvent } = useImeGuard();
  const [body, setBody] = useState(target.initialBody ?? '');

  useEffect(() => {
    setBody(target.initialBody ?? '');
  }, [target.filePath, target.lineNumber, target.side, target.editingId, target.initialBody]);

  const handleSubmit = () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    onCommit(trimmed);
  };

  return (
    <div className="rounded-xl border border-[var(--ag-accent)] bg-[var(--ag-elevated)] p-2.5 shadow-sm">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
        <span className="font-mono">
          {target.side === 'old'
            ? t('oldLineNumber', { line: target.lineNumber })
            : `L${target.lineNumber}`}{' '}
          · {t('addNoteForAgent', { agent: agentName })}
        </span>
        <span className="text-[10px] text-[var(--ag-text-muted)]">{t('saveShortcutHint')}</span>
      </div>
      <textarea
        autoFocus
        rows={2}
        placeholder={t('notePlaceholder')}
        value={body}
        {...compositionProps}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (isImeEvent(e)) return;
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            handleSubmit();
          }
        }}
        className="w-full resize-y rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
      />
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <TahoeButton variant="ghost" size="compact" onClick={onCancel}>
          {t('cancel')}
        </TahoeButton>
        <TahoeButton
          variant="primary"
          size="compact"
          disabled={!body.trim()}
          onClick={handleSubmit}
        >
          {target.editingId ? t('updateNote') : t('addNote')}
        </TahoeButton>
      </div>
    </div>
  );
});

interface InlineNotesDrawerProps {
  notes: DiffAnnotation[];
  draftTarget: DraftTarget | null;
  agentName: string;
  onEditNote: (note: DiffAnnotation) => void;
  onDeleteNote: (noteId: string) => void;
  onCommitDraft: (body: string) => void;
  onCancelDraft: () => void;
}

const InlineNotesDrawer = React.memo<InlineNotesDrawerProps>(function InlineNotesDrawer({
  notes,
  draftTarget,
  agentName,
  onEditNote,
  onDeleteNote,
  onCommitDraft,
  onCancelDraft,
}) {
  const { t } = useT(runsMessages);
  if (notes.length === 0 && !draftTarget) return null;

  return (
    <div className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-2.5 font-sans">
      <div className="max-w-2xl space-y-2">
        {notes.map((note) => {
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
                    onClick={() => onEditNote(note)}
                    title={t('editNoteTitle')}
                    className="rounded p-1 hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(note.id)}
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

        {draftTarget && (
          <InlineDraftEditor
            target={draftTarget}
            agentName={agentName}
            onCommit={onCommitDraft}
            onCancel={onCancelDraft}
          />
        )}
      </div>
    </div>
  );
});

interface UnifiedDiffHunkBlockProps {
  hunk: UnifiedHunkBlockData;
  compact: boolean;
  wrapLines: boolean;
  expanded: boolean;
  agentName: string;
  notesByAnchor: Map<string, DiffAnnotation[]> | null;
  draftTarget: DraftTarget | null;
  onToggleExpand: (hunkKey: string) => void;
  onOpenDraft: (line: ParsedDiffLine) => void;
  onEditNote: (note: DiffAnnotation) => void;
  onDeleteNote: (noteId: string) => void;
  onCommitDraft: (body: string) => void;
  onCancelDraft: () => void;
}

const UnifiedDiffHunkBlock = React.memo<UnifiedDiffHunkBlockProps>(function UnifiedDiffHunkBlock({
  hunk,
  compact,
  wrapLines,
  expanded,
  agentName,
  notesByAnchor,
  draftTarget,
  onToggleExpand,
  onOpenDraft,
  onEditNote,
  onDeleteNote,
  onCommitDraft,
  onCancelDraft,
}) {
  const { t } = useT(runsMessages);
  const { t: tt } = useT(toolsMessages);
  const isGiant = hunk.lines.length > GIANT_HUNK_LINE_LIMIT;
  const hasNotesOrDraft = Boolean((notesByAnchor && notesByAnchor.size > 0) || draftTarget);
  const isCollapsed = isGiant && !expanded && !hasNotesOrDraft;

  return (
    <div
      data-diff-hunk-index={hunk.hunkIndex}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' }}
    >
      {hunk.header && (
        <div className="flex items-center justify-between gap-2 border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]">
          <span className="truncate">{hunk.header.text}</span>
          {isGiant && !isCollapsed && !hasNotesOrDraft && (
            <button
              type="button"
              onClick={() => onToggleExpand(hunk.key)}
              className="shrink-0 font-sans text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
            >
              {tt('diffCollapseHunkLines')}
            </button>
          )}
        </div>
      )}

      {isCollapsed ? (
        <div className="flex items-center justify-center border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-3 font-sans">
          <TahoeButton
            variant="secondary"
            size="compact"
            onClick={() => onToggleExpand(hunk.key)}
          >
            {tt('diffExpandHunkLines', { count: hunk.lines.length })}
          </TahoeButton>
        </div>
      ) : (
        hunk.lines.map((line) => {
          const { side, lineNumber: anchorLine } = diffAnchor(line);
          const aKey = anchorKey(side, anchorLine);
          const lineNotes = notesByAnchor?.get(aKey) ?? EMPTY_ANNOTATIONS;
          const lineDraft =
            draftTarget &&
            draftTarget.lineNumber === anchorLine &&
            draftTarget.side === side
              ? draftTarget
              : null;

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
                  onClick={() => onOpenDraft(line)}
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
                  className={`flex-1 pr-3 text-[var(--ag-text)] ${
                    compact && wrapLines
                      ? 'min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]'
                      : 'whitespace-pre'
                  }`}
                >
                  {line.text}
                </span>
              </div>
              {(lineNotes.length > 0 || lineDraft) && (
                <InlineNotesDrawer
                  notes={lineNotes}
                  draftTarget={lineDraft}
                  agentName={agentName}
                  onEditNote={onEditNote}
                  onDeleteNote={onDeleteNote}
                  onCommitDraft={onCommitDraft}
                  onCancelDraft={onCancelDraft}
                />
              )}
            </React.Fragment>
          );
        })
      )}
    </div>
  );
});

interface SplitDiffHunkBlockProps {
  hunk: SplitHunkBlockData;
  expanded: boolean;
  agentName: string;
  notesByAnchor: Map<string, DiffAnnotation[]> | null;
  draftTarget: DraftTarget | null;
  onSplitScroll: (side: 'left' | 'right', sourceEl: HTMLDivElement) => void;
  onToggleExpand: (hunkKey: string) => void;
  onOpenDraft: (line: ParsedDiffLine) => void;
  onEditNote: (note: DiffAnnotation) => void;
  onDeleteNote: (noteId: string) => void;
  onCommitDraft: (body: string) => void;
  onCancelDraft: () => void;
}

const SplitDiffHunkBlock = React.memo<SplitDiffHunkBlockProps>(function SplitDiffHunkBlock({
  hunk,
  expanded,
  agentName,
  notesByAnchor,
  draftTarget,
  onSplitScroll,
  onToggleExpand,
  onOpenDraft,
  onEditNote,
  onDeleteNote,
  onCommitDraft,
  onCancelDraft,
}) {
  const { t } = useT(runsMessages);
  const { t: tt } = useT(toolsMessages);
  const isGiant = hunk.rows.length > GIANT_HUNK_LINE_LIMIT;
  const hasNotesOrDraft = Boolean((notesByAnchor && notesByAnchor.size > 0) || draftTarget);
  const isCollapsed = isGiant && !expanded && !hasNotesOrDraft;

  // Partition rows into contiguous segments broken only where an inline note/draft drawer appears,
  // so each segment scrolls horizontally at the column level (all wide lines move together).
  const segments = useMemo(() => {
    if (isCollapsed) return [];
    const out: Array<{
      key: string;
      rows: SplitDiffRow[];
      drawers: Array<{
        key: string;
        notes: DiffAnnotation[];
        draft: DraftTarget | null;
      }>;
    }> = [];

    let currentRows: SplitDiffRow[] = [];
    for (const row of hunk.rows) {
      currentRows.push(row);

      const drawers: Array<{
        key: string;
        notes: DiffAnnotation[];
        draft: DraftTarget | null;
      }> = [];

      if (row.left?.kind === 'del' && row.left.oldLine !== null) {
        const k = anchorKey('old', row.left.oldLine);
        const notes = notesByAnchor?.get(k) ?? EMPTY_ANNOTATIONS;
        const draft =
          draftTarget &&
          draftTarget.side === 'old' &&
          draftTarget.lineNumber === row.left.oldLine
            ? draftTarget
            : null;
        if (notes.length > 0 || draft) {
          drawers.push({ key: `${row.key}:old`, notes, draft });
        }
      }

      if (row.right && row.right.newLine !== null) {
        const k = anchorKey('new', row.right.newLine);
        const notes = notesByAnchor?.get(k) ?? EMPTY_ANNOTATIONS;
        const draft =
          draftTarget &&
          draftTarget.side === 'new' &&
          draftTarget.lineNumber === row.right.newLine
            ? draftTarget
            : null;
        if (notes.length > 0 || draft) {
          drawers.push({ key: `${row.key}:new`, notes, draft });
        }
      }

      if (drawers.length > 0) {
        out.push({
          key: `seg-${currentRows[0].key}`,
          rows: currentRows,
          drawers,
        });
        currentRows = [];
      }
    }

    if (currentRows.length > 0) {
      out.push({
        key: `seg-${currentRows[0].key}`,
        rows: currentRows,
        drawers: [],
      });
    }
    return out;
  }, [hunk.rows, isCollapsed, notesByAnchor, draftTarget]);

  return (
    <div
      data-diff-hunk-index={hunk.hunkIndex}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' }}
    >
      {hunk.header !== null && (
        <div className="flex items-center justify-between gap-2 border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]">
          <span className="truncate">{hunk.header}</span>
          {isGiant && !isCollapsed && !hasNotesOrDraft && (
            <button
              type="button"
              onClick={() => onToggleExpand(hunk.key)}
              className="shrink-0 font-sans text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
            >
              {tt('diffCollapseHunkLines')}
            </button>
          )}
        </div>
      )}

      {isCollapsed ? (
        <div className="flex items-center justify-center border-b border-[var(--ag-border)] bg-[var(--ag-canvas)] px-4 py-3 font-sans">
          <TahoeButton
            variant="secondary"
            size="compact"
            onClick={() => onToggleExpand(hunk.key)}
          >
            {tt('diffExpandHunkLines', { count: hunk.rows.length })}
          </TahoeButton>
        </div>
      ) : (
        segments.map((seg) => (
          <React.Fragment key={seg.key}>
            <div className="grid grid-cols-2 divide-x divide-[var(--ag-border)]">
              {/* Left (Old) scrollable column */}
              <div
                data-split-scroll="left"
                onScroll={(e) => onSplitScroll('left', e.currentTarget)}
                className="min-w-0 overflow-x-auto"
              >
                <div className="min-w-full w-max">
                  {seg.rows.map((row) => (
                    <div
                      key={`${row.key}:L`}
                      className={`group flex min-h-[1.6em] items-stretch hover:bg-[var(--ag-hover)] ${
                        row.left?.kind === 'del' ? 'bg-red-500/[0.09]' : ''
                      }`}
                    >
                      {row.left ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenDraft(row.left!)}
                            title={t(
                              row.left.kind === 'del'
                                ? 'addNoteOnOldLineTitle'
                                : 'addNoteOnNewLineTitle'
                            )}
                            className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--ag-accent-soft)]"
                          >
                            <MessageSquarePlus className="h-3 w-3" />
                          </button>
                          <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                            {row.left.oldLine ?? ''}
                          </span>
                          <span className="flex-1 whitespace-pre px-2 text-[var(--ag-text)]">
                            {row.left.text || '\u00a0'}
                          </span>
                        </>
                      ) : (
                        <span className="block h-full w-full select-none bg-[var(--ag-surface)]">
                          {'\u00a0'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Right (New) scrollable column */}
              <div
                data-split-scroll="right"
                onScroll={(e) => onSplitScroll('right', e.currentTarget)}
                className="min-w-0 overflow-x-auto"
              >
                <div className="min-w-full w-max">
                  {seg.rows.map((row) => (
                    <div
                      key={`${row.key}:R`}
                      className={`group flex min-h-[1.6em] items-stretch hover:bg-[var(--ag-hover)] ${
                        row.right?.kind === 'add' ? 'bg-emerald-500/[0.09]' : ''
                      }`}
                    >
                      {row.right ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenDraft(row.right!)}
                            title={t('addNoteOnNewLineTitle')}
                            className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--ag-accent-soft)]"
                          >
                            <MessageSquarePlus className="h-3 w-3" />
                          </button>
                          <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)] pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                            {row.right.newLine ?? ''}
                          </span>
                          <span className="flex-1 whitespace-pre px-2 text-[var(--ag-text)]">
                            {row.right.text || '\u00a0'}
                          </span>
                        </>
                      ) : (
                        <span className="block h-full w-full select-none bg-[var(--ag-surface)]">
                          {'\u00a0'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {seg.drawers.map((drawer) => (
              <InlineNotesDrawer
                key={drawer.key}
                notes={drawer.notes}
                draftTarget={drawer.draft}
                agentName={agentName}
                onEditNote={onEditNote}
                onDeleteNote={onDeleteNote}
                onCommitDraft={onCommitDraft}
                onCancelDraft={onCancelDraft}
              />
            ))}
          </React.Fragment>
        ))
      )}
    </div>
  );
});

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
  const { t: tt } = useT(toolsMessages);
  const effectiveTargetId = targetId || agentId;
  const [bundle, setBundle] = useState<WorktreeDiffBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(true);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialFilePath);
  const [fileCache, setFileCache] = useState<Map<string, StructuredDiffFile>>(() => new Map());
  const [loadingFile, setLoadingFile] = useState(false);
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const [fileQuery, setFileQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);
  const [merging, setMerging] = useState(false);
  const [expandedHunks, setExpandedHunks] = useState<Record<string, boolean>>({});
  const fileListRef = useRef<HTMLDivElement | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const pickerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const activeHunkIdxRef = useRef<number>(-1);
  const syncingSplitScrollRef = useRef(false);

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
    setExpandedHunks({});
    activeHunkIdxRef.current = -1;
  }, [selectedPath]);

  const [annotations, setAnnotations] = useState<DiffAnnotation[]>([]);
  const [draftTarget, setDraftTarget] = useState<DraftTarget | null>(null);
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

  useEffect(() => {
    if (pickerOpen || !draftTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]:not(.task-review)')) return;
      if (embedded && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      setDraftTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draftTarget, embedded, onClose, pickerOpen]);

  const loadBundle = useCallback(
    async (preferredPath?: string | null) => {
      setLoadError(false);
      setLoadingBundle(true);
      setFileCache(new Map());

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
    if (loadingBundle || !selectedPath) {
      setLoadingFile(false);
      return;
    }
    if (fileCache.has(selectedPath)) {
      setLoadingFile(false);
      // Promote cache hit to MRU only when it is not already the newest entry
      const keys = Array.from(fileCache.keys());
      if (keys[keys.length - 1] !== selectedPath) {
        const existing = fileCache.get(selectedPath)!;
        setFileCache((prev) => touchLruDiffCache(prev, selectedPath, existing));
      }
      return;
    }
    let cancelled = false;
    setLoadingFile(true);
    void window.ukihashi
      .getWorktreeFileDiff(roomId, effectiveTargetId, selectedPath)
      .then((file) => {
        if (cancelled) return;
        setFileCache((prev) => touchLruDiffCache(prev, selectedPath, file));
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

  const activeFileIndex = useMemo(
    () => (selectedPath ? filteredFiles.findIndex((f) => f.path === selectedPath) : -1),
    [filteredFiles, selectedPath]
  );

  const activeFile = selectedPath ? (fileCache.get(selectedPath) ?? null) : null;
  const parsedLines = useMemo(
    () => (activeFile?.patch ? parseUnifiedPatch(activeFile.patch) : []),
    [activeFile?.patch]
  );
  const unifiedHunks = useMemo(() => groupUnifiedHunks(parsedLines), [parsedLines]);
  const splitRows = useMemo(
    () => (!compact && viewMode === 'split' ? buildSplitRows(parsedLines) : []),
    [compact, viewMode, parsedLines]
  );
  const splitHunks = useMemo(() => groupSplitHunks(splitRows), [splitRows]);
  const totalHunks = compact || viewMode === 'unified' ? unifiedHunks.length : splitHunks.length;

  const navigateFile = useCallback(
    (delta: number) => {
      if (filteredFiles.length <= 1) return;
      const baseIdx = activeFileIndex === -1 ? 0 : activeFileIndex;
      const nextIdx = baseIdx + delta;
      if (nextIdx < 0 || nextIdx >= filteredFiles.length) return;
      setSelectedPath(filteredFiles[nextIdx].path);
    },
    [filteredFiles, activeFileIndex]
  );

  const navigateHunk = useCallback(
    (delta: number) => {
      if (totalHunks === 0 || !viewportRef.current) return;
      let nextIdx: number;
      if (activeHunkIdxRef.current === -1) {
        nextIdx = delta > 0 ? 0 : totalHunks - 1;
      } else {
        nextIdx = Math.max(0, Math.min(totalHunks - 1, activeHunkIdxRef.current + delta));
      }
      activeHunkIdxRef.current = nextIdx;
      const el = viewportRef.current.querySelector<HTMLElement>(
        `[data-diff-hunk-index="${nextIdx}"]`
      );
      el?.scrollIntoView({ block: 'start' });
    },
    [totalHunks]
  );

  const handleNavKeyEvent = useCallback(
    (e: KeyboardEvent | React.KeyboardEvent) => {
      if (e.defaultPrevented || draftTarget || pickerOpen) return;
      if ('isComposing' in e && e.isComposing) return;
      if ('nativeEvent' in e && e.nativeEvent.isComposing) return;
      if (e.metaKey || e.ctrlKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.altKey && (e.code === 'BracketLeft' || e.key === '[')) {
        e.preventDefault();
        navigateFile(-1);
        return;
      }
      if (e.altKey && (e.code === 'BracketRight' || e.key === ']')) {
        e.preventDefault();
        navigateFile(1);
        return;
      }
      if (!e.altKey && !e.shiftKey && e.key === 'j') {
        e.preventDefault();
        navigateHunk(1);
        return;
      }
      if (!e.altKey && !e.shiftKey && e.key === 'k') {
        e.preventDefault();
        navigateHunk(-1);
      }
    },
    [draftTarget, pickerOpen, navigateFile, navigateHunk]
  );

  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]:not(.task-review)')) return;
      handleNavKeyEvent(e);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [embedded, handleNavKeyEvent]);

  const noteCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of annotations) {
      map.set(a.filePath, (map.get(a.filePath) ?? 0) + 1);
    }
    return map;
  }, [annotations]);

  // Index annotations for the currently visible file by `side:lineNumber` so hunks without notes receive `null`
  const fileNotesByAnchor = useMemo(() => {
    if (!selectedPath) return new Map<string, DiffAnnotation[]>();
    const map = new Map<string, DiffAnnotation[]>();
    for (const a of annotations) {
      if (a.filePath !== selectedPath) continue;
      const k = anchorKey(a.side, a.lineNumber);
      const list = map.get(k);
      if (list) list.push(a);
      else map.set(k, [a]);
    }
    return map;
  }, [annotations, selectedPath]);

  const unifiedNotesPerHunk = useMemo(() => {
    const perHunk = new Map<string, Map<string, DiffAnnotation[]>>();
    if (fileNotesByAnchor.size === 0) return perHunk;
    for (const hunk of unifiedHunks) {
      let hunkMap: Map<string, DiffAnnotation[]> | null = null;
      for (const line of hunk.lines) {
        const { side, lineNumber } = diffAnchor(line);
        const k = anchorKey(side, lineNumber);
        const notes = fileNotesByAnchor.get(k);
        if (notes && notes.length > 0) {
          if (!hunkMap) hunkMap = new Map();
          hunkMap.set(k, notes);
        }
      }
      if (hunkMap) perHunk.set(hunk.key, hunkMap);
    }
    return perHunk;
  }, [unifiedHunks, fileNotesByAnchor]);

  const splitNotesPerHunk = useMemo(() => {
    const perHunk = new Map<string, Map<string, DiffAnnotation[]>>();
    if (fileNotesByAnchor.size === 0) return perHunk;
    for (const hunk of splitHunks) {
      let hunkMap: Map<string, DiffAnnotation[]> | null = null;
      for (const row of hunk.rows) {
        if (row.left?.kind === 'del' && row.left.oldLine !== null) {
          const k = anchorKey('old', row.left.oldLine);
          const notes = fileNotesByAnchor.get(k);
          if (notes && notes.length > 0) {
            if (!hunkMap) hunkMap = new Map();
            hunkMap.set(k, notes);
          }
        }
        if (row.right && row.right.newLine !== null) {
          const k = anchorKey('new', row.right.newLine);
          const notes = fileNotesByAnchor?.get(k);
          if (notes && notes.length > 0) {
            if (!hunkMap) hunkMap = new Map();
            hunkMap.set(k, notes);
          }
        }
      }
      if (hunkMap) perHunk.set(hunk.key, hunkMap);
    }
    return perHunk;
  }, [splitHunks, fileNotesByAnchor]);

  const draftHunkKey = useMemo(() => {
    if (!draftTarget || !selectedPath || draftTarget.filePath !== selectedPath) return null;
    if (compact || viewMode === 'unified') {
      for (const hunk of unifiedHunks) {
        for (const line of hunk.lines) {
          const { side, lineNumber } = diffAnchor(line);
          if (side === draftTarget.side && lineNumber === draftTarget.lineNumber) {
            return hunk.key;
          }
        }
      }
    } else {
      for (const hunk of splitHunks) {
        for (const row of hunk.rows) {
          if (
            draftTarget.side === 'old' &&
            row.left?.kind === 'del' &&
            row.left.oldLine === draftTarget.lineNumber
          ) {
            return hunk.key;
          }
          if (
            draftTarget.side === 'new' &&
            row.right &&
            row.right.newLine === draftTarget.lineNumber
          ) {
            return hunk.key;
          }
        }
      }
    }
    return null;
  }, [draftTarget, selectedPath, compact, viewMode, unifiedHunks, splitHunks]);

  const openDraftForLine = useCallback(
    (line: ParsedDiffLine) => {
      if (!selectedPath || line.kind === 'hunk') return;
      const { side, lineNumber } = diffAnchor(line);
      setDraftTarget({
        filePath: selectedPath,
        lineNumber,
        side,
        codeSnippet: line.text,
        initialBody: '',
      });
    },
    [selectedPath]
  );

  const handleEditNote = useCallback((note: DiffAnnotation) => {
    setDraftTarget({
      filePath: note.filePath,
      lineNumber: note.lineNumber,
      side: note.side,
      codeSnippet: note.codeSnippet,
      editingId: note.id,
      initialBody: note.body,
    });
  }, []);

  const handleDeleteNote = useCallback((noteId: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== noteId));
  }, []);

  const handleCommitDraft = useCallback(
    (trimmedBody: string) => {
      setDraftTarget((curr) => {
        if (!curr || !trimmedBody) return curr;
        if (curr.editingId) {
          setAnnotations((prev) =>
            prev.map((a) => (a.id === curr.editingId ? { ...a, body: trimmedBody } : a))
          );
        } else {
          setAnnotations((prev) => [
            ...prev,
            {
              id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              filePath: curr.filePath,
              lineNumber: curr.lineNumber,
              side: curr.side,
              codeSnippet: curr.codeSnippet,
              body: trimmedBody,
            },
          ]);
        }
        return null;
      });
    },
    []
  );

  const handleCancelDraft = useCallback(() => {
    setDraftTarget(null);
  }, []);

  const handleToggleHunkExpand = useCallback((hunkKey: string) => {
    setExpandedHunks((prev) => ({ ...prev, [hunkKey]: !prev[hunkKey] }));
  }, []);

  const handleSplitScroll = useCallback((_side: 'left' | 'right', sourceEl: HTMLDivElement) => {
    if (syncingSplitScrollRef.current || !viewportRef.current) return;
    syncingSplitScrollRef.current = true;
    const targetScrollLeft = sourceEl.scrollLeft;
    const peers = viewportRef.current.querySelectorAll<HTMLDivElement>('[data-split-scroll]');
    for (const peer of peers) {
      if (peer !== sourceEl && peer.scrollLeft !== targetScrollLeft) {
        peer.scrollLeft = targetScrollLeft;
      }
    }
    requestAnimationFrame(() => {
      syncingSplitScrollRef.current = false;
    });
  }, []);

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

  const canPrevFile = activeFileIndex > 0;
  const canNextFile = activeFileIndex !== -1 && activeFileIndex < filteredFiles.length - 1;

  const paneBody = (
    <div
      tabIndex={embedded ? -1 : undefined}
      onKeyDown={embedded ? handleNavKeyEvent : undefined}
      className={
        embedded
          ? 'flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-[var(--ag-canvas)] text-[var(--ag-text)] outline-none'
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
          {/* Prev/Next File & Hunk Navigation */}
          {filteredFiles.length > 1 && (
            <div className="inline-flex items-center">
              <button
                type="button"
                disabled={!canPrevFile}
                onClick={() => navigateFile(-1)}
                title={tt('diffPrevFile')}
                aria-label={tt('diffPrevFile')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canNextFile}
                onClick={() => navigateFile(1)}
                title={tt('diffNextFile')}
                aria-label={tt('diffNextFile')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {totalHunks > 1 && (
            <div className="inline-flex items-center">
              <button
                type="button"
                onClick={() => navigateHunk(-1)}
                title={tt('diffPrevHunk')}
                aria-label={tt('diffPrevHunk')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigateHunk(1)}
                title={tt('diffNextHunk')}
                aria-label={tt('diffNextHunk')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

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
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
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
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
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

          {annotations.length > 0 ? (
            <TahoeButton
              variant="primary"
              size="compact"
              loading={sending}
              disabled={!!draftTarget}
              leadingIcon={<Send className="h-3.5 w-3.5" />}
              onClick={() => void handleSendAllFeedback()}
            >
              {compact
                ? t('sendNotesCompact', { count: annotations.length })
                : t(annotations.length === 1 ? 'sendNotesOne' : 'sendNotes', {
                    count: annotations.length,
                  })}
            </TahoeButton>
          ) : (
            !compact && (
              <span className="select-none px-1.5 text-[11px] text-[var(--ag-text-muted)]">
                {t('clickLineToAnnotate')}
              </span>
            )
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
            <TahoeButton
              variant="ghost"
              size="icon-compact"
              onClick={onClose}
              aria-label={t('closeDiffReviewAria')}
            >
              <X className="h-4 w-4" />
            </TahoeButton>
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
                {unifiedHunks.map((hunk) => (
                  <UnifiedDiffHunkBlock
                    key={hunk.key}
                    hunk={hunk}
                    compact={compact}
                    wrapLines={wrapLines}
                    expanded={Boolean(expandedHunks[hunk.key])}
                    agentName={agentName}
                    notesByAnchor={unifiedNotesPerHunk.get(hunk.key) ?? null}
                    draftTarget={draftHunkKey === hunk.key ? draftTarget : null}
                    onToggleExpand={handleToggleHunkExpand}
                    onOpenDraft={openDraftForLine}
                    onEditNote={handleEditNote}
                    onDeleteNote={handleDeleteNote}
                    onCommitDraft={handleCommitDraft}
                    onCancelDraft={handleCancelDraft}
                  />
                ))}
              </div>
            ) : (
              <div className="min-w-0">
                {splitHunks.map((hunk) => (
                  <SplitDiffHunkBlock
                    key={hunk.key}
                    hunk={hunk}
                    expanded={Boolean(expandedHunks[hunk.key])}
                    agentName={agentName}
                    notesByAnchor={splitNotesPerHunk.get(hunk.key) ?? null}
                    draftTarget={draftHunkKey === hunk.key ? draftTarget : null}
                    onSplitScroll={handleSplitScroll}
                    onToggleExpand={handleToggleHunkExpand}
                    onOpenDraft={openDraftForLine}
                    onEditNote={handleEditNote}
                    onDeleteNote={handleDeleteNote}
                    onCommitDraft={handleCommitDraft}
                    onCancelDraft={handleCancelDraft}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (embedded) return paneBody;

  return (
    <ModalBackdrop label={t('reviewDiff')} onClose={onClose} handleEscape={!draftTarget && !pickerOpen}>
      {paneBody}
    </ModalBackdrop>
  );
};

export const DiffReviewModal: React.FC<DiffReviewModalProps> = (props) => (
  <DiffReviewPane {...props} embedded={false} />
);
