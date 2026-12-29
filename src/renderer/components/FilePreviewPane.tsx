import { StableLabel } from './StableLabel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileWarning,
  FolderInput,
  FolderOpen,
  RefreshCw,
  WrapText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { WorkspaceFileContent } from '../../shared/types';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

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
    src && (/^https?:\/\//i.test(src) || /^data:/i.test(src)) ? src : null
  );

  useEffect(() => {
    if (!src) return;
    if (/^https?:\/\//i.test(src) || /^data:/i.test(src)) {
      setResolvedUrl(src);
      return;
    }
    let cancelled = false;
    const candidate = resolveRelativeLink(currentRelativePath, src) || src;
    void window.ukihashi.readMediaPreview(roomId, candidate).then((res) => {
      if (!cancelled && res.ok && res.dataUrl) {
        setResolvedUrl(res.dataUrl);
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
      className="my-3 max-h-[480px] max-w-full rounded-xl border border-[var(--ag-border)] object-contain shadow-sm"
    />
  );
};

export const FilePreviewPane: React.FC<FilePreviewPaneProps> = ({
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
  const [copiedContent, setCopiedContent] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [selectionRef, setSelectionRef] = useState<{ rangeLabel?: string; token: string } | null>(
    null
  );
  const contentRef = useRef<HTMLDivElement | null>(null);

  const loadFile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.ukihashi.readWorkspaceFile(roomId, filePath, worktreeId);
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
    setSelectionRef(null);
    void loadFile();
  }, [loadFile]);

  const handleSelectionCheck = () => {
    if (!onMentionFile || !contentRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      setSelectionRef(null);
      return;
    }
    const anchor = sel.anchorNode;
    const focus = sel.focusNode;
    if (!anchor || !focus || !contentRef.current.contains(anchor) || !contentRef.current.contains(focus)) {
      setSelectionRef(null);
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
      setSelectionRef({ rangeLabel, token: `${basePath}:${rangeLabel}` });
    } else {
      setSelectionRef({ token: basePath });
    }
  };

  const codeLines = useMemo(() => {
    if (!data?.ok || data.content === undefined) return [];
    return data.content.split(/\r?\n/);
  }, [data]);

  const displayPath = data?.relativePath || filePath;
  const pathParts = displayPath.split('/').filter(Boolean);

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

  const isMarkdown = data?.ok && data.kind === 'markdown';
  const isCode = data?.ok && data.kind === 'code';
  const isImage = data?.ok && data.kind === 'image';
  const isBinary = data?.ok && data.kind === 'binary';

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--ag-canvas)]">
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
            <button
              type="button"
              onClick={() => void loadFile()}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ag-border)] px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('retry')}
            </button>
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
                    return (
                      <a
                        {...props}
                        href={href}
                        onClick={(e) => {
                          if (!href) return;
                          e.preventDefault();
                          if (href.startsWith('#')) return;
                          if (isExternal) {
                            window.open(href, '_blank', 'noopener,noreferrer');
                            return;
                          }
                          if (onOpenLinkedFile) {
                            const resolved = resolveRelativeLink(displayPath, href) || href;
                            const name = resolved.split('/').pop() || resolved;
                            onOpenLinkedFile(resolved, name);
                          }
                        }}
                      >
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {data.content || ''}
              </ReactMarkdown>
            </div>
          </article>
        ) : isImage && data.dataUrl ? (
          <div className="flex min-h-full items-center justify-center p-8">
            <img
              src={data.dataUrl}
              alt={data.name || ''}
              className={
                imageFit === 'contain'
                  ? 'max-h-[calc(100vh-140px)] max-w-full rounded-xl border border-[var(--ag-border)] object-contain shadow-sm'
                  : 'rounded-xl border border-[var(--ag-border)] shadow-sm'
              }
            />
          </div>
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
                <button
                  type="button"
                  onClick={() => void onOpenExternal(data.absolutePath!)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t('openInDefaultApp')}
                </button>
              )}
              {data.absolutePath && onRevealPath && (
                <button
                  type="button"
                  onClick={() => void onRevealPath(data.absolutePath!)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--ag-border)] px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  {t('revealInFinder')}
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Code / Markdown Source Reader */
          <div className={`py-2.5 font-mono leading-[1.6] ${compact ? 'text-[11.5px]' : 'text-[12.5px]'}`}>
            {codeLines.map((line, idx) => (
              <div
                key={idx}
                data-line-number={idx + 1}
                className="flex hover:bg-[var(--ag-hover)]"
              >
                <span
                  className={`shrink-0 select-none text-right text-[10.5px] tabular-nums text-[var(--ag-text-muted)] opacity-60 ${
                    compact ? 'w-9 pr-2' : 'w-12 pr-3'
                  }`}
                >
                  {idx + 1}
                </span>
                <span
                  className={`min-w-0 flex-1 text-[var(--ag-text)] ${
                    compact ? 'pr-3' : 'pr-6'
                  } ${
                    softWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                  }`}
                >
                  {line.length > 0 ? line : ' '}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
