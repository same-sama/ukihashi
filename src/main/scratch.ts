import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Room, ScratchDirInfo } from '../shared/types';

export type ScratchRoomRef = Pick<Room, 'id' | 'name' | 'createdAt' | 'repoPath' | 'scratchPath'>;

const IGNORED_SCRATCH_ENTRIES = new Set(['.DS_Store', 'Thumbs.db']);
const MAX_SLUG_LEN = 32;
const MAX_INSPECT_ENTRIES = 1000;

function safeRealpath(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function isSameOrInside(parentDir: string, candidate: string): boolean {
  const rel = path.relative(safeRealpath(parentDir), safeRealpath(candidate));
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

export function getScratchRoot(baseDir?: string): string {
  if (baseDir && baseDir.trim()) {
    return path.resolve(baseDir.trim());
  }
  const envRoot = process.env.UKIHASHI_SCRATCH_DIR?.trim();
  if (envRoot) {
    return path.resolve(envRoot);
  }
  return path.join(os.homedir(), '.ukihashi', 'scratch');
}

export function slugifyRoomName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LEN)
    .replace(/-+$/g, '');
}

/**
 * Deterministically build a T3 Code-style per-room scratch directory path:
 * `~/.ukihashi/scratch/<YYYY-MM-DD>-<slug>-<id>` (or `<YYYY-MM-DD>-<id>` when name has no ASCII slug).
 * Callers persist this path on the room record so renaming a room never orphans its files.
 */
export function buildRoomScratchPath(
  room: { id: string; name: string; createdAt?: string },
  baseDir?: string
): string {
  const root = getScratchRoot(baseDir);
  const rawDate = room.createdAt?.trim() ?? '';
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
    ? rawDate.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const slug = slugifyRoomName(room.name || '');
  const idPart =
    room.id
      .replace(/^room_/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 16) || 'room';
  const folderName = slug ? `${datePart}-${slug}-${idPart}` : `${datePart}-${idPart}`;
  return path.join(root, folderName);
}

/**
 * Returns the formal project directory when bound, otherwise the assigned scratch directory.
 */
export function getEffectiveWorkspaceDir(
  room: Pick<Room, 'repoPath' | 'scratchPath'> | null | undefined
): string | null {
  if (!room) return null;
  if (room.repoPath && room.repoPath.trim()) return room.repoPath;
  if (room.scratchPath && room.scratchPath.trim()) return room.scratchPath;
  return null;
}

export function isScratchRoom(
  room: Pick<Room, 'repoPath' | 'scratchPath'> | null | undefined
): boolean {
  return Boolean(room && !room.repoPath && room.scratchPath);
}

/**
 * Lazily creates the room's isolated scratch directory on disk when no formal `repoPath` is bound.
 * Returns `null` when the room is bound to a formal project directory.
 */
export function ensureRoomScratchDir(room: ScratchRoomRef, baseDir?: string): string | null {
  if (room.repoPath && room.repoPath.trim()) return null;
  const dir =
    room.scratchPath && room.scratchPath.trim()
      ? path.resolve(room.scratchPath.trim())
      : buildRoomScratchPath(room, baseDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
  return dir;
}

/**
 * Inspect whether a scratch directory exists on disk and how many visible items it contains.
 * Does NOT create the directory if absent.
 */
export function inspectScratchDir(scratchPath: string | null | undefined): ScratchDirInfo {
  const normalized = scratchPath?.trim() ? path.resolve(scratchPath.trim()) : null;
  if (!normalized || !fs.existsSync(normalized)) {
    return { scratchPath: normalized, exists: false, fileCount: 0, nonEmpty: false };
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(normalized);
  } catch {
    return { scratchPath: normalized, exists: false, fileCount: 0, nonEmpty: false };
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    return { scratchPath: normalized, exists: false, fileCount: 0, nonEmpty: false };
  }

  let fileCount = 0;
  let truncated = false;
  const queue: string[] = [normalized];
  while (queue.length > 0 && fileCount < MAX_INSPECT_ENTRIES) {
    const current = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (IGNORED_SCRATCH_ENTRIES.has(entry.name)) continue;
      if (entry.isSymbolicLink()) {
        fileCount += 1;
      } else if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') {
          fileCount += 1;
        } else {
          queue.push(path.join(current, entry.name));
        }
      } else {
        fileCount += 1;
      }
      if (fileCount >= MAX_INSPECT_ENTRIES) {
        truncated = true;
        break;
      }
    }
  }

  return {
    scratchPath: normalized,
    exists: true,
    fileCount,
    nonEmpty: fileCount > 0,
    ...(truncated ? { truncated: true } : {}),
  };
}

export interface CopyScratchResult {
  copiedCount: number;
  skippedCount: number;
  renamed: Array<{ from: string; to: string }>;
}

function filesAreByteEqual(a: string, b: string): boolean {
  try {
    const statA = fs.statSync(a);
    const statB = fs.statSync(b);
    if (statA.size !== statB.size) return false;
    return fs.readFileSync(a).equals(fs.readFileSync(b));
  } catch {
    return false;
  }
}

function pickNonConflictingPath(dir: string, fileName: string, isDir: boolean): string {
  const ext = isDir ? '' : path.extname(fileName);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;
  let counter = 2;
  let candidate = path.join(dir, `${stem}-${counter}${ext}`);
  while (fs.existsSync(candidate)) {
    counter += 1;
    candidate = path.join(dir, `${stem}-${counter}${ext}`);
  }
  return candidate;
}

