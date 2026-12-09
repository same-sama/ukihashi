import { spawn } from 'node:child_process';
import type { PlanStep, TokenUsageMetrics } from '../../shared/types';
import { hasNonZeroUsage, normalizeTokenUsage } from '../../shared/usage';
import type { AdapterContext } from './adapters';
import { killProcessGroup, normalizeExternalPlanStatus } from './cli-drivers';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

interface AcpPermissionOption {
  optionId?: string;
  kind?: string;
  name?: string;
}

const DEFAULT_ACP_IDLE_MS = 10 * 60 * 1000;
const DEFAULT_ACP_TOTAL_MS = 30 * 60 * 1000;

function extractUpdateText(params: Record<string, unknown>): string {
  const update =
    params.update && typeof params.update === 'object'
      ? (params.update as Record<string, unknown>)
      : params;

  const kind = String(update.sessionUpdate ?? update.type ?? '');
  if (kind === 'agent_message_chunk' || kind === 'agent_thought_chunk' || kind === 'message_chunk') {
    if (kind === 'agent_thought_chunk') return '';
    const content = update.content;
    if (typeof content === 'string') return content;
    if (content && typeof content === 'object') {
      const c = content as Record<string, unknown>;
      if (typeof c.text === 'string') return c.text;
    }
    if (typeof update.delta === 'string') return update.delta;
    if (typeof update.text === 'string') return update.text;
  }
  return '';
}

function extractAcpUsage(raw: unknown): TokenUsageMetrics | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const meta =
    obj._meta && typeof obj._meta === 'object' ? (obj._meta as Record<string, unknown>) : null;
  const candidate =
    (obj.usage && typeof obj.usage === 'object' ? (obj.usage as Record<string, unknown>) : null) ??
    (meta?.usage && typeof meta.usage === 'object' ? (meta.usage as Record<string, unknown>) : null) ??
    obj;
  const norm = normalizeTokenUsage({
    inputTokens: candidate.inputTokens ?? candidate.input_tokens ?? candidate.prompt_tokens,
    outputTokens: candidate.outputTokens ?? candidate.output_tokens ?? candidate.completion_tokens,
    cachedInputTokens:
      candidate.cachedInputTokens ??
      candidate.cached_input_tokens ??
      candidate.cache_read_input_tokens,
    cacheWriteTokens:
      candidate.cacheWriteTokens ??
      candidate.cache_write_input_tokens ??
      candidate.cache_creation_input_tokens,
    reasoningTokens: candidate.reasoningTokens ?? candidate.reasoning_tokens,
    totalTokens: candidate.totalTokens ?? candidate.total_tokens,
    costUsd: candidate.costUsd ?? candidate.cost_usd ?? candidate.total_cost_usd,
  });
  return hasNonZeroUsage(norm) ? norm : null;
}

function extractUpdatePlan(params: Record<string, unknown>): PlanStep[] | null {
  const update =
    params.update && typeof params.update === 'object'
      ? (params.update as Record<string, unknown>)
      : params;
  const kind = String(update.sessionUpdate ?? update.type ?? '');
  if (kind !== 'plan') return null;

  const rawEntries = Array.isArray(update.entries)
    ? update.entries
    : Array.isArray(update.steps)
      ? update.steps
      : [];
  const steps: PlanStep[] = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title =
      (typeof rec.content === 'string' && rec.content.trim()) ||
      (typeof rec.title === 'string' && rec.title.trim()) ||
      (typeof rec.step === 'string' && rec.step.trim()) ||
      '';
    if (!title) continue;
    steps.push({
      title: title.slice(0, 120),
      status: normalizeExternalPlanStatus(rec.status),
    });
    if (steps.length >= 12) break;
  }
  return steps.length > 0 ? steps : null;
}

function summarizePermissionTool(params: Record<string, unknown>): string {
  const toolCall =
    params.toolCall && typeof params.toolCall === 'object'
      ? (params.toolCall as Record<string, unknown>)
      : null;
  const title = typeof toolCall?.title === 'string' ? toolCall.title.trim() : '';
  const kind = typeof toolCall?.kind === 'string' ? toolCall.kind.trim() : '';
  const rawInput = toolCall?.rawInput;
  if (rawInput && typeof rawInput === 'object') {
    const inp = rawInput as Record<string, unknown>;
    const cmd =
      (typeof inp.command === 'string' && inp.command) ||
      (typeof inp.CommandLine === 'string' && inp.CommandLine) ||
      (typeof inp.cmd === 'string' && inp.cmd);
    if (cmd) return cmd.trim();
  }
  if (title) return title;
  if (kind) return `acp:${kind}`;
  return 'acp:tool_call';
}

