import { codexPermissions, nativeOptions } from '../../shared/native-access';
import { createTurnClock } from './turn-clock';
import {
  readCodexAccess, readCodexDefaults,
  readCodexModels,
  validateModel,
} from './codex-models';
import { spawn } from 'node:child_process';
import type { PlanStep, TokenUsageMetrics } from '../../shared/types';
import { hasNonZeroUsage, normalizeTokenUsage } from '../../shared/usage';
import { appendBoundedTail, MAX_STDERR_TAIL_CHARS, type AdapterContext } from './adapters';
import { killProcessGroup, normalizeExternalPlanStatus } from './cli-drivers';

interface CodexRpcMessage {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

const DEFAULT_IDLE_MS = 10 * 60 * 1000;
const DEFAULT_TOTAL_MS = 30 * 60 * 1000;

/**
 * Thrown when the installed Codex binary does not support the `app-server` subcommand,
 * allowing callers to transparently fall back to `codex exec`.
 */
export class CodexAppServerUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodexAppServerUnsupportedError';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNonEmptyString(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function extractThreadId(result: unknown): string | null {
  if (!isRecord(result)) return null;
  if (isRecord(result.thread)) {
    const nested = asNonEmptyString(result.thread.id);
    if (nested) return nested;
  }
  return asNonEmptyString(result.threadId) ?? asNonEmptyString(result.id);
}

function extractTurnId(result: unknown): string | null {
  if (!isRecord(result)) return null;
  if (isRecord(result.turn)) {
    const nested = asNonEmptyString(result.turn.id);
    if (nested) return nested;
  }
  return asNonEmptyString(result.turnId) ?? asNonEmptyString(result.id);
}

