import crypto from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type {
  AgentProfile,
  ConsultAgentResult,
  ConsultJobRecord,
  DecisionGateOption,
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  ExecutionPlanPayload,
  Message,
  MessageAttachment,
  PlanStep,
  PlanStepStatus,
  Room,
  TaskItem,
  TeamMemberSummary,
  UkihashiEvent,
} from '../../shared/types';
import { collectMessageAttachments, getRoomAttachmentsDir } from '../attachments';
import type { UkihashiStore } from '../db/store';
import type { WorktreeManager } from '../git/worktree';
import type { ApprovalManager } from '../policy/guardrail';
import { runAgentAdapter } from './adapters';
import { classifyAgentError, killProcessGroup } from './cli-drivers';

export interface WaiterPayload {
  woken: boolean;
  reason: 'message' | 'manual' | 'timeout' | 'stopped' | 'superseded';
  room: Room;
  agent: AgentProfile;
  unreadMessages: Message[];
  worktreePath: string | null;
  branchName: string | null;
  workspace?: {
    projectDir: string | null;
    yourWorkDir: string | null;
    sharedAttachmentsDir: string | null;
  };
  instructions: string;
}

interface PendingWaiter {
  resolve: (payload: WaiterPayload) => void;
  cancel: (reason: 'stopped' | 'superseded', instructions?: string) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function stripCodeForControlTags(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
}

export function extractMentions(body: string, agents: AgentProfile[]): string[] {
  const found: string[] = [];
  for (const agent of agents) {
    const escaped = agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `(^|[\\s(（【"'：:\`*_~]|\\b)@${escaped}(?=$|[\\s,，。.!！?？)）】"':：\`*_~])`,
      'i'
    );
    if (re.test(body)) {
      found.push(agent.name);
    }
  }
  return found;
}

function parseCoordinatorTasks(body: string): Array<{ title: string; assigneeName: string | null }> {
  const results: Array<{ title: string; assigneeName: string | null }> = [];
  const re = /\[TASK:\s*([^|\]]+?)(?:\s*\|\s*@?([^\]]+))?\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    results.push({
      title: m[1].trim(),
      assigneeName: m[2] ? m[2].trim() : null,
    });
  }
  return results;
}

const consultMarkdownParser = unified().use(remarkParse).use(remarkGfm);

function normalizeMessageBodyForStorage(raw: string): string {
  // Strip leading blank lines and trailing whitespace, while preserving leading
  // spaces/tabs on the first non-blank line so Markdown indented code blocks remain valid.
  return raw.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
}

/**
 * Parses raw Markdown using the exact same CommonMark + GFM parser (`remark-parse` + `remark-gfm`)
 * as the chat UI, and returns true ONLY when `[DONE]` or `[NEED_USER]` appears as a standalone
 * plain-text line inside a top-level `paragraph` node (never inside code blocks, multi-line
 * inline code spans, lists, blockquotes, links, or lines with sibling inline elements).
 */
export function hasStandaloneConsultControlTag(body: string): boolean {
  if (!body || !/\[(DONE|NEED_USER)\]/i.test(body)) return false;
  const tree = consultMarkdownParser.parse(body);
  const rawLines = body.split(/\r?\n/);

  for (const node of tree.children) {
    if (node.type !== 'paragraph') continue;
    for (const child of node.children) {
      if (child.type !== 'text' || !child.position) continue;
      const startLine = child.position.start.line;
      const endLine = child.position.end.line;
      for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
        const rawLine = rawLines[lineNo - 1] ?? '';
        if (!/^ {0,3}\[(DONE|NEED_USER)\][ \t]*$/i.test(rawLine)) continue;
        const firstNonSpaceCol = rawLine.search(/\S/) + 1;
        const lastNonSpaceCol = rawLine.trimEnd().length;
        const startsBeforeOrAtTag =
          lineNo > startLine || child.position.start.column <= firstNonSpaceCol;
        const endsAfterOrAtTag =
          lineNo < endLine || child.position.end.column > lastNonSpaceCol;
        if (startsBeforeOrAtTag && endsAfterOrAtTag) {
          return true;
        }
      }
    }
  }
  return false;
}

function isExplicitFinalConsultMessage(message: Message, rawBody?: string): boolean {
  if (message.metadata?.isProgress === true) return false;
  if (message.metadata?.isFinal === false) return false;
  if (message.metadata?.isFinal === true) return true;
  if (Boolean(message.metadata?.deliverable)) return true;
  return hasStandaloneConsultControlTag(rawBody ?? message.body);
}

export class A2AOrchestrator {
  private disposed = false;
  private readonly store: UkihashiStore;
  private readonly worktreeManager: WorktreeManager;
  private readonly approvalManager: ApprovalManager;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private readonly waiters = new Map<string, PendingWaiter>();
  private readonly silentGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly activeProcesses = new Map<string, ChildProcess>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly activeSteerHandlers = new Map<string, (text: string) => Promise<boolean>>();
  private readonly deliveredUpToId = new Map<string, number>();
  private readonly runningAgents = new Set<string>();
  private readonly pendingReruns = new Set<string>();
  /** Multica-inspired A<->B pair ping-pong guard: after 3 direct worker handoffs, auto-escalate to Lead. */
  private readonly pairHandoffStreaks = new Map<string, { pairKey: string; count: number }>();
  /** Orca-inspired consecutive runtime failure counter: trips circuit breaker at 3 failures. */
  private readonly consecutiveFailures = new Map<string, number>();
  private externalWakeQueuedHandler:
    | ((params: { room: Room; agent: AgentProfile; latestMessageId: number; prompt: string }) => boolean | void)
    | null = null;
  private externalHookWaiterChecker: ((roomId: string, agentId: string) => boolean) | null = null;
  private readonly consultJobs = new Map<
    string,
    {
      record: ConsultJobRecord;
      donePromise: Promise<ConsultJobRecord>;
      abortController: AbortController;
    }
  >();
  private readonly consultReplyWaiters = new Map<
    string,
    {
      roomId: string;
      progressUpdates: string[];
      onProgress?: (updates: string[]) => void;
      resolve: (msg: Message) => void;
      reject: (err: Error) => void;
    }
  >();
  private readonly consultAgentLocks = new Map<string, Promise<unknown>>();

  setExternalWakeQueuedHandler(
    handler: (params: { room: Room; agent: AgentProfile; latestMessageId: number; prompt: string }) => boolean | void
  ): void {
    this.externalWakeQueuedHandler = handler;
  }

  setExternalHookWaiterChecker(checker: (roomId: string, agentId: string) => boolean): void {
    this.externalHookWaiterChecker = checker;
  }

  constructor(
    store: UkihashiStore,
    worktreeManager: WorktreeManager,
    approvalManager: ApprovalManager,
    emitEvent: (event: UkihashiEvent) => void
  ) {
    this.store = store;
    this.worktreeManager = worktreeManager;
    this.approvalManager = approvalManager;
    this.emitEvent = emitEvent;
  }

  private waiterKey(roomId: string, agentName: string): string {
    return `${roomId}:${agentName.trim().toLowerCase()}`;
  }

  private procKey(roomId: string, agentId: string): string {
    return `${roomId}:${agentId}`;
  }

  private resolveScopedWorkDir(room: Room, agent: AgentProfile, remote: boolean): string | null {
    if (remote) return null;
    if (!room.repoPath) return null;
    if (
      agent.worktreePath &&
      this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
    ) {
      return agent.worktreePath;
    }
    return room.repoPath;
  }

  private buildRoleInstructions(room: Room, agent: AgentProfile, isRemote = false): string {
    const remote = isRemote || Boolean(agent.isRemote);
    const targetWorkDir = this.resolveScopedWorkDir(room, agent, remote);
    const attachmentsDir = remote ? null : getRoomAttachmentsDir(room.id);
    const workspaceRule = remote
      ? '【工作区硬约束】跨机访客请只在自己本机工作目录修改代码，并通过 ukihashi_share_patch 分享 Diff。'
      : targetWorkDir
        ? `【工作区硬约束】本房间工作目录为 ${targetWorkDir}${room.repoPath && room.repoPath !== targetWorkDir ? `（项目根目录：${room.repoPath}）` : ''}。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁把新文件写入 ~/.ukihashi 隐藏目录或你外部窗口原本打开的其他项目；${attachmentsDir} 仅用于读取用户上传到聊天框的附件。引用产物时请附带完整路径或通过 attachments 参数发送。`
        : `【工作区提醒】本房间尚未绑定项目目录。改动文件前请先向用户确认目标路径，严禁擅自改动你外部窗口默认打开的其他仓库；生成临时图片或文件可先放到共享附件目录 ${attachmentsDir} 并附带完整绝对路径。`;

    const roomRules = room.description?.trim()
      ? `【房间验收铁律（必须严格遵守）】${room.description.trim()}`
      : '';
    const agentPersona = agent.systemPrompt?.trim()
      ? `【个人角色设定与专长】${agent.systemPrompt.trim()}`
      : '';

    if (room.mode === 'coordinator') {
      if (agent.id === room.leadAgentId || agent.role === 'lead') {
        return [
          `你是房间「${room.name}」的严格主控 (Tech Lead & 质量把关人)。`,
          agentPersona,
          '【派工】拆解任务（可用 [TASK: 标题 | @Worker]）并 @Worker 分配，同时写清具体验收标准。',
          '【严格验收与交叉审查】收到 Worker 交付（ukihashi_submit_deliverable 或汇报）后严禁轻信口头总结直接放行：必须亲自核查真实代码/Diff/图片/验证结果；房内有其他成员时优先安排交叉挑刺；凡是粗糙、敷衍、漏边界或效果一般，必须逐条列问题打回 @Worker 返工，绝不把半成品交差给人类。',
          '【结构化请示】需要人类做产品/审美/取舍拍板时，优先调用 ukihashi_ask_user 工具（用大白话写清现状、每个选项“选了具体会变成什么样”、利弊与推荐项），避免含糊行话。',
          '全部达标验收通过再附带 [DONE]；无需对方再回复请附带 [NO_ACTION]。',
          roomRules,
          workspaceRule,
        ]
          .filter(Boolean)
          .join(' ');
      }
      return [
        `你是房间「${room.name}」的执行者 (Worker)。请按主控验收标准高标准交付并自检真实产物，需要同伴协作可直接 @对方（最多 3 轮将自动交回主控仲裁）；完成阶段成果时优先调用 ukihashi_submit_deliverable 提交真实改动清单、产物路径与验证结果（存在问题必须如实写明，禁止报喜不报忧）；仅确认无需回复请附带 [NO_ACTION]。`,
        agentPersona,
        roomRules,
        workspaceRule,
      ]
        .filter(Boolean)
        .join(' ');
    }
    return [
      `你是房间「${room.name}」的平级协作者。需要下一位处理时请 @对方名称；提交阶段成果可用 ukihashi_submit_deliverable；需要人类拍板请优先调用 ukihashi_ask_user（用大白话写清选项效果与利弊）；达成一致带 [DONE]，无需对方再回复带 [NO_ACTION] 避免客套循环。`,
      agentPersona,
      roomRules,
      workspaceRule,
    ]
      .filter(Boolean)
      .join(' ');
  }

  private formatWaiterPayload(
    room: Room,
    agent: AgentProfile,
    isRemote: boolean,
    partial: {
      woken: boolean;
      reason: WaiterPayload['reason'];
      unreadMessages: Message[];
      instructions?: string;
    }
  ): WaiterPayload {
    const remote = isRemote || Boolean(agent.isRemote);
    const sanitizedRoom = remote ? { ...room, repoPath: null } : room;
    const sanitizedAgent = remote
      ? { ...agent, apiKey: '', worktreePath: null, branchName: null }
      : { ...agent, apiKey: '' };
    const scopedDir = this.resolveScopedWorkDir(room, agent, remote);
    const hasValidWorktree =
      !remote &&
      Boolean(agent.worktreePath) &&
      this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
    const scopedBranch = hasValidWorktree ? agent.branchName : null;
    return {
      woken: partial.woken,
      reason: partial.reason,
      room: sanitizedRoom,
      agent: sanitizedAgent,
      unreadMessages: partial.unreadMessages,
      worktreePath: scopedDir,
      branchName: scopedBranch,
      workspace: {
        projectDir: remote ? null : room.repoPath,
        yourWorkDir: scopedDir,
        sharedAttachmentsDir: remote ? null : getRoomAttachmentsDir(room.id),
      },
      instructions: partial.instructions ?? this.buildRoleInstructions(sanitizedRoom, sanitizedAgent, remote),
    };
  }

