import crypto from 'node:crypto';
import type {
  AgentProfile,
  DeliverablePayload,
  HandoffPack,
  Message,
  Room,
  TaskItem,
} from '../../shared/types';

export const DEFAULT_HANDOFF_CHAR_BUDGET = 8_000;
const MIN_HANDOFF_CHAR_BUDGET = 1_200;
const MAX_HANDOFF_CHAR_BUDGET = 64_000;
const MAX_SINGLE_ENTRY_CHARS = 1_600;
const MAX_INITIAL_GOAL_CHARS = 800;
const MAX_SUMMARY_CHARS = 600;
const MAX_NEXT_STEP_CHARS = 220;
const MAX_CANDIDATE_MESSAGES = 12;
const LARGE_CODE_BLOCK_CHARS = 420;

export function resolveHandoffCharBudget(override?: number | null): number {
  const raw =
    typeof override === 'number' && Number.isFinite(override)
      ? override
      : Number(process.env.UKIHASHI_HANDOFF_CHAR_BUDGET);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_HANDOFF_CHAR_BUDGET;
  return Math.min(Math.max(Math.floor(raw), MIN_HANDOFF_CHAR_BUDGET), MAX_HANDOFF_CHAR_BUDGET);
}

function stripControlTags(raw: string): string {
  return raw
    .replace(/^\s*\[(?:DONE|NEED_USER|NO_ACTION)\]\s*$/gim, '')
    .replace(/\[(?:DONE|NEED_USER|NO_ACTION)\]/gi, '');
}

function collapseLargeCodeBlocks(raw: string, msgId?: number): string {
  return raw.replace(/```[\s\S]*?```/g, (block) => {
    if (block.length <= LARGE_CODE_BLOCK_CHARS) return block;
    const inner = block.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
    const lineCount = inner ? inner.split('\n').length : 0;
    const ref = msgId && msgId > 0 ? `，完整见 #${msgId}` : '';
    return `[代码片段，共 ${lineCount} 行${ref}]`;
  });
}

