import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AtSign,
  ChevronRight,
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { Room, WorkspaceFileEntry } from '../../shared/types';
import { OrbitalSpinner } from './MotionPrimitives';

interface FileTreeTabProps {
  room: Room | null;
  activeFilePath: string | null;
  refreshToken?: number;
  onBindRepo: () => Promise<void>;
  onOpenFile: (relativePath: string, name?: string) => void;
  onMentionFile?: (relativePath: string) => void;
  onOpenPath: (p: string) => Promise<void>;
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
    return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ag-accent)]" />;
  }
  if (IMAGE_EXTS.has(e)) {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-500/80" />;
  }
  if (CONFIG_EXTS.has(e)) {
    return <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />;
  }
  if (CODE_EXTS.has(e)) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />;
  }
  return <File className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-75" />;
}

export const FileTreeTab: React.FC<FileTreeTabProps> = ({
  room,
  activeFilePath,
  refreshToken = 0,
  onBindRepo,
  onOpenFile,
  onMentionFile,
  onOpenPath,
}) => {
  const [childrenByDir, setChildrenByDir] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [loadingDirs, setLoadingDirs] = useState<Record<string, boolean>>({});
  const [rootError, setRootError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<WorkspaceFileEntry[]>([]);
  const [searching, setSearching] = useState(false);

  const roomKey = `${room?.id ?? ''}:${room?.repoPath ?? ''}`;
  const loadSeqRef = useRef(0);

  const loadDir = useCallback(
    async (relativeDir: string) => {
      if (!room?.id || !room.repoPath) return;
      const key = relativeDir || '';
      const seq = ++loadSeqRef.current;
      setLoadingDirs((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await window.ukihashi.listWorkspaceDir(room.id, key);
        if (key === '' && loadSeqRef.current !== seq) return;
        if (!res.ok) {
          if (key === '') setRootError(res.error || '无法读取目录');
          return;
        }
        if (key === '') setRootError(null);
        setChildrenByDir((prev) => ({ ...prev, [key]: res.entries }));
      } catch (err) {
        if (key === '') setRootError((err as Error).message || '读取目录失败');
      } finally {
        setLoadingDirs((prev) => ({ ...prev, [key]: false }));
      }
    },
    [room?.id, room?.repoPath]
  );

  // Reset and load root when room or repoPath changes
  useEffect(() => {
    setChildrenByDir({});
    setExpandedDirs({});
    setLoadingDirs({});
    setRootError(null);
    setQuery('');
    setSearchResults([]);
    if (room?.id && room.repoPath) {
      void loadDir('');
    }
  }, [roomKey, loadDir, room?.id, room?.repoPath]);

  // Reload root when workspace files change (e.g. saved external artifact into workspace)
  useEffect(() => {
    if (refreshToken > 0 && room?.id && room.repoPath) {
      void loadDir('');
    }
  }, [refreshToken, loadDir, room?.id, room?.repoPath]);

  // Debounced search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !room?.id || !room.repoPath) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void window.ukihashi
        .searchWorkspaceFiles(room.id, trimmed)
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
  }, [query, room?.id, room?.repoPath]);

  const handleToggleDir = (relativePath: string) => {
    const nextExpanded = !expandedDirs[relativePath];
    setExpandedDirs((prev) => ({ ...prev, [relativePath]: nextExpanded }));
    if (nextExpanded && !childrenByDir[relativePath]) {
      void loadDir(relativePath);
    }
  };

  const handleRefresh = () => {
    if (!room?.id || !room.repoPath) return;
    const dirsToReload = ['', ...Object.keys(expandedDirs).filter((k) => expandedDirs[k])];
    setChildrenByDir({});
    for (const dir of dirsToReload) {
      void loadDir(dir);
    }
  };

  if (!room?.repoPath) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
          <FolderOpen className="h-5 w-5" />
        </div>
        <p className="mt-3 text-xs font-medium text-[var(--ag-text)]">尚未绑定项目目录</p>
        <p className="mt-1 max-w-[210px] text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
          绑定本地目录后，可以直接浏览项目文件并在主画布中预览 Markdown 与代码。
        </p>
        <button
          type="button"
          onClick={() => void onBindRepo()}
          className="mt-3.5 inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          绑定本地目录
        </button>
      </div>
    );
  }

  const repoName = room.repoPath.split(/[/\\]/).filter(Boolean).pop() || room.repoPath;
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
              onClick={() => handleToggleDir(entry.relativePath)}
              style={{ paddingLeft }}
              className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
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
              <div className="ukihashi-tab-panel-in">
                {isLoading && children.length === 0 ? (
                  <div
                    style={{ paddingLeft: paddingLeft + 20 }}
                    className="py-1 text-[11px] text-[var(--ag-text-muted)]"
                  >
                    加载中…
                  </div>
                ) : children.length === 0 ? (
                  <div
                    style={{ paddingLeft: paddingLeft + 20 }}
                    className="py-1 text-[11px] text-[var(--ag-text-muted)] opacity-70"
                  >
                    空目录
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

      return (
        <div
          key={entry.relativePath}
          className={`group relative flex h-7 w-full items-center rounded-md transition-colors duration-150 ${
            isActive
              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
          }`}
        >
          {isActive && (
            <span
              aria-hidden="true"
              className="ukihashi-chip-in absolute left-0 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[var(--ag-accent)]"
            />
          )}
          <button
            type="button"
            onClick={() => onOpenFile(entry.relativePath, entry.name)}
            title={entry.relativePath}
            style={{ paddingLeft: paddingLeft + 14 }}
            className="flex min-w-0 flex-1 items-center gap-1.5 pr-2 text-left text-xs"
          >
            <FileIcon ext={entry.ext} />
            <span className="truncate">{entry.name}</span>
          </button>
          {onMentionFile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMentionFile(entry.relativePath);
              }}
              title="引用此文件到聊天输入框"
              aria-label={`引用 ${entry.name} 到聊天`}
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
          <span
            title={room.repoPath}
            className="truncate font-mono text-[11px] font-medium text-[var(--ag-text-secondary)]"
          >
            {repoName}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={handleRefresh}
              title="刷新文件树"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingDirs[''] ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void onOpenPath(room.repoPath!)}
              title="在 Finder 中打开目录"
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
            placeholder="筛选文件…"
            className="h-7 w-full rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-7 pr-6 text-xs text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清除搜索"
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
            <div className="px-2 py-4 text-center text-xs text-[var(--ag-text-muted)]">搜索中…</div>
          ) : searchResults.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-[var(--ag-text-muted)]">
              没有匹配的文件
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
                    onClick={() => onOpenFile(entry.relativePath, entry.name)}
                    title={entry.relativePath}
                    className={`flex w-full flex-col rounded-md px-2 py-1.5 text-left transition ${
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
          <div className="px-2 py-4 text-center text-xs text-[var(--ag-text-muted)]">加载中…</div>
        ) : rootEntries.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-[var(--ag-text-muted)]">
            目录为空
          </div>
        ) : (
          <div className="space-y-0.5">{renderTree(rootEntries, 0)}</div>
        )}
      </div>
    </div>
  );
};
