import type {
  AgentProfile,
  AgentProvider,
  ApiProviderCredential,
  AppSettings,
  CustomProviderConfig,
  DiscoveredAgent,
  McpClientStatus,
  ProviderKind,
  StorageInfo,
  Transport,
} from './types';

export interface ModelApiPreset {
  id: string;
  name: string;
  shortName: string;
  iconId: string;
  color: string;
  aliases: string[];
  derivedProvider: 'openai_api' | 'gemini_api';
  defaultBaseUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
  featured: boolean;
  requiresKey?: boolean;
}

export const MODEL_API_CATALOG: readonly ModelApiPreset[] = [
  {
    id: 'openai_api',
    name: 'OpenAI',
    shortName: 'OpenAI',
    iconId: 'codex',
    color: '#10b981',
    aliases: ['openai', 'gpt', 'chatgpt', 'o3', 'o4'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    keyPlaceholder: 'sk-...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'anthropic_api',
    name: 'Anthropic Claude',
    shortName: 'Claude API',
    iconId: 'claude',
    color: '#d97706',
    aliases: ['anthropic', 'claude', 'sonnet', 'opus'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    keyPlaceholder: 'sk-ant-...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'gemini_api',
    name: 'Google Gemini',
    shortName: 'Gemini',
    iconId: 'gemini_cli',
    color: '#3b82f6',
    aliases: ['gemini', 'google', 'aistudio'],
    derivedProvider: 'gemini_api',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-pro',
    keyPlaceholder: 'AIza...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'deepseek_api',
    name: 'DeepSeek',
    shortName: 'DeepSeek API',
    iconId: 'deepseek',
    color: '#1d4ed8',
    aliases: ['deepseek', 'ds', 'r1', 'v3'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    keyPlaceholder: 'sk-...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'kimi_api',
    name: 'Kimi (Moonshot)',
    shortName: 'Kimi API',
    iconId: 'kimi',
    color: '#0f172a',
    aliases: ['kimi', 'moonshot'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2-0711-preview',
    keyPlaceholder: 'sk-...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'openrouter_api',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    iconId: 'opencode',
    color: '#6366f1',
    aliases: ['openrouter', 'router'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    keyPlaceholder: 'sk-or-...',
    featured: true,
    requiresKey: true,
  },
  {
    id: 'qwen_api',
    name: 'Qwen (DashScope)',
    shortName: 'Qwen API',
    iconId: 'qwen',
    color: '#7c3aed',
    aliases: ['qwen', 'dashscope', 'aliyun'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen3-coder-plus',
    keyPlaceholder: 'sk-...',
    featured: false,
    requiresKey: true,
  },
  {
    id: 'zhipu_api',
    name: 'Zhipu GLM',
    shortName: 'GLM API',
    iconId: 'zhipu',
    color: '#2563eb',
    aliases: ['glm', 'zhipu', 'bigmodel'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4.5',
    keyPlaceholder: 'API Key',
    featured: false,
    requiresKey: true,
  },
  {
    id: 'minimax_api',
    name: 'MiniMax',
    shortName: 'MiniMax API',
    iconId: 'minimax',
    color: '#ec4899',
    aliases: ['minimax'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.minimax.chat/v1',
    defaultModel: 'MiniMax-M1',
    keyPlaceholder: 'API Key',
    featured: false,
    requiresKey: true,
  },
  {
    id: 'xai_api',
    name: 'xAI Grok',
    shortName: 'Grok API',
    iconId: 'grok',
    color: '#18181b',
    aliases: ['xai', 'grok'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3',
    keyPlaceholder: 'xai-...',
    featured: false,
    requiresKey: true,
  },
  {
    id: 'ollama_api',
    name: 'Ollama (Local)',
    shortName: 'Ollama',
    iconId: 'ollama',
    color: '#52525b',
    aliases: ['ollama', 'local', 'vllm'],
    derivedProvider: 'openai_api',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5-coder',
    keyPlaceholder: 'Optional',
    featured: false,
    requiresKey: false,
  },
];

export type ProviderCapabilityTag =
  | 'auto_wake'
  | 'session_resume'
  | 'approval_callback'
  | 'subscription'
  | 'pay_per_token'
  | 'manual_trigger'
  | 'semi_auto_hook';

export type ProviderConnectionStatus =
  | 'ready'
  | 'needs_config'
  | 'outdated'
  | 'not_installed'
  | 'needs_key';

export interface ProviderConnectionOption {
  transport: Transport;
  derivedProvider: AgentProvider;
  /** True when this connection can be used immediately on this machine */
  available: boolean;
  /** True for the system-recommended default among this Provider's transports */
  recommended: boolean;
  status: ProviderConnectionStatus;
  command?: string;
  args?: string[];
  detailPath?: string | null;
  capabilities: ProviderCapabilityTag[];
  mcpClientId?: string;
  hookClientId?: string;
}

export interface ProviderDefinition {
  id: string;
  catalogId?: string;
  kind: ProviderKind;
  isCustom?: boolean;
  customConfig?: CustomProviderConfig;
  apiPreset?: ModelApiPreset;
  apiCredential?: ApiProviderCredential;
  name: string;
  shortName: string;
  aliases: string[];
  color: string;
  /** True when detected locally (CLI or desktop app), or API key is configured, or custom */
  detected: boolean;
  connections: ProviderConnectionOption[];
  /** Auto-selected default transport (priority: app_server > acp > cli > mcp_window > api) */
  autoTransport: Transport;
  /** Effective transport = valid preferredTransport ?? autoTransport */
  activeTransport: Transport;
  preferredTransport?: Transport;
  /** Key used when saving binary overrides in AppSettings */
  legacyOverrideKey?: 'codex' | 'agy' | 'claude' | 'gemini' | 'deepseek';
  customBinaryPath?: string;
  notice?: string;
}

export const TRANSPORT_PRIORITY: readonly Transport[] = [
  'app_server',
  'acp',
  'cli',
  'mcp_window',
  'api',
];

const SHORT_NAME_OVERRIDES: Record<string, string> = {
  antigravity: 'Antigravity',
  claude: 'Claude',
  codex: 'Codex',
  deepseek: 'DeepSeek Harness',
  qoder: 'Qoder',
  'qoder-cn': 'Qoder CN',
  codebuddy: 'CodeBuddy',
  workbuddy: 'WorkBuddy',
  cursor: 'Cursor',
};

const CATALOG_TO_LEGACY_OVERRIDE: Record<
  string,
  'codex' | 'agy' | 'claude' | 'gemini' | 'deepseek'
> = {
  codex: 'codex',
  antigravity: 'agy',
  claude: 'claude',
  gemini_cli: 'gemini',
  deepseek: 'deepseek',
};

const CATALOG_TO_MCP_CLIENT: Record<string, string> = {
  codex: 'codex',
  antigravity: 'antigravity',
  claude: 'claude',
  qoder: 'qoder',
  'qoder-cn': 'qoder-cn',
  codebuddy: 'codebuddy',
  cursor: 'cursor',
  opencode: 'opencode',
  trae: 'trae',
  'trae-cn': 'trae-cn',
};

function shortNameForCatalog(entry: DiscoveredAgent): string {
  return (
    SHORT_NAME_OVERRIDES[entry.id] ??
    entry.name.replace(/^(OpenAI|Google|Anthropic)\s+/i, '')
  );
}

function resolveBinaryOverride(
  catalogId: string,
  appSettings?: AppSettings | null
): string {
  const generic = appSettings?.providerBinaryOverrides?.[catalogId]?.trim();
  if (generic) return generic;
  const legacyKey = CATALOG_TO_LEGACY_OVERRIDE[catalogId];
  if (legacyKey) {
    const val = appSettings?.cliOverrides?.[legacyKey]?.trim();
    if (val) return val;
  }
  return '';
}

function findMcpClientStatus(
  catalogId: string,
  storageInfo?: StorageInfo | null
): McpClientStatus | undefined {
  const clientId = CATALOG_TO_MCP_CLIENT[catalogId];
  if (!clientId || !storageInfo) return undefined;
  const fromList = storageInfo.mcpClients?.find((c) => c.id === clientId);
  if (fromList) return fromList;
  if (clientId === 'codex') {
    return {
      id: 'codex',
      label: 'Codex',
      configPath: storageInfo.codexConfigPath,
      status: storageInfo.codexStatus,
      detected: storageInfo.codexConfigured,
    };
  }
  if (clientId === 'antigravity') {
    return {
      id: 'antigravity',
      label: 'Antigravity',
      configPath: storageInfo.antigravityConfigPath,
      status: storageInfo.antigravityStatus,
      detected: storageInfo.antigravityConfigured,
    };
  }
  return undefined;
}

function pickAutoTransport(
  connections: ProviderConnectionOption[],
  isCautionCompliance: boolean
): Transport {
  if (isCautionCompliance) {
    const mcpOpt = connections.find((c) => c.transport === 'mcp_window');
    if (mcpOpt) return mcpOpt.transport;
  }
  for (const transport of TRANSPORT_PRIORITY) {
    const match = connections.find((c) => c.transport === transport && c.available);
    if (match) return match.transport;
  }
  for (const transport of TRANSPORT_PRIORITY) {
    const match = connections.find((c) => c.transport === transport);
    if (match) return match.transport;
  }
  return connections[0]?.transport ?? 'mcp_window';
}

function buildToolProviderDefinition(
  entry: DiscoveredAgent,
  appSettings?: AppSettings | null,
  storageInfo?: StorageInfo | null
): ProviderDefinition {
  const connections: ProviderConnectionOption[] = [];
  const customBinaryPath = resolveBinaryOverride(entry.id, appSettings);
  const effectiveCliBin = entry.binaryPath || customBinaryPath || '';
  const effectiveAcpBin = entry.acpBinaryPath || customBinaryPath || '';
  const cliReady = Boolean(entry.binaryPath);
  const acpReady = Boolean(entry.acpAvailable && entry.acpBinaryPath);

  if (entry.capabilities.cliProvider === 'codex_app_server') {
    connections.push({
      transport: 'app_server',
      derivedProvider: 'codex_app_server',
      available: cliReady,
      recommended: false,
      status: cliReady ? 'ready' : 'not_installed',
      command: effectiveCliBin || 'codex',
      args: [],
      detailPath: entry.binaryPath,
      capabilities: ['auto_wake', 'session_resume', 'approval_callback', 'subscription'],
    });
    connections.push({
      transport: 'cli',
      derivedProvider: 'codex_cli',
      available: cliReady,
      recommended: false,
      status: cliReady ? 'ready' : 'not_installed',
      command: effectiveCliBin || 'codex',
      args: [],
      detailPath: entry.binaryPath,
      capabilities: ['auto_wake', 'session_resume', 'subscription'],
    });
  } else if (entry.capabilities.cliProvider === 'acp_cli') {
    connections.push({
      transport: 'acp',
      derivedProvider: 'acp_cli',
      available: acpReady,
      recommended: false,
      status: acpReady ? 'ready' : 'not_installed',
      command: effectiveAcpBin || entry.capabilities.acpCommand || '',
      args: entry.capabilities.acpArgs ?? [],
      detailPath: entry.acpBinaryPath,
      capabilities: ['auto_wake', 'session_resume', 'approval_callback', 'subscription'],
    });
  } else if (entry.capabilities.cliProvider) {
    const cliProv = entry.capabilities.cliProvider;
    const supportsResume =
      cliProv === 'claude_cli' ||
      cliProv === 'codex_cli' ||
      cliProv === 'antigravity_cli' ||
      cliProv === 'deepseek_cli';
    connections.push({
      transport: 'cli',
      derivedProvider: cliProv,
      available: cliReady,
      recommended: false,
      status: cliReady ? 'ready' : 'not_installed',
      command: effectiveCliBin,
      args: [],
      detailPath: entry.binaryPath,
      capabilities: supportsResume
        ? ['auto_wake', 'session_resume', 'subscription']
        : ['auto_wake', 'subscription'],
    });
  }

  // External desktop / window connection (CLI 1-line direct connect or optional MCP)
  const mcpStatus = findMcpClientStatus(entry.id, storageInfo);
  const windowDetected = Boolean(entry.appInstalled || entry.installed || mcpStatus?.detected);
  const mcpConnStatus: ProviderConnectionStatus = !windowDetected
    ? 'not_installed'
    : mcpStatus?.status === 'outdated'
      ? 'outdated'
      : mcpStatus?.status === 'missing'
        ? 'needs_config'
        : 'ready';
  const windowCaps: ProviderCapabilityTag[] = entry.capabilities.stopHookDelivery
    ? ['semi_auto_hook', 'subscription']
    : ['manual_trigger', 'subscription'];

  connections.push({
    transport: 'mcp_window',
    derivedProvider: 'mcp_external',
    available: windowDetected,
    recommended: false,
    status: mcpConnStatus,
    command: '',
    args: [],
    detailPath: entry.appPath ?? mcpStatus?.configPath ?? null,
    capabilities: windowCaps,
    mcpClientId: CATALOG_TO_MCP_CLIENT[entry.id],
    hookClientId: entry.capabilities.hookClientId,
  });

  const isCaution = entry.compliance.level === 'caution';
  const autoTransport = pickAutoTransport(connections, isCaution);
  for (const conn of connections) {
    conn.recommended = conn.transport === autoTransport;
  }

  const rawPref = appSettings?.providerPreferences?.[entry.id];
  const validPref =
    rawPref && connections.some((c) => c.transport === rawPref) ? rawPref : undefined;

  return {
    id: entry.id,
    catalogId: entry.id,
    kind: 'tool',
    name: entry.name,
    shortName: shortNameForCatalog(entry),
    aliases: entry.aliases ?? [],
    color: entry.color,
    detected: Boolean(entry.installed || entry.appInstalled || mcpStatus?.detected),
    connections,
    autoTransport,
    activeTransport: validPref ?? autoTransport,
    preferredTransport: validPref,
    legacyOverrideKey: CATALOG_TO_LEGACY_OVERRIDE[entry.id],
    customBinaryPath,
    notice: entry.compliance.notice,
  };
}

export function getApiProviderCredential(
  preset: ModelApiPreset,
  appSettings?: AppSettings | null
): ApiProviderCredential {
  const stored = appSettings?.apiProviders?.[preset.id];
  if (preset.id === 'openai_api') {
    return {
      apiKey: stored?.apiKey || appSettings?.apiDefaults?.openaiApiKey || '',
      baseUrl: stored?.baseUrl || appSettings?.apiDefaults?.openaiBaseUrl || preset.defaultBaseUrl,
      model: stored?.model || appSettings?.apiDefaults?.openaiModel || preset.defaultModel,
    };
  }
  if (preset.id === 'gemini_api') {
    return {
      apiKey: stored?.apiKey || appSettings?.apiDefaults?.geminiApiKey || '',
      baseUrl: stored?.baseUrl || appSettings?.apiDefaults?.geminiBaseUrl || preset.defaultBaseUrl,
      model: stored?.model || appSettings?.apiDefaults?.geminiModel || preset.defaultModel,
    };
  }
  return {
    apiKey: stored?.apiKey || '',
    baseUrl: stored?.baseUrl || preset.defaultBaseUrl,
    model: stored?.model || preset.defaultModel,
  };
}

function buildBuiltinApiProviders(appSettings?: AppSettings | null): ProviderDefinition[] {
  return MODEL_API_CATALOG.map((preset) => {
    const cred = getApiProviderCredential(preset, appSettings);
    const hasKey = Boolean(cred.apiKey.trim());
    const ready = preset.requiresKey === false ? Boolean(cred.baseUrl.trim()) : hasKey;
    const shortHost = cred.baseUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    return {
      id: preset.id,
      catalogId: preset.id,
      kind: 'api',
      apiPreset: preset,
      apiCredential: cred,
      name: preset.name,
      shortName: preset.shortName,
      aliases: [...preset.aliases],
      color: preset.color,
      detected: hasKey || (preset.requiresKey === false && Boolean(appSettings?.apiProviders?.[preset.id])),
      connections: [
        {
          transport: 'api',
          derivedProvider: preset.derivedProvider,
          available: ready,
          recommended: true,
          status: ready ? 'ready' : 'needs_key',
          detailPath: `${cred.model} · ${shortHost}`,
          capabilities: ['auto_wake', 'pay_per_token'],
        },
      ],
      autoTransport: 'api',
      activeTransport: 'api',
    };
  });
}

function buildCustomProviderDefinition(cfg: CustomProviderConfig): ProviderDefinition {
  const transport: Transport =
    cfg.type === 'acp'
      ? 'acp'
      : cfg.type === 'cli'
        ? 'cli'
        : cfg.type === 'openai_api'
          ? 'api'
          : 'mcp_window';
  const derivedProvider: AgentProvider =
    cfg.type === 'acp'
      ? 'acp_cli'
      : cfg.type === 'cli'
        ? 'custom_cli'
        : cfg.type === 'openai_api'
          ? 'openai_api'
          : 'mcp_external';
  const capabilities: ProviderCapabilityTag[] =
    cfg.type === 'acp'
      ? ['auto_wake', 'session_resume', 'approval_callback']
      : cfg.type === 'cli'
        ? ['auto_wake']
        : cfg.type === 'openai_api'
          ? ['auto_wake', 'pay_per_token']
          : ['manual_trigger'];

  const detailPath =
    cfg.type === 'openai_api'
      ? [cfg.model, cfg.baseUrl].filter(Boolean).join(' · ')
      : [cfg.command, ...(cfg.args ?? [])].filter(Boolean).join(' ');

  return {
    id: cfg.id,
    catalogId: cfg.id,
    kind: cfg.type === 'openai_api' ? 'api' : 'tool',
    isCustom: true,
    customConfig: cfg,
    name: cfg.name,
    shortName: cfg.name,
    aliases: [cfg.name.toLowerCase(), cfg.command?.toLowerCase() ?? ''].filter(Boolean),
    color: cfg.color || '#6366f1',
    detected: true,
    connections: [
      {
        transport,
        derivedProvider,
        available: true,
        recommended: true,
        status: 'ready',
        command: cfg.command ?? '',
        args: cfg.args ?? [],
        detailPath: detailPath || null,
        capabilities,
      },
    ],
    autoTransport: transport,
    activeTransport: transport,
  };
}

export function buildProviderDefinitions(params: {
  discoveredAgents: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  storageInfo?: StorageInfo | null;
}): {
  toolProviders: ProviderDefinition[];
  apiProviders: ProviderDefinition[];
  customProviders: ProviderDefinition[];
  allProviders: ProviderDefinition[];
} {
  const { discoveredAgents, appSettings, storageInfo } = params;
  const toolProviders = discoveredAgents.map((entry) =>
    buildToolProviderDefinition(entry, appSettings, storageInfo)
  );

  // Sort detected first, runnable managed CLIs before desktop-only apps
  toolProviders.sort((a, b) => {
    const aRunnable = a.connections.some((c) => c.transport !== 'mcp_window' && c.available) ? 1 : 0;
    const bRunnable = b.connections.some((c) => c.transport !== 'mcp_window' && c.available) ? 1 : 0;
    if (aRunnable !== bRunnable) return bRunnable - aRunnable;
    if (a.detected !== b.detected) return a.detected ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const apiProviders = buildBuiltinApiProviders(appSettings);
  const customProviders = (appSettings?.customProviders ?? []).map(buildCustomProviderDefinition);
  const allProviders = [...toolProviders, ...customProviders, ...apiProviders];

  return { toolProviders, apiProviders, customProviders, allProviders };
}

export function getConnectionOption(
  def: ProviderDefinition,
  transport?: Transport
): ProviderConnectionOption {
  const target = transport ?? def.activeTransport;
  return (
    def.connections.find((c) => c.transport === target) ??
    def.connections.find((c) => c.transport === def.activeTransport) ??
    def.connections[0]
  );
}

export function deriveAgentProviderFromTransport(
  def: ProviderDefinition,
  transport?: Transport
): {
  provider: AgentProvider;
  command: string;
  args: string[];
  apiKey?: string;
  baseUrl?: string;
  model?: string;
} {
  const conn = getConnectionOption(def, transport);
  if (def.isCustom && def.customConfig) {
    return {
      provider: conn.derivedProvider,
      command: conn.command ?? '',
      args: conn.args ?? [],
      apiKey: def.customConfig.apiKey,
      baseUrl: def.customConfig.baseUrl,
      model: def.customConfig.model,
    };
  }
  if (def.kind === 'api' && def.apiCredential) {
    return {
      provider: conn.derivedProvider,
      command: '',
      args: [],
      apiKey: def.apiCredential.apiKey,
      baseUrl: def.apiCredential.baseUrl,
      model: def.apiCredential.model,
    };
  }
  return {
    provider: conn.derivedProvider,
    command: conn.command ?? '',
    args: conn.args ?? [],
  };
}

export function resolveProviderForAgent(
  agent: Pick<AgentProfile, 'provider' | 'name' | 'command'>,
  definitions: ProviderDefinition[]
): { definition: ProviderDefinition | null; transport: Transport } {
  const provider = agent.provider;
  const transport: Transport =
    provider === 'codex_app_server'
      ? 'app_server'
      : provider === 'acp_cli'
        ? 'acp'
        : provider === 'openai_api' || provider === 'gemini_api'
          ? 'api'
          : provider === 'mcp_external'
            ? 'mcp_window'
            : 'cli';

  if (provider === 'codex_app_server' || provider === 'codex_cli') {
    const def = definitions.find((d) => d.id === 'codex') ?? null;
    return { definition: def, transport };
  }
  if (provider === 'claude_cli') {
    return { definition: definitions.find((d) => d.id === 'claude') ?? null, transport };
  }
  if (provider === 'deepseek_cli') {
    return { definition: definitions.find((d) => d.id === 'deepseek') ?? null, transport };
  }
  if (provider === 'antigravity_cli') {
    return { definition: definitions.find((d) => d.id === 'antigravity') ?? null, transport };
  }
  if (provider === 'openai_api') {
    return { definition: definitions.find((d) => d.id === 'openai_api') ?? null, transport };
  }
  if (provider === 'gemini_api') {
    return { definition: definitions.find((d) => d.id === 'gemini_api') ?? null, transport };
  }

  const hint = `${agent.name} ${agent.command}`.toLowerCase();
  const matched =
    definitions.find(
      (d) =>
        d.shortName.toLowerCase() === agent.name.trim().toLowerCase() ||
        d.name.toLowerCase() === agent.name.trim().toLowerCase() ||
        d.connections.some((c) => c.command && agent.command && c.command === agent.command)
    ) ??
    definitions.find((d) =>
      d.aliases.some((alias) => alias.length >= 3 && hint.includes(alias.toLowerCase()))
    ) ??
    null;

  return { definition: matched, transport };
}

export function matchesProviderQuery(def: ProviderDefinition, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (def.name.toLowerCase().includes(q)) return true;
  if (def.shortName.toLowerCase().includes(q)) return true;
  if (def.id.toLowerCase().includes(q)) return true;
  if (def.aliases.some((a) => a.toLowerCase().includes(q))) return true;
  if (def.connections.some((c) => c.command?.toLowerCase().includes(q))) return true;
  return false;
}
