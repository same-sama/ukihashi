import { defineMessages } from '../../../shared/i18n';

export const appMessages = defineMessages({
  renderFailed: {
    'zh-CN': '界面加载失败，请重新加载窗口。',
    'en-US': 'The window failed to load.',
    'ja-JP': '画面の読み込みに失敗しました。',
  },
  reloadWindow: { 'zh-CN': '重新加载', 'en-US': 'Reload', 'ja-JP': '再読み込み' },
  confirmAction: { 'zh-CN': '确认', 'en-US': 'Confirm', 'ja-JP': '確認' },
  // Common separators & actions
  listSeparator: {
    'zh-CN': '、',
    'en-US': ', ',
    'ja-JP': '、',
  },
  commaSeparator: {
    'zh-CN': '，',
    'en-US': ', ',
    'ja-JP': '、',
  },
  cancel: {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  close: {
    'zh-CN': '关闭',
    'en-US': 'Close',
    'ja-JP': '閉じる',
  },
  confirmDelete: {
    'zh-CN': '确认删除',
    'en-US': 'Delete',
    'ja-JP': '削除する',
  },

  // Top bar (Settings / Remote) & shared window controls
  settingsBreadcrumb: {
    'zh-CN': '设置',
    'en-US': 'Settings',
    'ja-JP': '設定',
  },
  searchShortcutTitle: {
    'zh-CN': '搜索 (⌘K)',
    'en-US': 'Search (⌘K)',
    'ja-JP': '検索 (⌘K)',
  },
  toggleThemeTitle: {
    'zh-CN': '切换明暗主题',
    'en-US': 'Toggle light/dark theme',
    'ja-JP': 'ライト／ダークテーマを切替',
  },
  settingsShortcutTitle: {
    'zh-CN': '设置 (⌘,)',
    'en-US': 'Settings (⌘,)',
    'ja-JP': '設定 (⌘,)',
  },
  expandSidebarTitle: {
    'zh-CN': '展开侧边栏',
    'en-US': 'Expand sidebar',
    'ja-JP': 'サイドバーを展開',
  },
  collapseSidebarTitle: {
    'zh-CN': '收起侧边栏',
    'en-US': 'Collapse sidebar',
    'ja-JP': 'サイドバーを折りたたむ',
  },
  titlebarNavAria: {
    'zh-CN': '窗口导航',
    'en-US': 'Window navigation',
    'ja-JP': 'ウィンドウナビゲーション',
  },
  navBackAria: {
    'zh-CN': '后退',
    'en-US': 'Go back',
    'ja-JP': '戻る',
  },
  navForwardAria: {
    'zh-CN': '前进',
    'en-US': 'Go forward',
    'ja-JP': '進む',
  },
  navBackTitle: {
    'zh-CN': '后退 ({shortcut})',
    'en-US': 'Back ({shortcut})',
    'ja-JP': '戻る ({shortcut})',
  },
  navForwardTitle: {
    'zh-CN': '前进 ({shortcut})',
    'en-US': 'Forward ({shortcut})',
    'ja-JP': '進む ({shortcut})',
  },
  resizeSidebarAria: {
    'zh-CN': '调整侧边栏宽度',
    'en-US': 'Resize sidebar width',
    'ja-JP': 'サイドバーの幅を調整',
  },
  resizeWidthTooltip: {
    'zh-CN': '拖拽调整宽度（双击复位）',
    'en-US': 'Drag to resize (double-click to reset)',
    'ja-JP': 'ドラッグで幅を調整（ダブルクリックでリセット）',
  },
  resizeSplitAria: {
    'zh-CN': '调整中间分屏比例',
    'en-US': 'Resize split pane ratio',
    'ja-JP': '分割ペインの比率を調整',
  },
  resizeSplitTooltip: {
    'zh-CN': '拖拽调整分屏比例（双击复位 50/50）',
    'en-US': 'Drag to resize split (double-click to reset 50/50)',
    'ja-JP': 'ドラッグで比率を調整（ダブルクリックで 50/50）',
  },
  resizeRightPanelAria: {
    'zh-CN': '调整右侧工作台宽度',
    'en-US': 'Resize right panel width',
    'ja-JP': '右パネルの幅を調整',
  },
  expandRightPanelTitle: {
    'zh-CN': '展开右侧工作台（文件 / 终端 / 变更 / 任务 / 运行）',
    'en-US': 'Expand right panel (Files / Terminal / Changes / Tasks / Runs)',
    'ja-JP': '右パネルを展開（ファイル / ターミナル / 変更 / タスク / 実行）',
  },

  // Port fallback banner
  portFallbackBeforePort: {
    'zh-CN': '首选端口 ',
    'en-US': 'Preferred port ',
    'ja-JP': '優先ポート ',
  },
  portFallbackBetween: {
    'zh-CN': ' 已被占用，本地 MCP 网桥已切换至 ',
    'en-US': ' is in use. Local MCP bridge switched to ',
    'ja-JP': ' は使用中のため、ローカル MCP ブリッジを ',
  },
  portFallbackAfterUrl: {
    'zh-CN': '。静态 MCP 配置（如 Codex / Antigravity）需更新端口或释放原端口后重启。',
    'en-US':
      '. Update static MCP configs (e.g. Codex / Antigravity) or free the original port and restart.',
    'ja-JP':
      ' に切り替えました。静的 MCP 設定（Codex / Antigravity など）はポート更新か元のポート解放後に再起動してください。',
  },
  portFallbackViewConfig: {
    'zh-CN': '查看新配置',
    'en-US': 'View config',
    'ja-JP': '設定を表示',
  },

  // Thread header & breadcrumbs
  headerBarAria: {
    'zh-CN': '当前会话顶栏',
    'en-US': 'Current thread header',
    'ja-JP': '現在のスレッドヘッダー',
  },
  headerBrowsePathTitle: {
    'zh-CN': '浏览 {path}',
    'en-US': 'Browse {path}',
    'ja-JP': '{path} を表示',
  },
  headerBrowseScratchTitle: {
    'zh-CN': '浏览临时目录 {path}',
    'en-US': 'Browse scratch folder {path}',
    'ja-JP': '一時フォルダ {path} を表示',
  },
  headerScratchPill: {
    'zh-CN': '临时目录',
    'en-US': 'Scratch',
    'ja-JP': '一時',
  },
  headerLeadTitle: {
    'zh-CN': '主控 · {name}',
    'en-US': 'Lead · {name}',
    'ja-JP': 'リード · {name}',
  },
  headerLeadRoomTitle: {
    'zh-CN': '主控 · {name}（{room}）',
    'en-US': 'Lead · {name} ({room})',
    'ja-JP': 'リード · {name}（{room}）',
  },
  headerPausedTooltip: {
    'zh-CN': '自动接力已暂停',
    'en-US': 'Auto-relay paused',
    'ja-JP': '自動リレー一時停止中',
  },
  headerPausedBadge: {
    'zh-CN': '已暂停',
    'en-US': 'Paused',
    'ja-JP': '一時停止',
  },
  headerStoppedBadge: {
    'zh-CN': '已急停',
    'en-US': 'Stopped',
    'ja-JP': '停止済み',
  },
  headerDropOpenCenter: {
    'zh-CN': '· 松手在中间打开',
    'en-US': '· Drop to open here',
    'ja-JP': '· ドロップして中央で開く',
  },
  headerDropOpenShort: {
    'zh-CN': '松手打开',
    'en-US': 'Drop to open',
    'ja-JP': 'ドロップで開く',
  },
  headerReviewChangesTitle: {
    'zh-CN': '审查 {name} 的变更（{count} 个文件）',
    'en-US': 'Review changes from {name} ({count} files)',
    'ja-JP': '{name} の変更を確認（{count} ファイル）',
  },
  headerReviewChangesTitleSingle: {
    'zh-CN': '审查 {name} 的变更（1 个文件）',
    'en-US': 'Review changes from {name} (1 file)',
    'ja-JP': '{name} の変更を確認（1 ファイル）',
  },
  headerChangedCount: {
    'zh-CN': '{count} 变更',
    'en-US': '{count} changed',
    'ja-JP': '{count} 件変更',
  },
  headerPendingApprovalsTitle: {
    'zh-CN': '查看待审批命令',
    'en-US': 'View pending approvals',
    'ja-JP': '承認待ちコマンドを表示',
  },
  headerPauseRelayTitle: {
    'zh-CN': '暂停自动接力',
    'en-US': 'Pause auto-relay',
    'ja-JP': '自動リレーを一時停止',
  },
  headerResumeRelayTitle: {
    'zh-CN': '恢复自动接力',
    'en-US': 'Resume auto-relay',
    'ja-JP': '自動リレーを再開',
  },
  headerResumeButton: {
    'zh-CN': '恢复',
    'en-US': 'Resume',
    'ja-JP': '再開',
  },
  headerEmergencyStopTitle: {
    'zh-CN': '急停',
    'en-US': 'Emergency stop',
    'ja-JP': '緊急停止',
  },

  // Center tab strip & tooltips
  centerTablistAria: {
    'zh-CN': '中间视图切换',
    'en-US': 'Center view tabs',
    'ja-JP': '中央ビュー切替',
  },
  openSurface: {
    'zh-CN': '打开工作面',
    'en-US': 'Open surface',
    'ja-JP': 'パネルを開く',
  },
  closeTabLabel: {
    'zh-CN': '关闭标签页',
    'en-US': 'Close tab',
    'ja-JP': 'タブを閉じる',
  },
  closeItemAria: {
    'zh-CN': '关闭 {label}',
    'en-US': 'Close {label}',
    'ja-JP': '{label} を閉じる',
  },
  tabDiffLabel: {
    'zh-CN': '{name} · Diff',
    'en-US': '{name} · Diff',
    'ja-JP': '{name} · 差分',
  },
  tabSurfaceTooltip: {
    'zh-CN': '{tooltip}（可拖至画布分屏或拖回右侧栏）',
    'en-US': '{tooltip} (drag to canvas to split or back to right panel)',
    'ja-JP': '{tooltip}（キャンバスへドラッグで分割、または右パネルへ戻せます）',
  },
  tabFileTooltip: {
    'zh-CN': '{path}（可拖至画布分屏或拖回右侧栏）',
    'en-US': '{path} (drag to canvas to split or back to right panel)',
    'ja-JP': '{path}（キャンバスへドラッグで分割、または右パネルへ戻せます）',
  },
  tabTerminalTooltip: {
    'zh-CN': '{title} · {cwd}（可拖至画布分屏或拖回右侧栏）',
    'en-US': '{title} · {cwd} (drag to canvas to split or back to right panel)',
    'ja-JP': '{title} · {cwd}（キャンバスへドラッグで分割、または右パネルへ戻せます）',
  },
  tabAgentTooltip: {
    'zh-CN': '{name} 独立会话（可拖至画布分屏）',
    'en-US': '{name} session (drag to canvas to split)',
    'ja-JP': '{name} 個別セッション（キャンバスへドラッグで分割）',
  },
  tabDiffTooltip: {
    'zh-CN': '{name} Diff 评审',
    'en-US': '{name} Diff review',
    'ja-JP': '{name} 差分レビュー',
  },
  tabDiffTooltipWithBranch: {
    'zh-CN': '{name} ({branch}) Diff 评审',
    'en-US': '{name} ({branch}) Diff review',
    'ja-JP': '{name} ({branch}) 差分レビュー',
  },

  // Thread overflow menu
  paneMenuTitle: {
    'zh-CN': '窗格与视图选项',
    'en-US': 'Pane & view options',
    'ja-JP': 'ペインと表示オプション',
  },
  menuCloseSplit: {
    'zh-CN': '关闭分屏窗格',
    'en-US': 'Close split pane',
    'ja-JP': '分割ペインを閉じる',
  },
  menuSplitRight: {
    'zh-CN': '向右分屏',
    'en-US': 'Split right',
    'ja-JP': '右に分割',
  },
  menuNewTerminalRight: {
    'zh-CN': '在右侧新建终端',
    'en-US': 'New terminal on right',
    'ja-JP': '右に新規ターミナル',
  },
  menuSearchMessages: {
    'zh-CN': '搜索与筛选消息',
    'en-US': 'Search & filter',
    'ja-JP': '検索と絞り込み',
  },
  menuRoomSettings: {
    'zh-CN': '房间设置',
    'en-US': 'Room Settings',
    'ja-JP': 'ルーム設定',
  },
  roomHeaderMenuAria: {
    'zh-CN': '当前房间操作菜单',
    'en-US': 'Room actions menu',
    'ja-JP': 'ルーム操作メニュー',
  },
  menuHandoffRoom: {
    'zh-CN': '接力到新房间',
    'en-US': 'Hand off to new room',
    'ja-JP': '新しいルームへ引き継ぐ',
  },
  menuConnectAgent: {
    'zh-CN': '接入成员',
    'en-US': 'Connect agent',
    'ja-JP': 'エージェント接続',
  },
  menuBrowseFiles: {
    'zh-CN': '浏览项目文件',
    'en-US': 'Browse workspace files',
    'ja-JP': 'ファイルを表示',
  },
  menuRevealInFinder: {
    'zh-CN': '在访达中显示',
    'en-US': 'Reveal in Finder',
    'ja-JP': 'Finder で表示',
  },
  menuCopyPath: {
    'zh-CN': '复制目录路径',
    'en-US': 'Copy folder path',
    'ja-JP': 'フォルダパスをコピー',
  },
  menuResumeRelay: {
    'zh-CN': '恢复自动接力',
    'en-US': 'Resume auto-relay',
    'ja-JP': '自動リレーを再開',
  },
  menuAppSettings: {
    'zh-CN': '应用设置',
    'en-US': 'App Settings',
    'ja-JP': 'アプリ設定',
  },
  menuDeleteRoom: {
    'zh-CN': '删除房间',
    'en-US': 'Delete room',
    'ja-JP': 'ルームを削除',
  },
  toastPathCopied: {
    'zh-CN': '已复制目录路径',
    'en-US': 'Folder path copied',
    'ja-JP': 'パスをコピーしました',
  },
  menuPauseRelay: {
    'zh-CN': '暂停自动接力',
    'en-US': 'Pause auto-relay',
    'ja-JP': '自動リレーを一時停止',
  },
  menuEmergencyStopRoom: {
    'zh-CN': '急停房间',
    'en-US': 'Emergency stop',
    'ja-JP': 'ルームを緊急停止',
  },
  menuMoveToSplit: {
    'zh-CN': '移至分屏对比',
    'en-US': 'Move to split pane',
    'ja-JP': '分割ペインへ移動',
  },
  menuDockToRight: {
    'zh-CN': '停靠回右侧栏',
    'en-US': 'Dock to right panel',
    'ja-JP': '右パネルに戻す',
  },

  // Split drop overlay
  dropSplitLeft: {
    'zh-CN': '在左侧分屏预览',
    'en-US': 'Split preview on left',
    'ja-JP': '左側に分割プレビュー',
  },
  dropSplitRight: {
    'zh-CN': '在右侧分屏预览',
    'en-US': 'Split preview on right',
    'ja-JP': '右側に分割プレビュー',
  },
  dropSplitHintWithFile: {
    'zh-CN': '拖到顶栏开标签 · 拖到输入框引用',
    'en-US': 'Drop on header for tab · Drop on composer to cite',
    'ja-JP': 'ヘッダーでタブ化 · 入力欄で引用',
  },
  dropSplitHintTabOnly: {
    'zh-CN': '拖到顶栏开标签',
    'en-US': 'Drop on header to open tab',
    'ja-JP': 'ヘッダーへドロップでタブを開く',
  },

  // Command palette
  cmdGroupRooms: {
    'zh-CN': '房间',
    'en-US': 'Rooms',
    'ja-JP': 'ルーム',
  },
  cmdGroupCurrentRoom: {
    'zh-CN': '当前房间',
    'en-US': 'Current room',
    'ja-JP': '現在のルーム',
  },
  cmdGroupMembers: {
    'zh-CN': '房间成员',
    'en-US': 'Members',
    'ja-JP': 'メンバー',
  },
  cmdGroupActions: {
    'zh-CN': '操作',
    'en-US': 'Actions',
    'ja-JP': '操作',
  },
  cmdHintCurrentRoom: {
    'zh-CN': '当前房间',
    'en-US': 'Active',
    'ja-JP': '現在',
  },
  cmdHintConfigure: {
    'zh-CN': '打开配置',
    'en-US': 'Configure',
    'ja-JP': '設定',
  },
  cmdSwitchToLead: {
    'zh-CN': '切换到主控 · {name}',
    'en-US': 'Switch to Lead · {name}',
    'ja-JP': 'リードへ切替 · {name}',
  },
  cmdBackToDiscussion: {
    'zh-CN': '返回讨论',
    'en-US': 'Back to discussion',
    'ja-JP': 'チャットに戻る',
  },
  cmdOpenSplitPane: {
    'zh-CN': '打开分屏窗格 (⌘\\)',
    'en-US': 'Open split pane (⌘\\)',
    'ja-JP': '分割ペインを開く (⌘\\)',
  },
  cmdNewTerminalRight: {
    'zh-CN': '在右侧打开新终端',
    'en-US': 'Open new terminal on right',
    'ja-JP': '右パネルに新規ターミナルを開く',
  },
  cmdSwitchTerminalRight: {
    'zh-CN': '切换到右侧终端',
    'en-US': 'Switch to right terminal',
    'ja-JP': '右パネルのターミナルへ切替',
  },
  cmdViewGitDiff: {
    'zh-CN': '查看 Git 变更 (Diff)',
    'en-US': 'View Git changes (Diff)',
    'ja-JP': 'Git 変更 (Diff) を表示',
  },
  cmdViewRuns: {
    'zh-CN': '查看并行运行态与审批',
    'en-US': 'View parallel runs & approvals',
    'ja-JP': '並列実行と承認を表示',
  },
  cmdViewTasks: {
    'zh-CN': '查看房间任务',
    'en-US': 'View room tasks',
    'ja-JP': 'ルームのタスクを表示',
  },
  cmdBrowseFiles: {
    'zh-CN': '浏览项目文件',
    'en-US': 'Browse project files',
    'ja-JP': 'プロジェクトファイルを表示',
  },
  cmdRoomSettings: {
    'zh-CN': '房间设置与共享规范',
    'en-US': 'Room Settings & shared rules',
    'ja-JP': 'ルーム設定と共有ルール',
  },
  cmdNewRoom: {
    'zh-CN': '新建房间',
    'en-US': 'New Room',
    'ja-JP': '新規ルーム',
  },
  cmdConnectAgent: {
    'zh-CN': '接入 Provider',
    'en-US': 'Connect Provider',
    'ja-JP': 'Provider を接続',
  },
  cmdOpenOrchestration: {
    'zh-CN': '打开 Provider 设置',
    'en-US': 'Open Provider Settings',
    'ja-JP': 'Provider 設定を開く',
  },
  cmdOpenSettings: {
    'zh-CN': '打开设置',
    'en-US': 'Open Settings',
    'ja-JP': '設定を開く',
  },

  // Provider labels (non-brand)
  providerCustomCli: {
    'zh-CN': '自定义 CLI',
    'en-US': 'Custom CLI',
    'ja-JP': 'カスタム CLI',
  },
  providerMcpExternal: {
    'zh-CN': '外部 MCP 窗口',
    'en-US': 'External MCP',
    'ja-JP': '外部 MCP ウィンドウ',
  },

  // Copied agent prompts (preserve exact ukihashi_* MCP tool syntax)
  // Approval quick reject note
  approvalQuickRejectNote: {
    'zh-CN': '顶部横幅快捷拒绝',
    'en-US': 'Quick-rejected from top banner',
    'ja-JP': '上部バナーからクイック却下',
  },

  // Handoff room default name
  handoffRoomNameTemplate: {
    'zh-CN': '{name} · 续接',
    'en-US': '{name} · Follow-up',
    'ja-JP': '{name} · 引き継ぎ',
  },

  // Toasts
  toastAgentTriggered: {
    'zh-CN': '已触发 {name} 运行',
    'en-US': 'Triggered {name}',
    'ja-JP': '{name} の実行を開始しました',
  },
  toastAgentTriggeredNow: {
    'zh-CN': '已触发 {name} 立即运行',
    'en-US': 'Triggered {name} to run now',
    'ja-JP': '{name} を即時実行しました',
  },
  toastAgentWakeSignal: {
    'zh-CN': '已向 {name} 发送实时唤醒信号',
    'en-US': 'Sent live wake signal to {name}',
    'ja-JP': '{name} にリアルタイム起動シグナルを送信しました',
  },
  disconnectBusy: {
    'zh-CN': '断开 {name} 与房间的连接？成员和工作记录会保留，外部窗口中的操作可能仍会继续。断开后不会自动重连。',
    'en-US': 'Disconnect {name} from this room? The member and history stay. Work in the external window may continue. Automatic reconnect will stop.',
    'ja-JP': '{name} を切断しますか？メンバーと履歴は残ります。外部ウィンドウでの作業は続く場合があります。自動再接続は停止します。',
  },
  toastMemberDisconnected: {
    'zh-CN': '已断开 {name}，不会自动重连。',
    'en-US': '{name} disconnected. Automatic reconnect is off.',
    'ja-JP': '{name} を切断しました。自動再接続は行いません。',
  },
  toastAgentStopped: {
    'zh-CN': '已停止当前 Agent',
    'en-US': 'Stopped agent',
    'ja-JP': 'Agent を停止しました',
  },
  toastAgentRetried: {
    'zh-CN': '已重新触发执行',
    'en-US': 'Re-triggered execution',
    'ja-JP': '実行を再トリガーしました',
  },
  toastAgentSessionReset: {
    'zh-CN': '已重置会话上下文',
    'en-US': 'Session context reset',
    'ja-JP': 'セッションコンテキストをリセットしました',
  },
  toastWorktreeCreated: {
    'zh-CN': '已基于 {baseBranch} 派生分支 {branchName}',
    'en-US': 'Created branch {branchName} from {baseBranch}',
    'ja-JP': '{baseBranch} からブランチ {branchName} を作成しました',
  },
  toastWorktreeCreateFailed: {
    'zh-CN': '派生分支失败：{message}',
    'en-US': 'Failed to create branch: {message}',
    'ja-JP': 'ブランチ作成に失敗しました：{message}',
  },
  toastWorktreeSwitched: {
    'zh-CN': '{name} 已切换到分支 {branchName}',
    'en-US': '{name} switched to branch {branchName}',
    'ja-JP': '{name} をブランチ {branchName} に切り替えました',
  },
  toastWorktreeSwitchedDetached: {
    'zh-CN': '{name} 已切到 {branchName}，可在左侧成员栏复制续听指令',
    'en-US': '{name} switched to {branchName} · Copy resume instructions from the member list',
    'ja-JP': '{name} を {branchName} に切替（メンバー一覧から再待機の指示をコピー）',
  },
  toastSwitchFailed: {
    'zh-CN': '切换失败：{message}',
    'en-US': 'Switch failed: {message}',
    'ja-JP': '切替に失敗しました：{message}',
  },
  toastTerminalOpenFailed: {
    'zh-CN': '打开终端失败：{message}',
    'en-US': 'Failed to open terminal: {message}',
    'ja-JP': 'ターミナル起動に失敗しました：{message}',
  },
  toastTerminalRestartFailed: {
    'zh-CN': '重启终端失败：{message}',
    'en-US': 'Failed to restart terminal: {message}',
    'ja-JP': 'ターミナル再起動に失敗しました：{message}',
  },
  toastDeliverFailed: {
    'zh-CN': '交付失败：{message}',
    'en-US': 'Delivery failed: {message}',
    'ja-JP': '配信に失敗しました：{message}',
  },
  toastSwitchPromptCopied: {
    'zh-CN': '已复制 {name} 的分支切换与续听口令',
    'en-US': 'Copied branch-switch & resume prompt for {name}',
    'ja-JP': '{name} のブランチ切替・再開プロンプトをコピーしました',
  },
  toastHandoffPackCopied: {
    'zh-CN': '已复制 {name} 的任务交接包（可直接粘贴到新窗口）',
    'en-US': 'Copied handoff pack for {name} (paste into a new window)',
    'ja-JP': '{name} の引き継ぎパックをコピーしました（新しいウィンドウに貼付可）',
  },
  toastHandoffPackFailed: {
    'zh-CN': '生成交接包失败：{message}',
    'en-US': 'Failed to build handoff pack: {message}',
    'ja-JP': '引き継ぎパック生成に失敗しました：{message}',
  },
  toastTransferDelivered: {
    'zh-CN': '已将 {from} 的任务转交给 {to}，正在接手',
    'en-US': 'Transferred task from {from} to {to}; taking over now',
    'ja-JP': '{from} のタスクを {to} に引き継ぎました（対応開始）',
  },
  toastTransferDeliveredWithTask: {
    'zh-CN': '已将 {from} 的任务转交给 {to}（已改派「{task}」），正在接手',
    'en-US': 'Transferred task from {from} to {to} (reassigned "{task}"); taking over now',
    'ja-JP': '{from} のタスクを {to} に引き継ぎました（「{task}」を再割当・対応開始）',
  },
  toastTransferQueuedOffline: {
    'zh-CN': '已转交给 {to}；对方暂未挂起监听，连入后会自动注入（已顺手复制备用文本）',
    'en-US': 'Transferred to {to} (offline; will auto-inject on connect, backup copied)',
    'ja-JP': '{to} に引き継ぎました（未待機のため接続時に自動注入・控えをコピー済み）',
  },
  toastTransferQueuedOfflineWithTask: {
    'zh-CN':
      '已转交给 {to}（已改派「{task}」）；对方暂未挂起监听，连入后会自动注入（已顺手复制备用文本）',
    'en-US':
      'Transferred to {to} (reassigned "{task}"); offline, will auto-inject on connect (backup copied)',
    'ja-JP':
      '{to} に引き継ぎました（「{task}」を再割当・未待機のため接続時に自動注入・控えをコピー済み）',
  },
  toastTransferStaged: {
    'zh-CN': '已暂存转交给 {to}，恢复房间后生效',
    'en-US': 'Transfer to {to} queued; takes effect when room resumes',
    'ja-JP': '{to} への引き継ぎを保留しました（ルーム再開後に反映）',
  },
  toastTransferStagedWithTask: {
    'zh-CN': '已暂存转交给 {to}（已改派「{task}」），恢复房间后生效',
    'en-US': 'Transfer to {to} queued (reassigned "{task}"); takes effect when room resumes',
    'ja-JP': '{to} への引き継ぎを保留しました（「{task}」を再割当・ルーム再開後に反映）',
  },
  toastTransferFailed: {
    'zh-CN': '任务转交失败：{message}',
    'en-US': 'Task transfer failed: {message}',
    'ja-JP': 'タスク引き継ぎに失敗しました：{message}',
  },
  toastWorkerKeepOpenOn: {
    'zh-CN': '已设为保持打开（豁免自动回收）',
    'en-US': 'Marked keep-open (exempt from auto-cleanup)',
    'ja-JP': '常時維持に設定しました（自動回収の対象外）',
  },
  toastWorkerKeepOpenOff: {
    'zh-CN': '已恢复完成后自动回收',
    'en-US': 'Restored auto-cleanup after completion',
    'ja-JP': '完了後の自動回収に戻しました',
  },
  toastSavedToProject: {
    'zh-CN': '已保存到项目目录：{path}',
    'en-US': 'Saved to project folder: {path}',
    'ja-JP': 'プロジェクトフォルダに保存しました：{path}',
  },
  toastSavedToScratch: {
    'zh-CN': '已保存到临时目录：{path}',
    'en-US': 'Saved to scratch folder: {path}',
    'ja-JP': '一時フォルダに保存しました：{path}',
  },
  toastFileMentioned: {
    'zh-CN': '已引用 {path} 到输入框',
    'en-US': 'Cited {path} in composer',
    'ja-JP': '{path} を入力欄に引用しました',
  },
  toastTaskBranchCreated: {
    'zh-CN': '已派生任务分支 {branch}',
    'en-US': 'Created task branch {branch}',
    'ja-JP': 'タスクブランチ {branch} を作成しました',
  },
  toastTaskCreateFailed: {
    'zh-CN': '创建任务失败：{message}',
    'en-US': 'Failed to create task: {message}',
    'ja-JP': 'タスク作成に失敗しました：{message}',
  },
  toastTaskDeleted: {
    'zh-CN': '已删除任务',
    'en-US': 'Task deleted',
    'ja-JP': 'タスクを削除しました',
  },
  toastTaskDispatchedWoken: {
    'zh-CN': '已派发并唤醒 @{name}',
    'en-US': 'Dispatched and woke @{name}',
    'ja-JP': '@{name} に割り当てて起動しました',
  },
  toastTaskDeferred: {
    'zh-CN': '任务已排队，等 @{name} 主动监听时领取。',
    'en-US': 'Task queued until @{name} starts listening.',
    'ja-JP': '@{name} が待機を開始するとタスクを受け取ります。',
  },
  toastTaskDispatchedQueued: {
    'zh-CN': '已排入等待领取：@{name} 尚未挂起监听',
    'en-US': 'Queued for pickup: @{name} is not listening yet',
    'ja-JP': '受取待ちに登録：@{name} はまだ待機していません',
  },
  toastTakeoverCopied: {
    'zh-CN': '已复制 {name} 的接管指令，10 分钟内有效。新会话接入后原凭证失效。',
    'en-US': 'Copied takeover for {name}. Valid for 10 minutes. Joining revokes the old key.',
    'ja-JP': '{name} の引き継ぎ指示をコピーしました。10 分間有効です。接続後に以前のキーは無効になります。',
  },
  toastResumePromptCopied: {
    'zh-CN': '已复制 {name} 的续听指令，请在 10 分钟内粘贴到原会话。',
    'en-US': 'Paste the copied prompt into the original {name} conversation within 10 minutes.',
    'ja-JP': '10 分以内にコピーした指示を元の {name} の会話に貼り付けてください。',
  },
  toastJoinPromptCopied: {
    'zh-CN': '已复制 {name} 的接入指令，请在 10 分钟内粘贴到目标窗口。',
    'en-US': 'Paste the copied prompt into the target {name} window within 10 minutes.',
    'ja-JP': '10 分以内にコピーした指示を対象の {name} ウィンドウに貼り付けてください。',
  },
  toastBaseBranchChanged: {
    'zh-CN': '默认基准分支已切换为 {branch}',
    'en-US': 'Default base branch set to {branch}',
    'ja-JP': '既定のベースブランチを {branch} に変更しました',
  },
  toastRepoBound: {
    'zh-CN': '已绑定项目目录',
    'en-US': 'Project folder bound',
    'ja-JP': 'プロジェクトフォルダを紐付けました',
  },
  toastLeadProviderLocked: {
    'zh-CN': '主控引擎已固定（可随时换模型），如需更换主控请交接到新房间',
    'en-US':
      'Lead engine is locked (model can be changed anytime). Hand off to a new room to change the lead.',
    'ja-JP':
      'リードのエンジンは固定です（モデルは随時変更可）。リードを変更するには新しいルームへ引き継いでください。',
  },
  toastProviderSwitched: {
    'zh-CN': '已将 {name} 切换为 {provider}（下条消息自动交接）',
    'en-US': 'Switched {name} to {provider} (hands off on next message)',
    'ja-JP': '{name} を {provider} に切り替えました（次のメッセージで自動引き継ぎ）',
  },
  toastModelConfigUpdated: {
    'zh-CN': '已更新 {name} 的默认模型配置',
    'en-US': 'Updated default model for {name}',
    'ja-JP': '{name} の既定モデル設定を更新しました',
  },
  toastCliRescanned: {
    'zh-CN': '已完成本地 CLI 路径重新探测',
    'en-US': 'Re-scanned local CLI paths',
    'ja-JP': 'ローカル CLI パスを再検出しました',
  },
  toastRemoteTokenRotated: {
    'zh-CN': '已重置 Remote Bridge 访问密钥',
    'en-US': 'Rotated Remote Bridge access token',
    'ja-JP': 'Remote Bridge アクセストークンを再生成しました',
  },
  toastRemoteDisconnected: {
    'zh-CN': '已断开远端房间连接',
    'en-US': 'Disconnected from remote room',
    'ja-JP': 'リモートルームから切断しました',
  },
  toastRemoteConnected: {
    'zh-CN': '已接入远端房间 ({url})',
    'en-US': 'Connected to remote room ({url})',
    'ja-JP': 'リモートルームに接続しました ({url})',
  },
  toastEmptyProjectRemoved: {
    'zh-CN': '已从列表移除空项目「{name}」',
    'en-US': 'Removed empty project "{name}"',
    'ja-JP': '空のプロジェクト「{name}」を一覧から削除しました',
  },
  toastRoomResumed: {
    'zh-CN': '已恢复房间自动接力',
    'en-US': 'Room auto-relay resumed',
    'ja-JP': 'ルームの自動リレーを再開しました',
  },
  toastRoomResumedWoken: {
    'zh-CN': '已恢复接力并唤醒 {agents}',
    'en-US': 'Resumed relay and woke {agents}',
    'ja-JP': 'リレーを再開し {agents} を起動しました',
  },
  toastEmergencyStopped: {
    'zh-CN': '已急停所有自动唤醒与执行',
    'en-US': 'Emergency stopped all auto-wakes and runs',
    'ja-JP': 'すべての自動起動と実行を緊急停止しました',
  },
  toastDecisionRejected: {
    'zh-CN': '已打回返工',
    'en-US': 'Sent back for rework',
    'ja-JP': '差し戻しました',
  },
  toastDecisionRejectedWoken: {
    'zh-CN': '已打回返工并唤醒 {agents}',
    'en-US': 'Sent back for rework and woke {agents}',
    'ja-JP': '差し戻し、{agents} を起動しました',
  },
  toastDecisionApproved: {
    'zh-CN': '已拍板确认',
    'en-US': 'Decision confirmed',
    'ja-JP': '意思決定を確定しました',
  },
  toastDecisionApprovedWoken: {
    'zh-CN': '已拍板确认并唤醒 {agents}',
    'en-US': 'Decision confirmed and woke {agents}',
    'ja-JP': '意思決定を確定し {agents} を起動しました',
  },
  toastDiffFeedbackSent: {
    'zh-CN': '已将 Diff 评审批注发回给 @{name}',
    'en-US': 'Sent Diff review feedback to @{name}',
    'ja-JP': '差分レビュー注釈を @{name} に送信しました',
  },
  toastAgentUpgradedManaged: {
    'zh-CN': '已将 {name} 升级为免切窗自动运行',
    'en-US': 'Upgraded {name} to managed auto-run mode',
    'ja-JP': '{name} を自動実行モードにアップグレードしました',
  },
  toastAgentImportedSession: {
    'zh-CN': '已为 {name} 绑定历史对话，收到任务后尝试续聊',
    'en-US': 'History linked to {name}. Resume will be attempted on assignment.',
    'ja-JP': '{name} に履歴を紐付けました。タスク受信時に再開を試みます',
  },
  toastAgentAddedToRoom: {
    'zh-CN': '已将 {name} 加入房间',
    'en-US': 'Added {name} to room',
    'ja-JP': '{name} をルームに追加しました',
  },
  toastProjectReadyContinueRoom: {
    'zh-CN': '项目「{name}」已就绪（已初始化 Git），继续新建房间',
    'en-US': 'Project "{name}" ready (Git initialized). Continue creating room.',
    'ja-JP': 'プロジェクト「{name}」の準備完了（Git 初期化済み）。ルーム作成を続けます。',
  },
  toastProjectUpdatedContinueRoom: {
    'zh-CN': '已更新项目「{name}」，继续新建房间',
    'en-US': 'Updated project "{name}". Continue creating room.',
    'ja-JP': 'プロジェクト「{name}」を更新しました。ルーム作成を続けます。',
  },
  toastProjectAddedContinueRoom: {
    'zh-CN': '项目「{name}」已添加，继续新建房间',
    'en-US': 'Added project "{name}". Continue creating room.',
    'ja-JP': 'プロジェクト「{name}」を追加しました。ルーム作成を続けます。',
  },
  toastProjectCreatedGit: {
    'zh-CN': '已创建项目「{name}」（已初始化 Git）',
    'en-US': 'Created project "{name}" (Git initialized)',
    'ja-JP': 'プロジェクト「{name}」を作成しました（Git 初期化済み）',
  },
  toastProjectUpdated: {
    'zh-CN': '已更新项目「{name}」',
    'en-US': 'Updated project "{name}"',
    'ja-JP': 'プロジェクト「{name}」を更新しました',
  },
  toastProjectAddedHint: {
    'zh-CN': '已添加项目「{name}」，点击项目旁的 + 新建房间',
    'en-US': 'Added project "{name}". Click + next to it to create a room.',
    'ja-JP': 'プロジェクト「{name}」を追加しました。横の + から新規ルームを作成できます。',
  },
  toastHandoffCreated: {
    'zh-CN': '已从「{source}」交接到「{target}」',
    'en-US': 'Handed off from "{source}" to "{target}"',
    'ja-JP': '「{source}」から「{target}」へ引き継ぎました',
  },
  toastHandoffCreatedWithTasks: {
    'zh-CN': '已从「{source}」交接到「{target}」（转入 {count} 项任务）',
    'en-US': 'Handed off from "{source}" to "{target}" ({count} tasks transferred)',
    'ja-JP': '「{source}」から「{target}」へ引き継ぎました（タスク {count} 件移行）',
  },
  toastHandoffCreatedWithOneTask: {
    'zh-CN': '已从「{source}」交接到「{target}」（转入 1 项任务）',
    'en-US': 'Handed off from "{source}" to "{target}" (1 task transferred)',
    'ja-JP': '「{source}」から「{target}」へ引き継ぎました（タスク 1 件移行）',
  },
  toastRoomSettingsSaved: {
    'zh-CN': '房间设置已保存',
    'en-US': 'Room settings saved',
    'ja-JP': 'ルーム設定を保存しました',
  },
  promoteExtraCopied: {
    'zh-CN': '已复制 {count} 个文件',
    'en-US': '{count} files copied',
    'ja-JP': '{count} ファイルをコピー',
  },
  promoteExtraCopiedSingle: {
    'zh-CN': '已复制 1 个文件',
    'en-US': '1 file copied',
    'ja-JP': '1 ファイルをコピー',
  },
  promoteExtraGitInit: {
    'zh-CN': '已初始化 Git',
    'en-US': 'Git initialized',
    'ja-JP': 'Git 初期化済み',
  },
  toastPromotedToProject: {
    'zh-CN': '已转为正式项目',
    'en-US': 'Promoted to project',
    'ja-JP': 'プロジェクトへ昇格しました',
  },
  toastPromotedToProjectWithExtras: {
    'zh-CN': '已转为正式项目（{extras}）',
    'en-US': 'Promoted to project ({extras})',
    'ja-JP': 'プロジェクトへ昇格しました（{extras}）',
  },
  toastRoomDeleted: {
    'zh-CN': '已删除房间「{name}」',
    'en-US': 'Deleted room "{name}"',
    'ja-JP': 'ルーム「{name}」を削除しました',
  },
  toastWorktreeRemoved: {
    'zh-CN': '已清理 Worktree',
    'en-US': 'Worktree removed',
    'ja-JP': 'Worktree を削除しました',
  },

  // Delete room confirmation modal
  deleteRoomTitle: {
    'zh-CN': '确认删除房间？',
    'en-US': 'Delete this room?',
    'ja-JP': 'ルームを削除しますか？',
  },
  deleteRoomBodyBefore: {
    'zh-CN': '将永久删除房间 ',
    'en-US': 'This will permanently delete all messages, tasks, and approval records in room ',
    'ja-JP': 'ルーム ',
  },
  deleteRoomQuotedName: {
    'zh-CN': '「{name}」',
    'en-US': '"{name}"',
    'ja-JP': '「{name}」',
  },
  deleteRoomBodyAfter: {
    'zh-CN': ' 的所有消息、任务与审批记录，并中止进行中的 Agent 监听。',
    'en-US': ', and stop any active agent listeners.',
    'ja-JP': ' のメッセージ・タスク・承認履歴をすべて完全削除し、実行中の Agent 待機を停止します。',
  },
  deleteRoomCleanupWorktrees: {
    'zh-CN': '同时清理该房间在磁盘上的 Git Worktree 与临时分支',
    'en-US': 'Also remove Git Worktrees and temporary branches on disk',
    'ja-JP': 'ディスク上の Git Worktree と一時ブランチも削除する',
  },
  deleteRoomScratchEmpty: {
    'zh-CN': '同时删除临时目录（空目录）',
    'en-US': 'Also delete scratch folder (empty)',
    'ja-JP': '一時フォルダも削除（空）',
  },
  deleteRoomScratchNonEmpty: {
    'zh-CN': '同时删除临时目录（{count} 项）',
    'en-US': 'Also delete scratch folder ({count} items)',
    'ja-JP': '一時フォルダも削除（{count} 件）',
  },
  deleteRoomScratchSingle: {
    'zh-CN': '同时删除临时目录（1 项）',
    'en-US': 'Also delete scratch folder (1 item)',
    'ja-JP': '一時フォルダも削除（1 件）',
  },
  deleteRoomScratchKeepDefault: {
    'zh-CN': '默认保留：{path}',
    'en-US': 'Kept by default: {path}',
    'ja-JP': '既定では保持：{path}',
  },

  // Remove worktree confirmation modal
  removeWorktreeTitle: {
    'zh-CN': '移除 {name} 的 Worktree？',
    'en-US': 'Remove Worktree for {name}?',
    'ja-JP': '{name} の Worktree を削除しますか？',
  },
  removeWorktreeDirtyWarn: {
    'zh-CN': '检测到 {count} 个未提交/未跟踪文件，移除将永久丢弃这些改动',
    'en-US':
      '{count} uncommitted/untracked files detected. Removing will permanently discard these changes.',
    'ja-JP':
      '未コミット／未追跡のファイルが {count} 件あります。削除すると変更は完全に失われます。',
  },
  removeWorktreeDirtyWarnSingle: {
    'zh-CN': '检测到 1 个未提交/未跟踪文件，移除将永久丢弃这些改动',
    'en-US':
      '1 uncommitted/untracked file detected. Removing will permanently discard this change.',
    'ja-JP': '未コミット／未追跡のファイルが 1 件あります。削除すると変更は完全に失われます。',
  },
  removeWorktreeMoreFiles: {
    'zh-CN': '…还有 {count} 个文件',
    'en-US': '…and {count} more files',
    'ja-JP': '…他 {count} 件のファイル',
  },
  removeWorktreeMoreFilesSingle: {
    'zh-CN': '…还有 1 个文件',
    'en-US': '…and 1 more file',
    'ja-JP': '…他 1 件のファイル',
  },
  removeWorktreeClean: {
    'zh-CN': '当前 Worktree 干净，没有未提交修改。',
    'en-US': 'Worktree is clean with no uncommitted changes.',
    'ja-JP': 'Worktree はクリーンで、未コミットの変更はありません。',
  },
  removeWorktreeCleanAhead: {
    'zh-CN': '当前 Worktree 干净，没有未提交修改（分支尚有 {count} 个未合入 commit）。',
    'en-US':
      'Worktree is clean with no uncommitted changes ({count} unmerged commits on branch).',
    'ja-JP':
      'Worktree はクリーンで、未コミットの変更はありません（未マージのコミットが {count} 件あります）。',
  },
  removeWorktreeCleanAheadSingle: {
    'zh-CN': '当前 Worktree 干净，没有未提交修改（分支尚有 1 个未合入 commit）。',
    'en-US': 'Worktree is clean with no uncommitted changes (1 unmerged commit on branch).',
    'ja-JP':
      'Worktree はクリーンで、未コミットの変更はありません（未マージのコミットが 1 件あります）。',
  },
  removeWorktreeDeleteBranchBefore: {
    'zh-CN': '同时强制删除分支 ',
    'en-US': 'Also force-delete branch ',
    'ja-JP': 'ブランチ ',
  },
  removeWorktreeDeleteBranchAfter: {
    'zh-CN': '',
    'en-US': '',
    'ja-JP': ' も強制削除する',
  },
  removeWorktreeForceConfirm: {
    'zh-CN': '强制移除（丢弃改动）',
    'en-US': 'Force remove (discard)',
    'ja-JP': '強制削除（変更を破棄）',
  },
  removeWorktreeConfirmBtn: {
    'zh-CN': '确认移除',
    'en-US': 'Remove',
    'ja-JP': '削除する',
  },

  // Utility: composer-banner.ts
  bannerVisibleGateSingle: {
    'zh-CN': '等待你拍板 · 点上方选项，或直接发消息答复',
    'en-US': 'Decision needed · Pick above or reply',
    'ja-JP': '意思決定待ち · 上で選択または返信',
  },
  bannerVisibleGateSingleExtra: {
    'zh-CN': '等待你拍板 · 点上方选项，或直接发消息答复（另 {extra} 项在子会话）',
    'en-US': 'Decision needed · Pick above or reply (+{extra} in sub-sessions)',
    'ja-JP': '意思決定待ち · 上で選択または返信（サブに他 {extra} 件）',
  },
  bannerVisibleGateMulti: {
    'zh-CN': '有 {count} 项待拍板 · 请在上方点选，或点卡片「回复」',
    'en-US': '{count} decisions pending · Pick above or reply on card',
    'ja-JP': '{count} 件の意思決定待ち · 上で選択またはカードから返信',
  },
  bannerVisibleGateMultiExtra: {
    'zh-CN': '有 {count} 项待拍板 · 请在上方点选，或点卡片「回复」（另 {extra} 项在子会话）',
    'en-US': '{count} decisions pending · Pick above or reply (+{extra} in sub-sessions)',
    'ja-JP': '{count} 件の意思決定待ち · 上で選択または返信（サブに他 {extra} 件）',
  },
  bannerVisibleGateTooltipFallback: {
    'zh-CN': '请在上方卡片点选，或直接发消息答复',
    'en-US': 'Pick an option on the card above or send a reply',
    'ja-JP': '上のカードで選択するか、メッセージで返信してください',
  },
  bannerWorkerGateTooltipFallback: {
    'zh-CN': '{author} 有待拍板问题',
    'en-US': '{author} has a pending decision',
    'ja-JP': '{author} に意思決定待ちの質問があります',
  },
  bannerMemberFallback: {
    'zh-CN': '成员',
    'en-US': 'Member',
    'ja-JP': 'メンバー',
  },
  bannerPausedNeedUser: {
    'zh-CN': '{name} 等待你的确认',
    'en-US': '{name} is waiting for your confirmation',
    'ja-JP': '{name} が確認を待っています',
  },
  bannerPausedTurnLimit: {
    'zh-CN': '已达回合上限 ({max})',
    'en-US': 'Auto-turn limit reached ({max})',
    'ja-JP': '自動ターン上限に達しました ({max})',
  },
  bannerPausedCircuitBroken: {
    'zh-CN': '连续异常已暂停',
    'en-US': 'Paused after repeated errors',
    'ja-JP': '連続エラーのため一時停止しました',
  },
  bannerPausedManual: {
    'zh-CN': '自动接力已暂停',
    'en-US': 'Auto-relay paused',
    'ja-JP': '自動リレーを一時停止中',
  },

  // Utility: timeline.ts
  timelineCodePlaceholder: {
    'zh-CN': '[代码]',
    'en-US': '[code]',
    'ja-JP': '[コード]',
  },
  timelineUpdateSubmitted: {
    'zh-CN': '已提交更新',
    'en-US': 'Update submitted',
    'ja-JP': '更新を送信しました',
  },
  timelineDispatchedWaiting: {
    'zh-CN': '已派发，等待回复…',
    'en-US': 'Dispatched, waiting for reply…',
    'ja-JP': '送信済み、返信待ち…',
  },

  // Utility: workbench.ts
  surfaceFiles: {
    'zh-CN': '文件',
    'en-US': 'Files',
    'ja-JP': 'ファイル',
  },
  surfaceTasks: {
    'zh-CN': '任务',
    'en-US': 'Tasks',
    'ja-JP': 'タスク',
  },
  surfaceRuns: {
    'zh-CN': '运行',
    'en-US': 'Runs',
    'ja-JP': '実行',
  },
  workbenchNewTab: {
    'zh-CN': '新标签页',
    'en-US': 'New tab',
    'ja-JP': '新しいタブ',
  },

  // Utility: diff.ts
  diffFeedbackHeader: {
    'zh-CN': '@{agentName} 请根据以下 Diff 评审批注进行修改：',
    'en-US': '@{agentName} Please update based on the following Diff review annotations:',
    'ja-JP': '@{agentName} 以下の差分レビュー注釈に基づいて修正してください：',
  },
  diffFeedbackHeaderWithBranch: {
    'zh-CN': '@{agentName} 请根据以下 Diff 评审批注进行修改（分支 `{branchName}`）：',
    'en-US':
      '@{agentName} Please update based on the following Diff review annotations (branch `{branchName}`):',
    'ja-JP':
      '@{agentName} 以下の差分レビュー注釈に基づいて修正してください（ブランチ `{branchName}`）：',
  },
  diffFeedbackOldLinePrefix: {
    'zh-CN': '旧行 ',
    'en-US': 'old L',
    'ja-JP': '旧行 ',
  },

  // Native GUI Lead takeover & mirror
  headerOpenInNativeApp: {
    'zh-CN': '在 {app} 中打开',
    'en-US': 'Open in {app}',
    'ja-JP': '{app} で開く',
  },
  headerActiveInNativeApp: {
    'zh-CN': '已在 {app} 中',
    'en-US': 'In {app}',
    'ja-JP': '{app} で接続中',
  },
  headerOpenInNativeAppTitle: {
    'zh-CN': '切回 {app} 原生窗口与主控对话，新消息自动实时镜像回 Ukihashi',
    'en-US': 'Switch to {app} to chat natively with the Lead; new turns mirror live into Ukihashi',
    'ja-JP': '{app} のネイティブ画面で主担当と対話し、新しいやり取りを自動同期します',
  },
  headerOpenInNativeAppMissingTitle: {
    'zh-CN': '未在本机检测到 {app}.app，安装桌面应用后即可一键切回',
    'en-US': '{app}.app was not found on this Mac',
    'ja-JP': '{app}.app が見つかりませんでした',
  },
  headerOpenInNativeAppNotConnectedTitle: {
    'zh-CN': '主控 {name} 尚未接入当前房间，请先连接后再在 {app} 中打开',
    'en-US': 'Lead {name} is not connected to this room yet. Connect it before opening in {app}.',
    'ja-JP': '主担当 {name} がまだルームに接続されていません。接続してから {app} で開いてください。',
  },
  headerActiveInNativeAppTitle: {
    'zh-CN': '主控当前由 {app} 接管（点击前置窗口）',
    'en-US': 'Lead is active in {app} (click to focus window)',
    'ja-JP': '主担当は {app} で稼働中（クリックで前面表示）',
  },
  headerReleaseNativeApp: {
    'zh-CN': '收回',
    'en-US': 'Take back',
    'ja-JP': '戻す',
  },
  headerReleaseNativeAppTitle: {
    'zh-CN': '结束外部接管并切回 Ukihashi 输入（自动补同步最后几条消息）',
    'en-US': 'End external takeover and return to Ukihashi composer (flushes final turns)',
    'ja-JP': '外部接続を終了し、Ukihashi に戻します（最新履歴を自動同期）',
  },
  toastNativeLeadPromptCopied: {
    'zh-CN': '已复制接入引导词，粘贴到 {app} 即可自动关联并镜像',
    'en-US': 'Copied link prompt — paste it into {app} to bind & mirror',
    'ja-JP': '接続プロンプトをコピーしました。{app} に貼り付けてください',
  },
  toastNativeLeadResumed: {
    'zh-CN': '已切回 {app} 续接主控会话，正在实时镜像对话',
    'en-US': 'Opened Lead session in {app}; live mirroring active',
    'ja-JP': '{app} でセッションを再開しました（自動同期中）',
  },
  toastNativeLeadOpenedWithPrompt: {
    'zh-CN': '已打开 {app}，接入引导词已复制（粘贴即可自动关联并镜像对话）',
    'en-US': 'Opened {app} and copied the link prompt (paste to bind & mirror live)',
    'ja-JP': '{app} を開き、接続プロンプトをコピーしました（貼り付けで自動同期）',
  },
  toastNativeLeadOpened: {
    'zh-CN': '已切到 {app}，正在实时镜像主控对话',
    'en-US': 'Switched to {app}; mirroring Lead turns live',
    'ja-JP': '{app} に切り替えました（自動同期中）',
  },
  toastNativeLeadRefocused: {
    'zh-CN': '已将 {app} 窗口切到前台',
    'en-US': 'Focused {app} window',
    'ja-JP': '{app} ウィンドウを前面に表示しました',
  },
  toastNativeLeadMissingApp: {
    'zh-CN': '未在本机找到 {app}.app，请先安装桌面应用',
    'en-US': '{app}.app not found. Please install the desktop app first.',
    'ja-JP': '{app}.app が見つかりません。デスクトップ版をインストールしてください。',
  },
  toastNativeLeadNotConnected: {
    'zh-CN': '主控 {name} 尚未接入当前房间，请先完成连接后再在 {app} 中打开',
    'en-US': 'Lead {name} is not connected to this room yet. Connect it before opening in {app}.',
    'ja-JP': '主担当 {name} がまだルームに接続されていません。接続してから {app} で開いてください。',
  },
  toastNativeLeadReleased: {
    'zh-CN': '已收回 Ukihashi 接管',
    'en-US': 'Returned control to Ukihashi',
    'ja-JP': 'Ukihashi に操作を戻しました',
  },
  toastNativeLeadReleasedSynced: {
    'zh-CN': '已收回 Ukihashi 接管（补同步 {count} 条消息）',
    'en-US': 'Returned control to Ukihashi (synced {count} new messages)',
    'ja-JP': 'Ukihashi に操作を戻しました（{count} 件を同期）',
  },
  toastNativeLeadSyncEmpty: {
    'zh-CN': '已是最新，暂无新的原生对话记录',
    'en-US': 'Already up to date',
    'ja-JP': '最新です（新しい履歴はありません）',
  },
  toastNativeLeadSynced: {
    'zh-CN': '已从原生窗口同步 {count} 条消息',
    'en-US': 'Synced {count} messages from native app',
    'ja-JP': 'ネイティブ画面から {count} 件を同期しました',
  },
  errorNativeTakeoverSendBlocked: {
    'zh-CN': '主控已在 {app} 中接管，请先点「收回 Ukihashi」再发给主控（仍可 @执行成员）',
    'en-US': 'Lead is active in {app}. Click "Take back" before messaging the Lead.',
    'ja-JP': '主担当は {app} で稼働中です。「戻す」を押してから送信してください。',
  },

  // Project delete confirmation modal
  deleteProjectTitle: {
    'zh-CN': '移除项目',
    'en-US': 'Remove project',
    'ja-JP': 'プロジェクトを削除',
  },
  deleteProjectBodyEmpty: {
    'zh-CN': '确定要从列表移除项目「{name}」吗？',
    'en-US': 'Remove project "{name}" from your sidebar list?',
    'ja-JP': 'プロジェクト「{name}」を一覧から削除しますか？',
  },
  deleteProjectBodyWithRooms: {
    'zh-CN': '确定要移除项目「{name}」吗？将同时删除该项目下的 {count} 个房间及关联记录。',
    'en-US':
      'Remove project "{name}"? This will also delete {count} room(s) belonging to this project.',
    'ja-JP':
      'プロジェクト「{name}」を削除しますか？配下の {count} 件のルームも同時に削除されます。',
  },
  deleteProjectInspecting: {
    'zh-CN': '正在检查本地文件夹…',
    'en-US': 'Checking local folder…',
    'ja-JP': 'ローカルフォルダを確認中…',
  },
  deleteProjectTrashEmpty: {
    'zh-CN': '同时将本地空文件夹移到废纸篓',
    'en-US': 'Also move the empty local folder to Trash',
    'ja-JP': '空のローカルフォルダもゴミ箱へ移動する',
  },
  deleteProjectTrashNonEmpty: {
    'zh-CN': '同时将本地文件夹移到废纸篓（含 {count} 个文件）',
    'en-US': 'Also move the local folder to Trash ({count} files)',
    'ja-JP': 'ローカルフォルダもゴミ箱へ移動する（{count} ファイル）',
  },
  deleteProjectKeepDefaultHint: {
    'zh-CN': '默认保留磁盘上的本地文件，仅从 Ukihashi 列表移除。',
    'en-US': 'Local files on disk are kept by default.',
    'ja-JP': '既定ではディスク上のファイルは保持されます。',
  },
  deleteProjectTrashRecoverableHint: {
    'zh-CN': '将移入系统废纸篓，误删后可随时从废纸篓恢复。',
    'en-US': 'Moves to the system Trash so you can restore it if needed.',
    'ja-JP': 'システムのゴミ箱に移動されるため、必要に応じて復元できます。',
  },
  deleteProjectProtectedDirHint: {
    'zh-CN': '该路径属于受保护的系统或常用根目录，仅支持从列表移除，不会删除本地文件。',
    'en-US': 'Protected system or top-level folder — can only be unlisted, never trashed.',
    'ja-JP': '保護されたシステム／ルートフォルダのため、一覧からの削除のみ可能です。',
  },
  deleteProjectDirMissingHint: {
    'zh-CN': '本地文件夹已不存在，确认后仅从列表移除。',
    'en-US': 'Local folder no longer exists; confirming only unlists it.',
    'ja-JP': 'ローカルフォルダは既に存在しないため、一覧からのみ削除します。',
  },
  deleteProjectConfirmWithTrash: {
    'zh-CN': '移除并移到废纸篓',
    'en-US': 'Remove & move to Trash',
    'ja-JP': '削除してゴミ箱へ',
  },
  deleteProjectDeleting: {
    'zh-CN': '处理中…',
    'en-US': 'Removing…',
    'ja-JP': '削除中…',
  },
  deleteProjectFailed: {
    'zh-CN': '移除项目失败',
    'en-US': 'Failed to remove project',
    'ja-JP': 'プロジェクトの削除に失敗しました',
  },
  toastProjectRemovedAndTrashed: {
    'zh-CN': '已移除项目「{name}」，本地文件夹已移到废纸篓',
    'en-US': 'Removed "{name}" and moved its folder to Trash',
    'ja-JP': '「{name}」を削除し、フォルダをゴミ箱へ移動しました',
  },

  // Zero-room empty welcome state
  emptyRoomsTitle: {
    'zh-CN': '新建第一个协作房间',
    'en-US': 'Create your first room',
    'ja-JP': '最初のルームを作成',
  },
  emptyRoomsSubtitle: {
    'zh-CN': '绑定项目目录或空白起步，接入本机 CLI、桌面端或模型 API。',
    'en-US': 'Bind a local project or start blank, then connect local CLIs, desktop apps, or APIs.',
    'ja-JP': 'ローカルプロジェクトまたは空のルームから始め、CLI・デスクトップ・API を接続できます。',
  },
  emptyRoomsNewRoomBtn: {
    'zh-CN': '新建房间',
    'en-US': 'New room',
    'ja-JP': 'ルームを作成',
  },
  emptyRoomsAddProjectBtn: {
    'zh-CN': '添加项目目录',
    'en-US': 'Add project folder',
    'ja-JP': 'プロジェクトを追加',
  },
  emptyRoomsJoinRemoteBtn: {
    'zh-CN': '跨电脑加入房间',
    'en-US': 'Join remote room',
    'ja-JP': 'リモートルームに参加',
  },
});
