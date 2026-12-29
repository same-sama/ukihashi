import { createHash, randomBytes } from 'node:crypto';
import type { AgentProfile } from '../../shared/types';
import { resolveAgentByNameOrAlias } from '../../shared/mentions';
import type { UkihashiStore } from '../db/store';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('hex');
const invalid = () => new Error('会话凭证无效或已被接管。请使用当前会话的凭证，或从成员菜单重新接入。');

type Ticket = { hash: string; expires: number; takeover: boolean; previous: string | null };
type Args = Record<string, unknown>;

// These fields identify the caller. For inspect/merge/ask, agentName identifies the target.
const principals: Record<string, string> = {
  ukihashi_read_messages: 'agentName',
  ukihashi_wait_for_turn: 'agentName',
  ukihashi_get_worktree: 'agentName',
  ukihashi_exec_guarded: 'agentName',
  ukihashi_post_message: 'author',
  ukihashi_share_patch: 'author',
  ukihashi_ask_user: 'author',
  ukihashi_update_steps: 'author',
  ukihashi_submit_deliverable: 'author',
  ukihashi_update_task: 'createdBy',
  ukihashi_recruit_agent: 'caller',
  ukihashi_ask_agent: 'caller',
  ukihashi_merge_worktree: 'caller',
  ukihashi_handoff: 'fromAgent',
  ukihashi_resolve_approval: 'coordinatorName',
};

const privileged = new Set([
  'ukihashi_exec_guarded', 'ukihashi_resolve_approval',
  'ukihashi_merge_worktree', 'ukihashi_recruit_agent',
]);

export class MemberSessions {
  private tickets = new Map<string, Ticket>();
  constructor(
    private store: UkihashiStore,
    private busy: (agent: AgentProfile) => boolean,
    private retire: (agent: AgentProfile, disconnect: boolean) => void
  ) {}

  // Only the desktop IPC can mint recovery tickets. Copying never disconnects the member.
  issue(roomId: string, agentId: string, takeover: boolean) {
    const room = this.store.getRoom(roomId);
    const agent = this.store.getAgent(agentId);
    if (!room || room.status === 'stopped') throw new Error('房间已急停，无法接入。');
    if (!agent || agent.roomId !== roomId || agent.provider !== 'mcp_external' || agent.isRemote)
      throw new Error('只能接管本房间的本地外部窗口。');
    if (!takeover && this.busy(agent)) throw new Error('成员仍在使用中，请在更多操作中选择接管会话。');
    const ticket = 'ukt_' + secret();
    this.tickets.set(agentId, {
      hash: digest(ticket),
      expires: Date.now() + 600_000,
      takeover,
      previous: this.store.memberDigest(agentId),
    });
    return ticket;
  }
  disconnect(roomId: string, agentId: string, confirmedBusy: boolean): boolean {
    const agent = this.store.getAgent(agentId);
    if (!agent || agent.roomId !== roomId || agent.provider !== 'mcp_external' || agent.isRemote)
      throw new Error('只能断开本房间的本地外部窗口。');
    if (!confirmedBusy && ['working', 'thinking', 'waiting_approval'].includes(agent.status)) return false;
    this.tickets.delete(agentId);
    this.store.bindMember(agentId, digest(secret()), true);
    this.retire(agent, true);
    return true;
  }

