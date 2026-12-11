import fs from 'node:fs';
import path from 'node:path';
import type { ResolvedLocale } from '../../shared/i18n';
import type { NativeLeadKit, Room, TeamMemberSummary } from '../../shared/types';

export const UKIHASHI_TEAM_START = '<!-- UKIHASHI_TEAM_START -->';
export const UKIHASHI_TEAM_END = '<!-- UKIHASHI_TEAM_END -->';

export type LeadRulesTargetFile = 'AGENTS.md' | 'CLAUDE.md';

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  return count;
}

function inspectManagedMarkers(raw: string): {
  status: 'none' | 'valid' | 'corrupted';
  startCount: number;
  endCount: number;
  startIdx: number;
  endIdx: number;
} {
  const startCount = countOccurrences(raw, UKIHASHI_TEAM_START);
  const endCount = countOccurrences(raw, UKIHASHI_TEAM_END);
  const startIdx = raw.indexOf(UKIHASHI_TEAM_START);
  const endIdx = raw.indexOf(UKIHASHI_TEAM_END);

  if (startCount === 0 && endCount === 0) {
    return { status: 'none', startCount, endCount, startIdx, endIdx };
  }
  if (startCount === 1 && endCount === 1 && startIdx !== -1 && endIdx > startIdx) {
    return { status: 'valid', startCount, endCount, startIdx, endIdx };
  }
  return { status: 'corrupted', startCount, endCount, startIdx, endIdx };
}

function hasManagedBlock(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const raw = fs.readFileSync(filePath, 'utf8');
    return inspectManagedMarkers(raw).status === 'valid';
  } catch {
    return false;
  }
}

function summarizeProvider(
  provider: TeamMemberSummary['provider'],
  locale: ResolvedLocale = 'zh-CN'
): string {
  switch (provider) {
    case 'codex_app_server':
      return 'Codex App Server';
    case 'codex_cli':
      return 'Codex CLI';
    case 'claude_cli':
      return 'Claude CLI';
    case 'deepseek_cli':
      return 'DeepSeek Harness CLI';
    case 'antigravity_cli':
      return 'Antigravity CLI';
    case 'acp_cli':
      return 'ACP';
    case 'openai_api':
      return 'OpenAI API';
    case 'gemini_api':
      return 'Gemini API';
    case 'custom_cli':
      return 'CLI';
    case 'mcp_external':
      return locale === 'en-US'
        ? 'External MCP Window'
        : locale === 'ja-JP'
          ? '外部 MCP ウィンドウ'
          : '外部 MCP 窗口';
    case 'mock':
      return 'Mock';
  }
}