function normalizeMultiline(raw: string, msgId?: number): string {
  return collapseLargeCodeBlocks(stripControlTags(raw), msgId)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeInline(raw: string, msgId?: number): string {
  return collapseLargeCodeBlocks(stripControlTags(raw), msgId)
    .replace(/```[^\n]*\n?([\s\S]*?)\n?```/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function balanceMarkdownBackticks(text: string): string {
  let out = text;

  // Handle unclosed triple-backtick fences first
  const fenceMatches = Array.from(out.matchAll(/```/g));
  if (fenceMatches.length % 2 === 1) {
    const lastFenceIdx = fenceMatches[fenceMatches.length - 1].index ?? -1;
    if (lastFenceIdx >= Math.floor(out.length * 0.4)) {
      out = out.slice(0, lastFenceIdx).trimEnd();
    } else if (lastFenceIdx >= 0) {
      out = `${out}\n\`\`\``;
    }
  }

  // Count single inline backticks outside balanced triple-backtick fences
  let inFence = false;
  let inlineCount = 0;
  let lastInlineIdx = -1;
  for (let i = 0; i < out.length; i += 1) {
    if (out.startsWith('```', i)) {
      inFence = !inFence;
      i += 2;
      continue;
    }
    if (!inFence && out[i] === '`') {
      inlineCount += 1;
      lastInlineIdx = i;
    }
  }

  if (inlineCount % 2 === 1 && lastInlineIdx >= 0) {
    if (out.length - lastInlineIdx <= 64 && lastInlineIdx >= Math.floor(out.length * 0.35)) {
      out = out.slice(0, lastInlineIdx).replace(/[\s([{:：、，,/]+$/, '').trimEnd();
    } else {
      out = `${out}\``;
    }
  }

  return out;
}

/**
 * Truncates text at natural paragraph / line / sentence boundaries and balances
 * any unclosed Markdown backticks so handoff entries never stop mid-token.
 */
export function truncateAtBoundary(
  raw: string,
  maxLen: number
): { text: string; truncated: boolean } {
  const clean = raw.trim();
  if (!clean || maxLen <= 0) return { text: '', truncated: false };
  if (clean.length <= maxLen) return { text: clean, truncated: false };

  let end = maxLen;
  // Avoid splitting a UTF-16 surrogate pair
  if (end > 0) {
    const code = clean.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  const slice = clean.slice(0, end);
  const strongFloor = Math.floor(end * 0.45);
  const softFloor = Math.floor(end * 0.7);

  let cutIdx = -1;

  // 1. Prefer strong natural boundaries: paragraph break, sentence end, line break
  const lastPara = slice.lastIndexOf('\n\n');
  if (lastPara >= strongFloor) {
    cutIdx = Math.max(cutIdx, lastPara);
  }

  for (let i = slice.length - 1; i >= strongFloor; i -= 1) {
    const ch = slice[i];
    if (ch === '。' || ch === '！' || ch === '？' || ch === '；') {
      cutIdx = Math.max(cutIdx, i + 1);
      break;
    }
    if (
      (ch === '.' || ch === '!' || ch === '?' || ch === ';') &&
      (i + 1 === slice.length || slice[i + 1] === ' ' || slice[i + 1] === '\n')
    ) {
      cutIdx = Math.max(cutIdx, i + 1);
      break;
    }
  }

  if (cutIdx < strongFloor) {
    const lastNl = slice.lastIndexOf('\n');
    if (lastNl >= strongFloor) {
      cutIdx = lastNl;
    }
  }

  // 2. Fallback to soft clause / word boundaries
  if (cutIdx < strongFloor) {
    for (let i = slice.length - 1; i >= softFloor; i -= 1) {
      const ch = slice[i];
      if (ch === '，' || ch === '、' || ch === '：') {
        cutIdx = i;
        break;
      }
      if ((ch === ',' || ch === ':') && (i + 1 === slice.length || slice[i + 1] === ' ')) {
        cutIdx = i;
        break;
      }
      if (ch === ' ' && cutIdx === -1) {
        cutIdx = i;
      }
    }
  }

  const candidate = (cutIdx >= strongFloor ? slice.slice(0, cutIdx) : slice).trimEnd();
  const balanced = balanceMarkdownBackticks(candidate);
  const completeSentence = /[。！？.!?]$/.test(balanced) && !balanced.endsWith('```');
  const finalText = completeSentence ? balanced : `${balanced.replace(/[，、：,:;\s]+$/, '')}…`;
  return { text: finalText, truncated: true };
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatMessageContent(msg: Message): string {
  const deliv = msg.metadata?.deliverable as DeliverablePayload | undefined;
  if (deliv?.summary?.trim()) {
    const parts: string[] = [normalizeMultiline(deliv.summary, msg.id)];
    if (Array.isArray(deliv.filesModified) && deliv.filesModified.length > 0) {
      parts.push(`改动文件：${deliv.filesModified.slice(0, 12).join(', ')}`);
    }
    if (deliv.verification?.trim()) {
      parts.push(`验证：${normalizeInline(deliv.verification, msg.id)}`);
    }
    if (deliv.knownIssues?.trim()) {
      parts.push(`已知问题：${normalizeInline(deliv.knownIssues, msg.id)}`);
    }
    return parts.join('\n');
  }
  return normalizeMultiline(msg.body, msg.id);
}

function formatFirstSentenceInline(msg: Message, maxLen: number): string {
  const deliv = msg.metadata?.deliverable as DeliverablePayload | undefined;
  const raw = normalizeInline(deliv?.summary?.trim() || msg.body, msg.id);
  return truncateAtBoundary(raw, maxLen).text;
}

function isMessageRelevantToAgent(msg: Message, agentNameLower: string): boolean {
  if (msg.author.trim().toLowerCase() === agentNameLower) return true;
  if (msg.mentions.some((x) => x.trim().toLowerCase() === agentNameLower)) return true;
  if (
    Array.isArray(msg.metadata?.targets) &&
    (msg.metadata.targets as unknown[]).some(
      (t) => typeof t === 'string' && t.trim().toLowerCase() === agentNameLower
    )
  ) {
    return true;
  }
  return false;
}

export interface PriorHandoffRef {
  id: string;
  fromAgent: string;
  toAgent: string | null;
  summary: string;
  createdAt: string;
}

export interface BuildHandoffPackParams {
  room: Room;
  agents: AgentProfile[];
  tasks: TaskItem[];
  messages: Message[];
  fromAgent: string;
  toAgent?: string | null;
  taskId?: string | null;
  summary?: string | null;
  nextSteps?: string[] | null;
  worktreeInfo?: {
    branchName: string | null;
    baseBranch: string | null;
    worktreePath: string | null;
    changedFiles: string[];
    diffStat: string;
  } | null;
  priorHandoff?: PriorHandoffRef | null;
  maxChars?: number | null;
  isRemote?: boolean;
}

/**
 * Builds a structured, token/char-budgeted HandoffPack (T3 Code-inspired head + tail replay)
 * usable both as an MCP JSON payload and as a ready-to-paste clipboard prompt.
 * Preserves full recent messages within budget, drops older middle turns first, and truncates
 * oversized single messages only at natural sentence/line boundaries with balanced backticks.
 */
export function buildHandoffPack(params: BuildHandoffPackParams): HandoffPack {
  const { room, agents, tasks, messages } = params;
  const charBudget = resolveHandoffCharBudget(params.maxChars);
  const perEntryCap = Math.min(MAX_SINGLE_ENTRY_CHARS, Math.max(360, Math.floor(charBudget * 0.45)));
  const fromLower = params.fromAgent.trim().toLowerCase();
  const sourceAgent =
    agents.find((a) => a.name.trim().toLowerCase() === fromLower) ?? null;
  const fromName = sourceAgent?.name ?? params.fromAgent.trim();
  const toName = params.toAgent?.trim() ? params.toAgent.trim() : null;

  let activeTask: TaskItem | null = null;
  if (params.taskId) {
    activeTask = tasks.find((t) => t.id === params.taskId) ?? null;
  } else if (sourceAgent) {
    const priority: Record<TaskItem['status'], number> = {
      in_progress: 0,
      blocked: 1,
      review: 2,
      queued: 3,
      todo: 4,
      done: 5,
    };
    const assigned = tasks
      .filter((t) => t.assignedAgentId === sourceAgent.id && t.status !== 'done')
      .sort((a, b) => priority[a.status] - priority[b.status]);
    activeTask = assigned[0] ?? null;
  }

  const nonSystem = messages.filter((m) => m.authorType !== 'system');
  const directRelevant = nonSystem.filter((m) => isMessageRelevantToAgent(m, fromLower));
  const relevantAll = directRelevant.length > 0 ? directRelevant : nonSystem;

  // Locate `fromName`'s last reply and any newer inbound messages addressed to `fromName`
  let latestFromIdx = -1;
  for (let i = relevantAll.length - 1; i >= 0; i -= 1) {
    if (relevantAll[i].author.trim().toLowerCase() === fromLower) {
      latestFromIdx = i;
      break;
    }
  }
  const latestFromAuthor = latestFromIdx >= 0 ? relevantAll[latestFromIdx] : null;
  const pendingInbound =
    latestFromIdx >= 0
      ? relevantAll
          .slice(latestFromIdx + 1)
          .filter((m) => m.author.trim().toLowerCase() !== fromLower)
      : directRelevant.filter((m) => m.author.trim().toLowerCase() !== fromLower);

  const latestDeliverable = latestFromAuthor?.metadata?.deliverable as
    | DeliverablePayload
    | undefined;

  // Build phase-aware summary (avoid pretending an old reply is the latest state when newer inbound requests arrived)
  let summarySourceMsgId: number | null = null;
  let summaryWasTruncated = false;
  let autoSummary = '';

  const explicitSummary = params.summary?.trim();
  if (explicitSummary) {
    autoSummary = explicitSummary;
  } else if (pendingInbound.length > 0) {
    const newestInbound = pendingInbound[pendingInbound.length - 1];
    const newestPreview = formatFirstSentenceInline(newestInbound, Math.min(360, MAX_SUMMARY_CHARS));
    const prevRef = latestFromAuthor ? `（${fromName} 上次回复见 #${latestFromAuthor.id}）` : '';
    const countLabel =
      pendingInbound.length === 1
        ? `有 1 条最新待响应消息`
        : `有 ${pendingInbound.length} 条待响应消息（最新来自 ${newestInbound.author} #${newestInbound.id}）`;
    autoSummary =
      pendingInbound.length === 1
        ? `${countLabel}（${newestInbound.author} #${newestInbound.id}）：${newestPreview}${prevRef}`
        : `${countLabel}：${newestPreview}${prevRef}`;
  } else if (latestDeliverable?.summary?.trim()) {
    const res = truncateAtBoundary(
      normalizeInline(latestDeliverable.summary, latestFromAuthor?.id),
      MAX_SUMMARY_CHARS
    );
    autoSummary = res.text;
    summarySourceMsgId = latestFromAuthor?.id ?? null;
    summaryWasTruncated = res.truncated;
  } else if (activeTask?.description?.trim()) {
    autoSummary = truncateAtBoundary(normalizeInline(activeTask.description), MAX_SUMMARY_CHARS).text;
  } else if (latestFromAuthor) {
    const res = truncateAtBoundary(
      normalizeInline(latestFromAuthor.body, latestFromAuthor.id),
      MAX_SUMMARY_CHARS
    );
    autoSummary = res.text;
    summarySourceMsgId = latestFromAuthor.id;
    summaryWasTruncated = res.truncated;
  } else if (relevantAll.length > 0) {
    const newest = relevantAll[relevantAll.length - 1];
    const res = truncateAtBoundary(normalizeInline(newest.body, newest.id), MAX_SUMMARY_CHARS);
    autoSummary = `${newest.author} [#${newest.id}]：${res.text}`;
    summarySourceMsgId = newest.id;
    summaryWasTruncated = res.truncated;
  } else {
    autoSummary = `从 ${fromName} 接手房间「${room.name}」的当前工作。`;
  }

  // Next steps: prefer caller-supplied; otherwise extract actionable unaddressed requests first
  const nextSteps = (params.nextSteps ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (nextSteps.length === 0) {
    const recentPending = pendingInbound.slice(-2).reverse();
    for (const req of recentPending) {
      const idTag = req.id > 0 ? ` [#${req.id}]` : '';
      const preview = formatFirstSentenceInline(req, MAX_NEXT_STEP_CHARS);
      if (preview) {
        nextSteps.push(`响应 ${req.author}${idTag} 的最新消息：${preview}`);
      }
    }
    if (activeTask) {
      nextSteps.push(`继续推进任务「${activeTask.title}」（当前状态：${activeTask.status}）`);
    }
    if ((params.worktreeInfo?.changedFiles?.length ?? 0) > 0) {
      nextSteps.push('先检查已有改动与 Diff，避免重复修改或覆盖已完成代码');
    }
    nextSteps.push('完成后运行必要检查并通过 ukihashi_post_message 汇报结果');
  }

  const changedFiles = Array.isArray(params.worktreeInfo?.changedFiles)
    ? params.worktreeInfo!.changedFiles.slice(0, 30)
    : Array.isArray(latestDeliverable?.filesModified)
      ? latestDeliverable!.filesModified.slice(0, 30)
      : [];

  const worktree = {
    branchName: params.worktreeInfo?.branchName ?? sourceAgent?.branchName ?? null,
    baseBranch: params.worktreeInfo?.baseBranch ?? room.baseBranch ?? null,
    worktreePath: params.isRemote
      ? null
      : (params.worktreeInfo?.worktreePath ?? sourceAgent?.worktreePath ?? null),
    changedFiles,
    diffStat: params.worktreeInfo?.diffStat?.trim() ?? '',
  };

  // Fixed sections (header, prior handoff, worktree, next steps, footer)
  const headerLines: string[] = [
    `【Ukihashi 任务交接包】房间「${room.name}」(roomId: "${room.id}")`,
    `移交方：${fromName}${toName ? ` → 接手方：${toName}` : ''}`,
  ];
  if (
    sourceAgent?.systemPrompt?.trim() &&
    (!toName || toName.toLowerCase() !== fromName.toLowerCase())
  ) {
    const roleScope = truncateAtBoundary(normalizeInline(sourceAgent.systemPrompt), 220).text;
    if (roleScope) {
      headerLines.push(`移交方原职责（本次接班参考，不改变你原有人设）：${roleScope}`);
    }
  }
  if (params.priorHandoff) {
    const priorTarget = params.priorHandoff.toAgent ? ` → ${params.priorHandoff.toAgent}` : '';
    const priorSum = truncateAtBoundary(normalizeInline(params.priorHandoff.summary), 160).text;
    headerLines.push(
      `上一次交接：[${params.priorHandoff.id}] ${params.priorHandoff.fromAgent}${priorTarget}（${priorSum}）`
    );
  }
  if (activeTask) {
    headerLines.push(`当前任务：${activeTask.title} [${activeTask.status}] (taskId: ${activeTask.id})`);
  }
  const summaryIdNote =
    summarySourceMsgId && summarySourceMsgId > 0 ? `（摘自 #${summarySourceMsgId}）` : '';
  headerLines.push(`当前进展摘要${summaryIdNote}：${autoSummary}`);

  const worktreeLines: string[] = [];
  if (worktree.branchName || worktree.worktreePath || worktree.changedFiles.length > 0) {
    worktreeLines.push('');
    worktreeLines.push('工作区与改动：');
    if (worktree.branchName) {
      worktreeLines.push(
        `- 分支：${worktree.branchName}${worktree.baseBranch ? ` (base: ${worktree.baseBranch})` : ''}`
      );
    }
    if (worktree.worktreePath) {
      worktreeLines.push(`- Worktree 路径：${worktree.worktreePath}`);
    }
    if (worktree.diffStat) {
      worktreeLines.push(`- Diff 统计：${worktree.diffStat}`);
    }
    if (worktree.changedFiles.length > 0) {
      worktreeLines.push(`- 涉及文件 (${worktree.changedFiles.length})：${worktree.changedFiles.join(', ')}`);
    }
  }

  const nextStepLines: string[] = [];
  if (nextSteps.length > 0) {
    nextStepLines.push('');
    nextStepLines.push('建议下一步：');
    nextSteps.forEach((step, idx) => {
      nextStepLines.push(`${idx + 1}. ${step}`);
    });
  }

  const targetAgentPlaceholder = toName ?? '你的名称';
  const footerLines: string[] = [
    '',
    `如需使用 Ukihashi MCP 首次加入，请调用 ukihashi_join(roomId: "${room.id}", agentName: "${targetAgentPlaceholder}")。已接入的会话直接复用原凭证，不要重复加入。后续调用使用返回的 me.name 和 sessionKey，勿分享凭证。如需查看完整历史消息或最新改动，可调用 ukihashi_read_messages / ukihashi_inspect_worktree。`,
  ];

  const fixedChars =
    headerLines.join('\n').length +
    worktreeLines.join('\n').length +
    nextStepLines.join('\n').length +
    footerLines.join('\n').length +
    120; // safety margin for section headings & omission note

  let remainingBudget = Math.max(400, charBudget - fixedChars);

  // Reserve head (initial user goal) budget if present and distinct
  const initialUserMsg = nonSystem.find((m) => m.authorType === 'user') ?? null;

  // Tail candidates (newest -> oldest inside remaining budget, deduplicating verbatim summary source)
  const tailWindow = relevantAll.slice(-MAX_CANDIDATE_MESSAGES);
  let dedupedSummaryMsg = false;
  const candidates = tailWindow.filter((m) => {
    if (summarySourceMsgId !== null && m.id === summarySourceMsgId && !summaryWasTruncated) {
      dedupedSummaryMsg = true;
      return false;
    }
    return true;
  });

  // Check whether we should reserve space for initial goal (only if not identical to summary source)
  let initialGoalReserve = 0;
  let initialGoalRendered: { msg: Message; text: string; truncated: boolean } | null = null;
  if (
    initialUserMsg &&
    initialUserMsg.id !== summarySourceMsgId &&
    remainingBudget >= 600
  ) {
    const goalCap = Math.min(MAX_INITIAL_GOAL_CHARS, Math.floor(remainingBudget * 0.25));
    const goalRaw = normalizeMultiline(initialUserMsg.body, initialUserMsg.id);
    if (goalRaw) {
      const cut = truncateAtBoundary(goalRaw, goalCap);
      initialGoalRendered = { msg: initialUserMsg, text: cut.text, truncated: cut.truncated };
      initialGoalReserve = cut.text.length + 48;
    }
  }

  const keptReverse: Array<{
    msg: Message;
    snippet: string;
    truncated: boolean;
    rendered: string;
  }> = [];
  let tailBudget = Math.max(300, remainingBudget - initialGoalReserve);

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const m = candidates[i];
    const body = formatMessageContent(m);
    if (!body) continue;

    const clock = formatClock(m.createdAt);
    const idPrefix = m.id > 0 ? `#${m.id} ` : '';
    const clockSuffix = clock ? ` · ${clock}` : '';
    const baseHeader = `- [${idPrefix}${m.author}${clockSuffix}]`;

    // Always try to fit at least the single newest message even on very tight budgets
    const isNewest = keptReverse.length === 0;
    const overhead = baseHeader.length + 32;
    const allowedForBody = Math.min(perEntryCap, tailBudget - overhead);

    if (allowedForBody < 120) {
      if (isNewest && tailBudget > overhead + 60) {
        const res = truncateAtBoundary(body, Math.max(80, tailBudget - overhead));
        const truncNote = res.truncated && m.id > 0 ? ` (已截断，完整见 #${m.id})` : '';
        const sep = res.text.includes('\n') ? '\n  ' : '：';
        const indented = res.text.replace(/\n/g, '\n  ');
        const rendered = `${baseHeader}${truncNote}${sep}${indented}`;
        keptReverse.push({ msg: m, snippet: res.text, truncated: res.truncated, rendered });
        tailBudget -= rendered.length + 1;
      }
      break;
    }

    const res = truncateAtBoundary(body, allowedForBody);
    const truncNote = res.truncated && m.id > 0 ? ` (已截断，完整见 #${m.id})` : '';
    const sep = res.text.includes('\n') ? '\n  ' : '：';
    const indented = res.text.replace(/\n/g, '\n  ');
    const rendered = `${baseHeader}${truncNote}${sep}${indented}`;

    if (!isNewest && rendered.length + 1 > tailBudget) {
      break;
    }

    keptReverse.push({ msg: m, snippet: res.text, truncated: res.truncated, rendered });
    tailBudget -= rendered.length + 1;
  }

  const keptEntries = keptReverse.reverse();
  const keptIds = new Set(keptEntries.map((e) => e.msg.id));

  // Avoid duplicating initial user goal if it was already kept inside `keptEntries`
  const showInitialGoal = Boolean(
    initialGoalRendered && !keptIds.has(initialGoalRendered.msg.id)
  );

  const recentConclusions = keptEntries.map((e) => ({
    author: e.msg.author,
    snippet: e.snippet,
    createdAt: e.msg.createdAt,
    messageId: e.msg.id,
    truncated: e.truncated,
  }));

  const anyTruncated =
    summaryWasTruncated ||
    keptEntries.some((e) => e.truncated) ||
    Boolean(showInitialGoal && initialGoalRendered?.truncated);

  const accountedInRelevant =
    keptEntries.length +
    (dedupedSummaryMsg ? 1 : 0) +
    (showInitialGoal &&
    initialGoalRendered &&
    relevantAll.some((m) => m.id === initialGoalRendered!.msg.id)
      ? 1
      : 0);
  const omittedMessageCount = Math.max(0, relevantAll.length - accountedInRelevant);

  const lines: string[] = [...headerLines, ...worktreeLines];

  if (showInitialGoal && initialGoalRendered) {
    const gm = initialGoalRendered.msg;
    const idTag = gm.id > 0 ? ` [#${gm.id} ${gm.author}]` : ` [${gm.author}]`;
    const truncTag = initialGoalRendered.truncated && gm.id > 0 ? ` (已截断，完整见 #${gm.id})` : '';
    lines.push('');
    lines.push(`初始目标${idTag}${truncTag}：`);
    lines.push(initialGoalRendered.text);
  }

  if (keptEntries.length > 0) {
    lines.push('');
    lines.push('关键上下文记录（按时间从旧到新）：');
    for (const entry of keptEntries) {
      lines.push(entry.rendered);
    }
  }

  if (omittedMessageCount > 0 || anyTruncated) {
    const notes: string[] = [];
    if (omittedMessageCount > 0) {
      notes.push(`已省略更早的 ${omittedMessageCount} 条相关消息`);
    }
    if (anyTruncated) {
      notes.push('超长条目已按句界裁剪');
    }
    lines.push(
      `（注：${notes.join('，')}；如需查看完整原文，请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${targetAgentPlaceholder}")）`
    );
  }

  lines.push(...nextStepLines, ...footerLines);

  return {
    id: `ho_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    roomId: room.id,
    roomName: room.name,
    fromAgent: fromName,
    toAgent: toName,
    taskId: activeTask?.id ?? null,
    taskTitle: activeTask?.title ?? null,
    summary: autoSummary,
    nextSteps,
    recentConclusions,
    worktree,
    promptText: lines.join('\n'),
    createdAt: new Date().toISOString(),
    priorHandoffId: params.priorHandoff?.id ?? null,
    omittedMessageCount,
    charBudget,
  };
}

export class HandoffRegistry {
  private readonly byId = new Map<string, HandoffPack>();
  private readonly maxPerRoom = 30;

  save(pack: HandoffPack): HandoffPack {
    this.byId.set(pack.id, pack);
    const roomPacks = this.list(pack.roomId);
    if (roomPacks.length > this.maxPerRoom) {
      for (const stale of roomPacks.slice(this.maxPerRoom)) {
        this.byId.delete(stale.id);
      }
    }
    return pack;
  }

  get(id: string): HandoffPack | null {
    return this.byId.get(id) ?? null;
  }

  list(roomId: string, toAgent?: string | null): HandoffPack[] {
    const targetLow = toAgent?.trim().toLowerCase() || null;
    return Array.from(this.byId.values())
      .filter((p) => {
        if (p.roomId !== roomId) return false;
        if (targetLow && p.toAgent && p.toAgent.trim().toLowerCase() !== targetLow) return false;
        return true;
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  clearRoom(roomId: string): void {
    for (const [id, pack] of this.byId.entries()) {
      if (pack.roomId === roomId) this.byId.delete(id);
    }
  }
}
