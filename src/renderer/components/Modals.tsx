import { ApiModelFields, CodexModelFields } from './CodexModelPicker';
import { getAgentComplianceNotice } from '../../shared/agent-catalog';
import {
  buildCliModalProviders,
  buildRunningCliPrompt,
  buildDesktopWindowClients,
  formatJoinPromptForClient,
  buildLocalMcpPrompt,
  buildExistingSessionPrompt,
} from '../../shared/connect-modal';
import { supportsCodexSelection } from '../../shared/model-selection';
import {
  buildProviderDefinitions,
  deriveAgentProviderFromTransport,
  matchesProviderQuery,
  resolveProviderForAgent,
} from '../../shared/providers';
import { localizeRoomLockError } from '../../shared/room-locks';
import { useT } from '../i18n';
import { modalsMessages, type ModalsMessageKey } from '../i18n/messages/modals';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AgentAvatar } from './AgentAvatar';
import { ChessKingIcon } from './ChessKingIcon';
import { CustomProviderModal } from './CustomProviderModal';
import { ProviderModeHoverTrigger } from './ProviderModeHoverPreview';
import {
  AppWindow,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Copy,
  FileText,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Globe,
  Hash,
  KeyRound,
  LoaderCircle,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  AgentProvider,
  AgentRole,
  AppSettings,
  CollaborationMode,
  CustomProviderConfig,
  DiscoveredAgent,
  LocalAgentSession,
  McpConnectionBundle,
  NativeLeadKit,
  PeerStrategy,
  Room,
  ScratchDirInfo,
  StorageInfo,
  Transport,
} from '../../shared/types';
import type { RemoteSession } from './RemoteRoomView';

export type ManagedAgentProvider = Exclude<AgentProvider, 'mcp_external' | 'mock'>;

export interface AgentPresetDraft {
  name?: string;
  color?: string;
  provider: ManagedAgentProvider;
  command?: string;
  args?: string[];
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  sessionId?: string | null;
}

const CLI_PROVIDERS: readonly AgentProvider[] = [
  'codex_app_server',
  'acp_cli',
  'codex_cli',
  'antigravity_cli',
  'claude_cli',
  'deepseek_cli',
  'custom_cli',
];

