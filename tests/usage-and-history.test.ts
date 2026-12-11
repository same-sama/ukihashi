import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAgentAdapter } from '../src/main/a2a/adapters';
import { ApprovalManager } from '../src/main/policy/guardrail';
import {
  parseAntigravityJsonLine,
  parseClaudeJsonLine,
  parseCodexJsonLine,
  parseDeepSeekJsonLine,
} from '../src/main/a2a/cli-drivers';
import { UkihashiStore } from '../src/main/db/store';
import { parseNativeTranscriptUsageEvent } from '../src/main/mcp/native-transcript-mirror';
import {
  estimateUsageCostUsd,
  formatCompactTokens,
  formatUsdCost,
  normalizeTokenUsage,
} from '../src/shared/usage';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

describe('shared usage helpers', () => {
  it('formats token counts, costs, and estimates known model cost', () => {
    expect(formatCompactTokens(420)).toBe('420');
    expect(formatCompactTokens(1450)).toBe('1.45k');
    expect(formatCompactTokens(18420)).toBe('18.4k');
    expect(formatCompactTokens(1_250_000)).toBe('1.25M');

    expect(formatUsdCost(null)).toBeNull();
    expect(formatUsdCost(0.001)).toBe('<$0.01');
    expect(formatUsdCost(0.125)).toBe('$0.125');
    expect(formatUsdCost(2.5)).toBe('$2.50');

    const usage = normalizeTokenUsage({
      inputTokens: 100_000,
      cachedInputTokens: 50_000,
      outputTokens: 10_000,
    });
    expect(usage.totalTokens).toBe(110_000);
    const est = estimateUsageCostUsd('claude-sonnet-4-5', usage);
    expect(est).toBeCloseTo(0.315, 4);
  });
});

