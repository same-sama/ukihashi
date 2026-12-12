import type { ResolvedLocale } from './i18n';
import {
  buildProviderDefinitions,
  type ProviderConnectionOption,
  type ProviderDefinition,
} from './providers';
import type {
  AppSettings,
  DiscoveredAgent,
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

  const bin = 'node ~/.ukihashi/ukihashi-cli.cjs';
  const command = roomId ? `${bin} join "${roomId}" "${placeholder}"` : `${bin} rooms`;
  const first = {
    'zh-CN': `加入「${roomName}」。运行 ${command}${roomId ? '' : '，选定房间后运行 join'}。`,
    'ja-JP': `「${roomName}」に参加します。${command} を実行${roomId ? '' : 'し、ルームを選んで join'}してください。`,
    'en-US': `Join "${roomName}". Run ${command}${roomId ? '' : ', then select a room and run join'}.`,
  };
  return first[locale] + '\n' + sessionInstructions(locale, 'cli');
}

function sessionInstructions(locale: ResolvedLocale, mode: 'cli' | 'mcp') {
  const cli = mode === 'cli';
  const auth = cli ? '--session <sessionKey>' : 'sessionKey';
  const post = cli ? 'post' : 'ukihashi_post_message';
  const wait = cli ? 'wait' : 'ukihashi_wait_for_turn';
  return {
    'zh-CN': `只加入一次。使用返回的 me.name（可能带编号），后续每次调用都带上 ${auth}。用 ${post} 回复，完成后在后台用 ${wait} 继续监听。断线后用原凭证续听，勿分享凭证。`,
    'en-US': `Join once. Use the returned me.name including any suffix and pass ${auth} on every call. Reply with ${post} and listen with ${wait} in the background. Reuse the same key on reconnect. Keep it private.`,
    'ja-JP': `参加は一度だけです。返された me.name（番号を含む）を使い、毎回 ${auth} を指定してください。${post} で返信し、バックグラウンドで ${wait} を実行してください。再接続には同じキーを使い、共有しないでください。`,
  }[locale];
}

export function buildLocalMcpPrompt(roomId: string | null, locale: ResolvedLocale): string {
  const args = JSON.stringify({ roomId: roomId || undefined, agentName: JOIN_NAME_PLACEHOLDERS[locale] });
  return `Ukihashi MCP · ukihashi_join(${args})\n${sessionInstructions(locale, 'mcp')}`;
}

export function buildRemoteJoinPrompt(params: {
  roomId?: string | null;
  roomName?: string | null;
  locale?: ResolvedLocale;
}): string {
  const locale = params.locale ?? 'zh-CN';
  const label = { 'zh-CN': '远程接入', 'en-US': 'Remote room', 'ja-JP': 'リモート接続' }[locale];
  return `${label} ${params.roomName ?? ''}\n${buildLocalMcpPrompt(params.roomId ?? null, locale)}`;
}

export function buildMemberReconnectPrompt(params: {
  roomId: string;
  agentName: string;
  ticket: string;
  locale: ResolvedLocale;
  worktreePath?: string | null;
}): string {
  const { roomId, agentName, ticket, locale, worktreePath } = params;
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const mcp = JSON.stringify({ roomId, agentName, sessionTicket: ticket });
  const intro = {
    'zh-CN': '在 10 分钟内按当前接入方式二选一。成功后原会话凭证失效。仅在 join 返回的工作目录中工作。',
    'en-US': 'Use only one method within 10 minutes. Success revokes the previous key. Work only in the directory returned by join.',
    'ja-JP': '10 分以内にどちらか一方を使ってください。成功すると以前のキーは無効になります。join が返した作業ディレクトリを使ってください。',
  };
  return [
    intro[locale],
    worktreePath ? `Worktree · ${JSON.stringify(worktreePath)}` : '',
    `MCP · ukihashi_join(${mcp})`,
    sessionInstructions(locale, 'mcp'),
    `CLI · node ~/.ukihashi/ukihashi-cli.cjs join ${quote(roomId)} ${quote(agentName)} --ticket ${ticket}`,
    sessionInstructions(locale, 'cli'),
  ].filter(Boolean).join('\n');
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

  const items: DesktopWindowClientItem[] = [];
  const seenMcpClientIds = new Set<string>();

  for (const custom of customProviders) {
    if (custom.activeTransport !== 'mcp_window') continue;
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

    items.push({
      id: def.id,
      avatarId: def.id,
      name: def.name,
      shortName: def.shortName,
      color: def.color,
      detected,
      hasDesktopApp: hasGuiApp,
      guiPrimary,
      isCustom: false,
      detailPath: entry?.appPath ?? mcpClient?.configPath ?? windowConn.detailPath,
      notice: def.notice,
    });
  }

  // Include extra desktop MCP clients not represented in AGENT_CATALOG (e.g. Windsurf)
  for (const client of params.storageInfo?.mcpClients ?? []) {
    if (seenMcpClientIds.has(client.id)) continue;
    if (!DESKTOP_GUI_MCP_CLIENT_IDS.has(client.id)) continue;
    items.push({
      id: `mcp:${client.id}`,
      avatarId: client.id,
      name: client.label,
      shortName: client.label,
      color: '#64748b',
      detected: client.detected || client.status !== 'missing',
      hasDesktopApp: client.detected,
      guiPrimary: true,
      isCustom: false,
      detailPath: client.configPath,
    });
  }

  const sortClients = (list: DesktopWindowClientItem[]) =>
    list.sort((a, b) => {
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
    .replace(/["'`$\\\r\n]+/g, '')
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