const CONNECTION_MODES = [
  {
    value: 'cli',
    titleKey: 'connModeCliTitle' as const,
    subtitleKey: 'connModeCliSubtitle' as const,
    badgeKey: 'connModeCliBadge' as const,
    icon: Terminal,
  },
  {
    value: 'mcp',
    titleKey: 'connModeMcpTitle' as const,
    subtitleKey: 'connModeMcpSubtitle' as const,
    icon: AppWindow,
  },
  {
    value: 'api',
    titleKey: 'connModeApiTitle' as const,
    subtitleKey: 'connModeApiSubtitle' as const,
    icon: KeyRound,
  },
] as const;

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
  const { t } = useT(modalsMessages);
  const closeLabelRef = useRef(t('commonClose'));
  closeLabelRef.current = t('commonClose');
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
        focusable.find(
          (el) =>
            el.dataset.modalClose !== 'true' &&
            el.getAttribute('aria-label') !== closeLabelRef.current
        ) ??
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
  label,
  primary = false,
  variant,
  stopPropagation = false,
  onCopy,
}: {
  text: string;
  label?: string;
  primary?: boolean;
  variant?: 'default' | 'primary' | 'outline';
  stopPropagation?: boolean;
  onCopy?: () => void;
}) {
  const { t } = useT(modalsMessages);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const effectiveLabel = label ?? t('commonCopy');
  const resolvedVariant = variant ?? (primary ? 'primary' : 'default');
  return (
    <button
      type="button"
      onClick={async (e) => {
        if (stopPropagation) e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          setCopied(false);
          setCopyFailed(true);
          return;
        }
        setCopyFailed(false);
        onCopy?.();
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className={
        resolvedVariant === 'primary'
          ? 'ukihashi-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90'
          : resolvedVariant === 'outline'
            ? 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-[10.5px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
            : 'inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
      }
    >
      {copied ? (
        <Check
          className={`ukihashi-check-pop h-3 w-3 ${
            resolvedVariant === 'primary' ? '' : 'text-emerald-500'
          }`}
        />
      ) : (
        <Copy className="h-3 w-3" />
      )}
      {copied ? t('commonCopied') : copyFailed ? t('copyRetry') : effectiveLabel}
    </button>
  );
}

const PROVIDER_BADGE_LABEL_KEYS: Record<AgentProvider, ModalsMessageKey> = {
  mcp_external: 'providerMcpExternal',
  codex_app_server: 'providerCodexAppServer',
  acp_cli: 'providerAcpCli',
  codex_cli: 'providerCodexCli',
  antigravity_cli: 'providerAntigravityCli',
  claude_cli: 'providerClaudeCli',
  deepseek_cli: 'providerDeepseekCli',
  custom_cli: 'providerCustomCli',
  openai_api: 'providerOpenaiApi',
  gemini_api: 'providerGeminiApi',
  mock: 'providerMock',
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
  roomName?: string;
  roomRepoPath?: string | null;
  resolvedDark?: boolean;
  agents?: AgentProfile[];
  discoveredAgents?: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  storageInfo?: StorageInfo | null;
  onSaveAppSettings?: (next: AppSettings) => Promise<void>;
  onRefreshDiscovery?: () => Promise<void>;
  onQuickAddAgent?: (preset: AgentPresetDraft) => Promise<void>;
  onAddManagedAgent: (provider: ManagedAgentProvider, preset?: AgentPresetDraft) => void;
  onOpenSettings?: (section: 'mcp' | 'remote') => void;
  onClose: () => void;
}> = ({
  roomId,
  roomName,
  roomRepoPath = null,
  resolvedDark = false,
  agents = [],
  discoveredAgents = [],
  appSettings = null,
  storageInfo,
  onSaveAppSettings,
  onRefreshDiscovery,
  onQuickAddAgent,
  onAddManagedAgent,
  onOpenSettings,
  onClose,
}) => {
  const { t, locale } = useT(modalsMessages);
  const [mode, setMode] = useState<(typeof CONNECTION_MODES)[number]['value']>('cli');
  const [cliQuery, setCliQuery] = useState('');
  const [showUndetectedCli, setShowUndetectedCli] = useState(false);
  const [transportOverrides, setTransportOverrides] = useState<Record<string, Transport>>({});
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [cliMode, setCliMode] = useState<'new' | 'running' | 'history'>('new');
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
  }, [roomId, roomRepoPath, agents.length, locale]);

  return (
    <ModalBackdrop onClose={onClose}>
      <div className="ukihashi-floating max-h-[86vh] w-full max-w-xl overflow-y-auto rounded-2xl p-5 text-[var(--ag-text)]">
        <div className="flex items-center justify-between">
          <h2 className="flex min-w-0 items-baseline gap-2 text-[15px] font-semibold tracking-tight">
            <span className="shrink-0">{t('connectTitle')}</span>
            {roomName && <span className="truncate text-xs font-normal text-[var(--ag-text-secondary)]" title={roomName}>· {roomName}</span>}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean 3-Mode Tab Switcher with hover operation previews */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          {CONNECTION_MODES.map((item) => {
            const selected = mode === item.value;
            const Icon = item.icon;
            return (
              <ProviderModeHoverTrigger
                key={item.value}
                mode={item.value}
                openDelayMs={160}
                previewOnFocus={!selected}
                className="min-w-0"
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setMode(item.value)}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    selected
                      ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm'
                      : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                    <span className="truncate text-xs font-semibold text-[var(--ag-text)]">
                      {t(item.titleKey)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[10.5px] text-[var(--ag-text-muted)]">
                    {t(item.subtitleKey)}
                  </div>
                </button>
              </ProviderModeHoverTrigger>
            );
          })}
        </div>

        {mode === 'api' && (
          <div className="mt-4">
            {roomId ? (() => {
              const { apiProviders } = buildProviderDefinitions({
                discoveredAgents,
                appSettings,
                storageInfo,
              });
              const sortedApis = [...apiProviders].sort(
                (a, b) => Number(b.detected) - Number(a.detected)
              );
              return (
                <div className="grid max-h-[300px] grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                  {sortedApis.map((apiDef) => {
                    const derived = deriveAgentProviderFromTransport(apiDef, 'api');
                    const preset = apiDef.apiPreset!;
                    const targetProvider: ManagedAgentProvider = preset.derivedProvider;
                    const isAdding = addingId === apiDef.id;
                    const draft: AgentPresetDraft = {
                      name: apiDef.shortName,
                      color: apiDef.color,
                      provider: targetProvider,
                      model: derived.model,
                      apiKey: derived.apiKey,
                      baseUrl: derived.baseUrl,
                    };
                    return (
                      <button
                        key={apiDef.id}
                        type="button"
                        disabled={isAdding}
                        onClick={async () => {
                          if (apiDef.detected && onQuickAddAgent) {
                            setAddingId(apiDef.id);
                            try {
                              await onQuickAddAgent(draft);
                              onClose();
                            } finally {
                              setAddingId(null);
                            }
                          } else {
                            onAddManagedAgent(targetProvider, draft);
                          }
                        }}
                        className="group flex items-center justify-between gap-2.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-left transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AgentAvatar
                            id={preset.iconId}
                            name={preset.name}
                            provider={targetProvider}
                            color={apiDef.color}
                            size={22}
                            dark={resolvedDark}
                            status={apiDef.detected ? 'listening' : 'none'}
                            ringClass="ring-[var(--ag-canvas)]"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                              {preset.name}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--ag-text-muted)]">
                              {derived.model}
                            </div>
                          </div>
                        </div>
                        {isAdding ? (
                          <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ag-accent)]" />
                        ) : apiDef.detected && onQuickAddAgent ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] transition group-hover:border-transparent group-hover:bg-[var(--ag-primary-bg)] group-hover:text-[var(--ag-primary-text)]">
                            <Plus className="h-3 w-3" />
                            {t('connectAdd')}
                          </span>
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })() : (
              <p className="text-xs text-[var(--ag-text-muted)]">{t('connectSelectRoomFirst')}</p>
            )}
          </div>
        )}

        {mode === 'cli' && (
          <div className="mt-4 space-y-3">
            {roomId ? (
              <>
                <div role="group" aria-label={t('cliChoice')} className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--ag-subtle)] p-1">
                  {(['new', 'running', 'history'] as const).map(key => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={cliMode === key}
                      onClick={() => setCliMode(key)}
                      className="rounded-md px-1 py-1.5 text-xs font-medium text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)] aria-pressed:bg-[var(--ag-active)] aria-pressed:text-[var(--ag-text)] aria-pressed:shadow-sm"
                    >
                      {t(key === 'new' ? 'cliNew' : key === 'running' ? 'cliRunning' : 'cliHistory')}
                    </button>
                  ))}
                </div>
                {cliMode === 'running' && <RunningCliSession roomId={roomId} />}
                {cliMode === 'history' && (
                  <CliSessionHistory
                    repoPath={roomRepoPath}
                    dark={resolvedDark}
                    onResume={async draft => {
                      if (!onQuickAddAgent) return onAddManagedAgent(draft.provider, draft);
                      await onQuickAddAgent(draft);
                      onClose();
                    }}
                  />
                )}
                {cliMode === 'new' && (
                  <p className="px-0.5 text-xs leading-5 text-[var(--ag-text-secondary)]">{t('cliNewHint')}</p>
                )}
                {cliMode === 'new' && (discoveredAgents.length > 0 || (appSettings?.customProviders?.length ?? 0) > 0) && (() => {
                  const cliItems = buildCliModalProviders({
                    discoveredAgents,
                    appSettings,
                    storageInfo,
                  });
                  const q = cliQuery.trim();
                  const detectedList = cliItems.filter(
                    (item) => item.cliDetected && matchesProviderQuery(item.def, q)
                  );
                  const undetectedAll = cliItems.filter((item) => !item.cliDetected);
                  const undetectedFiltered = undetectedAll.filter((item) =>
                    matchesProviderQuery(item.def, q)
                  );
                  const visibleList =
                    q || showUndetectedCli || detectedList.length === 0
                      ? [...detectedList, ...undetectedFiltered]
                      : detectedList;

                  const transportShortLabel = (tr: Transport): string => {
                    if (tr === 'app_server') return t('transportShortAppServer');
                    if (tr === 'acp') return t('transportShortAcp');
                    return t('transportShortCli');
                  };

                  return (
                    <>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ag-text-muted)]" />
                        <input
                          type="text"
                          value={cliQuery}
                          onChange={(e) => setCliQuery(e.target.value)}
                          placeholder={t('connectSearchPlaceholder')}
                          className="h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] pl-9 pr-3 text-xs text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none transition focus:border-[var(--ag-border-strong)]"
                        />
                      </div>
                      <div className="grid max-h-[264px] grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                        {visibleList.map((item) => {
                          const { def, cliConnections, cliDetected, defaultTransport } = item;
                          const override = transportOverrides[def.id];
                          const chosenTransport =
                            override && cliConnections.some((c) => c.transport === override)
                              ? override
                              : defaultTransport;
                          const derived = deriveAgentProviderFromTransport(def, chosenTransport);
                          const conn =
                            cliConnections.find((c) => c.transport === chosenTransport) ??
                            cliConnections[0];
                          const alreadyAdded = existingManagedNames.has(
                            def.shortName.toLowerCase()
                          );
                          const isAdding = addingId === def.id;
                          const hasMultiTransports = cliConnections.length > 1;
                          const presetDraft: AgentPresetDraft = {
                            name: def.shortName,
                            color: def.color,
                            provider:
                              derived.provider === 'mcp_external' || derived.provider === 'mock'
                                ? 'custom_cli'
                                : derived.provider,
                            command: derived.command,
                            args: derived.args,
                            model: derived.model,
                            apiKey: derived.apiKey,
                            baseUrl: derived.baseUrl,
                          };

                          const handlePick = async () => {
                            if (alreadyAdded || isAdding) return;
                            if (conn.available && onQuickAddAgent) {
                              setAddingId(def.id);
                              try {
                                await onQuickAddAgent(presetDraft);
                                onClose();
                              } finally {
                                setAddingId(null);
                              }
                            } else {
                              onAddManagedAgent(presetDraft.provider, presetDraft);
                            }
                          };

                          return (
                            <div
                              key={def.id}
                              role="button"
                              tabIndex={alreadyAdded ? -1 : 0}
                              onClick={() => void handlePick()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  void handlePick();
                                }
                              }}
                              title={
                                getAgentComplianceNotice(def.id, locale, def.notice) ||
                                conn.detailPath ||
                                t('connectNotFoundInPath')
                              }
                              className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                alreadyAdded
                                  ? 'cursor-default border-[var(--ag-border)] bg-[var(--ag-canvas)] opacity-55'
                                  : cliDetected
                                    ? 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                                    : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] opacity-75 hover:border-[var(--ag-border-strong)] hover:opacity-100'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AgentAvatar
                                  name={def.name}
                                  id={def.id}
                                  provider={derived.provider}
                                  color={def.color}
                                  size={24}
                                  dark={resolvedDark}
                                  dimmed={!cliDetected}
                                  ringClass="ring-[var(--ag-canvas)]"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                                    {def.name}
                                  </div>
                                  <div
                                    className="mt-0.5 flex items-center gap-1 text-[10px] text-[var(--ag-text-muted)]"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {hasMultiTransports ? (
                                      <label className="inline-flex items-center gap-0.5">
                                        <span>{t('connectViaLabel')}</span>
                                        <select
                                          aria-label={def.name}
                                          value={chosenTransport}
                                          onChange={(e) =>
                                            setTransportOverrides((prev) => ({
                                              ...prev,
                                              [def.id]: e.target.value as Transport,
                                            }))
                                          }
                                          className="cursor-pointer rounded border border-transparent bg-transparent py-0 pr-0.5 font-medium text-[var(--ag-text-secondary)] outline-none hover:text-[var(--ag-text)] focus:border-[var(--ag-border)]"
                                        >
                                          {cliConnections.map((opt) => (
                                            <option key={opt.transport} value={opt.transport}>
                                              {transportShortLabel(opt.transport)}
                                              {!opt.available ? ` (${t('connectStatusNotDetected')})` : ''}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                    ) : (
                                      <span className="truncate">
                                        {conn.available
                                          ? transportShortLabel(chosenTransport)
                                          : t('connectStatusNotDetected')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {alreadyAdded ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-emerald-500">
                                  <Check className="h-3 w-3" />
                                  {t('connectAdded')}
                                </span>
                              ) : isAdding ? (
                                <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ag-accent)]" />
                              ) : conn.available && onQuickAddAgent ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)] transition group-hover:border-transparent group-hover:bg-[var(--ag-primary-bg)] group-hover:text-[var(--ag-primary-text)]">
                                  <Plus className="h-3 w-3" />
                                  {t('connectAdd')}
                                </span>
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                              )}
                            </div>
                          );
                        })}
                        {visibleList.length === 0 && (
                          <div className="col-span-full py-4 text-center text-xs text-[var(--ag-text-muted)]">
                            {t('connectNoMatch')}
                          </div>
                        )}
                      </div>
                      {!q && detectedList.length > 0 && undetectedAll.length > 0 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setShowUndetectedCli((v) => !v)}
                            className="text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                          >
                            {showUndetectedCli
                              ? t('connectHideUndetected')
                              : t('connectShowUndetected', { count: undetectedAll.length })}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}

                {cliMode === 'new' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setCustomModalOpen(true)}
                      className="flex h-9 w-full items-center justify-between rounded-xl border border-dashed border-[var(--ag-border-strong)] px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Plus className="h-3.5 w-3.5" />
                        {t('connectAddCustomBtn')}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                    </button>
                  </div>
                )}
                {customModalOpen && (
                  <CustomProviderModal
                    onSave={async (cfg: CustomProviderConfig) => {
                      if (appSettings && onSaveAppSettings) {
                        const existing = appSettings.customProviders ?? [];
                        await onSaveAppSettings({
                          ...appSettings,
                          customProviders: [...existing, cfg],
                        });
                      }
                      if (cfg.type === 'mcp_window') {
                        setMode('mcp');
                      } else if (onQuickAddAgent) {
                        const derivedProvider: ManagedAgentProvider =
                          cfg.type === 'acp'
                            ? 'acp_cli'
                            : cfg.type === 'cli'
                              ? 'custom_cli'
                              : 'openai_api';
                        await onQuickAddAgent({
                          name: cfg.name,
                          color: cfg.color,
                          provider: derivedProvider,
                          command: cfg.command,
                          args: cfg.args,
                          apiKey: cfg.apiKey,
                          baseUrl: cfg.baseUrl,
                          model: cfg.model,
                        });
                        onClose();
                      }
                    }}
                    onClose={() => setCustomModalOpen(false)}
                  />
                )}
              </>
            ) : (
              <p className="text-xs text-[var(--ag-text-muted)]">{t('connectSelectRoomFirst')}</p>
            )}
          </div>
        )}

        {mode === 'mcp' && !bundle && (
          <p role={bundleError ? 'alert' : 'status'} className="mt-4 text-xs text-[var(--ag-text-muted)]">
            {bundleError
              ? t('connectBundleError', { error: bundleError })
              : t('connectBundleLoading')}
          </p>
        )}

        {mode === 'mcp' && bundle && (
          <McpConnectionDetails
            roomId={roomId}
            roomRepoPath={roomRepoPath}
            resolvedDark={resolvedDark}
            discoveredAgents={discoveredAgents}
            appSettings={appSettings}
            leadKit={leadKit}
            installingRulesFile={installingRulesFile}
            rulesNotice={rulesNotice}
            onInstallLeadRules={async (targetFile) => {
              if (!roomId) return;
              setInstallingRulesFile(targetFile);
              setRulesNotice(null);
              try {
                const res = await window.ukihashi.installLeadRules(roomId, targetFile);
                setLeadKit(res.kit);
                setRulesNotice(res.message);
              } catch (err) {
                setRulesNotice((err as Error).message);
              } finally {
                setInstallingRulesFile(null);
              }
            }}
            bundle={bundle}
            storageInfo={storageInfo}
            onOpenSettings={onOpenSettings}
            onClose={onClose}
          />
        )}
      </div>
    </ModalBackdrop>
  );
};

