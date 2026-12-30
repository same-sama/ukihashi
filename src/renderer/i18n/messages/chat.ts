import { defineMessages } from '../../../shared/i18n';

export const chatMessages = defineMessages({
  runQuota: { 'zh-CN': '{name} 的使用额度已用完', 'en-US': '{name} has reached its usage limit', 'ja-JP': '{name} の利用上限に達しました' },
  runRetryTime: { 'zh-CN': '{time} 后可重试', 'en-US': 'Try again after {time}', 'ja-JP': '{time} 以降に再試行できます' },
  runRate: { 'zh-CN': '{name} 请求过于频繁，稍后再试', 'en-US': '{name} is rate limited. Try again later', 'ja-JP': '{name} へのリクエストが多すぎます' },
  runLimited: { 'zh-CN': '{name} 暂时受限', 'en-US': '{name} is temporarily limited', 'ja-JP': '{name} の利用が制限されています' },
  runResume: { 'zh-CN': '无法恢复 {name} 的会话', 'en-US': 'Could not resume the {name} session', 'ja-JP': '{name} のセッションを再開できません' },
  runTimeout: { 'zh-CN': '{name} 响应超时', 'en-US': '{name} timed out', 'ja-JP': '{name} がタイムアウトしました' },
  runAuth: { 'zh-CN': '{name} 身份验证失败', 'en-US': '{name} authentication failed', 'ja-JP': '{name} の認証に失敗しました' },
  runContext: { 'zh-CN': '{name} 的对话过长', 'en-US': 'The {name} conversation is too long', 'ja-JP': '{name} の会話が長すぎます' },
  runStopped: { 'zh-CN': '{name} 已停止', 'en-US': '{name} stopped', 'ja-JP': '{name} が停止しました' },
  runFailed: { 'zh-CN': '{name} 未能完成本轮请求', 'en-US': '{name} could not complete this request', 'ja-JP': '{name} がリクエストを完了できませんでした' },
  runUnavailable: { 'zh-CN': '{name} 暂不可用', 'en-US': '{name} is unavailable', 'ja-JP': '{name} は利用できません' },
  runPaused: { 'zh-CN': '自动接力已暂停', 'en-US': 'Auto-handoff paused', 'ja-JP': '自動引き継ぎを一時停止しました' },
  voiceStart: { 'zh-CN': '语音输入', 'en-US': 'Dictate', 'ja-JP': '音声入力' },
  voiceStop: { 'zh-CN': '结束录音并转成文字', 'en-US': 'Finish and transcribe', 'ja-JP': '録音を終了して文字に変換' },
  voiceCancel: { 'zh-CN': '取消语音输入', 'en-US': 'Cancel dictation', 'ja-JP': '音声入力をキャンセル' },
  voiceWait: { 'zh-CN': '正在打开麦克风…', 'en-US': 'Starting microphone…', 'ja-JP': 'マイクを準備中…' },
  voiceBusy: { 'zh-CN': '正在转写…', 'en-US': 'Transcribing…', 'ja-JP': '文字起こし中…' },
  voiceDenied: {
    'zh-CN': '请在系统设置 → 隐私与安全性 → 麦克风中允许 Ukihashi 访问。',
    'en-US': 'Allow Ukihashi in System Settings → Privacy & Security → Microphone.',
    'ja-JP': 'システム設定 → プライバシーとセキュリティ → マイクで Ukihashi を許可してください。',
  },
  voiceMissing: {
    'zh-CN': '未找到本机语言包。请在系统设置 → 键盘 → 听写中添加普通话。',
    'en-US': 'Add US English in System Settings → Keyboard → Dictation to use offline dictation.',
    'ja-JP': 'システム設定 → キーボード → 音声入力で日本語を追加してください。',
  },
  voiceSilent: { 'zh-CN': '没有听清，请再说一次。', 'en-US': 'No speech detected. Try again.', 'ja-JP': '音声を認識できませんでした。もう一度お試しください。' },
  voiceFailed: { 'zh-CN': '语音输入失败，请检查麦克风后重试。', 'en-US': 'Dictation failed. Check your microphone and try again.', 'ja-JP': '音声入力に失敗しました。マイクを確認して再試行してください。' },
  // Common / shared across chat components
  commonAll: {
    'zh-CN': '全部',
    'en-US': 'All',
    'ja-JP': 'すべて',
  },
  commonCopy: {
    'zh-CN': '复制',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  commonCopied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済み',
  },
  commonDetails: {
    'zh-CN': '详情',
    'en-US': 'Details',
    'ja-JP': '詳細',
  },
  commonReply: {
    'zh-CN': '回复',
    'en-US': 'Reply',
    'ja-JP': '返信',
  },
  commonRetry: {
    'zh-CN': '重试',
    'en-US': 'Retry',
    'ja-JP': '再試行',
  },
  commonStop: {
    'zh-CN': '停止',
    'en-US': 'Stop',
    'ja-JP': '停止',
  },
  listSeparator: {
    'zh-CN': '、',
    'en-US': ', ',
    'ja-JP': '、',
  },
  memberFallback: {
    'zh-CN': '成员',
    'en-US': 'Member',
    'ja-JP': 'メンバー',
  },
  clickToPreviewFile: {
    'zh-CN': '点击预览：{path}',
    'en-US': 'Click to preview: {path}',
    'ja-JP': 'クリックしてプレビュー: {path}',
  },
  countShortSingle: {
    'zh-CN': '{count} 条',
    'en-US': '{count} msg',
    'ja-JP': '{count} 件',
  },
  countShortPlural: {
    'zh-CN': '{count} 条',
    'en-US': '{count} msgs',
    'ja-JP': '{count} 件',
  },
  fileCountSingle: {
    'zh-CN': '{count} 个文件',
    'en-US': '{count} file',
    'ja-JP': '{count} ファイル',
  },
  fileCountPlural: {
    'zh-CN': '{count} 个文件',
    'en-US': '{count} files',
    'ja-JP': '{count} ファイル',
  },
  fileCountShortSingle: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} file',
    'ja-JP': '{count} ファイル',
  },
  fileCountShortPlural: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} files',
    'ja-JP': '{count} ファイル',
  },
  statusStreaming: {
    'zh-CN': '正在输出',
    'en-US': 'Responding',
    'ja-JP': '出力中',
  },
  statusCallingTool: {
    'zh-CN': '正在调用 {tool}',
    'en-US': 'Calling {tool}',
    'ja-JP': '{tool} を呼び出し中',
  },
  statusThinking: {
    'zh-CN': '正在思考',
    'en-US': 'Thinking',
    'ja-JP': '思考中',
  },
  statusWorking: {
    'zh-CN': '正在处理任务',
    'en-US': 'Working on task',
    'ja-JP': 'タスク処理中',
  },
  stopAgentTitle: {
    'zh-CN': '停止 {name}',
    'en-US': 'Stop {name}',
    'ja-JP': '{name} を停止',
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

  // AgentAvatar
  avatarStatusWorking: {
    'zh-CN': '执行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  avatarStatusListening: {
    'zh-CN': '在线挂起监听',
    'en-US': 'Online · listening',
    'ja-JP': 'オンライン・待機中',
  },
  avatarStatusDetached: {
    'zh-CN': '未挂起监听',
    'en-US': 'Not listening',
    'ja-JP': '未待機',
  },
  avatarStatusApproval: {
    'zh-CN': '待审批',
    'en-US': 'Pending approval',
    'ja-JP': '承認待ち',
  },
  avatarStatusError: {
    'zh-CN': '执行异常',
    'en-US': 'Execution error',
    'ja-JP': '実行エラー',
  },

  // ChatPane: system / file / send helpers
  fileReadFailed: {
    'zh-CN': '读取文件失败',
    'en-US': 'Failed to read file',
    'ja-JP': 'ファイルの読み込みに失敗しました',
  },
  attachmentAddFailed: {
    'zh-CN': '添加附件失败',
    'en-US': 'Failed to add attachment',
    'ja-JP': '添付ファイルの追加に失敗しました',
  },
  sendMessageFailed: {
    'zh-CN': '消息发送失败',
    'en-US': 'Failed to send message',
    'ja-JP': 'メッセージの送信に失敗しました',
  },
  sendErrorBanner: {
    'zh-CN': '发送失败：{error}',
    'en-US': 'Send failed: {error}',
    'ja-JP': '送信失敗: {error}',
  },
  sendErrorDismissAria: {
    'zh-CN': '关闭发送错误',
    'en-US': 'Dismiss send error',
    'ja-JP': '送信エラーを閉じる',
  },
  autoCaptionImageSingle: {
    'zh-CN': '发送了 {count} 个图片',
    'en-US': 'Sent {count} image',
    'ja-JP': '{count} 枚の画像を送信しました',
  },
  autoCaptionImages: {
    'zh-CN': '发送了 {count} 个图片',
    'en-US': 'Sent {count} images',
    'ja-JP': '{count} 枚の画像を送信しました',
  },
  autoCaptionAttachmentSingle: {
    'zh-CN': '发送了 {count} 个附件',
    'en-US': 'Sent {count} attachment',
    'ja-JP': '{count} 件の添付ファイルを送信しました',
  },
  autoCaptionAttachments: {
    'zh-CN': '发送了 {count} 个附件',
    'en-US': 'Sent {count} attachments',
    'ja-JP': '{count} 件の添付ファイルを送信しました',
  },
  systemAgentNotListening: {
    'zh-CN': '@{name} 尚未挂起监听',
    'en-US': '@{name} is not listening yet',
    'ja-JP': '@{name} はまだ待機していません',
  },
  systemWaitForTurnLabel: {
    'zh-CN': '监听',
    'en-US': 'listener',
    'ja-JP': '待機',
  },
  systemNoticeLabel: {
    'zh-CN': '系统提示',
    'en-US': 'System notice',
    'ja-JP': 'システム通知',
  },
  systemGroupCountSingle: {
    'zh-CN': '{count} 条系统动态',
    'en-US': '{count} system event',
    'ja-JP': '{count} 件のシステム通知',
  },
  systemGroupCountPlural: {
    'zh-CN': '{count} 条系统动态',
    'en-US': '{count} system events',
    'ja-JP': '{count} 件のシステム通知',
  },

  // ChatPane: replies & threads
  replyToAuthorLabel: {
    'zh-CN': '回复 {author} {ref}',
    'en-US': 'Replying to {author} {ref}',
    'ja-JP': '{author} {ref} への返信',
  },
  replyToRefLabel: {
    'zh-CN': '回复 {ref}',
    'en-US': 'Replying to {ref}',
    'ja-JP': '{ref} への返信',
  },
  replyThreadLabel: {
    'zh-CN': '回复串 {ref}',
    'en-US': 'Thread {ref}',
    'ja-JP': 'スレッド {ref}',
  },
  msgReplyRef: {
    'zh-CN': '回复 {ref}',
    'en-US': 'Reply to {ref}',
    'ja-JP': '{ref} への返信',
  },
  replyCountSingle: {
    'zh-CN': '{count} 条回复',
    'en-US': '{count} reply',
    'ja-JP': '{count} 件の返信',
  },
  replyCountPlural: {
    'zh-CN': '{count} 条回复',
    'en-US': '{count} replies',
    'ja-JP': '{count} 件の返信',
  },
  threadBackToChat: {
    'zh-CN': '返回讨论',
    'en-US': 'Back to chat',
    'ja-JP': 'チャットに戻る',
  },
  threadHeaderSummarySingle: {
    'zh-CN': '回复串 {ref} · {count} 条',
    'en-US': 'Thread {ref} · {count} reply',
    'ja-JP': 'スレッド {ref} · {count} 件',
  },
  threadHeaderSummaryPlural: {
    'zh-CN': '回复串 {ref} · {count} 条',
    'en-US': 'Thread {ref} · {count} replies',
    'ja-JP': 'スレッド {ref} · {count} 件',
  },
  threadLocateInMain: {
    'zh-CN': '定位到主对话',
    'en-US': 'Locate in chat',
    'ja-JP': '元の位置へ',
  },
  threadComposerPlaceholder: {
    'zh-CN': '在回复串中继续回复…',
    'en-US': 'Reply in thread…',
    'ja-JP': 'スレッドに返信…',
  },
  threadRootBadge: {
    'zh-CN': '原消息',
    'en-US': 'Original',
    'ja-JP': '元のメッセージ',
  },
  threadEmptyReplies: {
    'zh-CN': '还没有更多回复',
    'en-US': 'No replies yet',
    'ja-JP': 'まだ返信がありません',
  },
  threadQuoteJumpTitle: {
    'zh-CN': '点击定位到原消息',
    'en-US': 'Jump to original message',
    'ja-JP': '元のメッセージへ移動',
  },

  // ChatPane: approval banner
  nativeApprovalRequest: {
    'zh-CN': '{name} 的原生确认请求',
    'en-US': 'Native approval request from {name}',
    'ja-JP': '{name} からの確認リクエスト',
  },
  approvalRequestExec: {
    'zh-CN': '{name} 请求执行',
    'en-US': '{name} requests approval',
    'ja-JP': '{name} が実行許可を要求',
  },
  approvalApproveExec: {
    'zh-CN': '批准执行',
    'en-US': 'Approve',
    'ja-JP': '承認',
  },
  approvalReject: {
    'zh-CN': '拒绝',
    'en-US': 'Reject',
    'ja-JP': '却下',
  },

  // ChatPane: search & filter bar
  searchMessagesAria: {
    'zh-CN': '搜索房间消息',
    'en-US': 'Search room messages',
    'ja-JP': 'ルーム内メッセージを検索',
  },
  searchMessagesPlaceholder: {
    'zh-CN': '搜索消息…',
    'en-US': 'Search messages…',
    'ja-JP': 'メッセージを検索…',
  },
  filterAuthorMe: {
    'zh-CN': '我',
    'en-US': 'Me',
    'ja-JP': '自分',
  },
  filterHideSystem: {
    'zh-CN': '隐藏系统',
    'en-US': 'Hide system',
    'ja-JP': 'システム非表示',
  },
  filterReset: {
    'zh-CN': '重置',
    'en-US': 'Reset',
    'ja-JP': 'リセット',
  },
  filterCloseAria: {
    'zh-CN': '关闭筛选',
    'en-US': 'Close filters',
    'ja-JP': 'フィルタを閉じる',
  },
  searchToggleAria: {
    'zh-CN': '筛选与搜索消息',
    'en-US': 'Search and filter messages',
    'ja-JP': 'メッセージを検索・フィルタ',
  },
  searchToggleTitle: {
    'zh-CN': '搜索与筛选消息 (⌘F)',
    'en-US': 'Search & filter messages (⌘F)',
    'ja-JP': 'メッセージを検索・フィルタ (⌘F)',
  },

  // ChatPane: empty & onboarding states
  emptyFirstRunTitle: {
    'zh-CN': '接入第一个协作 Agent',
    'en-US': 'Connect your first Agent',
    'ja-JP': '最初のエージェントを接続',
  },
  emptyRoomFallbackTitle: {
    'zh-CN': '开始协作',
    'en-US': 'Start collaborating',
    'ja-JP': 'コラボレーションを開始',
  },
  emptyNoMatchesTitle: {
    'zh-CN': '没有匹配的消息',
    'en-US': 'No matching messages',
    'ja-JP': '一致するメッセージがありません',
  },
  emptyFirstRunDesc: {
    'zh-CN': '支持原生 MCP、本地 CLI 或 API 接入',
    'en-US': 'Connect via MCP window, local CLI, or API key',
    'ja-JP': 'MCP・ローカル CLI・API キーに対応',
  },
  emptyLeadHint: {
    'zh-CN': '发消息开始，{name} 将自动协调成员',
    'en-US': 'Send a message; {name} coordinates the team.',
    'ja-JP': '送信すると {name} がメンバーを調整します',
  },
  emptyPeerHint: {
    'zh-CN': '输入需求开始对话，使用 @ 提及成员或拖入文件引用',
    'en-US': 'Describe what you need, use @ to mention members, or drop files to reference.',
    'ja-JP': '要件を入力して開始。@ でメンバー指定、ドラッグでファイル参照',
  },
  emptyNoMatchesHint: {
    'zh-CN': '调整搜索关键词或筛选条件',
    'en-US': 'Try adjusting your search keywords or filters.',
    'ja-JP': '検索キーワードやフィルタ条件を調整してください',
  },
  emptyConnectButton: {
    'zh-CN': '接入第一个 Agent',
    'en-US': 'Connect first Agent',
    'ja-JP': 'エージェントを接続',
  },

  // ChatPane: room handoff card
  handoffFromRoom: {
    'zh-CN': '承接自「{name}」',
    'en-US': 'Handed off from "{name}"',
    'ja-JP': '「{name}」からの引き継ぎ',
  },
  handoffTaskCountSingle: {
    'zh-CN': '{count} 项任务',
    'en-US': '{count} task',
    'ja-JP': '{count} 件のタスク',
  },
  handoffTaskCountPlural: {
    'zh-CN': '{count} 项任务',
    'en-US': '{count} tasks',
    'ja-JP': '{count} 件のタスク',
  },
  handoffViewBrief: {
    'zh-CN': '查看完整交接简报（已自动注入全员上下文）',
    'en-US': 'View full handoff brief (injected into member context)',
    'ja-JP': '引き継ぎブリーフ全文を表示（全メンバーに共有済み）',
  },

  // ChatPane: model attribution badges
  modelActualTitle: {
    'zh-CN': '执行端回报的实际模型与强度',
    'en-US': 'Actual model & effort reported by runtime',
    'ja-JP': '実行環境から報告された実際のモデルと推論強度',
  },
  modelRequestTitle: {
    'zh-CN': '执行端未回报实际值，此处显示请求值',
    'en-US': 'Runtime did not report actual model; showing requested value',
    'ja-JP': '実際の値が未報告のためリクエスト値を表示',
  },
  modelRequestedBadge: {
    'zh-CN': '请求 · {model}',
    'en-US': 'Requested · {model}',
    'ja-JP': '指定 · {model}',
  },

  // ChatPane: scroll & composer banners
  scrollToTop: {
    'zh-CN': '回到顶部',
    'en-US': 'Scroll to top',
    'ja-JP': '一番上へ',
  },
  scrollToBottom: {
    'zh-CN': '回到底部',
    'en-US': 'Scroll to bottom',
    'ja-JP': '最新へ移動',
  },
  bannerRoomStopped: {
    'zh-CN': '房间已急停 · 发送消息仅保存备注，不会唤醒成员',
    'en-US': 'Emergency stopped · Messages save as notes without waking members',
    'ja-JP': '緊急停止中 · 送信はメモ保存のみでメンバーを起動しません',
  },
  bannerResumeRelay: {
    'zh-CN': '恢复接力',
    'en-US': 'Resume',
    'ja-JP': '再開',
  },
  bannerWorkerPendingGate: {
    'zh-CN': '{author} 有待拍板问题',
    'en-US': '{author} has a pending decision',
    'ja-JP': '{author} に意思決定待ちがあります',
  },
  bannerWorkerPendingGateExtra: {
    'zh-CN': '{author} 有待拍板问题（另有 {count} 项）',
    'en-US': '{author} has a pending decision (+{count} more)',
    'ja-JP': '{author} に意思決定待ち（他 {count} 件）',
  },
  bannerEscalating: {
    'zh-CN': '转交中…',
    'en-US': 'Escalating…',
    'ja-JP': '委譲中…',
  },
  bannerEscalateLead: {
    'zh-CN': '转给主控',
    'en-US': 'Escalate',
    'ja-JP': 'リードへ',
  },
  bannerViewSession: {
    'zh-CN': '查看会话',
    'en-US': 'View chat',
    'ja-JP': '会話を見る',
  },
  bannerVisibleGateSingle: {
    'zh-CN': '等待你拍板 · 点上方选项，或直接发消息答复',
    'en-US': 'Decision needed · Pick an option above or reply directly',
    'ja-JP': '意思決定待ち · 上の選択肢を選ぶか直接返信してください',
  },
  bannerVisibleGateSingleExtra: {
    'zh-CN': '等待你拍板 · 点上方选项，或直接发消息答复（另 {count} 项在子会话）',
    'en-US': 'Decision needed · Pick above or reply (+{count} in sub-session)',
    'ja-JP': '意思決定待ち · 上で選択または直接返信（サブに他 {count} 件）',
  },
  bannerVisibleGateMulti: {
    'zh-CN': '有 {count} 项待拍板 · 请在上方点选，或点卡片「回复」',
    'en-US': '{count} decisions pending · Pick above or click Reply on a card',
    'ja-JP': '{count} 件の意思決定待ち · 上で選択するか「返信」をクリック',
  },
  bannerVisibleGateMultiExtra: {
    'zh-CN': '有 {count} 项待拍板 · 请在上方点选，或点卡片「回复」（另 {extra} 项在子会话）',
    'en-US': '{count} decisions pending · Pick above or Reply (+{extra} in sub-session)',
    'ja-JP': '{count} 件の意思決定待ち · 上で選択または「返信」（サブに他 {extra} 件）',
  },
  bannerVisibleGateTooltipFallback: {
    'zh-CN': '请在上方卡片点选，或直接发消息答复',
    'en-US': 'Pick an option on the card above or reply directly',
    'ja-JP': '上のカードで選択するか直接返信してください',
  },
  bannerLocateCard: {
    'zh-CN': '定位卡片',
    'en-US': 'Jump to card',
    'ja-JP': 'カードへ',
  },
  bannerPausedNeedUser: {
    'zh-CN': '{name} 等待你的确认',
    'en-US': '{name} is waiting for your confirmation',
    'ja-JP': '{name} が確認を待っています',
  },
  bannerPausedTurnLimit: {
    'zh-CN': '已达回合上限 ({max})',
    'en-US': 'Turn limit reached ({max})',
    'ja-JP': 'ターン上限に到達 ({max})',
  },
  bannerPausedCircuitBroken: {
    'zh-CN': '连续异常已暂停',
    'en-US': 'Paused after repeated errors',
    'ja-JP': '連続エラーのため一時停止',
  },
  bannerPausedManual: {
    'zh-CN': '自动接力已暂停',
    'en-US': 'Auto-relay paused',
    'ja-JP': '自動リレー一時停止中',
  },
  reworkDraftPrompt: {
    'zh-CN': '{prefix}这版质量不够，请按高标准自查并打回返工：',
    'en-US': '{prefix}This version needs higher quality. Please self-review and rework: ',
    'ja-JP': '{prefix}この版は品質が不十分です。高基準で自己確認してやり直してください：',
  },
  bannerRework: {
    'zh-CN': '打回返工',
    'en-US': 'Send back',
    'ja-JP': '差し戻す',
  },
  bannerConfirmContinue: {
    'zh-CN': '确认继续',
    'en-US': 'Continue',
    'ja-JP': '続行',
  },
  bannerExtend10Turns: {
    'zh-CN': '继续 +10 轮',
    'en-US': '+10 turns',
    'ja-JP': '+10 ターン',
  },
  bannerOfflineNotListening: {
    'zh-CN': '{names} 未挂起监听',
    'en-US': '{names} not listening',
    'ja-JP': '{names} が未待機です',
  },
  bannerConnectPanel: {
    'zh-CN': '接入面板',
    'en-US': 'Connect',
    'ja-JP': '接続パネル',
  },
  bannerDismissOfflineAria: {
    'zh-CN': '关闭离线提醒',
    'en-US': 'Dismiss offline notice',
    'ja-JP': 'オフライン通知を閉じる',
  },

  // ChatPane: composer placeholders & mock drill
  composerPlaceholderReply: {
    'zh-CN': '写回复…',
    'en-US': 'Write a reply…',
    'ja-JP': '返信を入力…',
  },
  composerPlaceholderLead: {
    'zh-CN': '给 {name} 发消息…',
    'en-US': 'Message {name}…',
    'ja-JP': '{name} にメッセージを送信…',
  },
  composerPlaceholderPeer: {
    'zh-CN': '发消息，输入 @ 提及成员，可粘贴截图或拖入文件',
    'en-US': 'Message room, @ to mention, paste screenshot or drop files',
    'ja-JP': 'メッセージを入力、@ でメンション、画像貼付・ドロップ対応',
  },
  mockGuardrailAria: {
    'zh-CN': '触发护栏演练',
    'en-US': 'Trigger approval guardrail drill',
    'ja-JP': '承認ガードレール演習を実行',
  },
  mockGuardrailTitle: {
    'zh-CN': '护栏演练',
    'en-US': 'Guardrail drill',
    'ja-JP': 'ガードレール演習',
  },
  mockGuardrailMessage: {
    'zh-CN': '@{name} 请先检查模块并测试执行审批护栏 (deploy / force)',
    'en-US': '@{name} Please inspect the module and test the execution approval guardrail (deploy / force)',
    'ja-JP': '@{name} モジュールを確認し、実行承認ガードレールをテストしてください (deploy / force)',
  },

  // ChatPane: footer toolbar & hot-switch popover
  openWorkerSessionTitle: {
    'zh-CN': '打开 {name} 独立会话',
    'en-US': 'Open {name} session',
    'ja-JP': '{name} の個別セッションを開く',
  },
  providerCustomCli: {
    'zh-CN': '自定义 CLI',
    'en-US': 'Custom CLI',
    'ja-JP': 'カスタム CLI',
  },
  providerMcpExternal: {
    'zh-CN': '外部 MCP 窗口',
    'en-US': 'External MCP window',
    'ja-JP': '外部 MCP ウィンドウ',
  },
  hotSwitchEngineHeading: {
    'zh-CN': '{name} 引擎',
    'en-US': '{name} engine',
    'ja-JP': '{name} エンジン',
  },
  hotSwitchLockedBadge: {
    'zh-CN': '已固定',
    'en-US': 'Locked',
    'ja-JP': '固定',
  },
  hotSwitchRunningBadge: {
    'zh-CN': '运行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  hotSwitchConfigLead: {
    'zh-CN': '配置模型与参数…',
    'en-US': 'Model & options…',
    'ja-JP': 'モデルと詳細設定…',
  },
  hotSwitchConfigWorker: {
    'zh-CN': '更多引擎与模型配置…',
    'en-US': 'More engine settings…',
    'ja-JP': 'エンジン・モデル設定…',
  },
  hotSwitchHandoffRoom: {
    'zh-CN': '交接到新房间…',
    'en-US': 'Hand off to new room…',
    'ja-JP': '新しいルームへ引き継ぎ…',
  },

  // MessageComposer
  composerPlaceholderDefault: {
    'zh-CN': '写消息…',
    'en-US': 'Write a message…',
    'ja-JP': 'メッセージを入力…',
  },
  composerDropFileRef: {
    'zh-CN': '松手引用 {name} 到对话',
    'en-US': 'Drop to reference {name}',
    'ja-JP': 'ドロップして {name} を参照',
  },
  composerFilePathFallback: {
    'zh-CN': '文件路径',
    'en-US': 'file path',
    'ja-JP': 'ファイルパス',
  },
  composerDropExternalOverlay: {
    'zh-CN': '松开以添加图片或文件',
    'en-US': 'Drop to attach images or files',
    'ja-JP': 'ドロップして画像・ファイルを添付',
  },
  composerMentionListboxAria: {
    'zh-CN': '提及成员',
    'en-US': 'Mention member',
    'ja-JP': 'メンバーをメンション',
  },
  composerCancelReplyAria: {
    'zh-CN': '取消指定回复',
    'en-US': 'Cancel reply',
    'ja-JP': '返信をキャンセル',
  },
  composerRemoveAttachmentAria: {
    'zh-CN': '移除 {name}',
    'en-US': 'Remove {name}',
    'ja-JP': '{name} を削除',
  },
  composerProcessingAttachments: {
    'zh-CN': '处理附件…',
    'en-US': 'Processing…',
    'ja-JP': '添付を処理中…',
  },
  composerTextareaAria: {
    'zh-CN': '消息',
    'en-US': 'Message',
    'ja-JP': 'メッセージ',
  },
  composerDropWorkspacePlaceholder: {
    'zh-CN': '松开以引用文件路径…',
    'en-US': 'Drop to reference file path…',
    'ja-JP': 'ドロップしてファイルパスを参照…',
  },
  composerDropExternalPlaceholder: {
    'zh-CN': '松开以添加文件或文件夹…',
    'en-US': 'Drop to attach files or folders…',
    'ja-JP': 'ドロップしてファイル・フォルダを添付…',
  },
  composerAgentSettings: { 'zh-CN': '成员设置', 'en-US': 'Agent settings', 'ja-JP': 'メンバー設定' },
  composerAdd: { 'zh-CN': '添加', 'en-US': 'Add', 'ja-JP': '追加' },
  composerAttachAria: {
    'zh-CN': '添加文件或文件夹',
    'en-US': 'Add files or folders',
    'ja-JP': 'ファイル・フォルダを追加',
  },
  composerAttachTitle: {
    'zh-CN': '添加文件或文件夹（支持粘贴截图 / 直接拖拽）',
    'en-US': 'Add files or folders (paste screenshot or drag & drop)',
    'ja-JP': 'ファイル・フォルダを追加（スクショ貼付・ドラッグ対応）',
  },
  composerFolderLabel: {
    'zh-CN': '文件夹',
    'en-US': 'Folder',
    'ja-JP': 'フォルダ',
  },
  composerMentionButtonAria: {
    'zh-CN': '提及 Agent',
    'en-US': 'Mention agent',
    'ja-JP': 'エージェントをメンション',
  },
  composerMentionButtonTitle: {
    'zh-CN': '提及成员 (@)',
    'en-US': 'Mention member (@)',
    'ja-JP': 'メンバーをメンション (@)',
  },
  composerSendingAria: {
    'zh-CN': '发送中',
    'en-US': 'Sending',
    'ja-JP': '送信中',
  },
  composerSendAria: {
    'zh-CN': '发送消息',
    'en-US': 'Send message',
    'ja-JP': 'メッセージを送信',
  },
  composerSendShortcutTitle: {
    'zh-CN': '发送 ({shortcut})',
    'en-US': 'Send ({shortcut})',
    'ja-JP': '送信 ({shortcut})',
  },

  // SubagentDrawer
  drawerBackToMainline: {
    'zh-CN': '返回主线 (Esc)',
    'en-US': 'Back to mainline (Esc)',
    'ja-JP': 'メインラインに戻る (Esc)',
  },
  drawerSubtaskTitle: {
    'zh-CN': '子任务协作',
    'en-US': 'Sub-task activity',
    'ja-JP': 'サブタスク連携',
  },
  drawerScopeCurrent: {
    'zh-CN': '本次',
    'en-US': 'Current',
    'ja-JP': '今回',
  },
  drawerCloseAria: {
    'zh-CN': '关闭子会话',
    'en-US': 'Close sub-session',
    'ja-JP': 'サブセッションを閉じる',
  },
  drawerAllMembers: {
    'zh-CN': '全部成员',
    'en-US': 'All members',
    'ja-JP': '全メンバー',
  },
  drawerEmptyTitle: {
    'zh-CN': '暂无记录',
    'en-US': 'No messages yet',
    'ja-JP': '履歴がありません',
  },
  drawerEmptyWorkerHint: {
    'zh-CN': '暂无对话记录，直接发消息将自动 @{name}',
    'en-US': 'No messages yet. Sending here will automatically @{name}.',
    'ja-JP': '履歴がありません。送信すると自動的に @{name} にメンションされます',
  },
  drawerDispatchBadge: {
    'zh-CN': '派工',
    'en-US': 'Dispatch',
    'ja-JP': '割当',
  },
  drawerReplyPlaceholder: {
    'zh-CN': '向 @{name} 发送消息…',
    'en-US': 'Message @{name}…',
    'ja-JP': '@{name} にメッセージを送信…',
  },
  drawerSendToWorkerAria: {
    'zh-CN': '发送给 {name}',
    'en-US': 'Send to {name}',
    'ja-JP': '{name} に送信',
  },
  drawerWorkerDialogAria: {
    'zh-CN': '{name} 子会话',
    'en-US': '{name} sub-session',
    'ja-JP': '{name} サブセッション',
  },
  drawerDialogAriaFallback: {
    'zh-CN': '子任务协作记录',
    'en-US': 'Sub-task activity log',
    'ja-JP': 'サブタスク連携履歴',
  },

  // MessageMedia
  mediaPreviewUnavailable: {
    'zh-CN': '无法预览',
    'en-US': 'Preview unavailable',
    'ja-JP': 'プレビュー不可',
  },
  mediaRevealInFinder: {
    'zh-CN': '在 Finder 中显示',
    'en-US': 'Reveal in Finder',
    'ja-JP': 'Finder で表示',
  },
  mediaRevealInFinderName: {
    'zh-CN': '在 Finder 中显示 {name}',
    'en-US': 'Reveal {name} in Finder',
    'ja-JP': 'Finder で {name} を表示',
  },
  mediaZoomPreview: {
    'zh-CN': '放大预览',
    'en-US': 'Zoom preview',
    'ja-JP': '拡大プレビュー',
  },
  mediaZoomPreviewName: {
    'zh-CN': '放大预览 {name}',
    'en-US': 'Zoom preview {name}',
    'ja-JP': '{name} を拡大プレビュー',
  },
  mediaZoomPreviewNameMeta: {
    'zh-CN': '放大预览 {name} ({meta})',
    'en-US': 'Zoom preview {name} ({meta})',
    'ja-JP': '{name} を拡大プレビュー ({meta})',
  },
  mediaClickToZoom: {
    'zh-CN': '{name} · 点击放大',
    'en-US': '{name} · Click to zoom',
    'ja-JP': '{name} · クリックで拡大',
  },
  mediaClickToZoomMeta: {
    'zh-CN': '{name} ({meta}) · 点击放大',
    'en-US': '{name} ({meta}) · Click to zoom',
    'ja-JP': '{name} ({meta}) · クリックで拡大',
  },
  mediaOriginalMeta: {
    'zh-CN': '原图 {meta}',
    'en-US': 'Original {meta}',
    'ja-JP': '元画像 {meta}',
  },
  mediaPreviewFileName: {
    'zh-CN': '预览 {name}',
    'en-US': 'Preview {name}',
    'ja-JP': '{name} をプレビュー',
  },
  mediaOpenDefaultApp: {
    'zh-CN': '用默认应用打开',
    'en-US': 'Open with default app',
    'ja-JP': 'デフォルトアプリで開く',
  },
  mediaOpenFileNameAria: {
    'zh-CN': '打开 {name}',
    'en-US': 'Open {name}',
    'ja-JP': '{name} を開く',
  },
  mediaCopyPath: {
    'zh-CN': '复制路径',
    'en-US': 'Copy path',
    'ja-JP': 'パスをコピー',
  },
  mediaOpenFolder: {
    'zh-CN': '打开目录',
    'en-US': 'Show folder',
    'ja-JP': 'フォルダを開く',
  },
  mediaClosePreviewAria: {
    'zh-CN': '关闭预览',
    'en-US': 'Close preview',
    'ja-JP': 'プレビューを閉じる',
  },

  // DecisionGateCard, StepsPlanCard, DeliverableCard
  gateRejected: {
    'zh-CN': '已打回返工',
    'en-US': 'Returned for rework',
    'ja-JP': '差し戻し済み',
  },
  gateDecided: {
    'zh-CN': '已拍板：{label}',
    'en-US': 'Decided: {label}',
    'ja-JP': '決定済み: {label}',
  },
  gateAnsweredFallback: {
    'zh-CN': '已答复',
    'en-US': 'Answered',
    'ja-JP': '回答済み',
  },
  gatePendingBadge: {
    'zh-CN': '待你拍板',
    'en-US': 'Decision needed',
    'ja-JP': '意思決定待ち',
  },
  gateMultiSelect: {
    'zh-CN': '可多选',
    'en-US': 'Multi-select',
    'ja-JP': '複数選択可',
  },
  gateRecommended: {
    'zh-CN': '推荐',
    'en-US': 'Recommended',
    'ja-JP': '推奨',
  },
  gateOtherAria: {
    'zh-CN': '其他（自定义输入）',
    'en-US': 'Other (custom input)',
    'ja-JP': 'その他（自由入力）',
  },
  gateOther: {
    'zh-CN': '其他',
    'en-US': 'Other',
    'ja-JP': 'その他',
  },
  gateOtherPlaceholder: {
    'zh-CN': '输入你自己的想法、补充要求或打回理由…',
    'en-US': 'Enter your idea, extra requirements, or rework reason…',
    'ja-JP': 'アイデア、追加要件、差し戻し理由を入力…',
  },
  gateOtherHint: {
    'zh-CN': '自己输入想法或补充要求',
    'en-US': 'Write your own note or instructions',
    'ja-JP': '自分の考えや追加要件を入力',
  },
  gateEscalateLeadTitle: {
    'zh-CN': '将此问题转给主控 @{name} 拍板（主控离线时自动留待上线处理）',
    'en-US': 'Escalate to Lead @{name} for decision (queued if offline)',
    'ja-JP': 'リード @{name} に意思決定を委譲（オフライン時は復帰後に処理）',
  },
  gateEscalateLead: {
    'zh-CN': '转给主控 @{name}',
    'en-US': 'To Lead @{name}',
    'ja-JP': 'リード @{name} へ',
  },
  gateRejectButton: {
    'zh-CN': '打回重做',
    'en-US': 'Send back',
    'ja-JP': '差し戻す',
  },
  gateSubmitting: {
    'zh-CN': '提交中…',
    'en-US': 'Submitting…',
    'ja-JP': '送信中…',
  },
  gateLockedStopped: {
    'zh-CN': '急停中已锁定',
    'en-US': 'Locked (stopped)',
    'ja-JP': '緊急停止中',
  },
  gateConfirmSubmit: {
    'zh-CN': '确认提交',
    'en-US': 'Confirm',
    'ja-JP': '確定',
  },
  planElapsedDone: {
    'zh-CN': '耗时 {elapsed}',
    'en-US': 'Took {elapsed}',
    'ja-JP': '所要 {elapsed}',
  },
  planElapsedMoment: {
    'zh-CN': '片刻',
    'en-US': 'a moment',
    'ja-JP': 'わずか',
  },
  planRunning: {
    'zh-CN': '执行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  planRunningElapsed: {
    'zh-CN': '执行中 {elapsed}',
    'en-US': 'Running {elapsed}',
    'ja-JP': '実行中 {elapsed}',
  },
  planStepCountSingle: {
    'zh-CN': '{done}/{total} 步',
    'en-US': '{done}/{total} step',
    'ja-JP': '{done}/{total} ステップ',
  },
  planStepsCount: {
    'zh-CN': '{done}/{total} 步',
    'en-US': '{done}/{total} steps',
    'ja-JP': '{done}/{total} ステップ',
  },
  deliverableHeading: {
    'zh-CN': '交付物',
    'en-US': 'Deliverable',
    'ja-JP': '成果物',
  },
  deliverableCollapseFiles: {
    'zh-CN': '收起文件列表',
    'en-US': 'Collapse file list',
    'ja-JP': 'ファイル一覧を折りたたむ',
  },
  deliverableExpandFilesSingle: {
    'zh-CN': '展开其余 {count} 个文件',
    'en-US': 'Show {count} more file',
    'ja-JP': '残り {count} ファイルを表示',
  },
  deliverableExpandFilesPlural: {
    'zh-CN': '展开其余 {count} 个文件',
    'en-US': 'Show {count} more files',
    'ja-JP': '残り {count} ファイルを表示',
  },
  deliverableNotice: {
    'zh-CN': '注意',
    'en-US': 'Note',
    'ja-JP': '注意',
  },

  // DelegationRunCard & LiveDelegationCard
  delegationRecordCountSingle: {
    'zh-CN': '{count} 条记录',
    'en-US': '{count} entry',
    'ja-JP': '{count} 件',
  },
  delegationRecordCountPlural: {
    'zh-CN': '{count} 条记录',
    'en-US': '{count} entries',
    'ja-JP': '{count} 件',
  },
  delegationMembersCollab: {
    'zh-CN': '{count} 位成员协作',
    'en-US': '{count} members collaborated',
    'ja-JP': '{count} 名のメンバーが連携',
  },
  delegationFullLog: {
    'zh-CN': '完整记录',
    'en-US': 'Full log',
    'ja-JP': '全履歴',
  },
  liveWorkerRunning: {
    'zh-CN': '{name} 执行中',
    'en-US': '{name} running',
    'ja-JP': '{name} 実行中',
  },
  liveWorkersParallel: {
    'zh-CN': '{count} 位成员并行执行中',
    'en-US': '{count} members running in parallel',
    'ja-JP': '{count} 名のメンバーが並列実行中',
  },
  liveClickToViewSubsession: {
    'zh-CN': '点击查看实时子会话',
    'en-US': 'Click to view live sub-session',
    'ja-JP': 'クリックでリアルタイム表示',
  },
  liveCallingToolShort: {
    'zh-CN': '调用 {tool}',
    'en-US': 'Calling {tool}',
    'ja-JP': '{tool} を呼び出し中',
  },
  viewAgentLiveOutputAria: {
    'zh-CN': '查看 {name} 实时输出',
    'en-US': 'View live output for {name}',
    'ja-JP': '{name} のリアルタイム出力を表示',
  },

  // Native GUI takeover banner & mirrored message badge
  bannerNativeTakeoverWatching: {
    'zh-CN': '主控已在 {app} 中接管 · 实时镜像中',
    'en-US': 'Lead active in {app} · mirroring live',
    'ja-JP': '主担当は {app} で稼働中 · 自動同期中',
  },
  bannerNativeTakeoverWatchingCount: {
    'zh-CN': '主控已在 {app} 中接管 · 已同步 {count} 条',
    'en-US': 'Lead active in {app} · {count} synced',
    'ja-JP': '主担当は {app} で稼働中 · {count} 件同期済み',
  },
  bannerNativeTakeoverWaiting: {
    'zh-CN': '已在 {app} 中打开 · 等待关联会话以开始镜像',
    'en-US': 'Opened in {app} · waiting for session to mirror',
    'ja-JP': '{app} で起動中 · 同期するセッション待機中',
  },
  bannerNativeTakeoverWaitingTooltip: {
    'zh-CN': '在 {app} 发起对话或粘贴已复制的引导词后，将自动关联并实时同步对话',
    'en-US': 'Start chatting in {app} or paste the copied prompt to bind and mirror turns automatically',
    'ja-JP': '{app} で対話を開始するかコピー済みプロンプトを貼り付けると自動同期が始まります',
  },
  bannerNativeTakeoverFocus: {
    'zh-CN': '切回 {app}',
    'en-US': 'Focus {app}',
    'ja-JP': '{app} へ移動',
  },
  bannerNativeTakeoverRelease: {
    'zh-CN': '收回 Ukihashi',
    'en-US': 'Take back',
    'ja-JP': '戻す',
  },
  bannerNativeTakeoverSyncAria: {
    'zh-CN': '立即同步原生对话',
    'en-US': 'Sync native transcript now',
    'ja-JP': 'ネイティブ履歴を今すぐ同期',
  },
  takeoverDockTitle: {
    'zh-CN': '已在 {app} 中对话',
    'en-US': 'Chatting in {app}',
    'ja-JP': '{app} で対話中',
  },
  takeoverDockStatusLive: {
    'zh-CN': '实时镜像中',
    'en-US': 'Mirroring live',
    'ja-JP': '自動同期中',
  },
  takeoverDockStatusCount: {
    'zh-CN': '已同步 {count} 条',
    'en-US': '{count} synced',
    'ja-JP': '{count} 件同期',
  },
  takeoverDockStatusWaiting: {
    'zh-CN': '等待关联会话',
    'en-US': 'Waiting for session',
    'ja-JP': 'セッション待機中',
  },
  takeoverDockStatusPaused: {
    'zh-CN': '自动镜像已关闭',
    'en-US': 'Mirroring off',
    'ja-JP': '自動同期オフ',
  },
  takeoverDockSubtitleLive: {
    'zh-CN': '原生窗口的新消息会自动镜像到此时间线',
    'en-US': 'New turns in the native window mirror here automatically',
    'ja-JP': 'ネイティブ画面の新しいやり取りを自動同期中',
  },
  takeoverDockSubtitlePaused: {
    'zh-CN': '已暂停自动镜像，仅显示主动发送的消息',
    'en-US': 'Mirroring off; showing explicit CLI/MCP messages',
    'ja-JP': '自動同期オフ（明示的な送信のみ表示）',
  },
  takeoverDockSubtitleWaiting: {
    'zh-CN': '在 {app} 粘贴引导词或发起对话后自动关联同步',
    'en-US': 'Paste the link prompt or start chatting in {app} to bind & mirror',
    'ja-JP': '{app} でプロンプトを貼り付けるか対話を始めると自動同期されます',
  },
  takeoverDockCopyPrompt: {
    'zh-CN': '复制引导词',
    'en-US': 'Copy prompt',
    'ja-JP': 'プロンプトをコピー',
  },
  takeoverDockCopied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済み',
  },
  takeoverDockSessionCopyTitle: {
    'zh-CN': '已绑定会话 {id}（点击复制，可在原生应用 Cmd+K 搜索定位）',
    'en-US': 'Bound session {id} (click to copy for quick search)',
    'ja-JP': '接続済みセッション {id}（クリックでコピー）',
  },
  takeoverDockReleasing: {
    'zh-CN': '收回中…',
    'en-US': 'Returning…',
    'ja-JP': '切替中…',
  },
  mirroredFromNativeBadge: {
    'zh-CN': '来自 {app}',
    'en-US': 'via {app}',
    'ja-JP': '{app} から同期',
  },
  composerPlaceholderNativeTakeover: {
    'zh-CN': '主控在 {app} 对话中 · 收回后可在此输入',
    'en-US': 'Lead active in {app} · Take back to reply here',
    'ja-JP': '主担当は {app} で対話中 · 戻すと入力可能',
  },
  nativeAttentionQuestionTitle: {
    'zh-CN': '{agent} 正在 {app} 等待你做选择',
    'en-US': '{agent} is waiting for your choice in {app}',
    'ja-JP': '{agent} が {app} で選択を待っています',
  },
  nativeAttentionPermissionTitle: {
    'zh-CN': '{agent} 正在 {app} 等待权限确认',
    'en-US': '{agent} is waiting for permission approval in {app}',
    'ja-JP': '{agent} が {app} で権限の承認を待っています',
  },
  nativeAttentionPermissionUncertainTitle: {
    'zh-CN': '{agent} 可能正在 {app} 等待权限确认（或命令执行中）',
    'en-US': '{agent} may be waiting for permission in {app} (or running a command)',
    'ja-JP': '{agent} は {app} で権限確認待ち（またはコマンド実行中）の可能性があります',
  },
  nativeAttentionFocusChoice: {
    'zh-CN': '切到 {app} 选择',
    'en-US': 'Switch to {app}',
    'ja-JP': '{app} で選択',
  },
  nativeAttentionFocusApprove: {
    'zh-CN': '切到 {app} 确认',
    'en-US': 'Approve in {app}',
    'ja-JP': '{app} で承認',
  },
  nativeAttentionDismissAria: {
    'zh-CN': '忽略此等待提示',
    'en-US': 'Dismiss attention alert',
    'ja-JP': 'この通知を閉じる',
  },
  nativeAttentionAutoModeTip: {
    'zh-CN': '{app} 开启自动授权可减少中途确认',
    'en-US': 'Auto / Turbo mode in {app} reduces mid-run prompts',
    'ja-JP': '{app} の自動承認モードで途中の確認を減らせます',
  },
  presenceListeningLabel: {
    'zh-CN': '后台挂载监听中',
    'en-US': 'Listening in background',
    'ja-JP': 'バックグラウンド待機中',
  },
  presenceWorkingLabel: {
    'zh-CN': '正在工作中',
    'en-US': 'Working',
    'ja-JP': '作業中',
  },
  presenceThinkingLabel: {
    'zh-CN': '思考中',
    'en-US': 'Thinking',
    'ja-JP': '思考中',
  },
  presenceWaitingChoiceLabel: {
    'zh-CN': '等待选择',
    'en-US': 'Awaiting choice',
    'ja-JP': '選択待ち',
  },
  presenceWaitingPermissionLabel: {
    'zh-CN': '等待权限',
    'en-US': 'Awaiting permission',
    'ja-JP': '権限待ち',
  },
  presenceListeningTooltip: {
    'zh-CN': '{agent} 已完成当前回合，正在后台挂载监听新消息（发送消息或有队员回报时自动唤醒）',
    'en-US': '{agent} finished its turn and is holding a background wait listener for new messages',
    'ja-JP': '{agent} はターンを完了し、新しいメッセージをバックグラウンド待機中です',
  },

  // ChatScrollRail
  scrollRailNavAria: {
    'zh-CN': '对话回合导航',
    'en-US': 'Conversation turns',
    'ja-JP': '会話ターン移動',
  },
  scrollRailTurnAria: {
    'zh-CN': '跳转到第 {index} 条：{author}',
    'en-US': 'Jump to turn {index}: {author}',
    'ja-JP': '{index} 件目へ移動: {author}',
  },
  scrollRailEarlierHint: {
    'zh-CN': '顶部还有更早消息',
    'en-US': 'Earlier messages above',
    'ja-JP': '上部に過去のメッセージあり',
  },
  scrollRailYou: {
    'zh-CN': '我',
    'en-US': 'You',
    'ja-JP': '自分',
  },

  // ChatPane pagination, search, delegation pill & approval collapse
  loadEarlierMessages: {
    'zh-CN': '加载更早消息',
    'en-US': 'Load earlier messages',
    'ja-JP': '過去のメッセージを読み込む',
  },
  loadingEarlierMessages: {
    'zh-CN': '加载中…',
    'en-US': 'Loading…',
    'ja-JP': '読み込み中…',
  },
  loadEarlierMessagesCount: {
    'zh-CN': '加载更早消息（共 {total} 条）',
    'en-US': 'Load earlier messages ({total} total)',
    'ja-JP': '過去のメッセージを読み込む（全 {total} 件）',
  },
  searchRemoteLoading: {
    'zh-CN': '搜索历史中…',
    'en-US': 'Searching history…',
    'ja-JP': '履歴を検索中…',
  },
  delegationPillSingle: {
    'zh-CN': '{count} 位成员已完成 · 查看子会话',
    'en-US': '{count} member finished · View sub-session',
    'ja-JP': '{count} 名が完了 · サブセッションを見る',
  },
  delegationPillPlural: {
    'zh-CN': '{count} 位成员已完成 · 查看子会话',
    'en-US': '{count} members finished · View sub-session',
    'ja-JP': '{count} 名が完了 · サブセッションを見る',
  },
  approvalSettledApproved: {
    'zh-CN': '已批准 {name} 执行',
    'en-US': 'Approved for {name}',
    'ja-JP': '{name} の実行を承認しました',
  },
  approvalSettledRejected: {
    'zh-CN': '已拒绝 {name} 请求',
    'en-US': 'Rejected for {name}',
    'ja-JP': '{name} の要求を却下しました',
  },

  // Composer ergonomics & NativeAccessPicker hints
  voiceErrorDismissAria: {
    'zh-CN': '关闭语音错误',
    'en-US': 'Dismiss dictation error',
    'ja-JP': '音声入力エラーを閉じる',
  },
  composerMentionLeadBadge: {
    'zh-CN': '主控',
    'en-US': 'Lead',
    'ja-JP': 'リード',
  },
  composerPreviewAttachmentAria: {
    'zh-CN': '预览 {name}',
    'en-US': 'Preview {name}',
    'ja-JP': '{name} をプレビュー',
  },
  nativeAccessHintManual: {
    'zh-CN': '敏感操作前逐项询问',
    'en-US': 'Ask before sensitive actions',
    'ja-JP': '重要操作の前に確認',
  },
  nativeAccessHintAuto: {
    'zh-CN': '自动放行常规操作',
    'en-US': 'Auto-approve routine actions',
    'ja-JP': '通常操作を自動承認',
  },
  nativeAccessHintDontAsk: {
    'zh-CN': '需要审批时直接拒绝',
    'en-US': 'Deny actions needing approval',
    'ja-JP': '承認が必要な操作を拒否',
  },
  nativeAccessHintReadOnly: {
    'zh-CN': '仅读取文件，不修改',
    'en-US': 'Read files only, no edits',
    'ja-JP': '読み取りのみ・変更なし',
  },
  nativeAccessHintWorkspaceWrite: {
    'zh-CN': '仅允许写入当前项目',
    'en-US': 'Write inside project only',
    'ja-JP': 'プロジェクト内のみ書込可',
  },
  nativeAccessHintDangerFullAccess: {
    'zh-CN': '允许无确认访问系统与网络',
    'en-US': 'Unrestricted files, shell & net',
    'ja-JP': '確認なしで全操作を許可',
  },
  nativeAccessHintPlan: {
    'zh-CN': '仅规划方案，不执行修改',
    'en-US': 'Plan only without edits',
    'ja-JP': '計画のみ・変更しない',
  },
  nativeAccessHintAcceptEdits: {
    'zh-CN': '自动接受文件编辑',
    'en-US': 'Auto-accept file edits',
    'ja-JP': 'ファイル編集を自動承認',
  },
  nativeAccessHintBypassPermissions: {
    'zh-CN': '跳过全部权限确认',
    'en-US': 'Skip all permission prompts',
    'ja-JP': '全権限確認をスキップ',
  },
  nativeAccessHintSandbox: {
    'zh-CN': '在受限沙箱内运行',
    'en-US': 'Run inside sandbox',
    'ja-JP': 'サンドボックス内で実行',
  },
  nativeAccessHintTurbo: {
    'zh-CN': '跳过审批直接执行',
    'en-US': 'Execute without approval',
    'ja-JP': '承認なしで直接実行',
  },

  // LiveAgentRows lifecycle pills & output toggles
  liveLifecycleInputting: {
    'zh-CN': '输入中',
    'en-US': 'Preparing',
    'ja-JP': '入力中',
  },
  liveLifecycleRunning: {
    'zh-CN': '执行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  liveLifecycleWaitingApproval: {
    'zh-CN': '待审批',
    'en-US': 'Needs approval',
    'ja-JP': '承認待ち',
  },
  liveLifecycleDone: {
    'zh-CN': '已完成',
    'en-US': 'Done',
    'ja-JP': '完了',
  },
  liveLifecycleFailed: {
    'zh-CN': '失败',
    'en-US': 'Failed',
    'ja-JP': '失敗',
  },
  liveOutputExpandAria: {
    'zh-CN': '展开 {name} 输出',
    'en-US': 'Expand {name} output',
    'ja-JP': '{name} の出力を展開',
  },
  liveOutputCollapseAria: {
    'zh-CN': '收起 {name} 输出',
    'en-US': 'Collapse {name} output',
    'ja-JP': '{name} の出力を折りたたむ',
  },
});
