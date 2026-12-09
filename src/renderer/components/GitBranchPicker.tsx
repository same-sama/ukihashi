import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, GitBranch, Globe, RefreshCw, Search } from 'lucide-react';
import type { GitBranchInfo } from '../../shared/types';
import { useT } from '../i18n';
import { runsMessages } from '../i18n/messages/runs';

interface GitBranchPickerProps {
  roomId: string;
  value: string;
  branches?: GitBranchInfo[];
  onBranchesLoaded?: (branches: GitBranchInfo[]) => void;
  onChange: (branchName: string) => void | Promise<void>;
  disabled?: boolean;
  title?: string;
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
  tone?: 'default' | 'muted';
  size?: 'xs' | 'sm';
  allowRemote?: boolean;
  placeholder?: string;
}

export const GitBranchPicker: React.FC<GitBranchPickerProps> = ({
  roomId,
  value,
  branches: externalBranches,
  onBranchesLoaded,
  onChange,
  disabled = false,
  title,
  align = 'left',
  placement = 'bottom',
  tone = 'default',
  size = 'xs',
  allowRemote = true,
  placeholder,
}) => {
  const { t } = useT(runsMessages);
  const resolvedPlaceholder = placeholder ?? t('selectBranch');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [internalBranches, setInternalBranches] = useState<GitBranchInfo[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const branches = externalBranches ?? internalBranches;

  const fetchBranches = async () => {
    if (!roomId) return;
    setLoading(true);
    try {
      const list = await window.ukihashi.listGitBranches(roomId);
      setInternalBranches(list);
      onBranchesLoaded?.(list);
    } catch {
      // keep existing list
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    void fetchBranches();
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, roomId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const { locals, remotes } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = branches.filter((b) => {
      if (!allowRemote && b.kind === 'remote') return false;
      if (!q) return true;
      return b.name.toLowerCase().includes(q) || b.commitSha.toLowerCase().includes(q);
    });
    return {
      locals: filtered.filter((b) => b.kind === 'local'),
      remotes: filtered.filter((b) => b.kind === 'remote'),
    };
  }, [branches, query, allowRemote]);

  const handleSelect = async (branchName: string) => {
    setOpen(false);
    if (branchName === value) return;
    await onChange(branchName);
  };

  const triggerHeight = size === 'sm' ? 'h-7 px-2 text-xs' : 'h-6 px-1.5 text-[11px]';

  return (
    <div ref={containerRef} className="relative inline-flex min-w-0">
      <button
        type="button"
        disabled={disabled}
        title={title ?? t('baseBranchTitle', { branch: value || resolvedPlaceholder })}
        onClick={() => setOpen((v) => !v)}
        className={`ukihashi-press inline-flex max-w-full items-center gap-1 rounded-md font-mono transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-45 ${triggerHeight} ${
          open
            ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
            : tone === 'muted'
              ? 'text-[var(--ag-text-muted)]'
              : 'text-[var(--ag-text)]'
        }`}
      >
        <GitBranch className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
        <span className="truncate">{value || resolvedPlaceholder}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
      </button>

      {open && (
        <div
          className={`ukihashi-popover absolute z-40 w-60 overflow-hidden rounded-xl bg-[var(--ag-elevated)] shadow-xl ring-1 ring-[var(--ag-border-strong)] ${
            placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1'
          } ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center gap-1.5 border-b border-[var(--ag-border)] px-2.5 py-1.5">
            <Search className="h-3 w-3 shrink-0 text-[var(--ag-text-muted)]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('filterBranchesPlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
            />
            <button
              type="button"
              onClick={() => void fetchBranches()}
              title={t('refreshBranchesTitle')}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto p-1">
            {locals.length === 0 && remotes.length === 0 ? (
              <div className="py-5 text-center text-[11px] text-[var(--ag-text-muted)]">
                {loading ? t('loadingBranches') : t('noMatchingBranches')}
              </div>
            ) : (
              <>
                {locals.length > 0 && (
                  <div>
                    <div className="px-2 py-1 text-[10px] font-medium text-[var(--ag-text-muted)]">
                      {t('localBranches')}
                    </div>
                    {locals.map((b) => {
                      const selected = b.name === value;
                      return (
                        <button
                          key={`local:${b.name}`}
                          type="button"
                          onClick={() => void handleSelect(b.name)}
                          className={`flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11px] transition ${
                            selected
                              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 font-mono">
                            <GitBranch className="h-3 w-3 shrink-0 opacity-70" />
                            <span className="truncate">{b.name}</span>
                            {b.isCurrent && (
                              <span className="shrink-0 rounded bg-[var(--ag-hover)] px-1 text-[9px] font-sans text-[var(--ag-text-muted)]">
                                HEAD
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                              {b.commitSha}
                            </span>
                            {selected && <Check className="h-3 w-3 text-[var(--ag-accent)]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {remotes.length > 0 && (
                  <div className={locals.length > 0 ? 'mt-1 border-t border-[var(--ag-border)] pt-1' : ''}>
                    <div className="px-2 py-1 text-[10px] font-medium text-[var(--ag-text-muted)]">
                      {t('remoteBranches')}
                    </div>
                    {remotes.map((b) => {
                      const selected = b.name === value;
                      return (
                        <button
                          key={`remote:${b.name}`}
                          type="button"
                          onClick={() => void handleSelect(b.name)}
                          className={`flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11px] transition ${
                            selected
                              ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 font-mono">
                            <Globe className="h-3 w-3 shrink-0 opacity-65" />
                            <span className="truncate">{b.name}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                              {b.commitSha}
                            </span>
                            {selected && <Check className="h-3 w-3 text-[var(--ag-accent)]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