export function buildNativeLeadKit(params: {
  room: Room;
  members: TeamMemberSummary[];
  locale?: ResolvedLocale;
}): NativeLeadKit {
  const { room, members } = params;
  const locale: ResolvedLocale = params.locale ?? 'zh-CN';
  const directMembers = members.filter((m) => m.canDirectInvoke);
  const roster = directMembers.length > 0 ? directMembers : members;
  const separator = locale === 'en-US' ? ', ' : '、';
  const fallbackRosterName =
    locale === 'en-US' ? 'room teammates' : locale === 'ja-JP' ? 'ルーム内メンバー' : '房间内成员';
  const namesList = roster.map((m) => m.name).join(separator) || fallbackRosterName;

  const quickPrompt =
    locale === 'en-US'
      ? `You are connected to Ukihashi teammates (${namesList}, room "${room.name}", roomId: "${room.id}"). When I mention teammates or ask for multi-agent implementation/review, call ukihashi_ask_agent (supports concurrent agentNames; pass only this task's instruction by default to reduce noise) and present each teammate's key response, modified files, and branch in full. Call ukihashi_inspect_worktree to inspect code changes, and ukihashi_handoff to transfer unfinished work or take over a disconnected window.`
      : locale === 'ja-JP'
        ? `Ukihashi のチームメンバー（${namesList}、ルーム「${room.name}」、roomId: "${room.id}"）に接続済みです。メンバーを指名したり複数 Agent での実装・レビューを依頼した際は、ukihashi_ask_agent（agentNames による並列実行可、ノイズ削減のため既定では今回の指示のみ送信）でタスクを割り当て、各メンバーの主な回答・変更ファイル・ブランチをそのまま共有してください。差分確認には ukihashi_inspect_worktree、未完了タスクの引き継ぎや切断時の引き取りには ukihashi_handoff を使用してください。`
        : `你已接入 Ukihashi 协作成员（${namesList}，房间「${room.name}」，roomId: "${room.id}"）。当我点名队友或需要多 Agent 实现、评审时，直接调用 ukihashi_ask_agent（支持 agentNames 并发，默认仅传本次任务指令以减少噪音）派发任务，并将每位队友的关键回复原文、改动文件与分支完整展示给我；验收代码改动时调用 ukihashi_inspect_worktree；需要跨队友移交未完成任务或窗口断线接管时调用 ukihashi_handoff。`;

  const emptyMemberLine =
    locale === 'en-US'
      ? '- *(No members added to this Ukihashi room yet — call `ukihashi_list_team` for the latest roster)*'
      : locale === 'ja-JP'
        ? '- *（Ukihashi ルームにメンバーが未追加です。`ukihashi_list_team` で最新一覧を取得してください）*'
        : '- *(尚未在 Ukihashi 房间中添加成员，调用 `ukihashi_list_team` 获取最新列表)*';

  const workspaceLabels = {
    'en-US': { remote: 'remote workspace', scratch: 'shared scratch directory', shared: 'project directory', pending: 'worktree pending', branch: 'worktree branch' },
    'zh-CN': { remote: '远程工作目录', scratch: '共享临时目录', shared: '项目目录', pending: '工作树尚待确认', branch: '工作树分支' },
    'ja-JP': { remote: 'リモート作業ディレクトリ', scratch: '共有の一時ディレクトリ', shared: 'プロジェクトディレクトリ', pending: 'Worktree 未確認', branch: 'Worktree ブランチ' },
  }[locale];
  const memberLines =
    roster.length > 0
      ? roster.map((m) => {
          const roleNote = m.systemPrompt?.trim()
            ? ` — ${m.systemPrompt.trim().replace(/\s+/g, ' ').slice(0, 90)}`
            : '';
          let workspace = workspaceLabels.shared;
          if (m.isRemote) workspace = workspaceLabels.remote;
          else if (!room.repoPath) workspace = workspaceLabels.scratch;
          else if (m.worktreePath && m.branchName && path.resolve(m.worktreePath) !== path.resolve(room.repoPath) && fs.existsSync(m.worktreePath)) {
            workspace = `${workspaceLabels.branch} \`${m.branchName}\``;
          } else if (room.autoWorktree) workspace = workspaceLabels.pending;
          return `- **${m.name}** (\`${summarizeProvider(m.provider, locale)}\`) — ${workspace}${roleNote}`;
        })
      : [emptyMemberLine];

  const autoRecruitEnabled =
    room.mode === 'coordinator' && room.coordinatorWorkerMode === 'auto';

  const rulesMarkdown = (
    locale === 'en-US'
      ? [
          UKIHASHI_TEAM_START,
          `## Ukihashi Collaboration Team (Room: ${room.name})`,
          '',
          `This project is connected to Ukihashi local MCP (\`roomId: "${room.id}"\`). As Lead, you can directly dispatch the following teammates from this window:`,
          ...memberLines,
          '',
          '### Coordination Guidelines',
          '1. To delegate work or consult teammates, call `ukihashi_ask_agent` (`agentName` for one, `agentNames` for parallel calls). Pass only this task\'s `message` by default (`includeRecentContext: true` only when recent chat history is truly needed). If it returns `status: "running"`, poll with `ukihashi_poll_job`.',
          '2. **Show teammate outputs faithfully**: Present each teammate\'s key findings and quotes clearly (avoid over-compressing into a single sentence), along with their modified files, branch, and any conflict warnings.',
          '3. To inspect changes, call `ukihashi_inspect_worktree` for exact file lists and diffs; follow up with `ukihashi_ask_agent` to request revisions (session context is preserved automatically).',
          '4. **Structured handoffs & takeover**: To hand off unfinished work/branches or take over a disconnected external window, call `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)`. When receiving a handoff notice, read it first via `ukihashi_handoff(action: "get", handoffId)`.',
          ...(autoRecruitEnabled
            ? [
                '5. **Autonomous agent recruiting**: Enabled for this room — call `ukihashi_list_team` to inspect `availableToRecruit` local agents and call `ukihashi_recruit_agent` (or `ukihashi_ask_agent` directly with an installed agent name) to recruit specialists on demand.',
              ]
            : []),
          UKIHASHI_TEAM_END,
        ]
      : locale === 'ja-JP'
        ? [
            UKIHASHI_TEAM_START,
            `## Ukihashi 協調チーム（ルーム：${room.name}）`,
            '',
            `このプロジェクトは Ukihashi ローカル MCP（\`roomId: "${room.id}"\`）に接続されています。リードとして本ウィンドウから以下のメンバーを直接呼び出せます：`,
            ...memberLines,
            '',
            '### 連携ルール',
            '1. タスク依頼や意見照会には `ukihashi_ask_agent`（単体は `agentName`、並列は `agentNames`）を呼び出します。ノイズ削減のため既定では今回の `message` のみ渡し、直近履歴が必要な場合のみ `includeRecentContext: true` を指定してください。`status: "running"` の場合は `ukihashi_poll_job` で結果を取得します。',
            '2. **メンバーの回答をそのまま提示**：取得した各メンバーの重要な原文・結論・変更ファイル・ブランチ・競合警告をユーザーへ明確に共有してください（1 行に過度圧縮しないこと）。',
            '3. 変更レビューには `ukihashi_inspect_worktree` を使用し、修正依頼は引き続き `ukihashi_ask_agent` で追問してください（セッション文脈は自動継続されます）。',
            '4. **引き継ぎと切断時の引き取り**：未完了タスク／ブランチの移管や切断ウィンドウの引き取り時は `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)` を呼び出し、引き継ぎ通知を受けたらまず `ukihashi_handoff(action: "get", handoffId)` で内容を確認してください。',
            ...(autoRecruitEnabled
              ? [
                  '5. **自律的なメンバー招集**：本ルームでは有効です。`ukihashi_list_team` の `availableToRecruit` を確認し、必要に応じて `ukihashi_recruit_agent`（または導入済み名で直接 `ukihashi_ask_agent`）を呼び出して専門メンバーを追加できます。',
                ]
              : []),
            UKIHASHI_TEAM_END,
          ]
        : [
            UKIHASHI_TEAM_START,
            `## Ukihashi 协作团队（房间：${room.name}）`,
            '',
            `当前项目已接入 Ukihashi 本地 MCP（\`roomId: "${room.id}"\`），你作为主控可直接在本窗口调度以下异构队友：`,
            ...memberLines,
            '',
            '### 调度约定',
            '1. 派发任务或向队友征询意见时，调用 `ukihashi_ask_agent`（单个传 `agentName`，并发传 `agentNames`）；默认仅传递本次 `message` 指令文本（确需附带近期群聊记录时传 `includeRecentContext: true`）；若返回 `status: "running"` 则调用 `ukihashi_poll_job` 获取结果。',
            '2. **直接呈现队友回复**：拿到结果后，向用户清晰展示每位队友的关键原话与核心结论（不要过度压缩成一句概括），并注明其改动文件、分支与冲突预警。',
            '3. 审查队友改动时，调用 `ukihashi_inspect_worktree` 查看真实文件清单与 Diff；如需返工，继续用 `ukihashi_ask_agent` 追问（自动延续该队友的会话上下文）。',
            '4. **主动交接与换人接管**：需要把未完成任务/分支转交给另一位队友，或某外部窗口断线需接管时，调用 `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)` 生成并同步结构化交接包；收到【任务移交】通知时先调用 `ukihashi_handoff(action: "get", handoffId)` 读取。',
            ...(autoRecruitEnabled
              ? [
                  '5. **自主选代理授权**：本房间已开启「允许主控自主选代理」——调用 `ukihashi_list_team` 可查看 `availableToRecruit` 本机可用代理池，按任务专长调用 `ukihashi_recruit_agent`（或直接对已安装的本机代理名调用 `ukihashi_ask_agent`）按需拉入执行代理。',
                ]
              : []),
            UKIHASHI_TEAM_END,
          ]
  ).join('\n');

  const repoPath = room.repoPath || null;
  const agentsMdInstalled = Boolean(repoPath && hasManagedBlock(path.join(repoPath, 'AGENTS.md')));
  const claudeMdInstalled = Boolean(repoPath && hasManagedBlock(path.join(repoPath, 'CLAUDE.md')));

  return {
    roomId: room.id,
    roomName: room.name,
    repoPath,
    members,
    quickPrompt,
    rulesMarkdown,
    agentsMdInstalled,
    claudeMdInstalled,
  };
}

