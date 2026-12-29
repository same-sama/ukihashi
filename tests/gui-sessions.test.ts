import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { extractMentions } from '../src/shared/mentions';
import { buildMemberReconnectPrompt } from '../src/shared/connect-modal';
import { isInternalOrNoiseUserPrompt } from '../src/main/mcp/native-transcript-mirror';
import { describe, expect, it, vi } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import type { UkihashiEvent } from '../src/shared/types';
import { runCli } from '../src/mcp/cli-client';

type Member = { me: { name: string; id: string; role: string }; sessionKey: string };
async function setup(
  mode: 'peer' | 'coordinator' = 'peer',
  file: string | null = null,
  roomId?: string
) {
  const store = await UkihashiStore.create(file);
  const emit = (event: UkihashiEvent) => server.pushEvent(event);
  const wt = new WorktreeManager(store, emit);
  const appr = new ApprovalManager(store, emit);
  const orch = new A2AOrchestrator(store, wt, appr, emit);
  const server: LocalServer = new LocalServer({
    store,
    orchestrator: orch,
    worktreeManager: wt,
    approvalManager: appr,
    emitEvent: emit,
  });
  const room = roomId ? store.getRoom(roomId)! : store.createRoom({ name: 'Session test', mode });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    server.handleToolCall('ukihashi_' + name, { roomId: room.id, ...args });
  const join = (args: Record<string, unknown> = {}) =>
    call('join', { agentName: 'Codex', ...args }) as Promise<Member>;
  const wait = (m: Member) =>
    call('wait_for_turn', { agentName: m.me.name, sessionKey: m.sessionKey, timeoutSec: 10 });
  const close = async () => {
    orch.dispose();
    await server.stop();
    store.close();
  };
  return { store, orch, server, room, call, join, wait, close, wt };
}
describe('external conversation ownership', () => {
  it('requires a bound principal for privileged tools and rejects managed or invented leads', async () => {
    const { store, room, call, orch, join, close } = await setup('coordinator');
    try {
      const lead = store.createAgent({ roomId: room.id, name: 'Chief', role: 'lead', provider: 'claude_cli' });
      store.updateRoom(room.id, { leadAgentId: lead.id, coordinatorWorkerMode: 'auto' });
      const worker = await join();
      await expect(call('post_message', { author: lead.name, body: 'spoof' })).rejects.toThrow('凭证');
      for (const tool of ['resolve_approval', 'exec_guarded', 'merge_worktree', 'recruit_agent']) {
        for (const actor of ['Chief', 'Unknown']) {
          const args = { caller: actor, agentName: actor, coordinatorName: actor };
          await expect(call(tool, args)).rejects.toThrow('sessionKey');
          await expect(call(tool, { ...args, sessionKey: worker.sessionKey })).rejects.toThrow('凭证');
        }
      }
      expect(() => orch.recruitWorkerAgent({ roomId: room.id, agent: 'Codex', caller: 'Unknown' })).toThrow('仅主控');
    } finally { await close(); }
  });
  it.each(['peer', 'coordinator'] as const)(
    'isolates simultaneous joins, cursors, task claims and listeners in %s',
    async (mode) => {
      const { store, orch, server, room, call, join, wait, close } = await setup(mode);
      try {
        const [a, b, c] = await Promise.all([join(), join(), join()]);
        expect([a.me.name, b.me.name, c.me.name]).toEqual(['Codex', 'Codex 2', 'Codex 3']);
        expect(new Set([a.sessionKey, b.sessionKey, c.sessionKey]).size).toBe(3);
        expect(a.sessionKey).toBeTruthy();
        const before = store.getAgent(a.me.id)!;
        await expect(
          call('read_messages', { agentName: a.me.name, sessionKey: b.sessionKey })
        ).rejects.toThrow();
        await expect(call('post_message', { author: a.me.name, body: 'wrong' })).rejects.toThrow();
        await expect(
          call('wait_for_turn', { agentName: a.me.name, sessionKey: b.sessionKey })
        ).rejects.toThrow();
        expect(store.getAgent(a.me.id)).toEqual(before);
        const first = wait(a);
        const second = wait(b);
        await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true));
        const retry = wait(a);
        expect(await first).toMatchObject({ reason: 'superseded' });
        expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true);
        const stale = server.issueSessionTicket(room.id, b.me.id, true);
        const ticket = server.issueSessionTicket(room.id, b.me.id, true);
        expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true);
        await expect(join({ agentName: b.me.name, sessionTicket: stale })).rejects.toThrow();
        const replacement = await join({ agentName: b.me.name, sessionTicket: ticket });
        expect(await second).toMatchObject({ reason: 'superseded' });
        expect(replacement.me.id).toBe(b.me.id);
        await expect(join({ agentName: b.me.name, sessionTicket: ticket })).rejects.toThrow();
        await expect(join({ agentName: b.me.name, sessionKey: b.sessionKey })).rejects.toThrow();
        await expect(wait(b)).rejects.toThrow();
        await expect(
          call('post_message', { author: b.me.name, sessionKey: b.sessionKey, body: 'stale' })
        ).rejects.toThrow();
        expect(orch.isAgentWaiting(room.id, a.me.name)).toBe(true);
        orch.emergencyStopRoom(room.id);
        expect(await retry).toMatchObject({ reason: 'stopped' });
        expect(() => server.issueSessionTicket(room.id, a.me.id, true)).toThrow();
        await expect(join()).rejects.toThrow(/急停/);
      } finally {
        await close();
      }
    }
  );
  it('never inherits a lead, and refuses a credential from a different room', async () => {
    const { store, room, join, server, close } = await setup('coordinator');
    try {
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      const member = await join();
      expect(member.me.name).toBe('Codex 2');
      expect(store.getAgent(member.me.id)?.role).toBe('worker');
      const other = store.createRoom({ name: 'another' });
      await expect(
        server.handleToolCall('ukihashi_join', {
          roomId: other.id,
          agentName: member.me.name,
          sessionKey: member.sessionKey,
        })
      ).rejects.toThrow();
      expect(store.listAgents(other.id)).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it.each([true, false])('rolls back only this delivery and replays it once (waiting=%s)', async (waiting) => {
    const { store, orch, room, join, close } = await setup();
    try {
      const { me } = await join();
      const make = () => store.createTask({ roomId: room.id, title: 'sample', createdBy: 'user', assignedAgentId: me.id });
      const task = make(), unrelated = make();
      store.updateTask(unrelated.id, { status: 'in_progress' });
      const receive = () => orch.waitForTurn(room.id, me.name, 3);
      const pending = waiting ? receive() : null;
      if (waiting) await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, me.name)).toBe(true));
      await orch.dispatchTask(room.id, task.id, me.id);
      const first = await (pending ?? receive());
      expect(store.getTask(task.id)?.status).toBe('in_progress');
      const undo = () => orch.rollbackDelivery(room.id, me.name, first);
      undo();
      expect(store.getTask(task.id)?.status).toBe('queued');
      expect(store.getTask(unrelated.id)?.status).toBe('in_progress');
      const retry = await receive();
      expect(retry.unreadMessages).toEqual(first.unreadMessages);
      undo();
      expect(store.getAgent(me.id)?.lastReadMessageId).toBe(retry.agent.lastReadMessageId);
      expect(store.getTask(task.id)?.status).toBe('in_progress');
      store.updateTask(task.id, { status: 'review' });
      orch.rollbackDelivery(room.id, me.name, retry);
      expect(store.getTask(task.id)?.status).toBe('review');
    } finally { await close(); }
  });

  it('ignores stale rollbacks after newer deliveries and takeover', async () => {
    const { store, orch, room, join, close, server } = await setup();
    try {
      const { me } = await join();
      const dispatch = async () => {
        const task = store.createTask({ roomId: room.id, title: 'new', createdBy: 'user' });
        await orch.dispatchTask(room.id, task.id, me.id);
        return orch.waitForTurn(room.id, me.name, 3);
      };
      const first = await dispatch(), second = await dispatch();
      orch.rollbackDelivery(room.id, me.name, first);
      expect(store.getAgent(me.id)?.lastReadMessageId).toBe(second.agent.lastReadMessageId);
      await join({agentName:me.name, sessionTicket:server.issueSessionTicket(room.id,me.id,true)});
      const before = store.getAgent(me.id);
      orch.rollbackDelivery(room.id, me.name, second);
      expect(store.getAgent(me.id)).toEqual(before);
      expect(store.listTasks(room.id).every(t => t.status === 'in_progress')).toBe(true);
    } finally { await close(); }
  });

  it('routes mentions and dispatched tasks only to the selected session', async () => {
    const { store, orch, room, call, join, wait, close } = await setup();
    try {
      const a = await join(),
        b = await join();
      const members = store.listAgents(room.id);
      expect(extractMentions('@Codex 2 请处理', members)).toEqual(['Codex 2']);
      expect(extractMentions('@Codex 2 和 @Codex', members).sort()).toEqual(['Codex', 'Codex 2']);
      const t = store.createTask({
        roomId: room.id,
        title: 'only second',
        createdBy: 'user',
        assignedAgentId: b.me.id,
      });
      const first = wait(a),
        second = wait(b);
      await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true));
      await orch.dispatchTask(room.id, t.id, b.me.id);
      expect(await second).toMatchObject({ woken: true, agent: { id: b.me.id } });
      expect(orch.isAgentWaiting(room.id, a.me.name)).toBe(true);
      expect(store.getAgent(a.me.id)?.lastReadMessageId).toBe(0);
      expect(store.getAgent(b.me.id)?.lastReadMessageId).toBeGreaterThan(0);
      expect(store.getTask(t.id)).toMatchObject({ assignedAgentId: b.me.id, status: 'in_progress' });
      await expect(
        call('update_task', { taskId: t.id, status: 'done', sessionKey: a.sessionKey })
      ).rejects.toThrow();
      await call('update_task', { taskId: t.id, status: 'done', sessionKey: b.sessionKey });
      expect(store.getTask(t.id)?.status).toBe('done');
      orch.emergencyStopRoom(room.id);
      expect(await first).toMatchObject({ reason: 'stopped' });
    } finally {
      await close();
    }
  });

  it('protects CLI, legacy HTTP, and native lifecycle events on takeover', async () => {
    const { server, store, room, join, close } = await setup();
    try {
      const a = await join();
      const b = await join();
      const cli = (args: string[]) =>
        runCli(args, {
          log: () => {},
          callTool: async (name, args) =>
            server.handleToolCall(name, args) as Promise<Record<string, unknown>>,
        });
      const cmd = ['post', room.id, b.me.name, '[NO_ACTION] cli'];
      await expect(cli([...cmd, '--session', a.sessionKey])).rejects.toThrow();
      await cli([...cmd, '--session', b.sessionKey]);
      expect(store.listMessages(room.id, 0).at(-1)?.author).toBe(b.me.name);
      const headers = {
        Authorization: 'Bearer ' + store.ensureLocalToken(),
        'Content-Type': 'application/json',
      };
      const base = 'http://127.0.0.1:' + (await server.start(0));
      const post = (key: string) =>
        fetch(base + '/api/rooms/' + room.id + '/messages', {
          method: 'POST',
          headers: { ...headers, 'X-Ukihashi-Session': key },
          body: JSON.stringify({ author: b.me.name, body: '[NO_ACTION] rest' }),
        });
      expect((await post(a.sessionKey)).status).toBe(403);
      expect((await post(b.sessionKey)).status).toBe(201);
      const hook = {
        roomId: room.id,
        source: 'codex',
        sessionId: 'session-B',
        agentName: b.me.name,
        phase: 'tool_use',
        toolName: 'Bash',
      };
      expect(server.handleHookEvent(hook).matched).toBe(0);
      expect(server.handleHookEvent({ ...hook, sessionKey: b.sessionKey }).matched).toBe(1);
      expect(server.handleHookEvent(hook).matched).toBe(1);
      const ticket = server.issueSessionTicket(room.id, b.me.id, true);
      const result = (await cli(['join', room.id, b.me.name, '--ticket', ticket])) as Member;
      expect(result.me.id).toBe(b.me.id);
      expect(result.sessionKey).not.toBe(b.sessionKey);
      expect(server.handleHookEvent(hook).matched).toBe(0);
      expect(server.handleHookEvent({ ...hook, sessionKey: b.sessionKey }).matched).toBe(0);
      expect((await post(b.sessionKey)).status).toBe(403);
      expect(
        JSON.stringify([
          store.listAgents(room.id),
          store.listMessages(room.id, 0),
          server.getRoomActivities(room.id),
        ])
      ).not.toMatch(/uk[st]_[a-f0-9]{64}/);
    } finally {
      await close();
    }
  });

  it('resumes only a detached member, checks again on redemption and expires unused tickets', async () => {
    const { server, orch, room, wait, join, close } = await setup();
    try {
      const a = await join();
      const ticket = server.issueSessionTicket(room.id, a.me.id, false);
      for (const locale of ['zh-CN', 'en-US', 'ja-JP'] as const) {
        const prompt = buildMemberReconnectPrompt({
          roomId: room.id,
          agentName: a.me.name,
          ticket,
          locale,
        });
        expect(isInternalOrNoiseUserPrompt(prompt)).toBe(true);
        expect(prompt.indexOf('CLI ·')).toBeLessThan(prompt.indexOf('MCP ·'));
        expect(prompt).toContain('wait --timeout 0 --max-reconnect 0');
        expect(prompt).toContain('--ticket ' + ticket);
        expect(prompt).toContain('"sessionTicket":"' + ticket + '"');
      }
      const requested = { agentName: a.me.name, sessionTicket: ticket };
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601000);
      try {
        await expect(join(requested)).rejects.toThrow();
      } finally {
        clock.mockRestore();
      }
      const next = await join({ sessionTicket: server.issueSessionTicket(room.id, a.me.id, false) });
      expect(next.me.id).toEqual(a.me.id);
      expect((await join({ sessionKey: next.sessionKey })).me.id).toEqual(a.me.id);
      const resume = server.issueSessionTicket(room.id, a.me.id, false);
      const listening = wait(next);
      await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, a.me.name)).toBe(true));
      expect(() => server.issueSessionTicket(room.id, a.me.id, false)).toThrow();
      await expect(join({ sessionTicket: resume })).rejects.toThrow();
      orch.emergencyStopRoom(room.id);
      await listening;
    } finally {
      await close();
    }
  });
  it('disconnects one GUI, revokes all outstanding tickets and stays disconnected across restart', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-disconnect-'));
    const file = path.join(dir, 'db.sqlite3');
    let ctx = await setup('peer', file);
    try {
      const { room, server, orch, store } = ctx;
      const a = await ctx.join();
      const b = await ctx.join();
      const pending = ctx.wait(a);
      const other = ctx.wait(b);
      await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true));
      const ticket = server.issueSessionTicket(room.id, a.me.id, true);
      expect(server.disconnectMember(room.id, a.me.id)).toBe(true);
      expect(await pending).toMatchObject({ woken: false, reason: 'stopped', unreadMessages: [] });
      expect(orch.isAgentWaiting(room.id, b.me.name)).toBe(true);
      expect(store.getRoom(room.id)?.status).toBe('active');
      await expect(ctx.join({ sessionTicket: ticket })).rejects.toThrow();
      await expect(ctx.wait(a)).rejects.toThrow();
      await expect(ctx.call('wait_for_turn', { agentName: a.me.name })).rejects.toThrow();
      expect(store.getAgent(a.me.id)).toMatchObject({ memberBinding: 'disconnected', status: 'idle' });
      expect(await orch.wakeAgent(room, store.getAgent(a.me.id)!, 'manual')).toBe(false);
      expect(store.listMessages(room.id)).toEqual([]);
      server.disconnectMember(room.id, b.me.id);
      await other;
      await ctx.close();
      ctx = await setup('peer', file, room.id);
      expect(ctx.store.getAgent(a.me.id)?.memberBinding).toBe('disconnected');
      await expect(ctx.wait(a)).rejects.toThrow();
      const next = ctx.server.issueSessionTicket(room.id, a.me.id);
      expect(ctx.store.getAgent(a.me.id)?.memberBinding).toBe('disconnected');
      const restored = await ctx.join({ sessionTicket: next });
      expect(restored.me.id).toBe(a.me.id);
      expect(ctx.store.getAgent(a.me.id)?.memberBinding).toBe('bound');
      expect(ctx.store.listAgents(room.id)).toHaveLength(2);
      await expect(ctx.wait(a)).rejects.toThrow();
    } finally {
      await ctx.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('requires busy confirmation, respects member boundaries and blocks old name-only listeners', async () => {
    const { server, room, store, close, call } = await setup();
    try {
      const agent = store.createAgent({ roomId: room.id, name: 'Legacy', provider: 'mcp_external' });
      const managed = store.createAgent({ roomId: room.id, name: 'Managed', provider: 'codex_cli' });
      const remote = store.createAgent({ roomId: room.id, name: 'Remote', provider: 'mcp_external', isRemote: true });
      expect(() => server.disconnectMember('another', agent.id, true)).toThrow();
      expect(() => server.disconnectMember(room.id, managed.id, true)).toThrow();
      expect(() => server.disconnectMember(room.id, remote.id, true)).toThrow();
      store.updateAgent(agent.id, { status: 'working' });
      expect(server.disconnectMember(room.id, agent.id)).toBe(false);
      expect(store.getAgent(agent.id)?.status).toBe('working');
      expect(server.disconnectMember(room.id, agent.id, true)).toBe(true);
      await expect(call('post_message', { author: 'Legacy', body: 'stale' })).rejects.toThrow();
      await expect(call('wait_for_turn', { agentName: 'Legacy' })).rejects.toThrow();
    } finally {
      await close();
    }
  });

  it('persists only key digests, retains unread messages and invalidates tickets across restarts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-rejoin-'));
    const file = path.join(dir, 'db.sqlite3');
    let ctx = await setup('peer', file);
    try {
      const member = await ctx.join();
      const ticket = ctx.server.issueSessionTicket(ctx.room.id, member.me.id, true);
      const message = ctx.store.createMessage({
        roomId: ctx.room.id,
        author: 'User',
        authorType: 'user',
        body: '@Codex check',
        mentions: ['Codex'],
      });
      await ctx.close();
      const bytes = fs.readFileSync(file);
      expect(bytes.includes(member.sessionKey)).toBe(false);
      expect(bytes.includes(ticket)).toBe(false);
      ctx = await setup('peer', file, ctx.room.id);
      await expect(ctx.join({ sessionTicket: ticket })).rejects.toThrow();
      expect((await ctx.join({ sessionKey: member.sessionKey })).me.id).toBe(member.me.id);
      expect(ctx.store.getAgent(member.me.id)?.lastReadMessageId).toBe(0);
      expect(await ctx.wait(member)).toMatchObject({
        woken: true,
        unreadMessages: [{ id: message.id }],
      });
      expect(ctx.store.getAgent(member.me.id)?.lastReadMessageId).toBe(message.id);
    } finally {
      await ctx.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('cannot deliver a pending wake to an old waiter after takeover', async () => {
    const { store, server, room, orch, join, wait, close } = await setup();
    try {
      const a = await join();
      const old = wait(a);
      await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, a.me.name)).toBe(true));
      let proceed!: () => void;
      const pause = new Promise<void>((resolve) => {
        proceed = resolve;
      });
      const original = orch.consumePendingHandoffForAgent.bind(orch);
      const handoff = vi
        .spyOn(orch, 'consumePendingHandoffForAgent')
        .mockImplementationOnce(async (...args) => {
          await pause;
          return original(...args);
        });
      const posted = orch.postMessageAndDispatch({
        roomId: room.id,
        author: 'User',
        authorType: 'user',
        body: '@Codex pending wake',
      });
      await vi.waitFor(() => expect(handoff).toHaveBeenCalled());
      const next = await join({ sessionTicket: server.issueSessionTicket(room.id, a.me.id, true) });
      proceed();
      await posted;
      expect(await old).toMatchObject({ reason: 'superseded', unreadMessages: [] });
      expect(store.getAgent(a.me.id)?.lastReadMessageId).toBe(0);
      expect(await wait(next)).toMatchObject({
        woken: true,
        unreadMessages: [{ body: '@Codex pending wake' }],
      });
    } finally {
      await close();
    }
  });
});

