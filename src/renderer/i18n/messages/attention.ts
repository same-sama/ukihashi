import { defineMessages } from '../../../shared/i18n';

export const attentionMessages = defineMessages({
  title: { 'zh-CN': '待我处理', 'en-US': 'Needs attention', 'ja-JP': '要対応' },
  empty: { 'zh-CN': '所有房间均无待处理事项', 'en-US': 'All rooms are clear', 'ja-JP': '対応が必要な項目はありません' },
  approval: { 'zh-CN': '执行审批', 'en-US': 'Approval', 'ja-JP': '実行の承認' },
  decision: { 'zh-CN': '等待拍板', 'en-US': 'Decision', 'ja-JP': '判断待ち' },
  question: { 'zh-CN': '外部提问', 'en-US': 'External question', 'ja-JP': '外部からの質問' },
  permission: { 'zh-CN': '外部权限', 'en-US': 'External permission', 'ja-JP': '外部の権限確認' },
  uncertain: { 'zh-CN': '可能需要确认', 'en-US': 'May need confirmation', 'ja-JP': '確認が必要な可能性あり' },
  turnLimit: { 'zh-CN': '自动回合已用完', 'en-US': 'Turn limit reached', 'ja-JP': '自動ターンの上限に到達' },
  limitDetail: { 'zh-CN': '已达到 {limit} 轮上限，进入房间可继续。', 'en-US': 'Reached the limit of {limit} turns. Open the room to continue.', 'ja-JP': '上限の {limit} ターンに達しました。ルームを開いて続行できます。' },
  stalled: { 'zh-CN': '全员空闲，任务未完成', 'en-US': 'Work stalled', 'ja-JP': '全員が待機中・タスク未完了' },
  unreported: { 'zh-CN': '本轮结束，尚未回报', 'en-US': 'Turn ended without a report', 'ja-JP': '作業終了・報告待ち' },
  blocked: { 'zh-CN': '任务受阻', 'en-US': 'Blocked task', 'ja-JP': 'タスクが停止中' },
  unavailable: { 'zh-CN': '负责人不可用', 'en-US': 'Assignee unavailable', 'ja-JP': '担当者が対応不可' },
  openRoom: { 'zh-CN': '进入房间', 'en-US': 'Open room', 'ja-JP': 'ルームを開く' },
  openTask: { 'zh-CN': '查看任务', 'en-US': 'View task', 'ja-JP': 'タスクを表示' },
  openApp: { 'zh-CN': '切回原应用', 'en-US': 'Open original app', 'ja-JP': '元のアプリを開く' },
  external: { 'zh-CN': '请在原应用中确认', 'en-US': 'Respond in the original app', 'ja-JP': '元のアプリで確認してください' },
  stale: { 'zh-CN': '事项已更新，请重新查看', 'en-US': 'This item changed. Check again.', 'ja-JP': '項目が更新されました。再確認してください。' },
  close: { 'zh-CN': '关闭', 'en-US': 'Close', 'ja-JP': '閉じる' },
});