/**
 * Safely copies files and subdirectories from a scratch directory into a target folder.
 * Never overwrites conflicting files (renames to `name-2.ext` unless byte-identical)
 * and skips symlinks to prevent escaping or recursive loops.
 */
export function validateScratchCopyTarget(scratchDir: string, targetDir: string): void {
  if (!fs.existsSync(scratchDir)) return;
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`找不到目标目录：${targetDir}`);
  }
  if (safeRealpath(scratchDir) !== safeRealpath(targetDir) && isSameOrInside(scratchDir, targetDir)) {
    throw new Error('目标目录不能位于当前临时工作区内部');
  }
}

export function withCopyRollback<T>(operation: (created: string[]) => T): T {
  const created: string[] = [];
  try {
    return operation(created);
  } catch (error) {
    for (const entry of created.reverse()) {
      try {
        if (fs.lstatSync(entry).isDirectory()) fs.rmdirSync(entry);
        else fs.unlinkSync(entry);
      } catch { /* Retain directories that acquired other files. */ }
    }
    throw error;
  }
}

export function copyScratchContentsToDir(
  scratchDir: string,
  targetDir: string,
  journal?: string[]
): CopyScratchResult {
  if (!journal) return withCopyRollback(created => copyScratchContentsToDir(scratchDir, targetDir, created));
  validateScratchCopyTarget(scratchDir, targetDir);
  const srcRoot = path.resolve(scratchDir);
  const dstRoot = path.resolve(targetDir);

  if (!fs.existsSync(srcRoot)) {
    return { copiedCount: 0, skippedCount: 0, renamed: [] };
  }
  if (safeRealpath(srcRoot) === safeRealpath(dstRoot)) {
    return { copiedCount: 0, skippedCount: 0, renamed: [] };
  }

  const result: CopyScratchResult = { copiedCount: 0, skippedCount: 0, renamed: [] };

  const copyRecursive = (currentSrc: string, currentDst: string) => {
    const entries = fs.readdirSync(currentSrc, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_SCRATCH_ENTRIES.has(entry.name)) continue;
      const srcPath = path.join(currentSrc, entry.name);
      const lstat = fs.lstatSync(srcPath);
      if (lstat.isSymbolicLink()) {
        result.skippedCount += 1;
        continue;
      }

      const preferredDst = path.join(currentDst, entry.name);
      if (lstat.isDirectory()) {
        let dstDir = preferredDst;
        if (fs.existsSync(preferredDst)) {
          const dstStat = fs.lstatSync(preferredDst);
          if (!dstStat.isDirectory() || dstStat.isSymbolicLink()) {
            dstDir = pickNonConflictingPath(currentDst, entry.name, true);
            result.renamed.push({
              from: path.relative(srcRoot, srcPath),
              to: path.relative(dstRoot, dstDir),
            });
            fs.mkdirSync(dstDir, { mode: 0o755 });
            journal.push(dstDir);
          }
        } else {
          fs.mkdirSync(dstDir, { mode: 0o755 });
          journal.push(dstDir);
        }
        copyRecursive(srcPath, dstDir);
      } else if (lstat.isFile()) {
        let dstFile = preferredDst;
        if (fs.existsSync(preferredDst)) {
          const dstStat = fs.lstatSync(preferredDst);
          if (dstStat.isFile() && !dstStat.isSymbolicLink() && filesAreByteEqual(srcPath, preferredDst)) {
            result.skippedCount += 1;
            continue;
          }
          dstFile = pickNonConflictingPath(currentDst, entry.name, false);
          result.renamed.push({
            from: path.relative(srcRoot, srcPath),
            to: path.relative(dstRoot, dstFile),
          });
        }
        fs.copyFileSync(srcPath, dstFile, fs.constants.COPYFILE_EXCL);
        journal.push(dstFile);
        result.copiedCount += 1;
      }
    }
  };

  copyRecursive(srcRoot, dstRoot);
  return result;
}

/**
 * Ensures `targetPath` is strictly a direct non-symlink child directory inside the scratch root.
 */
export function isSafeScratchDirToDelete(targetPath: string, baseDir?: string): boolean {
  if (!targetPath || !targetPath.trim()) return false;
  const scratchRoot = path.resolve(getScratchRoot(baseDir));
  const candidate = path.resolve(targetPath.trim());
  const base = path.basename(candidate);
  if (!base || base === '.' || base === '..') return false;
  if (candidate === scratchRoot || path.dirname(candidate) !== scratchRoot) return false;

  if (fs.existsSync(candidate)) {
    try {
      const lstat = fs.lstatSync(candidate);
      if (lstat.isSymbolicLink() || !lstat.isDirectory()) return false;
      const realRoot = safeRealpath(scratchRoot);
      const realCandidate = safeRealpath(candidate);
      if (realCandidate === realRoot || path.dirname(realCandidate) !== realRoot) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Safely deletes a per-room scratch directory only when verified to be a direct child of scratch root.
 */
export function removeScratchDirIfSafe(targetPath: string, baseDir?: string): boolean {
  if (!isSafeScratchDirToDelete(targetPath, baseDir)) return false;
  const candidate = path.resolve(targetPath.trim());
  if (!fs.existsSync(candidate)) return false;
  fs.rmSync(candidate, { recursive: true, force: true });
  return true;
}