describe('joining a running GUI conversation', () => {
  it.each(['peer', 'coordinator'] as const)(
    'leaves work alone until explicit wait in %s',
    async (mode) => {
      const { store, orch, server, room, call, join, wait, close } = await setup(mode);
      try {
        store.createMessage({
          roomId: room.id,
          author: 'User',
          authorType: 'user',
          body: 'old history',
        });
        const member = await join({ sessionMode: 'existing' });
        const auth = { sessionKey: member.sessionKey, agentName: member.me.name };
        expect(member).toMatchObject({
          sessionMode: 'existing',
          workspace: { preserveCurrent: true, yourWorkDir: null, isScratch: false },
        });
        expect(JSON.stringify(member)).not.toContain('old history');
        expect(JSON.stringify(member)).not.toContain(room.scratchPath!);
        expect(store.listMessages(room.id, 0)).toHaveLength(1);
        const a = store.getAgent(member.me.id)!;
        expect(a).toMatchObject({ existingSession: true, worktreePath: null, status: 'idle' });
        expect(await call('get_worktree', auth)).toMatchObject({
          preserveCurrent: true,
          worktreePath: null,
        });
        await expect(call('exec_guarded', { ...auth, command: 'pwd' })).rejects.toThrow(/原窗口/);
        expect(await orch.wakeAgent(room, a, 'manual')).toBe(false);
        const task = store.createTask({ roomId: room.id, title: 'later', createdBy: 'user' });
        expect((await orch.dispatchTask(room.id, task.id, a.id)).woken).toBe(false);
        const hook = {
          ...auth,
          roomId: room.id,
          source: 'claude',
          sessionId: 'original',
          phase: 'stopped',
          forceWait: true,
          waitSec: 60,
        };
        expect(await server.handleHookEventAsync(hook)).toMatchObject({ matched: 0 });
        expect(server.getBoundHookSession('claude', 'original')).toBeNull();
        expect(orch.isAgentWaiting(room.id, a.name)).toBe(false);
        await call('read_messages', auth);
        await call('post_message', {
          sessionKey: member.sessionKey,
          author: a.name,
          body: 'still working',
          isProgress: true,
        });
        expect(store.getAgent(a.id)).toMatchObject({
          status: 'idle',
          lastReadMessageId: a.lastReadMessageId,
        });
        expect(store.getTask(task.id)?.status).toBe('queued');
        const delivered = await wait(member);
        expect(delivered).toMatchObject({
          woken: true,
          worktreePath: null,
          workspace: { isScratch: false, projectDir: null },
        });
        expect(JSON.stringify(delivered)).not.toContain('old history');
        expect(store.getTask(task.id)?.status).toBe('in_progress');
        const listener = wait(member);
        await vi.waitFor(() => expect(orch.isAgentWaiting(room.id, a.name)).toBe(true));
        await orch.postMessageAndDispatch({
          roomId: room.id,
          author: 'User',
          authorType: 'user',
          body: '@Codex follow up',
        });
        expect(await listener).toMatchObject({ woken: true, worktreePath: null });
        orch.emergencyStopRoom(room.id);
        await expect(join({ sessionMode: 'existing' })).rejects.toThrow(/急停/);
      } finally {
        await close();
      }
    }
  );

  it('does not change a dirty branch, even on worktree refresh, dispatch, or rejoin', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-active-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    const { store, room, wt, orch, server, join, close } = await setup();
    try {
      git('init', '-b', 'main');
      fs.writeFileSync(path.join(dir, 'draft.md'), 'committed');
      git('add', 'draft.md');
      git('-c', 'user.name=Tester', '-c', 'user.email=qa@example.invalid', 'commit', '-m', 'initial');
      git('switch', '-qc', 'in-progress');
      fs.writeFileSync(path.join(dir, 'draft.md'), 'not committed');
      fs.writeFileSync(path.join(dir, 'scratch.txt'), 'private');
      const state = () => [
        git('worktree', 'list', '--porcelain'),
        git('diff'),
        git('status', '--porcelain'),
        git('branch', '--show-current'),
      ];
      const before = state();
      const updated = store.updateRoom(room.id, {
        repoPath: dir,
        autoWorktree: true,
        baseBranch: 'main',
      })!;
      const cli = (await runCli(['join-existing', room.id, 'Codex'], {
        log: () => {},
        callTool: async (name, args) =>
          server.handleToolCall(name, args, undefined, { clientMode: 'cli' }) as Promise<
            Record<string, unknown>
          >,
      })) as Member;
      expect(JSON.stringify(cli)).not.toContain(dir);
      const a = store.getAgent(cli.me.id)!;
      await wt.ensureWorktree(updated, a);
      await wt.reconcileRoomAgentsForRepo(updated);
      await wt.inspectRoomWorktrees(updated, [a]);
      await expect(wt.createWorktree(updated, { agentId: a.id })).rejects.toThrow(/已有会话/);
      await expect(wt.switchAgentWorktree(updated, a.id, 'wt')).rejects.toThrow(/已有会话/);
      const task = store.createTask({
        roomId: room.id,
        title: 'no branch',
        createdBy: 'user',
        assignedAgentId: a.id,
      });
      await expect(wt.createWorktree(updated, { taskId: task.id })).rejects.toThrow(/已有会话/);
      await expect(
        orch.dispatchTask(room.id, task.id, a.id, { isolatedWorktree: true })
      ).rejects.toThrow(/已有会话/);
      expect(store.getTask(task.id)?.status).toBe('todo');
      expect((await join({ sessionKey: cli.sessionKey })).me.id).toBe(a.id);
      const ticket = server.issueSessionTicket(room.id, a.id, true);
      await expect(join({ sessionTicket: ticket, sessionMode: 'new' })).rejects.toThrow();
      expect(await join({ sessionTicket: ticket })).toMatchObject({
        sessionMode: 'existing',
        me: { id: a.id },
      });
      expect(store.listWorktrees(room.id)).toHaveLength(0);
      expect(state()).toEqual(before);
      expect(fs.readFileSync(path.join(dir, 'scratch.txt'), 'utf8')).toBe('private');
    } finally {
      await close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists the mode across restarts and refuses invalid or remote opt-ins', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-existing-db-'));
    const file = path.join(dir, 'db.sqlite3');
    let ctx = await setup('peer', file);
    try {
      await expect(ctx.join({ sessionMode: 'invalid' })).rejects.toThrow();
      await expect(
        ctx.server.handleToolCall(
          'ukihashi_join',
          { roomId: ctx.room.id, agentName: 'Codex', sessionMode: 'existing' },
          undefined,
          { isRemote: true }
        )
      ).rejects.toThrow();
      expect(ctx.store.listAgents(ctx.room.id)).toHaveLength(0);
      const a = await ctx.join({ sessionMode: 'existing' });
      await ctx.close();
      ctx = await setup('peer', file, ctx.room.id);
      expect(await ctx.join({ sessionKey: a.sessionKey })).toMatchObject({
        sessionMode: 'existing',
        me: { id: a.me.id },
      });
      await expect(ctx.join({ sessionKey: a.sessionKey, sessionMode: 'new' })).rejects.toThrow();
      expect(await ctx.join()).toMatchObject({ sessionMode: 'new', me: { name: 'Codex 2' } });
    } finally {
      await ctx.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
