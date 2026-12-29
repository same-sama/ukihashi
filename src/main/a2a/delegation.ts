import type { AgentProfile, Message, Room } from '../../shared/types';

// Adapted from T3 Code delegatedCompletionWakeDetail (see THIRD_PARTY_NOTICES.md).
export const DELEGATED_RESULT_INLINE_BYTES = 16_000;

export function isCoordinatorLead(room: Room, agent: AgentProfile): boolean {
  return room.mode === 'coordinator' &&
    (room.leadAgentId ? room.leadAgentId === agent.id : agent.role === 'lead');
}

export function isWorkerReport(m: Message, lead: AgentProfile): boolean {
  return m.authorType === 'agent' && m.author.toLowerCase() !== lead.name.toLowerCase()
    && !m.metadata.isProgress && !m.metadata.gateReason && !m.metadata.dispatchedTaskId;
}

// Use immutable message IDs, since a single task can have multiple revisions.
// Reserve the budget for unread results before spending any on older context.
export function deferredReports(
  lead: AgentProfile, messages: Message[], render: (message: Message) => string
): Map<number, Message> {
  let remainingBytes = DELEGATED_RESULT_INLINE_BYTES;
  const deferred = new Map<number, Message>();
  for (const message of messages) {
    if (!isWorkerReport(message, lead)) continue;
    const bytes = Buffer.byteLength(render(message));
    if (bytes <= remainingBytes) remainingBytes -= bytes;
    else deferred.set(message.id, message);
  }
  return deferred;
}

// Scope a new delegation, not ordinary chat, handoffs or direct follow-ups.
// Preserve addressed instructions, explicit reply chains and input attachments.
export function workerBrief(
  agent: AgentProfile, unread: Message[], history: Message[], assigned: Set<number>
): Message[] {
  const first = unread.find(m => assigned.has(m.id));
  if (!first) return unread;
  const keep = new Set(assigned);
  for (const m of unread) {
    const addressed = m.mentions.some(name => name.toLowerCase() === agent.name.toLowerCase());
    const sharedInput = m.authorType === 'user' && !m.metadata.targetAgentId && !m.mentions.length;
    const hasFiles = Array.isArray(m.metadata.attachments) && m.metadata.attachments.length > 0;
    if (addressed || m.metadata.gateReason || (sharedInput && (m.id > first.id || hasFiles))) {
      keep.add(m.id);
    }
  }
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (keep.has(m.id) && m.replyTo) keep.add(m.replyTo);
  }
  return history.filter(m => keep.has(m.id));
}
