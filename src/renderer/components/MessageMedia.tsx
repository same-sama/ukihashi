import { StableLabel } from './StableLabel';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  X,
  ZoomIn,
} from 'lucide-react';
import type { MediaPreviewResult, Message, MessageAttachment } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { LanguageFileIcon } from './FileTypeIcons';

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
  kind: 'image' | 'file' | 'folder';
  sizeBytes?: number;
  width?: number;
  height?: number;
  explicit: boolean;
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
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

export function compactDirPath(dir: string): string {
  const trimmed = dir.trim();
  if (!trimmed) return '';
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length <= 2) return trimmed;
  return `…/${parts.slice(-2).join('/')}`;
}

export interface SingleImageFrameSize {
  width: number;
  height: number;
  isTiny: boolean;
  isTallCrop: boolean;
}

/**
 * Computes a tight, aspect-matched card frame for a single image so screenshots,
 * portraits, squares, and wide UI crops render edge-to-edge without gray letterbox bars.
 */
export function computeSingleImageFrame(
  width?: number,
  height?: number
): SingleImageFrameSize | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  if (width <= 128 && height <= 128) {
    return {
      width: Math.max(width + 32, 96),
      height: Math.max(height + 32, 76),
      isTiny: true,
      isTallCrop: false,
    };
  }
  const MAX_W = 420;
  const MAX_H = 320;
  const MIN_W = 136;
  const MIN_H = 76;
  const rawRatio = width / height;
  const clampedRatio = Math.min(3.2, Math.max(0.62, rawRatio));

  let w = Math.min(width, MAX_W);
  let h = w / clampedRatio;
  if (h > MAX_H) {
    h = MAX_H;
    w = h * clampedRatio;
  }
  if (w < MIN_W) {
    w = MIN_W;
    h = Math.min(MAX_H, w / clampedRatio);
  }
  if (h < MIN_H) {
    h = MIN_H;
    w = Math.min(MAX_W, h * clampedRatio);
  }
  return {
    width: Math.round(w),
    height: Math.round(h),
    isTiny: false,
    isTallCrop: rawRatio < 0.62,
  };
}

export const FileTypeIcon: React.FC<{ nameOrPath: string; className?: string }> = ({
  nameOrPath,
  className = 'h-3.5 w-3.5 shrink-0',
}) => <LanguageFileIcon nameOrPath={nameOrPath} className={className} />;

/**
 * Refined folded-corner miniature document / folder tile pairing bespoke language
 * glyphs with subtle paper elevation for chat cards, deliverables, and composer chips.
 */
