import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaPreviewOptions, WorkspaceFileContent, WorkspaceFileEntry } from '../shared/types';
import {
  buildMediaUrl,
  expandTilde,
  guessMimeType,
  isAudioExtension,
  isImageExtension,
  isPdfExtension,
  isVideoExtension,
  MAX_STREAM_MEDIA_BYTES,
} from './attachments';

const MAX_TEXT_BYTES = 1024 * 1024; // 1 MB
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_DIR_ENTRIES = 500;
const MAX_SEARCH_VISITED = 4000;

const IGNORED_NAMES = new Set([
  '.git',
  '.DS_Store',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
]);

const MARKDOWN_EXTS = new Set(['.md', '.mdx', '.markdown']);

const BINARY_EXTS = new Set([
  '.pdf',
  '.zip',
  '.gz',
  '.tgz',
  '.tar',
  '.rar',
  '.7z',
  '.dmg',
  '.pkg',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.wasm',
  '.sqlite',
  '.sqlite3',
  '.db',
  '.icns',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.eot',
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
]);

function safeRealpath(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

export function isPathInsideRoot(rootDir: string, targetPath: string): boolean {
  const realRoot = safeRealpath(rootDir);
  const realTarget = safeRealpath(targetPath);
  const rel = path.relative(realRoot, realTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function toPosixRelative(rootDir: string, targetPath: string): string {
  return path.relative(rootDir, targetPath).split(path.sep).join('/');
}

function looksBinaryBuffer(buf: Buffer): boolean {
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function listWorkspaceDir(
  rootDir: string,
  relativeDir = ''
): { ok: boolean; entries: WorkspaceFileEntry[]; truncated?: boolean; error?: string } {
  if (!rootDir || !fs.existsSync(rootDir)) {
    return { ok: false, entries: [], error: '房间工作目录不存在' };
  }
  const cleanRel = (relativeDir || '').replace(/^[/\\]+/, '');
  const targetDir = path.resolve(rootDir, cleanRel || '.');
  if (!isPathInsideRoot(rootDir, targetDir)) {
    return { ok: false, entries: [], error: '拒绝访问工作目录之外的路径' };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(targetDir);
  } catch {
    return { ok: false, entries: [], error: '无法读取目标目录' };
  }
  if (!stat.isDirectory()) {
    return { ok: false, entries: [], error: '目标路径不是目录' };
  }

  let dirents: fs.Dirent[];
  try {
    dirents = fs.readdirSync(targetDir, { withFileTypes: true });
  } catch (err) {
    return { ok: false, entries: [], error: (err as Error).message || '读取目录失败' };
  }

  const entries: WorkspaceFileEntry[] = [];
  for (const d of dirents) {
    if (IGNORED_NAMES.has(d.name)) continue;
    const abs = path.join(targetDir, d.name);
    if (!isPathInsideRoot(rootDir, abs)) continue;

    let kind: 'dir' | 'file' | null = null;
    let sizeBytes: number | undefined;
    if (d.isDirectory()) {
      kind = 'dir';
    } else if (d.isFile()) {
      kind = 'file';
      try {
        sizeBytes = fs.statSync(abs).size;
      } catch {
        // ignore stat errors
      }
    } else if (d.isSymbolicLink()) {
      try {
        const s = fs.statSync(abs);
        if (s.isDirectory()) kind = 'dir';
        else if (s.isFile()) {
          kind = 'file';
          sizeBytes = s.size;
        }
      } catch {
        continue;
      }
    }
    if (!kind) continue;

    entries.push({
      name: d.name,
      relativePath: toPosixRelative(rootDir, abs),
      absolutePath: abs,
      kind,
      sizeBytes,
      ext: kind === 'file' ? path.extname(d.name).toLowerCase() : undefined,
    });
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });

  const truncated = entries.length > MAX_DIR_ENTRIES;
  return {
    ok: true,
    entries: truncated ? entries.slice(0, MAX_DIR_ENTRIES) : entries,
    truncated,
  };
}

export function searchWorkspaceFiles(
  rootDir: string,
  query: string,
  limit = 50
): WorkspaceFileEntry[] {
  const q = query.trim().toLowerCase();
  if (!q || !rootDir || !fs.existsSync(rootDir)) return [];

  const results: WorkspaceFileEntry[] = [];
  const queue: string[] = [rootDir];
  let visited = 0;

  while (queue.length > 0 && visited < MAX_SEARCH_VISITED && results.length < limit) {
    const dir = queue.shift()!;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const d of dirents) {
      if (IGNORED_NAMES.has(d.name)) continue;
      visited += 1;
      if (visited >= MAX_SEARCH_VISITED) break;

      const abs = path.join(dir, d.name);
      if (!isPathInsideRoot(rootDir, abs)) continue;

      if (d.isDirectory()) {
        queue.push(abs);
        continue;
      }
      if (!d.isFile()) continue;

      const rel = toPosixRelative(rootDir, abs);
      if (rel.toLowerCase().includes(q) || d.name.toLowerCase().includes(q)) {
        let sizeBytes: number | undefined;
        try {
          sizeBytes = fs.statSync(abs).size;
        } catch {
          // ignore
        }
        results.push({
          name: d.name,
          relativePath: rel,
          absolutePath: abs,
          kind: 'file',
          sizeBytes,
          ext: path.extname(d.name).toLowerCase(),
        });
        if (results.length >= limit) break;
      }
    }
  }

  results.sort((a, b) => {
    const aNameHit = a.name.toLowerCase().includes(q) ? 0 : 1;
    const bNameHit = b.name.toLowerCase().includes(q) ? 0 : 1;
    if (aNameHit !== bNameHit) return aNameHit - bNameHit;
    return a.relativePath.length - b.relativePath.length;
  });

  return results;
}

export function getKnownAgentArtifactRoots(homeDir = os.homedir()): string[] {
  return [
    path.join(homeDir, '.ukihashi'),
    path.join(homeDir, '.codex', 'visualizations'),
    path.join(homeDir, '.codex', 'generated_images'),
    path.join(homeDir, '.gemini', 'antigravity', 'brain'),
  ].filter((dir) => fs.existsSync(dir));
}

function resolveReadableFile(
  rawPath: string,
  allowedRoots: Array<string | null | undefined>,
  extraArtifactRoots: string[] = getKnownAgentArtifactRoots()
): { resolvedFile: string; matchedRoot: string; fromArtifactRoot: boolean } | { error: string } {
  const cleaned = rawPath
    .trim()
    .replace(/^['"`(<[]+|['"`>)\],.;:!?]+$/g, '')
    .replace(/^file:\/\//i, '');
  // Strip optional line/column suffix like `src/App.tsx:42:10` or `#L42`
  const withoutFragment = cleaned.replace(/#L\d+(?:-L?\d+)?$/i, '').replace(/:\d+(?::\d+)?$/, '');

  if (!withoutFragment || /^https?:\/\//i.test(withoutFragment) || /^data:/i.test(withoutFragment)) {
    return { error: '不支持打开外部链接' };
  }

  const validRoots = allowedRoots
    .filter((r): r is string => Boolean(r && r.trim()))
    .map((r) => path.resolve(expandTilde(r.trim())))
    .filter((r) => fs.existsSync(r));

  const expanded = expandTilde(withoutFragment);

  if (path.isAbsolute(expanded)) {
    const normalized = path.resolve(expanded);
    for (const root of validRoots) {
      if (isPathInsideRoot(root, normalized)) {
        try {
          if (fs.existsSync(normalized) && fs.statSync(normalized).isFile()) {
            return { resolvedFile: normalized, matchedRoot: root, fromArtifactRoot: false };
          }
        } catch {
          // continue
        }
      }
    }
    for (const artifactRoot of extraArtifactRoots) {
      if (isPathInsideRoot(artifactRoot, normalized)) {
        try {
          if (fs.existsSync(normalized) && fs.statSync(normalized).isFile()) {
            return { resolvedFile: normalized, matchedRoot: artifactRoot, fromArtifactRoot: true };
          }
        } catch {
          // continue
        }
      }
    }
    if (validRoots.length === 0) {
      return { error: `找不到文件：${withoutFragment}` };
    }
    return { error: `在当前工作目录内找不到文件：${withoutFragment}` };
  }

  if (validRoots.length === 0) {
    return { error: '当前房间尚未绑定工作目录' };
  }

  for (const root of validRoots) {
    const candidate = path.resolve(root, expanded);
    if (!isPathInsideRoot(root, candidate)) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { resolvedFile: candidate, matchedRoot: root, fromArtifactRoot: false };
      }
    } catch {
      // continue
    }
  }

  return { error: `在当前工作目录内找不到文件：${withoutFragment}` };
}

export function readWorkspaceFile(
  rawPath: string,
  allowedRoots: Array<string | null | undefined>,
  primaryRoot?: string | null,
  extraArtifactRoots?: string[],
  options?: MediaPreviewOptions & { roomId?: string | null }
): WorkspaceFileContent {
  const resolved = resolveReadableFile(rawPath, allowedRoots, extraArtifactRoots);
  if ('error' in resolved) {
    return { ok: false, error: resolved.error };
  }

  const { resolvedFile, matchedRoot } = resolved;

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolvedFile);
  } catch (err) {
    return { ok: false, error: (err as Error).message || '读取文件信息失败' };
  }

  const name = path.basename(resolvedFile);
  const ext = path.extname(name).toLowerCase();
  const insidePrimary = Boolean(primaryRoot && isPathInsideRoot(primaryRoot, resolvedFile));
  const baseForRelative = insidePrimary && primaryRoot ? primaryRoot : matchedRoot;
  const relativePath = toPosixRelative(baseForRelative, resolvedFile);
  const ukihashiDir = path.join(os.homedir(), '.ukihashi');
  const outsideWorkspace =
    Boolean(primaryRoot) &&
    !insidePrimary &&
    (resolved.fromArtifactRoot || isPathInsideRoot(ukihashiDir, resolvedFile));

  if (isImageExtension(resolvedFile)) {
    if (stat.size > MAX_IMAGE_BYTES) {
      return {
        ok: true,
        absolutePath: resolvedFile,
        relativePath,
        name,
        ext,
        kind: 'binary',
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        outsideWorkspace,
      };
    }
    try {
      const mediaUrl =
        options?.roomId !== undefined
          ? buildMediaUrl(options.roomId, resolvedFile, options.maxWidth)
          : undefined;
      if (options?.preferUrl && mediaUrl) {
        return {
          ok: true,
          absolutePath: resolvedFile,
          relativePath,
          name,
          ext,
          kind: 'image',
          mediaUrl,
          sizeBytes: stat.size,
          mtimeMs: stat.mtimeMs,
          outsideWorkspace,
        };
      }
      const buf = fs.readFileSync(resolvedFile);
      const mimeType = guessMimeType(resolvedFile);
      return {
        ok: true,
        absolutePath: resolvedFile,
        relativePath,
        name,
        ext,
        kind: 'image',
        dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
        ...(mediaUrl ? { mediaUrl } : {}),
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        outsideWorkspace,
      };
    } catch (err) {
      return { ok: false, error: (err as Error).message || '读取图片失败' };
    }
  }

  if (isVideoExtension(resolvedFile) || isAudioExtension(resolvedFile) || isPdfExtension(resolvedFile)) {
    const mediaKind: 'video' | 'audio' | 'pdf' = isVideoExtension(resolvedFile)
      ? 'video'
      : isAudioExtension(resolvedFile)
        ? 'audio'
        : 'pdf';
    if (stat.size > MAX_STREAM_MEDIA_BYTES) {
      return {
        ok: true,
        absolutePath: resolvedFile,
        relativePath,
        name,
        ext,
        kind: 'binary',
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        outsideWorkspace,
      };
    }
    const mediaUrl = buildMediaUrl(options?.roomId ?? null, resolvedFile);
    return {
      ok: true,
      absolutePath: resolvedFile,
      relativePath,
      name,
      ext,
      kind: mediaKind,
      mediaUrl,
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      outsideWorkspace,
    };
  }

  if (BINARY_EXTS.has(ext)) {
    return {
      ok: true,
      absolutePath: resolvedFile,
      relativePath,
      name,
      ext,
      kind: 'binary',
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      outsideWorkspace,
    };
  }

  try {
    const truncated = stat.size > MAX_TEXT_BYTES;
    const readLen = Math.min(stat.size, MAX_TEXT_BYTES);
    const fd = fs.openSync(resolvedFile, 'r');
    const buf = Buffer.alloc(readLen);
    try {
      fs.readSync(fd, buf, 0, readLen, 0);
    } finally {
      fs.closeSync(fd);
    }

    if (looksBinaryBuffer(buf)) {
      return {
        ok: true,
        absolutePath: resolvedFile,
        relativePath,
        name,
        ext,
        kind: 'binary',
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        outsideWorkspace,
      };
    }

    const content = buf.toString('utf8');
    const lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;
    return {
      ok: true,
      absolutePath: resolvedFile,
      relativePath,
      name,
      ext,
      kind: MARKDOWN_EXTS.has(ext) ? 'markdown' : 'code',
      content,
      sizeBytes: stat.size,
      truncated,
      lineCount,
      mtimeMs: stat.mtimeMs,
      outsideWorkspace,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '读取文件失败' };
  }
}

export function copyFileToWorkspace(
  rawSourcePath: string,
  allowedRoots: Array<string | null | undefined>,
  targetWorkspaceDir: string,
  extraArtifactRoots?: string[]
): { ok: boolean; relativePath?: string; absolutePath?: string; name?: string; error?: string } {
  if (!targetWorkspaceDir || !fs.existsSync(targetWorkspaceDir)) {
    return { ok: false, error: '当前房间尚未绑定有效的工作目录' };
  }
  const resolved = resolveReadableFile(rawSourcePath, allowedRoots, extraArtifactRoots);
  if ('error' in resolved) {
    return { ok: false, error: resolved.error };
  }

  const srcPath = resolved.resolvedFile;
  if (isPathInsideRoot(targetWorkspaceDir, srcPath)) {
    return {
      ok: true,
      relativePath: toPosixRelative(targetWorkspaceDir, srcPath),
      absolutePath: srcPath,
      name: path.basename(srcPath),
    };
  }

  try {
    const stat = fs.statSync(srcPath);
    if (stat.size > 25 * 1024 * 1024) {
      return { ok: false, error: '文件超过 25MB，请手动在 Finder 中复制' };
    }
    const srcBuf = fs.readFileSync(srcPath);
    const baseName = path.basename(srcPath);
    const ext = path.extname(baseName);
    const stem = ext ? baseName.slice(0, -ext.length) : baseName;

    let candidateName = baseName;
    let destPath = path.join(targetWorkspaceDir, candidateName);
    let counter = 2;
    while (fs.existsSync(destPath)) {
      try {
        const existingBuf = fs.readFileSync(destPath);
        if (existingBuf.equals(srcBuf)) {
          return {
            ok: true,
            relativePath: toPosixRelative(targetWorkspaceDir, destPath),
            absolutePath: destPath,
            name: candidateName,
          };
        }
      } catch {
        // pick next non-conflicting name
      }
      candidateName = `${stem}-${counter}${ext}`;
      destPath = path.join(targetWorkspaceDir, candidateName);
      counter += 1;
    }

    fs.writeFileSync(destPath, srcBuf);
    return {
      ok: true,
      relativePath: toPosixRelative(targetWorkspaceDir, destPath),
      absolutePath: destPath,
      name: candidateName,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '保存到工作区失败' };
  }
}
