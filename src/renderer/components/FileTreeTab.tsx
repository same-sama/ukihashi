import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  ChevronRight,
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Image as ImageIcon,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { DiffFileSummary, Room, WorkspaceFileEntry, WorktreeInfo } from '../../shared/types';
import {
  serializeDragPayload,
  type DraggedWorkbenchPayload,
} from '../utils/workbench';
import { OrbitalSpinner } from './MotionPrimitives';
import { TahoeButton } from './TahoePrimitives';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

interface FileTreeTabProps {
  room: Room | null;
  worktrees?: WorktreeInfo[];
  activeFilePath: string | null;
  refreshToken?: number;
  expandedDirs?: string[];
  onExpandedDirsChange?: (dirs: string[]) => void;
  selectedWorktreeId?: string | null;
  onSelectedWorktreeIdChange?: (id: string | null) => void;
  onBindRepo: () => Promise<void>;
  onPromoteScratch?: () => void;
  onOpenFile: (relativePath: string, name?: string, worktreeId?: string | null) => void;
  onDragStartFile?: (payload: DraggedWorkbenchPayload) => void;
  onDragEndFile?: () => void;
  onOpenDiff?: (
    targetId: string,
    agentName: string,
    agentColor?: string,
    branchName?: string | null,
    initialFilePath?: string | null
  ) => void;
  onMentionFile?: (relativePath: string) => void;
  onOpenPath: (p: string) => Promise<void>;
}

const GIT_STATUS_BADGE: Record<DiffFileSummary['status'], { code: string; cls: string }> = {
  added: { code: 'A', cls: 'text-emerald-600 dark:text-emerald-400' },
  untracked: { code: '?', cls: 'text-[var(--ag-text-muted)]' },
  modified: { code: 'M', cls: 'text-[var(--ag-text-secondary)]' },
  deleted: { code: 'D', cls: 'text-red-500' },
  renamed: { code: 'R', cls: 'text-[var(--ag-text-muted)]' },
};

function shortBranch(branch: string | null): string {
  if (!branch) return '';
  const m = branch.match(/^ukihashi\/[^/]+\/(.+)$/);
  return m ? m[1] : branch;
}

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.php',
  '.sh', '.bash', '.zsh', '.css', '.scss', '.less', '.html', '.vue', '.svelte', '.sql',
]);

const CONFIG_EXTS = new Set(['.json', '.jsonc', '.yaml', '.yml', '.toml', '.xml', '.ini', '.env']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico']);
const MD_EXTS = new Set(['.md', '.mdx', '.markdown']);

function FileIcon({ ext, isMarkdown }: { ext?: string; isMarkdown?: boolean }) {
  const e = (ext || '').toLowerCase();
  if (isMarkdown || MD_EXTS.has(e)) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />;
  }
  if (IMAGE_EXTS.has(e)) {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />;
  }
  if (CONFIG_EXTS.has(e)) {
    return <FileJson className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />;
  }
  if (CODE_EXTS.has(e)) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />;
  }
  return <File className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-75" />;
}