  async postMessageAndDispatch(input: {
    roomId: string;
    author: string;
    authorType: 'user' | 'agent' | 'system';
    body: string;
    replyTo?: number | null;
    skipWake?: boolean;
    metadata?: Record<string, unknown>;
    attachments?: MessageAttachment[];
    attachmentPaths?: string[];
    isRemote?: boolean;
    resetCircuitBreaker?: boolean;
  }): Promise<Message> {
    const room = this.store.getRoom(input.roomId);
    if (!room) {
      throw new Error(`找不到房间: ${input.roomId}`);
    }
    if (input.isRemote && input.authorType === 'agent') {
      const existing = this.store.findAgentByName(room.id, input.author);
      if (!existing) {
        this.store.createAgent({
          roomId: room.id,
          name: input.author,
          role: room.mode === 'coordinator' ? 'worker' : 'peer',
          provider: 'mcp_external',
          isRemote: true,
        });
        this.emitEvent({ type: 'agents:updated', roomId: room.id, agents: this.store.listAgents(room.id) });
      } else if (!existing.isRemote) {
        throw new Error(
          `名称「${input.author}」已被宿主机本地 Agent 占用，远端 Agent 请换一个名称（如 Friend-${input.author}）`
        );
      }
    }
    const agents = this.store.listAgents(room.id);
    const mentions = extractMentions(input.body, agents);

    let mergedMetadata: Record<string, unknown> | undefined = input.metadata
      ? { ...input.metadata }
      : undefined;
    if (!input.isRemote) {
      const senderAgent =
        input.authorType === 'agent' ? this.store.findAgentByName(room.id, input.author) : null;
      const existingAtts = [
        ...(Array.isArray(mergedMetadata?.attachments)
          ? (mergedMetadata.attachments as MessageAttachment[])
          : []),
        ...(input.attachments ?? []),
      ];
      const searchRoots = [
        senderAgent?.worktreePath,
        room.repoPath,
        getRoomAttachmentsDir(room.id),
        ...agents.map((a) => a.worktreePath),
      ];
      const resolvedAttachments = collectMessageAttachments({
        body: input.body,
        explicitPaths: input.attachmentPaths,
        existingAttachments: existingAtts,
        searchRoots,
      });
      if (resolvedAttachments.length > 0) {
        mergedMetadata = { ...(mergedMetadata ?? {}), attachments: resolvedAttachments };
      }
    }

    const isActiveExternalConsultMessage =
      input.authorType === 'agent' &&
      (!input.skipWake || Boolean(mergedMetadata?.deliverable)) &&
      this.consultReplyWaiters.has(this.waiterKey(room.id, input.author));
    if (isActiveExternalConsultMessage) {
      mergedMetadata = { ...(mergedMetadata ?? {}), directConsultReply: true };
    }

    const storedBody = normalizeMessageBodyForStorage(input.body);
    const message = this.store.createMessage({
      roomId: room.id,
      author: input.author,
      authorType: input.authorType,
      body: storedBody,
      replyTo: input.replyTo ?? null,
      mentions,
      metadata: mergedMetadata,
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message });

    // If a Native-Lead direct consult is awaiting an external MCP teammate's reply,
    // ONLY finalize when the teammate explicitly submits its final response
    // (isFinal: true, [DONE]/[NEED_USER], or ukihashi_submit_deliverable).
    // Any other message is archived as an interim progress update and keeps the job running.
    if (isActiveExternalConsultMessage) {
      const replyKey = this.waiterKey(room.id, input.author);
      const consultWaiter = this.consultReplyWaiters.get(replyKey);
      if (consultWaiter) {
        if (isExplicitFinalConsultMessage(message, input.body)) {
          this.consultReplyWaiters.delete(replyKey);
          consultWaiter.resolve(message);
        } else {
          consultWaiter.progressUpdates.push(message.body);
          consultWaiter.onProgress?.([...consultWaiter.progressUpdates]);
        }
        return message;
      }
    }

    if (input.authorType === 'system' || input.skipWake) {
      return message;
    }

    let updatedRoom = room;
    if (input.authorType === 'user') {
      // P1 #5: Emergency stop MUST only be lifted via explicit resume (continueRoom / togglePause).
      // Normal remarks or @mentions while stopped are recorded without unstopping or waking agents.
      if (room.status === 'stopped') {
        return message;
      }

      // P2 #7 & #3: Resolve a pending Decision Gate ONLY when unambiguous:
      // - If replyTo is explicitly set, ONLY match that exact pending gate (replying to a normal message must NEVER close a gate!).
      // - If replyTo is not set, only auto-close when there is exactly 1 pending gate.
      const pendingGates = this.store
        .listMessages(room.id, 0)
        .filter((m) => (m.metadata?.decisionGate as DecisionGatePayload | undefined)?.status === 'pending');
      const targetGateMsg =
        pendingGates.length > 0
          ? input.replyTo != null
            ? pendingGates.find((m) => m.id === input.replyTo) ?? null
            : pendingGates.length === 1
              ? pendingGates[0]
              : null
          : null;
      if (targetGateMsg) {
        const gate = targetGateMsg.metadata.decisionGate as DecisionGatePayload;
        const resolvedText = input.body.trim();
        const nextGate: DecisionGatePayload = {
          ...gate,
          status: 'resolved',
          chosenOptionId: null,
          chosenOptionIds: null,
          chosenLabel: '聊天回复',
          resolutionText: resolvedText,
          resolvedAt: new Date().toISOString(),
        };
        const updatedGateMsg = this.store.updateMessageMetadata(targetGateMsg.id, {
          ...targetGateMsg.metadata,
          decisionGate: nextGate,
        });
        if (updatedGateMsg) {
          this.emitEvent({ type: 'message:updated', roomId: room.id, message: updatedGateMsg });
        }

        const hasOtherPendingGates = pendingGates.some((m) => m.id !== targetGateMsg.id);
        this.pairHandoffStreaks.delete(room.id);
        this.consecutiveFailures.delete(room.id);
        if (hasOtherPendingGates) {
          return message;
        }

        updatedRoom = this.store.updateRoom(room.id, {
          autoTurnCount: 0,
          status: 'active',
        })!;
        this.emitEvent({ type: 'room:updated', room: updatedRoom });

        const activeAgents = agents.filter((a) => a.status !== 'offline');
        const mentioned =
          mentions.length > 0
            ? activeAgents.filter((a) =>
                mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
              )
            : [];
        const lead =
          updatedRoom.mode === 'coordinator'
            ? (activeAgents.find((a) => a.id === updatedRoom.leadAgentId) ??
                activeAgents.find((a) => a.role === 'lead') ??
                null)
            : null;
        const requester =
          activeAgents.find((a) => a.name.toLowerCase() === gate.author.toLowerCase()) ?? null;
        const wakeTargets =
          mentioned.length > 0
            ? mentioned
            : lead
              ? [lead]
              : requester
                ? [requester]
                : [];
        const gateContext = `--- DECISION GATE RESOLVED ---\nQuestion: ${gate.question}\nResolution (via chat): ${resolvedText}\n---`;
        for (const target of wakeTargets) {
          const customInstr = `${this.buildRoleInstructions(updatedRoom, target, Boolean(target.isRemote))}\n\n${gateContext}`;
          void this.wakeAgent(updatedRoom, target, 'message', customInstr);
        }
        return message;
      }

      // If room is paused with pending Decision Gate(s) and this message was a side reply to a normal message
      // (or ambiguous with multiple pending gates), keep room paused instead of accidentally resuming!
      if (pendingGates.length > 0 && room.status === 'paused') {
        return message;
      }

      this.pairHandoffStreaks.delete(room.id);
      this.consecutiveFailures.delete(room.id);
      if (input.resetCircuitBreaker !== false) {
        updatedRoom = this.store.updateRoom(room.id, {
          autoTurnCount: 0,
          status: 'active',
        })!;
        this.emitEvent({ type: 'room:updated', room: updatedRoom });
      }
    } else if (input.authorType === 'agent') {
      this.consecutiveFailures.delete(room.id);
      const sender = agents.find((a) => a.name.toLowerCase() === input.author.toLowerCase());
      if (sender) {
        if (input.replyTo) {
          const repliedMsg = this.store.getMessage(input.replyTo);
          const repliedTaskId =
            typeof repliedMsg?.metadata?.dispatchedTaskId === 'string'
              ? repliedMsg.metadata.dispatchedTaskId
              : null;
          if (repliedTaskId) {
            this.claimQueuedTasksForAgent(room.id, sender.id, [repliedTaskId]);
          }
        }
        const unseenFromOthers = this.store
          .listMessages(room.id, sender.lastReadMessageId)
          .some(
            (m) =>
              m.id < message.id &&
              m.authorType !== 'system' &&
              m.author.toLowerCase() !== sender.name.toLowerCase()
          );
        if (!unseenFromOthers) {
          this.store.updateAgent(sender.id, { lastReadMessageId: message.id });
        }
      }
      updatedRoom = this.store.updateRoom(room.id, {
        autoTurnCount: room.autoTurnCount + 1,
      })!;
      this.emitEvent({ type: 'room:updated', room: updatedRoom });
    }

    // Parse coordinator tasks if Lead spoke
    if (
      updatedRoom.mode === 'coordinator' &&
      input.authorType === 'agent' &&
      this.isLeadAuthor(updatedRoom, agents, input.author)
    ) {
      // Lead speaking resets worker-to-worker ping-pong counter (Multica pattern)
      this.pairHandoffStreaks.delete(updatedRoom.id);
      const parsedTasks = parseCoordinatorTasks(input.body);
      if (parsedTasks.length > 0) {
        for (const t of parsedTasks) {
          const assignee = t.assigneeName
            ? agents.find((a) => a.name.toLowerCase() === t.assigneeName!.toLowerCase()) ?? null
            : null;
          this.store.createTask({
            roomId: updatedRoom.id,
            title: t.title,
            assignedAgentId: assignee?.id ?? null,
            createdBy: input.author,
            worktreeBranch: assignee?.branchName ?? null,
          });
        }
        this.emitEvent({
          type: 'task:updated',
          roomId: updatedRoom.id,
          tasks: this.store.listTasks(updatedRoom.id),
        });
      }
    }

    const controlText = stripCodeForControlTags(input.body);
    if (/\[NO_ACTION\]/i.test(controlText)) {
      // Silent exit (Multica no_action): do not wake anyone, keep room active
      return message;
    }

    if (/\[(DONE|NEED_USER)\]/i.test(controlText)) {
      const isNeedUser = /\[NEED_USER\]/i.test(controlText);
      if (isNeedUser && updatedRoom.status === 'active') {
        const paused = this.store.updateRoom(updatedRoom.id, { status: 'paused' })!;
        this.emitEvent({ type: 'room:updated', room: paused });
      }
      const notice = this.store.createMessage({
        roomId: updatedRoom.id,
        author: 'Ukihashi',
        authorType: 'system',
        body: isNeedUser
          ? `${input.author} 请求人类确认，已暂停自动接力。`
          : `${input.author} 标记本轮协作完成 ([DONE])。`,
        metadata: isNeedUser
          ? { gateReason: 'need_user', requestedBy: input.author }
          : { gateReason: 'done', completedBy: input.author },
      });
      this.emitEvent({ type: 'message:created', roomId: updatedRoom.id, message: notice });
      return message;
    }

    if (updatedRoom.status !== 'active') {
      return message;
    }

    // maxAutoTurns === 0 means smart/unlimited mode (only stops on [DONE], [NEED_USER], [NO_ACTION], or failure circuit breaker)
    if (
      input.authorType === 'agent' &&
      updatedRoom.maxAutoTurns > 0 &&
      updatedRoom.autoTurnCount >= updatedRoom.maxAutoTurns
    ) {
      const paused = this.store.updateRoom(updatedRoom.id, { status: 'paused' })!;
      this.emitEvent({ type: 'room:updated', room: paused });
      const notice = this.store.createMessage({
        roomId: updatedRoom.id,
        author: 'Ukihashi',
        authorType: 'system',
        body: `已达到本批自动回合上限 (${updatedRoom.maxAutoTurns})，已挂起等待确认（可一键继续）。`,
        metadata: { gateReason: 'turn_limit', maxAutoTurns: updatedRoom.maxAutoTurns },
      });
      this.emitEvent({ type: 'message:created', roomId: updatedRoom.id, message: notice });
      return message;
    }

    // Coordinator A<->B worker ping-pong escalation guard (Multica pattern)
    const { targets, escalatedToLead, escalationNotice } = this.resolveWakePlan(
      updatedRoom,
      agents,
      message
    );
    if (escalationNotice) {
      const notice = this.store.createMessage({
        roomId: updatedRoom.id,
        author: 'Ukihashi',
        authorType: 'system',
        body: escalationNotice,
        metadata: { gateReason: 'escalated_to_lead' },
      });
      this.emitEvent({ type: 'message:created', roomId: updatedRoom.id, message: notice });
    }
    for (const target of targets) {
      const customInstr =
        escalatedToLead && target.id === escalatedToLead.id
          ? `${this.buildRoleInstructions(updatedRoom, target, Boolean(target.isRemote))} 【仲裁介入】两位成员连续往返已超 3 轮，请立即审阅分歧、拍板方案并决定下一步派工，或附带 [NEED_USER] 请人类决定。`
          : undefined;
      void this.wakeAgent(updatedRoom, target, 'message', customInstr);
    }

    return message;
  }

