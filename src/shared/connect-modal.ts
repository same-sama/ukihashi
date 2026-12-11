import type { ResolvedLocale } from './i18n';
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

export const JOIN_NAME_PLACEHOLDERS: Record<ResolvedLocale, string> = {
  'zh-CN': '你的名字',
  'en-US': 'YourName',
  'ja-JP': 'あなたの名前',
};

const ALL_JOIN_NAME_PLACEHOLDERS = Object.values(JOIN_NAME_PLACEHOLDERS);

export function getRemoteMcpPlaceholders(locale: ResolvedLocale = 'zh-CN'): {
  scriptPath: string;
  hostIp: string;
  fallbackRoomName: string;
} {
  if (locale === 'en-US') {
    return {
      scriptPath: '/path/to/ukihashi-mcp.cjs',
      hostIp: '<HOST_IP>',
      fallbackRoomName: 'Active Room',
    };
  }
  if (locale === 'ja-JP') {
    return {
      scriptPath: '/path/to/ukihashi-mcp.cjs',
      hostIp: '<ホストIP>',
      fallbackRoomName: '現在のルーム',
    };
  }
  return {
    scriptPath: '/路径/到/ukihashi-mcp.cjs',
    hostIp: '<宿主机IP>',
    fallbackRoomName: '当前激活房间',
  };
}

export function buildLocalJoinPrompt(params: {
  roomId?: string | null;
  roomName?: string | null;
  locale?: ResolvedLocale;
}): string {
  const locale = params.locale ?? 'zh-CN';
  const roomId = params.roomId?.trim() || null;
  const roomName = params.roomName?.trim() || getRemoteMcpPlaceholders(locale).fallbackRoomName;
  const placeholder = JOIN_NAME_PLACEHOLDERS[locale];

  if (locale === 'en-US') {
    if (roomId) {
      return `Join Ukihashi room "${roomName}" (roomId: ${roomId}, member: ${placeholder}):\n1) Run \`node ~/.ukihashi/ukihashi-cli.cjs join "${roomId}" "${placeholder}"\` to read the room context and working directory;\n2) Reply with \`node ~/.ukihashi/ukihashi-cli.cjs post "${roomId}" "${placeholder}" "<your reply>"\`;\n3) When done, run \`node ~/.ukihashi/ukihashi-cli.cjs wait "${roomId}" "${placeholder}"\` in the background to stay online until woken by new messages (no MCP setup needed).`;
    }
    return `Join the current Ukihashi room: run \`node ~/.ukihashi/ukihashi-cli.cjs rooms\` to list room IDs, then use \`join / post / wait\` to connect and stay listening in the background (no MCP setup needed).`;
  }

  if (locale === 'ja-JP') {
    if (roomId) {
      return `Ukihashi ルーム「${roomName}」（roomId: ${roomId}、メンバー名: ${placeholder}）に接続：\n1) \`node ~/.ukihashi/ukihashi-cli.cjs join "${roomId}" "${placeholder}"\` を実行してルームの文脈と作業ディレクトリを読み取る；\n2) 発言時は \`node ~/.ukihashi/ukihashi-cli.cjs post "${roomId}" "${placeholder}" "返信内容"\` を実行；\n3) 完了後はバックグラウンドで \`node ~/.ukihashi/ukihashi-cli.cjs wait "${roomId}" "${placeholder}"\` を実行し、新着メッセージまで常駐待機してください（MCP 設定不要）。`;
    }
    return `Ukihashi の現在のルームに接続：\`node ~/.ukihashi/ukihashi-cli.cjs rooms\` でルーム ID を確認し、\`join / post / wait\` コマンドで接続してバックグラウンド常駐待機してください（MCP 設定不要）。`;
  }

  if (roomId) {
    return `接入 Ukihashi 房间「${roomName}」（roomId: ${roomId}，成员名: ${placeholder}）：\n1) 运行 \`node ~/.ukihashi/ukihashi-cli.cjs join "${roomId}" "${placeholder}"\` 读取房间上下文与工作目录；\n2) 需要发言时运行 \`node ~/.ukihashi/ukihashi-cli.cjs post "${roomId}" "${placeholder}" "你的回复"\`；\n3) 完成后在后台运行 \`node ~/.ukihashi/ukihashi-cli.cjs wait "${roomId}" "${placeholder}"\` 持续挂机等待新消息（收到即自动唤醒，无需配 MCP）。`;
  }
  return `接入 Ukihashi 当前房间：运行 \`node ~/.ukihashi/ukihashi-cli.cjs rooms\` 查看房间 ID，再用 \`join / post / wait\` 命令接入并在后台持续挂机等待唤醒（无需配 MCP）。`;
}

export function buildRemoteJoinPrompt(params: {
  roomId?: string | null;
  roomName?: string | null;
  locale?: ResolvedLocale;
}): string {
  const locale = params.locale ?? 'zh-CN';
  const roomId = params.roomId?.trim() || null;
  const roomName = params.roomName?.trim() || getRemoteMcpPlaceholders(locale).fallbackRoomName;

  if (locale === 'en-US') {
    return roomId
      ? `Call ukihashi_join(roomId: "${roomId}", agentName: "YourName") to remotely join the host Ukihashi room "${roomName}". After reading the context, collaborate or call ukihashi_wait_for_turn to stand by.`
      : `Call ukihashi_join(agentName: "YourName") to remotely join the host Ukihashi room. After reading the context, collaborate or call ukihashi_wait_for_turn to stand by.`;
  }

  if (locale === 'ja-JP') {
    return roomId
      ? `ukihashi_join(roomId: "${roomId}", agentName: "あなたの名前") を呼び出してホストの Ukihashi ルーム「${roomName}」にリモート接続し、文脈を確認したうえで協調作業するか ukihashi_wait_for_turn で待機してください。`
      : `ukihashi_join(agentName: "あなたの名前") を呼び出してホストの Ukihashi ルームにリモート接続し、文脈を確認したうえで協調作業するか ukihashi_wait_for_turn で待機してください。`;
  }

  return roomId
    ? `调用 ukihashi_join(roomId: "${roomId}", agentName: "你的专属昵称") 跨机接入房主浮橋室「${roomName}」，看完上下文后按协议协作或调用 ukihashi_wait_for_turn 待命。`
    : `调用 ukihashi_join(agentName: "你的专属昵称") 跨机接入房主浮橋室，看完上下文后按协议协作或调用 ukihashi_wait_for_turn 待命。`;
}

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
 * Substitute the generic member-name placeholder (in zh-CN / en-US / ja-JP) in a
 * local join prompt with the chosen desktop client's short name (e.g. "Cursor").
 */
export function formatJoinPromptForClient(
  baseJoinPrompt: string,
  clientShortName?: string | null
): string {
  const safeName = (clientShortName ?? '')
    .replace(/["'`\r\n]+/g, '')
    .trim();
  if (!safeName) return baseJoinPrompt;
  let result = baseJoinPrompt;
  for (const placeholder of ALL_JOIN_NAME_PLACEHOLDERS) {
    if (result.includes(placeholder)) {
      result = result.split(placeholder).join(safeName);
    }
  }
  return result;
}
