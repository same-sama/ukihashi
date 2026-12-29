import { translateFrom, type ResolvedLocale } from '../../shared/i18n';
import type { AgentProfile, DeliverablePayload, Message, Room } from '../../shared/types';
import { appMessages } from '../i18n/messages/app';

export type ChatViewMode = 'mainline' | 'all';

export interface DelegationWorkerSummary {
  agentName: string;
  messageCount: number;
  deliverableCount: number;
  latestMessage: Message;
  latestSnippet: string;
  hasError: boolean;
  filesModified: string[];
  firstAt: string;
  lastAt: string;
}

export interface DelegationGroup {
  id: string;
  messages: Message[];
  workerSummaries: DelegationWorkerSummary[];
  totalAgentMessages: number;
  leadDispatchCount: number;
  hasDeliverable: boolean;
  startedAt: string;
  endedAt: string;
}

export type TimelineItem =
  | { kind: 'message'; message: Message; failures?: Message[]; pause?: Message }
  | { kind: 'system_group'; id: string; messages: Message[] }
  | { kind: 'delegation_group'; group: DelegationGroup };

export function needsConnectHint(msg: Message): boolean {
  return (
    msg.body.includes('尚未挂起') ||
    msg.body.includes('未挂起监听') ||
    msg.body.includes('ukihashi_wait_for_turn')
  );
}

export function isOfflineSystemMessage(msg: Message): boolean {
  if (msg.authorType !== 'system') return false;
  return msg.metadata?.noticeType === 'agent_offline' || needsConnectHint(msg);
}

export function isHandoffSwitchSystemMessage(msg: Message): boolean {
  return msg.authorType === 'system' && msg.metadata?.noticeType === 'handoff_switch';
}

export function isActionableSystemMessage(msg: Message): boolean {
  if (msg.authorType !== 'system') return false;
  return Boolean(msg.metadata?.retryable || msg.metadata?.retryAgentId ||
    msg.metadata?.gateReason === 'circuit_broken' || isHandoffSwitchSystemMessage(msg));
}

/**
 * Extracts currently-offline agents referenced by unresolved offline system notices in this room.
 * Automatically clears an older offline notice once that agent posts a subsequent message,
 * or as soon as those agents come online (listening / working / thinking).
 */
export function collectActiveOfflineAgents(
  messages: Message[],
  agents: AgentProfile[]
): { agents: AgentProfile[]; latestNoticeId: number } {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const byName = new Map(agents.map((a) => [a.name.trim().toLowerCase(), a]));
  const matched = new Map<string, { agent: AgentProfile; noticeId: number }>();

  for (const msg of messages) {
    if (msg.authorType === 'agent') {
      const speaker = byName.get(msg.author.trim().toLowerCase());
      if (speaker) {
        matched.delete(speaker.id);
      }
      continue;
    }
    if (!isOfflineSystemMessage(msg)) continue;
    const idMeta = typeof msg.metadata?.agentId === 'string' ? msg.metadata.agentId : null;
    const nameMeta =
      typeof msg.metadata?.agentName === 'string'
        ? msg.metadata.agentName
        : msg.body.match(/@([^\s，,]+)/)?.[1] ?? null;
    const agent =
      (idMeta ? byId.get(idMeta) : undefined) ??
      (nameMeta ? byName.get(nameMeta.trim().toLowerCase()) : undefined);
    if (!agent) continue;
    if (agent.status === 'listening' || agent.status === 'working' || agent.status === 'thinking') {
      continue;
    }
    matched.set(agent.id, { agent, noticeId: msg.id });
  }

  let latestNoticeId = 0;
  const activeAgents: AgentProfile[] = [];
  for (const entry of matched.values()) {
    activeAgents.push(entry.agent);
    if (entry.noticeId > latestNoticeId) latestNoticeId = entry.noticeId;
  }

  return { agents: activeAgents, latestNoticeId };
}

export function resolveLeadAgent(room: Room | null, agents: AgentProfile[]): AgentProfile | null {
  if (!room || room.mode !== 'coordinator') return null;
  return (
    agents.find((a) => a.id === room.leadAgentId) ??
    agents.find((a) => a.role === 'lead') ??
    null
  );
}

