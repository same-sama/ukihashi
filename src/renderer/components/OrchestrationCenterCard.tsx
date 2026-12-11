import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
} from 'lucide-react';
import type {
  DiscoveredAgent,
  McpClientConfigStatus,
  NativeLeadKit,
  OrchestrationClientCoverage,
  OrchestrationCoverageSummary,
  OrchestrationInstallItemResult,
  StorageInfo,
} from '../../shared/types';
import { useT, type MessageParams } from '../i18n';
import { settingsMessages } from '../i18n/messages/settings';
import { AgentAvatar } from './AgentAvatar';

type SettingsTranslateFn = (
  key: keyof typeof settingsMessages,
  params?: MessageParams
) => string;

interface OrchestrationCenterCardProps {
  activeRoomId: string | null;
  storageInfo: StorageInfo;
  resolvedDark?: boolean;
  onStorageInfoChange: (next: StorageInfo) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

function getClientShortStatus(
  client: OrchestrationClientCoverage,
  t: SettingsTranslateFn
): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (client.overallStatus === 'ready') {
    return {
      label: t('common.statusReady'),
      dotClass: 'bg-emerald-500',
      textClass: 'text-emerald-600 dark:text-emerald-400',
    };
  }
  if (client.overallStatus === 'outdated') {
    return {
      label: t('common.statusOutdated'),
      dotClass: 'bg-[var(--ag-text-secondary)]',
      textClass: 'text-[var(--ag-text-secondary)]',
    };
  }
  if (client.overallStatus === 'partial') {
    if (client.supportsMcp && client.mcpStatus === 'missing') {
      return {
        label: t('orchCard.missingMcp'),
        dotClass: 'bg-[var(--ag-text-muted)]',
        textClass: 'text-[var(--ag-text-secondary)]',
      };
    }
    if (client.supportsHook && client.hookStatus === 'missing') {
      return {
        label: t('orchCard.missingHook'),
        dotClass: 'bg-[var(--ag-text-muted)]',
        textClass: 'text-[var(--ag-text-secondary)]',
      };
    }
    return {
      label: t('orchCard.statusPartial'),
      dotClass: 'bg-[var(--ag-text-muted)]',
      textClass: 'text-[var(--ag-text-secondary)]',
    };
  }
  return {
    label: t('orchCard.statusMissing'),
    dotClass: 'bg-red-500/80',
    textClass: 'text-[var(--ag-text-muted)]',
  };
}

function formatPartStatus(status: McpClientConfigStatus | null, t: SettingsTranslateFn): string {
  if (status === null) return t('orchCard.partUnsupported');
  if (status === 'configured') return t('common.statusReady');
  if (status === 'outdated') return t('common.statusOutdated');
  return t('orchCard.statusMissing');
}

function buildClientTooltip(
  client: OrchestrationClientCoverage,
  hasCli: boolean,
  t: SettingsTranslateFn
): string {
  const parts: string[] = [client.label];
  if (client.supportsMcp) parts.push(`MCP: ${formatPartStatus(client.mcpStatus, t)}`);
  if (client.supportsHook) parts.push(`Hook: ${formatPartStatus(client.hookStatus, t)}`);
  if (hasCli) parts.push(t('orchCard.tooltipCliReady'));
  if (client.overallStatus !== 'ready') {
    parts.push(t('orchCard.tooltipClickInstall'));
  } else {
    parts.push(t('orchCard.tooltipClickDetails'));
  }
  return parts.join(' · ');
}

function getSummaryPill(
  coverage: OrchestrationCoverageSummary | null,
  t: SettingsTranslateFn
): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  if (!coverage) {
    return {
      label: t('orchCard.summaryChecking'),
      dotClass: 'bg-[var(--ag-text-muted)]',
      pillClass: 'bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]',
    };
  }
  if (coverage.overallStatus === 'ready') {
    return {
      label: t('orchCard.summaryInstalled'),
      dotClass: 'bg-emerald-500',
      pillClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    };
  }
  if (coverage.overallStatus === 'partial') {
    return {
      label: t('orchCard.statusPartial'),
      dotClass: 'bg-[var(--ag-text-secondary)]',
      pillClass: 'bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]',
    };
  }
  if (coverage.overallStatus === 'missing') {
    return {
      label: t('orchCard.summaryMissing'),
      dotClass: 'bg-[var(--ag-text-muted)]',
      pillClass: 'bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]',
    };
  }
  return {
    label: t('orchCard.summaryNoneDetected'),
    dotClass: 'bg-[var(--ag-text-muted)]',
    pillClass: 'bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]',
  };
}

