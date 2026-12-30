import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaPreviewOptions, MediaPreviewResult, MessageAttachment } from '../shared/types';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_PREVIEW_BYTES = 15 * 1024 * 1024;
export const MAX_STREAM_MEDIA_BYTES = 512 * 1024 * 1024;

const IMAGE_EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
};

const VIDEO_EXT_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
};

const AUDIO_EXT_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
};

const PDF_EXT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
};

const FILE_EXT_MIME: Record<string, string> = {
  ...IMAGE_EXT_MIME,
  ...VIDEO_EXT_MIME,
  ...AUDIO_EXT_MIME,
  ...PDF_EXT_MIME,
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.ts': 'text/typescript',
  '.tsx': 'text/tsx',
  '.js': 'text/javascript',
  '.py': 'text/x-python',
  '.zip': 'application/zip',
};

export function getGlobalAttachmentsRoot(baseDir?: string): string {
  const root = baseDir ?? path.join(os.homedir(), '.ukihashi');
  return path.join(root, 'attachments');
}

export function getRoomAttachmentsDir(roomId: string, baseDir?: string): string {
  const safeRoom = roomId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(getGlobalAttachmentsRoot(baseDir), safeRoom);
}

export function buildMediaUrl(
  roomId: string | null | undefined,
  resolvedPath: string,
  width?: number
): string {
  const params = new URLSearchParams();
  if (roomId && roomId.trim()) {
    params.set('roomId', roomId.trim());
  }
  params.set('path', resolvedPath);
  if (typeof width === 'number' && Number.isFinite(width) && width > 0) {
    params.set('w', String(Math.round(width)));
  }
  return `ukihashi-media://file?${params.toString()}`;
}

function safeRealpath(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function isInsideAuthorizedRoot(rootDir: string, targetPath: string): boolean {
  const realRoot = safeRealpath(rootDir);
  const realTarget = safeRealpath(targetPath);
  const rel = path.relative(realRoot, realTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Strictly validates that a requested local media path resolves to an existing image file
 * inside one of the authorized room searchRoots or `~/.ukihashi/attachments` (symlink-safe).
 */
export function resolveAuthorizedMediaFile(
  rawPath: string,
  searchRoots: Array<string | null | undefined>,
  extraRoots: Array<string | null | undefined> = []
): string | null {
  const cleaned = rawPath
    .trim()
    .replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '')
    .replace(/^file:\/\//i, '');
  if (!cleaned || /^https?:\/\//i.test(cleaned) || /^data:/i.test(cleaned)) {
    return null;
  }

  const authorizedRoots = [
    ...searchRoots,
    getGlobalAttachmentsRoot(),
    ...extraRoots,
  ]
    .filter((r): r is string => Boolean(r && r.trim()))
    .map((r) => path.resolve(expandTilde(r.trim())))
    .filter((r) => {
      try {
        return fs.existsSync(r);
      } catch {
        return false;
      }
    });

  if (authorizedRoots.length === 0) return null;

  const expanded = expandTilde(cleaned);
  const candidates: string[] = [];
  if (path.isAbsolute(expanded)) {
    candidates.push(path.resolve(expanded));
  } else {
    for (const root of authorizedRoots) {
      candidates.push(path.resolve(root, expanded));
    }
  }

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) continue;
      const isImg = isImageExtension(candidate);
      if (!isImg && !isPreviewableMediaExtension(candidate)) continue;
      const stat = fs.statSync(candidate);
      const limit = isImg ? MAX_PREVIEW_BYTES : MAX_STREAM_MEDIA_BYTES;
      if (stat.size > limit) continue;
      if (authorizedRoots.some((root) => isInsideAuthorizedRoot(root, candidate))) {
        return safeRealpath(candidate);
      }
    } catch {
      // ignore unreadable candidate
    }
  }
  return null;
}

export function guessMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return FILE_EXT_MIME[ext] ?? 'application/octet-stream';
}

export function isImageExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext in IMAGE_EXT_MIME;
}

export function isVideoExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext in VIDEO_EXT_MIME;
}

