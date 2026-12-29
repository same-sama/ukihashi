import { nativeFlags, type NativeAccess } from '../../shared/native-access';
import type { ChildProcess } from 'node:child_process';
import type {
  AgentErrorCode,
  AgentProvider,
  PlanStep,
  PlanStepStatus,
  TokenUsageMetrics,
} from '../../shared/types';
import { hasNonZeroUsage, normalizeTokenUsage } from '../../shared/usage';

export interface CliParsedChunk {
  error?: string;
  textDelta?: string;
  finalText?: string;
  sessionId?: string;
  toolName?: string;
  planSteps?: PlanStep[];
  usage?: TokenUsageMetrics;
  /** True when `usage` is the authoritative cumulative turn total (e.g. Claude `result` or Codex `turn.completed`). */
  usageIsFinal?: boolean;
}

export function normalizeExternalPlanStatus(raw: unknown): PlanStepStatus {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (s === 'completed' || s === 'done' || s === 'complete' || s === 'finished') {
    return 'done';
  }
  if (s === 'in_progress' || s === 'inprogress' || s === 'running' || s === 'active') {
    return 'in_progress';
  }
  if (s === 'failed' || s === 'error') {
    return 'failed';
  }
  if (s === 'skipped' || s === 'cancelled' || s === 'canceled') {
    return 'skipped';
  }
  return 'pending';
}

export interface CliInvocation {
  args: string[];
  stdinText: string | null;
  structuredJson: boolean;
}

export interface CliDriverBuildParams {
  nativeAccess?: NativeAccess | null;
  selection?: import('../../shared/types').ModelSelection;
  worktreePath: string;
  prompt: string;
  sessionId: string | null;
  customArgs: string[];
  roomName: string;
  agentName: string;
}

export interface CliDriver {
  provider: Extract<
    AgentProvider,
    'codex_cli' | 'claude_cli' | 'antigravity_cli' | 'deepseek_cli' | 'custom_cli'
  >;
  defaultBinary: string;
  supportsResume: boolean;
  buildInvocation: (params: CliDriverBuildParams) => CliInvocation;
  parseJsonLine?: (line: string) => CliParsedChunk | null;
}

function tryParseJson(line: string): Record<string, unknown> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function extractUsageObject(raw: unknown, costUsd?: unknown, format: 'standard' | 'anthropic' = 'standard'): TokenUsageMetrics | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const u = raw as Record<string, unknown>;
  const inputDetails =
    u.input_tokens_details && typeof u.input_tokens_details === 'object'
      ? (u.input_tokens_details as Record<string, unknown>)
      : u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
        ? (u.prompt_tokens_details as Record<string, unknown>)
        : null;
  const outputDetails =
    u.output_tokens_details && typeof u.output_tokens_details === 'object'
      ? (u.output_tokens_details as Record<string, unknown>)
      : u.completion_tokens_details && typeof u.completion_tokens_details === 'object'
        ? (u.completion_tokens_details as Record<string, unknown>)
        : null;
  const normalized = normalizeTokenUsage({
    inputTokens: u.input_tokens ?? u.inputTokens ?? u.prompt_tokens ?? u.promptTokenCount,
    outputTokens:
      u.output_tokens ?? u.outputTokens ?? u.completion_tokens ?? u.candidatesTokenCount,
    cachedInputTokens:
      u.cached_input_tokens ??
      u.cachedInputTokens ??
      u.cache_read_input_tokens ??
      u.cache_read_tokens ??
      u.prompt_cache_hit_tokens ??
      inputDetails?.cached_tokens,
    cacheWriteTokens:
      u.cache_creation_input_tokens ??
      u.cache_write_input_tokens ??
      u.cacheWriteInputTokens ??
      u.cache_write_tokens,
    reasoningTokens:
      u.reasoning_output_tokens ??
      u.reasoningOutputTokens ??
      u.thinking_tokens ??
      u.reasoning_tokens ??
      u.thoughtsTokenCount ??
      outputDetails?.reasoning_tokens,
    totalTokens: u.total_tokens ?? u.totalTokens ?? u.totalTokenCount,
    costUsd: costUsd ?? u.cost_usd ?? u.total_cost_usd ?? u.costUsd,
  }, format);
  return hasNonZeroUsage(normalized) ? normalized : undefined;
}

