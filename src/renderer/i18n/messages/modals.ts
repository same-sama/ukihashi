import { defineMessages } from '../../../shared/i18n';

export const modalsMessages = defineMessages({
  nativeCodexPermissions: {
    'zh-CN': '在输入框旁切换 Codex 原生权限，下轮生效。当前确认请求仍需处理。',
    'en-US': 'Change native Codex permissions in the composer for the next turn. Pending requests remain unchanged.',
    'ja-JP': '入力欄で Codex の権限を変更できます。次のターンから適用され、現在の確認には影響しません。',
  },
  nativeAgentPermissions: {
    'zh-CN': '桌面端权限请在原应用的会话中调整。支持切换的 CLI 会在输入框旁显示权限菜单。',
    'en-US': 'Manage desktop permissions in the original app. Supported CLIs show a permissions menu in the composer.',
    'ja-JP': 'デスクトップの権限は元のアプリで変更してください。対応する CLI では入力欄に権限メニューが表示されます。',
  },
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
    'zh-CN': "本机 CLI",
    'en-US': "Local CLI",
    'ja-JP': "ローカル CLI",
  },
  connModeCliSubtitle: {
    'zh-CN': "新建、接入或恢复会话",
    'en-US': "New, live or saved chat",
    'ja-JP': "新規・接続・再開",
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
    'zh-CN': '添加协作成员',
    'en-US': 'Add a collaborator',
    'ja-JP': 'メンバーを追加',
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
  cliChoice: {
    'zh-CN': "CLI 会话接入方式",
    'en-US': "CLI session options",
    'ja-JP': "CLI の接続方法",
  },
  cliNew: {
    'zh-CN': "新建会话",
    'en-US': "New session",
    'ja-JP': "新規作成",
  },
  cliRunning: {
    'zh-CN': "接入当前会话",
    'en-US': "Join from terminal",
    'ja-JP': "使用中の会話",
  },
  cliHistory: {
    'zh-CN': "恢复历史对话",
    'en-US': "Resume history",
    'ja-JP': "履歴から再開",
  },
  cliNewHint: {
    'zh-CN': "选择工具后，由 Ukihashi 托管。收到任务时，会在房间分配的目录中开启空白对话。",
    'en-US': "Choose a tool. When assigned work, Ukihashi starts a fresh conversation in the room workspace.",
    'ja-JP': "ツールを選んでください。タスクを受け取ると、ルームの作業場所で新しい会話を開始します。",
  },
  cliRunningHint: {
    'zh-CN': "让终端里的 AI 从原会话加入，保留当前目录和分支，不会重复启动。",
    'en-US': "Already working in a terminal? Join from that chat and keep its directory and branch. Ukihashi won't start a second agent.",
    'ja-JP': "ターミナルで作業中の場合、元の会話から参加するとディレクトリとブランチを維持できます。別の AI は起動しません。",
  },
  cliMemberName: {
    'zh-CN': "房间成员名",
    'en-US': "Member name",
    'ja-JP': "メンバー名",
  },
  cliNamePlaceholder: {
    'zh-CN': "输入或点选名称",
    'en-US': "Type or pick a name",
    'ja-JP': "入力または選択",
  },
  cliInvalidName: {
    'zh-CN': "请使用字母、汉字或数字开头，可含空格、点、短横线和下划线。请避开用户和系统保留名。",
    'en-US': "Start with a letter or number. Spaces, dots, hyphens and underscores are allowed. Avoid reserved names.",
    'ja-JP': "先頭は文字か数字にしてください。空白、ピリオド、ハイフン、下線も使えます。予約名は使えません。",
  },
  cliPasteTarget: {
    'zh-CN': "复制后，粘贴到原终端里的 AI 对话框。",
    'en-US': "Paste the prompt into the AI chat in your original terminal.",
    'ja-JP': "元のターミナルの AI チャット欄に貼り付けます。",
  },
  cliPasteHint: {
    'zh-CN': "请勿直接粘贴到命令行。等当前步骤完成或排队发送。AI 执行后才会加入，原任务完成后再监听。",
    'en-US': "Keep it out of the shell prompt. Queue it or wait for a break. The AI joins when it runs the instruction and can listen after its task finishes.",
    'ja-JP': "シェルで直接実行せず、作業の区切りに送るか送信予約してください。AI が指示を実行すると参加し、作業終了後に待機できます。",
  },
  cliPreview: {
    'zh-CN': "预览接入指令",
    'en-US': "Preview prompt",
    'ja-JP': "参加指示を確認",
  },
  copyRetry: {
    'zh-CN': '复制失败，重试',
    'en-US': 'Copy failed. Retry',
    'ja-JP': 'コピー失敗・再試行',
  },
  cliHistoryHint: {
    'zh-CN': "仅适用于已关闭的会话。收到任务后，Ukihashi 会在房间分配的目录中尝试续聊。原终端的命令和未提交修改不会自动迁移。",
    'en-US': "Closed the original chat? Pick a conversation. On assignment, Ukihashi tries to resume it in the room workspace. Running commands and uncommitted files are not transferred.",
    'ja-JP': "元の会話を閉じた場合は履歴を選択してください。タスク受信時にルームの作業場所で再開を試みます。実行中のコマンドや未コミットの変更は引き継ぎません。",
  },
  cliHistorySources: {
    'zh-CN': "本机 Codex 和 Claude Code · 当前项目优先",
    'en-US': "Local Codex and Claude Code · Current project first",
    'ja-JP': "ローカルの Codex と Claude Code・現在のプロジェクトを優先",
  },
  cliRefresh: {
    'zh-CN': "刷新",
    'en-US': "Refresh",
    'ja-JP': "更新",
  },
  cliLoadError: {
    'zh-CN': "无法读取本机历史记录，请刷新重试。",
    'en-US': "Could not load local history. Refresh to retry.",
    'ja-JP': "履歴を読み込めません。更新してください。",
  },
  cliLoading: {
    'zh-CN': "正在读取本机对话…",
    'en-US': "Loading conversations…",
    'ja-JP': "履歴を読み込み中…",
  },
  cliEmpty: {
    'zh-CN': "未找到本机历史对话。终端还开着？请选择「接入当前会话」。",
    'en-US': "No saved chats found. If your terminal is open, choose Join from terminal.",
    'ja-JP': "履歴がありません。ターミナルが開いている場合は「使用中の会話」を選んでください。",
  },
  cliAlreadyBound: {
    'zh-CN': "已绑定成员",
    'en-US': "Already linked",
    'ja-JP': "接続済み",
  },
  cliHistoryWarning: {
    'zh-CN': "无法检测原终端是否仍在工作。请勿同时运行同一对话。",
    'en-US': "Terminal activity is unknown. Avoid running the same chat twice.",
    'ja-JP': "元の端末の状態は確認できません。同じ会話の二重実行を避けてください。",
  },
  cliConfirmResume: {
    'zh-CN': "原会话已关闭，加入房间",
    'en-US': "Original closed — add to room",
    'ja-JP': "元の会話を閉じて参加",
  },
  connectCurrentProject: {
    'zh-CN': '当前项目',
    'en-US': 'Current project',
    'ja-JP': '現在のプロジェクト',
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
    'zh-CN': '已配置',
    'en-US': 'Configured',
    'ja-JP': '設定済み',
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
  guiNewSession: { 'zh-CN': '新会话', 'en-US': 'New conversation', 'ja-JP': '新しい会話' },
  guiExistingSession: { 'zh-CN': '已有会话', 'en-US': 'Existing conversation', 'ja-JP': '既存の会話' },
  guiNewSessionHint: {
    'zh-CN': '使用房间分配的目录，接收新任务',
    'en-US': 'Use the room workspace and listen for tasks',
    'ja-JP': 'ルームの作業環境でタスクを待機',
  },
  guiExistingSessionHint: {
    'zh-CN': '保留原目录和分支，继续当前工作',
    'en-US': 'Keep your directory, branch and current task',
    'ja-JP': '元のディレクトリとブランチで作業を続行',
  },
  guiQueueHint: {
    'zh-CN': '对话忙时请排队发送，或等当前步骤完成后再粘贴。',
    'en-US': 'If busy, queue the prompt or wait for the current step to finish.',
    'ja-JP': '実行中は送信を予約するか、今の処理が終わってから貼り付けてください。',
  },
  guiShareProgress: {
    'zh-CN': '在工作间隙向房间分享一次简短进度',
    'en-US': 'Share one short progress update at a natural break',
    'ja-JP': '作業の区切りで短い進捗を一度だけ共有',
  },
  guiTerminal: { 'zh-CN': '终端指令（免配置）', 'en-US': 'Terminal (no setup)', 'ja-JP': 'ターミナル（設定不要）' },
  guiNativeMcp: { 'zh-CN': '原生 MCP', 'en-US': 'Native MCP', 'ja-JP': 'ネイティブ MCP' },
  guiSettings: { 'zh-CN': 'MCP 与 Hook 设置', 'en-US': 'MCP & hook settings', 'ja-JP': 'MCP とフックの設定' },
  mcpJoinPromptStep2: { 'zh-CN': '粘贴到目标会话', 'en-US': 'Paste into the target conversation', 'ja-JP': '対象の会話に貼り付け' },
  mcpJoinPromptForClient: { 'zh-CN': '粘贴到 {name} 的目标会话', 'en-US': 'Paste into the target {name} conversation', 'ja-JP': '{name} の対象の会話に貼り付け' },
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
    'zh-CN': '客户端 MCP、Hook 与连接诊断',
    'en-US': 'Client MCP, hooks & diagnostics',
    'ja-JP': 'クライアント MCP・フック・接続診断',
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
    'zh-CN': '目录尚无 Git 仓库时初始化，并创建空的初始提交',
    'en-US': 'Initialize Git with an empty first commit if the folder has no repository',
    'ja-JP': 'リポジトリがない場合は Git を初期化し、空の初期コミットを作成する',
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
