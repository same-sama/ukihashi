import fs from 'node:fs';
import type {
  CollaborationMode,
  HandoffPack,
  Message,
  Room,
  TaskItem,
  WorkspaceHandoffDraft,
  WorkspaceHandoffMetadata,
  WorkspaceHandoffPreview,
} from '../../shared/types';
import type { UkihashiStore } from '../db/store';
import {
  copyScratchContentsToDir,
  ensureRoomScratchDir,
  inspectScratchDir,
  withCopyRollback,
} from '../scratch';
import {
  buildHandoffPack,
  DEFAULT_HANDOFF_CHAR_BUDGET,
  truncateAtBoundary,
  type BuildHandoffPackParams,
  type HandoffRegistry,
} from './handoff';

const TASK_PRIORITY: Record<TaskItem['status'], number> = {
  in_progress: 0,
  blocked: 1,
  review: 2,
  queued: 3,
  todo: 4,
  done: 5,
};

const TASK_STATUS_LABEL: Record<TaskItem['status'], string> = {
  todo: '待办',
  queued: '排队中',
  in_progress: '进行中',
  review: '待验收',
  blocked: '已阻塞',
  done: '已完成',
};

function modeLabel(mode: CollaborationMode): string {
  return mode === 'coordinator' ? '主控模式' : '平级模式';
}

function listCandidateTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks
    .filter((t) => t.status !== 'done')
    .sort((a, b) => {
      const pDiff = TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status];
      if (pDiff !== 0) return pDiff;
      return a.createdAt < b.createdAt ? -1 : 1;
    });
}

function buildDefaultNextSteps(
  candidateTasks: TaskItem[],
  packNextSteps: string[],
  hasChangedFiles: boolean
): string[] {
  const steps: string[] = [];
  for (const task of candidateTasks.slice(0, 3)) {
    const statusText = TASK_STATUS_LABEL[task.status] ?? task.status;
    steps.push(`推进任务「${task.title}」（原状态：${statusText}）`);
  }
  if (hasChangedFiles) {
    steps.push('先检查当前目录已有改动与 Diff，避免覆盖已完成代码');
  }
  if (steps.length === 0) {
    for (const step of packNextSteps.slice(0, 3)) {
      const cleaned = step.trim();
      if (cleaned) steps.push(cleaned);
    }
  }
  return steps.slice(0, 6);
}

/**
 * Builds an editable, char-budgeted snapshot of a room for handing off into a brand-new
 * collaboration workspace (e.g. peer brainstorm -> coordinator execution, or vice versa).
 */
export function buildWorkspaceHandoffPreview(
  store: UkihashiStore,
  sourceRoomId: string,
  options?: {
    worktreeInfo?: BuildHandoffPackParams['worktreeInfo'];
    maxChars?: number;
  }
): WorkspaceHandoffPreview {
  const sourceRoom = store.getRoom(sourceRoomId);
  if (!sourceRoom) {
    throw new Error(`找不到源工作区：${sourceRoomId}`);
  }
  const agents = store.listAgents(sourceRoom.id);
  const allTasks = store.listTasks(sourceRoom.id);
  const messages = store.listMessages(sourceRoom.id);
  const candidateTasks = listCandidateTasks(allTasks);
  const maxChars = options?.maxChars ?? DEFAULT_HANDOFF_CHAR_BUDGET;

  // Use a neutral label so buildHandoffPack includes the whole room's non-system timeline
  // rather than filtering to a single agent's mentions.
  const pack = buildHandoffPack({
    room: sourceRoom,
    agents,
    tasks: allTasks,
    messages,
    fromAgent: '工作区交接',
    toAgent: null,
    worktreeInfo: options?.worktreeInfo ?? null,
    maxChars,
    isRemote: false,
  });

  const scratchInfo =
    !sourceRoom.repoPath && sourceRoom.scratchPath
      ? inspectScratchDir(sourceRoom.scratchPath)
      : null;

  const hasNonSystemMsgs = messages.some((m) => m.authorType !== 'system');
  const defaultSummary = hasNonSystemMsgs
    ? pack.summary
    : sourceRoom.description?.trim()
      ? truncateAtBoundary(sourceRoom.description.trim(), 320).text
      : `承接「${sourceRoom.name}」的任务与协作上下文。`;

  const defaultNextSteps = buildDefaultNextSteps(
    candidateTasks,
    pack.nextSteps,
    (options?.worktreeInfo?.changedFiles?.length ?? 0) > 0
  );

  return {
    sourceRoomId: sourceRoom.id,
    sourceRoomName: sourceRoom.name,
    sourceMode: sourceRoom.mode,
    repoPath: sourceRoom.repoPath,
    scratchPath: sourceRoom.scratchPath,
    scratchFileCount: scratchInfo?.fileCount ?? 0,
    defaultSummary,
    defaultNextSteps,
    candidateTasks,
    packPromptText: pack.promptText,
    omittedMessageCount: pack.omittedMessageCount ?? 0,
    charCount: pack.promptText.length,
    charBudget: pack.charBudget ?? maxChars,
  };
}