function extractAgentMessageFromItem(item: Record<string, unknown>): string {
  const type = String(item.type ?? '');
  if (type !== 'agentMessage' && type !== 'agent_message' && type !== 'message') {
    return '';
  }
  if (typeof item.text === 'string' && item.text) return item.text;
  if (Array.isArray(item.content)) {
    const parts: string[] = [];
    for (const block of item.content) {
      if (isRecord(block) && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
    return parts.join('');
  }
  return '';
}

function summarizeApprovalRequest(method: string, params: Record<string, unknown>): string {
  const directCmd =
    asNonEmptyString(params.command) ??
    asNonEmptyString(params.cmd) ??
    (Array.isArray(params.command)
      ? params.command.map((x) => String(x)).join(' ').trim()
      : null);
  if (directCmd) return directCmd;

  if (Array.isArray(params.parsedCmd) && params.parsedCmd.length > 0) {
    const joined = params.parsedCmd
      .map((part) => (isRecord(part) ? asNonEmptyString(part.cmd) ?? asNonEmptyString(part.raw) ?? '' : String(part)))
      .filter(Boolean)
      .join(' && ');
    if (joined) return joined;
  }

  if (method.includes('fileChange') || method.includes('applyPatch')) {
    const reason = asNonEmptyString(params.reason);
    const grantRoot = asNonEmptyString(params.grantRoot);
    if (reason && grantRoot) return `file_change: ${reason} (${grantRoot})`;
    if (reason) return `file_change: ${reason}`;
    if (grantRoot) return `file_change: ${grantRoot}`;
    return 'codex:file_change';
  }

  return `codex:${method}`;
}

function looksLikeUnsupportedSubcommand(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes('unrecognized subcommand') ||
    lower.includes('unknown subcommand') ||
    lower.includes("unexpected argument 'app-server'") ||
    lower.includes('no such subcommand')
  );
}

/**
 * Official OpenAI Codex App Server (`codex app-server`) bidirectional JSON-RPC over stdio driver.
 *
 * Capabilities:
 * - Zero-paste native thread start / resume (`thread/start`, `thread/resume`)
 * - Streaming agent message deltas (`item/agentMessage/delta`, `item/completed`)
 * - Live in-flight turn steering (`turn/steer` with `expectedTurnId`)
 * - Bidirectional server-to-client approval requests bridged into Ukihashi's ApprovalManager
 * - Graceful `turn/interrupt` on abort / emergency stop
 */
function extractReportedSelection(payload: unknown): import('../../shared/types').ModelSelection | null {
  if (!isRecord(payload)) return null;
  const turn = isRecord(payload.turn) ? payload.turn : payload;
  const model =
    asNonEmptyString(turn.model) ??
    asNonEmptyString(payload.model);
  if (!model) return null;
  const effort =
    asNonEmptyString(turn.effort) ??
    asNonEmptyString(turn.reasoningEffort) ??
    asNonEmptyString(turn.reasoning_effort) ??
    asNonEmptyString(payload.effort) ??
    asNonEmptyString(payload.reasoningEffort) ??
    asNonEmptyString(payload.reasoning_effort) ??
    undefined;
  return { model, effort };
}

export async function runCodexAppServerAgent(params: {
  binary: string;
  args: string[];
  prompt: string;
  cwd: string;
  envPath: string;
  model?: string;
  ctx: AdapterContext;
}): Promise<string> {
  const { binary, args, prompt, cwd, envPath, model, ctx } = params;
  if (ctx.signal?.aborted) {
    throw new Error('Agent 已手动停止');
  }

  const spawnArgs = args.length > 0 ? args : ['app-server'];
  const proc = spawn(binary, spawnArgs, {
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
  let finalItemText = '';
  let activeThreadId: string | null = null;
  let activeTurnId: string | null = null;
  let initialized = false;
  let closed = false;
  let abortReason: string | null = null;
  let turnStartTotalUsage: TokenUsageMetrics | null = null;
  let latestTotalUsage: TokenUsageMetrics | null = null;
  let lastTurnUsage: TokenUsageMetrics | null = null;
  let usageEmitted = false;

  const extractBreakdown = (raw: unknown): TokenUsageMetrics | null => {
    if (!isRecord(raw)) return null;
    const norm = normalizeTokenUsage({
      inputTokens: raw.inputTokens ?? raw.input_tokens,
      outputTokens: raw.outputTokens ?? raw.output_tokens,
      cachedInputTokens: raw.cachedInputTokens ?? raw.cached_input_tokens,
      cacheWriteTokens: raw.cacheWriteInputTokens ?? raw.cache_write_input_tokens,
      reasoningTokens: raw.reasoningOutputTokens ?? raw.reasoning_output_tokens,
      totalTokens: raw.totalTokens ?? raw.total_tokens,
    });
    return hasNonZeroUsage(norm) ? norm : null;
  };

  const emitTurnUsageOnce = () => {
    if (usageEmitted) return;
    let computed: TokenUsageMetrics | null = null;
    if (latestTotalUsage && turnStartTotalUsage) {
      const diff = normalizeTokenUsage({
        inputTokens: Math.max(0, latestTotalUsage.inputTokens - turnStartTotalUsage.inputTokens),
        outputTokens: Math.max(0, latestTotalUsage.outputTokens - turnStartTotalUsage.outputTokens),
        cachedInputTokens: Math.max(
          0,
          latestTotalUsage.cachedInputTokens - turnStartTotalUsage.cachedInputTokens
        ),
        cacheWriteTokens: Math.max(
          0,
          latestTotalUsage.cacheWriteTokens - turnStartTotalUsage.cacheWriteTokens
        ),
        reasoningTokens: Math.max(
          0,
          latestTotalUsage.reasoningTokens - turnStartTotalUsage.reasoningTokens
        ),
        totalTokens: Math.max(0, latestTotalUsage.totalTokens - turnStartTotalUsage.totalTokens),
      });
      if (hasNonZeroUsage(diff)) computed = diff;
    }
    const finalUsage = computed ?? lastTurnUsage ?? latestTotalUsage;
    if (finalUsage && hasNonZeroUsage(finalUsage)) {
      usageEmitted = true;
      ctx.onUsage?.(finalUsage);
    }
  };

  let resolveTurn: ((text: string) => void) | null = null;
  let rejectTurn: ((err: Error) => void) | null = null;
  const turnDonePromise = new Promise<string>((resolve, reject) => {
    resolveTurn = resolve;
    rejectTurn = reject;
  });
  // Prevent unhandled rejection if initialization fails before awaiting turnDonePromise
  turnDonePromise.catch(() => {});

  const idleMs = ctx.idleTimeoutMs ?? DEFAULT_IDLE_MS;
  const totalMs = ctx.totalTimeoutMs ?? DEFAULT_TOTAL_MS;

  const sendWire = (msg: CodexRpcMessage, interrupt = false) => {
    if ((closed && !interrupt) || !proc.stdin.writable) return;
    proc.stdin.write(`${JSON.stringify(msg)}\n`);
  };

  const rpcCall = <T = unknown>(method: string, callParams?: Record<string, unknown>): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      if (closed) {
        reject(new Error(`Codex app-server 进程已退出 (${method})`));
        return;
      }
      const id = nextId++;
      pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject,
      });
      sendWire({ id, method, params: callParams ?? {} });
    });
  };

  const rejectAll = (err: Error) => {
    for (const waiter of pending.values()) {
      waiter.reject(err);
    }
    pending.clear();
    rejectTurn?.(err);
  };

  const abortAndKill = (reason: string) => {
    if (abortReason || closed) return;
    closed = true;
    abortReason = reason;
    ctx.registerSteerHandler?.(null);
    if (activeThreadId && activeTurnId) {
      sendWire({
        id: nextId++,
        method: 'turn/interrupt',
        params: { threadId: activeThreadId, turnId: activeTurnId },
      }, true);
    }
    killProcessGroup(proc, 800);
    rejectAll(new Error(reason));
  };

  proc.stdin.on('error', (err) => {
    if (!closed) abortAndKill('子进程输入管道已关闭: ' + err.message);
  });

  const clock = createTurnClock(idleMs, totalMs, `Codex app-server (${binary})`, abortAndKill);

  const onAbort = () => abortAndKill('Agent 已手动停止');
  ctx.signal?.addEventListener('abort', onAbort, { once: true });

  const handleServerRequest = async (req: CodexRpcMessage) => {
    const reqId = req.id;
    const method = req.method ?? '';
    const reqParams = isRecord(req.params) ? req.params : {};
    if (reqId === undefined) return;

    const isApprovalMethod =
      method === 'item/commandExecution/requestApproval' ||
      method === 'item/fileChange/requestApproval' ||
      method === 'execCommandApproval' ||
      method === 'applyPatchApproval';

    const mcp = method === 'mcpServer/elicitation/request';
    const permission = method === 'item/permissions/requestApproval';
    if (isApprovalMethod || mcp || permission) {
      const meta = isRecord(reqParams._meta) ? reqParams._meta : {};
      const args = isRecord(meta.tool_params) ? meta.tool_params : {};
      const schema = isRecord(reqParams.requestedSchema) ? reqParams.requestedSchema : {};
      const tool = asNonEmptyString(meta.tool_name);
      const server = asNonEmptyString(reqParams.serverName);
      if (mcp && (reqParams.mode !== 'form' || schema.type !== 'object' ||
          !isRecord(schema.properties) || Object.keys(schema.properties).length ||
          meta.codex_requires_user_input || meta.codex_approval_kind !== 'mcp_tool_call')) {
        // A URL, sign-in, or form input cannot be answered by an approval button.
        sendWire({ id: reqId, result: { action: 'cancel', content: null, _meta: null } });
        return;
      }
      const legacy = method === 'execCommandApproval' || method === 'applyPatchApproval';
      const dispatch = server === 'ukihashi' && tool === 'ukihashi_ask_agent' &&
        args.roomId === ctx.room.id && !meta.codex_sensitive_action && !meta.codex_strict_auto_review;
      const extra = reqParams.additionalPermissions ?? reqParams.networkApprovalContext;
      const targets = Array.isArray(args.agentNames) ? args.agentNames.join(', ') : asNonEmptyString(args.agentName);
      const summary = mcp
        ? [`MCP · ${server} / ${tool}`, dispatch && targets, asNonEmptyString(reqParams.message)].filter(Boolean).join(' — ')
        : permission
          ? `${reqParams.reason ?? 'Codex'} · ${JSON.stringify(reqParams.permissions)}`
          : summarizeApprovalRequest(method, reqParams) + (extra ? ' · ' + JSON.stringify(extra) : '');
      const reqCwd = asNonEmptyString(reqParams.cwd) ?? asNonEmptyString(reqParams.grantRoot) ?? cwd;
      const resume = clock.pause();
      let approved = false;
      try {
        const decision = await ctx.approvalManager.requestPermissionDecision({
          roomId: ctx.room.id,
          agentId: ctx.agent.id,
          agentName: ctx.agent.name,
          command: summary,
          cwd: reqCwd,
          allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? cwd : null,
          signal: clock.signal,
        });
        approved = decision.approved && !ctx.signal?.aborted && !clock.signal.aborted;
      } catch {
        approved = false;
      } finally {
        resume();
        const result = mcp
          ? { action: approved ? 'accept' : 'decline', content: approved ? {} : null, _meta: null }
          : permission
            ? { permissions: approved ? reqParams.permissions : {}, scope: 'turn' }
            : legacy
              ? { decision: approved ? 'approved' : 'abort' }
              : { decision: approved ? 'accept' : 'decline' };
        sendWire({ id: reqId, result });
      }
      return;
    }

    sendWire({
      id: reqId,
      error: { code: -32601, message: `Unsupported client request: ${method}` },
    });
  };

  const handleNotification = (method: string, notifParams: Record<string, unknown>) => {
    if (method === 'turn/started') {
      const tid = extractTurnId(notifParams);
      if (tid) activeTurnId = tid;
      const actual = extractReportedSelection(notifParams);
      if (actual) ctx.onModelActual?.(actual);
      return;
    }

    if (method === 'turn/diff/updated' && notifParams.turnId === activeTurnId &&
        notifParams.threadId === activeThreadId && typeof notifParams.diff === 'string') {
      ctx.changes?.updateDiff(notifParams.diff);
      return;
    }

    if (method === 'turn/plan/updated' || method === 'codex/event/plan_update') {
      const rawPlan = Array.isArray(notifParams.plan)
        ? notifParams.plan
        : isRecord(notifParams.msg) && Array.isArray(notifParams.msg.plan)
          ? notifParams.msg.plan
          : [];
      const steps: PlanStep[] = [];
      for (const entry of rawPlan) {
        if (!isRecord(entry)) continue;
        const title =
          asNonEmptyString(entry.step) ??
          asNonEmptyString(entry.title) ??
          asNonEmptyString(entry.content);
        if (!title) continue;
        steps.push({
          title: title.slice(0, 120),
          status: normalizeExternalPlanStatus(entry.status),
        });
        if (steps.length >= 12) break;
      }
      if (steps.length > 0) {
        const rawExplanation =
          asNonEmptyString(notifParams.explanation) ??
          (isRecord(notifParams.msg) ? asNonEmptyString(notifParams.msg.explanation) : null);
        const title =
          rawExplanation && rawExplanation.length <= 40 ? rawExplanation : undefined;
        ctx.onPlanUpdate?.({ title, steps });
      }
      return;
    }

    if (
      method === 'item/agentMessage/delta' ||
      method === 'item/agent_message/delta' ||
      method === 'agentMessage/delta'
    ) {
      const delta =
        (typeof notifParams.delta === 'string' && notifParams.delta) ||
        (typeof notifParams.text === 'string' && notifParams.text) ||
        '';
      if (delta) {
        streamedText += delta;
        ctx.onChunk(delta);
      }
      return;
    }

    if (method === 'item/completed') {
      const item = isRecord(notifParams.item) ? notifParams.item : null;
      if (item) {
        if (notifParams.turnId === activeTurnId && notifParams.threadId === activeThreadId)
          ctx.changes?.codex(item);
        const text = extractAgentMessageFromItem(item);
        if (text) {
          finalItemText = text;
          if (!streamedText) {
            ctx.onChunk(text);
          }
        }
      }
      return;
    }

    if (method === 'thread/tokenUsage/updated') {
      const tu = isRecord(notifParams.tokenUsage) ? notifParams.tokenUsage : notifParams;
      const tot = extractBreakdown(tu.total);
      const last = extractBreakdown(tu.last);
      if (tot) {
        if (!turnStartTotalUsage) {
          // If first update already reflects only this turn (new thread), baseline is 0; if resumed, subtract `last`
          if (last && tot.totalTokens > last.totalTokens) {
            turnStartTotalUsage = normalizeTokenUsage({
              inputTokens: Math.max(0, tot.inputTokens - last.inputTokens),
              outputTokens: Math.max(0, tot.outputTokens - last.outputTokens),
              cachedInputTokens: Math.max(0, tot.cachedInputTokens - last.cachedInputTokens),
              cacheWriteTokens: Math.max(0, tot.cacheWriteTokens - last.cacheWriteTokens),
              reasoningTokens: Math.max(0, tot.reasoningTokens - last.reasoningTokens),
              totalTokens: Math.max(0, tot.totalTokens - last.totalTokens),
            });
          } else {
            turnStartTotalUsage = normalizeTokenUsage({});
          }
        }
        latestTotalUsage = tot;
      }
      if (last) {
        lastTurnUsage = last;
      }
      return;
    }

    if (method === 'turn/completed') {
      ctx.registerSteerHandler?.(null);
      const actual = extractReportedSelection(notifParams);
      if (actual) ctx.onModelActual?.(actual);
      emitTurnUsageOnce();
      const turn = isRecord(notifParams.turn) ? notifParams.turn : notifParams;
      const status = String(turn.status ?? 'completed').toLowerCase();
      if (status === 'interrupted') {
        rejectTurn?.(new Error('Agent 已手动停止'));
        return;
      }
      if (status === 'failed' || status === 'error') {
        const errObj = isRecord(turn.error) ? turn.error : null;
        const msg =
          asNonEmptyString(errObj?.message) ??
          asNonEmptyString(turn.error) ??
          asNonEmptyString(notifParams.message) ??
          'Codex app-server 回合执行失败';
        rejectTurn?.(new Error(msg));
        return;
      }
      resolveTurn?.((streamedText || finalItemText).trim());
    }
  };

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return;
    let parsed: CodexRpcMessage;
    try {
      parsed = JSON.parse(trimmed) as CodexRpcMessage;
    } catch {
      return;
    }

    // Response to our client RPC request
    if (parsed.id !== undefined && !parsed.method) {
      const id = Number(parsed.id);
      const waiter = pending.get(id);
      if (!waiter) return;
      pending.delete(id);
      if (parsed.error) {
        waiter.reject(new Error(parsed.error.message || 'Codex app-server JSON-RPC error'));
      } else {
        waiter.resolve(parsed.result);
      }
      return;
    }

    // Server-initiated request (has id + method)
    if (parsed.id !== undefined && typeof parsed.method === 'string') {
      void handleServerRequest(parsed);
      return;
    }

    // Server notification (has method, no id)
    if (typeof parsed.method === 'string') {
      handleNotification(parsed.method, isRecord(parsed.params) ? parsed.params : {});
    }
  };

  proc.stdout.on('data', (buf: Buffer) => {
    clock.activity();
    lineBuffer += buf.toString('utf8');
    let idx: number;
    while ((idx = lineBuffer.indexOf('\n')) !== -1) {
      const line = lineBuffer.slice(0, idx);
      lineBuffer = lineBuffer.slice(idx + 1);
      handleLine(line);
    }
  });

  proc.stderr.on('data', (buf: Buffer) => {
    clock.activity();
    stderr = appendBoundedTail(stderr, buf.toString('utf8'), MAX_STDERR_TAIL_CHARS);
  });

  proc.on('error', (err) => {
    closed = true;
    ctx.registerSteerHandler?.(null);
    rejectAll(new Error(`无法启动 CLI (${binary}): ${err.message}`));
  });

  proc.on('close', (code) => {
    closed = true;
    ctx.registerSteerHandler?.(null);
    if (lineBuffer.trim()) handleLine(lineBuffer);
    if (!initialized && looksLikeUnsupportedSubcommand(stderr)) {
      rejectAll(
        new CodexAppServerUnsupportedError(
          `当前 Codex 版本不支持 app-server 子命令: ${stderr.trim()}`
        )
      );
      return;
    }
    if (abortReason) {
      rejectAll(new Error(abortReason));
      return;
    }
    const finalOut = (streamedText || finalItemText).trim();
    if (code === 0 && finalOut) {
      resolveTurn?.(finalOut);
    }
    rejectAll(
      new Error(`Codex app-server (${binary}) 提前退出 (code=${code}): ${stderr.trim() || '无输出'}`)
    );
  });

  try {
    // 1. Handshake
    await rpcCall('initialize', {
      clientInfo: {
        name: 'ukihashi',
        title: 'Ukihashi',
        version: '0.2.0',
      },
      capabilities: {
        experimentalApi: true,
      },
    });
    initialized = true;
    sendWire({ method: 'initialized', params: {} });

    let selection: import('../../shared/types').ModelSelection | undefined = model?.trim() ? { model: model.trim(), effort: ctx.agent.effort || undefined } : undefined;
    if (selection) {
      const row = validateModel(await readCodexModels(rpcCall), selection);
      selection.effort ??= row.defaultEffort;
    }

    // Omit both fields for native defaults. A selection applies to this member only.
    const access = nativeOptions(ctx.agent).length ? ctx.agent.nativeAccess : null;
    const permissions = access === 'default' && ctx.agent.sessionId
      ? await readCodexAccess(rpcCall, cwd)
      : codexPermissions(access);
    let resumedWithModel = false;
    if (ctx.agent.sessionId) {
      try {
        const resumed = await rpcCall('thread/resume', {
          ...permissions,
          threadId: ctx.agent.sessionId,
          cwd,
        });
        resumedWithModel = isRecord(resumed) && typeof resumed.model === 'string';
        activeThreadId = extractThreadId(resumed) ?? ctx.agent.sessionId;
      } catch (error) {
        // Never run a task in an empty thread when the user chose a saved conversation.
        throw new Error(`无法恢复 Codex 历史对话，未启动新会话。请重试或重置会话。
${(error as Error).message}`);
      }
    }

    if (resumedWithModel && !selection) {
      selection = await readCodexDefaults(rpcCall, cwd);
    }
    if (!activeThreadId) {
      const startParams: Record<string, unknown> = { cwd, ...permissions };
      if (model?.trim()) {
        startParams.model = model.trim();
      }
      const started = await rpcCall('thread/start', startParams);
      activeThreadId = extractThreadId(started);
      if (!activeThreadId) {
        throw new Error('Codex app-server thread/start 未返回 thread.id');
      }
      ctx.onSessionId?.(activeThreadId);
    }

    // 3. Register live turn/steer handler so mid-turn messages steer smoothly without waiting
    ctx.registerSteerHandler?.(async (steerText: string): Promise<boolean> => {
      if (closed || !activeThreadId || !activeTurnId) return false;
      try {
        await rpcCall('turn/steer', {
          threadId: activeThreadId,
          expectedTurnId: activeTurnId,
          input: [{ type: 'text', text: steerText }],
        });
        return true;
      } catch {
        return false;
      }
    });

    // 4. Kick off turn
    if (selection) ctx.onModelRequest?.(selection);
    const turnStarted = await rpcCall('turn/start', {
      threadId: activeThreadId,
      ...selection,
      input: [{ type: 'text', text: prompt }],
    });
    const actualFromStart = extractReportedSelection(turnStarted);
    if (actualFromStart) ctx.onModelActual?.(actualFromStart);
    const startedTurnId = extractTurnId(turnStarted);
    if (startedTurnId) {
      activeTurnId = startedTurnId;
    }

    // 5. Wait for turn/completed
    const turnText = await turnDonePromise;
    emitTurnUsageOnce();
    return turnText;
  } finally {
    clock.dispose();
    ctx.signal?.removeEventListener('abort', onAbort);
    ctx.registerSteerHandler?.(null);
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
