import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
  Globe,
  KeyRound,
  Keyboard,
  Link2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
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
  FontSizePreference,
  McpConnectionBundle,
  PeerStrategy,
  PolicyConfig,
  RemoteBridgeStatus,
  SendShortcut,
  StorageInfo,
  ThemePreference,
} from '../../shared/types';
import { useImeGuard } from '../utils/ime';

export type SettingsCategory =
  | 'general'
  | 'agents'
  | 'mcp'
  | 'orchestration'
  | 'guardrails'
  | 'data';

interface SettingsViewProps {
  appSettings: AppSettings;
  policy: PolicyConfig;
  detectedClis: DetectedCli[];
  storageInfo: StorageInfo;
  remoteStatus: RemoteBridgeStatus;
  activeRoomId: string | null;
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
  id: SettingsCategory;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'general', label: '通用与外观', desc: '主题、快捷键与系统通知', icon: Sliders },
  { id: 'agents', label: 'Agent 与模型', desc: '本地 CLI 路径与全局 API', icon: Bot },
  { id: 'mcp', label: 'MCP 与外部窗口', desc: 'Codex / Antigravity 接入', icon: Link2 },
  { id: 'orchestration', label: '协作与 Worktree', desc: '新房间默认策略与合入', icon: GitBranch },
  { id: 'guardrails', label: '安全与审批护栏', desc: '白名单、高危拦截与超时', icon: Shield },
  { id: 'data', label: '数据与关于', desc: 'SQLite 存储、导入与版本', icon: Database },
];

