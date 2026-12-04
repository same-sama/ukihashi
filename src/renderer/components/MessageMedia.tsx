import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, FileText, FolderOpen, X, ZoomIn } from 'lucide-react';
import type { MediaPreviewResult, Message, MessageAttachment } from '../../shared/types';

export interface LightboxImage {
  dataUrl: string;
  name: string;
  path: string;
  sizeBytes?: number;
}

const previewCache = new Map<string, MediaPreviewResult>();

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Extract structured attachments from message metadata plus fallback inline image paths
 * so historical messages (like Codex ~/.codex/generated_images/*.png or Qoder vibe_images/*.png)
 * render inline previews automatically.
 */
export function getMessageDisplayAttachments(msg: Message): Array<{
  id: string;
  name: string;
  path: string;
  kind: 'image' | 'file';
  sizeBytes?: number;
}> {
  const byPath = new Map<
    string,
    { id: string; name: string; path: string; kind: 'image' | 'file'; sizeBytes?: number }
  >();

  const metaAtts = Array.isArray(msg.metadata?.attachments)
    ? (msg.metadata.attachments as MessageAttachment[])
    : [];
  for (const att of metaAtts) {
    if (!att?.path) continue;
    byPath.set(att.path, {
      id: att.id || att.path,
      name: att.name || att.path.split('/').pop() || 'file',
      path: att.path,
      kind: att.kind === 'image' ? 'image' : 'file',
      sizeBytes: att.sizeBytes,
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
    const cleaned = raw.replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '').replace(/^file:\/\//i, '');
    if (!cleaned || /^https?:\/\//i.test(cleaned) || /^data:/i.test(cleaned)) continue;
    // Skip if already matched by basename or exact path in metadata attachments
    const alreadyExists = Array.from(byPath.keys()).some(
      (existing) => existing === cleaned || existing.endsWith(`/${cleaned}`)
    );
    if (alreadyExists) continue;
    byPath.set(cleaned, {
      id: `inline:${cleaned}`,
      name: cleaned.split('/').pop() || cleaned,
      path: cleaned,
      kind: 'image',
    });
  }

  return Array.from(byPath.values());
}

const LocalImageCard: React.FC<{
  roomId: string | null;
  rawPath: string;
  fallbackName: string;
  onZoom: (img: LightboxImage) => void;
}> = ({ roomId, rawPath, fallbackName, onZoom }) => {
  const cacheKey = `${roomId ?? ''}:${rawPath}`;
  const [result, setResult] = useState<MediaPreviewResult | null>(
    () => previewCache.get(cacheKey) ?? null
  );

  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      return;
    }
    let cancelled = false;
    void window.ukihashi.readMediaPreview(roomId, rawPath).then((res) => {
      if (cancelled) return;
      previewCache.set(cacheKey, res);
      setResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, roomId, rawPath]);

  if (!result || !result.ok || !result.dataUrl) {
    return null;
  }

  const resolvedPath = result.resolvedPath || rawPath;
  const displayName = result.name || fallbackName;

  return (
    <div className="group/img relative overflow-hidden rounded-xl border border-[var(--ag-border)] bg-[var(--ag-subtle)]">
      <button
        type="button"
        onClick={() =>
          onZoom({
            dataUrl: result.dataUrl!,
            name: displayName,
            path: resolvedPath,
            sizeBytes: result.sizeBytes,
          })
        }
        className="block cursor-zoom-in text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-accent)]"
      >
        <div
          className="flex max-h-[220px] min-h-[72px] min-w-[96px] max-w-[280px] items-center justify-center p-1.5"
          style={{
            backgroundImage:
              'linear-gradient(45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.08) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.08) 75%)',
            backgroundSize: '12px 12px',
            backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
          }}
        >
          <img
            src={result.dataUrl}
            alt={displayName}
            className="max-h-[204px] max-w-[264px] rounded-lg object-contain"
          />
        </div>
      </button>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--ag-border)]/70 bg-[var(--ag-elevated)]/90 px-2.5 py-1 text-[10px] text-[var(--ag-text-muted)]">
        <span className="truncate font-mono" title={resolvedPath}>
          {displayName}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="放大预览"
            onClick={() =>
              onZoom({
                dataUrl: result.dataUrl!,
                name: displayName,
                path: resolvedPath,
                sizeBytes: result.sizeBytes,
              })
            }
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <ZoomIn className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="在 Finder 中显示"
            onClick={() => void window.ukihashi.revealPath(resolvedPath)}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <FolderOpen className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const MessageAttachmentsStrip: React.FC<{
  roomId: string | null;
  message: Message;
  align?: 'left' | 'right';
  onZoomImage: (img: LightboxImage) => void;
  onOpenFile?: (filePath: string, name?: string) => void;
}> = ({ roomId, message, align = 'left', onZoomImage, onOpenFile }) => {
  const items = getMessageDisplayAttachments(message);
  if (items.length === 0) return null;

  const images = items.filter((i) => i.kind === 'image');
  const files = items.filter((i) => i.kind === 'file');

  return (
    <div className={`mt-2 space-y-1.5 ${align === 'right' ? 'flex flex-col items-end' : ''}`}>
      {images.length > 0 && (
        <div className={`flex flex-wrap gap-2 ${align === 'right' ? 'justify-end' : ''}`}>
          {images.map((img) => (
            <LocalImageCard
              key={img.id}
              roomId={roomId}
              rawPath={img.path}
              fallbackName={img.name}
              onZoom={onZoomImage}
            />
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div className={`flex flex-wrap gap-1.5 ${align === 'right' ? 'justify-end' : ''}`}>
          {files.map((file) => (
            <div
              key={file.id}
              title={file.path}
              className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 py-1 text-[11px] text-[var(--ag-text)]"
            >
              <button
                type="button"
                onClick={() => {
                  if (onOpenFile) onOpenFile(file.path, file.name);
                  else void window.ukihashi.openPath(file.path);
                }}
                title={onOpenFile ? `在标签页中预览 ${file.name}` : file.path}
                className="flex min-w-0 items-center gap-1.5 text-left transition hover:text-[var(--ag-accent)]"
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <span className="truncate font-medium">{file.name}</span>
              </button>
              {file.sizeBytes ? (
                <span className="shrink-0 font-mono text-[10px] text-[var(--ag-text-muted)]">
                  {formatSize(file.sizeBytes)}
                </span>
              ) : null}
              <button
                type="button"
                title="打开文件"
                onClick={() => void window.ukihashi.openPath(file.path)}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ExternalLink className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="在 Finder 中显示"
                onClick={() => void window.ukihashi.revealPath(file.path)}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ImageLightbox: React.FC<{
  image: LightboxImage;
  onClose: () => void;
}> = ({ image, onClose }) => {
  const [copied, setCopied] = useState(false);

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
        className="flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111214] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-2.5 text-xs text-white/90">
          <div className="min-w-0">
            <div className="truncate font-medium">{image.name}</div>
            <div className="truncate font-mono text-[10px] text-white/50">{image.path}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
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
              {copied ? '已复制路径' : '复制路径'}
            </button>
            <button
              type="button"
              onClick={() => void window.ukihashi.revealPath(image.path)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-white/75 transition hover:bg-white/10 hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              打开目录
            </button>
            <button
              type="button"
              aria-label="关闭预览"
              onClick={onClose}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className="flex flex-1 items-center justify-center overflow-auto p-4"
          style={{
            backgroundImage:
              'linear-gradient(45deg, rgba(255,255,255,0.04) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.04) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.04) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.04) 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
          }}
        >
          <img
            src={image.dataUrl}
            alt={image.name}
            className="max-h-[75vh] max-w-[84vw] rounded-lg object-contain"
          />
        </div>
      </div>
    </div>
  );
};