export const FileTypeBadge: React.FC<{
  nameOrPath: string;
  kind?: 'file' | 'folder';
  size?: 'sm' | 'md';
  className?: string;
}> = ({ nameOrPath, kind = 'file', size = 'md', className = '' }) => {
  if (kind === 'folder') {
    const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-9 w-9 rounded-[10px]';
    const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
    return (
      <span
        aria-hidden="true"
        className={`relative inline-flex shrink-0 items-center justify-center bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)] shadow-[inset_0_0_0_1px_var(--ag-border)] ${box} ${className}`}
      >
        <Folder className={iconCls} strokeWidth={1.75} />
      </span>
    );
  }

  const isSm = size === 'sm';

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden bg-[var(--ag-canvas)] shadow-[0_1px_2px_rgba(0,0,0,0.05),inset_0_0_0_1px_var(--ag-border)] dark:bg-[var(--ag-subtle)] ${
        isSm ? 'h-7 w-7 rounded-[7px]' : 'h-9 w-8 rounded-[8px]'
      } ${className}`}
    >
      {/* Subtle top-right dog-ear paper fold */}
      <svg
        viewBox="0 0 10 10"
        className={`pointer-events-none absolute right-0 top-0 ${isSm ? 'h-[6px] w-[6px]' : 'h-[8px] w-[8px]'}`}
      >
        <path d="M0 0 L10 10 L0 10 Z" fill="var(--ag-subtle)" />
        <path d="M0 0 L0 10 L10 10" fill="none" stroke="var(--ag-border-strong)" strokeWidth="1" />
      </svg>
      <LanguageFileIcon
        nameOrPath={nameOrPath}
        className={isSm ? 'h-3.5 w-3.5 shrink-0' : 'h-[17px] w-[17px] shrink-0 translate-y-[0.5px]'}
      />
    </span>
  );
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
    const isFolder = att.kind === 'folder';
    const isImg = !isFolder && (att.kind === 'image' || IMAGE_EXT_RE.test(att.path));
    if (!isImg && excluded.length > 0 && pathMatchesAny(att.path, excluded)) continue;
    const { name: parsedName } = splitFilePath(att.path);
    byPath.set(att.path, {
      id: att.id || att.path,
      name: att.name || parsedName || 'file',
      path: att.path,
      kind: isFolder ? 'folder' : isImg ? 'image' : 'file',
      sizeBytes: att.sizeBytes,
      width: att.width,
      height: att.height,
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

  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(() =>
    resolved?.width && resolved?.height ? { w: resolved.width, h: resolved.height } : null
  );

  useEffect(() => {
    if (resolved?.width && resolved?.height) {
      setNaturalDims({ w: resolved.width, h: resolved.height });
    }
  }, [resolved?.width, resolved?.height]);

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
  const fitted = computeSingleImageFrame(naturalDims?.w, naturalDims?.h);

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
      style={fitted ? { width: fitted.width, height: fitted.height } : undefined}
      className={`group/mdimg relative my-2 block max-w-full cursor-zoom-in overflow-hidden rounded-xl bg-[var(--ag-subtle)] text-left transition ${
        fitted ? '' : 'aspect-video w-[420px]'
      }`}
    >
      <img
        src={displaySrc}
        alt={displayName}
        decoding="async"
        loading="lazy"
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            setNaturalDims({ w: el.naturalWidth, h: el.naturalHeight });
          }
        }}
        className={`!m-0 block !rounded-none !border-0 transition-transform duration-200 ease-out group-hover/mdimg:scale-[1.015] ${
          fitted?.isTiny
            ? 'mx-auto h-full max-h-full max-w-full object-contain p-3'
            : `!h-full !w-full object-cover ${fitted?.isTallCrop ? 'object-top' : 'object-center'}`
        }`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.08] transition-colors group-hover/mdimg:ring-black/[0.16] dark:ring-white/[0.1] dark:group-hover/mdimg:ring-white/[0.2]"
      />
    </button>
  );
};

const LocalImageCard: React.FC<{
  roomId: string | null;
  rawPath: string;
  fallbackName: string;
  sizeBytes?: number;
  initialWidth?: number;
  initialHeight?: number;
  explicit: boolean;
  layout: 'single' | 'grid-4-3' | 'grid-square' | 'inline';
  onZoom: (img: LightboxImage) => void;
}> = ({
  roomId,
  rawPath,
  fallbackName,
  sizeBytes,
  initialWidth,
  initialHeight,
  explicit,
  layout,
  onZoom,
}) => {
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

  const knownW = dims?.nw ?? result?.width ?? initialWidth;
  const knownH = dims?.nh ?? result?.height ?? initialHeight;
  const singleFitted = layout === 'single' ? computeSingleImageFrame(knownW, knownH) : null;

  const frameClass =
    layout === 'inline'
      ? 'w-[144px] aspect-[16/10]'
      : layout === 'grid-square'
        ? 'w-full aspect-square'
        : layout === 'grid-4-3'
          ? 'w-full aspect-[4/3]'
          : singleFitted
            ? ''
            : 'w-[460px] aspect-video';

  const frameStyle: React.CSSProperties | undefined =
    layout === 'single' && singleFitted
      ? { width: singleFitted.width, height: singleFitted.height }
      : undefined;

  if (!result) {
    return (
      <div
        ref={placeholderRef}
        aria-busy="true"
        style={frameStyle}
        className={`${frameClass} ukihashi-media-shimmer relative flex max-w-full shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--ag-subtle)]`}
      >
        <ImageIcon className="h-4 w-4 text-[var(--ag-text-muted)] opacity-35" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
        />
      </div>
    );
  }

  if (!result.ok || !previewSrc) {
    // Never spam broken-image boxes for unresolvable image paths guessed from agent prose.
    if (!explicit) return null;
    const { name, dir } = splitFilePath(rawPath);
    const shortDir = compactDirPath(dir);
    return (
      <div
        title={rawPath}
        style={frameStyle}
        className={`${frameClass} relative flex max-w-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-[var(--ag-subtle)] px-4 py-3 text-center text-xs text-[var(--ag-text-secondary)]`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-elevated)] text-[var(--ag-text-muted)] shadow-[var(--ag-shadow-card)]">
          <ImageIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 max-w-full">
          <div className="truncate text-[12.5px] font-medium text-[var(--ag-text)]">
            {fallbackName || name}
          </div>
          <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--ag-text-muted)]">
            {t('mediaPreviewUnavailable')}
            {shortDir ? ` · ${shortDir}` : ''}
          </div>
        </div>
        <button
          type="button"
          title={t('mediaRevealInFinder')}
          onClick={() => void window.ukihashi.revealPath(rawPath)}
          className="ukihashi-btn-ghost inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>{t('mediaOpenFolder')}</span>
        </button>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
        />
      </div>
    );
  }

  const resolvedPath = result.resolvedPath || rawPath;
  const displayName = result.name || fallbackName;
  const displaySize = formatFileSize(result.sizeBytes ?? sizeBytes);
  const dimText = knownW && knownH ? `${knownW}×${knownH}` : '';
  const isTinyAsset = Boolean(singleFitted?.isTiny);
  const isCompactTile = layout === 'inline' || isTinyAsset;
  const showBottomCaption =
    !isCompactTile && (layout === 'single' ? (singleFitted?.width ?? 460) >= 200 : layout === 'grid-4-3');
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
      style={frameStyle}
      onMouseEnter={isCompactTile ? updateCompactPopoverPos : undefined}
      onFocus={isCompactTile ? updateCompactPopoverPos : undefined}
      className={`group/img relative max-w-full shrink-0 ${frameClass}`}
    >
      <div className="relative h-full w-full overflow-hidden rounded-xl bg-[var(--ag-subtle)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-shadow duration-150 group-hover/img:shadow-[0_4px_14px_-2px_rgba(0,0,0,0.1)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.3)] dark:group-hover/img:shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
        <button
          type="button"
          onClick={(e) => openZoom(e.currentTarget)}
          aria-label={
            metaSummary
              ? t('mediaZoomPreviewNameMeta', { name: displayName, meta: metaSummary })
              : t('mediaZoomPreviewName', { name: displayName })
          }
          title={
            isCompactTile
              ? undefined
              : metaSummary
                ? t('mediaClickToZoomMeta', { name: displayName, meta: metaSummary })
                : t('mediaClickToZoom', { name: displayName })
          }
          className="block h-full w-full cursor-zoom-in text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ag-focus-ring)]"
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
            className={
              isTinyAsset
                ? 'm-auto block h-full max-h-full max-w-full object-contain p-3.5 transition-transform duration-200 ease-out group-hover/img:scale-[1.04]'
                : `block h-full w-full object-cover ${
                    singleFitted?.isTallCrop ? 'object-top' : 'object-center'
                  } transition-transform duration-200 ease-out group-hover/img:scale-[1.015]`
            }
          />
        </button>

        {/* Crisp inset hairline ring over full-bleed imagery (zero outer border / corner fringe) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/[0.08] transition-colors duration-150 group-hover/img:ring-black/[0.15] dark:ring-white/[0.1] dark:group-hover/img:ring-white/[0.2]"
        />

        {!isCompactTile && (
          <>
            {/* Frosted dark-glass floating action capsule on hover (legible over both light & dark photos) */}
            <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-0.5 rounded-full bg-black/55 p-0.5 text-white/90 opacity-0 shadow-sm backdrop-blur-md transition-opacity duration-150 focus-within:pointer-events-auto focus-within:opacity-100 group-hover/img:pointer-events-auto group-hover/img:opacity-100">
              <button
                type="button"
                title={t('mediaZoomPreview')}
                aria-label={t('mediaZoomPreviewName', { name: displayName })}
                onClick={(e) => openZoom(e.currentTarget)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"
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
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </div>

            {showBottomCaption && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/55 via-black/15 to-transparent px-2.5 pb-1.5 pt-5 text-[10.5px] text-white/95 opacity-0 transition-opacity duration-150 group-hover/img:opacity-100"
              >
                <span className="min-w-0 truncate font-medium">{displayName}</span>
                {(metaSummary || displaySize || dimText) && (
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/80">
                    {layout === 'single' ? metaSummary : displaySize || dimText}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* External floating hover bar for compact inline thumbnails & tiny assets */}
      {isCompactTile && (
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
  const explicitImages = images.filter((i) => i.explicit);
  const inlineImages = images.filter((i) => !i.explicit);
  const files = items.filter((i) => i.kind === 'file' || i.kind === 'folder');

  const explicitGridClass =
    explicitImages.length === 2 || explicitImages.length === 4
      ? 'grid w-full max-w-[440px] grid-cols-2 gap-1.5'
      : 'grid w-full max-w-[460px] grid-cols-3 gap-1.5';
  const explicitTileLayout: 'grid-4-3' | 'grid-square' =
    explicitImages.length === 3 ? 'grid-square' : 'grid-4-3';

  return (
    <div
      className={`${className} space-y-2 ${
        align === 'right' ? 'flex w-4/5 flex-col items-end' : 'w-full'
      }`}
    >
      {explicitImages.length === 1 && (
        <div className={`flex w-full ${align === 'right' ? 'justify-end' : ''}`}>
          <LocalImageCard
            key={explicitImages[0].id}
            roomId={roomId}
            rawPath={explicitImages[0].path}
            fallbackName={explicitImages[0].name}
            sizeBytes={explicitImages[0].sizeBytes}
            initialWidth={explicitImages[0].width}
            initialHeight={explicitImages[0].height}
            explicit
            layout="single"
            onZoom={onZoomImage}
          />
        </div>
      )}

      {explicitImages.length > 1 && (
        <div className={explicitGridClass}>
          {explicitImages.map((img) => (
            <LocalImageCard
              key={img.id}
              roomId={roomId}
              rawPath={img.path}
              fallbackName={img.name}
              sizeBytes={img.sizeBytes}
              initialWidth={img.width}
              initialHeight={img.height}
              explicit
              layout={explicitTileLayout}
              onZoom={onZoomImage}
            />
          ))}
        </div>
      )}

      {inlineImages.length > 0 && (
        <div
          className={`flex w-full flex-wrap items-start gap-1.5 ${
            align === 'right' ? 'justify-end' : ''
          }`}
        >
          {inlineImages.map((img) => (
            <LocalImageCard
              key={img.id}
              roomId={roomId}
              rawPath={img.path}
              fallbackName={img.name}
              sizeBytes={img.sizeBytes}
              initialWidth={img.width}
              initialHeight={img.height}
              explicit={false}
              layout="inline"
              onZoom={onZoomImage}
            />
          ))}
        </div>
      )}

      {files.length > 0 && files.length <= 3 && (
        <div
          className={`flex w-full flex-wrap gap-2 ${
            align === 'right' ? 'justify-end' : ''
          }`}
        >
          {files.map((file) => {
            const { name: parsedName, dir } = splitFilePath(file.path);
            const displayName = file.name || parsedName;
            const isFolder = file.kind === 'folder';
            const sizeText = isFolder ? t('composerFolderLabel') : formatFileSize(file.sizeBytes);
            const shortDir = compactDirPath(dir);
            const metaParts = [sizeText, shortDir].filter(Boolean);

            return (
              <div
                key={file.id}
                title={file.path}
                className="ukihashi-card group/file relative flex min-w-[216px] max-w-[300px] items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition-[box-shadow,background-color] duration-150 hover:shadow-[var(--ag-shadow-card-hover)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!isFolder && onOpenFile) onOpenFile(file.path, displayName);
                    else void window.ukihashi.openPath(file.path);
                  }}
                  title={
                    !isFolder && onOpenFile
                      ? t('mediaPreviewFileName', { name: displayName })
                      : file.path
                  }
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <FileTypeBadge
                    nameOrPath={file.path}
                    kind={isFolder ? 'folder' : 'file'}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium leading-snug text-[var(--ag-text)]">
                      {displayName}
                    </div>
                    {metaParts.length > 0 && (
                      <div className="mt-0.5 truncate text-[11px] leading-tight text-[var(--ag-text-muted)]">
                        {metaParts.join(' · ')}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-has-[:focus-visible]/file:opacity-100 group-hover/file:opacity-100">
                  <button
                    type="button"
                    title={t('mediaOpenDefaultApp')}
                    aria-label={t('mediaOpenFileNameAria', { name: displayName })}
                    onClick={() => void window.ukihashi.openPath(file.path)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title={t('mediaRevealInFinder')}
                    aria-label={t('mediaRevealInFinderName', { name: displayName })}
                    onClick={() => void window.ukihashi.revealPath(file.path)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {files.length > 3 && (
        <div className="ukihashi-card w-full max-w-[460px] divide-y divide-[var(--ag-border)] overflow-hidden rounded-xl">
          {files.map((file) => {
            const { name: parsedName, dir } = splitFilePath(file.path);
            const displayName = file.name || parsedName;
            const isFolder = file.kind === 'folder';
            const sizeText = isFolder ? t('composerFolderLabel') : formatFileSize(file.sizeBytes);
            const shortDir = compactDirPath(dir);

            return (
              <div
                key={file.id}
                title={file.path}
                className="group/file flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--ag-hover)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!isFolder && onOpenFile) onOpenFile(file.path, displayName);
                    else void window.ukihashi.openPath(file.path);
                  }}
                  title={
                    !isFolder && onOpenFile
                      ? t('mediaPreviewFileName', { name: displayName })
                      : file.path
                  }
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <FileTypeBadge
                    nameOrPath={file.path}
                    kind={isFolder ? 'folder' : 'file'}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium leading-tight text-[var(--ag-text)]">
                      {displayName}
                    </div>
                    {shortDir && (
                      <div className="mt-0.5 truncate font-mono text-[10.5px] leading-tight text-[var(--ag-text-muted)]">
                        {shortDir}
                      </div>
                    )}
                  </div>
                </button>
                <div className="relative flex shrink-0 items-center justify-end">
                  {sizeText && (
                    <span className="font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)] transition-opacity duration-150 group-has-[:focus-visible]/file:opacity-0 group-hover/file:opacity-0">
                      {sizeText}
                    </span>
                  )}
                  <div className="absolute right-0 flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-has-[:focus-visible]/file:opacity-100 group-hover/file:opacity-100">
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
