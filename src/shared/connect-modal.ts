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
  const wait = cli ? 'wait --timeout 0 --max-reconnect 0' : 'ukihashi_wait_for_turn';
  return {
    'zh-CN': `只加入一次。使用返回的 me.name（可能带编号），后续每次调用都带上 ${auth}。用 ${post} 回复，完成后在后台用 ${wait} 继续监听。空闲时保持监听，不设次数上限。意外断线用原凭证续听。用户断开、急停、会话被接管或凭证失效时停止，勿重新加入或分享凭证。`,
    'en-US': `Join once. Use the returned me.name including any suffix and pass ${auth} on every call. Reply with ${post} and listen with ${wait} in the background. Stay listening while idle with no retry limit. Reuse the private key on network loss. Stop on manual disconnect, emergency stop, takeover or invalid key. Never rejoin automatically.`,
    'ja-JP': `参加は一度だけです。返された me.name（番号を含む）を使い、毎回 ${auth} を指定してください。${post} で返信し、バックグラウンドで ${wait} を実行してください。待機回数は制限せず、通信障害時は同じ非公開キーを使います。手動切断、緊急停止、引き継ぎ、キー失効時は停止し、自動で再参加しないでください。`,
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

function preserveSessionInstructions(locale: ResolvedLocale, native: boolean, share = false): string {
  const key = native ? 'sessionKey' : '--session <sessionKey>';
  const read = native ? 'ukihashi_read_messages' : 'read';
  const wait = native ? 'ukihashi_wait_for_turn' : 'wait';
  const progress = native ? 'ukihashi_post_message (isProgress: true)' : 'post --progress';
  const privacy = {
    'zh-CN': share ? `方便时用 ${progress} 仅发一次简短进度（目标、进展、阻塞），不含原对话、代码、路径或凭证。` : '无需汇报。不要分享原对话、工作内容或凭证。',
    'en-US': share ? `When convenient, send one short update via ${progress} (goal, progress, blockers). Omit chat history, code, paths and keys.` : 'Keep your work, conversation and keys private. No report needed.',
    'ja-JP': share ? `余裕ができたら ${progress} で目標、進捗、課題だけを一度共有してください。会話、コード、パス、キーは含めないでください。` : '報告は不要です。会話、作業内容、キーを共有しないでください。',
  }[locale];
  return {
    'zh-CN': `接入后继续原任务，保持原目录、分支和未提交修改。使用返回的 me.name，后续调用带 ${key}。${privacy} 在方便时用 ${read} 查看消息，原任务完成后再按需用 ${wait} 监听。`,
    'en-US': `Continue your original task in the same directory and branch. Preserve uncommitted edits. Use the returned me.name and pass ${key} on subsequent calls. ${privacy} Use ${read} when convenient. Only use ${wait} after the task finishes if needed.`,
    'ja-JP': `元の作業を続け、ディレクトリ、ブランチ、未コミットの変更を維持してください。以降は返された me.name と ${key} を使います。${privacy} 余裕ができたら ${read} で確認し、元の作業が終わってから必要に応じて ${wait} を使ってください。`,
  }[locale];
}

export function buildExistingSessionPrompt(
  roomId: string, locale: ResolvedLocale, native: boolean, share = false
): string {
  const agentName = JOIN_NAME_PLACEHOLDERS[locale];
  const join = native
    ? `ukihashi_join(${JSON.stringify({roomId, agentName, sessionMode: 'existing'})})`
    : `node ~/.ukihashi/ukihashi-cli.cjs join-existing "${roomId}" "${agentName}"`;
  const intro = {
    'zh-CN': '不要中断当前工作或停止运行中的命令。等到自然间隙，再执行一次以下指令加入 Ukihashi。',
    'en-US': 'Keep working and leave running commands alone. At the next natural break, join Ukihashi once.',
    'ja-JP': '現在の作業や実行中のコマンドを止めず、区切りのよい時点で一度だけ Ukihashi に参加してください。',
  };
  return [intro[locale], join, preserveSessionInstructions(locale, native, share)].join('\n');
}

// The terminal's AI executes this as a shell command. Never interpolate raw input.
export function buildRunningCliPrompt(
  roomId: string, locale: ResolvedLocale, memberName: string, share = false
): string | null {
  const name = memberName.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,47}$/u.test(name) ||
      ['user', 'system', 'ukihashi', '用户', '系统'].includes(name.toLowerCase())) return null;
  return formatJoinPromptForClient(buildExistingSessionPrompt(roomId, locale, false, share), name);
}

export function buildMemberReconnectPrompt(params: {
  roomId: string;
  agentName: string;
  ticket: string;
  locale: ResolvedLocale;
  worktreePath?: string | null;
  existingSession?: boolean;
}): string {
  const { roomId, agentName, ticket, locale, worktreePath } = params;
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const mcp = JSON.stringify({ roomId, agentName, sessionTicket: ticket });
  const intro = {
    'zh-CN': '10 分钟内优先用下方 CLI 在后台持续监听。仅在无法执行本机命令时改用 MCP。只选一种。成功后原会话凭证失效。仅在 join 返回的工作目录中工作。',
    'en-US': 'Within 10 minutes use the CLI for persistent background listening. Use MCP only if local commands are unavailable. Choose one. Success revokes the previous key. Work only in the directory returned by join.',
    'ja-JP': '10 分以内に CLI で常駐待機してください。コマンドを使えない場合のみ MCP を使い、併用しないでください。成功すると以前のキーは無効になります。join が返した作業ディレクトリを使ってください。',
  };
  const existingIntro = {
    'zh-CN': '保持当前工作，在自然间隙优先使用 CLI 接入。仅无法运行本机命令时改用 MCP。指令 10 分钟内有效，成功后原凭证失效。',
    'en-US': 'At a natural break, use one method within 10 minutes. Success revokes the old key.',
    'ja-JP': '作業の区切りに 10 分以内に一方のみ使ってください。接続後に以前のキーは無効になります。',
  };
  return [
    params.existingSession ? existingIntro[locale] : intro[locale],
    !params.existingSession && worktreePath ? `Worktree · ${JSON.stringify(worktreePath)}` : '',
    `CLI · node ~/.ukihashi/ukihashi-cli.cjs join ${quote(roomId)} ${quote(agentName)} --ticket ${ticket}`,
    params.existingSession ? preserveSessionInstructions(locale, false) : sessionInstructions(locale, 'cli'),
    `MCP · ukihashi_join(${mcp})`,
    params.existingSession ? preserveSessionInstructions(locale, true) : sessionInstructions(locale, 'mcp'),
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