describe('CLI & native transcript token parsing', () => {
  it('extracts Codex turn.completed and token_count usage', () => {
    const turnDone = parseCodexJsonLine(
      JSON.stringify({
        type: 'turn.completed',
        usage: { input_tokens: 1200, cached_input_tokens: 400, output_tokens: 350 },
      })
    );
    expect(turnDone?.usageIsFinal).toBe(true);
    expect(turnDone?.usage?.inputTokens).toBe(1200);
    expect(turnDone?.usage?.cachedInputTokens).toBe(400);
    expect(turnDone?.usage?.outputTokens).toBe(350);
    expect(turnDone?.usage?.totalTokens).toBe(1550);

    const tc = parseCodexJsonLine(
      JSON.stringify({
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 500, output_tokens: 120, total_tokens: 620 } },
        },
      })
    );
    expect(tc?.usage?.totalTokens).toBe(620);
  });

  it('extracts Claude assistant usage and final result cost', () => {
    const step = parseClaudeJsonLine(
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: 'Working...' }],
          usage: { input_tokens: 800, cache_read_input_tokens: 200, output_tokens: 100 },
        },
      })
    );
    expect(step?.usageIsFinal).toBe(false);
    expect(step?.usage?.totalTokens).toBe(1100);

    const res = parseClaudeJsonLine(
      JSON.stringify({
        type: 'result',
        result: 'Done!',
        total_cost_usd: 0.042,
        usage: {
          input_tokens: 2000,
          cache_creation_input_tokens: 300,
          cache_read_input_tokens: 500,
          output_tokens: 400,
        },
      })
    );
    expect(res?.usageIsFinal).toBe(true);
    expect(res?.usage).toMatchObject({ inputTokens: 2800, cachedInputTokens: 500, cacheWriteTokens: 300, totalTokens: 3200 });
    expect(res?.usage?.costUsd).toBe(0.042);
  });

  it('counts cached input exactly once for Claude Messages API and native session turns', async () => {
    const usage = { input_tokens: 2000, cache_creation_input_tokens: 300, cache_read_input_tokens: 500, output_tokens: 400 };
    const message = { id: 'fixture', model: 'claude-sonnet-4', content: [{ type: 'text', text: 'Done' }], usage };
    const expected = { inputTokens: 2800, cachedInputTokens: 500, cacheWriteTokens: 300, totalTokens: 3200 };
    const event = parseNativeTranscriptUsageEvent('claude', 'native-test', JSON.stringify({ type: 'assistant', message }), 1);
    expect(event?.usage).toMatchObject(expected);
    const store = await UkihashiStore.create(null);
    const response = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(message));
    try {
      const room = store.createRoom({ name: 'Synthetic API' });
      const agent = store.createAgent({ roomId: room.id, name: 'Claude', provider: 'openai_api',
        baseUrl: 'https://api.anthropic.com/v1', apiKey: 'fixture', model: message.model });
      const onUsage = vi.fn();
      await runAgentAdapter({ room, agent, allAgents: [agent], recentMessages: [], unreadMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        onChunk: () => {}, registerProcess: () => {}, onUsage });
      expect(response).toHaveBeenCalledTimes(1);
      expect(onUsage).toHaveBeenCalledWith(expect.objectContaining(expected));
    } finally { response.mockRestore(); store.close(); }
  });

  it('extracts Antigravity & DeepSeek JSON line usage and native transcript usage events', () => {
    const agy = parseAntigravityJsonLine(
      JSON.stringify({
        conversation_id: 'conv-1',
        text_delta: 'hi',
        input_tokens: 3000,
        cache_read_tokens: 1500,
        output_tokens: 250,
      })
    );
    expect(agy?.usage?.inputTokens).toBe(3000);
    expect(agy?.usage?.cachedInputTokens).toBe(1500);
    expect(agy?.usage?.outputTokens).toBe(250);

    const ds = parseDeepSeekJsonLine(
      JSON.stringify({
        type: 'result',
        result: 'ok',
        usage: { prompt_tokens: 900, completion_tokens: 150, prompt_cache_hit_tokens: 300 },
      })
    );
    expect(ds?.usageIsFinal).toBe(true);
    expect(ds?.usage?.totalTokens).toBe(1050);

    const nativeAgy = parseNativeTranscriptUsageEvent(
      'antigravity',
      'sess-1',
      JSON.stringify({
        step_index: 5,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-09T10:00:00Z',
        model: 'gemini-3-pro',
        input_tokens: 4200,
        cache_read_tokens: 2100,
        output_tokens: 380,
      }),
      5
    );
    expect(nativeAgy?.usage.totalTokens).toBe(4580);
    expect(nativeAgy?.model).toBe('gemini-3-pro');

    const nativeCodex = parseNativeTranscriptUsageEvent(
      'codex',
      'sess-2',
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-09T10:01:00Z',
        payload: {
          type: 'token_count',
          info: {
            last_token_usage: {
              input_tokens: 1800,
              cached_input_tokens: 900,
              output_tokens: 420,
              reasoning_output_tokens: 120,
              total_tokens: 2220,
            },
          },
        },
      }),
      12
    );
    expect(nativeCodex?.usage.totalTokens).toBe(2220);
    expect(nativeCodex?.usage.reasoningTokens).toBe(120);
  });
});

