import { defineMessages } from '../../../shared/i18n';

export const navigationMessages = defineMessages({
  // Shared surface & tab actions
  surfaceFiles: {
    'zh-CN': '文件',
    'en-US': 'Files',
    'ja-JP': 'ファイル',
  },
  surfaceTerminal: {
    'zh-CN': '终端',
    'en-US': 'Terminal',
    'ja-JP': 'ターミナル',
  },
  surfaceChanges: {
    'zh-CN': '变更',
    'en-US': 'Changes',
    'ja-JP': '変更',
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
  openSurface: {
    'zh-CN': '打开工作面',
    'en-US': 'Open surface',
    'ja-JP': 'パネルを開く',
  },
  closeTabAria: {
    'zh-CN': '关闭 {label}',
    'en-US': 'Close {label}',
    'ja-JP': '{label} を閉じる',
  },
  agentChangesTabLabel: {
    'zh-CN': '{name} · 变更',
    'en-US': '{name} · Changes',
    'ja-JP': '{name} · 変更',
  },
  agentDiffTabLabel: {
    'zh-CN': '{name} · Diff',
    'en-US': '{name} · Diff',
    'ja-JP': '{name} · 差分',
  },

  // Surface tooltips & launcher (PaneLauncher)
  surfaceFilesTooltipWithPath: {
    'zh-CN': '项目文件 · {path}',
    'en-US': 'Project files · {path}',
    'ja-JP': 'プロジェクトファイル · {path}',
  },
  surfaceScratchTooltipWithPath: {
    'zh-CN': '临时目录 · {path}',
    'en-US': 'Scratch folder · {path}',
    'ja-JP': '一時フォルダ · {path}',
  },
  surfaceFilesTooltip: {
    'zh-CN': '项目文件',
    'en-US': 'Project files',
    'ja-JP': 'プロジェクトファイル',
  },
  surfaceTasksTooltip: {
    'zh-CN': '当前房间任务',
    'en-US': 'Tasks in current room',
    'ja-JP': '現在のルームのタスク',
  },
  surfaceRunsTooltip: {
    'zh-CN': '并行运行态、Worktree 分支与审批',
    'en-US': 'Parallel runs, Worktree branches & approvals',
    'ja-JP': '並列実行・Worktree ブランチ・承認',
  },
  launcherNoFolderForRoom: {
    'zh-CN': '当前房间没有可用目录',
    'en-US': 'No folder available for this room',
    'ja-JP': 'このルームで利用可能なフォルダがありません',
  },
  launcherSelectRoomFirst: {
    'zh-CN': '请先选择房间',
    'en-US': 'Select a room first',
    'ja-JP': '先にルームを選択してください',
  },
  launcherDiffBindProject: {
    'zh-CN': '未绑定项目目录，绑定后可用',
    'en-US': 'Bind a project folder to view Git changes',
    'ja-JP': 'プロジェクトフォルダを紐付けると表示できます',
  },
  launcherDiffNone: {
    'zh-CN': '当前无 Git 变更',
    'en-US': 'No Git changes',
    'ja-JP': 'Git の変更はありません',
  },
  launcherSwitchTo: {
    'zh-CN': '切换到{label}',
    'en-US': 'Switch to {label}',
    'ja-JP': '{label}に切替',
  },
  launcherAlreadyOpen: {
    'zh-CN': '已打开',
    'en-US': 'Open',
    'ja-JP': '開いています',
  },
  launcherSelectDiffBranchAria: {
    'zh-CN': '选择变更分支',
    'en-US': 'Select changed branch',
    'ja-JP': '変更ブランチを選択',
  },
  launcherSelectDiffBranchTitle: {
    'zh-CN': '选择要查看的 Worktree 变更',
    'en-US': 'Select Worktree changes to review',
    'ja-JP': '確認する Worktree の変更を選択',
  },

  // Sidebar
  sidebarAria: {
    'zh-CN': '房间和成员',
    'en-US': 'Rooms and members',
    'ja-JP': 'ルームとメンバー',
  },
  sidebarCollapse: {
    'zh-CN': '收起侧边栏',
    'en-US': 'Collapse sidebar',
    'ja-JP': 'サイドバーを折りたたむ',
  },
  sidebarSearch: {
    'zh-CN': '搜索',
    'en-US': 'Search',
    'ja-JP': '検索',
  },
  sidebarNeedsYou: {
    'zh-CN': '待我处理',
    'en-US': 'Needs attention',
    'ja-JP': '要対応',
  },
  sidebarPendingApprovalOne: {
    'zh-CN': '{count} 项待审批',
    'en-US': '{count} pending approval',
    'ja-JP': '承認待ち {count} 件',
  },
  sidebarPendingApprovalMany: {
    'zh-CN': '{count} 项待审批',
    'en-US': '{count} pending approvals',
    'ja-JP': '承認待ち {count} 件',
  },
  sidebarBlockedTasks: {
    'zh-CN': '{count} 项阻塞',
    'en-US': '{count} blocked',
    'ja-JP': 'ブロック中 {count} 件',
  },
  sidebarReviewTasks: {
    'zh-CN': '{count} 项待验收',
    'en-US': '{count} in review',
    'ja-JP': '確認待ち {count} 件',
  },
  sidebarRelayPaused: {
    'zh-CN': '接力已暂停',
    'en-US': 'Relay paused',
    'ja-JP': 'リレー一時停止中',
  },
  sidebarResume: {
    'zh-CN': '恢复',
    'en-US': 'Resume',
    'ja-JP': '再開',
  },
  sidebarAgentTurnEnded: {
    'zh-CN': '{name} 回合已结束',
    'en-US': '{name} turn ended',
    'ja-JP': '{name} ターン終了',
  },
  sidebarAgentDetached: {
    'zh-CN': '{name} 已退听',
    'en-US': '{name} detached',
    'ja-JP': '{name} 待機解除',
  },
  sidebarCopied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済',
  },
  sidebarResumeListening: {
    'zh-CN': '续听',
    'en-US': 'Resume',
    'ja-JP': '再待機',
  },
  sidebarConnect: {
    'zh-CN': '接入',
    'en-US': 'Connect',
    'ja-JP': '接続',
  },
  sidebarRoomsSectionAria: {
    'zh-CN': '房间',
    'en-US': 'Rooms',
    'ja-JP': 'ルーム',
  },
  sidebarProjectsHeading: {
    'zh-CN': '项目',
    'en-US': 'Projects',
    'ja-JP': 'プロジェクト',
  },
  sidebarRoomsHeading: {
    'zh-CN': '房间',
    'en-US': 'Rooms',
    'ja-JP': 'ルーム',
  },
  sidebarAddOrImportProject: {
    'zh-CN': '新建或导入项目',
    'en-US': 'New or import project',
    'ja-JP': 'プロジェクトを作成・追加',
  },
  sidebarNewProjectAria: {
    'zh-CN': '新建项目',
    'en-US': 'New project',
    'ja-JP': '新規プロジェクト',
  },
  sidebarNewRoom: {
    'zh-CN': '新建房间',
    'en-US': 'New room',
    'ja-JP': '新規ルーム',
  },
  sidebarRoomPausedTitle: {
    'zh-CN': '已暂停',
    'en-US': 'Paused',
    'ja-JP': '一時停止中',
  },
  sidebarRoomWorkingTitle: {
    'zh-CN': '成员正在工作中',
    'en-US': 'Agents actively working',
    'ja-JP': 'エージェント作業中',
  },
  sidebarRoomListeningTitle: {
    'zh-CN': '监听中',
    'en-US': 'Listening',
    'ja-JP': '待機中',
  },
  sidebarRoomAttentionTitle: {
    'zh-CN': '等待你的确认或选择',
    'en-US': 'Waiting for your confirmation or choice',
    'ja-JP': '確認または選択待ち',
  },
  sidebarRoomUnreadTitle: {
    'zh-CN': '{count} 条未读消息',
    'en-US': '{count} unread messages',
    'ja-JP': '未読 {count} 件',
  },
  sidebarRoomStoppedTitle: {
    'zh-CN': '已急停',
    'en-US': 'Emergency stopped',
    'ja-JP': '緊急停止済',
  },
  sidebarHandoffRoomTitle: {
    'zh-CN': '交接到新房间',
    'en-US': 'Hand off to new room',
    'ja-JP': '新しいルームへ引き継ぎ',
  },
  sidebarHandoffRoomAria: {
    'zh-CN': '交接到新房间 {name}',
    'en-US': 'Hand off {name} to new room',
    'ja-JP': '{name} を新しいルームへ引き継ぎ',
  },
  sidebarRoomSettingsAria: {
    'zh-CN': '房间设置 {name}',
    'en-US': 'Room settings for {name}',
    'ja-JP': '{name} のルーム設定',
  },
  sidebarRoomSettingsTitle: {
    'zh-CN': '房间设置与共享规范',
    'en-US': 'Room settings & shared rules',
    'ja-JP': 'ルーム設定と共有ルール',
  },
  sidebarDeleteRoomAria: {
    'zh-CN': '删除房间 {name}',
    'en-US': 'Delete room {name}',
    'ja-JP': 'ルーム {name} を削除',
  },
  sidebarDeleteRoomTitle: {
    'zh-CN': '删除房间',
    'en-US': 'Delete room',
    'ja-JP': 'ルームを削除',
  },
  sidebarUnboundGroupLabel: {
    'zh-CN': '未绑定项目',
    'en-US': 'Unbound',
    'ja-JP': '未紐付け',
  },
  sidebarUnboundGroupTooltip: {
    'zh-CN': '未绑定本地项目目录的房间',
    'en-US': 'Rooms not bound to a local project folder',
    'ja-JP': 'ローカルプロジェクト未紐付けのルーム',
  },
  sidebarNewRoomInProject: {
    'zh-CN': '在 {project} 下新建房间',
    'en-US': 'New room in {project}',
    'ja-JP': '{project} に新規ルームを作成',
  },
  sidebarNewUnboundRoom: {
    'zh-CN': '新建未绑定房间',
    'en-US': 'New unbound room',
    'ja-JP': '未紐付けルームを作成',
  },
  sidebarRemoveEmptyProjectTitle: {
    'zh-CN': '删除项目 {project}…',
    'en-US': 'Remove project {project}…',
    'ja-JP': 'プロジェクト {project} を削除…',
  },
  sidebarRemoveEmptyProjectAria: {
    'zh-CN': '移除项目 {project}',
    'en-US': 'Remove project {project}',
    'ja-JP': 'プロジェクト {project} を削除',
  },
  sidebarMembersSectionAria: {
    'zh-CN': '房间成员',
    'en-US': 'Room members',
    'ja-JP': 'ルームメンバー',
  },
  sidebarMembersHeading: {
    'zh-CN': '成员',
    'en-US': 'Members',
    'ja-JP': 'メンバー',
  },
  sidebarMembersOnline: {
    'zh-CN': '{count} 在线',
    'en-US': '{count} online',
    'ja-JP': '{count} オンライン',
  },
  sidebarAddAgentTitle: {
    'zh-CN': '添加协作 Agent',
    'en-US': 'Add agent',
    'ja-JP': 'エージェントを追加',
  },
  sidebarLeadTooltip: {
    'zh-CN': '房间主控（已固定；可换模型，换主控请交接到新房间）',
    'en-US': 'Room Lead (locked; model can be changed, hand off to a new room to change Lead)',
    'ja-JP': 'ルームリード（固定；モデルは変更可能、リード変更は新しいルームへ引き継ぎ）',
  },
  sidebarStatusThinking: {
    'zh-CN': '思考中',
    'en-US': 'Thinking',
    'ja-JP': '思考中',
  },
  sidebarStatusWorking: {
    'zh-CN': '处理中',
    'en-US': 'Working',
    'ja-JP': '処理中',
  },
  sidebarStatusEnded: {
    'zh-CN': '已结束',
    'en-US': 'Ended',
    'ja-JP': '終了',
  },
  sidebarStatusListening: {
    'zh-CN': '监听中',
    'en-US': 'Listening',
    'ja-JP': '待機中',
  },
  sidebarStatusWaitingChoice: {
    'zh-CN': '等待选择',
    'en-US': 'Awaiting choice',
    'ja-JP': '選択待ち',
  },
  sidebarStatusWaitingPermission: {
    'zh-CN': '等待权限',
    'en-US': 'Awaiting permission',
    'ja-JP': '権限待ち',
  },
  sidebarStatusWaitingApproval: {
    'zh-CN': '等待审批',
    'en-US': 'Awaiting approval',
    'ja-JP': '承認待ち',
  },
  sidebarFocusNativeAppTitle: {
    'zh-CN': '切到 {app} 处理',
    'en-US': 'Switch to {app}',
    'ja-JP': '{app} へ移動',
  },
  sidebarStatusNotListening: {
    'zh-CN': '未挂起监听',
    'en-US': 'Not listening',
    'ja-JP': '未待機',
  },
  sidebarStatusDirect: {
    'zh-CN': '直启',
    'en-US': 'Direct',
    'ja-JP': '直接起動',
  },
  sidebarStatusError: {
    'zh-CN': '异常',
    'en-US': 'Error',
    'ja-JP': 'エラー',
  },
  sidebarStatusStandby: {
    'zh-CN': '待命',
    'en-US': 'Standby',
    'ja-JP': 'スタンバイ',
  },
  sidebarStatusOnline: {
    'zh-CN': '在线',
    'en-US': 'Online',
    'ja-JP': 'オンライン',
  },
  sidebarStatusOffline: {
    'zh-CN': '离线',
    'en-US': 'Offline',
    'ja-JP': 'オフライン',
  },
  sidebarDisconnectAria: {
    'zh-CN': '断开 {name} 的连接',
    'en-US': 'Disconnect {name}',
    'ja-JP': '{name} を切断',
  },
  sidebarDisconnected: {
    'zh-CN': '已断开',
    'en-US': 'Disconnected',
    'ja-JP': '切断済み',
  },
  sidebarCopyResumePromptAria: {
    'zh-CN': '复制 {name} 的续听指令',
    'en-US': 'Copy resume instructions for {name}',
    'ja-JP': '{name} の再待機の指示をコピー',
  },
  sidebarCopyConnectPromptAria: {
    'zh-CN': '复制 {name} 的接入指令',
    'en-US': 'Copy connection instructions for {name}',
    'ja-JP': '{name} の接続指示をコピー',
  },
  sidebarMoreActionsAria: {
    'zh-CN': '{name} 更多操作',
    'en-US': 'More actions for {name}',
    'ja-JP': '{name} のその他の操作',
  },
  sidebarMcpConnectTitle: {
    'zh-CN': 'Provider 接入与本地服务',
    'en-US': 'Provider connection & local server',
    'ja-JP': 'Provider 接続とローカルサーバー',
  },
  sidebarProviderExternalWindow: {
    'zh-CN': '外部窗口',
    'en-US': 'External',
    'ja-JP': '外部ウィンドウ',
  },
  sidebarLocalDirect: {
    'zh-CN': '本地直连',
    'en-US': 'Local',
    'ja-JP': 'ローカル接続',
  },
  sidebarJoinRemoteTitle: {
    'zh-CN': '加入远端联机',
    'en-US': 'Join remote room',
    'ja-JP': 'リモートルームに参加',
  },
  sidebarSwitchToLight: {
    'zh-CN': '切换到浅色',
    'en-US': 'Switch to light theme',
    'ja-JP': 'ライトテーマに切替',
  },
  sidebarSwitchToDark: {
    'zh-CN': '切换到深色',
    'en-US': 'Switch to dark theme',
    'ja-JP': 'ダークテーマに切替',
  },
  sidebarSettingsTitle: {
    'zh-CN': '设置 ({shortcut})',
    'en-US': 'Settings ({shortcut})',
    'ja-JP': '設定 ({shortcut})',
  },
  sidebarMemberMenuAria: {
    'zh-CN': '{name} 操作菜单',
    'en-US': 'Actions for {name}',
    'ja-JP': '{name} の操作メニュー',
  },
  sidebarLegacyReconfigure: {
    'zh-CN': '旧版 · 重配',
    'en-US': 'Legacy · Setup',
    'ja-JP': '旧版 · 再設定',
  },
  sidebarLegacyBadge: {
    'zh-CN': '旧版',
    'en-US': 'Legacy',
    'ja-JP': '旧版',
  },
  sidebarReconnectExisting: { 'zh-CN': '复制重连指令', 'en-US': 'Copy reconnect prompt', 'ja-JP': '再接続の指示をコピー' },
  sidebarExistingSession: { 'zh-CN': '已有会话', 'en-US': 'Existing', 'ja-JP': '既存の会話' },
  sidebarCopyTakeover: {
    'zh-CN': '复制接管指令',
    'en-US': 'Copy takeover prompt',
    'ja-JP': '引き継ぎ指示をコピー',
  },
  sidebarWakeAgent: {
    'zh-CN': '唤醒 {name}',
    'en-US': 'Wake {name}',
    'ja-JP': '{name} を起動',
  },
  sidebarPingAgent: {
    'zh-CN': '测试连通',
    'en-US': 'Test connection',
    'ja-JP': '接続テスト',
  },
  sidebarStopRunning: {
    'zh-CN': '停止运行',
    'en-US': 'Stop running',
    'ja-JP': '実行を停止',
  },
  sidebarRunNow: {
    'zh-CN': '立即运行',
    'en-US': 'Run now',
    'ja-JP': '今すぐ実行',
  },
  sidebarResetSession: {
    'zh-CN': '重置上下文会话',
    'en-US': 'Reset context session',
    'ja-JP': 'セッションをリセット',
  },
  sidebarOpenChatSplit: {
    'zh-CN': '分屏查看对话',
    'en-US': 'Open chat in split',
    'ja-JP': '分割で会話を開く',
  },
  sidebarUnpinKeepOpen: {
    'zh-CN': '取消保持打开',
    'en-US': 'Unpin (auto-close)',
    'ja-JP': '常駐を解除',
  },
  sidebarPinKeepOpen: {
    'zh-CN': '保持打开（免回收）',
    'en-US': 'Keep open (pinned)',
    'ja-JP': '開いたまま固定',
  },
  sidebarTransferTask: {
    'zh-CN': '转交当前任务',
    'en-US': 'Hand off current task',
    'ja-JP': '現在のタスクを引き継ぐ',
  },
  sidebarConfigureMember: {
    'zh-CN': '配置成员…',
    'en-US': 'Configure member…',
    'ja-JP': 'メンバー設定…',
  },
  sidebarTransferHeader: {
    'zh-CN': '将 {name} 转交给',
    'en-US': 'Hand off {name} to',
    'ja-JP': '{name} の引き継ぎ先',
  },
  sidebarNoOtherMembers: {
    'zh-CN': '暂无其他成员',
    'en-US': 'No other members',
    'ja-JP': '他のメンバーがいません',
  },
  sidebarCopyHandoffPack: {
    'zh-CN': '复制交接文本（外部窗口）',
    'en-US': 'Copy handoff (external)',
    'ja-JP': '引き継ぎ文をコピー（外部用）',
  },

  // CommandMenu
  commandDialogAria: {
    'zh-CN': '搜索和命令',
    'en-US': 'Search and commands',
    'ja-JP': '検索とコマンド',
  },
  commandInputAria: {
    'zh-CN': '搜索房间、成员和命令',
    'en-US': 'Search rooms, members, and commands',
    'ja-JP': 'ルーム・メンバー・コマンドを検索',
  },
  commandInputPlaceholder: {
    'zh-CN': '搜索房间、成员和命令…',
    'en-US': 'Search rooms, members, and commands…',
    'ja-JP': 'ルーム・メンバー・コマンドを検索…',
  },
  commandResultsAria: {
    'zh-CN': '搜索结果',
    'en-US': 'Search results',
    'ja-JP': '検索結果',
  },
  commandEmpty: {
    'zh-CN': '没有匹配的结果。',
    'en-US': 'No matching results.',
    'ja-JP': '一致する結果がありません。',
  },

  // InspectorPane (Right panel)
  inspectorAsideAria: {
    'zh-CN': '房间右侧工作台',
    'en-US': 'Room right panel',
    'ja-JP': 'ルームの右パネル',
  },
  inspectorTablistAria: {
    'zh-CN': '右侧工作面标签',
    'en-US': 'Right panel surface tabs',
    'ja-JP': '右パネルのタブ',
  },
  inspectorSurfaceTabTooltip: {
    'zh-CN': '{tooltip}（可拖至中间分屏或大标签）',
    'en-US': '{tooltip} (drag to center split or tab bar)',
    'ja-JP': '{tooltip}（中央分割またはタブバーへドラッグ可）',
  },
  inspectorFileTabTooltip: {
    'zh-CN': '{path}（可拖至中间分屏 / 顶栏大标签 / 输入框引用）',
    'en-US': '{path} (drag to split, tab bar, or composer to mention)',
    'ja-JP': '{path}（分割・タブバー・入力欄へドラッグ可）',
  },
  inspectorTerminalTabTooltip: {
    'zh-CN': '{label} · {cwd}（可拖至中间分屏或大标签）',
    'en-US': '{label} · {cwd} (drag to center split or tab bar)',
    'ja-JP': '{label} · {cwd}（中央分割またはタブバーへドラッグ可）',
  },
  inspectorDiffTabTooltip: {
    'zh-CN': '{name} Diff 评审（可拖至中间分屏或大标签）',
    'en-US': '{name} diff review (drag to center split or tab bar)',
    'ja-JP': '{name} 差分レビュー（中央分割またはタブバーへドラッグ可）',
  },
  inspectorMoveToSplit: {
    'zh-CN': '移至中间与对话分屏',
    'en-US': 'Move to center split',
    'ja-JP': '中央分割に移動',
  },
  inspectorRestoreWidth: {
    'zh-CN': '还原右侧栏宽度',
    'en-US': 'Restore right panel width',
    'ja-JP': '右パネル幅を戻す',
  },
  inspectorExpandWidth: {
    'zh-CN': '放大展开右侧栏',
    'en-US': 'Expand right panel',
    'ja-JP': '右パネルを拡大',
  },
  inspectorCollapse: {
    'zh-CN': '收起右侧工作台',
    'en-US': 'Collapse right panel',
    'ja-JP': '右パネルを折りたたむ',
  },
  inspectorDropToDock: {
    'zh-CN': '松手停靠回右侧工作台',
    'en-US': 'Drop to dock in right panel',
    'ja-JP': 'ドロップして右パネルに固定',
  },

  // CenterSplitPane
  splitSectionAria: {
    'zh-CN': '中间分屏窗格',
    'en-US': 'Center split pane',
    'ja-JP': '中央分割ペイン',
  },
  splitSingleFileTooltip: {
    'zh-CN': '{path}（可拖拽至左侧/顶栏/右侧栏停靠，或拖入输入框引用）',
    'en-US': '{path} (drag to other side, tab bar, right panel, or composer to mention)',
    'ja-JP': '{path}（反対側・タブバー・右パネル・入力欄へドラッグ可）',
  },
  splitSurfaceTooltip: {
    'zh-CN': '{tooltip}（可拖至顶栏或右侧栏）',
    'en-US': '{tooltip} (drag to tab bar or right panel)',
    'ja-JP': '{tooltip}（タブバーまたは右パネルへドラッグ可）',
  },
  splitTablistAria: {
    'zh-CN': '分屏视图切换',
    'en-US': 'Split view tabs',
    'ja-JP': '分割ビュータブ',
  },
  splitMultiFileTooltip: {
    'zh-CN': '{path}（可拖至顶栏 / 右侧工作台 / 对话另一侧 / 输入框引用）',
    'en-US': '{path} (drag to tab bar, right panel, other side, or composer to mention)',
    'ja-JP': '{path}（タブバー・右パネル・反対側・入力欄へドラッグ可）',
  },
  splitMultiSurfaceTooltip: {
    'zh-CN': '{tooltip}（可拖至顶栏或右侧工作台）',
    'en-US': '{tooltip} (drag to tab bar or right panel)',
    'ja-JP': '{tooltip}（タブバーまたは右パネルへドラッグ可）',
  },
  splitMultiDefaultTooltip: {
    'zh-CN': '{label}（可拖至顶栏或对话另一侧）',
    'en-US': '{label} (drag to tab bar or other side)',
    'ja-JP': '{label}（タブバーまたは反対側へドラッグ可）',
  },
  splitDockToRightTitle: {
    'zh-CN': '停靠回右侧工作台',
    'en-US': 'Dock to right panel',
    'ja-JP': '右パネルに固定',
  },
  splitDockToRightMenu: {
    'zh-CN': '停靠回右侧栏',
    'en-US': 'Dock to right panel',
    'ja-JP': '右パネルに固定',
  },
  splitClose: {
    'zh-CN': '关闭分屏',
    'en-US': 'Close split',
    'ja-JP': '分割を閉じる',
  },
  splitPaneActions: {
    'zh-CN': '窗格操作',
    'en-US': 'Pane actions',
    'ja-JP': 'ペイン操作',
  },
  splitOpenTerminalHere: {
    'zh-CN': '在此打开终端',
    'en-US': 'Open terminal here',
    'ja-JP': 'ここでターミナルを開く',
  },
  splitMoveLeft: {
    'zh-CN': '移到对话左侧',
    'en-US': 'Move left of chat',
    'ja-JP': '会話の左へ移動',
  },
  splitMoveRight: {
    'zh-CN': '移到对话右侧',
    'en-US': 'Move right of chat',
    'ja-JP': '会話の右へ移動',
  },
  splitMoveToMainTabs: {
    'zh-CN': '移至主标签栏',
    'en-US': 'Move to main tab bar',
    'ja-JP': 'メインタブバーへ移動',
  },
  splitCloseCurrentTab: {
    'zh-CN': '关闭当前标签',
    'en-US': 'Close current tab',
    'ja-JP': '現在のタブを閉じる',
  },
  splitCloseThisTab: {
    'zh-CN': '关闭此标签',
    'en-US': 'Close this tab',
    'ja-JP': 'このタブを閉じる',
  },
  splitClosePane: {
    'zh-CN': '关闭窗格',
    'en-US': 'Close pane',
    'ja-JP': 'ペインを閉じる',
  },
  sidebarResizeSplitAria: {
    'zh-CN': '调整项目与成员区域高度',
    'en-US': 'Resize projects and members sections',
    'ja-JP': 'プロジェクトとメンバー領域の高さを調整',
  },
  sidebarResizeSplitTitle: {
    'zh-CN': '上下拖拽调整高度，双击恢复自动贴合',
    'en-US': 'Drag to resize, double-click to auto-fit',
    'ja-JP': '上下ドラッグで高さ調整、ダブルクリックで自動フィット',
  },
});
