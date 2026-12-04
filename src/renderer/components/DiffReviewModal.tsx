import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Columns2,
  Copy,
  FileCode2,
  GitBranch,
  LoaderCircle,
  MessageSquarePlus,
  Pencil,
  Rows2,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { DiffFileSummary, StructuredDiffFile, WorktreeDiffBundle } from '../../shared/types';
import {
  buildSplitRows,
  formatDiffFeedbackMessage,
  parseUnifiedPatch,
  type DiffAnnotation,
  type ParsedDiffLine,
} from '../utils/diff';
import { useImeGuard } from '../utils/ime';

interface DiffReviewModalProps {
  roomId: string;
  agentId: string;
  agentName: string;
  agentColor?: string;
  onSendFeedback: (message: string) => Promise<void>;
  onClose: () => void;
}

const STATUS_BADGE: Record<DiffFileSummary['status'], { code: string; cls: string; label: string }> = {
  added: { code: 'A', cls: 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10', label: '新增' },
  untracked: { code: '?', cls: 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10', label: '未跟踪' },
  modified: { code: 'M', cls: 'text-blue-500 border-blue-500/30 bg-blue-500/10', label: '修改' },
  deleted: { code: 'D', cls: 'text-red-500 border-red-500/30 bg-red-500/10', label: '删除' },
  renamed: { code: 'R', cls: 'text-violet-500 border-violet-500/30 bg-violet-500/10', label: '重命名' },
};

function splitDirAndName(filePath: string): { dir: string; name: string } {
  const idx = filePath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: filePath };
  return { dir: filePath.slice(0, idx + 1), name: filePath.slice(idx + 1) };
}

export const DiffReviewModal: React.FC<DiffReviewModalProps> = ({
  roomId,
  agentId,
  agentName,
  agentColor = '#10B981',
  onSendFeedback,
  onClose,
}) => {
  const [bundle, setBundle] = useState<WorktreeDiffBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(true);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileCache, setFileCache] = useState<Record<string, StructuredDiffFile>>({});
  const [loadingFile, setLoadingFile] = useState(false);
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const [fileQuery, setFileQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);

  const [annotations, setAnnotations] = useState<DiffAnnotation[]>([]);
  const [draftTarget, setDraftTarget] = useState<{
    filePath: string;
    lineNumber: number;
    side: 'old' | 'new';
    codeSnippet: string;
    editingId?: string;
  } | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [sending, setSending] = useState(false);
  const { compositionProps, isImeEvent } = useImeGuard();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (draftTarget) {
          e.preventDefault();
          setDraftTarget(null);
          setDraftBody('');
        } else {
          e.preventDefault();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draftTarget, onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoadingBundle(true);
    void window.ukihashi.listWorktreeDiffFiles(roomId, agentId).then((res) => {
      if (cancelled) return;
      setBundle(res);
      setLoadingBundle(false);
      if (res.files.length > 0) {
        setSelectedPath(res.files[0].path);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, agentId]);

  useEffect(() => {
    if (!selectedPath || fileCache[selectedPath]) return;
    let cancelled = false;
    setLoadingFile(true);
    void window.ukihashi.getWorktreeFileDiff(roomId, agentId, selectedPath).then((file) => {
      if (cancelled) return;
      setFileCache((prev) => ({ ...prev, [selectedPath]: file }));
      setLoadingFile(false);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId, agentId, selectedPath, fileCache]);

  const filteredFiles = useMemo(() => {
    const files = bundle?.files ?? [];
    const q = fileQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [bundle, fileQuery]);

  const activeFile = selectedPath ? fileCache[selectedPath] ?? null : null;
  const parsedLines = useMemo(
    () => (activeFile?.patch ? parseUnifiedPatch(activeFile.patch) : []),
    [activeFile?.patch]
  );
  const splitRows = useMemo(
    () => (viewMode === 'split' ? buildSplitRows(parsedLines) : []),
    [viewMode, parsedLines]
  );

  const noteCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of annotations) {
      map.set(a.filePath, (map.get(a.filePath) ?? 0) + 1);
    }
    return map;
  }, [annotations]);

  const openDraftForLine = (line: ParsedDiffLine, preferSide?: 'old' | 'new') => {
    if (!selectedPath || line.kind === 'hunk') return;
    const side: 'old' | 'new' =
      preferSide ?? (line.kind === 'del' ? 'old' : 'new');
    const lineNumber = side === 'old' ? (line.oldLine ?? line.newLine ?? 1) : (line.newLine ?? line.oldLine ?? 1);
    setDraftTarget({
      filePath: selectedPath,
      lineNumber,
      side,
      codeSnippet: line.text,
    });
    setDraftBody('');
  };

  const commitDraft = () => {
    if (!draftTarget || !draftBody.trim()) return;
    if (draftTarget.editingId) {
      setAnnotations((prev) =>
        prev.map((a) =>
          a.id === draftTarget.editingId ? { ...a, body: draftBody.trim() } : a
        )
      );
    } else {
      setAnnotations((prev) => [
        ...prev,
        {
          id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          filePath: draftTarget.filePath,
          lineNumber: draftTarget.lineNumber,
          side: draftTarget.side,
          codeSnippet: draftTarget.codeSnippet,
          body: draftBody.trim(),
        },
      ]);
    }
    setDraftTarget(null);
    setDraftBody('');
  };

  const handleSendAllFeedback = async () => {
    if (annotations.length === 0 || sending) return;
    setSending(true);
    try {
      const msg = formatDiffFeedbackMessage(agentName, bundle?.branchName ?? null, annotations);
      await onSendFeedback(msg);
      onClose();
    } finally {
      setSending(false);
    }
  };

  const renderInlineNotes = (filePath: string, lineNumber: number, side: 'old' | 'new') => {
    const matching = annotations.filter(
      (a) => a.filePath === filePath && a.lineNumber === lineNumber && a.side === side
    );
    const isDraftHere =
      draftTarget &&
      draftTarget.filePath === filePath &&
      draftTarget.lineNumber === lineNumber &&
      draftTarget.side === side;

    if (matching.length === 0 && !isDraftHere) return null;

    return (
      <div className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-2.5 font-sans">
        <div className="max-w-2xl space-y-2">
          {matching.map((note) => {
            if (draftTarget?.editingId === note.id) return null;
            return (
              <div
                key={note.id}
                className="rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] px-3 py-2 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ag-text-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-accent)]" />
                    {note.side === 'old' ? `旧行 ${note.lineNumber}` : `L${note.lineNumber}`} · 评审批注
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftTarget({
                          filePath: note.filePath,
                          lineNumber: note.lineNumber,
                          side: note.side,
                          codeSnippet: note.codeSnippet,
                          editingId: note.id,
                        });
                        setDraftBody(note.body);
                      }}
                      title="编辑批注"
                      className="rounded p-1 hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAnnotations((prev) => prev.filter((a) => a.id !== note.id))
                      }
                      title="删除批注"
                      className="rounded p-1 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--ag-text)]">
                  {note.body}
                </p>
              </div>
            );
          })}

          {isDraftHere && (
            <div className="rounded-xl border border-[var(--ag-accent)]/60 bg-[var(--ag-elevated)] p-2.5 shadow-sm">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
                <span className="font-mono">
                  {draftTarget.side === 'old' ? `旧行 ${draftTarget.lineNumber}` : `L${draftTarget.lineNumber}`} · 添加批注给 @{agentName}
                </span>
                <span className="text-[10px] text-[var(--ag-text-muted)]">⌘/Ctrl + Enter 保存</span>
              </div>
              <textarea
                autoFocus
                rows={2}
                placeholder="写下需要修改的原因或具体建议…"
                value={draftBody}
                {...compositionProps}
                onChange={(e) => setDraftBody(e.target.value)}
                onKeyDown={(e) => {
                  if (isImeEvent(e)) return;
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  }
                }}
                className="w-full resize-y rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
              />
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraftTarget(null);
                    setDraftBody('');
                  }}
                  className="rounded-md px-2.5 py-1 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!draftBody.trim()}
                  onClick={commitDraft}
                  className="ukihashi-press rounded-md bg-[var(--ag-primary-bg)] px-3 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-40"
                >
                  {draftTarget.editingId ? '更新批注' : '添加批注'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[88vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] text-[var(--ag-text)] shadow-2xl">
        {/* Top Chrome Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: agentColor }}
            />
            <h2 className="truncate text-sm font-semibold">{agentName} · Diff 评审</h2>
            {bundle?.branchName && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--ag-text-secondary)]">
                <GitBranch className="h-3 w-3" />
                {bundle.branchName}
                <span className="text-[var(--ag-text-muted)]">→ {bundle.baseBranch}</span>
              </span>
            )}
            {bundle && (
              <span className="hidden items-center gap-2 text-[11px] tabular-nums sm:inline-flex">
                <span className="text-[var(--ag-text-secondary)]">{bundle.files.length} 文件</span>
                <span className="font-mono font-medium text-emerald-500">+{bundle.totalAdditions}</span>
                <span className="font-mono font-medium text-red-500">-{bundle.totalDeletions}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Unified / Split Segmented Toggle */}
            <div className="inline-flex rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-0.5 text-[11px]">
              <button
                type="button"
                aria-pressed={viewMode === 'unified'}
                onClick={() => setViewMode('unified')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  viewMode === 'unified'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-xs'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Rows2 className="h-3.5 w-3.5" />
                Unified
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'split'}
                onClick={() => setViewMode('split')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  viewMode === 'split'
                    ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-xs'
                    : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                Split
              </button>
            </div>

            <button
              type="button"
              disabled={annotations.length === 0 || sending}
              onClick={() => void handleSendAllFeedback()}
              className="ukihashi-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3 py-1.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-35"
            >
              {sending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {annotations.length > 0
                ? `发回 ${annotations.length} 条批注给 @${agentName}`
                : '点击行号添加批注'}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭 Diff 评审"
              className="rounded-lg p-1.5 text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Main Split Body: File Tree + Code Diff */}
        <div className="flex min-h-0 flex-1">
          {/* Left File Sidebar */}
          <aside className="flex w-[264px] shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)]">
            <div className="border-b border-[var(--ag-border)] p-2.5">
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-xs focus-within:border-[var(--ag-accent)]">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                <input
                  type="text"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="筛选变更文件…"
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {loadingBundle ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--ag-text-muted)]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  正在读取变更列表…
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-[var(--ag-text-muted)]">
                  {(bundle?.files.length ?? 0) === 0 ? '工作区干净，暂无差异' : '未匹配到文件'}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredFiles.map((file) => {
                    const isSelected = file.path === selectedPath;
                    const badge = STATUS_BADGE[file.status];
                    const { dir, name } = splitDirAndName(file.path);
                    const notesHere = noteCountByFile.get(file.path) ?? 0;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPath(file.path)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                          isSelected
                            ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                            : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-bold ${badge.cls}`}
                          title={badge.label}
                        >
                          {badge.code}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-[11px] font-medium text-[var(--ag-text)]">
                            {name}
                          </div>
                          {dir && (
                            <div className="truncate font-mono text-[10px] text-[var(--ag-text-muted)]">
                              {dir}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums">
                          {notesHere > 0 && (
                            <span className="rounded-full bg-[var(--ag-accent)] px-1.5 py-0 text-[9px] font-semibold text-white">
                              {notesHere}
                            </span>
                          )}
                          {!file.isBinary && !file.tooLarge ? (
                            <>
                              {file.additions > 0 && (
                                <span className="text-emerald-500">+{file.additions}</span>
                              )}
                              {file.deletions > 0 && (
                                <span className="text-red-500">-{file.deletions}</span>
                              )}
                            </>
                          ) : (
                            <span className="text-[var(--ag-text-muted)]">
                              {file.isBinary ? 'BIN' : 'BIG'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {annotations.length > 0 && (
              <div className="border-t border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                已暂存 <strong className="text-[var(--ag-text)]">{annotations.length}</strong> 条行内批注，点击右上角即可打包打回给 @{agentName}
              </div>
            )}
          </aside>

          {/* Right Diff Viewport */}
          <div className="flex min-w-0 flex-1 flex-col bg-[var(--ag-canvas)]">
            {selectedPath && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-elevated)]/60 px-4 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  <span className="truncate font-mono text-[11px] font-medium text-[var(--ag-text)]">
                    {selectedPath}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(selectedPath);
                      setCopiedPath(true);
                      setTimeout(() => setCopiedPath(false), 1400);
                    }}
                    title="复制文件路径"
                    className="rounded p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    {copiedPath ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
                <span className="hidden text-[11px] text-[var(--ag-text-muted)] md:inline">
                  悬停行号点 <span className="font-mono">+</span> 添加评审批注，支持多行攒批一次性打回
                </span>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-auto font-mono text-[12px] leading-[1.6]">
              {!selectedPath ? (
                <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                  {loadingBundle ? '加载中…' : '当前 Worktree 相对基准分支没有代码改动'}
                </div>
              ) : loadingFile && !activeFile ? (
                <div className="flex h-full items-center justify-center gap-2 font-sans text-xs text-[var(--ag-text-muted)]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  正在加载文件 Diff…
                </div>
              ) : activeFile?.isBinary ? (
                <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                  二进制文件（{selectedPath}），跳过文本 Diff 渲染。
                </div>
              ) : activeFile?.tooLarge ? (
                <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                  文件改动超过 256 KB，为保持界面流畅已跳过完整 Diff 渲染。
                </div>
              ) : parsedLines.length === 0 ? (
                <div className="flex h-full items-center justify-center font-sans text-xs text-[var(--ag-text-muted)]">
                  该文件无文本差异（可能是权限变更或空文件）。
                </div>
              ) : viewMode === 'unified' ? (
                <div className="min-w-fit">
                  {parsedLines.map((line) => {
                    if (line.kind === 'hunk') {
                      return (
                        <div
                          key={line.key}
                          className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]"
                        >
                          {line.text}
                        </div>
                      );
                    }
                    const side: 'old' | 'new' = line.kind === 'del' ? 'old' : 'new';
                    const anchorLine =
                      side === 'old' ? (line.oldLine ?? 1) : (line.newLine ?? line.oldLine ?? 1);
                    const rowBg =
                      line.kind === 'add'
                        ? 'bg-emerald-500/[0.09]'
                        : line.kind === 'del'
                          ? 'bg-red-500/[0.09]'
                          : '';
                    const prefixColor =
                      line.kind === 'add'
                        ? 'text-emerald-500'
                        : line.kind === 'del'
                          ? 'text-red-500'
                          : 'text-[var(--ag-text-muted)]';

                    return (
                      <React.Fragment key={line.key}>
                        <div className={`group flex items-stretch hover:bg-[var(--ag-hover)]/60 ${rowBg}`}>
                          <button
                            type="button"
                            onClick={() => openDraftForLine(line, side)}
                            title="在此行添加批注"
                            className="flex w-7 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100 hover:bg-[var(--ag-accent-soft)]"
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-11 shrink-0 select-none border-r border-[var(--ag-border)]/60 pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                            {line.oldLine ?? ''}
                          </span>
                          <span className="w-11 shrink-0 select-none border-r border-[var(--ag-border)]/60 pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                            {line.newLine ?? ''}
                          </span>
                          <span className={`w-5 shrink-0 select-none text-center ${prefixColor}`}>
                            {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
                          </span>
                          <span className="flex-1 whitespace-pre pr-4 text-[var(--ag-text)]">
                            {line.text}
                          </span>
                        </div>
                        {renderInlineNotes(selectedPath, anchorLine, side)}
                      </React.Fragment>
                    );
                  })}
                </div>
              ) : (
                <div className="min-w-[760px]">
                  {splitRows.map((row) => {
                    if (row.hunkHeader) {
                      return (
                        <div
                          key={row.key}
                          className="border-y border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-1 text-[11px] text-[var(--ag-text-muted)]"
                        >
                          {row.hunkHeader}
                        </div>
                      );
                    }
                    return (
                      <React.Fragment key={row.key}>
                        <div className="grid grid-cols-2 divide-x divide-[var(--ag-border)]">
                          {/* Left (Old) */}
                          <div
                            className={`group flex min-w-0 items-stretch ${
                              row.left?.kind === 'del' ? 'bg-red-500/[0.09]' : ''
                            }`}
                          >
                            {row.left ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openDraftForLine(row.left!, 'old')}
                                  title="在旧行添加批注"
                                  className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100"
                                >
                                  <MessageSquarePlus className="h-3 w-3" />
                                </button>
                                <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)]/50 pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                                  {row.left.oldLine ?? ''}
                                </span>
                                <span className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-2 text-[var(--ag-text)]">
                                  {row.left.text}
                                </span>
                              </>
                            ) : (
                              <span className="h-full w-full bg-[var(--ag-surface)]/40" />
                            )}
                          </div>
                          {/* Right (New) */}
                          <div
                            className={`group flex min-w-0 items-stretch ${
                              row.right?.kind === 'add' ? 'bg-emerald-500/[0.09]' : ''
                            }`}
                          >
                            {row.right ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openDraftForLine(row.right!, 'new')}
                                  title="在新行添加批注"
                                  className="flex w-6 shrink-0 items-center justify-center text-[var(--ag-accent)] opacity-0 transition group-hover:opacity-100"
                                >
                                  <MessageSquarePlus className="h-3 w-3" />
                                </button>
                                <span className="w-10 shrink-0 select-none border-r border-[var(--ag-border)]/50 pr-2 text-right text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                                  {row.right.newLine ?? ''}
                                </span>
                                <span className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-2 text-[var(--ag-text)]">
                                  {row.right.text}
                                </span>
                              </>
                            ) : (
                              <span className="h-full w-full bg-[var(--ag-surface)]/40" />
                            )}
                          </div>
                        </div>
                        {row.left?.kind === 'del' &&
                          row.left.oldLine !== null &&
                          renderInlineNotes(selectedPath, row.left.oldLine, 'old')}
                        {row.right &&
                          row.right.newLine !== null &&
                          renderInlineNotes(selectedPath, row.right.newLine, 'new')}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