export const OrchestrationCenterCard: React.FC<OrchestrationCenterCardProps> = ({
  activeRoomId,
  storageInfo,
  resolvedDark = false,
  onStorageInfoChange,
  onNotify,
}) => {
  const { t, locale } = useT(settingsMessages);
  const [coverage, setCoverage] = useState<OrchestrationCoverageSummary | null>(null);
  const [leadKit, setLeadKit] = useState<NativeLeadKit | null>(null);
  const [discoveredAgents, setDiscoveredAgents] = useState<DiscoveredAgent[]>([]);
  const [checking, setChecking] = useState(false);
  const [installingAll, setInstallingAll] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showUndetected, setShowUndetected] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [lastInstallNotice, setLastInstallNotice] = useState<{
    tone: 'success' | 'error';
    text: string;
    failures?: OrchestrationInstallItemResult[];
  } | null>(null);
  const lastExternalStatusRef = useRef(
    `${storageInfo.codexStatus}:${storageInfo.antigravityStatus}`
  );
  const lastLocaleRef = useRef(locale);

  const refreshCoverage = useCallback(
    async (options?: { silent?: boolean; rescanCli?: boolean }) => {
      setChecking(true);
      try {
        const [covRes, discRes] = await Promise.all([
          window.ukihashi.getOrchestrationCoverage(activeRoomId),
          options?.rescanCli !== false
            ? window.ukihashi.discoverAgents().catch(() => null)
            : Promise.resolve(null),
        ]);
        setCoverage(covRes.coverage);
        setLeadKit(covRes.leadKit);
        lastExternalStatusRef.current = `${covRes.storageInfo.codexStatus}:${covRes.storageInfo.antigravityStatus}`;
        onStorageInfoChange(covRes.storageInfo);
        if (discRes) {
          setDiscoveredAgents(discRes);
        }
        if (!options?.silent) {
          onNotify?.(
            covRes.coverage.detectedCount > 0
              ? t('orchCard.checkDoneReady', {
                  ready: covRes.coverage.readyCount,
                  detected: covRes.coverage.detectedCount,
                })
              : t('orchCard.checkDoneNone'),
            'info'
          );
        }
      } catch (err) {
        if (!options?.silent) {
          onNotify?.(t('orchCard.checkFailed', { error: (err as Error).message }), 'error');
        }
      } finally {
        setChecking(false);
      }
    },
    [activeRoomId, onNotify, onStorageInfoChange, t]
  );

  useEffect(() => {
    void refreshCoverage({ silent: true, rescanCli: true });
  }, [activeRoomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep coverage fresh if storageInfo is updated from outside (e.g. MCP tab).
  useEffect(() => {
    const key = `${storageInfo.codexStatus}:${storageInfo.antigravityStatus}`;
    if (key === lastExternalStatusRef.current) return;
    lastExternalStatusRef.current = key;
    void refreshCoverage({ silent: true, rescanCli: false });
  }, [storageInfo.codexStatus, storageInfo.antigravityStatus, refreshCoverage]);

  // Refresh localized lead kit prompts immediately when the UI language changes.
  useEffect(() => {
    if (locale === lastLocaleRef.current) return;
    lastLocaleRef.current = locale;
    void refreshCoverage({ silent: true, rescanCli: false });
  }, [locale, refreshCoverage]);

  const cliAvailableIds = useMemo(() => {
    const ids = new Set<string>();
    for (const a of discoveredAgents) {
      if (a.installed || a.acpAvailable) {
        ids.add(a.id);
        if (a.capabilities.hookClientId) {
          ids.add(a.capabilities.hookClientId);
        }
      }
    }
    return ids;
  }, [discoveredAgents]);

  const detectedClients = useMemo(
    () => (coverage?.clients ?? []).filter((c) => c.detected),
    [coverage]
  );
  const undetectedClients = useMemo(
    () => (coverage?.clients ?? []).filter((c) => !c.detected),
    [coverage]
  );
  const detailRows = useMemo(() => {
    if (!coverage) return [];
    if (showUndetected || detectedClients.length === 0) {
      return coverage.clients;
    }
    return detectedClients;
  }, [coverage, detectedClients, showUndetected]);

  const handleInstallAll = async (force = false) => {
    setInstallingAll(true);
    setLastInstallNotice(null);
    try {
      const res = await window.ukihashi.installOrchestration({
        roomId: activeRoomId,
        force,
      });
      setCoverage(res.coverage);
      if (res.leadKit !== undefined) setLeadKit(res.leadKit);
      lastExternalStatusRef.current = `${res.storageInfo.codexStatus}:${res.storageInfo.antigravityStatus}`;
      onStorageInfoChange(res.storageInfo);

      const failures = res.results.filter((r) => !r.ok);
      if (failures.length > 0) {
        setLastInstallNotice({
          tone: 'error',
          text: res.message,
          failures,
        });
        onNotify?.(res.message, 'error');
      } else if (res.installedCount > 0) {
        setLastInstallNotice({
          tone: 'success',
          text: t('orchCard.installRestartHint', { message: res.message }),
        });
        onNotify?.(res.message, 'success');
      } else {
        onNotify?.(res.message, 'info');
      }
    } catch (err) {
      const msg = (err as Error).message;
      setLastInstallNotice({ tone: 'error', text: msg });
      onNotify?.(t('orchCard.installFailed', { error: msg }), 'error');
    } finally {
      setInstallingAll(false);
    }
  };

  const handleInstallSingle = async (
    clientId: string,
    opts?: { includeMcp?: boolean; includeHook?: boolean; force?: boolean; key?: string }
  ) => {
    const key = opts?.key ?? `client:${clientId}`;
    setBusyKey(key);
    setLastInstallNotice(null);
    try {
      const res = await window.ukihashi.installOrchestration({
        clientIds: [clientId],
        roomId: activeRoomId,
        includeMcp: opts?.includeMcp,
        includeHook: opts?.includeHook,
        force: opts?.force,
      });
      setCoverage(res.coverage);
      if (res.leadKit !== undefined) setLeadKit(res.leadKit);
      lastExternalStatusRef.current = `${res.storageInfo.codexStatus}:${res.storageInfo.antigravityStatus}`;
      onStorageInfoChange(res.storageInfo);

      const failures = res.results.filter((r) => !r.ok);
      if (failures.length > 0) {
        setLastInstallNotice({
          tone: 'error',
          text: res.message,
          failures,
        });
        onNotify?.(res.message, 'error');
      } else {
        if (res.installedCount > 0) {
          setLastInstallNotice({
            tone: 'success',
            text: t('orchCard.installRestartHint', { message: res.message }),
          });
        }
        onNotify?.(res.message, 'success');
      }
    } catch (err) {
      const msg = (err as Error).message;
      setLastInstallNotice({ tone: 'error', text: msg });
      onNotify?.(t('orchCard.installFailed', { error: msg }), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUninstallHook = async (clientId: string, label: string) => {
    const key = `hook-rm:${clientId}`;
    setBusyKey(key);
    setLastInstallNotice(null);
    try {
      const res = await window.ukihashi.uninstallHookClient(clientId);
      onStorageInfoChange(res.storageInfo);
      await refreshCoverage({ silent: true, rescanCli: false });
      onNotify?.(
        res.ok ? t('orchCard.hookRemoved', { label }) : res.message,
        res.ok ? 'info' : 'error'
      );
    } catch (err) {
      onNotify?.(t('orchCard.removeFailed', { error: (err as Error).message }), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleInstallRuleFile = async (targetFile: 'AGENTS.md' | 'CLAUDE.md') => {
    if (!activeRoomId) return;
    const key = `rule:${targetFile}`;
    setBusyKey(key);
    try {
      const res = await window.ukihashi.installLeadRules(activeRoomId, targetFile);
      setLeadKit(res.kit);
      onNotify?.(res.message, 'success');
    } catch (err) {
      onNotify?.((err as Error).message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const summaryPill = getSummaryPill(coverage, t);
  const needsActionCount = coverage?.needsActionCount ?? 0;
  const repoBaseName = leadKit?.repoPath
    ? leadKit.repoPath.split(/[/\\]/).filter(Boolean).pop() || leadKit.repoPath
    : null;

  return (
    <div className="divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)] text-xs">
      {/* 1. Header & Primary Actions */}
      <div className="py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-[var(--ag-text)]">
                {t('orchCard.kitTitle')}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                  coverage?.overallStatus === 'ready'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-[var(--ag-text-muted)]'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${summaryPill.dotClass}`} />
                {summaryPill.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
              {t('orchCard.kitSubtitle')}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {coverage && needsActionCount > 0 ? (
                <button
                  type="button"
                  disabled={installingAll || checking}
                  onClick={() => void handleInstallAll(false)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-50"
                >
                  {installingAll ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {installingAll
                    ? t('orchCard.installing')
                    : coverage.overallStatus === 'missing'
                      ? t('orchCard.installAll')
                      : t('orchCard.installMissing', { count: needsActionCount })}
                </button>
              ) : coverage?.overallStatus === 'ready' ? (
                <button
                  type="button"
                  disabled={installingAll || checking}
                  onClick={() => void handleInstallAll(true)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 text-xs font-medium text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)] disabled:opacity-50"
                >
                  {installingAll ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  )}
                  {installingAll ? t('orchCard.syncing') : t('orchCard.resync')}
                </button>
              ) : coverage?.overallStatus === 'none_detected' ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowDetails(true);
                    setShowUndetected(true);
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--ag-primary-bg)] px-3 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90"
                >
                  {t('orchCard.selectClients')}
                </button>
              ) : null}

              <button
                type="button"
                disabled={checking || installingAll}
                onClick={() => void refreshCoverage({ silent: false, rescanCli: true })}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                {t('orchCard.recheck')}
              </button>
            </div>
          </div>
        </div>

        {lastInstallNotice && (
          <div
            className={`mt-3.5 rounded-xl px-3 py-2 text-[11px] ${
              lastInstallNotice.tone === 'error'
                ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              {lastInstallNotice.tone === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Check className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{lastInstallNotice.text}</span>
            </div>
            {lastInstallNotice.failures && lastInstallNotice.failures.length > 0 && (
              <ul className="mt-1 space-y-0.5 pl-5 opacity-90">
                {lastInstallNotice.failures.map((f) => (
                  <li key={f.clientId}>
                    {t('orchCard.failureItem', {
                      label: f.label,
                      reason: (f.mcp && !f.mcp.ok ? f.mcp.message : f.hook?.message) ?? '',
                    })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* 2. Client Config Coverage + Expandable Matrix */}
      <div className="py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium text-[var(--ag-text)]">
              {t('orchCard.coverageTitle')}
            </span>
            {coverage && coverage.detectedCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
                {t('orchCard.coverageReadyCount', {
                  ready: coverage.readyCount,
                  detected: coverage.detectedCount,
                })}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            {showDetails ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            {showDetails ? t('orchCard.hideDetails') : t('orchCard.showDetails')}
          </button>
        </div>

        {coverage && detectedClients.length > 0 ? (
          <>
            {needsActionCount > 0 && (
              <p className="mt-1 text-[11px] text-[var(--ag-text-muted)]">
                {t('orchCard.clickToInstallHint')}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {detectedClients.map((client) => {
                const status = getClientShortStatus(client, t);
                const hasCli = cliAvailableIds.has(client.id);
                const isBusy = busyKey === `client:${client.id}` || installingAll;
                const isReady = client.overallStatus === 'ready';
                return (
                  <button
                    key={client.id}
                    type="button"
                    disabled={isBusy}
                    title={buildClientTooltip(client, hasCli, t)}
                    onClick={() => {
                      if (isReady) {
                        setShowDetails(true);
                      } else {
                        void handleInstallSingle(client.id);
                      }
                    }}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition disabled:opacity-60 ${
                      isReady
                        ? 'border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                        : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text)] hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    {isBusy && busyKey === `client:${client.id}` ? (
                      <RefreshCw className="h-3 w-3 animate-spin text-[var(--ag-text-muted)]" />
                    ) : (
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dotClass}`} />
                    )}
                    <AgentAvatar
                      id={client.id}
                      name={client.label}
                      size={16}
                      dark={resolvedDark}
                    />
                    <span className="font-medium">{client.label}</span>
                    <span className={`text-[10px] font-medium ${status.textClass}`}>
                      {status.label}
                    </span>
                    {hasCli && (
                      <span className="rounded bg-[var(--ag-surface)] px-1 py-px font-mono text-[9.5px] text-[var(--ag-text-muted)]">
                        CLI
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        ) : coverage ? (
          <p className="mt-1.5 text-[11px] text-[var(--ag-text-muted)]">
            {t('orchCard.noDetectedHint')}
          </p>
        ) : null}

        {showDetails && coverage && (
          <div className="mt-4 border-t border-[var(--ag-border)] pt-2">
            <div className="grid grid-cols-[minmax(0,1fr)_96px_124px_72px] items-center gap-2 px-1 py-1.5 text-[10px] font-medium text-[var(--ag-text-muted)]">
              <span>{t('orchCard.colClient')}</span>
              <span>{t('orchCard.colMcp')}</span>
              <span>{t('orchCard.colHook')}</span>
              <span className="text-right">{t('orchCard.colAction')}</span>
            </div>

            <div className="divide-y divide-[var(--ag-border)]">
              {detailRows.map((client) => {
                const hasCli = cliAvailableIds.has(client.id);
                const mcpBusy = busyKey === `mcp:${client.id}`;
                const hookBusy =
                  busyKey === `hook:${client.id}` || busyKey === `hook-rm:${client.id}`;
                const rowBusy = busyKey === `client:${client.id}` || installingAll;
                return (
                  <div
                    key={client.id}
                    className="grid grid-cols-[minmax(0,1fr)_96px_124px_72px] items-center gap-2 rounded-md px-1 py-2 transition hover:bg-[var(--ag-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AgentAvatar
                        id={client.id}
                        name={client.label}
                        size={18}
                        dark={resolvedDark}
                        dimmed={!client.detected}
                      />
                      <span className="truncate font-medium text-[var(--ag-text)]">
                        {client.label}
                      </span>
                      {hasCli && (
                        <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1 py-px font-mono text-[9.5px] text-[var(--ag-text-muted)]">
                          CLI
                        </span>
                      )}
                      {!client.detected && (
                        <span className="shrink-0 text-[10px] text-[var(--ag-text-muted)]">
                          {t('orchCard.undetectedBadge')}
                        </span>
                      )}
                    </div>

                    {/* MCP cell */}
                    <div className="flex items-center gap-1.5">
                      {client.supportsMcp ? (
                        client.mcpStatus === 'configured' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {t('common.statusReady')}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={mcpBusy || rowBusy}
                            title={client.mcpConfigPath ?? undefined}
                            onClick={() =>
                              void handleInstallSingle(client.id, {
                                includeMcp: true,
                                includeHook: false,
                                key: `mcp:${client.id}`,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)] disabled:opacity-50"
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                client.mcpStatus === 'outdated'
                                  ? 'bg-[var(--ag-text-secondary)]'
                                  : 'bg-[var(--ag-text-muted)]'
                              }`}
                            />
                            {mcpBusy
                              ? '…'
                              : client.mcpStatus === 'outdated'
                                ? t('orchCard.actionUpgrade')
                                : t('orchCard.actionInstall')}
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] text-[var(--ag-text-muted)]">—</span>
                      )}
                    </div>

                    {/* Hook cell */}
                    <div className="flex items-center gap-1.5">
                      {client.supportsHook ? (
                        client.hookStatus === 'configured' ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {t('orchCard.hookEnabled')}
                            </span>
                            <button
                              type="button"
                              disabled={hookBusy || rowBusy}
                              onClick={() => void handleUninstallHook(client.id, client.label)}
                              className="rounded px-1 py-px text-[10px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-elevated)] hover:text-red-500 disabled:opacity-50"
                            >
                              {hookBusy ? '…' : t('orchCard.actionRemove')}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={hookBusy || rowBusy}
                            title={client.hookConfigPath ?? undefined}
                            onClick={() =>
                              void handleInstallSingle(client.id, {
                                includeMcp: false,
                                includeHook: true,
                                key: `hook:${client.id}`,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-elevated)] hover:text-[var(--ag-text)] disabled:opacity-50"
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                client.hookStatus === 'outdated'
                                  ? 'bg-[var(--ag-text-secondary)]'
                                  : 'bg-[var(--ag-text-muted)]'
                              }`}
                            />
                            {hookBusy
                              ? '…'
                              : client.hookStatus === 'outdated'
                                ? t('orchCard.actionUpdate')
                                : t('orchCard.actionEnable')}
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] text-[var(--ag-text-muted)]">—</span>
                      )}
                    </div>

                    {/* Row quick action */}
                    <div className="text-right">
                      {client.overallStatus === 'ready' ? (
                        <span className="text-[10px] text-[var(--ag-text-muted)]">
                          {t('orchCard.actionDone')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => void handleInstallSingle(client.id)}
                          className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-elevated)] disabled:opacity-50"
                        >
                          {busyKey === `client:${client.id}`
                            ? '…'
                            : client.overallStatus === 'partial'
                              ? t('orchCard.actionFix')
                              : client.overallStatus === 'outdated'
                                ? t('orchCard.actionUpgrade')
                                : t('orchCard.actionInstall')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {undetectedClients.length > 0 && detectedClients.length > 0 && (
              <div className="mt-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowUndetected((v) => !v)}
                  className="text-[11px] font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                >
                  {showUndetected
                    ? t('orchCard.onlyDetected')
                    : t('orchCard.showUndetected', { count: undetectedClients.length })}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Room Lead Rules */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-[var(--ag-text)]">
            {t('orchCard.leadRulesTitle')}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[var(--ag-text-secondary)]">
            {repoBaseName ? (
              <>
                <span className="font-mono text-[var(--ag-text)]">{repoBaseName}</span>
                <span>{t('orchCard.leadRulesRepoSuffix')}</span>
              </>
            ) : activeRoomId ? (
              t('orchCard.leadRulesNoRepo')
            ) : (
              t('orchCard.leadRulesNoRoom')
            )}
          </div>
        </div>

        {leadKit?.repoPath && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['AGENTS.md', 'CLAUDE.md'] as const).map((file) => {
              const installed =
                file === 'AGENTS.md' ? leadKit.agentsMdInstalled : leadKit.claudeMdInstalled;
              const isBusy = busyKey === `rule:${file}`;
              return (
                <button
                  key={file}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleInstallRuleFile(file)}
                  title={
                    installed
                      ? t('orchCard.updateFileTitle', { file })
                      : t('orchCard.writeFileTitle', { file })
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 font-mono text-[11px] font-medium text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)] disabled:opacity-50"
                >
                  {isBusy ? (
                    <RefreshCw className="h-3 w-3 animate-spin" />
                  ) : installed ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Download className="h-3 w-3 text-[var(--ag-text-muted)]" />
                  )}
                  {file}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(leadKit.quickPrompt);
                setCopiedPrompt(true);
                setTimeout(() => setCopiedPrompt(false), 1600);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {copiedPrompt ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedPrompt ? t('common.copied') : t('common.copyPrompt')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
