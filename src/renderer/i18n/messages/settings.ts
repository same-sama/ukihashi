import { defineMessages } from '../../../shared/i18n';

export const settingsMessages = defineMessages({
  // Shared labels
  'common.copy': {
    'zh-CN': '复制',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  'common.copied': {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済み',
  },
  'common.copyPrompt': {
    'zh-CN': '复制口令',
    'en-US': 'Copy prompt',
    'ja-JP': '招待文をコピー',
  },
  'common.statusReady': {
    'zh-CN': '已就绪',
    'en-US': 'Ready',
    'ja-JP': '準備完了',
  },
  'common.statusOutdated': {
    'zh-CN': '需升级',
    'en-US': 'Outdated',
    'ja-JP': '要更新',
  },
  'common.statusUnconfigured': {
    'zh-CN': '未配置',
    'en-US': 'Not set',
    'ja-JP': '未設定',
  },
  'common.showSecret': {
    'zh-CN': '显示密钥',
    'en-US': 'Show secret',
    'ja-JP': 'シークレットを表示',
  },
  'common.hideSecret': {
    'zh-CN': '隐藏密钥',
    'en-US': 'Hide secret',
    'ja-JP': 'シークレットを隠す',
  },

  // Left navigation rail
  'nav.back': {
    'zh-CN': '返回工作台',
    'en-US': 'Back to studio',
    'ja-JP': 'スタジオに戻る',
  },
  'nav.heading': {
    'zh-CN': '设置',
    'en-US': 'Settings',
    'ja-JP': '設定',
  },
  'nav.configStatus': {
    'zh-CN': '配置状态',
    'en-US': 'Status',
    'ja-JP': '設定状態',
  },
  'nav.saving': {
    'zh-CN': '正在保存…',
    'en-US': 'Saving…',
    'ja-JP': '保存中…',
  },
  'nav.saved': {
    'zh-CN': '已实时保存',
    'en-US': 'Saved',
    'ja-JP': '保存済み',
  },
  'nav.general.label': {
    'zh-CN': '通用与外观',
    'en-US': 'General & Appearance',
    'ja-JP': '一般・外観',
  },
  'nav.general.desc': {
    'zh-CN': '主题、语言、快捷键与通知',
    'en-US': 'Theme, language & notifications',
    'ja-JP': 'テーマ・言語・ショートカット・通知',
  },
  'nav.agents.label': {
    'zh-CN': 'Provider 与连接',
    'en-US': 'Providers',
    'ja-JP': 'Provider と接続',
  },
  'nav.agents.desc': {
    'zh-CN': '本机工具、模型 API 与连接方式',
    'en-US': 'Local tools, model APIs & transports',
    'ja-JP': 'ローカルツール・モデル API・接続方式',
  },
  'nav.models.label': {
    'zh-CN': '模型 API',
    'en-US': 'Model APIs',
    'ja-JP': 'モデル API',
  },
  'nav.models.desc': {
    'zh-CN': 'OpenAI、Gemini 与兼容端点',
    'en-US': 'OpenAI, Gemini & compatible APIs',
    'ja-JP': 'OpenAI・Gemini・互換エンドポイント',
  },
  'nav.orchestration.label': {
    'zh-CN': '协作与安全',
    'en-US': 'Collaboration & Safety',
    'ja-JP': '協調・セキュリティ',
  },
  'nav.orchestration.desc': {
    'zh-CN': '房间默认策略、Worktree 与审批',
    'en-US': 'Room defaults, Worktree & approvals',
    'ja-JP': 'ルーム既定・Worktree・承認',
  },
  'nav.mcp.label': {
    'zh-CN': '本地服务与远程',
    'en-US': 'Local Service & Remote',
    'ja-JP': 'ローカルサービス・リモート',
  },
  'nav.mcp.desc': {
    'zh-CN': '端口、跨机联机、配对与数据',
    'en-US': 'Port, remote link, pairing & data',
    'ja-JP': 'ポート・リモート接続・ペアリング・データ',
  },
  'nav.guardrails.label': {
    'zh-CN': '安全与审批护栏',
    'en-US': 'Safety & Approvals',
    'ja-JP': '安全・承認ガードレール',
  },
  'nav.guardrails.desc': {
    'zh-CN': '白名单、高危拦截与超时',
    'en-US': 'Allowlist, blocks & timeouts',
    'ja-JP': '許可リスト・遮断・タイムアウト',
  },
  'nav.data.label': {
    'zh-CN': '数据与关于',
    'en-US': 'Data & About',
    'ja-JP': 'データ・バージョン情報',
  },
  'nav.data.desc': {
    'zh-CN': 'SQLite 存储、快捷键与版本',
    'en-US': 'SQLite, shortcuts & version',
    'ja-JP': 'SQLite・ショートカット・版',
  },

  // 1. General & Appearance
  'general.title': {
    'zh-CN': '通用与外观',
    'en-US': 'General & Appearance',
    'ja-JP': '一般・外観',
  },
  'general.subtitle': {
    'zh-CN': '调整界面主题、语言、聊天交互习惯和 macOS 原生系统提醒。',
    'en-US': 'Customize theme, language, chat shortcuts, and native macOS notifications.',
    'ja-JP': 'テーマ、言語、チャット操作、macOS ネイティブ通知を調整します。',
  },
  'general.theme': {
    'zh-CN': '界面主题',
    'en-US': 'Theme',
    'ja-JP': 'テーマ',
  },
  'general.themeDark': {
    'zh-CN': '深色',
    'en-US': 'Dark',
    'ja-JP': 'ダーク',
  },
  'general.themeLight': {
    'zh-CN': '浅色',
    'en-US': 'Light',
    'ja-JP': 'ライト',
  },
  'general.themeSystem': {
    'zh-CN': '跟随系统',
    'en-US': 'System',
    'ja-JP': 'システム',
  },
  'general.language': {
    'zh-CN': '语言',
    'en-US': 'Language',
    'ja-JP': '言語',
  },
  'general.languageSystem': {
    'zh-CN': '跟随系统',
    'en-US': 'Follow system',
    'ja-JP': 'システムに従う',
  },
  'general.languageSystemActive': {
    'zh-CN': '当前：{language}',
    'en-US': 'Active: {language}',
    'ja-JP': '現在：{language}',
  },
  'general.fontSize': { 'zh-CN': '聊天字号', 'en-US': 'Chat font size', 'ja-JP': 'チャット文字サイズ' },
  'general.fontCompact': { 'zh-CN': '小', 'en-US': 'Small', 'ja-JP': '小' },
  'general.fontDefault': { 'zh-CN': '默认', 'en-US': 'Default', 'ja-JP': '標準' },
  'general.fontComfortable': { 'zh-CN': '大', 'en-US': 'Large', 'ja-JP': '大' },
  'general.sendShortcut': {
    'zh-CN': '聊天发送快捷键',
    'en-US': 'Send shortcut',
    'ja-JP': '送信ショートカット',
  },
  'general.shortcutEnter': {
    'zh-CN': 'Enter 发送 / Shift+Enter 换行',
    'en-US': 'Enter to send / Shift+Enter for newline',
    'ja-JP': 'Enter で送信 / Shift+Enter で改行',
  },
  'general.shortcutCmdEnter': {
    'zh-CN': '⌘+Enter 发送 / Enter 换行',
    'en-US': '⌘+Enter to send / Enter for newline',
    'ja-JP': '⌘+Enter で送信 / Enter で改行',
  },
  'general.notifications': {
    'zh-CN': '系统通知提醒',
    'en-US': 'System notifications',
    'ja-JP': 'システム通知',
  },
  'general.notifyHighRiskTitle': {
    'zh-CN': '高危命令审批弹窗通知',
    'en-US': 'High-risk approval alerts',
    'ja-JP': '高リスクコマンド承認通知',
  },
  'general.notifyHighRiskDesc': {
    'zh-CN': '当 Agent 触发 high / critical 风险命令被护栏拦截时发送 macOS 通知',
    'en-US': 'Send a macOS notification when guardrails hold a high or critical command',
    'ja-JP': 'high / critical リスクのコマンドがガードレールで遮断された際に macOS 通知を送信',
  },
  'general.keepAwakeTitle': {
    'zh-CN': '成员工作时防止电脑休眠', 'en-US': 'Keep this computer awake while working', 'ja-JP': 'メンバーの作業中にスリープを防ぐ',
  },
  'general.keepAwakeDesc': {
    'zh-CN': '仅限本机成员，最后一个成员结束工作 45 秒后解除。屏幕可正常关闭。',
    'en-US': 'Local agents only. Releases 45 seconds after work ends. The display can sleep.',
    'ja-JP': 'この端末の作業終了から45秒後に解除します。画面はオフにできます。',
  },
  'general.notifyStallTitle': {
    'zh-CN': '协作停滞时通知我', 'en-US': 'Notify me when work stalls', 'ja-JP': '作業が停滞したら通知する',
  },
  'general.notifyStallDesc': {
    'zh-CN': '任务未完成且全员空闲 3 分钟后提醒。不会自动唤醒成员。',
    'en-US': 'After 3 minutes of inactivity with unfinished work. Agents are never restarted automatically.',
    'ja-JP': '未完了のタスクがあり全員が3分間待機すると通知します。自動再開はしません。',
  },
  'general.notifyPauseTitle': {
    'zh-CN': '自动接力暂停提醒',
    'en-US': 'Auto-relay pause alerts',
    'ja-JP': '自動リレー一時停止通知',
  },
  'general.notifyPauseDesc': {
    'zh-CN': '当房间达到最大自动回合熔断并暂停等待人类拍板时发送通知',
    'en-US': 'Notify when a room hits the auto-turn cap and pauses for your decision',
    'ja-JP': 'ルームが自動ターン上限に達し、意思決定待ちで一時停止した際に通知',
  },

  // 2. Providers & Models
  'agents.title': {
    'zh-CN': 'Provider 与连接',
    'en-US': 'Providers & Connections',
    'ja-JP': 'Provider と接続',
  },
  'agents.subtitle': {
    'zh-CN': '每个 Provider 的连接方式、路径与凭据都在这里统一管理；建房和拉成员时会自动沿用默认连接。',
    'en-US': 'Choose how each Provider connects, override binary paths, and configure model API keys in one place.',
    'ja-JP': '各 Provider の接続方式・パス・API キーを一元管理します。ルーム作成時はここの既定設定が使われます。',
  },
  'agents.detectedSection': {
    'zh-CN': '本机工具 Provider',
    'en-US': 'Local Tool Providers',
    'ja-JP': 'ローカルツール Provider',
  },
  'agents.detectedEmpty': {
    'zh-CN': '暂未在默认路径检测到本机 CLI 或桌面端，可展开下方「未检测到」手动指定可执行文件路径，或添加自定义 Provider。',
    'en-US': 'No local CLI or desktop app detected yet. Expand "Not detected" below to set a path or add a custom Provider.',
    'ja-JP': 'ローカル CLI やデスクトップアプリが未検出です。下の「未検出」からパス指定するか、カスタム追加してください。',
  },
  'agents.diagnose': {
    'zh-CN': '诊断',
    'en-US': 'Diagnose',
    'ja-JP': '診断',
  },
  'agents.diagnosing': {
    'zh-CN': '诊断中…',
    'en-US': 'Checking…',
    'ja-JP': '診断中…',
  },
  'agents.diagnoseSummary': {
    'zh-CN': '本地服务响应 {ms}ms · {ok}/{total} 项检查通过',
    'en-US': 'Local service {ms}ms · {ok}/{total} checks passed',
    'ja-JP': 'ローカルサービス {ms}ms · {ok}/{total} 件正常',
  },
  'agents.diagnoseFailed': {
    'zh-CN': '本地服务连接异常：{error}',
    'en-US': 'Local service check failed: {error}',
    'ja-JP': 'ローカルサービス診断エラー: {error}',
  },
  'agents.pathButton': {
    'zh-CN': '路径',
    'en-US': 'Path',
    'ja-JP': 'パス',
  },
  'agents.pathApply': {
    'zh-CN': '保存并重扫',
    'en-US': 'Apply & rescan',
    'ja-JP': '保存して再検出',
  },
  'agents.pathReset': {
    'zh-CN': '清空',
    'en-US': 'Clear',
    'ja-JP': 'クリア',
  },
  'agents.pathPlaceholder': {
    'zh-CN': '留空自动检测；或输入 {name} 可执行文件绝对路径',
    'en-US': 'Auto-detect if empty, or enter absolute path for {name}',
    'ja-JP': '空欄で自動検出。{name} 実行ファイルの絶対パスを指定可能',
  },
  'agents.resetDefault': {
    'zh-CN': '恢复自动',
    'en-US': 'Auto',
    'ja-JP': '自動に戻す',
  },
  'agents.badgeRecommended': {
    'zh-CN': '推荐',
    'en-US': 'Recommended',
    'ja-JP': '推奨',
  },
  'agents.badgeBackup': {
    'zh-CN': '备用',
    'en-US': 'Fallback',
    'ja-JP': '予備',
  },
  'agents.transportAppServer': {
    'zh-CN': '托管 · App Server',
    'en-US': 'Managed · App Server',
    'ja-JP': 'ホスト管理 · App Server',
  },
  'agents.transportAcp': {
    'zh-CN': '托管 · ACP',
    'en-US': 'Managed · ACP',
    'ja-JP': 'ホスト管理 · ACP',
  },
  'agents.transportCli': {
    'zh-CN': '托管 · CLI',
    'en-US': 'Managed · CLI',
    'ja-JP': 'ホスト管理 · CLI',
  },
  'agents.transportCliExec': {
    'zh-CN': '托管 · CLI exec',
    'en-US': 'Managed · CLI exec',
    'ja-JP': 'ホスト管理 · CLI exec',
  },
  'agents.transportCliClaude': {
    'zh-CN': '托管 · CLI (-p --resume)',
    'en-US': 'Managed · CLI (-p --resume)',
    'ja-JP': 'ホスト管理 · CLI (-p --resume)',
  },
  'agents.transportCliDeepseek': {
    'zh-CN': '托管 · Headless CLI',
    'en-US': 'Managed · Headless CLI',
    'ja-JP': 'ホスト管理 · Headless CLI',
  },
  'agents.transportWindow': {
    'zh-CN': '外部窗口 · 直连 / MCP',
    'en-US': 'External window · Direct / MCP',
    'ja-JP': '外部ウィンドウ · 直結 / MCP',
  },
  'agents.transportWindowHook': {
    'zh-CN': '外部窗口 · MCP + Stop Hook',
    'en-US': 'External window · MCP + Stop Hook',
    'ja-JP': '外部ウィンドウ · MCP + Stop Hook',
  },
  'agents.transportApi': {
    'zh-CN': 'API',
    'en-US': 'API',
    'ja-JP': 'API',
  },
  'agents.capAutoWake': {
    'zh-CN': '全自动',
    'en-US': 'Auto-wake',
    'ja-JP': '全自動',
  },
  'agents.capSessionResume': {
    'zh-CN': '可恢复会话',
    'en-US': 'Session resume',
    'ja-JP': 'セッション復元',
  },
  'agents.capApprovalCallback': {
    'zh-CN': '审批回调',
    'en-US': 'Approval callback',
    'ja-JP': '承認コールバック',
  },
  'agents.capSubscription': {
    'zh-CN': '用订阅额度',
    'en-US': 'Uses subscription',
    'ja-JP': 'サブスク枠利用',
  },
  'agents.capPayPerToken': {
    'zh-CN': '按 Token 计费',
    'en-US': 'Pay per token',
    'ja-JP': 'トークン課金',
  },
  'agents.capManualTrigger': {
    'zh-CN': '需窗口在线 · 人来触发',
    'en-US': 'Window required · manual trigger',
    'ja-JP': 'ウィンドウ必須・手動トリガー',
  },
  'agents.capSemiAutoHook': {
    'zh-CN': '官方 Hook 半自动',
    'en-US': 'Semi-auto via Stop Hook',
    'ja-JP': '公式 Hook 半自動',
  },
  'agents.connReady': {
    'zh-CN': '已就绪',
    'en-US': 'Ready',
    'ja-JP': '利用可能',
  },
  'agents.connNotInstalled': {
    'zh-CN': '未安装',
    'en-US': 'Not installed',
    'ja-JP': '未インストール',
  },
  'agents.connNeedsMcp': {
    'zh-CN': 'MCP 未写入',
    'en-US': 'MCP not written',
    'ja-JP': 'MCP 未設定',
  },
  'agents.connOutdatedMcp': {
    'zh-CN': 'MCP 需升级',
    'en-US': 'MCP outdated',
    'ja-JP': 'MCP 要更新',
  },
  'agents.connNeedsKey': {
    'zh-CN': '未填 API Key',
    'en-US': 'API key needed',
    'ja-JP': 'API キー未設定',
  },
  'agents.writeMcpBtn': {
    'zh-CN': '写入 MCP',
    'en-US': 'Write MCP',
    'ja-JP': 'MCP 書込',
  },
  'agents.upgradeMcpBtn': {
    'zh-CN': '升级',
    'en-US': 'Upgrade',
    'ja-JP': '更新',
  },
  'agents.writingBtn': {
    'zh-CN': '写入中…',
    'en-US': 'Writing…',
    'ja-JP': '書込中…',
  },
  'agents.apiSectionHeading': {
    'zh-CN': '模型 API（按 Token 计费）',
    'en-US': 'Model APIs (Pay per token)',
    'ja-JP': 'モデル API（トークン課金）',
  },
  'agents.apiKeyMasked': {
    'zh-CN': 'Key 已配置',
    'en-US': 'Key configured',
    'ja-JP': 'キー設定済',
  },
  'agents.apiConfigureBtn': {
    'zh-CN': '配置',
    'en-US': 'Configure',
    'ja-JP': '設定',
  },
  'agents.apiCollapseBtn': {
    'zh-CN': '收起',
    'en-US': 'Done',
    'ja-JP': '閉じる',
  },
  'agents.customSectionHeading': {
    'zh-CN': '自定义 Provider',
    'en-US': 'Custom Providers',
    'ja-JP': 'カスタム Provider',
  },
  'agents.addCustomProvider': {
    'zh-CN': '添加自定义 Provider',
    'en-US': 'Add custom Provider',
    'ja-JP': 'カスタム Provider を追加',
  },
  'agents.addCustomShort': {
    'zh-CN': '自定义',
    'en-US': 'Custom',
    'ja-JP': 'カスタム',
  },
  'agents.segAppServer': {
    'zh-CN': 'App Server',
    'en-US': 'App Server',
    'ja-JP': 'App Server',
  },
  'agents.segCli': {
    'zh-CN': 'CLI',
    'en-US': 'CLI',
    'ja-JP': 'CLI',
  },
  'agents.segAcp': {
    'zh-CN': 'ACP',
    'en-US': 'ACP',
    'ja-JP': 'ACP',
  },
  'agents.segWindow': {
    'zh-CN': '窗口',
    'en-US': 'Window',
    'ja-JP': 'ウィンドウ',
  },
  'agents.moreApiVendors': {
    'zh-CN': '更多厂商（Qwen / 智谱 GLM / MiniMax / Grok / Ollama 等 {count} 家）',
    'en-US': 'More vendors (Qwen / GLM / MiniMax / Grok / Ollama, {count} more)',
    'ja-JP': 'その他のベンダー（Qwen / GLM / MiniMax / Grok / Ollama など {count} 件）',
  },
  'agents.hideMoreApiVendors': {
    'zh-CN': '收起更多厂商',
    'en-US': 'Hide more vendors',
    'ja-JP': 'その他を閉じる',
  },
  'agents.apiConfiguredCount': {
    'zh-CN': '已配 {count} 家',
    'en-US': '{count} configured',
    'ja-JP': '{count} 件設定済',
  },
  'agents.apiLocalNoKey': {
    'zh-CN': '本地免 Key',
    'en-US': 'Local · no key',
    'ja-JP': 'ローカル・キー不要',
  },
  'agents.subtitleCompact': {
    'zh-CN': '行内切换默认连接方式，点击任意一项展开路径或密钥配置。',
    'en-US': 'Switch default transport inline; click any row to configure paths or API keys.',
    'ja-JP': '行内で接続方式を切替、各行クリックでパスや API キーを設定できます。',
  },
  'agents.editBtn': {
    'zh-CN': '编辑',
    'en-US': 'Edit',
    'ja-JP': '編集',
  },
  'agents.deleteBtn': {
    'zh-CN': '删除',
    'en-US': 'Delete',
    'ja-JP': '削除',
  },
  'agents.customModalTitle': {
    'zh-CN': '添加自定义 Provider',
    'en-US': 'Add Custom Provider',
    'ja-JP': 'カスタム Provider を追加',
  },
  'agents.customModalEditTitle': {
    'zh-CN': '编辑自定义 Provider',
    'en-US': 'Edit Custom Provider',
    'ja-JP': 'カスタム Provider を編集',
  },
  'agents.customStep1Hint': {
    'zh-CN': '第 1 步：选择连接类型',
    'en-US': 'Step 1: Choose connection type',
    'ja-JP': 'ステップ 1：接続タイプを選択',
  },
  'agents.customStep2Hint': {
    'zh-CN': '第 2 步：填写连接信息',
    'en-US': 'Step 2: Fill connection details',
    'ja-JP': 'ステップ 2：接続情報を入力',
  },
  'agents.customBackType': {
    'zh-CN': '重选类型',
    'en-US': 'Change type',
    'ja-JP': 'タイプ変更',
  },
  'agents.customTypeAcpTitle': {
    'zh-CN': 'ACP 命令',
    'en-US': 'ACP Command',
    'ja-JP': 'ACP コマンド',
  },
  'agents.customTypeAcpDesc': {
    'zh-CN': '标准 Agent Client Protocol 工具（如 qodercli --acp、kimi acp）',
    'en-US': 'Standard ACP tool (e.g. qodercli --acp, kimi acp)',
    'ja-JP': '標準 ACP ツール（例：qodercli --acp、kimi acp）',
  },
  'agents.customTypeCliTitle': {
    'zh-CN': '通用 CLI 模板',
    'en-US': 'Generic CLI',
    'ja-JP': '汎用 CLI',
  },
  'agents.customTypeCliDesc': {
    'zh-CN': '任意本地可执行文件，通过 stdin 接收任务并输出回复',
    'en-US': 'Any local executable reading prompts from stdin',
    'ja-JP': '任意のローカル実行ファイル（stdin 経由）',
  },
  'agents.customTypeApiTitle': {
    'zh-CN': 'OpenAI 兼容端点',
    'en-US': 'OpenAI-Compatible API',
    'ja-JP': 'OpenAI 互換 API',
  },
  'agents.customTypeApiDesc': {
    'zh-CN': 'DeepSeek API、OpenRouter、Ollama、vLLM 等兼容接口',
    'en-US': 'DeepSeek API, OpenRouter, Ollama, vLLM, etc.',
    'ja-JP': 'DeepSeek API・OpenRouter・Ollama・vLLM など',
  },
  'agents.customTypeWindowTitle': {
    'zh-CN': '外部窗口客户端',
    'en-US': 'External Window Client',
    'ja-JP': '外部ウィンドウクライアント',
  },
  'agents.customTypeWindowDesc': {
    'zh-CN': '纯 GUI 客户端，拉入房间后通过一行命令或 MCP 连入',
    'en-US': 'GUI-only app connected via 1-line command or MCP',
    'ja-JP': 'GUI 専用アプリ（1行コマンドまたは MCP 接続）',
  },
  'agents.customNameLabel': {
    'zh-CN': '名称',
    'en-US': 'Name',
    'ja-JP': '名前',
  },
  'agents.customNamePlaceholder': {
    'zh-CN': '例如 DeepSeek API / Kimi / Ollama',
    'en-US': 'e.g. DeepSeek API / Kimi / Ollama',
    'ja-JP': '例：DeepSeek API / Kimi / Ollama',
  },
  'agents.customCommandLabel': {
    'zh-CN': '可执行命令 / 路径',
    'en-US': 'Executable command or path',
    'ja-JP': '実行コマンド・パス',
  },
  'agents.customCommandPlaceholder': {
    'zh-CN': '例如 qodercli 或 /usr/local/bin/my-agent',
    'en-US': 'e.g. qodercli or /usr/local/bin/my-agent',
    'ja-JP': '例：qodercli または /usr/local/bin/my-agent',
  },
  'agents.customArgsLabel': {
    'zh-CN': '启动参数（空格分隔，可选）',
    'en-US': 'Arguments (space-separated, optional)',
    'ja-JP': '引数（スペース区切り・任意）',
  },
  'agents.customArgsPlaceholder': {
    'zh-CN': '例如 --acp',
    'en-US': 'e.g. --acp',
    'ja-JP': '例：--acp',
  },
  'agents.customWindowInfo': {
    'zh-CN': '保存后可在建房或拉人时直接选中它；拉入房间后在外部窗口粘贴一行直连指令即可接入。',
    'en-US': 'Once saved, select it when creating a room and paste the 1-line join command into its window.',
    'ja-JP': '保存後、ルーム作成時に選択し、外部ウィンドウへ1行コマンドを貼って接続します。',
  },
  'agents.customSaveBtn': {
    'zh-CN': '保存 Provider',
    'en-US': 'Save Provider',
    'ja-JP': 'Provider を保存',
  },
  'agents.customCancelBtn': {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  'agents.customRequiredError': {
    'zh-CN': '请填写必填项',
    'en-US': 'Please fill in the required fields',
    'ja-JP': '必須項目を入力してください',
  },
  'agents.statusManaged': {
    'zh-CN': '可直接运行',
    'en-US': 'Ready (CLI)',
    'ja-JP': '直接起動可',
  },
  'agents.statusDesktop': {
    'zh-CN': '桌面端 · 命令直连',
    'en-US': 'Desktop app · command connect',
    'ja-JP': 'デスクトップ・コマンド接続',
  },
  'agents.showUndetectedProviders': {
    'zh-CN': '未检测到的 Provider ({count})',
    'en-US': 'Not detected ({count})',
    'ja-JP': '未検出の Provider ({count})',
  },
  'agents.hideUndetectedProviders': {
    'zh-CN': '收起未检测到',
    'en-US': 'Hide undetected',
    'ja-JP': '未検出を閉じる',
  },
  'agents.optionalMcpToggle': {
    'zh-CN': '可选：客户端 MCP 配置与规则文件（无终端客户端时再配）',
    'en-US': 'Optional: client MCP config & rule files',
    'ja-JP': '任意：クライアント MCP 設定とルールファイル',
  },
  'agents.openaiCompatibleTitle': {
    'zh-CN': 'OpenAI / 兼容 API',
    'en-US': 'OpenAI / Compatible API',
    'ja-JP': 'OpenAI / 互換 API',
  },
  'agents.cliOverridesToggle': {
    'zh-CN': '手动指定 CLI 路径（可选）',
    'en-US': 'Custom CLI binary paths (optional)',
    'ja-JP': 'CLI パスを手動指定（任意）',
  },
  'agents.cliSection': {
    'zh-CN': '自定义 CLI 路径',
    'en-US': 'Custom CLI paths',
    'ja-JP': 'カスタム CLI パス',
  },
  'agents.rescan': {
    'zh-CN': '重新扫描',
    'en-US': 'Rescan',
    'ja-JP': '再スキャン',
  },
  'agents.cliNotFound': {
    'zh-CN': '未检测到',
    'en-US': 'Not detected',
    'ja-JP': '未検出',
  },
  'agents.cliOverridePlaceholder': {
    'zh-CN': '可选：手动指定 {cliName} 可执行文件绝对路径',
    'en-US': 'Optional: absolute path to {cliName} executable',
    'ja-JP': '任意：{cliName} 実行ファイルの絶対パスを指定',
  },
  'agents.modelsTitle': {
    'zh-CN': '模型 API',
    'en-US': 'Model APIs',
    'ja-JP': 'モデル API',
  },
  'agents.modelsSubtitle': {
    'zh-CN': '配置全局默认模型 API 凭据；单个成员仍可在侧边栏编辑中单独覆盖模型或端点。',
    'en-US': 'Configure default API keys and endpoints. Individual members can still override these in the sidebar.',
    'ja-JP': '共通デフォルトのモデル API 認証情報を設定します。各メンバーごとに個別に上書きできます。',
  },
  'agents.apiSection': {
    'zh-CN': '全局默认 API 凭据',
    'en-US': 'Default API credentials',
    'ja-JP': 'デフォルト API 認証情報',
  },
  'agents.apiKey': {
    'zh-CN': 'API Key',
    'en-US': 'API Key',
    'ja-JP': 'API キー',
  },
  'agents.openaiKeyPlaceholder': {
    'zh-CN': '留空则读取 OPENAI_API_KEY',
    'en-US': 'Leave empty to use OPENAI_API_KEY',
    'ja-JP': '空欄時は OPENAI_API_KEY を参照',
  },
  'agents.geminiKeyPlaceholder': {
    'zh-CN': '留空则读取 GEMINI_API_KEY',
    'en-US': 'Leave empty to use GEMINI_API_KEY',
    'ja-JP': '空欄時は GEMINI_API_KEY を参照',
  },
  'agents.defaultModel': {
    'zh-CN': '默认模型',
    'en-US': 'Default model',
    'ja-JP': 'デフォルトモデル',
  },

  // 3. Remote & Data
  'mcp.title': {
    'zh-CN': '本地服务与远程',
    'en-US': 'Local Service & Remote',
    'ja-JP': 'ローカルサービス・リモート',
  },
  'mcp.subtitle': {
    'zh-CN': '管理别人如何连入本机：本地服务端口、跨机联机、配对令牌与 SQLite 数据存储。',
    'en-US': 'Manage how external clients connect here: local port, remote bridge, pairing tokens, and local SQLite data.',
    'ja-JP': '外部からの接続（ローカルポート・リモート接続・ペアリング・SQLite データ）を管理します。',
  },
  'mcp.orchestrationBanner': {
    'zh-CN': '客户端 MCP 配置已移至「Provider」页底部按需展开',
    'en-US': 'Client MCP config is available under Providers when needed',
    'ja-JP': 'クライアント MCP 設定は「Provider」タブ下部に移動しました',
  },
  'mcp.goToOrchestration': {
    'zh-CN': '前往 Provider',
    'en-US': 'Open Providers',
    'ja-JP': 'Provider へ',
  },
  'mcp.optionalPairingToggle': {
    'zh-CN': '可选：网页端 / OAuth 配对码与手动 MCP 配置代码',
    'en-US': 'Optional: OAuth pairing codes & manual MCP snippets',
    'ja-JP': '任意：OAuth ペアリングコード・手動 MCP 設定',
  },
  'mcp.localPortTitle': {
    'zh-CN': '本地 A2A / MCP 服务端口',
    'en-US': 'Local A2A / MCP server port',
    'ja-JP': 'ローカル A2A / MCP ポート',
  },
  'mcp.localPortDesc': {
    'zh-CN': '修改端口后将在下次重启应用时生效（当前运行地址：{url}）',
    'en-US': 'Port changes take effect after restart (currently listening on {url})',
    'ja-JP': 'ポート変更はアプリ再起動後に反映されます（現在：{url}）',
  },
  'mcp.localPortDescNoUrl': {
    'zh-CN': '修改端口后将在下次重启应用时生效',
    'en-US': 'Port changes take effect after restart',
    'ja-JP': 'ポート変更はアプリ再起動後に反映されます',
  },
  'mcp.copyHttpEndpoint': {
    'zh-CN': '复制 HTTP 端点',
    'en-US': 'Copy HTTP URL',
    'ja-JP': 'HTTP URL をコピー',
  },
  'mcp.hideManualConfig': {
    'zh-CN': '收起手动配置代码',
    'en-US': 'Hide manual config',
    'ja-JP': '手動設定コードを閉じる',
  },
  'mcp.showManualConfig': {
    'zh-CN': '查看手动配置代码（Codex / Antigravity / 口令）',
    'en-US': 'Show manual config (Codex / Antigravity / prompt)',
    'ja-JP': '手動設定コードを表示（Codex / Antigravity / 招待文）',
  },
  'mcp.upgradeConfig': {
    'zh-CN': '升级配置',
    'en-US': 'Update config',
    'ja-JP': '設定を更新',
  },
  'mcp.writeConfig': {
    'zh-CN': '写入配置',
    'en-US': 'Write config',
    'ja-JP': '設定を書き込む',
  },
  'mcp.joinPromptTitle': {
    'zh-CN': '一句话接入指令',
    'en-US': 'One-line join prompt',
    'ja-JP': 'ワンライン接続プロンプト',
  },
  'mcp.remoteTitle': {
    'zh-CN': '跨电脑联机（Remote Bridge · 宿主机模式）',
    'en-US': 'Remote Bridge (Host mode)',
    'ja-JP': 'リモート接続（Remote Bridge・ホスト）',
  },
  'mcp.remoteDescPrefix': {
    'zh-CN': '开启后即时绑定 ',
    'en-US': 'Binds ',
    'ja-JP': '有効にすると即座に ',
  },
  'mcp.remoteDescSuffix': {
    'zh-CN': '，朋友电脑上的 Codex / Antigravity 或 Ukihashi 可凭密钥连入你的房间。',
    'en-US': ' immediately so Codex, Antigravity, or Ukihashi on another computer can join your room with the token.',
    'ja-JP': ' にバインドされ、別 PC の Codex / Antigravity / Ukihashi がトークンでルームに参加できます。',
  },
  'mcp.remoteOpen': {
    'zh-CN': '已开放 ({host})',
    'en-US': 'Open ({host})',
    'ja-JP': '公開中 ({host})',
  },
  'mcp.remoteLoopback': {
    'zh-CN': '仅本机回环',
    'en-US': 'Loopback only',
    'ja-JP': 'ローカルのみ',
  },
  'mcp.remoteEnableTitle': {
    'zh-CN': '允许其他电脑的 Agent 接入',
    'en-US': 'Allow remote agents to connect',
    'ja-JP': '外部 PC の Agent 接続を許可',
  },
  'mcp.remoteEnableDesc': {
    'zh-CN': '需配合局域网、Tailscale 或 Cloudflare Tunnel 使用；所有远程请求强制校验 Bearer Token',
    'en-US': 'Use over LAN, Tailscale, or Cloudflare Tunnel. Every remote request requires a Bearer Token.',
    'ja-JP': 'LAN・Tailscale・Cloudflare Tunnel と併用してください。すべてのリモート要求で Bearer Token を検証します',
  },
  'mcp.remoteBlockExecTitle': {
    'zh-CN': '禁止远端 Agent 在本机执行 Shell（安全沙箱）',
    'en-US': 'Block remote shell execution (sandbox)',
    'ja-JP': 'リモート Agent のシェル実行を禁止（サンドボックス）',
  },
  'mcp.remoteBlockExecDesc': {
    'zh-CN': '强烈建议保持开启：远端访客只能讨论、唤醒和通过 ukihashi_share_patch 发 Diff，不能触碰宿主机文件与终端',
    'en-US': 'Strongly recommended: remote guests can discuss, wake agents, and share diffs via ukihashi_share_patch without touching host files or terminal.',
    'ja-JP': 'オンを強く推奨：リモート参加者は会話・呼び出し・ukihashi_share_patch での差分共有のみ可能で、ホストのファイルやターミナルには触れられません',
  },
  'mcp.remoteTokenLabel': {
    'zh-CN': '接入密钥 (Bearer Token)',
    'en-US': 'Access token (Bearer Token)',
    'ja-JP': '接続トークン (Bearer Token)',
  },
  'mcp.copyToken': {
    'zh-CN': '复制 Token',
    'en-US': 'Copy token',
    'ja-JP': 'トークンをコピー',
  },
  'mcp.rotateToken': {
    'zh-CN': '重置密钥',
    'en-US': 'Rotate token',
    'ja-JP': 'トークン再発行',
  },
  'mcp.addressesLabel': {
    'zh-CN': '本机可联机地址（推荐优先使用 Tailscale）',
    'en-US': 'Reachable host addresses (Tailscale recommended)',
    'ja-JP': '接続可能なホストアドレス（Tailscale 推奨）',
  },
  'mcp.noAddresses': {
    'zh-CN': '暂未检测到局域网或 Tailscale 地址，可在下方填写 Tunnel 公网域名。',
    'en-US': 'No LAN or Tailscale address detected yet. You can enter a public tunnel URL below.',
    'ja-JP': 'LAN または Tailscale アドレスが未検出です。下に公開トンネル URL を入力できます。',
  },
  'mcp.publicUrlLabel': {
    'zh-CN': '可选：自定义隧道 / 公网地址 (如 Cloudflare Tunnel: https://xxx.trycloudflare.com)',
    'en-US': 'Optional: custom tunnel / public URL (e.g. Cloudflare Tunnel: https://xxx.trycloudflare.com)',
    'ja-JP': '任意：カスタムトンネル / 公開 URL（例：Cloudflare Tunnel: https://xxx.trycloudflare.com）',
  },

  // 4. Collaboration & Safety settings
  'orch.title': {
    'zh-CN': '协作与安全',
    'en-US': 'Collaboration & Safety',
    'ja-JP': '協調・セキュリティ',
  },
  'orch.subtitle': {
    'zh-CN': '设置新房间的默认协作模式、Git Worktree 策略与命令执行审批规则。',
    'en-US': 'Configure default room collaboration mode, Git Worktree policy, and command approval guardrails.',
    'ja-JP': '新規ルームの既定モード、Git Worktree 方針、コマンド承認ルールを設定します。',
  },
  'orch.advancedToggle': {
    'zh-CN': '高级运行参数（子任务层级、空闲进程回收、续等上限）',
    'en-US': 'Advanced runtime options (nesting depth, idle cleanup, keepalive)',
    'ja-JP': '高度な実行オプション（階層上限・自動終了・待機延長）',
  },
  'orch.maxDepthTitle': {
    'zh-CN': '子任务最大嵌套层级',
    'en-US': 'Max delegation depth',
    'ja-JP': 'ネスト委譲の最大深度',
  },
  'orch.maxDepthDesc': {
    'zh-CN': '设为 1 时保持扁平结构，子成员不再继续向下派发',
    'en-US': 'Set to 1 for a flat structure where workers do not spawn further sub-workers',
    'ja-JP': '1 にするとフラット構成になり孫メンバーを作成しません',
  },
  'orch.autoCloseWorkersTitle': {
    'zh-CN': '自动释放空闲的本地进程',
    'en-US': 'Auto-close finished workers',
    'ja-JP': '完了済みワーカーを自動終了',
  },
  'orch.autoCloseWorkersDesc': {
    'zh-CN': '任务完成后闲置 {minutes} 分钟自动释放后台进程（固定保持打开的除外）',
    'en-US': 'Release idle worker processes {minutes} min after completion unless pinned open',
    'ja-JP': '完了後 {minutes} 分間アイドル状態のプロセスを自動解放します（「開いたまま」指定時を除く）',
  },
  'orch.autoCloseMinutesLabel': {
    'zh-CN': '闲置回收时长（分钟）',
    'en-US': 'Idle timeout (minutes)',
    'ja-JP': 'アイドル回収時間（分）',
  },
  'orch.allowCoordApproveTitle': {
    'zh-CN': '允许主控代批常规权限确认',
    'en-US': 'Allow Lead to approve member prompts',
    'ja-JP': 'リードによるメンバー権限の代理承認を許可',
  },
  'orch.allowCoordApproveDesc': {
    'zh-CN': '主控可代批非极高危命令；审批卡仍会展示，先拍板者生效（极高危仅限人类）',
    'en-US': 'Lead may approve non-critical prompts; the card stays visible and first decision wins (critical is human-only).',
    'ja-JP': 'リードが非致命的な確認を代理承認できます。承認カードは引き続き表示され、先着の判断が優先されます（最高リスクは人間限定）',
  },
  'orch.keepaliveTitle': {
    'zh-CN': 'MCP 窗口自动续等上限（仅走 MCP 时生效）',
    'en-US': 'MCP auto-wait renewal limit',
    'ja-JP': 'MCP 自動待機延長の上限',
  },
  'orch.keepaliveDesc': {
    'zh-CN': '使用本地命令行直连不受此限制；设为 0 关闭 MCP Hook 续等',
    'en-US': 'Does not affect CLI direct-connect. Set to 0 to disable MCP Hook renewals.',
    'ja-JP': 'ローカル CLI 直結には影響しません。0 で MCP Hook 延長を無効化',
  },
  'orch.keepaliveCountTitle': {
    'zh-CN': '最大连续续等次数',
    'en-US': 'Max consecutive wait renewals',
    'ja-JP': '最大連続延長回数',
  },
  'orch.keepaliveUnit': {
    'zh-CN': '次 · 上限',
    'en-US': '× · cap',
    'ja-JP': '回 · 上限',
  },
  'orch.minutesOption': {
    'zh-CN': '{count} 分钟',
    'en-US': '{count} min',
    'ja-JP': '{count} 分',
  },
  'orch.disconnectNotifyTitle': {
    'zh-CN': '外部 GUI 掉线即时通知主控',
    'en-US': 'Notify Lead on external GUI disconnect',
    'ja-JP': '外部 GUI 切断時にリードへ即時通知',
  },
  'orch.disconnectNotifyDesc': {
    'zh-CN': '监听连接异常断开后发布提醒并唤醒主控，附一键复制任务交接包',
    'en-US': 'Alerts and wakes the Lead on unexpected disconnect, with a one-click handoff bundle',
    'ja-JP': '接続の異常切断を検知して通知・リード呼び出しを行い、ワンクリックで引き継ぎパックをコピー可能にします',
  },
  'orch.mirrorNativeTitle': {
    'zh-CN': '自动镜像原生主控窗口对话',
    'en-US': 'Auto-mirror native Lead window transcript',
    'ja-JP': 'ネイティブ主担当ウィンドウの対話を自動同期',
  },
  'orch.mirrorNativeDesc': {
    'zh-CN': '在原生桌面端对话时自动镜像新消息到房间时间线；若主控已通过 CLI / MCP 发言可关闭以减少噪音',
    'en-US': 'Mirror new turns from native Lead desktop apps into the room timeline; disable when Lead already posts via CLI/MCP',
    'ja-JP': 'ネイティブアプリでの新しい対話をルームに自動同期します（CLI/MCP で直接投稿する場合はオフ推奨）',
  },
  'orch.defaultsHeading': {
    'zh-CN': '默认协作策略与 Worktree',
    'en-US': 'Default collaboration & Worktree policy',
    'ja-JP': '既定の協調ポリシーと Worktree',
  },
  'orch.defaultModeLabel': {
    'zh-CN': '新房间默认协作机制',
    'en-US': 'Default mode for new rooms',
    'ja-JP': '新規ルームの既定モード',
  },
  'orch.modePeer': {
    'zh-CN': '平级模式 (Peer)',
    'en-US': 'Peer mode',
    'ja-JP': 'ピアモード (Peer)',
  },
  'orch.modeCoordinator': {
    'zh-CN': '主控模式 (Coordinator)',
    'en-US': 'Coordinator mode',
    'ja-JP': 'リードモード (Coordinator)',
  },
  'orch.defaultPeerStrategyLabel': {
    'zh-CN': '平级模式默认唤醒策略',
    'en-US': 'Default Peer wake strategy',
    'ja-JP': 'ピアモードの既定呼び出し方式',
  },
  'orch.peerMention': {
    'zh-CN': '@点名唤醒',
    'en-US': '@mention wake',
    'ja-JP': '@メンションで呼び出し',
  },
  'orch.peerRoundRobin': {
    'zh-CN': '自动轮转',
    'en-US': 'Round-robin',
    'ja-JP': '自動ローテーション',
  },
  'orch.peerBroadcast': {
    'zh-CN': '用户发言全员广播',
    'en-US': 'Broadcast user messages',
    'ja-JP': 'ユーザー発言を全員に配信',
  },
  'orch.defaultMaxAutoTurnsLabel': {
    'zh-CN': '默认最大连续自动回合数',
    'en-US': 'Default max auto-turns',
    'ja-JP': '既定の最大連続自動ターン数',
  },
  'orch.defaultMergeStrategyLabel': {
    'zh-CN': '默认 Worktree 合入策略',
    'en-US': 'Default Worktree merge strategy',
    'ja-JP': '既定の Worktree マージ方式',
  },
  'orch.mergeSquash': {
    'zh-CN': 'Squash 合入（保持主分支整洁）',
    'en-US': 'Squash merge (clean main history)',
    'ja-JP': 'Squash マージ（メイン履歴を簡潔に）',
  },
  'orch.mergeNoFf': {
    'zh-CN': 'Merge (--no-ff 保留分支记录)',
    'en-US': 'Merge (--no-ff, preserve branch)',
    'ja-JP': 'Merge（--no-ff でブランチ履歴を保持）',
  },
  'orch.autoWorktreeTitle': {
    'zh-CN': '唤醒时自动准备隔离 Git Worktree',
    'en-US': 'Auto-prepare isolated Git Worktree on wake',
    'ja-JP': '呼び出し時に分離 Git Worktree を自動準備',
  },
  'orch.autoWorktreeDesc': {
    'zh-CN': '房间绑定项目仓库后，在调度 Agent 前自动确保其拥有独立的分支与 .ukihashi/worktrees 目录',
    'en-US': 'When a room is bound to a project repo, ensure each agent gets its own branch and .ukihashi/worktrees folder before dispatch',
    'ja-JP': 'ルームにプロジェクトリポジトリが紐付いている場合、Agent 実行前に独立ブランチと .ukihashi/worktrees を自動作成します',
  },

  // 5. Guardrails
  'guardrails.title': {
    'zh-CN': '安全与审批护栏',
    'en-US': 'Safety & Approval Guardrails',
    'ja-JP': '安全・承認ガードレール',
  },
  'guardrails.subtitlePrefix': {
    'zh-CN': '仅管理 Ukihashi 代执行的命令。高风险和极高风险操作（如 ',
    'en-US': 'Only for commands executed by Ukihashi. Critical and high-risk operations (such as ',
    'ja-JP': 'Ukihashi が実行するコマンドにのみ適用します。Critical / High リスク操作（例：',
  },
  'guardrails.subtitleSep': {
    'zh-CN': '、',
    'en-US': ', ',
    'ja-JP': '、',
  },
  'guardrails.subtitleSuffix': {
    'zh-CN': ' 或越界路径）均强制人工拦截。',
    'en-US': ', or out-of-bounds paths) always require manual approval.',
    'ja-JP': '、境界外パス）は常に手動承認が必要です。',
  },
  'guardrails.autoApproveLowTitle': {
    'zh-CN': '自动放行只读安全命令',
    'en-US': 'Auto-approve read-only safe commands',
    'ja-JP': '読み取り専用の安全コマンドを自動許可',
  },
  'guardrails.autoApproveLowDesc': {
    'zh-CN': '命中下方白名单前缀且无 Shell 管道拼接的命令无需手动点批准',
    'en-US': 'Commands matching the allowlist prefixes below without shell piping skip manual approval',
    'ja-JP': '下の許可プレフィックスに一致し、シェルパイプを含まないコマンドは手動承認を省略',
  },
  'guardrails.autoApproveMediumTitle': {
    'zh-CN': '自动放行常规写操作与依赖安装',
    'en-US': 'Auto-approve routine writes & installs',
    'ja-JP': '通常の書き込みと依存関係インストールを自動許可',
  },
  'guardrails.autoApproveMediumDesc': {
    'zh-CN': '开启后普通文件修改、npm/pip install 等中风险命令直接执行（高危仍拦截）',
    'en-US': 'Runs medium-risk edits and npm/pip installs automatically (high-risk still held)',
    'ja-JP': '有効にすると通常ファイル編集や npm/pip install 等の中リスク操作を即実行（高リスクは引き続き遮断）',
  },
  'guardrails.enforceBoundaryTitle': {
    'zh-CN': '强制 Worktree 目录边界检查',
    'en-US': 'Enforce Worktree boundary check',
    'ja-JP': 'Worktree ディレクトリ境界チェックを強制',
  },
  'guardrails.enforceBoundaryDesc': {
    'zh-CN': '当执行目录或命令参数试图访问分配 Worktree 之外的路径时升级为高危并拦截',
    'en-US': 'Escalate to high risk and hold when cwd or arguments target paths outside the assigned Worktree',
    'ja-JP': '実行ディレクトリや引数が割り当て Worktree 外にアクセスしようとした場合、高リスクに格上げして遮断',
  },
  'guardrails.cmdTimeoutTitle': {
    'zh-CN': '单条命令执行超时上限（秒）',
    'en-US': 'Command timeout (seconds)',
    'ja-JP': 'コマンド実行タイムアウト（秒）',
  },
  'guardrails.cmdTimeoutDesc': {
    'zh-CN': '防止卡死命令长期占用 Agent 回合',
    'en-US': 'Prevents hung commands from blocking an agent turn indefinitely',
    'ja-JP': 'ハングしたコマンドが Agent のターンを長時間占有するのを防ぎます',
  },
  'guardrails.approvalTimeoutTitle': {
    'zh-CN': '审批等待超时上限（秒，0 为不自动超时）',
    'en-US': 'Approval wait timeout (seconds, 0 = none)',
    'ja-JP': '承認待ちタイムアウト（秒、0 で無制限）',
  },
  'guardrails.approvalTimeoutDesc': {
    'zh-CN': '仅适用于 Ukihashi 代执行的命令。原生确认请求由客户端管理，不受此时限影响。',
    'en-US': 'Only for commands executed by Ukihashi. Native approval requests have no Ukihashi timeout.',
    'ja-JP': 'Ukihashi が実行するコマンドにのみ適用します。外部ツールの承認には適用しません。',
  },
  'guardrails.safePrefixesTitle': {
    'zh-CN': '只读安全命令前缀白名单',
    'en-US': 'Safe read-only command prefixes',
    'ja-JP': '読み取り専用コマンド許可プレフィックス',
  },
  'guardrails.safePrefixPlaceholder': {
    'zh-CN': '例如: npm test',
    'en-US': 'e.g. npm test',
    'ja-JP': '例: npm test',
  },
  'guardrails.blockedPatternsTitle': {
    'zh-CN': '自定义强制拦截规则 (正则 / 关键字)',
    'en-US': 'Custom blocked rules (regex / keyword)',
    'ja-JP': 'カスタム強制遮断ルール（正規表現 / キーワード）',
  },
  'guardrails.blockedPatternPlaceholder': {
    'zh-CN': '例如: kubectl delete',
    'en-US': 'e.g. kubectl delete',
    'ja-JP': '例: kubectl delete',
  },
  'guardrails.blockedPatternsEmpty': {
    'zh-CN': '暂未添加自定义规则（内置高危规则已默认生效）',
    'en-US': 'No custom rules yet (built-in high-risk rules remain active)',
    'ja-JP': 'カスタムルール未登録（組み込みの高リスクルールは有効です）',
  },

  // 6. Data & About
  'data.title': {
    'zh-CN': '数据存储与关于',
    'en-US': 'Data & About',
    'ja-JP': 'データ・バージョン情報',
  },
  'data.subtitle': {
    'zh-CN': '查看本地 SQLite 存储位置以及常用快捷键说明。',
    'en-US': 'Inspect local SQLite storage location and common keyboard shortcuts.',
    'ja-JP': 'ローカル SQLite の保存先とよく使うショートカットを確認します。',
  },
  'data.dbTitle': {
    'zh-CN': '本地数据库 (SQLite)',
    'en-US': 'Local database (SQLite)',
    'ja-JP': 'ローカルデータベース (SQLite)',
  },
  'data.openDataDir': {
    'zh-CN': '在 Finder 中打开数据目录',
    'en-US': 'Open data folder in Finder',
    'ja-JP': 'Finder でデータフォルダを開く',
  },
  'data.shortcutsTitle': {
    'zh-CN': '常用快捷键',
    'en-US': 'Keyboard shortcuts',
    'ja-JP': 'よく使うショートカット',
  },
  'data.shortcutToggleSettings': {
    'zh-CN': '打开 / 切换设置页',
    'en-US': 'Open / toggle Settings',
    'ja-JP': '設定を開く / 切り替える',
  },
  'data.shortcutBackFromSettings': {
    'zh-CN': '从设置页返回工作台',
    'en-US': 'Return to studio from Settings',
    'ja-JP': '設定からスタジオに戻る',
  },
  'data.brandTitle': {
    'zh-CN': 'Ukihashi · 浮橋',
    'en-US': 'Ukihashi',
    'ja-JP': 'Ukihashi · 浮橋',
  },
  'data.brandSubtitle': {
    'zh-CN': '面向 Codex 与 Antigravity 的轻量多 Agent A2A 工作台',
    'en-US': 'Lightweight Multi-Agent A2A Studio for Codex & Antigravity',
    'ja-JP': 'Codex・Antigravity 向け軽量マルチ Agent A2A スタジオ',
  },

  // OrchestrationCenterCard
  'orchCard.missingMcp': {
    'zh-CN': '缺 MCP',
    'en-US': 'No MCP',
    'ja-JP': 'MCP なし',
  },
  'orchCard.missingHook': {
    'zh-CN': '缺 Hook',
    'en-US': 'No Hook',
    'ja-JP': 'Hook なし',
  },
  'orchCard.statusPartial': {
    'zh-CN': '部分缺失',
    'en-US': 'Partial',
    'ja-JP': '一部不足',
  },
  'orchCard.statusMissing': {
    'zh-CN': '缺失',
    'en-US': 'Missing',
    'ja-JP': '未設定',
  },
  'orchCard.partUnsupported': {
    'zh-CN': '不支持',
    'en-US': 'Unsupported',
    'ja-JP': '非対応',
  },
  'orchCard.tooltipCliReady': {
    'zh-CN': '本地 CLI 已就绪',
    'en-US': 'Local CLI ready',
    'ja-JP': 'ローカル CLI 準備完了',
  },
  'orchCard.tooltipClickInstall': {
    'zh-CN': '点击立即安装',
    'en-US': 'Click to install',
    'ja-JP': 'クリックでインストール',
  },
  'orchCard.tooltipClickDetails': {
    'zh-CN': '点击查看细项',
    'en-US': 'Click for details',
    'ja-JP': 'クリックで詳細を表示',
  },
  'orchCard.summaryChecking': {
    'zh-CN': '检查中',
    'en-US': 'Checking',
    'ja-JP': '確認中',
  },
  'orchCard.summaryInstalled': {
    'zh-CN': '已安装',
    'en-US': 'Installed',
    'ja-JP': '導入済み',
  },
  'orchCard.summaryMissing': {
    'zh-CN': '未安装',
    'en-US': 'Not installed',
    'ja-JP': '未導入',
  },
  'orchCard.summaryNoneDetected': {
    'zh-CN': '未检测到客户端',
    'en-US': 'No clients detected',
    'ja-JP': 'クライアント未検出',
  },
  'orchCard.checkDoneReady': {
    'zh-CN': '检查完成：{ready}/{detected} 个客户端已就绪',
    'en-US': 'Check complete: {ready}/{detected} clients ready',
    'ja-JP': '確認完了：{ready}/{detected} クライアントが準備完了',
  },
  'orchCard.checkDoneNone': {
    'zh-CN': '检查完成：暂未检测到已安装的客户端',
    'en-US': 'Check complete: no installed clients detected',
    'ja-JP': '確認完了：導入済みクライアントは見つかりませんでした',
  },
  'orchCard.checkFailed': {
    'zh-CN': '检查失败：{error}',
    'en-US': 'Check failed: {error}',
    'ja-JP': '確認失敗：{error}',
  },
  'orchCard.installRestartHint': {
    'zh-CN': '{message} · 重启对应客户端窗口生效',
    'en-US': '{message} · Restart client windows to take effect',
    'ja-JP': '{message} · 反映するには対象クライアントを再起動してください',
  },
  'orchCard.installFailed': {
    'zh-CN': '安装失败：{error}',
    'en-US': 'Install failed: {error}',
    'ja-JP': 'インストール失敗：{error}',
  },
  'orchCard.hookRemoved': {
    'zh-CN': '已移除 {label} 状态探针 Hook',
    'en-US': 'Removed {label} status probe Hook',
    'ja-JP': '{label} の状態プローブ Hook を削除しました',
  },
  'orchCard.removeFailed': {
    'zh-CN': '移除失败：{error}',
    'en-US': 'Remove failed: {error}',
    'ja-JP': '削除失敗：{error}',
  },
  'orchCard.kitTitle': {
    'zh-CN': '客户端 MCP 配置（可选）',
    'en-US': 'Client MCP Config (Optional)',
    'ja-JP': 'クライアント MCP 設定（任意）',
  },
  'orchCard.kitSubtitle': {
    'zh-CN': '大多数带终端的 Provider 可直接复制命令行接入，无需配置此项；仅在需要使用 MCP 工具或 Hook 状态同步时写入。',
    'en-US': 'Providers with a terminal connect via 1-line CLI command without MCP. Configure here only if you want native MCP tools or Hook status sync.',
    'ja-JP': 'ターミナル付き Provider は MCP 不要で直結できます。ネイティブ MCP ツールや Hook 状態同期を使いたい場合のみ設定してください。',
  },
  'orchCard.installing': {
    'zh-CN': '安装中…',
    'en-US': 'Installing…',
    'ja-JP': '導入中…',
  },
  'orchCard.installAll': {
    'zh-CN': '一键安装',
    'en-US': 'Install all',
    'ja-JP': '一括インストール',
  },
  'orchCard.installMissing': {
    'zh-CN': '补齐安装 ({count})',
    'en-US': 'Install missing ({count})',
    'ja-JP': '不足分を導入 ({count})',
  },
  'orchCard.syncing': {
    'zh-CN': '同步中…',
    'en-US': 'Syncing…',
    'ja-JP': '同期中…',
  },
  'orchCard.resync': {
    'zh-CN': '重新同步',
    'en-US': 'Resync',
    'ja-JP': '再同期',
  },
  'orchCard.selectClients': {
    'zh-CN': '选择客户端',
    'en-US': 'Select clients',
    'ja-JP': 'クライアントを選択',
  },
  'orchCard.recheck': {
    'zh-CN': '重新检查',
    'en-US': 'Recheck',
    'ja-JP': '再確認',
  },
  'orchCard.failureItem': {
    'zh-CN': '{label}：{reason}',
    'en-US': '{label}: {reason}',
    'ja-JP': '{label}：{reason}',
  },
  'orchCard.coverageTitle': {
    'zh-CN': '已检测到的客户端配置',
    'en-US': 'Detected client configs',
    'ja-JP': '検出済みクライアント設定',
  },
  'orchCard.coverageReadyCount': {
    'zh-CN': '{ready}/{detected} 已就绪',
    'en-US': '{ready}/{detected} ready',
    'ja-JP': '{ready}/{detected} 準備完了',
  },
  'orchCard.hideDetails': {
    'zh-CN': '收起细项',
    'en-US': 'Hide details',
    'ja-JP': '詳細を閉じる',
  },
  'orchCard.showDetails': {
    'zh-CN': '细项管理',
    'en-US': 'Manage',
    'ja-JP': '詳細管理',
  },
  'orchCard.clickToInstallHint': {
    'zh-CN': '点击未就绪客户端可单独安装',
    'en-US': 'Click any non-ready client to install individually',
    'ja-JP': '未準備のクライアントをクリックすると個別に導入できます',
  },
  'orchCard.noDetectedHint': {
    'zh-CN': '暂未在默认路径检测到客户端，点击「细项管理」可为任意客户端手动写入配置。',
    'en-US': 'No clients detected at default paths. Click "Manage" to configure any client manually.',
    'ja-JP': '既定パスでクライアントが見つかりません。「詳細管理」から手動で設定を書き込めます。',
  },
  'orchCard.colClient': {
    'zh-CN': '客户端',
    'en-US': 'Client',
    'ja-JP': 'クライアント',
  },
  'orchCard.colMcp': {
    'zh-CN': 'MCP 配置',
    'en-US': 'MCP config',
    'ja-JP': 'MCP 設定',
  },
  'orchCard.colHook': {
    'zh-CN': 'Hook 状态',
    'en-US': 'Hook status',
    'ja-JP': 'Hook 状態',
  },
  'orchCard.colAction': {
    'zh-CN': '操作',
    'en-US': 'Action',
    'ja-JP': '操作',
  },
  'orchCard.undetectedBadge': {
    'zh-CN': '未检测',
    'en-US': 'Not found',
    'ja-JP': '未検出',
  },
  'orchCard.actionUpgrade': {
    'zh-CN': '升级',
    'en-US': 'Update',
    'ja-JP': '更新',
  },
  'orchCard.actionInstall': {
    'zh-CN': '安装',
    'en-US': 'Install',
    'ja-JP': '導入',
  },
  'orchCard.hookEnabled': {
    'zh-CN': '已启用',
    'en-US': 'Enabled',
    'ja-JP': '有効',
  },
  'orchCard.actionRemove': {
    'zh-CN': '移除',
    'en-US': 'Remove',
    'ja-JP': '削除',
  },
  'orchCard.actionUpdate': {
    'zh-CN': '更新',
    'en-US': 'Update',
    'ja-JP': '更新',
  },
  'orchCard.actionEnable': {
    'zh-CN': '启用',
    'en-US': 'Enable',
    'ja-JP': '有効化',
  },
  'orchCard.actionDone': {
    'zh-CN': '完成',
    'en-US': 'Done',
    'ja-JP': '完了',
  },
  'orchCard.actionFix': {
    'zh-CN': '补齐',
    'en-US': 'Fix',
    'ja-JP': '補完',
  },
  'orchCard.onlyDetected': {
    'zh-CN': '仅显示已检测客户端',
    'en-US': 'Show detected only',
    'ja-JP': '検出済みのみ表示',
  },
  'orchCard.showUndetected': {
    'zh-CN': '显示未检测到的客户端 ({count})',
    'en-US': 'Show undetected clients ({count})',
    'ja-JP': '未検出のクライアントを表示 ({count})',
  },
  'orchCard.leadRulesTitle': {
    'zh-CN': '主控规则文件',
    'en-US': 'Lead rule files',
    'ja-JP': 'リードルールファイル',
  },
  'orchCard.leadRulesRepoSuffix': {
    'zh-CN': ' · 写入当前房间成员名册与调度约定',
    'en-US': ' · Write current room roster & dispatch rules',
    'ja-JP': ' · 現在のルームのメンバー一覧と進行規約を書き込み',
  },
  'orchCard.leadRulesNoRepo': {
    'zh-CN': '当前房间未绑定项目目录',
    'en-US': 'Current room has no bound project folder',
    'ja-JP': '現在のルームにはプロジェクトフォルダが未紐付けです',
  },
  'orchCard.leadRulesNoRoom': {
    'zh-CN': '打开已绑定项目目录的房间后可写入',
    'en-US': 'Open a room with a bound project folder to write rules',
    'ja-JP': 'プロジェクトフォルダを紐付けたルームを開くと書き込めます',
  },
  'orchCard.updateFileTitle': {
    'zh-CN': '更新 {file}',
    'en-US': 'Update {file}',
    'ja-JP': '{file} を更新',
  },
  'orchCard.writeFileTitle': {
    'zh-CN': '写入 {file}',
    'en-US': 'Write {file}',
    'ja-JP': '{file} を書き込む',
  },

  // McpPairingCard
  'pairing.scopeReadOnly': {
    'zh-CN': '仅只读',
    'en-US': 'Read-only',
    'ja-JP': '読み取り専用',
  },
  'pairing.scopeSupervised': {
    'zh-CN': '受控协作',
    'en-US': 'Supervised',
    'ja-JP': '制限付き協調',
  },
  'pairing.scopeFullAccess': {
    'zh-CN': '完全访问',
    'en-US': 'Full access',
    'ja-JP': 'フルアクセス',
  },
  'pairing.generatedNotice': {
    'zh-CN': '已生成一次性配对码 {code}（已复制，5 分钟内有效）',
    'en-US': 'Generated one-time pairing code {code} (copied, valid for 5 min)',
    'ja-JP': 'ワンタイムペアリングコード {code} を生成しました（コピー済み・5分間有効）',
  },
  'pairing.generateFailed': {
    'zh-CN': '生成失败：{error}',
    'en-US': 'Failed to generate: {error}',
    'ja-JP': '生成失敗：{error}',
  },
  'pairing.revokedNotice': {
    'zh-CN': '已吊销「{label}」的访问权限',
    'en-US': 'Revoked access for "{label}"',
    'ja-JP': '「{label}」のアクセス権を取り消しました',
  },
  'pairing.title': {
    'zh-CN': '外部 /mcp 配对码与 OAuth 接入',
    'en-US': 'External /mcp pairing codes & OAuth',
    'ja-JP': '外部 /mcp ペアリングコードと OAuth 接続',
  },
  'pairing.subtitle': {
    'zh-CN': '为外部终端或支持 OAuth 的客户端（如网页版 ChatGPT / Claude）生成 5 分钟一次性授权码。',
    'en-US': 'Generate a 5-minute one-time code for external terminals or OAuth clients (e.g. ChatGPT / Claude Web).',
    'ja-JP': '外部ターミナルや OAuth 対応クライアント（Web 版 ChatGPT / Claude など）向けに 5 分間有効なワンタイムコードを発行します。',
  },
  'pairing.copiedEndpoint': {
    'zh-CN': '已复制端点',
    'en-US': 'URL copied',
    'ja-JP': 'URL コピー済み',
  },
  'pairing.copyMcpUrl': {
    'zh-CN': '复制 /mcp 地址',
    'en-US': 'Copy /mcp URL',
    'ja-JP': '/mcp URL をコピー',
  },
  'pairing.labelPlaceholder': {
    'zh-CN': '客户端备注（如 ChatGPT Web）',
    'en-US': 'Client label (e.g. ChatGPT Web)',
    'ja-JP': 'クライアント名（例：ChatGPT Web）',
  },
  'pairing.generateBtn': {
    'zh-CN': '生成配对码',
    'en-US': 'Generate code',
    'ja-JP': 'コード発行',
  },
  'pairing.expiresAt': {
    'zh-CN': '{label} · {time} 过期',
    'en-US': '{label} · expires {time}',
    'ja-JP': '{label} · {time} 失効',
  },
  'pairing.revokeCodeTitle': {
    'zh-CN': '作废配对码',
    'en-US': 'Revoke pairing code',
    'ja-JP': 'ペアリングコードを無効化',
  },
  'pairing.toggleCommands': {
    'zh-CN': '查看 CLI / OAuth 接入命令',
    'en-US': 'CLI / OAuth setup commands',
    'ja-JP': 'CLI / OAuth 接続コマンドを表示',
  },
  'pairing.oauthHintPrefix': {
    'zh-CN': 'OAuth 客户端（如网页版 ChatGPT）直接填写 ',
    'en-US': 'For OAuth clients (e.g. ChatGPT Web), enter ',
    'ja-JP': 'OAuth クライアント（Web 版 ChatGPT など）では ',
  },
  'pairing.oauthHintSuffix': {
    'zh-CN': '，选择 OAuth 登录并在授权页输入上方一次性配对码即可（远端接入需先开启下方 Remote Bridge 与 HTTPS 隧道）。',
    'en-US': ', choose OAuth login, and enter the one-time code above (remote access requires Remote Bridge and an HTTPS tunnel below).',
    'ja-JP': ' を入力して OAuth ログインを選び、上のワンタイムコードを入力してください（リモート接続には下の Remote Bridge と HTTPS トンネルが必要です）。',
  },
  'pairing.authorizedTitle': {
    'zh-CN': '已授权客户端 ({count})',
    'en-US': 'Authorized clients ({count})',
    'ja-JP': '認証済みクライアント ({count})',
  },
  'pairing.authorizedEmpty': {
    'zh-CN': '暂无已配对的外部客户端',
    'en-US': 'No paired external clients yet',
    'ja-JP': 'ペアリング済みの外部クライアントはありません',
  },
  'pairing.clientTypeCode': {
    'zh-CN': '配对码',
    'en-US': 'Pairing code',
    'ja-JP': 'ペアリングコード',
  },
  'pairing.revokeBtn': {
    'zh-CN': '吊销',
    'en-US': 'Revoke',
    'ja-JP': '取消',
  },
});
