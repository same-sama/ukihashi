import os from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import {
  CLI_DRIVERS,
  classifyAgentError,
  parseAntigravityJsonLine,
  parseClaudeJsonLine,
  parseCodexJsonLine,
} from '../src/main/a2a/cli-drivers';
import { runAgentAdapter } from '../src/main/a2a/adapters';
import { UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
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

    const codexWithSelection = CLI_DRIVERS.codex_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'deep task',
      sessionId: null,
      customArgs: [],
      selection: { model: 'gpt-5.4', effort: 'high' },
      roomName: 'r1',
      agentName: 'Codex',
    });
    expect(codexWithSelection.args).toEqual([
      'exec',
      '--json',
      '--cd',
      '/tmp/wt',
      '--model',
      'gpt-5.4',
      '-c',
      'model_reasoning_effort="high"',
      '-',
    ]);

    const codexResumeWithSelection = CLI_DRIVERS.codex_cli.buildInvocation({
      worktreePath: '/tmp/wt',
      prompt: 'resume deep',
      sessionId: 'thr_123',
      customArgs: [],
      selection: { model: 'gpt-5.4', effort: 'medium' },
      roomName: 'r1',
      agentName: 'Codex',
    });
    expect(codexResumeWithSelection.args).toEqual([
      'exec',
      'resume',
      'thr_123',
      '--json',
      '--model',
      'gpt-5.4',
      '-c',
      'model_reasoning_effort="medium"',
      '-',
    ]);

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
    expect(classifyAgentError(new Error('无法启动 CLI (agy): spawn agy ENOENT'))).toMatchObject({
      code: 'not_found',
      label: 'CLI 未安装或路径无效',
    });
    expect(
      classifyAgentError(new Error('Gemini API 请求失败：HTTP 404: models/foo is not found'))
    ).toMatchObject({
      code: 'not_found',
      label: '模型或接口不存在',
      retryable: false,
    });
    expect(classifyAgentError(new Error('session not found')).code).toBe('session_expired');
  });

  it('does not clear the saved Claude session and retry without history', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({
        roomId: room.id, name: 'Claude', provider: 'claude_cli', sessionId: 'missing',
        command: process.execPath, args: ['-e', 'console.error("session not found"); process.exit(1)'],
      });
      const observed: string[] = [];
      await expect(runAgentAdapter({
        room, agent, allAgents: [agent], recentMessages: [], unreadMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        registerProcess: () => {}, onChunk: () => {}, onSessionId: id => observed.push(id),
      })).rejects.toThrow('未启动新会话');
      expect(observed).toEqual([]);
    } finally {
      store.close();
    }
  });

  it('rejects a structured Claude error even on exit zero without a trailing newline', async () => {
    const store = await UkihashiStore.create(null);
    const invocation = vi.spyOn(CLI_DRIVERS.claude_cli, 'buildInvocation').mockReturnValue({
      args: ['-e', 'process.stdout.write(JSON.stringify({type:"result",is_error:true,result:"session not found"}))'],
      structuredJson: true, stdinText: null,
    });
    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({ roomId: room.id, name: 'Failed', provider: 'claude_cli',
        command: process.execPath, sessionId: 'stale' });
      await expect(runAgentAdapter({ room, agent, allAgents: [agent], unreadMessages: [], recentMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        registerProcess: () => {}, onChunk: () => {},
      })).rejects.toThrow('未启动新会话');
    } finally {
      invocation.mockRestore();
      store.close();
    }
  });

  it('marks Claude error results and rejects non-zero exits despite partial stdout', async () => {
    expect(parseClaudeJsonLine('{"type":"result","is_error":true,"result":"session not found"}'))
      .toEqual({ error: 'session not found' });
    expect(parseClaudeJsonLine('{"type":"result","is_error":true,"errors":["rate limit"]}')?.error).toBe('rate limit');
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({ roomId: room.id, name: 'Failed', provider: 'custom_cli',
        command: process.execPath, args: ['-e', 'console.log("partial"); process.exitCode = 7'] });
      await expect(runAgentAdapter({ room, agent, allAgents: [agent], unreadMessages: [], recentMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        registerProcess: () => {}, onChunk: () => {},
      })).rejects.toThrow(/退出码 7: partial/);
    } finally { store.close(); }
  });

  it.each(['codex_app_server', 'acp_cli', 'custom_cli'] as const)('handles stdin EPIPE in %s', async (provider) => {
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);
      const agent = store.createAgent({ roomId: room.id, name: 'Pipe', provider, command: process.execPath,
        args: ['-e', 'setTimeout(() => {}, 100)'] });
      await expect(runAgentAdapter({ room, agent, allAgents: [agent], unreadMessages: [], recentMessages: [],
        worktreePath: os.tmpdir(), approvalManager: new ApprovalManager(store, () => {}),
        registerProcess: proc => {
          if (proc) queueMicrotask(() => proc.stdin!.emit('error', new Error('EPIPE')));
        }, onChunk: () => {},
      })).rejects.toThrow('EPIPE');
    } finally { store.close(); }
  });

  it('supports single-agent AbortSignal cancellation on running CLI subprocess', async () => {
    const store = await UkihashiStore.create(null);
    const appr = new ApprovalManager(store, () => {});
    try {
      const room = seedDefaultTestRoom(store);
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
