import { defineMessages } from '../../../shared/i18n';

export const tasksMessages = defineMessages({
  // Task statuses & badges
  statusTodo: {
    'zh-CN': '待办',
    'en-US': 'To do',
    'ja-JP': '未着手',
  },
  statusQueued: {
    'zh-CN': '等待领取',
    'en-US': 'Queued',
    'ja-JP': '受取待ち',
  },
  statusQueuedShort: {
    'zh-CN': '待领取',
    'en-US': 'Queued',
    'ja-JP': '受取待ち',
  },
  statusInProgress: {
    'zh-CN': '进行中',
    'en-US': 'In progress',
    'ja-JP': '進行中',
  },
  statusRunning: {
    'zh-CN': '执行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  statusBlocked: {
    'zh-CN': '阻塞',
    'en-US': 'Blocked',
    'ja-JP': 'ブロック',
  },
  statusReview: {
    'zh-CN': '待验收',
    'en-US': 'Review',
    'ja-JP': '確認待ち',
  },
  statusDone: {
    'zh-CN': '已完成',
    'en-US': 'Done',
    'ja-JP': '完了',
  },
  queuedCount: {
    'zh-CN': '待领取 {count}',
    'en-US': '{count} queued',
    'ja-JP': '受取待ち {count}',
  },

  // Relative time
  relativeJustNow: {
    'zh-CN': '刚刚',
    'en-US': 'Just now',
    'ja-JP': 'たった今',
  },
  relativeYesterday: {
    'zh-CN': '昨天',
    'en-US': 'Yesterday',
    'ja-JP': '昨日',
  },

  // Shared actions & labels
  operationFailed: {
    'zh-CN': '操作失败',
    'en-US': 'Operation failed',
    'ja-JP': '操作に失敗しました',
  },
  newTask: {
    'zh-CN': '新建任务',
    'en-US': 'New task',
    'ja-JP': '新規タスク',
  },
  createTask: {
    'zh-CN': '创建任务',
    'en-US': 'Create task',
    'ja-JP': 'タスクを作成',
  },
  create: {
    'zh-CN': '创建',
    'en-US': 'Create',
    'ja-JP': '作成',
  },
  createOnly: {
    'zh-CN': '仅创建',
    'en-US': 'Create only',
    'ja-JP': '作成のみ',
  },
  createAndDispatch: {
    'zh-CN': '创建并派发',
    'en-US': 'Create & dispatch',
    'ja-JP': '作成して依頼',
  },
  add: {
    'zh-CN': '添加',
    'en-US': 'Add',
    'ja-JP': '追加',
  },
  cancel: {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  delete: {
    'zh-CN': '删除',
    'en-US': 'Delete',
    'ja-JP': '削除',
  },
  confirmDelete: {
    'zh-CN': '确认删除',
    'en-US': 'Confirm delete',
    'ja-JP': '削除を確定',
  },
  closeAria: {
    'zh-CN': '关闭',
    'en-US': 'Close',
    'ja-JP': '閉じる',
  },
  clearSearchAria: {
    'zh-CN': '清空搜索词',
    'en-US': 'Clear search',
    'ja-JP': '検索をクリア',
  },
  clearFilters: {
    'zh-CN': '清除筛选',
    'en-US': 'Clear filters',
    'ja-JP': '絞り込み解除',
  },
  unassigned: {
    'zh-CN': '未指派',
    'en-US': 'Unassigned',
    'ja-JP': '未割当',
  },
  leaveUnassigned: {
    'zh-CN': '暂不指派',
    'en-US': 'Leave unassigned',
    'ja-JP': '今は未割当',
  },
  connect: {
    'zh-CN': '接入',
    'en-US': 'Connect',
    'ja-JP': '接続',
  },
  reconnect: {
    'zh-CN': '恢复接入',
    'en-US': 'Reconnect',
    'ja-JP': '再接続',
  },
  copyConnect: {
    'zh-CN': '复制接入',
    'en-US': 'Copy join',
    'ja-JP': '接続コピー',
  },
  copyConnectPromptTitle: {
    'zh-CN': '复制 {name} 的接入指令',
    'en-US': 'Copy connect prompt for {name}',
    'ja-JP': '{name} の接続プロンプトをコピー',
  },
  dispatch: {
    'zh-CN': '派发',
    'en-US': 'Dispatch',
    'ja-JP': '依頼',
  },
  dispatchToTitle: {
    'zh-CN': '派发给 @{name}',
    'en-US': 'Dispatch to @{name}',
    'ja-JP': '@{name} に依頼',
  },
  dispatchNowTo: {
    'zh-CN': '立即派发给 @{name}',
    'en-US': 'Dispatch to @{name}',
    'ja-JP': '@{name} に今すぐ依頼',
  },
  remindAgent: {
    'zh-CN': '重新提醒 @{name}',
    'en-US': 'Nudge @{name} again',
    'ja-JP': '@{name} に再通知',
  },
  viewDiff: {
    'zh-CN': '查看 Diff',
    'en-US': 'View diff',
    'ja-JP': 'Diff を表示',
  },
  viewBranchDiffTitle: {
    'zh-CN': '查看 {branch} 的 Diff',
    'en-US': 'View diff for {branch}',
    'ja-JP': '{branch} の Diff を表示',
  },
  viewAgentBranchDiffTitle: {
    'zh-CN': '查看 {name} 的分支 Diff',
    'en-US': 'View branch diff for {name}',
    'ja-JP': '{name} のブランチ Diff を表示',
  },
  viewChangedFilesTitleOne: {
    'zh-CN': '查看 {name} 的 {count} 个改动文件',
    'en-US': 'View {count} changed file by {name}',
    'ja-JP': '{name} の変更ファイル {count} 件を表示',
  },
  viewChangedFilesTitleMany: {
    'zh-CN': '查看 {name} 的 {count} 个改动文件',
    'en-US': 'View {count} changed files by {name}',
    'ja-JP': '{name} の変更ファイル {count} 件を表示',
  },
  fileCountOne: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} file',
    'ja-JP': '{count} ファイル',
  },
  fileCountMany: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} files',
    'ja-JP': '{count} ファイル',
  },
  switchStatusTitle: {
    'zh-CN': '切换状态',
    'en-US': 'Change status',
    'ja-JP': 'ステータスを変更',
  },
  statusClickToChangeTitle: {
    'zh-CN': '状态：{status}（点击切换）',
    'en-US': 'Status: {status} (click to change)',
    'ja-JP': 'ステータス: {status}（クリックで変更）',
  },
  statusLabel: {
    'zh-CN': '状态',
    'en-US': 'Status',
    'ja-JP': 'ステータス',
  },
  assigneeLabel: {
    'zh-CN': '负责人',
    'en-US': 'Assignee',
    'ja-JP': '担当者',
  },
  assigneeColon: {
    'zh-CN': '负责人:',
    'en-US': 'Assignee:',
    'ja-JP': '担当:',
  },
  assignTo: {
    'zh-CN': '指派给',
    'en-US': 'Assign to',
    'ja-JP': '担当者',
  },

  // TaskBoard toolbar & views
  boardAria: {
    'zh-CN': '任务看板',
    'en-US': 'Task board',
    'ja-JP': 'タスクボード',
  },
  boardSearchPlaceholder: {
    'zh-CN': '筛选任务或编号…',
    'en-US': 'Filter tasks or ID…',
    'ja-JP': 'タスク・ID を絞り込み…',
  },
  allMembers: {
    'zh-CN': '全部成员',
    'en-US': 'All members',
    'ja-JP': '全メンバー',
  },
  filterByMemberAria: {
    'zh-CN': '按成员筛选',
    'en-US': 'Filter by member',
    'ja-JP': 'メンバーで絞り込み',
  },
  matchedCount: {
    'zh-CN': '匹配 {matched}/{total}',
    'en-US': '{matched}/{total} matched',
    'ja-JP': '{matched}/{total} 件一致',
  },
  viewSwitchAria: {
    'zh-CN': '任务视图切换',
    'en-US': 'Switch task view',
    'ja-JP': 'タスク表示切替',
  },
  listViewTitle: {
    'zh-CN': '分组列表视图',
    'en-US': 'Grouped list view',
    'ja-JP': 'グループリスト表示',
  },
  listView: {
    'zh-CN': '列表',
    'en-US': 'List',
    'ja-JP': 'リスト',
  },
  boardViewTitle: {
    'zh-CN': '看板视图',
    'en-US': 'Board view',
    'ja-JP': 'ボード表示',
  },
  boardView: {
    'zh-CN': '看板',
    'en-US': 'Board',
    'ja-JP': 'ボード',
  },

  // TaskBoard quick-add & empty states
  quickAddStageTitle: {
    'zh-CN': '在「{stage}」快速新建',
    'en-US': 'Quick add in "{stage}"',
    'ja-JP': '「{stage}」にクイック追加',
  },
  quickAddColumnTitle: {
    'zh-CN': '在「{stage}」快速添加任务',
    'en-US': 'Quick add task in "{stage}"',
    'ja-JP': '「{stage}」にタスクを追加',
  },
  quickAddStagePlaceholder: {
    'zh-CN': '在「{stage}」添加任务，回车创建…',
    'en-US': 'Add task in "{stage}", press Enter…',
    'ja-JP': '「{stage}」にタスクを追加、Enter で作成…',
  },
  quickAddCardPlaceholder: {
    'zh-CN': '输入任务标题，回车创建…',
    'en-US': 'Task title, press Enter…',
    'ja-JP': 'タスク名を入力、Enter で作成…',
  },
  noTasksInGroup: {
    'zh-CN': '暂无任务',
    'en-US': 'No tasks',
    'ja-JP': 'タスクなし',
  },
  boardEmptyTitle: {
    'zh-CN': '还没有任务',
    'en-US': 'No tasks yet',
    'ja-JP': 'タスクはまだありません',
  },
  boardEmptyDesc: {
    'zh-CN': '拆分目标并指派给 Agent，与讨论实时同步。',
    'en-US': 'Break down goals for agents and stay synced with chat.',
    'ja-JP': '目標を分解して Agent に割り当て、チャットと同期します。',
  },
  createFirstTask: {
    'zh-CN': '新建第一个任务',
    'en-US': 'Create first task',
    'ja-JP': '最初のタスクを作成',
  },
  noMatchedTasksTitle: {
    'zh-CN': '没有匹配的任务',
    'en-US': 'No matching tasks',
    'ja-JP': '一致するタスクがありません',
  },
  noMatchedTasksDescOne: {
    'zh-CN': '当前筛选命中 0 项，房间内共有 {count} 个任务',
    'en-US': '0 matches for current filters; {count} task in this room',
    'ja-JP': '現在の絞り込みでは 0 件です（ルーム内に {count} 件）',
  },
  noMatchedTasksDescMany: {
    'zh-CN': '当前筛选命中 0 项，房间内共有 {count} 个任务',
    'en-US': '0 matches for current filters; {count} tasks in this room',
    'ja-JP': '現在の絞り込みでは 0 件です（ルーム内に {count} 件）',
  },

  // TaskBoard model telemetry
  modelAndEffort: {
    'zh-CN': '模型与强度',
    'en-US': 'Model & effort',
    'ja-JP': 'モデルと強度',
  },
  modelActualTitle: {
    'zh-CN': '执行端回报的实际模型与强度',
    'en-US': 'Actual model and effort reported by runner',
    'ja-JP': '実行側から報告された実際のモデルと強度',
  },
  modelRequestTitle: {
    'zh-CN': '执行端未回报实际值，此处显示请求值',
    'en-US': 'No actual value reported; showing requested value',
    'ja-JP': '実行側からの実測報告がないため要求値を表示',
  },
  modelRequestPrefix: {
    'zh-CN': '请求 · {model}',
    'en-US': 'Requested · {model}',
    'ja-JP': '要求 · {model}',
  },
  modelUnreportedNote: {
    'zh-CN': '（执行端未回报实际值）',
    'en-US': '(not reported by runner)',
    'ja-JP': '（実行側から未報告）',
  },

  // TaskBoard create modal & detail drawer
  taskTitleAria: {
    'zh-CN': '任务标题',
    'en-US': 'Task title',
    'ja-JP': 'タスク名',
  },
  taskTitleModalPlaceholder: {
    'zh-CN': '任务标题（清晰的一句话目标）',
    'en-US': 'Task title (clear one-line goal)',
    'ja-JP': 'タスク名（明確な一行の目標）',
  },
  taskDescAria: {
    'zh-CN': '任务描述',
    'en-US': 'Task description',
    'ja-JP': 'タスク説明',
  },
  taskDescModalPlaceholder: {
    'zh-CN': '补充上下文或验收标准（可选，⌘Enter 提交）…',
    'en-US': 'Add context or acceptance criteria (optional, ⌘Enter to submit)…',
    'ja-JP': '背景や受け入れ条件を補足（任意、⌘Enter で送信）…',
  },
  taskDetailAria: {
    'zh-CN': '任务详情',
    'en-US': 'Task details',
    'ja-JP': 'タスク詳細',
  },
  updatedAt: {
    'zh-CN': '更新于 {time}',
    'en-US': 'Updated {time}',
    'ja-JP': '更新: {time}',
  },
  deleteTaskTitle: {
    'zh-CN': '删除任务',
    'en-US': 'Delete task',
    'ja-JP': 'タスクを削除',
  },
  closeDetailAria: {
    'zh-CN': '关闭任务详情',
    'en-US': 'Close task details',
    'ja-JP': 'タスク詳細を閉じる',
  },
  editTaskTitleAria: {
    'zh-CN': '编辑任务标题',
    'en-US': 'Edit task title',
    'ja-JP': 'タスク名を編集',
  },
  editTaskDescAria: {
    'zh-CN': '编辑任务描述',
    'en-US': 'Edit task description',
    'ja-JP': 'タスク説明を編集',
  },
  editTaskDescPlaceholder: {
    'zh-CN': '补充任务背景、验收标准或交付要求…',
    'en-US': 'Add background, acceptance criteria, or deliverable requirements…',
    'ja-JP': '背景・受け入れ条件・成果物の要件を補足…',
  },
  revert: {
    'zh-CN': '还原',
    'en-US': 'Revert',
    'ja-JP': '元に戻す',
  },
  saveChanges: {
    'zh-CN': '保存修改',
    'en-US': 'Save changes',
    'ja-JP': '変更を保存',
  },
  relatedActivity: {
    'zh-CN': '关联讨论动态',
    'en-US': 'Related activity',
    'ja-JP': '関連ディスカッション',
  },
  openDiscussion: {
    'zh-CN': '进入讨论',
    'en-US': 'Open chat',
    'ja-JP': 'チャットへ',
  },
  noRelatedActivity: {
    'zh-CN': '尚无关联派发或讨论记录',
    'en-US': 'No related dispatches or messages yet',
    'ja-JP': '関連する依頼やメッセージはまだありません',
  },

  // TasksTab
  tabSearchPlaceholder: {
    'zh-CN': '筛选任务…',
    'en-US': 'Filter tasks…',
    'ja-JP': 'タスクを絞り込み…',
  },
  tabNewTitlePlaceholder: {
    'zh-CN': '输入任务标题…',
    'en-US': 'Task title…',
    'ja-JP': 'タスク名を入力…',
  },
  tabNewDescPlaceholder: {
    'zh-CN': '补充验收标准或上下文（可选）',
    'en-US': 'Acceptance criteria or context (optional)',
    'ja-JP': '受け入れ条件や背景（任意）',
  },
  createIsolatedBranch: {
    'zh-CN': '派生独立分支',
    'en-US': 'Isolated branch',
    'ja-JP': '分離ブランチを作成',
  },
  selectBaseBranchTitle: {
    'zh-CN': '选择此任务的基准分支',
    'en-US': 'Select base branch for this task',
    'ja-JP': 'このタスクのベースブランチを選択',
  },
  tabEmptyTitle: {
    'zh-CN': '当前房间暂无任务',
    'en-US': 'No tasks in this room',
    'ja-JP': 'このルームにタスクはありません',
  },
  tabEmptyDesc: {
    'zh-CN': '新建任务并指派成员，或在讨论中自动创建。',
    'en-US': 'Create tasks for members, or let the Lead add them in chat.',
    'ja-JP': 'タスクを作成して担当を割り当てるか、チャットから追加します。',
  },
  editTask: {
    'zh-CN': '编辑',
    'en-US': 'Edit',
    'ja-JP': '編集',
  },
  save: {
    'zh-CN': '保存',
    'en-US': 'Save',
    'ja-JP': '保存',
  },
  tabNoMatchingTasks: {
    'zh-CN': '没有匹配「{query}」的任务',
    'en-US': 'No tasks matching "{query}"',
    'ja-JP': '「{query}」に一致するタスクはありません',
  },
  pendingApprovalCommandsOne: {
    'zh-CN': '{count} 条待审批命令',
    'en-US': '{count} pending command approval',
    'ja-JP': '承認待ちコマンド {count} 件',
  },
  pendingApprovalCommandsMany: {
    'zh-CN': '{count} 条待审批命令',
    'en-US': '{count} pending command approvals',
    'ja-JP': '承認待ちコマンド {count} 件',
  },
  runState: {
    'zh-CN': '运行态',
    'en-US': 'Run',
    'ja-JP': '実行',
  },
  createdBy: {
    'zh-CN': '{author} 创建',
    'en-US': 'Created by {author}',
    'ja-JP': '作成: {author}',
  },

  // Tasks / Project History & Usage Breakdown
  tabViewTasks: {
    'zh-CN': '任务',
    'en-US': 'Tasks',
    'ja-JP': 'タスク',
  },
  tabViewHistory: {
    'zh-CN': '项目历史',
    'en-US': 'History',
    'ja-JP': '履歴',
  },
  tabViewSwitchAria: {
    'zh-CN': '切换任务与项目历史',
    'en-US': 'Switch between tasks and history',
    'ja-JP': 'タスクと履歴を切替',
  },
  historyScopeProject: {
    'zh-CN': '整个项目',
    'en-US': 'Project',
    'ja-JP': 'プロジェクト全体',
  },
  historyScopeRoom: {
    'zh-CN': '当前房间',
    'en-US': 'This room',
    'ja-JP': '現在のルーム',
  },
  historyRoomCount: {
    'zh-CN': '{count} 房间',
    'en-US': '{count} rooms',
    'ja-JP': '{count} ルーム',
  },
  historySearchPlaceholder: {
    'zh-CN': '筛选历史任务、交付或成员…',
    'en-US': 'Filter history, deliverables, or members…',
    'ja-JP': '履歴・成果物・メンバーを絞り込み…',
  },
  historyRefreshTitle: {
    'zh-CN': '刷新项目历史与用量',
    'en-US': 'Refresh history & usage',
    'ja-JP': '履歴と使用量を更新',
  },
  historyLoading: {
    'zh-CN': '正在加载项目历史…',
    'en-US': 'Loading history…',
    'ja-JP': '履歴を読み込み中…',
  },
  historyEmptyTitle: {
    'zh-CN': '暂无历史记录',
    'en-US': 'No history yet',
    'ja-JP': '履歴はまだありません',
  },
  historyEmptyDesc: {
    'zh-CN': '完成任务、提交交付或产生 Token 用量后，会自动归档在这里。',
    'en-US': 'Completed tasks, deliverables, and token usage will appear here.',
    'ja-JP': '完了タスク・成果物・トークン使用量がここに自動記録されます。',
  },
  historySummaryDone: {
    'zh-CN': '已完成 {done}/{total}',
    'en-US': '{done}/{total} done',
    'ja-JP': '完了 {done}/{total}',
  },
  historySummaryTotalTokens: {
    'zh-CN': '总计 {tokens} tok',
    'en-US': 'Total {tokens} tok',
    'ja-JP': '合計 {tokens} tok',
  },
  historyMemberBreakdown: {
    'zh-CN': '成员用量分摊',
    'en-US': 'Member usage split',
    'ja-JP': 'メンバー別使用量',
  },
  historyUnassignedUsage: {
    'zh-CN': '未归属任务对话 · {tokens} tok',
    'en-US': 'Unassigned chat · {tokens} tok',
    'ja-JP': 'タスク外の会話 · {tokens} tok',
  },
  historyStandaloneDeliverables: {
    'zh-CN': '独立交付记录 ({count})',
    'en-US': 'Standalone deliverables ({count})',
    'ja-JP': '単独の成果物 ({count})',
  },
  historyTasksTimeline: {
    'zh-CN': '任务记录 ({count})',
    'en-US': 'Task records ({count})',
    'ja-JP': 'タスク履歴 ({count})',
  },
  historyExecutorLabel: {
    'zh-CN': '执行者',
    'en-US': 'Executor',
    'ja-JP': '実行者',
  },
  historyModelLabel: {
    'zh-CN': '模型',
    'en-US': 'Model',
    'ja-JP': 'モデル',
  },
  historyCompletedLabel: {
    'zh-CN': '完成于',
    'en-US': 'Completed',
    'ja-JP': '完了日時',
  },
  historyDurationLabel: {
    'zh-CN': '耗时 {duration}',
    'en-US': 'Duration {duration}',
    'ja-JP': '所要 {duration}',
  },
  historyLockedDoneTitle: {
    'zh-CN': '已完成记录已锁定，如需调整请先「重新打开」',
    'en-US': 'Completed task is locked; reopen it to edit assignee or status',
    'ja-JP': '完了済みタスクはロックされています。変更するには「再開」してください',
  },
  historyReopenTask: {
    'zh-CN': '重新打开',
    'en-US': 'Reopen',
    'ja-JP': '再開',
  },
  historyReopenTaskTitle: {
    'zh-CN': '重新打开任务以修改状态或切换负责人',
    'en-US': 'Reopen task to change status or assignee',
    'ja-JP': 'タスクを再開してステータスや担当者を変更',
  },
  historyDeliverableHeading: {
    'zh-CN': '交付摘要',
    'en-US': 'Deliverable',
    'ja-JP': '成果物サマリー',
  },
  historyVerificationPrefix: {
    'zh-CN': '验证: {text}',
    'en-US': 'Verified: {text}',
    'ja-JP': '検証: {text}',
  },
  historyKnownIssuesPrefix: {
    'zh-CN': '已知问题: {text}',
    'en-US': 'Known issues: {text}',
    'ja-JP': '既知の課題: {text}',
  },
  historyTokenUsageHeading: {
    'zh-CN': 'Token 与额度消耗',
    'en-US': 'Tokens & quota',
    'ja-JP': 'トークン・消費量',
  },
  historyTokenInOut: {
    'zh-CN': '入 {input} · 出 {output}',
    'en-US': 'In {input} · Out {output}',
    'ja-JP': '入力 {input} · 出力 {output}',
  },
  historyTokenCached: {
    'zh-CN': '缓存 {cached}',
    'en-US': 'Cached {cached}',
    'ja-JP': 'キャッシュ {cached}',
  },
  historyQuotaDelta: {
    'zh-CN': '窗口 -{pct}%',
    'en-US': 'Quota -{pct}%',
    'ja-JP': '枠 -{pct}%',
  },
  historyMemberTasksTurns: {
    'zh-CN': '{tasks} 任务 · {turns} 轮',
    'en-US': '{tasks} tasks · {turns} turns',
    'ja-JP': '{tasks} タスク · {turns} 回',
  },
  historyMemberTurnsOnly: {
    'zh-CN': '{turns} 轮',
    'en-US': '{turns} turns',
    'ja-JP': '{turns} 回',
  },
  historySwitchToRoom: {
    'zh-CN': '前往房间',
    'en-US': 'Open room',
    'ja-JP': 'ルームを開く',
  },
  historyNoUsageRecorded: {
    'zh-CN': '暂无 Token 统计',
    'en-US': 'No token usage recorded',
    'ja-JP': 'トークン記録なし',
  },
  historyRelatedSnippets: {
    'zh-CN': '关键讨论 ({count})',
    'en-US': 'Key messages ({count})',
    'ja-JP': '関連メッセージ ({count})',
  },
  historyFilterDoneOnly: {
    'zh-CN': '仅已完成',
    'en-US': 'Done only',
    'ja-JP': '完了のみ',
  },
  historyFilterAllTasks: {
    'zh-CN': '全部任务',
    'en-US': 'All tasks',
    'ja-JP': 'すべて',
  },
  historyTokensCompact: {
    'zh-CN': '{tokens} tok',
    'en-US': '{tokens} tok',
    'ja-JP': '{tokens} tok',
  },

  // ApprovalsTab
  approvalsPendingQueue: {
    'zh-CN': '待审批队列 ({count})',
    'en-US': 'Pending approval ({count})',
    'ja-JP': '承認待ちキュー ({count})',
  },
  approvalsEmpty: {
    'zh-CN': '暂无待审批命令',
    'en-US': 'No pending commands',
    'ja-JP': '承認待ちのコマンドはありません',
  },
  approvalCommandLabel: {
    'zh-CN': '待执行命令（可直接微调后批准）：',
    'en-US': 'Command to run (editable before approval):',
    'ja-JP': '実行予定コマンド（承認前に編集可能）:',
  },
  approvalCwd: {
    'zh-CN': '目录: {cwd}',
    'en-US': 'Dir: {cwd}',
    'ja-JP': 'ディレクトリ: {cwd}',
  },
  approvalNotePlaceholder: {
    'zh-CN': '可选审批备注 / 拒绝原因（将回传给 Agent）',
    'en-US': 'Optional approval note / rejection reason (sent to agent)',
    'ja-JP': '承認メモ / 却下理由（任意・Agent に送信）',
  },
  approvalExecuting: {
    'zh-CN': '命令执行中…',
    'en-US': 'Running command…',
    'ja-JP': 'コマンド実行中…',
  },
  approveAndRun: {
    'zh-CN': '批准并执行',
    'en-US': 'Approve & run',
    'ja-JP': '承認して実行',
  },
  approvalDefaultRejectNote: {
    'zh-CN': '人工审批拦截拒绝',
    'en-US': 'Rejected during manual approval',
    'ja-JP': '手動承認により却下',
  },
  reject: {
    'zh-CN': '拒绝',
    'en-US': 'Reject',
    'ja-JP': '却下',
  },
  globalGuardrailPolicy: {
    'zh-CN': '全局护栏策略',
    'en-US': 'Global guardrail policy',
    'ja-JP': 'グローバルガードレール',
  },
  openGlobalSettings: {
    'zh-CN': '前往全局设置',
    'en-US': 'Global settings',
    'ja-JP': 'グローバル設定へ',
  },
  policyReadOnlyAuto: {
    'zh-CN': '只读命令自动放行',
    'en-US': 'Read-only auto-approved',
    'ja-JP': '読み取り専用は自動許可',
  },
  policyReadOnlyApproval: {
    'zh-CN': '只读命令需审批',
    'en-US': 'Read-only needs approval',
    'ja-JP': '読み取り専用は要承認',
  },
  policyWritesAuto: {
    'zh-CN': '普通写操作自动放行',
    'en-US': 'Routine writes auto-approved',
    'ja-JP': '通常書き込みは自動許可',
  },
  policyWritesApproval: {
    'zh-CN': '写操作需审批',
    'en-US': 'Writes need approval',
    'ja-JP': '書き込みは要承認',
  },
  policyBoundaryOn: {
    'zh-CN': 'Worktree 越界拦截开启',
    'en-US': 'Worktree boundary on',
    'ja-JP': 'Worktree 境界チェック有効',
  },
  policyBoundaryOff: {
    'zh-CN': '越界检查关闭',
    'en-US': 'Boundary check off',
    'ja-JP': '境界チェック無効',
  },
  policyBlockedPatternsOne: {
    'zh-CN': '{count} 条自定义拦截',
    'en-US': '{count} custom block rule',
    'ja-JP': 'カスタム遮断 {count} 件',
  },
  policyBlockedPatternsMany: {
    'zh-CN': '{count} 条自定义拦截',
    'en-US': '{count} custom block rules',
    'ja-JP': 'カスタム遮断 {count} 件',
  },
  auditHistory: {
    'zh-CN': '审计历史 ({count})',
    'en-US': 'Audit log ({count})',
    'ja-JP': '監査履歴 ({count})',
  },
  approvalExitCode: {
    'zh-CN': '退出 {code}',
    'en-US': 'Exit {code}',
    'ja-JP': '終了 {code}',
  },
  approvalExecuted: {
    'zh-CN': '已执行',
    'en-US': 'Executed',
    'ja-JP': '実行済み',
  },
  approvalRejected: {
    'zh-CN': '已拒绝',
    'en-US': 'Rejected',
    'ja-JP': '却下済み',
  },
  approvalExpired: {
    'zh-CN': '已过期',
    'en-US': 'Expired',
    'ja-JP': '期限切れ',
  },
  approvalDecisionNote: {
    'zh-CN': '备注: {note}',
    'en-US': 'Note: {note}',
    'ja-JP': 'メモ: {note}',
  },
  approvalNoOutput: {
    'zh-CN': '(无输出)',
    'en-US': '(no output)',
    'ja-JP': '（出力なし）',
  },
});
