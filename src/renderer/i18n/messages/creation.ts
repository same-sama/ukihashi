import { defineMessages } from '../../../shared/i18n';

export const creationMessages = defineMessages({
  // Shared actions & modes
  'common.close': {
    'zh-CN': '关闭',
    'en-US': 'Close',
    'ja-JP': '閉じる',
  },
  'common.cancel': {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  'common.back': {
    'zh-CN': '上一步',
    'en-US': 'Back',
    'ja-JP': '戻る',
  },
  'common.next': {
    'zh-CN': '下一步',
    'en-US': 'Next',
    'ja-JP': '次へ',
  },
  'common.add': {
    'zh-CN': '添加',
    'en-US': 'Add',
    'ja-JP': '追加',
  },
  'common.clear': {
    'zh-CN': '清空',
    'en-US': 'Clear',
    'ja-JP': 'クリア',
  },
  'common.retry': {
    'zh-CN': '重试',
    'en-US': 'Retry',
    'ja-JP': '再試行',
  },
  'common.change': {
    'zh-CN': '更换',
    'en-US': 'Change',
    'ja-JP': '変更',
  },
  'common.editChange': {
    'zh-CN': '更改',
    'en-US': 'Change',
    'ja-JP': '変更',
  },
  'common.select': {
    'zh-CN': '选择',
    'en-US': 'Select',
    'ja-JP': '選択',
  },
  'common.modeCoordinator': {
    'zh-CN': '主控模式',
    'en-US': 'Coordinator mode',
    'ja-JP': 'リードモード',
  },
  'common.modePeer': {
    'zh-CN': '平级模式',
    'en-US': 'Peer mode',
    'ja-JP': 'ピアモード',
  },
  'common.lead': {
    'zh-CN': '主控',
    'en-US': 'Lead',
    'ja-JP': 'リード',
  },
  'common.listSeparator': {
    'zh-CN': '、',
    'en-US': ', ',
    'ja-JP': '、',
  },

  // Peer strategies & turn budget presets (room-wizard.ts)
  'peerStrategy.mention.label': {
    'zh-CN': '@点名唤醒',
    'en-US': '@Mention',
    'ja-JP': '@メンション',
  },
  'peerStrategy.mention.hint': {
    'zh-CN': '默认安静，@谁 谁才回复',
    'en-US': 'Quiet by default; only @mentioned agents reply',
    'ja-JP': '通常は待機し、@指名された相手のみ返信',
  },
  'peerStrategy.roundRobin.label': {
    'zh-CN': '自动轮转',
    'en-US': 'Round-robin',
    'ja-JP': 'ラウンドロビン',
  },
  'peerStrategy.roundRobin.hint': {
    'zh-CN': '按顺序轮流接话讨论',
    'en-US': 'Take turns replying in order',
    'ja-JP': '順番に交代して発言',
  },
  'peerStrategy.broadcast.label': {
    'zh-CN': '全员广播',
    'en-US': 'Broadcast',
    'ja-JP': 'ブロードキャスト',
  },
  'peerStrategy.broadcast.hint': {
    'zh-CN': '每条消息全员各自回复',
    'en-US': 'Every agent replies independently',
    'ja-JP': '各メッセージに全員が個別に返信',
  },
  'turnBudget.turns': {
    'zh-CN': '{count} 轮',
    'en-US': '{count} turns',
    'ja-JP': '{count} 回',
  },
  'turnBudget.unlimited': {
    'zh-CN': '不限',
    'en-US': 'Unlimited',
    'ja-JP': '無制限',
  },
  'turnBudget.unlimitedLong': {
    'zh-CN': '不限轮数',
    'en-US': 'Unlimited turns',
    'ja-JP': '回数無制限',
  },
  'turnBudget.cap': {
    'zh-CN': '上限 {count} 轮',
    'en-US': 'Max {count} turns',
    'ja-JP': '上限 {count} 回',
  },

  // CreateRoomWizard — header & steps
  'wizard.titleNew': {
    'zh-CN': '新建房间',
    'en-US': 'New Room',
    'ja-JP': '新規ルーム',
  },
  'wizard.titleHandoff': {
    'zh-CN': '交接到新房间',
    'en-US': 'Hand off to new room',
    'ja-JP': '新しいルームへ引き継ぎ',
  },
  'wizard.stepMode': {
    'zh-CN': '选模式',
    'en-US': 'Mode',
    'ja-JP': 'モード',
  },
  'wizard.stepDelegation': {
    'zh-CN': '选派工方式',
    'en-US': 'Delegation',
    'ja-JP': '割当方式',
  },
  'wizard.stepRouting': {
    'zh-CN': '选协作方式',
    'en-US': 'Routing',
    'ja-JP': '連携方式',
  },
  'wizard.stepSetup': {
    'zh-CN': '配房间与 Provider',
    'en-US': 'Room & Providers',
    'ja-JP': 'ルームと Provider',
  },
  'wizard.keyboardHint': {
    'zh-CN': '方向键 ← / → 切换，Enter 继续',
    'en-US': 'Use ← / → to switch, Enter to continue',
    'ja-JP': '← / → キーで切替、Enter で次へ',
  },

  // CreateRoomWizard — handoff banner
  'wizard.handoffPrefix': {
    'zh-CN': '承接自「',
    'en-US': 'From "',
    'ja-JP': '「',
  },
  'wizard.handoffSuffix': {
    'zh-CN': '」（{mode}）',
    'en-US': '" ({mode})',
    'ja-JP': '」（{mode}）から引き継ぎ',
  },
  'wizard.handoffSourceCoordinator': {
    'zh-CN': '原主控',
    'en-US': 'was Lead',
    'ja-JP': '元リード',
  },
  'wizard.handoffSourcePeer': {
    'zh-CN': '原平级',
    'en-US': 'was Peer',
    'ja-JP': '元ピア',
  },
  'wizard.handoffTasksOne': {
    'zh-CN': ' · 1 项任务',
    'en-US': ' · 1 task',
    'ja-JP': ' · 1 件のタスク',
  },
  'wizard.handoffTasksMany': {
    'zh-CN': ' · {count} 项任务',
    'en-US': ' · {count} tasks',
    'ja-JP': ' · {count} 件のタスク',
  },
  'wizard.handoffScratchOne': {
    'zh-CN': ' · 复制 1 个临时文件',
    'en-US': ' · copy 1 scratch file',
    'ja-JP': ' · 一時ファイル 1 件をコピー',
  },
  'wizard.handoffScratchMany': {
    'zh-CN': ' · 复制 {count} 个临时文件',
    'en-US': ' · copy {count} scratch files',
    'ja-JP': ' · 一時ファイル {count} 件をコピー',
  },
  'wizard.editHandoff': {
    'zh-CN': '修改交接内容',
    'en-US': 'Edit handoff',
    'ja-JP': '引き継ぎ編集',
  },

  // CreateRoomWizard — step 1 (mode)
  'wizard.modeHeading': {
    'zh-CN': '希望成员们怎么一起工作？',
    'en-US': 'How should your providers collaborate?',
    'ja-JP': 'メンバーの連携方法を選択',
  },
  'wizard.modeSubheading': {
    'zh-CN': '单击选中、双击进入下一步。创建后模式与主控固定（可随时换模型），如需更换可一键交接到新房间。',
    'en-US': 'Click to select, double-click to continue. Mode and Lead are locked after creation (models stay switchable); hand off to a new room anytime.',
    'ja-JP': 'クリックで選択、ダブルクリックで次へ。作成後はモードとリードが固定されます（モデル変更は可）。必要なら新しいルームへ引き継げます。',
  },
  'wizard.coordTag': {
    'zh-CN': '带队分工',
    'en-US': 'Directed',
    'ja-JP': '統括・分担',
  },
  'wizard.coordDesc': {
    'zh-CN': '选一位主控拆解需求、派工并严格验收，其余成员按任务并行执行。',
    'en-US': 'Pick one Lead to break down goals, delegate tasks, and review results while workers run in parallel.',
    'ja-JP': 'リードが要件を分解してタスクを割り当て・検収し、他メンバーが並列で実行します。',
  },
  'wizard.coordChip1': {
    'zh-CN': '先选主控再配队员',
    'en-US': 'Pick Lead, then workers',
    'ja-JP': 'リード後にメンバー選択',
  },
  'wizard.coordChip2': {
    'zh-CN': '也可单主控先开干',
    'en-US': 'Or start Lead-only',
    'ja-JP': 'リード単独で開始可',
  },
  'wizard.peerTag': {
    'zh-CN': '自由 · 无预设词',
    'en-US': 'Freeform · no preset',
    'ja-JP': '自由・事前指示なし',
  },
  'wizard.peerDesc': {
    'zh-CN': '成员平起平坐共享消息流，不注入固定角色提示词，由你现场决定怎么聊。',
    'en-US': 'Equal members share one thread with no fixed role prompts—guide the discussion however you like.',
    'ja-JP': '対等なメンバーが同じスレッドを共有。固定ロール指示なしで自由に進行できます。',
  },
  'wizard.peerChip1': {
    'zh-CN': '默认 @点名唤醒',
    'en-US': '@Mention by default',
    'ja-JP': '既定は @メンション',
  },
  'wizard.peerChip2': {
    'zh-CN': '回合上限防死循环',
    'en-US': 'Turn cap prevents loops',
    'ja-JP': '回数上限でループ防止',
  },

  // CreateRoomWizard — step 2 (coordinator delegation)
  'wizard.delegationHeading': {
    'zh-CN': '执行成员（Workers）由谁来选？',
    'en-US': 'Who picks the worker providers?',
    'ja-JP': 'ワーカーは誰が選びますか？',
  },
  'wizard.delegationSubheading': {
    'zh-CN': '创建后随时可在房间设置里切换「我来指定」或「主控自主选」。',
    'en-US': 'Switch between Manual and Auto-recruit anytime in Room Settings.',
    'ja-JP': '作成後もルーム設定で「手動指定」と「自動選出」をいつでも切り替えられます。',
  },
  'wizard.manualTitle': {
    'zh-CN': '我来指定执行成员',
    'en-US': 'Pick workers manually',
    'ja-JP': '自分でワーカーを指定',
  },
  'wizard.manualTag': {
    'zh-CN': '固定小队',
    'en-US': 'Fixed squad',
    'ja-JP': '固定チーム',
  },
  'wizard.manualDesc': {
    'zh-CN': '由你勾选哪些 Provider 加入小队，主控只在你指定的成员范围内拆解派工，不擅自拉人。',
    'en-US': 'Check off the exact providers to join. The Lead only delegates to your chosen squad and never recruits others.',
    'ja-JP': '参加する Provider を手動で選択。リードは指定メンバー内でのみ割り当て、勝手に追加しません。',
  },
  'wizard.manualChip1': {
    'zh-CN': '边界清晰可控',
    'en-US': 'Clear, predictable scope',
    'ja-JP': '範囲が明確で管理しやすい',
  },
  'wizard.manualChip2': {
    'zh-CN': '也可仅加主控稍后补人',
    'en-US': 'Or add workers later',
    'ja-JP': '後から追加も可',
  },
  'wizard.autoTitle': {
    'zh-CN': '允许主控自主挑人',
    'en-US': 'Let Lead auto-recruit',
    'ja-JP': 'リードに自動選出させる',
  },
  'wizard.autoTag': {
    'zh-CN': '按需召唤',
    'en-US': 'On demand',
    'ja-JP': 'オンデマンド',
  },
  'wizard.autoDesc': {
    'zh-CN': '只先定一位主控；干活时主控可根据任务专长，从本机可用 Provider 中自主招募并派发执行。',
    'en-US': 'Start with just a Lead; as work unfolds, it recruits the best-fit providers from your local pool automatically.',
    'ja-JP': 'まずはリードのみ設定。実行時にタスクの専門性に応じてローカル Provider から自律招集します。',
  },
  'wizard.autoDetectedOne': {
    'zh-CN': '已检出 1 个可用 CLI',
    'en-US': '1 local CLI found',
    'ja-JP': '利用可能な CLI：1 件',
  },
  'wizard.autoDetectedMany': {
    'zh-CN': '已检出 {count} 个可用 CLI',
    'en-US': '{count} local CLIs found',
    'ja-JP': '利用可能な CLI：{count} 件',
  },
  'wizard.autoChip2': {
    'zh-CN': '单主控轻装起步',
    'en-US': 'Lean Lead-only start',
    'ja-JP': 'リード単独で軽量開始',
  },

  // CreateRoomWizard — step 2 (peer strategy)
  'wizard.peerStepHeading': {
    'zh-CN': '平级模式怎么玩？挑一种顺手的默认唤醒方式',
    'en-US': 'Choose how peers are triggered by default',
    'ja-JP': 'ピアモードの既定の呼び出し方を選択',
  },
  'wizard.peerStepSubheading': {
    'zh-CN': '不写入固定人设，只决定不带 @ 时的默认节奏；创建后随时可在房间设置切换。',
    'en-US': 'No fixed personas—this only controls messages without @mentions. Change anytime in Room Settings.',
    'ja-JP': '固定ロールは注入せず、@なし送信時の挙動のみ決めます。作成後もルーム設定で変更可能です。',
  },
  'wizard.peerCardMentionTitle': {
    'zh-CN': '@点名',
    'en-US': '@Mention',
    'ja-JP': '@メンション',
  },
  'wizard.peerCardMentionTag': {
    'zh-CN': '你当群主',
    'en-US': 'Host-led',
    'ja-JP': '主導型',
  },
  'wizard.peerCardMentionDesc': {
    'zh-CN': '像工作群一样由你把控节奏，发消息 @谁 就唤醒谁；模型之间也可以互相 @ 自由接力。',
    'en-US': 'Run the room like a group chat: @mention whoever should reply. Agents can also @mention each other to relay.',
    'ja-JP': 'グループチャットのように進行。@で指名した相手だけが応答し、エージェント同士の @リレーも可能です。',
  },
  'wizard.peerCardMentionChip1': {
    'zh-CN': '省 Token',
    'en-US': 'Token-saving',
    'ja-JP': 'トークン節約',
  },
  'wizard.peerCardMentionChip2': {
    'zh-CN': '默认推荐',
    'en-US': 'Recommended',
    'ja-JP': 'おすすめ',
  },
  'wizard.peerCardBroadcastTitle': {
    'zh-CN': '广播',
    'en-US': 'Broadcast',
    'ja-JP': 'ブロードキャスト',
  },
  'wizard.peerCardBroadcastTag': {
    'zh-CN': '方案对比',
    'en-US': 'Compare',
    'ja-JP': '案の比較',
  },
  'wizard.peerCardBroadcastDesc': {
    'zh-CN': '一句话同时发给所有人，各自独立给出自己的版本，适合方案会审、挑刺与多模型对比。',
    'en-US': 'Send one prompt to everyone at once for independent takes—great for reviews, critiques, and side-by-side comparison.',
    'ja-JP': '1つの発言を全員へ同時送信し、各自が独立して回答。レビューや複数モデル比較に最適です。',
  },
  'wizard.peerCardBroadcastChip1': {
    'zh-CN': '各画各的',
    'en-US': 'Independent',
    'ja-JP': '独立回答',
  },
  'wizard.peerCardBroadcastChip2': {
    'zh-CN': '防先入为主',
    'en-US': 'Unbiased',
    'ja-JP': '先入観を防止',
  },
  'wizard.peerCardRoundRobinTitle': {
    'zh-CN': '轮转',
    'en-US': 'Round-robin',
    'ja-JP': 'ラウンドロビン',
  },
  'wizard.peerCardRoundRobinTag': {
    'zh-CN': '乒乓 / 流水线',
    'en-US': 'Ping-pong / Pipe',
    'ja-JP': '往復 / リレー',
  },
  'wizard.peerCardRoundRobinDesc': {
    'zh-CN': '按加入顺序依次接力——2 人是写 ↔ 审乒乓，3 人以上是流水线或轮流辩论，直到 [DONE]。',
    'en-US': 'Pass the turn in join order—write ↔ review ping-pong with 2 agents, or a pipeline/debate with 3+, until [DONE].',
    'ja-JP': '参加順にリレー。2人なら作成↔レビュー往復、3人以上なら工程リレーや議論を [DONE] まで継続します。',
  },
  'wizard.peerCardRoundRobinChip1': {
    'zh-CN': '2人写审乒乓',
    'en-US': '2-agent review',
    'ja-JP': '2人で往復レビュー',
  },
  'wizard.peerCardRoundRobinChip2': {
    'zh-CN': '不断棒',
    'en-US': 'Auto baton',
    'ja-JP': '途切れず継続',
  },

  // CreateRoomWizard — step 3 (setup)
  'wizard.previewCoordAuto': {
    'zh-CN': '{lead} 带队 · 授权自主从本机可用 Provider 按需挑人',
    'en-US': '{lead} leads · Auto-recruits from local providers',
    'ja-JP': '{lead} が統括 · ローカル Provider から自動招集',
  },
  'wizard.previewCoordSolo': {
    'zh-CN': '{lead} 单主控先起步，队员稍后随时再加',
    'en-US': '{lead} starts solo · Add workers anytime',
    'ja-JP': '{lead} 単独で開始 · メンバーは後で追加可',
  },
  'wizard.previewCoordSquad': {
    'zh-CN': '{lead} 带队，搭配 {workers}',
    'en-US': '{lead} leads with {workers}',
    'ja-JP': '{lead} が統括（担当：{workers}）',
  },
  'wizard.previewCoordPickLead': {
    'zh-CN': '请先选择一位主控 Provider',
    'en-US': 'Please pick a Lead provider first',
    'ja-JP': '先にリード Provider を選択してください',
  },
  'wizard.previewPeerEmpty': {
    'zh-CN': '空房间起步 · {strategy} · {budget}',
    'en-US': 'Empty room · {strategy} · {budget}',
    'ja-JP': '空のルームで開始 · {strategy} · {budget}',
  },
  'wizard.switchDelegation': {
    'zh-CN': '换派工方式',
    'en-US': 'Delegation',
    'ja-JP': '割当変更',
  },
  'wizard.switchRouting': {
    'zh-CN': '换协作方式',
    'en-US': 'Routing',
    'ja-JP': '連携変更',
  },
  'wizard.switchMode': {
    'zh-CN': '换模式',
    'en-US': 'Mode',
    'ja-JP': 'モード変更',
  },
  'wizard.roomNameLabel': {
    'zh-CN': '房间名称',
    'en-US': 'Room name',
    'ja-JP': 'ルーム名',
  },
  'wizard.roomNamePlaceholderFolder': {
    'zh-CN': '例如：{folder} 协作室',
    'en-US': 'e.g. {folder} room',
    'ja-JP': '例：{folder} ルーム',
  },
  'wizard.roomNamePlaceholderCoord': {
    'zh-CN': '例如：新功能拆分与实现',
    'en-US': 'e.g. Feature breakdown & build',
    'ja-JP': '例：新機能の設計と実装',
  },
  'wizard.roomNamePlaceholderPeer': {
    'zh-CN': '例如：架构方案讨论',
    'en-US': 'e.g. Architecture discussion',
    'ja-JP': '例：アーキテクチャ相談',
  },
  'wizard.projectFolderOptional': {
    'zh-CN': '项目目录（可选）',
    'en-US': 'Project folder (optional)',
    'ja-JP': 'プロジェクトフォルダ（任意）',
  },
  'wizard.chooseFolderEllipsis': {
    'zh-CN': '选择文件夹…',
    'en-US': 'Choose folder…',
    'ja-JP': 'フォルダを選択…',
  },
  'wizard.clearFolderTitle': {
    'zh-CN': '改用独立临时目录 (~/.ukihashi/scratch/…)',
    'en-US': 'Switch to isolated scratch folder (~/.ukihashi/scratch/…)',
    'ja-JP': '独立した一時フォルダを使用 (~/.ukihashi/scratch/…)',
  },
  'wizard.clearFolderAria': {
    'zh-CN': '清除项目目录',
    'en-US': 'Clear project folder',
    'ja-JP': 'プロジェクトフォルダをクリア',
  },
  'wizard.scratchTitle': {
    'zh-CN': '留空将自动分配独立临时目录 ~/.ukihashi/scratch/…，随时可转为正式项目',
    'en-US': 'Leave empty to auto-create an isolated scratch folder (~/.ukihashi/scratch/…); promote to a project anytime',
    'ja-JP': '空欄で一時フォルダ (~/.ukihashi/scratch/…) を自動作成。いつでも正式なプロジェクトに昇格できます',
  },
  'wizard.scratchPlaceholder': {
    'zh-CN': '留空自动建临时目录（随时转项目）',
    'en-US': 'Leave empty for scratch folder (promote anytime)',
    'ja-JP': '空欄で一時フォルダを自動作成（いつでも昇格可）',
  },
  'wizard.existingProjects': {
    'zh-CN': '已有项目',
    'en-US': 'Projects',
    'ja-JP': '既存プロジェクト',
  },
  'wizard.pickLeadHeading': {
    'zh-CN': '1. 主控 Provider（Lead）',
    'en-US': '1. Lead provider',
    'ja-JP': '1. リード Provider',
  },
  'wizard.toggleBadgeHint': {
    'zh-CN': '仅显示本机已检测到；点击右侧标签可切运行方式',
    'en-US': 'Showing detected local providers; click badge to switch mode',
    'ja-JP': '検出済み Provider を表示（バッジで接続方式を切替）',
  },
  'wizard.connManagedTitle': {
    'zh-CN': '当前：本地托管（{label}）· 点击切为窗口直连',
    'en-US': 'Current: Local managed ({label}) — click to switch to window connect',
    'ja-JP': '現在：ローカル起動（{label}）· クリックでウィンドウ接続に切替',
  },
  'wizard.connMcpTitle': {
    'zh-CN': '当前：外部窗口直连（复制命令即连，免配 MCP）· 点击切为本地托管',
    'en-US': 'Current: External window (paste 1-line command, no MCP needed) — click to switch to managed',
    'ja-JP': '現在：外部ウィンドウ直結（コマンド貼付のみ・MCP不要）· クリックでローカル起動に切替',
  },
  'wizard.connManagedPill': {
    'zh-CN': '本地托管',
    'en-US': 'Managed',
    'ja-JP': 'ローカル起動',
  },
  'wizard.connMcpPill': {
    'zh-CN': '窗口直连',
    'en-US': 'Window',
    'ja-JP': 'ウィンドウ',
  },
  'wizard.connDesktopPill': {
    'zh-CN': '桌面端',
    'en-US': 'Desktop',
    'ja-JP': 'デスクトップ',
  },
  'wizard.connCustomPill': {
    'zh-CN': '自定义',
    'en-US': 'Custom',
    'ja-JP': 'カスタム',
  },
  'wizard.connUninstalledPill': {
    'zh-CN': '未安装',
    'en-US': 'Not installed',
    'ja-JP': '未導入',
  },
  'wizard.addAnywayBtn': {
    'zh-CN': '仍添加',
    'en-US': 'Add',
    'ja-JP': '追加',
  },
  'wizard.agentTooltipInstalled': {
    'zh-CN': '已检测到本机 CLI，可直接本地运行',
    'en-US': 'Local CLI detected — ready to run directly',
    'ja-JP': 'ローカル CLI 検出済み（直接実行可能）',
  },
  'wizard.agentTooltipDesktop': {
    'zh-CN': '已检测到本机桌面端，进房后复制一行命令即可接入挂机（免配 MCP）',
    'en-US': 'Desktop app detected — paste a 1-line command to connect (no MCP needed)',
    'ja-JP': 'デスクトップアプリ検出済み（1行コマンドで接続・MCP不要）',
  },
  'wizard.agentTooltipMcp': {
    'zh-CN': '本机未检测到此 Provider',
    'en-US': 'Not detected on this machine',
    'ja-JP': 'この PC では未検出',
  },
  'wizard.pickWorkersHeading': {
    'zh-CN': '2. 执行成员（Workers）',
    'en-US': '2. Worker providers',
    'ja-JP': '2. ワーカー',
  },
  'wizard.segmentManual': {
    'zh-CN': '我来指定',
    'en-US': 'Manual',
    'ja-JP': '手動指定',
  },
  'wizard.segmentAuto': {
    'zh-CN': '主控自主选',
    'en-US': 'Auto-recruit',
    'ja-JP': '自動選出',
  },
  'wizard.segmentSolo': {
    'zh-CN': '仅加主控',
    'en-US': 'Lead only',
    'ja-JP': 'リードのみ',
  },
  'wizard.autoBoxP1': {
    'zh-CN': '将先由 ',
    'en-US': '',
    'ja-JP': 'まず ',
  },
  'wizard.autoBoxP2': {
    'zh-CN': ' 进房统筹；执行时主控可通过 ',
    'en-US': ' will join first to coordinate, then summon local providers on demand via ',
    'ja-JP': ' が入室して統括し、実行時に ',
  },
  'wizard.autoBoxP3': {
    'zh-CN': ' 或直接 ',
    'en-US': ' or ',
    'ja-JP': ' または ',
  },
  'wizard.autoBoxP4': {
    'zh-CN': ' 按需拉入本机可用 Provider。',
    'en-US': '.',
    'ja-JP': ' でローカル Provider を必要に応じて招集します。',
  },
  'wizard.autoPoolCount': {
    'zh-CN': '本机可用 ({count})',
    'en-US': 'Available ({count})',
    'ja-JP': '利用可能 ({count})',
  },
  'wizard.autoPoolEmpty': {
    'zh-CN': '暂未检测到其他本机 CLI，主控也可调用外部窗口成员，或稍后在侧边栏手动补充。',
    'en-US': 'No other local CLIs detected yet. You can still connect external windows or add members from the sidebar anytime.',
    'ja-JP': '他のローカル CLI は未検出です。外部ウィンドウの接続やサイドバーからの追加もいつでも可能です。',
  },
  'wizard.soloBoxBefore': {
    'zh-CN': '将仅添加主控 ',
    'en-US': 'Only ',
    'ja-JP': 'リードの ',
  },
  'wizard.soloBoxAfter': {
    'zh-CN': ' 立即进入房间，主控不会擅自拉人；需要分工时由你随时在侧边栏手动添加。',
    'en-US': ' (Lead) will join the room and won’t recruit anyone automatically. Add workers manually from the sidebar whenever needed.',
    'ja-JP': ' のみが入室し、自動招集は行いません。分担が必要になったらサイドバーからいつでも追加できます。',
  },
  'wizard.peerMembersHeading': {
    'zh-CN': '参与 Provider（回车即可创建，进房后随时增减）',
    'en-US': 'Providers (press Enter to create, edit anytime)',
    'ja-JP': '参加 Provider（Enter で作成、後で変更可）',
  },
  'wizard.peerMembersHint': {
    'zh-CN': '所有平级成员保持自由身，不写入固定角色提示词；想怎么分工在聊天框直接说即可。',
    'en-US': 'All peers stay freeform with no fixed role prompts—just describe roles in chat whenever you want.',
    'ja-JP': 'ピアメンバーに固定ロール指示は注入されません。役割分担はチャットで直接指示できます。',
  },
  'wizard.routingLabel': {
    'zh-CN': '唤醒方式',
    'en-US': 'Routing',
    'ja-JP': '呼び出し方式',
  },
  'wizard.autoRelayCapLabel': {
    'zh-CN': '自动接力上限',
    'en-US': 'Auto-relay cap',
    'ja-JP': '自動リレー上限',
  },
  'wizard.collapseCatalog': {
    'zh-CN': '收起未检测',
    'en-US': 'Hide undetected',
    'ja-JP': '未検出を閉じる',
  },
  'wizard.expandCatalog': {
    'zh-CN': '未检测到 ({total})',
    'en-US': 'Not detected ({total})',
    'ja-JP': '未検出 ({total})',
  },
  'wizard.moreAgentsTile': {
    'zh-CN': '查看未检测到 ({count})',
    'en-US': 'Not detected ({count})',
    'ja-JP': '未検出 ({count})',
  },
  'wizard.noAgentsMatch': {
    'zh-CN': '未找到匹配的 Provider',
    'en-US': 'No matching providers',
    'ja-JP': '一致する Provider がありません',
  },
  'wizard.filterAgentsPlaceholder': {
    'zh-CN': '搜索 {total} 个未检测 Provider（如 dsh、qoder、cline）…',
    'en-US': 'Search {total} undetected providers…',
    'ja-JP': '未検出の {total} 件を検索…',
  },
  'wizard.customNamePlaceholder': {
    'zh-CN': '输入自定义名称…',
    'en-US': 'Custom provider name…',
    'ja-JP': 'カスタム名を入力…',
  },
  'wizard.customAgentBtn': {
    'zh-CN': '自定义',
    'en-US': 'Custom',
    'ja-JP': 'カスタム',
  },
  'wizard.submitCreating': {
    'zh-CN': '创建中…',
    'en-US': 'Creating…',
    'ja-JP': '作成中…',
  },
  'wizard.submitCoordAuto': {
    'zh-CN': '创建（主控自主挑人）',
    'en-US': 'Create (Auto-recruit)',
    'ja-JP': '作成（自動選出）',
  },
  'wizard.submitCoordSolo': {
    'zh-CN': '仅主控创建',
    'en-US': 'Create (Lead only)',
    'ja-JP': 'リードのみで作成',
  },
  'wizard.submitCoordSquad': {
    'zh-CN': '创建小队 ({count})',
    'en-US': 'Create Squad ({count})',
    'ja-JP': 'チームを作成 ({count})',
  },
  'wizard.submitPeerEmpty': {
    'zh-CN': '创建空房间',
    'en-US': 'Create Empty Room',
    'ja-JP': '空のルームを作成',
  },
  'wizard.submitPeerRoom': {
    'zh-CN': '创建房间 ({count})',
    'en-US': 'Create Room ({count})',
    'ja-JP': 'ルームを作成 ({count})',
  },

  // CreateProjectModal
  'project.comicCreateAria': {
    'zh-CN': '新建本地项目文件夹漫画',
    'en-US': 'Comic: Create a new local project folder',
    'ja-JP': '漫画：新しいローカルプロジェクトフォルダを作成',
  },
  'project.comicImportAria': {
    'zh-CN': '导入已有项目文件夹漫画',
    'en-US': 'Comic: Import an existing project folder',
    'ja-JP': '漫画：既存のプロジェクトフォルダを取り込み',
  },
  'project.comicBubbleNew': {
    'zh-CN': '新项目!',
    'en-US': 'New!',
    'ja-JP': '新規!',
  },
  'project.pickParentTitle': {
    'zh-CN': '选择新项目的存放目录',
    'en-US': 'Choose parent folder for new project',
    'ja-JP': '新規プロジェクトの保存先を選択',
  },
  'project.pickExistingTitle': {
    'zh-CN': '选择已有本地项目文件夹',
    'en-US': 'Choose existing local project folder',
    'ja-JP': '既存のローカルプロジェクトフォルダを選択',
  },
  'project.errNameRequired': {
    'zh-CN': '请填写项目名称',
    'en-US': 'Please enter a project name',
    'ja-JP': 'プロジェクト名を入力してください',
  },
  'project.errInvalidFolder': {
    'zh-CN': '文件夹名称无效，请修改文件夹名（不可包含 / \\ : * ? " < > |）',
    'en-US': 'Invalid folder name (cannot contain / \\ : * ? " < > |)',
    'ja-JP': 'フォルダ名が無効です（/ \\ : * ? " < > | は使用不可）',
  },
  'project.errParentRequired': {
    'zh-CN': '请选择项目存放位置',
    'en-US': 'Please choose a parent folder',
    'ja-JP': '保存先フォルダを選択してください',
  },
  'project.errExistingRequired': {
    'zh-CN': '请先选择本地项目文件夹',
    'en-US': 'Please select a local project folder first',
    'ja-JP': '先にローカルプロジェクトフォルダを選択してください',
  },
  'project.errDisplayNameRequired': {
    'zh-CN': '请填写项目显示名称',
    'en-US': 'Please enter a display name for the project',
    'ja-JP': 'プロジェクトの表示名を入力してください',
  },
  'project.errFolderNotFound': {
    'zh-CN': '找不到有效文件夹：{path}',
    'en-US': 'Valid folder not found: {path}',
    'ja-JP': '有効なフォルダが見つかりません：{path}',
  },
  'project.errAddFailed': {
    'zh-CN': '添加项目失败',
    'en-US': 'Failed to add project',
    'ja-JP': 'プロジェクトの追加に失敗しました',
  },
  'project.title': {
    'zh-CN': '新建项目',
    'en-US': 'New Project',
    'ja-JP': '新規プロジェクト',
  },
  'project.subtitle': {
    'zh-CN': '从零创建本地项目文件夹，或导入电脑上已有的代码仓库',
    'en-US': 'Create a new local project folder from scratch, or import an existing repository',
    'ja-JP': '新しいローカルフォルダを作成するか、既存のリポジトリを取り込みます',
  },
  'project.cardCreateTitle': {
    'zh-CN': '创建新文件夹',
    'en-US': 'New folder',
    'ja-JP': '新規フォルダ作成',
  },
  'project.cardCreateDesc': {
    'zh-CN': '起个项目名，直接新建本地目录',
    'en-US': 'Pick a name and create a folder on disk',
    'ja-JP': '名前を決めてローカルに新規作成',
  },
  'project.cardImportTitle': {
    'zh-CN': '导入已有文件夹',
    'en-US': 'Import folder',
    'ja-JP': '既存フォルダ取込',
  },
  'project.cardImportDesc': {
    'zh-CN': '绑定现有仓库或普通目录，可自定义别名',
    'en-US': 'Link an existing repo or folder with a custom alias',
    'ja-JP': '既存リポジトリやフォルダを別名付きで登録',
  },
  'project.nameLabel': {
    'zh-CN': '项目名称',
    'en-US': 'Project name',
    'ja-JP': 'プロジェクト名',
  },
  'project.namePlaceholder': {
    'zh-CN': '例如：my-saas-app 或 浮橋桌面端',
    'en-US': 'e.g. my-saas-app or Ukihashi Desktop',
    'ja-JP': '例：my-saas-app または 浮橋デスクトップ',
  },
  'project.folderNameLabel': {
    'zh-CN': '文件夹名',
    'en-US': 'Folder',
    'ja-JP': 'フォルダ名',
  },
  'project.folderNamePlaceholder': {
    'zh-CN': '英文/数字/中文目录名',
    'en-US': 'Folder name on disk',
    'ja-JP': 'ディスク上のフォルダ名',
  },
  'project.syncWithName': {
    'zh-CN': '跟随名称',
    'en-US': 'Sync name',
    'ja-JP': '名前に合わせる',
  },
  'project.locationLabel': {
    'zh-CN': '存放位置',
    'en-US': 'Location',
    'ja-JP': '保存先',
  },
  'project.browseLocation': {
    'zh-CN': '浏览位置…',
    'en-US': 'Browse…',
    'ja-JP': '参照…',
  },
  'project.pickParentTooltip': {
    'zh-CN': '点击选择父目录',
    'en-US': 'Click to choose parent folder',
    'ja-JP': 'クリックして親フォルダを選択',
  },
  'project.pickParentPlaceholder': {
    'zh-CN': '点击选择父目录（如 ~/Projects）',
    'en-US': 'Choose parent folder (e.g. ~/Projects)',
    'ja-JP': '親フォルダを選択（例：~/Projects）',
  },
  'project.recentDirs': {
    'zh-CN': '常用目录',
    'en-US': 'Recent',
    'ja-JP': 'よく使う場所',
  },
  'project.willCreateDir': {
    'zh-CN': '将创建目录',
    'en-US': 'Will create',
    'ja-JP': '作成先',
  },
  'project.gitInitBefore': {
    'zh-CN': '同时初始化 Git 仓库（',
    'en-US': 'Initialize Git repository (',
    'ja-JP': 'Git リポジトリを同時に初期化（',
  },
  'project.gitInitAfter': {
    'zh-CN': '）',
    'en-US': ')',
    'ja-JP': '）',
  },
  'project.gitInitHint': {
    'zh-CN': '创建一个空的初始提交，成员可以立即使用独立工作树。',
    'en-US': 'Create an empty initial commit so members can use isolated worktrees immediately.',
    'ja-JP': '空の初期コミットを作成し、メンバーがすぐに個別の Worktree を使えるようにします。',
  },
  'project.localFolderLabel': {
    'zh-CN': '本地项目文件夹',
    'en-US': 'Local project folder',
    'ja-JP': 'ローカルプロジェクトフォルダ',
  },
  'project.plainFolderBadge': {
    'zh-CN': '普通文件夹',
    'en-US': 'Plain folder',
    'ja-JP': '通常フォルダ',
  },
  'project.chooseExistingHeading': {
    'zh-CN': '选择电脑上已有的文件夹…',
    'en-US': 'Choose an existing folder…',
    'ja-JP': 'PC 上の既存フォルダを選択…',
  },
  'project.chooseExistingHint': {
    'zh-CN': '支持 Git 仓库与普通目录，选完自动带出项目名称',
    'en-US': 'Supports Git repos and plain folders; auto-fills project name',
    'ja-JP': 'Git リポジトリと通常フォルダに対応。選択後に名前を自動入力',
  },
  'project.aliasOnlyHint': {
    'zh-CN': '仅影响侧边栏与顶栏显示，不修改磁盘文件夹名',
    'en-US': 'Display label only; never renames the folder on disk',
    'ja-JP': '表示名のみ変更（ディスク上のフォルダ名は不変）',
  },
  'project.importNamePlaceholder': {
    'zh-CN': '选完目录自动填入，也可自定义',
    'en-US': 'Auto-filled after selection, or customize',
    'ja-JP': 'フォルダ選択後に自動入力（変更可）',
  },
  'project.existingGitInitBefore': {
    'zh-CN': '初始化 Git 仓库并创建空的初始提交（',
    'en-US': 'Initialize Git and create an empty first commit (',
    'ja-JP': 'Git を初期化し、空の初期コミットを作成（',
  },
  'project.alreadyRegistered': {
    'zh-CN': '该目录已在项目列表中，确认后会更新它的显示名称。',
    'en-US': 'This folder is already in your projects. Confirming will update its display name.',
    'ja-JP': 'このフォルダは既に登録済みです。確定すると表示名が更新されます。',
  },
  'project.submitOnly': {
    'zh-CN': '仅添加项目',
    'en-US': 'Add Project Only',
    'ja-JP': 'プロジェクトのみ追加',
  },
  'project.submitAndNewRoom': {
    'zh-CN': '添加并新建房间',
    'en-US': 'Add & New Room',
    'ja-JP': '追加してルーム作成',
  },

  // WorkspaceHandoffModal
  'handoff.status.todo': {
    'zh-CN': '待办',
    'en-US': 'To do',
    'ja-JP': '未着手',
  },
  'handoff.status.queued': {
    'zh-CN': '排队',
    'en-US': 'Queued',
    'ja-JP': '待機中',
  },
  'handoff.status.in_progress': {
    'zh-CN': '进行中',
    'en-US': 'In progress',
    'ja-JP': '進行中',
  },
  'handoff.status.review': {
    'zh-CN': '待验收',
    'en-US': 'Review',
    'ja-JP': '確認待ち',
  },
  'handoff.status.blocked': {
    'zh-CN': '阻塞',
    'en-US': 'Blocked',
    'ja-JP': 'ブロック',
  },
  'handoff.status.done': {
    'zh-CN': '已完成',
    'en-US': 'Done',
    'ja-JP': '完了',
  },
  'handoff.errBuildFailed': {
    'zh-CN': '生成交接包失败',
    'en-US': 'Failed to build handoff package',
    'ja-JP': '引き継ぎパッケージの作成に失敗しました',
  },
  'handoff.title': {
    'zh-CN': '交接到新房间',
    'en-US': 'Hand off to new room',
    'ja-JP': '新しいルームへ引き継ぎ',
  },
  'handoff.sourceRoom': {
    'zh-CN': '源房间「{name}」',
    'en-US': 'Source room "{name}"',
    'ja-JP': '元ルーム「{name}」',
  },
  'handoff.loading': {
    'zh-CN': '正在整理上下文与未完成任务…',
    'en-US': 'Gathering context and open tasks…',
    'ja-JP': 'コンテキストと未完了タスクを整理中…',
  },
  'handoff.introBefore': {
    'zh-CN': '原房间保持不变，下一步可自由选择新模式（默认推荐切为 ',
    'en-US': 'The original room stays untouched. Next, choose any mode (suggested: ',
    'ja-JP': '元のルームはそのまま残ります。次の画面でモード（推奨：',
  },
  'handoff.introAfter': {
    'zh-CN': '）与成员。',
    'en-US': ') and members.',
    'ja-JP': '）とメンバーを自由に選べます。',
  },
  'handoff.summaryLabel': {
    'zh-CN': '背景摘要',
    'en-US': 'Background summary',
    'ja-JP': '背景サマリー',
  },
  'handoff.summaryHint': {
    'zh-CN': '将作为新房间首条交接简报',
    'en-US': 'Posted as the opening brief in the new room',
    'ja-JP': '新しいルームの最初の引き継ぎメモになります',
  },
  'handoff.summaryPlaceholder': {
    'zh-CN': '概括当前进展、核心结论与需要新房间继续推进的目标…',
    'en-US': 'Summarize progress, key decisions, and goals for the new room…',
    'ja-JP': '現在の進捗、主な結論、新しいルームで進める目標を要約…',
  },
  'handoff.tasksHeading': {
    'zh-CN': '转入未完成任务（{selected}/{total}）',
    'en-US': 'Carry over open tasks ({selected}/{total})',
    'ja-JP': '未完了タスクを引き継ぐ（{selected}/{total}）',
  },
  'handoff.clearSelection': {
    'zh-CN': '清空选择',
    'en-US': 'Clear all',
    'ja-JP': '選択解除',
  },
  'handoff.selectAll': {
    'zh-CN': '全选',
    'en-US': 'Select all',
    'ja-JP': 'すべて選択',
  },
  'handoff.noTasks': {
    'zh-CN': '当前没有未完成任务，将仅交接上下文摘要与建议下一步。',
    'en-US': 'No open tasks. Only the summary and suggested next steps will be handed off.',
    'ja-JP': '未完了タスクはありません。サマリーと次のステップ案のみ引き継ぎます。',
  },
  'handoff.nextStepsLabel': {
    'zh-CN': '建议下一步',
    'en-US': 'Suggested next steps',
    'ja-JP': '次のステップ案',
  },
  'handoff.addStep': {
    'zh-CN': '添加一步',
    'en-US': 'Add step',
    'ja-JP': 'ステップ追加',
  },
  'handoff.addStepEmpty': {
    'zh-CN': '+ 添加一条建议下一步（可选）',
    'en-US': '+ Add a suggested next step (optional)',
    'ja-JP': '+ 次のステップ案を追加（任意）',
  },
  'handoff.stepPlaceholder': {
    'zh-CN': '输入下一步行动…',
    'en-US': 'Describe next action…',
    'ja-JP': '次のアクションを入力…',
  },
  'handoff.removeStepAria': {
    'zh-CN': '删除该步骤',
    'en-US': 'Remove step',
    'ja-JP': 'このステップを削除',
  },
  'handoff.includeContext': {
    'zh-CN': '附带关键历史摘录（自动预算裁剪）',
    'en-US': 'Include key history excerpt (auto-trimmed)',
    'ja-JP': '重要な履歴抜粋を添付（自動トリミング）',
  },
  'handoff.charCount': {
    'zh-CN': '~{count} 字',
    'en-US': '~{count} chars',
    'ja-JP': '約 {count} 文字',
  },
  'handoff.copyScratchOne': {
    'zh-CN': '复制临时目录文件（1 个）',
    'en-US': 'Copy scratch folder file (1)',
    'ja-JP': '一時フォルダのファイルをコピー（1 件）',
  },
  'handoff.copyScratchMany': {
    'zh-CN': '复制临时目录文件（{count} 个）',
    'en-US': 'Copy scratch folder files ({count})',
    'ja-JP': '一時フォルダのファイルをコピー（{count} 件）',
  },
  'handoff.markSourceDone': {
    'zh-CN': '同时将原房间已选任务标为已完成',
    'en-US': 'Also mark selected tasks done in the original room',
    'ja-JP': '元のルームで選択したタスクを完了にする',
  },
  'handoff.submitNext': {
    'zh-CN': '下一步：选模式与 Provider',
    'en-US': 'Next: Mode & providers',
    'ja-JP': '次へ：モードと Provider',
  },

  // ModeComicIllustration
  'comic.leadBubble': {
    'zh-CN': '跟我来!',
    'en-US': 'Follow me!',
    'ja-JP': 'ついてきて!',
  },
  'comic.compactCoordAria': {
    'zh-CN': '主控带队实时预览漫画',
    'en-US': 'Live preview comic: Lead directing workers',
    'ja-JP': 'リアルタイムプレビュー漫画：リードがワーカーを率いる様子',
  },
  'comic.compactPeerAria': {
    'zh-CN': '平级协作实时预览漫画',
    'en-US': 'Live preview comic: peers collaborating',
    'ja-JP': 'リアルタイムプレビュー漫画：ピア同士の協力',
  },
  'comic.heroCoordAria': {
    'zh-CN': '主控模式漫画：大号 Antigravity 带队，小号 Claude 与 Codex 紧随其后',
    'en-US': 'Coordinator mode comic: Antigravity leading Claude and Codex',
    'ja-JP': 'リードモード漫画：大きな Antigravity が Claude と Codex を率いる様子',
  },
  'comic.heroPeerAria': {
    'zh-CN': '平级模式漫画：同等大小的 Claude、Antigravity 与 Codex 击掌讨论协作',
    'en-US': 'Peer mode comic: equal-sized Claude, Antigravity, and Codex collaborating',
    'ja-JP': 'ピアモード漫画：対等な Claude・Antigravity・Codex が協力して議論する様子',
  },
  'comic.delegationManualAria': {
    'zh-CN': '用户指定执行成员漫画：勾选固定队员并打上绿色对勾，主控带队出发',
    'en-US': 'Comic: fixed workers checked off while the Lead heads out',
    'ja-JP': '漫画：固定ワーカーをチェックして選び、リードが率いて出発',
  },
  'comic.delegationAutoAria': {
    'zh-CN': '主控自主挑人漫画：主控按需从本机可用 Provider 中召唤合适队友',
    'en-US': 'Comic: Lead summons teammates on demand from local providers',
    'ja-JP': '漫画：リードが必要に応じてローカル Provider から仲間を招集',
  },
  'comic.delegationManualBubble': {
    'zh-CN': '就你们俩!',
    'en-US': 'You two!',
    'ja-JP': 'この2人!',
  },
  'comic.delegationPoolLabel': {
    'zh-CN': '本机可用 Provider',
    'en-US': 'Local providers',
    'ja-JP': 'ローカル Provider',
  },
  'comic.delegationSummonBadge': {
    'zh-CN': '召唤!',
    'en-US': 'Pick!',
    'ja-JP': '召喚!',
  },
  'comic.delegationAutoBubble': {
    'zh-CN': '按需挑人!',
    'en-US': 'Auto-pick!',
    'ja-JP': '自動で選ぶ!',
  },
  'comic.peerMentionAria': {
    'zh-CN': '@点名漫画：点名中间的成员举手响应，其余同伴安静旁听',
    'en-US': '@Mention comic: the called member raises a hand while others listen quietly',
    'ja-JP': '@メンション漫画：指名されたメンバーが挙手し、他は静かに待機',
  },
  'comic.peerBroadcastAria': {
    'zh-CN': '广播漫画：三个模型各自举起不同画风的蒙娜丽莎（文艺复兴抽象派、日本赛璐璐、写实油画）',
    'en-US': 'Broadcast comic: three providers each hold up a Mona Lisa in a distinct style (Renaissance abstract, Japanese cel anime, realistic oil)',
    'ja-JP': 'ブロードキャスト漫画：3人がそれぞれ異なる画風のモナ・リザ（ルネサンス抽象、日本のセルアニメ、写実油彩）を掲げる様子',
  },
  'comic.peerRoundRobinAria': {
    'zh-CN': '轮转漫画：三个模型在工厂流水线上满头大汗地按 1 2 3 顺序打螺丝直到 DONE 结束',
    'en-US': 'Round-robin comic: three providers sweating on a factory assembly line tightening screws in 1-2-3 order until DONE',
    'ja-JP': 'ラウンドロビン漫画：3人が工場のベルトコンベアで汗だくになりながら 1→2→3 の順でネジ締めする様子',
  },
  'comic.peerMentionBubble': {
    'zh-CN': '@你来!',
    'en-US': '@you!',
    'ja-JP': '@お願い!',
  },
  'comic.peerBroadcastBubble': {
    'zh-CN': '问大家!',
    'en-US': 'Ask all!',
    'ja-JP': '全員へ!',
  },
  'comic.peerRoundRobinDone': {
    'zh-CN': '[DONE] 停',
    'en-US': '[DONE] stop',
    'ja-JP': '[DONE] 終了',
  },

  // Step-3 Provider connection guide & floating hover micro-demos
  'providerGuide.title': {
    'zh-CN': '3 种 Provider 连接方式',
    'en-US': '3 ways to connect providers',
    'ja-JP': '3 つの Provider 接続方式',
  },
  'providerGuide.hoverHint': {
    'zh-CN': '悬停查看操作演示',
    'en-US': 'Hover to preview',
    'ja-JP': 'ホバーで操作デモを表示',
  },
  'providerGuide.dismiss': {
    'zh-CN': '知道了',
    'en-US': 'Got it',
    'ja-JP': '了解',
  },
  'providerGuide.reopenBtn': {
    'zh-CN': '连接演示',
    'en-US': 'How to connect',
    'ja-JP': '接続デモ',
  },
  'providerGuide.cliTitle': {
    'zh-CN': '本机托管 CLI',
    'en-US': 'Managed CLI',
    'ja-JP': 'ローカル CLI',
  },
  'providerGuide.cliSub': {
    'zh-CN': '自动检测 · 点选即托管运行',
    'en-US': 'Auto-detect · click to run locally',
    'ja-JP': '自動検出・クリックでローカル起動',
  },
  'providerGuide.guiTitle': {
    'zh-CN': '桌面端 / GUI 窗口',
    'en-US': 'Desktop / GUI App',
    'ja-JP': 'デスクトップ / GUI',
  },
  'providerGuide.guiSub': {
    'zh-CN': '复制指令 · 粘贴到 GUI 新会话',
    'en-US': 'Copy prompt · paste into new chat',
    'ja-JP': '指令をコピー・GUI 新規チャットへ貼付',
  },
  'providerGuide.apiTitle': {
    'zh-CN': '模型 API',
    'en-US': 'Model API',
    'ja-JP': 'モデル API',
  },
  'providerGuide.apiSub': {
    'zh-CN': '填 API Key · 选模型直接对话',
    'en-US': 'Paste API key · pick model & chat',
    'ja-JP': 'API Key を入力・モデル選択で直結',
  },

  // Animation labels — CLI demo
  'providerDemo.cliHeader': {
    'zh-CN': '本机托管 CLI · 无需手动开终端',
    'en-US': 'Managed CLI · zero manual terminal',
    'ja-JP': 'ローカル CLI・手動ターミナル不要',
  },
  'providerDemo.cliDetected': {
    'zh-CN': '已检测本机 CLI',
    'en-US': 'Detected CLIs',
    'ja-JP': '検出済み CLI',
  },
  'providerDemo.cliAdd': {
    'zh-CN': '加入',
    'en-US': 'Add',
    'ja-JP': '追加',
  },
  'providerDemo.cliAdded': {
    'zh-CN': '已托管',
    'en-US': 'Managed',
    'ja-JP': '起動済',
  },
  'providerDemo.cliRunning': {
    'zh-CN': '自动托管中',
    'en-US': 'Running locally',
    'ja-JP': '自動実行中',
  },
  'providerDemo.cliSteps': {
    'zh-CN': '自动检出本机 CLI → 点选加入 → 后台静默拉起并回传',
    'en-US': 'Auto-detect CLI → Click Add → Runs & replies locally',
    'ja-JP': 'CLI 自動検出 → クリックで追加 → バックグラウンドで自動応答',
  },

  // Animation labels — GUI / external window demo
  'providerDemo.guiHeader': {
    'zh-CN': '桌面端 GUI · 复制粘贴到新会话即连',
    'en-US': 'Desktop GUI · copy & paste into a new chat',
    'ja-JP': 'デスクトップ GUI・新規チャットに貼付で接続',
  },
  'providerDemo.guiCopy': {
    'zh-CN': '复制指令',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  'providerDemo.guiCopied': {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済',
  },
  'providerDemo.guiJoinSnippet': {
    'zh-CN': '接入 Ukihashi 房间 #3a9f',
    'en-US': 'Join Ukihashi room #3a9f',
    'ja-JP': 'Ukihashi ルーム #3a9f に参加',
  },
  'providerDemo.guiNewChat': {
    'zh-CN': '新会话',
    'en-US': 'New Chat',
    'ja-JP': '新規チャット',
  },
  'providerDemo.guiWaiting': {
    'zh-CN': '等待接入…',
    'en-US': 'Waiting…',
    'ja-JP': '接続待ち…',
  },
  'providerDemo.guiConnected': {
    'zh-CN': '已连入房间',
    'en-US': 'Connected',
    'ja-JP': '接続完了',
  },
  'providerDemo.guiSteps': {
    'zh-CN': '复制连接指令 → 粘贴到 GUI 新会话发送 → 自动上线',
    'en-US': 'Copy prompt → Paste in new GUI chat → Goes live',
    'ja-JP': '指令をコピー → GUI 新規チャットへ貼付送信 → 自動接続',
  },

  // Animation labels — Model API demo
  'providerDemo.apiHeader': {
    'zh-CN': '模型 API · 填 Key 选模型即刻直连',
    'en-US': 'Model API · add key & pick model to connect',
    'ja-JP': 'モデル API・Key とモデル設定で即接続',
  },
  'providerDemo.apiSave': {
    'zh-CN': '保存接入',
    'en-US': 'Connect',
    'ja-JP': '保存・接続',
  },
  'providerDemo.apiConnected': {
    'zh-CN': 'API 已直连',
    'en-US': 'API Ready',
    'ja-JP': 'API 接続済',
  },
  'providerDemo.apiSteps': {
    'zh-CN': '填入 API Key → 选择目标模型 → 保存即可流式对话',
    'en-US': 'Paste API key → Pick model → Save & stream live',
    'ja-JP': 'API Key 入力 → モデル選択 → 保存してすぐ応答',
  },
});
