import { StableLabel } from './StableLabel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  FileWarning,
  FolderInput,
  FolderOpen,
  Music,
  RefreshCw,
  Search,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { WorkspaceFileContent } from '../../shared/types';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';
import { LanguageFileIcon } from './FileTypeIcons';
import { TahoeButton } from './TahoePrimitives';

interface FilePreviewPaneProps {
  roomId: string;
  filePath: string;
  worktreeId?: string | null;
  hasWorkspace?: boolean;
  compact?: boolean;
  onMentionFile?: (relativePathOrRef: string) => void;
  onSavedToWorkspace?: (relativePath: string, name: string) => void;
  onOpenLinkedFile?: (resolvedRelativeOrRaw: string, name?: string) => void;
  onOpenExternal?: (absolutePath: string) => Promise<void>;
  onRevealPath?: (absolutePath: string) => Promise<void>;
}

type MediaAwareResult = {
  mediaUrl?: string;
  dataUrl?: string;
};

const LINES_PER_CHUNK = 150;
const INITIAL_VISIBLE_LINES = 2000;
const REVEAL_LINES_STEP = 2000;

function resolveMediaSrc(res: MediaAwareResult | null | undefined): string | null {
  return res?.mediaUrl || res?.dataUrl || null;
}

function stripMediaWidthParam(url: string): string {
  if (!/^ukihashi-media:\/\//i.test(url)) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('w');
    return parsed.toString();
  } catch {
    return url.replace(/([?&])w=\d+(&?)/, (_m, sep: string, trail: string) =>
      trail ? sep : ''
    );
  }
}

function formatSize(bytes?: number): string {
  if (bytes === undefined || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function resolveRelativeLink(currentRelativePath: string, href: string): string {
  const cleanHref = href.split('#')[0]?.split('?')[0] ?? '';
  if (!cleanHref) return '';
  if (cleanHref.startsWith('/') || cleanHref.startsWith('~/')) return cleanHref;
  const baseParts = currentRelativePath.split('/').slice(0, -1);
  for (const part of cleanHref.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

function renderHighlightedLine(line: string, query: string, isActiveMatchLine: boolean): React.ReactNode {
  if (!line) return ' ';
  if (!query) return line;
  const lowerLine = line.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = lowerLine.indexOf(lowerQuery, cursor);
  if (matchIdx === -1) return line;

  let key = 0;
  while (matchIdx !== -1) {
    if (matchIdx > cursor) {
      parts.push(line.slice(cursor, matchIdx));
    }
    const end = matchIdx + query.length;
    parts.push(
      <mark
        key={key++}
        className={
          isActiveMatchLine
            ? 'rounded-sm bg-amber-400/50 px-0.5 text-[var(--ag-text)] dark:bg-amber-400/40'
            : 'rounded-sm bg-amber-300/25 px-0.5 text-[var(--ag-text)] dark:bg-amber-400/20'
        }
      >
        {line.slice(matchIdx, end)}
      </mark>
    );
    cursor = end;
    matchIdx = lowerLine.indexOf(lowerQuery, cursor);
  }
  if (cursor < line.length) {
    parts.push(line.slice(cursor));
  }
  return parts;
}

const DocCodePre: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children, ...props }) => {
  const { t } = useT(toolsMessages);
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    const text = extractText(children).replace(/\n$/, '');
    void navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="group/code relative my-3">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] opacity-0 transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)] group-hover/code:opacity-100"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
        <StableLabel labels={[t('copy'), t('copied')]} index={copied ? 1 : 0} />
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
};