function RunningCliSession({ roomId }: { roomId: string }) {
  const { t, locale } = useT(modalsMessages);
  const [name, setName] = useState('');
  const [share, setShare] = useState(false);
  const prompt = buildRunningCliPrompt(roomId, locale, name, share);
  return (
    <div className="space-y-3 text-xs">
      <p className="leading-5 text-[var(--ag-text-secondary)]">{t('cliRunningHint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="cli-member" className="font-medium">{t('cliMemberName')}</label>
        <input
          id="cli-member"
          value={name}
          maxLength={48}
          onChange={e => setName(e.target.value)}
          placeholder={t('cliNamePlaceholder')}
          className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2"
        />
        {['Codex', 'Gemini', 'Claude'].map(client => (
          <button type="button" key={client} onClick={() => setName(client)}
            aria-pressed={name === client}
            className="rounded-md border border-[var(--ag-border)] px-2 py-1 text-[11px] hover:bg-[var(--ag-hover)] aria-pressed:bg-[var(--ag-active)]">
            {client}
          </button>
        ))}
      </div>
      {name.trim() && !prompt && <p role="alert" className="text-red-500">{t('cliInvalidName')}</p>}
      <label className="flex cursor-pointer items-center gap-2 text-[var(--ag-text-secondary)]">
        <input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />
        {t('guiShareProgress')}
      </label>
      <div className="space-y-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3">
        <p className="font-medium leading-5">{t('cliPasteTarget')}</p>
        <p className="text-[11px] leading-4 text-[var(--ag-text-secondary)]">{t('cliPasteHint')}</p>
        <div className="flex items-start justify-between gap-3">
          {prompt && (
            <details className="min-w-0 flex-1 text-[11px] text-[var(--ag-text-secondary)]">
              <summary className="cursor-pointer py-1.5">{t('cliPreview')}</summary>
              <pre className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{prompt}</pre>
            </details>
          )}
          {prompt ? (
            <CopyButton key={prompt} text={prompt} label={t('mcpCopyJoinPrompt')} primary />
          ) : (
            <button type="button" disabled className="ml-auto h-7 rounded-md bg-[var(--ag-primary-bg)] px-2.5 font-medium text-[var(--ag-primary-text)] opacity-40">
              {t('mcpCopyJoinPrompt')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CliSessionHistory({ repoPath, dark, onResume }: {
  repoPath: string | null;
  dark: boolean;
  onResume: (draft: AgentPresetDraft) => Promise<void>;
}) {
  const { t, locale } = useT(modalsMessages);
  const [sessions, setSessions] = useState<LocalAgentSession[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<LocalAgentSession | null>(null);
  const [loadingFailed, setLoadingFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setSessions(null);
    setSelected(null);
    setLoadingFailed(false);
    setError('');
    void window.ukihashi.listLocalSessions({ repoPath, limit: 100 }).then(
      items => { if (!cancelled) setSessions(items); },
      () => { if (!cancelled) setLoadingFailed(true); }
    );
    return () => { cancelled = true; };
  }, [repoPath, revision]);

  async function resume(session: LocalAgentSession) {
    if (saving || session.alreadyBound) return;
    setSaving(true);
    setError('');
    try {
      await onResume({
        name: session.client === 'codex' ? 'Codex' : 'Claude',
        color: session.client === 'codex' ? '#10b981' : '#d97706',
        provider: session.provider,
        sessionId: session.id,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2 text-xs">
      <p className="leading-5 text-[var(--ag-text-secondary)]">{t('cliHistoryHint')}</p>
      <div className="flex items-center justify-between text-[11px] text-[var(--ag-text-secondary)]">
        <span>{t('cliHistorySources')}</span>
        <button type="button" disabled={saving || (!sessions && !loadingFailed)}
          onClick={() => setRevision(n => n + 1)} className="inline-flex items-center gap-1 p-1 hover:text-[var(--ag-text)]">
          <RefreshCw className="h-3 w-3" />{t('cliRefresh')}
        </button>
      </div>
      {loadingFailed ? <p role="alert">{t('cliLoadError')}</p> : !sessions?.length ? (
        <p role="status" className="py-6 text-center text-[var(--ag-text-secondary)]">
          {t(sessions ? 'cliEmpty' : 'cliLoading')}
        </p>
      ) : (
        <div className="max-h-[232px] space-y-1.5 overflow-y-auto pr-0.5">
          {sessions.map(session => {
            const label = session.client === 'codex' ? 'Codex' : 'Claude';
            return (
              <button key={session.client + session.id} type="button"
                disabled={saving || session.alreadyBound}
                aria-pressed={selected === session}
                onClick={() => { setSelected(session); setError(''); }}
                title={[session.title, session.cwd, session.gitBranch, session.id].filter(Boolean).join(' · ')}
                className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-left hover:bg-[var(--ag-hover)] disabled:opacity-60 aria-pressed:border-[var(--ag-text)] aria-pressed:bg-[var(--ag-active)]">
                <AgentAvatar name={label} id={session.client} provider={session.provider}
                  color={session.client === 'codex' ? '#10b981' : '#d97706'} size={20} dark={dark} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{session.title}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-[var(--ag-text-secondary)]">
                    {[label, session.matchesRoomRepo ? t('connectCurrentProject') : session.cwd,
                      session.gitBranch].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-[var(--ag-text-secondary)]">
                  {session.alreadyBound ? t('cliAlreadyBound') :
                    new Date(session.updatedAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {selected && (
        <div className="space-y-2 border-t border-[var(--ag-border)] pt-3">
          <p className="truncate font-medium" title={selected.title}>{selected.title}</p>
          <p className="break-all text-[11px] text-[var(--ag-text-secondary)]">{selected.cwd}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ag-text-secondary)]">{t('cliHistoryWarning')}</span>
            <button type="button" disabled={saving} onClick={() => void resume(selected)}
              className="rounded-md bg-[var(--ag-primary-bg)] px-3 py-1.5 font-medium text-[var(--ag-primary-text)] disabled:opacity-50">
              {t('cliConfirmResume')}
            </button>
          </div>
          {error && <p role="alert" className="text-red-500">{error}</p>}
        </div>
      )}
    </div>
  );
}

function McpConnectionDetails({
  roomId,
  roomRepoPath = null,
  resolvedDark = false,
  discoveredAgents = [],
  appSettings = null,
  leadKit = null,
  installingRulesFile = null,
  rulesNotice = null,
  onInstallLeadRules,
  bundle,
  storageInfo,
  onOpenSettings,
  onClose,
}: {
  roomId: string | null;
  roomRepoPath?: string | null;
  resolvedDark?: boolean;
  discoveredAgents?: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  leadKit?: NativeLeadKit | null;
  installingRulesFile?: 'AGENTS.md' | 'CLAUDE.md' | null;
  rulesNotice?: string | null;
  onInstallLeadRules?: (targetFile: 'AGENTS.md' | 'CLAUDE.md') => Promise<void>;
  bundle: McpConnectionBundle;
  storageInfo?: StorageInfo | null;
  onOpenSettings?: (section: 'mcp' | 'remote') => void;
  onClose: () => void;
}) {
  const { t, locale } = useT(modalsMessages);
  const [tab, setTab] = useState<'local' | 'remote'>('local');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [showAllDesktopClients, setShowAllDesktopClients] = useState(false);
  const desktopClients = useMemo(
    () =>
      buildDesktopWindowClients({
        discoveredAgents,
        appSettings,
        storageInfo,
      }),
    [discoveredAgents, appSettings, storageInfo]
  );
  const allDesktopClients = useMemo(
    () => [...desktopClients.detected, ...desktopClients.undetected],
    [desktopClients]
  );
  const visibleDesktopClients =
    showAllDesktopClients || desktopClients.detected.length === 0
      ? allDesktopClients
      : desktopClients.detected;
  const selectedDesktopClient =
    allDesktopClients.find((item) => item.id === selectedClientId) ?? null;
  const [useNativeMcp, setUseNativeMcp] = useState(false);
  const [keepSession, setKeepSession] = useState(false);
  const [shareProgress, setShareProgress] = useState(false);
  const existing = Boolean(roomId && keepSession);
  const joinPrompt = existing && roomId
    ? buildExistingSessionPrompt(roomId, locale, useNativeMcp, shareProgress)
    : useNativeMcp ? buildLocalMcpPrompt(roomId, locale) : bundle.joinPrompt;
  const effectiveJoinPrompt = formatJoinPromptForClient(
    joinPrompt,
    selectedDesktopClient?.shortName
  );
  const desktopClientsSection = visibleDesktopClients.length > 0 && (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
          {desktopClients.detected.length > 0
            ? t('mcpDetectedDesktopTitle')
            : t('mcpDesktopClientsTitle')}
        </span>
        {desktopClients.detected.length > 0 && desktopClients.undetected.length > 0 && (
          <button
            type="button"
            onClick={() => setShowAllDesktopClients((v) => !v)}
            className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            {showAllDesktopClients
              ? t('mcpShowDetectedOnly')
              : t('mcpExpandAll', { count: allDesktopClients.length })}
          </button>
        )}
      </div>
      <div className="grid max-h-[192px] grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
        {visibleDesktopClients.map((client) => {
          const isSelected = selectedClientId === client.id;
          const tailoredPrompt = formatJoinPromptForClient(joinPrompt, client.shortName);
          return (
            <div
              key={client.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={() =>
                setSelectedClientId((prev) => (prev === client.id ? null : client.id))
              }
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedClientId((prev) => (prev === client.id ? null : client.id));
                }
              }}
              title={
                getAgentComplianceNotice(client.avatarId, locale, client.notice) ||
                client.detailPath ||
                client.name
              }
              className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                isSelected
                  ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)] shadow-sm'
                  : client.detected
                    ? 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                    : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] opacity-70 hover:border-[var(--ag-border-strong)] hover:opacity-100'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AgentAvatar
                  name={client.name}
                  id={client.avatarId}
                  color={client.color}
                  size={22}
                  dark={resolvedDark}
                  dimmed={!client.detected}
                  ringClass="ring-[var(--ag-canvas)]"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[var(--ag-text)]">
                    {client.name}
                  </div>
                </div>
              </div>
              <CopyButton
                key={tailoredPrompt}
                text={tailoredPrompt}
                label={t('commonCopy')}
                variant="outline"
                stopPropagation
                onCopy={() => setSelectedClientId(client.id)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );

  const joinPromptSection = (
    <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-[var(--ag-text)]">
            {selectedDesktopClient
              ? t('mcpJoinPromptForClient', { name: selectedDesktopClient.shortName })
              : t('mcpJoinPromptStep2')}
          </span>
          {selectedDesktopClient && (
            <button
              type="button"
              onClick={() => setSelectedClientId(null)}
              className="shrink-0 text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
            >
              {t('mcpResetGenericClient')}
            </button>
          )}
        </div>
        <CopyButton
          key={effectiveJoinPrompt}
          text={effectiveJoinPrompt}
          label={t('mcpCopyPrompt')}
          primary
        />
      </div>
      <pre className="mt-2.5 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-[var(--ag-border)] bg-[var(--ag-pre-bg)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--ag-text-secondary)]">
        {effectiveJoinPrompt}
      </pre>
      {!existing && roomRepoPath && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
          <FolderOpen className="h-3 w-3 shrink-0 opacity-75" />
          <span className="truncate" title={roomRepoPath}>
            {(() => {
              const marker = '\u0000PATH\u0000';
              const [before, after = ''] = t('mcpOpenDirHint', { path: marker }).split(marker);
              return (
                <>
                  {before}
                  <code className="text-[var(--ag-text-secondary)]">{roomRepoPath}</code>
                  {after}
                </>
              );
            })()}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-0.5 text-xs">
        <button
          type="button"
          aria-pressed={tab === 'local'}
          onClick={() => setTab('local')}
          className={`h-7 rounded-md font-medium transition ${
            tab === 'local'
              ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
          }`}
        >
          {t('mcpTabLocal')}
        </button>
        <button
          type="button"
          aria-pressed={tab === 'remote'}
          onClick={() => setTab('remote')}
          className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md font-medium transition ${
            tab === 'remote'
              ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
          }`}
        >
          <Globe className="h-3.5 w-3.5 text-emerald-500" />
          {t('mcpTabRemote')}
        </button>
      </div>

      {tab === 'local' ? (
        <div className="mt-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-[var(--ag-subtle)] p-0.5">
              {[false, true].map(native => (
                <button type="button" key={String(native)} aria-pressed={useNativeMcp === native}
                  onClick={() => setUseNativeMcp(native)}
                  className="rounded-md px-3 py-1.5 text-[var(--ag-text-secondary)] aria-pressed:bg-[var(--ag-elevated)] aria-pressed:text-[var(--ag-text)] aria-pressed:shadow-sm">
                  {t(native ? 'guiNativeMcp' : 'guiTerminal')}
                </button>
              ))}
            </div>
            {onOpenSettings && (
              <button type="button" className="text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                onClick={() => { onClose(); onOpenSettings('mcp'); }}>
                {t('guiSettings')}
              </button>
            )}
          </div>
          {roomId && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {[false, true].map(keep => (
                  <button
                    key={String(keep)}
                    type="button"
                    aria-pressed={existing === keep}
                    aria-label={t(keep ? 'guiExistingSession' : 'guiNewSession')}
                    onClick={() => {
                      setKeepSession(keep);
                      if (!keep) setShareProgress(false);
                    }}
                    className="rounded-xl border border-[var(--ag-border)] px-3 py-2 text-left hover:bg-[var(--ag-hover)] aria-pressed:border-[var(--ag-text)] aria-pressed:bg-[var(--ag-active)]"
                  >
                    <span className="block font-medium text-[var(--ag-text)]">
                      {t(keep ? 'guiExistingSession' : 'guiNewSession')}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-[var(--ag-text-secondary)]">
                      {t(keep ? 'guiExistingSessionHint' : 'guiNewSessionHint')}
                    </span>
                  </button>
                ))}
              </div>
              {existing && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[11px] text-[var(--ag-text-secondary)]">
                  <span>{t('guiQueueHint')}</span>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={shareProgress} onChange={e => setShareProgress(e.target.checked)} />
                    {t('guiShareProgress')}
                  </label>
                </div>
              )}
            </div>
          )}
          {desktopClientsSection}

          {joinPromptSection}

          {useNativeMcp && !existing && leadKit && (
            <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <ChessKingIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]" />
                  <span className="truncate text-xs font-medium text-[var(--ag-text)]">
                    {t('connectLeadKitTitle')}
                  </span>
                  <span className="truncate text-[10.5px] text-[var(--ag-text-muted)]">
                    · {t('connectLeadKitBadge')}
                  </span>
                </div>
                <CopyButton text={leadKit.quickPrompt} label={t('connectCopyLeadPrompt')} />
              </div>
              {leadKit.repoPath && onInstallLeadRules && (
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
                        onClick={() => void onInstallLeadRules(targetFile)}
                        className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
                      >
                        {busy ? (
                          <LoaderCircle className="h-3 w-3 animate-spin" />
                        ) : installed ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <FileText className="h-3 w-3 opacity-70" />
                        )}
                        <span>
                          {installed
                            ? t('connectUpdateFile', { file: targetFile })
                            : t('connectWriteFile', { file: targetFile })}
                        </span>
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

        </div>
      ) : (
          <div className="mt-3 space-y-4 text-xs">
            {!bundle.remoteEnabled && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-3 py-2 text-[var(--ag-text-secondary)]">
                <span>{t('mcpRemoteDisabledNotice')}</span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings('remote');
                    }}
                    className="shrink-0 rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 font-medium text-[var(--ag-primary-text)] hover:opacity-90"
                  >
                    {t('mcpGoToSettings')}
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ag-text-muted)]">{t('mcpRemoteUrlLabel')}</span>
                <CopyButton
                  text={bundle.remoteHttpUrl.replace(/\/mcp$/, '')}
                  label={t('mcpCopyUrl')}
                />
              </div>
              <code className="font-mono text-[11px] text-emerald-500">
                {bundle.remoteHttpUrl.replace(/\/mcp$/, '')}
              </code>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[var(--ag-text-muted)]">{t('mcpRemoteTokenLabel')}</span>
                <CopyButton text={bundle.remoteToken} label={t('mcpCopyToken')} />
              </div>
              <code className="font-mono text-[11px] text-[var(--ag-text)]">{bundle.remoteToken}</code>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">{t('mcpRemoteCodexTitle')}</span>
                <CopyButton text={bundle.remoteCodexToml} />
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                {bundle.remoteCodexToml}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">{t('mcpRemoteAntigravityTitle')}</span>
                <CopyButton text={bundle.remoteAntigravityJson} />
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                {bundle.remoteAntigravityJson}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold">{t('mcpRemoteJoinPromptTitle')}</span>
                <CopyButton text={bundle.remoteJoinPrompt} label={t('mcpCopyJoinPrompt')} />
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
  const { t } = useT(modalsMessages);
  const [baseUrl, setBaseUrl] = useState('http://');
  const [token, setToken] = useState('');
  const [authorName, setAuthorName] = useState(() => t('remoteDefaultGuest'));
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
        throw new Error(t('remoteNoRoomsError'));
      }
      onConnected({
        baseUrl: cleanUrl,
        token: token.trim(),
        authorName: authorName.trim() || t('remoteDefaultGuest'),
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
            <h2 className="text-base font-semibold">{t('remoteTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
            className="rounded-lg p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-[var(--ag-text-secondary)]">
              {t('remoteHostUrlLabel')}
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
            <label className="mb-1 block text-[var(--ag-text-secondary)]">
              {t('remoteTokenLabel')}
            </label>
            <input
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="uki_..."
              className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[var(--ag-text-secondary)]">
              {t('remoteAuthorNameLabel')}
            </label>
            <input
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder={t('remoteAuthorNamePlaceholder')}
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
            {t('commonCancel')}
          </button>
          <button
            type="submit"
            disabled={connecting}
            className="rounded-lg bg-[var(--ag-primary-bg)] px-4 py-1.5 font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-50"
          >
            {connecting ? t('remoteConnecting') : t('remoteConnect')}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

const MODAL_INPUT_CLS =
  'h-9 w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-[13px] text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none transition focus:border-[var(--ag-border-strong)]';

const MODAL_TEXTAREA_CLS =
  'w-full resize-none rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none transition focus:border-[var(--ag-border-strong)]';

export const AgentModal: React.FC<{
  roomId: string;
  roomMode?: CollaborationMode;
  isLead?: boolean;
  resolvedDark?: boolean;
  initial?: AgentProfile;
  initialProvider?: ManagedAgentProvider;
  initialPreset?: AgentPresetDraft;
  discoveredAgents?: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  storageInfo?: StorageInfo | null;
  onSave: (payload: {
    id?: string;
    roomId: string;
    name: string;
    role: AgentRole;
    provider: AgentProvider;
    command?: string;
    args?: string[];
    model?: string;
    effort?: string;
    apiKey?: string;
    baseUrl?: string;
    systemPrompt?: string;
    color?: string;
    sessionId?: string | null;
  }) => Promise<void>;
  onDelete?: (agentId: string) => Promise<void>;
  onHandoffToNewRoom?: () => void;
  onClose: () => void;
}> = ({
  roomId,
  roomMode = 'peer',
  isLead = false,
  resolvedDark = false,
  initial,
  initialProvider,
  initialPreset,
  discoveredAgents = [],
  appSettings = null,
  storageInfo = null,
  onSave,
  onDelete,
  onHandoffToNewRoom,
  onClose,
}) => {
  const { t, locale } = useT(modalsMessages);
  const [provider, setProvider] = useState<AgentProvider>(
    initial?.provider ?? initialPreset?.provider ?? initialProvider ?? 'mcp_external'
  );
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
  const [model, setModel] = useState(initial?.model ?? initialPreset?.model ?? '');
  const [effort, setEffort] = useState(initial?.effort ?? '');
  const canSelectModel = supportsCodexSelection({ provider, args: argsText.trim() ? [argsText] : [] });
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? initialPreset?.apiKey ?? '');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? initialPreset?.baseUrl ?? '');
  const [sessionId, setSessionId] = useState(
    initial?.sessionId ?? initialPreset?.sessionId ?? ''
  );

  const { allProviders } = useMemo(
    () => buildProviderDefinitions({ discoveredAgents, appSettings, storageInfo }),
    [discoveredAgents, appSettings, storageInfo]
  );
  const matchedProviderInfo = useMemo(
    () =>
      resolveProviderForAgent(
        {
          provider,
          name: initial?.name ?? initialPreset?.name ?? name,
          command: initial?.command ?? initialPreset?.command ?? command,
        },
        allProviders
      ),
    [provider, initial?.name, initialPreset?.name, name, initial?.command, initialPreset?.command, command, allProviders]
  );
  const canChangeTransport =
    Boolean(matchedProviderInfo.definition) &&
    (matchedProviderInfo.definition?.connections.length ?? 0) > 1 &&
    !(isLead && Boolean(initial));

  const transportShortLabel = (tr: Transport): string => {
    if (tr === 'app_server') return t('transportShortAppServer');
    if (tr === 'acp') return t('transportShortAcp');
    if (tr === 'cli') return t('transportShortCli');
    if (tr === 'api') return t('transportShortApi');
    return t('transportShortWindow');
  };
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const needsCli = CLI_PROVIDERS.includes(provider);
  const supportsSessionResume =
    provider === 'codex_app_server' ||
    provider === 'codex_cli' ||
    provider === 'claude_cli' ||
    provider === 'deepseek_cli' ||
    provider === 'antigravity_cli' ||
    provider === 'acp_cli';
  const needsApi = provider === 'openai_api' || provider === 'gemini_api';
  const isBusy =
    Boolean(initial) &&
    (initial?.status === 'working' ||
      initial?.status === 'thinking' ||
      initial?.status === 'waiting_approval');

  const providerBadgeLabel = t(PROVIDER_BADGE_LABEL_KEYS[provider]);
  const displayName = name.trim() || initial?.name || providerBadgeLabel;
  const resolvedColor =
    initial?.color ?? initialPreset?.color ?? deriveAgentColor(displayName, provider);
  const connectionBadge =
    provider === 'acp_cli' && command.trim()
      ? `ACP · ${command.trim().split('/').pop()}`
      : providerBadgeLabel;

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
        model: provider === 'codex_cli' && !canSelectModel ? '' : model.trim(),
        effort: canSelectModel ? effort : '',
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim(),
        systemPrompt: systemPrompt.trim(),
        color: resolvedColor,
        ...(supportsSessionResume ? { sessionId: sessionId.trim() || null } : {}),
      });
      onClose();
    } catch (error) {
      const rawMsg = (error as Error).message;
      setSaveError(localizeRoomLockError(rawMsg, locale) ?? rawMsg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ukihashi-floating flex max-h-[88vh] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl text-[var(--ag-text)]"
      >
        {/* Identity Header */}
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)]">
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
                {initial ? displayName : t('agentConfigureTitle', { provider: providerBadgeLabel })}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {canChangeTransport && matchedProviderInfo.definition ? (
                  <label className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]">
                    <span>{t('connectViaLabel')}</span>
                    <select
                      aria-label={t('agentViaTransportLabel')}
                      value={matchedProviderInfo.transport}
                      onChange={(e) => {
                        const nextTr = e.target.value as Transport;
                        const derived = deriveAgentProviderFromTransport(
                          matchedProviderInfo.definition!,
                          nextTr
                        );
                        setProvider(derived.provider);
                        setCommand(derived.command);
                        setArgsText(derived.args.join(' '));
                      }}
                      className="cursor-pointer bg-transparent font-medium text-[var(--ag-text)] outline-none"
                    >
                      {matchedProviderInfo.definition.connections.map((conn) => (
                        <option key={conn.transport} value={conn.transport}>
                          {transportShortLabel(conn.transport)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span
                    title={isLead && initial ? t('agentLeadEngineLockedTitle') : undefined}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    {connectionBadge}
                    {isLead && initial && <Lock className="h-2.5 w-2.5 opacity-70" />}
                  </span>
                )}
                {isLead && (
                  <span
                    title={t('agentLeadLockedTitle')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    <ChessKingIcon className="h-3 w-3" />
                    {t('agentLeadLockedBadge')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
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
                {t('agentNameLabel')}
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">{t('agentNameHint')}</span>
            </div>
            <input
              id="agent-name-input"
              required
              autoFocus={!initial}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('agentNamePlaceholder')}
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
                  {t('agentExecutableLabel')}
                </label>
                <input
                  id="agent-cli-command"
                  required={provider === 'custom_cli' || provider === 'acp_cli'}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder={
                    provider === 'acp_cli'
                      ? t('agentCommandPlaceholderAcp')
                      : provider === 'custom_cli'
                        ? t('agentCommandPlaceholderCustom')
                        : t('agentCommandPlaceholderAuto')
                  }
                  className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                />
              </div>
              <div>
                <label
                  htmlFor="agent-cli-args"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                >
                  {provider === 'acp_cli' ? t('agentArgsLabelAcp') : t('agentArgsLabelTemplate')}
                </label>
                <input
                  id="agent-cli-args"
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  placeholder={
                    provider === 'acp_cli'
                      ? t('agentArgsPlaceholderExample', { example: '--acp' })
                      : t('agentArgsPlaceholderExample', { example: '-p {{prompt}}' })
                  }
                  className={`${MODAL_INPUT_CLS} font-mono text-[12px]`}
                />
              </div>
            </div>
          )}

          {canSelectModel && (
            <CodexModelFields
              agentId={initial?.id}
              query={{
                agentId: initial?.id,
                roomId,
                provider,
                command: command.trim(),
                args: argsText.trim() ? argsText.trim().split(/\s+/) : [],
              }}
              value={{ model, effort }}
              onChange={(next) => {
                setModel(next.model);
                setEffort(next.effort ?? '');
              }}
            />
          )}

          {needsApi && (
            <div className="space-y-3">
              <ApiModelFields
                query={{
                  agentId: initial?.id,
                  provider: provider === 'gemini_api' ? 'gemini_api' : 'openai_api',
                  apiKey: apiKey.trim() || undefined,
                  baseUrl: baseUrl.trim() || undefined,
                }}
                value={model}
                onChange={(next) => setModel(next)}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="agent-api-model"
                    className="mb-1.5 block text-[12px] font-medium text-[var(--ag-text-secondary)]"
                  >
                    {t('agentCustomModelLabel')}
                  </label>
                  <input
                    id="agent-api-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={t('agentCustomModelPlaceholder')}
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
                    placeholder={t('agentBaseUrlPlaceholder')}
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
                  <span className="text-[11px] text-[var(--ag-text-muted)]">
                    {t('agentApiKeyHint')}
                  </span>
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

          {!needsApi && provider !== 'mock' && (
            <p className="text-xs leading-relaxed text-[var(--ag-text-muted)]">
              {t(provider === 'codex_app_server' ? 'nativeCodexPermissions' : 'nativeAgentPermissions')}
            </p>
          )}

          {supportsSessionResume && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="agent-session-id"
                  className="text-[12px] font-medium text-[var(--ag-text-secondary)]"
                >
                  {t('agentSessionIdLabel')}
                </label>
                {sessionId.trim() ? (
                  <button
                    type="button"
                    onClick={() => setSessionId('')}
                    className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                  >
                    {t('agentSessionIdClear')}
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--ag-text-muted)]">
                    {t('agentSessionIdHint')}
                  </span>
                )}
              </div>
              <input
                id="agent-session-id"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                placeholder={t('agentSessionIdPlaceholder')}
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
                {t('agentSystemPromptLabel')}
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">
                {t('agentSystemPromptHint')}
              </span>
            </div>
            <textarea
              id="agent-system-prompt"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder={t('agentSystemPromptPlaceholder')}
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
        <div className="flex items-center justify-between border-t border-[var(--ag-border)] px-5 py-3.5">
          {initial && isLead ? (
            onHandoffToNewRoom ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onHandoffToNewRoom();
                }}
                title={t('agentHandoffLeadTitle')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {t('agentHandoffLeadButton')}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ag-text-muted)]">
                <Lock className="h-3 w-3" />
                {t('agentLeadCannotRemove')}
              </span>
            )
          ) : initial && onDelete ? (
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
                  {t('agentConfirmRemove')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 rounded-lg px-2 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  {t('agentCancelRemove')}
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
                {t('agentRemoveMember')}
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
              {t('commonCancel')}
            </button>
            <button
              disabled={saving || !name.trim()}
              type="submit"
              className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-40"
            >
              {saving ? t('commonSaving') : initial ? t('commonSave') : t('agentJoinRoom')}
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
  onOpenPath?: (p: string) => Promise<void>;
  onPromoteScratch?: () => void;
  onHandoffToNewRoom?: () => void;
  onScanProjectRules: (
    dirPath: string | null
  ) => Promise<Array<{ relativePath: string; absolutePath: string }>>;
  onSave: (patch: {
    name: string;
    repoPath: string | null;
    description: string;
    maxAutoTurns: number;
    peerStrategy: PeerStrategy;
    coordinatorWorkerMode?: 'manual' | 'auto';
  }) => Promise<void>;
  onClose: () => void;
}> = ({
  room,
  onPickDirectory,
  onOpenPath,
  onPromoteScratch,
  onHandoffToNewRoom,
  onScanProjectRules,
  onSave,
  onClose,
}) => {
  const { t, locale } = useT(modalsMessages);
  const [name, setName] = useState(room.name);
  const [repoPath, setRepoPath] = useState<string | null>(room.repoPath);
  const [description, setDescription] = useState(room.description ?? '');
  const [maxAutoTurns, setMaxAutoTurns] = useState<number>(room.maxAutoTurns);
  const [peerStrategy, setPeerStrategy] = useState<PeerStrategy>(room.peerStrategy);
  const [coordinatorWorkerMode, setCoordinatorWorkerMode] = useState<'manual' | 'auto'>(
    room.coordinatorWorkerMode === 'auto' ? 'auto' : 'manual'
  );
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

  const ruleLineFor = (rel: string) => t('roomSettingsRuleLine', { path: rel });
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
        ...(room.mode === 'coordinator' ? { coordinatorWorkerMode } : {}),
      });
      onClose();
    } catch (err) {
      const rawMsg = (err as Error).message;
      setSaveError(localizeRoomLockError(rawMsg, locale) ?? rawMsg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ukihashi-floating flex max-h-[88vh] w-full max-w-[464px] flex-col overflow-hidden rounded-2xl text-[var(--ag-text)]"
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
                {t('roomSettingsSubtitle')}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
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
              {t('roomSettingsNameLabel')}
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
                {t('roomSettingsRepoLabel')}
              </span>
              <span className="text-[11px] text-[var(--ag-text-muted)]">
                {t('roomSettingsRepoHint')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2">
              <span
                title={repoPath ?? room.scratchPath ?? undefined}
                className="min-w-0 truncate font-mono text-[11.5px] text-[var(--ag-text-secondary)]"
              >
                {repoPath ||
                  (room.scratchPath
                    ? t('roomSettingsScratchPath', { path: room.scratchPath })
                    : t('roomSettingsUnboundPath'))}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                {!repoPath && room.scratchPath && onOpenPath && (
                  <button
                    type="button"
                    onClick={() => void onOpenPath(room.scratchPath!)}
                    className="rounded-lg px-2 py-1 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    {t('commonOpen')}
                  </button>
                )}
                {!repoPath && room.scratchPath && onPromoteScratch && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onPromoteScratch();
                    }}
                    className="rounded-lg bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                  >
                    {t('roomSettingsPromoteToProject')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await onPickDirectory();
                    if (picked) setRepoPath(picked);
                  }}
                  className="rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)]"
                >
                  {repoPath ? t('commonChange') : t('roomSettingsSelectFolder')}
                </button>
                {repoPath && (
                  <button
                    type="button"
                    onClick={() => setRepoPath(null)}
                    className="rounded-lg px-2 py-1 text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                  >
                    {t('commonClear')}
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
                {t('roomSettingsRulesLabel')}
              </label>
              <span className="text-[11px] text-[var(--ag-text-muted)]">
                {t('roomSettingsRulesHint')}
              </span>
            </div>
            <textarea
              id="room-settings-rules"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('roomSettingsRulesPlaceholder')}
              className={MODAL_TEXTAREA_CLS}
            />

            {ruleFiles.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <div className="text-[11px] text-[var(--ag-text-muted)]">
                  {t('roomSettingsDetectedRules')}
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
                            ? 'bg-[var(--ag-active)] text-[var(--ag-text)] ring-1 ring-[var(--ag-border-strong)]'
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

          <div className="space-y-3 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                  {t('roomSettingsModeLabel')}
                </span>
                <span
                  title={t('roomSettingsModeLockedTitle')}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text)]"
                >
                  {room.mode === 'coordinator' && <ChessKingIcon className="h-3 w-3 opacity-80" />}
                  <span>
                    {room.mode === 'coordinator' ? t('modeCoordinator') : t('modePeer')}
                  </span>
                  <Lock className="h-2.5 w-2.5 text-[var(--ag-text-muted)]" />
                </span>
              </div>
              {onHandoffToNewRoom && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onHandoffToNewRoom();
                  }}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  <span>{t('roomSettingsHandoffButton')}</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                {t('roomSettingsAutoRelayLimit')}
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5">
                {[
                  { value: 0, label: t('roomSettingsSmartStop') },
                  { value: 6, label: '6' },
                  { value: 12, label: '12' },
                  { value: 16, label: '16' },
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

            {room.mode === 'coordinator' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                  {t('roomSettingsWorkerAssign')}
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5">
                  {[
                    { value: 'manual' as const, label: t('roomSettingsWorkerManual') },
                    { value: 'auto' as const, label: t('roomSettingsWorkerAuto') },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCoordinatorWorkerMode(opt.value)}
                      className={`h-6 rounded-md px-2 text-[11px] font-medium transition ${
                        coordinatorWorkerMode === opt.value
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

            {room.mode === 'peer' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
                  {t('roomSettingsPeerStrategy')}
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[var(--ag-subtle)] p-0.5">
                  {[
                    { value: 'mention' as const, label: t('roomSettingsStrategyMention') },
                    { value: 'round_robin' as const, label: t('roomSettingsStrategyRoundRobin') },
                    { value: 'broadcast' as const, label: t('roomSettingsStrategyBroadcast') },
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
        <div className="flex items-center justify-end gap-2 border-t border-[var(--ag-border)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            {t('commonCancel')}
          </button>
          <button
            disabled={saving || !name.trim()}
            type="submit"
            className="ukihashi-press h-8 rounded-lg bg-[var(--ag-primary-bg)] px-4 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-40"
          >
            {saving ? t('commonSaving') : t('commonSave')}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};

export { CreateProjectModal } from './CreateProjectModal';
export { CreateRoomModal } from './CreateRoomWizard';

export const DiffModal: React.FC<{
  title: string;
  diff: string;
  onClose: () => void;
}> = ({ title, diff, onClose }) => {
  const { t } = useT(modalsMessages);
  return (
    <ModalBackdrop onClose={onClose}>
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col rounded-2xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--ag-border)] px-5 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
            className="rounded-lg p-1 text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed">
          {!diff.trim() ? (
            <div className="py-12 text-center text-[var(--ag-text-muted)]">{t('diffEmpty')}</div>
          ) : (
            diff.split('\n').map((line, i) => {
              let cls = 'text-[var(--ag-text-secondary)]';
              if (line.startsWith('+') && !line.startsWith('+++')) {
                cls = 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400';
              } else if (line.startsWith('-') && !line.startsWith('---')) {
                cls = 'bg-red-500/10 text-red-600 dark:text-red-400';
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

export const PromoteScratchModal: React.FC<{
  room: Room;
  scratchInfo: ScratchDirInfo;
  initialMode?: 'in_place' | 'target_dir';
  initialTargetDir?: string | null;
  onPickDirectory: () => Promise<string | null>;
  onConfirm: (options: {
    mode: 'in_place' | 'target_dir';
    initGit: boolean;
    targetDir?: string;
    copyFiles: boolean;
  }) => Promise<void>;
  onClose: () => void;
}> = ({
  room,
  scratchInfo,
  initialMode = 'in_place',
  initialTargetDir = null,
  onPickDirectory,
  onConfirm,
  onClose,
}) => {
  const { t } = useT(modalsMessages);
  const [mode, setMode] = useState<'in_place' | 'target_dir'>(initialMode);
  const [targetDir, setTargetDir] = useState<string | null>(initialTargetDir);
  const [initGit, setInitGit] = useState(false);
  const [copyFiles, setCopyFiles] = useState(scratchInfo.nonEmpty);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scratchPath = scratchInfo.scratchPath ?? room.scratchPath ?? '';
  const countLabel = `${scratchInfo.fileCount}${scratchInfo.truncated ? '+' : ''}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'target_dir' && !targetDir) {
      setError(t('promoteSelectTargetError'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm({
        mode,
        initGit,
        targetDir: mode === 'target_dir' ? (targetDir ?? undefined) : undefined,
        copyFiles: mode === 'target_dir' ? copyFiles : false,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message || t('promoteFailedFallback'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ukihashi-floating max-h-[88vh] w-full max-w-[464px] overflow-y-auto rounded-2xl p-5 text-[var(--ag-text)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]">
              <FolderGit2 className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--ag-text)]">{t('promoteTitle')}</h2>
              <p className="mt-0.5 truncate text-[11px] text-[var(--ag-text-muted)]">
                {t('promoteSubtitle', { name: room.name })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('commonClose')}
            data-modal-close="true"
            className="rounded-lg p-1 text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          <label
            className={`block cursor-pointer rounded-xl border p-3 transition ${
              mode === 'in_place'
                ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)]'
                : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <input
                type="radio"
                name="promote-mode"
                checked={mode === 'in_place'}
                onChange={() => {
                  setMode('in_place');
                  setError(null);
                }}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[var(--ag-text)]">
                  {t('promoteInPlaceTitle')}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                  {t('promoteInPlaceDesc')}
                </p>
                {scratchPath && (
                  <div
                    title={scratchPath}
                    className="mt-1.5 truncate rounded border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-1 font-mono text-[10.5px] text-[var(--ag-text-secondary)]"
                  >
                    {scratchPath.replace(/^(\/Users\/[^/]+|\/home\/[^/]+)/, '~')}
                  </div>
                )}
              </div>
            </div>
          </label>

          <label
            className={`block cursor-pointer rounded-xl border p-3 transition ${
              mode === 'target_dir'
                ? 'border-[var(--ag-text)] bg-[var(--ag-canvas)]'
                : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <input
                type="radio"
                name="promote-mode"
                checked={mode === 'target_dir'}
                onChange={() => {
                  setMode('target_dir');
                  setError(null);
                }}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[var(--ag-text)]">
                  {t('promoteTargetDirTitle')}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ag-text-muted)]">
                  {t('promoteTargetDirDesc')}
                </p>
                {mode === 'target_dir' && (
                  <div className="mt-2 space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5">
                      <span
                        title={targetDir ?? undefined}
                        className="min-w-0 truncate font-mono text-[11px] text-[var(--ag-text-secondary)]"
                      >
                        {targetDir || t('promoteNoTargetSelected')}
                      </span>
                      <button
                        type="button"
                        onClick={async (ev) => {
                          ev.preventDefault();
                          const picked = await onPickDirectory();
                          if (picked) {
                            setTargetDir(picked);
                            setError(null);
                          }
                        }}
                        className="shrink-0 rounded-md bg-[var(--ag-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border)] hover:bg-[var(--ag-hover)]"
                      >
                        {targetDir ? t('promoteChangeFolder') : t('promoteChooseFolder')}
                      </button>
                    </div>
                    {scratchInfo.nonEmpty && (
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--ag-text-secondary)]">
                        <input
                          type="checkbox"
                          checked={copyFiles}
                          onChange={(ev) => setCopyFiles(ev.target.checked)}
                        />
                        <span>{t('promoteCopyFiles', { count: countLabel })}</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>
          </label>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-[11.5px] text-[var(--ag-text-secondary)]">
            <input
              type="checkbox"
              checked={initGit}
              onChange={(e) => setInitGit(e.target.checked)}
            />
            <span>{t('promoteInitGit')}</span>
          </label>
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[11.5px] text-red-500">
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="ukihashi-press rounded-lg px-3 py-1.5 text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            {t('commonCancel')}
          </button>
          <button
            type="submit"
            disabled={submitting || (mode === 'target_dir' && !targetDir)}
            className="ukihashi-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            {submitting ? t('promoteSubmitting') : t('promoteConfirm')}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
};
