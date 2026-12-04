import React, { useEffect, useRef, useState } from 'react';
import { AgentAvatar } from './AgentAvatar';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Crown,
  FileText,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Globe,
  Hash,
  KeyRound,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentMcpTelemetry,
  AgentProfile,
  AgentProvider,
  AgentRole,
  CollaborationMode,
  DiscoveredAgent,
  LocalAgentSession,
  McpClientConfigStatus,
  McpConnectionBundle,
  McpConnectionTestResult,
  NativeLeadKit,
  PeerStrategy,
  Room,
  StorageInfo,
} from '../../shared/types';
import type { RemoteSession } from './RemoteRoomView';

export type ManagedAgentProvider = Exclude<AgentProvider, 'mcp_external' | 'mock'>;

export interface AgentPresetDraft {
  name?: string;
  color?: string;
  provider: ManagedAgentProvider;
  command?: string;
  args?: string[];
  sessionId?: string | null;
}

const API_PROVIDERS = [
  { value: 'openai_api', name: 'OpenAI Agent', label: 'OpenAI 兼容 API' },
  { value: 'gemini_api', name: 'Gemini Agent', label: 'Gemini API' },
] as const;

const CLI_PROVIDERS = [
  { value: 'codex_app_server', label: 'Codex App Server (推荐 · 支持插话)' },
  { value: 'acp_cli', label: '通用 ACP 协议' },
  { value: 'codex_cli', label: 'Codex CLI' },
  { value: 'antigravity_cli', label: 'Antigravity CLI' },
  { value: 'claude_cli', label: 'Claude CLI' },
  { value: 'custom_cli', label: '自定义 CLI' },
] as const;

const CONNECTION_MODES = [
  { value: 'cli', title: '自动托管 · 免切窗', subtitle: 'App Server / CLI / ACP', badge: '推荐', icon: Terminal },
  { value: 'mcp', title: '外部窗口 · MCP', subtitle: '连接已开桌面窗口', icon: Link2 },
  { value: 'api', title: 'API Key', subtitle: 'OpenAI / Gemini', icon: KeyRound },
] as const;

function ModeMiniPreview({ mode }: { mode: (typeof CONNECTION_MODES)[number]['value'] }) {
  if (mode === 'mcp') {
    return (
      <div className="mb-2.5 h-14 overflow-hidden rounded-lg bg-[var(--ag-subtle)] p-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="h-1.5 w-10 rounded-full bg-[var(--ag-text-muted)]/35" />
          </div>
          <span className="rounded bg-emerald-500/15 px-1 font-mono text-[8px] text-emerald-600 dark:text-emerald-400">
            MCP
          </span>
        </div>
        <div className="mt-2 space-y-1">
          <div className="h-1.5 w-4/5 rounded-full bg-[var(--ag-text-muted)]/20" />
          <div className="h-1.5 w-3/5 rounded-full bg-[var(--ag-text-muted)]/15" />
        </div>
      </div>
    );
  }
  if (mode === 'cli') {
    return (
      <div className="mb-2.5 h-14 overflow-hidden rounded-lg bg-[#16181c] p-2 font-mono text-[9px] leading-tight text-neutral-300">
        <div className="text-emerald-400">$ codex / agy</div>
        <div className="mt-1 text-neutral-400">&gt; running task…</div>
      </div>
    );
  }
  return (
    <div className="mb-2.5 flex h-14 flex-col justify-between overflow-hidden rounded-lg bg-[var(--ag-subtle)] p-2">
      <div className="flex items-center gap-1.5">
        <span className="rounded bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[8px] text-[var(--ag-text-secondary)]">
          sk-••••
        </span>
        <span className="rounded bg-[var(--ag-elevated)] px-1.5 py-0.5 font-mono text-[8px] text-[var(--ag-text-muted)]">
          API
        </span>
      </div>
      <div className="h-1.5 w-2/3 rounded-full bg-[var(--ag-accent)]/30" />
    </div>
  );
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function ModalBackdrop({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const getFocusable = () => {
      const root = containerRef.current;
      if (!root) return [] as HTMLElement[];
      return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el.getClientRects().length > 0
      );
    };

    const rafId = window.requestAnimationFrame(() => {
      const root = containerRef.current;
      if (!root) return;
      if (root.contains(document.activeElement)) return;
      const focusable = getFocusable();
      const preferred =
        root.querySelector<HTMLElement>('[autofocus]') ??
        focusable.find((el) => el.getAttribute('aria-label') !== '关闭') ??
        focusable[0] ??
        root;
      preferred.focus({ preventScroll: true });
    });

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = containerRef.current;
      if (!root) return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!active || active === last || !root.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKey, true);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 outline-none backdrop-blur-sm"
    >
      {children}
    </div>
  );
}

function CopyButton({
  text,
  label = '复制',
  primary = false,
}: {
  text: string;
  label?: string;
  primary?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className={
        primary
          ? 'ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90'
          : 'inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
      }
    >
      {copied ? (
        <Check className={`ukihashi-check-pop h-3 w-3 ${primary ? '' : 'text-emerald-500'}`} />
      ) : (
        <Copy className="h-3 w-3" />
      )}
      {copied ? '已复制' : label}
    </button>
  );
}

const PROVIDER_BADGE_LABELS: Record<AgentProvider, string> = {
  mcp_external: '外部窗口 · MCP',
  codex_app_server: 'Codex App Server',
  acp_cli: 'ACP 通用协议',
  codex_cli: 'Codex CLI',
  antigravity_cli: 'Antigravity CLI',
  claude_cli: 'Claude CLI',
  custom_cli: '自定义 CLI',
  openai_api: 'OpenAI API',
  gemini_api: 'Gemini API',
  mock: 'Mock 演示',
};

const AUTO_COLORS = [
  '#2563EB',
  '#10B981',
  '#7C3AED',
  '#F59E0B',
  '#EC4899',
  '#0EA5E9',
  '#6366F1',
];

function deriveAgentColor(name: string, provider: AgentProvider): string {
  const lower = name.toLowerCase();
  if (lower.includes('codex') || lower.includes('openai') || provider === 'openai_api') return '#10A37F';
  if (lower.includes('claude')) return '#D97757';
  if (lower.includes('antigravity') || lower.includes('gemini') || provider === 'gemini_api') return '#4F46E5';
  if (lower.includes('qoder')) return '#16A34A';
  if (lower.includes('cursor')) return '#111827';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AUTO_COLORS[hash % AUTO_COLORS.length];
}

