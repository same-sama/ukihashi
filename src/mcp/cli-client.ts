import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BRIDGE_VERSION } from './bridge-core';

const CLI_CAPABILITIES = 'cli-wait,silent-hold,runtime-sync';

interface RuntimeConfig {
  baseUrl: string;
  token: string;
  isRemote: boolean;
  runtimeFilePath: string | null;
}

function readRuntimeFile(filePath: string): { port?: number; token?: string } | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      port?: unknown;
      token?: unknown;
    };
    const port =
      typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port >= 1 && parsed.port <= 65535
        ? parsed.port
        : undefined;
    const token =
      typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : undefined;
    return port || token ? { port, token } : null;
  } catch {
    return null;
  }
}

function resolveRuntime(): RuntimeConfig {
  const rawUrl = (process.env.UKIHASHI_URL || '').trim();
  const runtimeFilePath = rawUrl
    ? null
    : (process.env.UKIHASHI_RUNTIME_FILE || '').trim() ||
      path.join(os.homedir(), '.ukihashi', 'runtime.json');
  let port = Number.parseInt(process.env.UKIHASHI_PORT || '18761', 10) || 18761;
  let token = (process.env.UKIHASHI_TOKEN || '').trim();
  if (runtimeFilePath) {
    const live = readRuntimeFile(runtimeFilePath);
    if (live?.port) port = live.port;
    if (live?.token) token = live.token;
  }
  const baseUrl = rawUrl
    ? rawUrl.replace(/\/mcp\/?$/, '').replace(/\/+$/, '')
    : `http://${process.env.UKIHASHI_HOST || '127.0.0.1'}:${port}`;
  const isRemote = Boolean(rawUrl) && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i.test(baseUrl);
  return { baseUrl, token, isRemote, runtimeFilePath };
}

async function callMcpToolOnce(
  toolName: string,
  args: Record<string, unknown>,
  rt: RuntimeConfig,
  signal?: AbortSignal,
  timeoutMs = 65_000
): Promise<{ status: number; data?: unknown; errorText?: string }> {
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs) : null;
  const onExternalAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${rt.token}`,
      'X-Ukihashi-Bridge-Version': BRIDGE_VERSION,
      'X-Ukihashi-Bridge-Capabilities': CLI_CAPABILITIES,
    };
    if (rt.isRemote) headers['X-Ukihashi-Remote'] = '1';

    const res = await fetch(`${rt.baseUrl}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
      signal: controller.signal,
      redirect: 'error',
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        status: res.status,
        errorText: `Ukihashi HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}`,
      };
    }
    const rpc = (await res.json()) as {
      error?: { message?: string };
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    if (rpc.error) throw new Error(rpc.error.message || 'MCP RPC error');
    const text = rpc.result?.content?.[0]?.text ?? '';
    if (rpc.result?.isError) throw new Error(text || 'Ukihashi tool error');
    try {
      return { status: 200, data: JSON.parse(text) };
    } catch {
      return { status: 200, data: { text } };
    }
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function callMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 65_000
): Promise<unknown> {
  const rt = resolveRuntime();
  if (!rt.token) {
    throw new Error('找不到 Ukihashi 本地运行凭据（~/.ukihashi/runtime.json），请确认 Ukihashi 已启动。');
  }
  const first = await callMcpToolOnce(toolName, args, rt, signal, timeoutMs);
  if (first.status === 200) return first.data;

  // If local Ukihashi restarted and rotated its token/port, refresh runtime.json and retry once transparently
  if ((first.status === 401 || first.status === 403) && !rt.isRemote && rt.runtimeFilePath) {
    const refreshed = resolveRuntime();
    if (refreshed.token && (refreshed.token !== rt.token || refreshed.baseUrl !== rt.baseUrl)) {
      const retry = await callMcpToolOnce(toolName, args, refreshed, signal, timeoutMs);
      if (retry.status === 200) return retry.data;
      throw new Error(retry.errorText || `Ukihashi HTTP ${retry.status}`);
    }
  }
  throw new Error(first.errorText || `Ukihashi HTTP ${first.status}`);
}