function stripMarkdownForSnippet(raw: string, locale: ResolvedLocale = 'zh-CN'): string {
  const codeTag = translateFrom(appMessages, locale, 'timelineCodePlaceholder');
  return raw
    .replace(/```[\s\S]*?```/g, ` ${codeTag} `)
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[(?:DONE|NEED_USER|NO_ACTION)\]/gi, '')
    .replace(/\[TASK:\s*([^|\]]+?)(?:\s*\|\s*[^\]]+)?\]/gi, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[\s>*\-+]+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMessageSnippet(
  msg: Message,
  maxLen = 84,
  locale: ResolvedLocale = 'zh-CN'
): string {
  const deliverable = msg.metadata?.deliverable as DeliverablePayload | undefined;
  const source = deliverable?.summary?.trim() || stripMarkdownForSnippet(msg.body, locale);
  if (!source) return translateFrom(appMessages, locale, 'timelineUpdateSubmitted');
  return source.length > maxLen ? `${source.slice(0, maxLen - 1)}…` : source;
}

export function formatDurationCompact(startedAt: string, endedAt: string): string {
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return '';
  const secs = Math.round((end - start) / 1000);
  if (secs < 1) return '';
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  if (mins < 60) return rem > 0 && mins < 10 ? `${mins}m ${rem}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

function hasFinalControlTag(body: string): boolean {
  const cleaned = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
  return /\[(DONE|NEED_USER)\]/i.test(cleaned);
}

function mentionsAnyWorker(msg: Message, leadNameLower: string, workerNamesLower: Set<string>): boolean {
  for (const m of msg.mentions) {
    const lower = m.trim().toLowerCase();
    if (lower && lower !== leadNameLower && (workerNamesLower.size === 0 || workerNamesLower.has(lower))) {
      return true;
    }
  }
  return false;
}

function buildDelegationGroup(
  messages: Message[],
  leadNameLower: string,
  locale: ResolvedLocale = 'zh-CN'
): DelegationGroup {
  const workerMap = new Map<string, DelegationWorkerSummary>();
  let totalAgentMessages = 0;
  let leadDispatchCount = 0;
  let hasDeliverable = false;

  for (const msg of messages) {
    if (msg.authorType !== 'agent') continue;
    totalAgentMessages += 1;
    const authorLower = msg.author.trim().toLowerCase();
    if (authorLower === leadNameLower) {
      leadDispatchCount += 1;
      continue;
    }
    const deliverable = msg.metadata?.deliverable as DeliverablePayload | undefined;
    if (deliverable) hasDeliverable = true;
    const isErr =
      typeof msg.metadata?.errorCode === 'string' && msg.metadata.errorCode !== 'aborted';
    const existing = workerMap.get(authorLower);
    const files = Array.isArray(deliverable?.filesModified) ? deliverable.filesModified : [];
    if (!existing) {
      workerMap.set(authorLower, {
        agentName: msg.author,
        messageCount: 1,
        deliverableCount: deliverable ? 1 : 0,
        latestMessage: msg,
        latestSnippet: extractMessageSnippet(msg, 84, locale),
        hasError: isErr,
        filesModified: [...new Set(files)],
        firstAt: msg.createdAt,
        lastAt: msg.createdAt,
      });
    } else {
      existing.messageCount += 1;
      if (deliverable) existing.deliverableCount += 1;
      existing.latestMessage = msg;
      existing.latestSnippet = extractMessageSnippet(msg, 84, locale);
      if (isErr) existing.hasError = true;
      for (const f of files) {
        if (!existing.filesModified.includes(f)) existing.filesModified.push(f);
      }
      existing.lastAt = msg.createdAt;
    }
  }

  // If a directConsult dispatch was sent before any worker replied, still list its target names
  if (workerMap.size === 0) {
    for (const msg of messages) {
      const targets = Array.isArray(msg.metadata?.targets)
        ? (msg.metadata.targets as unknown[]).filter((t): t is string => typeof t === 'string')
        : msg.mentions;
      for (const target of targets) {
        const lower = target.trim().toLowerCase();
        if (!lower || lower === leadNameLower || workerMap.has(lower)) continue;
        workerMap.set(lower, {
          agentName: target,
          messageCount: 0,
          deliverableCount: 0,
          latestMessage: msg,
          latestSnippet: translateFrom(appMessages, locale, 'timelineDispatchedWaiting'),
          hasError: false,
          filesModified: [],
          firstAt: msg.createdAt,
          lastAt: msg.createdAt,
        });
      }
    }
  }

  return {
    id: `dlg-${messages[0].id}-${messages[messages.length - 1].id}`,
    messages,
    workerSummaries: Array.from(workerMap.values()),
    totalAgentMessages,
    leadDispatchCount,
    hasDeliverable,
    startedAt: messages[0].createdAt,
    endedAt: messages[messages.length - 1].createdAt,
  };
}

// Keep one decision per uninterrupted run. The original messages remain searchable.
function appendMessage(items: TimelineItem[], msg: Message, compact: boolean, leadId?: string) {
  const prev = items.at(-1);
  const id = msg.authorType === 'system' && msg.metadata?.retryAgentId;
  if (compact && prev?.kind === 'message' && prev.failures && !prev.pause) {
    if (msg.authorType === 'system' && msg.metadata?.gateReason === 'circuit_broken') {
      prev.pause = msg;
      return;
    }
    const last = prev.message;
    if (id && id === last.metadata?.retryAgentId &&
        ((msg.metadata?.errorCode && last.metadata?.errorCode &&
          msg.metadata.errorCode !== 'aborted' && last.metadata.errorCode !== 'aborted') ||
          (leadId && repeatedLeadError(last, msg, leadId)))) {
      prev.failures.push(msg);
      prev.message = msg;
      return;
    }
  }
  items.push(id ? { kind: 'message', message: msg, failures: [msg] } : { kind: 'message', message: msg });
}

function buildFlatTimeline(messages: Message[], compact: boolean): TimelineItem[] {
  const items: TimelineItem[] = [];
  let sysBuffer: Message[] = [];

  const flushSystem = () => {
    if (sysBuffer.length === 0) return;
    if (sysBuffer.length === 1) {
      items.push({ kind: 'message', message: sysBuffer[0] });
    } else {
      items.push({
        kind: 'system_group',
        id: `sys-${sysBuffer[0].id}-${sysBuffer[sysBuffer.length - 1].id}`,
        messages: sysBuffer,
      });
    }
    sysBuffer = [];
  };

  for (const msg of messages) {
    if (isOfflineSystemMessage(msg)) continue;
    if (msg.authorType === 'system' && !isActionableSystemMessage(msg)) {
      sysBuffer.push(msg);
    } else {
      flushSystem();
      appendMessage(items, msg, compact);
    }
  }
  flushSystem();
  return items;
}

export interface BuildTimelineOptions {
  messages: Message[];
  room: Room | null;
  agents: AgentProfile[];
  viewMode: ChatViewMode;
  disableDelegationFolding?: boolean;
}

export interface TimelineBuildResult {
  items: TimelineItem[];
  foldedMessageCount: number;
  delegationCount: number;
  isMainlineActive: boolean;
  /** Pending decision gates authored by non-Lead workers so Lead view can surface a quiet jump banner */
  pendingWorkerGates: Message[];
}

function isWorkerTargetedSystemMessage(
  msg: Message,
  leadAgent: AgentProfile,
  workerNamesLower: Set<string>,
  workerIds: Set<string>
): boolean {
  const metaAgentId = typeof msg.metadata?.agentId === 'string' ? msg.metadata.agentId : null;
  if (metaAgentId) {
    return metaAgentId !== leadAgent.id && workerIds.has(metaAgentId);
  }
  const metaAgentName =
    typeof msg.metadata?.agentName === 'string' ? msg.metadata.agentName.trim().toLowerCase() : null;
  if (metaAgentName) {
    return metaAgentName !== leadAgent.name.trim().toLowerCase() && workerNamesLower.has(metaAgentName);
  }
  const retryAgentId =
    typeof msg.metadata?.retryAgentId === 'string' ? msg.metadata.retryAgentId : null;
  if (retryAgentId) {
    return retryAgentId !== leadAgent.id && workerIds.has(retryAgentId);
  }
  const lowerBody = msg.body.toLowerCase();
  const leadLower = leadAgent.name.trim().toLowerCase();
  if (lowerBody.includes(leadLower)) return false;
  for (const w of workerNamesLower) {
    if (w && lowerBody.includes(w)) return true;
  }
  return false;
}

function repeatedLeadError(previous: Message, current: Message, leadId: string): boolean {
  if (previous.authorType !== 'system' || current.authorType !== 'system' ||
      previous.metadata?.retryAgentId !== leadId || current.metadata?.retryAgentId !== leadId) return false;
  const quota = /hit your usage limit|usage_limit_reached/i;
  return previous.body === current.body || (quota.test(previous.body) && quota.test(current.body));
}

/**
 * Builds the chat timeline.
 * In coordinator `mainline` mode (Orca single-agent view), keeps ONLY the pure 1-on-1
 * conversation between the user and the Lead agent (plus Lead/room-level system notices).
 * All other agents' messages, delegation cards, directConsult dispatches, intermediate
 * Lead-to-worker rework turns, and direct user-@Worker side-chats are excluded here
 * and live inside each worker's own dedicated tab / split pane.
 */
export function buildChatTimeline({
  messages,
  room,
  agents,
  viewMode,
  disableDelegationFolding = false,
}: BuildTimelineOptions): TimelineBuildResult {
  const leadAgent = resolveLeadAgent(room, agents);
  const isCoordinatorPureLead = Boolean(
    viewMode === 'mainline' && room?.mode === 'coordinator' && leadAgent
  );

  if (!isCoordinatorPureLead || !leadAgent) {
    return {
      items: buildFlatTimeline(messages, !disableDelegationFolding),
      foldedMessageCount: 0,
      delegationCount: 0,
      isMainlineActive: false,
      pendingWorkerGates: [],
    };
  }

  const leadNameLower = leadAgent.name.trim().toLowerCase();
  const allAgentNamesLower = new Set(agents.map((a) => a.name.trim().toLowerCase()));
  const workerNamesLower = new Set(
    agents
      .filter((a) => a.id !== leadAgent.id)
      .map((a) => a.name.trim().toLowerCase())
  );
  const workerIds = new Set(
    agents.filter((a) => a.id !== leadAgent.id).map((a) => a.id)
  );

  // Reconstruct historical (mode, leadNameLower) segments backwards from `handoff_switch` dividers
  // so legacy rooms without per-message metadata still retain each former Lead's replies.
  const segmentLeadLower = new Array<string>(messages.length);
  const segmentMode = new Array<'coordinator' | 'peer'>(messages.length);
  let cursorLeadLower = leadNameLower;
  let cursorMode: 'coordinator' | 'peer' = 'coordinator';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    segmentLeadLower[i] = cursorLeadLower;
    segmentMode[i] = cursorMode;
    if (isHandoffSwitchSystemMessage(msg)) {
      const hKind = msg.metadata?.handoffKind;
      const fromName =
        typeof msg.metadata?.fromAgent === 'string'
          ? msg.metadata.fromAgent.trim().toLowerCase()
          : '';
      if ((hKind === 'lead' || hKind === 'mode') && fromName) {
        cursorLeadLower = fromName;
        cursorMode = 'coordinator';
      }
    }
  }

  const getWorkerNamesForLead = (activeLeadLower: string): Set<string> => {
    if (activeLeadLower === leadNameLower) return workerNamesLower;
    const set = new Set<string>();
    for (const n of allAgentNamesLower) {
      if (n !== activeLeadLower) set.add(n);
    }
    return set;
  };

  const hasExplicitLeadStamp = (m: Message): boolean =>
    typeof m.metadata?.roomMode === 'string' ||
    typeof m.metadata?.asLead === 'boolean' ||
    typeof m.metadata?.leadAgentName === 'string';

  const firstSpokeIdxByAuthor = new Map<string, number>();
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    if (m.authorType !== 'agent') continue;
    const aLow = m.author.trim().toLowerCase();
    if (!firstSpokeIdxByAuthor.has(aLow)) {
      firstSpokeIdxByAuthor.set(aLow, i);
    }
  }

  const pendingWorkerGates: Message[] = [];
  const kinds: Array<'main' | 'hidden' | 'system_passive'> = new Array(messages.length);
  let seenDelegationInTurn = false;
  let activeTurnIsLegacyPreLead = false;
  let activeTurnWasSideChat = false;
  let foldedMessageCount = 0;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const msgMode: 'coordinator' | 'peer' =
      msg.metadata?.roomMode === 'peer'
        ? 'peer'
        : msg.metadata?.roomMode === 'coordinator'
          ? 'coordinator'
          : segmentMode[i];
    const msgLeadLower =
      typeof msg.metadata?.leadAgentName === 'string' && msg.metadata.leadAgentName.trim()
        ? msg.metadata.leadAgentName.trim().toLowerCase()
        : segmentLeadLower[i];
    const turnWorkersLower = getWorkerNamesForLead(msgLeadLower);

    if (msg.authorType === 'user') {
      seenDelegationInTurn = false;
      activeTurnWasSideChat = false;
      activeTurnIsLegacyPreLead = false;

      if (msgMode === 'peer') {
        kinds[i] = 'main';
        continue;
      }

      const mentionedLower = msg.mentions.map((m) => m.trim().toLowerCase());
      const mentionsLead = mentionedLower.includes(msgLeadLower);
      const mentionedWorkers = mentionedLower.filter(
        (m) => m && m !== msgLeadLower && (turnWorkersLower.size === 0 || turnWorkersLower.has(m))
      );
      // Pure direct @Worker side-chats (e.g. sent from a worker's dedicated tab) stay in that worker's tab
      if (!mentionsLead && mentionedWorkers.length > 0) {
        activeTurnWasSideChat = true;
        // Preserve the originating message on the lead page without rerouting the worker turn.
        kinds[i] = msg.metadata?.fromMainChat === true ? 'main' : 'hidden';
        continue;
      }

      // Preserve unstamped legacy replies before `msgLeadLower` has ever spoken in this room
      // so dragging the crown on a pre-existing room never makes past turns look like self-talk.
      if (!hasExplicitLeadStamp(msg)) {
        const firstLeadSpoke = firstSpokeIdxByAuthor.get(msgLeadLower);
        if (firstLeadSpoke === undefined || firstLeadSpoke > i) {
          let leadRepliesInTurn = false;
          for (let j = i + 1; j < messages.length; j += 1) {
            if (messages[j].authorType === 'user') break;
            if (
              messages[j].authorType === 'agent' &&
              messages[j].author.trim().toLowerCase() === msgLeadLower
            ) {
              leadRepliesInTurn = true;
              break;
            }
          }
          if (!leadRepliesInTurn) {
            activeTurnIsLegacyPreLead = true;
          }
        }
      }

      kinds[i] = 'main';
      continue;
    }

    if (msg.authorType === 'system') {
      if (msg.metadata?.workspaceHandoff || msg.metadata?.handoffKind === 'workspace') {
        kinds[i] = 'main';
        continue;
      }
      if (isHandoffSwitchSystemMessage(msg)) {
        const hKind = msg.metadata?.handoffKind;
        if (hKind === 'lead' || hKind === 'mode') {
          kinds[i] = 'main';
          continue;
        }
        if (hKind === 'transfer') {
          const fromLow =
            typeof msg.metadata?.fromAgent === 'string'
              ? msg.metadata.fromAgent.trim().toLowerCase()
              : '';
          const toLow =
            typeof msg.metadata?.toAgent === 'string'
              ? msg.metadata.toAgent.trim().toLowerCase()
              : '';
          const toId =
            typeof msg.metadata?.toAgentId === 'string' ? msg.metadata.toAgentId : null;
          kinds[i] =
            toId === leadAgent.id || fromLow === leadNameLower || toLow === leadNameLower
              ? 'main'
              : 'hidden';
          continue;
        }
        const metaAgentId = typeof msg.metadata?.agentId === 'string' ? msg.metadata.agentId : null;
        kinds[i] = !metaAgentId || metaAgentId === leadAgent.id ? 'main' : 'hidden';
        continue;
      }
      if (
        isOfflineSystemMessage(msg) ||
        isWorkerTargetedSystemMessage(msg, leadAgent, workerNamesLower, workerIds)
      ) {
        kinds[i] = 'hidden';
        continue;
      }
      kinds[i] = isActionableSystemMessage(msg) ? 'main' : 'system_passive';
      continue;
    }

    // Pure internal ukihashi_ask_agent dispatch archive is always hidden from 1-on-1 Lead view
    if (msg.metadata?.directConsult === true || msg.metadata?.directConsultReply === true) {
      seenDelegationInTurn = true;
      foldedMessageCount += 1;
      kinds[i] = 'hidden';
      continue;
    }

    // Messages authored while the room was in Peer mode remain visible as coherent prior history
    if (msgMode === 'peer') {
      kinds[i] = 'main';
      continue;
    }

    const authorLower = msg.author.trim().toLowerCase();
    const isLead =
      msg.metadata?.asLead === true ||
      (msg.metadata?.asLead !== false && authorLower === msgLeadLower);

    if (!isLead) {
      if (activeTurnIsLegacyPreLead && !activeTurnWasSideChat && !hasExplicitLeadStamp(msg)) {
        kinds[i] = 'main';
        continue;
      }
      // Never render other agents' worker messages inside Lead's chat pane
      seenDelegationInTurn = true;
      foldedMessageCount += 1;
      const gate = msg.metadata?.decisionGate as { status?: string } | undefined;
      if (gate?.status === 'pending') {
        pendingWorkerGates.push(msg);
      }
      kinds[i] = 'hidden';
      continue;
    }

    // Lead's own decision gates & execution plans always stay visible
    if (msg.metadata?.decisionGate || msg.metadata?.executionPlan) {
      kinds[i] = 'main';
      continue;
    }

    // Intermediate Lead rework handoff strictly to workers during an active delegation
    const isFinalLead =
      hasFinalControlTag(msg.body) ||
      Boolean(msg.metadata?.deliverable) ||
      msg.metadata?.isFinal === true;
    if (
      !disableDelegationFolding &&
      seenDelegationInTurn &&
      !isFinalLead &&
      mentionsAnyWorker(msg, msgLeadLower, turnWorkersLower)
    ) {
      let followedByAgentInTurn = false;
      for (let j = i + 1; j < messages.length; j += 1) {
        if (messages[j].authorType === 'user') break;
        if (messages[j].authorType === 'agent') {
          followedByAgentInTurn = true;
          break;
        }
      }
      if (followedByAgentInTurn) {
        foldedMessageCount += 1;
        kinds[i] = 'hidden';
        continue;
      }
    }

    kinds[i] = 'main';
  }

  const items: TimelineItem[] = [];
  let sysBuffer: Message[] = [];
  let delegationCount = 0;
  let inHiddenRun = false;

  const flushSystem = () => {
    if (sysBuffer.length === 0) return;
    if (sysBuffer.length === 1) {
      items.push({ kind: 'message', message: sysBuffer[0] });
    } else {
      items.push({
        kind: 'system_group',
        id: `sys-${sysBuffer[0].id}-${sysBuffer[sysBuffer.length - 1].id}`,
        messages: sysBuffer,
      });
    }
    sysBuffer = [];
  };

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const kind = kinds[i];
    if (kind === 'hidden') {
      if (!inHiddenRun && msg.authorType === 'agent') {
        delegationCount += 1;
        inHiddenRun = true;
      }
      continue;
    }
    if (kind === 'system_passive') {
      // Absorb passive system noise that occurs mid-delegation; only keep room-level notices
      if (!inHiddenRun) {
        sysBuffer.push(msg);
      }
      continue;
    }
    inHiddenRun = false;
    flushSystem();
    appendMessage(items, msg, !disableDelegationFolding, leadAgent.id);
  }
  flushSystem();

  return {
    items,
    foldedMessageCount,
    delegationCount,
    isMainlineActive: true,
    pendingWorkerGates,
  };
}

/**
 * Collects all messages relevant to a specific Worker's sub-session view across a list of messages
 * (messages authored by the worker, Lead/User messages explicitly mentioning that worker, or replies to it).
 */
export function filterMessagesForWorker(messages: Message[], workerName: string): Message[] {
  const targetLower = workerName.trim().toLowerCase();
  if (!targetLower) return messages;
  const workerMsgIds = new Set<number>();
  for (const m of messages) {
    if (m.authorType === 'agent' && m.author.trim().toLowerCase() === targetLower) {
      workerMsgIds.add(m.id);
    }
  }
  return messages.filter((m) => {
    if (m.authorType === 'system') return false;
    if (m.author.trim().toLowerCase() === targetLower) return true;
    if (m.mentions.some((name) => name.trim().toLowerCase() === targetLower)) return true;
    if (Array.isArray(m.metadata?.targets)) {
      const hit = (m.metadata.targets as unknown[]).some(
        (t) => typeof t === 'string' && t.trim().toLowerCase() === targetLower
      );
      if (hit) return true;
    }
    if (m.replyTo !== null && workerMsgIds.has(m.replyTo)) return true;
    return false;
  });
}

/**
 * Returns the set of lower-cased worker names directly @-mentioned (without Lead) in the latest user message.
 */
export function getLatestDirectUserWorkers(
  messages: Message[],
  leadAgent: AgentProfile | null
): Set<string> {
  if (!leadAgent) return new Set();
  const leadLower = leadAgent.name.trim().toLowerCase();
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.authorType !== 'user') continue;
    const lower = m.mentions.map((name) => name.trim().toLowerCase());
    if (lower.includes(leadLower)) return new Set();
    return new Set(lower.filter((name) => name && name !== leadLower));
  }
  return new Set();
}
