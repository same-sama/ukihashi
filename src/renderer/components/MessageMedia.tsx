import { StableLabel } from './StableLabel';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  File,
  FileArchive,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  X,
  ZoomIn,
} from 'lucide-react';
import type { MediaPreviewResult, Message, MessageAttachment } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';

export interface LightboxImage {
  dataUrl: string;
  name: string;
  path: string;
  sizeBytes?: number;
}

export interface DisplayAttachment {
  id: string;
  name: string;
  path: string;
  kind: 'image' | 'file';
  sizeBytes?: number;
  explicit: boolean;
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
const CODE_EXTS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift',
  'c', 'cpp', 'h', 'hpp', 'cs', 'php', 'vue', 'svelte',
  'sh', 'bash', 'zsh', 'css', 'scss', 'less', 'html', 'sql',
]);
const CONFIG_EXTS = new Set(['json', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'ini', 'env', 'conf', 'lock']);
const TEXT_EXTS = new Set(['md', 'mdx', 'markdown', 'txt', 'log', 'pdf', 'doc', 'docx', 'rtf']);
const SHEET_EXTS = new Set(['csv', 'tsv', 'xls', 'xlsx', 'numbers']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'dmg', 'pkg']);
const AUTO_CAPTION_RE =
  /^(?:发送了\s+\d+\s+个(?:图片|附件)|Sent\s+\d+\s+(?:images?|attachments?|files?)|\d+\s*(?:枚|件|個)の(?:画像|添付ファイル|ファイル)を送信しました)$/i;

const PREVIEW_CACHE_MAX_ENTRIES = 25;
const PREVIEW_CACHE_MAX_BYTES = 20 * 1024 * 1024;

export type ExtendedMediaPreviewResult = MediaPreviewResult & { mediaUrl?: string };

export function toFullResMediaUrl(url: string): string {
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

function getPreviewUrl(res: ExtendedMediaPreviewResult | null | undefined): string | null {
  if (!res?.ok) return null;
  return res.mediaUrl || res.dataUrl || null;
}

function normalizeCacheValue(value: ExtendedMediaPreviewResult): ExtendedMediaPreviewResult {
  if (value.mediaUrl && value.dataUrl) {
    // Never retain multi-MB base64 strings in cache when a lightweight mediaUrl is available.
    const { dataUrl: _dropped, ...lightweight } = value;
    return lightweight;
  }
  return value;
}

function estimatePreviewBytes(res: ExtendedMediaPreviewResult): number {
  return Math.max(
    256,
    (res.dataUrl?.length ?? 0) + (res.mediaUrl?.length ?? 0) + (res.resolvedPath?.length ?? 0)
  );
}

export class MediaPreviewLruCache {
  private readonly entries = new Map<string, { value: ExtendedMediaPreviewResult; bytes: number }>();
  private totalBytes = 0;

  constructor(
    private readonly maxEntries = PREVIEW_CACHE_MAX_ENTRIES,
    private readonly maxBytes = PREVIEW_CACHE_MAX_BYTES
  ) {}

  get(key: string): ExtendedMediaPreviewResult | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // Refresh recency
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.value;
  }

  set(key: string, value: ExtendedMediaPreviewResult): void {
    const normalized = normalizeCacheValue(value);
    const bytes = estimatePreviewBytes(normalized);
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.entries.delete(key);
    }
    // Skip caching single entries that alone exceed the byte budget
    if (bytes > this.maxBytes) return;

    this.entries.set(key, { value: normalized, bytes });
    this.totalBytes += bytes;

    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      if (oldest) this.totalBytes -= oldest.bytes;
      this.entries.delete(oldestKey);
    }
  }

  clear(): void {
    this.entries.clear();
    this.totalBytes = 0;
  }

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }
}

const previewCache = new MediaPreviewLruCache();