async function callMcpToolWithRetry(
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 65_000
): Promise<unknown> {
  const delays = [300, 800];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await callMcpTool(toolName, args, signal, timeoutMs);
    } catch (err) {
      if (toolName === 'ukihashi_join' || signal?.aborted || attempt >= delays.length || !isTransientError(err)) {
        throw err;
      }
      await sleep(delays[attempt], signal);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function isTransientError(err: unknown): boolean {
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } } | null;
  const msg = `${e?.message || err || ''} ${e?.cause?.message || ''}`.toLowerCase();
  const code = String(e?.code || e?.cause?.code || '').toUpperCase();
  const name = String(e?.name || '');
  return (
    name === 'AbortError' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ERR_SOCKET_CLOSED' ||
    code === 'UND_ERR_SOCKET' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'UND_ERR_HEADERS_TIMEOUT' ||
    code === 'UND_ERR_BODY_TIMEOUT' ||
    msg.includes('fetch failed') ||
    msg.includes('other side closed') ||
    msg.includes('socket hang up') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset') ||
    msg.includes('socket') ||
    msg.includes('timed out') ||
    msg.includes('operation was aborted') ||
    msg.includes('network') ||
    msg.includes('ukihashi http 502') ||
    msg.includes('ukihashi http 503') ||
    msg.includes('ukihashi http 504') ||
    msg.includes('ukihashi 正在退出') ||
    msg.includes('ukihashi restarting') ||
    msg.includes('找不到 ukihashi 本地运行凭据')
  );
}

async function readStdinAll(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

const BOOLEAN_FLAGS = new Set([
  'stdin',
  'final',
  'progress',
  'reset',
  'multi',
  'notify',
  'dry-run',
  'auto-commit',
  'help',
]);

export interface ParsedCliFlags {
  positional: string[];
  flags: Record<string, string | boolean>;
  multiFlags: Record<string, string[]>;
}

export function parseFlags(argv: string[]): ParsedCliFlags {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const multiFlags: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const key = token.slice(2, eq);
        const val = token.slice(eq + 1);
        flags[key] = val;
        (multiFlags[key] ??= []).push(val);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (BOOLEAN_FLAGS.has(key) || next === undefined || next.startsWith('--')) {
          flags[key] = true;
        } else {
          flags[key] = next;
          (multiFlags[key] ??= []).push(next);
          i += 1;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags, multiFlags };
}

function parseListOption(raw: string | boolean | undefined, multi?: string[]): string[] {
  const items: string[] = [];
  if (multi && multi.length > 0) {
    for (const entry of multi) {
      for (const part of entry.split(',')) {
        const trimmed = part.trim();
        if (trimmed) items.push(trimmed);
      }
    }
    return items;
  }
  if (typeof raw === 'string' && raw.trim()) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) items.push(trimmed);
    }
  }
  return items;
}

export const USAGE = `Ukihashi CLI (免 MCP 本地直连)
Usage:
  ukihashi-cli rooms
  ukihashi-cli join-existing <roomId> <memberName>   保留原目录和任务，按需查看房间消息
  ukihashi-cli join <roomId> <memberName> [--ticket <one-time-ticket>]
  新接入自动分配名称。后续命令请使用返回的 me.name，并追加 --session <sessionKey>。
  ukihashi-cli wait <roomId> <memberName> [--timeout <sec, 0=持续挂机>] [--max-reconnect <sec, 0=持续重连>]
  ukihashi-cli post <roomId> <memberName> <message> [--final] [--progress] [--reply-to <id>] [--stdin]
  ukihashi-cli read <roomId> [--after <id> | --message-id <id>] [--member <name>]
  ukihashi-cli worktree <roomId> <memberName>
  ukihashi-cli inspect-worktree <roomId> <memberName> [--file <path>] [--worktree-id <id>]
  ukihashi-cli merge-worktree <roomId> <memberName> [--caller <leadName>] [--strategy squash|merge] [--message <msg>] [--auto-commit] [--dry-run] [--worktree-id <id>]
  ukihashi-cli land <roomId> <memberName> [同 merge-worktree]
  ukihashi-cli tasks <roomId> [--status <status>] [--assignee <name>]
  ukihashi-cli task list <roomId> [--status <status>] [--assignee <name>]
  ukihashi-cli task create <roomId> <title> [--desc <text>] [--assignee <name>] [--by <name>] [--status <status>]
  ukihashi-cli task update <roomId> <taskId> [--status <todo|queued|in_progress|review|blocked|done>] [--title <text>] [--desc <text>] [--assignee <name>]
  ukihashi-cli task done <roomId> <taskId>
  ukihashi-cli steps <roomId> <memberName> [--title <text>] [--steps '<json>'] [--step '<title>:<status>[:<owner>]' ...] [--reset] [--stdin]
  ukihashi-cli deliverable <roomId> <memberName> --summary <text> --verification <text> [--files <a,b>] [--artifacts <a,b>] [--issues <text>] [--stdin]
  ukihashi-cli ask-user <roomId> <memberName> --summary <text> --question <text> --options '[{"label":"方案A","whatHappens":"选了会怎么做","recommended":true},{"label":"方案B","whatHappens":"选了会怎么做"}]' [--multi] [--stdin]
      (提示：--options 推荐传对象数组，也可简写为字符串数组如 '["方案A：具体说明","方案B：具体说明"]')
  ukihashi-cli handoff create <roomId> <fromAgent> [--to <name>] [--task <taskId>] [--summary <text>] [--next '<step>' ...] [--notify]
  ukihashi-cli handoff get <roomId> [handoffId] [--to <name>]
  ukihashi-cli handoff list <roomId> [--to <name>]
  ukihashi-cli team <roomId>`;

