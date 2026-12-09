import fs from 'node:fs';
import path from 'node:path';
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

function summarizeProvider(provider: TeamMemberSummary['provider']): string {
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
      return '外部 MCP 窗口';
    case 'mock':
      return 'Mock';
  }
}

export function buildNativeLeadKit(params: {
  room: Room;
  members: TeamMemberSummary[];
}): NativeLeadKit {
  const { room, members } = params;
  const directMembers = members.filter((m) => m.canDirectInvoke);
  const roster = directMembers.length > 0 ? directMembers : members;
  const namesList = roster.map((m) => m.name).join('、') || '房间内成员';

  const quickPrompt = `你已接入 Ukihashi 协作成员（${namesList}，房间「${room.name}」，roomId: "${room.id}"）。当我点名队友或需要多 Agent 实现、评审时，直接调用 ukihashi_ask_agent（支持 agentNames 并发，默认仅传本次任务指令以减少噪音）派发任务，并将每位队友的关键回复原文、改动文件与分支完整展示给我；验收代码改动时调用 ukihashi_inspect_worktree；需要跨队友移交未完成任务或窗口断线接管时调用 ukihashi_handoff。`;

  const memberLines =
    roster.length > 0
      ? roster.map((m) => {
          const roleNote = m.systemPrompt?.trim()
            ? ` — ${m.systemPrompt.trim().replace(/\s+/g, ' ').slice(0, 90)}`
            : '';
          return `- **${m.name}** (\`${summarizeProvider(m.provider)}\`)${roleNote}`;
        })
      : ['- *(尚未在 Ukihashi 房间中添加成员，调用 `ukihashi_list_team` 获取最新列表)*'];

  const rulesMarkdown = [
    UKIHASHI_TEAM_START,
    `## Ukihashi 协作团队（房间：${room.name}）`,
    '',
    `当前项目已接入 Ukihashi 本地 MCP（\`roomId: "${room.id}"\`），你作为主控可直接在本窗口调度以下异构队友（各自在独立 Git Worktree 中运行，不污染主工作区）：`,
    ...memberLines,
    '',
    '### 调度约定',
    '1. 派发任务或向队友征询意见时，调用 `ukihashi_ask_agent`（单个传 `agentName`，并发传 `agentNames`）；默认仅传递本次 `message` 指令文本（确需附带近期群聊记录时传 `includeRecentContext: true`）；若返回 `status: "running"` 则调用 `ukihashi_poll_job` 获取结果。',
    '2. **直接呈现队友回复**：拿到结果后，向用户清晰展示每位队友的关键原话与核心结论（不要过度压缩成一句概括），并注明其改动文件、分支与冲突预警。',
    '3. 审查队友改动时，调用 `ukihashi_inspect_worktree` 查看真实文件清单与 Diff；如需返工，继续用 `ukihashi_ask_agent` 追问（自动延续该队友的会话上下文）。',
    '4. **主动交接与换人接管**：需要把未完成任务/分支转交给另一位队友，或某外部窗口断线需接管时，调用 `ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)` 生成并同步结构化交接包；收到【任务移交】通知时先调用 `ukihashi_handoff(action: "get", handoffId)` 读取。',
    ...(room.mode === 'coordinator' && room.coordinatorWorkerMode === 'auto'
      ? [
          '5. **自主选代理授权**：本房间已开启「允许主控自主选代理」——调用 `ukihashi_list_team` 可查看 `availableToRecruit` 本机可用代理池，按任务专长调用 `ukihashi_recruit_agent`（或直接对已安装的本机代理名调用 `ukihashi_ask_agent`）按需拉入执行代理。',
        ]
      : []),
    UKIHASHI_TEAM_END,
  ].join('\n');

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
}): { ok: boolean; filePath: string; created: boolean; message: string } {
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
      message: `已创建 ${params.targetFile} 并写入 Ukihashi 团队调度规则`,
    };
  }

  const existing = fs.readFileSync(filePath, 'utf8');
  const markers = inspectManagedMarkers(existing);

  if (markers.status === 'corrupted') {
    throw new Error(
      `检测到 ${params.targetFile} 中的 Ukihashi 规则标记不完整或重复（START: ${markers.startCount}, END: ${markers.endCount}），为避免覆盖你的自定义项目规则已中止写入；请先手工修复或清理残留标记后再重试。`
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
    message: `已同步更新 ${params.targetFile} 中的 Ukihashi 团队调度规则`,
  };
}