const DocImage: React.FC<{
  roomId: string;
  currentRelativePath: string;
  src?: string;
  alt?: string;
}> = ({ roomId, currentRelativePath, src, alt }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    src && (/^https?:\/\//i.test(src) || /^data:/i.test(src) || /^ukihashi-media:/i.test(src))
      ? src
      : null
  );

  useEffect(() => {
    if (!src) return;
    if (/^https?:\/\//i.test(src) || /^data:/i.test(src) || /^ukihashi-media:/i.test(src)) {
      setResolvedUrl(src);
      return;
    }
    let cancelled = false;
    const candidate = resolveRelativeLink(currentRelativePath, src) || src;
    void window.ukihashi
      .readMediaPreview(roomId, candidate, { preferUrl: true, maxWidth: 1200 })
      .then((res) => {
        if (!cancelled && res.ok) {
          const nextUrl = resolveMediaSrc(res as MediaAwareResult);
          if (nextUrl) setResolvedUrl(nextUrl);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, currentRelativePath, src]);

  if (!resolvedUrl) {
    return (
      <span className="inline-flex items-center rounded border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--ag-text-muted)]">
        {alt || src}
      </span>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt || ''}
      decoding="async"
      className="my-3 max-h-[480px] max-w-full rounded-xl border border-[var(--ag-border)] object-contain shadow-sm"
    />
  );
};

interface CodeLinesViewProps {
  lines: string[];
  visibleLimit: number;
  compact: boolean;
  softWrap: boolean;
  selectedRange: { start: number; end: number } | null;
  searchQuery: string;
  activeMatchLine: number | null;
  canSelectLines: boolean;
  lineSelectTitle: string;
  onLineNumberClick: (lineNumber: number, shiftKey: boolean) => void;
  onShowMore: () => void;
  onShowAll: () => void;
  showMoreLabel: string;
  showAllLabel: string;
}

const CodeLinesView = React.memo<CodeLinesViewProps>(function CodeLinesView({
  lines,
  visibleLimit,
  compact,
  softWrap,
  selectedRange,
  searchQuery,
  activeMatchLine,
  canSelectLines,
  lineSelectTitle,
  onLineNumberClick,
  onShowMore,
  onShowAll,
  showMoreLabel,
  showAllLabel,
}) {
  const visibleCount = Math.min(lines.length, visibleLimit);
  const chunks = useMemo(() => {
    const out: Array<{ startIdx: number; slice: string[] }> = [];
    for (let startIdx = 0; startIdx < visibleCount; startIdx += LINES_PER_CHUNK) {
      out.push({
        startIdx,
        slice: lines.slice(startIdx, Math.min(visibleCount, startIdx + LINES_PER_CHUNK)),
      });
    }
    return out;
  }, [lines, visibleCount]);

  const remaining = Math.max(0, lines.length - visibleCount);

  return (
    <div
      className={`py-2.5 font-mono leading-[1.6] ${compact ? 'text-[11.5px]' : 'text-[12.5px]'}`}
    >
      {chunks.map((chunk) => (
        <div
          key={chunk.startIdx}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: 'auto 3000px',
          }}
        >
          {chunk.slice.map((line, offset) => {
            const lineNumber = chunk.startIdx + offset + 1;
            const isSelected =
              selectedRange !== null &&
              lineNumber >= selectedRange.start &&
              lineNumber <= selectedRange.end;
            const isActiveMatch = activeMatchLine === lineNumber;

            return (
              <div
                key={lineNumber}
                data-line-number={lineNumber}
                className={`flex ${
                  isSelected
                    ? 'bg-[var(--ag-active)]'
                    : isActiveMatch
                      ? 'bg-[var(--ag-subtle)]'
                      : 'hover:bg-[var(--ag-hover)]'
                }`}
              >
                {canSelectLines ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLineNumberClick(lineNumber, e.shiftKey);
                    }}
                    title={lineSelectTitle}
                    className={`shrink-0 cursor-pointer select-none text-right text-[10.5px] tabular-nums transition-colors ${
                      compact ? 'w-9 pr-2' : 'w-12 pr-3'
                    } ${
                      isSelected
                        ? 'font-semibold text-[var(--ag-text)] opacity-100'
                        : 'text-[var(--ag-text-muted)] opacity-60 hover:text-[var(--ag-text)] hover:opacity-100'
                    }`}
                  >
                    {lineNumber}
                  </button>
                ) : (
                  <span
                    className={`shrink-0 select-none text-right text-[10.5px] tabular-nums text-[var(--ag-text-muted)] opacity-60 ${
                      compact ? 'w-9 pr-2' : 'w-12 pr-3'
                    }`}
                  >
                    {lineNumber}
                  </span>
                )}
                <span
                  className={`min-w-0 flex-1 text-[var(--ag-text)] ${
                    compact ? 'pr-3' : 'pr-6'
                  } ${softWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
                >
                  {renderHighlightedLine(line, searchQuery, isActiveMatch)}
                </span>
              </div>
            );
          })}
        </div>
      ))}

      {remaining > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--ag-border)] px-4 py-3 font-sans">
          <TahoeButton variant="secondary" size="compact" onClick={onShowMore}>
            {showMoreLabel}
          </TahoeButton>
          <TahoeButton variant="ghost" size="compact" onClick={onShowAll}>
            {showAllLabel}
          </TahoeButton>
        </div>
      )}
    </div>
  );
});

const FilePreviewPaneInner: React.FC<FilePreviewPaneProps> = ({
  roomId,
  filePath,
  worktreeId = null,
  hasWorkspace = false,
  compact = false,
  onMentionFile,
  onSavedToWorkspace,
  onOpenLinkedFile,
  onOpenExternal,
  onRevealPath,
}) => {
  const { t } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const [data, setData] = useState<WorkspaceFileContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingToWorkspace, setSavingToWorkspace] = useState(false);
  const [mdMode, setMdMode] = useState<'rendered' | 'source'>('rendered');
  const [softWrap, setSoftWrap] = useState(true);
  const [imageFit, setImageFit] = useState<'contain' | 'actual'>('contain');
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);
  const [copiedContent, setCopiedContent] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [selectionRef, setSelectionRef] = useState<{ rangeLabel?: string; token: string } | null>(
    null
  );
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number } | null>(null);
  const anchorLineRef = useRef<number | null>(null);

  const [visibleLineLimit, setVisibleLineLimit] = useState(INITIAL_VISIBLE_LINES);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const loadFile = useCallback(async () => {
    setLoading(true);
    try {
      const trimmed = filePath.trim();
      const isDirectUrl =
        /^https?:\/\//i.test(trimmed) ||
        /^data:image\//i.test(trimmed) ||
        /^ukihashi-media:\/\//i.test(trimmed);
      if (isDirectUrl) {
        const cleanUrl = trimmed.split('?')[0]?.split('#')[0] ?? trimmed;
        const name = cleanUrl.split('/').filter(Boolean).pop() || 'image';
        const lower = cleanUrl.toLowerCase();
        const kind: WorkspaceFileContent['kind'] = /\.(mp4|mov|webm|m4v|ogv)$/.test(lower)
          ? 'video'
          : /\.(mp3|wav|m4a|aac|ogg|flac)$/.test(lower)
            ? 'audio'
            : /\.pdf$/.test(lower)
              ? 'pdf'
              : 'image';
        setData({
          ok: true,
          kind,
          name,
          relativePath: name,
          mediaUrl: trimmed,
        });
        return;
      }
      const res = await window.ukihashi.readWorkspaceFile(roomId, filePath, worktreeId, {
        preferUrl: true,
        maxWidth: 1600,
      });
      setData(res);
    } catch (err) {
      setData({ ok: false, error: (err as Error).message || tRef.current('fileReadFailed') });
    } finally {
      setLoading(false);
    }
  }, [roomId, filePath, worktreeId]);

  useEffect(() => {
    setMdMode('rendered');
    setImageFit('contain');
    setImageDims(null);
    setSelectionRef(null);
    setSelectedRange(null);
    anchorLineRef.current = null;
    setVisibleLineLimit(INITIAL_VISIBLE_LINES);
    setFindOpen(false);
    setFindQuery('');
    setActiveMatchIdx(0);
    void loadFile();
  }, [loadFile]);

  const codeLines = useMemo(() => {
    if (!data?.ok || data.content === undefined) return [];
    return data.content.split(/\r?\n/);
  }, [data]);

  const displayPath = data?.relativePath || filePath;
  const pathParts = displayPath.split('/').filter(Boolean);

  const isMarkdown = Boolean(data?.ok && data.kind === 'markdown');
  const isCode = Boolean(data?.ok && data.kind === 'code');
  const isImage = Boolean(data?.ok && data.kind === 'image');
  const isVideo = Boolean(data?.ok && data.kind === 'video');
  const isAudio = Boolean(data?.ok && data.kind === 'audio');
  const isPdf = Boolean(data?.ok && data.kind === 'pdf');
  const isBinary = Boolean(data?.ok && data.kind === 'binary');
  const mediaSrc = useMemo(() => {
    if (!isImage && !isVideo && !isAudio && !isPdf) return null;
    return resolveMediaSrc(data as (WorkspaceFileContent & MediaAwareResult) | null);
  }, [isImage, isVideo, isAudio, isPdf, data]);
  const imageSrc = useMemo(() => {
    if (!isImage || !mediaSrc) return null;
    return imageFit === 'actual' ? stripMediaWidthParam(mediaSrc) : mediaSrc;
  }, [isImage, mediaSrc, imageFit]);
  const canSearch = Boolean(isCode || isMarkdown);

  const trimmedFindQuery = findOpen ? findQuery.trim() : '';
  const matchLines = useMemo(() => {
    if (!trimmedFindQuery) return [];
    const needle = trimmedFindQuery.toLowerCase();
    const hits: number[] = [];
    for (let i = 0; i < codeLines.length; i++) {
      if (codeLines[i].toLowerCase().includes(needle)) {
        hits.push(i + 1);
      }
    }
    return hits;
  }, [codeLines, trimmedFindQuery]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [trimmedFindQuery]);

  const activeMatchLine =
    matchLines.length > 0 ? matchLines[Math.min(activeMatchIdx, matchLines.length - 1)] : null;

  // Ensure active match line is within progressive reveal window and scrolled into view
  useEffect(() => {
    if (activeMatchLine === null) return;
    if (activeMatchLine > visibleLineLimit) {
      setVisibleLineLimit(Math.ceil(activeMatchLine / REVEAL_LINES_STEP) * REVEAL_LINES_STEP);
      return;
    }
    const raf = requestAnimationFrame(() => {
      const target = contentRef.current?.querySelector<HTMLElement>(
        `[data-line-number="${activeMatchLine}"]`
      );
      target?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeMatchLine, visibleLineLimit, mdMode]);

  const openFindBar = useCallback(() => {
    if (!canSearch) return;
    if (isMarkdown && mdMode === 'rendered') {
      setMdMode('source');
    }
    setFindOpen(true);
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, [canSearch, isMarkdown, mdMode]);

  const closeFindBar = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    setActiveMatchIdx(0);
    requestAnimationFrame(() => rootRef.current?.focus());
  }, []);

  const stepMatch = useCallback(
    (delta: number) => {
      if (matchLines.length === 0) return;
      setActiveMatchIdx((curr) => (curr + delta + matchLines.length) % matchLines.length);
    },
    [matchLines.length]
  );

  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (!canSearch) return;
        e.preventDefault();
        e.stopPropagation();
        openFindBar();
      } else if (e.key === 'Escape' && findOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar();
      }
    },
    [canSearch, openFindBar, findOpen, closeFindBar]
  );

  const handleLineNumberClick = useCallback(
    (lineNumber: number, shiftKey: boolean) => {
      if (!onMentionFile) return;
      const basePath = data?.relativePath || filePath;
      if (shiftKey && anchorLineRef.current !== null) {
        const start = Math.min(anchorLineRef.current, lineNumber);
        const end = Math.max(anchorLineRef.current, lineNumber);
        const rangeLabel = start === end ? `L${start}` : `L${start}-L${end}`;
        setSelectedRange({ start, end });
        setSelectionRef({ rangeLabel, token: `${basePath}:${rangeLabel}` });
        return;
      }
      if (selectedRange && selectedRange.start === lineNumber && selectedRange.end === lineNumber) {
        anchorLineRef.current = null;
        setSelectedRange(null);
        setSelectionRef(null);
        return;
      }
      anchorLineRef.current = lineNumber;
      setSelectedRange({ start: lineNumber, end: lineNumber });
      setSelectionRef({ rangeLabel: `L${lineNumber}`, token: `${basePath}:L${lineNumber}` });
    },
    [data?.relativePath, filePath, onMentionFile, selectedRange]
  );

  const handleSelectionCheck = () => {
    if (!onMentionFile || !contentRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      if (!selectedRange) setSelectionRef(null);
      return;
    }
    const anchor = sel.anchorNode;
    const focus = sel.focusNode;
    if (
      !anchor ||
      !focus ||
      !contentRef.current.contains(anchor) ||
      !contentRef.current.contains(focus)
    ) {
      if (!selectedRange) setSelectionRef(null);
      return;
    }
    const findLine = (node: Node): number | null => {
      const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
      const lineEl = el?.closest<HTMLElement>('[data-line-number]');
      if (!lineEl) return null;
      const n = Number(lineEl.dataset.lineNumber);
      return Number.isFinite(n) ? n : null;
    };
    const l1 = findLine(anchor);
    const l2 = findLine(focus);
    const basePath = data?.relativePath || filePath;
    if (l1 !== null && l2 !== null) {
      const start = Math.min(l1, l2);
      const end = Math.max(l1, l2);
      const rangeLabel = start === end ? `L${start}` : `L${start}-L${end}`;
      setSelectedRange({ start, end });
      setSelectionRef({ rangeLabel, token: `${basePath}:${rangeLabel}` });
    } else {
      setSelectedRange(null);
      setSelectionRef({ token: basePath });
    }
  };

  const handleCopyContent = () => {
    if (!data?.content) return;
    void navigator.clipboard.writeText(data.content);
    setCopiedContent(true);
    window.setTimeout(() => setCopiedContent(false), 1500);
  };

  const handleCopyPath = () => {
    void navigator.clipboard.writeText(data?.relativePath || filePath);
    setCopiedPath(true);
    window.setTimeout(() => setCopiedPath(false), 1500);
  };

  const handleShowMoreLines = useCallback(() => {
    setVisibleLineLimit((prev) => prev + REVEAL_LINES_STEP);
  }, []);

  const handleShowAllLines = useCallback(() => {
    setVisibleLineLimit(codeLines.length);
  }, [codeLines.length]);

  const remainingLines = Math.max(0, codeLines.length - visibleLineLimit);

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={handleContainerKeyDown}
      className="flex min-h-0 flex-1 flex-col bg-[var(--ag-canvas)] outline-none"
    >
      {/* Ultra-lightweight Orca-style Breadcrumb Strip (34px) */}
      <div
        className={`flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] text-xs ${
          compact ? 'px-2.5' : 'px-4'
        }`}
      >
        {/* Left: Breadcrumb + meta */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyPath}
            title={t('fileClickCopyPath', { path: displayPath })}
            className="group flex min-w-0 items-center gap-1 rounded px-1 py-0.5 font-mono text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            {compact && pathParts.length > 2 ? (
              <>
                <span className="text-[var(--ag-text-muted)] opacity-60">…/</span>
                <span className="max-w-[72px] truncate text-[var(--ag-text-muted)]">
                  {pathParts[pathParts.length - 2]}
                </span>
                <span className="text-[var(--ag-text-muted)] opacity-55">/</span>
                <span className="truncate font-semibold text-[var(--ag-text)]">
                  {pathParts[pathParts.length - 1]}
                </span>
              </>
            ) : (
              pathParts.map((part, idx) => {
                const isLast = idx === pathParts.length - 1;
                return (
                  <React.Fragment key={`${idx}:${part}`}>
                    {idx > 0 && <span className="text-[var(--ag-text-muted)] opacity-55">/</span>}
                    <span
                      className={
                        isLast
                          ? 'truncate font-semibold text-[var(--ag-text)]'
                          : 'max-w-[110px] truncate text-[var(--ag-text-muted)]'
                      }
                    >
                      {part}
                    </span>
                  </React.Fragment>
                );
              })
            )}
            {copiedPath && <Check className="ml-0.5 h-3 w-3 shrink-0 text-emerald-500" />}
          </button>

          {!compact && data?.ok && (
            <div className="hidden items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)] sm:flex">
              {isImage && imageDims && (
                <span>
                  {imageDims.w}×{imageDims.h}
                </span>
              )}
              {data.lineCount !== undefined && (
                <span>
                  {data.lineCount === 1
                    ? t('fileLineCountOne')
                    : t('fileLineCount', { count: data.lineCount })}
                </span>
              )}
              {data.sizeBytes !== undefined && <span>· {formatSize(data.sizeBytes)}</span>}
            </div>
          )}
        </div>

        {/* Right: Mode switcher + actions */}
        <div className="flex shrink-0 items-center gap-0.5">
          {data?.ok && onMentionFile && (
            <button
              type="button"
              onClick={() => {
                if (selectionRef) {
                  onMentionFile(selectionRef.token);
                  setSelectionRef(null);
                  setSelectedRange(null);
                  anchorLineRef.current = null;
                  window.getSelection()?.removeAllRanges();
                } else {
                  onMentionFile(displayPath);
                }
              }}
              title={
                selectionRef
                  ? selectionRef.rangeLabel
                    ? t('fileMentionRangeToChat', { range: selectionRef.rangeLabel })
                    : t('fileMentionThisToChat')
                  : t('fileMentionPathToChat')
              }
              className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition ${
                selectionRef
                  ? 'bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <AtSign className="h-3 w-3" />
              {selectionRef ? (
                <span>
                  {selectionRef.rangeLabel
                    ? t('fileQuoteRange', { range: selectionRef.rangeLabel })
                    : t('fileQuoteThisFile')}
                </span>
              ) : (
                !compact && <span>{t('fileMention')}</span>
              )}
            </button>
          )}
          {data?.ok && data.outsideWorkspace && hasWorkspace && data.absolutePath && (
            <button
              type="button"
              disabled={savingToWorkspace}
              onClick={async () => {
                if (!data.absolutePath || savingToWorkspace) return;
                setSavingToWorkspace(true);
                try {
                  const res = await window.ukihashi.copyFileToWorkspace(roomId, data.absolutePath);
                  if (res.ok && res.relativePath && res.name) {
                    onSavedToWorkspace?.(res.relativePath, res.name);
                  }
                } finally {
                  setSavingToWorkspace(false);
                }
              }}
              title={t('fileSaveToProjectTitle')}
              className="mr-1 inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-accent-soft)] px-2 text-[11px] font-medium text-[var(--ag-accent)] transition hover:opacity-85 disabled:opacity-50"
            >
              <FolderInput className="h-3 w-3" />
              {savingToWorkspace ? t('savingEllipsis') : t('fileSaveToProject')}
            </button>
          )}

          {isMarkdown && (
            <div className="mr-0.5 flex items-center rounded-md bg-[var(--ag-hover)] p-0.5">
              <button
                type="button"
                onClick={() => setMdMode('rendered')}
                title={t('fileMdRenderedTitle')}
                className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition ${
                  mdMode === 'rendered'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <BookOpen className="h-3 w-3" />
                {!compact && t('fileMdRendered')}
              </button>
              <button
                type="button"
                onClick={() => setMdMode('source')}
                title={t('fileMdSourceTitle')}
                className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition ${
                  mdMode === 'source'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Code2 className="h-3 w-3" />
                {!compact && t('fileMdSource')}
              </button>
            </div>
          )}

          {canSearch && (
            <button
              type="button"
              onClick={() => (findOpen ? closeFindBar() : openFindBar())}
              title={t('fileFindTitle')}
              aria-label={t('fileFindTitle')}
              aria-pressed={findOpen}
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition ${
                findOpen
                  ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <Search className="h-3 w-3" />
            </button>
          )}

          {(isCode || (isMarkdown && mdMode === 'source')) && (
            <button
              type="button"
              onClick={() => setSoftWrap((v) => !v)}
              title={softWrap ? t('fileSoftWrapOffTitle') : t('fileSoftWrapOnTitle')}
              className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] transition ${
                softWrap
                  ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <WrapText className="h-3 w-3" />
              {!compact && t('fileSoftWrap')}
            </button>
          )}

          {isImage && (
            <button
              type="button"
              onClick={() => setImageFit((f) => (f === 'contain' ? 'actual' : 'contain'))}
              title={imageFit === 'contain' ? t('fileImageActualTitle') : t('fileImageFitTitle')}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {imageFit === 'contain' ? (
                <>
                  <ZoomIn className="h-3 w-3" />
                  100%
                </>
              ) : (
                <>
                  <ZoomOut className="h-3 w-3" />
                  {t('fileImageFit')}
                </>
              )}
            </button>
          )}

          {(isMarkdown || isCode) && (
            <button
              type="button"
              onClick={handleCopyContent}
              title={t('fileCopyContentTitle')}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {copiedContent ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {!compact && <StableLabel labels={[t('copy'), t('copied')]} index={copiedContent ? 1 : 0} />}
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadFile()}
            title={t('fileReloadTitle')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {data?.absolutePath && onRevealPath && (
            <button
              type="button"
              onClick={() => void onRevealPath(data.absolutePath!)}
              title={t('revealInFinder')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <FolderOpen className="h-3 w-3" />
            </button>
          )}

          {data?.absolutePath && onOpenExternal && (
            <button
              type="button"
              onClick={() => void onOpenExternal(data.absolutePath!)}
              title={t('openInDefaultAppTitle')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Compact Find-in-file Bar (⌘F) */}
      {findOpen && canSearch && (
        <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] px-3 text-xs">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                closeFindBar();
              }
            }}
            placeholder={t('fileFindPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
          />
          {trimmedFindQuery && (
            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
              {matchLines.length > 0
                ? `${Math.min(activeMatchIdx + 1, matchLines.length)}/${matchLines.length}`
                : t('fileFindNoMatches')}
            </span>
          )}
          <button
            type="button"
            disabled={matchLines.length === 0}
            onClick={() => stepMatch(-1)}
            title={t('fileFindPrev')}
            aria-label={t('fileFindPrev')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-35"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={matchLines.length === 0}
            onClick={() => stepMatch(1)}
            title={t('fileFindNext')}
            aria-label={t('fileFindNext')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-35"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={closeFindBar}
            title={t('fileFindClose')}
            aria-label={t('fileFindClose')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Truncated notice */}
      {data?.ok && data.truncated && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-subtle)] px-4 py-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
            {t('fileTruncatedNotice', { size: formatSize(data.sizeBytes) })}
          </span>
          {data.absolutePath && onOpenExternal && (
            <button
              type="button"
              onClick={() => void onOpenExternal(data.absolutePath!)}
              className="shrink-0 font-medium text-[var(--ag-text)] underline decoration-[var(--ag-border-strong)] underline-offset-2 transition hover:decoration-[var(--ag-text)]"
            >
              {t('openInExternalEditor')}
            </button>
          )}
        </div>
      )}

      {/* Main Content */}
      <div
        ref={contentRef}
        onMouseUp={handleSelectionCheck}
        onKeyUp={handleSelectionCheck}
        className="min-h-0 flex-1 overflow-auto"
      >
        {loading && !data ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--ag-text-muted)]">
            {t('fileLoading')}
          </div>
        ) : !data || !data.ok ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]">
              <FileWarning className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-[var(--ag-text)]">
              {t('filePreviewUnavailable')}
            </p>
            <p className="mt-1 max-w-md text-xs text-[var(--ag-text-muted)]">
              {data?.error || t('filePreviewUnavailableDesc')}
            </p>
            <TahoeButton
              variant="secondary"
              size="compact"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadFile()}
              className="mt-4"
            >
              {t('retry')}
            </TahoeButton>
          </div>
        ) : isMarkdown && mdMode === 'rendered' ? (
          <article className={`mx-auto w-full max-w-[780px] ${compact ? 'px-4 py-4' : 'px-8 py-7'}`}>
            <div
              className={`prose-ukihashi prose-ukihashi-doc ${
                compact ? 'text-[13px] leading-[1.68]' : 'text-[14px] leading-[1.75]'
              }`}
            >
              <ReactMarkdown
                remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
                components={{
                  pre: DocCodePre,
                  img: ({ src, alt }) => (
                    <DocImage
                      roomId={roomId}
                      currentRelativePath={displayPath}
                      src={src}
                      alt={alt}
                    />
                  ),
                  a: ({ href, children, ...props }) => {
                    const isExternal = Boolean(href && /^https?:\/\//i.test(href));
                    const isLocalFile = Boolean(href && !isExternal && !href.startsWith('#'));
                    const resolved = isLocalFile && href ? resolveRelativeLink(displayPath, href) || href : '';
                    return (
                      <a
                        {...props}
                        href={href}
                        className={isLocalFile ? 'ukihashi-file-link' : props.className}
                        onClick={(e) => {
                          if (!href) return;
                          e.preventDefault();
                          if (href.startsWith('#')) return;
                          if (isExternal) {
                            window.open(href, '_blank', 'noopener,noreferrer');
                            return;
                          }
                          if (onOpenLinkedFile && isLocalFile) {
                            const name = resolved.split('/').pop() || resolved;
                            onOpenLinkedFile(resolved, name);
                          }
                        }}
                      >
                        {isLocalFile && (
                          <LanguageFileIcon
                            nameOrPath={resolved}
                            className="h-[0.95em] w-[0.95em] shrink-0 translate-y-[0.5px]"
                          />
                        )}
                        <span>{children}</span>
                      </a>
                    );
                  },
                }}
              >
                {data.content || ''}
              </ReactMarkdown>
            </div>
          </article>
        ) : isImage && imageSrc ? (
          <div className="flex min-h-full items-center justify-center p-6">
            <button
              type="button"
              onClick={() => setImageFit((f) => (f === 'contain' ? 'actual' : 'contain'))}
              title={imageFit === 'contain' ? t('fileImageActualTitle') : t('fileImageFitTitle')}
              className={`relative block overflow-hidden rounded-xl bg-[var(--ag-subtle)] shadow-[0_2px_12px_rgba(0,0,0,0.08)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.4)] ${
                imageFit === 'contain' ? 'cursor-zoom-in' : 'cursor-zoom-out'
              }`}
            >
              <img
                src={imageSrc}
                alt={data.name || ''}
                decoding="async"
                onLoad={(e) => {
                  const el = e.currentTarget;
                  if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                    setImageDims({ w: el.naturalWidth, h: el.naturalHeight });
                  }
                }}
                className={
                  imageFit === 'contain'
                    ? 'block max-h-[calc(100vh-140px)] max-w-full object-contain'
                    : 'block'
                }
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.08] dark:ring-white/[0.1]"
              />
            </button>
          </div>
        ) : isVideo && mediaSrc ? (
          <div className="flex min-h-full items-center justify-center p-6">
            <div className="relative overflow-hidden rounded-xl bg-black shadow-[0_4px_20px_rgba(0,0,0,0.18)]">
              <video
                key={mediaSrc}
                src={mediaSrc}
                controls
                playsInline
                preload="metadata"
                className="block max-h-[calc(100vh-140px)] max-w-full outline-none"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.1] dark:ring-white/[0.12]"
              />
            </div>
          </div>
        ) : isAudio && mediaSrc ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="ukihashi-card flex w-full max-w-[380px] flex-col items-center gap-3 rounded-2xl p-5 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
                <Music className="h-5 w-5" />
              </span>
              <div className="min-w-0 max-w-full">
                <div className="truncate text-[13px] font-semibold text-[var(--ag-text)]">
                  {data.name}
                </div>
                {data.sizeBytes !== undefined && (
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                    {formatSize(data.sizeBytes)}
                  </div>
                )}
              </div>
              <audio
                key={mediaSrc}
                src={mediaSrc}
                controls
                preload="metadata"
                className="mt-1 w-full"
              />
            </div>
          </div>
        ) : isPdf && mediaSrc ? (
          <iframe
            key={mediaSrc}
            src={mediaSrc}
            title={data.name || displayPath}
            className="h-full w-full border-0 bg-[var(--ag-subtle)]"
          />
        ) : isBinary ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
              <FileWarning className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-[var(--ag-text)]">{data.name}</p>
            <p className="mt-1 text-xs text-[var(--ag-text-muted)]">
              {t('fileBinaryNotice', { size: formatSize(data.sizeBytes) })}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {data.absolutePath && onOpenExternal && (
                <TahoeButton
                  variant="secondary"
                  size="compact"
                  leadingIcon={<ExternalLink className="h-3.5 w-3.5" />}
                  onClick={() => void onOpenExternal(data.absolutePath!)}
                >
                  {t('openInDefaultApp')}
                </TahoeButton>
              )}
              {data.absolutePath && onRevealPath && (
                <TahoeButton
                  variant="ghost"
                  size="compact"
                  leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}
                  onClick={() => void onRevealPath(data.absolutePath!)}
                >
                  {t('revealInFinder')}
                </TahoeButton>
              )}
            </div>
          </div>
        ) : (
          /* Code / Markdown Source Reader */
          <CodeLinesView
            lines={codeLines}
            visibleLimit={visibleLineLimit}
            compact={compact}
            softWrap={softWrap}
            selectedRange={selectedRange}
            searchQuery={trimmedFindQuery}
            activeMatchLine={activeMatchLine}
            canSelectLines={Boolean(onMentionFile)}
            lineSelectTitle={t('fileLineSelectTitle')}
            onLineNumberClick={handleLineNumberClick}
            onShowMore={handleShowMoreLines}
            onShowAll={handleShowAllLines}
            showMoreLabel={t('fileShowMoreLines', { count: remainingLines })}
            showAllLabel={t('fileShowAllLines', { count: codeLines.length })}
          />
        )}
      </div>
    </div>
  );
};

export const FilePreviewPane = React.memo(FilePreviewPaneInner);
