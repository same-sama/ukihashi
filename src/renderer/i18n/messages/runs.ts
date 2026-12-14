import { defineMessages } from '../../../shared/i18n';

export const runsMessages = defineMessages({
  // Shared / Common
  unassigned: {
    'zh-CN': '未指派',
    'en-US': 'Unassigned',
    'ja-JP': '未割り当て',
  },
  badgeLead: {
    'zh-CN': '主控',
    'en-US': 'Lead',
    'ja-JP': 'リード',
  },
  approve: {
    'zh-CN': '批准',
    'en-US': 'Approve',
    'ja-JP': '承認',
  },
  reject: {
    'zh-CN': '拒绝',
    'en-US': 'Reject',
    'ja-JP': '却下',
  },
  cancel: {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  refresh: {
    'zh-CN': '刷新',
    'en-US': 'Refresh',
    'ja-JP': '更新',
  },
  change: {
    'zh-CN': '更换',
    'en-US': 'Change',
    'ja-JP': '変更',
  },
  loading: {
    'zh-CN': '加载中…',
    'en-US': 'Loading…',
    'ja-JP': '読み込み中…',
  },
  copied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済み',
  },
  terminal: {
    'zh-CN': '终端',
    'en-US': 'Terminal',
    'ja-JP': 'ターミナル',
  },
  openInFinder: {
    'zh-CN': '在 Finder 中打开',
    'en-US': 'Open in Finder',
    'ja-JP': 'Finder で開く',
  },
  removeWorktree: {
    'zh-CN': '移除 Worktree',
    'en-US': 'Remove worktree',
    'ja-JP': 'Worktree を削除',
  },
  listSepSemi: {
    'zh-CN': '；',
    'en-US': '; ',
    'ja-JP': '；',
  },
  listSepComma: {
    'zh-CN': '、',
    'en-US': ', ',
    'ja-JP': '、',
  },

  // Risk levels & approvals
  riskCritical: {
    'zh-CN': '致命',
    'en-US': 'Critical',
    'ja-JP': '最高',
  },
  riskHigh: {
    'zh-CN': '高危',
    'en-US': 'High',
    'ja-JP': '高',
  },
  riskMedium: {
    'zh-CN': '中危',
    'en-US': 'Medium',
    'ja-JP': '中',
  },
  riskLow: {
    'zh-CN': '低危',
    'en-US': 'Low',
    'ja-JP': '低',
  },
  approvalRiskCritical: {
    'zh-CN': '致命审批',
    'en-US': 'Critical approval',
    'ja-JP': '致命リスク承認',
  },
  approvalRiskHigh: {
    'zh-CN': '高危审批',
    'en-US': 'High-risk approval',
    'ja-JP': '高リスク承認',
  },
  approvalRiskMedium: {
    'zh-CN': '中危审批',
    'en-US': 'Medium-risk approval',
    'ja-JP': '中リスク承認',
  },
  approvalRiskLow: {
    'zh-CN': '低危审批',
    'en-US': 'Low-risk approval',
    'ja-JP': '低リスク承認',
  },
  approvalExecuting: {
    'zh-CN': '执行中…',
    'en-US': 'Running…',
    'ja-JP': '実行中…',
  },
  approvalEditCmd: {
    'zh-CN': '微调',
    'en-US': 'Edit',
    'ja-JP': '調整',
  },
  approvalApproveEdit: {
    'zh-CN': '批准修改',
    'en-US': 'Approve edit',
    'ja-JP': '変更を承認',
  },
  approvalStatusApproved: {
    'zh-CN': '已批准',
    'en-US': 'Approved',
    'ja-JP': '承認済み',
  },
  approvalStatusRejected: {
    'zh-CN': '已拒绝',
    'en-US': 'Rejected',
    'ja-JP': '却下済み',
  },
  approvalStatusExpired: {
    'zh-CN': '已失效',
    'en-US': 'Expired',
    'ja-JP': '期限切れ',
  },
  approvalHistory: {
    'zh-CN': '审批记录',
    'en-US': 'Approval history',
    'ja-JP': '承認履歴',
  },
  approvalExitCode: {
    'zh-CN': '退出码 {code}',
    'en-US': 'exit {code}',
    'ja-JP': '終了 {code}',
  },

  // Agent & run live statuses
  statusPendingApproval: {
    'zh-CN': '待审批',
    'en-US': 'Pending approval',
    'ja-JP': '承認待ち',
  },
  statusRemote: {
    'zh-CN': '远端',
    'en-US': 'Remote',
    'ja-JP': 'リモート',
  },
  statusThinking: {
    'zh-CN': '思考中',
    'en-US': 'Thinking',
    'ja-JP': '思考中',
  },
  statusRunning: {
    'zh-CN': '运行中',
    'en-US': 'Running',
    'ja-JP': '実行中',
  },
  statusListening: {
    'zh-CN': '已挂起',
    'en-US': 'Listening',
    'ja-JP': '接続待機',
  },
  statusError: {
    'zh-CN': '异常',
    'en-US': 'Error',
    'ja-JP': 'エラー',
  },
  statusExistingSession: { 'zh-CN': '沿用原目录', 'en-US': 'Original workspace', 'ja-JP': '元の作業環境' },
  statusDisconnected: {
    'zh-CN': '已断开',
    'en-US': 'Disconnected',
    'ja-JP': '切断済み',
  },
  statusNotConnected: {
    'zh-CN': '未接入',
    'en-US': 'Not connected',
    'ja-JP': '未接続',
  },
  statusIdle: {
    'zh-CN': '待命',
    'en-US': 'Idle',
    'ja-JP': '待機中',
  },
  statusSynced: {
    'zh-CN': '已同步',
    'en-US': 'Synced',
    'ja-JP': '同期済み',
  },
  statusUninitialized: {
    'zh-CN': '未初始化',
    'en-US': 'Not initialized',
    'ja-JP': '未初期化',
  },
  backgroundBranch: {
    'zh-CN': '后台分支',
    'en-US': 'Background',
    'ja-JP': 'バックグラウンド',
  },

  // WorkspaceRunCard
  aheadOfBaseTitleOne: {
    'zh-CN': '领先 {base} {count} 个提交',
    'en-US': '{count} commit ahead of {base}',
    'ja-JP': '{base} より {count} コミット先行',
  },
  aheadOfBaseTitle: {
    'zh-CN': '领先 {base} {count} 个提交',
    'en-US': '{count} commits ahead of {base}',
    'ja-JP': '{base} より {count} コミット先行',
  },
  dirtyChangesTitleOne: {
    'zh-CN': '{count} 个未提交变更',
    'en-US': '{count} uncommitted change',
    'ja-JP': '未コミットの変更 {count} 件',
  },
  dirtyChangesTitle: {
    'zh-CN': '{count} 个未提交变更',
    'en-US': '{count} uncommitted changes',
    'ja-JP': '未コミットの変更 {count} 件',
  },
  uncommittedChip: {
    'zh-CN': '{count} 未提交',
    'en-US': '{count} dirty',
    'ja-JP': '未コミット {count}',
  },
  behindBaseTitleOne: {
    'zh-CN': '落后 {base} {count} 个提交',
    'en-US': '{count} commit behind {base}',
    'ja-JP': '{base} より {count} コミット遅れ',
  },
  behindBaseTitle: {
    'zh-CN': '落后 {base} {count} 个提交',
    'en-US': '{count} commits behind {base}',
    'ja-JP': '{base} より {count} コミット遅れ',
  },
  stopExecutionTitle: {
    'zh-CN': '停止当前执行',
    'en-US': 'Stop current run',
    'ja-JP': '実行を停止',
  },
  wakeAgentTitle: {
    'zh-CN': '唤醒运行',
    'en-US': 'Wake & run',
    'ja-JP': '起動して実行',
  },
  cannotSwitchWhileWorking: {
    'zh-CN': '成员执行中，无法切换分支',
    'en-US': 'Cannot switch branch while member is running',
    'ja-JP': 'メンバー実行中はブランチを切り替えられません',
  },
  setActiveWorktreeTitle: {
    'zh-CN': '设为该成员的活跃 Worktree',
    'en-US': 'Set as active worktree for this member',
    'ja-JP': 'このメンバーのアクティブな Worktree に設定',
  },
  switching: {
    'zh-CN': '切换中…',
    'en-US': 'Switching…',
    'ja-JP': '切替中…',
  },
  setActive: {
    'zh-CN': '设为活跃',
    'en-US': 'Set active',
    'ja-JP': '有効化',
  },
  copyResumePromptTitle: {
    'zh-CN': '复制续听 / 目录口令',
    'en-US': 'Copy resume / directory prompt',
    'ja-JP': '再開・ディレクトリ指示をコピー',
  },
  copyConnectPromptTitle: {
    'zh-CN': '复制接入指令',
    'en-US': 'Copy connection prompt',
    'ja-JP': '接続指示をコピー',
  },
  copyResume: {
    'zh-CN': '复制续听',
    'en-US': 'Copy resume',
    'ja-JP': '再開コピー',
  },
  connect: {
    'zh-CN': '接入',
    'en-US': 'Connect',
    'ja-JP': '接続',
  },
  copyConnect: {
    'zh-CN': '复制接入',
    'en-US': 'Copy connect',
    'ja-JP': '接続コピー',
  },
  overlapSummaryOne: {
    'zh-CN': '与 {agents} 重叠 {count} 个文件',
    'en-US': 'Overlaps {count} file with {agents}',
    'ja-JP': '{agents} と {count} ファイル重複',
  },
  overlapSummary: {
    'zh-CN': '与 {agents} 重叠 {count} 个文件',
    'en-US': 'Overlaps {count} files with {agents}',
    'ja-JP': '{agents} と {count} ファイル重複',
  },
  mergeConflictSuffix: {
    'zh-CN': ' · 合并冲突',
    'en-US': ' · Merge conflict',
    'ja-JP': ' · マージ競合',
  },
  viewDiffShort: {
    'zh-CN': '看 Diff',
    'en-US': 'View diff',
    'ja-JP': 'Diff',
  },
  clickToReviewFile: {
    'zh-CN': '点击审查 {path}',
    'en-US': 'Click to review {path}',
    'ja-JP': 'クリックして {path} をレビュー',
  },
  overlappingFileTitle: {
    'zh-CN': '与其他 Worktree 同时修改了此文件',
    'en-US': 'Also modified in another worktree',
    'ja-JP': '他の Worktree でも変更されています',
  },
  collapseFileList: {
    'zh-CN': '收起文件列表',
    'en-US': 'Show fewer files',
    'ja-JP': '折りたたむ',
  },
  expandMoreFilesOne: {
    'zh-CN': '展开其余 {count} 个文件',
    'en-US': 'Show {count} more file',
    'ja-JP': '残り {count} ファイルを表示',
  },
  expandMoreFiles: {
    'zh-CN': '展开其余 {count} 个文件',
    'en-US': 'Show {count} more files',
    'ja-JP': '残り {count} ファイルを表示',
  },
  reviewFullDiffTitle: {
    'zh-CN': '评审完整 Diff',
    'en-US': 'Review full diff',
    'ja-JP': '全体の Diff をレビュー',
  },
  openTerminalAtTitle: {
    'zh-CN': '在 {path} 打开终端',
    'en-US': 'Open terminal in {path}',
    'ja-JP': '{path} でターミナルを開く',
  },
  syncBlockedByDirtyOne: {
    'zh-CN': '存在 {count} 个未提交改动，请先提交后再同步',
    'en-US': 'Commit {count} uncommitted change before syncing',
    'ja-JP': '未コミットの変更が {count} 件あります。先にコミットしてください',
  },
  syncBlockedByDirty: {
    'zh-CN': '存在 {count} 个未提交改动，请先提交后再同步',
    'en-US': 'Commit {count} uncommitted changes before syncing',
    'ja-JP': '未コミットの変更が {count} 件あります。先にコミットしてください',
  },
  syncRebaseTitle: {
    'zh-CN': 'Rebase 同步最新 {base}',
    'en-US': 'Rebase onto latest {base}',
    'ja-JP': '最新の {base} にリベース同期',
  },
  deliverTitle: {
    'zh-CN': '提交、合入 {base} 或推送 PR',
    'en-US': 'Commit, merge into {base}, or open a PR',
    'ja-JP': 'コミット、{base} へマージ、または PR 作成',
  },
  noDeliverableChanges: {
    'zh-CN': '暂无可交付改动',
    'en-US': 'No changes to deliver',
    'ja-JP': '反映できる変更はありません',
  },
  deliver: {
    'zh-CN': '交付',
    'en-US': 'Deliver',
    'ja-JP': '反映',
  },
  commitMessagePlaceholder: {
    'zh-CN': '提交说明（留空自动生成）',
    'en-US': 'Commit message (auto if blank)',
    'ja-JP': 'コミットメッセージ（空欄で自動生成）',
  },
  squashIntoBase: {
    'zh-CN': 'Squash 合入 {base}',
    'en-US': 'Squash into {base}',
    'ja-JP': '{base} に Squash マージ',
  },
  mergeIntoBase: {
    'zh-CN': 'Merge 合入 {base}',
    'en-US': 'Merge into {base}',
    'ja-JP': '{base} にマージ',
  },
  commitDirtyOnly: {
    'zh-CN': '仅提交未保存改动 ({count})',
    'en-US': 'Commit changes only ({count})',
    'ja-JP': '未コミット分のみコミット ({count})',
  },
  pushBranchToOrigin: {
    'zh-CN': 'Push 分支到 origin',
    'en-US': 'Push branch to origin',
    'ja-JP': 'origin にブランチをプッシュ',
  },
  pushAndCreatePr: {
    'zh-CN': '推送并创建 PR',
    'en-US': 'Push & create PR',
    'ja-JP': 'プッシュして PR 作成',
  },
  moreActionsAria: {
    'zh-CN': '更多操作',
    'en-US': 'More actions',
    'ja-JP': 'その他の操作',
  },
  setActiveBranch: {
    'zh-CN': '设为活跃分支',
    'en-US': 'Set as active branch',
    'ja-JP': 'アクティブに設定',
  },
  forkNewBranch: {
    'zh-CN': '派生新分支',
    'en-US': 'New branch',
    'ja-JP': '新しいブランチを作成',
  },

  // WorkspaceRunsTab
  currentProjectTitle: {
    'zh-CN': '当前项目：{path}（点击更换）',
    'en-US': 'Current project: {path} (click to change)',
    'ja-JP': '現在のプロジェクト: {path}（クリックで変更）',
  },
  defaultBaseBranchTitle: {
    'zh-CN': '默认基准分支：{branch}',
    'en-US': 'Default base branch: {branch}',
    'ja-JP': 'デフォルト基準ブランチ: {branch}',
  },
  createWorktreeBranchTitle: {
    'zh-CN': '派生新 Worktree 分支',
    'en-US': 'Create new worktree branch',
    'ja-JP': '新しい Worktree ブランチを作成',
  },
  refreshBranchStatusTitle: {
    'zh-CN': '刷新分支状态',
    'en-US': 'Refresh branch status',
    'ja-JP': 'ブランチ状態を更新',
  },
  policyGuardTitleEnabled: {
    'zh-CN': '审批护栏策略（已开启越界拦截）',
    'en-US': 'Approval guard policy (boundary check on)',
    'ja-JP': '承認ガードポリシー（境界チェック有効）',
  },
  policyGuardTitleDisabled: {
    'zh-CN': '审批护栏策略（未开启越界拦截）',
    'en-US': 'Approval guard policy (boundary check off)',
    'ja-JP': '承認ガードポリシー（境界チェック無効）',
  },
  unboundProject: {
    'zh-CN': '未绑定项目',
    'en-US': 'Unbound',
    'ja-JP': '未紐付け',
  },
  approvalPolicySettingsTitle: {
    'zh-CN': '审批策略设置',
    'en-US': 'Approval policy settings',
    'ja-JP': '承認ポリシー設定',
  },
  bindProject: {
    'zh-CN': '绑定项目',
    'en-US': 'Bind project',
    'ja-JP': 'プロジェクト紐付け',
  },
  createIsolatedBranch: {
    'zh-CN': '派生独立分支',
    'en-US': 'New isolated branch',
    'ja-JP': '分離ブランチを作成',
  },
  selectBaseBranchTitle: {
    'zh-CN': '选择基准分支（支持本地/远端）',
    'en-US': 'Select base branch (local / remote)',
    'ja-JP': '基準ブランチを選択（ローカル / リモート）',
  },
  branchNamePlaceholder: {
    'zh-CN': '分支名（留空自动生成）',
    'en-US': 'Branch name (auto if blank)',
    'ja-JP': 'ブランチ名（空欄で自動生成）',
  },
  memberUnassignedOption: {
    'zh-CN': '成员：不指派',
    'en-US': 'Member: Unassigned',
    'ja-JP': 'メンバー: 未割り当て',
  },
  taskUnlinkedOption: {
    'zh-CN': '任务：不关联',
    'en-US': 'Task: None',
    'ja-JP': 'タスク: 紐付けなし',
  },
  createBranch: {
    'zh-CN': '创建分支',
    'en-US': 'Create branch',
    'ja-JP': 'ブランチ作成',
  },
  emptyRunsTitle: {
    'zh-CN': '暂无运行单元',
    'en-US': 'No active runs',
    'ja-JP': '実行ユニットはありません',
  },
  emptyRunsHint: {
    'zh-CN': '接入成员或派生分支后在此实时汇总',
    'en-US': 'Connect members or create a branch to track activity here',
    'ja-JP': 'メンバー接続またはブランチ作成後にここへリアルタイム集計されます',
  },

  // WorktreesTab
  projectRepoHeading: {
    'zh-CN': '项目仓库',
    'en-US': 'Project repository',
    'ja-JP': 'プロジェクトリポジトリ',
  },
  squashMergeOption: {
    'zh-CN': 'Squash 合入',
    'en-US': 'Squash merge',
    'ja-JP': 'Squash マージ',
  },
  regularMergeOption: {
    'zh-CN': 'Merge 合入',
    'en-US': 'Merge commit',
    'ja-JP': '通常マージ',
  },
  worktreesUnboundDesc: {
    'zh-CN': '为每位成员创建独立分支，支持 Diff 批注与一键合入',
    'en-US': 'Create isolated branches per member with inline diff review and one-click merge',
    'ja-JP': 'メンバーごとに分離ブランチを作成し、Diff 注釈とワンクリックマージに対応します',
  },
  aheadCommitChipOne: {
    'zh-CN': '+{count} 提交',
    'en-US': '+{count} commit',
    'ja-JP': '+{count} コミット',
  },
  aheadCommitChip: {
    'zh-CN': '+{count} 提交',
    'en-US': '+{count} commits',
    'ja-JP': '+{count} コミット',
  },
  behindChip: {
    'zh-CN': '落后 {count}',
    'en-US': '{count} behind',
    'ja-JP': '{count} 遅れ',
  },
  branchLabel: {
    'zh-CN': '分支: {branch}',
    'en-US': 'Branch: {branch}',
    'ja-JP': 'ブランチ: {branch}',
  },
  crossWorktreeOverlapHeading: {
    'zh-CN': '检测到跨 Worktree 文件重叠风险：',
    'en-US': 'Cross-worktree file overlap detected:',
    'ja-JP': 'Worktree 間のファイル重複を検出:',
  },
  overlapWithAgentDetail: {
    'zh-CN': '与 {agent} 同时改动了 {files}',
    'en-US': 'Overlaps with {agent} on {files}',
    'ja-JP': '{agent} と {files} を同時に変更',
  },
  gitMergeConflictNote: {
    'zh-CN': '（存在 Git 合并冲突）',
    'en-US': ' (Git merge conflict)',
    'ja-JP': '（Git マージ競合あり）',
  },
  changedFilesCount: {
    'zh-CN': '改动文件 ({count})',
    'en-US': 'Changed files ({count})',
    'ja-JP': '変更ファイル ({count})',
  },
  includingUncommitted: {
    'zh-CN': '含 {count} 未提交',
    'en-US': '{count} uncommitted',
    'ja-JP': 'うち未コミット {count}',
  },
  moreFilesEllipsisOne: {
    'zh-CN': '…还有 {count} 个文件',
    'en-US': '…{count} more file',
    'ja-JP': '…ほか {count} ファイル',
  },
  moreFilesEllipsis: {
    'zh-CN': '…还有 {count} 个文件',
    'en-US': '…{count} more files',
    'ja-JP': '…ほか {count} ファイル',
  },
  workingDirCleanNoChanges: {
    'zh-CN': '工作目录干净，暂无改动',
    'en-US': 'Working directory clean, no changes',
    'ja-JP': '作業ディレクトリはクリーンです（変更なし）',
  },
  reviewDiff: {
    'zh-CN': '评审 Diff',
    'en-US': 'Review diff',
    'ja-JP': 'Diff レビュー',
  },
  mergeIntoShort: {
    'zh-CN': '合入 {branch}',
    'en-US': 'Merge → {branch}',
    'ja-JP': '{branch} へマージ',
  },

  // DiffReviewModal
  fileStatusAdded: {
    'zh-CN': '新增',
    'en-US': 'Added',
    'ja-JP': '追加',
  },
  fileStatusUntracked: {
    'zh-CN': '未跟踪',
    'en-US': 'Untracked',
    'ja-JP': '未追跡',
  },
  fileStatusModified: {
    'zh-CN': '修改',
    'en-US': 'Modified',
    'ja-JP': '変更',
  },
  fileStatusDeleted: {
    'zh-CN': '删除',
    'en-US': 'Deleted',
    'ja-JP': '削除',
  },
  fileStatusRenamed: {
    'zh-CN': '重命名',
    'en-US': 'Renamed',
    'ja-JP': '名前変更',
  },
  oldLineNumber: {
    'zh-CN': '旧行 {line}',
    'en-US': 'Old L{line}',
    'ja-JP': '旧 L{line}',
  },
  reviewNoteLabel: {
    'zh-CN': '评审批注',
    'en-US': 'Review note',
    'ja-JP': 'レビュー注釈',
  },
  editNoteTitle: {
    'zh-CN': '编辑批注',
    'en-US': 'Edit note',
    'ja-JP': '注釈を編集',
  },
  deleteNoteTitle: {
    'zh-CN': '删除批注',
    'en-US': 'Delete note',
    'ja-JP': '注釈を削除',
  },
  addNoteForAgent: {
    'zh-CN': '添加批注给 @{agent}',
    'en-US': 'Add note for @{agent}',
    'ja-JP': '@{agent} に注釈を追加',
  },
  saveShortcutHint: {
    'zh-CN': '⌘/Ctrl + Enter 保存',
    'en-US': '⌘/Ctrl + Enter to save',
    'ja-JP': '⌘/Ctrl + Enter で保存',
  },
  notePlaceholder: {
    'zh-CN': '写下需要修改的原因或具体建议…',
    'en-US': 'Describe what to change or suggest improvements…',
    'ja-JP': '修正理由や具体的な提案を入力…',
  },
  updateNote: {
    'zh-CN': '更新批注',
    'en-US': 'Update note',
    'ja-JP': '注釈を更新',
  },
  addNote: {
    'zh-CN': '添加批注',
    'en-US': 'Add note',
    'ja-JP': '注釈を追加',
  },
  fileCountOne: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} file',
    'ja-JP': '{count} ファイル',
  },
  fileCount: {
    'zh-CN': '{count} 文件',
    'en-US': '{count} files',
    'ja-JP': '{count} ファイル',
  },
  refreshDiffTitle: {
    'zh-CN': '刷新 Diff',
    'en-US': 'Refresh diff',
    'ja-JP': 'Diff を更新',
  },
  mergeIntoTitle: {
    'zh-CN': '合入 {branch}',
    'en-US': 'Merge into {branch}',
    'ja-JP': '{branch} にマージ',
  },
  mergeShort: {
    'zh-CN': '合入',
    'en-US': 'Merge',
    'ja-JP': 'マージ',
  },
  sendNotesCompact: {
    'zh-CN': '发回 {count}',
    'en-US': 'Send {count}',
    'ja-JP': '{count} 件送信',
  },
  sendNotesOne: {
    'zh-CN': '发回 {count} 条批注',
    'en-US': 'Send {count} note',
    'ja-JP': '注釈を {count} 件送信',
  },
  sendNotes: {
    'zh-CN': '发回 {count} 条批注',
    'en-US': 'Send {count} notes',
    'ja-JP': '注釈を {count} 件送信',
  },
  wrapDiffLines: {
    'zh-CN': '自动换行',
    'en-US': 'Wrap lines',
    'ja-JP': '行を折り返す',
  },
  clickLineToAnnotate: {
    'zh-CN': '点行号批注',
    'en-US': 'Click line to note',
    'ja-JP': '行をクリックして注釈',
  },
  fullscreenReviewTitle: {
    'zh-CN': '全屏评审',
    'en-US': 'Fullscreen review',
    'ja-JP': '全画面でレビュー',
  },
  dockToTabTitle: {
    'zh-CN': '停靠到标签页',
    'en-US': 'Dock to tab',
    'ja-JP': 'タブに固定',
  },
  closeDiffReviewAria: {
    'zh-CN': '关闭 Diff 评审',
    'en-US': 'Close diff review',
    'ja-JP': 'Diff レビューを閉じる',
  },
  selectChangedFileAria: {
    'zh-CN': '选择变更文件',
    'en-US': 'Select changed file',
    'ja-JP': '変更ファイルを選択',
  },
  filterChangedFilesPlaceholder: {
    'zh-CN': '筛选变更文件…',
    'en-US': 'Filter changed files…',
    'ja-JP': '変更ファイルを絞り込み…',
  },
  loadingChangedFiles: {
    'zh-CN': '正在读取变更列表…',
    'en-US': 'Loading changed files…',
    'ja-JP': '変更一覧を読み込み中…',
  },
  workingDirCleanNoDiff: {
    'zh-CN': '工作目录干净，暂无差异',
    'en-US': 'Working directory clean, no diff',
    'ja-JP': '作業ディレクトリはクリーンです（差分なし）',
  },
  noMatchingFiles: {
    'zh-CN': '未匹配到文件',
    'en-US': 'No matching files',
    'ja-JP': '一致するファイルがありません',
  },
  stagedNotesHintOne: {
    'zh-CN': '已暂存 {count} 条行内批注，点击右上角即可打包发回给 @{agent}',
    'en-US': '{count} inline note staged. Click the top-right button to send to @{agent}.',
    'ja-JP': 'インライン注釈を {count} 件保持中。右上のボタンから @{agent} にまとめて送信できます。',
  },
  stagedNotesHint: {
    'zh-CN': '已暂存 {count} 条行内批注，点击右上角即可打包发回给 @{agent}',
    'en-US': '{count} inline notes staged. Click the top-right button to send to @{agent}.',
    'ja-JP': 'インライン注釈を {count} 件保持中。右上のボタンから @{agent} にまとめて送信できます。',
  },
  copyFilePathTitle: {
    'zh-CN': '复制文件路径',
    'en-US': 'Copy file path',
    'ja-JP': 'ファイルパスをコピー',
  },
  inlineHintBanner: {
    'zh-CN': '悬停行号点 {plus} 添加评审批注，支持多行攒批一次性发回',
    'en-US': 'Hover a line and click {plus} to add review notes and send them together',
    'ja-JP': '行にカーソルを合わせて {plus} から注釈を追加し、まとめて送信できます',
  },
  noCodeChangesVsBase: {
    'zh-CN': '当前 Worktree 相对基准分支没有代码改动',
    'en-US': 'No code changes in this worktree compared to base branch',
    'ja-JP': 'この Worktree には基準ブランチとのコード差分がありません',
  },
  loadingFileDiff: {
    'zh-CN': '正在加载文件 Diff…',
    'en-US': 'Loading file diff…',
    'ja-JP': 'ファイルの Diff を読み込み中…',
  },
  binaryFileSkipped: {
    'zh-CN': '二进制文件（{path}），跳过文本 Diff 渲染。',
    'en-US': 'Binary file ({path}); text diff skipped.',
    'ja-JP': 'バイナリファイル（{path}）のため、テキスト Diff の表示をスキップしました。',
  },
  largeFileSkipped: {
    'zh-CN': '文件改动超过 256 KB，为保持界面流畅已跳过完整 Diff 渲染。',
    'en-US': 'Diff exceeds 256 KB; full rendering skipped to keep the UI responsive.',
    'ja-JP': '変更サイズが 256 KB を超えているため、動作を軽快に保つため全体 Diff の表示をスキップしました。',
  },
  noTextDiff: {
    'zh-CN': '该文件无文本差异（可能是权限变更或空文件）。',
    'en-US': 'No textual diff (possibly a file mode change or empty file).',
    'ja-JP': 'テキスト差分がありません（権限変更または空ファイルの可能性があります）。',
  },
  addNoteOnLineTitle: {
    'zh-CN': '在此行添加批注',
    'en-US': 'Add note on this line',
    'ja-JP': 'この行に注釈を追加',
  },
  addNoteOnOldLineTitle: {
    'zh-CN': '在旧行添加批注',
    'en-US': 'Add note on old line',
    'ja-JP': '変更前の行に注釈を追加',
  },
  addNoteOnNewLineTitle: {
    'zh-CN': '在新行添加批注',
    'en-US': 'Add note on new line',
    'ja-JP': '変更後の行に注釈を追加',
  },

  // GitBranchPicker
  selectBranch: {
    'zh-CN': '选择分支',
    'en-US': 'Select branch',
    'ja-JP': 'ブランチを選択',
  },
  baseBranchTitle: {
    'zh-CN': '基准分支：{branch}',
    'en-US': 'Base branch: {branch}',
    'ja-JP': '基準ブランチ: {branch}',
  },
  filterBranchesPlaceholder: {
    'zh-CN': '筛选分支…',
    'en-US': 'Filter branches…',
    'ja-JP': 'ブランチを絞り込み…',
  },
  refreshBranchesTitle: {
    'zh-CN': '刷新分支',
    'en-US': 'Refresh branches',
    'ja-JP': 'ブランチを更新',
  },
  loadingBranches: {
    'zh-CN': '读取中…',
    'en-US': 'Loading…',
    'ja-JP': '読み込み中…',
  },
  noMatchingBranches: {
    'zh-CN': '无匹配分支',
    'en-US': 'No matching branches',
    'ja-JP': '一致するブランチがありません',
  },
  localBranches: {
    'zh-CN': '本地分支',
    'en-US': 'Local branches',
    'ja-JP': 'ローカルブランチ',
  },
  remoteBranches: {
    'zh-CN': '远端分支',
    'en-US': 'Remote branches',
    'ja-JP': 'リモートブランチ',
  },
});