export function isAudioExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext in AUDIO_EXT_MIME;
}

export function isPdfExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext in PDF_EXT_MIME;
}

export function isPreviewableMediaExtension(filePath: string): boolean {
  return (
    isImageExtension(filePath) ||
    isVideoExtension(filePath) ||
    isAudioExtension(filePath) ||
    isPdfExtension(filePath)
  );
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  return base || `file_${Date.now()}`;
}

export function expandTilde(rawPath: string): string {
  if (rawPath === '~') return os.homedir();
  if (rawPath.startsWith('~/')) {
    return path.join(os.homedir(), rawPath.slice(2));
  }
  return rawPath;
}

const IMAGE_DIM_HEADER_BYTES = 65_536;

/**
 * Lightweight pure-JS image header dimension probe (PNG, JPEG, GIF, WebP, BMP).
 * Reads only header bytes so the renderer can match natural aspect ratios without layout jumps.
 */
export function probeImageDimensionsFromBuffer(
  buf: Buffer
): { width: number; height: number } | null {
  if (!buf || buf.length < 10) return null;

  const valid = (w: number, h: number) =>
    w > 0 && h > 0 && w <= 32_768 && h <= 32_768 ? { width: w, height: h } : null;

  // PNG: 8-byte signature + IHDR chunk (width @ 16, height @ 20)
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return valid(buf.readUInt32BE(16), buf.readUInt32BE(20));
  }

  // GIF87a / GIF89a (width @ 6, height @ 8 LE)
  if (
    buf.length >= 10 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38
  ) {
    return valid(buf.readUInt16LE(6), buf.readUInt16LE(8));
  }

  // BMP (width @ 18, height @ 22 LE signed)
  if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return valid(Math.abs(buf.readInt32LE(18)), Math.abs(buf.readInt32LE(22)));
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return valid(w, h);
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return valid(w, h);
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return valid(w, h);
    }
  }

  // JPEG: scan SOF markers
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xff) offset += 1;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 7 <= buf.length) {
        const h = buf.readUInt16BE(offset + 3);
        const w = buf.readUInt16BE(offset + 5);
        return valid(w, h);
      }
      offset += segLen;
    }
  }

  return null;
}

export function probeImageDimensionsFromFile(
  filePath: string
): { width: number; height: number } | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(IMAGE_DIM_HEADER_BYTES);
    const bytesRead = fs.readSync(fd, buf, 0, IMAGE_DIM_HEADER_BYTES, 0);
    if (bytesRead <= 0) return null;
    return probeImageDimensionsFromBuffer(buf.subarray(0, bytesRead));
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
  }
}

/**
 * Save a user-uploaded file (from disk path, raw bytes, or pasted base64 payload) into the room's shared attachments folder
 * so every local MCP / ACP / CLI agent in the room can read it by absolute path.
 */
