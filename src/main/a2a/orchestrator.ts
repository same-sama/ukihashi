import { TurnChanges, type TurnRecord } from '../turn-changes';
import { extractMentions, resolveAgentByNameOrAlias } from '../../shared/mentions';
export { extractMentions, resolveAgentByNameOrAlias } from '../../shared/mentions';
import crypto from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type {
  AgentProfile,
  AgentProvider,
  ConsultAgentResult,
  ConsultJobRecord,
  DecisionGateOption,
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  DiscoveredAgent,
  ExecutionPlanPayload,
  HandoffPack,
  Message,
  MessageAttachment,
  PlanStep,
  PlanStepStatus,
  Room,
  TaskItem,
  TeamMemberSummary,
  TokenUsageMetrics,
  UkihashiEvent,
  UsageSource,
} from '../../shared/types';
import { estimateUsageCostUsd, hasNonZeroUsage } from '../../shared/usage';
import { collectMessageAttachments, getRoomAttachmentsDir } from '../attachments';
import { buildRoomScratchPath, ensureRoomScratchDir } from '../scratch';
import type { UkihashiStore } from '../db/store';
import type { WorktreeManager } from '../git/worktree';
import { buildHandoffPack, type HandoffRegistry } from '../mcp/handoff';
import { KeepaliveRenewalTracker } from '../mcp/keepalive-guard';
import type { ApprovalManager } from '../policy/guardrail';
import { modelRequestLabel, requestedModel } from '../../shared/model-selection';
import type { ModelSelection } from '../../shared/types';
import {
  discoverInstalledAgents,
  resolveAndCheckModelSelection,
  runAgentAdapter,
} from './adapters';
import { classifyAgentError, killProcessGroup } from './cli-drivers';
import { deferredReports, isCoordinatorLead, isWorkerReport, workerBrief } from './delegation';

export type AgentClientMode = 'mcp' | 'cli';

export interface TurnBudgetInfo {
  used: number;
  limit: number;
  remaining: number | null;
}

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
    scratchDir?: string | null;
    isScratch?: boolean;
    sharedAttachmentsDir: string | null;
    worktreeId?: string | null;
    baseBranch?: string | null;
    cwdNote?: string | null;
  };
  turnBudget?: TurnBudgetInfo;
  instructions: string;
  handoffPacks?: HandoffPack[];
}

export interface PendingLeadHandoff {
  fromAgentId: string;
  fromAgentName: string;
  recordedAt: string;
}

export interface PendingProviderHandoff {
  roomId: string;
  originProvider: AgentProvider;
  originModel: string;
  originSessionId: string | null;
  recordedAt: string;
}

