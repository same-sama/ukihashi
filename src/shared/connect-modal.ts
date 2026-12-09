import {
  buildProviderDefinitions,
  type ProviderConnectionOption,
  type ProviderDefinition,
} from './providers';
import type {
  AgentMcpTelemetry,
  AgentProfile,
  AppSettings,
  DiscoveredAgent,
  McpClientConfigStatus,
  StorageInfo,
  Transport,
} from './types';

export type ManagedCliTransport = Extract<Transport, 'app_server' | 'acp' | 'cli'>;

export interface CliModalProviderItem {
  def: ProviderDefinition;
  cliConnections: ProviderConnectionOption[];
  cliDetected: boolean;
  defaultTransport: ManagedCliTransport;
}

export interface DesktopWindowClientItem {
  id: string;
  avatarId: string;
  name: string;
  shortName: string;
  color: string;
  detected: boolean;
  hasDesktopApp: boolean;
  guiPrimary: boolean;
  isCustom: boolean;
  online: boolean;
  mcpClientId?: string;
  mcpStatus?: McpClientConfigStatus;
  detailPath?: string | null;
  notice?: string;
}

const DEFAULT_JOIN_NAME_PLACEHOLDER = '你的名字';

const DESKTOP_GUI_MCP_CLIENT_IDS = new Set([
  'antigravity',
  'cursor',
  'qoder',
  'qoder-cn',
  'codebuddy',
  'workbuddy',
  'trae',
  'trae-cn',
  'windsurf',
  'codex',
  'claude',
]);

export function isManagedCliTransport(transport: Transport): transport is ManagedCliTransport {
  return transport === 'app_server' || transport === 'acp' || transport === 'cli';
}

/**
 * Build the provider list strictly for ConnectModal Tab 1 ("Managed CLI").
 *
 * Excludes pure external-window / API providers and never selects or exposes
 * `mcp_window` as a transport option. Detection reflects whether at least one
 * runnable local CLI / App Server / ACP binary is actually available.
 */
export function buildCliModalProviders(params: {
  discoveredAgents: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  storageInfo?: StorageInfo | null;
}): CliModalProviderItem[] {
  const { toolProviders, customProviders } = buildProviderDefinitions(params);
  const items: CliModalProviderItem[] = [];

  for (const def of [...customProviders, ...toolProviders]) {
    const cliConnections = def.connections.filter((c) => isManagedCliTransport(c.transport));
    if (cliConnections.length === 0) continue;

    const cliDetected = cliConnections.some((c) => c.available);
    const activeMatch = isManagedCliTransport(def.activeTransport)
      ? cliConnections.find((c) => c.transport === def.activeTransport)
      : undefined;
    const firstAvailable = cliConnections.find((c) => c.available);
    const defaultConn = activeMatch ?? firstAvailable ?? cliConnections[0];

    items.push({
      def,
      cliConnections,
      cliDetected,
      defaultTransport: defaultConn.transport as ManagedCliTransport,
    });
  }

  items.sort((a, b) => {
    const aCustom = a.def.customConfig ? 1 : 0;
    const bCustom = b.def.customConfig ? 1 : 0;
    if (aCustom !== bCustom) return bCustom - aCustom;
    if (a.cliDetected !== b.cliDetected) return Number(b.cliDetected) - Number(a.cliDetected);
    return a.def.name.localeCompare(b.def.name);
  });

  return items;
}

/**
 * Build the desktop GUI / external window client list for ConnectModal Tab 2
 * ("Desktop & Window").
 *
 * Consolidates installed desktop GUI apps (Cursor, Antigravity, Qoder, Codex.app,
 * Claude.app, Windsurf, etc.), configured MCP desktop clients, and custom
 * `mcp_window` providers.
 */