export function parseCodexJsonLine(line: string): CliParsedChunk | null {
  const obj = tryParseJson(line);
  if (!obj) return null;
  const out: CliParsedChunk = {};

  if (typeof obj.thread_id === 'string' && obj.thread_id.trim()) {
    out.sessionId = obj.thread_id.trim();
  }
  const type = typeof obj.type === 'string' ? obj.type : '';
  if (type === 'item.completed' && obj.item && typeof obj.item === 'object') {
    const item = obj.item as Record<string, unknown>;
    if (
      (item.type === 'agent_message' || item.type === 'message') &&
      typeof item.text === 'string' &&
      item.text
    ) {
      out.finalText = item.text;
      out.textDelta = item.text;
    } else if (item.type === 'command_execution' && typeof item.command === 'string') {
      out.toolName = item.command.split(/\s+/)[0] || 'command';
    }
  } else if (type === 'item.delta' && typeof obj.delta === 'string') {
    out.textDelta = obj.delta;
  } else if (typeof obj.message === 'string' && type === 'agent_message') {
    out.textDelta = obj.message;
  } else if (type === 'turn.completed') {
    const usage = extractUsageObject(obj.usage);
    if (usage) {
      out.usage = usage;
      out.usageIsFinal = true;
    }
  } else if (type === 'token_count' || (type === 'event_msg' && obj.payload && typeof obj.payload === 'object')) {
    const payload = (obj.payload && typeof obj.payload === 'object'
      ? (obj.payload as Record<string, unknown>)
      : obj) as Record<string, unknown>;
    if (payload.type === 'token_count' || type === 'token_count') {
      const info =
        payload.info && typeof payload.info === 'object'
          ? (payload.info as Record<string, unknown>)
          : null;
      const usage = extractUsageObject(info?.last_token_usage ?? info?.total_token_usage);
      if (usage) {
        out.usage = usage;
        out.usageIsFinal = Boolean(info?.total_token_usage && !info?.last_token_usage);
      }
    }
  }

  return out.sessionId ||
    out.textDelta ||
    out.finalText ||
    out.toolName ||
    out.usage
    ? out
    : null;
}

export function parseClaudeJsonLine(line: string): CliParsedChunk | null {
  const obj = tryParseJson(line);
  if (!obj) return null;
  const out: CliParsedChunk = {};

  if (typeof obj.session_id === 'string' && obj.session_id.trim()) {
    out.sessionId = obj.session_id.trim();
  }

  const type = typeof obj.type === 'string' ? obj.type : '';
  if (type === 'assistant' && obj.message && typeof obj.message === 'object') {
    const msg = obj.message as Record<string, unknown>;
    const msgUsage = extractUsageObject(msg.usage, undefined, 'anthropic');
    if (msgUsage) {
      out.usage = msgUsage;
      out.usageIsFinal = false;
    }
    if (Array.isArray(msg.content)) {
      const texts: string[] = [];
      for (const block of msg.content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string') {
          texts.push(b.text);
        } else if (b.type === 'tool_use' && typeof b.name === 'string') {
          out.toolName = b.name;
          if (
            b.name === 'TodoWrite' &&
            b.input &&
            typeof b.input === 'object' &&
            Array.isArray((b.input as Record<string, unknown>).todos)
          ) {
            const rawTodos = (b.input as { todos: unknown[] }).todos;
            const steps: PlanStep[] = [];
            for (const item of rawTodos) {
              if (!item || typeof item !== 'object') continue;
              const rec = item as Record<string, unknown>;
              const title =
                (typeof rec.content === 'string' && rec.content.trim()) ||
                (typeof rec.title === 'string' && rec.title.trim()) ||
                '';
              if (!title) continue;
              steps.push({
                title: title.slice(0, 120),
                status: normalizeExternalPlanStatus(rec.status),
              });
              if (steps.length >= 12) break;
            }
            if (steps.length > 0) {
              out.planSteps = steps;
            }
          }
        }
      }
      if (texts.length > 0) {
        out.textDelta = texts.join('');
      }
    }
  } else if (type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
    const delta = obj.delta as Record<string, unknown>;
    if (delta.type === 'text_delta' && typeof delta.text === 'string') {
      out.textDelta = delta.text;
    }
  } else if (type === 'result') {
    if (obj.is_error === true) {
      out.error = (typeof obj.result === 'string' && obj.result.trim()) ||
        (Array.isArray(obj.errors) && obj.errors.join('\n')) || String(obj.subtype || 'Claude CLI error');
    } else if (typeof obj.result === 'string' && obj.result.trim()) {
      out.finalText = obj.result;
    }
    const resUsage = extractUsageObject(obj.usage, obj.total_cost_usd, 'anthropic');
    if (resUsage) {
      out.usage = resUsage;
      out.usageIsFinal = true;
    }
  }

  return out.error ||
    out.sessionId ||
    out.textDelta ||
    out.finalText ||
    out.toolName ||
    out.planSteps ||
    out.usage
    ? out
    : null;
}