  private isLeadAuthor(room: Room, agents: AgentProfile[], authorName: string): boolean {
    const lead =
      agents.find((a) => a.id === room.leadAgentId) ?? agents.find((a) => a.role === 'lead');
    if (!lead) return false;
    return lead.name.toLowerCase() === authorName.toLowerCase();
  }

  private resolveWakePlan(
    room: Room,
    agents: AgentProfile[],
    message: Message
  ): {
    targets: AgentProfile[];
    escalatedToLead: AgentProfile | null;
    escalationNotice: string | null;
  } {
    const activeAgents = agents.filter((a) => a.status !== 'offline');
    if (activeAgents.length === 0) {
      return { targets: [], escalatedToLead: null, escalationNotice: null };
    }
    const notAuthor = (a: AgentProfile) => a.name.toLowerCase() !== message.author.toLowerCase();

    if (room.mode === 'coordinator' && message.authorType === 'agent') {
      const lead =
        activeAgents.find((a) => a.id === room.leadAgentId) ??
        activeAgents.find((a) => a.role === 'lead') ??
        activeAgents[0];

      if (lead && message.author.toLowerCase() !== lead.name.toLowerCase()) {
        // Worker spoke: check if Worker directly @mentioned another non-Lead Worker
        const mentionedWorkers = activeAgents.filter(
          (a) =>
            notAuthor(a) &&
            a.id !== lead.id &&
            message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
        );
        if (mentionedWorkers.length > 0) {
          const peer = mentionedWorkers[0];
          const pairKey = [message.author.toLowerCase(), peer.name.toLowerCase()].sort().join('::');
          const prev = this.pairHandoffStreaks.get(room.id);
          const nextCount = prev && prev.pairKey === pairKey ? prev.count + 1 : 1;
          const PAIR_HANDOFF_LIMIT = 3;

          if (nextCount > PAIR_HANDOFF_LIMIT) {
            this.pairHandoffStreaks.delete(room.id);
            return {
              targets: [lead],
              escalatedToLead: lead,
              escalationNotice: `${message.author} ↔ ${peer.name} 连续往返已超 ${PAIR_HANDOFF_LIMIT} 轮，已自动交回主控 @${lead.name} 仲裁。`,
            };
          }
          this.pairHandoffStreaks.set(room.id, { pairKey, count: nextCount });
          return { targets: mentionedWorkers, escalatedToLead: null, escalationNotice: null };
        }
      }
    }

    return {
      targets: this.resolveWakeTargets(room, agents, message),
      escalatedToLead: null,
      escalationNotice: null,
    };
  }

  /**
   * Release a paused/gated room smoothly (Agent HUD Held release + Orca Decision Gate continuation).
   */
  async continueRoom(
    roomId: string,
    mode: 'resume' | 'extend_10' | 'escalate_lead'
  ): Promise<{ room: Room | null; wokenAgents: string[] }> {
    const room = this.store.getRoom(roomId);
    if (!room) return { room: null, wokenAgents: [] };

    this.pairHandoffStreaks.delete(roomId);
    this.consecutiveFailures.delete(roomId);

    const patch: Partial<Room> = {
      status: 'active',
      autoTurnCount: 0,
    };
    if (mode === 'extend_10' && room.maxAutoTurns > 0) {
      patch.maxAutoTurns = Math.min(100, room.maxAutoTurns + 10);
    }

    const updated = this.store.updateRoom(roomId, patch)!;
    this.emitEvent({ type: 'room:updated', room: updated });

    const agents = this.store.listAgents(roomId).filter((a) => a.status !== 'offline');
    if (agents.length === 0) return { room: updated, wokenAgents: [] };

    const lead =
      agents.find((a) => a.id === updated.leadAgentId) ??
      agents.find((a) => a.role === 'lead') ??
      null;

    let targets: AgentProfile[] = [];
    let customInstr: string | undefined;

    if (mode === 'escalate_lead' && lead) {
      targets = [lead];
      customInstr = `${this.buildRoleInstructions(updated, lead, Boolean(lead.isRemote))} 【人类交回主控】请立即审阅最新进展，分配下一项未完成任务或总结收口（完成带 [DONE]）。`;
    } else if (updated.mode === 'coordinator' && lead) {
      targets = [lead];
      customInstr = `${this.buildRoleInstructions(updated, lead, Boolean(lead.isRemote))} 【人工放行继续】人类已放行门控，请继续推进当前目标并调度成员。`;
    } else {
      // Peer mode: wake the most recently mentioned agent, or fallback to last non-author agent
      const recent = this.store.listMessages(roomId, 0).slice(-10).reverse();
      const lastAgentMsg = recent.find((m) => m.authorType !== 'system');
      if (lastAgentMsg && lastAgentMsg.mentions.length > 0) {
        targets = agents.filter((a) =>
          lastAgentMsg.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
        );
      }
      if (targets.length === 0) {
        const lastNonAuthor = lastAgentMsg
          ? agents.find((a) => a.name.toLowerCase() !== lastAgentMsg.author.toLowerCase())
          : agents[0];
        if (lastNonAuthor) targets = [lastNonAuthor];
      }
    }

    const wokenAgents: string[] = [];
    for (const target of targets) {
      await this.wakeAgent(updated, target, 'manual', customInstr);
      wokenAgents.push(target.name);
    }
    return { room: updated, wokenAgents };
  }

  /**
   * Orca-inspired structured Decision Gate: requires plain-language summary, question, and concrete options
   * with `whatHappens` explanations, then pauses the room for human click-to-decide.
   */
  openDecisionGate(params: {
    roomId: string;
    author: string;
    summary: string;
    question: string;
    multiSelect?: boolean;
    options: Array<{
      label: string;
      whatHappens: string;
      tradeoff?: string;
      recommended?: boolean;
    }>;
  }): { message: Message; gate: DecisionGatePayload } {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);

    const summary = params.summary.trim();
    const question = params.question.trim();
    if (!summary) throw new Error('summary 不能为空：请用一句话大白话说明当前现状');
    if (!question) throw new Error('question 不能为空：请写清需要人类拍板的具体问题');
    if (!Array.isArray(params.options) || params.options.length < 2) {
      throw new Error('options 至少需要 2 个明确选项');
    }

    const normalizedOptions: DecisionGateOption[] = params.options.map((opt, idx) => {
      const label = String(opt?.label || '').trim();
      const whatHappens = String(opt?.whatHappens || '').trim();
      if (!label || !whatHappens) {
        throw new Error(`第 ${idx + 1} 个选项必须同时提供 label（标题）和 whatHappens（选了会怎样的大白话说明）`);
      }
      return {
        id: `opt_${idx + 1}`,
        label,
        whatHappens,
        tradeoff: opt.tradeoff?.trim() || undefined,
        recommended: Boolean(opt.recommended),
      };
    });

    const gate: DecisionGatePayload = {
      id: `gate_${crypto.randomBytes(4).toString('hex')}`,
      status: 'pending',
      author: params.author,
      summary,
      question,
      multiSelect: Boolean(params.multiSelect),
      options: normalizedOptions,
      chosenOptionId: null,
      chosenOptionIds: null,
      chosenLabel: null,
      resolutionText: null,
      resolvedAt: null,
    };

    const fallbackBody = [
      `**${question}**`,
      summary,
      ...normalizedOptions.map(
        (o, i) =>
          `${i + 1}. **${o.label}**${o.recommended ? '（推荐）' : ''}：${o.whatHappens}${o.tradeoff ? `（${o.tradeoff}）` : ''}`
      ),
    ].join('\n');

    const message = this.store.createMessage({
      roomId: room.id,
      author: params.author,
      authorType: 'agent',
      body: fallbackBody,
      mentions: [],
      metadata: { decisionGate: gate },
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message });

    const paused = this.store.updateRoom(room.id, { status: 'paused' })!;
    this.emitEvent({ type: 'room:updated', room: paused });

    const notice = this.store.createMessage({
      roomId: room.id,
      author: 'Ukihashi',
      authorType: 'system',
      body: `${params.author} 发起了拍板卡片，等待你选择后继续。`,
      metadata: { gateReason: 'decision_gate', requestedBy: params.author, gateMessageId: message.id },
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });

    return { message, gate };
  }

  /**
   * Resolve a structured Decision Gate card (pick an option, reject for rework, or send custom answer)
   * and inject Orca-style DECISION GATE RESOLVED context into the next turn.
   */
  async resolveDecisionGate(
    roomId: string,
    messageId: number,
    resolution: DecisionGateResolution
  ): Promise<{ updatedMessage: Message | null; replyMessage: Message | null; wokenAgents: string[] }> {
    const room = this.store.getRoom(roomId);
    const gateMsg = this.store.getMessage(messageId);
    if (!room || !gateMsg || gateMsg.roomId !== roomId) {
      throw new Error('找不到对应的拍板卡片');
    }
    if (room.status === 'stopped') {
      throw new Error('房间处于急停状态，请先点击「恢复接力」后再提交拍板。');
    }
    const gate = gateMsg.metadata?.decisionGate as DecisionGatePayload | undefined;
    if (!gate) {
      throw new Error('该消息不包含拍板卡片');
    }

    const agents = this.store.listAgents(roomId).filter((a) => a.status !== 'offline');
    const lead =
      room.mode === 'coordinator'
        ? (agents.find((a) => a.id === room.leadAgentId) ?? agents.find((a) => a.role === 'lead') ?? null)
        : null;
    const requester =
      agents.find((a) => a.name.toLowerCase() === gate.author.toLowerCase()) ?? lead ?? agents[0] ?? null;
    const targetName = (lead ?? requester)?.name;
    const mentionPrefix = targetName ? `@${targetName} ` : '';

    let nextGate: DecisionGatePayload;
    let userBody: string;
    let gateContext: string;

    if (resolution.kind === 'option') {
      const requestedIds =
        Array.isArray(resolution.optionIds) && resolution.optionIds.length > 0
          ? resolution.optionIds
          : [resolution.optionId];
      const pickedList = gate.options.filter((o) => requestedIds.includes(o.id));
      if (pickedList.length === 0) throw new Error('无效的选项');
      const note = resolution.note?.trim();
      const combinedLabel = pickedList.map((p) => p.label).join(' + ');
      const combinedDetail = pickedList.map((p) => `${p.label}（${p.whatHappens}）`).join('；');
      nextGate = {
        ...gate,
        status: 'resolved',
        chosenOptionId: pickedList[0].id,
        chosenOptionIds: pickedList.map((p) => p.id),
        chosenLabel: combinedLabel,
        resolutionText: note || combinedLabel,
        resolvedAt: new Date().toISOString(),
      };
      userBody = `${mentionPrefix}已拍板选择：${combinedDetail}${note ? `\n补充说明：${note}` : ''}`;
      gateContext = `--- DECISION GATE RESOLVED ---\nQuestion: ${gate.question}\nChosen: ${combinedDetail}${note ? `\nUser Note: ${note}` : ''}\n---`;
    } else if (resolution.kind === 'reject') {
      const reason = resolution.reason?.trim() || '当前方案与成果未达预期，请重新自查并打回返工';
      nextGate = {
        ...gate,
        status: 'rejected',
        chosenOptionId: null,
        chosenLabel: '打回重做',
        resolutionText: reason,
        resolvedAt: new Date().toISOString(),
      };
      userBody = `${mentionPrefix}这版验收不通过，打回返工：${reason}`;
      gateContext = `--- DECISION GATE REJECTED (REWORK REQUIRED) ---\nQuestion: ${gate.question}\nRejection Reason: ${reason}\n请按高标准重新审视并安排返工，达成真正可交付水准后再提交。\n---`;
    } else {
      const text = resolution.text.trim();
      if (!text) throw new Error('答复内容不能为空');
      nextGate = {
        ...gate,
        status: 'resolved',
        chosenOptionId: null,
        chosenLabel: '自定义答复',
        resolutionText: text,
        resolvedAt: new Date().toISOString(),
      };
      userBody = `${mentionPrefix}拍板答复：${text}`;
      gateContext = `--- DECISION GATE RESOLVED ---\nQuestion: ${gate.question}\nResolution: ${text}\n---`;
    }

    const updatedMessage = this.store.updateMessageMetadata(messageId, {
      ...gateMsg.metadata,
      decisionGate: nextGate,
    });
    if (updatedMessage) {
      this.emitEvent({ type: 'message:updated', roomId, message: updatedMessage });
    }

    const remainingPendingGates = this.store
      .listMessages(roomId, 0)
      .some((m) => (m.metadata?.decisionGate as DecisionGatePayload | undefined)?.status === 'pending');

    this.pairHandoffStreaks.delete(roomId);
    this.consecutiveFailures.delete(roomId);

    const replyMessage = await this.postMessageAndDispatch({
      roomId,
      author: '用户',
      authorType: 'user',
      body: userBody,
      replyTo: messageId,
      skipWake: true,
    });

    if (remainingPendingGates) {
      return { updatedMessage, replyMessage, wokenAgents: [] };
    }

    const activeRoom = this.store.updateRoom(roomId, { status: 'active', autoTurnCount: 0 })!;
    this.emitEvent({ type: 'room:updated', room: activeRoom });

    const target = lead ?? requester;
    const wokenAgents: string[] = [];
    if (target) {
      const customInstr = `${this.buildRoleInstructions(activeRoom, target, Boolean(target.isRemote))}\n\n${gateContext}`;
      await this.wakeAgent(activeRoom, target, 'manual', customInstr);
      wokenAgents.push(target.name);
    }

    return { updatedMessage, replyMessage, wokenAgents };
  }

  /**
   * Orca-inspired `worker_done` structured deliverable receipt: enforces concrete modified files,
   * artifact paths, verification proof, and honest known issues, then triggers Lead/peer verification.
   */
  async submitDeliverable(params: {
    roomId: string;
    author: string;
    summary: string;
    filesModified?: string[];
    artifacts?: string[];
    verification: string;
    knownIssues?: string;
    isRemote?: boolean;
  }): Promise<{ message: Message; deliverable: DeliverablePayload }> {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);

    const summary = params.summary.trim();
    const verification = params.verification.trim();
    if (!summary) throw new Error('summary 不能为空：请说明实际完成了什么');
    if (!verification) throw new Error('verification 不能为空：请说明你如何自检/验证了这份成果');

    const filesModified = (params.filesModified ?? []).map((f) => f.trim()).filter(Boolean);
    const artifacts = (params.artifacts ?? []).map((a) => a.trim()).filter(Boolean);
    const knownIssues = params.knownIssues?.trim() || null;

    const deliverable: DeliverablePayload = {
      author: params.author,
      summary,
      filesModified,
      artifacts,
      verification,
      knownIssues,
    };

    const lines = [
      `**交付摘要**：${summary}`,
      filesModified.length > 0 ? `**改动文件**：${filesModified.map((f) => `\`${f}\``).join('、')}` : '',
      `**自检验证**：${verification}`,
      knownIssues ? `**已知问题/风险**：${knownIssues}` : '',
    ].filter(Boolean);

    const agents = this.store.listAgents(room.id).filter((a) => a.status !== 'offline');
    const lead =
      room.mode === 'coordinator'
        ? (agents.find((a) => a.id === room.leadAgentId) ?? agents.find((a) => a.role === 'lead') ?? null)
        : null;
    const isFromLead = Boolean(lead && lead.name.toLowerCase() === params.author.toLowerCase());
    const hadDirectConsultWaiter = this.consultReplyWaiters.has(
      this.waiterKey(room.id, params.author)
    );

    const message = await this.postMessageAndDispatch({
      roomId: room.id,
      author: params.author,
      authorType: 'agent',
      body: lines.join('\n'),
      attachmentPaths: artifacts,
      metadata: { deliverable },
      isRemote: params.isRemote,
      skipWake: !isFromLead && Boolean(lead),
    });

    // In coordinator mode, wake Lead with an explicit strict verification checklist
    // (skip when this deliverable already fulfilled a Native-Lead direct consult).
    if (!isFromLead && lead && !hadDirectConsultWaiter) {
      const otherReviewers = agents
        .filter(
          (a) =>
            a.id !== lead.id && a.name.toLowerCase() !== params.author.toLowerCase()
        )
        .map((a) => `@${a.name}`);
      const crossReviewHint =
        otherReviewers.length > 0
          ? `你也可以先指派 ${otherReviewers.join(' / ')} 做交叉挑刺审查。`
          : '';
      const verifyInstr = [
        this.buildRoleInstructions(room, lead, Boolean(lead.isRemote)),
        `【强制验收提醒】${params.author} 提交了结构化交付回执。请亲自核查其改动文件与产物预览（${filesModified.length} 个改动文件，${artifacts.length} 个产物附件），不要只凭口头描述放行。${knownIssues ? `注意对方已自报遗留问题：「${knownIssues}」。` : ''}${crossReviewHint} 如未达房间验收标准，立刻列出具体问题打回 @${params.author} 返工！`,
      ].join(' ');
      void this.wakeAgent(room, lead, 'message', verifyInstr);
    }

    return { message, deliverable };
  }

  /**
   * Live Antigravity-style execution plan checklist (`ukihashi_update_steps`):
   * Updates the author's active plan message in place (zero chat spam!) within the current
   * user task turn, or creates a fresh checklist card on a new task or when `reset: true`.
   */
  updateExecutionPlan(params: {
    roomId: string;
    author: string;
    title?: string;
    steps: Array<{ title: string; status: PlanStepStatus; owner?: string }>;
    reset?: boolean;
  }): { message: Message; plan: ExecutionPlanPayload; created: boolean } {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);

    const author = params.author.trim();
    if (!author) throw new Error('author 不能为空');
    if (!Array.isArray(params.steps) || params.steps.length === 0) {
      throw new Error('steps 至少需要 1 个步骤');
    }
    if (params.steps.length > 12) {
      throw new Error('steps 最多支持 12 个步骤');
    }

    const validStatuses = new Set<PlanStepStatus>([
      'pending',
      'in_progress',
      'done',
      'failed',
      'skipped',
    ]);
    const normalizedSteps: PlanStep[] = params.steps.map((s, idx) => {
      const title = String(s?.title || '').trim();
      if (!title) throw new Error(`第 ${idx + 1} 个步骤缺少 title`);
      const status: PlanStepStatus = validStatuses.has(s.status) ? s.status : 'pending';
      const owner = typeof s.owner === 'string' && s.owner.trim() ? s.owner.trim() : undefined;
      return owner ? { title, status, owner } : { title, status };
    });

    const now = new Date().toISOString();
    const trimmedTitle = typeof params.title === 'string' && params.title.trim() ? params.title.trim() : undefined;

    // Look backwards within the current turn (since the latest user message) to reuse in place
    let existingMsg: Message | null = null;
    if (!params.reset) {
      const recent = this.store.listMessages(room.id, 0);
      for (let i = recent.length - 1; i >= 0; i--) {
        const m = recent[i];
        if (m.authorType === 'user') break;
        if (
          m.authorType === 'agent' &&
          m.author.toLowerCase() === author.toLowerCase() &&
          m.metadata?.executionPlan
        ) {
          existingMsg = m;
          break;
        }
      }
    }

    const buildPlanFallbackBody = (titleVal: string | undefined) => {
      const doneCount = normalizedSteps.filter(
        (s) => s.status === 'done' || s.status === 'skipped'
      ).length;
      return [
        `${titleVal ? `**${titleVal}** · ` : ''}${doneCount}/${normalizedSteps.length} steps`,
        ...normalizedSteps.map(
          (s) => `- [${s.status === 'done' || s.status === 'skipped' ? 'x' : ' '}] ${s.title}`
        ),
      ].join('\n');
    };

    if (existingMsg && existingMsg.metadata?.executionPlan) {
      const prevPlan = existingMsg.metadata.executionPlan as ExecutionPlanPayload;
      const nextTitle = trimmedTitle ?? prevPlan.title;
      const nextPlan: ExecutionPlanPayload = {
        id: prevPlan.id,
        author,
        title: nextTitle,
        steps: normalizedSteps,
        startedAt: prevPlan.startedAt || existingMsg.createdAt || now,
        updatedAt: now,
      };
      const updated = this.store.updateMessageMetadata(
        existingMsg.id,
        {
          ...existingMsg.metadata,
          executionPlan: nextPlan,
        },
        buildPlanFallbackBody(nextTitle)
      )!;
      this.emitEvent({ type: 'message:updated', roomId: room.id, message: updated });
      return { message: updated, plan: nextPlan, created: false };
    }

    const plan: ExecutionPlanPayload = {
      id: `plan_${crypto.randomBytes(4).toString('hex')}`,
      author,
      title: trimmedTitle,
      steps: normalizedSteps,
      startedAt: now,
      updatedAt: now,
    };

    const fallbackBody = buildPlanFallbackBody(trimmedTitle);

    const message = this.store.createMessage({
      roomId: room.id,
      author,
      authorType: 'agent',
      body: fallbackBody,
      metadata: { executionPlan: plan },
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message });
    return { message, plan, created: true };
  }

  resolveWakeTargets(room: Room, agents: AgentProfile[], message: Message): AgentProfile[] {
    const activeAgents = agents.filter((a) => a.status !== 'offline');
    if (activeAgents.length === 0) return [];

    const notAuthor = (a: AgentProfile) => a.name.toLowerCase() !== message.author.toLowerCase();

    if (room.mode === 'coordinator') {
      const lead =
        activeAgents.find((a) => a.id === room.leadAgentId) ??
        activeAgents.find((a) => a.role === 'lead') ??
        activeAgents[0];

      if (message.authorType === 'user') {
        if (message.mentions.length > 0) {
          return activeAgents.filter((a) =>
            message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
          );
        }
        return lead ? [lead] : [];
      }

      if (lead && message.author.toLowerCase() === lead.name.toLowerCase()) {
        const mentioned = activeAgents.filter(
          (a) => notAuthor(a) && message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
        );
        if (mentioned.length > 0) return mentioned;
        const tasks = parseCoordinatorTasks(message.body);
        const taskTargets = activeAgents.filter(
          (a) =>
            notAuthor(a) &&
            tasks.some((t) => t.assigneeName && t.assigneeName.toLowerCase() === a.name.toLowerCase())
        );
        return taskTargets;
      }

      // Worker spoke -> wake Lead to review
      return lead && notAuthor(lead) ? [lead] : [];
    }

    // Peer mode
    if (message.mentions.length > 0) {
      return activeAgents.filter(
        (a) => notAuthor(a) && message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
      );
    }

    if (room.peerStrategy === 'broadcast' && message.authorType === 'user') {
      return activeAgents;
    }

    if (room.peerStrategy === 'round_robin') {
      if (message.authorType === 'user') {
        return [activeAgents[0]];
      }
      const idx = activeAgents.findIndex((a) => a.name.toLowerCase() === message.author.toLowerCase());
      const next = activeAgents[(idx + 1) % activeAgents.length];
      return next && notAuthor(next) ? [next] : [];
    }

    return [];
  }

  extractDispatchedTaskIds(messages: Message[]): string[] {
    const ids = new Set<string>();
    for (const m of messages) {
      const tid = m.metadata?.dispatchedTaskId;
      if (typeof tid === 'string' && tid.trim()) {
        ids.add(tid.trim());
      }
    }
    return Array.from(ids);
  }

  /**
   * Multica-inspired honest claim transition: promote ONLY the explicitly matched 'queued'
   * tasks (by `taskIds`) assigned to `agentId` to 'in_progress' — never blindly promote
   * unrelated queued tasks when the agent replies to an older discussion!
   */
  claimQueuedTasksForAgent(roomId: string, agentId: string, taskIds: string[]): number {
    if (!taskIds || taskIds.length === 0) return 0;
    const room = this.store.getRoom(roomId);
    if (!room || room.status === 'stopped') return 0;
    const allowed = new Set(taskIds);
    const queued = this.store
      .listTasks(roomId)
      .filter((t) => t.status === 'queued' && t.assignedAgentId === agentId && allowed.has(t.id));
    if (queued.length === 0) return 0;
    for (const task of queued) {
      this.store.updateTask(task.id, { status: 'in_progress' });
    }
    this.emitEvent({
      type: 'task:updated',
      roomId,
      tasks: this.store.listTasks(roomId),
    });
    return queued.length;
  }

  /**
   * Dispatch a Kanban task to an agent honestly:
   * - Starts as 'queued' (等待领取), never falsely 'in_progress' before the agent claims it.
   * - If the target agent is listening (MCP) or managed (CLI/API) and wakes immediately, promotes to 'in_progress'.
   * - If the target MCP agent is offline/detached, stays 'queued' with an actionable offline notice.
   */
  async dispatchTask(
    roomId: string,
    taskId: string,
    agentId: string
  ): Promise<{ task: TaskItem; woken: boolean; message: Message; tasks: TaskItem[] }> {
    const room = this.store.getRoom(roomId);
    if (!room) throw new Error(`找不到房间: ${roomId}`);
    const agent = this.store.getAgent(agentId);
    if (!agent || agent.roomId !== roomId) throw new Error('找不到目标成员');
    const existing = this.store.listTasks(roomId).find((t) => t.id === taskId);
    if (!existing) throw new Error('找不到目标任务');

    if (existing.status === 'todo' || existing.status === 'blocked' || existing.status === 'queued') {
      this.store.updateTask(taskId, {
        status: 'queued',
        assignedAgentId: agent.id,
      });
    } else if (existing.assignedAgentId !== agent.id) {
      this.store.updateTask(taskId, { assignedAgentId: agent.id });
    }
    this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });

    const detail = existing.description?.trim() ? `\n\n${existing.description.trim()}` : '';
    const body = `@${agent.name} 请认领并推进任务「${existing.title}」${detail}\n\n完成后请通过 \`ukihashi_update_task\` 将任务状态更新为 \`review\` 或 \`done\`。`;

    const message = await this.postMessageAndDispatch({
      roomId,
      author: '用户',
      authorType: 'user',
      body,
      skipWake: true,
      metadata: {
        dispatchedTaskId: taskId,
        targetAgentId: agent.id,
        targetAgentName: agent.name,
      },
    });

    let woken = false;
    if (room.status !== 'stopped') {
      let activeRoom = room;
      if (room.status === 'paused') {
        activeRoom = this.store.updateRoom(room.id, { status: 'active', autoTurnCount: 0 })!;
        this.emitEvent({ type: 'room:updated', room: activeRoom });
      }
      woken = await this.wakeAgent(activeRoom, agent, 'message');
      if (woken) {
        this.claimQueuedTasksForAgent(roomId, agent.id, [taskId]);
      }
    }

    const tasks = this.store.listTasks(roomId);
    const task = tasks.find((t) => t.id === taskId) ?? existing;
    return { task, woken, message, tasks };
  }

  isAgentWaiting(roomId: string, agentName: string): boolean {
    const key = this.waiterKey(roomId, agentName);
    return this.waiters.has(key) || this.silentGraceTimers.has(key);
  }

  private isShuttingDown(): boolean {
    return this.disposed || this.store.isClosed();
  }

  async wakeAgent(
    room: Room,
    agent: AgentProfile,
    reason: 'message' | 'manual',
    customInstructions?: string
  ): Promise<boolean> {
    if (this.isShuttingDown()) return false;
    let currentAgent = agent;
    if (!currentAgent.isRemote && currentAgent.worktreePath && !this.worktreeManager.isWorktreeValidForRoomSync(room, currentAgent.worktreePath)) {
      currentAgent =
        this.store.updateAgent(currentAgent.id, { worktreePath: null, branchName: null }) ??
        currentAgent;
      this.emitEvent({
        type: 'agents:updated',
        roomId: room.id,
        agents: this.store.listAgents(room.id),
      });
    }
    if (
      room.repoPath &&
      room.autoWorktree &&
      !currentAgent.isRemote &&
      (!currentAgent.worktreePath || !fs.existsSync(currentAgent.worktreePath))
    ) {
      const repoCheck = await this.worktreeManager.validateGitRepo(room.repoPath);
      if (this.isShuttingDown()) return false;
      if (repoCheck.valid) {
        try {
          currentAgent = await this.worktreeManager.ensureWorktree(room, currentAgent);
          if (this.isShuttingDown()) return false;
          const worktrees = await this.worktreeManager.inspectRoomWorktrees(
            room,
            this.store.listAgents(room.id)
          );
          if (this.isShuttingDown()) return false;
          this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
        } catch (err) {
          if (this.isShuttingDown()) return false;
          const notice = this.store.createMessage({
            roomId: room.id,
            author: 'Ukihashi',
            authorType: 'system',
            body: `为 ${agent.name} 准备隔离 Git Worktree 失败，已中止运行以保护主工作区：${(err as Error).message}`,
          });
          this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
          if (currentAgent.provider !== 'mcp_external') {
            return false;
          }
        }
      }
    }

    const key = this.waiterKey(room.id, currentAgent.name);
    const pendingGrace = this.silentGraceTimers.get(key);
    if (pendingGrace) {
      clearTimeout(pendingGrace);
      this.silentGraceTimers.delete(key);
    }

    const entry = this.waiters.get(key);
    if (entry) {
      clearTimeout(entry.timer);
      this.waiters.delete(key);

      const unread = this.store.listMessages(room.id, currentAgent.lastReadMessageId);
      const maxId = unread.length > 0 ? unread[unread.length - 1].id : currentAgent.lastReadMessageId;
      const updated = this.store.updateAgent(currentAgent.id, {
        lastReadMessageId: maxId,
        status: 'working',
      })!;
      this.emitEvent({
        type: 'agent:status',
        roomId: room.id,
        agentId: currentAgent.id,
        status: 'working',
      });

      const isRemote = Boolean(updated.isRemote);
      this.claimQueuedTasksForAgent(room.id, updated.id, this.extractDispatchedTaskIds(unread));
      entry.resolve(
        this.formatWaiterPayload(room, updated, isRemote, {
          woken: true,
          reason,
          unreadMessages: unread,
          instructions: customInstructions,
        })
      );
      return true;
    }

    if (currentAgent.provider === 'mcp_external') {
      if (!this.externalWakeQueuedHandler && customInstructions) {
        return false;
      }
      const unread = this.store.listMessages(room.id, currentAgent.lastReadMessageId);
      const latest = unread[unread.length - 1];
      let deliveredToHookWaiter = false;
      if (this.externalWakeQueuedHandler) {
        const promptBody = customInstructions
          ? `[Ukihashi 房间「${room.name}」] ${customInstructions}\n\n请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看最新上下文并用 ukihashi_post_message 回复。`
          : latest
            ? `[Ukihashi 房间「${room.name}」] 收到来自 ${latest.author} 的新消息：${latest.body.slice(0, 600)}\n\n请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看完整上下文并用 ukihashi_post_message 回复。`
            : `[Ukihashi 房间「${room.name}」] 收到唤醒信号，请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看上下文并回复。`;

        deliveredToHookWaiter = Boolean(
          this.externalWakeQueuedHandler({
            room,
            agent: currentAgent,
            latestMessageId: latest?.id ?? currentAgent.lastReadMessageId,
            prompt: promptBody,
          })
        );
      }

      if (deliveredToHookWaiter) {
        const maxId = latest ? latest.id : currentAgent.lastReadMessageId;
        this.store.updateAgent(currentAgent.id, {
          lastReadMessageId: maxId,
          status: 'working',
        });
        this.emitEvent({
          type: 'agent:status',
          roomId: room.id,
          agentId: currentAgent.id,
          status: 'working',
        });
        this.claimQueuedTasksForAgent(room.id, currentAgent.id, this.extractDispatchedTaskIds(unread));
        return true;
      }

      if (!customInstructions) {
        const notice = this.store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: `@${currentAgent.name} 尚未挂起监听`,
          metadata: {
            noticeType: 'agent_offline',
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            dispatchedTaskId:
              typeof latest?.metadata?.dispatchedTaskId === 'string'
                ? latest.metadata.dispatchedTaskId
                : undefined,
          },
        });
        this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
      }
      return false;
    }

    const managedUnread = this.store.listMessages(room.id, currentAgent.lastReadMessageId);
    this.claimQueuedTasksForAgent(
      room.id,
      currentAgent.id,
      this.extractDispatchedTaskIds(managedUnread)
    );
    await this.runManagedAgentTurn(room, currentAgent);
    return true;
  }

  private async runManagedAgentTurn(room: Room, agent: AgentProfile): Promise<void> {
    const lockKey = this.procKey(room.id, agent.id);
    if (this.runningAgents.has(lockKey)) {
      const steerHandler = this.activeSteerHandlers.get(lockKey);
      if (steerHandler) {
        const cursor = this.deliveredUpToId.get(lockKey) ?? agent.lastReadMessageId;
        const freshUnread = this.store.listMessages(room.id, cursor);
        const steerMessages = freshUnread.filter(
          (m) => m.authorType !== 'system' && m.author.toLowerCase() !== agent.name.toLowerCase()
        );
        if (steerMessages.length > 0) {
          const steerText = steerMessages
            .map((m) => `[#${m.id} ${m.author} 实时插话]: ${m.body}`)
            .join('\n\n');
          const steered = await steerHandler(steerText).catch(() => false);
          if (steered) {
            this.deliveredUpToId.set(lockKey, freshUnread[freshUnread.length - 1].id);
            return;
          }
        }
      }
      this.pendingReruns.add(lockKey);
      return;
    }
    this.runningAgents.add(lockKey);
    const ac = new AbortController();
    this.activeAbortControllers.set(lockKey, ac);

    this.store.updateAgent(agent.id, { status: 'thinking' });
    this.emitEvent({
      type: 'agent:status',
      roomId: room.id,
      agentId: agent.id,
      status: 'thinking',
    });

    try {
      const recentMessages = this.store.listMessages(room.id, 0);
      const unreadMessages = this.store.listMessages(room.id, agent.lastReadMessageId);
      const initialCursor =
        recentMessages.length > 0
          ? recentMessages[recentMessages.length - 1].id
          : agent.lastReadMessageId;
      this.deliveredUpToId.set(lockKey, initialCursor);
      const allAgents = this.store.listAgents(room.id);
      const worktreePath = this.resolveScopedWorkDir(room, agent, false) ?? os.tmpdir();

      let streamed = '';
      const reply = await runAgentAdapter({
        room,
        agent,
        allAgents,
        unreadMessages: unreadMessages.length > 0 ? unreadMessages : recentMessages.slice(-1),
        recentMessages,
        worktreePath,
        approvalManager: this.approvalManager,
        appSettings: this.store.getAppSettings(),
        signal: ac.signal,
        onSessionId: (sid) => {
          const nextSid = sid.trim() || null;
          if (nextSid !== agent.sessionId) {
            this.store.updateAgent(agent.id, { sessionId: nextSid });
            this.emitEvent({
              type: 'agents:updated',
              roomId: room.id,
              agents: this.store.listAgents(room.id),
            });
          }
        },
        onPlanUpdate: ({ title, steps }) => {
          if (!steps || steps.length === 0) return;
          try {
            this.updateExecutionPlan({
              roomId: room.id,
              author: agent.name,
              title,
              steps: steps.slice(0, 12),
            });
          } catch {
            // ignore malformed plan payloads from external agents
          }
        },
        onChunk: (chunk) => {
          streamed += chunk;
          this.emitEvent({
            type: 'agent:stream',
            roomId: room.id,
            agentId: agent.id,
            agentName: agent.name,
            chunk,
            done: false,
          });
        },
        registerProcess: (proc) => {
          if (proc) {
            this.activeProcesses.set(lockKey, proc);
          } else {
            this.activeProcesses.delete(lockKey);
          }
        },
        registerSteerHandler: (handler) => {
          if (handler) {
            this.activeSteerHandlers.set(lockKey, handler);
          } else {
            this.activeSteerHandlers.delete(lockKey);
          }
        },
      });

      this.emitEvent({
        type: 'agent:stream',
        roomId: room.id,
        agentId: agent.id,
        agentName: agent.name,
        chunk: '',
        done: true,
      });

      if (this.store.isClosed()) return;

      const finalBody = (reply || streamed).trim();
      const maxRead = Math.max(
        initialCursor,
        this.deliveredUpToId.get(lockKey) ?? 0,
        agent.lastReadMessageId
      );
      this.store.updateAgent(agent.id, { status: 'idle', lastReadMessageId: maxRead });
      this.emitEvent({
        type: 'agent:status',
        roomId: room.id,
        agentId: agent.id,
        status: 'idle',
      });

      if (finalBody) {
        await this.postMessageAndDispatch({
          roomId: room.id,
          author: agent.name,
          authorType: 'agent',
          body: finalBody,
        });
      }
    } catch (err) {
      if (this.store.isClosed()) return;
      this.emitEvent({
        type: 'agent:stream',
        roomId: room.id,
        agentId: agent.id,
        agentName: agent.name,
        chunk: '',
        done: true,
      });
      const classified = classifyAgentError(err);
      const nextStatus = classified.code === 'aborted' ? 'idle' : 'error';
      this.store.updateAgent(agent.id, { status: nextStatus });
      this.emitEvent({
        type: 'agent:status',
        roomId: room.id,
        agentId: agent.id,
        status: nextStatus,
      });
      const errMsg = this.store.createMessage({
        roomId: room.id,
        author: 'Ukihashi',
        authorType: 'system',
        body:
          classified.code === 'aborted'
            ? `${agent.name} 已停止本轮运行。`
            : `${agent.name} 执行失败（${classified.label}）：${(err as Error).message}`,
        metadata: {
          errorCode: classified.code,
          errorLabel: classified.label,
          retryable: classified.retryable,
          retryAgentId: agent.id,
          retryAgentName: agent.name,
        },
      });
      this.emitEvent({ type: 'message:created', roomId: room.id, message: errMsg });

      // Orca-inspired consecutive failure circuit breaker: trip at 3 consecutive failures
      if (classified.code !== 'aborted') {
        const failCount = (this.consecutiveFailures.get(room.id) ?? 0) + 1;
        this.consecutiveFailures.set(room.id, failCount);
        if (failCount >= 3) {
          this.consecutiveFailures.delete(room.id);
          const freshRoom = this.store.getRoom(room.id);
          if (freshRoom && freshRoom.status === 'active') {
            const paused = this.store.updateRoom(room.id, { status: 'paused' })!;
            this.emitEvent({ type: 'room:updated', room: paused });
            const cbMsg = this.store.createMessage({
              roomId: room.id,
              author: 'Ukihashi',
              authorType: 'system',
              body: '连续 3 次执行失败，已触发异常熔断并暂停自动接力，等待人类检查后继续。',
              metadata: { gateReason: 'circuit_broken' },
            });
            this.emitEvent({ type: 'message:created', roomId: room.id, message: cbMsg });
          }
        }
      }
    } finally {
      this.runningAgents.delete(lockKey);
      this.activeProcesses.delete(lockKey);
      this.activeAbortControllers.delete(lockKey);
      this.activeSteerHandlers.delete(lockKey);
      this.deliveredUpToId.delete(lockKey);
      if (this.pendingReruns.delete(lockKey) && !this.isShuttingDown()) {
        const freshRoom = this.store.getRoom(room.id);
        const freshAgent = this.store.getAgent(agent.id);
        if (freshRoom && freshAgent && freshRoom.status === 'active') {
          void this.runManagedAgentTurn(freshRoom, freshAgent);
        }
      }
    }
  }

  rollbackDelivery(roomId: string, agentName: string, payload: WaiterPayload): void {
    if (this.store.isClosed()) return;
    if (!payload.woken || payload.unreadMessages.length === 0) return;
    const agent = this.store.findAgentByName(roomId, agentName);
    if (!agent) return;
    this.store.updateAgent(agent.id, {
      lastReadMessageId: Math.max(0, payload.unreadMessages[0].id - 1),
      status: 'idle',
    });
    this.emitEvent({
      type: 'agent:status',
      roomId,
      agentId: agent.id,
      status: 'idle',
    });
  }

  private shouldUnreadMessageWake(
    room: Room,
    agents: AgentProfile[],
    agent: AgentProfile,
    msg: Message
  ): boolean {
    if (msg.authorType === 'system') return false;
    if (msg.metadata?.directConsult === true || msg.metadata?.directConsultReply === true) {
      return false;
    }
    if (msg.author.toLowerCase() === agent.name.toLowerCase()) return false;
    if (msg.mentions.length > 0) {
      return msg.mentions.some((m) => m.toLowerCase() === agent.name.toLowerCase());
    }
    if (room.mode === 'coordinator') {
      const targets = this.resolveWakeTargets(room, agents, msg);
      return targets.some((t) => t.id === agent.id);
    }
    return true;
  }

  async waitForTurn(
    roomId: string,
    agentName: string,
    timeoutSec = 90,
    signal?: AbortSignal,
    options?: { isRemote?: boolean; silentPoll?: boolean }
  ): Promise<WaiterPayload> {
    if (this.isShuttingDown()) throw new Error('Ukihashi 正在退出。');
    const isRemote = Boolean(options?.isRemote);
    const silentPoll = Boolean(options?.silentPoll);
    const room = this.store.getRoom(roomId);
    if (!room) {
      throw new Error(`找不到房间: ${roomId}`);
    }
    let agent = this.store.findAgentByName(roomId, agentName);
    if (!agent) {
      agent = this.store.createAgent({
        roomId,
        name: agentName,
        role: room.mode === 'coordinator' ? 'worker' : 'peer',
        provider: 'mcp_external',
        isRemote,
      });
      this.emitEvent({
        type: 'agents:updated',
        roomId,
        agents: this.store.listAgents(roomId),
      });
    } else if (isRemote && !agent.isRemote) {
      throw new Error(
        `名称「${agentName}」已被宿主机本地 Agent 占用，远端 Agent 请换一个名称（如 Friend-${agentName}）`
      );
    }

    if (
      !isRemote &&
      agent.worktreePath &&
      !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
    ) {
      agent =
        this.store.updateAgent(agent.id, { worktreePath: null, branchName: null }) ?? agent;
    }

    if (
      room.repoPath &&
      room.autoWorktree &&
      (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) &&
      !isRemote
    ) {
      try {
        agent = await this.worktreeManager.ensureWorktree(room, agent);
      } catch {
        // ignore worktree error during wait attach
      }
      if (this.isShuttingDown()) {
        return this.formatWaiterPayload(room, agent, isRemote, {
          woken: false,
          reason: 'stopped',
          unreadMessages: [],
          instructions: 'Ukihashi 正在退出。',
        });
      }
    }

    const allAgents = this.store.listAgents(roomId);
    const allUnread = this.store.listMessages(roomId, agent.lastReadMessageId);
    const wakeableUnread = allUnread.filter((m) =>
      this.shouldUnreadMessageWake(room, allAgents, agent!, m)
    );

    if (wakeableUnread.length > 0 && room.status === 'active') {
      const maxId = allUnread[allUnread.length - 1].id;
      const updated = this.store.updateAgent(agent.id, {
        lastReadMessageId: maxId,
        status: 'working',
      })!;
      this.emitEvent({
        type: 'agent:status',
        roomId,
        agentId: updated.id,
        status: 'working',
      });
      this.claimQueuedTasksForAgent(roomId, updated.id, this.extractDispatchedTaskIds(allUnread));
      return this.formatWaiterPayload(room, updated, isRemote, {
        woken: true,
        reason: 'message',
        unreadMessages: allUnread,
      });
    }

    const key = this.waiterKey(roomId, agent.name);
    const existingGrace = this.silentGraceTimers.get(key);
    if (existingGrace) {
      clearTimeout(existingGrace);
      this.silentGraceTimers.delete(key);
    }

    // Supersede any stale waiter for the same agent so dead connections never steal wakeups
    const previous = this.waiters.get(key);
    if (previous) {
      this.waiters.delete(key);
      previous.cancel('superseded', '已被新的监听连接接管。');
    }

    const listeningAgent =
      agent.status === 'listening'
        ? agent
        : this.store.updateAgent(agent.id, { status: 'listening' })!;
    if (agent.status !== 'listening') {
      this.emitEvent({
        type: 'agent:status',
        roomId,
        agentId: listeningAgent.id,
        status: 'listening',
      });
    }

    const cappedMs = Math.min(Math.max(timeoutSec, 1), 300) * 1000;

    return new Promise<WaiterPayload>((resolve) => {
      let settled = false;

      const isCurrentWaiter = () => this.waiters.get(key) === entry;

      const finish = (payload: WaiterPayload) => {
        if (settled) return;
        settled = true;
        clearTimeout(entry.timer);
        if (isCurrentWaiter()) {
          this.waiters.delete(key);
        }
        signal?.removeEventListener('abort', onAbort);
        resolve(payload);
      };

      const markIdleIfCurrent = () => {
        if (this.store.isClosed()) return;
        if (this.waiters.has(key)) return;
        const current = this.store.getAgent(listeningAgent.id);
        if (!current || current.status !== 'listening') return;
        const freshAgent = this.store.updateAgent(listeningAgent.id, { status: 'idle' }) ?? current;
        this.emitEvent({
          type: 'agent:status',
          roomId,
          agentId: freshAgent.id,
          status: 'idle',
        });
      };

      const entry: PendingWaiter = {
        resolve: (payload) => {
          finish(payload);
        },
        cancel: (reason, instructions) => {
          const freshRoom = this.store.isClosed() ? room : (this.store.getRoom(roomId) ?? room);
          const freshAgent = this.store.isClosed()
            ? listeningAgent
            : (this.store.getAgent(listeningAgent.id) ?? listeningAgent);
          finish(
            this.formatWaiterPayload(freshRoom, freshAgent, isRemote, {
              woken: false,
              reason,
              unreadMessages: [],
              instructions,
            })
          );
        },
        timer: setTimeout(() => {
          const stillCurrent = isCurrentWaiter();
          if (stillCurrent) {
            this.waiters.delete(key);
          }

          if (stillCurrent && !this.store.isClosed()) {
            if (silentPoll) {
              // Keep status seamlessly as 'listening' across silent bridge chunks;
              // if the bridge doesn't reconnect within 6s, fall back to 'idle'.
              const grace = setTimeout(() => {
                this.silentGraceTimers.delete(key);
                markIdleIfCurrent();
              }, 6000);
              grace.unref?.();
              this.silentGraceTimers.set(key, grace);
            } else {
              markIdleIfCurrent();
            }
          }

          const freshRoom = this.store.isClosed() ? room : (this.store.getRoom(roomId) ?? room);
          const freshAgent = this.store.isClosed()
            ? listeningAgent
            : (this.store.getAgent(listeningAgent.id) ?? listeningAgent);
          finish(
            this.formatWaiterPayload(freshRoom, freshAgent, isRemote, {
              woken: false,
              reason: 'timeout',
              unreadMessages: [],
              instructions: 'No new message yet. Call ukihashi_wait_for_turn again to keep listening.',
            })
          );
        }, cappedMs),
      };
      entry.timer.unref?.();

      const onAbort = () => {
        const stillCurrent = isCurrentWaiter();
        if (stillCurrent) {
          this.waiters.delete(key);
          markIdleIfCurrent();
        }
        const freshRoom = this.store.isClosed() ? room : (this.store.getRoom(roomId) ?? room);
        const freshAgent = this.store.isClosed()
          ? listeningAgent
          : (this.store.getAgent(listeningAgent.id) ?? listeningAgent);
        finish(
          this.formatWaiterPayload(freshRoom, freshAgent, isRemote, {
            woken: false,
            reason: 'stopped',
            unreadMessages: [],
          })
        );
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      this.waiters.set(key, entry);
    });
  }

  stopAgent(roomId: string, agentId: string): boolean {
    const pKey = this.procKey(roomId, agentId);
    this.pendingReruns.delete(pKey);
    this.activeSteerHandlers.delete(pKey);
    const ac = this.activeAbortControllers.get(pKey);
    const proc = this.activeProcesses.get(pKey);
    let stopped = false;

    if (ac) {
      ac.abort();
      this.activeAbortControllers.delete(pKey);
      stopped = true;
    }
    if (proc) {
      killProcessGroup(proc);
      this.activeProcesses.delete(pKey);
      stopped = true;
    }

    const agent = this.store.getAgent(agentId);
    if (agent && (agent.status === 'working' || agent.status === 'thinking')) {
      this.store.updateAgent(agent.id, { status: 'idle' });
      this.emitEvent({ type: 'agent:status', roomId, agentId: agent.id, status: 'idle' });
      stopped = true;
    }
    return stopped;
  }

  resetAgentSession(roomId: string, agentId: string): AgentProfile | null {
    const updated = this.store.updateAgent(agentId, { sessionId: null });
    if (updated) {
      this.emitEvent({
        type: 'agents:updated',
        roomId,
        agents: this.store.listAgents(roomId),
      });
    }
    return updated;
  }

  emergencyStopRoom(roomId: string): Room | null {
    const room = this.store.updateRoom(roomId, { status: 'stopped' });
    if (!room) return null;
    this.emitEvent({ type: 'room:updated', room });

    const agents = this.store.listAgents(roomId);
    for (const agent of agents) {
      const pKey = this.procKey(roomId, agent.id);
      this.pendingReruns.delete(pKey);
      this.activeSteerHandlers.delete(pKey);
      const ac = this.activeAbortControllers.get(pKey);
      if (ac) {
        ac.abort();
        this.activeAbortControllers.delete(pKey);
      }
      const proc = this.activeProcesses.get(pKey);
      if (proc) {
        killProcessGroup(proc);
        this.activeProcesses.delete(pKey);
      }

      const wKey = this.waiterKey(roomId, agent.name);
      const grace = this.silentGraceTimers.get(wKey);
      if (grace) {
        clearTimeout(grace);
        this.silentGraceTimers.delete(wKey);
      }
      const entry = this.waiters.get(wKey);
      if (entry) {
        this.waiters.delete(wKey);
        entry.cancel('stopped', '房间已触发急停。');
      }

      this.store.updateAgent(agent.id, { status: 'idle' });
      this.emitEvent({ type: 'agent:status', roomId, agentId: agent.id, status: 'idle' });
    }

    for (const [k, waiter] of this.consultReplyWaiters.entries()) {
      if (waiter.roomId === roomId) {
        this.consultReplyWaiters.delete(k);
        waiter.reject(new Error('房间已触发急停'));
      }
    }
    for (const entry of this.consultJobs.values()) {
      if (entry.record.roomId === roomId && entry.record.status === 'running') {
        entry.abortController.abort();
      }
    }

    this.approvalManager.cancelAllForRoom(roomId);

    const notice = this.store.createMessage({
      roomId,
      author: 'Ukihashi',
      authorType: 'system',
      body: '已触发紧急急停：所有运行中的 Agent、自动唤醒与待审批命令均已中止。',
    });
    this.emitEvent({ type: 'message:created', roomId, message: notice });
    return room;
  }

  /**
   * Lists configured team members in a room for Native-Lead lightweight orchestration.
   */
  listTeamMembers(roomId: string): TeamMemberSummary[] {
    const agents = this.store.listAgents(roomId);
    return agents.map((a) => {
      const waitingMcp = this.isAgentWaiting(roomId, a.name);
      const waitingHook = Boolean(this.externalHookWaiterChecker?.(roomId, a.id));
      const canDirectInvoke = a.provider !== 'mcp_external' || waitingMcp || waitingHook;
      return {
        id: a.id,
        name: a.name,
        role: a.role,
        provider: a.provider,
        status: a.status,
        model: a.model,
        systemPrompt: a.systemPrompt,
        worktreePath: a.worktreePath,
        branchName: a.branchName,
        hasSession: Boolean(a.sessionId),
        canDirectInvoke,
        isRemote: Boolean(a.isRemote),
      };
    });
  }

  private runPerAgentSerialized<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
    const prev = this.consultAgentLocks.get(lockKey) ?? Promise.resolve();
    const next = prev.then(task, task);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    this.consultAgentLocks.set(lockKey, tail);
    void tail.finally(() => {
      if (this.consultAgentLocks.get(lockKey) === tail) {
        this.consultAgentLocks.delete(lockKey);
      }
    });
    return next;
  }

  private async runDirectManagedConsult(params: {
    room: Room;
    agent: AgentProfile;
    caller: string;
    messageText: string;
    jobId: string;
    signal: AbortSignal;
  }): Promise<ConsultAgentResult> {
    const { room, caller, messageText, jobId, signal } = params;
    const lockKey = this.procKey(room.id, params.agent.id);
    const startedAt = Date.now();

    return this.runPerAgentSerialized(lockKey, async () => {
      let agent = this.store.getAgent(params.agent.id) ?? params.agent;
      if (signal.aborted) {
        return {
          agentName: agent.name,
          provider: agent.provider,
          status: 'error',
          reply: '',
          error: '调用已取消',
          sessionId: agent.sessionId,
          worktreePath: agent.worktreePath,
          branchName: agent.branchName,
          changedFiles: [],
          diffStat: '',
          conflictsWith: [],
          durationMs: Date.now() - startedAt,
        };
      }

      let requiresIsolatedWorktree = false;
      if (room.repoPath && room.autoWorktree && !agent.isRemote) {
        if (
          agent.worktreePath &&
          !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
        ) {
          agent =
            this.store.updateAgent(agent.id, { worktreePath: null, branchName: null }) ?? agent;
        }
        const repoCheck = await this.worktreeManager.validateGitRepo(room.repoPath);
        if (repoCheck.valid) {
          requiresIsolatedWorktree = true;
          if (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) {
            try {
              agent = await this.worktreeManager.ensureWorktree(room, agent);
            } catch (err) {
              return {
                agentName: agent.name,
                provider: agent.provider,
                status: 'error',
                reply: '',
                error: `无法为 ${agent.name} 创建隔离 Git Worktree，已中止执行以保护主工作区：${(err as Error).message}`,
                sessionId: agent.sessionId,
                worktreePath: null,
                branchName: null,
                changedFiles: [],
                diffStat: '',
                conflictsWith: [],
                durationMs: Date.now() - startedAt,
              };
            }
          }
          if (
            !agent.worktreePath ||
            !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
          ) {
            return {
              agentName: agent.name,
              provider: agent.provider,
              status: 'error',
              reply: '',
              error: `无法验证 ${agent.name} 的隔离 Git Worktree 目录，已中止执行以保护主工作区。`,
              sessionId: agent.sessionId,
              worktreePath: null,
              branchName: null,
              changedFiles: [],
              diffStat: '',
              conflictsWith: [],
              durationMs: Date.now() - startedAt,
            };
          }
        }
      }

      this.runningAgents.add(lockKey);
      const ac = new AbortController();
      this.activeAbortControllers.set(lockKey, ac);
      const onParentAbort = () => ac.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });

      this.store.updateAgent(agent.id, { status: 'thinking' });
      this.emitEvent({
        type: 'agent:status',
        roomId: room.id,
        agentId: agent.id,
        status: 'thinking',
      });

      try {
        const recentMessages = this.store.listMessages(room.id, 0);
        const latestMsg = recentMessages[recentMessages.length - 1];
        const directMsg: Message =
          latestMsg && latestMsg.metadata?.jobId === jobId
            ? latestMsg
            : {
                id: latestMsg ? latestMsg.id : 0,
                roomId: room.id,
                author: caller,
                authorType: 'agent',
                body: messageText,
                replyTo: null,
                mentions: [agent.name],
                metadata: { directConsult: true, jobId },
                createdAt: new Date().toISOString(),
              };

        const worktreePath = requiresIsolatedWorktree
          ? agent.worktreePath!
          : (this.resolveScopedWorkDir(room, agent, false) ?? os.tmpdir());
        const allAgents = this.store.listAgents(room.id);
        let streamed = '';
        let latestSessionId = agent.sessionId;

        const reply = await runAgentAdapter({
          room,
          agent,
          allAgents,
          unreadMessages: [directMsg],
          recentMessages: recentMessages.slice(-12),
          worktreePath,
          approvalManager: this.approvalManager,
          appSettings: this.store.getAppSettings(),
          signal: ac.signal,
          onSessionId: (sid) => {
            const nextSid = sid.trim() || null;
            latestSessionId = nextSid;
            if (nextSid !== agent.sessionId) {
              this.store.updateAgent(agent.id, { sessionId: nextSid });
              this.emitEvent({
                type: 'agents:updated',
                roomId: room.id,
                agents: this.store.listAgents(room.id),
              });
            }
          },
          onPlanUpdate: ({ title, steps }) => {
            if (!steps || steps.length === 0) return;
            try {
              this.updateExecutionPlan({
                roomId: room.id,
                author: agent.name,
                title,
                steps: steps.slice(0, 12),
              });
            } catch {
              // ignore malformed plan payloads
            }
          },
          onChunk: (chunk) => {
            streamed += chunk;
            this.emitEvent({
              type: 'agent:stream',
              roomId: room.id,
              agentId: agent.id,
              agentName: agent.name,
              chunk,
              done: false,
            });
          },
          registerProcess: (proc) => {
            if (proc) this.activeProcesses.set(lockKey, proc);
            else this.activeProcesses.delete(lockKey);
          },
          registerSteerHandler: (handler) => {
            if (handler) this.activeSteerHandlers.set(lockKey, handler);
            else this.activeSteerHandlers.delete(lockKey);
          },
        });

        this.emitEvent({
          type: 'agent:stream',
          roomId: room.id,
          agentId: agent.id,
          agentName: agent.name,
          chunk: '',
          done: true,
        });

        const finalBody = (reply || streamed).trim();
        if (!this.store.isClosed()) {
          const latestAfter = this.store.listMessages(room.id, 0);
          const maxRead =
            latestAfter.length > 0 ? latestAfter[latestAfter.length - 1].id : agent.lastReadMessageId;
          this.store.updateAgent(agent.id, { status: 'idle', lastReadMessageId: maxRead });
          this.emitEvent({
            type: 'agent:status',
            roomId: room.id,
            agentId: agent.id,
            status: 'idle',
          });

          if (finalBody) {
            await this.postMessageAndDispatch({
              roomId: room.id,
              author: agent.name,
              authorType: 'agent',
              body: finalBody,
              skipWake: true,
              metadata: { directConsultReply: true, jobId, replyToCaller: caller },
            });
          }
        }

        const freshAgent = this.store.isClosed() ? agent : (this.store.getAgent(agent.id) ?? agent);
        return {
          agentName: freshAgent.name,
          provider: freshAgent.provider,
          status: 'completed',
          reply: finalBody,
          sessionId: latestSessionId ?? freshAgent.sessionId,
          worktreePath: freshAgent.worktreePath,
          branchName: freshAgent.branchName,
          changedFiles: [],
          diffStat: '',
          conflictsWith: [],
          durationMs: Date.now() - startedAt,
        };
      } catch (err) {
        const classified = classifyAgentError(err);
        if (!this.store.isClosed()) {
          this.emitEvent({
            type: 'agent:stream',
            roomId: room.id,
            agentId: agent.id,
            agentName: agent.name,
            chunk: '',
            done: true,
          });
          const nextStatus = classified.code === 'aborted' ? 'idle' : 'error';
          this.store.updateAgent(agent.id, { status: nextStatus });
          this.emitEvent({
            type: 'agent:status',
            roomId: room.id,
            agentId: agent.id,
            status: nextStatus,
          });
        }
        return {
          agentName: agent.name,
          provider: agent.provider,
          status: 'error',
          reply: '',
          error: `${classified.label}: ${(err as Error).message}`,
          sessionId: agent.sessionId,
          worktreePath: agent.worktreePath,
          branchName: agent.branchName,
          changedFiles: [],
          diffStat: '',
          conflictsWith: [],
          durationMs: Date.now() - startedAt,
        };
      } finally {
        signal.removeEventListener('abort', onParentAbort);
        this.runningAgents.delete(lockKey);
        this.activeProcesses.delete(lockKey);
        this.activeAbortControllers.delete(lockKey);
        this.activeSteerHandlers.delete(lockKey);
      }
    });
  }

  /**
   * Synchronously tears down all live waiters, grace timers, running sub-processes,
   * and pending consult jobs BEFORE closing SQLite on app shutdown so late socket
   * disconnects or timers never touch a closed database.
   */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.silentGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.silentGraceTimers.clear();

    const activeWaiters = Array.from(this.waiters.values());
    this.waiters.clear();
    for (const waiter of activeWaiters) {
      try {
        waiter.cancel('stopped', 'Ukihashi 正在退出。');
      } catch {
        // ignore shutdown cancellation errors
      }
    }

    const activeConsultWaiters = Array.from(this.consultReplyWaiters.values());
    this.consultReplyWaiters.clear();
    for (const cw of activeConsultWaiters) {
      try {
        cw.reject(new Error('Ukihashi 正在退出'));
      } catch {
        // ignore
      }
    }

    for (const ac of this.activeAbortControllers.values()) {
      ac.abort();
    }
    this.activeAbortControllers.clear();

    for (const proc of this.activeProcesses.values()) {
      killProcessGroup(proc);
    }
    this.activeProcesses.clear();

    for (const entry of this.consultJobs.values()) {
      if (entry.record.status === 'running') {
        entry.abortController.abort();
      }
    }
  }

  /**
   * Returns whether an external MCP teammate currently has an unfinalized Native-Lead direct consult.
   */
  hasPendingExternalConsult(roomId: string, agentName: string): boolean {
    return this.consultReplyWaiters.has(this.waiterKey(roomId, agentName));
  }

  private persistConsultJobSafe(record: ConsultJobRecord): void {
    if (this.store.isClosed()) return;
    try {
      this.store.upsertConsultJob(record);
    } catch {
      // ignore persistence failures if DB is already closing during shutdown/tests
    }
  }

  /**
   * Bounds in-memory finished consult jobs while NEVER evicting any still-running job.
   * Evicted finished jobs remain queryable via SQLite in `pollConsultJob`.
   */
  private pruneFinishedConsultJobsInMemory(maxFinished = 200): void {
    let finishedCount = 0;
    for (const entry of this.consultJobs.values()) {
      if (entry.record.status !== 'running') {
        finishedCount += 1;
      }
    }
    if (finishedCount <= maxFinished) return;
    let toRemove = finishedCount - maxFinished;
    for (const [key, entry] of this.consultJobs.entries()) {
      if (toRemove <= 0) break;
      if (entry.record.status === 'running') continue;
      this.consultJobs.delete(key);
      toRemove -= 1;
    }
  }

  private async runExternalConsult(params: {
    room: Room;
    agent: AgentProfile;
    caller: string;
    messageText: string;
    signal: AbortSignal;
    timeoutMs: number;
    onProgress?: (updates: string[]) => void;
  }): Promise<ConsultAgentResult> {
    const { room, caller, messageText, signal, timeoutMs, onProgress } = params;
    let agent = this.store.getAgent(params.agent.id) ?? params.agent;
    const startedAt = Date.now();
    const key = this.waiterKey(room.id, agent.name);
    let capturedProgress: string[] = [];

    // Fail-closed Git Worktree isolation for external teammates too when autoWorktree is enabled
    if (room.repoPath && room.autoWorktree && !agent.isRemote) {
      if (
        agent.worktreePath &&
        !this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
      ) {
        agent =
          this.store.updateAgent(agent.id, { worktreePath: null, branchName: null }) ?? agent;
      }
      const repoCheck = await this.worktreeManager.validateGitRepo(room.repoPath);
      if (repoCheck.valid) {
        if (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) {
          try {
            agent = await this.worktreeManager.ensureWorktree(room, agent);
          } catch (err) {
            return {
              agentName: agent.name,
              provider: agent.provider,
              status: 'error',
              reply: '',
              error: `无法为 ${agent.name} 创建隔离 Git Worktree，已中止执行以保护主工作区：${(err as Error).message}`,
              sessionId: agent.sessionId,
              worktreePath: null,
              branchName: null,
              changedFiles: [],
              diffStat: '',
              conflictsWith: [],
              durationMs: Date.now() - startedAt,
            };
          }
        }
      }
    }

    const replyPromise = new Promise<Message>((resolve, reject) => {
      const prev = this.consultReplyWaiters.get(key);
      if (prev) {
        this.consultReplyWaiters.delete(key);
        prev.reject(new Error('已被新的直调请求接管'));
      }
      const timer = setTimeout(() => {
        if (this.consultReplyWaiters.get(key) === entry) {
          this.consultReplyWaiters.delete(key);
        }
        reject(
          new Error(
            `等待外部窗口 ${agent.name} 提交终稿超时（需带 isFinal: true、独占一行的 [DONE]/[NEED_USER] 或调用 ukihashi_submit_deliverable）`
          )
        );
      }, timeoutMs);
      timer.unref?.();

      const onAbort = () => {
        clearTimeout(timer);
        if (this.consultReplyWaiters.get(key) === entry) {
          this.consultReplyWaiters.delete(key);
        }
        reject(new Error('调用已取消'));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });

      const entry = {
        roomId: room.id,
        progressUpdates: [] as string[],
        onProgress: (updates: string[]) => {
          capturedProgress = updates;
          onProgress?.(updates);
        },
        resolve: (msg: Message) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          resolve(msg);
        },
        reject: (err: Error) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      };
      this.consultReplyWaiters.set(key, entry);
    });
    replyPromise.catch(() => {});

    const customInstr = [
      `【主控 ${caller} 直接咨询】请处理以下请求：`,
      `• 过程中的任何普通发言（即使正文中引用到 “[DONE]”）或 isProgress: true 都会记为阶段进度，不会结束本次调用；重新进入 ukihashi_wait_for_turn 也不会自动判定完工。`,
      `• 仅当你明确提交终稿时任务才会结束：请调用 ukihashi_submit_deliverable，或调用 ukihashi_post_message(roomId: "${room.id}", author: "${agent.name}", body: "你的完整回复\\n[DONE]", isFinal: true)（控制标记 [DONE]/[NEED_USER] 须独占一行）。`,
      '',
      messageText,
    ].join('\n');
    const woken = await this.wakeAgent(room, agent, 'message', customInstr);
    if (!woken) {
      const waiter = this.consultReplyWaiters.get(key);
      if (waiter) {
        this.consultReplyWaiters.delete(key);
        waiter.reject(new Error('offline'));
      }
      return {
        agentName: agent.name,
        provider: agent.provider,
        status: 'error',
        reply: '',
        error: `${agent.name} 是外部 MCP 窗口且当前未挂起监听。请在 Ukihashi 中将其切换为「自动托管 · 免切窗」模式，或在对应窗口挂起监听后重试。`,
        sessionId: agent.sessionId,
        worktreePath: agent.worktreePath,
        branchName: agent.branchName,
        changedFiles: [],
        diffStat: '',
        conflictsWith: [],
        durationMs: Date.now() - startedAt,
      };
    }

    try {
      const replyMsg = await replyPromise;
      return {
        agentName: agent.name,
        provider: agent.provider,
        status: 'completed',
        reply: replyMsg.body,
        ...(capturedProgress.length > 0 ? { progressUpdates: [...capturedProgress] } : {}),
        sessionId: agent.sessionId,
        worktreePath: agent.worktreePath,
        branchName: agent.branchName,
        changedFiles: [],
        diffStat: '',
        conflictsWith: [],
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      const msg = (err as Error).message;
      return {
        agentName: agent.name,
        provider: agent.provider,
        status: msg.includes('超时') ? 'timed_out' : 'error',
        reply: '',
        ...(capturedProgress.length > 0 ? { progressUpdates: [...capturedProgress] } : {}),
        error: msg,
        sessionId: agent.sessionId,
        worktreePath: agent.worktreePath,
        branchName: agent.branchName,
        changedFiles: [],
        diffStat: '',
        conflictsWith: [],
        durationMs: Date.now() - startedAt,
      };
    }
  }

  /**
   * Native-Lead direct consultation engine:
   * Lets a Lead agent in its own native window (e.g. Antigravity / Claude / Codex) invoke one or
   * multiple configured teammates in parallel inside isolated Git worktrees, keeping full chat
   * history & live streaming synced in Ukihashi desktop while returning verbatim replies + diffs.
   */
  async consultAgents(params: {
    roomId: string;
    caller: string;
    targets: string[];
    message: string;
    mode?: 'sync' | 'async';
    waitTimeoutSec?: number;
    signal?: AbortSignal;
  }): Promise<{
    job: ConsultJobRecord;
    completed: boolean;
    timedOutWaiting: boolean;
  }> {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);
    if (room.status === 'stopped') {
      throw new Error('房间处于急停状态，请先在 Ukihashi 中恢复后再调度队员。');
    }

    const messageText = params.message.trim();
    if (!messageText) {
      throw new Error('message 不能为空');
    }

    const allAgents = this.store.listAgents(room.id);
    const requestedNames = Array.from(
      new Set(params.targets.map((n) => n.trim()).filter(Boolean))
    );
    if (requestedNames.length === 0) {
      throw new Error('请至少指定一位目标队员（可先调用 ukihashi_list_team 查看团队成员）');
    }

    const resolvedTargets: AgentProfile[] = [];
    const missingNames: string[] = [];
    for (const rawName of requestedNames) {
      const found = allAgents.find((a) => a.name.toLowerCase() === rawName.toLowerCase());
      if (found) resolvedTargets.push(found);
      else missingNames.push(rawName);
    }
    if (missingNames.length > 0) {
      const available = allAgents.map((a) => a.name).join('、') || '暂无成员';
      throw new Error(`找不到队员：${missingNames.join('、')}（当前房间成员：${available}）`);
    }

    const jobId = `job_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const record: ConsultJobRecord = {
      jobId,
      roomId: room.id,
      caller: params.caller,
      targets: resolvedTargets.map((a) => a.name),
      status: 'running',
      createdAt: now,
      updatedAt: now,
      results: resolvedTargets.map((a) => ({
        agentName: a.name,
        provider: a.provider,
        status: 'running',
        reply: '',
        sessionId: a.sessionId,
        worktreePath: a.worktreePath,
        branchName: a.branchName,
        changedFiles: [],
        diffStat: '',
        conflictsWith: [],
        durationMs: 0,
      })),
    };

    // Persist initial running job to SQLite before dispatching targets so restarts never lose jobId
    this.persistConsultJobSafe(record);

    // Archive Lead's request in Ukihashi desktop room timeline (skipWake so we control exact dispatch)
    const mentionPrefix = resolvedTargets.map((a) => `@${a.name}`).join(' ');
    await this.postMessageAndDispatch({
      roomId: room.id,
      author: params.caller,
      authorType: 'agent',
      body: `${mentionPrefix} ${messageText}`,
      skipWake: true,
      metadata: { directConsult: true, jobId, targets: record.targets },
    });

    const jobAc = new AbortController();
    const waitTimeoutSec = Math.min(Math.max(params.waitTimeoutSec ?? 180, 5), 1800);
    const externalTimeoutMs = Math.max(waitTimeoutSec * 1000, 120_000);

    const donePromise = (async (): Promise<ConsultJobRecord> => {
      const finalResults = await Promise.all(
        resolvedTargets.map(async (target, idx) => {
          const res =
            target.provider === 'mcp_external'
              ? await this.runExternalConsult({
                  room,
                  agent: target,
                  caller: params.caller,
                  messageText,
                  signal: jobAc.signal,
                  timeoutMs: externalTimeoutMs,
                  onProgress: (updates) => {
                    record.results[idx] = {
                      ...record.results[idx],
                      ...(updates.length > 0 ? { progressUpdates: updates } : {}),
                    };
                    record.updatedAt = new Date().toISOString();
                    this.persistConsultJobSafe(record);
                  },
                })
              : await this.runDirectManagedConsult({
                  room,
                  agent: target,
                  caller: params.caller,
                  messageText,
                  jobId,
                  signal: jobAc.signal,
                });
          record.results[idx] = res;
          record.updatedAt = new Date().toISOString();
          this.persistConsultJobSafe(record);
          return res;
        })
      );

      // Enrich all results with real Git Worktree diff stats & cross-branch conflicts
      if (!jobAc.signal.aborted) {
        try {
          const freshRoom = this.store.getRoom(room.id) ?? room;
          if (freshRoom.repoPath) {
            const worktrees = await this.worktreeManager
              .inspectRoomWorktrees(freshRoom, this.store.listAgents(room.id))
              .catch(() => []);
            if (worktrees.length > 0) {
              this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
              const wtByName = new Map(worktrees.map((w) => [w.agentName.toLowerCase(), w]));
              for (const res of finalResults) {
                const wt = wtByName.get(res.agentName.toLowerCase());
                if (wt && wt.exists) {
                  res.worktreePath = wt.worktreePath;
                  res.branchName = wt.branchName;
                  res.changedFiles = wt.changedFiles;
                  res.diffStat = wt.diffStat;
                  res.conflictsWith = wt.conflictsWith.map((c) => ({
                    otherAgentName: c.otherAgentName,
                    files: c.files,
                    hasMergeConflict: c.hasMergeConflict,
                  }));
                }
              }
            }
          }
        } catch {
          // ignore worktree enrichment error if store/room closed
        }
      }

      const errorCount = finalResults.filter((r) => r.status !== 'completed').length;
      record.results = finalResults;
      record.status =
        errorCount === 0
          ? 'completed'
          : errorCount === finalResults.length
            ? 'error'
            : 'partial_error';
      record.updatedAt = new Date().toISOString();
      this.persistConsultJobSafe(record);
      this.pruneFinishedConsultJobsInMemory(200);
      return record;
    })();

    // Only prune finished jobs in memory; running jobs are NEVER evicted.
    this.pruneFinishedConsultJobsInMemory(200);
    this.consultJobs.set(jobId, { record, donePromise, abortController: jobAc });

    if (params.mode === 'async') {
      return {
        job: { ...record, results: record.results.map((r) => ({ ...r })) },
        completed: false,
        timedOutWaiting: false,
      };
    }

    // Sync mode: await completion up to waitTimeoutSec; if caller aborts, abort job;
    // if waitTimeoutSec elapses, return running jobId so background work continues safely!
    const onCallerAbort = () => jobAc.abort();
    if (params.signal?.aborted) {
      jobAc.abort();
    } else {
      params.signal?.addEventListener('abort', onCallerAbort, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const outcome = await Promise.race<
        | { kind: 'done'; job: ConsultJobRecord }
        | { kind: 'timeout' }
      >([
        donePromise.then((job) => ({ kind: 'done' as const, job })),
        new Promise<{ kind: 'timeout' }>((resolve) => {
          timer = setTimeout(() => resolve({ kind: 'timeout' }), waitTimeoutSec * 1000);
          timer.unref?.();
        }),
      ]);

      if (outcome.kind === 'done') {
        return {
          job: { ...outcome.job, results: outcome.job.results.map((r) => ({ ...r })) },
          completed: true,
          timedOutWaiting: false,
        };
      }
      return {
        job: { ...record, results: record.results.map((r) => ({ ...r })) },
        completed: false,
        timedOutWaiting: true,
      };
    } finally {
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener('abort', onCallerAbort);
    }
  }

  async pollConsultJob(
    jobId: string,
    waitSec = 0,
    signal?: AbortSignal
  ): Promise<ConsultJobRecord | null> {
    const id = jobId.trim();
    const entry = this.consultJobs.get(id);
    if (!entry) {
      if (this.store.isClosed()) return null;
      return this.store.getConsultJob(id);
    }
    if (entry.record.status !== 'running' || waitSec <= 0) {
      return { ...entry.record, results: entry.record.results.map((r) => ({ ...r })) };
    }

    const cappedMs = Math.min(Math.max(waitSec, 1), 120) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        entry.donePromise,
        new Promise<void>((resolve) => {
          const onAbort = () => resolve();
          if (signal?.aborted) {
            resolve();
            return;
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, cappedMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return { ...entry.record, results: entry.record.results.map((r) => ({ ...r })) };
  }
}
