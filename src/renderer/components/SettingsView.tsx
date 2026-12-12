import { LocalConnectionSettings } from './LocalConnectionSettings';
import { modalsMessages } from '../i18n/messages/modals';
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  Keyboard,
  Monitor,
  Moon,
  Plus,
  RotateCw,
  Shield,
  Sliders,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  CollaborationMode,
  DetectedCli,
  DiscoveredAgent,
  AgentMcpTelemetry,
  AgentProfile,
  FontSizePreference,
  McpConnectionBundle,
  PeerStrategy,
  PolicyConfig,
  RemoteBridgeStatus,
  SendShortcut,
  StorageInfo,
  ThemePreference,
} from '../../shared/types';
import {
  LANGUAGE_AUTONYMS,
  SUPPORTED_LOCALES,
  useT,
  type LanguagePreference,
} from '../i18n';
import { settingsMessages } from '../i18n/messages/settings';
import { useImeGuard } from '../utils/ime';
import { McpPairingCard } from './McpPairingCard';
import { ProviderSettingsSection } from './ProviderSettingsSection';

type SettingsMessageKey = keyof typeof settingsMessages;

export type SettingsCategory =
  | 'general'
  | 'providers'
  | 'collaboration'
  | 'remote'
  // Legacy aliases kept for backwards compatibility
  | 'models'
  | 'agents'
  | 'orchestration'
  | 'mcp'
  | 'guardrails'
  | 'data';

type ActiveSettingsTab = 'general' | 'providers' | 'collaboration' | 'remote';

function normalizeSettingsTab(cat?: SettingsCategory): ActiveSettingsTab {
  if (!cat || cat === 'general') return 'general';
  if (cat === 'providers' || cat === 'agents' || cat === 'models') return 'providers';
  if (cat === 'collaboration' || cat === 'orchestration' || cat === 'guardrails') {
    return 'collaboration';
  }
  return 'remote';
}

interface SettingsViewProps {
  agents: AgentProfile[];
  mcpTelemetry: AgentMcpTelemetry[];
  appSettings: AppSettings;
  policy: PolicyConfig;
  detectedClis: DetectedCli[];
  discoveredAgents?: DiscoveredAgent[];
  storageInfo: StorageInfo;
  remoteStatus: RemoteBridgeStatus;
  activeRoomId: string | null;
  initialCategory?: SettingsCategory;
  resolvedDark?: boolean;
  onStorageInfoChange?: (next: StorageInfo) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onUpdateAppSettings: (next: AppSettings) => Promise<void>;
  onUpdatePolicy: (next: PolicyConfig) => Promise<void>;
  onRescanClis: () => Promise<void>;
  onInstallCodexMcp: () => Promise<void>;
  onInstallAntigravityMcp: () => Promise<void>;
  onRotateRemoteToken: () => Promise<void>;
  onOpenDataDir: () => Promise<void>;
  onClose: () => void;
}

const CATEGORIES: Array<{
  id: ActiveSettingsTab;
  labelKey: SettingsMessageKey;
  descKey: SettingsMessageKey;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'general', labelKey: 'nav.general.label', descKey: 'nav.general.desc', icon: Sliders },
  { id: 'providers', labelKey: 'nav.agents.label', descKey: 'nav.agents.desc', icon: Bot },
  {
    id: 'collaboration',
    labelKey: 'nav.orchestration.label',
    descKey: 'nav.orchestration.desc',
    icon: Shield,
  },
  { id: 'remote', labelKey: 'nav.mcp.label', descKey: 'nav.mcp.desc', icon: Globe },
];

function CopyInline({ text, label }: { text: string; label?: string }) {
  const { t } = useT(settingsMessages);
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)]"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
      {copied ? t('common.copied') : (label ?? t('common.copy'))}
    </button>
  );
}