export function parseAntigravityJsonLine(line: string): CliParsedChunk | null {
  const obj = tryParseJson(line);
  if (!obj) return null;
  const out: CliParsedChunk = {};

  // AGY 1.6 wraps both deltas and the authoritative completion in event envelopes.
  if (obj.event === 'result' && obj.result && typeof obj.result === 'object') {
    const result = obj.result as Record<string, unknown>;
    if (typeof result.conversation_id === 'string') out.sessionId = result.conversation_id.trim();
    if (typeof result.response === 'string') out.finalText = result.response;
    const usage = extractUsageObject(result.usage);
    if (usage) {
      out.usage = usage;
      out.usageIsFinal = true;
    }
    return out.sessionId || out.finalText || out.usage ? out : null;
  }
  if (obj.event === 'step_update' && obj.step_update && typeof obj.step_update === 'object') {
    const step = obj.step_update as Record<string, unknown>;
    if (step.step_type === 'agent_response' && typeof step.text_delta === 'string') out.textDelta = step.text_delta;
    if (typeof step.tool_name === 'string') out.toolName = step.tool_name;
    const usage = extractUsageObject(step.usage);
    if (usage) out.usage = usage;
    return out.textDelta || out.toolName || out.usage ? out : null;
  }
  if (typeof obj.conversation_id === 'string' && obj.conversation_id.trim()) {
    out.sessionId = obj.conversation_id.trim();
  } else if (typeof obj.session_id === 'string' && obj.session_id.trim()) {
    out.sessionId = obj.session_id.trim();
  }
  if (typeof obj.text_delta === 'string' && obj.text_delta) {
    out.textDelta = obj.text_delta;
  } else if (typeof obj.text === 'string' && obj.text && obj.step_type !== 'tool') {
    out.textDelta = obj.text;
  }
  if (typeof obj.tool_name === 'string' && obj.tool_name.trim()) {
    out.toolName = obj.tool_name.trim();
  }
  const usage = extractUsageObject(obj.usage ?? obj);
  if (usage) {
    out.usage = usage;
    out.usageIsFinal = false;
  }

  return out.sessionId || out.textDelta || out.finalText || out.toolName || out.usage ? out : null;
}