function pickPermissionOptionId(
  options: AcpPermissionOption[],
  approved: boolean
): string | null {
  if (!Array.isArray(options) || options.length === 0) return null;
  if (approved) {
    const preferred =
      options.find((o) => o.kind === 'allow_once') ??
      options.find((o) => o.kind === 'allow_always') ??
      options.find((o) => (o.optionId || '').toLowerCase().includes('allow')) ??
      options[0];
    return preferred?.optionId ?? null;
  }
  const rejected =
    options.find((o) => o.kind === 'reject_once') ??
    options.find((o) => o.kind === 'reject_always') ??
    options.find((o) => (o.optionId || '').toLowerCase().includes('reject')) ??
    options.find((o) => (o.optionId || '').toLowerCase().includes('deny'));
  return rejected?.optionId ?? null;
}

/**
 * Lightweight Universal ACP (Agent Client Protocol) JSON-RPC 2.0 over stdio driver.
 * Works with any ACP-compliant CLI (claude-agent-acp, codex-acp, kimi acp, opencode acp, gemini --experimental-acp, agy acp, etc.).
 * Bridges ACP `session/request_permission` directly into Ukihashi's ApprovalManager guardrail.
 */
export async function runAcpStdioAgent(params: {
  binary: string;
  args: string[];
  prompt: string;
  cwd: string;
  envPath: string;
  ctx: AdapterContext;
}): Promise<string> {
  const { binary, args, prompt, cwd, envPath, ctx } = params;
  if (ctx.signal?.aborted) {
    throw new Error('Agent 已手动停止');
  }

  const proc = spawn(binary, args, {
    cwd,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      PATH: envPath,
    },
  });
  ctx.registerProcess(proc);

  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  let lineBuffer = '';
  let stderr = '';
  let streamedText = '';
  let activeSessionId: string | null = null;
  let closed = false;
  let abortReason: string | null = null;
  let observedUsage: TokenUsageMetrics | null = null;

  const idleMs = ctx.idleTimeoutMs ?? DEFAULT_ACP_IDLE_MS;
  const totalMs = ctx.totalTimeoutMs ?? DEFAULT_ACP_TOTAL_MS;

  const sendMessage = (msg: JsonRpcRequest | JsonRpcResponse | JsonRpcNotification) => {
    if (closed || !proc.stdin.writable) return;
    proc.stdin.write(`${JSON.stringify(msg)}\n`);
  };

  const rpcCall = <T = unknown>(method: string, callParams?: Record<string, unknown>): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      if (closed) {
        reject(new Error(`ACP 进程已退出 (${method})`));
        return;
      }
      const id = nextId++;
      pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject,
      });
      sendMessage({ jsonrpc: '2.0', id, method, params: callParams ?? {} });
    });
  };

  const rejectAllPending = (err: Error) => {
    for (const p of pending.values()) {
      p.reject(err);
    }
    pending.clear();
  };

  const abortAndKill = (reason: string) => {
    if (abortReason) return;
    abortReason = reason;
    if (activeSessionId) {
      sendMessage({
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: { sessionId: activeSessionId },
      });
    }
    killProcessGroup(proc, 800);
    rejectAllPending(new Error(reason));
  };

  let idleTimer: NodeJS.Timeout | null = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleMs > 0) {
      idleTimer = setTimeout(() => {
        abortAndKill(`ACP (${binary}) 超过 ${Math.round(idleMs / 1000)}s 无响应，已超时中止`);
      }, idleMs);
      idleTimer.unref?.();
    }
  };
  resetIdleTimer();

  const totalTimer =
    totalMs > 0
      ? setTimeout(() => {
          abortAndKill(`ACP (${binary}) 总运行时间超限，已超时中止`);
        }, totalMs)
      : null;
  totalTimer?.unref?.();

  const onAbort = () => abortAndKill('Agent 已手动停止');
  ctx.signal?.addEventListener('abort', onAbort, { once: true });

  const handleServerRequest = async (req: JsonRpcRequest) => {
    if (req.method === 'session/request_permission') {
      const reqParams = req.params ?? {};
      const commandSummary = summarizePermissionTool(reqParams);
      const options = Array.isArray(reqParams.options)
        ? (reqParams.options as AcpPermissionOption[])
        : [];
      try {
        const decision = await ctx.approvalManager.requestPermissionDecision({
          roomId: ctx.room.id,
          agentId: ctx.agent.id,
          agentName: ctx.agent.name,
          command: commandSummary,
          cwd,
          allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? cwd : null,
          signal: ctx.signal,
        });
        const chosenId = pickPermissionOptionId(options, decision.approved);
        const outcome = chosenId
          ? { outcome: 'selected', optionId: chosenId }
          : { outcome: 'cancelled' };
        sendMessage({ jsonrpc: '2.0', id: req.id, result: { outcome } });
      } catch {
        sendMessage({
          jsonrpc: '2.0',
          id: req.id,
          result: { outcome: { outcome: 'cancelled' } },
        });
      }
      return;
    }

    sendMessage({
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32601, message: `Unsupported client method: ${req.method}` },
    });
  };

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    // Response to our RPC request
    if ('id' in parsed && !('method' in parsed)) {
      const id = Number(parsed.id);
      const waiter = pending.get(id);
      if (!waiter) return;
      pending.delete(id);
      if (parsed.error && typeof parsed.error === 'object') {
        const errObj = parsed.error as { message?: string };
        waiter.reject(new Error(errObj.message || 'ACP JSON-RPC error'));
      } else {
        waiter.resolve(parsed.result);
      }
      return;
    }

    // Incoming server request (has id + method)
    if ('id' in parsed && typeof parsed.method === 'string') {
      void handleServerRequest(parsed as unknown as JsonRpcRequest);
      return;
    }

    // Incoming server notification
    if (typeof parsed.method === 'string' && parsed.method === 'session/update') {
      const p =
        parsed.params && typeof parsed.params === 'object'
          ? (parsed.params as Record<string, unknown>)
          : {};
      const updateObj =
        p.update && typeof p.update === 'object' ? (p.update as Record<string, unknown>) : p;
      const updateKind = String(updateObj.sessionUpdate ?? updateObj.type ?? '');
      if (updateKind === 'usage_update' || updateKind === 'usage') {
        const u = extractAcpUsage(updateObj);
        if (u) observedUsage = u;
      }
      const planSteps = extractUpdatePlan(p);
      if (planSteps) {
        ctx.onPlanUpdate?.({ steps: planSteps });
        return;
      }
      const delta = extractUpdateText(p);
      if (delta) {
        streamedText += delta;
        ctx.onChunk(delta);
      }
    }
  };

  proc.stdout.on('data', (buf: Buffer) => {
    resetIdleTimer();
    lineBuffer += buf.toString('utf8');
    let idx: number;
    while ((idx = lineBuffer.indexOf('\n')) !== -1) {
      const line = lineBuffer.slice(0, idx);
      lineBuffer = lineBuffer.slice(idx + 1);
      handleLine(line);
    }
  });

  proc.stderr.on('data', (buf: Buffer) => {
    resetIdleTimer();
    stderr += buf.toString('utf8');
  });

  proc.on('error', (err) => {
    closed = true;
    rejectAllPending(new Error(`无法启动 ACP (${binary}): ${err.message}`));
  });

  proc.on('close', (code) => {
    closed = true;
    if (lineBuffer.trim()) handleLine(lineBuffer);
    if (pending.size > 0) {
      rejectAllPending(
        new Error(abortReason || `ACP (${binary}) 提前退出 (code=${code}): ${stderr.trim() || '无输出'}`)
      );
    }
  });

  try {
    // 1. Handshake
    await rpcCall('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
      },
      clientInfo: { name: 'ukihashi', version: '0.2.0' },
    });

    // 2. Resume existing session or start a new session
    if (ctx.agent.sessionId) {
      try {
        await rpcCall('session/load', {
          sessionId: ctx.agent.sessionId,
          cwd,
          mcpServers: [],
        });
        activeSessionId = ctx.agent.sessionId;
      } catch {
        try {
          await rpcCall('session/resume', {
            sessionId: ctx.agent.sessionId,
            cwd,
          });
          activeSessionId = ctx.agent.sessionId;
        } catch {
          // Stale session -> start fresh seamlessly
          ctx.onSessionId?.('');
        }
      }
    }

    if (!activeSessionId) {
      const created = await rpcCall<{ sessionId?: string }>('session/new', {
        cwd,
        mcpServers: [],
      });
      if (!created?.sessionId) {
        throw new Error(`ACP (${binary}) session/new 未返回 sessionId`);
      }
      activeSessionId = created.sessionId;
      ctx.onSessionId?.(activeSessionId);
    }

    // 3. Send prompt turn
    const promptResult = await rpcCall<{
      output?: string;
      text?: string;
      usage?: unknown;
      _meta?: Record<string, unknown>;
    }>('session/prompt', {
      sessionId: activeSessionId,
      prompt: [{ type: 'text', text: prompt }],
    });

    const finalUsage = extractAcpUsage(promptResult) ?? observedUsage;
    if (finalUsage) {
      ctx.onUsage?.(finalUsage);
    }

    const fallbackText =
      (typeof promptResult?.output === 'string' && promptResult.output) ||
      (typeof promptResult?.text === 'string' && promptResult.text) ||
      '';
    return (streamedText || fallbackText).trim();
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (totalTimer) clearTimeout(totalTimer);
    ctx.signal?.removeEventListener('abort', onAbort);
    ctx.registerProcess(null);
    if (!closed) {
      try {
        proc.stdin.end();
      } catch {
        // ignore
      }
      killProcessGroup(proc, 400);
    }
  }
}
