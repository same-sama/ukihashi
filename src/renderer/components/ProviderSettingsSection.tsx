import React, { useMemo, useState } from 'react';
import {
  Activity,
  ChevronRight,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  buildProviderDefinitions,
  getApiProviderCredential,
  type ProviderCapabilityTag,
  type ProviderConnectionOption,
  type ProviderDefinition,
} from '../../shared/providers';
import type {
  ApiProviderCredential,
  AppSettings,
  CustomProviderConfig,
  DiscoveredAgent,
  McpConnectionTestResult,
  StorageInfo,
  Transport,
} from '../../shared/types';
import { useT } from '../i18n';
import { settingsMessages } from '../i18n/messages/settings';
import { AgentAvatar } from './AgentAvatar';
import { DeferredCustomProviderModal as CustomProviderModal } from './DeferredPanes';
import { Collapsible } from './MotionPrimitives';
import { FluidHoverList, TahoeButton } from './TahoePrimitives';

type SettingsMessageKey = keyof typeof settingsMessages;

interface ProviderSettingsSectionProps {
  appSettings: AppSettings;
  discoveredAgents: DiscoveredAgent[];
  storageInfo: StorageInfo;
  activeRoomId: string | null;
  resolvedDark?: boolean;
  onSaveAppSettings: (next: AppSettings) => Promise<void>;
  onRescanClis: () => Promise<void>;
  onStorageInfoChange?: (next: StorageInfo) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const CAPABILITY_LABEL_KEY: Record<ProviderCapabilityTag, SettingsMessageKey> = {
  auto_wake: 'agents.capAutoWake',
  session_resume: 'agents.capSessionResume',
  approval_callback: 'agents.capApprovalCallback',
  subscription: 'agents.capSubscription',
  pay_per_token: 'agents.capPayPerToken',
  manual_trigger: 'agents.capManualTrigger',
  semi_auto_hook: 'agents.capSemiAutoHook',
};

function segmentLabelKey(transport: Transport): SettingsMessageKey {
  if (transport === 'app_server') return 'agents.segAppServer';
  if (transport === 'acp') return 'agents.segAcp';
  if (transport === 'cli') return 'agents.segCli';
  return 'agents.segWindow';
}

function compactCommandSubtitle(
  def: ProviderDefinition,
  activeConn: ProviderConnectionOption
): string {
  if (activeConn.transport === 'app_server') {
    return `${def.id === 'codex' ? 'codex' : activeConn.command || def.shortName} app-server`;
  }
  if (activeConn.transport === 'acp') {
    const bin = activeConn.command?.split('/').pop() || def.shortName.toLowerCase();
    const args = activeConn.args?.join(' ') ?? '';
    return args ? `${bin} ${args}` : bin;
  }
  if (activeConn.transport === 'cli') {
    if (def.id === 'deepseek') return 'dsh --profile headless';
    if (def.id === 'claude') return 'claude -p --resume';
    if (def.id === 'codex') return 'codex exec';
    return activeConn.command?.split('/').pop() || def.id;
  }
  if (activeConn.detailPath) {
    return activeConn.detailPath.replace(/^\/Applications\//, '');
  }
  return def.id;
}

export const ProviderSettingsSection: React.FC<ProviderSettingsSectionProps> = ({
  appSettings,
  discoveredAgents,
  storageInfo,
  activeRoomId,
  resolvedDark = false,
  onSaveAppSettings,
  onRescanClis,
  onStorageInfoChange,
  onNotify,
}) => {
  const { t } = useT(settingsMessages);
  const [scanning, setScanning] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagResult, setDiagResult] = useState<McpConnectionTestResult | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [installingClient, setInstallingClient] = useState<string | null>(null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [pathDrafts, setPathDrafts] = useState<Record<string, string>>({});
  const [revealedKeyIds, setRevealedKeyIds] = useState<Record<string, boolean>>({});
  const [showUndetectedTools, setShowUndetectedTools] = useState(false);
  const [showMoreApis, setShowMoreApis] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustom, setEditingCustom] = useState<CustomProviderConfig | null>(null);

  const { toolProviders, apiProviders, customProviders } = useMemo(
    () =>
      buildProviderDefinitions({
        discoveredAgents,
        appSettings,
        storageInfo,
      }),
    [discoveredAgents, appSettings, storageInfo]
  );

  const detectedTools = useMemo(
    () => toolProviders.filter((p) => p.detected),
    [toolProviders]
  );
  const undetectedTools = useMemo(
    () => toolProviders.filter((p) => !p.detected),
    [toolProviders]
  );

  const primaryApiProviders = useMemo(() => {
    const list = apiProviders.filter((p) => p.detected || p.apiPreset?.featured);
    return list.sort((a, b) => Number(b.detected) - Number(a.detected));
  }, [apiProviders]);
  const primaryApiIds = useMemo(
    () => new Set(primaryApiProviders.map((p) => p.id)),
    [primaryApiProviders]
  );
  const moreApiProviders = useMemo(
    () => apiProviders.filter((p) => !primaryApiIds.has(p.id)),
    [apiProviders, primaryApiIds]
  );
  const configuredApiCount = useMemo(
    () => apiProviders.filter((p) => p.detected).length,
    [apiProviders]
  );

  const handleSelectTransport = async (providerId: string, transport: Transport) => {
    const nextPrefs: Record<string, Transport> = {
      ...(appSettings.providerPreferences ?? {}),
      [providerId]: transport,
    };
    await onSaveAppSettings({ ...appSettings, providerPreferences: nextPrefs });
  };

  const handleSaveBinaryPath = async (def: ProviderDefinition, rawValue: string) => {
    const val = rawValue.trim();
    const nextGeneric = { ...(appSettings.providerBinaryOverrides ?? {}) };
    if (val) nextGeneric[def.id] = val;
    else delete nextGeneric[def.id];

    const nextLegacy = { ...appSettings.cliOverrides };
    if (def.legacyOverrideKey) {
      nextLegacy[def.legacyOverrideKey] = val;
    }

    await onSaveAppSettings({
      ...appSettings,
      cliOverrides: nextLegacy,
      providerBinaryOverrides: nextGeneric,
    });
    setScanning(true);
    try {
      await onRescanClis();
    } finally {
      setScanning(false);
    }
  };

  const handleUpdateApiCred = async (
    apiDef: ProviderDefinition,
    patch: Partial<ApiProviderCredential>
  ) => {
    const preset = apiDef.apiPreset;
    if (!preset) return;
    const curr = getApiProviderCredential(preset, appSettings);
    const nextCred: ApiProviderCredential = { ...curr, ...patch };
    const nextApiProviders = {
      ...(appSettings.apiProviders ?? {}),
      [preset.id]: nextCred,
    };
    const nextApiDefaults = { ...appSettings.apiDefaults };
    if (preset.id === 'openai_api') {
      nextApiDefaults.openaiApiKey = nextCred.apiKey;
      nextApiDefaults.openaiBaseUrl = nextCred.baseUrl;
      nextApiDefaults.openaiModel = nextCred.model;
    } else if (preset.id === 'gemini_api') {
      nextApiDefaults.geminiApiKey = nextCred.apiKey;
      nextApiDefaults.geminiBaseUrl = nextCred.baseUrl;
      nextApiDefaults.geminiModel = nextCred.model;
    }
    await onSaveAppSettings({
      ...appSettings,
      apiDefaults: nextApiDefaults,
      apiProviders: nextApiProviders,
    });
  };

  const handleWriteMcp = async (clientId: string) => {
    setInstallingClient(clientId);
    try {
      const res =
        clientId === 'codex'
          ? await window.ukihashi.installCodexMcp()
          : clientId === 'antigravity'
            ? await window.ukihashi.installAntigravityMcp()
            : await window.ukihashi.installMcpClient(clientId);
      if (res.storageInfo) {
        onStorageInfoChange?.(res.storageInfo);
      }
      onNotify?.(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      onNotify?.((err as Error).message, 'error');
    } finally {
      setInstallingClient(null);
    }
  };

  const handleRunDiagnostics = async () => {
    setDiagnosing(true);
    setDiagError(null);
    try {
      const [testRes] = await Promise.all([
        window.ukihashi.testMcpConnection(activeRoomId),
        onRescanClis(),
      ]);
      setDiagResult(testRes);
    } catch (err) {
      setDiagError((err as Error).message);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleSaveCustom = async (cfg: CustomProviderConfig) => {
    const existing = appSettings.customProviders ?? [];
    const idx = existing.findIndex((c) => c.id === cfg.id);
    const nextList =
      idx >= 0 ? existing.map((c, i) => (i === idx ? cfg : c)) : [...existing, cfg];
    await onSaveAppSettings({ ...appSettings, customProviders: nextList });
  };

  const handleDeleteCustom = async (id: string) => {
    const nextList = (appSettings.customProviders ?? []).filter((c) => c.id !== id);
    await onSaveAppSettings({ ...appSettings, customProviders: nextList });
  };

  const renderToolRow = (def: ProviderDefinition) => {
    const activeConn =
      def.connections.find((c) => c.transport === def.activeTransport) ?? def.connections[0];
    const expanded = expandedRowId === def.id;
    const isReady = activeConn?.status === 'ready';
    const isWarn = activeConn?.status === 'needs_config' || activeConn?.status === 'outdated';
    const canWriteMcp =
      activeConn?.transport === 'mcp_window' &&
      Boolean(activeConn.mcpClientId) &&
      (activeConn.status === 'needs_config' || activeConn.status === 'outdated');
    const isInstallingThis =
      Boolean(activeConn?.mcpClientId) && installingClient === activeConn?.mcpClientId;
    const draftPath = pathDrafts[def.id] ?? def.customBinaryPath ?? '';

    const toggleExpand = () => {
      if (expanded) {
        setExpandedRowId(null);
      } else {
        setPathDrafts((prev) => ({ ...prev, [def.id]: def.customBinaryPath ?? '' }));
        setExpandedRowId(def.id);
      }
    };

    return (
      <div key={def.id}>
        {/* Single Compact Row (~54px) */}
        <div
          data-fluid-item=""
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={toggleExpand}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleExpand();
            }
          }}
          className="relative z-10 flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5"
        >
          {/* Left: Square Icon + Name + Compact Command Line */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="ukihashi-squircle relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)]">
              <AgentAvatar
                id={def.id}
                name={def.name}
                color={def.color}
                size={19}
                dark={resolvedDark}
                dimmed={!def.detected}
              />
              {def.detected && (
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--ag-elevated)] ${
                    isReady
                      ? 'bg-emerald-500'
                      : isWarn
                        ? 'bg-amber-500'
                        : 'bg-[var(--ag-border-strong)]'
                  }`}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-[var(--ag-text)]">
                {def.name}
              </div>
              <div className="truncate font-mono text-[11px] text-[var(--ag-text-muted)]">
                {def.detected
                  ? compactCommandSubtitle(def, activeConn)
                  : t('agents.connNotInstalled')}
              </div>
            </div>
          </div>

          {/* Right: Inline Segmented Transport Toggle + Optional Action + Chevron */}
          <div
            className="flex shrink-0 items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {canWriteMcp && activeConn.mcpClientId && (
              <TahoeButton
                variant="secondary"
                size="compact"
                loading={isInstallingThis}
                disabled={installingClient !== null && !isInstallingThis}
                onClick={() => void handleWriteMcp(activeConn.mcpClientId!)}
                className="!h-7 !px-2.5 !text-[11px]"
              >
                {activeConn.status === 'outdated'
                  ? t('agents.upgradeMcpBtn')
                  : t('agents.writeMcpBtn')}
              </TahoeButton>
            )}

            {def.connections.length > 1 && def.detected && (
              <div
                role="radiogroup"
                aria-label={def.name}
                className="ukihashi-squircle inline-flex items-center rounded-lg bg-[var(--ag-subtle)] p-0.5 text-[11px]"
              >
                {def.connections.map((conn) => {
                  const active = def.activeTransport === conn.transport;
                  return (
                    <button
                      key={conn.transport}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => void handleSelectTransport(def.id, conn.transport)}
                      className={`h-6 rounded-[6px] px-2 font-medium transition-colors duration-100 ${
                        active
                          ? 'ukihashi-tab-active'
                          : conn.available
                            ? 'text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]'
                            : 'text-[var(--ag-text-muted)] opacity-45 hover:opacity-80'
                      }`}
                    >
                      {t(segmentLabelKey(conn.transport))}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={toggleExpand}
              aria-label={def.name}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition-colors hover:text-[var(--ag-text)]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  expanded ? 'rotate-90' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Expanded Inline Drawer (smooth non-jumping collapse) */}
        <Collapsible open={expanded}>
          <div className="relative z-10 space-y-2.5 border-t border-[var(--ag-border)] bg-[var(--ag-subtle)] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ag-text-secondary)]">
              <span>
                {activeConn.capabilities
                  .map((cap) => t(CAPABILITY_LABEL_KEY[cap]))
                  .join(' · ')}
              </span>
              {activeConn.detailPath && (
                <span className="max-w-full truncate font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                  {activeConn.detailPath}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftPath}
                onChange={(e) =>
                  setPathDrafts((prev) => ({ ...prev, [def.id]: e.target.value }))
                }
                placeholder={t('agents.pathPlaceholder', { name: def.shortName })}
                className="ukihashi-squircle h-7 min-w-0 flex-1 rounded-lg bg-[var(--ag-elevated)] px-2.5 font-mono text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)] placeholder:text-[var(--ag-text-muted)] focus-visible:ring-[var(--ag-focus-ring)]"
              />
              <TahoeButton
                variant="solid"
                size="compact"
                onClick={() => void handleSaveBinaryPath(def, draftPath)}
                className="!text-[11px]"
              >
                {t('agents.pathApply')}
              </TahoeButton>
              {def.customBinaryPath && (
                <TahoeButton
                  variant="ghost"
                  size="compact"
                  onClick={() => {
                    setPathDrafts((prev) => ({ ...prev, [def.id]: '' }));
                    void handleSaveBinaryPath(def, '');
                  }}
                  className="!px-2 !text-[11px]"
                >
                  {t('agents.pathReset')}
                </TahoeButton>
              )}
            </div>
          </div>
        </Collapsible>
      </div>
    );
  };

  const renderApiRow = (apiDef: ProviderDefinition) => {
    const preset = apiDef.apiPreset!;
    const cred = getApiProviderCredential(preset, appSettings);
    const expanded = expandedRowId === apiDef.id;
    const hasKey = Boolean(cred.apiKey.trim());
    const noKeyRequired = preset.requiresKey === false;
    const isConfigured = hasKey || (noKeyRequired && Boolean(appSettings.apiProviders?.[preset.id]));
    const showSecret = Boolean(revealedKeyIds[apiDef.id]);
    const shortHost = cred.baseUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');

    return (
      <div key={apiDef.id}>
        <div
          data-fluid-item=""
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={() => setExpandedRowId(expanded ? null : apiDef.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setExpandedRowId(expanded ? null : apiDef.id);
            }
          }}
          className="relative z-10 flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="ukihashi-squircle relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)]">
              <AgentAvatar
                id={preset.iconId}
                name={preset.name}
                provider={preset.derivedProvider}
                color={preset.color}
                size={19}
                dark={resolvedDark}
              />
              {isConfigured && (
                <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--ag-elevated)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-[var(--ag-text)]">
                {preset.name}
              </div>
              <div className="truncate font-mono text-[11px] text-[var(--ag-text-muted)]">
                {cred.model} · {shortHost}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                isConfigured
                  ? 'bg-emerald-500/[0.12] text-emerald-600 dark:text-emerald-400'
                  : 'text-[var(--ag-text-muted)]'
              }`}
            >
              {hasKey
                ? t('agents.apiKeyMasked')
                : noKeyRequired
                  ? t('agents.apiLocalNoKey')
                  : t('common.statusUnconfigured')}
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                expanded ? 'rotate-90' : ''
              }`}
            />
          </div>
        </div>

        <Collapsible open={expanded}>
          <div className="relative z-10 grid grid-cols-1 gap-2.5 border-t border-[var(--ag-border)] bg-[var(--ag-subtle)] px-4 py-3 text-xs sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[var(--ag-text-muted)]">
                {t('agents.apiKey')}
              </label>
              <div className="flex gap-1.5">
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={cred.apiKey}
                  placeholder={preset.keyPlaceholder}
                  onChange={(e) => void handleUpdateApiCred(apiDef, { apiKey: e.target.value })}
                  className="ukihashi-squircle h-8 min-w-0 flex-1 rounded-lg bg-[var(--ag-elevated)] px-2.5 font-mono text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)] placeholder:text-[var(--ag-text-muted)] focus-visible:ring-[var(--ag-focus-ring)]"
                />
                <TahoeButton
                  variant="secondary"
                  size="icon-compact"
                  aria-label={showSecret ? t('common.hideSecret') : t('common.showSecret')}
                  onClick={() =>
                    setRevealedKeyIds((prev) => ({ ...prev, [apiDef.id]: !showSecret }))
                  }
                  className="!h-8 !w-8 !rounded-lg text-[var(--ag-text-secondary)]"
                >
                  {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </TahoeButton>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ag-text-muted)]">
                {t('agents.defaultModel')}
              </label>
              <input
                value={cred.model}
                onChange={(e) => void handleUpdateApiCred(apiDef, { model: e.target.value })}
                className="ukihashi-squircle h-8 w-full rounded-lg bg-[var(--ag-elevated)] px-2.5 font-mono text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)] focus-visible:ring-[var(--ag-focus-ring)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ag-text-muted)]">
                Base URL
              </label>
              <input
                value={cred.baseUrl}
                onChange={(e) => void handleUpdateApiCred(apiDef, { baseUrl: e.target.value })}
                className="ukihashi-squircle h-8 w-full rounded-lg bg-[var(--ag-elevated)] px-2.5 font-mono text-[11px] text-[var(--ag-text)] outline-none ring-1 ring-[var(--ag-border)] focus-visible:ring-[var(--ag-focus-ring)]"
              />
            </div>
          </div>
        </Collapsible>
      </div>
    );
  };

  return (
    <>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{t('agents.title')}</h1>
          <p className="mt-1 text-xs text-[var(--ag-text-muted)]">
            {t('agents.subtitleCompact')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <TahoeButton
            variant="secondary"
            size="compact"
            loading={diagnosing}
            leadingIcon={<Activity className="h-3.5 w-3.5" />}
            onClick={() => void handleRunDiagnostics()}
          >
            {diagnosing ? t('agents.diagnosing') : t('agents.diagnose')}
          </TahoeButton>
          <TahoeButton
            variant="secondary"
            size="compact"
            loading={scanning}
            leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={async () => {
              setScanning(true);
              try {
                await onRescanClis();
              } finally {
                setScanning(false);
              }
            }}
          >
            {t('agents.rescan')}
          </TahoeButton>
          <TahoeButton
            variant="primary"
            size="compact"
            leadingIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setEditingCustom(null);
              setCustomModalOpen(true);
            }}
          >
            {t('agents.addCustomShort')}
          </TahoeButton>
        </div>
      </div>

      {/* Inline Diagnostics Strip */}
      <Collapsible open={Boolean(diagResult || diagError)}>
        {(diagResult || diagError) && (
          <div className="ukihashi-card rounded-2xl px-4 py-3 text-xs">
            {diagError ? (
              <div className="text-red-500">
                {t('agents.diagnoseFailed', { error: diagError })}
              </div>
            ) : diagResult ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium tabular-nums text-[var(--ag-text)]">
                    {t('agents.diagnoseSummary', {
                      ms: diagResult.latencyMs,
                      ok: diagResult.checks.filter((c) => c.ok).length,
                      total: diagResult.checks.length,
                    })}
                  </span>
                  <TahoeButton
                    variant="ghost"
                    size="compact"
                    onClick={() => setDiagResult(null)}
                    className="!h-6 !px-2 !text-[11px]"
                  >
                    {t('agents.apiCollapseBtn')}
                  </TahoeButton>
                </div>
                <div className="divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)] pt-1">
                  {diagResult.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className="flex items-center justify-between gap-3 py-1.5 text-[11px]"
                    >
                      <span className="flex items-center gap-1.5 text-[var(--ag-text-secondary)]">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            chk.ok ? 'bg-emerald-500' : 'bg-red-500'
                          }`}
                        />
                        {chk.label}
                      </span>
                      <span className="truncate font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                        {chk.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </Collapsible>

      {/* SECTION 1: Local Tool Providers (Detected + Undetected together in ONE logical block!) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-medium text-[var(--ag-text-muted)]">
            {t('agents.detectedSection')} ({detectedTools.length})
          </h2>
        </div>

        {detectedTools.length === 0 ? (
          <p className="rounded-2xl bg-[var(--ag-subtle)] px-4 py-4 text-xs text-[var(--ag-text-muted)]">
            {t('agents.detectedEmpty')}
          </p>
        ) : (
          <FluidHoverList
            pillClassName="rounded-none"
            className="ukihashi-card divide-y divide-[var(--ag-border)] overflow-hidden rounded-2xl"
          >
            {detectedTools.map(renderToolRow)}
          </FluidHoverList>
        )}

        {undetectedTools.length > 0 && (
          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              aria-expanded={showUndetectedTools}
              onClick={() => setShowUndetectedTools((v) => !v)}
              className="inline-flex items-center gap-1 px-1 text-xs font-medium text-[var(--ag-text-muted)] transition-colors hover:text-[var(--ag-text)]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showUndetectedTools ? 'rotate-90' : ''
                }`}
              />
              {showUndetectedTools
                ? t('agents.hideUndetectedProviders')
                : t('agents.showUndetectedProviders', { count: undetectedTools.length })}
            </button>
            <Collapsible open={showUndetectedTools}>
              <FluidHoverList
                pillClassName="rounded-none"
                className="ukihashi-card divide-y divide-[var(--ag-border)] overflow-hidden rounded-2xl"
              >
                {undetectedTools.map(renderToolRow)}
              </FluidHoverList>
            </Collapsible>
          </div>
        )}
      </section>

      {/* SECTION 2: Model APIs (Completely separate below Section 1, with all major vendors) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-[11px] font-medium text-[var(--ag-text-muted)]">
            {t('agents.apiSectionHeading')}
          </h2>
          {configuredApiCount > 0 && (
            <span className="text-[11px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
              {t('agents.apiConfiguredCount', { count: configuredApiCount })}
            </span>
          )}
        </div>

        <FluidHoverList
          pillClassName="rounded-none"
          className="ukihashi-card divide-y divide-[var(--ag-border)] overflow-hidden rounded-2xl"
        >
          {primaryApiProviders.map(renderApiRow)}
        </FluidHoverList>

        {moreApiProviders.length > 0 && (
          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              aria-expanded={showMoreApis}
              onClick={() => setShowMoreApis((v) => !v)}
              className="inline-flex items-center gap-1 px-1 text-xs font-medium text-[var(--ag-text-muted)] transition-colors hover:text-[var(--ag-text)]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showMoreApis ? 'rotate-90' : ''
                }`}
              />
              {showMoreApis
                ? t('agents.hideMoreApiVendors')
                : t('agents.moreApiVendors', { count: moreApiProviders.length })}
            </button>
            <Collapsible open={showMoreApis}>
              <FluidHoverList
                pillClassName="rounded-none"
                className="ukihashi-card divide-y divide-[var(--ag-border)] overflow-hidden rounded-2xl"
              >
                {moreApiProviders.map(renderApiRow)}
              </FluidHoverList>
            </Collapsible>
          </div>
        )}
      </section>

      {/* SECTION 3: Custom Providers (only when present) */}
      {customProviders.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[11px] font-medium text-[var(--ag-text-muted)]">
            {t('agents.customSectionHeading')} ({customProviders.length})
          </h2>
          <FluidHoverList
            pillClassName="rounded-none"
            className="ukihashi-card divide-y divide-[var(--ag-border)] overflow-hidden rounded-2xl"
          >
            {customProviders.map((cp) => {
              const conn = cp.connections[0];
              return (
                <div
                  key={cp.id}
                  data-fluid-item=""
                  className="relative z-10 flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="ukihashi-squircle flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ag-subtle)]">
                      <AgentAvatar name={cp.name} color={cp.color} size={19} dark={resolvedDark} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-[var(--ag-text)]">
                        {cp.name}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--ag-text-muted)]">
                        {conn.detailPath || t(segmentLabelKey(conn.transport))}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <TahoeButton
                      variant="ghost"
                      size="compact"
                      leadingIcon={<Pencil className="h-3 w-3" />}
                      onClick={() => {
                        setEditingCustom(cp.customConfig ?? null);
                        setCustomModalOpen(true);
                      }}
                      className="!text-[11px]"
                    >
                      {t('agents.editBtn')}
                    </TahoeButton>
                    <TahoeButton
                      variant="ghost"
                      size="compact"
                      leadingIcon={<Trash2 className="h-3 w-3" />}
                      onClick={() => void handleDeleteCustom(cp.id)}
                      className="!text-[11px] text-[var(--ag-text-muted)] hover:!bg-red-500/10 hover:!text-red-500"
                    >
                      {t('agents.deleteBtn')}
                    </TahoeButton>
                  </div>
                </div>
              );
            })}
          </FluidHoverList>
        </section>
      )}

      {customModalOpen && (
        <CustomProviderModal
          initial={editingCustom}
          onSave={handleSaveCustom}
          onClose={() => {
            setCustomModalOpen(false);
            setEditingCustom(null);
          }}
        />
      )}
    </>
  );
};
