import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { CodexModel, ModelSelection } from '../../shared/types';
import { killProcessGroup } from './cli-drivers';

interface ModelPage {
  data: Array<{
    model: string;
    displayName?: string;
    hidden?: boolean;
    isDefault?: boolean;
    defaultReasoningEffort?: string;
    supportedReasoningEfforts?: Array<{ reasoningEffort: string }>;
  }>;
  nextCursor?: string | null;
}

export async function readCodexModels(
  request: (method: string, params: Record<string, unknown>) => Promise<unknown>
): Promise<CodexModel[]> {
  const models = new Map<string, CodexModel>();
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await request('model/list', { cursor, includeHidden: false }) as ModelPage;
    if (!Array.isArray(page?.data)) throw new Error('Codex 模型列表格式无效');
    for (const row of page.data) {
      if (row.hidden || !row.model) continue;
      const efforts = (row.supportedReasoningEfforts ?? []).map(e => e.reasoningEffort).filter(Boolean);
      models.set(row.model, {
        id: row.model, label: row.displayName || row.model, efforts,
        defaultEffort: row.defaultReasoningEffort, isDefault: Boolean(row.isDefault),
      });
    }
    cursor = page.nextCursor ?? null;
    if (cursor && seen.has(cursor)) throw new Error('Codex 返回重复的分页标记');
    if (cursor) seen.add(cursor);
  } while (cursor);
  if (!models.size) throw new Error('Codex 未返回可用模型，请检查登录状态');
  return [...models.values()];
}

export function validateModel(models: CodexModel[], selection: ModelSelection) {
  const row = models.find(m => m.id === selection.model);
  if (!row) throw new Error('当前 Codex 不支持模型 ' + selection.model);
  if (selection.effort && !row.efforts.includes(selection.effort)) {
    throw new Error(row.id + ' 不支持推理强度 ' + selection.effort);
  }
  return row;
}

// Resuming a thread can inherit a one-off model from the previous turn.
export async function readCodexDefaults(
  request: (method: string, params: Record<string, unknown>) => Promise<unknown>,
  cwd: string
): Promise<ModelSelection> {
  const res = await request('config/read', { cwd, includeLayers: false }) as {
    config?: { model?: string; model_reasoning_effort?: string } | null;
  } | null;
  const config = res?.config ?? {};
  if (config.model && config.model_reasoning_effort) {
    return { model: config.model, effort: config.model_reasoning_effort };
  }
  const models = await readCodexModels(request);
  const row = config.model ? models.find(m => m.id === config.model) : models.find(m => m.isDefault);
  const model = config.model || row?.id;
  if (!model) throw new Error('无法确定 Codex 默认模型，请明确选择模型');
  return { model, effort: config.model_reasoning_effort || row?.defaultEffort };
}

const CODEX_PROBE_CACHE_TTL_MS = 5 * 60 * 1000;
const CODEX_PROBE_CACHE_MAX_ENTRIES = 64;

interface ProbeCacheEntry {
  value: unknown;
  expiresAt: number;
}

const probeValueCache = new Map<string, ProbeCacheEntry>();
const probeInFlight = new Map<string, Promise<unknown>>();

function makeProbeCacheKey(
  kind: 'models' | 'defaults' | 'access',
  binary: string,
  args: string[],
  cwd: string
): string {
  return `${kind}\0${binary}\0${cwd}\0${JSON.stringify(args)}`;
}

export function clearCodexProbeCache(): void {
  probeValueCache.clear();
  probeInFlight.clear();
}