const FileTreeTabInner: React.FC<FileTreeTabProps> = ({
  room,
  worktrees = [],
  activeFilePath,
  refreshToken = 0,
  expandedDirs: controlledExpandedDirs,
  onExpandedDirsChange,
  selectedWorktreeId: controlledSelectedWorktreeId,
  onSelectedWorktreeIdChange,
  onBindRepo,
  onPromoteScratch,
  onOpenFile,
  onDragStartFile,
  onDragEndFile,
  onOpenDiff,
  onMentionFile,
  onOpenPath,
}) => {
  const { t } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const [localSelectedWorktreeId, setLocalSelectedWorktreeId] = useState<string>('');
  const [childrenByDir, setChildrenByDir] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [localExpandedDirs, setLocalExpandedDirs] = useState<Record<string, boolean>>({});
  const [loadingDirs, setLoadingDirs] = useState<Record<string, boolean>>({});
  const [rootError, setRootError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<WorkspaceFileEntry[]>([]);
  const [searching, setSearching] = useState(false);

  const isWorktreeControlled = controlledSelectedWorktreeId !== undefined;
  const selectedWorktreeId = isWorktreeControlled
    ? (controlledSelectedWorktreeId ?? '')
    : localSelectedWorktreeId;

  const setSelectedWorktreeId = useCallback(
    (nextId: string) => {
      if (!isWorktreeControlled) {
        setLocalSelectedWorktreeId(nextId);
      }
      onSelectedWorktreeIdChange?.(nextId || null);
    },
    [isWorktreeControlled, onSelectedWorktreeIdChange]
  );

  const isExpandedControlled = controlledExpandedDirs !== undefined;
  const expandedDirs = useMemo<Record<string, boolean>>(() => {
    if (!isExpandedControlled) return localExpandedDirs;
    const map: Record<string, boolean> = {};
    for (const dir of controlledExpandedDirs) {
      map[dir] = true;
    }
    return map;
  }, [isExpandedControlled, controlledExpandedDirs, localExpandedDirs]);

  const expandedListRef = useRef<string[]>([]);
  expandedListRef.current = isExpandedControlled
    ? controlledExpandedDirs
    : Object.keys(localExpandedDirs).filter((k) => localExpandedDirs[k]);

  const realWorktrees = useMemo(
    () => worktrees.filter((w) => w.exists && !w.id.startsWith('placeholder:')),
    [worktrees]
  );

  const activeWorktree = useMemo(
    () => realWorktrees.find((w) => w.id === selectedWorktreeId) ?? null,
    [realWorktrees, selectedWorktreeId]
  );

  // Reset selectedWorktreeId if it no longer exists (e.g. removed or room switched)
  useEffect(() => {
    if (selectedWorktreeId && !realWorktrees.some((w) => w.id === selectedWorktreeId)) {
      setSelectedWorktreeId('');
    }
  }, [realWorktrees, selectedWorktreeId, setSelectedWorktreeId]);

  const effectiveWtId = activeWorktree?.id ?? null;

  // Map relative file path -> git status + owning worktree for instant Diff jump
  const statusByPath = useMemo(() => {
    const map = new Map<string, { status: DiffFileSummary['status']; worktree: WorktreeInfo; count: number }>();
    const source = activeWorktree ? [activeWorktree] : realWorktrees;
    for (const wt of source) {
      const stats: DiffFileSummary[] =
        wt.fileStats && wt.fileStats.length > 0
          ? wt.fileStats
          : wt.changedFiles.map((p) => ({
              path: p,
              status: 'modified' as const,
              additions: 0,
              deletions: 0,
              isBinary: false,
              tooLarge: false,
            }));
      for (const f of stats) {
        const prev = map.get(f.path);
        if (!prev) {
          map.set(f.path, { status: f.status, worktree: wt, count: 1 });
        } else {
          prev.count += 1;
        }
      }
    }
    return map;
  }, [activeWorktree, realWorktrees]);

  const isScratch = Boolean(room && !room.repoPath && room.scratchPath);
  const workspaceRoot = room?.repoPath ?? room?.scratchPath ?? null;
  const roomKey = `${room?.id ?? ''}:${workspaceRoot ?? ''}:${effectiveWtId ?? 'main'}`;
  const loadSeqRef = useRef(new Map<string, symbol>());

  const loadDir = useCallback(
    async (relativeDir: string) => {
      if (!room?.id || !workspaceRoot) return;
      const key = relativeDir || '';
      const seq = Symbol(key);
      loadSeqRef.current.set(key, seq);
      const current = () => loadSeqRef.current.get(key) === seq;
      setLoadingDirs((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await window.ukihashi.listWorkspaceDir(room.id, key, effectiveWtId);
        if (!current()) return;
        if (!res.ok) {
          if (key === '') setRootError(res.error || tRef.current('treeCannotReadDir'));
          return;
        }
        if (key === '') setRootError(null);
        setChildrenByDir((prev) => ({ ...prev, [key]: res.entries }));
      } catch (err) {
        if (current() && key === '') setRootError((err as Error).message || tRef.current('treeReadDirFailed'));
      } finally {
        if (current()) {
          loadSeqRef.current.delete(key);
          setLoadingDirs((prev) => ({ ...prev, [key]: false }));
        }
      }
    },
    [room?.id, workspaceRoot, effectiveWtId]
  );

  // Reset and load root (+ preserved expanded dirs when controlled) on room / worktree change
  useEffect(() => {
    setChildrenByDir({});
    if (!isExpandedControlled) {
      setLocalExpandedDirs({});
    }
    setLoadingDirs({});
    setRootError(null);
    setQuery('');
    setSearchResults([]);
    if (room?.id && workspaceRoot) {
      void loadDir('');
      if (isExpandedControlled) {
        for (const dir of expandedListRef.current) {
          if (dir) void loadDir(dir);
        }
      }
    }
    return () => loadSeqRef.current.clear();
  }, [roomKey, loadDir, room?.id, workspaceRoot, isExpandedControlled]);

  // Ensure any externally restored/expanded directories load their children
  useEffect(() => {
    if (!isExpandedControlled || !room?.id || !workspaceRoot || !controlledExpandedDirs) return;
    for (const dir of controlledExpandedDirs) {
      if (dir && !childrenByDir[dir] && !loadSeqRef.current.has(dir)) {
        void loadDir(dir);
      }
    }
  }, [isExpandedControlled, controlledExpandedDirs, childrenByDir, loadDir, room?.id, workspaceRoot]);

  // Reload root when workspace files change (e.g. saved external artifact into workspace)
  useEffect(() => {
    if (refreshToken > 0 && room?.id && workspaceRoot) {
      void loadDir('');
    }
  }, [refreshToken, loadDir, room?.id, workspaceRoot]);

  // Debounced search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !room?.id || !workspaceRoot) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void window.ukihashi
        .searchWorkspaceFiles(room.id, trimmed, effectiveWtId)
        .then((list) => {
          if (!cancelled) {
            setSearchResults(list);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchResults([]);
            setSearching(false);
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, room?.id, workspaceRoot, effectiveWtId]);

  const handleToggleDir = (relativePath: string) => {
    const nextExpanded = !expandedDirs[relativePath];
    if (isExpandedControlled) {
      const current = controlledExpandedDirs ?? [];
      const nextDirs = nextExpanded
        ? current.includes(relativePath)
          ? current
          : [...current, relativePath]
        : current.filter((d) => d !== relativePath);
      onExpandedDirsChange?.(nextDirs);
    } else {
      setLocalExpandedDirs((prev) => {
        const next = { ...prev, [relativePath]: nextExpanded };
        onExpandedDirsChange?.(Object.keys(next).filter((k) => next[k]));
        return next;
      });
    }
    if (nextExpanded && !childrenByDir[relativePath]) {
      void loadDir(relativePath);
    }
  };

  const handleRefresh = () => {
    if (!room?.id || !workspaceRoot) return;
    const dirsToReload = ['', ...Object.keys(expandedDirs).filter((k) => expandedDirs[k])];
    loadSeqRef.current.clear();
    setLoadingDirs({});
    setChildrenByDir({});
    for (const dir of dirsToReload) {
      void loadDir(dir);
    }
  };

  if (!room || !workspaceRoot) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
          <FolderOpen className="h-5 w-5" />
        </div>
        <p className="mt-3 text-xs font-medium text-[var(--ag-text)]">{t('treeUnboundTitle')}</p>
        <p className="mt-1 max-w-[210px] text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
          {t('treeUnboundDesc')}
        </p>
        <button
          type="button"
          onClick={() => void onBindRepo()}
          className="mt-3.5 inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-subtle)] px-3 text-xs font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-active)]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          {t('treeBindLocalFolder')}
        </button>
      </div>
    );
  }

  const repoName = workspaceRoot.split(/[/\\]/).filter(Boolean).pop() || workspaceRoot;
  const rootEntries = childrenByDir[''] ?? [];

  const renderTree = (entries: WorkspaceFileEntry[], depth: number): React.ReactNode => {
    return entries.map((entry) => {
      const paddingLeft = 8 + depth * 14;
      if (entry.kind === 'dir') {
        const isOpen = Boolean(expandedDirs[entry.relativePath]);
        const isLoading = Boolean(loadingDirs[entry.relativePath]);
        const children = childrenByDir[entry.relativePath] ?? [];
        return (
          <div key={entry.relativePath}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => handleToggleDir(entry.relativePath)}
              style={{ paddingLeft }}
              className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-xs font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
            >
              <ChevronRight
                className={`h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${
                  isOpen ? 'rotate-90' : ''
                }`}
              />
              {isLoading ? (
                <OrbitalSpinner className="h-3.5 w-3.5 text-[var(--ag-accent)]" />
              ) : isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
              )}
              <span className="truncate">{entry.name}</span>
            </button>
            {isOpen && (
              <div className="ukihashi-tab-panel-in relative">
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-[var(--ag-border-strong)]" style={{ left: paddingLeft + 6 }} />
                {isLoading && children.length === 0 ? (
                  <div
                    style={{ paddingLeft: paddingLeft + 20 }}
                    className="py-1 text-[11px] text-[var(--ag-text-muted)]"
                  >
                    {t('loadingEllipsis')}
                  </div>
                ) : children.length === 0 ? (
                  <div
                    style={{ paddingLeft: paddingLeft + 20 }}
                    className="py-1 text-[11px] text-[var(--ag-text-muted)] opacity-70"
                  >
                    {t('treeEmptyDir')}
                  </div>
                ) : (
                  renderTree(children, depth + 1)
                )}
              </div>
            )}
          </div>
        );
      }

      const isActive =
        activeFilePath !== null &&
        (activeFilePath === entry.relativePath || activeFilePath === entry.absolutePath);

      const startFileDrag = (e: React.DragEvent) => {
        const payload: DraggedWorkbenchPayload = {
          source: 'tree',
          roomId: room.id,
          kind: 'file',
          path: entry.relativePath,
          name: entry.name,
          worktreeId: effectiveWtId,
          sourceDock: 'right',
        };
        serializeDragPayload(e.dataTransfer, payload);
        onDragStartFile?.(payload);
      };

      return (
        <div
          key={entry.relativePath}
          draggable
          onDragStart={startFileDrag}
          onDragEnd={() => onDragEndFile?.()}
          className={`group relative flex h-7 w-full cursor-grab items-center rounded-md transition-colors duration-150 active:cursor-grabbing ${
            isActive
              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
          }`}
        >
          <button
            type="button"
            onClick={() => onOpenFile(entry.relativePath, entry.name, effectiveWtId)}
            title={t('treeFileItemTitle', { path: entry.relativePath })}
            style={{ paddingLeft: paddingLeft + 18 }}
            className="flex min-w-0 flex-1 items-center gap-1.5 pr-1.5 text-left text-xs"
          >
            <FileIcon ext={entry.ext} />
            <span className="truncate">{entry.name}</span>
          </button>
          {(() => {
            const gitInfo = statusByPath.get(entry.relativePath);
            if (!gitInfo) return null;
            const badge = GIT_STATUS_BADGE[gitInfo.status] ?? GIT_STATUS_BADGE.modified;
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDiff?.(
                    gitInfo.worktree.id,
                    gitInfo.worktree.agentName,
                    gitInfo.worktree.agentColor,
                    gitInfo.worktree.branchName,
                    entry.relativePath
                  );
                }}
                title={
                  gitInfo.count > 1
                    ? t('treeDiffMultiBranchTitle', {
                        count: gitInfo.count,
                        agent: gitInfo.worktree.agentName,
                      })
                    : t('treeDiffSingleBranchTitle', { agent: gitInfo.worktree.agentName })
                }
                className={`mr-1 inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded px-1 font-mono text-[10px] font-semibold transition hover:bg-[var(--ag-elevated)] ${badge.cls}`}
              >
                {gitInfo.count > 1 ? `${badge.code}${gitInfo.count}` : badge.code}
              </button>
            );
          })()}
          {onMentionFile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMentionFile(entry.relativePath);
              }}
              title={t('treeMentionFileTitle')}
              aria-label={t('treeMentionFileAria', { name: entry.name })}
              className="mr-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] opacity-0 transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-accent)] group-focus-within:opacity-100 group-hover:opacity-100"
            >
              <AtSign className="h-3 w-3" />
            </button>
          )}
        </div>
      );
    });
  };

  return (
    <div className="flex h-full flex-col">
      {/* Sticky Header: Repo label + search + micro actions */}
      <div className="shrink-0 space-y-2 border-b border-[var(--ag-border)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-1.5">
          {realWorktrees.length > 0 && !isScratch ? (
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <GitBranch className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
              <select
                value={selectedWorktreeId}
                onChange={(e) => setSelectedWorktreeId(e.target.value)}
                title={activeWorktree?.worktreePath ?? workspaceRoot}
                className="h-7 min-w-0 flex-1 truncate rounded-lg bg-[var(--ag-subtle)] px-2 font-mono text-[11px] text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-hover)] focus-visible:ring-1 focus-visible:ring-[var(--ag-focus-ring)]"
              >
                <option value="">
                  {repoName} ({room.baseBranch})
                </option>
                {realWorktrees.map((wt) => (
                  <option key={wt.id} value={wt.id}>
                    {wt.agentName} · {shortBranch(wt.branchName)}
                    {wt.changedFiles.length > 0 ? ` (${wt.changedFiles.length})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {isScratch && (
                <span className="shrink-0 rounded border border-[var(--ag-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-muted)]">
                  {t('scratchPill')}
                </span>
              )}
              <span
                title={workspaceRoot}
                className="truncate font-mono text-[11px] font-medium text-[var(--ag-text-secondary)]"
              >
                {repoName}
              </span>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={handleRefresh}
              title={t('treeRefreshTitle')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingDirs[''] ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void onOpenPath(activeWorktree?.worktreePath ?? workspaceRoot)}
              title={
                isScratch
                  ? t('treeOpenScratchInFinderTitle', { path: workspaceRoot })
                  : t('openFolderInFinderTitle')
              }
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <FolderOpen className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ag-text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('treeFilterPlaceholder')}
            className="h-7 w-full rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-7 pr-6 text-xs text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('treeClearSearchAria')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Tree or Search Results */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1.5 select-none">
        {rootError ? (
          <div className="px-2 py-4 text-center text-xs text-red-500">{rootError}</div>
        ) : query.trim() ? (
          searching ? (
            <div className="px-2 py-4 text-center text-xs text-[var(--ag-text-muted)]">
              {t('searchingEllipsis')}
            </div>
          ) : searchResults.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-[var(--ag-text-muted)]">
              {t('treeNoMatchingFiles')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {searchResults.map((entry) => {
                const dirPart = entry.relativePath.includes('/')
                  ? entry.relativePath.slice(0, entry.relativePath.lastIndexOf('/'))
                  : '';
                const isActive =
                  activeFilePath !== null &&
                  (activeFilePath === entry.relativePath || activeFilePath === entry.absolutePath);
                return (
                  <button
                    key={entry.relativePath}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      const payload: DraggedWorkbenchPayload = {
                        source: 'tree',
                        roomId: room.id,
                        kind: 'file',
                        path: entry.relativePath,
                        name: entry.name,
                        worktreeId: effectiveWtId,
                        sourceDock: 'right',
                      };
                      serializeDragPayload(e.dataTransfer, payload);
                      onDragStartFile?.(payload);
                    }}
                    onDragEnd={() => onDragEndFile?.()}
                    onClick={() => onOpenFile(entry.relativePath, entry.name, effectiveWtId)}
                    title={t('treeFileItemTitle', { path: entry.relativePath })}
                    className={`flex w-full cursor-grab flex-col rounded-md px-2 py-1.5 text-left transition active:cursor-grabbing ${
                      isActive
                        ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                        : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-medium">
                      <FileIcon ext={entry.ext} />
                      <span className="truncate">{entry.name}</span>
                    </span>
                    {dirPart && (
                      <span className="mt-0.5 truncate pl-5 font-mono text-[10px] text-[var(--ag-text-muted)]">
                        {dirPart}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )
        ) : loadingDirs[''] && rootEntries.length === 0 ? (
          <div className="px-2 py-4 text-center text-xs text-[var(--ag-text-muted)]">
            {t('loadingEllipsis')}
          </div>
        ) : rootEntries.length === 0 ? (
          isScratch ? (
            <div className="flex h-full flex-col items-center justify-center px-4 py-8 text-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
                <FolderOpen className="h-4 w-4" />
              </div>
              <p className="mt-2.5 text-xs font-medium text-[var(--ag-text)]">
                {t('treeScratchEmptyTitle')}
              </p>
              <p className="mt-1 max-w-[220px] text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                {t('treeScratchEmptyDesc')}
              </p>
              <p
                title={workspaceRoot}
                className="mt-1.5 max-w-full truncate rounded bg-[var(--ag-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--ag-text-muted)]"
              >
                {workspaceRoot.replace(/^(\/Users\/[^/]+|\/home\/[^/]+)/, '~')}
              </p>
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-1.5">
                {onPromoteScratch && (
                  <TahoeButton
                    variant="secondary"
                    size="compact"
                    leadingIcon={<FolderGit2 className="h-3 w-3" />}
                    onClick={onPromoteScratch}
                  >
                    {t('treePromoteToProject')}
                  </TahoeButton>
                )}
                <TahoeButton
                  variant="ghost"
                  size="compact"
                  leadingIcon={<FolderOpen className="h-3 w-3" />}
                  onClick={() => void onBindRepo()}
                >
                  {t('treeBindFolder')}
                </TahoeButton>
              </div>
            </div>
          ) : (
            <div className="px-2 py-6 text-center text-xs text-[var(--ag-text-muted)]">
              {t('treeRootEmpty')}
            </div>
          )
        ) : (
          <div className="space-y-0.5">{renderTree(rootEntries, 0)}</div>
        )}
      </div>

      {isScratch && rootEntries.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-2">
          <span className="truncate text-[10.5px] text-[var(--ag-text-muted)]" title={workspaceRoot}>
            {t('treeNoGitScratch')}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {onPromoteScratch && (
              <TahoeButton
                variant="secondary"
                size="compact"
                leadingIcon={<FolderGit2 className="h-3 w-3" />}
                onClick={onPromoteScratch}
                title={t('treePromoteToProject')}
                className="!text-[11px]"
              >
                {t('treePromoteToProjectShort')}
              </TahoeButton>
            )}
            <TahoeButton
              variant="ghost"
              size="compact"
              onClick={() => void onBindRepo()}
              title={t('treeBindFolder')}
              className="!px-2 !text-[11px]"
            >
              {t('treeBindFolderShort')}
            </TahoeButton>
          </div>
        </div>
      )}
    </div>
  );
};

export const FileTreeTab = React.memo(FileTreeTabInner);
