import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import type {
  AgentProfile,
  AgentMcpTelemetry,
  McpConnectionTestResult,
  StorageInfo,
} from '../../shared/types';
import { useT } from '../i18n';
import { modalsMessages } from '../i18n/messages/modals';
import { AgentAvatar } from './AgentAvatar';
import { TahoeButton } from './TahoePrimitives';

export function LocalConnectionSettings({
  roomId,
  agents,
  mcpTelemetry,
  storageInfo,
  resolvedDark,
  onStorageInfoChange,
  onNotify,
}: {
  roomId: string | null;
  agents: AgentProfile[];
  mcpTelemetry: AgentMcpTelemetry[];
  storageInfo: StorageInfo;
  resolvedDark: boolean;
  onStorageInfoChange?: (info: StorageInfo) => void;
  onNotify?: (text: string, tone: 'success' | 'error') => void;
}) {
  const { t } = useT(modalsMessages);
  const updateClient = async (
    operation: 'installMcpClient' | 'installHookClient' | 'uninstallHookClient',
    id: string
  ) => {
    try {
      const result = await window.ukihashi[operation](id);
      onStorageInfoChange?.(result.storageInfo);
      onNotify?.(result.message, result.ok ? 'success' : 'error');
    } catch (err) {
      onNotify?.(String(err), 'error');
    }
  };
  const onPingMcpAgent = async (agentId: string) => {
    if (!roomId) return;
    const result = await window.ukihashi.pingMcpAgent(roomId, agentId);
    onNotify?.(result.message, result.ok ? 'success' : 'error');
  };
  const [installing, setInstalling] = useState<string | null>(null);
  const [showAllMcpClients, setShowAllMcpClients] = useState(false);
  const [hookBusyId, setHookBusyId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<McpConnectionTestResult | null>(null);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const allMcpClients = storageInfo.mcpClients ?? [];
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
    } catch (err) {
      onNotify?.(String(err), 'error');
    } finally {
      setTesting(false);
    }
  };

  useEffect(() => {
    void runSelfTest();
  }, [roomId, storageInfo]);

  const liveTelemetry = mcpTelemetry.filter((entry) => entry.roomId === roomId);
  const clientSetupSection = (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
          {t('mcpClientSetupConfigured')}
        </span>
        {hiddenMcpCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAllMcpClients((v) => !v)}
            className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
          >
            {showAllMcpClients
              ? t('mcpShowInstalledOnly')
              : t('mcpExpandAll', { count: sortedMcpClients.length })}
          </button>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,236px),1fr))] gap-2">
        {visibleMcpClients.map((client) => {
          const badge =
            client.status === 'configured'
              ? 'mcpStatusConfigured'
              : client.status === 'outdated'
                ? 'mcpStatusOutdated'
                : 'mcpStatusMissing';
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
                            ? 'bg-[var(--ag-text-secondary)]'
                            : client.detected
                              ? 'bg-[var(--ag-text-muted)]'
                              : 'bg-[var(--ag-border-strong)]'
                      }`}
                    />
                    <span className="truncate">{t(badge)}</span>
                  </div>
                </div>
              </div>
              <TahoeButton
                variant={client.status === 'configured' ? 'ghost' : 'tertiary'}
                size="compact"
                loading={installing === client.id}
                disabled={installing !== null && installing !== client.id}
                onClick={async () => {
                  setInstalling(client.id);
                  try {
                    await updateClient('installMcpClient', client.id);
                  } finally {
                    setInstalling(null);
                  }
                }}
                className="!h-7 !px-2.5 !text-[11px]"
              >
                {installing === client.id
                  ? t('mcpActionWriting')
                  : client.status === 'outdated'
                    ? t('mcpActionUpgrade')
                    : client.status === 'configured'
                      ? t('mcpActionReconfigure')
                      : t('mcpActionConfigure')}
              </TahoeButton>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="mt-3 space-y-4 text-xs">
      {clientSetupSection}
      {/* Native Lifecycle Hook Probes (Extensible multi-client registry) */}
      {storageInfo?.hookClients && storageInfo.hookClients.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-medium text-[var(--ag-text-secondary)]">
              {t('mcpHookTitle')}
            </span>
            <span className="text-[10px] text-[var(--ag-text-muted)]">{t('mcpHookDesc')}</span>
          </div>
          <div className="grid max-h-[180px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
            {storageInfo.hookClients.map((client) => {
              const enabled = client.status === 'configured';
              return (
                <div
                  key={client.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        enabled
                          ? 'bg-emerald-500'
                          : client.status === 'outdated'
                            ? 'bg-[var(--ag-text-secondary)]'
                            : 'bg-[var(--ag-text-muted)]'
                      }`}
                    />
                    <span className="truncate font-medium text-[var(--ag-text)]">{client.label}</span>
                  </span>
                  <TahoeButton
                    variant="ghost"
                    size="compact"
                    loading={hookBusyId === client.id}
                    onClick={async () => {
                      setHookBusyId(client.id);
                      try {
                        await updateClient(
                          enabled ? 'uninstallHookClient' : 'installHookClient',
                          client.id
                        );
                      } finally {
                        setHookBusyId(null);
                      }
                    }}
                    className="!h-6 !rounded-md !px-2 !text-[10.5px]"
                  >
                    {enabled
                      ? t('mcpHookRemove')
                      : client.status === 'outdated'
                        ? t('mcpHookUpdate')
                        : t('mcpHookEnable')}
                  </TahoeButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {testResult && (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {testResult.checks.map((c) => (
            <div key={c.id} className="flex items-start gap-1.5 text-[11px]">
              {c.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
              )}
              <div className="min-w-0">
                <div className="font-medium text-[var(--ag-text)]">{c.label}</div>
                <div className="truncate text-[10px] text-[var(--ag-text-muted)]" title={c.detail}>
                  {c.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-xl bg-[var(--ag-subtle)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-[var(--ag-text)]">
              <Activity
                className={`h-3.5 w-3.5 ${
                  testResult?.ok === false ? 'text-red-500' : 'text-emerald-500'
                }`}
              />
              {testResult
                ? testResult.ok
                  ? t('mcpBridgeOnline', { ms: testResult.latencyMs })
                  : t('mcpBridgeError')
                : t('mcpBridgeChecking')}
            </span>
          </div>
          <TahoeButton
            variant="ghost"
            size="compact"
            loading={testing}
            leadingIcon={<RefreshCw className="h-3 w-3" />}
            onClick={() => void runSelfTest()}
            className="!h-6 !rounded-md !px-2 !text-[11px]"
          >
            {t('mcpRetest')}
          </TahoeButton>
        </div>

        {liveTelemetry.length > 0 && (
          <div className="mt-2 space-y-1 border-t border-[var(--ag-border)] pt-2">
            {liveTelemetry.map((entry) => {
              const matchedAgent = agents.find(
                (a) => a.name.toLowerCase() === entry.agentName.toLowerCase()
              );
              return (
                <div
                  key={`${entry.roomId}:${entry.agentName}`}
                  className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        entry.isWaiting ? 'bg-emerald-500' : 'bg-[var(--ag-text-muted)]'
                      }`}
                    />
                    <span className="truncate font-medium text-[var(--ag-text)]">{entry.agentName}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        entry.isLatestBridge
                          ? 'text-[var(--ag-text-muted)]'
                          : 'text-[var(--ag-text-secondary)]'
                      }`}
                    >
                      {entry.isLatestBridge ? `v${entry.bridgeVersion}` : t('mcpBridgeLegacy')}
                    </span>
                    <span className="text-[10px] text-[var(--ag-text-muted)]">
                      {entry.isWaiting ? t('mcpTelemetryWaiting') : t('mcpTelemetryIdle')}
                    </span>
                  </div>
                  {matchedAgent && roomId && entry.isWaiting && (
                    <TahoeButton
                      variant="ghost"
                      size="compact"
                      loading={pingingId === matchedAgent.id}
                      onClick={async () => {
                        setPingingId(matchedAgent.id);
                        try {
                          await onPingMcpAgent(matchedAgent.id);
                          void runSelfTest();
                        } finally {
                          setPingingId(null);
                        }
                      }}
                      className="!h-6 !rounded-md !px-2 !text-[11px] hover:!text-emerald-500"
                    >
                      {pingingId === matchedAgent.id ? t('mcpPingSending') : t('mcpPingTest')}
                    </TahoeButton>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