export async function probeCodexCached<T>(
  kind: 'models' | 'defaults' | 'access',
  binary: string,
  args: string[],
  cwd: string,
  envPath: string,
  read: (request: (method: string, params: Record<string, unknown>) => Promise<unknown>, cwd: string) => Promise<T>,
  ttlMs = CODEX_PROBE_CACHE_TTL_MS
): Promise<T> {
  const key = makeProbeCacheKey(kind, binary, args, cwd);
  const now = Date.now();
  const cached = probeValueCache.get(key);
  if (cached && cached.expiresAt > now) {
    // Refresh LRU order
    probeValueCache.delete(key);
    probeValueCache.set(key, cached);
    return cached.value as T;
  }
  if (cached) {
    probeValueCache.delete(key);
  }
  const existingFlight = probeInFlight.get(key);
  if (existingFlight) {
    return existingFlight as Promise<T>;
  }
  const promise = probeCodex(binary, args, cwd, envPath, read)
    .then((result) => {
      probeInFlight.delete(key);
      if (ttlMs > 0) {
        probeValueCache.set(key, { value: result, expiresAt: Date.now() + ttlMs });
        while (probeValueCache.size > CODEX_PROBE_CACHE_MAX_ENTRIES) {
          const oldestKey = probeValueCache.keys().next().value;
          if (oldestKey === undefined) break;
          probeValueCache.delete(oldestKey);
        }
      }
      return result;
    })
    .catch((err) => {
      probeInFlight.delete(key);
      throw err;
    });
  probeInFlight.set(key, promise);
  return promise;
}

// Discover capabilities without opening a thread or sending any conversation.
export async function probeCodex<T>(
  binary: string, args: string[], cwd: string, envPath: string,
  read: (request: (method: string, params: Record<string, unknown>) => Promise<unknown>, cwd: string) => Promise<T>
) {
  const child = spawn(binary, args.length ? args : ['app-server'], {
    cwd, env: { ...process.env, PATH: envPath }, detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  const responses = lines[Symbol.asyncIterator]();
  let failure: Error | undefined;
  function fail(error: Error) {
    failure = error;
    lines.close();
  }
  child.on('error', fail);
  child.stdin.on('error', fail);
  const timeout = setTimeout(() => fail(new Error('读取 Codex 模型超时')), 12000);
  let id = 0;
  async function request(method: string, params: Record<string, unknown>) {
    child.stdin.write(JSON.stringify({ id: ++id, method, params }) + '\n');
    while (!failure) {
      const line = await responses.next();
      if (line.done) break;
      const trimmed = line.value.trim();
      if (!trimmed.startsWith('{')) continue;
      let msg: { id?: unknown; method?: unknown; error?: { message?: string }; result?: unknown };
      try {
        msg = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (msg.id !== id || msg.method) continue;
      if (msg.error) throw new Error(msg.error.message || 'Codex 请求失败');
      return msg.result;
    }
    throw failure ?? new Error('Codex 已退出，无法读取模型列表');
  }
  try {
    await request('initialize', { clientInfo: { name: 'ukihashi', version: '1' }, capabilities: { experimentalApi: true } });
    child.stdin.write('{"method":"initialized","params":{}}\n');
    return await read(request, cwd);
  } finally {
    clearTimeout(timeout);
    lines.close();
    child.stdin.end();
    killProcessGroup(child, 400);
  }
}

// Omitting permissions on resume can preserve a previous full-access grant.
// Ask the same binary for a fresh project's defaults without starting a turn.
export async function readCodexAccess(
  request: (method: string, params: Record<string, unknown>) => Promise<unknown>,
  cwd: string
) {
  const result = await request('thread/start', { cwd, ephemeral: true }) as {
    sandbox?: { type?: string }; approvalPolicy?: string | Record<string, unknown>;
  };
  const mode = result?.sandbox?.type;
  const sandbox = mode === 'workspaceWrite' ? 'workspace-write' as const
    : mode === 'readOnly' ? 'read-only' as const
    : mode === 'dangerFullAccess' ? 'danger-full-access' as const : null;
  if (!sandbox || !result.approvalPolicy) throw new Error('无法读取 Codex 默认权限，请明确选择权限后重试');
  return { sandbox, approvalPolicy: result.approvalPolicy };
}