function SettingRow({
  title,
  description,
  htmlFor,
  children,
}: {
  title: string;
  description?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-3.5">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[13px] font-medium text-[var(--ag-text)]">
            {title}
          </label>
        ) : (
          <div className="text-[13px] font-medium text-[var(--ag-text)]">{title}</div>
        )}
        {description && (
          <div className="mt-0.5 text-xs text-[var(--ag-text-muted)]">{description}</div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SettingsSelect({
  id,
  value,
  onChange,
  className = 'w-[248px]',
  children,
}: {
  id?: string;
  value: string | number;
  onChange: (value: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full cursor-pointer appearance-none rounded-lg bg-[var(--ag-subtle)] pl-3 pr-8 text-xs font-medium text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
    </div>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-6 py-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[var(--ag-text)]">{title}</div>
        <div className="mt-0.5 text-xs text-[var(--ag-text-muted)]">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[var(--ag-primary-bg)]' : 'bg-[var(--ag-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full shadow-sm transition-transform ${
            checked
              ? 'translate-x-[18px] bg-[var(--ag-primary-text)]'
              : 'translate-x-0.5 bg-[var(--ag-canvas)]'
          }`}
        />
      </button>
    </label>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  appSettings,
  policy,
  detectedClis,
  discoveredAgents = [],
  storageInfo,
  remoteStatus,
  activeRoomId,
  agents,
  mcpTelemetry,
  initialCategory,
  resolvedDark = false,
  onStorageInfoChange,
  onNotify,
  onUpdateAppSettings,
  onUpdatePolicy,
  onRescanClis,
  onInstallCodexMcp,
  onInstallAntigravityMcp,
  onRotateRemoteToken,
  onOpenDataDir,
  onClose,
}) => {
  const { t, locale, preference, setPreference } = useT(settingsMessages);
  const selectedLanguage: LanguagePreference = appSettings.language ?? preference;
  const [category, setCategory] = useState<ActiveSettingsTab>(() =>
    normalizeSettingsTab(initialCategory)
  );
  const [mcpBundle, setMcpBundle] = useState<McpConnectionBundle | null>(null);
  const { t: connectionLabel } = useT(modalsMessages);
  const [showLocalConfig, setShowLocalConfig] = useState(initialCategory === 'mcp');
  const [showAdvancedCollab, setShowAdvancedCollab] = useState(false);
  const [showOptionalPairing, setShowOptionalPairing] = useState(false);
  const [showRemoteToken, setShowRemoteToken] = useState(false);
  const [safePrefixInput, setSafePrefixInput] = useState('');
  const [blockedPatternInput, setBlockedPatternInput] = useState('');
  const [savingTag, setSavingTag] = useState(false);
  const safePrefixIme = useImeGuard();
  const blockedPatternIme = useImeGuard();

  useEffect(() => {
    if (initialCategory) {
      setCategory(normalizeSettingsTab(initialCategory));
    }
  }, [initialCategory]);

  useEffect(() => {
    let cancelled = false;
    void window.ukihashi.getMcpBundle(activeRoomId).then((next) => {
      if (!cancelled) setMcpBundle(next);
    });
    return () => {
      cancelled = true;
    };
  }, [activeRoomId, remoteStatus.enabled, remoteStatus.token, remoteStatus.publicUrl, locale]);

  void detectedClis;

  const saveApp = async (next: AppSettings) => {
    setSavingTag(true);
    try {
      await onUpdateAppSettings(next);
    } finally {
      setTimeout(() => setSavingTag(false), 600);
    }
  };

  const savePol = async (next: PolicyConfig) => {
    setSavingTag(true);
    try {
      await onUpdatePolicy(next);
    } finally {
      setTimeout(() => setSavingTag(false), 600);
    }
  };

  const addSafePrefix = () => {
    const val = safePrefixInput.trim();
    if (!val) return;
    setSafePrefixInput('');
    void savePol({
      ...policy,
      safeCommandPrefixes: Array.from(new Set([...policy.safeCommandPrefixes, val])),
    });
  };

  const addBlockedPattern = () => {
    const val = blockedPatternInput.trim();
    if (!val) return;
    setBlockedPatternInput('');
    void savePol({
      ...policy,
      blockedPatterns: Array.from(new Set([...policy.blockedPatterns, val])),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 bg-[var(--ag-canvas)] text-[var(--ag-text)]">
      {/* Left Navigation Rail (Quiet macOS/Orca surface, ghost controls, single-line rows) */}
      <nav className="flex w-[224px] shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] p-3">
        <button
          type="button"
          onClick={onClose}
          className="mb-4 flex h-8 items-center justify-between rounded-md px-2 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('nav.back')}
          </span>
          <kbd className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">Esc</kbd>
        </button>

        <div className="mb-1.5 px-2 text-[11px] font-medium text-[var(--ag-text-muted)]">
          {t('nav.heading')}
        </div>

        <div className="flex-1 space-y-0.5">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                title={t(cat.descKey)}
                onClick={() => setCategory(cat.id)}
                className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition ${
                  active
                    ? 'bg-[var(--ag-active)] font-medium text-[var(--ag-text)]'
                    : 'font-normal text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[var(--ag-text)]' : 'text-[var(--ag-text-muted)]'
                  }`}
                />
                <span className="truncate">{t(cat.labelKey)}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-[var(--ag-border)] px-2 pt-2.5 text-[11px] text-[var(--ag-text-muted)]">
          <span>{t('nav.configStatus')}</span>
          <span className={savingTag ? 'text-[var(--ag-text)]' : 'text-emerald-500'}>
            {savingTag ? t('nav.saving') : t('nav.saved')}
          </span>
        </div>
      </nav>

      {/* Main Settings Content (Clean row-based layout, surface hierarchy over borders) */}
      <div className="flex-1 overflow-y-auto px-8 py-7">
        <div className="mx-auto max-w-2xl space-y-8">
          {/* 1. General & Appearance */}
          {category === 'general' && (
            <>
              <div className="pb-1">
                <h1 className="text-lg font-semibold tracking-tight">{t('general.title')}</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-muted)]">
                  {t('general.subtitle')}
                </p>
              </div>

              <section className="divide-y divide-[var(--ag-border)] border-y border-[var(--ag-border)]">
                <SettingRow title={t('general.theme')}>
                  <div
                    role="group"
                    aria-label={t('general.theme')}
                    className="grid w-[248px] grid-cols-3 rounded-lg bg-[var(--ag-subtle)] p-[3px]"
                  >
                    {(
                      [
                        { value: 'dark', label: t('general.themeDark'), icon: Moon },
                        { value: 'light', label: t('general.themeLight'), icon: Sun },
                        { value: 'system', label: t('general.themeSystem'), icon: Monitor },
                      ] as Array<{
                        value: ThemePreference;
                        label: string;
                        icon: React.FC<{ className?: string }>;
                      }>
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = appSettings.theme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void saveApp({ ...appSettings, theme: opt.value })}
                          className={`flex h-7 items-center justify-center gap-1.5 rounded-[6px] px-2 text-xs font-medium transition ${
                            active
                              ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45)]'
                              : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>

                <SettingRow
                  htmlFor="settings-language"
                  title={t('general.language')}
                  description={
                    selectedLanguage === 'system'
                      ? t('general.languageSystemActive', {
                          language: LANGUAGE_AUTONYMS[locale],
                        })
                      : undefined
                  }
                >
                  <SettingsSelect
                    id="settings-language"
                    value={selectedLanguage}
                    onChange={(val) => {
                      const next = val as LanguagePreference;
                      setPreference(next);
                      void saveApp({ ...appSettings, language: next });
                    }}
                  >
                    <option value="system">{t('general.languageSystem')}</option>
                    {SUPPORTED_LOCALES.map((loc) => (
                      <option key={loc} value={loc}>
                        {LANGUAGE_AUTONYMS[loc]}
                      </option>
                    ))}
                  </SettingsSelect>
                </SettingRow>

                <SettingRow htmlFor="settings-font-size" title={t('general.fontSize')}>
                  <SettingsSelect
                    id="settings-font-size"
                    value={appSettings.fontSize}
                    onChange={(val) =>
                      void saveApp({
                        ...appSettings,
                        fontSize: val as FontSizePreference,
                      })
                    }
                  >
                    <option value="compact">{t('general.fontCompact')}</option>
                    <option value="default">{t('general.fontDefault')}</option>
                    <option value="comfortable">{t('general.fontComfortable')}</option>
                  </SettingsSelect>
                </SettingRow>

                <SettingRow htmlFor="settings-send-shortcut" title={t('general.sendShortcut')}>
                  <SettingsSelect
                    id="settings-send-shortcut"
                    value={appSettings.sendShortcut}
                    onChange={(val) =>
                      void saveApp({
                        ...appSettings,
                        sendShortcut: val as SendShortcut,
                      })
                    }
                  >
                    <option value="enter">{t('general.shortcutEnter')}</option>
                    <option value="cmd_enter">{t('general.shortcutCmdEnter')}</option>
                  </SettingsSelect>
                </SettingRow>
              </section>

              <section>
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--ag-text-muted)]">
                  <Bell className="h-3.5 w-3.5" />
                  {t('general.notifications')}
                </div>
                <div className="divide-y divide-[var(--ag-border)] border-y border-[var(--ag-border)]">
                  <ToggleRow
                    title={t('general.notifyHighRiskTitle')}
                    description={t('general.notifyHighRiskDesc')}
                    checked={appSettings.notifyOnHighRiskApproval}
                    onChange={(val) =>
                      void saveApp({ ...appSettings, notifyOnHighRiskApproval: val })
                    }
                  />
                  <ToggleRow
                    title={t('general.notifyPauseTitle')}
                    description={t('general.notifyPauseDesc')}
                    checked={appSettings.notifyOnPause}
                    onChange={(val) => void saveApp({ ...appSettings, notifyOnPause: val })}
                  />
                </div>
              </section>
            </>
          )}

          {/* 2. Providers & Connections (Unified local tools + Model APIs + Custom Providers) */}
          {category === 'providers' && (
            <ProviderSettingsSection
              appSettings={appSettings}
              discoveredAgents={discoveredAgents}
              storageInfo={storageInfo}
              activeRoomId={activeRoomId}
              resolvedDark={resolvedDark}
              onSaveAppSettings={saveApp}
              onRescanClis={onRescanClis}
              onStorageInfoChange={onStorageInfoChange}
              onNotify={onNotify}
            />
          )}

          {/* 3. Collaboration Defaults & Safety Guardrails */}
          {category === 'collaboration' && (
            <>
              <div className="pb-1">
                <h1 className="text-lg font-semibold tracking-tight">{t('orch.title')}</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-muted)]">
                  {t('orch.subtitle')}
                </p>
              </div>

              {/* Room Defaults */}
              <section>
                <div className="mb-1 text-[11px] font-medium text-[var(--ag-text-muted)]">
                  {t('orch.defaultsHeading')}
                </div>
                <div className="divide-y divide-[var(--ag-border)] border-y border-[var(--ag-border)]">
                  <SettingRow htmlFor="settings-default-mode" title={t('orch.defaultModeLabel')}>
                    <SettingsSelect
                      id="settings-default-mode"
                      className="w-[220px]"
                      value={appSettings.defaultMode}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          defaultMode: val as CollaborationMode,
                        })
                      }
                    >
                      <option value="peer">{t('orch.modePeer')}</option>
                      <option value="coordinator">{t('orch.modeCoordinator')}</option>
                    </SettingsSelect>
                  </SettingRow>

                  <SettingRow
                    htmlFor="settings-peer-strategy"
                    title={t('orch.defaultPeerStrategyLabel')}
                  >
                    <SettingsSelect
                      id="settings-peer-strategy"
                      className="w-[220px]"
                      value={appSettings.defaultPeerStrategy}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          defaultPeerStrategy: val as PeerStrategy,
                        })
                      }
                    >
                      <option value="mention">{t('orch.peerMention')}</option>
                      <option value="round_robin">{t('orch.peerRoundRobin')}</option>
                      <option value="broadcast">{t('orch.peerBroadcast')}</option>
                    </SettingsSelect>
                  </SettingRow>

                  <SettingRow
                    htmlFor="settings-max-auto-turns"
                    title={t('orch.defaultMaxAutoTurnsLabel')}
                  >
                    <input
                      id="settings-max-auto-turns"
                      type="number"
                      min={0}
                      max={100}
                      value={appSettings.defaultMaxAutoTurns}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          defaultMaxAutoTurns: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="h-8 w-20 rounded-lg bg-[var(--ag-subtle)] px-3 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                    />
                  </SettingRow>

                  <SettingRow
                    htmlFor="settings-merge-strategy"
                    title={t('orch.defaultMergeStrategyLabel')}
                  >
                    <SettingsSelect
                      id="settings-merge-strategy"
                      className="w-[220px]"
                      value={appSettings.defaultMergeStrategy}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          defaultMergeStrategy: val as 'squash' | 'merge',
                        })
                      }
                    >
                      <option value="squash">{t('orch.mergeSquash')}</option>
                      <option value="merge">{t('orch.mergeNoFf')}</option>
                    </SettingsSelect>
                  </SettingRow>

                  <ToggleRow
                    title={t('orch.autoWorktreeTitle')}
                    description={t('orch.autoWorktreeDesc')}
                    checked={appSettings.autoCreateWorktrees}
                    onChange={(val) =>
                      void saveApp({ ...appSettings, autoCreateWorktrees: val })
                    }
                  />
                </div>
              </section>

              {/* Safety Guardrails */}
              <section className="space-y-4 border-t border-[var(--ag-border)] pt-6 text-xs">
                <div>
                  <h2 className="text-sm font-semibold">{t('guardrails.title')}</h2>
                  <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                    {t('guardrails.subtitlePrefix')}
                    <code>rm -rf</code>
                    {t('guardrails.subtitleSep')}
                    <code>git push --force</code>
                    {t('guardrails.subtitleSep')}
                    <code>DROP TABLE</code>
                    {t('guardrails.subtitleSuffix')}
                  </p>
                </div>

                <div className="divide-y divide-[var(--ag-border)] border-y border-[var(--ag-border)]">
                  <ToggleRow
                    title={t('guardrails.autoApproveLowTitle')}
                    description={t('guardrails.autoApproveLowDesc')}
                    checked={policy.autoApproveLow}
                    onChange={(val) => void savePol({ ...policy, autoApproveLow: val })}
                  />
                  <ToggleRow
                    title={t('guardrails.autoApproveMediumTitle')}
                    description={t('guardrails.autoApproveMediumDesc')}
                    checked={policy.autoApproveMedium}
                    onChange={(val) => void savePol({ ...policy, autoApproveMedium: val })}
                  />
                  <ToggleRow
                    title={t('guardrails.enforceBoundaryTitle')}
                    description={t('guardrails.enforceBoundaryDesc')}
                    checked={policy.enforceWorktreeBoundary}
                    onChange={(val) =>
                      void savePol({ ...policy, enforceWorktreeBoundary: val })
                    }
                  />

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <div className="text-[13px] font-medium">{t('guardrails.cmdTimeoutTitle')}</div>
                      <div className="mt-0.5 text-xs text-[var(--ag-text-secondary)]">
                        {t('guardrails.cmdTimeoutDesc')}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={Math.round(policy.commandTimeoutMs / 1000)}
                      onChange={(e) =>
                        void savePol({
                          ...policy,
                          commandTimeoutMs:
                            Math.min(600, Math.max(5, Number(e.target.value) || 60)) * 1000,
                        })
                      }
                      className="h-8 w-24 rounded-lg bg-[var(--ag-subtle)] px-3 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <div className="text-[13px] font-medium">
                        {t('guardrails.approvalTimeoutTitle')}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--ag-text-muted)]">
                        {t('guardrails.approvalTimeoutDesc')}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={Math.round((policy.approvalTimeoutMs ?? 0) / 1000)}
                      onChange={(e) => {
                        const sec = Number(e.target.value);
                        const clamped = Number.isFinite(sec) ? Math.min(3600, Math.max(0, sec)) : 600;
                        void savePol({
                          ...policy,
                          approvalTimeoutMs: clamped * 1000,
                        });
                      }}
                      className="h-8 w-24 rounded-lg bg-[var(--ag-subtle)] px-3 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 pt-1 md:grid-cols-2">
                  {/* Safe Prefixes */}
                  <div>
                    <div className="mb-2 font-semibold text-[var(--ag-text)]">
                      {t('guardrails.safePrefixesTitle')}
                    </div>
                    <div className="mb-3 flex gap-1.5">
                      <input
                        value={safePrefixInput}
                        {...safePrefixIme.compositionProps}
                        onChange={(e) => setSafePrefixInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (safePrefixIme.isImeEvent(e)) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addSafePrefix();
                          }
                        }}
                        placeholder={t('guardrails.safePrefixPlaceholder')}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={addSafePrefix}
                        className="rounded-lg bg-[var(--ag-primary-bg)] px-2.5 text-[var(--ag-primary-text)] hover:opacity-90"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                      {policy.safeCommandPrefixes.map((prefix) => (
                        <span
                          key={prefix}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--ag-text-secondary)]"
                        >
                          {prefix}
                          <button
                            type="button"
                            onClick={() =>
                              void savePol({
                                ...policy,
                                safeCommandPrefixes: policy.safeCommandPrefixes.filter(
                                  (p) => p !== prefix
                                ),
                              })
                            }
                            className="hover:text-red-500"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Custom Blocked Patterns */}
                  <div>
                    <div className="mb-2 font-semibold text-red-500">
                      {t('guardrails.blockedPatternsTitle')}
                    </div>
                    <div className="mb-3 flex gap-1.5">
                      <input
                        value={blockedPatternInput}
                        {...blockedPatternIme.compositionProps}
                        onChange={(e) => setBlockedPatternInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (blockedPatternIme.isImeEvent(e)) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addBlockedPattern();
                          }
                        }}
                        placeholder={t('guardrails.blockedPatternPlaceholder')}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={addBlockedPattern}
                        className="rounded-lg border border-red-500/35 px-2.5 text-red-500 hover:bg-red-500/10"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {policy.blockedPatterns.length === 0 ? (
                      <div className="py-4 text-[var(--ag-text-muted)]">
                        {t('guardrails.blockedPatternsEmpty')}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {policy.blockedPatterns.map((pat) => (
                          <div
                            key={pat}
                            className="flex items-center justify-between rounded-lg border border-red-500/25 px-2.5 py-1.5 font-mono text-[11px] text-red-500"
                          >
                            <span className="truncate">{pat}</span>
                            <button
                              type="button"
                              onClick={() =>
                                void savePol({
                                  ...policy,
                                  blockedPatterns: policy.blockedPatterns.filter((p) => p !== pat),
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Collapsible: Advanced runtime options */}
              <section className="border-t border-[var(--ag-border)] pt-4 text-xs">
                <button
                  type="button"
                  onClick={() => setShowAdvancedCollab((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)]"
                >
                  <span>{t('orch.advancedToggle')}</span>
                  {showAdvancedCollab ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>

                {showAdvancedCollab && (
                  <div className="mt-3 divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)]">
                    <div className="flex items-center justify-between gap-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--ag-text)]">
                          {t('orch.maxDepthTitle')}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--ag-text-secondary)]">
                          {t('orch.maxDepthDesc')}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={appSettings.orchestration?.maxDelegationDepth ?? 2}
                        onChange={(e) =>
                          void saveApp({
                            ...appSettings,
                            orchestration: {
                              ...appSettings.orchestration,
                              maxDelegationDepth: Math.min(6, Math.max(1, Number(e.target.value) || 2)),
                            },
                          })
                        }
                        className="h-8 w-20 rounded-lg bg-[var(--ag-subtle)] px-3 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                      />
                    </div>

                    <div className="py-1">
                      <ToggleRow
                        title={t('orch.autoCloseWorkersTitle')}
                        description={t('orch.autoCloseWorkersDesc', {
                          minutes: appSettings.orchestration?.workerAutoCloseMinutes ?? 2,
                        })}
                        checked={appSettings.orchestration?.autoCloseCompletedWorkers ?? true}
                        onChange={(val) =>
                          void saveApp({
                            ...appSettings,
                            orchestration: {
                              ...appSettings.orchestration,
                              autoCloseCompletedWorkers: val,
                            },
                          })
                        }
                      />
                      {(appSettings.orchestration?.autoCloseCompletedWorkers ?? true) && (
                        <div className="flex items-center justify-between gap-4 pb-3 pt-0.5 text-[11px] text-[var(--ag-text-muted)]">
                          <span>{t('orch.autoCloseMinutesLabel')}</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={appSettings.orchestration?.workerAutoCloseMinutes ?? 2}
                            onChange={(e) =>
                              void saveApp({
                                ...appSettings,
                                orchestration: {
                                  ...appSettings.orchestration,
                                  workerAutoCloseMinutes: Math.min(
                                    60,
                                    Math.max(1, Number(e.target.value) || 2)
                                  ),
                                },
                              })
                            }
                            className="h-7 w-20 rounded-lg bg-[var(--ag-subtle)] px-2.5 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                          />
                        </div>
                      )}
                    </div>

                    <ToggleRow
                      title={t('orch.allowCoordApproveTitle')}
                      description={t('orch.allowCoordApproveDesc')}
                      checked={appSettings.orchestration?.allowCoordinatorApprove ?? false}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          orchestration: {
                            ...appSettings.orchestration,
                            allowCoordinatorApprove: val,
                          },
                        })
                      }
                    />

                    <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--ag-text)]">
                          {t('orch.keepaliveTitle')}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--ag-text-muted)]">
                          {t('orch.keepaliveDesc')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={12}
                          title={t('orch.keepaliveCountTitle')}
                          value={appSettings.orchestration?.maxKeepaliveRenewals ?? 4}
                          onChange={(e) =>
                            void saveApp({
                              ...appSettings,
                              orchestration: {
                                ...appSettings.orchestration,
                                maxKeepaliveRenewals: Math.min(
                                  12,
                                  Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                                ),
                              },
                            })
                          }
                          className="h-8 w-16 rounded-lg bg-[var(--ag-subtle)] px-2 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                        />
                        <span className="text-[11px] text-[var(--ag-text-muted)]">
                          {t('orch.keepaliveUnit')}
                        </span>
                        <SettingsSelect
                          className="w-[104px]"
                          value={appSettings.orchestration?.maxKeepaliveWaitSec ?? 1200}
                          onChange={(val) =>
                            void saveApp({
                              ...appSettings,
                              orchestration: {
                                ...appSettings.orchestration,
                                maxKeepaliveWaitSec: Number(val) || 1200,
                              },
                            })
                          }
                        >
                          <option value={600}>{t('orch.minutesOption', { count: 10 })}</option>
                          <option value={1200}>{t('orch.minutesOption', { count: 20 })}</option>
                          <option value={1800}>{t('orch.minutesOption', { count: 30 })}</option>
                          <option value={3600}>{t('orch.minutesOption', { count: 60 })}</option>
                        </SettingsSelect>
                      </div>
                    </div>

                    <ToggleRow
                      title={t('orch.disconnectNotifyTitle')}
                      description={t('orch.disconnectNotifyDesc')}
                      checked={appSettings.orchestration?.notifyOnWorkerDisconnect ?? true}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          orchestration: {
                            ...appSettings.orchestration,
                            notifyOnWorkerDisconnect: val,
                          },
                        })
                      }
                    />

                    <ToggleRow
                      title={t('orch.mirrorNativeTitle')}
                      description={t('orch.mirrorNativeDesc')}
                      checked={appSettings.orchestration?.mirrorNativeLeadTranscript ?? true}
                      onChange={(val) =>
                        void saveApp({
                          ...appSettings,
                          orchestration: {
                            ...appSettings.orchestration,
                            mirrorNativeLeadTranscript: val,
                          },
                        })
                      }
                    />
                  </div>
                )}
              </section>
            </>
          )}

          {/* 5. Remote Bridge, Local Port & Data / About */}
          {category === 'remote' && (
            <>
              <div className="border-b border-[var(--ag-border)] pb-4">
                <h1 className="text-lg font-semibold tracking-tight">{t('mcp.title')}</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  {t('mcp.subtitle')}
                </p>
              </div>

              <section className="text-xs">
                <button type="button" aria-expanded={showLocalConfig} onClick={() => setShowLocalConfig(v => !v)}
                  className="flex w-full items-center gap-2 text-sm font-semibold">
                  <ChevronRight className={`h-4 w-4 transition-transform ${showLocalConfig ? 'rotate-90' : ''}`} />
                  {connectionLabel('mcpToggleDiagnostics')}
                </button>
                {showLocalConfig && (
                  <LocalConnectionSettings key={activeRoomId} roomId={activeRoomId} agents={agents}
                    mcpTelemetry={mcpTelemetry} storageInfo={storageInfo} resolvedDark={resolvedDark}
                    onStorageInfoChange={onStorageInfoChange} onNotify={onNotify} />
                )}
              </section>

              {/* Remote Bridge */}
              <section className="space-y-4 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Globe className="h-4 w-4 text-emerald-500" />
                      {t('mcp.remoteTitle')}
                    </div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      {t('mcp.remoteDescPrefix')}
                      <code>0.0.0.0:{remoteStatus.port}</code>
                      {t('mcp.remoteDescSuffix')}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      remoteStatus.enabled
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                        : 'border-[var(--ag-border)] text-[var(--ag-text-muted)]'
                    }`}
                  >
                    {remoteStatus.enabled
                      ? t('mcp.remoteOpen', { host: remoteStatus.bindHost })
                      : t('mcp.remoteLoopback')}
                  </span>
                </div>

                <div className="divide-y divide-[var(--ag-border)] border-y border-[var(--ag-border)]">
                  <ToggleRow
                    title={t('mcp.remoteEnableTitle')}
                    description={t('mcp.remoteEnableDesc')}
                    checked={appSettings.remoteBridge.enabled}
                    onChange={(val) =>
                      void saveApp({
                        ...appSettings,
                        remoteBridge: { ...appSettings.remoteBridge, enabled: val },
                      })
                    }
                  />
                  <ToggleRow
                    title={t('mcp.remoteBlockExecTitle')}
                    description={t('mcp.remoteBlockExecDesc')}
                    checked={!appSettings.remoteBridge.allowRemoteExec}
                    onChange={(blockExec) =>
                      void saveApp({
                        ...appSettings,
                        remoteBridge: { ...appSettings.remoteBridge, allowRemoteExec: !blockExec },
                      })
                    }
                  />
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">
                      {t('mcp.remoteTokenLabel')}
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        readOnly
                        type={showRemoteToken ? 'text' : 'password'}
                        value={remoteStatus.token}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        aria-label={showRemoteToken ? t('common.hideSecret') : t('common.showSecret')}
                        onClick={() => setShowRemoteToken((v) => !v)}
                        className="rounded-lg border border-[var(--ag-border)] px-2 py-1.5 text-[var(--ag-text-secondary)]"
                      >
                        {showRemoteToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <CopyInline text={remoteStatus.token} label={t('mcp.copyToken')} />
                      <button
                        type="button"
                        onClick={() => void onRotateRemoteToken()}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)]"
                      >
                        <RotateCw className="h-3 w-3" />
                        {t('mcp.rotateToken')}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">
                      {t('mcp.addressesLabel')}
                    </label>
                    <div className="space-y-1.5">
                      {remoteStatus.addresses.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[var(--ag-border)] p-2.5 text-[var(--ag-text-muted)]">
                          {t('mcp.noAddresses')}
                        </div>
                      ) : (
                        remoteStatus.addresses.map((addr) => (
                          <div
                            key={addr.url}
                            className="flex items-center justify-between rounded-lg border border-[var(--ag-border)] px-3 py-1.5"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  addr.kind === 'tailscale'
                                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                                    : 'border-[var(--ag-border)] text-[var(--ag-text-secondary)]'
                                }`}
                              >
                                {addr.label}
                              </span>
                              <code className="font-mono text-[11px]">{addr.url}</code>
                            </div>
                            <CopyInline text={addr.url} />
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">
                      {t('mcp.publicUrlLabel')}
                    </label>
                    <input
                      type="text"
                      value={appSettings.remoteBridge.publicUrl}
                      placeholder="https://your-tunnel.trycloudflare.com"
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          remoteBridge: { ...appSettings.remoteBridge, publicUrl: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[var(--ag-border-strong)]"
                    />
                  </div>
                </div>
              </section>

              {/* Local Service Port */}
              <section className="space-y-3 border-t border-[var(--ag-border)] pt-6 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-semibold">{t('mcp.localPortTitle')}</div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      {mcpBundle?.serverUrl
                        ? t('mcp.localPortDesc', { url: mcpBundle.serverUrl })
                        : t('mcp.localPortDescNoUrl')}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={appSettings.localBridgePort}
                    onChange={(e) =>
                      void saveApp({
                        ...appSettings,
                        localBridgePort: Math.min(65535, Math.max(1024, Number(e.target.value) || 18761)),
                      })
                    }
                    className="h-8 w-24 rounded-lg bg-[var(--ag-subtle)] px-3 text-center font-mono text-xs tabular-nums text-[var(--ag-text)] outline-none transition hover:bg-[var(--ag-active)] focus-visible:ring-1 focus-visible:ring-[var(--ag-border-strong)]"
                  />
                </div>

                {mcpBundle && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ag-text-secondary)]">
                      <Terminal className="h-3.5 w-3.5 text-[var(--ag-text-muted)]" />
                      {mcpBundle.mcpHttpUrl}
                    </span>
                    <div className="flex items-center gap-2">
                      <CopyInline text={mcpBundle.mcpHttpUrl} label={t('mcp.copyHttpEndpoint')} />
                      <CopyInline text={mcpBundle.localToken} label={t('mcp.copyToken')} />
                    </div>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowOptionalPairing((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                  >
                    {showOptionalPairing ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    {t('mcp.optionalPairingToggle')}
                  </button>

                  {showOptionalPairing && (
                    <div className="mt-3 space-y-4">
                      <McpPairingCard remoteEnabled={remoteStatus.enabled} onNotify={onNotify} />

                      {mcpBundle && (
                        <div className="space-y-4 border-t border-[var(--ag-border)] pt-4">
                          <div>
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="font-semibold">
                                OpenAI Codex ({storageInfo.codexConfigPath})
                              </span>
                              <div className="flex items-center gap-1.5">
                                <CopyInline text={mcpBundle.codexToml} />
                                <button
                                  type="button"
                                  onClick={() => void onInstallCodexMcp()}
                                  className="rounded-md border border-[var(--ag-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)]"
                                >
                                  {storageInfo.codexStatus === 'outdated'
                                    ? t('mcp.upgradeConfig')
                                    : t('mcp.writeConfig')}
                                </button>
                              </div>
                            </div>
                            <pre className="overflow-x-auto rounded-lg border border-[var(--ag-border)] bg-[var(--ag-pre-bg)] p-3 font-mono text-[11px]">
                              {mcpBundle.codexToml}
                            </pre>
                          </div>

                          <div>
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="font-semibold">
                                Google Antigravity ({storageInfo.antigravityConfigPath})
                              </span>
                              <div className="flex items-center gap-1.5">
                                <CopyInline text={mcpBundle.antigravityJson} />
                                <button
                                  type="button"
                                  onClick={() => void onInstallAntigravityMcp()}
                                  className="rounded-md border border-[var(--ag-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)]"
                                >
                                  {storageInfo.antigravityStatus === 'outdated'
                                    ? t('mcp.upgradeConfig')
                                    : t('mcp.writeConfig')}
                                </button>
                              </div>
                            </div>
                            <pre className="overflow-x-auto rounded-lg border border-[var(--ag-border)] bg-[var(--ag-pre-bg)] p-3 font-mono text-[11px]">
                              {mcpBundle.antigravityJson}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* Local Data, Shortcuts & About */}
              <section className="space-y-4 border-t border-[var(--ag-border)] pt-6 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold">
                    <Database className="h-4 w-4 text-[var(--ag-text-secondary)]" />
                    {t('data.dbTitle')}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--ag-text-muted)]">
                    {formatBytes(storageInfo.dbSizeBytes)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] px-3 py-2">
                  <span className="truncate font-mono text-[11px] text-[var(--ag-text-secondary)]">
                    {storageInfo.dbPath}
                  </span>
                  <button
                    type="button"
                    onClick={() => void onOpenDataDir()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--ag-border)] px-2.5 py-1 font-medium text-[var(--ag-text)] hover:bg-[var(--ag-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {t('data.openDataDir')}
                  </button>
                </div>

                <div className="space-y-2 border-t border-[var(--ag-border)] pt-4">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                    <Keyboard className="h-4 w-4 text-[var(--ag-text-secondary)]" />
                    {t('data.shortcutsTitle')}
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-[var(--ag-text-secondary)]">
                      {t('data.shortcutToggleSettings')}
                    </span>
                    <kbd className="rounded border border-[var(--ag-border)] px-2 py-0.5 font-mono text-[11px]">
                      ⌘ ,
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-[var(--ag-text-secondary)]">
                      {t('data.shortcutBackFromSettings')}
                    </span>
                    <kbd className="rounded border border-[var(--ag-border)] px-2 py-0.5 font-mono text-[11px]">
                      Esc
                    </kbd>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--ag-border)] pt-4">
                  <div className="flex items-center gap-2.5">
                    <img src="./ukihashi.png" alt="" className="h-9 w-9 rounded-xl" />
                    <div>
                      <div className="text-sm font-bold">{t('data.brandTitle')}</div>
                      <div className="text-[var(--ag-text-secondary)]">
                        {t('data.brandSubtitle')}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--ag-text-muted)]">
                    v{storageInfo.appVersion}
                  </span>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