export function buildDesktopWindowClients(params: {
  discoveredAgents: DiscoveredAgent[];
  appSettings?: AppSettings | null;
  storageInfo?: StorageInfo | null;
  agents?: AgentProfile[];
  liveTelemetry?: AgentMcpTelemetry[];
}): {
  detected: DesktopWindowClientItem[];
  undetected: DesktopWindowClientItem[];
} {
  const { toolProviders, customProviders } = buildProviderDefinitions({
    discoveredAgents: params.discoveredAgents,
    appSettings: params.appSettings,
    storageInfo: params.storageInfo,
  });

  const discoveredById = new Map(params.discoveredAgents.map((entry) => [entry.id, entry]));
  const mcpClientById = new Map(
    (params.storageInfo?.mcpClients ?? []).map((client) => [client.id, client])
  );

  const onlineNames = new Set<string>();
  for (const agent of params.agents ?? []) {
    if (
      agent.provider === 'mcp_external' &&
      (agent.status === 'listening' || agent.status === 'working')
    ) {
      onlineNames.add(agent.name.trim().toLowerCase());
    }
  }
  for (const entry of params.liveTelemetry ?? []) {
    if (entry.isWaiting) {
      onlineNames.add(entry.agentName.trim().toLowerCase());
    }
  }

  const isClientOnline = (name: string, shortName: string, id: string): boolean => {
    const candidates = [shortName, name, id].map((v) => v.trim().toLowerCase()).filter(Boolean);
    for (const active of onlineNames) {
      if (candidates.some((cand) => active === cand || active.includes(cand))) {
        return true;
      }
    }
    return false;
  };

  const items: DesktopWindowClientItem[] = [];
  const seenMcpClientIds = new Set<string>();

  for (const custom of customProviders) {
    if (custom.activeTransport !== 'mcp_window') continue;
    const online = isClientOnline(custom.name, custom.shortName, custom.id);
    items.push({
      id: custom.id,
      avatarId: custom.id,
      name: custom.name,
      shortName: custom.shortName,
      color: custom.color,
      detected: true,
      hasDesktopApp: true,
      guiPrimary: true,
      isCustom: true,
      online,
      detailPath: null,
    });
  }

  for (const def of toolProviders) {
    const windowConn = def.connections.find((c) => c.transport === 'mcp_window');
    if (!windowConn) continue;

    const entry = discoveredById.get(def.id);
    const cliAvailable = def.connections.some(
      (c) => isManagedCliTransport(c.transport) && c.available
    );
    const mcpClientId = windowConn.mcpClientId;
    if (mcpClientId) seenMcpClientIds.add(mcpClientId);
    const mcpClient = mcpClientId ? mcpClientById.get(mcpClientId) : undefined;
    const mcpConfigured = mcpClient?.status === 'configured';

    const hasMacAppBundle = Boolean(entry?.appPath);
    const hasGuiApp = hasMacAppBundle || Boolean(entry?.appInstalled && !cliAvailable);
    const windowInstalled = Boolean(entry?.appInstalled || mcpClient?.detected);
    const isDesktopCandidate =
      hasMacAppBundle ||
      Boolean(entry?.appInstalled) ||
      Boolean(mcpClientId && DESKTOP_GUI_MCP_CLIENT_IDS.has(mcpClientId));

    if (!isDesktopCandidate) continue;

    // On macOS, a CLI-only install (e.g. `claude` CLI without `Claude.app`) sets
    // `appInstalled: true` via `~/.claude` configDirHint while `appPath` is null.
    // Only treat it as a detected desktop GUI app when an actual `.app` bundle
    // exists, when no runnable CLI exists (GUI-only), when `mcp_window` is the
    // tool's autoTransport and it is installed (e.g. Antigravity), or when MCP
    // is explicitly configured.
    const detected =
      hasGuiApp ||
      (def.autoTransport === 'mcp_window' && windowInstalled) ||
      mcpConfigured;
    const guiPrimary = !cliAvailable || def.autoTransport === 'mcp_window';
    const online = isClientOnline(def.name, def.shortName, def.id);

    items.push({
      id: def.id,
      avatarId: def.id,
      name: def.name,
      shortName: def.shortName,
      color: def.color,
      detected: detected || online,
      hasDesktopApp: hasGuiApp,
      guiPrimary,
      isCustom: false,
      online,
      mcpClientId,
      mcpStatus: mcpClient?.status,
      detailPath: entry?.appPath ?? mcpClient?.configPath ?? windowConn.detailPath,
      notice: def.notice,
    });
  }

  // Include extra desktop MCP clients not represented in AGENT_CATALOG (e.g. Windsurf)
  for (const client of params.storageInfo?.mcpClients ?? []) {
    if (seenMcpClientIds.has(client.id)) continue;
    if (!DESKTOP_GUI_MCP_CLIENT_IDS.has(client.id)) continue;
    const online = isClientOnline(client.label, client.label, client.id);
    items.push({
      id: `mcp:${client.id}`,
      avatarId: client.id,
      name: client.label,
      shortName: client.label,
      color: '#64748b',
      detected: client.detected || client.status !== 'missing' || online,
      hasDesktopApp: client.detected,
      guiPrimary: true,
      isCustom: false,
      online,
      mcpClientId: client.id,
      mcpStatus: client.status,
      detailPath: client.configPath,
    });
  }

  const sortClients = (list: DesktopWindowClientItem[]) =>
    list.sort((a, b) => {
      if (a.online !== b.online) return Number(b.online) - Number(a.online);
      if (a.isCustom !== b.isCustom) return Number(b.isCustom) - Number(a.isCustom);
      if (a.guiPrimary !== b.guiPrimary) return Number(b.guiPrimary) - Number(a.guiPrimary);
      if (a.hasDesktopApp !== b.hasDesktopApp) {
        return Number(b.hasDesktopApp) - Number(a.hasDesktopApp);
      }
      return a.name.localeCompare(b.name);
    });

  const detected = sortClients(items.filter((item) => item.detected));
  const undetected = sortClients(items.filter((item) => !item.detected));

  return { detected, undetected };
}

/**
 * Substitute the generic member-name placeholder in a local join prompt with
 * the chosen desktop client's short name (e.g. "Cursor", "Antigravity", "Qoder").
 */
export function formatJoinPromptForClient(
  baseJoinPrompt: string,
  clientShortName?: string | null
): string {
  const safeName = (clientShortName ?? '')
    .replace(/["'`\r\n]+/g, '')
    .trim();
  if (!safeName) return baseJoinPrompt;
  return baseJoinPrompt.split(DEFAULT_JOIN_NAME_PLACEHOLDER).join(safeName);
}