export interface ApplyWorkspaceHandoffResult {
  sourceRoom: Room;
  briefingMessage: Message;
  sourceNoticeMessage: Message;
  transferredTasks: TaskItem[];
  sourceTasksMarkedDone: boolean;
  copiedScratchFileCount: number;
  pack: HandoffPack;
  metadata: WorkspaceHandoffMetadata;
}

/**
 * Applies a confirmed WorkspaceHandoffDraft to a freshly created target room:
 * - optionally copies files from the source scratch directory into the target workspace
 * - clones selected tasks as `todo` items into the target room
 * - posts a structured, budgeted handoff briefing message in the target room
 * - records a quiet back-reference notice in the source room
 */
interface ApplyWorkspaceHandoffParams {
  store: UkihashiStore;
  targetRoom: Room;
  draft: WorkspaceHandoffDraft;
  worktreeInfo?: BuildHandoffPackParams['worktreeInfo'];
  handoffRegistry?: HandoffRegistry | null;
  maxChars?: number;
}

export function applyWorkspaceHandoffToRoom(params: ApplyWorkspaceHandoffParams): ApplyWorkspaceHandoffResult {
  return withCopyRollback(created => params.store.transaction(() => applyHandoff(params, created)));
}

function applyHandoff(params: ApplyWorkspaceHandoffParams, created: string[]): ApplyWorkspaceHandoffResult {
  const { store, targetRoom, draft } = params;
  const sourceRoom = store.getRoom(draft.sourceRoomId);
  if (!sourceRoom) {
    throw new Error(`找不到源工作区：${draft.sourceRoomId}`);
  }
  if (sourceRoom.id === targetRoom.id) {
    throw new Error('不能交接到同一个工作区');
  }

  let copiedScratchFileCount = 0;
  if (!sourceRoom.repoPath && sourceRoom.scratchPath && draft.copyScratchFiles) {
    const existingTarget = targetRoom.repoPath || targetRoom.scratchPath;
    const isNewTarget = existingTarget && !fs.existsSync(existingTarget);
    const destDir = targetRoom.repoPath || ensureRoomScratchDir(targetRoom);
    if (isNewTarget && destDir) created.push(destDir);
    if (destDir) {
      const copied = copyScratchContentsToDir(sourceRoom.scratchPath, destDir, created);
      copiedScratchFileCount = copied.copiedCount;
    }
  }

  const allSourceTasks = store.listTasks(sourceRoom.id);
  const selectedIds = new Set(
    (Array.isArray(draft.taskIds) ? draft.taskIds : []).filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0
    )
  );
  const tasksToClone = allSourceTasks.filter((t) => selectedIds.has(t.id));
  const transferredTasks: TaskItem[] = [];
  let sourceTasksMarkedDone = false;

  for (const srcTask of tasksToClone) {
    const statusNote =
      srcTask.status !== 'todo' && srcTask.status !== 'done'
        ? `（交接自「${sourceRoom.name}」，原状态：${TASK_STATUS_LABEL[srcTask.status] ?? srcTask.status}）`
        : '';
    const descParts = [srcTask.description.trim(), statusNote].filter(Boolean);
    const created = store.createTask({
      roomId: targetRoom.id,
      title: srcTask.title,
      description: descParts.join('\n'),
      createdBy: `交接 · ${sourceRoom.name}`,
      assignedAgentId: null,
      modelRequest: srcTask.modelRequest,
      baseBranch: targetRoom.repoPath ? targetRoom.baseBranch : null,
    });
    transferredTasks.push(created);

    if (draft.markSourceTasksDone && srcTask.status !== 'done') {
      store.updateTask(srcTask.id, { status: 'done' });
      sourceTasksMarkedDone = true;
    }
  }

  const cleanedSummary = draft.summary.trim();
  const cleanedNextSteps = (Array.isArray(draft.nextSteps) ? draft.nextSteps : [])
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean)
    .slice(0, 8);

  const sourceAgents = store.listAgents(sourceRoom.id);
  const sourceMessages = store.listMessages(sourceRoom.id);
  const maxChars = params.maxChars ?? DEFAULT_HANDOFF_CHAR_BUDGET;

  const pack = buildHandoffPack({
    room: sourceRoom,
    agents: sourceAgents,
    tasks: allSourceTasks,
    messages: sourceMessages,
    fromAgent: '工作区交接',
    toAgent: null,
    summary: cleanedSummary || null,
    nextSteps: cleanedNextSteps.length > 0 ? cleanedNextSteps : null,
    worktreeInfo: params.worktreeInfo ?? null,
    maxChars,
    isRemote: false,
  });

  const finalSummary = cleanedSummary || pack.summary;
  const includeContextTail = draft.includeContextTail !== false;
  const createdAt = new Date().toISOString();

  const lines: string[] = [
    `【跨工作区任务交接】承接自「${sourceRoom.name}」（${modeLabel(sourceRoom.mode)} → ${modeLabel(targetRoom.mode)}）`,
    '',
    `背景摘要：${finalSummary}`,
  ];

  if (transferredTasks.length > 0) {
    lines.push('');
    lines.push(`已转入任务（${transferredTasks.length} 项）：`);
    for (const task of transferredTasks) {
      lines.push(`- [ ] ${task.title}`);
    }
  }

  if (cleanedNextSteps.length > 0) {
    lines.push('');
    lines.push('建议下一步：');
    cleanedNextSteps.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step}`);
    });
  }

  if (copiedScratchFileCount > 0) {
    lines.push('');
    lines.push(`文件交接：已从原临时工作区复制 ${copiedScratchFileCount} 个文件到当前目录。`);
  }

  if (includeContextTail && pack.recentConclusions.length > 0) {
    const fixedLen = lines.join('\n').length;
    const tailBudget = Math.max(0, maxChars - fixedLen - 160);
    if (tailBudget >= 240) {
      const tailLines: string[] = [];
      let used = 0;
      const keptReverse: string[] = [];
      for (let i = pack.recentConclusions.length - 1; i >= 0; i -= 1) {
        const entry = pack.recentConclusions[i];
        const idTag = entry.messageId && entry.messageId > 0 ? `#${entry.messageId} ` : '';
        const snippet = truncateAtBoundary(entry.snippet, Math.min(600, tailBudget)).text;
        const indented = snippet.replace(/\n/g, '\n  ');
        const rendered = `- [${idTag}${entry.author}]：${indented}`;
        if (keptReverse.length > 0 && used + rendered.length + 1 > tailBudget) {
          break;
        }
        keptReverse.push(rendered);
        used += rendered.length + 1;
      }
      tailLines.push(...keptReverse.reverse());
      if (tailLines.length > 0) {
        lines.push('');
        lines.push('关键历史摘录（按时间从旧到新）：');
        lines.push(...tailLines);
        const omitted =
          (pack.omittedMessageCount ?? 0) +
          Math.max(0, pack.recentConclusions.length - tailLines.length);
        if (omitted > 0) {
          lines.push(`（注：已省略更早的 ${omitted} 条历史消息，源工作区 ID：${sourceRoom.id}）`);
        }
      }
    }
  }

  const metadata: WorkspaceHandoffMetadata = {
    sourceRoomId: sourceRoom.id,
    sourceRoomName: sourceRoom.name,
    sourceMode: sourceRoom.mode,
    targetMode: targetRoom.mode,
    summary: finalSummary,
    nextSteps: cleanedNextSteps,
    transferredTaskCount: transferredTasks.length,
    copiedScratchFileCount,
    createdAt,
  };

  const briefingBody = lines.join('\n');
  const briefingMessage = store.createMessage({
    roomId: targetRoom.id,
    author: 'Ukihashi',
    authorType: 'system',
    body: briefingBody,
    metadata: {
      handoffKind: 'workspace',
      handoffPackId: pack.id,
      workspaceHandoff: metadata,
    },
  });

  const taskPart = transferredTasks.length > 0 ? `${transferredTasks.length} 项任务与` : '';
  const sourceNoticeMessage = store.createMessage({
    roomId: sourceRoom.id,
    author: 'Ukihashi',
    authorType: 'system',
    body: `已将${taskPart}上下文交接至新工作区「${targetRoom.name}」（${modeLabel(targetRoom.mode)}）。`,
    metadata: {
      handoffKind: 'workspace_out',
      workspaceHandoffOut: {
        targetRoomId: targetRoom.id,
        targetRoomName: targetRoom.name,
        targetMode: targetRoom.mode,
        transferredTaskCount: transferredTasks.length,
        copiedScratchFileCount,
        createdAt,
      },
    },
  });

  if (params.handoffRegistry) {
    params.handoffRegistry.save({
      ...pack,
      roomId: targetRoom.id,
      roomName: targetRoom.name,
      summary: finalSummary,
      nextSteps: cleanedNextSteps.length > 0 ? cleanedNextSteps : pack.nextSteps,
      promptText: briefingBody,
    });
  }

  return {
    sourceRoom,
    briefingMessage,
    sourceNoticeMessage,
    transferredTasks,
    sourceTasksMarkedDone,
    copiedScratchFileCount,
    pack,
    metadata,
  };
}
