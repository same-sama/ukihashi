import { defineMessages } from '../../../shared/i18n';

export const turnChangeMessages = defineMessages({
  edited: { 'zh-CN': '已编辑 {n} 个文件', 'en-US': 'Edited {n} files', 'ja-JP': '{n} ファイルを編集' },
  one: { 'zh-CN': '已编辑 1 个文件', 'en-US': 'Edited 1 file', 'ja-JP': '1 ファイルを編集' },
  show: { 'zh-CN': '再显示 {n} 个文件', 'en-US': 'Show {n} more files', 'ja-JP': '残り {n} ファイルを表示' },
  more: { 'zh-CN': '再显示 1 个文件', 'en-US': 'Show 1 more file', 'ja-JP': '残り 1 ファイルを表示' },
  less: { 'zh-CN': '收起', 'en-US': 'Show fewer', 'ja-JP': '折りたたむ' },
  review: { 'zh-CN': '查看变更', 'en-US': 'Review', 'ja-JP': '変更を確認' },
  undo: { 'zh-CN': '撤销', 'en-US': 'Undo', 'ja-JP': '元に戻す' },
  undone: { 'zh-CN': '已撤销', 'en-US': 'Undone', 'ja-JP': '取消済み' },
  conflict: { 'zh-CN': '文件或工作区已变化，无法安全撤销', 'en-US': 'Cannot undo safely. Files or workspace changed.', 'ja-JP': '変更があるため安全に元に戻せません' },
  failed: { 'zh-CN': '无法读取变更', 'en-US': 'Cannot load changes', 'ja-JP': '変更を読み込めません' },
  close: { 'zh-CN': '关闭', 'en-US': 'Close', 'ja-JP': '閉じる' },
});
