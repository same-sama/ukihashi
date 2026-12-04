import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaPreviewResult, MessageAttachment } from '../shared/types';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 15 * 1024 * 1024;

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

const FILE_EXT_MIME: Record<string, string> = {
  ...IMAGE_EXT_MIME,
  '.pdf': 'application/pdf',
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

export function getRoomAttachmentsDir(roomId: string, baseDir?: string): string {
  const safeRoom = roomId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const root = baseDir ?? path.join(os.homedir(), '.ukihashi');
  return path.join(root, 'attachments', safeRoom);
}

export function guessMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return FILE_EXT_MIME[ext] ?? 'application/octet-stream';
}

export function isImageExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext in IMAGE_EXT_MIME;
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

/**
 * Save a user-uploaded file (from disk path or pasted base64 payload) into the room's shared attachments folder
 * so every local MCP / ACP / CLI agent in the room can read it by absolute path.
 */
export function saveUploadedAttachment(params: {
  roomId: string;
  fileName: string;
  sourcePath?: string;
  dataBase64?: string;
  mimeType?: string;
  baseDir?: string;
}): MessageAttachment {
  const dir = getRoomAttachmentsDir(params.roomId, params.baseDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });

  let buf: Buffer;
  let originalName = params.fileName;

  if (params.sourcePath) {
    const resolvedSrc = path.resolve(expandTilde(params.sourcePath));
    if (!fs.existsSync(resolvedSrc) || !fs.statSync(resolvedSrc).isFile()) {
      throw new Error(`找不到文件：${params.sourcePath}`);
    }
    const stat = fs.statSync(resolvedSrc);
    if (stat.size > MAX_UPLOAD_BYTES) {
      throw new Error(`文件超过 25MB 上限：${path.basename(resolvedSrc)}`);
    }
    buf = fs.readFileSync(resolvedSrc);
    if (!originalName) originalName = path.basename(resolvedSrc);
  } else if (params.dataBase64) {
    const cleanB64 = params.dataBase64.replace(/^data:[^;]+;base64,/, '');
    buf = Buffer.from(cleanB64, 'base64');
    if (buf.length > MAX_UPLOAD_BYTES) {
      throw new Error('粘贴的文件超过 25MB 上限');
    }
  } else {
    throw new Error('缺少文件来源（sourcePath 或 dataBase64）');
  }

  const cleanName = sanitizeFileName(originalName);
  const stamp = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const targetPath = path.join(dir, `${stamp}_${cleanName}`);
  fs.writeFileSync(targetPath, buf);

  const mimeType = params.mimeType?.trim() || guessMimeType(targetPath);
  const kind: 'image' | 'file' =
    mimeType.startsWith('image/') || isImageExtension(targetPath) ? 'image' : 'file';

  return {
    id: crypto.randomUUID(),
    name: cleanName,
    path: targetPath,
    mimeType,
    sizeBytes: buf.length,
    kind,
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
    return {
      id: crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 12),
      name: path.basename(resolved),
      path: resolved,
      mimeType,
      sizeBytes: stat.size,
      kind,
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
 * Safely read a local image file as a base64 data URL for inline rendering in the Electron renderer.
 * Only permits known image extensions and caps file size to prevent abuse or memory spikes.
 */
export function readSafeImagePreview(
  rawPath: string,
  searchRoots: Array<string | null | undefined>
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
    const data = fs.readFileSync(resolved);
    return {
      ok: true,
      dataUrl: `data:${mimeType};base64,${data.toString('base64')}`,
      mimeType,
      sizeBytes: stat.size,
      name: path.basename(resolved),
      resolvedPath: resolved,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