/**
 * Idempotently inserts or updates ONLY the Ukihashi managed block inside project `AGENTS.md` or `CLAUDE.md`,
 * preserving 100% of the user's own project instructions outside the markers.
 */
export function upsertNativeLeadRulesFile(params: {
  repoPath: string;
  targetFile: LeadRulesTargetFile;
  rulesMarkdown: string;
  locale?: ResolvedLocale;
}): { ok: boolean; filePath: string; created: boolean; message: string } {
  const locale: ResolvedLocale = params.locale ?? 'zh-CN';
  if (params.targetFile !== 'AGENTS.md' && params.targetFile !== 'CLAUDE.md') {
    throw new Error(`不支持的目标规则文件: ${String(params.targetFile)}`);
  }
  const resolvedRepo = path.resolve(params.repoPath);
  if (!fs.existsSync(resolvedRepo) || !fs.statSync(resolvedRepo).isDirectory()) {
    throw new Error(`项目目录不存在: ${resolvedRepo}`);
  }

  const filePath = path.join(resolvedRepo, params.targetFile);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `${params.rulesMarkdown}\n`, 'utf8');
    return {
      ok: true,
      filePath,
      created: true,
      message:
        locale === 'en-US'
          ? `Created ${params.targetFile} with Ukihashi team rules`
          : locale === 'ja-JP'
            ? `${params.targetFile} を作成し、Ukihashi チームルールを書き込みました`
            : `已创建 ${params.targetFile} 并写入 Ukihashi 团队调度规则`,
    };
  }

  const existing = fs.readFileSync(filePath, 'utf8');
  const markers = inspectManagedMarkers(existing);

  if (markers.status === 'corrupted') {
    throw new Error(
      locale === 'en-US'
        ? `Corrupted Ukihashi markers in ${params.targetFile} (START: ${markers.startCount}, END: ${markers.endCount}). Aborted to avoid overwriting your custom rules.`
        : locale === 'ja-JP'
          ? `${params.targetFile} 内の Ukihashi マーカーが不整合です（START: ${markers.startCount}, END: ${markers.endCount}）。カスタムルール保護のため書き込みを中止しました。`
          : `检测到 ${params.targetFile} 中的 Ukihashi 规则标记不完整或重复（START: ${markers.startCount}, END: ${markers.endCount}），为避免覆盖你的自定义项目规则已中止写入；请先手工修复或清理残留标记后再重试。`
    );
  }

  let nextContent: string;
  if (markers.status === 'valid') {
    const before = existing.slice(0, markers.startIdx);
    const after = existing.slice(markers.endIdx + UKIHASHI_TEAM_END.length);
    nextContent = `${before}${params.rulesMarkdown}${after}`;
  } else {
    const sep = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    nextContent = `${existing}${sep}${params.rulesMarkdown}\n`;
  }

  fs.writeFileSync(filePath, nextContent, 'utf8');
  return {
    ok: true,
    filePath,
    created: false,
    message:
      locale === 'en-US'
        ? `Updated Ukihashi team rules in ${params.targetFile}`
        : locale === 'ja-JP'
          ? `${params.targetFile} の Ukihashi チームルールを更新しました`
          : `已同步更新 ${params.targetFile} 中的 Ukihashi 团队调度规则`,
  };
}