function formatProviderShortLabel(provider: AgentProvider): string {
  switch (provider) {
    case 'codex_app_server':
      return 'Codex';
    case 'codex_cli':
      return 'Codex CLI';
    case 'claude_cli':
      return 'Claude Code';
    case 'deepseek_cli':
      return 'DeepSeek Harness';
    case 'antigravity_cli':
      return 'Antigravity CLI';
    case 'acp_cli':
      return 'ACP';
    case 'openai_api':
      return 'OpenAI API';
    case 'gemini_api':
      return 'Gemini API';
    case 'custom_cli':
      return '自定义 CLI';
    case 'mcp_external':
      return '外部 MCP';
    case 'mock':
      return 'Mock';
  }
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

export interface DispatchControlTags {
  isDone: boolean;
  isNeedUser: boolean;
  isNoAction: boolean;
}

/**
 * Extracts protocol control tags (`[DONE]`, `[NEED_USER]`, `[NO_ACTION]`) strictly from:
 * 1. The trailing end of the final top-level Markdown paragraph (standalone lines or exact trailing suffixes),
 * 2. A standalone control-tag final line immediately following a list (where CommonMark merges the line into the list item), or
 * 3. A leading control-tag prefix at the very start of the first top-level paragraph (e.g. `[DONE] [NO_ACTION]\n...` or `[NO_ACTION] 收到...`).
 * Never matches mid-sentence mentions, inline code, fenced/indented code blocks, blockquotes, inline list items, or middle paragraphs.
 */
export function extractDispatchControlTags(body: string): DispatchControlTags {
  const result: DispatchControlTags = { isDone: false, isNeedUser: false, isNoAction: false };
  if (!body || !/\[(DONE|NEED_USER|NO_ACTION)\]/i.test(body)) return result;

  const markTag = (tag: string) => {
    const upper = tag.toUpperCase();
    if (upper === 'DONE') result.isDone = true;
    else if (upper === 'NEED_USER') result.isNeedUser = true;
    else if (upper === 'NO_ACTION') result.isNoAction = true;
  };

  const tree = consultMarkdownParser.parse(body);
  if (tree.children.length === 0) return result;

  // 1. Leading control tags at the very start of the first top-level paragraph
  const firstNode = tree.children[0];
  if (firstNode.type === 'paragraph' && firstNode.children.length > 0) {
    const firstChild = firstNode.children[0];
    if (firstChild.type === 'text') {
      const leadText = firstChild.value.trimStart();
      // Case 1a: standalone first line containing ONLY control tags (e.g. "[DONE] [NO_ACTION]\n总结...")
      const firstLineEnd = leadText.search(/\r?\n/);
      const firstLine = (firstLineEnd === -1 ? leadText : leadText.slice(0, firstLineEnd)).trimEnd();
      const onlyFirstLineMatch =
        /^(\[(?:DONE|NEED_USER|NO_ACTION)\](?:[ \t]+\[(?:DONE|NEED_USER|NO_ACTION)\])*)$/i.exec(firstLine);
      if (onlyFirstLineMatch && (firstLineEnd !== -1 || firstNode.children.length === 1)) {
        const tagMatches = onlyFirstLineMatch[1].matchAll(/\[(DONE|NEED_USER|NO_ACTION)\]/gi);
        for (const tm of tagMatches) markTag(tm[1]);
      } else {
        // Case 1b: leading `[NO_ACTION]` or `[DONE] [NO_ACTION]` prefix followed by separator
        const leadingPrefix =
          /^(\[(?:DONE|NEED_USER|NO_ACTION)\](?:[ \t]+\[(?:DONE|NEED_USER|NO_ACTION)\])*)(?:$|[ \t。！？.!?;；:：,，—-])/i.exec(
            leadText
          );
        if (leadingPrefix) {
          const matchedTags = Array.from(
            leadingPrefix[1].matchAll(/\[(DONE|NEED_USER|NO_ACTION)\]/gi),
            (m) => m[1].toUpperCase()
          );
          // Accept leading prefix unambiguously when it includes NO_ACTION or combines 2+ control tags
          if (matchedTags.includes('NO_ACTION') || matchedTags.length >= 2) {
            for (const tag of matchedTags) markTag(tag);
          }
        }
      }
    }
  }

  // 2. Trailing control tags at the end of the final top-level paragraph (or standalone line after a list)
  const lastNode = tree.children[tree.children.length - 1];
  if (lastNode.type === 'paragraph' && lastNode.children.length > 0) {
    const lastChild = lastNode.children[lastNode.children.length - 1];
    if (lastChild.type === 'text') {
      let remaining = lastChild.value.trimEnd();
      const hasPriorNonBreakSibling =
        lastNode.children.length > 1 &&
        lastNode.children[lastNode.children.length - 2]?.type !== 'break';

      while (remaining.length > 0) {
        const m = /\[(DONE|NEED_USER|NO_ACTION)\]$/i.exec(remaining);
        if (!m) break;
        const tagStart = m.index;
        if (tagStart === 0) {
          if (hasPriorNonBreakSibling) break;
          markTag(m[1]);
          remaining = '';
          break;
        }
        const prevChar = remaining[tagStart - 1];
        if (!/[\s。！？.!?;；:：,，]/.test(prevChar)) {
          break;
        }
        markTag(m[1]);
        remaining = remaining.slice(0, tagStart).trimEnd();
      }
    }
  } else if (lastNode.type === 'list') {
    // CommonMark folds a standalone tag line immediately after a list item without a blank line into the list.
    const rawLines = body.trimEnd().split(/\r?\n/);
    const lastLine = rawLines[rawLines.length - 1] ?? '';
    const standaloneTrail =
      /^ {0,3}(\[(?:DONE|NEED_USER|NO_ACTION)\](?:[ \t]+\[(?:DONE|NEED_USER|NO_ACTION)\])*)[ \t]*$/i.exec(
        lastLine
      );
    if (standaloneTrail) {
      for (const tm of standaloneTrail[1].matchAll(/\[(DONE|NEED_USER|NO_ACTION)\]/gi)) {
        markTag(tm[1]);
      }
    }
  }

  return result;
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
  private readonly agentClientModes = new Map<string, AgentClientMode>();
  private readonly pendingManualWakes = new Map<string, { instructions?: string; queuedAt: number }>();
  private readonly silentGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly statusIdleGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingOfflineWakeByWaiterKey = new Map<
    string,
    { roomId: string; agentId: string; agentName: string; dispatchedTaskId?: string }
  >();
  private readonly disconnectGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly workerRecycleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly keepOpenWorkers = new Set<string>();
  private readonly recycledWorkersAt = new Map<string, string>();
  private readonly activeDelegationDepth = new Map<string, number>();
  /** Lazy origin markers: switching crown or provider never wakes agents or posts dividers until the next actual turn. */
  private readonly pendingLeadHandoffs = new Map<string, PendingLeadHandoff>();
  private readonly pendingProviderHandoffs = new Map<string, PendingProviderHandoff>();
  /** One-shot direct transfer packs queued for an explicit target agent until its next turn/wakeup. */
  private readonly pendingDirectHandoffs = new Map<string, HandoffPack[]>();
  private handoffRegistry: HandoffRegistry | null = null;
  readonly keepaliveTracker = new KeepaliveRenewalTracker();
  private readonly activeProcesses = new Map<string, ChildProcess>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly activeSteerHandlers = new Map<string, (text: string) => Promise<boolean>>();
  private readonly streamBuffers = new Map<
    string,
    {
      roomId: string;
      agentId: string;
      agentName: string;
      chunks: string[];
      timer: ReturnType<typeof setTimeout> | null;
    }
  >();
  private static readonly STREAM_COALESCE_MS = 35;
  private static readonly MAX_FINISHED_CONSULT_JOBS_IN_MEMORY = 16;
  private readonly deliveredUpToId = new Map<string, number>();
  private readonly runningAgents = new Set<string>();
  private readonly worktreeFailedKeys = new Set<string>();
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

  setHandoffRegistry(registry: HandoffRegistry): void {
    this.handoffRegistry = registry;
  }

  getPendingLeadHandoff(roomId: string): PendingLeadHandoff | null {
    return this.pendingLeadHandoffs.get(roomId) ?? null;
  }

  getPendingProviderHandoff(agentId: string): PendingProviderHandoff | null {
    return this.pendingProviderHandoffs.get(agentId) ?? null;
  }

  clearPendingHandoffsForRoom(roomId: string): void {
    this.pendingLeadHandoffs.delete(roomId);
    for (const [agentId, entry] of this.pendingProviderHandoffs.entries()) {
      if (entry.roomId === roomId) {
        this.pendingProviderHandoffs.delete(agentId);
      }
    }
    for (const [agentId, queue] of this.pendingDirectHandoffs.entries()) {
      const remaining = queue.filter((p) => p.roomId !== roomId);
      if (remaining.length === 0) this.pendingDirectHandoffs.delete(agentId);
      else this.pendingDirectHandoffs.set(agentId, remaining);
    }
  }

  clearPendingHandoffForAgent(agentId: string): void {
    this.pendingProviderHandoffs.delete(agentId);
    this.pendingDirectHandoffs.delete(agentId);
  }

  private queueAgentStreamChunk(
    roomId: string,
    agentId: string,
    agentName: string,
    chunk: string
  ): void {
    if (!chunk || this.isShuttingDown()) return;
    const key = this.procKey(roomId, agentId);
    let entry = this.streamBuffers.get(key);
    if (!entry) {
      entry = { roomId, agentId, agentName, chunks: [], timer: null };
      this.streamBuffers.set(key, entry);
    }
    entry.agentName = agentName;
    entry.chunks.push(chunk);
    if (!entry.timer) {
      entry.timer = setTimeout(() => {
        this.flushAgentStreamBuffer(roomId, agentId);
      }, A2AOrchestrator.STREAM_COALESCE_MS);
      entry.timer.unref?.();
    }
  }

  private flushAgentStreamBuffer(roomId: string, agentId: string): void {
    const key = this.procKey(roomId, agentId);
    const entry = this.streamBuffers.get(key);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.chunks.length === 0) {
      this.streamBuffers.delete(key);
      return;
    }
    const combined = entry.chunks.length === 1 ? entry.chunks[0] : entry.chunks.join('');
    entry.chunks.length = 0;
    this.streamBuffers.delete(key);
    if (combined && !this.disposed) {
      this.emitEvent({
        type: 'agent:stream',
        roomId: entry.roomId,
        agentId: entry.agentId,
        agentName: entry.agentName,
        chunk: combined,
        done: false,
      });
    }
  }

  private finishAgentStream(roomId: string, agentId: string, agentName: string): void {
    this.flushAgentStreamBuffer(roomId, agentId);
    if (!this.disposed) {
      this.emitEvent({
        type: 'agent:stream',
        roomId,
        agentId,
        agentName,
        chunk: '',
        done: true,
      });
    }
  }

  private clearStreamBuffersForRoom(roomId: string): void {
    const prefix = `${roomId}:`;
    for (const [key, entry] of this.streamBuffers.entries()) {
      if (key.startsWith(prefix)) {
        if (entry.timer) clearTimeout(entry.timer);
        this.streamBuffers.delete(key);
      }
    }
  }

  clearRoomState(roomId: string): void {
    this.clearPendingHandoffsForRoom(roomId);
    this.keepaliveTracker.clearRoom(roomId);
    this.pairHandoffStreaks.delete(roomId);
    this.consecutiveFailures.delete(roomId);
    this.clearStreamBuffersForRoom(roomId);
    const prefix = `${roomId}:`;
    for (const key of Array.from(this.keepOpenWorkers)) {
      if (key.startsWith(prefix)) this.keepOpenWorkers.delete(key);
    }
    for (const key of Array.from(this.recycledWorkersAt.keys())) {
      if (key.startsWith(prefix)) this.recycledWorkersAt.delete(key);
    }
    for (const key of Array.from(this.worktreeFailedKeys)) {
      if (key.startsWith(prefix)) this.worktreeFailedKeys.delete(key);
    }
    for (const key of Array.from(this.agentClientModes.keys())) {
      if (key.startsWith(prefix)) this.agentClientModes.delete(key);
    }
    for (const key of Array.from(this.activeDelegationDepth.keys())) {
      if (key.startsWith(prefix)) this.activeDelegationDepth.delete(key);
    }
    for (const [key, timer] of Array.from(this.workerRecycleTimers.entries())) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.workerRecycleTimers.delete(key);
      }
    }
    for (const [jobId, entry] of Array.from(this.consultJobs.entries())) {
      if (entry.record.roomId === roomId) {
        if (entry.record.status === 'running') entry.abortController.abort();
        this.consultJobs.delete(jobId);
      }
    }
  }

  clearAgentState(roomId: string, agentId: string, agentName?: string | null): void {
    this.clearPendingHandoffForAgent(agentId);
    this.deliveries.delete(agentId);
    this.keepaliveTracker.reset(roomId, agentId);
    this.keepaliveTracker.clearOfflineCooldown(roomId, agentId);
    const pKey = this.procKey(roomId, agentId);
    this.keepOpenWorkers.delete(pKey);
    this.recycledWorkersAt.delete(pKey);
    this.worktreeFailedKeys.delete(pKey);
    this.pendingManualWakes.delete(pKey);
    this.pendingReruns.delete(pKey);
    const recycleTimer = this.workerRecycleTimers.get(pKey);
    if (recycleTimer) {
      clearTimeout(recycleTimer);
      this.workerRecycleTimers.delete(pKey);
    }
    const disconnectTimer = this.disconnectGraceTimers.get(pKey);
    if (disconnectTimer) {
      clearTimeout(disconnectTimer);
      this.disconnectGraceTimers.delete(pKey);
    }
    const streamEntry = this.streamBuffers.get(pKey);
    if (streamEntry) {
      if (streamEntry.timer) clearTimeout(streamEntry.timer);
      this.streamBuffers.delete(pKey);
    }
    if (agentName) {
      const wKey = this.waiterKey(roomId, agentName);
      this.agentClientModes.delete(wKey);
      this.activeDelegationDepth.delete(wKey);
      this.clearWaiterGraceTimers(roomId, agentId, agentName);
    }
  }

  clearPendingLeadHandoff(roomId: string): void {
    this.pendingLeadHandoffs.delete(roomId);
  }

  queueDirectHandoffPack(agentId: string, pack: HandoffPack): void {
    const existing = this.pendingDirectHandoffs.get(agentId) ?? [];
    if (existing.some((p) => p.id === pack.id)) return;
    const next = [...existing, pack].slice(-3);
    this.pendingDirectHandoffs.set(agentId, next);
  }

  hasPendingDirectHandoff(agentId: string): boolean {
    const q = this.pendingDirectHandoffs.get(agentId);
    return Boolean(q && q.length > 0);
  }

  /**
   * Records a lazy leadership/mode change without waking any agent or posting timeline messages.
   * Dragging A -> B -> C keeps origin A; dragging A -> B -> A (or A -> peer -> A) cancels cleanly.
   */
  recordRoomLeadershipChange(params: {
    roomId: string;
    prevMode: Room['mode'];
    prevLeadAgentId: string | null;
    nextMode: Room['mode'];
    nextLeadAgentId: string | null;
    agents: AgentProfile[];
  }): void {
    const { roomId, prevMode, prevLeadAgentId, nextMode, nextLeadAgentId, agents } = params;
    if (prevMode === nextMode && prevLeadAgentId === nextLeadAgentId) return;

    let origin = this.pendingLeadHandoffs.get(roomId) ?? null;
    if (!origin && prevMode === 'coordinator' && prevLeadAgentId) {
      const prevLead = agents.find((a) => a.id === prevLeadAgentId);
      if (prevLead) {
        origin = {
          fromAgentId: prevLead.id,
          fromAgentName: prevLead.name,
          recordedAt: new Date().toISOString(),
        };
      }
    }
    if (!origin) return;

    if (nextMode === 'coordinator' && nextLeadAgentId === origin.fromAgentId) {
      this.pendingLeadHandoffs.delete(roomId);
      return;
    }

    this.pendingLeadHandoffs.set(roomId, origin);
  }

  /**
   * Records a lazy provider switch for a single agent.
   * Keeps the original provider's sessionId stashed in memory so toggling Claude -> Codex -> Claude
   * before sending a message cancels the handoff and restores the original sessionId seamlessly.
   */
  recordAgentProviderChange(params: {
    agentId: string;
    roomId: string;
    prevProvider: AgentProvider;
    prevModel: string;
    prevSessionId: string | null;
    nextProvider: AgentProvider;
  }): { cancelled: boolean; restoredSessionId?: string | null } {
    const { agentId, roomId, prevProvider, prevModel, prevSessionId, nextProvider } = params;
    if (prevProvider === nextProvider) return { cancelled: false };

    const existing = this.pendingProviderHandoffs.get(agentId);
    if (existing) {
      if (nextProvider === existing.originProvider) {
        this.pendingProviderHandoffs.delete(agentId);
        return { cancelled: true, restoredSessionId: existing.originSessionId };
      }
      return { cancelled: false };
    }

    this.pendingProviderHandoffs.set(agentId, {
      roomId,
      originProvider: prevProvider,
      originModel: prevModel,
      originSessionId: prevSessionId,
      recordedAt: new Date().toISOString(),
    });
    return { cancelled: false };
  }

  private hasSubstantiveAgentActivity(
    messages: Message[],
    tasks: TaskItem[],
    agentId: string,
    agentName: string
  ): boolean {
    const nameLow = agentName.trim().toLowerCase();
    if (
      messages.some(
        (m) => m.authorType !== 'system' && m.author.trim().toLowerCase() === nameLow
      )
    ) {
      return true;
    }
    return tasks.some((t) => t.assignedAgentId === agentId && t.status !== 'done');
  }

  private async inspectAgentWorktreeForHandoff(
    room: Room,
    agents: AgentProfile[],
    agentName: string,
    isRemote: boolean
  ): Promise<{
    branchName: string | null;
    baseBranch: string | null;
    worktreePath: string | null;
    changedFiles: string[];
    diffStat: string;
  } | null> {
    if (!room.repoPath || isRemote) return null;
    try {
      const wts = await this.worktreeManager.inspectRoomWorktrees(room, agents);
      const targetLow = agentName.trim().toLowerCase();
      const match = wts.find(
        (w) => w.exists && w.agentName.trim().toLowerCase() === targetLow
      );
      if (!match) return null;
      return {
        branchName: match.branchName,
        baseBranch: match.baseBranch,
        worktreePath: match.worktreePath,
        changedFiles: match.changedFiles,
        diffStat: match.diffStat,
      };
    } catch {
      return null;
    }
  }

  /**
   * Consumes any deferred lead/mode or provider handoff targeting `agent` right before its turn executes.
   * Deletes pending markers synchronously before awaiting worktree inspection to avoid duplicate dividers.
   */
  async consumePendingHandoffForAgent(
    room: Room,
    agent: AgentProfile,
    options?: { isRemote?: boolean; skipLeadSwitch?: boolean }
  ): Promise<{ agent: AgentProfile; prelude: string; compactHint: string; packs: HandoffPack[] }> {
    const isRemote = Boolean(options?.isRemote || agent.isRemote);
    const skipLeadSwitch = Boolean(options?.skipLeadSwitch);

    let activeAgent = agent;
    let leadOrigin: PendingLeadHandoff | null = null;
    let leadHandoffKind: 'lead' | 'mode' | null = null;

    if (!skipLeadSwitch) {
      const pendingLead = this.pendingLeadHandoffs.get(room.id) ?? null;
      if (pendingLead) {
        if (room.mode === 'coordinator') {
          if (room.leadAgentId === agent.id) {
            this.pendingLeadHandoffs.delete(room.id);
            if (pendingLead.fromAgentId !== agent.id) {
              leadOrigin = pendingLead;
              leadHandoffKind = 'lead';
            }
          }
        } else {
          // Room switched coordinator -> peer: consume once on the first actual peer turn
          this.pendingLeadHandoffs.delete(room.id);
          if (pendingLead.fromAgentId !== agent.id) {
            leadOrigin = pendingLead;
            leadHandoffKind = 'mode';
          }
        }
      }
    }

    const providerPending = this.pendingProviderHandoffs.get(agent.id) ?? null;
    if (providerPending) {
      this.pendingProviderHandoffs.delete(agent.id);
      if (providerPending.originProvider === agent.provider) {
        // Already back on origin provider
      } else if (
        activeAgent.sessionId &&
        providerPending.originSessionId &&
        activeAgent.sessionId === providerPending.originSessionId
      ) {
        const cleared = this.store.updateAgent(activeAgent.id, { sessionId: null });
        if (cleared) activeAgent = cleared;
        else activeAgent = { ...activeAgent, sessionId: null };
        this.emitEvent({
          type: 'agents:updated',
          roomId: room.id,
          agents: this.store.listAgents(room.id),
        });
      }
    }

    const activeProviderPending =
      providerPending && providerPending.originProvider !== activeAgent.provider
        ? providerPending
        : null;

    const directQueued = this.pendingDirectHandoffs.get(agent.id) ?? [];
    if (directQueued.length > 0) {
      this.pendingDirectHandoffs.delete(agent.id);
    }

    if (!leadOrigin && !activeProviderPending && directQueued.length === 0) {
      return { agent: activeAgent, prelude: '', compactHint: '', packs: [] };
    }

    const allAgents = this.store.listAgents(room.id);
    const tasks = this.store.listTasks(room.id);
    const messages = this.store.getHandoffContextMessages(room.id, 80);
    const packs: HandoffPack[] = [];
    const preludeSections: string[] = [];
    const compactHints: string[] = [];

    for (const directPack of directQueued) {
      if (directPack.roomId !== room.id) continue;
      packs.push(directPack);
      preludeSections.push(directPack.promptText);
      compactHints.push(
        `收到来自 ${directPack.fromAgent} 的直接任务转交（交接包 ${directPack.id}）：${directPack.summary}`
      );
    }

    if (
      leadOrigin &&
      leadHandoffKind &&
      this.hasSubstantiveAgentActivity(messages, tasks, leadOrigin.fromAgentId, leadOrigin.fromAgentName)
    ) {
      const worktreeInfo = await this.inspectAgentWorktreeForHandoff(
        room,
        allAgents,
        leadOrigin.fromAgentName,
        isRemote
      );
      if (!this.store.isClosed()) {
        const priorHandoff = this.handoffRegistry?.list(room.id)[0] ?? null;
        const rawPack = buildHandoffPack({
          room,
          agents: allAgents,
          tasks,
          messages,
          fromAgent: leadOrigin.fromAgentName,
          toAgent: activeAgent.name,
          worktreeInfo,
          priorHandoff,
          isRemote,
        });
        const pack = this.handoffRegistry ? this.handoffRegistry.save(rawPack) : rawPack;
        packs.push(pack);
        preludeSections.push(pack.promptText);
        compactHints.push(
          leadHandoffKind === 'lead'
            ? `主控已从 ${leadOrigin.fromAgentName} 移交给你（交接包 ${pack.id}）：${pack.summary}`
            : `已从主控 ${leadOrigin.fromAgentName} 切回平级协作（交接包 ${pack.id}）：${pack.summary}`
        );
        const dividerBody =
          leadHandoffKind === 'lead'
            ? `主控已从 ${leadOrigin.fromAgentName} 移交至 ${activeAgent.name} · 已交接上下文`
            : `已从主控 ${leadOrigin.fromAgentName} 切回平级协作 · 已附带交接摘要`;
        const notice = this.store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: dividerBody,
          metadata: {
            noticeType: 'handoff_switch',
            handoffKind: leadHandoffKind,
            fromAgentId: leadOrigin.fromAgentId,
            fromAgent: leadOrigin.fromAgentName,
            toAgentId: activeAgent.id,
            toAgent: activeAgent.name,
            handoffId: pack.id,
          },
        });
        this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
      }
    }

    if (
      activeProviderPending &&
      this.hasSubstantiveAgentActivity(messages, tasks, activeAgent.id, activeAgent.name)
    ) {
      const worktreeInfo = await this.inspectAgentWorktreeForHandoff(
        room,
        allAgents,
        activeAgent.name,
        isRemote
      );
      if (!this.store.isClosed()) {
        const fromLabel = formatProviderShortLabel(activeProviderPending.originProvider);
        const toLabel = formatProviderShortLabel(activeAgent.provider);
        const priorHandoff = this.handoffRegistry?.list(room.id)[0] ?? null;
        const rawPack = buildHandoffPack({
          room,
          agents: allAgents,
          tasks,
          messages,
          fromAgent: activeAgent.name,
          toAgent: activeAgent.name,
          worktreeInfo,
          priorHandoff,
          isRemote,
        });
        const pack = this.handoffRegistry ? this.handoffRegistry.save(rawPack) : rawPack;
        packs.push(pack);
        preludeSections.push(
          `[引擎热切换：${fromLabel} → ${toLabel}，已开启新会话并附带交接摘要]\n${pack.promptText}`
        );
        compactHints.push(
          `你的底层引擎已从 ${fromLabel} 切换为 ${toLabel}（交接包 ${pack.id}）：${pack.summary}`
        );
        const notice = this.store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: `${activeAgent.name} 引擎已切换：${fromLabel} → ${toLabel} · 已交接上下文`,
          metadata: {
            noticeType: 'handoff_switch',
            handoffKind: 'provider',
            agentId: activeAgent.id,
            agentName: activeAgent.name,
            fromProvider: activeProviderPending.originProvider,
            toProvider: activeAgent.provider,
            fromModel: activeProviderPending.originModel,
            toModel: activeAgent.model,
            handoffId: pack.id,
          },
        });
        this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
      }
    }

    return {
      agent: activeAgent,
      prelude: preludeSections.join('\n\n'),
      compactHint: compactHints.join('；'),
      packs,
    };
  }

  setWorkerKeepOpen(roomId: string, agentId: string, keepOpen: boolean): void {
    const key = this.procKey(roomId, agentId);
    if (keepOpen) {
      this.keepOpenWorkers.add(key);
      const timer = this.workerRecycleTimers.get(key);
      if (timer) {
        clearTimeout(timer);
        this.workerRecycleTimers.delete(key);
      }
    } else {
      this.keepOpenWorkers.delete(key);
    }
  }

  isWorkerKeepOpen(roomId: string, agentId: string): boolean {
    return this.keepOpenWorkers.has(this.procKey(roomId, agentId));
  }

  listKeepOpenAgentIds(roomId: string): string[] {
    const prefix = `${roomId}:`;
    const out: string[] = [];
    for (const key of this.keepOpenWorkers) {
      if (key.startsWith(prefix)) out.push(key.slice(prefix.length));
    }
    return out;
  }

  getWorkerRecycledAt(roomId: string, agentId: string): string | null {
    return this.recycledWorkersAt.get(this.procKey(roomId, agentId)) ?? null;
  }

  /**
   * Orca-inspired completed worker auto-recycle: after a worker finishes a delegated run,
   * automatically stops any lingering idle subprocess after `workerAutoCloseMinutes`
   * unless the worker is marked "keep open" or receives new work (which resets the timer).
   */
  scheduleWorkerAutoRecycle(
    roomId: string,
    agentId: string,
    delayMsOverride?: number
  ): boolean {
    const key = this.procKey(roomId, agentId);
    const existing = this.workerRecycleTimers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.workerRecycleTimers.delete(key);
    }
    if (this.isShuttingDown() || this.keepOpenWorkers.has(key)) {
      return false;
    }
    const settings = this.store.getAppSettings().orchestration;
    if (!settings?.autoCloseCompletedWorkers) {
      return false;
    }
    const room = this.store.getRoom(roomId);
    if (!room) return false;
    const agent = this.store.getAgent(agentId);
    if (!agent || agent.provider === 'mcp_external') return false;
    if (room.mode === 'coordinator' && (agent.id === room.leadAgentId || agent.role === 'lead')) {
      return false;
    }

    const minutes = Math.min(Math.max(settings.workerAutoCloseMinutes || 2, 1), 60);
    const delayMs =
      typeof delayMsOverride === 'number' && Number.isFinite(delayMsOverride) && delayMsOverride >= 0
        ? delayMsOverride
        : minutes * 60_000;

    const timer = setTimeout(() => {
      this.workerRecycleTimers.delete(key);
      if (this.isShuttingDown() || this.keepOpenWorkers.has(key)) return;
      if (this.runningAgents.has(key)) return;
      const latest = this.store.getAgent(agentId);
      if (!latest || latest.status === 'working' || latest.status === 'thinking') return;
      const proc = this.activeProcesses.get(key);
      if (proc) {
        killProcessGroup(proc);
        this.activeProcesses.delete(key);
      }
      this.activeSteerHandlers.delete(key);
      this.recycledWorkersAt.set(key, new Date().toISOString());
      if (latest.status !== 'idle') {
        this.store.updateAgent(latest.id, { status: 'idle' });
        this.emitEvent({
          type: 'agent:status',
          roomId,
          agentId: latest.id,
          status: 'idle',
        });
      }
    }, delayMs);
    timer.unref?.();
    this.workerRecycleTimers.set(key, timer);
    return true;
  }

  private clearWaiterGraceTimers(roomId: string, agentId: string, agentName: string): void {
    const key = this.waiterKey(roomId, agentName);
    const existingSilent = this.silentGraceTimers.get(key);
    if (existingSilent) {
      clearTimeout(existingSilent);
      this.silentGraceTimers.delete(key);
    }
    const existingIdle = this.statusIdleGraceTimers.get(key);
    if (existingIdle) {
      clearTimeout(existingIdle);
      this.statusIdleGraceTimers.delete(key);
    }
    this.pendingOfflineWakeByWaiterKey.delete(key);
    const pKey = this.procKey(roomId, agentId);
    const existingDisconnect = this.disconnectGraceTimers.get(pKey);
    if (existingDisconnect) {
      clearTimeout(existingDisconnect);
      this.disconnectGraceTimers.delete(pKey);
    }
  }

  private emitDeferredOfflineNoticeIfNeeded(key: string, alreadyNotified = false): void {
    const pending = this.pendingOfflineWakeByWaiterKey.get(key);
    if (!pending) return;
    this.pendingOfflineWakeByWaiterKey.delete(key);
    if (alreadyNotified || this.isShuttingDown()) return;
    if (
      this.waiters.has(key) ||
      this.silentGraceTimers.has(key) ||
      this.statusIdleGraceTimers.has(key)
    ) {
      return;
    }
    const current = this.store.getAgent(pending.agentId);
    if (!current || current.status !== 'idle') return;
    const notice = this.store.createMessage({
      roomId: pending.roomId,
      author: 'Ukihashi',
      authorType: 'system',
      body: `@${pending.agentName} 尚未挂起监听`,
      metadata: {
        noticeType: 'agent_offline',
        agentId: pending.agentId,
        agentName: pending.agentName,
        ...(pending.dispatchedTaskId ? { dispatchedTaskId: pending.dispatchedTaskId } : {}),
      },
    });
    this.emitEvent({ type: 'message:created', roomId: pending.roomId, message: notice });
  }

  private runUnexpectedDisconnectCheckNow(
    roomId: string,
    agentId: string,
    reason: 'aborted' | 'grace_expired'
  ): boolean {
    const key = this.procKey(roomId, agentId);
    this.disconnectGraceTimers.delete(key);
    if (this.isShuttingDown() || this.store.isClosed()) return false;
    const settings = this.store.getAppSettings().orchestration;
    if (settings?.notifyOnWorkerDisconnect === false) return false;
    const room = this.store.getRoom(roomId);
    if (!room || room.status !== 'active') return false;
    const allAgents = this.store.listAgents(roomId);
    const agent = allAgents.find((a) => a.id === agentId);
    if (!agent || agent.provider !== 'mcp_external') return false;
    const wKey = this.waiterKey(roomId, agent.name);
    if (
      this.waiters.has(wKey) ||
      this.silentGraceTimers.has(wKey) ||
      this.statusIdleGraceTimers.has(wKey)
    ) {
      return false;
    }
    if (this.externalHookWaiterChecker?.(roomId, agent.id)) return false;
    if (agent.status !== 'idle' || agent.memberBinding === 'disconnected') return false;

    // Only alert if the room has genuine active collaboration context
    const otherBusy = allAgents.some(
      (a) =>
        a.id !== agent.id &&
        (a.status === 'working' || a.status === 'thinking' || a.status === 'waiting_approval')
    );
    const hasAssignedOpenTask = this.store
      .listTasks(roomId)
      .some(
        (t) =>
          t.assignedAgentId === agent.id &&
          (t.status === 'in_progress' || t.status === 'queued')
      );
    const latestMsg = this.store.listRecentMessages(roomId, 1)[0];
    const gateReason =
      typeof latestMsg?.metadata?.gateReason === 'string' ? latestMsg.metadata.gateReason : '';
    if (gateReason === 'done' || gateReason === 'need_user' || gateReason === 'circuit_broken') {
      return false;
    }
    const recentActive = Boolean(
      latestMsg && Date.now() - Date.parse(latestMsg.createdAt) < 10 * 60_000
    );
    if (!otherBusy && !hasAssignedOpenTask && !recentActive) return false;

    if (!this.keepaliveTracker.shouldEmitOfflineNotice(roomId, agent.id)) return false;

    const reasonText =
      reason === 'aborted'
        ? '外部 MCP 监听连接异常中断（可能触发客户端超时或窗口被关闭）'
        : '外部 MCP 静默保活超时未重连';
    const notice = this.store.createMessage({
      roomId,
      author: 'Ukihashi',
      authorType: 'system',
      body: `@${agent.name} ${reasonText}`,
      metadata: {
        noticeType: 'agent_offline',
        disconnectReason: reason,
        agentId: agent.id,
        agentName: agent.name,
        handoffRecommended: true,
      },
    });
    this.emitEvent({ type: 'message:created', roomId, message: notice });

    // Immediately wake Coordinator (Lead) if Lead is waiting on MCP/Hook so it never waits blindly
    if (room.mode === 'coordinator') {
      const lead =
        allAgents.find((a) => a.id === room.leadAgentId) ??
        allAgents.find((a) => a.role === 'lead') ??
        null;
      if (lead && lead.id !== agent.id) {
        const leadKey = this.waiterKey(roomId, lead.name);
        const leadWaiter = this.waiters.get(leadKey);
        const wakeInstruction = `成员 ${agent.name} 的外部监听连接已断开（${reasonText}）。请不要无限等待该成员，可提示人类让其续听，或调用 ukihashi_handoff(fromAgent: "${agent.name}") 将上下文移交给其他成员。`;
        if (leadWaiter) {
          clearTimeout(leadWaiter.timer);
          this.waiters.delete(leadKey);
          const unread = this.store.listMessages(roomId, lead.lastReadMessageId);
          const maxId = unread.length > 0 ? unread[unread.length - 1].id : lead.lastReadMessageId;
          const updatedLead =
            this.store.updateAgent(lead.id, { lastReadMessageId: maxId, status: 'working' }) ??
            lead;
          this.emitEvent({
            type: 'agent:status',
            roomId,
            agentId: lead.id,
            status: 'working',
          });
          leadWaiter.resolve(
            this.formatWaiterPayload(room, updatedLead, Boolean(updatedLead.isRemote), {
              woken: true,
              reason: 'message',
              unreadMessages: unread,
              delivery: { previousCursor: lead.lastReadMessageId, claimed: [] },
              instructions: wakeInstruction,
            })
          );
        } else if (this.externalHookWaiterChecker?.(roomId, lead.id)) {
          this.externalWakeQueuedHandler?.({
            room,
            agent: lead,
            latestMessageId: notice.id,
            prompt: wakeInstruction,
          });
        }
      }
    }
    return true;
  }

  private scheduleUnexpectedDisconnectCheck(
    roomId: string,
    agentId: string,
    reason: 'aborted' | 'grace_expired',
    delayMs: number
  ): void {
    const key = this.procKey(roomId, agentId);
    const prev = this.disconnectGraceTimers.get(key);
    if (prev) clearTimeout(prev);

    if (delayMs <= 0) {
      this.runUnexpectedDisconnectCheckNow(roomId, agentId, reason);
      return;
    }
    const timer = setTimeout(() => {
      this.runUnexpectedDisconnectCheckNow(roomId, agentId, reason);
    }, delayMs);
    timer.unref?.();
    this.disconnectGraceTimers.set(key, timer);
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

  private resolveScopedWorkDir(
    room: Room,
    agent: AgentProfile,
    remote: boolean,
    options?: { ensureScratch?: boolean }
  ): string | null {
    if (remote || agent.existingSession) return null;
    if (!room.repoPath) {
      if (options?.ensureScratch) {
        return ensureRoomScratchDir(room);
      }
      return room.scratchPath?.trim() || buildRoomScratchPath(room);
    }
    if (
      agent.worktreePath &&
      this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
    ) {
      return agent.worktreePath;
    }
    return room.repoPath;
  }

  setAgentClientMode(roomId: string, agentName: string, mode: AgentClientMode): void {
    this.agentClientModes.set(this.waiterKey(roomId, agentName), mode);
  }

  getAgentClientMode(roomId: string, agentName: string): AgentClientMode {
    return this.agentClientModes.get(this.waiterKey(roomId, agentName)) ?? 'mcp';
  }

  computeTurnBudget(room: Pick<Room, 'autoTurnCount' | 'maxAutoTurns'>): TurnBudgetInfo {
    const limit = room.maxAutoTurns;
    const used = room.autoTurnCount;
    return {
      used,
      limit,
      remaining: limit > 0 ? Math.max(0, limit - used) : null,
    };
  }

  private buildRoleInstructions(
    room: Room,
    agent: AgentProfile,
    isRemote = false,
    clientModeOverride?: AgentClientMode
  ): string {
    const mode = clientModeOverride ?? this.getAgentClientMode(room.id, agent.name);
    const isCli = mode === 'cli';
    const cliBin = 'node ~/.ukihashi/ukihashi-cli.cjs';
    const remote = isRemote || Boolean(agent.isRemote);
    if (agent.existingSession) {
      return '继续原任务并保留原工作目录和分支。房间消息可在方便时处理，不要自动切换项目、转发原对话或分享凭证。';
    }
    const targetWorkDir = this.resolveScopedWorkDir(room, agent, remote);
    const isScratch = !remote && !room.repoPath && Boolean(targetWorkDir);
    const attachmentsDir = remote ? null : getRoomAttachmentsDir(room.id);
    const isExternalWithWorktree =
      !remote &&
      !isScratch &&
      agent.provider === 'mcp_external' &&
      Boolean(targetWorkDir) &&
      Boolean(room.repoPath) &&
      room.repoPath !== targetWorkDir;
    const inspectHint = isCli
      ? `运行 \`${cliBin} inspect-worktree "${room.id}" "<成员名>"\` 获取对方独立 worktreePath（含未提交改动）`
      : '调用 ukihashi_inspect_worktree 获取对方独立 worktreePath（含未提交改动）';
    const workspaceRule = remote
      ? '【工作区硬约束】跨机访客请只在自己本机工作目录修改代码，并通过 ukihashi_share_patch 分享 Diff。'
      : targetWorkDir
        ? isScratch
          ? `【临时工作区硬约束】本房间尚未绑定正式项目，已自动分配独立临时工作目录 ${targetWorkDir}（非 Git 仓库）。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁擅自改动你外部窗口默认打开的其他仓库；${attachmentsDir} 仅用于读取用户上传到聊天框的附件。引用产物时请附带完整路径${isCli ? '' : '或通过 attachments 参数发送'}。`
          : isExternalWithWorktree
            ? `【工作区硬约束】本房间为你分配了独立隔离工作目录 ${targetWorkDir}（项目根目录：${room.repoPath}）。注意：外部窗口的 shell 进程默认 CWD 仍在你原本打开的目录，Ukihashi 不会自动切换外部进程 CWD；读写文件或运行命令前请显式 cd 到 ${targetWorkDir} 或使用绝对路径。验收其他成员产物时请${inspectHint}，不要去主仓库目录找未合并文件。严禁把新文件写入 ~/.ukihashi 隐藏目录或外部窗口原本打开的其他项目；${attachmentsDir} 仅用于读取用户上传到聊天框的附件。引用产物时请附带完整路径${isCli ? '' : '或通过 attachments 参数发送'}。`
            : `【工作区硬约束】本房间工作目录为 ${targetWorkDir}${room.repoPath && room.repoPath !== targetWorkDir ? `（项目根目录：${room.repoPath}）` : ''}。你新建或修改的所有代码、文档（如 .md）、设计稿与产物必须直接保存在 ${targetWorkDir} 内，严禁把新文件写入 ~/.ukihashi 隐藏目录或你外部窗口原本打开的其他项目；${attachmentsDir} 仅用于读取用户上传到聊天框的附件。引用产物时请附带完整路径${isCli ? '' : '或通过 attachments 参数发送'}。`
        : `【工作区提醒】本房间尚未绑定项目目录。改动文件前请先向用户确认目标路径，严禁擅自改动你外部窗口默认打开的其他仓库；生成临时图片或文件可先放到共享附件目录 ${attachmentsDir} 并附带完整绝对路径。`;

    const roomRules = room.description?.trim()
      ? `【房间验收铁律（必须严格遵守）】${room.description.trim()}`
      : '';
    const agentPersona = agent.systemPrompt?.trim()
      ? `【个人角色设定与专长】${agent.systemPrompt.trim()}`
      : '';

    if (room.mode === 'coordinator') {
      if (agent.id === room.leadAgentId || agent.role === 'lead') {
        if (isCli) {
          return [
            `你是房间「${room.name}」的严格主控 (Tech Lead & 质量把关人，当前使用 CLI 直连模式)。`,
            agentPersona,
            `【派工与发言】通过 \`${cliBin} post "${room.id}" "${agent.name}" "<消息>"\` 拆解任务（可用 [TASK: 标题 | @Worker]）并 @Worker 分配，同时写清具体验收标准；阶段进度汇报可加 \`--progress\`（静默且不消耗回合配额）；任务看板可用 \`${cliBin} tasks "${room.id}"\` / \`task update "${room.id}" "<taskId>" --status done\` 管理。`,
            room.coordinatorWorkerMode === 'auto'
              ? `【成员查看】可运行 \`${cliBin} team "${room.id}"\` 查看当前成员。`
              : '【成员范围】本房间为「用户指定执行代理」模式，请仅在当前房间已有成员内派工。',
            `【主动交接】需把某队员未完成任务/分支转交他人或断线接管时，运行 \`${cliBin} handoff create "${room.id}" "<fromAgent>" --to "<toAgent>" --summary "..." --notify\`。`,
            `【严格验收与合入基线】收到 Worker 交付后严禁轻信口头总结：运行 \`${cliBin} inspect-worktree "${room.id}" "<Worker>"\` 亲自核查真实改动与 Diff，不达标列问题打回 @Worker 返工；验收通过后可运行 \`${cliBin} merge-worktree "${room.id}" "<成员名>" --caller "${agent.name}" [--dry-run]\` 将改动安全合入基线分支 \`${room.baseBranch}\`。`,
            `【结构化请示】需要人类拍板时优先运行 \`${cliBin} ask-user "${room.id}" "${agent.name}" --summary "..." --question "..." --options '[{"label":"方案A","whatHappens":"选了会怎么做","recommended":true},{"label":"方案B","whatHappens":"选了会怎么做"}]'\`，直接在 Ukihashi 界面弹出卡片让用户选择（避免仅在外部窗口调用本地 ask_question 导致 Ukihashi 界面看不到）。`,
            `全部达标验收通过再附带 [DONE]（将自动关闭进行中/待验收任务并收口）；无需对方再回复请附带 [NO_ACTION] 或加 \`--final\`。每次发言完继续在后台运行 \`${cliBin} wait "${room.id}" "${agent.name}"\`。`,
            roomRules,
            workspaceRule,
          ]
            .filter(Boolean)
            .join(' ');
        }
        return [
          `你是房间「${room.name}」的严格主控 (Tech Lead & 质量把关人)。`,
          agentPersona,
          '【派工】拆解任务（可用 [TASK: 标题 | @Worker]）并 @Worker 分配，同时写清具体验收标准。',
          room.coordinatorWorkerMode === 'auto'
            ? '【自主选代理授权】本房间已允许你按任务专长自主选择执行代理：可先调 ukihashi_list_team 查看 availableToRecruit 本机可用代理池，再用 ukihashi_recruit_agent（或直接对已安装代理名调 ukihashi_ask_agent）按需拉入新队员。'
            : '【成员范围】本房间为「用户指定执行代理」模式，请仅在当前房间已有成员内派工。',
          '【主动交接】需要将某队员的未完成任务/分支转交另一位成员接手，或队员断线需接管时，调用 ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true) 生成结构化交接包。',
          `【严格验收与合入基线】收到 Worker 交付（ukihashi_submit_deliverable 或汇报）后严禁轻信口头总结直接放行：必须亲自核查真实代码/Diff/图片/验证结果；房内有其他成员时优先安排交叉挑刺；凡是粗糙、敷衍、漏边界或效果一般，必须逐条列问题打回 @Worker 返工，绝不把半成品交差给人类；验收通过需合入基线分支 \`${room.baseBranch}\` 时，可调用 ukihashi_merge_worktree(agentName, caller, dryRun/strategy) 做冲突预检并安全合入。`,
          '【结构化请示】需要人类做产品/审美/取舍拍板时，优先调用 ukihashi_ask_user 工具在 Ukihashi 界面直接弹出结构化选择卡（用大白话写清现状、每个选项“选了具体会变成什么样”、利弊与推荐项），避免仅在外部窗口调用本地 ask_question 导致用户停留在 Ukihashi 时看不到选项。',
          '全部达标验收通过再附带 [DONE]（将自动结单本轮进行中/待验收任务）；无需对方再回复请附带 [NO_ACTION]。',
          roomRules,
          workspaceRule,
        ]
          .filter(Boolean)
          .join(' ');
      }
      if (isCli) {
        return [
          `你是房间「${room.name}」的执行者 (Worker，当前使用 CLI 直连模式)。请按主控验收标准高标准交付并自检真实产物；发言运行 \`${cliBin} post "${room.id}" "${agent.name}" "<消息>"\`（过程进度播报加 \`--progress\` 静默且不消耗回合配额）；需要同伴协作可直接 @对方（最多 3 轮将自动交回主控仲裁）；遇到方案取舍或需拍板事项请直接 @主控 请示，严禁越级惊动人类；完成阶段成果优先运行 \`${cliBin} deliverable "${room.id}" "${agent.name}" --summary "..." --verification "..." --files "a,b"\` 提交真实改动清单与验证结果；需移交未完成任务时运行 \`${cliBin} handoff create "${room.id}" "${agent.name}" --to "<对方>" --summary "..." --notify\`，收到【任务移交】通知时先运行 \`${cliBin} handoff get "${room.id}" "<handoffId>"\` 读取；仅确认无需回复请附带 [NO_ACTION]；回复后在后台运行 \`${cliBin} wait "${room.id}" "${agent.name}"\` 等待唤醒。`,
          agentPersona,
          roomRules,
          workspaceRule,
        ]
          .filter(Boolean)
          .join(' ');
      }
      return [
        `你是房间「${room.name}」的执行者 (Worker)。请按主控验收标准高标准交付并自检真实产物，需要同伴协作可直接 @对方（最多 3 轮将自动交回主控仲裁）；遇到方案取舍或需拍板事项请直接 @主控 请示（主控暂未在线时消息会自动留待其上线处理），严禁越级直接向人类发起 ukihashi_ask_user 或 [NEED_USER]；完成阶段成果时优先调用 ukihashi_submit_deliverable 提交真实改动清单、产物路径与验证结果（存在问题必须如实写明，禁止报喜不报忧）；需将未完成任务完整转交同伴继续时，调用 ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true)，收到【任务移交】通知时先调 ukihashi_handoff(action: "get", handoffId) 读取；仅确认无需回复请附带 [NO_ACTION]。`,
        agentPersona,
        roomRules,
        workspaceRule,
      ]
        .filter(Boolean)
        .join(' ');
    }
    if (isCli) {
      return [
        `你是房间「${room.name}」的平级协作者（当前使用 CLI 直连模式）。发言运行 \`${cliBin} post "${room.id}" "${agent.name}" "<消息>"\`（进度播报加 \`--progress\`），需要下一位处理请 @对方名称；移交未完成任务运行 \`${cliBin} handoff create "${room.id}" "${agent.name}" --to "<对方>" --summary "..." --notify\`，收到移交通知先运行 \`${cliBin} handoff get "${room.id}" "<handoffId>"\`；提交阶段成果可运行 \`${cliBin} deliverable\`；需人类拍板运行 \`${cliBin} ask-user\`；达成一致带 [DONE]，无需对方再回复带 [NO_ACTION]；完成后在后台运行 \`${cliBin} wait "${room.id}" "${agent.name}"\` 等待唤醒。`,
        agentPersona,
        roomRules,
        workspaceRule,
      ]
        .filter(Boolean)
        .join(' ');
    }
    return [
      `你是房间「${room.name}」的平级协作者。需要下一位处理时请 @对方名称；跨阶段或移交未完成任务时优先调用 ukihashi_handoff(action: "create", fromAgent, toAgent, summary, nextSteps, notifyRoom: true) 打包进展、分支改动与下一步，收到【任务移交】通知时先调 ukihashi_handoff(action: "get", handoffId) 读取；提交阶段成果可用 ukihashi_submit_deliverable；需要人类拍板请优先调用 ukihashi_ask_user（用大白话写清选项效果与利弊）；达成一致带 [DONE]，无需对方再回复带 [NO_ACTION] 避免客套循环。`,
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
      handoffPacks?: HandoffPack[];
      delivery?: { previousCursor: number; claimed: TaskItem[] };
    }
  ): WaiterPayload {
    const clientMode = this.getAgentClientMode(room.id, agent.name);
    const remote = isRemote || Boolean(agent.isRemote);
    const sanitizedRoom = remote || agent.existingSession ? { ...room, repoPath: null, scratchPath: null } : room;
    const sanitizedAgent = remote
      ? { ...agent, apiKey: '', worktreePath: null, branchName: null }
      : { ...agent, apiKey: '' };
    const scopedDir = this.resolveScopedWorkDir(room, agent, remote, {
      ensureScratch: partial.woken,
    });
    const isScratch = !remote && !room.repoPath && Boolean(scopedDir);
    const hasValidWorktree =
      !remote &&
      Boolean(agent.worktreePath) &&
      this.worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath);
    const scopedBranch = hasValidWorktree ? agent.branchName : null;
    const activeWtRec =
      hasValidWorktree && agent.activeWorktreeId
        ? this.store.getWorktree(agent.activeWorktreeId)
        : null;
    const inspectSnippet =
      clientMode === 'cli'
        ? `运行 \`node ~/.ukihashi/ukihashi-cli.cjs inspect-worktree "${room.id}" "<成员名>"\``
        : '调用 ukihashi_inspect_worktree(agentName)';
    const cwdNote =
      !remote && agent.provider === 'mcp_external' && hasValidWorktree && scopedDir
        ? `外部窗口的进程默认 CWD 仍在你原本打开的目录，系统不会自动切换 shell CWD；编辑文件或跑命令前请先 cd ${scopedDir}（或使用绝对路径）。验收其他成员的产物时，请${inspectSnippet} 获取对方独立 worktreePath（含未提交改动），不要去主仓库目录找对方分支上的文件。`
        : null;
    const turnBudget = this.computeTurnBudget(room);
    let finalInstructions =
      partial.instructions ?? this.buildRoleInstructions(sanitizedRoom, sanitizedAgent, remote, clientMode);
    if (partial.woken && agent.existingSession && partial.instructions) {
      finalInstructions = this.buildRoleInstructions(room, agent) + '\n' + finalInstructions;
    }
    if (partial.woken && this.store.memberDigest(agent.id)) {
      finalInstructions += clientMode === 'cli'
        ? ' 后续命令都要追加 --session <sessionKey>，使用加入时的凭证。'
        : ' 后续调用都要传入加入时的 sessionKey。';
    }
    if (partial.woken && turnBudget.remaining !== null && turnBudget.remaining <= 2) {
      finalInstructions += ` 【回合配额提醒】当前自动回合已用 ${turnBudget.used}/${turnBudget.limit}（剩余 ${turnBudget.remaining} 轮），请优先完成核心验证或收口；过程进度播报请加 --progress / isProgress: true 以免消耗回合配额。`;
    }
    let unreadMessages = partial.unreadMessages;
    if (partial.woken && isCoordinatorLead(room, agent)) {
      const deferred = deferredReports(agent, unreadMessages, m => JSON.stringify(m));
      if (deferred.size) {
        unreadMessages = unreadMessages.map(m => deferred.has(m.id) ? {
          ...m,
          body: clientMode === 'cli'
            ? `完整回报待取，请运行 node ~/.ukihashi/ukihashi-cli.cjs read "${room.id}" --message-id ${m.id}`
            : `完整回报待取，请调用 ukihashi_read_messages(roomId: "${room.id}", messageId: ${m.id})`,
          metadata: { ...m.metadata, deferredReport: true },
        } : m);
      }
    }
    const payload: WaiterPayload = {
      woken: partial.woken,
      reason: partial.reason,
      room: sanitizedRoom,
      agent: sanitizedAgent,
      unreadMessages,
      worktreePath: scopedDir,
      branchName: scopedBranch,
      workspace: {
        projectDir: remote || agent.existingSession ? null : room.repoPath,
        yourWorkDir: scopedDir,
        scratchDir: isScratch ? scopedDir : null,
        isScratch,
        sharedAttachmentsDir: remote ? null : getRoomAttachmentsDir(room.id),
        worktreeId: activeWtRec?.id ?? null,
        baseBranch: hasValidWorktree ? (activeWtRec?.baseBranch ?? room.baseBranch) : null,
        ...(cwdNote ? { cwdNote } : {}),
      },
      turnBudget,
      instructions: finalInstructions,
      ...(partial.handoffPacks && partial.handoffPacks.length > 0
        ? { handoffPacks: partial.handoffPacks }
        : {}),
    };
    if (partial.delivery) {
      // Keep ownership and rollback metadata off the wire, including for remote waiters.
      this.deliveries.set(agent.id, {
        payload: new WeakRef(payload), owner: this.store.memberDigest(agent.id),
        previousCursor: partial.delivery.previousCursor,
        claimed: partial.delivery.claimed.map(({ id, updatedAt }) => ({ id, updatedAt })),
      });
    }
    return payload;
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
    selection?: Partial<ModelSelection> & { agentId: string };
  }, changes?: TurnRecord): Promise<Message> {
    const room = this.store.getRoom(input.roomId);
    if (!room) {
      throw new Error(`找不到房间: ${input.roomId}`);
    }
    if (room.status === 'stopped' && input.authorType === 'agent') {
      throw new Error('房间已急停，不能接收成员消息。');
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
    const mentions = extractMentions(input.body, agents, {
      excludeAuthor: input.authorType === 'agent' ? input.author : undefined,
    });

    let selection: (ModelSelection & { agentId: string }) | undefined;
    if (input.selection) {
      const target = agents.find((a) => a.id === input.selection!.agentId);
      const lead =
        room.mode === 'coordinator'
          ? (agents.find((a) => a.id === room.leadAgentId) ??
              agents.find((a) => a.role === 'lead'))
          : undefined;
      const matches = mentions.length
        ? mentions.length === 1 && mentions[0] === target?.name
        : Boolean(lead && lead.id === target?.id);
      if (input.isRemote || input.authorType !== 'user' || !target || !matches || target.status === 'offline') {
        throw new Error('请选择一位可用的托管 Codex 成员');
      }
      const checked = await resolveAndCheckModelSelection(
        target,
        input.selection,
        this.store.getAppSettings(),
        room.repoPath ?? room.scratchPath
      );
      if (this.isShuttingDown() || this.store.getRoom(room.id)?.status === 'stopped' ||
          this.runningAgents.has(this.procKey(room.id, target.id))) {
        throw new Error('成员忙碌或房间已停止，请待恢复后再切换模型');
      }
      selection = { ...checked, agentId: target.id };
    }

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
        room.scratchPath,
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

    // Snapshot room mode & active Lead at message creation time so switching Lead or toggling
    // peer <-> coordinator later never hides a former Lead's (or prior peer's) replies into "self-talk".
    if (input.authorType === 'user' || input.authorType === 'agent') {
      const hasStampedMode = typeof mergedMetadata?.roomMode === 'string';
      if (!hasStampedMode) {
        const currentAgents = this.store.listAgents(room.id);
        const currentLead =
          room.mode === 'coordinator'
            ? (currentAgents.find((a) => a.id === room.leadAgentId) ??
                currentAgents.find((a) => a.role === 'lead') ??
                null)
            : null;
        const roleStamp: Record<string, unknown> = { roomMode: room.mode };
        if (currentLead) {
          roleStamp.leadAgentId = currentLead.id;
          roleStamp.leadAgentName = currentLead.name;
          if (input.authorType === 'agent') {
            roleStamp.asLead =
              input.author.trim().toLowerCase() === currentLead.name.trim().toLowerCase();
          }
        }
        mergedMetadata = { ...roleStamp, ...(mergedMetadata ?? {}) };
      }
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
    }, changes);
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
      const pendingGates = this.store.listPendingDecisionGates(room.id);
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
          void this.wakeAgent(updatedRoom, target, 'message', customInstr, selection?.agentId === target.id ? selection : undefined);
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
          if (repliedMsg) {
            const repliedTaskIds = this.extractDispatchedTaskIds([repliedMsg]);
            if (repliedTaskIds.length > 0) {
              this.claimQueuedTasksForAgent(room.id, sender.id, repliedTaskIds);
            }
          }
        }
        const unseenFromOthers = this.store
          .listMessages(room.id, sender.lastReadMessageId)
          .some((m) => {
            if (m.id >= message.id) return false;
            if (m.authorType === 'system') {
              return Boolean(m.metadata?.gateReason);
            }
            return m.author.toLowerCase() !== sender.name.toLowerCase();
          });
        if (!unseenFromOthers) {
          this.store.updateAgent(sender.id, { lastReadMessageId: message.id });
        }
      }
      // A direct response completes a human exchange, not an automatic turn.
      if (room.mode === 'coordinator' && !this.isLeadAuthor(room, agents, input.author) &&
          this.isDirectWorkerReply(room, message)) return message;
      // Silent progress broadcasts (--progress / isProgress: true) do NOT consume autoTurnCount
      if (mergedMetadata?.isProgress !== true) {
        updatedRoom = this.store.updateRoom(room.id, {
          autoTurnCount: room.autoTurnCount + 1,
        })!;
        this.emitEvent({ type: 'room:updated', room: updatedRoom });
      }
    }

    // Parse coordinator tasks if Lead spoke
    if (
      updatedRoom.mode === 'coordinator' &&
      input.authorType === 'agent' &&
      this.isLeadAuthor(updatedRoom, agents, input.author)
    ) {
      // Lead speaking resets worker-to-worker ping-pong counter (Multica pattern)
      this.pairHandoffStreaks.delete(updatedRoom.id);
      const parsedTasks = parseCoordinatorTasks(stripCodeForControlTags(input.body));
      if (parsedTasks.length > 0) {
        const createdTaskIds: string[] = [];
        for (const t of parsedTasks) {
          const assignee = t.assigneeName
            ? resolveAgentByNameOrAlias(agents, t.assigneeName).agent
            : null;
          const created = this.store.createTask({
            roomId: updatedRoom.id,
            title: t.title,
            assignedAgentId: assignee?.id ?? null,
            modelRequest: modelRequestLabel(assignee, this.store.getAppSettings().apiDefaults),
            createdBy: input.author,
            worktreeBranch: assignee?.branchName ?? null,
          });
          if (assignee) {
            this.store.updateTask(created.id, { status: 'queued' });
            createdTaskIds.push(created.id);
          }
        }
        if (createdTaskIds.length > 0) {
          const nextMeta = {
            ...message.metadata,
            dispatchedTaskIds: createdTaskIds,
            ...(createdTaskIds.length === 1 ? { dispatchedTaskId: createdTaskIds[0] } : {}),
          };
          this.store.updateMessageMetadata(message.id, nextMeta);
          message.metadata = nextMeta;
        }
        this.emitEvent({
          type: 'task:updated',
          roomId: updatedRoom.id,
          tasks: this.store.listTasks(updatedRoom.id),
        });
      }
    }

    const isProgressMsg = message.metadata?.isProgress === true;
    const isFinalMsg = message.metadata?.isFinal === true;
    const controlTags =
      input.authorType === 'agent' && !isProgressMsg
        ? extractDispatchControlTags(input.body)
        : { isDone: false, isNeedUser: false, isNoAction: false };

    const designatedLead = this.resolveRoomLeadAgent(updatedRoom, agents);
    const isCoordinatorWorker =
      input.authorType === 'agent' &&
      updatedRoom.mode === 'coordinator' &&
      Boolean(designatedLead) &&
      designatedLead!.name.toLowerCase() !== input.author.trim().toLowerCase();
    const isCoordinatorLead =
      input.authorType === 'agent' &&
      updatedRoom.mode === 'coordinator' &&
      Boolean(designatedLead) &&
      designatedLead!.name.toLowerCase() === input.author.trim().toLowerCase();

    if (controlTags.isDone || controlTags.isNeedUser) {
      const isNeedUser = controlTags.isNeedUser;

      if (isNeedUser && isCoordinatorWorker && designatedLead) {
        // In coordinator mode, Workers must NOT bypass Lead to pause the room for the human.
        // Route to Lead immediately if online/managed, or queue silently until Lead reconnects.
        if (!isActiveExternalConsultMessage) {
          const leadOnlineOrManaged =
            designatedLead.provider !== 'mcp_external' ||
            this.isAgentWaiting(updatedRoom.id, designatedLead.name);
          const notice = this.store.createMessage({
            roomId: updatedRoom.id,
            author: 'Ukihashi',
            authorType: 'system',
            body: leadOnlineOrManaged
              ? `${input.author} 需要拍板，已转交主控 @${designatedLead.name} 裁定。`
              : `${input.author} 需要拍板，已留待主控 @${designatedLead.name} 上线后裁定。`,
            mentions: [designatedLead.name],
            metadata: {
              escalatedToLead: true,
              escalationKind: 'need_user',
              requestedBy: input.author,
              leadAgentName: designatedLead.name,
            },
          });
          this.emitEvent({ type: 'message:created', roomId: updatedRoom.id, message: notice });
          if (updatedRoom.status === 'active' && leadOnlineOrManaged) {
            const customInstr = `${this.buildRoleInstructions(
              updatedRoom,
              designatedLead,
              Boolean(designatedLead.isRemote)
            )} 【队员请示拍板】Worker「${input.author}」在 #${message.id} 请求拍板。请由你先审阅并裁定；仅当确实需要人类做产品/审美/取舍拍板时，再由你发起请示。`;
            await this.wakeAgent(updatedRoom, designatedLead, 'message', customInstr);
          }
        }
        return message;
      }

      if (!isNeedUser && isCoordinatorWorker && designatedLead) {
        // In coordinator mode, a Worker's [DONE] only means its own subtask is ready for review —
        // never mark the whole room round completed or block Lead verification.
        const workerAgent = agents.find(
          (a) => a.name.toLowerCase() === input.author.trim().toLowerCase()
        );
        if (workerAgent) {
          this.promoteAgentTasksToReview(updatedRoom.id, workerAgent.id);
        }
        if (controlTags.isNoAction) {
          return message;
        }
      } else {
        if (isNeedUser && updatedRoom.status === 'active') {
          const paused = this.store.updateRoom(updatedRoom.id, { status: 'paused' })!;
          this.emitEvent({ type: 'room:updated', room: paused });
        }
        let closedTaskIds: string[] = [];
        if (!isNeedUser) {
          // Lead (or peer) officially closing the round with [DONE] closes active review/in_progress tasks.
          // Note: keep autoTurnCount intact (only human messages / explicit Continue reset circuit-breaker count).
          closedTaskIds = this.closeActiveTasksOnRoundDone(updatedRoom.id);
        }
        const closedSuffix =
          !isNeedUser && closedTaskIds.length > 0
            ? ` 已自动结单 ${closedTaskIds.length} 项任务。`
            : '';
        const notice = this.store.createMessage({
          roomId: updatedRoom.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: isNeedUser
            ? `${input.author} 请求人类确认，已暂停自动接力。`
            : `${input.author} 标记本轮协作完成 ([DONE])。${closedSuffix}`,
          metadata: isNeedUser
            ? { gateReason: 'need_user', requestedBy: input.author }
            : {
                gateReason: 'done',
                completedBy: input.author,
                ...(closedTaskIds.length > 0 ? { closedTaskIds } : {}),
              },
        });
        this.emitEvent({ type: 'message:created', roomId: updatedRoom.id, message: notice });
        return message;
      }
    }

    if (controlTags.isNoAction) {
      // Silent exit (Multica no_action): do not wake anyone, keep room active
      return message;
    }

    // Lead explicit --final without any new @Worker mention or [TASK: ...] dispatch never wakes Workers
    if (isCoordinatorLead && isFinalMsg && mentions.length === 0) {
      const dispatched = parseCoordinatorTasks(stripCodeForControlTags(input.body));
      if (dispatched.length === 0) {
        return message;
      }
    }

    if (updatedRoom.status !== 'active') {
      return message;
    }

    // maxAutoTurns === 0 means smart/unlimited mode (only stops on [DONE], [NEED_USER], [NO_ACTION], or failure circuit breaker)
    if (
      input.authorType === 'agent' &&
      !isProgressMsg &&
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
      void this.wakeAgent(updatedRoom, target, 'message', customInstr, selection?.agentId === target.id ? selection : undefined);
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

    // Silent progress broadcasts never auto-wake anyone unless an explicit @mention outside code is present
    if (message.metadata?.isProgress === true) {
      const explicitTargets =
        message.mentions.length > 0
          ? activeAgents.filter(
              (a) => notAuthor(a) && message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
            )
          : [];
      return { targets: explicitTargets, escalatedToLead: null, escalationNotice: null };
    }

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
      const recent = this.store.listRecentMessages(roomId, 10).reverse();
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

  private resolveRoomLeadAgent(room: Room, existingAgents?: AgentProfile[]): AgentProfile | null {
    if (room.mode !== 'coordinator') return null;
    const agents = existingAgents ?? this.store.listAgents(room.id);
    if (room.leadAgentId) {
      const byId = agents.find((a) => a.id === room.leadAgentId);
      if (byId) return byId;
    }
    return agents.find((a) => a.role === 'lead') ?? null;
  }

  /**
   * Orca-inspired structured Decision Gate: requires plain-language summary, question, and concrete options
   * with `whatHappens` explanations, then pauses the room for human click-to-decide.
   *
   * In coordinator mode, Workers are prevented from bypassing the designated Lead: their `ukihashi_ask_user`
   * call is automatically routed to `@Lead` (and waits in Lead's unread queue if Lead is offline).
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
  }): {
    message: Message;
    gate: DecisionGatePayload;
    escalatedToLead?: boolean;
    leadAgentName?: string;
    leadOnline?: boolean;
  } {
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

    const designatedLead = this.resolveRoomLeadAgent(room);
    const isWorkerCaller =
      room.mode === 'coordinator' &&
      Boolean(designatedLead) &&
      designatedLead!.name.toLowerCase() !== params.author.trim().toLowerCase();

    if (isWorkerCaller && designatedLead) {
      const leadOnlineOrManaged =
        designatedLead.provider !== 'mcp_external' ||
        this.isAgentWaiting(room.id, designatedLead.name);
      const routedBody = `@${designatedLead.name} 【待主控拍板】\n${fallbackBody}`;
      const message = this.store.createMessage({
        roomId: room.id,
        author: params.author,
        authorType: 'agent',
        body: routedBody,
        mentions: [designatedLead.name],
        metadata: {
          escalatedToLead: true,
          escalationKind: 'decision_request',
          leadAgentName: designatedLead.name,
          roomMode: room.mode,
          asLead: false,
          leadAgentId: designatedLead.id,
          leadAgentNameAtSend: designatedLead.name,
        },
      });
      this.emitEvent({ type: 'message:created', roomId: room.id, message });

      if (room.status === 'active' && leadOnlineOrManaged) {
        const customInstr = `${this.buildRoleInstructions(
          room,
          designatedLead,
          Boolean(designatedLead.isRemote)
        )} 【队员请示拍板】Worker「${params.author}」提交了待拍板问题「${question}」（#${message.id}）。请由你审阅并直接回复裁定；仅当确实需要人类定夺时，再由你调用 ukihashi_ask_user。`;
        void this.wakeAgent(room, designatedLead, 'message', customInstr).catch(() => null);
      }

      return {
        message,
        gate: {
          ...gate,
          status: 'resolved',
          chosenLabel: `已转交主控 @${designatedLead.name}`,
          resolvedAt: new Date().toISOString(),
        },
        escalatedToLead: true,
        leadAgentName: designatedLead.name,
        leadOnline: leadOnlineOrManaged,
      };
    }

    const message = this.store.createMessage({
      roomId: room.id,
      author: params.author,
      authorType: 'agent',
      body: fallbackBody,
      mentions: [],
      metadata: {
        decisionGate: gate,
        roomMode: room.mode,
        ...(room.mode === 'coordinator' && designatedLead
          ? {
              asLead: true,
              leadAgentId: designatedLead.id,
              leadAgentNameAtSend: designatedLead.name,
            }
          : {}),
      },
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
    if (gate.status !== 'pending') throw new Error('这项决策已处理，请刷新后重试。');

    const allRoomAgents = this.store.listAgents(roomId);
    const agents = allRoomAgents.filter((a) => a.status !== 'offline');
    const designatedLead = this.resolveRoomLeadAgent(room, allRoomAgents);
    const lead =
      room.mode === 'coordinator'
        ? (agents.find((a) => a.id === room.leadAgentId) ?? agents.find((a) => a.role === 'lead') ?? null)
        : null;
    const requester =
      agents.find((a) => a.name.toLowerCase() === gate.author.toLowerCase()) ?? lead ?? agents[0] ?? null;
    const targetName = (resolution.kind === 'escalate_lead' ? designatedLead : (lead ?? requester))?.name;
    const mentionPrefix = targetName ? `@${targetName} ` : '';

    let nextGate: DecisionGatePayload;
    let userBody: string;
    let gateContext: string;

    if (resolution.kind === 'escalate_lead') {
      if (!designatedLead) {
        throw new Error('当前房间没有指定主控 Agent，无法转交主控拍板');
      }
      const note = resolution.note?.trim();
      nextGate = {
        ...gate,
        status: 'resolved',
        chosenOptionId: null,
        chosenOptionIds: null,
        chosenLabel: `已转交主控 @${designatedLead.name}`,
        resolutionText: note || `由主控 @${designatedLead.name} 上线后审阅并拍板`,
        resolvedAt: new Date().toISOString(),
      };
      userBody = `${mentionPrefix}请主控审阅并拍板 ${gate.author} 的问题：「${gate.question}」${note ? `\n补充说明：${note}` : ''}`;
      gateContext = `--- DECISION GATE ESCALATED TO LEAD ---\nRequested by: ${gate.author}\nQuestion: ${gate.question}\nSummary: ${gate.summary}${note ? `\nUser Note: ${note}` : ''}\n请由你审阅后直接拍板；仅当确实需要人类定夺时再由你发起 ukihashi_ask_user。\n---`;
    } else if (resolution.kind === 'option') {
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

    const remainingPendingGates = this.store.listPendingDecisionGates(roomId).length > 0;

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

    const target = resolution.kind === 'escalate_lead' ? designatedLead : (lead ?? requester);
    const wokenAgents: string[] = [];
    if (target) {
      const shouldWakeNow =
        resolution.kind !== 'escalate_lead' ||
        target.provider !== 'mcp_external' ||
        this.isAgentWaiting(roomId, target.name);
      if (shouldWakeNow) {
        const customInstr = `${this.buildRoleInstructions(activeRoom, target, Boolean(target.isRemote))}\n\n${gateContext}`;
        await this.wakeAgent(activeRoom, target, 'manual', customInstr);
        wokenAgents.push(target.name);
      }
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
  }): Promise<{ message: Message; deliverable: DeliverablePayload; updatedTaskIds: string[] }> {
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
    const submitter = this.store.findAgentByName(room.id, params.author);
    const updatedTaskIds =
      submitter && !isFromLead ? this.promoteAgentTasksToReview(room.id, submitter.id) : [];
    const hadDirectConsultWaiter = this.consultReplyWaiters.has(
      this.waiterKey(room.id, params.author)
    );

    const message = await this.postMessageAndDispatch({
      roomId: room.id,
      author: params.author,
      authorType: 'agent',
      body: lines.join('\n'),
      attachmentPaths: artifacts,
      metadata: {
        deliverable,
        ...(updatedTaskIds.length > 0 ? { reviewTaskIds: updatedTaskIds } : {}),
      },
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

    return { message, deliverable, updatedTaskIds };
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

    if (room.status === 'stopped') throw new Error('房间已急停，不能更新计划。');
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
      const recent = this.store.listRecentMessages(room.id, 50);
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

  // An ordinary reply to a user who addressed only this worker is already
  // delivered in the member tab. Explicit requests and handoffs still route.
  private isDirectWorkerReply(room: Room, message: Message): boolean {
    if (room.mode !== 'coordinator' || message.authorType !== 'agent' ||
        !message.replyTo || message.mentions.length || message.metadata?.deliverable) return false;
    const tags = extractDispatchControlTags(message.body);
    if (tags.isDone || tags.isNeedUser) return false;
    const parent = this.store.getMessage(message.replyTo);
    return parent?.roomId === room.id && parent.authorType === 'user' &&
      !parent.metadata?.dispatchedTaskId && parent.mentions.length === 1 &&
      parent.mentions[0].toLowerCase() === message.author.toLowerCase();
  }

  resolveWakeTargets(room: Room, agents: AgentProfile[], message: Message): AgentProfile[] {
    const activeAgents = agents.filter((a) => a.status !== 'offline');
    if (activeAgents.length === 0) return [];

    const notAuthor = (a: AgentProfile) => a.name.toLowerCase() !== message.author.toLowerCase();

    // Progress updates are silent unless they explicitly @mention another agent
    if (message.metadata?.isProgress === true) {
      if (message.mentions.length === 0) return [];
      return activeAgents.filter(
        (a) => notAuthor(a) && message.mentions.some((m) => m.toLowerCase() === a.name.toLowerCase())
      );
    }

    if (room.mode === 'coordinator') {
      const configuredLead =
        agents.find((a) => a.id === room.leadAgentId) ??
        agents.find((a) => a.role === 'lead') ??
        null;
      const lead = configuredLead
        ? configuredLead.status !== 'offline'
          ? configuredLead
          : null
        : (activeAgents[0] ?? null);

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
        const tasks = parseCoordinatorTasks(stripCodeForControlTags(message.body));
        const taskTargetIds = new Set(
          tasks
            .map((t) =>
              t.assigneeName ? resolveAgentByNameOrAlias(activeAgents, t.assigneeName).agent?.id : null
            )
            .filter((id): id is string => Boolean(id))
        );
        const taskTargets = activeAgents.filter((a) => notAuthor(a) && taskTargetIds.has(a.id));
        return taskTargets;
      }

      if (this.isDirectWorkerReply(room, message)) return [];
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
      const tids = m.metadata?.dispatchedTaskIds;
      if (Array.isArray(tids)) {
        for (const item of tids) {
          if (typeof item === 'string' && item.trim()) {
            ids.add(item.trim());
          }
        }
      }
    }
    return Array.from(ids);
  }

  private resolveAttributedTaskId(
    room: Room,
    agent: AgentProfile,
    messages: Message[]
  ): string | null {
    // 1. Explicit task link in incoming messages (newest first)
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const meta = messages[i]?.metadata ?? {};
      if (typeof meta.dispatchedTaskId === 'string' && meta.dispatchedTaskId.trim()) {
        return meta.dispatchedTaskId.trim();
      }
      if (typeof meta.taskId === 'string' && meta.taskId.trim()) {
        return meta.taskId.trim();
      }
      if (Array.isArray(meta.dispatchedTaskIds) && meta.dispatchedTaskIds.length > 0) {
        const last = meta.dispatchedTaskIds[meta.dispatchedTaskIds.length - 1];
        if (typeof last === 'string' && last.trim()) return last.trim();
      }
    }
    const tasks = this.store.listTasks(room.id);
    const sortByRecent = (list: TaskItem[]) =>
      [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // 2. Active task assigned directly to this agent
    const ownActive = sortByRecent(
      tasks.filter(
        (t) =>
          t.assignedAgentId === agent.id &&
          (t.status === 'in_progress' || t.status === 'queued' || t.status === 'review')
      )
    );
    const ownInProgress = ownActive.find((t) => t.status === 'in_progress');
    if (ownInProgress) return ownInProgress.id;
    const ownQueued = ownActive.find((t) => t.status === 'queued');
    if (ownQueued) return ownQueued.id;
    const ownReview = ownActive.find((t) => t.status === 'review');
    if (ownReview) return ownReview.id;
    // 3. Coordinator Lead reviewing/verifying an active room task
    if (room.mode === 'coordinator' && (room.leadAgentId === agent.id || agent.role === 'lead')) {
      const roomReview = sortByRecent(tasks.filter((t) => t.status === 'review'))[0];
      if (roomReview) return roomReview.id;
      const roomRunning = sortByRecent(tasks.filter((t) => t.status === 'in_progress'))[0];
      if (roomRunning) return roomRunning.id;
    }
    return null;
  }

  private recordTurnUsageAndEmit(params: {
    roomId: string;
    taskId: string | null;
    agent: AgentProfile;
    model: string;
    usage: TokenUsageMetrics | null;
    durationMs: number;
    source: UsageSource;
    messageId: number | null;
  }): void {
    if (this.store.isClosed()) return;
    const {
      roomId,
      taskId,
      agent,
      model,
      usage,
      durationMs,
      source,
      messageId,
    } = params;
    if (!hasNonZeroUsage(usage)) {
      return;
    }
    const costUsd = estimateUsageCostUsd(model, usage!);
    this.store.recordUsage({
      roomId,
      taskId,
      agentId: agent.id,
      agentName: agent.name,
      provider: agent.provider,
      model,
      inputTokens: usage!.inputTokens,
      outputTokens: usage!.outputTokens,
      cachedInputTokens: usage!.cachedInputTokens,
      cacheWriteTokens: usage!.cacheWriteTokens,
      reasoningTokens: usage!.reasoningTokens,
      totalTokens: usage!.totalTokens,
      costUsd,
      durationMs,
      source,
      messageId,
    });
    this.emitEvent({
      type: 'usage:updated',
      roomId,
      usage: this.store.getRoomUsageSummary(roomId),
    });
  }

  private closeActiveTasksOnRoundDone(roomId: string): string[] {
    const activeTasks = this.store
      .listTasks(roomId)
      .filter((t) => t.status === 'review' || t.status === 'in_progress');
    if (activeTasks.length === 0) return [];
    const closedIds: string[] = [];
    for (const task of activeTasks) {
      const updated = this.store.updateTask(task.id, { status: 'done' });
      if (updated) closedIds.push(updated.id);
    }
    if (closedIds.length > 0) {
      this.emitEvent({
        type: 'task:updated',
        roomId,
        tasks: this.store.listTasks(roomId),
      });
    }
    return closedIds;
  }

  private promoteAgentTasksToReview(roomId: string, agentId: string): string[] {
    const roomTasks = this.store.listTasks(roomId);
    const inProgress = roomTasks.filter(
      (t) => t.assignedAgentId === agentId && t.status === 'in_progress'
    );
    const targets =
      inProgress.length > 0
        ? inProgress
        : roomTasks.filter((t) => t.assignedAgentId === agentId && t.status === 'queued');
    if (targets.length === 0) return [];
    const updatedIds: string[] = [];
    for (const task of targets) {
      const updated = this.store.updateTask(task.id, { status: 'review' });
      if (updated) updatedIds.push(updated.id);
    }
    if (updatedIds.length > 0) {
      this.emitEvent({
        type: 'task:updated',
        roomId,
        tasks: this.store.listTasks(roomId),
      });
    }
    return updatedIds;
  }

  /**
   * Multica-inspired honest claim transition: promote ONLY the explicitly matched 'queued'
   * tasks (by `taskIds`) assigned to `agentId` to 'in_progress' — never blindly promote
   * unrelated queued tasks when the agent replies to an older discussion!
   */
  claimQueuedTasksForAgent(roomId: string, agentId: string, taskIds: string[]): number {
    return this.claimQueuedTasks(roomId, agentId, taskIds).length;
  }

  private claimQueuedTasks(roomId: string, agentId: string, taskIds: string[]): TaskItem[] {
    if (!taskIds || taskIds.length === 0) return [];
    const room = this.store.getRoom(roomId);
    if (!room || room.status === 'stopped') return [];
    const allowed = new Set(taskIds);
    const queued = this.store
      .listTasks(roomId)
      .filter((t) => t.status === 'queued' && t.assignedAgentId === agentId && allowed.has(t.id));
    if (queued.length === 0) return [];
    const claimed = queued.map(task => this.store.updateTask(task.id, { status: 'in_progress' })!);
    this.emitEvent({
      type: 'task:updated',
      roomId,
      tasks: this.store.listTasks(roomId),
    });
    return claimed;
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
    agentId: string,
    options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
  ): Promise<{ task: TaskItem; woken: boolean; message: Message; tasks: TaskItem[] }> {
    const room = this.store.getRoom(roomId);
    if (!room) throw new Error(`找不到房间: ${roomId}`);
    if (room.status === 'stopped') throw new Error('房间已急停，不能派发任务。');
    let agent = this.store.getAgent(agentId);
    if (!agent || agent.roomId !== roomId) throw new Error('找不到目标成员');
    const existing = this.store.listTasks(roomId).find((t) => t.id === taskId);
    if (!existing) throw new Error('找不到目标任务');

    let boundWorktreeId = existing.worktreeId ?? null;
    let boundBranch = existing.worktreeBranch ?? null;
    let boundBaseBranch = options?.baseBranch?.trim() || existing.baseBranch || null;

    if (agent.existingSession && (boundWorktreeId || options?.worktreeId || options?.isolatedWorktree)) {
      throw new Error('已有会话保留原工作区，不能接管隔离分支。请派发不绑定分支的任务。');
    }
    if (room.repoPath && !agent.isRemote && !agent.existingSession) {
      const requestedWtId = options?.worktreeId?.trim() || boundWorktreeId;
      if (requestedWtId) {
        const rec = this.store.getWorktree(requestedWtId);
        if (rec && rec.roomId === room.id && rec.status !== 'archived') {
          this.worktreeManager.getTransferableOwners(rec, agent.id);
          boundWorktreeId = rec.id;
          boundBranch = rec.branchName;
          boundBaseBranch = rec.baseBranch;
          if (
            agent.provider === 'mcp_external' && agent.activeWorktreeId !== rec.id &&
            agent.status !== 'working' &&
            agent.status !== 'thinking'
          ) {
            const switched = await this.worktreeManager.switchAgentWorktree(room, agent.id, rec.id);
            agent = switched.agent;
          }
        } else {
          throw new Error('任务绑定的工作树不可用，请重新选择分支');
        }
      } else if (options?.isolatedWorktree) {
        const created = await this.worktreeManager.createWorktree(room, {
          agentId: agent.id,
          taskId: existing.id,
          baseBranch: boundBaseBranch || room.baseBranch,
          label: existing.title,
          activate: false,
        });
        boundWorktreeId = created.id;
        boundBranch = created.branchName;
        boundBaseBranch = created.baseBranch;
        agent = this.store.getAgent(agent.id) ?? agent;
      }
    }

    if (this.store.getRoom(roomId)?.status === 'stopped') throw new Error('房间已急停，不能派发任务。');
    const apiDefaults = this.store.getAppSettings().apiDefaults;
    const wtPatch = {
      worktreeId: boundWorktreeId,
      worktreeBranch: boundBranch ?? agent.branchName ?? null,
      baseBranch: boundBaseBranch,
    };
    if (existing.status === 'todo' || existing.status === 'blocked' || existing.status === 'queued') {
      this.store.updateTask(taskId, {
        status: 'queued',
        modelRequest: modelRequestLabel(agent, apiDefaults),
        modelActual: '',
        assignedAgentId: agent.id,
        ...wtPatch,
      });
    } else {
      this.store.updateTask(taskId, {
        ...(existing.assignedAgentId !== agent.id
          ? {
              assignedAgentId: agent.id,
              modelRequest: modelRequestLabel(agent, apiDefaults),
              modelActual: '',
            }
          : {}),
        ...wtPatch,
      });
    }
    this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });

    const detail = existing.description?.trim() ? `\n\n${existing.description.trim()}` : '';
    const branchHint =
      boundWorktreeId && boundBranch
        ? `\n\n隔离分支：\`${boundBranch}\`（基于 \`${boundBaseBranch || room.baseBranch}\`）`
        : '';
    const body = `@${agent.name} 请认领并推进任务「${existing.title}」${detail}${branchHint}\n\n完成后请通过 \`ukihashi_update_task\` 将任务状态更新为 \`review\` 或 \`done\`。`;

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
    const currentRoom = this.store.getRoom(roomId);
    if (currentRoom && currentRoom.status !== 'stopped') {
      let activeRoom = currentRoom;
      if (currentRoom.status === 'paused') {
        activeRoom = this.store.updateRoom(room.id, { status: 'active', autoTurnCount: 0 })!;
        this.emitEvent({ type: 'room:updated', room: activeRoom });
      }
      woken = await this.wakeAgent(activeRoom, agent, 'message');
      // Each delivery path claims only the tasks actually included in its turn.
    }

    const tasks = this.store.listTasks(roomId);
    const task = tasks.find((t) => t.id === taskId) ?? existing;
    return { task, woken: woken && task.status !== 'queued', message, tasks };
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
    customInstructions?: string,
    selection?: ModelSelection
  ): Promise<boolean> {
    const owner = agent.provider === 'mcp_external' ? this.store.memberDigest(agent.id) : null;
    const cancelled = () => this.isShuttingDown() || this.store.getRoom(room.id)?.status === 'stopped' ||
      (agent.provider === 'mcp_external' && (this.store.getAgent(agent.id)?.memberBinding === 'disconnected' ||
        this.store.memberDigest(agent.id) !== owner));
    if (agent.roomId !== room.id || cancelled()) return false;
    // Never trigger a Stop hook, launch a process or enqueue a manual wake
    // in a running GUI conversation. Messages stay unread until it opts in.
    if (agent.existingSession && !this.isAgentWaiting(room.id, agent.name)) return false;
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
    const wtFailKey = this.procKey(room.id, currentAgent.id);
    if (
      room.repoPath &&
      room.autoWorktree &&
      !currentAgent.isRemote &&
      !currentAgent.existingSession &&
      (!currentAgent.worktreePath || !fs.existsSync(currentAgent.worktreePath))
    ) {
      const repoCheck = await this.worktreeManager.validateGitRepo(room.repoPath);
      if (cancelled()) return false;
      if (repoCheck.valid) {
        try {
          currentAgent = await this.worktreeManager.ensureWorktree(room, currentAgent);
          if (cancelled()) return false;
          const worktrees = await this.worktreeManager.inspectRoomWorktrees(
            room,
            this.store.listAgents(room.id)
          );
          if (cancelled()) return false;
          this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
          if (this.worktreeFailedKeys.delete(wtFailKey)) {
            const recovered = this.store.createMessage({
              roomId: room.id,
              author: 'Ukihashi',
              authorType: 'system',
              body: `已为 ${currentAgent.name} 恢复隔离 Git Worktree（分支 ${currentAgent.branchName ?? 'unknown'}，目录 ${currentAgent.worktreePath ?? ''}）。`,
              metadata: {
                noticeType: 'worktree_recovered',
                agentId: currentAgent.id,
                agentName: currentAgent.name,
                worktreePath: currentAgent.worktreePath,
                branchName: currentAgent.branchName,
              },
            });
            this.emitEvent({ type: 'message:created', roomId: room.id, message: recovered });
          }
        } catch (err) {
          if (cancelled()) return false;
          const errMsg =
            err instanceof Error && err.message.trim()
              ? err.message
              : String(err || '未知错误');
          const isExternal = currentAgent.provider === 'mcp_external';
          if (!this.worktreeFailedKeys.has(wtFailKey)) {
            this.worktreeFailedKeys.add(wtFailKey);
            const notice = this.store.createMessage({
              roomId: room.id,
              author: 'Ukihashi',
              authorType: 'system',
              body: isExternal
                ? `为 ${agent.name} 准备隔离 Git Worktree 失败（${errMsg}）；外部窗口将继续沿用主仓库目录运行（待仓库具备初始 commit 或修复 Git 状态后将自动恢复隔离）。`
                : `为 ${agent.name} 准备隔离 Git Worktree 失败，已中止运行以保护主工作区：${errMsg}`,
              metadata: {
                noticeType: 'worktree_failed',
                agentId: currentAgent.id,
                agentName: currentAgent.name,
                aborted: !isExternal,
              },
            });
            this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
          }
          if (!isExternal) {
            return false;
          }
        }
      }
    }

    const key = this.waiterKey(room.id, currentAgent.name);
    const entry = this.waiters.get(key);
    if (entry) {
      const batch = this.dispatchBatch(room, currentAgent, this.store.listMessages(room.id, currentAgent.lastReadMessageId));
      currentAgent = await this.selectDispatchWorktree(room, currentAgent, batch.worktreeId, true);
      if (cancelled() || this.waiters.get(key) !== entry) return false;
      // Keep the waiter cancellable until handoff completes. A replaced conversation
      // must never advance the cursor or claim a task while another one takes over.
      const isRemote = Boolean(currentAgent.isRemote);
      const handoff = await this.consumePendingHandoffForAgent(room, currentAgent, {
        isRemote,
        skipLeadSwitch: Boolean(customInstructions),
      });
      if (cancelled() || this.waiters.get(key) !== entry) return false;
      this.pendingManualWakes.delete(this.procKey(room.id, currentAgent.id));
      this.clearWaiterGraceTimers(room.id, currentAgent.id, currentAgent.name);
      clearTimeout(entry.timer);
      this.waiters.delete(key);
      this.keepaliveTracker.reset(room.id, currentAgent.id);

      const rawUnread = batch.messages;
      const maxId = batch.throughId;
      const unread = rawUnread.filter((m) => !this.isSelfAuthoredMessage(currentAgent, m));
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

      const claimed = this.claimQueuedTasks(room.id, updated.id, this.extractDispatchedTaskIds(rawUnread));
      const baseInstr =
        customInstructions ?? this.buildRoleInstructions(room, updated, isRemote);
      const mergedInstr = handoff.prelude
        ? `${baseInstr}\n\n[自动上下文交接（请先据此接续，勿重复已完成步骤）]\n${handoff.prelude}`
        : customInstructions;
      entry.resolve(
        this.formatWaiterPayload(room, updated, isRemote, {
          woken: true,
          reason,
          unreadMessages: batch.brief ?? unread,
          instructions: mergedInstr,
          handoffPacks: handoff.packs,
          delivery: { previousCursor: currentAgent.lastReadMessageId, claimed },
        })
      );
      return true;
    }

    if (currentAgent.provider === 'mcp_external') {
      if (currentAgent.existingSession) return false;
      if (!this.externalWakeQueuedHandler && customInstructions) {
        if (reason === 'manual') {
          this.pendingManualWakes.set(this.procKey(room.id, currentAgent.id), {
            instructions: customInstructions,
            queuedAt: Date.now(),
          });
        }
        return false;
      }
      const batch = this.dispatchBatch(room, currentAgent, this.store.listMessages(room.id, currentAgent.lastReadMessageId));
      const rawUnread = batch.messages;
      const unread = rawUnread.filter((m) => !this.isSelfAuthoredMessage(currentAgent, m));
      const latest = unread[unread.length - 1] ?? rawUnread[rawUnread.length - 1];
      const maxId = batch.throughId;
      let deliveredToHookWaiter = false;
      if (this.externalWakeQueuedHandler) {
        const hasLiveHookWaiter = Boolean(
          this.externalHookWaiterChecker?.(room.id, currentAgent.id)
        );
        if (batch.worktreeId && batch.worktreeId !== currentAgent.activeWorktreeId) {
          if (!hasLiveHookWaiter && ['working', 'thinking', 'waiting_approval'].includes(currentAgent.status)) return false;
          currentAgent = await this.selectDispatchWorktree(room, currentAgent, batch.worktreeId, hasLiveHookWaiter);
        }
        const hookHandoff = hasLiveHookWaiter
          ? await this.consumePendingHandoffForAgent(room, currentAgent, {
              isRemote: Boolean(currentAgent.isRemote),
              skipLeadSwitch: Boolean(customInstructions),
            })
          : null;
        if (cancelled()) return false;
        const handoffPrefix = hookHandoff?.compactHint
          ? `${hookHandoff.compactHint}${hookHandoff.packs[0] ? `（可调 ukihashi_handoff(action: "get", handoffId: "${hookHandoff.packs[0].id}") 获取完整交接包）` : ''}\n\n`
          : '';
        const promptBody = customInstructions
          ? `[Ukihashi 房间「${room.name}」] ${handoffPrefix}${customInstructions}\n\n请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看最新上下文并用 ukihashi_post_message 回复。`
          : latest
            ? `[Ukihashi 房间「${room.name}」] ${handoffPrefix}收到来自 ${latest.author} 的新消息：${latest.body.slice(0, 600)}\n\n请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看完整上下文并用 ukihashi_post_message 回复。`
            : `[Ukihashi 房间「${room.name}」] ${handoffPrefix}收到唤醒信号，请调用 ukihashi_read_messages(roomId: "${room.id}", agentName: "${currentAgent.name}") 查看上下文并回复。`;

        deliveredToHookWaiter = Boolean(
          this.externalWakeQueuedHandler({
            room,
            agent: currentAgent,
            latestMessageId: maxId,
            prompt: promptBody,
          })
        );
      }

      if (deliveredToHookWaiter) {
        this.pendingManualWakes.delete(this.procKey(room.id, currentAgent.id));
        this.clearWaiterGraceTimers(room.id, currentAgent.id, currentAgent.name);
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
        this.claimQueuedTasksForAgent(room.id, currentAgent.id, this.extractDispatchedTaskIds(rawUnread));
        return true;
      }

      if (reason === 'manual') {
        this.pendingManualWakes.set(this.procKey(room.id, currentAgent.id), {
          instructions: customInstructions,
          queuedAt: Date.now(),
        });
      }

      if (!customInstructions) {
        // Never emit false "尚未挂起监听" alerts while the target agent is actively working/thinking,
        // or when triggered by a silent progress update.
        const freshTarget = this.store.getAgent(currentAgent.id) ?? currentAgent;
        const isActivelyBusy =
          freshTarget.status === 'working' ||
          freshTarget.status === 'thinking' ||
          freshTarget.status === 'waiting_approval';
        if (isActivelyBusy || latest?.metadata?.isProgress === true) {
          return false;
        }
        const dispatchedTaskId =
          typeof latest?.metadata?.dispatchedTaskId === 'string'
            ? latest.metadata.dispatchedTaskId
            : undefined;
        if (this.silentGraceTimers.has(key) || this.statusIdleGraceTimers.has(key)) {
          // Listener is mid-reconnect between poll chunks; defer the offline notice until grace expires
          // so normal poll boundaries never emit false "尚未挂起监听" notices.
          this.pendingOfflineWakeByWaiterKey.set(key, {
            roomId: room.id,
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            dispatchedTaskId,
          });
          return false;
        }
        const notice = this.store.createMessage({
          roomId: room.id,
          author: 'Ukihashi',
          authorType: 'system',
          body: `@${currentAgent.name} 尚未挂起监听`,
          metadata: {
            noticeType: 'agent_offline',
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            dispatchedTaskId,
          },
        });
        this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
      }
      return false;
    }

    if (selection) {
      currentAgent = { ...currentAgent, model: selection.model, effort: selection.effort };
    }
    const alreadyRunning = this.consultAgentLocks.has(this.procKey(room.id, currentAgent.id));
    await this.runManagedAgentTurn(room, currentAgent);
    return !alreadyRunning;
  }

  private dispatchBatch(room: Room, agent: AgentProfile, history: Message[]) {
    const tasks = new Map(this.store.listTasks(room.id).map(task => [task.id, task]));
    const messages: Message[] = [];
    const recentMessages: Message[] = [];
    let throughId = agent.lastReadMessageId;
    let worktreeId: string | null | undefined;
    let hasMore = false;
    for (const message of history) {
      const { dispatchedTaskId, targetAgentId } = message.metadata;
      const unread = message.id > agent.lastReadMessageId;
      if (typeof dispatchedTaskId === 'string' && targetAgentId) {
        const task = tasks.get(dispatchedTaskId);
        if (!task || task.assignedAgentId !== targetAgentId) {
          if (unread) throughId = message.id;
          continue;
        }
        if (unread && targetAgentId === agent.id) {
          const next = task.worktreeId ?? agent.activeWorktreeId ?? null;
          if (worktreeId !== undefined && worktreeId !== next) {
            hasMore = true;
            break;
          }
          worktreeId = next;
        }
      }
      recentMessages.push(message);
      if (unread) {
        throughId = message.id;
        messages.push(message);
      }
    }
    // Keep the delivery cursor and task claiming independent from prompt scoping.
    const assigned = new Set<number>();
    const taskIds = new Set<string>();
    const ownTaskIds = (m: Message) => this.extractDispatchedTaskIds([m])
      .filter(id => tasks.get(id)?.assignedAgentId === agent.id);
    if (room.mode === 'coordinator' && !isCoordinatorLead(room, agent)) {
      for (const message of messages) {
        for (const id of ownTaskIds(message)) {
          assigned.add(message.id);
          taskIds.add(id);
        }
      }
    }
    const brief = assigned.size ? workerBrief(agent, messages, recentMessages, assigned) : null;
    // A worktree switch restores that branch's session separately. Only split
    // an existing managed session when the assignment on this branch changes.
    let freshTask = false;
    if (brief && agent.sessionId && (!worktreeId || worktreeId === agent.activeWorktreeId)) {
      for (let i = recentMessages.length - 1; i >= 0; i--) {
        const prior = recentMessages[i];
        if (prior.id > agent.lastReadMessageId) continue;
        const ids = ownTaskIds(prior);
        if (!ids.length) continue;
        freshTask = !ids.some(id => taskIds.has(id));
        break;
      }
    }
    const assignedTaskId = Array.from(taskIds).at(-1);
    return { worktreeId, throughId, messages, recentMessages, hasMore, brief, freshTask, assignedTaskId };
  }

  private async selectDispatchWorktree(room: Room, agent: AgentProfile, id?: string | null, externalWaitBoundary = false): Promise<AgentProfile> {
    if (!id || agent.isRemote || agent.existingSession) return agent;
    const record = this.store.getWorktree(id);
    if (!record || !await this.worktreeManager.isTaskWorktreeReady(room, record)) {
      throw new Error('任务工作树或实际分支与绑定不一致，请检查后重新派发');
    }
    if (agent.activeWorktreeId === id && record.agentId === agent.id && agent.worktreePath === record.worktreePath) return agent;
    const switched = await this.worktreeManager.switchAgentWorktree(room, agent.id, id, externalWaitBoundary);
    return { ...switched.agent, model: agent.model, effort: agent.effort };
  }

  private resumePendingTurn(key: string): void {
    const [roomId, agentId] = key.split(':');
    if (!this.pendingReruns.delete(key) || this.isShuttingDown()) return;
    const room = this.store.getRoom(roomId);
    const agent = this.store.getAgent(agentId);
    if (room?.status === 'active' && agent) void this.runManagedAgentTurn(room, agent);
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
        // Delegations and worker results must go through the scoped batch path.
        const needsBatch = freshUnread.some(m =>
          (room.mode === 'coordinator' && (this.extractDispatchedTaskIds([m]).length ||
            (isCoordinatorLead(room, agent) && isWorkerReport(m, agent)))) ||
          (m.metadata?.dispatchedTaskId && m.metadata.targetAgentId === agent.id));
        if (steerMessages.length > 0 && !needsBatch) {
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
    if (this.consultAgentLocks.has(lockKey)) {
      this.pendingReruns.add(lockKey);
      return;
    }
    return this.runPerAgentSerialized(lockKey, () => this.executeManagedTurn(room, agent));
  }

  private saveInterruptedEdits(room: Room, agent: AgentProfile, changes?: TurnChanges) {
    if (!changes || this.store.isClosed() || !this.store.getRoom(room.id)) return;
    const record = changes.finish();
    if (!record) return;
    const message = this.store.createMessage({
      roomId: room.id, author: agent.name, authorType: 'agent', body: '',
      metadata: { interrupted: true },
    }, record);
    this.emitEvent({ type: 'message:created', roomId: room.id, message });
  }

  private async executeManagedTurn(room: Room, agent: AgentProfile): Promise<void> {
    if (this.isShuttingDown() || this.store.getRoom(room.id)?.status !== 'active') return;
    const fresh = this.store.getAgent(agent.id);
    if (!fresh) return;
    agent = { ...fresh, model: agent.model, effort: agent.effort };
    const lockKey = this.procKey(room.id, agent.id);
    this.runningAgents.add(lockKey);
    const ac = new AbortController();
    this.activeAbortControllers.set(lockKey, ac);

    let changes: TurnChanges | undefined;
    try {
      const history = this.store.getTurnHistoryMessages(room.id, agent.lastReadMessageId, 60);
      const batch = this.dispatchBatch(room, agent, history);
      const { throughId: initialCursor, recentMessages } = batch;
      if (!batch.messages.length && initialCursor > agent.lastReadMessageId) {
        this.store.updateAgent(agent.id, { lastReadMessageId: initialCursor });
        return;
      }
      const unreadMessages = batch.messages.filter(m => !this.isSelfAuthoredMessage(agent, m));
      const handoff = await this.consumePendingHandoffForAgent(room, agent, { isRemote: false });
      const turnAgent = await this.selectDispatchWorktree(room, handoff.agent, batch.worktreeId);
      if (ac.signal.aborted || this.isShuttingDown() || this.store.getRoom(room.id)?.status !== 'active') return;
      const boundAgent = this.store.getAgent(agent.id);
      if (!boundAgent || boundAgent.activeWorktreeId !== turnAgent.activeWorktreeId ||
          boundAgent.worktreePath !== turnAgent.worktreePath) {
        throw new Error('任务工作目录已变更，请重新派发');
      }
      if (batch.hasMore) this.pendingReruns.add(lockKey);
      this.claimQueuedTasksForAgent(room.id, agent.id, this.extractDispatchedTaskIds(batch.messages));
      this.store.updateAgent(agent.id, { status: 'thinking' });
      this.emitEvent({ type: 'agent:status', roomId: room.id, agentId: agent.id, status: 'thinking' });
      this.deliveredUpToId.set(lockKey, initialCursor);
      const allAgents = this.store.listAgents(room.id);
      const worktreePath =
        this.resolveScopedWorkDir(room, turnAgent, false, { ensureScratch: true }) ?? os.tmpdir();

      const appSettings = this.store.getAppSettings();
      const turnStartedAt = Date.now();
      const effectiveUnread = batch.brief ?? (unreadMessages.length > 0 ? unreadMessages : recentMessages.slice(-1));
      let attributedTaskId = batch.assignedTaskId ?? this.resolveAttributedTaskId(room, turnAgent, effectiveUnread);
      let capturedUsage: TokenUsageMetrics | null = null;
      let streamed = '';
      let requestLabel = modelRequestLabel(agent, appSettings.apiDefaults);
      let actualLabel = '';
      const syncActiveTaskModel = (patch: { modelRequest?: string; modelActual?: string }) => {
        if (this.store.isClosed()) return;
        const activeTasks = this.store
          .listTasks(room.id)
          .filter(
            (t) =>
              t.assignedAgentId === agent.id &&
              (t.status === 'in_progress' || t.status === 'queued')
          );
        if (activeTasks.length === 0) return;
        let changed = false;
        for (const task of activeTasks) {
          const nextReq = patch.modelRequest !== undefined ? patch.modelRequest : task.modelRequest;
          const nextAct = patch.modelActual !== undefined ? patch.modelActual : task.modelActual;
          if (nextReq !== task.modelRequest || nextAct !== task.modelActual) {
            this.store.updateTask(task.id, {
              modelRequest: nextReq ?? '',
              modelActual: nextAct ?? '',
            });
            changed = true;
          }
        }
        if (changed) {
          this.emitEvent({
            type: 'task:updated',
            roomId: room.id,
            tasks: this.store.listTasks(room.id),
          });
        }
      };
      if (requestLabel) {
        syncActiveTaskModel({ modelRequest: requestLabel, modelActual: '' });
      }
      changes = worktreePath === os.tmpdir() ? undefined : new TurnChanges(worktreePath, agent.id);
      const reply = await runAgentAdapter({
        changes,
        onModelRequest: (selection) => {
          requestLabel = modelRequestLabel({ ...agent, ...selection }, appSettings.apiDefaults);
          if (requestLabel) syncActiveTaskModel({ modelRequest: requestLabel });
        },
        onModelActual: (actual) => {
          actualLabel = modelRequestLabel({ ...agent, ...actual }, appSettings.apiDefaults);
          if (actualLabel) syncActiveTaskModel({ modelActual: actualLabel });
        },
        onUsage: (u) => {
          capturedUsage = u;
        },
        room,
        agent: batch.freshTask && !handoff.prelude ? { ...turnAgent, sessionId: null } : turnAgent,
        allAgents,
        unreadMessages: effectiveUnread,
        recentMessages: batch.brief ? [] : recentMessages,
        handoffPrelude: handoff.prelude || undefined,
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
          this.queueAgentStreamChunk(room.id, agent.id, agent.name, chunk);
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

      this.finishAgentStream(room.id, agent.id, agent.name);

      if (this.store.isClosed()) return;

      const edits = changes?.finish();
      changes = undefined;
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

      if (!attributedTaskId) {
        attributedTaskId = this.resolveAttributedTaskId(room, turnAgent, effectiveUnread);
      }

      let postedMessageId: number | null = null;
      if (finalBody || edits) {
        const lastInput = effectiveUnread.at(-1);
        const direct = room.mode === 'coordinator' && !this.isLeadAuthor(room, allAgents, agent.name) &&
          lastInput?.authorType === 'user' && lastInput.mentions.length === 1 &&
          lastInput.mentions[0].toLowerCase() === agent.name.toLowerCase() && !lastInput.metadata?.dispatchedTaskId;
        const posted = await this.postMessageAndDispatch({
          roomId: room.id,
          author: agent.name,
          authorType: 'agent',
          replyTo: direct ? lastInput.id : null,
          body: finalBody,
          metadata: {
            ...(requestLabel ? { modelRequest: requestLabel } : {}),
            ...(actualLabel ? { modelActual: actualLabel } : {}),
            ...(attributedTaskId ? { taskId: attributedTaskId } : {}),
            ...(capturedUsage ? { tokenUsage: capturedUsage } : {}),
          },
        }, edits);
        postedMessageId = posted.id;
      }

      this.recordTurnUsageAndEmit({
        roomId: room.id,
        taskId: attributedTaskId,
        agent: turnAgent,
        model: actualLabel || requestLabel || turnAgent.model || '',
        usage: capturedUsage,
        durationMs: Math.max(0, Date.now() - turnStartedAt),
        source: 'adapter',
        messageId: postedMessageId,
      });
    } catch (err) {
      this.saveInterruptedEdits(room, agent, changes);
      if (this.store.isClosed()) return;
      this.finishAgentStream(room.id, agent.id, agent.name);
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
    }
  }

  private readonly deliveries = new Map<string, {
    payload: WeakRef<WaiterPayload>;
    owner: string | null;
    previousCursor: number;
    claimed: Pick<TaskItem, 'id' | 'updatedAt'>[];
  }>();

  rollbackDelivery(roomId: string, agentName: string, payload: WaiterPayload): void {
    if (this.store.isClosed() || !payload.woken) return;
    const agent = this.store.findAgentByName(roomId, agentName);
    if (!agent) return;
    const batch = this.deliveries.get(agent.id);
    if (!batch || batch.payload.deref() !== payload) return;
    this.deliveries.delete(agent.id);
    if (this.store.memberDigest(agent.id) !== batch.owner ||
        agent.lastReadMessageId !== payload.agent.lastReadMessageId ||
        agent.status !== 'working' || this.store.getRoom(roomId)?.status === 'stopped') return;

    let changed = false;
    for (const claim of batch.claimed) {
      const task = this.store.getTask(claim.id);
      if (task?.roomId === roomId && task.assignedAgentId === agent.id &&
          task.status === 'in_progress' && task.updatedAt === claim.updatedAt) {
        this.store.updateTask(task.id, { status: 'queued' });
        changed = true;
      }
    }
    this.store.updateAgent(agent.id, { lastReadMessageId: batch.previousCursor, status: 'idle' });
    if (changed) this.emitEvent({ type: 'task:updated', roomId, tasks: this.store.listTasks(roomId) });
    this.emitEvent({ type: 'agent:status', roomId, agentId: agent.id, status: 'idle' });
  }

  private isSelfAuthoredMessage(agent: AgentProfile, msg: Message): boolean {
    return (
      msg.authorType === 'agent' &&
      msg.author.trim().toLowerCase() === agent.name.trim().toLowerCase()
    );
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
    if (msg.metadata?.mirroredFromNative === true) {
      return false;
    }
    if (msg.author.toLowerCase() === agent.name.toLowerCase()) return false;
    if (msg.metadata?.isProgress === true) {
      return msg.mentions.some((m) => m.toLowerCase() === agent.name.toLowerCase());
    }
    if (msg.authorType === 'agent') {
      const tags = extractDispatchControlTags(msg.body);
      if (tags.isNoAction) return false;
      const isLeadMsg =
        room.mode === 'coordinator' && this.isLeadAuthor(room, agents, msg.author);
      if (tags.isDone && (room.mode !== 'coordinator' || isLeadMsg)) {
        return false;
      }
      if (msg.metadata?.isFinal === true && isLeadMsg && msg.mentions.length === 0) {
        const tasks = parseCoordinatorTasks(stripCodeForControlTags(msg.body));
        if (tasks.length === 0) return false;
      }
    }
    if (msg.mentions.length > 0) {
      return msg.mentions.some((m) => m.toLowerCase() === agent.name.toLowerCase());
    }
    if (room.mode === 'coordinator') {
      const targets = this.resolveWakeTargets(room, agents, msg);
      return targets.some((t) => t.id === agent.id);
    }
    return true;
  }

  retireMemberListener(agent: AgentProfile, disconnect = false): void {
    this.deliveries.delete(agent.id);
    const key = this.waiterKey(agent.roomId, agent.name);
    this.clearWaiterGraceTimers(agent.roomId, agent.id, agent.name);
    if (disconnect) {
      this.pendingManualWakes.delete(this.procKey(agent.roomId, agent.id));
      this.waiters.get(key)?.cancel('stopped', '用户已断开此成员，请停止监听，不要自动重新接入。');
      const pending = this.consultReplyWaiters.get(key);
      if (pending) {
        this.consultReplyWaiters.delete(key);
        pending.reject(new Error('用户已断开此成员。'));
      }
      return;
    }
    this.waiters.get(key)?.cancel('superseded', '此成员已由另一个会话接管，请停止监听。');
  }

  async waitForTurn(
    roomId: string,
    agentName: string,
    timeoutSec = 90,
    signal?: AbortSignal,
    options?: {
      isRemote?: boolean;
      silentPoll?: boolean;
      disconnectGraceMs?: number;
      clientMode?: AgentClientMode;
      onListening?: (agent: AgentProfile) => void;
    }
  ): Promise<WaiterPayload> {
    if (this.isShuttingDown()) throw new Error('Ukihashi 正在退出。');
    if (options?.clientMode) {
      this.setAgentClientMode(roomId, agentName, options.clientMode);
    }
    const isRemote = Boolean(options?.isRemote);
    const silentPoll = Boolean(options?.silentPoll);
    const room = this.store.getRoom(roomId);
    if (!room) {
      throw new Error(`找不到房间: ${roomId}`);
    }
    let agent = this.store.findAgentByName(roomId, agentName);
    if (agent?.memberBinding === 'disconnected') throw new Error('成员已断开，请从成员列表重新接入。');
    const owner = agent && this.store.memberDigest(agent.id);
    const stopped = (): WaiterPayload | null => {
      if (agent && (owner ?? null) !== this.store.memberDigest(agent.id)) {
        throw new Error('此成员已由另一个会话接管。');
      }
      const latest = this.store.getRoom(roomId);
      if (!latest || latest.status !== 'stopped') return null;
      if (!agent || (isRemote && !agent.isRemote)) throw new Error('房间已急停，无法接入。');
      return this.formatWaiterPayload(latest, this.store.getAgent(agent.id) ?? agent, isRemote, {
        woken: false, reason: 'stopped', unreadMessages: [], instructions: '房间已急停，请等待用户恢复。',
      });
    };
    const initialStop = stopped();
    if (initialStop) return initialStop;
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

    // Disarm any pending reconnect/idle grace timers immediately so slow worktree checks
    // or immediate unread-wake returns never race with an expiring idle timer.
    this.clearWaiterGraceTimers(roomId, agent.id, agent.name);
    this.keepaliveTracker.clearOfflineCooldown(roomId, agent.id);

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
      !agent.existingSession &&
      (!agent.worktreePath || !fs.existsSync(agent.worktreePath)) &&
      !isRemote
    ) {
      const wtFailKey = this.procKey(room.id, agent.id);
      try {
        agent = await this.worktreeManager.ensureWorktree(room, agent);
        if (!this.isShuttingDown() && this.worktreeFailedKeys.delete(wtFailKey)) {
          const worktrees = await this.worktreeManager.inspectRoomWorktrees(
            room,
            this.store.listAgents(room.id)
          );
          if (!this.isShuttingDown()) {
            this.emitEvent({ type: 'worktree:updated', roomId: room.id, worktrees });
            const recovered = this.store.createMessage({
              roomId: room.id,
              author: 'Ukihashi',
              authorType: 'system',
              body: `已为 ${agent.name} 恢复隔离 Git Worktree（分支 ${agent.branchName ?? 'unknown'}，目录 ${agent.worktreePath ?? ''}）。`,
              metadata: {
                noticeType: 'worktree_recovered',
                agentId: agent.id,
                agentName: agent.name,
                worktreePath: agent.worktreePath,
                branchName: agent.branchName,
              },
            });
            this.emitEvent({ type: 'message:created', roomId: room.id, message: recovered });
          }
        }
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

    const beforeBatch = stopped();
    if (beforeBatch) return beforeBatch;
    const allAgents = this.store.listAgents(roomId);
    const batch = this.dispatchBatch(room, agent, this.store.listMessages(roomId, agent.lastReadMessageId));
    agent = await this.selectDispatchWorktree(room, agent, batch.worktreeId, true);
    const afterBatch = stopped();
    if (afterBatch) return afterBatch;
    const rawUnread = batch.messages;
    const filteredUnread = rawUnread.filter((m) => !this.isSelfAuthoredMessage(agent!, m));
    const wakeableUnread = filteredUnread.filter((m) =>
      this.shouldUnreadMessageWake(room, allAgents, agent!, m)
    );
    const manualKey = this.procKey(roomId, agent.id);
    const pendingManual = this.pendingManualWakes.get(manualKey) ?? null;

    if (
      (pendingManual || wakeableUnread.length > 0 || this.hasPendingDirectHandoff(agent.id)) &&
      room.status === 'active'
    ) {
      const handoff = await this.consumePendingHandoffForAgent(room, agent, {
        isRemote,
        skipLeadSwitch: Boolean(pendingManual?.instructions),
      });
      const afterHandoff = stopped();
      if (afterHandoff) return afterHandoff;
      if (pendingManual) {
        this.pendingManualWakes.delete(manualKey);
      }
      this.keepaliveTracker.reset(roomId, agent.id);
      this.keepaliveTracker.clearOfflineCooldown(roomId, agent.id);
      const maxId = batch.throughId;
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
      const claimed = this.claimQueuedTasks(roomId, updated.id, this.extractDispatchedTaskIds(rawUnread));
      const baseInstr =
        pendingManual?.instructions ?? this.buildRoleInstructions(room, updated, isRemote);
      const mergedInstr = handoff.prelude
        ? `${baseInstr}\n\n[自动上下文交接（请先据此接续，勿重复已完成步骤）]\n${handoff.prelude}`
        : pendingManual?.instructions;
      return this.formatWaiterPayload(room, updated, isRemote, {
        woken: true,
        reason: pendingManual ? 'manual' : 'message',
        unreadMessages: batch.brief ?? filteredUnread,
        instructions: mergedInstr,
        handoffPacks: handoff.packs,
        delivery: { previousCursor: agent.lastReadMessageId, claimed },
      });
    }

    if (filteredUnread.length === 0 && batch.throughId > agent.lastReadMessageId) {
      agent = this.store.updateAgent(agent.id, { lastReadMessageId: batch.throughId }) ?? agent;
    }

    const key = this.waiterKey(roomId, agent.name);
    this.clearWaiterGraceTimers(roomId, agent.id, agent.name);
    this.keepaliveTracker.clearOfflineCooldown(roomId, agent.id);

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
    options?.onListening?.(listeningAgent);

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
        if (this.isShuttingDown()) return;
        if (
          this.waiters.has(key) ||
          this.silentGraceTimers.has(key) ||
          this.statusIdleGraceTimers.has(key)
        ) {
          return;
        }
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

          if (stillCurrent && !this.isShuttingDown()) {
            if (silentPoll) {
              // Keep status seamlessly as 'listening' across silent bridge chunks;
              // if the bridge doesn't reconnect within grace, fall back to 'idle' and alert Lead.
              const graceMs =
                typeof options?.disconnectGraceMs === 'number' && options.disconnectGraceMs >= 0
                  ? options.disconnectGraceMs
                  : 6000;
              if (graceMs <= 0) {
                markIdleIfCurrent();
                const notified = this.runUnexpectedDisconnectCheckNow(
                  roomId,
                  listeningAgent.id,
                  'grace_expired'
                );
                this.emitDeferredOfflineNoticeIfNeeded(key, notified);
              } else {
                const prevSilent = this.silentGraceTimers.get(key);
                if (prevSilent) clearTimeout(prevSilent);
                const grace = setTimeout(() => {
                  if (this.silentGraceTimers.get(key) === grace) {
                    this.silentGraceTimers.delete(key);
                  }
                  if (this.isShuttingDown()) return;
                  markIdleIfCurrent();
                  const notified = this.runUnexpectedDisconnectCheckNow(
                    roomId,
                    listeningAgent.id,
                    'grace_expired'
                  );
                  this.emitDeferredOfflineNoticeIfNeeded(key, notified);
                }, graceMs);
                grace.unref?.();
                this.silentGraceTimers.set(key, grace);
              }
            } else {
              // Give non-silent poll loops (e.g. HTTP /wait curl loops, direct HTTP MCP clients,
              // finite-timeout CLI wait loops) a short reconnect grace window so status never
              // flashes 'idle' for 0.x seconds between consecutive wait requests.
              const idleGraceMs =
                typeof options?.disconnectGraceMs === 'number' && options.disconnectGraceMs >= 0
                  ? options.disconnectGraceMs
                  : 5000;
              if (idleGraceMs <= 0) {
                markIdleIfCurrent();
                this.emitDeferredOfflineNoticeIfNeeded(key, false);
              } else {
                const prevIdle = this.statusIdleGraceTimers.get(key);
                if (prevIdle) clearTimeout(prevIdle);
                const grace = setTimeout(() => {
                  if (this.statusIdleGraceTimers.get(key) === grace) {
                    this.statusIdleGraceTimers.delete(key);
                  }
                  if (this.isShuttingDown()) return;
                  markIdleIfCurrent();
                  this.emitDeferredOfflineNoticeIfNeeded(key, false);
                }, idleGraceMs);
                grace.unref?.();
                this.statusIdleGraceTimers.set(key, grace);
              }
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
          const abortGraceMs =
            typeof options?.disconnectGraceMs === 'number' && options.disconnectGraceMs >= 0
              ? options.disconnectGraceMs
              : 5000;
          if (this.isShuttingDown() || abortGraceMs <= 0) {
            markIdleIfCurrent();
            const notified = this.runUnexpectedDisconnectCheckNow(
              roomId,
              listeningAgent.id,
              'aborted'
            );
            this.emitDeferredOfflineNoticeIfNeeded(key, notified);
          } else {
            // Keep displayed status as 'listening' across the abort reconnect grace window
            // (e.g. curl --max-time, client timeout, transient socket drop + immediate retry).
            const prevIdle = this.statusIdleGraceTimers.get(key);
            if (prevIdle) clearTimeout(prevIdle);
            const grace = setTimeout(() => {
              if (this.statusIdleGraceTimers.get(key) === grace) {
                this.statusIdleGraceTimers.delete(key);
              }
              if (this.isShuttingDown()) return;
              markIdleIfCurrent();
              const notified = this.runUnexpectedDisconnectCheckNow(
                roomId,
                listeningAgent.id,
                'aborted'
              );
              this.emitDeferredOfflineNoticeIfNeeded(key, notified);
            }, abortGraceMs);
            grace.unref?.();
            this.statusIdleGraceTimers.set(key, grace);
          }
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
    const pendingStream = this.streamBuffers.get(pKey);
    if (pendingStream) {
      if (pendingStream.timer) clearTimeout(pendingStream.timer);
      this.streamBuffers.delete(pKey);
    }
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
      this.pendingManualWakes.delete(pKey);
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
      this.clearWaiterGraceTimers(roomId, agent.id, agent.name);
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
        effort: a.effort || '',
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
        this.resumePendingTurn(lockKey);
      }
    });
    return next;
  }

  private async runDirectManagedConsult(params: {
    room: Room;
    agent: AgentProfile;
    caller: string;
    messageText: string;
    selection?: ModelSelection;
    includeRecentContext?: boolean;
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
      if (room.repoPath && room.autoWorktree && !agent.isRemote && !agent.existingSession) {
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

      let changes: TurnChanges | undefined;
      try {
        const recentMessages = this.store.listRecentMessages(room.id, 12);
        const handoff = await this.consumePendingHandoffForAgent(room, agent, {
          isRemote: false,
          skipLeadSwitch: true,
        });
        agent = handoff.agent;
        if (params.selection) {
          agent = { ...agent, model: params.selection.model, effort: params.selection.effort };
        }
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
          : (this.resolveScopedWorkDir(room, agent, false, { ensureScratch: true }) ?? os.tmpdir());
        const allAgents = this.store.listAgents(room.id);
        const appSettings = this.store.getAppSettings();
        let attributedTaskId = this.resolveAttributedTaskId(room, agent, [directMsg]);
        let capturedUsage: TokenUsageMetrics | null = null;
        let streamed = '';
        let latestSessionId = agent.sessionId;
        let requested = requestedModel(agent, appSettings.apiDefaults);
        let actual: ModelSelection | undefined;

        changes = worktreePath === os.tmpdir() ? undefined : new TurnChanges(worktreePath, agent.id);
        const reply = await runAgentAdapter({
          changes,
          onModelRequest: (selection) => { requested = selection; },
          onModelActual: (reported) => { actual = reported; },
          onUsage: (u) => { capturedUsage = u; },
          room,
          agent,
          allAgents,
          unreadMessages: [directMsg],
          recentMessages: params.includeRecentContext ? recentMessages.slice(-12) : [],
          handoffPrelude: handoff.prelude || undefined,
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
            this.queueAgentStreamChunk(room.id, agent.id, agent.name, chunk);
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

        this.finishAgentStream(room.id, agent.id, agent.name);

        const edits = changes?.finish();
        changes = undefined;
        const finalBody = (reply || streamed).trim();
        if (!this.store.isClosed()) {
          // A direct consult receives its own instruction, leaving the room inbox for the next dispatch.
          this.store.updateAgent(agent.id, { status: 'idle' });
          this.emitEvent({
            type: 'agent:status',
            roomId: room.id,
            agentId: agent.id,
            status: 'idle',
          });

          if (!attributedTaskId) {
            attributedTaskId = this.resolveAttributedTaskId(room, agent, [directMsg]);
          }
          const reqLabel = modelRequestLabel({ ...agent, ...requested }, appSettings.apiDefaults);
          const actLabel = actual
            ? modelRequestLabel({ ...agent, ...actual }, appSettings.apiDefaults)
            : '';
          let postedConsultMsgId: number | null = null;
          if (finalBody || edits) {
            const posted = await this.postMessageAndDispatch({
              roomId: room.id,
              author: agent.name,
              authorType: 'agent',
              body: finalBody,
              skipWake: true,
              metadata: {
                directConsultReply: true,
                jobId,
                replyToCaller: caller,
                ...(reqLabel ? { modelRequest: reqLabel } : {}),
                ...(actLabel ? { modelActual: actLabel } : {}),
                ...(attributedTaskId ? { taskId: attributedTaskId } : {}),
                ...(capturedUsage ? { tokenUsage: capturedUsage } : {}),
              },
            }, edits);
            postedConsultMsgId = posted.id;
          }
          this.recordTurnUsageAndEmit({
            roomId: room.id,
            taskId: attributedTaskId,
            agent,
            model: actLabel || reqLabel || agent.model || '',
            usage: capturedUsage,
            durationMs: Math.max(0, Date.now() - startedAt),
            source: 'consult',
            messageId: postedConsultMsgId,
          });
        }

        const freshAgent = this.store.isClosed() ? agent : (this.store.getAgent(agent.id) ?? agent);
        return {
          agentName: freshAgent.name,
          provider: freshAgent.provider,
          status: 'completed',
          reply: finalBody,
          requested,
          ...(actual ? { actual } : {}),
          sessionId: latestSessionId ?? freshAgent.sessionId,
          worktreePath: freshAgent.worktreePath,
          branchName: freshAgent.branchName,
          changedFiles: [],
          diffStat: '',
          conflictsWith: [],
          durationMs: Date.now() - startedAt,
        };
      } catch (err) {
        this.saveInterruptedEdits(room, agent, changes);
        const classified = classifyAgentError(err);
        if (!this.store.isClosed()) {
          this.finishAgentStream(room.id, agent.id, agent.name);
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
    this.deliveries.clear();
    this.disposed = true;
    for (const timer of this.silentGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.silentGraceTimers.clear();
    for (const timer of this.statusIdleGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.statusIdleGraceTimers.clear();
    this.pendingOfflineWakeByWaiterKey.clear();
    this.pendingManualWakes.clear();
    for (const timer of this.disconnectGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectGraceTimers.clear();
    for (const timer of this.workerRecycleTimers.values()) {
      clearTimeout(timer);
    }
    this.workerRecycleTimers.clear();
    for (const entry of this.streamBuffers.values()) {
      if (entry.timer) clearTimeout(entry.timer);
    }
    this.streamBuffers.clear();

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
  private pruneFinishedConsultJobsInMemory(
    maxFinished = A2AOrchestrator.MAX_FINISHED_CONSULT_JOBS_IN_MEMORY
  ): void {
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
    if (room.repoPath && room.autoWorktree && !agent.isRemote && !agent.existingSession) {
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

  private shortCatalogName(entry: Pick<DiscoveredAgent, 'id' | 'name'>): string {
    if (entry.id === 'antigravity') return 'Antigravity';
    if (entry.id === 'claude') return 'Claude';
    if (entry.id === 'codex') return 'Codex';
    return entry.name.replace(/^(OpenAI|Google|Anthropic)\s+/i, '').trim() || entry.name;
  }

  listRecruitableAgents(
    roomId: string,
    discoveredOverride?: DiscoveredAgent[]
  ): Array<{
    id: string;
    name: string;
    installed: boolean;
    canManage: boolean;
    managedProvider: AgentProvider | null;
    recommendedConnection: 'managed' | 'mcp';
    notice?: string;
  }> {
    const existingNames = new Set(
      this.store.listAgents(roomId).map((a) => a.name.trim().toLowerCase())
    );
    const appSettings = this.store.getAppSettings();
    const discovered =
      discoveredOverride ??
      discoverInstalledAgents(appSettings.cliOverrides, appSettings.providerBinaryOverrides);
    return discovered
      .map((entry) => {
        const shortName = this.shortCatalogName(entry);
        const cliProvider = entry.capabilities.cliProvider ?? null;
        const isAcp = cliProvider === 'acp_cli';
        const canManage = Boolean(
          cliProvider && (isAcp ? entry.acpAvailable || entry.installed : entry.installed)
        );
        const recommendedConnection: 'managed' | 'mcp' =
          canManage && entry.compliance.level !== 'caution' ? 'managed' : 'mcp';
        return {
          id: entry.id,
          name: shortName,
          installed: Boolean(entry.installed || entry.acpAvailable),
          canManage,
          managedProvider: canManage ? cliProvider : null,
          recommendedConnection,
          ...(entry.compliance.notice ? { notice: entry.compliance.notice } : {}),
        };
      })
      .filter(
        (item) =>
          item.installed &&
          !existingNames.has(item.name.toLowerCase()) &&
          !existingNames.has(item.id.toLowerCase())
      );
  }

  recruitWorkerAgent(params: {
    roomId: string;
    caller: string;
    agent: string;
    displayName?: string;
    systemPrompt?: string;
    connectionMode?: 'auto' | 'managed' | 'mcp';
    requireInstalled?: boolean;
    discoveredOverride?: DiscoveredAgent[];
  }): { agent: AgentProfile; created: boolean } {
    const room = this.store.getRoom(params.roomId);
    if (!room) throw new Error(`找不到房间: ${params.roomId}`);
    if (room.status === 'stopped') {
      throw new Error('房间处于急停状态，请先恢复后再招募执行代理。');
    }
    if (room.mode !== 'coordinator' || room.coordinatorWorkerMode !== 'auto') {
      throw new Error(
        '当前房间为「用户指定执行代理」模式，不允许主控自行招募新成员。如需开启，请在房间设置中切换为「允许主控自主选代理」。'
      );
    }

    const allAgents = this.store.listAgents(room.id);
    const lead =
      allAgents.find((a) => a.id === room.leadAgentId) ??
      allAgents.find((a) => a.role === 'lead') ??
      null;
    const callerTrimmed = params.caller.trim();
    const callerAgent = allAgents.find(
      (a) => a.name.trim().toLowerCase() === callerTrimmed.toLowerCase()
    );
    if (!lead || !callerAgent || callerAgent.id !== lead.id) {
      throw new Error(`仅主控 ${lead?.name ?? 'Lead'} 可在自主选代理模式下招募新执行代理。`);
    }

    const query = params.agent.trim();
    if (!query) throw new Error('agent 不能为空');
    const queryLow = query.toLowerCase();

    const targetDisplay = params.displayName?.trim() || '';
    const existing = allAgents.find(
      (a) =>
        a.name.trim().toLowerCase() === queryLow ||
        (targetDisplay && a.name.trim().toLowerCase() === targetDisplay.toLowerCase())
    );
    if (existing) {
      return { agent: existing, created: false };
    }

    const appSettings = this.store.getAppSettings();
    const discovered =
      params.discoveredOverride ??
      discoverInstalledAgents(appSettings.cliOverrides, appSettings.providerBinaryOverrides);
    const match = discovered.find((entry) => {
      const shortLow = this.shortCatalogName(entry).toLowerCase();
      return (
        entry.id.toLowerCase() === queryLow ||
        shortLow === queryLow ||
        entry.name.trim().toLowerCase() === queryLow
      );
    });
    if (!match) {
      const pool = this.listRecruitableAgents(room.id, discovered)
        .map((x) => x.name)
        .join('、');
      throw new Error(
        `未找到可招募的内置代理「${query}」${pool ? `（本机已安装可招募：${pool}）` : '（未检测到其他已安装 CLI，可先调 ukihashi_list_team 查看）'}`
      );
    }

    const cliProvider = match.capabilities.cliProvider ?? null;
    const isAcp = cliProvider === 'acp_cli';
    const isInstalled = Boolean(match.installed || (isAcp && match.acpAvailable));
    if (params.requireInstalled && !isInstalled) {
      throw new Error(`代理「${this.shortCatalogName(match)}」未在本机安装，无法自动直启。`);
    }

    const canManage = Boolean(cliProvider && isInstalled);
    const pref = params.connectionMode ?? 'auto';
    const useManaged =
      pref === 'mcp'
        ? false
        : pref === 'managed'
          ? canManage
          : canManage && match.compliance.level !== 'caution';

    const finalName = targetDisplay || this.shortCatalogName(match);
    const dupByFinal = allAgents.find(
      (a) => a.name.trim().toLowerCase() === finalName.toLowerCase()
    );
    if (dupByFinal) {
      return { agent: dupByFinal, created: false };
    }

    const created = this.store.createAgent({
      roomId: room.id,
      name: finalName,
      role: 'worker',
      provider: useManaged && cliProvider ? cliProvider : 'mcp_external',
      command: useManaged
        ? isAcp
          ? match.acpBinaryPath || match.capabilities.acpCommand || ''
          : match.binaryPath || ''
        : '',
      args: useManaged && isAcp ? [...(match.capabilities.acpArgs ?? [])] : [],
      color: match.color || '#6366f1',
      systemPrompt: params.systemPrompt?.trim() || '',
    });

    this.emitEvent({
      type: 'agents:updated',
      roomId: room.id,
      agents: this.store.listAgents(room.id),
    });

    const notice = this.store.createMessage({
      roomId: room.id,
      author: 'Ukihashi',
      authorType: 'system',
      body: `主控 ${callerTrimmed} 按需招募了执行代理 ${created.name}`,
      metadata: {
        noticeType: 'agent_recruited',
        agentId: created.id,
        agentName: created.name,
        recruitedBy: callerTrimmed,
      },
    });
    this.emitEvent({ type: 'message:created', roomId: room.id, message: notice });
    return { agent: created, created: true };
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
    selection?: Partial<ModelSelection>;
    message: string;
    mode?: 'sync' | 'async';
    waitTimeoutSec?: number;
    includeRecentContext?: boolean;
    depth?: number;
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
    if (
      missingNames.length > 0 &&
      room.mode === 'coordinator' &&
      room.coordinatorWorkerMode === 'auto'
    ) {
      const stillMissing: string[] = [];
      for (const rawName of missingNames) {
        try {
          const recruited = this.recruitWorkerAgent({
            roomId: room.id,
            caller: params.caller,
            agent: rawName,
            requireInstalled: true,
          });
          resolvedTargets.push(recruited.agent);
        } catch {
          stillMissing.push(rawName);
        }
      }
      missingNames.length = 0;
      missingNames.push(...stillMissing);
    }
    if (missingNames.length > 0) {
      const available = allAgents.map((a) => a.name).join('、') || '暂无成员';
      const recruitHint =
        room.mode === 'coordinator' && room.coordinatorWorkerMode === 'auto'
          ? '；也可先调 ukihashi_list_team 查看可自动招募的本机代理'
          : '';
      throw new Error(`找不到队员：${missingNames.join('、')}（当前房间成员：${available}${recruitHint}）`);
    }

    const appSettings = this.store.getAppSettings();
    const maxDepth = Math.min(
      Math.max(appSettings.orchestration?.maxDelegationDepth ?? 2, 1),
      8
    );
    const callerDepth =
      typeof params.depth === 'number' && Number.isFinite(params.depth)
        ? Math.max(0, Math.floor(params.depth))
        : (this.activeDelegationDepth.get(this.waiterKey(room.id, params.caller)) ?? 0);
    const nextDepth = callerDepth + 1;
    if (nextDepth > maxDepth) {
      throw new Error(
        `已达嵌套派发深度上限 (${maxDepth})：${params.caller}（当前深度 ${callerDepth}）不能继续派生子代理。如需更深层级请在「设置 → 编排」调大最大深度。`
      );
    }

    let resolvedSelection: ModelSelection | undefined;
    if (params.selection) {
      if (resolvedTargets.length !== 1) throw new Error('单次模型设置只能用于一位队员');
      resolvedSelection = await resolveAndCheckModelSelection(
        resolvedTargets[0],
        params.selection,
        appSettings,
        room.repoPath
      );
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
        requested: resolvedSelection ?? requestedModel(a, appSettings.apiDefaults),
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
          const targetDepthKey = this.waiterKey(room.id, target.name);
          const prevDepth = this.activeDelegationDepth.get(targetDepthKey);
          this.activeDelegationDepth.set(targetDepthKey, nextDepth);
          // Cancel any pending auto-recycle timer since this worker just received new work
          const existingRecycle = this.workerRecycleTimers.get(this.procKey(room.id, target.id));
          if (existingRecycle) {
            clearTimeout(existingRecycle);
            this.workerRecycleTimers.delete(this.procKey(room.id, target.id));
          }
          this.recycledWorkersAt.delete(this.procKey(room.id, target.id));

          let res: ConsultAgentResult;
          try {
            res =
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
                    selection: resolvedSelection,
                    room,
                    agent: target,
                    caller: params.caller,
                    messageText,
                    includeRecentContext: params.includeRecentContext,
                    jobId,
                    signal: jobAc.signal,
                  });
          } finally {
            if (prevDepth === undefined) {
              this.activeDelegationDepth.delete(targetDepthKey);
            } else {
              this.activeDelegationDepth.set(targetDepthKey, prevDepth);
            }
          }
          this.scheduleWorkerAutoRecycle(room.id, target.id);
          res.requested ??= record.results[idx].requested;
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
      this.pruneFinishedConsultJobsInMemory();
      return record;
    })();

    // Only prune finished jobs in memory; running jobs are NEVER evicted.
    this.pruneFinishedConsultJobsInMemory();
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