export function clearMediaPreviewCache(): void {
  previewCache.clear();
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isAutoAttachmentCaption(body: string): boolean {
  return AUTO_CAPTION_RE.test(body.trim());
}

export function splitFilePath(rawPath: string): { name: string; dir: string; ext: string } {
  const cleaned = rawPath.trim().replace(/^file:\/\//i, '');
  const withoutLoc = cleaned
    .replace(/#L\d+(?:-L?\d+)?$/i, '')
    .replace(/:\d+(?::\d+)?$/, '');
  const normalized = withoutLoc.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const name = slashIdx >= 0 ? normalized.slice(slashIdx + 1) || normalized : normalized;
  const rawDir = slashIdx > 0 ? normalized.slice(0, slashIdx) : '';
  const dir = rawDir
    .replace(/^\/Users\/[^/]+/, '~')
    .replace(/^\/home\/[^/]+/, '~');
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx > 0 && dotIdx < name.length - 1 ? name.slice(dotIdx + 1).toLowerCase() : '';
  return { name, dir, ext };
}

export const FileTypeIcon: React.FC<{ nameOrPath: string; className?: string }> = ({
  nameOrPath,
  className = 'h-3.5 w-3.5 shrink-0',
}) => {
  const { ext } = splitFilePath(nameOrPath);
  if (IMAGE_EXT_RE.test(`.${ext}`)) return <ImageIcon className={className} />;
  if (CODE_EXTS.has(ext)) return <FileCode2 className={className} />;
  if (CONFIG_EXTS.has(ext)) return <FileJson className={className} />;
  if (SHEET_EXTS.has(ext)) return <FileSpreadsheet className={className} />;
  if (ARCHIVE_EXTS.has(ext)) return <FileArchive className={className} />;
  if (TEXT_EXTS.has(ext)) return <FileText className={className} />;
  return <File className={className} />;
};

function normalizeComparePath(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '')
    .replace(/^file:\/\//i, '')
    .replace(/\\/g, '/');
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // keep raw string if percent encoding is partial
  }
  return cleaned.replace(/^\.\//, '');
}

function pathMatchesAny(candidate: string, existingList: string[]): boolean {
  const norm = normalizeComparePath(candidate);
  if (!norm) return false;
  for (const existing of existingList) {
    const other = normalizeComparePath(existing);
    if (!other) continue;
    if (norm === other || other.endsWith(`/${norm}`) || norm.endsWith(`/${other}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Extract structured attachments from message metadata plus fallback inline image paths
 * so historical messages (like Codex ~/.codex/generated_images/*.png or Qoder vibe_images/*.png)
 * render inline previews automatically without duplication.
 */
export function getMessageDisplayAttachments(
  msg: Message,
  excludePaths?: string[]
): DisplayAttachment[] {
  const byPath = new Map<string, DisplayAttachment>();
  const excluded = excludePaths ?? [];

  const metaAtts = Array.isArray(msg.metadata?.attachments)
    ? (msg.metadata.attachments as MessageAttachment[])
    : [];
  for (const att of metaAtts) {
    if (!att?.path) continue;
    const isImg = att.kind === 'image' || IMAGE_EXT_RE.test(att.path);
    if (!isImg && excluded.length > 0 && pathMatchesAny(att.path, excluded)) continue;
    const { name: parsedName } = splitFilePath(att.path);
    byPath.set(att.path, {
      id: att.id || att.path,
      name: att.name || parsedName || 'file',
      path: att.path,
      kind: isImg ? 'image' : 'file',
      sizeBytes: att.sizeBytes,
      explicit: true,
    });
  }

  // Fallback scan for inline local image paths in text
  const body = msg.body || '';
  const rawPaths = new Set<string>();
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\n]+)\)/g)) {
    if (m[1]) rawPaths.add(m[1].trim());
  }
  for (const m of body.matchAll(/`([^`\n]+\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico))`/gi)) {
    if (m[1]) rawPaths.add(m[1].trim());
  }
  for (const m of body.matchAll(
    /(?:^|[\s:：(\[（「【《"'`])((?:\/|~\/|\.\.?\/|[a-zA-Z0-9_.-]+\/)[a-zA-Z0-9_.@\-\/\\ ]+?\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico))(?=$|[\s.,;:!?，。；：！？、)\]）」】》"'`])/gi
  )) {
    if (m[1]) rawPaths.add(m[1].trim());
  }

  for (const raw of rawPaths) {
    const cleaned = raw
      .replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '')
      .replace(/^file:\/\//i, '');
    if (!cleaned || /^https?:\/\//i.test(cleaned) || /^data:/i.test(cleaned)) continue;
    if (pathMatchesAny(cleaned, Array.from(byPath.keys()))) continue;
    const { name } = splitFilePath(cleaned);
    byPath.set(cleaned, {
      id: `inline:${cleaned}`,
      name: name || cleaned,
      path: cleaned,
      kind: 'image',
      explicit: false,
    });
  }

  return Array.from(byPath.values());
}

/**
 * Custom Markdown <img> renderer for chat prose.
 * - Remote http(s) / data URLs render at their natural aspect ratio and open the lightbox on click.
 * - Local file paths are deferred to MessageAttachmentsStrip below so Electron never renders a
 *   broken browser image icon or duplicates the preview.
 */
export const ChatMarkdownImage: React.FC<{
  src?: string;
  alt?: string;
  roomId?: string | null;
  onZoom?: (img: LightboxImage) => void;
}> = ({ src, alt, roomId, onZoom }) => {
  const trimmed = src?.trim() ?? '';
  const isInlineDirect =
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\//i.test(trimmed) ||
    /^ukihashi-media:\/\//i.test(trimmed);
  const canResolveLocal = Boolean(trimmed && !isInlineDirect && roomId !== undefined);
  const cacheKey = canResolveLocal ? `${roomId ?? ''}:${trimmed}` : '';
  const [resolved, setResolved] = useState<ExtendedMediaPreviewResult | null>(() =>
    cacheKey ? (previewCache.get(cacheKey) ?? null) : null
  );

  useEffect(() => {
    if (!canResolveLocal || !cacheKey) {
      setResolved(null);
      return;
    }
    const cached = previewCache.get(cacheKey);
    if (cached) {
      setResolved(cached);
      return;
    }
    let cancelled = false;
    void window.ukihashi
      .readMediaPreview(roomId ?? null, trimmed, { preferUrl: true, maxWidth: 920 })
      .then((rawRes) => {
        if (cancelled) return;
        const res = normalizeCacheValue(rawRes as ExtendedMediaPreviewResult);
        previewCache.set(cacheKey, res);
        setResolved(res);
      })
      .catch(() => {
        if (!cancelled) setResolved({ ok: false });
      });
    return () => {
      cancelled = true;
    };
  }, [canResolveLocal, cacheKey, roomId, trimmed]);

  if (!trimmed) return null;
  if (!isInlineDirect && !canResolveLocal) return null;

  const displaySrc = isInlineDirect ? trimmed : getPreviewUrl(resolved);
  if (!displaySrc) return null;

  const lightboxSrc = isInlineDirect
    ? toFullResMediaUrl(trimmed)
    : resolved?.mediaUrl
      ? toFullResMediaUrl(resolved.mediaUrl)
      : displaySrc;
  const resolvedPath = isInlineDirect ? trimmed : resolved?.resolvedPath || trimmed;
  const displayName = alt?.trim() || resolved?.name || splitFilePath(resolvedPath).name || 'image';

  return (
    <button
      type="button"
      onClick={() =>
        onZoom?.({
          dataUrl: lightboxSrc,
          name: displayName,
          path: resolvedPath,
          sizeBytes: resolved?.sizeBytes,
        })
      }
      className="my-2 block aspect-video w-[460px] max-w-full cursor-zoom-in overflow-hidden rounded-xl border border-[var(--ag-border)] bg-[var(--ag-subtle)] text-left transition hover:border-[var(--ag-border-strong)]"
    >
      <img
        src={displaySrc}
        alt={displayName}
        decoding="async"
        loading="lazy"
        className="!m-0 block !h-full !w-full object-contain !rounded-none !border-0"
      />
    </button>
  );
};

const LocalImageCard: React.FC<{
  roomId: string | null;
  rawPath: string;
  fallbackName: string;
  sizeBytes?: number;
  explicit: boolean;
  isSingle: boolean;
  onZoom: (img: LightboxImage) => void;
}> = ({ roomId, rawPath, fallbackName, sizeBytes, explicit, isSingle, onZoom }) => {
  const { t } = useT(chatMessages);
  const cacheKey = `${roomId ?? ''}:${rawPath}`;
  const [result, setResult] = useState<ExtendedMediaPreviewResult | null>(
    () => previewCache.get(cacheKey) ?? null
  );
  const [shouldLoad, setShouldLoad] = useState<boolean>(
    () => Boolean(previewCache.get(cacheKey)) || typeof IntersectionObserver === 'undefined'
  );
  const [dims, setDims] = useState<{ nw: number; nh: number; rw: number; rh: number } | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; below: boolean }>({ left: 0, below: false });
  const cardRef = useRef<HTMLDivElement>(null);
  const placeholderRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      setShouldLoad(true);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    setShouldLoad(false);
  }, [cacheKey]);

  useEffect(() => {
    if (shouldLoad) return;
    const node = placeholderRef.current ?? cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad, cacheKey]);

  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      return;
    }
    if (!shouldLoad) return;
    let cancelled = false;
    void window.ukihashi
      .readMediaPreview(roomId, rawPath, { preferUrl: true, maxWidth: 920 })
      .then((rawRes) => {
        if (cancelled) return;
        const res = normalizeCacheValue(rawRes as ExtendedMediaPreviewResult);
        previewCache.set(cacheKey, res);
        setResult(res);
      })
      .catch(() => {
        if (!cancelled) setResult({ ok: false });
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, roomId, rawPath, shouldLoad]);

  const previewSrc = getPreviewUrl(result);

  useEffect(() => {
    setDims(null);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      setDims({
        nw: el.naturalWidth,
        nh: el.naturalHeight,
        rw: el.clientWidth || el.naturalWidth,
        rh: el.clientHeight || el.naturalHeight,
      });
    }
  }, [previewSrc]);

  const updateCompactPopoverPos = () => {
    const card = cardRef.current;
    if (!card) return;
    const cardRect = card.getBoundingClientRect();
    const scrollParent = card.closest('.overflow-y-auto');
    const bounds = scrollParent
      ? scrollParent.getBoundingClientRect()
      : { left: 0, right: window.innerWidth, top: 0 };
    const popW = popoverRef.current?.offsetWidth || 220;
    const minLeft = bounds.left + 8;
    const maxLeft = Math.max(minLeft, bounds.right - popW - 8);
    const idealLeft = cardRect.left + cardRect.width / 2 - popW / 2;
    const clampedLeft = Math.min(Math.max(idealLeft, minLeft), maxLeft);
    const below = cardRect.top - bounds.top < 48;
    setPopPos({ left: Math.round(clampedLeft - cardRect.left), below });
  };

  // One slot for loading, decoded image and fallback. Inferred paths get compact thumbnails.
  const frame = !explicit ? 'w-40 aspect-video' : isSingle ? 'w-[460px] aspect-video' : 'w-52 aspect-[4/3]';
  if (!result) {
    return (
      <div
        ref={placeholderRef}
        aria-busy="true"
        className={`${frame} flex max-w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--ag-subtle)] px-3 text-[11px] text-[var(--ag-text-muted)]`}
      >
        <ImageIcon className="h-3.5 w-3.5 shrink-0 opacity-60" />
        <span className="max-w-[180px] truncate">{fallbackName}</span>
      </div>
    );
  }

  if (!result.ok || !previewSrc) {
    const { name, dir } = splitFilePath(rawPath);
    return (
      <div
        title={rawPath}
        className={`${frame} flex max-w-full shrink-0 items-center gap-2 rounded-xl bg-[var(--ag-subtle)] px-3 text-xs text-[var(--ag-text-secondary)]`}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]">
          <ImageIcon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-medium text-[var(--ag-text)]">
            {fallbackName || name}
          </div>
          <div className="truncate font-mono text-[10px] text-[var(--ag-text-muted)]">
            {t('mediaPreviewUnavailable')}{dir ? ` · ${dir}` : ''}
          </div>
        </div>
        <button
          type="button"
          title={t('mediaRevealInFinder')}
          onClick={() => void window.ukihashi.revealPath(rawPath)}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const resolvedPath = result.resolvedPath || rawPath;
  const displayName = result.name || fallbackName;
  const displaySize = formatFileSize(result.sizeBytes ?? sizeBytes);
  const dimText = dims ? `${dims.nw}×${dims.nh}` : '';
  const isCompact = dims !== null && (dims.rw < 136 || dims.rh < 88);
  const minEdge = dims ? Math.min(dims.rw, dims.rh) : 999;
  const radiusClass =
    minEdge <= 32 ? 'rounded-md' : minEdge <= 64 ? 'rounded-lg' : 'rounded-xl';
  const needsHitPadding = dims !== null && (dims.rw < 28 || dims.rh < 28);
  const metaSummary = [dimText, displaySize].filter(Boolean).join(' · ');

  const openZoom = (trigger?: HTMLElement | null) => {
    trigger?.blur();
    onZoom({
      dataUrl: result.mediaUrl ? toFullResMediaUrl(result.mediaUrl) : previewSrc,
      name: displayName,
      path: resolvedPath,
      sizeBytes: result.sizeBytes ?? sizeBytes,
    });
  };

  return (
    <div
      ref={cardRef}
      onMouseEnter={isCompact ? updateCompactPopoverPos : undefined}
      onFocus={isCompact ? updateCompactPopoverPos : undefined}
      className={`group/img relative max-w-full shrink-0 ${frame}`}
    >
      <div
        className={`relative h-full w-full overflow-hidden border border-[var(--ag-border)] bg-[var(--ag-subtle)] transition group-hover/img:border-[var(--ag-border-strong)] ${radiusClass}`}
      >
        <button
          type="button"
          onClick={(e) => openZoom(e.currentTarget)}
          aria-label={
            metaSummary
              ? t('mediaZoomPreviewNameMeta', { name: displayName, meta: metaSummary })
              : t('mediaZoomPreviewName', { name: displayName })
          }
          title={
            isCompact
              ? undefined
              : metaSummary
                ? t('mediaClickToZoomMeta', { name: displayName, meta: metaSummary })
                : t('mediaClickToZoom', { name: displayName })
          }
          className={`grid h-full w-full place-items-center cursor-zoom-in text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-accent)] ${
            needsHitPadding ? 'p-1.5' : ''
          }`}
        >
          <img
            ref={imgRef}
            src={previewSrc}
            alt={displayName}
            decoding="async"
            loading="lazy"
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                setDims({
                  nw: el.naturalWidth,
                  nh: el.naturalHeight,
                  rw: el.clientWidth || el.naturalWidth,
                  rh: el.clientHeight || el.naturalHeight,
                });
              }
            }}
            className="absolute inset-0 m-auto block max-h-full max-w-full object-contain"
          />
        </button>

        {!isCompact && (
          <>
            {/* Top-right floating actions on hover (only when image has ample room) */}
            <div className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)]/92 p-0.5 text-[var(--ag-text)] opacity-0 shadow-sm transition-opacity duration-150 focus-within:pointer-events-auto focus-within:opacity-100 group-hover/img:pointer-events-auto group-hover/img:opacity-100">
              <button
                type="button"
                title={t('mediaZoomPreview')}
                aria-label={t('mediaZoomPreviewName', { name: displayName })}
                onClick={(e) => openZoom(e.currentTarget)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={t('mediaRevealInFinder')}
                aria-label={t('mediaRevealInFinderName', { name: displayName })}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void window.ukihashi.revealPath(resolvedPath);
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </div>

            {/* Bottom hover caption constrained strictly to the image's natural width */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/65 via-black/30 to-transparent px-2.5 pb-1.5 pt-5 text-[10.5px] text-white/95 opacity-0 transition-opacity duration-150 group-hover/img:opacity-100"
            >
              <span className="min-w-0 truncate font-mono">{displayName}</span>
              {(dims && dims.rw >= 200 ? metaSummary : displaySize || dimText) && (
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/75">
                  {dims && dims.rw >= 200 ? metaSummary : displaySize || dimText}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* External floating hover bar for small icons/strips so controls never clip or obscure the asset */}
      {isCompact && (
        <div
          style={{ left: popPos.left }}
          className={`pointer-events-none absolute z-30 opacity-0 transition-opacity duration-150 group-focus-within/img:pointer-events-auto group-focus-within/img:opacity-100 group-hover/img:pointer-events-auto group-hover/img:opacity-100 ${
            popPos.below ? 'top-full pt-1.5' : 'bottom-full pb-1.5'
          }`}
        >
          <div
            ref={popoverRef}
            className="ukihashi-floating flex w-max max-w-[min(300px,calc(100vw-32px))] items-center gap-2 rounded-lg px-2 py-1 text-[11px] text-[var(--ag-text)]"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[10.5px] font-medium leading-tight text-[var(--ag-text)]">
                {displayName}
              </div>
              {metaSummary && (
                <div className="mt-0.5 font-mono text-[9.5px] tabular-nums leading-tight text-[var(--ag-text-muted)]">
                  {t('mediaOriginalMeta', { meta: metaSummary })}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5 border-l border-[var(--ag-border)] pl-1">
              <button
                type="button"
                title={t('mediaZoomPreview')}
                aria-label={t('mediaZoomPreviewName', { name: displayName })}
                onClick={(e) => openZoom(e.currentTarget)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={t('mediaRevealInFinder')}
                aria-label={t('mediaRevealInFinderName', { name: displayName })}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void window.ukihashi.revealPath(resolvedPath);
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const MessageAttachmentsStrip: React.FC<{
  roomId: string | null;
  message: Message;
  items?: DisplayAttachment[];
  align?: 'left' | 'right';
  excludePaths?: string[];
  className?: string;
  onZoomImage: (img: LightboxImage) => void;
  onOpenFile?: (filePath: string, name?: string) => void;
}> = ({
  roomId,
  message,
  items: precomputedItems,
  align = 'left',
  excludePaths,
  className = 'mt-2',
  onZoomImage,
  onOpenFile,
}) => {
  const { t } = useT(chatMessages);
  const items = precomputedItems ?? getMessageDisplayAttachments(message, excludePaths);
  if (items.length === 0) return null;

  const images = items.filter((i) => i.kind === 'image');
  const files = items.filter((i) => i.kind === 'file');

  return (
    <div
      className={`${className} space-y-2 ${
        align === 'right' ? 'flex w-4/5 flex-col items-end' : 'w-full'
      }`}
    >
      {images.length > 0 && (
        <div
          className={`flex w-full flex-wrap items-start gap-2 ${
            align === 'right' ? 'justify-end' : ''
          }`}
        >
          {images.map((img) => (
            <LocalImageCard
              key={img.id}
              roomId={roomId}
              rawPath={img.path}
              fallbackName={img.name}
              sizeBytes={img.sizeBytes}
              explicit={img.explicit}
              isSingle={images.length === 1}
              onZoom={onZoomImage}
            />
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div
          className={`divide-y divide-[var(--ag-border)] overflow-hidden rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] ${
            files.length === 1
              ? align === 'right'
                ? 'w-fit min-w-[220px] max-w-[min(100%,380px)]'
                : 'w-full max-w-[380px]'
              : 'w-full max-w-[480px]'
          }`}
        >
          {files.map((file) => {
            const { name: parsedName, dir, ext } = splitFilePath(file.path);
            const displayName = file.name || parsedName;
            const sizeText = formatFileSize(file.sizeBytes);
            const metaParts = [ext ? ext.toUpperCase() : '', sizeText, dir].filter(Boolean);

            return (
              <div
                key={file.id}
                title={file.path}
                className="group/file flex items-center gap-2.5 px-3 py-2 text-xs transition hover:bg-[var(--ag-hover)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenFile) onOpenFile(file.path, displayName);
                    else void window.ukihashi.openPath(file.path);
                  }}
                  title={onOpenFile ? t('mediaPreviewFileName', { name: displayName }) : file.path}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
                    <FileTypeIcon nameOrPath={file.path} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium leading-tight text-[var(--ag-text)]">
                      {displayName}
                    </div>
                    {metaParts.length > 0 && (
                      <div className="mt-0.5 truncate font-mono text-[10.5px] leading-tight text-[var(--ag-text-muted)]">
                        {metaParts.join(' · ')}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/file:opacity-100 group-hover/file:opacity-100">
                  <button
                    type="button"
                    title={t('mediaOpenDefaultApp')}
                    aria-label={t('mediaOpenFileNameAria', { name: displayName })}
                    onClick={() => void window.ukihashi.openPath(file.path)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title={t('mediaRevealInFinder')}
                    aria-label={t('mediaRevealInFinderName', { name: displayName })}
                    onClick={() => void window.ukihashi.revealPath(file.path)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ImageLightbox: React.FC<{
  image: LightboxImage;
  onClose: () => void;
}> = ({ image, onClose }) => {
  const { t } = useT(chatMessages);
  const [copied, setCopied] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const fullResSrc = toFullResMediaUrl(image.dataUrl);
  const isRemote =
    /^https?:\/\//i.test(image.path) ||
    /^data:/i.test(image.path) ||
    /^ukihashi-media:\/\//i.test(image.path);
  const sizeText = formatFileSize(image.sizeBytes);

  useEffect(() => {
    setDims(null);
  }, [fullResSrc]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.name}
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#141414] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-2.5 text-xs text-white/90">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{image.name}</span>
              {(dims || sizeText) && (
                <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-white/50">
                  {[dims ? `${dims.w} × ${dims.h}` : '', sizeText].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            {!image.path.startsWith('data:') && (
              <div className="truncate font-mono text-[10px] text-white/45">{image.path}</div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {!image.path.startsWith('data:') && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(image.path);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-white/75 transition hover:bg-white/10 hover:text-white"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <StableLabel labels={[t('mediaCopyPath'), t('commonCopied')]} index={copied ? 1 : 0} />
              </button>
            )}
            {!isRemote && (
              <button
                type="button"
                onClick={() => void window.ukihashi.revealPath(image.path)}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-white/75 transition hover:bg-white/10 hover:text-white"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {t('mediaOpenFolder')}
              </button>
            )}
            <button
              type="button"
              aria-label={t('mediaClosePreviewAria')}
              onClick={onClose}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-[180px] min-w-[300px] flex-1 items-center justify-center overflow-auto bg-[#0e0e0e] p-6">
          <img
            src={fullResSrc}
            alt={image.name}
            decoding="async"
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                setDims({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
            className="block h-auto max-h-[75vh] w-auto max-w-[84vw] rounded-lg"
          />
        </div>
      </div>
    </div>
  );
};