export function parseDeepSeekJsonLine(line: string): CliParsedChunk | null {
  const obj = tryParseJson(line);
  if (!obj) return null;
  const out: CliParsedChunk = {};

  const nestedSessionId =
    obj.session &&
    typeof obj.session === 'object' &&
    typeof (obj.session as Record<string, unknown>).id === 'string'
      ? String((obj.session as Record<string, unknown>).id).trim()
      : '';
  const sid: string =
    (typeof obj.session_id === 'string' && obj.session_id.trim()) ||
    (typeof obj.sessionId === 'string' && obj.sessionId.trim()) ||
    nestedSessionId ||
    '';
  if (sid) out.sessionId = sid;

  const type = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  if (typeof obj.delta === 'string' && obj.delta) {
    out.textDelta = obj.delta;
  } else if (obj.delta && typeof obj.delta === 'object') {
    const d = obj.delta as Record<string, unknown>;
    if (typeof d.text === 'string' && d.text) out.textDelta = d.text;
    else if (typeof d.content === 'string' && d.content) out.textDelta = d.content;
  } else if (
    (type.includes('final') || type === 'result' || type === 'done' || type === 'completed') &&
    (typeof obj.result === 'string' || typeof obj.text === 'string' || typeof obj.answer === 'string')
  ) {
    const final =
      (typeof obj.result === 'string' && obj.result) ||
      (typeof obj.answer === 'string' && obj.answer) ||
      (typeof obj.text === 'string' && obj.text) ||
      '';
    if (final.trim()) out.finalText = final;
  } else if (typeof obj.text === 'string' && obj.text && !type.includes('tool')) {
    out.textDelta = obj.text;
  } else if (typeof obj.content === 'string' && obj.content && !type.includes('tool')) {
    out.textDelta = obj.content;
  } else if (obj.message && typeof obj.message === 'object') {
    const msg = obj.message as Record<string, unknown>;
    if (typeof msg.content === 'string' && msg.content) {
      out.textDelta = msg.content;
    } else if (typeof msg.text === 'string' && msg.text) {
      out.textDelta = msg.text;
    }
  }

  const tool =
    (typeof obj.tool_name === 'string' && obj.tool_name.trim()) ||
    (typeof obj.toolName === 'string' && obj.toolName.trim()) ||
    (typeof obj.tool === 'string' && obj.tool.trim()) ||
    '';
  if (tool) out.toolName = tool;

  const dsUsage = extractUsageObject(obj.usage);
  if (dsUsage) {
    out.usage = dsUsage;
    out.usageIsFinal =
      type.includes('final') || type === 'result' || type === 'done' || type === 'completed';
  }

  return out.sessionId || out.textDelta || out.finalText || out.toolName || out.usage ? out : null;
}

/**
 * Extensible CLI driver registry.
 * Adding new CLI harnesses (Gemini CLI, Cursor CLI, OpenCode, Kimi, etc.) only requires adding a driver entry.
 */
export const CLI_DRIVERS: Record<CliDriver['provider'], CliDriver> = {
  codex_cli: {
    provider: 'codex_cli',
    defaultBinary: 'codex',
    supportsResume: true,
    buildInvocation: ({ worktreePath, prompt, sessionId, customArgs, selection, nativeAccess }) => {
      if (customArgs.length > 0) {
        return { args: [...customArgs], stdinText: prompt, structuredJson: false };
      }
      const access = nativeFlags('codex_cli', nativeAccess);
      const flags = selection ? ['--model', selection.model] : [];
      if (selection?.effort) flags.push('-c', 'model_reasoning_effort=' + JSON.stringify(selection.effort));
      if (sessionId) {
        return {
          args: [...access, 'exec', 'resume', sessionId, '--json', ...flags, '-'],
          stdinText: prompt,
          structuredJson: true,
        };
      }
      return {
        args: [...access, 'exec', '--json', '--cd', worktreePath, ...flags, '-'],
        stdinText: prompt,
        structuredJson: true,
      };
    },
    parseJsonLine: parseCodexJsonLine,
  },

  claude_cli: {
    provider: 'claude_cli',
    defaultBinary: 'claude',
    supportsResume: true,
    buildInvocation: ({ prompt, sessionId, customArgs, nativeAccess }) => {
      if (customArgs.length > 0) {
        return { args: [...customArgs], stdinText: prompt, structuredJson: false };
      }
      const args = ['-p', '--output-format', 'stream-json', '--verbose'];
      args.push(...nativeFlags('claude_cli', nativeAccess));
      if (sessionId) {
        args.push('--resume', sessionId);
      }
      return {
        args,
        stdinText: prompt,
        structuredJson: true,
      };
    },
    parseJsonLine: parseClaudeJsonLine,
  },

  antigravity_cli: {
    provider: 'antigravity_cli',
    defaultBinary: 'agy',
    supportsResume: true,
    buildInvocation: ({ prompt, sessionId, customArgs, nativeAccess }) => {
      if (customArgs.length > 0) {
        return { args: [...customArgs], stdinText: prompt, structuredJson: false };
      }
      const args = ['-p', '--output-format', 'stream-json'];
      args.push(...nativeFlags('antigravity_cli', nativeAccess));
      if (sessionId) {
        args.push('--conversation', sessionId);
      }
      return {
        args,
        stdinText: prompt,
        structuredJson: true,
      };
    },
    parseJsonLine: parseAntigravityJsonLine,
  },

  deepseek_cli: {
    provider: 'deepseek_cli',
    defaultBinary: 'dsh',
    supportsResume: true,
    buildInvocation: ({ prompt, sessionId, customArgs, nativeAccess }) => {
      if (customArgs.length > 0) {
        return { args: [...customArgs], stdinText: prompt, structuredJson: false };
      }
      const args = ['--profile', 'headless', '--json'];
      args.push(...nativeFlags('deepseek_cli', nativeAccess));
      if (sessionId) {
        args.push('--session-id', sessionId);
      }
      args.push('-');
      return {
        args,
        stdinText: prompt,
        structuredJson: true,
      };
    },
    parseJsonLine: parseDeepSeekJsonLine,
  },

  custom_cli: {
    provider: 'custom_cli',
    defaultBinary: '',
    supportsResume: false,
    buildInvocation: ({ worktreePath, prompt, sessionId, customArgs, roomName, agentName }) => {
      const template = customArgs.length > 0 ? customArgs : ['{{prompt}}'];
      const usesPromptArg = template.some((a) => a.includes('{{prompt}}'));
      const args = template.map((arg) =>
        arg
          .replaceAll('{{prompt}}', prompt)
          .replaceAll('{{worktree}}', worktreePath)
          .replaceAll('{{room}}', roomName)
          .replaceAll('{{agent}}', agentName)
          .replaceAll('{{sessionId}}', sessionId ?? '')
      );
      return {
        args,
        stdinText: usesPromptArg ? null : prompt,
        structuredJson: false,
      };
    },
  },
};