export interface RunWaitLoopOptions {
  /** Maximum reconnect duration in seconds. Default: 0 (unlimited) when timeoutSec <= 0, else >= 300s. */
  maxReconnectSec?: number;
  callTool?: (
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs?: number
  ) => Promise<unknown>;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  nowFn?: () => number;
  logStderr?: (msg: string) => void;
}

export async function runWaitLoop(
  roomId: string,
  agentName: string,
  timeoutSec: number,
  signal: AbortSignal,
  options?: RunWaitLoopOptions
): Promise<unknown> {
  const callTool = options?.callTool ?? callMcpTool;
  const sleepFn = options?.sleepFn ?? sleep;
  const nowFn = options?.nowFn ?? (() => Date.now());
  const logStderr = options?.logStderr ?? ((msg: string) => console.error(msg));

  const isUnlimited = !Number.isFinite(timeoutSec) || timeoutSec <= 0;
  const startMs = nowFn();
  const deadlineMs = isUnlimited ? Number.POSITIVE_INFINITY : startMs + timeoutSec * 1000;
  const explicitMaxReconnect = options?.maxReconnectSec;
  const maxReconnectMs =
    typeof explicitMaxReconnect === 'number' && Number.isFinite(explicitMaxReconnect)
      ? explicitMaxReconnect <= 0
        ? Number.POSITIVE_INFINITY
        : explicitMaxReconnect * 1000
      : isUnlimited
        ? Number.POSITIVE_INFINITY
        : Math.max(300_000, timeoutSec * 1000);

  const chunkSec = 25;
  let reconnecting = false;
  let reconnectElapsedMs = 0;
  let lastFailureAt: number | null = null;
  let attempt = 0;

  while (!signal.aborted) {
    const remainingMs = isUnlimited ? Number.POSITIVE_INFINITY : deadlineMs - nowFn();
    if (!isUnlimited && remainingMs <= 0) {
      return {
        woken: false,
        reason: 'timeout',
        hint: '等待超时，暂无新消息。重新执行 wait 即可继续挂机。',
      };
    }

    const thisChunkSec = isUnlimited
      ? chunkSec
      : Math.min(chunkSec, Math.max(1, Math.ceil(remainingMs / 1000)));
    const willContinueIfTimeout = isUnlimited || remainingMs - thisChunkSec * 1000 > 500;

    try {
      const data = (await callTool(
        'ukihashi_wait_for_turn',
        {
          roomId,
          agentName,
          timeoutSec: thisChunkSec,
          _silentPoll: willContinueIfTimeout,
        },
        signal,
        (thisChunkSec + 20) * 1000
      )) as { woken?: boolean; reason?: string; instructions?: string };

      if (
        data &&
        data.woken === false &&
        data.reason === 'stopped' &&
        typeof data.instructions === 'string' &&
        data.instructions.includes('Ukihashi 正在退出') &&
        willContinueIfTimeout &&
        (isUnlimited || nowFn() < deadlineMs - 500)
      ) {
        throw new Error('Ukihashi 正在退出');
      }

      if (reconnecting) {
        logStderr('[ukihashi-cli] 已重新连上 Ukihashi，继续静默监听。');
        reconnecting = false;
      }
      reconnectElapsedMs = 0;
      lastFailureAt = null;
      attempt = 0;

      if (
        data &&
        data.woken === false &&
        data.reason === 'timeout' &&
        willContinueIfTimeout &&
        (isUnlimited || nowFn() < deadlineMs - 500)
      ) {
        continue;
      }
      return data;
    } catch (err) {
      if (signal.aborted) {
        return { woken: false, reason: 'cancelled' };
      }
      if (!isTransientError(err)) {
        throw err;
      }

      const now = nowFn();
      if (!reconnecting) {
        reconnecting = true;
        logStderr(
          `[ukihashi-cli] 连接暂时中断（${(err as Error).message || String(err)}），正在指数退避自动重连…`
        );
      }
      if (lastFailureAt !== null) {
        // Clamp per-step elapsed time to 30s so OS sleep/wake clock jumps never cause instant false timeout
        const delta = Math.max(0, now - lastFailureAt);
        reconnectElapsedMs += Math.min(delta, 30_000);
      }
      lastFailureAt = now;

      if (Number.isFinite(maxReconnectMs) && reconnectElapsedMs >= maxReconnectMs) {
        throw new Error(`重连 Ukihashi 超时（${(err as Error).message}），请确认 Ukihashi 已开启。`);
      }

      // Exponential backoff: 500ms -> 1s -> 2s -> 4s -> 8s -> 15s cap
      const delayMs = Math.min(15_000, 500 * Math.pow(2, Math.min(attempt, 5)));
      attempt += 1;
      try {
        await sleepFn(delayMs, signal);
      } catch {
        return { woken: false, reason: 'cancelled' };
      }
    }
  }
  return { woken: false, reason: 'cancelled' };
}

