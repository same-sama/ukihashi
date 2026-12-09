export function normalizeProjectPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '/' || /^[a-zA-Z]:[\\/]?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[/\\]+$/, '');
}

export function getFolderBaseName(dirPath: string): string {
  const normalized = normalizeProjectPath(dirPath);
  if (!normalized) return '';
  return normalized.split(/[/\\]/).filter(Boolean).pop() || normalized;
}

export function getProjectDisplayName(
  dirPath: string,
  projectNames?: Record<string, string> | null
): string {
  const normalized = normalizeProjectPath(dirPath);
  if (!normalized) return '';
  const custom = projectNames?.[normalized]?.trim();
  return custom || getFolderBaseName(normalized);
}

export function formatHomeShortPath(dirPath: string): string {
  return dirPath.replace(/^(\/Users\/[^/]+|\/home\/[^/]+)/, '~');
}

/**
 * Convert a user-typed project name (including Chinese/Unicode or spaces) into a safe
 * single-segment local folder name without path traversal or OS-forbidden characters.
 */
export function sanitizeProjectFolderName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[\x00-\x1f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.\s]+|[-.\s]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned.slice(0, 80);
}

/**
 * Validate an explicit single-segment folder name before calling mkdir.
 */
export function isValidSingleFolderSegment(folderName: string): boolean {
  const trimmed = folderName.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  if (/[\x00-\x1f<>:"/\\|?*]/.test(trimmed)) return false;
  return true;
}

/**
 * Extract unique parent directories from existing project paths, preserving recency order.
 */
export function extractParentDirs(projectPaths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of projectPaths) {
    const normalized = normalizeProjectPath(raw);
    if (!normalized) continue;
    const sepIdx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
    if (sepIdx <= 0) continue;
    const parent = normalized.slice(0, sepIdx);
    if (!parent || seen.has(parent)) continue;
    seen.add(parent);
    out.push(parent);
  }
  return out;
}

export function joinDisplayPath(parentDir: string, folderName: string): string {
  const parent = normalizeProjectPath(parentDir);
  const child = folderName.trim();
  if (!parent) return child;
  if (!child) return parent;
  const sep = parent.includes('\\') && !parent.includes('/') ? '\\' : '/';
  return parent.endsWith(sep) ? `${parent}${child}` : `${parent}${sep}${child}`;
}

export type UnsafeTrashReason =
  | 'empty'
  | 'relative'
  | 'system'
  | 'home'
  | 'standard_user_dir'
  | 'protected_ancestor';

const PROTECTED_POSIX_DIRS = new Set([
  '/',
  '/applications',
  '/bin',
  '/cores',
  '/dev',
  '/etc',
  '/home',
  '/library',
  '/opt',
  '/private',
  '/private/etc',
  '/private/tmp',
  '/private/var',
  '/proc',
  '/root',
  '/sbin',
  '/sys',
  '/system',
  '/tmp',
  '/users',
  '/usr',
  '/var',
  '/volumes',
]);

const STANDARD_USER_SUBDIRS = new Set([
  'applications',
  'desktop',
  'documents',
  'downloads',
  'library',
  'movies',
  'music',
  'pictures',
  'public',
]);

function normPosixLike(p: string): string {
  const unified = normalizeProjectPath(p).replace(/\\/g, '/');
  if (!unified) return '';
  if (unified === '/') return '/';
  return unified.replace(/\/+$/, '');
}

function isSameOrAncestorPath(candidate: string, target: string): boolean {
  const c = normPosixLike(candidate).toLowerCase();
  const t = normPosixLike(target).toLowerCase();
  if (!c || !t) return false;
  if (c === t) return true;
  if (c === '/') return true;
  return t.startsWith(`${c}/`);
}

/**
 * Guardrail before moving a project folder to the OS Trash:
 * blocks filesystem roots, OS/system directories, the user's home directory,
 * top-level standard user folders (Desktop/Documents/Downloads/...), and any
 * ancestor of active protected paths (e.g. Ukihashi userData / app / cwd).
 */
export function isSafeProjectDirToTrash(
  dirPath: string,
  options?: {
    homeDir?: string | null;
    protectedPaths?: Array<string | null | undefined>;
  }
): { safe: boolean; reason?: UnsafeTrashReason } {
  const raw = dirPath.trim();
  if (!raw) return { safe: false, reason: 'empty' };
  const isAbsPosix = raw.startsWith('/');
  const isAbsWin = /^[a-zA-Z]:[\\/]/.test(raw);
  if (!isAbsPosix && !isAbsWin) {
    return { safe: false, reason: 'relative' };
  }

  const norm = normPosixLike(raw);
  const low = norm.toLowerCase();

  // Root or Windows drive root (e.g. "C:" / "C:/")
  if (low === '/' || /^[a-z]:\/?$/.test(low)) {
    return { safe: false, reason: 'system' };
  }
  if (PROTECTED_POSIX_DIRS.has(low)) {
    return { safe: false, reason: 'system' };
  }
  // Never trash a direct Windows OS folder like C:/Windows or C:/Users
  if (/^[a-z]:\/(windows|users|program files|program files \(x86\)|programdata)$/.test(low)) {
    return { safe: false, reason: 'system' };
  }
  // Never trash a direct mount point under /Volumes/<disk>
  if (/^\/volumes\/[^/]+$/.test(low)) {
    return { safe: false, reason: 'system' };
  }

  const homeNorm = options?.homeDir ? normPosixLike(options.homeDir) : '';
  if (homeNorm) {
    const homeLow = homeNorm.toLowerCase();
    if (low === homeLow) {
      return { safe: false, reason: 'home' };
    }
    if (low.startsWith(`${homeLow}/`)) {
      const rel = low.slice(homeLow.length + 1);
      if (!rel.includes('/') && STANDARD_USER_SUBDIRS.has(rel)) {
        return { safe: false, reason: 'standard_user_dir' };
      }
    }
  }

  for (const prot of options?.protectedPaths ?? []) {
    if (prot && isSameOrAncestorPath(norm, prot)) {
      return { safe: false, reason: 'protected_ancestor' };
    }
  }

  return { safe: true };
}
