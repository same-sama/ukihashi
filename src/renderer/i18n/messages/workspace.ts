import { defineMessages } from '../../../shared/i18n';

export const workspaceMessages = defineMessages({
  discard: {
    'zh-CN': '丢弃未发送的批注并关闭？',
    'en-US': 'Discard unsent notes and close?',
    'ja-JP': '未送信のコメントを破棄して閉じますか？',
  },
  files: { 'zh-CN': '变更文件', 'en-US': 'Changed files', 'ja-JP': '変更ファイル' },
  recent: { 'zh-CN': '工作区变更', 'en-US': 'Workspace changes', 'ja-JP': 'ワークスペースの変更' },
  review: { 'zh-CN': '查看验收', 'en-US': 'Review task', 'ja-JP': 'タスク確認' },
  accept: { 'zh-CN': '通过验收', 'en-US': 'Accept', 'ja-JP': '承認' },
  back: { 'zh-CN': '退回待办', 'en-US': 'Return to backlog', 'ja-JP': '未着手に戻す' },
  timeline: { 'zh-CN': '任务动态', 'en-US': 'Task activity', 'ja-JP': 'タスク履歴' },
  created: { 'zh-CN': '创建任务', 'en-US': 'Task created', 'ja-JP': 'タスク作成' },
  evidence: {
    'zh-CN': '成员报告的验证结果',
    'en-US': 'Agent-reported verification',
    'ja-JP': 'メンバーの検証報告',
  },
  none: { 'zh-CN': '暂无验证记录', 'en-US': 'No verification reported', 'ja-JP': '検証記録なし' },
  noTree: {
    'zh-CN': '未关联独立工作区，无法单独展示此任务的变更。',
    'en-US': 'No isolated workspace linked. Task-specific changes are unavailable.',
    'ja-JP': '専用ワークスペースがないため個別の差分は表示できません。',
  },
  notes: {
    'zh-CN': '请先发送或清除批注',
    'en-US': 'Send or clear notes first',
    'ja-JP': '先にコメントを送信または削除してください',
  },
  sent: { 'zh-CN': '已发送批注', 'en-US': 'Feedback sent', 'ja-JP': 'コメント送信済み' },
  dispatch: { 'zh-CN': '已派发任务', 'en-US': 'Task dispatched', 'ja-JP': 'タスクを依頼' },
  close: { 'zh-CN': '关闭', 'en-US': 'Close', 'ja-JP': '閉じる' },
  taskRef: { 'zh-CN': '引用任务', 'en-US': 'Reference task', 'ja-JP': 'タスクを引用' },
  unbound: { 'zh-CN': '未指派', 'en-US': 'Unassigned', 'ja-JP': '未割当' },
  diffFail: {
    'zh-CN': '加载变更失败',
    'en-US': 'Unable to load changes',
    'ja-JP': '差分を読み込めません',
  },
});