export function killProcessGroup(proc: ChildProcess, graceMs = 1500): void {
  const pid = proc.pid;
  const signalOne = (sig: NodeJS.Signals) => {
    if (pid && process.platform !== 'win32') {
      try {
        process.kill(-pid, sig);
        return;
      } catch {
        // Fallback to direct child kill if process group already gone
      }
    }
    try {
      proc.kill(sig);
    } catch {
      // ignore
    }
  };

  signalOne('SIGTERM');
  const timer = setTimeout(() => {
    if (proc.exitCode === null && !proc.killed) {
      signalOne('SIGKILL');
    }
  }, graceMs);
  timer.unref?.();
}

export function classifyAgentError(err: unknown): {
  code: AgentErrorCode;
  label: string;
  retryable: boolean;
} {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();

  if (
    (err instanceof Error && err.name === 'AbortError') ||
    msg.includes('aborted') ||
    msg.includes('已手动停止') ||
    msg.includes('cancelled')
  ) {
    return { code: 'aborted', label: '已手动停止', retryable: true };
  }
  if (
    (msg.includes('session') || msg.includes('conversation') || msg.includes('thread')) &&
    (msg.includes('not found') || msg.includes('expired') || msg.includes('invalid'))
  ) {
    return { code: 'session_expired', label: '历史会话已失效', retryable: true };
  }
  if (msg.includes('context length') || msg.includes('maximum context')) {
    return { code: 'session_expired', label: '上下文超限', retryable: true };
  }
  if (
    (msg.includes('api 请求失败') || msg.includes('model')) &&
    (msg.includes('404') || msg.includes('not found') || msg.includes('不支持模型'))
  ) {
    return { code: 'not_found', label: '模型或接口不存在', retryable: false };
  }
  if (
    msg.includes('enoent') ||
    msg.includes('无法启动 cli') ||
    msg.includes('command not found') ||
    (msg.includes('not found') && !msg.includes('api 请求失败') && !msg.includes('404')) ||
    msg.includes('未配置自定义 cli')
  ) {
    return { code: 'not_found', label: 'CLI 未安装或路径无效', retryable: false };
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('api key') ||
    msg.includes('unauthorized') ||
    msg.includes('authentication') ||
    msg.includes('invalid_api_key')
  ) {
    return { code: 'auth', label: '认证或 API Key 失效', retryable: false };
  }
  if (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('insufficient_quota') ||
    msg.includes('billing')
  ) {
    return { code: 'quota', label: '配额耗尽或触发限流', retryable: true };
  }
  if (msg.includes('timeout') || msg.includes('超时') || msg.includes('timed out')) {
    return { code: 'timeout', label: '执行超时', retryable: true };
  }

  return { code: 'unknown', label: '执行异常', retryable: true };
}