  clearRoom(roomId: string) {
    for (const id of this.tickets.keys()) {
      const member = this.store.getAgent(id);
      if (!member || member.roomId === roomId) this.tickets.delete(id);
    }
  }
  find(roomId: string, key: unknown) {
    if (typeof key !== 'string' || !/^uks_[a-f0-9]{64}$/.test(key)) throw invalid();
    const member = this.store.memberByDigest(digest(key));
    if (!member || member.roomId !== roomId || member.provider !== 'mcp_external') throw invalid();
    return member;
  }
  check(roomId: string, name: string, key: unknown, remote: boolean) {
    if (key !== undefined) {
      const agent = this.find(roomId, key);
      if (agent.name.toLowerCase() !== name.trim().toLowerCase() || !!agent.isRemote !== remote)
        throw invalid();
      return agent;
    }
    const agent = this.store.findAgentByName(roomId, name);
    if (agent && (agent.provider !== 'mcp_external' || !!agent.isRemote !== remote ||
      this.store.memberDigest(agent.id))) throw invalid();
    return agent;
  }
  authorize(tool: string, roomId: string, args: Args, remote: boolean) {
    if (args.sessionTicket !== undefined) throw invalid();
    const field = principals[tool];
    const member = args.sessionKey === undefined ? null : this.find(roomId, args.sessionKey);
    if (member && !!member.isRemote !== remote) throw invalid();
    if (privileged.has(tool) && !member) {
      throw new Error('安全护栏拦截：' + (remote ? '跨机访客' : '特权操作') + '必须提供已绑定的会话凭证 (sessionKey)。');
    }
    if (!field) return member;
    let actor = String(args[field] ?? '').trim();
    if (!actor && member) args[field] = actor = member.name;
    if (!actor && tool === 'ukihashi_ask_agent') actor = 'Lead';
    if (tool === 'ukihashi_update_task' && typeof args.taskId === 'string') {
      const owner = this.store.getTask(args.taskId.trim())?.assignedAgentId;
      if (owner && owner !== member?.id && this.store.memberDigest(owner)) {
        const room = this.store.getRoom(roomId);
        if (
          !member ||
          room?.mode !== 'coordinator' ||
          (room.leadAgentId ? member.id !== room.leadAgentId : member.role !== 'lead')
        )
          throw invalid();
      }
    }
    if (!actor) return member;
    if (['caller', 'fromAgent', 'coordinatorName'].includes(field)) {
      actor = resolveAgentByNameOrAlias(this.store.listAgents(roomId), actor).agent?.name ?? actor;
    }
    const verified = this.check(roomId, actor, args.sessionKey, remote);
    if (verified) {
      // Downstream handlers resolve by name. A duplicate name must never change identity.
      if (privileged.has(tool) && this.store.findAgentByName(roomId, verified.name)?.id !== verified.id)
        throw invalid();
      args[field] = verified.name;
    }
    return verified;
  }
  // Allocate and bind synchronously, before worktree setup or any other await.
  join(roomId: string, requested: string, args: Args, remote: boolean) {
    const room = this.store.getRoom(roomId);
    if (!room || room.status === 'stopped') throw new Error('房间已急停，无法接入。');
    if (args.sessionMode !== undefined && args.sessionMode !== 'new' && args.sessionMode !== 'existing') {
      throw new Error('会话类型必须是 new 或 existing。');
    }
    if (remote && args.sessionMode === 'existing') throw new Error('已有会话仅支持本机接入。');
    const checkMode = (agent: AgentProfile) => {
      if (args.sessionMode !== undefined && (args.sessionMode === 'existing') !== !!agent.existingSession) {
        throw new Error('续听或接管时不能更改会话类型。');
      }
    };
    if (args.sessionKey !== undefined) {
      if (args.sessionTicket !== undefined) throw invalid();
      const agent = this.check(roomId, requested, args.sessionKey, remote)!;
      checkMode(agent);
      return { agent, key: args.sessionKey as string, fresh: false };
    }
    let agent: AgentProfile;
    const key = 'uks_' + secret();
    if (args.sessionTicket !== undefined) {
      const old = this.store.findAgentByName(roomId, requested);
      if (
        remote ||
        !old ||
        old.isRemote ||
        old.provider !== 'mcp_external' ||
        typeof args.sessionTicket !== 'string'
      )
        throw invalid();
      const ticket = this.tickets.get(old.id);
      if (
        !ticket ||
        ticket.expires <= Date.now() ||
        ticket.hash !== digest(args.sessionTicket) ||
        ticket.previous !== this.store.memberDigest(old.id)
      )
        throw invalid();
      if (!ticket.takeover && this.busy(old)) throw new Error('成员已恢复连接，续听未生效。');
      checkMode(old);
      this.tickets.delete(old.id);
      this.store.bindMember(old.id, digest(key));
      this.retire(old, false);
      agent = this.store.updateAgent(old.id, { status: 'idle', sessionId: null })!;
    } else {
      const names = new Set(this.store.listAgents(roomId).map((a) => a.name.trim().toLowerCase()));
      let name = requested;
      for (let n = 2; names.has(name.toLowerCase()); ++n) name = requested + ' ' + n;
      agent = this.store.createAgent({
        roomId,
        name,
        role: room.mode === 'coordinator' ? 'worker' : 'peer',
        provider: 'mcp_external',
        isRemote: remote,
        existingSession: args.sessionMode === 'existing',
      });
      this.store.bindMember(agent.id, digest(key));
    }
    return { agent, key, fresh: args.sessionTicket === undefined };
  }
}