export const ConnectModal: React.FC<{
  roomId: string | null;
  roomRepoPath?: string | null;
  resolvedDark?: boolean;
  agents?: AgentProfile[];
  mcpTelemetry?: AgentMcpTelemetry[];
  discoveredAgents?: DiscoveredAgent[];
  storageInfo?: StorageInfo | null;
  onInstallCodexMcp?: () => Promise<void>;
  onInstallAntigravityMcp?: () => Promise<void>;
  onInstallMcpClient?: (clientId: string) => Promise<void>;
  onRefreshDiscovery?: () => Promise<void>;
  onInstallHookClient?: (clientId: string) => Promise<void>;
  onUninstallHookClient?: (clientId: string) => Promise<void>;
  onPingMcpAgent?: (agentId: string) => Promise<void>;
  onQuickAddAgent?: (preset: AgentPresetDraft) => Promise<void>;
  onAddManagedAgent: (provider: ManagedAgentProvider, preset?: AgentPresetDraft) => void;
  onOpenSettings?: () => void;
  onClose: () => void;
}> = ({
  roomId,
  roomRepoPath = null,
  resolvedDark = false,
  agents = [],
  mcpTelemetry = [],
  discoveredAgents = [],
  storageInfo,
  onInstallCodexMcp,
  onInstallAntigravityMcp,
  onInstallMcpClient,
  onRefreshDiscovery,
  onInstallHookClient,
  onUninstallHookClient,
  onPingMcpAgent,
  onQuickAddAgent,
  onAddManagedAgent,
  onOpenSettings,
  onClose,
}) => {
  const [mode, setMode] = useState<(typeof CONNECTION_MODES)[number]['value']>('cli');
  const [cliQuery, setCliQuery] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [localSessions, setLocalSessions] = useState<LocalAgentSession[]>([]);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [leadKit, setLeadKit] = useState<NativeLeadKit | null>(null);
  const [installingRulesFile, setInstallingRulesFile] = useState<'AGENTS.md' | 'CLAUDE.md' | null>(null);
  const [rulesNotice, setRulesNotice] = useState<string | null>(null);
  const [bundle, setBundle] = useState<McpConnectionBundle | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const existingManagedNames = new Set(
    agents
      .filter((a) => a.provider !== 'mcp_external')
      .map((a) => a.name.trim().toLowerCase())
  );

  useEffect(() => {
    void onRefreshDiscovery?.();
    let cancelled = false;
    void window.ukihashi
      .listLocalSessions({ repoPath: roomRepoPath, limit: 20 })
      .then((sessions) => {
        if (!cancelled) setLocalSessions(sessions);
      })
      .catch(() => {
        if (!cancelled) setLocalSessions([]);
      });
    void window.ukihashi
      .getLeadKit(roomId)
      .then((kit) => {
        if (!cancelled) setLeadKit(kit);
      })
      .catch(() => {
        if (!cancelled) setLeadKit(null);
      });
    void window.ukihashi.getMcpBundle(roomId).then(
      (next) => {
        if (!cancelled) setBundle(next);
      },
      (error: unknown) => {
        if (!cancelled) setBundleError((error as Error).message);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [roomId, roomRepoPath, agents.length]);

  return (
    <ModalBackdrop onClose={onClose}>
      <div className="ukihashi-floating max-h-[86vh] w-full max-w-xl overflow-y-auto rounded-2xl p-5 text-[var(--ag-text)]">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight">添加协作 Agent</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Visual Mode Cards (Orca-inspired micro-preview) */}
        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {CONNECTION_MODES.map((item) => {
            const selected = mode === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={selected}
                onClick={() => setMode(item.value)}
                className={`rounded-xl p-2.5 text-left transition ${
                  selected
                    ? 'bg-[var(--ag-elevated)] ring-1.5 ring-[var(--ag-text)]'
                    : 'bg-[var(--ag-surface)]/70 ring-1 ring-[var(--ag-border)] hover:bg-[var(--ag-hover)]'
                }`}
              >
                <ModeMiniPreview mode={item.value} />
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[var(--ag-text)]">{item.title}</span>
                  {'badge' in item && item.badge && (
                    <span className="rounded bg-[var(--ag-subtle)] px-1 py-0.2 text-[9px] font-medium text-[var(--ag-text-secondary)]">
                      {item.badge}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ag-text-muted)]">{item.subtitle}</div>
              </button>
            );
          })}
        </div>

        {mode === 'api' && (
          <div className="mt-4">
            {roomId ? (
              <div className="grid grid-cols-2 gap-2.5">
                {API_PROVIDERS.map((provider) => (
                  <button
                    key={provider.value}
                    type="button"
                    onClick={() => onAddManagedAgent(provider.value)}
                    className="flex items-center justify-between gap-2.5 rounded-xl bg-[var(--ag-subtle)] px-3.5 py-2.5 text-left transition hover:bg-[var(--ag-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AgentAvatar
                        name={provider.name}
                        provider={provider.value}
                        size={24}
                        dark={resolvedDark}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                          {provider.name}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[var(--ag-text-muted)]">
                          {provider.value === 'openai_api' ? 'GPT / 兼容端点' : 'Gemini 2.5 / 3'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--ag-text-muted)]">请先选择房间</p>
            )}
          </div>
        )}

        {mode === 'cli' && (
          <div className="mt-4 space-y-2.5">
            {roomId ? (
              <>
                {discoveredAgents.length > 0 && (() => {
                  const q = cliQuery.trim().toLowerCase();
                  const filtered = [...discoveredAgents]
                    .filter((entry) => {
                      if (!q) return true;
                      return (
                        entry.name.toLowerCase().includes(q) ||
                        entry.id.toLowerCase().includes(q) ||
                        (entry.capabilities.acpCommand?.toLowerCase().includes(q) ?? false) ||
                        (q === 'codebody' && entry.id === 'codebuddy')
                      );
                    })
                    .sort((a, b) => Number(b.installed) - Number(a.installed));
                  return (
                    <>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ag-text-muted)]" />
                        <input
                          type="text"
                          value={cliQuery}
                          onChange={(e) => setCliQuery(e.target.value)}
                          placeholder={`搜索 ${discoveredAgents.length} 个内置 Agent（如 Qoder、Claude、CodeBuddy…）`}
                          className="h-9 w-full rounded-xl border border-transparent bg-[var(--ag-subtle)]/80 pl-8.5 pr-3 text-xs text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none transition focus:border-[var(--ag-border-strong)] focus:bg-[var(--ag-canvas)]"
                        />
                      </div>
                      <div className="grid max-h-[264px] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
                        {filtered.map((entry) => {
                          const targetProvider: ManagedAgentProvider =
                            entry.capabilities.cliProvider ?? 'acp_cli';
                          const isAcp = targetProvider === 'acp_cli';
                          const isAppServer = targetProvider === 'codex_app_server';
                          const cleanName = entry.name.replace(/^(OpenAI|Google)\s+/, '');
                          const alreadyAdded = existingManagedNames.has(cleanName.toLowerCase());
                          const isAdding = addingId === entry.id;
                          const presetDraft: AgentPresetDraft = {
                            name: cleanName,
                            color: entry.color,
                            provider: targetProvider,
                            command: isAcp
                              ? (entry.acpBinaryPath || entry.capabilities.acpCommand || '')
                              : (entry.binaryPath || ''),
                            args: isAcp ? (entry.capabilities.acpArgs ?? []) : [],
                          };
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              disabled={isAdding || alreadyAdded}
                              onClick={async () => {
                                if (alreadyAdded) return;
                                if (entry.installed && onQuickAddAgent) {
                                  setAddingId(entry.id);
                                  try {
                                    await onQuickAddAgent(presetDraft);
                                    onClose();
                                  } finally {
                                    setAddingId(null);
                                  }
                                } else {
                                  onAddManagedAgent(targetProvider, presetDraft);
                                }
                              }}
                              title={entry.compliance.notice || (entry.binaryPath ?? '未在 PATH 检测到')}
                              className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition ${
                                alreadyAdded
                                  ? 'cursor-default bg-[var(--ag-subtle)]/45 opacity-60'
                                  : 'bg-[var(--ag-subtle)]/85 hover:bg-[var(--ag-hover)]'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AgentAvatar
                                  name={entry.name}
                                  id={entry.id}
                                  provider={targetProvider}
                                  color={entry.color}
                                  size={24}
                                  dark={resolvedDark}
                                  status={entry.installed ? 'listening' : 'none'}
                                  dimmed={!entry.installed}
                                  ringClass="ring-[var(--ag-subtle)]"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                                    {entry.name}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                                    <span>{isAppServer ? 'App Server' : isAcp ? 'ACP' : 'CLI'}</span>
                                    <span>· {entry.installed ? '已安装' : '未检测到'}</span>
                                  </div>
                                </div>
                              </div>
                              {alreadyAdded ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-emerald-500">
                                  <Check className="h-3 w-3" />
                                  已加入
                                </span>
                              ) : isAdding ? (
                                <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ag-accent)]" />
                              ) : entry.installed && onQuickAddAgent ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--ag-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] ring-1 ring-[var(--ag-border)]/80 transition group-hover:bg-[var(--ag-primary-bg)] group-hover:text-[var(--ag-primary-text)] group-hover:ring-transparent">
                                  <Plus className="h-3 w-3" />
                                  加入
                                </span>
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                              )}
                            </button>
                          );
                        })}
                        {filtered.length === 0 && (
                          <div className="col-span-2 py-4 text-center text-xs text-[var(--ag-text-muted)]">
                            未匹配到内置项，可使用下方「自定义 ACP / CLI」直接接入
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                {localSessions.length > 0 && (() => {
                  const visibleSessions = showAllSessions ? localSessions : localSessions.slice(0, 4);
                  return (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
                          导入本机已有对话（续聊）
                        </span>
                        {localSessions.length > 4 && (
                          <button
                            type="button"
                            onClick={() => setShowAllSessions((v) => !v)}
                            className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                          >
                            {showAllSessions ? '收起' : `全部 (${localSessions.length})`}
                          </button>
                        )}
                      </div>
                      <div className="max-h-[168px] space-y-1 overflow-y-auto pr-0.5">
                        {visibleSessions.map((sess) => {
                          const key = `sess:${sess.client}:${sess.id}`;
                          const isAdding = addingId === key;
                          const label = sess.client === 'codex' ? 'Codex' : 'Claude';
                          const color = sess.client === 'codex' ? '#10b981' : '#d97706';
                          const folderName = sess.cwd ? sess.cwd.split(/[/\\]/).filter(Boolean).pop() : null;
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={isAdding}
                              onClick={async () => {
                                const draft: AgentPresetDraft = {
                                  name: label,
                                  color,
                                  provider: sess.provider,
                                  sessionId: sess.id,
                                };
                                if (onQuickAddAgent) {
                                  setAddingId(key);
                                  try {
                                    await onQuickAddAgent(draft);
                                    onClose();
                                  } finally {
                                    setAddingId(null);
                                  }
                                } else {
                                  onAddManagedAgent(sess.provider, draft);
                                }
                              }}
                              title={`${label} · ${sess.id}${sess.cwd ? ` · ${sess.cwd}` : ''}`}
                              className="group flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)]/75 px-3 py-2 text-left transition hover:bg-[var(--ag-hover)]"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AgentAvatar
                                  name={label}
                                  id={sess.client}
                                  provider={sess.provider}
                                  color={color}
                                  size={20}
                                  dark={resolvedDark}
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                                    {sess.title}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--ag-text-muted)]">
                                    <span>{label}</span>
                                    {sess.matchesRoomRepo ? (
                                      <span className="rounded bg-emerald-500/12 px-1 text-emerald-600 dark:text-emerald-400">
                                        当前项目
                                      </span>
                                    ) : folderName ? (
                                      <span className="truncate font-mono">{folderName}</span>
                                    ) : null}
                                    <span className="font-mono opacity-75">{sess.id.slice(0, 8)}</span>
                                  </div>
                                </div>
                              </div>
                              {isAdding ? (
                                <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ag-accent)]" />
                              ) : (
                                <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--ag-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] ring-1 ring-[var(--ag-border)]/80 transition group-hover:bg-[var(--ag-primary-bg)] group-hover:text-[var(--ag-primary-text)] group-hover:ring-transparent">
                                  续聊
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {leadKit && (
                  <div className="rounded-xl bg-[var(--ag-subtle)]/85 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span className="truncate text-xs font-medium text-[var(--ag-text)]">
                          主控原生窗模式
                        </span>
                        <span className="rounded bg-[var(--ag-elevated)] px-1.5 py-0.2 text-[10px] text-[var(--ag-text-muted)]">
                          留在主控窗口直调队友
                        </span>
                      </div>
                      <CopyButton text={leadKit.quickPrompt} label="复制主控口令" />
                    </div>
                    {leadKit.repoPath && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {(['AGENTS.md', 'CLAUDE.md'] as const).map((targetFile) => {
                          const installed =
                            targetFile === 'AGENTS.md'
                              ? leadKit.agentsMdInstalled
                              : leadKit.claudeMdInstalled;
                          const busy = installingRulesFile === targetFile;
                          return (
                            <button
                              key={targetFile}
                              type="button"
                              disabled={installingRulesFile !== null}
                              onClick={async () => {
                                if (!roomId) return;
                                setInstallingRulesFile(targetFile);
                                setRulesNotice(null);
                                try {
                                  const res = await window.ukihashi.installLeadRules(
                                    roomId,
                                    targetFile
                                  );
                                  setLeadKit(res.kit);
                                  setRulesNotice(res.message);
                                } catch (err) {
                                  setRulesNotice((err as Error).message);
                                } finally {
                                  setInstallingRulesFile(null);
                                }
                              }}
                              className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--ag-elevated)] px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] ring-1 ring-[var(--ag-border)]/70 transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
                            >
                              {busy ? (
                                <LoaderCircle className="h-3 w-3 animate-spin" />
                              ) : installed ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <FileText className="h-3 w-3 opacity-70" />
                              )}
                              <span>{installed ? `更新 ${targetFile}` : `写入 ${targetFile}`}</span>
                            </button>
                          );
                        })}
                        {rulesNotice && (
                          <span className="truncate text-[10.5px] text-emerald-600 dark:text-emerald-400">
                            {rulesNotice}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onAddManagedAgent('acp_cli')}
                    className="flex h-9 items-center justify-between rounded-xl border border-dashed border-[var(--ag-border-strong)] px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <span>自定义 ACP 命令</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddManagedAgent('custom_cli')}
                    className="flex h-9 items-center justify-between rounded-xl border border-dashed border-[var(--ag-border-strong)] px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    <span>自定义 CLI 模板</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-[var(--ag-text-muted)]">请先选择房间</p>
            )}
          </div>
        )}

        {mode === 'mcp' && !bundle && (
          <p role={bundleError ? 'alert' : 'status'} className="mt-4 text-xs text-[var(--ag-text-muted)]">
            {bundleError ? `读取失败：${bundleError}` : '读取配置中…'}
          </p>
        )}

        {mode === 'mcp' && bundle && (
          <McpConnectionDetails
            roomId={roomId}
            roomRepoPath={roomRepoPath}
            resolvedDark={resolvedDark}
            agents={agents}
            mcpTelemetry={mcpTelemetry}
            bundle={bundle}
            storageInfo={storageInfo}
            onInstallCodexMcp={onInstallCodexMcp}
            onInstallAntigravityMcp={onInstallAntigravityMcp}
            onInstallMcpClient={onInstallMcpClient}
            onInstallHookClient={onInstallHookClient}
            onUninstallHookClient={onUninstallHookClient}
            onPingMcpAgent={onPingMcpAgent}
            onOpenSettings={onOpenSettings}
            onClose={onClose}
          />
        )}
      </div>
    </ModalBackdrop>
  );
};

function statusBadgeMeta(status?: McpClientConfigStatus): { label: string; cls: string } {
  if (status === 'configured') {
    return {
      label: '已就绪',
      cls: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500',
    };
  }
  if (status === 'outdated') {
    return {
      label: '可一键升级',
      cls: 'border-amber-500/30 bg-amber-500/10 text-amber-500',
    };
  }
  return {
    label: '尚未配置',
    cls: 'border-[var(--ag-border)] bg-[var(--ag-surface)] text-[var(--ag-text-muted)]',
  };
}

function McpConnectionDetails({
  roomId,
  roomRepoPath = null,
  resolvedDark = false,
  agents,
  mcpTelemetry,
  bundle,
  storageInfo,
  onInstallCodexMcp,
  onInstallAntigravityMcp,
  onInstallMcpClient,
  onInstallHookClient,
  onUninstallHookClient,
  onPingMcpAgent,
  onOpenSettings,
  onClose,
}: {
  roomId: string | null;
  roomRepoPath?: string | null;
  resolvedDark?: boolean;
  agents: AgentProfile[];
  mcpTelemetry: AgentMcpTelemetry[];
  bundle: McpConnectionBundle;
  storageInfo?: StorageInfo | null;
  onInstallCodexMcp?: () => Promise<void>;
  onInstallAntigravityMcp?: () => Promise<void>;
  onInstallMcpClient?: (clientId: string) => Promise<void>;
  onInstallHookClient?: (clientId: string) => Promise<void>;
  onUninstallHookClient?: (clientId: string) => Promise<void>;
  onPingMcpAgent?: (agentId: string) => Promise<void>;
  onOpenSettings?: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'local' | 'remote'>('local');
  const [installing, setInstalling] = useState<string | null>(null);
  const [showAllMcpClients, setShowAllMcpClients] = useState(false);
  const [hookBusyId, setHookBusyId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<McpConnectionTestResult | null>(null);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [showRawConfig, setShowRawConfig] = useState(false);

  const allMcpClients =
    storageInfo?.mcpClients && storageInfo.mcpClients.length > 0
      ? storageInfo.mcpClients
      : [
          {
            id: 'codex',
            label: 'OpenAI Codex',
            configPath: storageInfo?.codexConfigPath ?? '~/.codex/config.toml',
            status: storageInfo?.codexStatus ?? ('missing' as const),
            detected: true,
          },
          {
            id: 'antigravity',
            label: 'Antigravity',
            configPath: storageInfo?.antigravityConfigPath ?? '~/.gemini/config/mcp_config.json',
            status: storageInfo?.antigravityStatus ?? ('missing' as const),
            detected: true,
          },
        ];

  const sortedMcpClients = [...allMcpClients].sort((a, b) => {
    const score = (c: (typeof allMcpClients)[number]) =>
      c.status === 'configured' ? 3 : c.status === 'outdated' ? 2 : c.detected ? 1 : 0;
    return score(b) - score(a);
  });
  const detectedMcpClients = sortedMcpClients.filter((c) => c.detected || c.status !== 'missing');
  const visibleMcpClients =
    showAllMcpClients || detectedMcpClients.length === 0 ? sortedMcpClients : detectedMcpClients;
  const hiddenMcpCount = sortedMcpClients.length - detectedMcpClients.length;

  const runSelfTest = async () => {
    setTesting(true);
    try {
      const res = await window.ukihashi.testMcpConnection(roomId);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  useEffect(() => {
    void runSelfTest();
  }, [roomId, storageInfo?.codexStatus, storageInfo?.antigravityStatus]);

  const liveTelemetry =
    mcpTelemetry.length > 0 ? mcpTelemetry : (testResult?.connectedAgents ?? []);
  const hasConfiguredClient = allMcpClients.some((c) => c.status === 'configured');
  const onlineListeningCount = agents.filter(
    (a) => a.provider === 'mcp_external' && (a.status === 'listening' || a.status === 'working')
  ).length;
  const effectiveOnlineCount = Math.max(
    onlineListeningCount,
    liveTelemetry.filter((t) => t.isWaiting).length
  );

  const clientSetupSection = (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
          {hasConfiguredClient ? '本机客户端 MCP 配置' : '第一步：一键写入本机客户端 MCP 配置'}
        </span>
        {hiddenMcpCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAllMcpClients((v) => !v)}
            className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            {showAllMcpClients ? '仅看本机已装' : `展开全部 (${sortedMcpClients.length})`}
          </button>
        )}
      </div>
      <div className="grid max-h-[210px] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
        {visibleMcpClients.map((client) => {
          const badge = statusBadgeMeta(client.status);
          const runInstall = onInstallMcpClient
            ? () => onInstallMcpClient(client.id)
            : client.id === 'codex'
              ? onInstallCodexMcp
              : client.id === 'antigravity'
                ? onInstallAntigravityMcp
                : undefined;
          const emphasizeInstall = !hasConfiguredClient && client.status !== 'configured';
          return (
            <div
              key={client.id}
              title={client.configPath}
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)] px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AgentAvatar
                  name={client.label}
                  id={client.id}
                  size={20}
                  dark={resolvedDark}
                  dimmed={client.status === 'missing' && !client.detected}
                />
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--ag-text)]">{client.label}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        client.status === 'configured'
                          ? 'bg-emerald-500'
                          : client.status === 'outdated'
                            ? 'bg-amber-500'
                            : client.detected
                              ? 'bg-sky-500/70'
                              : 'bg-[var(--ag-text-muted)]/50'
                      }`}
                    />
                    <span className="truncate">{badge.label}</span>
                  </div>
                </div>
              </div>
              {runInstall && (
                <button
                  type="button"
                  disabled={installing !== null}
                  onClick={async () => {
                    setInstalling(client.id);
                    try {
                      await runInstall();
                    } finally {
                      setInstalling(null);
                    }
                  }}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    emphasizeInstall
                      ? 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)] hover:opacity-90'
                      : client.status === 'configured'
                        ? 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        : 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm hover:bg-[var(--ag-hover)]'
                  }`}
                >
                  {installing === client.id
                    ? '写入中…'
                    : client.status === 'outdated'
                      ? '升级'
                      : client.status === 'configured'
                        ? '重配'
                        : '配置'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  const joinPromptSection = (
    <div className="rounded-xl bg-[var(--ag-subtle)] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-[var(--ag-text)]">
          {hasConfiguredClient
            ? '第二步：发给外部窗口的接入指令'
            : '配置完成后，把这句发给外部窗口'}
        </span>
        <CopyButton text={bundle.joinPrompt} label="复制指令" primary={hasConfiguredClient} />
      </div>
      <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[var(--ag-canvas)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
        {bundle.joinPrompt}
      </pre>
      {roomRepoPath && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
          <FolderOpen className="h-3 w-3 shrink-0 opacity-75" />
          <span className="truncate" title={roomRepoPath}>
            建议在外部窗口先打开目录 <code className="text-[var(--ag-text-secondary)]">{roomRepoPath}</code> 再粘贴接入
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5 text-xs">
        <button
          type="button"
          aria-pressed={tab === 'local'}
          onClick={() => setTab('local')}
          className={`h-7 rounded-md font-medium transition ${
            tab === 'local'
              ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
          }`}
        >
          本机窗口
        </button>
        <button
          type="button"
          aria-pressed={tab === 'remote'}
          onClick={() => setTab('remote')}
          className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md font-medium transition ${
            tab === 'remote'
              ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
          }`}
        >
          <Globe className="h-3.5 w-3.5 text-emerald-500" />
          跨电脑联机
        </button>
      </div>

      {tab === 'local' ? (
        <div className="mt-4 space-y-3 text-xs">
          {/* Progressive step order: Setup client first if none configured; Copy command first once configured */}
          {hasConfiguredClient ? (
            <>
              {joinPromptSection}
              {clientSetupSection}
            </>
          ) : (
            <>
              {clientSetupSection}
              {joinPromptSection}
            </>
          )}

          {/* 3. Separated Bridge Health vs Ready-to-Claim Status */}
          <div className="rounded-xl bg-[var(--ag-subtle)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ag-text)]">
                  <Activity
                    className={`h-3.5 w-3.5 ${
                      testResult?.ok === false ? 'text-amber-500' : 'text-emerald-500'
                    }`}
                  />
                  {testResult
                    ? testResult.ok
                      ? `网桥已启动 · ${testResult.latencyMs}ms`
                      : '网桥连接异常'
                    : '检测中…'}
                </span>
                <span className="text-[var(--ag-border-strong)]">·</span>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                    effectiveOnlineCount > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      effectiveOnlineCount > 0 ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  {effectiveOnlineCount > 0
                    ? `已有 ${effectiveOnlineCount} 个成员在线接单`
                    : '尚无成员挂起监听'}
                </span>
              </div>
              <button
                type="button"
                disabled={testing}
                onClick={() => void runSelfTest()}
                className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${testing ? 'animate-spin' : ''}`} />
                重测
              </button>
            </div>

            {liveTelemetry.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-[var(--ag-border)] pt-2">
                {liveTelemetry.map((t) => {
                  const matchedAgent = agents.find(
                    (a) => a.name.toLowerCase() === t.agentName.toLowerCase()
                  );
                  return (
                    <div
                      key={`${t.roomId}:${t.agentName}`}
                      className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[11px]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            t.isWaiting ? 'bg-emerald-500' : 'bg-[var(--ag-text-muted)]'
                          }`}
                        />
                        <span className="truncate font-medium text-[var(--ag-text)]">
                          {t.agentName}
                        </span>
                        <span
                          className={`font-mono text-[10px] tabular-nums ${
                            t.isLatestBridge
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-500'
                          }`}
                        >
                          {t.isLatestBridge ? `v${t.bridgeVersion}` : '旧版'}
                        </span>
                        <span className="text-[10px] text-[var(--ag-text-muted)]">
                          {t.isWaiting ? '挂起中' : '未挂起'}
                        </span>
                      </div>
                      {matchedAgent && onPingMcpAgent && t.isWaiting && (
                        <button
                          type="button"
                          disabled={pingingId === matchedAgent.id}
                          onClick={async () => {
                            setPingingId(matchedAgent.id);
                            try {
                              await onPingMcpAgent(matchedAgent.id);
                              void runSelfTest();
                            } finally {
                              setPingingId(null);
                            }
                          }}
                          className="rounded px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-emerald-500 disabled:opacity-50"
                        >
                          {pingingId === matchedAgent.id ? '发送中…' : '测唤醒'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Progressive Disclosure: Diagnostic Checks + Raw Configs */}
          <div>
            <button
              type="button"
              onClick={() => setShowRawConfig((v) => !v)}
              className="flex items-center gap-1.5 py-1 text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
            >
              {showRawConfig ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              查看诊断详情与手动配置
            </button>

            {showRawConfig && (
              <div className="mt-2 space-y-3 rounded-xl bg-[var(--ag-subtle)] p-3">
                {/* Native Lifecycle Hook Probes (Extensible multi-client registry) */}
                {storageInfo?.hookClients && storageInfo.hookClients.length > 0 && (
                  <div className="border-b border-[var(--ag-border)] pb-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-medium text-[var(--ag-text)]">原生状态探针 (Hook)</span>
                      <span className="text-[10px] text-[var(--ag-text-muted)]">感知工具执行与回合结束</span>
                    </div>
                    <div className="grid max-h-[180px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                      {storageInfo.hookClients.map((client) => {
                        const enabled = client.status === 'configured';
                        return (
                          <div
                            key={client.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[var(--ag-canvas)] px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  enabled
                                    ? 'bg-emerald-500'
                                    : client.status === 'outdated'
                                      ? 'bg-amber-500'
                                      : 'bg-[var(--ag-text-muted)]'
                                }`}
                              />
                              <span className="truncate font-medium text-[var(--ag-text)]">
                                {client.label}
                              </span>
                            </span>
                            {(onInstallHookClient || onUninstallHookClient) && (
                              <button
                                type="button"
                                disabled={hookBusyId === client.id}
                                onClick={async () => {
                                  setHookBusyId(client.id);
                                  try {
                                    if (enabled && onUninstallHookClient) {
                                      await onUninstallHookClient(client.id);
                                    } else if (onInstallHookClient) {
                                      await onInstallHookClient(client.id);
                                    }
                                  } finally {
                                    setHookBusyId(null);
                                  }
                                }}
                                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
                              >
                                {hookBusyId === client.id
                                  ? '…'
                                  : enabled
                                    ? '移除'
                                    : client.status === 'outdated'
                                      ? '更新'
                                      : '启用'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {testResult && (
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {testResult.checks.map((c) => (
                      <div key={c.id} className="flex items-start gap-1.5 text-[11px]">
                        {c.ok ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--ag-text)]">{c.label}</div>
                          <div
                            className="truncate text-[10px] text-[var(--ag-text-muted)]"
                            title={c.detail}
                          >
                            {c.detail}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
                    <span className="font-mono">~/.codex/config.toml</span>
                    <CopyButton text={bundle.codexToml} />
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[var(--ag-canvas)] p-2.5 font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    {bundle.codexToml}
                  </pre>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
                    <span className="font-mono">~/.gemini/config/mcp_config.json</span>
                    <CopyButton text={bundle.antigravityJson} />
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[var(--ag-canvas)] p-2.5 font-mono text-[10px] text-[var(--ag-text-secondary)]">
                    {bundle.antigravityJson}
                  </pre>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ag-border)] pt-2 text-[11px] text-[var(--ag-text-muted)]">
                  <span className="font-mono">{bundle.mcpHttpUrl}</span>
                  <div className="flex items-center gap-1">
                    <CopyButton text={bundle.mcpHttpUrl} label="地址" />
                    <CopyButton text={bundle.localToken} label="Token" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
          <div className="mt-3 space-y-4 text-xs">
            {!bundle.remoteEnabled && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-amber-600 dark:text-amber-300">
                <span>当前还未开启「跨电脑联机模式」，外部电脑请求会被拒绝。</span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="shrink-0 rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 font-medium text-[var(--ag-primary-text)] hover:opacity-90"
                  >
                    去设置开启
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ag-text-muted)]">联机地址（发给朋友的 Ukihashi 或填进下方配置）：</span>
                <CopyButton text={bundle.remoteHttpUrl.replace(/\/mcp$/, '')} label="复制地址" />
              </div>
              <code className="font-mono text-[11px] text-emerald-500">
                {bundle.remoteHttpUrl.replace(/\/mcp$/, '')}
              </code>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[var(--ag-text-muted)]">访问密钥 (Bearer Token)：</span>
                <CopyButton text={bundle.remoteToken} label="复制 Token" />
              </div>
              <code className="font-mono text-[11px] text-[var(--ag-text)]">{bundle.remoteToken}</code>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">朋友电脑的 Codex 配置 (~/.codex/config.toml)</span>
                <CopyButton text={bundle.remoteCodexToml} />
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                {bundle.remoteCodexToml}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">朋友电脑的 Antigravity 配置 (mcp_config.json)</span>
                <CopyButton text={bundle.remoteAntigravityJson} />
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                {bundle.remoteAntigravityJson}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">发给朋友窗口的跨机接入指令</span>
                <CopyButton text={bundle.remoteJoinPrompt} label="复制接入指令" />
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-surface)] p-3 font-mono text-[11px] text-[var(--ag-text)]">
                {bundle.remoteJoinPrompt}
              </pre>
            </div>
          </div>
        )}
    </>
  );
}

export const JoinRemoteModal: React.FC<{
  onConnected: (session: RemoteSession) => void;
  onClose: () => void;
}> = ({ onConnected, onClose }) => {
  const [baseUrl, setBaseUrl] = useState('http://');
  const [token, setToken] = useState('');
  const [authorName, setAuthorName] = useState('访客用户');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConnecting(true);
    try {
      const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
      const res = await window.ukihashi.remoteConnect({
        baseUrl: cleanUrl,
        token: token.trim(),
      });
      const firstRoomId = res.activeRoomId || res.rooms[0]?.id;
      if (!firstRoomId) {
        throw new Error('宿主机当前没有任何可用房间');
      }
      onConnected({
        baseUrl: cleanUrl,
        token: token.trim(),
        authorName: authorName.trim() || '访客用户',
        rooms: res.rooms,
        activeRoomId: firstRoomId,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setConnecting(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-5 text-xs text-[var(--ag-text)] shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-500" />
            <h2 className="text-base font-semibold">加入朋友的浮橋室 (Remote)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-[var(--ag-text-secondary)]">
              宿主机地址（Tailscale IP / 局域网 / Tunnel）
            </label>
            <input
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://100.x.y.z:18761"
              className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[var(--ag-text-secondary)]">访问密钥 (Bearer Token)</label>
            <input
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="uki_..."
              className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[var(--ag-text-secondary)]">你在对方房间的发言署名</label>
            <input
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="例如：朋友 / Bob"
              className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/[0.07] px-3 py-2 text-red-500">
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--ag-border)] px-3 py-1.5 text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={connecting}
            className="rounded-lg bg-[var(--ag-primary-bg)] px-4 py-1.5 font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-50"
          >
            {connecting ? '连接中…' : '立即联机'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

const MODAL_INPUT_CLS =
  'h-9 w-full rounded-xl border border-transparent bg-[var(--ag-subtle)]/80 px-3 text-[13px] text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)]/75 outline-none transition focus:border-[var(--ag-border-strong)] focus:bg-[var(--ag-canvas)]';

const MODAL_TEXTAREA_CLS =
  'w-full resize-none rounded-xl border border-transparent bg-[var(--ag-subtle)]/80 px-3 py-2.5 text-[13px] leading-relaxed text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)]/75 outline-none transition focus:border-[var(--ag-border-strong)] focus:bg-[var(--ag-canvas)]';

export const AgentModal: React.FC<{
  roomId: string;
  roomMode?: CollaborationMode;
  isLead?: boolean;
  resolvedDark?: boolean;
  initial?: AgentProfile;
  initialProvider?: ManagedAgentProvider;
  initialPreset?: AgentPresetDraft;
  onSave: (payload: {
    id?: string;
    roomId: string;
    name: string;
    role: AgentRole;
    provider: AgentProvider;
    command?: string;
    args?: string[];
    model?: string;
    apiKey?: string;
    baseUrl?: string;
    systemPrompt?: string;
    color?: string;
    sessionId?: string | null;
  }) => Promise<void>;
  onDelete?: (agentId: string) => Promise<void>;
  onClose: () => void;
}> = ({
  roomId,
  roomMode = 'peer',
  isLead = false,
  resolvedDark = false,
  initial,
  initialProvider,
  initialPreset,
  onSave,
  onDelete,
  onClose,
}) => {
  const provider: AgentProvider =
    initial?.provider ?? initialPreset?.provider ?? initialProvider ?? 'mcp_external';
  const defaultRole: AgentRole =
    initial?.role ?? (roomMode === 'coordinator' ? 'worker' : 'peer');

  const [name, setName] = useState(
    initial?.name ??
      initialPreset?.name ??
      (provider === 'openai_api' ? 'OpenAI' : provider === 'gemini_api' ? 'Gemini' : '')
  );
  const [command, setCommand] = useState(initial?.command ?? initialPreset?.command ?? '');
  const [argsText, setArgsText] = useState(
    (initial?.args ?? initialPreset?.args ?? []).join(' ')
  );
  const [model, setModel] = useState(initial?.model ?? '');
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? '');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? '');
  const [sessionId, setSessionId] = useState(
    initial?.sessionId ?? initialPreset?.sessionId ?? ''
  );
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const needsCli = CLI_PROVIDERS.some((option) => option.value === provider);
  const supportsSessionResume =
    provider === 'codex_app_server' ||
    provider === 'codex_cli' ||
    provider === 'claude_cli' ||
    provider === 'antigravity_cli' ||
    provider === 'acp_cli';
  const needsApi = provider === 'openai_api' || provider === 'gemini_api';
  const isBusy =
    Boolean(initial) &&
    (initial?.status === 'working' ||
      initial?.status === 'thinking' ||
      initial?.status === 'waiting_approval');

  const displayName = name.trim() || initial?.name || PROVIDER_BADGE_LABELS[provider];
  const resolvedColor =
    initial?.color ?? initialPreset?.color ?? deriveAgentColor(displayName, provider);
  const connectionBadge =
    provider === 'acp_cli' && command.trim()
      ? `ACP · ${command.trim().split('/').pop()}`
      : PROVIDER_BADGE_LABELS[provider];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        id: initial?.id,
        roomId,
        name: name.trim(),
        role: defaultRole,
        provider,
        command: command.trim(),
        args: argsText.trim() ? argsText.trim().split(/\s+/) : [],
        model: model.trim(),
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim(),
        systemPrompt: systemPrompt.trim(),
        color: resolvedColor,
        ...(supportsSessionResume ? { sessionId: sessionId.trim() || null } : {}),
      });
      onClose();
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ukihashi-floating max-h-[88vh] w-full max-w-[440px] overflow-hidden rounded-2xl text-[var(--ag-text)]"
      >
        {/* Identity Header */}
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-subtle)]">
              <AgentAvatar
                name={displayName}
                provider={provider}
                color={resolvedColor}
                size={26}
                dark={resolvedDark}
              />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
                {initial ? displayName : `配置 ${PROVIDER_BADGE_LABELS[provider]}`}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-md bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                  {connectionBadge}
                </span>
                {isLead && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
                    <Crown className="h-2.5 w-2.5" />
                    主控
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Focused Fields */}
        <div className="max-h-[62vh] space-y-4 overflow-y-auto px-5 pb-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="agent-name-input"
                className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
              >
                名称
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">用于 @点名 与署名</span>
            </div>
            <input
              id="agent-name-input"
              required
              autoFocus={!initial}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 Codex / Qoder / Claude"
              className={MODAL_INPUT_CLS}
            />
          </div>

          {needsCli && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="agent-cli-command"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                >
                  可执行文件
                </label>
                <input
                  id="agent-cli-command"
                  required={provider === 'custom_cli' || provider === 'acp_cli'}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder={
                    provider === 'acp_cli'
                      ? '如 qodercli / kimi'
                      : provider === 'custom_cli'
                        ? '命令名或完整路径'
                        : '默认自动探测'
                  }
                  className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                />
              </div>
              <div>
                <label
                  htmlFor="agent-cli-args"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                >
                  {provider === 'acp_cli' ? 'ACP 启动参数' : '参数模板'}
                </label>
                <input
                  id="agent-cli-args"
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  placeholder={provider === 'acp_cli' ? '如 --acp' : '如 -p {{prompt}}'}
                  className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                />
              </div>
            </div>
          )}

          {needsApi && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="agent-api-model"
                    className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    模型名
                  </label>
                  <input
                    id="agent-api-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={provider === 'gemini_api' ? 'gemini-2.5-pro' : 'gpt-4.1'}
                    className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="agent-api-baseurl"
                    className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    Base URL
                  </label>
                  <input
                    id="agent-api-baseurl"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="默认官方端点"
                    className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                  />
                </div>
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="agent-api-key"
                    className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    API Key
                  </label>
                  <span className="text-[11px] text-[var(--ag-text-muted)]">留空则沿用全局或环境变量</span>
                </div>
                <input
                  id="agent-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-... / AIza..."
                  className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                />
              </div>
            </div>
          )}

          {supportsSessionResume && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="agent-session-id"
                  className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
                >
                  绑定会话 ID
                </label>
                {sessionId.trim() ? (
                  <button
                    type="button"
                    onClick={() => setSessionId('')}
                    className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                  >
                    清空新建
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--ag-text-muted)]">留空则自动新建</span>
                )}
              </div>
              <input
                id="agent-session-id"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                placeholder="例如 thread / session UUID"
                className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
              />
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="agent-system-prompt"
                className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
              >
                角色提示词
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">可选 · 每次唤醒生效</span>
            </div>
            <textarea
              id="agent-system-prompt"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="例如：专攻前端视觉与动效细节，严格保持极简 macOS 审美，交付前必须自检并附截图…"
              className={MODAL_TEXTAREA_CLS}
            />
          </div>

          {saveError && (
            <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {saveError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--ag-border)]/70 bg-[var(--ag-surface)]/45 px-5 py-3.5">
          {initial && onDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    setDeleting(true);
                    try {
                      await onDelete(initial.id);
                      onClose();
                    } finally {
                      setDeleting(false);
                    }
                  }}
                  className="ukihashi-press inline-flex h-8 items-center gap-1 rounded-lg bg-red-500 px-2.5 text-xs font-medium text-white transition hover:bg-red-600 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  确认移除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 rounded-lg px-2 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  算了
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmDelete(true)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition ${
                  isBusy
                    ? 'cursor-not-allowed text-[var(--ag-text-muted)] opacity-40'
                    : 'text-[var(--ag-text-muted)] hover:bg-red-500/10 hover:text-red-500'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                移除成员
              </button>
            )
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              取消
            </button>
            <button
              disabled={saving || !name.trim()}
              type="submit"
              className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-40"
            >
              {saving ? '保存中…' : initial ? '保存' : '加入房间'}
            </button>
          </div>
        </div>
      </form>
    </ModalBackdrop>
  );
};

export const RoomSettingsModal: React.FC<{
  room: Room;
  onPickDirectory: () => Promise<string | null>;
  onScanProjectRules: (
    dirPath: string | null
  ) => Promise<Array<{ relativePath: string; absolutePath: string }>>;
  onSave: (patch: {
    name: string;
    repoPath: string | null;
    description: string;
    maxAutoTurns: number;
    peerStrategy: PeerStrategy;
  }) => Promise<void>;
  onClose: () => void;
}> = ({ room, onPickDirectory, onScanProjectRules, onSave, onClose }) => {
  const [name, setName] = useState(room.name);
  const [repoPath, setRepoPath] = useState<string | null>(room.repoPath);
  const [description, setDescription] = useState(room.description ?? '');
  const [maxAutoTurns, setMaxAutoTurns] = useState<number>(room.maxAutoTurns);
  const [peerStrategy, setPeerStrategy] = useState<PeerStrategy>(room.peerStrategy);
  const [ruleFiles, setRuleFiles] = useState<Array<{ relativePath: string; absolutePath: string }>>(
    []
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!repoPath) {
      setRuleFiles([]);
      return;
    }
    void onScanProjectRules(repoPath).then((files) => {
      if (!cancelled) setRuleFiles(files);
    });
    return () => {
      cancelled = true;
    };
  }, [repoPath, onScanProjectRules]);

  const ruleLineFor = (rel: string) => `- 严格遵循项目规范：${rel}`;
  const isRuleLinked = (rel: string) => description.includes(rel);

  const toggleRuleFile = (rel: string) => {
    const line = ruleLineFor(rel);
    if (description.includes(line)) {
      const next = description
        .split('\n')
        .filter((l) => l.trim() !== line)
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      setDescription(next);
    } else if (description.includes(rel)) {
      const next = description
        .split('\n')
        .filter((l) => !l.includes(rel))
        .join('\n')
        .trim();
      setDescription(next);
    } else {
      setDescription((prev) => (prev.trim() ? `${prev.trim()}\n${line}` : line));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        name: name.trim(),
        repoPath,
        description: description.trim(),
        maxAutoTurns,
        peerStrategy,
      });
      onClose();
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ukihashi-floating max-h-[88vh] w-full max-w-[464px] overflow-hidden rounded-2xl text-[var(--ag-text)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
              {repoPath ? <FolderGit2 className="h-5 w-5" /> : <Hash className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
                {name.trim() || room.name}
              </h2>
              <div className="mt-0.5 text-[11px] text-[var(--ag-text-muted)]">
                房间设置 · 共享规范与接力策略
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[64vh] space-y-4 overflow-y-auto px-5 pb-5">
          <div>
            <label
              htmlFor="room-settings-name"
              className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
            >
              房间名称
            </label>
            <input
              id="room-settings-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                绑定项目目录
              </span>
              <span className="text-[11px] text-[var(--ag-text-muted)]">限定全员文件改动范围</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)]/80 px-3 py-2">
              <span
                title={repoPath ?? undefined}
                className="min-w-0 truncate font-mono text-[11.5px] text-[var(--ag-text-secondary)]"
              >
                {repoPath || '未绑定本地目录'}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await onPickDirectory();
                    if (picked) setRepoPath(picked);
                  }}
                  className="rounded-lg bg-[var(--ag-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border)]/80 transition hover:bg-[var(--ag-hover)]"
                >
                  {repoPath ? '更改' : '选择目录'}
                </button>
                {repoPath && (
                  <button
                    type="button"
                    onClick={() => setRepoPath(null)}
                    className="rounded-lg px-2 py-1 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    清除
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="room-settings-rules"
                className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
              >
                共享规范与验收标准
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">全员每次唤醒自动注入</span>
            </div>
            <textarea
              id="room-settings-rules"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="写给主控与全员的共享规范和验收标准（例：极简 macOS 审美；改完必须跑单测；不达标直接打回返工）"
              className={MODAL_TEXTAREA_CLS}
            />

            {ruleFiles.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <div className="text-[11px] text-[var(--ag-text-muted)]">
                  检测到项目规范文件，点击一键挂载给全员：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ruleFiles.map((file) => {
                    const active = isRuleLinked(file.relativePath);
                    return (
                      <button
                        key={file.relativePath}
                        type="button"
                        onClick={() => toggleRuleFile(file.relativePath)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11px] transition ${
                          active
                            ? 'bg-emerald-500/12 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300'
                            : 'bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        {active ? (
                          <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                        ) : (
                          <FileText className="h-3 w-3 shrink-0 opacity-65" />
                        )}
                        <span>{file.relativePath}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl bg-[var(--ag-subtle)]/55 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                自动接力上限
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5">
                {[
                  { value: 0, label: '智能收口' },
                  { value: 6, label: '6' },
                  { value: 12, label: '12' },
                  { value: 24, label: '24' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMaxAutoTurns(opt.value)}
                    className={`h-6 rounded-md px-2 text-[11px] font-medium transition ${
                      maxAutoTurns === opt.value
                        ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                        : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {room.mode === 'peer' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                  平级唤醒策略
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5">
                  {[
                    { value: 'mention' as const, label: '@点名' },
                    { value: 'round_robin' as const, label: '轮转' },
                    { value: 'broadcast' as const, label: '广播' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPeerStrategy(opt.value)}
                      className={`h-6 rounded-md px-2 text-[11px] font-medium transition ${
                        peerStrategy === opt.value
                          ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                          : 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {saveError && (
            <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {saveError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--ag-border)]/70 bg-[var(--ag-surface)]/45 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            取消
          </button>
          <button
            disabled={saving || !name.trim()}
            type="submit"
            className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-40"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

export const CreateRoomModal: React.FC<{
  defaultMode?: CollaborationMode;
  defaultPeerStrategy?: PeerStrategy;
  initialRepoPath?: string | null;
  existingProjects?: string[];
  onCreate: (input: {
    name: string;
    mode: CollaborationMode;
    peerStrategy: PeerStrategy;
    repoPath: string | null;
    withDemoMock: boolean;
  }) => Promise<void>;
  onPickDirectory: () => Promise<string | null>;
  onClose: () => void;
}> = ({
  defaultMode = 'peer',
  defaultPeerStrategy = 'mention',
  initialRepoPath = null,
  existingProjects = [],
  onCreate,
  onPickDirectory,
  onClose,
}) => {
  const [repoPath, setRepoPath] = useState<string | null>(initialRepoPath);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<CollaborationMode>(defaultMode);
  const [peerStrategy, setPeerStrategy] = useState<PeerStrategy>(defaultPeerStrategy);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const selectedFolderName = repoPath
    ? repoPath.split(/[/\\]/).filter(Boolean).pop() || repoPath
    : null;

  const uniqueProjects = Array.from(
    new Set(
      existingProjects
        .map((p) => p.trim().replace(/[/\\]+$/, ''))
        .filter(Boolean)
    )
  );

  const modeSummary =
    mode === 'coordinator'
      ? '主控模式'
      : `平级模式 · ${
          peerStrategy === 'mention'
            ? '@点名唤醒'
            : peerStrategy === 'round_robin'
              ? '自动轮转'
              : '全员广播'
        }`;

  const handlePickFolder = async () => {
    const picked = await onPickDirectory();
    if (picked) {
      setRepoPath(picked);
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const trimmed = name.trim();
          if (!trimmed || submitting) return;
          setSubmitting(true);
          try {
            await onCreate({
              name: trimmed,
              mode,
              peerStrategy,
              repoPath,
              withDemoMock: false,
            });
            onClose();
          } finally {
            setSubmitting(false);
          }
        }}
        className="w-full max-w-[460px] rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-5 text-xs text-[var(--ag-text)] shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight">新建协作房间</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Step 1 (Orca-style): Project / Workspace Directory FIRST */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--ag-text-secondary)]">
                工作区目录
              </label>
              <button
                type="button"
                onClick={() => void handlePickFolder()}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <FolderPlus className="h-3 w-3" />
                选择文件夹…
              </button>
            </div>

            {repoPath ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  title="点击更换工作目录"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]">
                    <FolderGit2 className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--ag-text)]">
                      {selectedFolderName}
                    </span>
                    <span className="block truncate font-mono text-[11px] text-[var(--ag-text-muted)]">
                      {repoPath}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRepoPath(null)}
                  title="暂不绑定目录（改为自由讨论）"
                  aria-label="取消绑定工作区目录"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handlePickFolder()}
                className="flex w-full items-center gap-2.5 rounded-xl border border-dashed border-[var(--ag-border-strong)] bg-[var(--ag-canvas)]/70 px-3 py-2.5 text-left transition hover:border-[var(--ag-accent)]/60 hover:bg-[var(--ag-canvas)]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-hover)] text-[var(--ag-text-muted)]">
                  <FolderOpen className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-medium text-[var(--ag-text)]">
                    选择本地项目或工作文件夹
                  </span>
                  <span className="block text-[11px] text-[var(--ag-text-muted)]">
                    推荐先定好目录，文档与代码产物会直接落盘在这里（留空则为自由讨论）
                  </span>
                </span>
              </button>
            )}

            {uniqueProjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="mr-0.5 text-[10.5px] text-[var(--ag-text-muted)]">已有项目</span>
                {uniqueProjects.slice(0, 6).map((proj) => {
                  const label = proj.split(/[/\\]/).filter(Boolean).pop() || proj;
                  const active = repoPath?.replace(/[/\\]+$/, '') === proj;
                  return (
                    <button
                      key={proj}
                      type="button"
                      onClick={() => {
                        setRepoPath(proj);
                        requestAnimationFrame(() => nameInputRef.current?.focus());
                      }}
                      title={proj}
                      className={`inline-flex h-6 max-w-[160px] items-center gap-1 rounded-md px-2 text-[11px] transition ${
                        active
                          ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
                          : 'bg-[var(--ag-hover)]/80 text-[var(--ag-text-secondary)] hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]'
                      }`}
                    >
                      <FolderGit2 className="h-3 w-3 shrink-0 opacity-70" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Room Name */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--ag-text-secondary)]">
              房间名称
            </label>
            <input
              ref={nameInputRef}
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                selectedFolderName ? `例如：${selectedFolderName} 协作室` : '例如：支付模块重构评审'
              }
              className="h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-[13px] text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
            />
          </div>

          {/* Step 3: Collapsible Advanced Section (Orca-style progressive disclosure) */}
          <div className="border-t border-[var(--ag-border)] pt-3">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-left text-xs text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)]"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                {advancedOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                )}
                协作模式与更多选项
              </span>
              {!advancedOpen && (
                <span className="text-[11px] text-[var(--ag-text-muted)]">{modeSummary}</span>
              )}
            </button>

            {advancedOpen && (
              <div className="mt-3 space-y-3 rounded-xl bg-[var(--ag-surface)]/80 p-3">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
                    协作模式
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--ag-hover)] p-0.5">
                    {(
                      [
                        { id: 'peer', label: '平级模式' },
                        { id: 'coordinator', label: '主控模式' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setMode(item.id)}
                        className={`h-7 rounded-md text-xs font-medium transition ${
                          mode === item.id
                            ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                            : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {mode === 'peer' && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
                      平级接力策略
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--ag-hover)] p-0.5">
                      {(
                        [
                          { id: 'mention', label: '@点名唤醒' },
                          { id: 'round_robin', label: '自动轮转' },
                          { id: 'broadcast', label: '全员广播' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setPeerStrategy(item.id)}
                          className={`h-7 rounded-md text-[11.5px] font-medium transition ${
                            peerStrategy === item.id
                              ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? '创建中…' : '创建房间'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

export const DiffModal: React.FC<{
  title: string;
  diff: string;
  onClose: () => void;
}> = ({ title, diff, onClose }) => {
  return (
    <ModalBackdrop onClose={onClose}>
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--ag-border)] px-5 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed">
          {!diff.trim() ? (
            <div className="py-12 text-center text-[var(--ag-text-muted)]">暂无 Diff 改动</div>
          ) : (
            diff.split('\n').map((line, i) => {
              let cls = 'text-[var(--ag-text-secondary)]';
              if (line.startsWith('+') && !line.startsWith('+++')) {
                cls = 'bg-emerald-500/12 text-emerald-500';
              } else if (line.startsWith('-') && !line.startsWith('---')) {
                cls = 'bg-red-500/12 text-red-500';
              } else if (line.startsWith('@@') || line.startsWith('diff --git')) {
                cls = 'font-semibold text-[var(--ag-accent)]';
              }
              return (
                <div key={i} className={`whitespace-pre px-1 ${cls}`}>
                  {line || ' '}
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
};