function normalizeAskUserOptions(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    if (typeof item === 'string') {
      let text = item.trim();
      let recommended = false;
      const recMatch = /^(?:\(\s*recommended\s*\)|（\s*推荐\s*）|\[\s*推荐\s*\])\s*/i.exec(text);
      if (recMatch) {
        recommended = true;
        text = text.slice(recMatch[0].length).trim();
      }
      const sepMatch = /^([^|：:]{1,28}?)\s*(?:\||：|:)\s*(.+)$/.exec(text);
      const label = sepMatch ? sepMatch[1].trim() : text.length > 24 ? `${text.slice(0, 23)}…` : text;
      const whatHappens = sepMatch ? sepMatch[2].trim() : text;
      return {
        label,
        whatHappens,
        ...(recommended ? { recommended: true } : {}),
      };
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>;
      const label = typeof obj.label === 'string' ? obj.label.trim() : '';
      const whatHappens =
        typeof obj.whatHappens === 'string' && obj.whatHappens.trim()
          ? obj.whatHappens.trim()
          : typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim()
            : typeof obj.detail === 'string' && obj.detail.trim()
              ? obj.detail.trim()
              : '';
      if (label && whatHappens && !obj.whatHappens) {
        return { ...obj, label, whatHappens };
      }
    }
    return item;
  });
}

function parseStepsInput(
  flags: Record<string, string | boolean>,
  multiFlags: Record<string, string[]>,
  stdinText: string
): { title?: string; reset?: boolean; steps: Array<{ title: string; status: string; owner?: string }> } {
  if (stdinText) {
    const parsed = JSON.parse(stdinText) as
      | Array<{ title: string; status: string; owner?: string }>
      | { title?: string; reset?: boolean; steps?: Array<{ title: string; status: string; owner?: string }> };
    if (Array.isArray(parsed)) {
      return {
        title: typeof flags.title === 'string' ? flags.title : undefined,
        reset: flags.reset === true,
        steps: parsed,
      };
    }
    if (parsed && Array.isArray(parsed.steps)) {
      return {
        title: typeof flags.title === 'string' ? flags.title : parsed.title,
        reset: flags.reset === true || Boolean(parsed.reset),
        steps: parsed.steps,
      };
    }
    throw new Error('stdin JSON 必须是步骤数组或包含 steps 字段的对象');
  }

  if (typeof flags.steps === 'string' && flags.steps.trim()) {
    const parsed = JSON.parse(flags.steps) as Array<{ title: string; status: string; owner?: string }>;
    if (!Array.isArray(parsed)) throw new Error('--steps 必须是 JSON 数组');
    return {
      title: typeof flags.title === 'string' ? flags.title : undefined,
      reset: flags.reset === true,
      steps: parsed,
    };
  }

  const rawSteps = multiFlags.step ?? [];
  if (rawSteps.length > 0) {
    const steps = rawSteps.map((entry) => {
      const parts = entry.split(':');
      const title = (parts[0] || '').trim();
      const status = (parts[1] || 'pending').trim();
      const owner = parts[2]?.trim() || undefined;
      return owner ? { title, status, owner } : { title, status };
    });
    return {
      title: typeof flags.title === 'string' ? flags.title : undefined,
      reset: flags.reset === true,
      steps,
    };
  }

  throw new Error(
    '请通过 --steps \'[{"title":"步骤1","status":"in_progress"}]\'、重复 --step "标题:状态[:负责人]" 或 --stdin 提供步骤列表'
  );
}