export function saveUploadedAttachment(params: {
  roomId: string;
  fileName: string;
  sourcePath?: string;
  dataBase64?: string;
  dataBytes?: Uint8Array | ArrayBuffer;
  mimeType?: string;
  baseDir?: string;
}): MessageAttachment {
  const dir = getRoomAttachmentsDir(params.roomId, params.baseDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });

  let buf: Buffer;
  let originalName = params.fileName;

  if (params.sourcePath) {
    const resolvedSrc = path.resolve(expandTilde(params.sourcePath));
    if (!fs.existsSync(resolvedSrc)) {
      throw new Error(`找不到文件或文件夹：${params.sourcePath}`);
    }
    const stat = fs.statSync(resolvedSrc);
    if (stat.isDirectory()) {
      return {
        id: crypto.randomUUID(),
        name: path.basename(resolvedSrc) || sanitizeFileName(originalName),
        path: resolvedSrc,
        mimeType: 'inode/directory',
        sizeBytes: 0,
        kind: 'folder',
      };
    }
    if (!stat.isFile()) {
      throw new Error(`找不到文件：${params.sourcePath}`);
    }
    if (stat.size > MAX_UPLOAD_BYTES) {
      throw new Error(`文件超过 25MB 上限：${path.basename(resolvedSrc)}`);
    }
    buf = fs.readFileSync(resolvedSrc);
    if (!originalName) originalName = path.basename(resolvedSrc);
  } else if (params.dataBytes) {
    buf =
      params.dataBytes instanceof ArrayBuffer
        ? Buffer.from(params.dataBytes)
        : Buffer.from(
            params.dataBytes.buffer,
            params.dataBytes.byteOffset,
            params.dataBytes.byteLength
          );
    if (buf.length > MAX_UPLOAD_BYTES) {
      throw new Error('粘贴的文件超过 25MB 上限');
    }
  } else if (params.dataBase64) {
    const cleanB64 = params.dataBase64.replace(/^data:[^;]+;base64,/, '');
    buf = Buffer.from(cleanB64, 'base64');
    if (buf.length > MAX_UPLOAD_BYTES) {
      throw new Error('粘贴的文件超过 25MB 上限');
    }
  } else {
    throw new Error('缺少文件来源（sourcePath、dataBytes 或 dataBase64）');
  }

  const cleanName = sanitizeFileName(originalName);
  const stamp = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const targetPath = path.join(dir, `${stamp}_${cleanName}`);
  fs.writeFileSync(targetPath, buf);

  const mimeType = params.mimeType?.trim() || guessMimeType(targetPath);
  const kind: 'image' | 'file' =
    mimeType.startsWith('image/') || isImageExtension(targetPath) ? 'image' : 'file';
  const dims = kind === 'image' ? probeImageDimensionsFromBuffer(buf) : null;

  return {
    id: crypto.randomUUID(),
    name: cleanName,
    path: targetPath,
    mimeType,
    sizeBytes: buf.length,
    kind,
    ...(dims ? { width: dims.width, height: dims.height } : {}),
  };
}

/**
 * Resolve a raw path (absolute, ~/, or relative to room/agent/attachments roots) into a verified local file path.
 */
export function resolveExistingLocalFile(
  rawPath: string,
  searchRoots: Array<string | null | undefined>
): string | null {
  const cleaned = rawPath
    .trim()
    .replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '')
    .replace(/^file:\/\//i, '');
  if (!cleaned || /^https?:\/\//i.test(cleaned) || /^data:/i.test(cleaned)) {
    return null;
  }

  const expanded = expandTilde(cleaned);
  const candidates: string[] = [];
  if (path.isAbsolute(expanded)) {
    candidates.push(path.normalize(expanded));
  } else {
    for (const root of searchRoots) {
      if (root && root.trim()) {
        candidates.push(path.resolve(root.trim(), expanded));
      }
    }
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore permission/stat errors
    }
  }
  return null;
}

export function buildAttachmentFromExistingPath(
  rawPath: string,
  searchRoots: Array<string | null | undefined>
): MessageAttachment | null {
  const resolved = resolveExistingLocalFile(rawPath, searchRoots);
  if (!resolved) return null;
  try {
    const stat = fs.statSync(resolved);
    const mimeType = guessMimeType(resolved);
    const kind: 'image' | 'file' =
      mimeType.startsWith('image/') || isImageExtension(resolved) ? 'image' : 'file';
    const dims = kind === 'image' ? probeImageDimensionsFromFile(resolved) : null;
    return {
      id: crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 12),
      name: path.basename(resolved),
      path: resolved,
      mimeType,
      sizeBytes: stat.size,
      kind,
      ...(dims ? { width: dims.width, height: dims.height } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Scan message text for explicit markdown image links and inline local image file paths
 * (e.g. `/Users/.../foo.png`, `vibe_images/icon.png`, `~/Desktop/shot.jpg`).
 */
export function extractInlineImageAttachments(
  body: string,
  searchRoots: Array<string | null | undefined>
): MessageAttachment[] {
  if (!body) return [];
  const rawCandidates = new Set<string>();

  // 1. Markdown image syntax ![alt](path)
  const mdImageRe = /!\[[^\]]*\]\(([^)\n]+)\)/g;
  for (const match of body.matchAll(mdImageRe)) {
    if (match[1]) rawCandidates.add(match[1].trim());
  }

  // 2. Inline code spans containing an image path
  const codeSpanRe = /`([^`\n]+\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico))`/gi;
  for (const match of body.matchAll(codeSpanRe)) {
    if (match[1]) rawCandidates.add(match[1].trim());
  }

  // 3. Bare absolute, ~/, or relative paths ending with image extensions (handles CJK punctuation boundaries)
  const barePathRe =
    /(?:^|[\s:：(\[（「【《"'`])((?:\/|~\/|\.\.?\/|[a-zA-Z0-9_.-]+\/)[a-zA-Z0-9_.@\-\/\\ ]+?\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico))(?=$|[\s.,;:!?，。；：！？、)\]）」】》"'`])/gi;
  for (const match of body.matchAll(barePathRe)) {
    if (match[1]) rawCandidates.add(match[1].trim());
  }

  const seenResolved = new Set<string>();
  const results: MessageAttachment[] = [];
  for (const raw of rawCandidates) {
    const att = buildAttachmentFromExistingPath(raw, searchRoots);
    if (att && att.kind === 'image' && !seenResolved.has(att.path)) {
      seenResolved.add(att.path);
      results.push(att);
    }
  }
  return results;
}

