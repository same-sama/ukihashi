import { defineMessages } from '../../../shared/i18n';

export const modalsMessages = defineMessages({
  // Common actions
  commonClose: {
    'zh-CN': '关闭',
    'en-US': 'Close',
    'ja-JP': '閉じる',
  },
  commonCancel: {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  commonSave: {
    'zh-CN': '保存',
    'en-US': 'Save',
    'ja-JP': '保存',
  },
  commonSaving: {
    'zh-CN': '保存中…',
    'en-US': 'Saving…',
    'ja-JP': '保存中…',
  },
  commonCopy: {
    'zh-CN': '复制',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  commonCopied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済',
  },
  commonOpen: {
    'zh-CN': '打开',
    'en-US': 'Open',
    'ja-JP': '開く',
  },
  commonChange: {
    'zh-CN': '更改',
    'en-US': 'Change',
    'ja-JP': '変更',
  },
  commonClear: {
    'zh-CN': '清除',
    'en-US': 'Clear',
    'ja-JP': '解除',
  },

  // Connection mode cards
  connModeCliTitle: {
    'zh-CN': '本机托管 CLI',
    'en-US': 'Managed CLI',
    'ja-JP': 'ローカル CLI',
  },
  connModeCliSubtitle: {
    'zh-CN': 'CLI / App Server / ACP',
    'en-US': 'CLI, App Server & ACP',
    'ja-JP': 'CLI / App Server / ACP',
  },
  connModeCliBadge: {
    'zh-CN': '推荐',
    'en-US': 'Recommended',
    'ja-JP': '推奨',
  },
  connModeMcpTitle: {
    'zh-CN': '桌面端 / 外部窗口',
    'en-US': 'Desktop & Window',
    'ja-JP': 'デスクトップ / 外部窓',
  },
  connModeMcpSubtitle: {
    'zh-CN': 'GUI 窗口 · 指令或 MCP',
    'en-US': 'GUI apps · prompt or MCP',
    'ja-JP': 'GUI 窓・指令 / MCP',
  },
  connModeApiTitle: {
    'zh-CN': '模型 API',
    'en-US': 'Model API',
    'ja-JP': 'モデル API',
  },
  connModeApiSubtitle: {
    'zh-CN': 'OpenAI / Gemini / 兼容端点',
    'en-US': 'OpenAI / Gemini / compatible',
    'ja-JP': 'OpenAI / Gemini / 互換',
  },

  // Provider badge labels
  providerMcpExternal: {
    'zh-CN': '外部窗口直连',
    'en-US': 'External Window',
    'ja-JP': '外部ウィンドウ',
  },
  providerCodexAppServer: {
    'zh-CN': 'Codex App Server',
    'en-US': 'Codex App Server',
    'ja-JP': 'Codex App Server',
  },
  providerAcpCli: {
    'zh-CN': 'ACP 通用协议',
    'en-US': 'Generic ACP',
    'ja-JP': '汎用 ACP',
  },
  providerCodexCli: {
    'zh-CN': 'Codex CLI',
    'en-US': 'Codex CLI',
    'ja-JP': 'Codex CLI',
  },
  providerAntigravityCli: {
    'zh-CN': 'Antigravity CLI',
    'en-US': 'Antigravity CLI',
    'ja-JP': 'Antigravity CLI',
  },
  providerClaudeCli: {
    'zh-CN': 'Claude CLI',
    'en-US': 'Claude CLI',
    'ja-JP': 'Claude CLI',
  },
  providerDeepseekCli: {
    'zh-CN': 'DeepSeek Harness CLI',
    'en-US': 'DeepSeek Harness CLI',
    'ja-JP': 'DeepSeek Harness CLI',
  },
  providerCustomCli: {
    'zh-CN': '自定义 CLI',
    'en-US': 'Custom CLI',
    'ja-JP': 'カスタム CLI',
  },
  providerOpenaiApi: {
    'zh-CN': 'OpenAI API',
    'en-US': 'OpenAI API',
    'ja-JP': 'OpenAI API',
  },
  providerGeminiApi: {
    'zh-CN': 'Gemini API',
    'en-US': 'Gemini API',
    'ja-JP': 'Gemini API',
  },
  providerMock: {
    'zh-CN': 'Mock 演示',
    'en-US': 'Mock Demo',
    'ja-JP': 'Mock デモ',
  },

  // ConnectModal
  connectTitle: {
    'zh-CN': '接入 Provider',
    'en-US': 'Connect Provider',
    'ja-JP': 'Provider を接続',
  },
  connectApiOpenaiSubtitle: {
    'zh-CN': 'GPT / 兼容端点',
    'en-US': 'GPT / compatible endpoint',
    'ja-JP': 'GPT / 互換エンドポイント',
  },
  connectApiGeminiSubtitle: {
    'zh-CN': 'Gemini 2.5 / 3',
    'en-US': 'Gemini 2.5 / 3',
    'ja-JP': 'Gemini 2.5 / 3',
  },
  connectSelectRoomFirst: {
    'zh-CN': '请先选择房间',
    'en-US': 'Select a room first',
    'ja-JP': '先にルームを選択してください',
  },
  connectSearchPlaceholder: {
    'zh-CN': '搜索本机 CLI（如 Claude、Codex、dsh、Gemini…）',
    'en-US': 'Search local CLIs (e.g. Claude, Codex, dsh, Gemini…)',
    'ja-JP': 'ローカル CLI を検索（例: Claude、Codex、dsh、Gemini…）',
  },
  connectNotFoundInPath: {
    'zh-CN': '本机未检测到',
    'en-US': 'Not detected locally',
    'ja-JP': 'ローカル未検出',
  },
  connectStatusInstalled: {
    'zh-CN': '可直接运行',
    'en-US': 'Ready',
    'ja-JP': '直接起動可',
  },
  connectStatusDesktop: {
    'zh-CN': '桌面端 · 复制指令接入',
    'en-US': 'Desktop app · command connect',
    'ja-JP': 'デスクトップ・コマンド接続',
  },
  connectStatusNotDetected: {
    'zh-CN': '未安装',
    'en-US': 'Not installed',
    'ja-JP': '未導入',
  },
  connectShowUndetected: {
    'zh-CN': '查看未检测到 ({count})',
    'en-US': 'Show undetected ({count})',
    'ja-JP': '未検出を表示 ({count})',
  },
  connectHideUndetected: {
    'zh-CN': '收起未检测到',
    'en-US': 'Hide undetected',
    'ja-JP': '未検出を閉じる',
  },
  connectWindowBtn: {
    'zh-CN': '窗口接入',
    'en-US': 'Connect',
    'ja-JP': '接続',
  },
  connectAdded: {
    'zh-CN': '已加入',
    'en-US': 'Added',
    'ja-JP': '追加済',
  },
  connectAdd: {
    'zh-CN': '加入',
    'en-US': 'Add',
    'ja-JP': '追加',
  },
  connectViaLabel: {
    'zh-CN': '经由',
    'en-US': 'Via',
    'ja-JP': '経由',
  },
  transportShortAppServer: {
    'zh-CN': 'App Server',
    'en-US': 'App Server',
    'ja-JP': 'App Server',
  },
  transportShortAcp: {
    'zh-CN': 'ACP',
    'en-US': 'ACP',
    'ja-JP': 'ACP',
  },
  transportShortCli: {
    'zh-CN': '托管 CLI',
    'en-US': 'Managed CLI',
    'ja-JP': 'ホスト CLI',
  },
  transportShortWindow: {
    'zh-CN': '外部窗口',
    'en-US': 'External window',
    'ja-JP': '外部ウィンドウ',
  },
  transportShortApi: {
    'zh-CN': 'API',
    'en-US': 'API',
    'ja-JP': 'API',
  },
  connectAddCustomBtn: {
    'zh-CN': '添加自定义 Provider（ACP / CLI / OpenAI 兼容 / 外部窗口）',
    'en-US': 'Add custom Provider (ACP / CLI / OpenAI API / External)',
    'ja-JP': 'カスタム Provider を追加（ACP / CLI / API / 外部ウィンドウ）',
  },
  agentViaTransportLabel: {
    'zh-CN': '连接方式',
    'en-US': 'Connection',
    'ja-JP': '接続方式',
  },
  connectNoMatch: {
    'zh-CN': '未匹配到内置项，可使用下方「自定义 ACP / CLI」直接接入',
    'en-US': 'No built-in match. Use Custom ACP / CLI below to connect directly.',
    'ja-JP': '一致する内蔵項目がありません。下の「カスタム ACP / CLI」から直接接続できます。',
  },
  connectImportSessionsTitle: {
    'zh-CN': '导入本机已有对话（续聊）',
    'en-US': 'Import local session (resume)',
    'ja-JP': 'ローカルの既存会話をインポート（再開）',
  },
  connectCollapse: {
    'zh-CN': '收起',
    'en-US': 'Collapse',
    'ja-JP': '折りたたむ',
  },
  connectShowAll: {
    'zh-CN': '全部 ({count})',
    'en-US': 'All ({count})',
    'ja-JP': 'すべて ({count})',
  },
  connectCurrentProject: {
    'zh-CN': '当前项目',
    'en-US': 'Current project',
    'ja-JP': '現在のプロジェクト',
  },
  connectResume: {
    'zh-CN': '续聊',
    'en-US': 'Resume',
    'ja-JP': '再開',
  },
  connectLeadKitTitle: {
    'zh-CN': '主控原生窗模式',
    'en-US': 'Native Lead Window',
    'ja-JP': 'リードネイティブ窓',
  },
  connectLeadKitBadge: {
    'zh-CN': '留在主控窗口直调队友',
    'en-US': 'Call teammates from Lead',
    'ja-JP': 'リード窓から直接連携',
  },
  connectCopyLeadPrompt: {
    'zh-CN': '复制主控口令',
    'en-US': 'Copy lead prompt',
    'ja-JP': 'リード指令をコピー',
  },
  connectUpdateFile: {
    'zh-CN': '更新 {file}',
    'en-US': 'Update {file}',
    'ja-JP': '{file} を更新',
  },
  connectWriteFile: {
    'zh-CN': '写入 {file}',
    'en-US': 'Write {file}',
    'ja-JP': '{file} に書込',
  },
  connectCustomAcp: {
    'zh-CN': '自定义 ACP 命令',
    'en-US': 'Custom ACP command',
    'ja-JP': 'カスタム ACP コマンド',
  },
  connectCustomCli: {
    'zh-CN': '自定义 CLI 模板',
    'en-US': 'Custom CLI template',
    'ja-JP': 'カスタム CLI テンプレート',
  },
  connectBundleError: {
    'zh-CN': '读取失败：{error}',
    'en-US': 'Failed to load: {error}',
    'ja-JP': '読み込み失敗: {error}',
  },
  connectBundleLoading: {
    'zh-CN': '读取配置中…',
    'en-US': 'Loading configuration…',
    'ja-JP': '設定を読み込み中…',
  },

  // McpConnectionDetails
  mcpStatusConfigured: {
    'zh-CN': '已就绪',
    'en-US': 'Ready',
    'ja-JP': '準備完了',
  },
  mcpStatusOutdated: {
    'zh-CN': '可一键升级',
    'en-US': 'Update available',
    'ja-JP': '更新可能',
  },
  mcpStatusMissing: {
    'zh-CN': '尚未配置',
    'en-US': 'Not configured',
    'ja-JP': '未設定',
  },
  mcpClientSetupConfigured: {
    'zh-CN': '本机客户端 MCP 配置',
    'en-US': 'Local client MCP setup',
    'ja-JP': 'ローカルクライアント MCP 設定',
  },
  mcpClientSetupStep1: {
    'zh-CN': '第一步：一键写入本机客户端 MCP 配置',
    'en-US': 'Step 1: Write MCP config to local client',
    'ja-JP': '手順 1：ローカルクライアントへ MCP 設定を書込',
  },
  mcpShowInstalledOnly: {
    'zh-CN': '仅看本机已装',
    'en-US': 'Installed only',
    'ja-JP': '導入済みのみ',
  },
  mcpExpandAll: {
    'zh-CN': '展开全部 ({count})',
    'en-US': 'Show all ({count})',
    'ja-JP': 'すべて表示 ({count})',
  },
  mcpActionWriting: {
    'zh-CN': '写入中…',
    'en-US': 'Writing…',
    'ja-JP': '書込中…',
  },
  mcpActionUpgrade: {
    'zh-CN': '升级',
    'en-US': 'Upgrade',
    'ja-JP': '更新',
  },
  mcpActionReconfigure: {
    'zh-CN': '重配',
    'en-US': 'Reconfig',
    'ja-JP': '再設定',
  },
  mcpActionConfigure: {
    'zh-CN': '配置',
    'en-US': 'Configure',
    'ja-JP': '設定',
  },
  mcpJoinPromptStep2: {
    'zh-CN': '粘贴给任意桌面端窗口（免配 MCP · 后台挂机）',
    'en-US': 'Paste into any desktop window (no MCP · persistent wait)',
    'ja-JP': '外部ウィンドウに貼り付けるだけ（MCP不要・常駐待機）',
  },
  mcpJoinPromptForClient: {
    'zh-CN': '粘贴到 {name} 窗口（免配 MCP · 后台挂机）',
    'en-US': 'Paste into {name} window (no MCP · persistent wait)',
    'ja-JP': '{name} ウィンドウに貼り付け（MCP不要・常駐待機）',
  },
  mcpResetGenericClient: {
    'zh-CN': '切回通用',
    'en-US': 'Generic',
    'ja-JP': '汎用へ',
  },
  mcpDetectedDesktopTitle: {
    'zh-CN': '本机已检测桌面端',
    'en-US': 'Detected desktop apps',
    'ja-JP': '検出済みデスクトップ',
  },
  mcpDesktopClientsTitle: {
    'zh-CN': '桌面端 / 外部窗口',
    'en-US': 'Desktop & external apps',
    'ja-JP': 'デスクトップ / 外部アプリ',
  },
  mcpShowDetectedOnly: {
    'zh-CN': '仅看已检测',
    'en-US': 'Detected only',
    'ja-JP': '検出済みのみ',
  },
  mcpDesktopOnline: {
    'zh-CN': '已在线监听',
    'en-US': 'Online & listening',
    'ja-JP': 'オンライン待機中',
  },
  mcpDesktopMcpReady: {
    'zh-CN': '桌面端 · MCP 已就绪',
    'en-US': 'Desktop · MCP ready',
    'ja-JP': 'デスクトップ・MCP 済',
  },
  mcpDesktopPasteReady: {
    'zh-CN': '桌面端 · 粘贴指令接入',
    'en-US': 'Desktop · paste prompt',
    'ja-JP': 'デスクトップ・指令接続',
  },
  mcpDesktopCustom: {
    'zh-CN': '自定义外部窗口',
    'en-US': 'Custom external window',
    'ja-JP': 'カスタム外部窓',
  },
  mcpJoinPromptAfterSetup: {
    'zh-CN': '直接复制给任意桌面端窗口（免配 MCP · 后台持久挂机）',
    'en-US': 'Paste into any desktop window (no MCP setup · persistent wait)',
    'ja-JP': '外部ウィンドウに貼り付けるだけ（MCP不要・常駐待機）',
  },
  mcpCopyPrompt: {
    'zh-CN': '复制指令',
    'en-US': 'Copy prompt',
    'ja-JP': '指令をコピー',
  },
  mcpOpenDirHint: {
    'zh-CN': '建议在外部窗口先打开目录 {path} 再粘贴接入',
    'en-US': 'Open {path} in the external window before pasting.',
    'ja-JP': '外部ウィンドウで先に {path} を開いてから貼り付けてください。',
  },
  mcpTabLocal: {
    'zh-CN': '本机窗口',
    'en-US': 'Local window',
    'ja-JP': 'ローカル',
  },
  mcpTabRemote: {
    'zh-CN': '跨电脑联机',
    'en-US': 'Remote link',
    'ja-JP': 'リモート連携',
  },
  mcpBridgeOnline: {
    'zh-CN': '网桥已启动 · {ms}ms',
    'en-US': 'Bridge online · {ms}ms',
    'ja-JP': 'ブリッジ稼働中 · {ms}ms',
  },
  mcpBridgeError: {
    'zh-CN': '网桥连接异常',
    'en-US': 'Bridge error',
    'ja-JP': 'ブリッジ接続異常',
  },
  mcpBridgeChecking: {
    'zh-CN': '检测中…',
    'en-US': 'Checking…',
    'ja-JP': '確認中…',
  },
  mcpMembersOnline: {
    'zh-CN': '已有 {count} 个成员在线接单',
    'en-US': '{count} online & ready',
    'ja-JP': '{count} 人がオンライン待機中',
  },
  mcpNoMembersListening: {
    'zh-CN': '尚无成员挂起监听',
    'en-US': 'No members listening yet',
    'ja-JP': '待機中のメンバーなし',
  },
  mcpRetest: {
    'zh-CN': '重测',
    'en-US': 'Retest',
    'ja-JP': '再テスト',
  },
  mcpBridgeLegacy: {
    'zh-CN': '旧版',
    'en-US': 'Legacy',
    'ja-JP': '旧版',
  },
  mcpTelemetryWaiting: {
    'zh-CN': '挂起中',
    'en-US': 'Listening',
    'ja-JP': '待機中',
  },
  mcpTelemetryIdle: {
    'zh-CN': '未挂起',
    'en-US': 'Idle',
    'ja-JP': '未待機',
  },
  mcpPingSending: {
    'zh-CN': '发送中…',
    'en-US': 'Sending…',
    'ja-JP': '送信中…',
  },
  mcpPingTest: {
    'zh-CN': '测唤醒',
    'en-US': 'Ping',
    'ja-JP': '起動テスト',
  },
  mcpToggleDiagnostics: {
    'zh-CN': '可选：MCP 配置与诊断（无终端客户端 / 调试用）',
    'en-US': 'Optional: MCP config & diagnostics',
    'ja-JP': '任意：MCP 設定と診断',
  },
  mcpHookTitle: {
    'zh-CN': '原生状态探针 (Hook)',
    'en-US': 'Native status probes (Hook)',
    'ja-JP': 'ネイティブ状態プローブ (Hook)',
  },
  mcpHookDesc: {
    'zh-CN': '感知工具执行与回合结束',
    'en-US': 'Detect tool calls & turn completion',
    'ja-JP': 'ツール実行とターン終了を検知',
  },
  mcpHookRemove: {
    'zh-CN': '移除',
    'en-US': 'Remove',
    'ja-JP': '削除',
  },
  mcpHookUpdate: {
    'zh-CN': '更新',
    'en-US': 'Update',
    'ja-JP': '更新',
  },
  mcpHookEnable: {
    'zh-CN': '启用',
    'en-US': 'Enable',
    'ja-JP': '有効化',
  },
  mcpCopyUrlShort: {
    'zh-CN': '地址',
    'en-US': 'URL',
    'ja-JP': 'URL',
  },
  mcpRemoteDisabledNotice: {
    'zh-CN': '当前还未开启「跨电脑联机模式」，外部电脑请求会被拒绝。',
    'en-US': 'Remote link mode is off. Requests from other machines will be rejected.',
    'ja-JP': 'リモート連携モードがオフのため、外部 PC からの接続は拒否されます。',
  },
  mcpGoToSettings: {
    'zh-CN': '去设置开启',
    'en-US': 'Open Settings',
    'ja-JP': '設定で有効化',
  },
  mcpRemoteUrlLabel: {
    'zh-CN': '联机地址（发给朋友的 Ukihashi 或填进下方配置）：',
    'en-US': "Remote URL (share with a peer's Ukihashi or paste below):",
    'ja-JP': '接続先 URL（相手の Ukihashi に共有するか下の設定へ記入）：',
  },
  mcpCopyUrl: {
    'zh-CN': '复制地址',
    'en-US': 'Copy URL',
    'ja-JP': 'URL をコピー',
  },
  mcpRemoteTokenLabel: {
    'zh-CN': '访问密钥 (Bearer Token)：',
    'en-US': 'Access token (Bearer Token):',
    'ja-JP': 'アクセストークン (Bearer Token)：',
  },
  mcpCopyToken: {
    'zh-CN': '复制 Token',
    'en-US': 'Copy Token',
    'ja-JP': 'Token をコピー',
  },
  mcpRemoteCodexTitle: {
    'zh-CN': '朋友电脑的 Codex 配置 (~/.codex/config.toml)',
    'en-US': 'Remote Codex config (~/.codex/config.toml)',
    'ja-JP': '相手 PC の Codex 設定 (~/.codex/config.toml)',
  },
  mcpRemoteAntigravityTitle: {
    'zh-CN': '朋友电脑的 Antigravity 配置 (mcp_config.json)',
    'en-US': 'Remote Antigravity config (mcp_config.json)',
    'ja-JP': '相手 PC の Antigravity 設定 (mcp_config.json)',
  },
  mcpRemoteJoinPromptTitle: {
    'zh-CN': '发给朋友窗口的跨机接入指令',
    'en-US': 'Remote join prompt for external window',
    'ja-JP': '相手ウィンドウ用のリモート接続指令',
  },
  mcpCopyJoinPrompt: {
    'zh-CN': '复制接入指令',
    'en-US': 'Copy join prompt',
    'ja-JP': '接続指令をコピー',
  },

  // JoinRemoteModal
  remoteDefaultGuest: {
    'zh-CN': '访客用户',
    'en-US': 'Guest',
    'ja-JP': 'ゲスト',
  },
  remoteNoRoomsError: {
    'zh-CN': '宿主机当前没有任何可用房间',
    'en-US': 'No available rooms on the host.',
    'ja-JP': 'ホストに利用可能なルームがありません。',
  },
  remoteTitle: {
    'zh-CN': '加入朋友的浮橋房间 (Remote)',
    'en-US': 'Join Remote Ukihashi Room',
    'ja-JP': 'リモート浮橋ルームに参加',
  },
  remoteHostUrlLabel: {
    'zh-CN': '宿主机地址（Tailscale IP / 局域网 / Tunnel）',
    'en-US': 'Host URL (Tailscale IP / LAN / Tunnel)',
    'ja-JP': 'ホスト URL（Tailscale IP / LAN / Tunnel）',
  },
  remoteTokenLabel: {
    'zh-CN': '访问密钥 (Bearer Token)',
    'en-US': 'Access token (Bearer Token)',
    'ja-JP': 'アクセストークン (Bearer Token)',
  },
  remoteAuthorNameLabel: {
    'zh-CN': '你在对方房间的发言署名',
    'en-US': 'Display name in the remote room',
    'ja-JP': '相手ルームでの表示名',
  },
  remoteAuthorNamePlaceholder: {
    'zh-CN': '例如：朋友 / Bob',
    'en-US': 'e.g. Alex / Bob',
    'ja-JP': '例：Alex / ゲスト',
  },
  remoteConnecting: {
    'zh-CN': '连接中…',
    'en-US': 'Connecting…',
    'ja-JP': '接続中…',
  },
  remoteConnect: {
    'zh-CN': '立即联机',
    'en-US': 'Connect',
    'ja-JP': '接続',
  },

  // AgentModal
  agentConfigureTitle: {
    'zh-CN': '配置 {provider}',
    'en-US': 'Configure {provider}',
    'ja-JP': '{provider} を設定',
  },
  agentLeadEngineLockedTitle: {
    'zh-CN': '主控引擎已固定（可随时更换模型与思考强度）',
    'en-US': 'Lead engine is locked (model and effort can be changed anytime).',
    'ja-JP': 'リードのエンジンは固定されています（モデルと推論強度は随時変更可）。',
  },
  agentLeadLockedTitle: {
    'zh-CN': '房间主控已固定，不可移除；如需更换主控请交接到新房间',
    'en-US': 'Room lead is locked and cannot be removed. Hand off to a new room to change the lead.',
    'ja-JP': 'ルームのリードは固定されており削除できません。変更するには新しいルームへ引き継いでください。',
  },
  agentLeadLockedBadge: {
    'zh-CN': '主控 · 固定',
    'en-US': 'Lead · Locked',
    'ja-JP': 'リード · 固定',
  },
  agentNameLabel: {
    'zh-CN': '名称',
    'en-US': 'Name',
    'ja-JP': '名前',
  },
  agentNameHint: {
    'zh-CN': '用于 @点名 与署名',
    'en-US': 'Used for @mentions & signatures',
    'ja-JP': '@メンションと署名に使用',
  },
  agentNamePlaceholder: {
    'zh-CN': '例如 Codex / Qoder / Claude',
    'en-US': 'e.g. Codex / Qoder / Claude',
    'ja-JP': '例: Codex / Qoder / Claude',
  },
  agentExecutableLabel: {
    'zh-CN': '可执行文件',
    'en-US': 'Executable',
    'ja-JP': '実行ファイル',
  },
  agentCommandPlaceholderAcp: {
    'zh-CN': '如 qodercli / kimi',
    'en-US': 'e.g. qodercli / kimi',
    'ja-JP': '例: qodercli / kimi',
  },
  agentCommandPlaceholderCustom: {
    'zh-CN': '命令名或完整路径',
    'en-US': 'Command name or full path',
    'ja-JP': 'コマンド名またはフルパス',
  },
  agentCommandPlaceholderAuto: {
    'zh-CN': '默认自动探测',
    'en-US': 'Auto-detect by default',
    'ja-JP': 'デフォルトで自動検出',
  },
  agentArgsLabelAcp: {
    'zh-CN': 'ACP 启动参数',
    'en-US': 'ACP launch args',
    'ja-JP': 'ACP 起動引数',
  },
  agentArgsLabelTemplate: {
    'zh-CN': '参数模板',
    'en-US': 'Arg template',
    'ja-JP': '引数テンプレート',
  },
  agentArgsPlaceholderExample: {
    'zh-CN': '如 {example}',
    'en-US': 'e.g. {example}',
    'ja-JP': '例: {example}',
  },
  agentCustomModelLabel: {
    'zh-CN': '自定义模型名',
    'en-US': 'Custom model name',
    'ja-JP': 'カスタムモデル名',
  },
  agentCustomModelPlaceholder: {
    'zh-CN': '可手动输入模型 ID',
    'en-US': 'Enter model ID manually',
    'ja-JP': 'モデル ID を手動入力',
  },
  agentBaseUrlPlaceholder: {
    'zh-CN': '默认官方端点',
    'en-US': 'Default official endpoint',
    'ja-JP': '公式エンドポイント（既定）',
  },
  agentApiKeyHint: {
    'zh-CN': '留空则沿用全局或环境变量',
    'en-US': 'Leave blank for global/env key',
    'ja-JP': '空欄で全体設定／環境変数を使用',
  },
  agentSessionIdLabel: {
    'zh-CN': '绑定会话 ID',
    'en-US': 'Bound session ID',
    'ja-JP': '紐付けセッション ID',
  },
  agentSessionIdClear: {
    'zh-CN': '清空新建',
    'en-US': 'Clear & start new',
    'ja-JP': 'クリアして新規作成',
  },
  agentSessionIdHint: {
    'zh-CN': '留空则自动新建',
    'en-US': 'Leave blank to auto-create',
    'ja-JP': '空欄で自動作成',
  },
  agentSessionIdPlaceholder: {
    'zh-CN': '例如 thread / session UUID',
    'en-US': 'e.g. thread / session UUID',
    'ja-JP': '例: thread / session UUID',
  },
  agentSystemPromptLabel: {
    'zh-CN': '角色提示词',
    'en-US': 'Role prompt',
    'ja-JP': 'ロールプロンプト',
  },
  agentSystemPromptHint: {
    'zh-CN': '可选 · 每次唤醒生效',
    'en-US': 'Optional · Applied every turn',
    'ja-JP': '任意 · 毎回の起動時に適用',
  },
  agentSystemPromptPlaceholder: {
    'zh-CN': '例如：专攻前端视觉与动效细节，严格保持极简 macOS 审美，交付前必须自检并附截图…',
    'en-US': 'e.g. Focus on frontend visuals and motion polish, keep minimal macOS aesthetics, verify with screenshots before delivery…',
    'ja-JP': '例：フロントエンドの視覚表現とモーションを担当し、ミニマルな macOS デザインを維持。提出前に自己検証とスクリーンショットを添付…',
  },
  agentHandoffLeadTitle: {
    'zh-CN': '主控与引擎已固定不可移除，可交接到新房间更换主控',
    'en-US': 'Lead and engine are locked and cannot be removed. Hand off to a new room to change the lead.',
    'ja-JP': 'リードとエンジンは固定されており削除できません。新しいルームへ引き継いで変更できます。',
  },
  agentHandoffLeadButton: {
    'zh-CN': '交接换主控…',
    'en-US': 'Hand off lead…',
    'ja-JP': '引き継ぎで変更…',
  },
  agentLeadCannotRemove: {
    'zh-CN': '主控不可移除',
    'en-US': 'Lead cannot be removed',
    'ja-JP': 'リードは削除不可',
  },
  agentConfirmRemove: {
    'zh-CN': '确认移除',
    'en-US': 'Remove',
    'ja-JP': '削除を確定',
  },
  agentCancelRemove: {
    'zh-CN': '算了',
    'en-US': 'Keep',
    'ja-JP': 'やめる',
  },
  agentRemoveMember: {
    'zh-CN': '移除成员',
    'en-US': 'Remove member',
    'ja-JP': 'メンバーを削除',
  },
  agentJoinRoom: {
    'zh-CN': '加入房间',
    'en-US': 'Add to room',
    'ja-JP': 'ルームに追加',
  },

  // RoomSettingsModal
  roomSettingsRuleLine: {
    'zh-CN': '- 严格遵循项目规范：{path}',
    'en-US': '- Strictly follow project rules: {path}',
    'ja-JP': '- プロジェクト規約を厳守：{path}',
  },
  roomSettingsSubtitle: {
    'zh-CN': '房间设置 · 共享规范与接力策略',
    'en-US': 'Room Settings · Shared rules & relay',
    'ja-JP': 'ルーム設定 · 共有規約とリレー方針',
  },
  roomSettingsNameLabel: {
    'zh-CN': '房间名称',
    'en-US': 'Room name',
    'ja-JP': 'ルーム名',
  },
  roomSettingsRepoLabel: {
    'zh-CN': '绑定项目目录',
    'en-US': 'Project folder',
    'ja-JP': 'プロジェクトフォルダ',
  },
  roomSettingsRepoHint: {
    'zh-CN': '限定全员文件改动范围',
    'en-US': 'Scopes file edits for all members',
    'ja-JP': '全員のファイル変更範囲を限定',
  },
  roomSettingsScratchPath: {
    'zh-CN': '临时目录 · {path}',
    'en-US': 'Scratch · {path}',
    'ja-JP': '一時 · {path}',
  },
  roomSettingsUnboundPath: {
    'zh-CN': '未绑定本地目录',
    'en-US': 'No local folder bound',
    'ja-JP': 'ローカルフォルダ未紐付け',
  },
  roomSettingsPromoteToProject: {
    'zh-CN': '转为项目',
    'en-US': 'Promote',
    'ja-JP': 'プロジェクト化',
  },
  roomSettingsSelectFolder: {
    'zh-CN': '选择目录',
    'en-US': 'Choose',
    'ja-JP': '選択',
  },
  roomSettingsRulesLabel: {
    'zh-CN': '共享规范与验收标准',
    'en-US': 'Shared rules & criteria',
    'ja-JP': '共有規約と受入基準',
  },
  roomSettingsRulesHint: {
    'zh-CN': '全员每次唤醒自动注入',
    'en-US': 'Auto-injected every turn',
    'ja-JP': '毎回の起動時に自動注入',
  },
  roomSettingsRulesPlaceholder: {
    'zh-CN': '写给主控与全员的共享规范和验收标准（例：极简 macOS 审美；改完必须跑单测；不达标直接打回返工）',
    'en-US': 'Shared rules and acceptance criteria for the lead and members (e.g. minimal macOS aesthetics; run unit tests after edits; request rework if criteria are not met)',
    'ja-JP': 'リードとメンバー全員向けの共有規約・受入基準（例：ミニマルな macOS デザイン、変更後は単体テスト必須、基準未達は差し戻し）',
  },
  roomSettingsDetectedRules: {
    'zh-CN': '检测到项目规范文件，点击一键挂载给全员：',
    'en-US': 'Project rule files detected. Click to attach for all members:',
    'ja-JP': 'プロジェクト規約ファイルを検出しました。クリックで全員に添付：',
  },
  roomSettingsModeLabel: {
    'zh-CN': '协作模式',
    'en-US': 'Mode',
    'ja-JP': 'モード',
  },
  roomSettingsModeLockedTitle: {
    'zh-CN': '房间创建后模式固定，如需换模式可交接到新房间',
    'en-US': 'Room mode is locked after creation. Hand off to a new room to change modes.',
    'ja-JP': 'ルーム作成後にモードは変更できません。変更するには新しいルームへ引き継いでください。',
  },
  modeCoordinator: {
    'zh-CN': '主控模式',
    'en-US': 'Coordinator mode',
    'ja-JP': 'リードモード',
  },
  modePeer: {
    'zh-CN': '平级模式',
    'en-US': 'Peer mode',
    'ja-JP': 'ピアモード',
  },
  roomSettingsHandoffButton: {
    'zh-CN': '交接到新房间…',
    'en-US': 'Hand off to new room…',
    'ja-JP': '新しいルームへ引き継ぎ…',
  },
  roomSettingsAutoRelayLimit: {
    'zh-CN': '自动接力上限',
    'en-US': 'Auto-relay limit',
    'ja-JP': '自動リレー上限',
  },
  roomSettingsSmartStop: {
    'zh-CN': '智能收口',
    'en-US': 'Smart stop',
    'ja-JP': 'スマート終了',
  },
  roomSettingsWorkerAssign: {
    'zh-CN': '执行成员分配',
    'en-US': 'Worker assignment',
    'ja-JP': 'ワーカー割当',
  },
  roomSettingsWorkerManual: {
    'zh-CN': '我来指定',
    'en-US': 'Manual',
    'ja-JP': '手動指定',
  },
  roomSettingsWorkerAuto: {
    'zh-CN': '主控自主选',
    'en-US': 'Lead auto',
    'ja-JP': 'リード自動',
  },
  roomSettingsPeerStrategy: {
    'zh-CN': '平级唤醒策略',
    'en-US': 'Peer wake strategy',
    'ja-JP': 'ピア起動方針',
  },
  roomSettingsStrategyMention: {
    'zh-CN': '@点名',
    'en-US': '@Mention',
    'ja-JP': '@メンション',
  },
  roomSettingsStrategyRoundRobin: {
    'zh-CN': '轮转',
    'en-US': 'Round-robin',
    'ja-JP': '順番',
  },
  roomSettingsStrategyBroadcast: {
    'zh-CN': '广播',
    'en-US': 'Broadcast',
    'ja-JP': '全員',
  },

  // DiffModal
  diffEmpty: {
    'zh-CN': '暂无 Diff 改动',
    'en-US': 'No diff changes',
    'ja-JP': 'Diff の変更はありません',
  },

  // PromoteScratchModal
  promoteSelectTargetError: {
    'zh-CN': '请先选择目标项目目录',
    'en-US': 'Please choose a target project folder first.',
    'ja-JP': '先に対象プロジェクトフォルダを選択してください。',
  },
  promoteFailedFallback: {
    'zh-CN': '转为正式项目失败',
    'en-US': 'Failed to promote to project.',
    'ja-JP': 'プロジェクトへの昇格に失敗しました。',
  },
  promoteTitle: {
    'zh-CN': '转为正式项目',
    'en-US': 'Promote to Project',
    'ja-JP': 'プロジェクトへ昇格',
  },
  promoteSubtitle: {
    'zh-CN': '将房间「{name}」的临时目录升级为受管项目',
    'en-US': 'Upgrade the scratch folder of room "{name}" to a managed project',
    'ja-JP': 'ルーム「{name}」の一時フォルダを管理対象プロジェクトに昇格',
  },
  promoteInPlaceTitle: {
    'zh-CN': '原地转为项目',
    'en-US': 'Promote in place',
    'ja-JP': 'その場でプロジェクト化',
  },
  promoteInPlaceDesc: {
    'zh-CN': '直接将当前临时目录绑定为正式项目，文件路径保持不变。',
    'en-US': 'Bind the current scratch folder directly as a project. File paths stay unchanged.',
    'ja-JP': '現在の一時フォルダをそのままプロジェクトとして紐付けます。ファイルパスは変わりません。',
  },
  promoteTargetDirTitle: {
    'zh-CN': '绑定到已有文件夹',
    'en-US': 'Bind to existing folder',
    'ja-JP': '既存フォルダに紐付け',
  },
  promoteTargetDirDesc: {
    'zh-CN': '选择电脑上的目标目录作为项目目录，原临时目录保留不删。',
    'en-US': 'Choose a folder on your computer as the project folder. The original scratch folder is kept.',
    'ja-JP': 'PC 上のフォルダをプロジェクトフォルダとして選択します。元の一時フォルダは削除されません。',
  },
  promoteNoTargetSelected: {
    'zh-CN': '尚未选择目录',
    'en-US': 'No folder selected',
    'ja-JP': 'フォルダ未選択',
  },
  promoteChangeFolder: {
    'zh-CN': '更换',
    'en-US': 'Change',
    'ja-JP': '変更',
  },
  promoteChooseFolder: {
    'zh-CN': '选择目录',
    'en-US': 'Choose folder',
    'ja-JP': 'フォルダを選択',
  },
  promoteCopyFiles: {
    'zh-CN': '将临时目录中的 {count} 个文件复制到目标目录（重名自动保留）',
    'en-US': 'Copy {count} file(s) from the scratch folder to the target folder (keep duplicates)',
    'ja-JP': '一時フォルダ内の {count} 件のファイルを対象フォルダへコピー（同名ファイルは保持）',
  },
  promoteInitGit: {
    'zh-CN': '同时初始化 Git 仓库（若尚无 .git，执行 git init）',
    'en-US': 'Also initialize a Git repository (runs git init if .git is missing)',
    'ja-JP': 'Git リポジトリも初期化する（.git がなければ git init を実行）',
  },
  promoteSubmitting: {
    'zh-CN': '处理中…',
    'en-US': 'Processing…',
    'ja-JP': '処理中…',
  },
  promoteConfirm: {
    'zh-CN': '确认转为项目',
    'en-US': 'Promote to Project',
    'ja-JP': 'プロジェクト化を確定',
  },
});

export type ModalsMessageKey = keyof typeof modalsMessages;