export async function runCli(
  argv: string[],
  options?: {
    signal?: AbortSignal;
    callTool?: (
      toolName: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
      timeoutMs?: number
    ) => Promise<unknown>;
    readStdin?: () => Promise<string>;
    log?: (text: string) => void;
    logStderr?: (text: string) => void;
  }
): Promise<unknown> {
  const [command, ...rest] = argv;
  const log = options?.log ?? ((text: string) => console.log(text));
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    log(USAGE);
    return { help: true };
  }


  const readStdin = options?.readStdin ?? readStdinAll;
  const ac = new AbortController();
  const signal = options?.signal ?? ac.signal;
  const { positional, flags, multiFlags } = parseFlags(rest);
  const sessionKey = flags.session;
  const sessionTicket = flags.ticket;
  if (sessionKey !== undefined && (typeof sessionKey !== 'string' || !sessionKey))
    throw new Error('缺少 --session 参数');
  if (
    sessionTicket !== undefined &&
    (command !== 'join' || typeof sessionTicket !== 'string' || !sessionTicket)
  )
    throw new Error('--ticket 仅用于 join 续听或接管');
  const withSession =
    (call: typeof callMcpTool): typeof callMcpTool =>
    (name, args, signal, timeout) =>
      call(
        name,
        { ...args, ...(sessionKey ? { sessionKey } : {}), ...(sessionTicket ? { sessionTicket } : {}) },
        signal,
        timeout
      );
  const callTool = withSession(options?.callTool ?? callMcpToolWithRetry);
  const rawWaitCallTool = withSession(options?.callTool ?? callMcpTool);

  if (flags.help === true) {
    log(USAGE);
    return { help: true };
  }

  if (command === 'rooms') {
    const out = await callTool('ukihashi_list_rooms', {}, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'team') {
    const [roomId] = positional;
    if (!roomId) throw new Error('用法: ukihashi-cli team <roomId>');
    const out = await callTool('ukihashi_list_team', { roomId }, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'join' || command === 'join-existing') {
    const [roomId, agentName] = positional;
    if (!roomId || !agentName) throw new Error('用法: ukihashi-cli join <roomId> <memberName>');
    const out = await callTool('ukihashi_join', {
      roomId, agentName,
      ...(command === 'join-existing' ? { sessionMode: 'existing' } : {}),
    }, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'wait') {
    const [roomId, agentName] = positional;
    if (!roomId || !agentName) {
      throw new Error('用法: ukihashi-cli wait <roomId> <memberName> [--timeout 0] [--max-reconnect 0]');
    }
    const rawTimeout = typeof flags.timeout === 'string' ? Number(flags.timeout) : 0;
    const rawMaxReconnect =
      typeof flags['max-reconnect'] === 'string' ? Number(flags['max-reconnect']) : undefined;
    const out = await runWaitLoop(
      roomId,
      agentName,
      Number.isFinite(rawTimeout) ? rawTimeout : 0,
      signal,
      {
        maxReconnectSec:
          rawMaxReconnect !== undefined && Number.isFinite(rawMaxReconnect)
            ? rawMaxReconnect
            : undefined,
        callTool: rawWaitCallTool,
        logStderr: options?.logStderr,
      }
    );
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'post') {
    const [roomId, agentName, ...msgParts] = positional;
    if (!roomId || !agentName) {
      throw new Error('用法: ukihashi-cli post <roomId> <memberName> <message>');
    }
    const body = flags.stdin ? (await readStdin()).trim() : msgParts.join(' ').trim();
    if (!body) throw new Error('消息内容不能为空');
    const args: Record<string, unknown> = { roomId, author: agentName, body };
    if (flags.final === true) args.isFinal = true;
    if (flags.progress === true) args.isProgress = true;
    if (typeof flags['reply-to'] === 'string' && /^\d+$/.test(flags['reply-to'])) {
      args.replyTo = Number(flags['reply-to']);
    }
    const attachments = parseListOption(flags.attachments, multiFlags.attachment);
    if (attachments.length > 0) args.attachments = attachments;
    const out = await callTool('ukihashi_post_message', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'read') {
    const [roomId] = positional;
    if (!roomId) throw new Error('用法: ukihashi-cli read <roomId> [--after <id> | --message-id <id>] [--member <name>]');
    const args: Record<string, unknown> = { roomId };
    if (flags['message-id'] !== undefined) {
      const id = Number(flags['message-id']);
      if (typeof flags['message-id'] !== 'string' || !Number.isSafeInteger(id) || id <= 0 || flags.after !== undefined) {
        throw new Error('--message-id 需要正整数，不能与 --after 同时使用');
      }
      args.messageId = id;
    }
    if (typeof flags.after === 'string' && /^\d+$/.test(flags.after)) {
      args.after = Number(flags.after);
    }
    const member =
      typeof flags.member === 'string'
        ? flags.member
        : typeof flags.agent === 'string'
          ? flags.agent
          : '';
    if (member.trim()) args.agentName = member.trim();
    const out = await callTool('ukihashi_read_messages', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'worktree') {
    const [roomId, agentName] = positional;
    if (!roomId || !agentName) throw new Error('用法: ukihashi-cli worktree <roomId> <memberName>');
    const out = await callTool('ukihashi_get_worktree', { roomId, agentName }, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'inspect-worktree' || command === 'inspect') {
    const [roomId, agentName] = positional;
    if (!roomId || !agentName) {
      throw new Error('用法: ukihashi-cli inspect-worktree <roomId> <memberName> [--file <path>]');
    }
    const args: Record<string, unknown> = { roomId, agentName };
    if (typeof flags.file === 'string' && flags.file.trim()) args.filePath = flags.file.trim();
    if (typeof flags['worktree-id'] === 'string' && flags['worktree-id'].trim()) {
      args.worktreeId = flags['worktree-id'].trim();
    }
    const out = await callTool('ukihashi_inspect_worktree', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'merge-worktree' || command === 'land') {
    const [roomId, agentName] = positional;
    if (!roomId || !agentName) {
      throw new Error(
        '用法: ukihashi-cli merge-worktree <roomId> <memberName> [--caller <leadName>] [--strategy squash|merge] [--message <msg>] [--auto-commit] [--dry-run]'
      );
    }
    const args: Record<string, unknown> = { roomId, agentName };
    if (typeof flags.caller === 'string' && flags.caller.trim()) args.caller = flags.caller.trim();
    if (typeof flags.strategy === 'string' && flags.strategy.trim()) {
      args.strategy = flags.strategy.trim();
    }
    if (typeof flags.message === 'string' && flags.message.trim()) {
      args.commitMessage = flags.message.trim();
    }
    if (flags['auto-commit'] === true) args.autoCommitDirty = true;
    if (flags['dry-run'] === true) args.dryRun = true;
    if (typeof flags['worktree-id'] === 'string' && flags['worktree-id'].trim()) {
      args.worktreeId = flags['worktree-id'].trim();
    }
    const out = await callTool('ukihashi_merge_worktree', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'tasks') {
    const [roomId] = positional;
    if (!roomId) throw new Error('用法: ukihashi-cli tasks <roomId> [--status <status>] [--assignee <name>]');
    const args: Record<string, unknown> = { roomId };
    if (typeof flags.status === 'string' && flags.status.trim()) args.status = flags.status.trim();
    if (typeof flags.assignee === 'string' && flags.assignee.trim()) {
      args.assignedAgentName = flags.assignee.trim();
    }
    const out = await callTool('ukihashi_list_tasks', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'task') {
    const [sub, ...subPos] = positional;
    if (sub === 'list') {
      const [roomId] = subPos;
      if (!roomId) throw new Error('用法: ukihashi-cli task list <roomId> [--status <status>] [--assignee <name>]');
      const args: Record<string, unknown> = { roomId };
      if (typeof flags.status === 'string' && flags.status.trim()) args.status = flags.status.trim();
      if (typeof flags.assignee === 'string' && flags.assignee.trim()) {
        args.assignedAgentName = flags.assignee.trim();
      }
      const out = await callTool('ukihashi_list_tasks', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    if (sub === 'done') {
      const [roomId, taskId] = subPos;
      if (!roomId || !taskId) throw new Error('用法: ukihashi-cli task done <roomId> <taskId>');
      const out = await callTool('ukihashi_update_task', { roomId, taskId, status: 'done' }, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    if (sub === 'update') {
      const [roomId, taskId] = subPos;
      if (!roomId || !taskId) {
        throw new Error(
          '用法: ukihashi-cli task update <roomId> <taskId> [--status <status>] [--title <text>] [--desc <text>] [--assignee <name>]'
        );
      }
      const args: Record<string, unknown> = { roomId, taskId };
      if (typeof flags.status === 'string' && flags.status.trim()) args.status = flags.status.trim();
      if (typeof flags.title === 'string') args.title = flags.title;
      if (typeof flags.desc === 'string') args.description = flags.desc;
      if (typeof flags.assignee === 'string') args.assignedAgentName = flags.assignee;
      const out = await callTool('ukihashi_update_task', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    if (sub === 'create') {
      const [roomId, ...titleParts] = subPos;
      const title = (typeof flags.title === 'string' ? flags.title : titleParts.join(' ')).trim();
      if (!roomId || !title) {
        throw new Error(
          '用法: ukihashi-cli task create <roomId> <title> [--desc <text>] [--assignee <name>] [--by <name>] [--status <status>]'
        );
      }
      const args: Record<string, unknown> = { roomId, title };
      if (typeof flags.desc === 'string') args.description = flags.desc;
      if (typeof flags.assignee === 'string' && flags.assignee.trim()) {
        args.assignedAgentName = flags.assignee.trim();
      }
      if (typeof flags.by === 'string' && flags.by.trim()) args.createdBy = flags.by.trim();
      if (typeof flags.status === 'string' && flags.status.trim()) args.status = flags.status.trim();
      const out = await callTool('ukihashi_update_task', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    throw new Error('用法: ukihashi-cli task <list|create|update|done> ...');
  }

  if (command === 'steps') {
    const [roomId, author] = positional;
    if (!roomId || !author) {
      throw new Error(
        '用法: ukihashi-cli steps <roomId> <memberName> [--title <text>] [--steps \'<json>\'] [--step "标题:状态[:负责人]"] [--reset] [--stdin]'
      );
    }
    const stdinText = flags.stdin ? (await readStdin()).trim() : '';
    const parsed = parseStepsInput(flags, multiFlags, stdinText);
    const args: Record<string, unknown> = {
      roomId,
      author,
      steps: parsed.steps,
    };
    if (parsed.title) args.title = parsed.title;
    if (parsed.reset) args.reset = true;
    const out = await callTool('ukihashi_update_steps', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'deliverable') {
    const [roomId, author] = positional;
    if (!roomId || !author) {
      throw new Error(
        '用法: ukihashi-cli deliverable <roomId> <memberName> --summary <text> --verification <text> [--files <a,b>] [--artifacts <a,b>] [--issues <text>]'
      );
    }
    let payload: Record<string, unknown> = {};
    if (flags.stdin) {
      const raw = (await readStdin()).trim();
      if (raw) payload = JSON.parse(raw) as Record<string, unknown>;
    }
    const summary =
      typeof flags.summary === 'string' ? flags.summary : String(payload.summary || '');
    const verification =
      typeof flags.verification === 'string'
        ? flags.verification
        : String(payload.verification || '');
    const filesModified =
      parseListOption(flags.files, multiFlags.file).length > 0
        ? parseListOption(flags.files, multiFlags.file)
        : Array.isArray(payload.filesModified)
          ? payload.filesModified
          : [];
    const artifacts =
      parseListOption(flags.artifacts, multiFlags.artifact).length > 0
        ? parseListOption(flags.artifacts, multiFlags.artifact)
        : Array.isArray(payload.artifacts)
          ? payload.artifacts
          : [];
    const knownIssues =
      typeof flags.issues === 'string'
        ? flags.issues
        : typeof payload.knownIssues === 'string'
          ? payload.knownIssues
          : undefined;

    const args: Record<string, unknown> = {
      roomId,
      author,
      summary,
      verification,
      filesModified,
      artifacts,
      ...(knownIssues ? { knownIssues } : {}),
    };
    const out = await callTool('ukihashi_submit_deliverable', args, signal);
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'ask-user') {
    const [roomId, author] = positional;
    if (!roomId || !author) {
      throw new Error(
        '用法: ukihashi-cli ask-user <roomId> <memberName> --summary <text> --question <text> --options \'[{"label":"方案A","whatHappens":"选了会怎么做","recommended":true},{"label":"方案B","whatHappens":"选了会怎么做"}]\' [--multi] [--stdin]'
      );
    }
    let payload: Record<string, unknown> = {};
    if (flags.stdin) {
      const raw = (await readStdin()).trim();
      if (raw) payload = JSON.parse(raw) as Record<string, unknown>;
    }
    const summary =
      typeof flags.summary === 'string' ? flags.summary : String(payload.summary || '');
    const question =
      typeof flags.question === 'string' ? flags.question : String(payload.question || '');
    const rawOptions =
      typeof flags.options === 'string' && flags.options.trim()
        ? JSON.parse(flags.options)
        : payload.options;
    const optionsVal = normalizeAskUserOptions(rawOptions);
    const multiSelect = flags.multi === true || payload.multiSelect === true;
    const out = await callTool(
      'ukihashi_ask_user',
      {
        roomId,
        author,
        summary,
        question,
        options: optionsVal,
        multiSelect,
      },
      signal
    );
    log(JSON.stringify(out, null, 2));
    return out;
  }

  if (command === 'handoff') {
    const [sub, ...subPos] = positional;
    if (sub === 'list') {
      const [roomId] = subPos;
      if (!roomId) throw new Error('用法: ukihashi-cli handoff list <roomId> [--to <name>]');
      const args: Record<string, unknown> = { action: 'list', roomId };
      if (typeof flags.to === 'string' && flags.to.trim()) args.toAgent = flags.to.trim();
      const out = await callTool('ukihashi_handoff', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    if (sub === 'get') {
      const [roomId, handoffId] = subPos;
      if (!roomId) throw new Error('用法: ukihashi-cli handoff get <roomId> [handoffId] [--to <name>]');
      const args: Record<string, unknown> = { action: 'get', roomId };
      if (handoffId) args.handoffId = handoffId;
      if (typeof flags.to === 'string' && flags.to.trim()) args.toAgent = flags.to.trim();
      const out = await callTool('ukihashi_handoff', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    if (sub === 'create') {
      const [roomId, fromAgent] = subPos;
      if (!roomId || !fromAgent) {
        throw new Error(
          '用法: ukihashi-cli handoff create <roomId> <fromAgent> [--to <name>] [--task <taskId>] [--summary <text>] [--next "<step>"] [--notify]'
        );
      }
      const args: Record<string, unknown> = { action: 'create', roomId, fromAgent };
      if (typeof flags.to === 'string' && flags.to.trim()) args.toAgent = flags.to.trim();
      if (typeof flags.task === 'string' && flags.task.trim()) args.taskId = flags.task.trim();
      if (typeof flags.summary === 'string' && flags.summary.trim()) args.summary = flags.summary.trim();
      const nextSteps = multiFlags.next?.filter((s) => s.trim().length > 0) ?? [];
      if (nextSteps.length > 0) args.nextSteps = nextSteps;
      if (flags.notify === true) args.notifyRoom = true;
      const out = await callTool('ukihashi_handoff', args, signal);
      log(JSON.stringify(out, null, 2));
      return out;
    }
    throw new Error('用法: ukihashi-cli handoff <create|get|list> ...');
  }

  throw new Error(`未知命令：${command}\n\n${USAGE}`);
}

async function main(): Promise<void> {
  const ac = new AbortController();
  const onStop = () => ac.abort();
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);
  await runCli(process.argv.slice(2), { signal: ac.signal });
}

if (!process.env.VITEST && process.env.UKIHASHI_CLI_NO_AUTO_MAIN !== '1') {
  main().catch((err) => {
    console.error((err as Error).message || String(err));
    process.exitCode = 1;
  });
}