/**
 * Merge explicit attachment paths and inline-detected image paths into a deduplicated MessageAttachment list.
 */
export function collectMessageAttachments(params: {
  body: string;
  explicitPaths?: string[];
  existingAttachments?: MessageAttachment[];
  searchRoots: Array<string | null | undefined>;
}): MessageAttachment[] {
  const byPath = new Map<string, MessageAttachment>();

  for (const att of params.existingAttachments ?? []) {
    if (att?.path) byPath.set(att.path, att);
  }
  for (const p of params.explicitPaths ?? []) {
    const att = buildAttachmentFromExistingPath(p, params.searchRoots);
    if (att && !byPath.has(att.path)) {
      byPath.set(att.path, att);
    }
  }
  for (const att of extractInlineImageAttachments(params.body, params.searchRoots)) {
    if (!byPath.has(att.path)) {
      byPath.set(att.path, att);
    }
  }
  return Array.from(byPath.values());
}

/**
 * Safely read a local image file preview for inline rendering in the Electron renderer.
 * When `options.preferUrl` is true, returns a lightweight `ukihashi-media://` URL without reading
 * or base64-encoding bytes into IPC memory; otherwise keeps backward-compatible `dataUrl` alongside `mediaUrl`.
 */
export function readSafeImagePreview(
  rawPath: string,
  searchRoots: Array<string | null | undefined>,
  options?: MediaPreviewOptions & { roomId?: string | null }
): MediaPreviewResult {
  const resolved = resolveExistingLocalFile(rawPath, searchRoots);
  if (!resolved) {
    return { ok: false, error: '找不到图片文件' };
  }
  if (!isImageExtension(resolved)) {
    return { ok: false, error: '仅支持预览常见图片格式' };
  }
  try {
    const stat = fs.statSync(resolved);
    if (stat.size > MAX_PREVIEW_BYTES) {
      return { ok: false, error: '图片超过 15MB 预览限制' };
    }
    const mimeType = guessMimeType(resolved);
    const mediaUrl = buildMediaUrl(options?.roomId ?? null, resolved, options?.maxWidth);
    const dims = probeImageDimensionsFromFile(resolved);
    if (options?.preferUrl) {
      return {
        ok: true,
        mediaUrl,
        mimeType,
        sizeBytes: stat.size,
        ...(dims ? { width: dims.width, height: dims.height } : {}),
        name: path.basename(resolved),
        resolvedPath: resolved,
      };
    }
    const data = fs.readFileSync(resolved);
    return {
      ok: true,
      dataUrl: `data:${mimeType};base64,${data.toString('base64')}`,
      mediaUrl,
      mimeType,
      sizeBytes: stat.size,
      ...(dims ? { width: dims.width, height: dims.height } : {}),
      name: path.basename(resolved),
      resolvedPath: resolved,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
