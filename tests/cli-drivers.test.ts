import os from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  CLI_DRIVERS,
  classifyAgentError,
  parseAntigravityJsonLine,
  parseClaudeJsonLine,
  parseCodexJsonLine,
} from '../src/main/a2a/cli-drivers';
import { runAgentAdapter } from '../src/main/a2a/adapters';
import { UkihashiStore } from '../src/main/db/store';
import { ApprovalManager } from '../src/main/policy/guardrail';

describe('Extensible CLI Driver Registry, Session Resume & Abort', () => {
  it('builds fresh and resumed invocations using stdin prompt delivery', () => {
    const codexFresh = CLI_DRIVERS.codex_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'hello',
      sessionId: null,
      customArgs: [],
      roomName: 'r1',
      agentName: 'Codex',
    });
    expect(codexFresh.args).toEqual(['exec', '--json', '--cd', '/tmp/wt', '-']);
    expect(codexFresh.stdinText).toBe('hello');

    const codexResume = CLI_DRIVERS.codex_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'next',
      sessionId: 'thr_123',
      customArgs: [],
      roomName: 'r1',
      agentName: 'Codex',
    });
    expect(codexResume.args).toEqual(['exec', 'resume', 'thr_123', '--json', '-']);

    const claudeResume = CLI_DRIVERS.claude_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'review this',
      sessionId: 'sess_abc',
      customArgs: [],
      roomName: 'r1',
      agentName: 'Claude',
    });
    expect(claudeResume.args).toContain('--resume');
    expect(claudeResume.args).toContain('sess_abc');
    expect(claudeResume.stdinText).toBe('review this');

    const agyResume = CLI_DRIVERS.antigravity_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'check diff',
      sessionId: 'conv_xyz',
      customArgs: [],
      roomName: 'r1',
      agentName: 'Antigravity',
    });
    expect(agyResume.args).toContain('--conversation');
    expect(agyResume.args).toContain('conv_xyz');
  });

  it('parses structured JSON streams from Codex, Claude, and Antigravity', () => {
    expect(
      parseCodexJsonLine(JSON.stringify({ type: 'thread.started', thread_id: 'thr_42' }))
    ).toEqual({ sessionId: 'thr_42' });
    expect(
      parseCodexJsonLine(
        JSON.stringify({
          type: 'item.completed',
          item: { type: 'agent_message', text: 'Done!' },
        })
      )
    ).toEqual({ finalText: 'Done!', textDelta: 'Done!' });

    expect(
      parseClaudeJsonLine(
        JSON.stringify({
          type: 'assistant',
          session_id: 'cl_99',
          message: { content: [{ type: 'text', text: 'Reviewed.' }] },
        })
      )
    ).toEqual({ sessionId: 'cl_99', textDelta: 'Reviewed.' });

    expect(
      parseClaudeJsonLine(
        JSON.stringify({
          type: 'assistant',
          session_id: 'cl_99',
          message: {
            content: [
              {
                type: 'tool_use',
                name: 'TodoWrite',
                input: {
                  todos: [
                    { content: 'Inspect router', status: 'completed' },
                    { content: 'Add validation', status: 'in_progress' },
                  ],
                },
              },
            ],
          },
        })
      )
    ).toEqual({
      sessionId: 'cl_99',
      toolName: 'TodoWrite',
      planSteps: [
        { title: 'Inspect router', status: 'done' },
        { title: 'Add validation', status: 'in_progress' },
      ],
    });

    expect(
      parseAntigravityJsonLine(
        JSON.stringify({
          conversation_id: 'agy_7',
          step_type: 'text',
          text_delta: 'Looks good',
        })
      )
    ).toEqual({ sessionId: 'agy_7', textDelta: 'Looks good' });
  });

  it('classifies structured agent error codes accurately', () => {
    expect(classifyAgentError(new Error('Agent 已手动停止')).code).toBe('aborted');
    expect(classifyAgentError(new Error('OpenAI API 请求失败 (401): invalid_api_key')).code).toBe('auth');
    expect(classifyAgentError(new Error('HTTP 429 rate limit exceeded')).code).toBe('quota');
    expect(classifyAgentError(new Error('CLI (codex) 超过 600s 无输出，已超时中止')).code).toBe('timeout');
    expect(classifyAgentError(new Error('无法启动 CLI (agy): spawn agy ENOENT')).code).toBe('not_found');
    expect(classifyAgentError(new Error('session not found')).code).toBe('session_expired');
  });

  it('supports single-agent AbortSignal cancellation on running CLI subprocess', async () => {
    const store = await UkihashiStore.create(null);
    const appr = new ApprovalManager(store, () => {});
    try {
      const room = store.listRooms()[0];
      const agent = store.createAgent({
        roomId: room.id,
        name: 'SlowCli',
        provider: 'custom_cli',
        command: process.execPath,
        args: ['-e', 'setTimeout(() => console.log("late"), 5000)'],
      });

      const ac = new AbortController();
      const runPromise = runAgentAdapter({
        room,
        agent,
        allAgents: [agent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager: appr,
        signal: ac.signal,
        onChunk: () => {},
        registerProcess: () => {},
      });

      setTimeout(() => ac.abort(), 80);
      await expect(runPromise).rejects.toThrow('已手动停止');
    } finally {
      store.close();
    }
  });
});