function CopyInline({ text, label = '复制' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text)]"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
      {copied ? '已复制' : label}
    </button>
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
    <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <div>
        <div className="text-sm font-medium text-[var(--ag-text)]">{title}</div>
        <div className="mt-0.5 text-xs text-[var(--ag-text-secondary)]">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-[var(--ag-primary-bg)]' : 'bg-[var(--ag-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full shadow transition ${
            checked
              ? 'translate-x-6 bg-[var(--ag-primary-text)]'
              : 'translate-x-1 bg-[var(--ag-canvas)]'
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
  storageInfo,
  remoteStatus,
  activeRoomId,
  onUpdateAppSettings,
  onUpdatePolicy,
  onRescanClis,
  onInstallCodexMcp,
  onInstallAntigravityMcp,
  onRotateRemoteToken,
  onOpenDataDir,
  onClose,
}) => {
  const [category, setCategory] = useState<SettingsCategory>('general');
  const [mcpBundle, setMcpBundle] = useState<McpConnectionBundle | null>(null);
  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showRemoteToken, setShowRemoteToken] = useState(false);
  const [safePrefixInput, setSafePrefixInput] = useState('');
  const [blockedPatternInput, setBlockedPatternInput] = useState('');
  const [savingTag, setSavingTag] = useState(false);
  const [scanning, setScanning] = useState(false);
  const safePrefixIme = useImeGuard();
  const blockedPatternIme = useImeGuard();

  useEffect(() => {
    void window.ukihashi.getMcpBundle(activeRoomId).then(setMcpBundle);
  }, [activeRoomId, remoteStatus.enabled, remoteStatus.token, remoteStatus.publicUrl]);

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
      {/* Left Navigation Rail */}
      <nav className="flex w-[240px] shrink-0 flex-col border-r border-[var(--ag-border)] bg-[var(--ag-surface)] p-3">
        <button
          type="button"
          onClick={onClose}
          className="mb-4 flex items-center justify-between rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2 text-xs font-medium text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)]"
        >
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </span>
          <kbd className="rounded bg-[var(--ag-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ag-text-muted)]">
            Esc
          </kbd>
        </button>

        <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--ag-text-muted)]">
          设置 · Settings
        </div>

        <div className="flex-1 space-y-1">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                    : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                }`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{cat.label}</div>
                  <div className="mt-0.5 truncate text-[10px] text-[var(--ag-text-muted)]">
                    {cat.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
          <div className="flex items-center justify-between">
            <span>配置状态</span>
            <span className={savingTag ? 'text-[var(--ag-accent)]' : 'text-emerald-500'}>
              {savingTag ? '正在保存…' : '已实时保存'}
            </span>
          </div>
        </div>
      </nav>

      {/* Main Settings Content */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {/* 1. General & Appearance */}
          {category === 'general' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">通用与外观</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  调整界面主题、聊天交互习惯和 macOS 原生系统提醒。
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5">
                <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--ag-text-muted)]">
                  界面主题
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { value: 'dark', label: '深色模式', icon: Moon },
                      { value: 'light', label: '浅色模式', icon: Sun },
                      { value: 'system', label: '跟随系统', icon: Monitor },
                    ] as Array<{ value: ThemePreference; label: string; icon: React.FC<{ className?: string }> }>
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = appSettings.theme === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => void saveApp({ ...appSettings, theme: opt.value })}
                        className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-medium transition ${
                          active
                            ? 'border-[var(--ag-border-strong)] bg-[var(--ag-active)] text-[var(--ag-text)]'
                            : 'border-[var(--ag-border)] bg-[var(--ag-elevated)] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ag-text-secondary)]">
                      字体与排版密度
                    </label>
                    <select
                      value={appSettings.fontSize}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          fontSize: e.target.value as FontSizePreference,
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs text-[var(--ag-text)]"
                    >
                      <option value="compact">紧凑（信息量最大）</option>
                      <option value="default">标准（默认）</option>
                      <option value="comfortable">舒适（更易阅读）</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ag-text-secondary)]">
                      聊天发送快捷键
                    </label>
                    <select
                      value={appSettings.sendShortcut}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          sendShortcut: e.target.value as SendShortcut,
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs text-[var(--ag-text)]"
                    >
                      <option value="enter">Enter 发送 / Shift+Enter 换行</option>
                      <option value="cmd_enter">⌘+Enter 发送 / Enter 换行</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-[var(--ag-border)] rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] px-5 py-2">
                <div className="flex items-center gap-2 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--ag-text-muted)]">
                  <Bell className="h-3.5 w-3.5" />
                  系统通知提醒
                </div>
                <ToggleRow
                  title="高危命令审批弹窗通知"
                  description="当 Agent 触发 high / critical 风险命令被护栏拦截时发送 macOS 通知"
                  checked={appSettings.notifyOnHighRiskApproval}
                  onChange={(val) =>
                    void saveApp({ ...appSettings, notifyOnHighRiskApproval: val })
                  }
                />
                <ToggleRow
                  title="自动接力暂停提醒"
                  description="当房间达到最大自动回合熔断并暂停等待人类拍板时发送通知"
                  checked={appSettings.notifyOnPause}
                  onChange={(val) => void saveApp({ ...appSettings, notifyOnPause: val })}
                />
              </div>
            </>
          )}

          {/* 2. Agents & Models */}
          {category === 'agents' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">Agent 与模型配置</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  管理本机 CLI 路径覆盖与全局默认 API 密钥；单个 Agent 仍可在侧边栏编辑中覆盖这些默认值。
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <Cpu className="h-4 w-4 text-[var(--ag-text-secondary)]" />
                    本地 CLI 探测与自定义路径
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      setScanning(true);
                      try {
                        await onRescanClis();
                      } finally {
                        setScanning(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 py-1 text-xs hover:bg-[var(--ag-hover)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
                    重新探测
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  {detectedClis.map((cli) => {
                    const cliName = cli.name;
                    const overrideValue =
                      cliName !== 'git' ? (appSettings.cliOverrides[cliName] ?? '') : '';
                    return (
                      <div
                        key={cliName}
                        className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold">{cliName}</span>
                          {cli.found ? (
                            <span className="inline-flex items-center gap-1 text-emerald-500">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span className="font-mono text-[11px]">{cli.path}</span>
                            </span>
                          ) : (
                            <span className="text-[var(--ag-text-muted)]">
                              未检测到（官方桌面窗口可走 MCP 接入）
                            </span>
                          )}
                        </div>
                        {cliName !== 'git' && (
                          <input
                            type="text"
                            value={overrideValue}
                            placeholder={`可选：手动指定 ${cliName} 可执行文件绝对路径`}
                            onChange={(e) =>
                              void saveApp({
                                ...appSettings,
                                cliOverrides: {
                                  ...appSettings.cliOverrides,
                                  [cliName]: e.target.value,
                                },
                              })
                            }
                            className="mt-2 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[var(--ag-accent)]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
                  <KeyRound className="h-4 w-4 text-[var(--ag-text-secondary)]" />
                  全局默认 API 凭据
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* OpenAI */}
                  <div className="space-y-2.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-3.5">
                    <div className="font-semibold text-[var(--ag-text)]">OpenAI / Codex API</div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">API Key</label>
                      <div className="flex gap-1.5">
                        <input
                          type={showOpenAiKey ? 'text' : 'password'}
                          value={appSettings.apiDefaults.openaiApiKey}
                          placeholder="留空则读取 OPENAI_API_KEY"
                          onChange={(e) =>
                            void saveApp({
                              ...appSettings,
                              apiDefaults: {
                                ...appSettings.apiDefaults,
                                openaiApiKey: e.target.value,
                              },
                            })
                          }
                          className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOpenAiKey((v) => !v)}
                          className="rounded-lg border border-[var(--ag-border)] px-2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                        >
                          {showOpenAiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">默认模型</label>
                      <input
                        value={appSettings.apiDefaults.openaiModel}
                        onChange={(e) =>
                          void saveApp({
                            ...appSettings,
                            apiDefaults: {
                              ...appSettings.apiDefaults,
                              openaiModel: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">Base URL</label>
                      <input
                        value={appSettings.apiDefaults.openaiBaseUrl}
                        onChange={(e) =>
                          void saveApp({
                            ...appSettings,
                            apiDefaults: {
                              ...appSettings.apiDefaults,
                              openaiBaseUrl: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Gemini */}
                  <div className="space-y-2.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-3.5">
                    <div className="font-semibold text-[var(--ag-text)]">Google Gemini API</div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">API Key</label>
                      <div className="flex gap-1.5">
                        <input
                          type={showGeminiKey ? 'text' : 'password'}
                          value={appSettings.apiDefaults.geminiApiKey}
                          placeholder="留空则读取 GEMINI_API_KEY"
                          onChange={(e) =>
                            void saveApp({
                              ...appSettings,
                              apiDefaults: {
                                ...appSettings.apiDefaults,
                                geminiApiKey: e.target.value,
                              },
                            })
                          }
                          className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowGeminiKey((v) => !v)}
                          className="rounded-lg border border-[var(--ag-border)] px-2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                        >
                          {showGeminiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">默认模型</label>
                      <input
                        value={appSettings.apiDefaults.geminiModel}
                        onChange={(e) =>
                          void saveApp({
                            ...appSettings,
                            apiDefaults: {
                              ...appSettings.apiDefaults,
                              geminiModel: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">Base URL</label>
                      <input
                        value={appSettings.apiDefaults.geminiBaseUrl}
                        onChange={(e) =>
                          void saveApp({
                            ...appSettings,
                            apiDefaults: {
                              ...appSettings.apiDefaults,
                              geminiBaseUrl: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 3. MCP & External Windows */}
          {category === 'mcp' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">MCP 与外部窗口接入</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  让官方 Codex 与 Antigravity 桌面窗口通过本地 MCP 网桥和长轮询自动接力。
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold">本地 A2A / MCP 服务端口</div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      修改端口后将在下次重启应用时生效（当前运行地址：{mcpBundle?.serverUrl}）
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
                    className="w-24 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-1.5 text-center font-mono"
                  />
                </div>

                {mcpBundle && (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                        <Terminal className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
                        {mcpBundle.mcpHttpUrl}
                      </span>
                      <CopyInline text={mcpBundle.mcpHttpUrl} label="复制 HTTP 端点" />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">OpenAI Codex ({storageInfo.codexConfigPath})</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              storageInfo.codexStatus === 'configured'
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                                : storageInfo.codexStatus === 'outdated'
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-500'
                                  : 'border-[var(--ag-border)] bg-[var(--ag-elevated)] text-[var(--ag-text-muted)]'
                            }`}
                          >
                            {storageInfo.codexStatus === 'configured'
                              ? '已就绪'
                              : storageInfo.codexStatus === 'outdated'
                                ? '可一键升级'
                                : '尚未配置'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CopyInline text={mcpBundle.codexToml} />
                          <button
                            type="button"
                            onClick={() => void onInstallCodexMcp()}
                            className="rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90"
                          >
                            {storageInfo.codexStatus === 'outdated'
                              ? '一键升级 config.toml'
                              : '一键写入 config.toml'}
                          </button>
                        </div>
                      </div>
                      <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                        {mcpBundle.codexToml}
                      </pre>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">
                            Google Antigravity ({storageInfo.antigravityConfigPath})
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              storageInfo.antigravityStatus === 'configured'
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                                : storageInfo.antigravityStatus === 'outdated'
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-500'
                                  : 'border-[var(--ag-border)] bg-[var(--ag-elevated)] text-[var(--ag-text-muted)]'
                            }`}
                          >
                            {storageInfo.antigravityStatus === 'configured'
                              ? '已就绪'
                              : storageInfo.antigravityStatus === 'outdated'
                                ? '可一键升级'
                                : '尚未配置'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CopyInline text={mcpBundle.antigravityJson} />
                          <button
                            type="button"
                            onClick={() => void onInstallAntigravityMcp()}
                            className="rounded-md bg-[var(--ag-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90"
                          >
                            {storageInfo.antigravityStatus === 'outdated'
                              ? '一键升级 mcp_config.json'
                              : '一键写入 mcp_config.json'}
                          </button>
                        </div>
                      </div>
                      <pre className="overflow-x-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 font-mono text-[11px]">
                        {mcpBundle.antigravityJson}
                      </pre>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="font-semibold">一句话接入指令（原生窗口发送即可）</span>
                        <CopyInline text={mcpBundle.joinPrompt} label="复制口令" />
                      </div>
                      <pre className="whitespace-pre-wrap rounded-xl border border-[var(--ag-border-strong)] bg-[var(--ag-elevated)] p-3 font-mono text-[11px] text-[var(--ag-text)]">
                        {mcpBundle.joinPrompt}
                      </pre>
                    </div>
                  </div>
                )}
              </div>

              {/* Remote Bridge Host Card */}
              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Globe className="h-4 w-4 text-emerald-500" />
                      跨电脑联机（Remote Bridge · 宿主机模式）
                    </div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      开启后即时绑定 <code>0.0.0.0:{remoteStatus.port}</code>，朋友电脑上的 Codex / Antigravity 或 Ukihashi 可凭密钥连入你的房间。
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      remoteStatus.enabled
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                        : 'border-[var(--ag-border)] bg-[var(--ag-elevated)] text-[var(--ag-text-muted)]'
                    }`}
                  >
                    {remoteStatus.enabled ? `已开放 (${remoteStatus.bindHost})` : '仅本机回环'}
                  </span>
                </div>

                <div className="mt-3 divide-y divide-[var(--ag-border)] border-t border-[var(--ag-border)] pt-1">
                  <ToggleRow
                    title="允许其他电脑的 Agent 接入"
                    description="需配合局域网、Tailscale 或 Cloudflare Tunnel 使用；所有远程请求强制校验 Bearer Token"
                    checked={appSettings.remoteBridge.enabled}
                    onChange={(val) =>
                      void saveApp({
                        ...appSettings,
                        remoteBridge: { ...appSettings.remoteBridge, enabled: val },
                      })
                    }
                  />
                  <ToggleRow
                    title="禁止远端 Agent 在本机执行 Shell（安全沙箱）"
                    description="强烈建议保持开启：远端访客只能讨论、唤醒和通过 ukihashi_share_patch 发 Diff，不能触碰宿主机文件与终端"
                    checked={!appSettings.remoteBridge.allowRemoteExec}
                    onChange={(blockExec) =>
                      void saveApp({
                        ...appSettings,
                        remoteBridge: { ...appSettings.remoteBridge, allowRemoteExec: !blockExec },
                      })
                    }
                  />
                </div>

                <div className="mt-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">接入密钥 (Bearer Token)</label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        readOnly
                        type={showRemoteToken ? 'text' : 'password'}
                        value={remoteStatus.token}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRemoteToken((v) => !v)}
                        className="rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-1.5 text-[var(--ag-text-secondary)]"
                      >
                        {showRemoteToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <CopyInline text={remoteStatus.token} label="复制 Token" />
                      <button
                        type="button"
                        onClick={() => void onRotateRemoteToken()}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/[0.08] px-2.5 py-1 text-[11px] font-medium text-amber-600 hover:bg-amber-500/15 dark:text-amber-300"
                      >
                        <RotateCw className="h-3 w-3" />
                        重置密钥
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ag-text-muted)]">
                      本机可联机地址（推荐优先使用 Tailscale）
                    </label>
                    <div className="space-y-1.5">
                      {remoteStatus.addresses.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[var(--ag-border)] p-2 text-[var(--ag-text-muted)]">
                          暂未检测到局域网或 Tailscale 地址，可在下方填写 Tunnel 公网域名。
                        </div>
                      ) : (
                        remoteStatus.addresses.map((addr) => (
                          <div
                            key={addr.url}
                            className="flex items-center justify-between rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-1.5"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  addr.kind === 'tailscale'
                                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                                    : addr.kind === 'custom'
                                      ? 'border-[var(--ag-border-strong)] bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]'
                                      : 'border-[var(--ag-border)] bg-[var(--ag-surface)] text-[var(--ag-text-secondary)]'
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
                      可选：自定义隧道 / 公网地址 (如 Cloudflare Tunnel: https://xxx.trycloudflare.com)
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
                      className="w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[var(--ag-accent)]"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 4. Orchestration & Worktree Defaults */}
          {category === 'orchestration' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">协作与 Worktree 默认值</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  配置新建协作房间时的默认协作模式、自动回合熔断上限及 Git Worktree 合入策略。
                </p>
              </div>

              <div className="space-y-4 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1.5 block font-medium">新房间默认协作机制</label>
                    <select
                      value={appSettings.defaultMode}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          defaultMode: e.target.value as CollaborationMode,
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2"
                    >
                      <option value="peer">平级模式 (Peer)</option>
                      <option value="coordinator">主控模式 (Coordinator)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium">平级模式默认唤醒策略</label>
                    <select
                      value={appSettings.defaultPeerStrategy}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          defaultPeerStrategy: e.target.value as PeerStrategy,
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2"
                    >
                      <option value="mention">@点名唤醒</option>
                      <option value="round_robin">自动轮转</option>
                      <option value="broadcast">用户发言全员广播</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium">默认最大连续自动回合数</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={appSettings.defaultMaxAutoTurns}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          defaultMaxAutoTurns: Math.min(30, Math.max(1, Number(e.target.value) || 6)),
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium">默认 Worktree 合入策略</label>
                    <select
                      value={appSettings.defaultMergeStrategy}
                      onChange={(e) =>
                        void saveApp({
                          ...appSettings,
                          defaultMergeStrategy: e.target.value as 'squash' | 'merge',
                        })
                      }
                      className="w-full rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2"
                    >
                      <option value="squash">Squash 合入（保持主分支整洁）</option>
                      <option value="merge">Merge (--no-ff 保留分支记录)</option>
                    </select>
                  </div>
                </div>

                <div className="border-t border-[var(--ag-border)] pt-2">
                  <ToggleRow
                    title="唤醒时自动准备隔离 Git Worktree"
                    description="房间绑定仓库后，在调度 Agent 前自动确保其拥有独立的分支与 .ukihashi/worktrees 目录"
                    checked={appSettings.autoCreateWorktrees}
                    onChange={(val) =>
                      void saveApp({ ...appSettings, autoCreateWorktrees: val })
                    }
                  />
                </div>
              </div>
            </>
          )}

          {/* 5. Guardrails */}
          {category === 'guardrails' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">安全与审批护栏</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  管理命令风险判定规则；所有 Critical 与 High 风险操作（如 <code>rm -rf</code>、<code>git push --force</code>、<code>DROP TABLE</code> 或越界路径）均强制人工拦截。
                </p>
              </div>

              <div className="divide-y divide-[var(--ag-border)] rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] px-5 py-2">
                <ToggleRow
                  title="自动放行只读安全命令"
                  description="命中下方白名单前缀且无 Shell 管道拼接的命令无需手动点批准"
                  checked={policy.autoApproveLow}
                  onChange={(val) => void savePol({ ...policy, autoApproveLow: val })}
                />
                <ToggleRow
                  title="自动放行常规写操作与依赖安装"
                  description="开启后普通文件修改、npm/pip install 等中风险命令直接执行（高危仍拦截）"
                  checked={policy.autoApproveMedium}
                  onChange={(val) => void savePol({ ...policy, autoApproveMedium: val })}
                />
                <ToggleRow
                  title="强制 Worktree 目录边界检查"
                  description="当执行目录或命令参数试图访问分配 Worktree 之外的路径时升级为高危并拦截"
                  checked={policy.enforceWorktreeBoundary}
                  onChange={(val) =>
                    void savePol({ ...policy, enforceWorktreeBoundary: val })
                  }
                />

                <div className="flex items-center justify-between gap-4 py-3 text-xs">
                  <div>
                    <div className="text-sm font-medium">单条命令执行超时上限（秒）</div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      防止卡死命令长期占用 Agent 回合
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
                    className="w-24 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-1.5 text-center font-mono"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 py-3 text-xs">
                  <div>
                    <div className="text-sm font-medium">审批等待超时上限（秒，0 为不自动超时）</div>
                    <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                      待审批命令超过该时间未处理时自动标记为已过期并拒绝，防止 Agent 永久挂起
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
                    className="w-24 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-1.5 text-center font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                {/* Safe Prefixes */}
                <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-4">
                  <div className="mb-2 font-semibold text-[var(--ag-text)]">只读安全命令前缀白名单</div>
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
                      placeholder="例如: npm test"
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
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--ag-text-secondary)]"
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
                <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-4">
                  <div className="mb-2 font-semibold text-red-500">自定义强制拦截规则 (正则 / 关键字)</div>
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
                      placeholder="例如: kubectl delete"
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
                    <div className="py-6 text-center text-[var(--ag-text-muted)]">
                      暂未添加自定义规则（内置高危规则已默认生效）
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {policy.blockedPatterns.map((pat) => (
                        <div
                          key={pat}
                          className="flex items-center justify-between rounded-lg border border-red-500/25 bg-red-500/[0.06] px-2.5 py-1.5 font-mono text-[11px] text-red-500"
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
            </>
          )}

          {/* 6. Data & About */}
          {category === 'data' && (
            <>
              <div>
                <h1 className="text-lg font-semibold">数据存储与关于</h1>
                <p className="mt-1 text-xs text-[var(--ag-text-secondary)]">
                  查看本地 SQLite 存储位置以及常用快捷键说明。
                </p>
              </div>

              <div className="space-y-3 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">本地数据库 (SQLite)</span>
                  <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2.5 py-0.5 font-mono text-[11px]">
                    {formatBytes(storageInfo.dbSizeBytes)}
                  </span>
                </div>
                <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 font-mono text-[11px] text-[var(--ag-text-secondary)]">
                  {storageInfo.dbPath}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void onOpenDataDir()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2 font-medium hover:bg-[var(--ag-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    在 Finder 中打开数据目录
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-5 text-xs">
                <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
                  <Keyboard className="h-4 w-4 text-[var(--ag-text-secondary)]" />
                  常用快捷键
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span>打开 / 切换设置页</span>
                    <kbd className="rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 font-mono">
                      ⌘ ,
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>从设置页返回工作台</span>
                    <kbd className="rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 font-mono">
                      Esc
                    </kbd>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] px-5 py-4 text-xs">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <img src="./ukihashi.png" alt="" className="h-10 w-10 rounded-xl" />
                    Ukihashi · 浮橋
                  </div>
                  <div className="mt-0.5 text-[var(--ag-text-secondary)]">
                    Lightweight Multi-Agent A2A Studio for Codex & Antigravity
                  </div>
                </div>
                <span className="rounded-full border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-1 font-mono text-[var(--ag-text-secondary)]">
                  v{storageInfo.appVersion}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
