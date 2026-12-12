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
  return { store, orch, server, room, call, join, wait, close };
}
describe('external conversation ownership', () => {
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
