import { defineMessages } from '../../../shared/i18n';

export const nativeAccessMessages = defineMessages({
  permissions: { 'zh-CN': '权限', 'en-US': 'Permissions', 'ja-JP': '権限' },
  manual: { 'zh-CN': '手动审批', 'en-US': 'Manual', 'ja-JP': '手動承認' },
  auto: { 'zh-CN': '自动审批', 'en-US': 'Auto', 'ja-JP': '自動承認' },
  dontAsk: { 'zh-CN': '拒绝需审批的操作', 'en-US': 'Deny when approval is required', 'ja-JP': '確認が必要な操作を拒否' },
  'read-only': { 'zh-CN': '只读', 'en-US': 'Read only', 'ja-JP': '読み取り専用' },
  'workspace-write': { 'zh-CN': '项目读写', 'en-US': 'Workspace write', 'ja-JP': '作業領域に書き込み' },
  'danger-full-access': { 'zh-CN': '完全访问', 'en-US': 'Full access', 'ja-JP': 'フルアクセス' },
  plan: { 'zh-CN': '计划模式', 'en-US': 'Plan', 'ja-JP': 'プラン' },
  acceptEdits: { 'zh-CN': '自动接受编辑', 'en-US': 'Accept edits', 'ja-JP': '編集を自動承認' },
  bypassPermissions: { 'zh-CN': '跳过权限确认', 'en-US': 'Bypass permissions', 'ja-JP': '権限の確認をスキップ' },
  sandbox: { 'zh-CN': '沙箱', 'en-US': 'Sandbox', 'ja-JP': 'サンドボックス' },
  turbo: { 'zh-CN': 'Turbo', 'en-US': 'Turbo', 'ja-JP': 'Turbo' },
  title: {
    'zh-CN': '{name} 的 CLI 权限 · 下轮生效，不影响当前请求',
    'en-US': 'CLI permissions for {name} · Applies next turn, pending requests stay unchanged',
    'ja-JP': '{name} の CLI 権限 · 次のターンから適用。現在の確認には影響しません',
  },
  warn: {
    'zh-CN': '为 {name} 启用「{mode}」？从下一轮起，该成员可能无需确认即可执行命令、访问项目外的文件和网络。仅在信任该项目和成员时启用。',
    'en-US': 'Enable {mode} for {name}? Starting next turn, this member may run commands, access files outside the project and use the network without confirmation. Only enable for trusted projects and members.',
    'ja-JP': '{name} に「{mode}」を許可しますか？次のターンから確認なしでコマンドを実行し、プロジェクト外のファイルやネットワークにアクセスする可能性があります。信頼できる場合のみ許可してください。',
  },
});
