import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { URL } from 'node:url';

export const BRIDGE_VERSION = '0.2.0';
export const BRIDGE_CAPABILITIES = 'silent-hold,cancel,runtime-sync,consult-progress';

export interface PostMcpResult {
  status: number;
  body: string;
}

export type PostMcpFn = (
  payload: unknown,
  signal: AbortSignal
) => Promise<PostMcpResult>;

export interface RuntimeOverride {
  port?: number;
  token?: string;
}

export interface BridgeConfig {
  targetUrl: URL;
  token: string;
  isRemoteTarget: boolean;
  runtimeFilePath?: string | null;
  defaultHoldSec?: number;
  chunkSec?: number;
  maxReconnectMs?: number;
  reconnectBaseDelayMs?: number;
  progressHeartbeatMs?: number;
  postMcp?: PostMcpFn;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export function readLocalRuntimeOverride(runtimeFilePath: string): RuntimeOverride | null {
  try {
    if (!fs.existsSync(runtimeFilePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(runtimeFilePath, 'utf8')) as {
      port?: unknown;
      token?: unknown;
    };
    const port =
      typeof parsed.port === 'number' && Number.isFinite(parsed.port) && parsed.port > 0
        ? parsed.port
        : undefined;
    const token =
      typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : undefined;
    if (!port && !token) return null;
    return { port, token };
  } catch {
    return null;
  }
}

export function resolveBridgeTarget(env: NodeJS.ProcessEnv = process.env): {
  targetUrl: URL;
  token: string;
  isRemoteTarget: boolean;
  runtimeFilePath: string | null;
} {
  const rawUrl = (env.UKIHASHI_URL || '').trim();
  let port = Number.parseInt(env.UKIHASHI_PORT || '18761', 10) || 18761;
  const host = env.UKIHASHI_HOST || '127.0.0.1';
  let token = (env.UKIHASHI_TOKEN || '').trim();
  const runtimeFilePath = rawUrl
    ? null
    : (env.UKIHASHI_RUNTIME_FILE || '').trim() ||
      path.join(os.homedir(), '.ukihashi', 'runtime.json');

  if (runtimeFilePath) {
    const live = readLocalRuntimeOverride(runtimeFilePath);
    if (live?.port) port = live.port;
    if (live?.token) token = live.token;
  }

  const targetUrl = rawUrl
    ? new URL(rawUrl.endsWith('/mcp') ? rawUrl : `${rawUrl.replace(/\/+$/, '')}/mcp`)
    : new URL(`http://${host}:${port}/mcp`);

  const isRemoteTarget =
    targetUrl.hostname !== '127.0.0.1' &&
    targetUrl.hostname !== 'localhost' &&
    targetUrl.hostname !== '::1' &&
    targetUrl.hostname !== '[::1]';

  return { targetUrl, token, isRemoteTarget, runtimeFilePath: isRemoteTarget ? null : runtimeFilePath };
}

export function createHttpPostMcp(
  targetUrl: URL,
  token: string,
  isRemoteTarget: boolean
): PostMcpFn {
  return (payload: unknown, signal: AbortSignal) =>
    new Promise<PostMcpResult>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Request aborted'));
        return;
      }

      const data = Buffer.from(JSON.stringify(payload), 'utf8');
      const headers: Record<string, string | number> = {
        'Content-Type': 'application/json',
        'Content-Length': data.length,
        'X-Ukihashi-Bridge-Version': BRIDGE_VERSION,
        'X-Ukihashi-Bridge-Capabilities': BRIDGE_CAPABILITIES,
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (isRemoteTarget) {
        headers['X-Ukihashi-Remote'] = '1';
      }

      const client = targetUrl.protocol === 'https:' ? https : http;
      const req = client.request(
        {
          protocol: targetUrl.protocol,
          hostname: targetUrl.hostname,
          port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method: 'POST',
          headers,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
          res.on('end', () => {
            signal.removeEventListener('abort', onAbort);
            resolve({
              status: res.statusCode ?? 200,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        }
      );

      const onAbort = () => {
        req.destroy(new Error('Request aborted'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      req.on('error', (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      });
      req.write(data);
      req.end();
    });
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Request aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Request aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isTransientNetworkError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  const code = String(e.code || '').toUpperCase();
  if (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === 'EHOSTUNREACH' ||
    code === 'UND_ERR_SOCKET'
  ) {
    return true;
  }
  const msg = String(e.message || '').toLowerCase();
  return (
    msg.includes('socket hang up') ||
    msg.includes('other side closed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('ukihashi restarting') ||
    msg.includes('ukihashi 正在退出')
  );
}

function parseWaitToolEnvelope(body: string): {
  isError?: boolean;
  errorText?: string;
  woken?: boolean;
  reason?: string;
  instructions?: string;
} | null {
  try {
    const rpc = JSON.parse(body) as {
      result?: {
        isError?: boolean;
        content?: Array<{ type?: string; text?: string }>;
      };
      error?: { message?: string };
    };
    if (rpc.error) return { isError: true, errorText: rpc.error.message };
    const text = rpc.result?.content?.[0]?.text;
    if (rpc.result?.isError) return { isError: true, errorText: text };
    if (!text) return null;
    const inner = JSON.parse(text) as {
      woken?: boolean;
      reason?: string;
      instructions?: string;
    };
    return {
      isError: false,
      woken: inner.woken,
      reason: inner.reason,
      instructions: inner.instructions,
    };
  } catch {
    return null;
  }
}

function isHostRestartWaitResponse(
  status: number,
  envelope: ReturnType<typeof parseWaitToolEnvelope>
): boolean {
  if (status === 502 || status === 503 || status === 504) return true;
  if (envelope?.isError && typeof envelope.errorText === 'string') {
    return envelope.errorText.includes('Ukihashi 正在退出');
  }
  if (
    envelope &&
    !envelope.isError &&
    envelope.woken === false &&
    envelope.reason === 'stopped' &&
    typeof envelope.instructions === 'string' &&
    envelope.instructions.includes('Ukihashi 正在退出')
  ) {
    return true;
  }
  return false;
}

export interface BridgeRuntime {
  handleLine: (line: string) => Promise<void>;
  abortAll: () => void;
  activeRequestCount: () => number;
}

export function createBridgeRuntime(
  config: BridgeConfig,
  writeOut: (msg: unknown) => void,
  writeRaw: (rawLine: string) => void = (raw) => writeOut(JSON.parse(raw))
): BridgeRuntime {
  let activeUrl = config.targetUrl;
  let activeToken = config.token;

  const refreshLocalRuntime = (): boolean => {
    if (config.isRemoteTarget || !config.runtimeFilePath) return false;
    const live = readLocalRuntimeOverride(config.runtimeFilePath);
    if (!live) return false;
    let changed = false;
    if (live.port && String(live.port) !== activeUrl.port) {
      const nextUrl = new URL(activeUrl.toString());
      nextUrl.port = String(live.port);
      activeUrl = nextUrl;
      changed = true;
    }
    if (live.token && live.token !== activeToken) {
      activeToken = live.token;
      changed = true;
    }
    return changed;
  };

  const postMcp: PostMcpFn = async (payload, signal) => {
    if (config.postMcp) {
      return config.postMcp(payload, signal);
    }
    refreshLocalRuntime();
    const runOnce = () => createHttpPostMcp(activeUrl, activeToken, config.isRemoteTarget)(payload, signal);
    try {
      const res = await runOnce();
      if ((res.status === 401 || res.status === 403) && refreshLocalRuntime()) {
        return runOnce();
      }
      return res;
    } catch (err) {
      if (isTransientNetworkError(err) && refreshLocalRuntime()) {
        return runOnce();
      }
      throw err;
    }
  };
  const now = config.now ?? (() => Date.now());
  const sleep = config.sleep ?? defaultSleep;
  // 0 = continuous silent hold (zero empty turns until woken or cancelled)
  const defaultHoldSec =
    config.defaultHoldSec !== undefined && Number.isFinite(config.defaultHoldSec) && config.defaultHoldSec > 0
      ? Math.min(Math.max(config.defaultHoldSec, 5), 86_400)
      : 0;
  const chunkSec = Math.min(Math.max(config.chunkSec ?? 25, 1), 120);
  const maxReconnectMs = config.maxReconnectMs ?? 300_000;
  const reconnectBaseDelayMs = config.reconnectBaseDelayMs ?? 500;
  const progressHeartbeatMs = config.progressHeartbeatMs ?? 5_000;

  const inFlight = new Map<string, AbortController>();

  const keyForId = (id: unknown): string =>
    typeof id === 'string' || typeof id === 'number' ? String(id) : JSON.stringify(id);

  const abortAll = () => {
    for (const ac of inFlight.values()) {
      ac.abort();
    }
    inFlight.clear();
  };

  const emitProgress = (
    progressToken: unknown,
    progress: number,
    total: number | undefined,
    message: string
  ) => {
    if (progressToken === undefined || progressToken === null) return;
    const params: Record<string, unknown> = {
      progressToken,
      progress,
      message,
    };
    if (typeof total === 'number' && total > 0) {
      params.total = total;
    }
    writeOut({
      jsonrpc: '2.0',
      method: 'notifications/progress',
      params,
    });
  };

  const writeToolError = (id: unknown, text: string) => {
    writeOut({
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [{ type: 'text', text }],
      },
    });
  };

  const handleWaitForTurn = async (
    reqObj: Record<string, unknown>,
    id: unknown,
    signal: AbortSignal
  ): Promise<void> => {
    const params = (reqObj.params as Record<string, unknown> | undefined) ?? {};
    const rawArgs = (params.arguments as Record<string, unknown> | undefined) ?? {};
    const meta = (params._meta as Record<string, unknown> | undefined) ?? {};
    const progressToken = meta.progressToken;

    const requestedHoldSec =
      typeof rawArgs.timeoutSec === 'number' && Number.isFinite(rawArgs.timeoutSec)
        ? rawArgs.timeoutSec <= 0
          ? 0
          : Math.min(Math.max(rawArgs.timeoutSec, 5), 86_400)
        : defaultHoldSec;
    const isUnlimited = requestedHoldSec === 0;

    const startMs = now();
    const deadlineMs = isUnlimited ? Number.POSITIVE_INFINITY : startMs + requestedHoldSec * 1000;
    let reconnectStartedAt: number | null = null;
    let reconnectAttempt = 0;

    while (!signal.aborted) {
      const remainingMs = isUnlimited ? Number.POSITIVE_INFINITY : deadlineMs - now();
      if (!isUnlimited && remainingMs <= 0) {
        writeOut({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  woken: false,
                  reason: 'timeout',
                  hint: 'No new message yet. Call ukihashi_wait_for_turn again to resume listening.',
                }),
              },
            ],
          },
        });
        return;
      }

      const thisChunkSec = isUnlimited
        ? chunkSec
        : Math.min(chunkSec, Math.max(1, Math.ceil(remainingMs / 1000)));
      const willContinueIfTimeout = isUnlimited || remainingMs - thisChunkSec * 1000 > 500;

      const chunkPayload = {
        ...reqObj,
        params: {
          ...params,
          arguments: {
            ...rawArgs,
            timeoutSec: thisChunkSec,
            _silentPoll: willContinueIfTimeout,
          },
        },
      };

      try {
        const res = await postMcp(chunkPayload, signal);
        if (signal.aborted) return;

        if (res.status === 401 || res.status === 403) {
          writeToolError(id, `连接被 Ukihashi 拒绝 (HTTP ${res.status}): ${res.body}`);
          return;
        }

        const envelope = parseWaitToolEnvelope(res.body);
        if (
          isHostRestartWaitResponse(res.status, envelope) &&
          willContinueIfTimeout &&
          (isUnlimited || now() < deadlineMs - 500)
        ) {
          throw Object.assign(new Error('Ukihashi restarting'), { code: 'ECONNRESET' });
        }

        reconnectStartedAt = null;
        reconnectAttempt = 0;

        const isSilentTimeout =
          envelope &&
          !envelope.isError &&
          envelope.woken === false &&
          envelope.reason === 'timeout';

        if (isSilentTimeout && willContinueIfTimeout && (isUnlimited || now() < deadlineMs - 500)) {
          const elapsedSec = Math.max(1, Math.round((now() - startMs) / 1000));
          emitProgress(
            progressToken,
            isUnlimited ? elapsedSec : Math.min(requestedHoldSec, elapsedSec),
            isUnlimited ? undefined : requestedHoldSec,
            'listening'
          );
          continue;
        }

        if (res.body.trim()) {
          writeRaw(res.body.trim());
        }
        return;
      } catch (err) {
        if (signal.aborted) return;
        if (!isTransientNetworkError(err)) {
          writeToolError(
            id,
            `无法连接 Ukihashi (${config.targetUrl.toString()}): ${(err as Error).message}。请确认宿主机 Ukihashi App 已开启。`
          );
          return;
        }

        if (reconnectStartedAt === null) {
          reconnectStartedAt = now();
        }
        if (now() - reconnectStartedAt >= maxReconnectMs) {
          writeToolError(
            id,
            `无法连接 Ukihashi (${config.targetUrl.toString()}): ${(err as Error).message}。重试超时，请确认宿主机 Ukihashi App 已开启。`
          );
          return;
        }

        const delayMs = Math.min(
          5000,
          reconnectBaseDelayMs * Math.pow(2, Math.min(reconnectAttempt, 4))
        );
        reconnectAttempt += 1;
        const elapsedSec = Math.max(1, Math.round((now() - startMs) / 1000));
        emitProgress(
          progressToken,
          isUnlimited ? elapsedSec : Math.min(requestedHoldSec, elapsedSec),
          isUnlimited ? undefined : requestedHoldSec,
          'reconnecting'
        );
        try {
          await sleep(delayMs, signal);
        } catch {
          return;
        }
      }
    }
  };

  const handleLine = async (line: string): Promise<void> => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let reqObj: Record<string, unknown>;
    try {
      reqObj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    const id = reqObj.id;
    const method = String(reqObj.method || '');

    if (method === 'notifications/cancelled') {
      const params = (reqObj.params as Record<string, unknown> | undefined) ?? {};
      if (params.requestId !== undefined) {
        const key = keyForId(params.requestId);
        const ac = inFlight.get(key);
        if (ac) {
          ac.abort();
          inFlight.delete(key);
        }
      }
      return;
    }

    if (method === 'notifications/initialized' || id === undefined) {
      return;
    }

    if (method === 'initialize') {
      writeOut({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'ukihashi-mcp', version: '0.2.0' },
        },
      });
      return;
    }

    const reqKey = keyForId(id);
    const ac = new AbortController();
    inFlight.set(reqKey, ac);

    try {
      const params = (reqObj.params as Record<string, unknown> | undefined) ?? {};
      if (method === 'tools/call' && params.name === 'ukihashi_wait_for_turn') {
        await handleWaitForTurn(reqObj, id, ac.signal);
        return;
      }

      // Emit periodic notifications/progress heartbeats for long-running direct teammate consults
      // so MCP clients reset their tool-call timeout and show live progress in the Lead window.
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      if (
        method === 'tools/call' &&
        (params.name === 'ukihashi_ask_agent' || params.name === 'ukihashi_poll_job')
      ) {
        const meta = (params._meta as Record<string, unknown> | undefined) ?? {};
        const progressToken = meta.progressToken;
        if (progressToken !== undefined && progressToken !== null && progressHeartbeatMs > 0) {
          const startedAt = now();
          const rawArgs = (params.arguments as Record<string, unknown> | undefined) ?? {};
          const targetLabel =
            typeof rawArgs.agentName === 'string' && rawArgs.agentName.trim()
              ? rawArgs.agentName.trim()
              : Array.isArray(rawArgs.agentNames) && rawArgs.agentNames.length > 0
                ? rawArgs.agentNames.filter((x): x is string => typeof x === 'string').join(', ')
                : 'teammates';
          let tick = 0;
          heartbeatTimer = setInterval(() => {
            if (ac.signal.aborted) return;
            tick += 1;
            const elapsedSec = Math.max(1, Math.round((now() - startedAt) / 1000));
            emitProgress(progressToken, tick, undefined, `running ${targetLabel} (${elapsedSec}s)`);
          }, progressHeartbeatMs);
          heartbeatTimer.unref?.();
        }
      }

      let res: PostMcpResult;
      try {
        res = await postMcp(reqObj, ac.signal);
      } finally {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
      }
      if (ac.signal.aborted) return;

      if (res.status === 401 || res.status === 403) {
        writeToolError(id, `连接被 Ukihashi 拒绝 (HTTP ${res.status}): ${res.body}`);
        return;
      }
      if (res.body.trim()) {
        writeRaw(res.body.trim());
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      writeToolError(
        id,
        `无法连接 Ukihashi (${config.targetUrl.toString()}): ${(err as Error).message}。请确认宿主机 Ukihashi App 已开启。`
      );
    } finally {
      if (inFlight.get(reqKey) === ac) {
        inFlight.delete(reqKey);
      }
    }
  };

  return {
    handleLine,
    abortAll,
    activeRequestCount: () => inFlight.size,
  };
}
