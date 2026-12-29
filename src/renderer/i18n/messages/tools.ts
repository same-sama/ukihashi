import { defineMessages } from '../../../shared/i18n';

export const toolsMessages = defineMessages({
  // Shared actions & states
  copy: {
    'zh-CN': '复制',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  copied: {
    'zh-CN': '已复制',
    'en-US': 'Copied',
    'ja-JP': 'コピー済み',
  },
  save: {
    'zh-CN': '保存',
    'en-US': 'Save',
    'ja-JP': '保存',
  },
  saving: {
    'zh-CN': '保存中',
    'en-US': 'Saving',
    'ja-JP': '保存中',
  },
  savingEllipsis: {
    'zh-CN': '保存中…',
    'en-US': 'Saving…',
    'ja-JP': '保存中…',
  },
  saveFailed: {
    'zh-CN': '保存失败',
    'en-US': 'Save failed',
    'ja-JP': '保存に失敗しました',
  },
  cancel: {
    'zh-CN': '取消',
    'en-US': 'Cancel',
    'ja-JP': 'キャンセル',
  },
  retry: {
    'zh-CN': '重试',
    'en-US': 'Retry',
    'ja-JP': '再試行',
  },
  loadingEllipsis: {
    'zh-CN': '加载中…',
    'en-US': 'Loading…',
    'ja-JP': '読み込み中…',
  },
  searchingEllipsis: {
    'zh-CN': '搜索中…',
    'en-US': 'Searching…',
    'ja-JP': '検索中…',
  },
  revealInFinder: {
    'zh-CN': '在 Finder 中显示',
    'en-US': 'Reveal in Finder',
    'ja-JP': 'Finder で表示',
  },
  openFolderInFinderTitle: {
    'zh-CN': '在 Finder 中打开目录',
    'en-US': 'Open folder in Finder',
    'ja-JP': 'Finder でフォルダを開く',
  },
  agentWithLead: {
    'zh-CN': '{name} 主控',
    'en-US': '{name} (Lead)',
    'ja-JP': '{name} (リード)',
  },

  // CodexModelPicker / ApiModelPicker / MemberModelQuickPicker
  codexModelsLoadFailed: {
    'zh-CN': '读取 Codex 模型失败',
    'en-US': 'Failed to load Codex models',
    'ja-JP': 'Codex モデルの読み込みに失敗しました',
  },
  modelLabel: {
    'zh-CN': '模型',
    'en-US': 'Model',
    'ja-JP': 'モデル',
  },
  codexModelAria: {
    'zh-CN': 'Codex 模型',
    'en-US': 'Codex model',
    'ja-JP': 'Codex モデル',
  },
  modelUseMemberSetting: {
    'zh-CN': '使用成员设置',
    'en-US': 'Use member setting',
    'ja-JP': 'メンバー設定を使用',
  },
  modelFollowCliDefault: {
    'zh-CN': '跟随 CLI 默认',
    'en-US': 'Follow CLI default',
    'ja-JP': 'CLI デフォルトに従う',
  },
  modelOptionDefault: {
    'zh-CN': '{label} · 默认',
    'en-US': '{label} · Default',
    'ja-JP': '{label} · デフォルト',
  },
  effortLabel: {
    'zh-CN': '推理强度',
    'en-US': 'Effort',
    'ja-JP': '推論強度',
  },
  codexEffortAria: {
    'zh-CN': 'Codex 推理强度',
    'en-US': 'Codex reasoning effort',
    'ja-JP': 'Codex 推論強度',
  },
  effortDefault: {
    'zh-CN': '默认',
    'en-US': 'Default',
    'ja-JP': 'デフォルト',
  },
  effortDefaultWithLevel: {
    'zh-CN': '默认 · {level}',
    'en-US': 'Default · {level}',
    'ja-JP': 'デフォルト · {level}',
  },
  refreshModelList: {
    'zh-CN': '刷新模型列表',
    'en-US': 'Refresh model list',
    'ja-JP': 'モデル一覧を更新',
  },
  codexModelsLoading: {
    'zh-CN': '正在读取本机 Codex 模型…',
    'en-US': 'Loading local Codex models…',
    'ja-JP': 'ローカルの Codex モデルを読み込み中…',
  },
  codexModelUnavailable: {
    'zh-CN': '当前模型不可用，请重新选择',
    'en-US': 'Current model unavailable. Please choose another.',
    'ja-JP': '現在のモデルは利用できません。再選択してください',
  },
  saveMemberDefaultFailed: {
    'zh-CN': '保存成员默认值失败',
    'en-US': 'Failed to save member default',
    'ja-JP': 'メンバーのデフォルト保存に失敗しました',
  },
  cliDefaultLabel: {
    'zh-CN': 'CLI 默认',
    'en-US': 'CLI default',
    'ja-JP': 'CLI デフォルト',
  },
  defaultEffortLabel: {
    'zh-CN': '默认强度',
    'en-US': 'Default effort',
    'ja-JP': 'デフォルト強度',
  },
  defaultModelLabel: {
    'zh-CN': '默认模型',
    'en-US': 'Default model',
    'ja-JP': 'デフォルトモデル',
  },
  thisTaskShort: {
    'zh-CN': '本次',
    'en-US': 'This task',
    'ja-JP': '今回',
  },
  thisTaskOnlyTitle: {
    'zh-CN': '{name} · 仅本次任务',
    'en-US': '{name} · This task only',
    'ja-JP': '{name} · 今回のタスクのみ',
  },
  resetToMemberSetting: {
    'zh-CN': '恢复成员设置',
    'en-US': 'Reset default',
    'ja-JP': '設定を戻す',
  },
  agentBusyModelNotice: {
    'zh-CN': '{name} 正在执行中，待本轮结束后可为下次任务改档。',
    'en-US': '{name} is running. You can change models after this turn.',
    'ja-JP': '{name} は実行中です。このターン終了後に次のタスク用のモデルを変更できます。',
  },
  memberDefaultKeptHint: {
    'zh-CN': '成员默认保留，不改配置',
    'en-US': 'Member default unchanged',
    'ja-JP': 'メンバーのデフォルトは保持',
  },
  saveAsMemberDefault: {
    'zh-CN': '存为成员默认',
    'en-US': 'Save default',
    'ja-JP': 'デフォルト保存',
  },
  moreSettings: {
    'zh-CN': '更多设置',
    'en-US': 'Settings',
    'ja-JP': '詳細設定',
  },
  apiModelsLoadFailed: {
    'zh-CN': '读取 API 模型列表失败',
    'en-US': 'Failed to load API model list',
    'ja-JP': 'API モデル一覧の読み込みに失敗しました',
  },
  apiAvailableModels: {
    'zh-CN': 'API 可用模型',
    'en-US': 'Available API models',
    'ja-JP': '利用可能な API モデル',
  },
  followGlobalDefault: {
    'zh-CN': '跟随全局默认',
    'en-US': 'Follow global default',
    'ja-JP': 'グローバル設定に従う',
  },
  followGlobalDefaultWithHint: {
    'zh-CN': '跟随全局默认 ({hint})',
    'en-US': 'Follow global default ({hint})',
    'ja-JP': 'グローバル設定に従う ({hint})',
  },
  refreshApiModelsAria: {
    'zh-CN': '刷新 API 模型列表',
    'en-US': 'Refresh API model list',
    'ja-JP': 'API モデル一覧を更新',
  },
  refreshApiModelsTitle: {
    'zh-CN': '从当前 API 端点重新拉取模型列表',
    'en-US': 'Refetch model list from current API endpoint',
    'ja-JP': '現在の API エンドポイントからモデル一覧を再取得',
  },
  apiModelsErrorWithHint: {
    'zh-CN': '{error}（仍可直接在下方手动输入模型 ID）',
    'en-US': '{error} (you can still enter a model ID manually below)',
    'ja-JP': '{error}（下の欄にモデル ID を直接入力できます）',
  },
  apiModelsLoading: {
    'zh-CN': '正在从 API 读取可用模型…',
    'en-US': 'Loading available models from API…',
    'ja-JP': 'API から利用可能なモデルを読み込み中…',
  },
  apiModelsLoadedOne: {
    'zh-CN': '已从当前端点获取 1 个可用模型',
    'en-US': 'Loaded 1 model from current endpoint',
    'ja-JP': '現在のエンドポイントから 1 件のモデルを取得しました',
  },
  apiModelsLoadedCount: {
    'zh-CN': '已从当前端点获取 {count} 个可用模型',
    'en-US': 'Loaded {count} models from current endpoint',
    'ja-JP': '現在のエンドポイントから {count} 件のモデルを取得しました',
  },
  saveModelFailed: {
    'zh-CN': '保存模型失败',
    'en-US': 'Failed to save model',
    'ja-JP': 'モデルの保存に失敗しました',
  },
  switchModelTitle: {
    'zh-CN': '{name} · 切换模型',
    'en-US': '{name} · Switch model',
    'ja-JP': '{name} · モデル切替',
  },
  useGlobalDefault: {
    'zh-CN': '用全局默认',
    'en-US': 'Use global',
    'ja-JP': 'グローバル設定',
  },
  customModelIdAria: {
    'zh-CN': '自定义模型 ID',
    'en-US': 'Custom model ID',
    'ja-JP': 'カスタムモデル ID',
  },
  manualModelIdPlaceholder: {
    'zh-CN': '手动输入模型 ID（默认 {model}）',
    'en-US': 'Enter model ID (default: {model})',
    'ja-JP': 'モデル ID を入力（既定: {model}）',
  },
  onlyUpdatesAgentHint: {
    'zh-CN': '仅调整 {name} 的配置',
    'en-US': 'Updates {name} only',
    'ja-JP': '{name} の設定のみ変更',
  },
  fullSettings: {
    'zh-CN': '完整设置',
    'en-US': 'All settings',
    'ja-JP': 'すべての設定',
  },
  memberQuickPickerCodexTitle: {
    'zh-CN': '点击直接调整 {name} 的默认模型和推理强度',
    'en-US': 'Click to change default model and effort for {name}',
    'ja-JP': 'クリックして {name} のデフォルトモデルと推論強度を変更',
  },
  memberQuickPickerApiTitle: {
    'zh-CN': '点击直接调整 {name} 的默认模型',
    'en-US': 'Click to change default model for {name}',
    'ja-JP': 'クリックして {name} のデフォルトモデルを変更',
  },
  memberDefaultConfigTitle: {
    'zh-CN': '{name} · 成员默认配置',
    'en-US': '{name} · Default settings',
    'ja-JP': '{name} · デフォルト設定',
  },
  saveDefault: {
    'zh-CN': '保存默认',
    'en-US': 'Save default',
    'ja-JP': 'デフォルト保存',
  },
  agentModelIdAria: {
    'zh-CN': '{name} 模型 ID',
    'en-US': '{name} model ID',
    'ja-JP': '{name} のモデル ID',
  },
  modelBadgeDefault: {
    'zh-CN': '默认',
    'en-US': 'Default',
    'ja-JP': '既定',
  },
  modelScopeThisTask: {
    'zh-CN': '仅本次任务',
    'en-US': 'This task',
    'ja-JP': '今回のみ',
  },
  modelScopeMemberDefault: {
    'zh-CN': '默认配置',
    'en-US': 'Default',
    'ja-JP': 'デフォルト',
  },
  modelSearchPlaceholder: {
    'zh-CN': '搜索模型…',
    'en-US': 'Search models…',
    'ja-JP': 'モデルを検索…',
  },
  modelNoSearchMatch: {
    'zh-CN': '没有匹配的模型',
    'en-US': 'No matching models',
    'ja-JP': '一致するモデルがありません',
  },
  modelCountTag: {
    'zh-CN': '{count} 个',
    'en-US': '{count}',
    'ja-JP': '{count} 件',
  },
  effortDescDefault: {
    'zh-CN': '按模型默认策略平衡速度与思考深度',
    'en-US': 'Balances speed and reasoning depth automatically',
    'ja-JP': 'モデルの既定値で速度と思考の深さを自動調整',
  },
  effortDescMinimal: {
    'zh-CN': '极速直出，适合轻量问答与快速微调',
    'en-US': 'Fastest responses for quick edits and simple queries',
    'ja-JP': '最速レスポンス。簡単な質問や小さな修正向け',
  },
  effortDescLow: {
    'zh-CN': '快速响应，轻量推理，适合日常编码',
    'en-US': 'Fast with light reasoning for everyday coding',
    'ja-JP': '高速で軽量な推論。日常的なコーディング向け',
  },
  effortDescMedium: {
    'zh-CN': '均衡速度与推理深度，适合大多数任务',
    'en-US': 'Balanced speed and depth for most tasks',
    'ja-JP': '速度と深さのバランス型。多くのタスクに最適',
  },
  effortDescHigh: {
    'zh-CN': '深度推理，适合复杂架构、排错与重构',
    'en-US': 'Deep reasoning for complex design and debugging',
    'ja-JP': '深い推論。複雑な設計やデバッグに最適',
  },
  effortDescXhigh: {
    'zh-CN': '极限深度思考，适合最棘手的系统难题',
    'en-US': 'Maximum reasoning depth for the toughest problems',
    'ja-JP': '最大深度の思考。最も難解な課題向け',
  },
  effortFollowModelHint: {
    'zh-CN': '当前模型无可选推理强度',
    'en-US': 'No configurable reasoning effort for this model',
    'ja-JP': 'このモデルには推論強度の選択肢がありません',
  },
  modelSavedFeedback: {
    'zh-CN': '已保存',
    'en-US': 'Saved',
    'ja-JP': '保存しました',
  },
  effortQuickFastTitle: {
    'zh-CN': '快速档（最低推理强度）',
    'en-US': 'Fastest (lowest effort)',
    'ja-JP': '最速（最低推論強度）',
  },
  chooseModelTitle: {
    'zh-CN': '选择模型',
    'en-US': 'Choose model',
    'ja-JP': 'モデルを選択',
  },
  backLabel: {
    'zh-CN': '返回',
    'en-US': 'Back',
    'ja-JP': '戻る',
  },

  // FilePreviewPane
  fileReadFailed: {
    'zh-CN': '读取文件失败',
    'en-US': 'Failed to read file',
    'ja-JP': 'ファイルの読み込みに失敗しました',
  },
  fileQuoteRange: {
    'zh-CN': '引用 {range}',
    'en-US': 'Mention {range}',
    'ja-JP': '{range} を引用',
  },
  fileQuoteThisFile: {
    'zh-CN': '引用此文件',
    'en-US': 'Mention file',
    'ja-JP': 'このファイルを引用',
  },
  fileMention: {
    'zh-CN': '引用',
    'en-US': 'Mention',
    'ja-JP': '引用',
  },
  fileMentionRangeToChat: {
    'zh-CN': '引用 {range} 到对话',
    'en-US': 'Mention {range} in chat',
    'ja-JP': '{range} をチャットに引用',
  },
  fileMentionThisToChat: {
    'zh-CN': '引用此文件到对话',
    'en-US': 'Mention this file in chat',
    'ja-JP': 'このファイルをチャットに引用',
  },
  fileMentionPathToChat: {
    'zh-CN': '引用文件路径到对话',
    'en-US': 'Mention file path in chat',
    'ja-JP': 'ファイルパスをチャットに引用',
  },
  fileClickCopyPath: {
    'zh-CN': '点击复制路径：{path}',
    'en-US': 'Click to copy path: {path}',
    'ja-JP': 'クリックしてパスをコピー: {path}',
  },
  fileLineCountOne: {
    'zh-CN': '1 行',
    'en-US': '1 line',
    'ja-JP': '1 行',
  },
  fileLineCount: {
    'zh-CN': '{count} 行',
    'en-US': '{count} lines',
    'ja-JP': '{count} 行',
  },
  fileSaveToProjectTitle: {
    'zh-CN': '此文件位于外部 Agent 临时目录，点击复制到当前项目目录',
    'en-US': 'This file is in an external agent scratch folder. Click to copy it to the project folder.',
    'ja-JP': 'このファイルは外部エージェントの一時フォルダにあります。クリックしてプロジェクトフォルダにコピーします。',
  },
  fileSaveToProject: {
    'zh-CN': '保存到项目目录',
    'en-US': 'Save to project',
    'ja-JP': 'プロジェクトに保存',
  },
  fileMdRenderedTitle: {
    'zh-CN': '阅读模式',
    'en-US': 'Reader mode',
    'ja-JP': '閲覧モード',
  },
  fileMdRendered: {
    'zh-CN': '阅读',
    'en-US': 'Read',
    'ja-JP': '閲覧',
  },
  fileMdSourceTitle: {
    'zh-CN': '源码模式',
    'en-US': 'Source mode',
    'ja-JP': 'ソースモード',
  },
  fileMdSource: {
    'zh-CN': '源码',
    'en-US': 'Source',
    'ja-JP': 'ソース',
  },
  fileSoftWrapOffTitle: {
    'zh-CN': '关闭自动换行',
    'en-US': 'Disable word wrap',
    'ja-JP': '折り返しをオフ',
  },
  fileSoftWrapOnTitle: {
    'zh-CN': '开启自动换行',
    'en-US': 'Enable word wrap',
    'ja-JP': '折り返しをオン',
  },
  fileSoftWrap: {
    'zh-CN': '换行',
    'en-US': 'Wrap',
    'ja-JP': '折り返し',
  },
  fileImageActualTitle: {
    'zh-CN': '查看原始尺寸',
    'en-US': 'View actual size',
    'ja-JP': '元のサイズで表示',
  },
  fileImageFitTitle: {
    'zh-CN': '适应窗口',
    'en-US': 'Fit to window',
    'ja-JP': 'ウィンドウに合わせる',
  },
  fileImageFit: {
    'zh-CN': '适应窗口',
    'en-US': 'Fit',
    'ja-JP': 'フィット',
  },
  fileCopyContentTitle: {
    'zh-CN': '复制文件内容',
    'en-US': 'Copy file contents',
    'ja-JP': 'ファイル内容をコピー',
  },
  fileReloadTitle: {
    'zh-CN': '重新读取文件',
    'en-US': 'Reload file',
    'ja-JP': 'ファイルを再読み込み',
  },
  openInDefaultAppTitle: {
    'zh-CN': '用系统默认应用打开',
    'en-US': 'Open in default app',
    'ja-JP': 'デフォルトアプリで開く',
  },
  openInDefaultApp: {
    'zh-CN': '用默认应用打开',
    'en-US': 'Open with default app',
    'ja-JP': 'デフォルトアプリで開く',
  },
  fileTruncatedNotice: {
    'zh-CN': '文件体积较大（{size}），当前仅展示前 1 MB 内容。',
    'en-US': 'Large file ({size}). Showing the first 1 MB only.',
    'ja-JP': 'ファイルサイズが大きいため（{size}）、先頭 1 MB のみ表示しています。',
  },
  openInExternalEditor: {
    'zh-CN': '用外部编辑器打开',
    'en-US': 'Open externally',
    'ja-JP': '外部エディタで開く',
  },
  fileLoading: {
    'zh-CN': '正在读取文件…',
    'en-US': 'Loading file…',
    'ja-JP': 'ファイルを読み込み中…',
  },
  filePreviewUnavailable: {
    'zh-CN': '无法预览此文件',
    'en-US': 'Unable to preview this file',
    'ja-JP': 'このファイルをプレビューできません',
  },
  filePreviewUnavailableDesc: {
    'zh-CN': '文件可能已被移动或超出当前目录范围',
    'en-US': 'The file may have been moved or is outside the current folder.',
    'ja-JP': 'ファイルが移動されたか、現在のフォルダの範囲外にある可能性があります。',
  },
  fileBinaryNotice: {
    'zh-CN': '二进制文件（{size}），暂不支持内置文本预览',
    'en-US': 'Binary file ({size}). Built-in text preview is not available.',
    'ja-JP': 'バイナリファイル（{size}）。内蔵テキストプレビューには対応していません。',
  },
  fileShowMoreLines: {
    'zh-CN': '显示更多行（剩余 {count} 行）',
    'en-US': 'Show more lines ({count} remaining)',
    'ja-JP': 'さらに表示（残り {count} 行）',
  },
  fileShowAllLines: {
    'zh-CN': '显示全部 {count} 行',
    'en-US': 'Show all {count} lines',
    'ja-JP': '全 {count} 行を表示',
  },
  fileFindPlaceholder: {
    'zh-CN': '在文件中查找…',
    'en-US': 'Find in file…',
    'ja-JP': 'ファイル内を検索…',
  },
  fileFindTitle: {
    'zh-CN': '在文件中查找 (⌘F)',
    'en-US': 'Find in file (⌘F)',
    'ja-JP': 'ファイル内検索 (⌘F)',
  },
  fileFindPrev: {
    'zh-CN': '上一个匹配',
    'en-US': 'Previous match',
    'ja-JP': '前の一致',
  },
  fileFindNext: {
    'zh-CN': '下一个匹配',
    'en-US': 'Next match',
    'ja-JP': '次の一致',
  },
  fileFindClose: {
    'zh-CN': '关闭查找',
    'en-US': 'Close find',
    'ja-JP': '検索を閉じる',
  },
  fileFindNoMatches: {
    'zh-CN': '无匹配',
    'en-US': 'No matches',
    'ja-JP': '一致なし',
  },
  fileLineSelectTitle: {
    'zh-CN': '点击选中行，Shift+点击选中范围',
    'en-US': 'Click to select line, Shift+click for range',
    'ja-JP': 'クリックで行選択・Shift+クリックで範囲選択',
  },
  diffPrevFile: {
    'zh-CN': '上一个文件 (Alt+[)',
    'en-US': 'Previous file (Alt+[)',
    'ja-JP': '前のファイル (Alt+[)',
  },
  diffNextFile: {
    'zh-CN': '下一个文件 (Alt+])',
    'en-US': 'Next file (Alt+])',
    'ja-JP': '次のファイル (Alt+])',
  },
  diffPrevHunk: {
    'zh-CN': '上一个变更块 (k)',
    'en-US': 'Previous hunk (k)',
    'ja-JP': '前のハンク (k)',
  },
  diffNextHunk: {
    'zh-CN': '下一个变更块 (j)',
    'en-US': 'Next hunk (j)',
    'ja-JP': '次のハンク (j)',
  },
  diffExpandHunkLines: {
    'zh-CN': '展开 {count} 行',
    'en-US': 'Expand {count} lines',
    'ja-JP': '{count} 行を展開',
  },
  diffCollapseHunkLines: {
    'zh-CN': '收起变更块',
    'en-US': 'Collapse hunk',
    'ja-JP': '折りたたむ',
  },

  // FileTreeTab
  treeCannotReadDir: {
    'zh-CN': '无法读取目录',
    'en-US': 'Unable to read folder',
    'ja-JP': 'フォルダを読み込めません',
  },
  treeReadDirFailed: {
    'zh-CN': '读取目录失败',
    'en-US': 'Failed to read folder',
    'ja-JP': 'フォルダの読み込みに失敗しました',
  },
  treeUnboundTitle: {
    'zh-CN': '尚未绑定项目目录',
    'en-US': 'No project folder linked',
    'ja-JP': 'プロジェクトフォルダ未紐付け',
  },
  treeUnboundDesc: {
    'zh-CN': '绑定目录后可在右侧直接预览，或拖到中间栏分屏查看。',
    'en-US': 'Link a folder to preview files here or drag them to the center pane for split view.',
    'ja-JP': 'フォルダを紐付けると右パネルでプレビューしたり、中央にドラッグして分割表示できます。',
  },
  treeBindLocalFolder: {
    'zh-CN': '绑定本地目录',
    'en-US': 'Link local folder',
    'ja-JP': 'ローカルフォルダを紐付け',
  },
  treeEmptyDir: {
    'zh-CN': '空目录',
    'en-US': 'Empty folder',
    'ja-JP': '空のフォルダ',
  },
  treeFileItemTitle: {
    'zh-CN': '{path}（点击右侧预览 · 拖至中间分屏或拖入输入框引用）',
    'en-US': '{path} (click to preview · drag to split or drop into composer to mention)',
    'ja-JP': '{path}（クリックでプレビュー・中央にドラッグで分割表示・入力欄にドロップで引用）',
  },
  treeDiffMultiBranchTitle: {
    'zh-CN': '{count} 个分支同时改动，点击查看 {agent} 的 Diff',
    'en-US': 'Modified in {count} branches. Click to view diff for {agent}.',
    'ja-JP': '{count} ブランチで変更あり。クリックして {agent} の差分を表示',
  },
  treeDiffSingleBranchTitle: {
    'zh-CN': '{agent} 改动，点击审查 Diff',
    'en-US': 'Modified by {agent}. Click to review diff.',
    'ja-JP': '{agent} が変更。クリックして差分を確認',
  },
  treeMentionFileTitle: {
    'zh-CN': '引用此文件到聊天输入框',
    'en-US': 'Mention this file in composer',
    'ja-JP': 'このファイルをチャット入力欄に引用',
  },
  treeMentionFileAria: {
    'zh-CN': '引用 {name} 到聊天',
    'en-US': 'Mention {name} in chat',
    'ja-JP': '{name} をチャットに引用',
  },
  scratchPill: {
    'zh-CN': '临时目录',
    'en-US': 'Scratch',
    'ja-JP': '一時',
  },
  treeRefreshTitle: {
    'zh-CN': '刷新文件树',
    'en-US': 'Refresh file tree',
    'ja-JP': 'ファイルツリーを更新',
  },
  treeOpenScratchInFinderTitle: {
    'zh-CN': '在 Finder 中打开临时目录 ({path})',
    'en-US': 'Open scratch folder in Finder ({path})',
    'ja-JP': 'Finder で一時フォルダを開く ({path})',
  },
  treeFilterPlaceholder: {
    'zh-CN': '筛选文件…',
    'en-US': 'Filter files…',
    'ja-JP': 'ファイルを絞り込み…',
  },
  treeClearSearchAria: {
    'zh-CN': '清除搜索',
    'en-US': 'Clear search',
    'ja-JP': '検索をクリア',
  },
  treeNoMatchingFiles: {
    'zh-CN': '没有匹配的文件',
    'en-US': 'No matching files',
    'ja-JP': '一致するファイルがありません',
  },
  treeScratchEmptyTitle: {
    'zh-CN': '临时目录为空',
    'en-US': 'Scratch folder is empty',
    'ja-JP': '一時フォルダは空です',
  },
  treeScratchEmptyDesc: {
    'zh-CN': '成员与终端产生的文件保存在独立临时目录。',
    'en-US': 'Files from agents and terminals are stored in an isolated scratch folder.',
    'ja-JP': 'メンバーやターミナルの作成ファイルは独立した一時フォルダに保存されます。',
  },
  treePromoteToProject: {
    'zh-CN': '转为项目',
    'en-US': 'Convert to project',
    'ja-JP': 'プロジェクト化',
  },
  treePromoteToProjectShort: {
    'zh-CN': '转为项目',
    'en-US': 'Promote',
    'ja-JP': 'プロジェクト化',
  },
  treeBindFolder: {
    'zh-CN': '绑定目录',
    'en-US': 'Link folder',
    'ja-JP': 'フォルダ紐付け',
  },
  treeBindFolderShort: {
    'zh-CN': '绑定目录',
    'en-US': 'Link',
    'ja-JP': '紐付け',
  },
  treeRootEmpty: {
    'zh-CN': '目录为空',
    'en-US': 'Folder is empty',
    'ja-JP': 'フォルダは空です',
  },
  treeNoGitScratch: {
    'zh-CN': '无 Git · 临时目录',
    'en-US': 'No Git · Scratch',
    'ja-JP': 'Git なし · 一時',
  },

  // RemoteRoomView
  remoteGuestAuthor: {
    'zh-CN': '访客用户',
    'en-US': 'Guest',
    'ja-JP': 'ゲスト',
  },
  remoteBannerTitle: {
    'zh-CN': '远端联机',
    'en-US': 'Remote session',
    'ja-JP': 'リモート接続',
  },
  remoteStatusLive: {
    'zh-CN': '实时',
    'en-US': 'Live',
    'ja-JP': 'ライブ',
  },
  remoteStatusReconnecting: {
    'zh-CN': '重连中',
    'en-US': 'Reconnecting',
    'ja-JP': '再接続中',
  },
  remoteAuthorLabel: {
    'zh-CN': '· 你的署名：{name}',
    'en-US': '· Display name: {name}',
    'ja-JP': '· 表示名: {name}',
  },
  remoteRefreshNow: {
    'zh-CN': '立即刷新',
    'en-US': 'Refresh now',
    'ja-JP': '今すぐ更新',
  },
  remoteDisconnect: {
    'zh-CN': '断开联机',
    'en-US': 'Disconnect',
    'ja-JP': '切断',
  },
  remoteRoomMembersCount: {
    'zh-CN': '房间成员 ({count})',
    'en-US': 'Room members ({count})',
    'ja-JP': 'ルームメンバー ({count})',
  },
  remoteBadge: {
    'zh-CN': '远端',
    'en-US': 'Remote',
    'ja-JP': 'リモート',
  },
  roleLead: {
    'zh-CN': '主控',
    'en-US': 'Lead',
    'ja-JP': 'リード',
  },
  roleWorker: {
    'zh-CN': '协作者',
    'en-US': 'Worker',
    'ja-JP': 'ワーカー',
  },
  rolePeer: {
    'zh-CN': '成员',
    'en-US': 'Peer',
    'ja-JP': 'ピア',
  },
  agentStatusIdle: {
    'zh-CN': '空闲',
    'en-US': 'Idle',
    'ja-JP': '待機',
  },
  agentStatusListening: {
    'zh-CN': '监听中',
    'en-US': 'Listening',
    'ja-JP': '受信待機',
  },
  agentStatusThinking: {
    'zh-CN': '思考中',
    'en-US': 'Thinking',
    'ja-JP': '思考中',
  },
  agentStatusWorking: {
    'zh-CN': '工作中',
    'en-US': 'Working',
    'ja-JP': '作業中',
  },
  agentStatusWaitingApproval: {
    'zh-CN': '待审批',
    'en-US': 'Pending approval',
    'ja-JP': '承認待ち',
  },
  agentStatusError: {
    'zh-CN': '错误',
    'en-US': 'Error',
    'ja-JP': 'エラー',
  },
  agentStatusOffline: {
    'zh-CN': '离线',
    'en-US': 'Offline',
    'ja-JP': 'オフライン',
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
  roomStatusActive: {
    'zh-CN': '运行中',
    'en-US': 'Active',
    'ja-JP': '稼働中',
  },
  roomStatusPaused: {
    'zh-CN': '已暂停',
    'en-US': 'Paused',
    'ja-JP': '一時停止',
  },
  roomStatusStopped: {
    'zh-CN': '已停止',
    'en-US': 'Stopped',
    'ja-JP': '停止',
  },
  remoteRoomMode: {
    'zh-CN': '模式：{mode}',
    'en-US': 'Mode: {mode}',
    'ja-JP': 'モード: {mode}',
  },
  remoteRoomStatus: {
    'zh-CN': '状态：{status}',
    'en-US': 'Status: {status}',
    'ja-JP': 'ステータス: {status}',
  },
  reply: {
    'zh-CN': '回复',
    'en-US': 'Reply',
    'ja-JP': '返信',
  },
  remoteSendFailed: {
    'zh-CN': '发送失败：{message}',
    'en-US': 'Failed to send: {message}',
    'ja-JP': '送信に失敗しました: {message}',
  },
  remoteDismissSendErrorAria: {
    'zh-CN': '关闭发送错误',
    'en-US': 'Dismiss send error',
    'ja-JP': '送信エラーを閉じる',
  },
  remoteMessagePlaceholder: {
    'zh-CN': '写远端消息…',
    'en-US': 'Write a remote message…',
    'ja-JP': 'リモートメッセージを入力…',
  },
  remoteReplyPlaceholder: {
    'zh-CN': '写回复…',
    'en-US': 'Write a reply…',
    'ja-JP': '返信を入力…',
  },
  remoteReplyLabel: {
    'zh-CN': '回复 #{id}',
    'en-US': 'Reply to #{id}',
    'ja-JP': '#{id} へ返信',
  },

  // TerminalPane
  terminalProcessExited: {
    'zh-CN': '进程已结束，退出码 {code}',
    'en-US': 'Process exited with code {code}',
    'ja-JP': 'プロセスが終了しました（終了コード {code}）',
  },
  terminalExitedBadge: {
    'zh-CN': '已退出 ({code})',
    'en-US': 'Exited ({code})',
    'ja-JP': '終了 ({code})',
  },
  terminalClearTitle: {
    'zh-CN': '清屏',
    'en-US': 'Clear terminal',
    'ja-JP': '画面をクリア',
  },
  terminalRestartTitle: {
    'zh-CN': '重开终端会话',
    'en-US': 'Restart terminal session',
    'ja-JP': 'ターミナルセッションを再起動',
  },
  terminalRestart: {
    'zh-CN': '重启',
    'en-US': 'Restart',
    'ja-JP': '再起動',
  },
});