describe('UkihashiStore usage_records & cross-room project history', () => {
  it('migrates old Claude parser rows once and preserves manually supplied or ambiguous usage', async () => {
    const dbPath = path.join(makeTempDir('ukihashi-old-usage-'), 'data.sqlite');
    const old = await UkihashiStore.create(dbPath);
    const room = old.createRoom({ name: 'Old usage' });
    const usage = { roomId: room.id, agentName: 'Member', inputTokens: 2000, outputTokens: 400,
      cachedInputTokens: 500, cacheWriteTokens: 300, costUsd: 0.042 };
    old.recordUsage({ ...usage, provider: 'claude_cli', source: 'adapter' });
    old.recordUsage({ ...usage, provider: 'claude_cli', source: 'manual' });
    old.recordUsage({ ...usage, provider: 'openai_api', source: 'adapter' });
    old.close();
    const SQL = await initSqlJs();
    const raw = new SQL.Database(fs.readFileSync(dbPath));
    raw.run("DELETE FROM settings WHERE key = 'anthropic_input_v1'");
    fs.writeFileSync(dbPath, raw.export());
    raw.close();
    for (let i = 0; i < 2; i++) {
      const current = await UkihashiStore.create(dbPath);
      try {
        const records = current.listUsageRecords({ roomId: room.id });
        expect(records).toHaveLength(3);
        for (const rec of records) {
          const known = rec.source === 'adapter' && rec.provider === 'claude_cli';
          expect(rec).toMatchObject({ inputTokens: known ? 2800 : 2000, totalTokens: known ? 3200 : 2400, costUsd: 0.042 });
        }
      } finally { current.close(); }
    }
  });

  it('respects the explicit task even when another task matches the author, title and time', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'History' });
      const worker = store.createAgent({ roomId: room.id, name: 'Worker', provider: 'mock' });
      const input = { roomId: room.id, assignedAgentId: worker.id, createdBy: 'User' };
      const first = store.createTask({ ...input, title: 'Task alpha' });
      const second = store.createTask({ ...input, title: 'Task bravo' });
      const post = store.createMessage({ roomId: room.id, author: worker.name, authorType: 'agent', body: first.title,
        metadata: { taskId: second.id, deliverable: { author: worker.name, summary: 'Deliverable' } } });
      const legacy = store.createMessage({ roomId: room.id, author: 'User', authorType: 'user', body: first.title });
      const entries = store.getProjectHistory(room.id, 'room')!.entries;
      const a = entries.find(e => e.task.id === first.id)!;
      const b = entries.find(e => e.task.id === second.id)!;
      expect(a.deliverables).toHaveLength(0);
      expect(a.relatedMessages.map(m => m.id)).toEqual([legacy.id]);
      expect(b.deliverables.map(d => d.messageId)).toEqual([post.id]);
    } finally { store.close(); }
  });

  it('tracks completedAt, aggregates per-task and per-member tokens, and builds cross-room project history', async () => {
    const store = await UkihashiStore.create(null);
    const projectDir = makeTempDir('ukihashi-proj-');
    const otherDir = makeTempDir('ukihashi-other-');

    const roomA = store.createRoom({ name: 'Room A', repoPath: projectDir });
    const roomB = store.createRoom({ name: 'Room B', repoPath: projectDir });
    const roomOther = store.createRoom({ name: 'Other Project Room', repoPath: otherDir });

    const codexA = store.createAgent({
      roomId: roomA.id,
      name: 'Codex',
      provider: 'codex_app_server',
      model: 'gpt-5',
    });
    const claudeA = store.createAgent({
      roomId: roomA.id,
      name: 'Claude',
      provider: 'claude_cli',
      model: 'claude-sonnet-4-5',
    });
    const codexB = store.createAgent({
      roomId: roomB.id,
      name: 'Codex',
      provider: 'codex_app_server',
      model: 'gpt-5',
    });

    const task1 = store.createTask({
      roomId: roomA.id,
      title: 'Implement auth flow',
      description: 'Add OAuth callback handler',
      assignedAgentId: codexA.id,
      createdBy: 'User',
    });
    expect(task1.completedAt).toBeNull();

    const done1 = store.updateTask(task1.id, { status: 'done' })!;
    expect(done1.completedAt).toBeTruthy();
    const reopened1 = store.updateTask(task1.id, { status: 'todo' })!;
    expect(reopened1.completedAt).toBeNull();
    store.updateTask(task1.id, { status: 'done', modelActual: 'gpt-5 · high' });

    const task2 = store.createTask({
      roomId: roomB.id,
      title: 'Fix CSS dark mode',
      assignedAgentId: codexB.id,
      createdBy: 'User',
    });
    store.updateTask(task2.id, { status: 'done' });

    const taskOther = store.createTask({
      roomId: roomOther.id,
      title: 'Unrelated project task',
      createdBy: 'User',
    });
    store.updateTask(taskOther.id, { status: 'done' });

    store.createMessage({
      roomId: roomA.id,
      author: 'Codex',
      authorType: 'agent',
      body: 'Completed OAuth handler',
      metadata: {
        dispatchedTaskId: task1.id,
        deliverable: {
          author: 'Codex',
          summary: 'Added OAuth callback and unit tests',
          filesModified: ['src/auth.ts', 'tests/auth.test.ts'],
          artifacts: [],
          verification: 'npm test passed',
        },
      },
    });
    store.createMessage({
      roomId: roomB.id,
      author: 'Antigravity',
      authorType: 'agent',
      body: 'Standalone report',
      metadata: {
        deliverable: {
          author: 'Antigravity',
          summary: 'Audited bundle size',
          filesModified: ['vite.config.ts'],
          artifacts: [],
          verification: 'Checked dist/',
        },
      },
    });

    store.recordUsage({
      roomId: roomA.id,
      taskId: task1.id,
      agentId: codexA.id,
      agentName: 'Codex',
      provider: 'codex_app_server',
      model: 'gpt-5',
      inputTokens: 15000,
      outputTokens: 5000,
      cachedInputTokens: 4000,
      costUsd: 0.08,
    });
    store.recordUsage({
      roomId: roomA.id,
      taskId: task1.id,
      agentId: claudeA.id,
      agentName: 'Claude',
      provider: 'claude_cli',
      model: 'claude-sonnet-4-5',
      inputTokens: 6000,
      outputTokens: 2000,
      costUsd: 0.048,
    });
    store.recordUsage({
      roomId: roomA.id,
      taskId: null,
      agentId: claudeA.id,
      agentName: 'Claude',
      provider: 'claude_cli',
      model: 'claude-sonnet-4-5',
      inputTokens: 1000,
      outputTokens: 500,
    });
    store.recordUsage({
      roomId: roomB.id,
      taskId: task2.id,
      agentId: codexB.id,
      agentName: 'Codex',
      provider: 'codex_app_server',
      model: 'gpt-5',
      inputTokens: 8000,
      outputTokens: 2000,
    });

    const roomUsage = store.getRoomUsageSummary(roomA.id);
    expect(roomUsage.totals.totalTokens).toBe(29500);
    expect(roomUsage.byTask[task1.id].totalTokens).toBe(28000);
    expect(roomUsage.byTask[task1.id].byMember).toHaveLength(2);
    expect(roomUsage.byTask[task1.id].byMember[0].agentName).toBe('Codex');
    expect(roomUsage.byTask[task1.id].byMember[0].totalTokens).toBe(20000);
    expect(roomUsage.byTask[task1.id].byMember[1].agentName).toBe('Claude');
    expect(roomUsage.byTask[task1.id].byMember[1].totalTokens).toBe(8000);
    expect(roomUsage.unassigned.totalTokens).toBe(1500);

    const projHistory = store.getProjectHistory(roomA.id, 'project')!;
    expect(projHistory.scope).toBe('project');
    expect(projHistory.roomCount).toBe(2);
    expect(projHistory.entries).toHaveLength(2);
    expect(projHistory.entries.some((e) => e.task.id === taskOther.id)).toBe(false);
    expect(projHistory.usageTotals.totalTokens).toBe(39500);
    expect(projHistory.memberBreakdown[0].agentName).toBe('Codex');
    expect(projHistory.memberBreakdown[0].totalTokens).toBe(30000);
    expect(projHistory.memberBreakdown[0].taskCount).toBe(2);
    expect(projHistory.standaloneDeliverables).toHaveLength(1);
    expect(projHistory.standaloneDeliverables[0].deliverable.summary).toContain('Audited bundle');

    const task1Entry = projHistory.entries.find((e) => e.task.id === task1.id)!;
    expect(task1Entry.deliverables).toHaveLength(1);
    expect(task1Entry.deliverables[0].filesModified).toEqual(['src/auth.ts', 'tests/auth.test.ts']);
    expect(task1Entry.usage?.byMember).toHaveLength(2);

    const roomOnlyHistory = store.getProjectHistory(roomA.id, 'room')!;
    expect(roomOnlyHistory.scope).toBe('room');
    expect(roomOnlyHistory.roomCount).toBe(1);
    expect(roomOnlyHistory.entries).toHaveLength(1);
    expect(roomOnlyHistory.usageTotals.totalTokens).toBe(29500);

    store.close();
  });
});
