import { probeCodexCached, readCodexAccess, readCodexDefaults, readCodexModels, validateModel } from './codex-models';
import { supportsCodexSelection } from '../../shared/model-selection';
import type { ApiModel, ModelSelection } from '../../shared/types';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AgentProfile,
  AppSettings,
  DetectedCli,
  DiscoveredAgent,
  Message,
  PlanStep,
  Room,
  TokenUsageMetrics,
} from '../../shared/types';
import {
  addTokenUsage,
  emptyTokenUsage,
  hasNonZeroUsage,
  normalizeTokenUsage,
} from '../../shared/usage';
import { AGENT_CATALOG } from '../../shared/agent-catalog';
import type { ApprovalManager } from '../policy/guardrail';
import { runAcpStdioAgent } from './acp-driver';
import { deferredReports, isCoordinatorLead } from './delegation';
import { isAntigravityBinary, withAntigravityMutex } from './agy-mutex';
import {
  CodexAppServerUnsupportedError,
  runCodexAppServerAgent,
} from './codex-app-server';
import {
  CLI_DRIVERS,
  classifyAgentError,
  killProcessGroup,
  type CliDriver,
} from './cli-drivers';

export interface AdapterContext {
  changes?: import('../turn-changes').TurnChanges;
  room: Room;
  agent: AgentProfile;
  allAgents: AgentProfile[];
  unreadMessages: Message[];
  recentMessages: Message[];
  handoffPrelude?: string;
  worktreePath: string;
  approvalManager: ApprovalManager;
  appSettings?: AppSettings;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  onChunk: (chunk: string) => void;
  onModelRequest?: (selection: ModelSelection) => void;
  onModelActual?: (selection: ModelSelection) => void;
  onSessionId?: (sessionId: string) => void;
  onPlanUpdate?: (update: { title?: string; steps: PlanStep[] }) => void;
  onUsage?: (usage: TokenUsageMetrics) => void;
  registerProcess: (proc: ChildProcess | null) => void;
  registerSteerHandler?: (handler: ((text: string) => Promise<boolean>) | null) => void;
}

function collectSearchDirs(): string[] {
  const dirs = new Set<string>(
    (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  );
  const home = os.homedir();
  for (const extra of [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    path.join(home, '.local/bin'),
    path.join(home, '.bun/bin'),
    path.join(home, '.cargo/bin'),
    path.join(home, '.antigravity/bin'),
    path.join(home, '.gemini/antigravity/bin'),
    path.join(home, 'Library/Application Support/Antigravity/bin'),
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS',
    '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin',
  ]) {
    dirs.add(extra);
  }
  const nvmDir = path.join(home, '.nvm/versions/node');
  if (fs.existsSync(nvmDir)) {
    try {
      for (const entry of fs.readdirSync(nvmDir)) {
        dirs.add(path.join(nvmDir, entry, 'bin'));
      }
    } catch {
      // ignore
    }
  }
  return Array.from(dirs);
}

export function getAugmentedCliPath(prependDir?: string | null): string {
  const dirs = collectSearchDirs();
  if (prependDir && prependDir.trim()) {
    return [prependDir.trim(), ...dirs.filter((d) => d !== prependDir.trim())].join(path.delimiter);
  }
  return dirs.join(path.delimiter);
}

export function resolveCliBinary(
  name: DetectedCli['name'],
  cliOverrides?: Partial<AppSettings['cliOverrides']>
): string | null {
  const hit = detectInstalledClis(cliOverrides).find((c) => c.name === name);
  return hit?.found && hit.path ? hit.path : null;
}

export function detectInstalledClis(
  cliOverrides?: Partial<AppSettings['cliOverrides']>
): DetectedCli[] {
  const dirs = collectSearchDirs();
  const names: Array<DetectedCli['name']> = ['codex', 'agy', 'claude', 'gemini', 'git'];
  return names.map((name) => {
    const override = name !== 'git' ? cliOverrides?.[name]?.trim() : '';
    if (override) {
      try {
        if (fs.existsSync(override) && fs.statSync(override).isFile()) {
          return { name, found: true, path: override };
        }
      } catch {
        // fallback to PATH scan
      }
    }
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { name, found: true, path: candidate };
        }
      } catch {
        // ignore
      }
    }
    return { name, found: false, path: null };
  });
}

export function discoverInstalledAgents(
  cliOverrides?: Partial<AppSettings['cliOverrides']>,
  providerBinaryOverrides?: Record<string, string>
): DiscoveredAgent[] {
  const dirs = collectSearchDirs();
  const home = os.homedir();
  const overrideMap: Record<string, string | undefined> = {
    codex: providerBinaryOverrides?.codex || cliOverrides?.codex,
    antigravity: providerBinaryOverrides?.antigravity || cliOverrides?.agy,
    claude: providerBinaryOverrides?.claude || cliOverrides?.claude,
    gemini_cli: providerBinaryOverrides?.gemini_cli || cliOverrides?.gemini,
    deepseek: providerBinaryOverrides?.deepseek || cliOverrides?.deepseek,
    ...(providerBinaryOverrides ?? {}),
  };

  const expandHomePath = (raw: string): string =>
    raw.startsWith('~/') ? path.join(home, raw.slice(2)) : raw;

  const findBinary = (
    names: string[],
    override?: string,
    extraPaths?: string[]
  ): string | null => {
    if (override?.trim()) {
      try {
        if (fs.existsSync(override.trim()) && fs.statSync(override.trim()).isFile()) {
          return override.trim();
        }
      } catch {
        // fallback to PATH
      }
    }
    for (const bin of names) {
      for (const dir of dirs) {
        const candidate = path.join(dir, bin);
        try {
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            return candidate;
          }
        } catch {
          // ignore
        }
      }
    }
    if (extraPaths) {
      for (const raw of extraPaths) {
        const candidate = expandHomePath(raw);
        try {
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            return candidate;
          }
        } catch {
          // ignore
        }
      }
    }
    return null;
  };

  const findDesktopApp = (
    macAppNames?: string[],
    configDirHints?: string[]
  ): { appInstalled: boolean; appPath: string | null } => {
    if (process.platform === 'darwin' && macAppNames) {
      const roots = ['/Applications', path.join(home, 'Applications')];
      for (const appName of macAppNames) {
        for (const root of roots) {
          const candidate = path.join(root, appName);
          try {
            if (fs.existsSync(candidate)) {
              return { appInstalled: true, appPath: candidate };
            }
          } catch {
            // ignore
          }
        }
      }
    }
    if (configDirHints) {
      for (const rel of configDirHints) {
        const candidate = path.join(home, rel);
        try {
          if (fs.existsSync(candidate)) {
            return { appInstalled: true, appPath: null };
          }
        } catch {
          // ignore
        }
      }
    }
    return { appInstalled: false, appPath: null };
  };

  return AGENT_CATALOG.map((entry) => {
    const binaryPath = findBinary(entry.binaries, overrideMap[entry.id], entry.extraBinaryPaths);
    const acpBinaryPath = entry.acpBinaries
      ? findBinary(entry.acpBinaries)
      : entry.capabilities.acpCommand
        ? findBinary([entry.capabilities.acpCommand], overrideMap[entry.id], entry.extraBinaryPaths)
        : null;
    const desktop = findDesktopApp(entry.macAppNames, entry.configDirHints);
    const hasRunnableCli = Boolean(
      entry.capabilities.cliProvider && (binaryPath || acpBinaryPath)
    );
    return {
      id: entry.id,
      name: entry.name,
      aliases: entry.aliases,
      color: entry.color,
      installed: hasRunnableCli,
      binaryPath,
      acpAvailable: Boolean(acpBinaryPath),
      acpBinaryPath,
      appInstalled: desktop.appInstalled || Boolean(binaryPath && !hasRunnableCli),
      appPath: desktop.appPath,
      capabilities: entry.capabilities,
      compliance: entry.compliance,
    };
  });
}

function resolveExecutable(preferred: string): string {
  if (preferred.includes('/') && fs.existsSync(preferred)) {
    return preferred;
  }
  const dirs = collectSearchDirs();
  for (const dir of dirs) {
    const candidate = path.join(dir, preferred);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return preferred;
}

export const MAX_RAW_STDOUT_CHARS = 256 * 1024;
export const MAX_STDERR_TAIL_CHARS = 32 * 1024;

export function appendBoundedTail(current: string, chunk: string, maxChars: number): string {
  if (!chunk || maxChars <= 0) return current;
  if (chunk.length >= maxChars) {
    return chunk.slice(chunk.length - maxChars);
  }
  const next = current + chunk;
  return next.length > maxChars ? next.slice(next.length - maxChars) : next;
}

export async function inspectCodexAccess(agent: AgentProfile, settings: AppSettings, cwd?: string | null) {
  if (!cwd || !fs.existsSync(cwd)) return null;
  const bin = resolveExecutable(agent.command || settings.cliOverrides.codex || 'codex');
  // Rendering a menu must not launch an arbitrary custom member command.
  if (!['codex', 'codex.exe'].includes(path.basename(bin))) return null;
  const defaults = await probeCodexCached('access', bin, [], cwd, collectSearchDirs().join(path.delimiter), readCodexAccess);
  return defaults.sandbox;
}

export async function listCodexModels(
  agent: Pick<AgentProfile, 'command' | 'args' | 'provider'>,
  settings: AppSettings | undefined,
  cwd?: string | null
) {
  if (!supportsCodexSelection(agent)) throw new Error('该成员不支持托管 Codex 模型选择');
  const bin = resolveExecutable(agent.command || settings?.cliOverrides.codex || 'codex');
  return probeCodexCached('models', bin, agent.args, cwd && fs.existsSync(cwd) ? cwd : os.tmpdir(),
    collectSearchDirs().join(path.delimiter), readCodexModels);
}

export async function checkModelSelection(
  agent: Pick<AgentProfile, 'command' | 'args' | 'provider'>,
  selection: ModelSelection,
  settings: AppSettings | undefined,
  cwd?: string | null
) {
  if (!selection.model?.trim()) throw new Error('请先选择模型');
  const models = await listCodexModels(agent, settings, cwd);
  return validateModel(models, selection);
}

export async function resolveAndCheckModelSelection(
  agent: Pick<AgentProfile, 'command' | 'args' | 'provider' | 'model'>,
  selection: Partial<ModelSelection>,
  settings: AppSettings | undefined,
  cwd?: string | null
): Promise<ModelSelection> {
  if (!supportsCodexSelection(agent)) throw new Error('该成员不支持托管 Codex 模型选择');
  let targetModel = selection.model?.trim() || '';
  const targetEffort = selection.effort?.trim() || undefined;
  if (!targetModel) {
    if (!targetEffort) throw new Error('请先选择模型');
    targetModel = agent.model?.trim() || '';
    if (!targetModel) {
      const bin = resolveExecutable(agent.command || settings?.cliOverrides.codex || 'codex');
      const defaults = await probeCodexCached(
        'defaults',
        bin,
        agent.args,
        cwd && fs.existsSync(cwd) ? cwd : os.tmpdir(),
        collectSearchDirs().join(path.delimiter),
        readCodexDefaults
      );
      targetModel = defaults.model;
    }
  }
  const row = await checkModelSelection(
    agent,
    { model: targetModel, effort: targetEffort },
    settings,
    cwd
  );
  return { model: row.id, effort: targetEffort || row.defaultEffort };
}

function formatApiErrorBody(status: number, statusText: string, rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return `HTTP ${status}${statusText ? ` ${statusText}` : ''}`;
  if (/^<!doctype\b|^<html\b|^<\?xml\b/i.test(trimmed)) {
    if (status === 404 || status === 405) {
      return `当前端点未提供 /models 列表接口 (HTTP ${status})`;
    }
    return `HTTP ${status}${statusText ? ` ${statusText}` : ''}`;
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string } | string; message?: string };
    const msg =
      typeof parsed?.error === 'string'
        ? parsed.error
        : parsed?.error?.message || parsed?.message;
    if (msg) return `HTTP ${status}: ${msg.slice(0, 200)}`;
  } catch {
    // fall through to plain text
  }
  return `HTTP ${status}: ${trimmed.slice(0, 200)}`;
}

export async function listApiModels(
  agent: Pick<AgentProfile, 'provider' | 'apiKey' | 'baseUrl'>,
  settings: AppSettings | undefined
): Promise<ApiModel[]> {
  const defaults = settings?.apiDefaults;
  if (agent.provider === 'gemini_api') {
    const apiKey = agent.apiKey || defaults?.geminiApiKey || process.env.GEMINI_API_KEY || '';
    if (!apiKey) throw new Error('未配置 Gemini API Key');
    let baseUrl = (
      agent.baseUrl ||
      defaults?.geminiBaseUrl ||
      'https://generativelanguage.googleapis.com/v1beta'
    ).replace(/\/+$/, '');
    if (
      /aiplatform\.googleapis\.com/i.test(baseUrl) ||
      /\/publishers\/google(?:\/models)?$/i.test(baseUrl)
    ) {
      throw new Error('当前 Vertex AI 端点不提供公开模型列表接口，请直接在下方手动输入模型 ID');
    }
    if (/^https?:\/\/generativelanguage\.googleapis\.com$/i.test(baseUrl)) {
      baseUrl = `${baseUrl}/v1beta`;
    }
    const modelsUrlBase = baseUrl.endsWith('/models') ? baseUrl : `${baseUrl}/models`;
    const models = new Map<string, ApiModel>();
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const qs = new URLSearchParams({ key: apiKey, pageSize: '100' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${modelsUrlBase}?${qs.toString()}`, {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`拉取 Gemini 模型列表失败：${formatApiErrorBody(res.status, res.statusText, txt)}`);
      }
      const json = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
        data?: Array<{ id?: string; display_name?: string; name?: string }>;
        nextPageToken?: string;
      };
      if (Array.isArray(json.models)) {
        for (const row of json.models) {
          if (
            Array.isArray(row.supportedGenerationMethods) &&
            !row.supportedGenerationMethods.includes('generateContent')
          ) {
            continue;
          }
          const rawName = String(row.name ?? '').trim();
          const id = rawName.replace(/^models\//, '');
          if (!id) continue;
          const displayName = String(row.displayName ?? '').trim();
          models.set(id, {
            id,
            label: displayName && displayName !== id ? `${displayName} (${id})` : id,
          });
        }
      } else if (Array.isArray(json.data)) {
        for (const row of json.data) {
          const id = String(row.id ?? row.name ?? '').trim().replace(/^models\//, '');
          if (!id) continue;
          const displayName = String(row.display_name ?? '').trim();
          models.set(id, {
            id,
            label: displayName && displayName !== id ? `${displayName} (${id})` : id,
          });
        }
      }
      pageToken = typeof json.nextPageToken === 'string' ? json.nextPageToken : '';
      if (!pageToken) break;
    }
    if (!models.size) throw new Error('API 未返回可用 Gemini 模型');
    return [...models.values()];
  }

  if (agent.provider === 'openai_api') {
    const apiKey = agent.apiKey || defaults?.openaiApiKey || process.env.OPENAI_API_KEY || '';
    if (!apiKey) throw new Error('未配置 OpenAI API Key');
    const baseUrl = (
      agent.baseUrl ||
      defaults?.openaiBaseUrl ||
      'https://api.openai.com/v1'
    ).replace(/\/+$/, '');
    const modelsUrl = baseUrl.endsWith('/models') ? baseUrl : `${baseUrl}/models`;
    const res = await fetch(modelsUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`拉取模型列表失败：${formatApiErrorBody(res.status, res.statusText, txt)}`);
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string; name?: string }>;
      models?: Array<{ name?: string; displayName?: string }>;
    };
    const models = new Map<string, ApiModel>();
    if (Array.isArray(json.data)) {
      for (const row of json.data) {
        const id = String(row.id ?? row.name ?? '').trim();
        if (id) models.set(id, { id, label: id });
      }
    } else if (Array.isArray(json.models)) {
      for (const row of json.models) {
        const id = String(row.name ?? '').trim().replace(/^models\//, '');
        if (id) models.set(id, { id, label: String(row.displayName ?? '').trim() || id });
      }
    }
    if (!models.size) throw new Error('API 未返回可用模型');
    return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  throw new Error('该成员不支持 API 模型列表拉取');
}

export function buildAgentPrompt(ctx: AdapterContext): string {
  return preparePrompt(ctx).prompt;
}

function preparePrompt(ctx: AdapterContext) {
  const peers = ctx.allAgents
    .filter((a) => a.id !== ctx.agent.id)
    .map((a) => `@${a.name} (${a.role === 'lead' ? '主控' : a.role === 'worker' ? 'Worker' : '平级'})`)
    .join('、');

  const isLead = isCoordinatorLead(ctx.room, ctx.agent);
  const autoRecruitNote =
    ctx.room.mode === 'coordinator' && ctx.room.coordinatorWorkerMode === 'auto'
      ? '本房间已授权你按任务专长自主选择/招募本机可用执行代理（可通过 `ukihashi_list_team` 查看 `availableToRecruit`，并调用 `ukihashi_recruit_agent` 或直接 `ukihashi_ask_agent` 拉入）。'
      : '请仅在当前房间已配置的执行代理内派工，勿擅自引入未指定代理。';
  const roleGuide =
    ctx.room.mode === 'coordinator'
      ? isLead
        ? `你是当前房间的严格主控 (Lead)。拆解需求并写清验收标准，用 \`[TASK: 任务标题 | @Worker名称]\` + \`@Worker名称\` 派工；${autoRecruitNote}收到汇报必须亲自核查真实产物/代码/图片，只要粗糙或未达标立刻列问题打回 \`@Worker\` 返工，严禁敷衍放行；如需将未完成工作/分支转交另一位成员接手，写清结论、分支文件与下一步（已接入 MCP 时优先调用 \`ukihashi_handoff\`）；全部达标回复 \`[DONE]\`；发 \`[NEED_USER]\` 请人类拍板时必须用通俗大白话说明现状、每个选项的直观区别与利弊、以及你的明确推荐项（禁止行话）；无需对方回复带 \`[NO_ACTION]\`。`
        : `你是当前房间的执行者 (Worker)。请按主控验收标准高标准交付，修改只发生在你的工作目录 (${ctx.worktreePath})；遇到方案取舍或需拍板事项请直接 @主控 请示（主控离线时消息会自动留待其上线处理），严禁越级直接向人类发起 ukihashi_ask_user 或 [NEED_USER]；完成后汇报改动与验证结果，如需将未完成工作转交同伴继续请写清结论、改动文件与下一步（已接入 MCP 时可调用 \`ukihashi_handoff\`）；仅确认无需回复时带 [NO_ACTION]。`
      : `你是平级协作成员。如果需要下一位同事继续，请在结尾明确写上 @对方名称；移交未完成任务时写清当前进展、改动文件与下一步（已接入 MCP 时优先调用 \`ukihashi_handoff\`）；达成一致带 [DONE]，需人类拍板带 [NEED_USER]（用大白话写清各选项结果、利弊与推荐项），无需对方再回复带 [NO_ACTION] 避免客套循环。`;

  const formatMsg = (m: Message) => {
    const atts = Array.isArray(m.metadata?.attachments)
      ? (m.metadata.attachments as Array<{ name?: string; path?: string; kind?: string }>)
      : [];
    const attLines =
      atts.length > 0
        ? `\n${atts
            .map(
              (a) =>
                `[附件${a.kind === 'image' ? '·图片' : a.kind === 'folder' ? '·文件夹' : ''}]: ${a.path || a.name}`
            )
            .join('\n')}`
        : '';
    return `[#${m.id} ${m.author} (${m.authorType})]:\n${m.body}${attLines}`;
  };

  const unreadIds = new Set(ctx.unreadMessages.map(m => m.id));
  const history = ctx.recentMessages.slice(-12).filter(m => !unreadIds.has(m.id));
  const deferred = isLead
    ? deferredReports(ctx.agent, [...ctx.unreadMessages, ...history.slice().reverse()], formatMsg)
    : new Map<number, Message>();
  const render = (m: Message) => deferred.has(m.id)
    ? `[#${m.id} ${m.author} 的完整回报待取，${Buffer.byteLength(m.body)} 字节]`
    : formatMsg(m);
  const historyText = history.map(render).join('\n\n---\n\n');
  const unreadText = ctx.unreadMessages.map(render).join('\n\n---\n\n');

  const isScratch = !ctx.room.repoPath && Boolean(ctx.room.scratchPath);
  const workDirLine = isScratch
    ? `[临时工作目录 (Scratch，非 Git 仓库)]: ${ctx.worktreePath}（新建或修改的所有文件请直接保存在此目录内）`
    : `[分配给你的工作目录 (Worktree)]: ${ctx.worktreePath}`;

  const prompt = [
    `[Ukihashi A2A 房间]: ${ctx.room.name}`,
    ctx.agent.provider === 'codex_app_server' ? `调用 Ukihashi 协作工具时请明确传入当前 roomId="${ctx.room.id}"。` : '',
    `[你的身份]: ${ctx.agent.name}`,
    `[协作模式]: ${ctx.room.mode === 'coordinator' ? '主控模式 (Coordinator)' : '平级模式 (Peer)'}`,
    `[同房间协作者]: ${peers || '无'}`,
    workDirLine,
    ctx.room.description?.trim() ? `[房间验收铁律（必须遵守）]: ${ctx.room.description.trim()}` : '',
    ctx.agent.systemPrompt ? `[角色设定]: ${ctx.agent.systemPrompt}` : '',
    `[协作协议]: ${roleGuide}`,
    isLead ? '新任务只转交任务书，请写全约束、必要资料和验收标准。' : '',
    ctx.handoffPrelude?.trim()
      ? `\n[自动上下文交接（请先据此接续，勿重复已完成步骤）]\n${ctx.handoffPrelude.trim()}`
      : '',
    historyText ? `\n[近期上下文]\n${historyText}` : '',
    unreadText ? `\n[最新未读消息（请重点响应）]\n${unreadText}` : '',
    deferred.size ? '复核前如需待取原文，请单独回复 [READ_REPORT: 消息编号]，多个编号用逗号分隔。只列需要的编号，未核查不得通过。' : '',
  ]
    .filter(Boolean)
    .join('\n');
  return { prompt, deferred, formatMsg };
}

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_TOTAL_TIMEOUT_MS = 30 * 60 * 1000;

function spawnStreamingCli(
  executable: string,
  args: string[],
  cwd: string,
  stdinText: string | null,
  ctx: AdapterContext,
  options?: { driver?: CliDriver; structuredJson?: boolean }
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (ctx.signal?.aborted) {
      reject(new Error('Agent 已手动停止'));
      return;
    }

    const resolvedBin = resolveExecutable(executable);
    const proc = spawn(resolvedBin, args, {
      cwd,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        PATH: collectSearchDirs().join(path.delimiter),
      },
    });
    ctx.registerProcess(proc);

    let rawStdout = '';
    let parsedText = '';
    let finalStructuredText = '';
    let sawStructuredEvent = false;
    let lineBuffer = '';
    let stderr = '';
    let settled = false;
    let abortReason: string | null = null;
    let resultError = '';
    let inputError = '';
    let accumulatedUsage: TokenUsageMetrics = emptyTokenUsage();
    let finalAuthoritativeUsage: TokenUsageMetrics | null = null;

    const idleMs = ctx.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    const totalMs = ctx.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;

    const clearTimers = () => {
      if (idleTimer) clearTimeout(idleTimer);
      if (totalTimer) clearTimeout(totalTimer);
      ctx.signal?.removeEventListener('abort', onAbort);
    };

    const failAndKill = (reason: string) => {
      if (settled || abortReason) return;
      abortReason = reason;
      killProcessGroup(proc);
    };

    let idleTimer: NodeJS.Timeout | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      if (idleMs > 0) {
        idleTimer = setTimeout(() => {
          failAndKill(`CLI (${executable}) 超过 ${Math.round(idleMs / 1000)}s 无输出，已超时中止`);
        }, idleMs);
        idleTimer.unref?.();
      }
    };
    resetIdleTimer();

    const totalTimer =
      totalMs > 0
        ? setTimeout(() => {
            failAndKill(`CLI (${executable}) 总运行时间超限，已超时中止`);
          }, totalMs)
        : null;
    totalTimer?.unref?.();

    const onAbort = () => {
      failAndKill('Agent 已手动停止');
    };
    ctx.signal?.addEventListener('abort', onAbort, { once: true });

    const processLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (options?.structuredJson && options.driver?.parseJsonLine) {
        ctx.changes?.cli(trimmed);
        const parsed = options.driver.parseJsonLine(trimmed);
        if (parsed) {
          if (!sawStructuredEvent) {
            sawStructuredEvent = true;
            rawStdout = '';
          }
          if (parsed.sessionId) {
            ctx.onSessionId?.(parsed.sessionId);
          }
          if (parsed.planSteps && parsed.planSteps.length > 0) {
            ctx.onPlanUpdate?.({ steps: parsed.planSteps });
          }
          if (parsed.textDelta) {
            parsedText += parsed.textDelta;
            ctx.onChunk(parsed.textDelta);
          }
          if (parsed.error) resultError = parsed.error;
          if (parsed.finalText) {
            finalStructuredText = parsed.finalText;
          }
          if (parsed.usage) {
            if (parsed.usageIsFinal) {
              finalAuthoritativeUsage = parsed.usage;
            } else {
              accumulatedUsage = addTokenUsage(accumulatedUsage, parsed.usage);
            }
          }
          return;
        }
        // Ignore pure JSON protocol frames we don't need to print raw
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          if (!sawStructuredEvent) {
            sawStructuredEvent = true;
            rawStdout = '';
          }
          return;
        }
      }
      if (!sawStructuredEvent) {
        ctx.onChunk(`${line}\n`);
      }
    };

    proc.stdout.on('data', (buf: Buffer) => {
      resetIdleTimer();
      const text = buf.toString('utf8');
      if (options?.structuredJson && options.driver?.parseJsonLine) {
        lineBuffer += text;
        let idx: number;
        while ((idx = lineBuffer.indexOf('\n')) !== -1) {
          const line = lineBuffer.slice(0, idx);
          lineBuffer = lineBuffer.slice(idx + 1);
          processLine(line);
        }
        if (!sawStructuredEvent) {
          rawStdout = appendBoundedTail(rawStdout, text, MAX_RAW_STDOUT_CHARS);
        }
      } else {
        rawStdout = appendBoundedTail(rawStdout, text, MAX_RAW_STDOUT_CHARS);
        ctx.onChunk(text);
      }
    });

    proc.stderr.on('data', (buf: Buffer) => {
      resetIdleTimer();
      stderr = appendBoundedTail(stderr, buf.toString('utf8'), MAX_STDERR_TAIL_CHARS);
    });

    proc.stdin.on('error', (err) => {
      inputError = err.message;
    });
    proc.stdin.end(stdinText ?? undefined);

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      ctx.registerProcess(null);
      reject(new Error(`无法启动 CLI (${executable}): ${err.message}`));
    });

    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimers();
      ctx.registerProcess(null);

      if (lineBuffer.trim()) {
        processLine(lineBuffer);
      }

      const reportedUsage = finalAuthoritativeUsage ?? accumulatedUsage;
      if (hasNonZeroUsage(reportedUsage)) {
        ctx.onUsage?.(reportedUsage);
      }

      if (abortReason) {
        reject(new Error(abortReason));
        return;
      }

      const structuredOut = (finalStructuredText || parsedText).trim();
      const cleanOut = sawStructuredEvent ? structuredOut : rawStdout.trim();
      if (code !== 0 || resultError || inputError) {
        reject(new Error(`CLI (${executable}) 退出码 ${code}: ${[resultError, stderr.trim(), cleanOut, inputError].filter(Boolean).join('\n') || '无输出'}`));
        return;
      }
      resolve(cleanOut || stderr.trim());
    });
  });
}

async function runAnthropicApi(
  ctx: AdapterContext,
  prompt: string,
  apiKey: string,
  baseUrl: string,
  model: string
): Promise<string> {
  if (!apiKey) {
    throw new Error(`Agent ${ctx.agent.name} 未配置 Anthropic API Key。`);
  }
  const messages: Array<Record<string, unknown>> = [{ role: 'user', content: prompt }];
  const tools = [
    {
      name: 'exec_guarded',
      description:
        'Run a shell command inside the agent worktree through the Ukihashi approval guardrail. For tracked file writes use cat > path <<\'EOF\' with literal contents.',
      input_schema: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          cwd: { type: 'string' },
        },
        required: ['command'],
      },
    },
  ];

  const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
  let totalUsage: TokenUsageMetrics = emptyTokenUsage();
  for (let round = 0; round < 5; round++) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
    if (round === 0) ctx.onModelRequest?.({ model });
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: ctx.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: `${ctx.agent.systemPrompt || '你是专业开发助手。'}\n你被分配的工作目录是 ${ctx.worktreePath}。如需执行 shell 命令，请调用 exec_guarded 工具，高危操作会自动进入人工审批护栏。`,
        messages,
        tools,
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Anthropic API 请求失败：${formatApiErrorBody(res.status, res.statusText, txt)}`);
    }

    const json = (await res.json()) as {
      model?: string;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      };
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: { command?: string; cwd?: string };
      }>;
    };
    if (json.usage) {
      const roundUsage = normalizeTokenUsage({
        inputTokens: json.usage.input_tokens,
        outputTokens: json.usage.output_tokens,
        cachedInputTokens: json.usage.cache_read_input_tokens,
        cacheWriteTokens: json.usage.cache_creation_input_tokens,
      }, 'anthropic');
      totalUsage = addTokenUsage(totalUsage, roundUsage);
    }
    if (typeof json.model === 'string' && json.model.trim()) {
      ctx.onModelActual?.({ model: json.model.trim() });
    }

    const blocks = json.content ?? [];
    const toolUses = blocks.filter((b) => b.type === 'tool_use' && b.name === 'exec_guarded');
    if (toolUses.length > 0) {
      messages.push({ role: 'assistant', content: blocks });
      const results: Array<Record<string, unknown>> = [];
      for (const tu of toolUses) {
        const execResult = await ctx.approvalManager.executeWithGuardrail({
          roomId: ctx.room.id,
          agentId: ctx.agent.id,
          agentName: ctx.agent.name,
          changes: ctx.changes,
          command: tu.input?.command || '',
          cwd: tu.input?.cwd || ctx.worktreePath,
          allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? ctx.worktreePath : null,
          signal: ctx.signal,
        });
        results.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify({
            approved: execResult.approved,
            exitCode: execResult.exitCode,
            output: execResult.output,
            reason: execResult.reason,
          }),
        });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }

    if (hasNonZeroUsage(totalUsage)) {
      ctx.onUsage?.(totalUsage);
    }

    const text = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text!)
      .join('')
      .trim();
    ctx.onChunk(text);
    return text;
  }

  if (hasNonZeroUsage(totalUsage)) {
    ctx.onUsage?.(totalUsage);
  }
  return '已达到单轮工具调用上限，请检查任务进度。[NEED_USER]';
}

async function runOpenAiCompatible(ctx: AdapterContext, prompt: string): Promise<string> {
  const defaults = ctx.appSettings?.apiDefaults;
  const baseUrl = (
    ctx.agent.baseUrl ||
    defaults?.openaiBaseUrl ||
    'https://api.openai.com/v1'
  ).replace(/\/+$/, '');
  const model = ctx.agent.model || defaults?.openaiModel || 'gpt-4.1';
  const apiKey = ctx.agent.apiKey || defaults?.openaiApiKey || process.env.OPENAI_API_KEY || '';

  if (/^https?:\/\/[^/]*anthropic\.com(\/|$)/i.test(baseUrl)) {
    const anthropicKey = ctx.agent.apiKey || process.env.ANTHROPIC_API_KEY || '';
    return runAnthropicApi(ctx, prompt, anthropicKey, baseUrl, model);
  }

  const isLocalEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl);
  if (!apiKey && !isLocalEndpoint) {
    throw new Error(`Agent ${ctx.agent.name} 未配置 API Key。`);
  }

  const messages: Array<Record<string, unknown>> = [
    {
      role: 'system',
      content: `${ctx.agent.systemPrompt || '你是专业开发助手。'}\n你被分配的工作目录是 ${ctx.worktreePath}。如需执行 shell 命令，请调用 exec_guarded 工具，高危操作会自动进入人工审批护栏。`,
    },
    { role: 'user', content: prompt },
  ];

  const tools = [
    {
      type: 'function',
      function: {
        name: 'exec_guarded',
        description: 'Run a shell command inside the agent worktree through the Ukihashi approval guardrail. For tracked file writes use cat > path <<\'EOF\' with literal contents.',
        parameters: {
          type: 'object',
          properties: {
            command: { type: 'string' },
            cwd: { type: 'string' },
          },
          required: ['command'],
        },
      },
    },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let totalUsage: TokenUsageMetrics = emptyTokenUsage();
  for (let round = 0; round < 5; round++) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
    if (round === 0) ctx.onModelRequest?.({ model });
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: ctx.signal,
      headers,
      body: JSON.stringify({ model, messages, tools }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`OpenAI API 请求失败：${formatApiErrorBody(res.status, res.statusText, txt)}`);
    }

    const json = (await res.json()) as {
      model?: string;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
        prompt_cache_hit_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
        completion_tokens_details?: { reasoning_tokens?: number };
      };
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
    };
    if (json.usage) {
      const roundUsage = normalizeTokenUsage({
        inputTokens: json.usage.prompt_tokens,
        outputTokens: json.usage.completion_tokens,
        cachedInputTokens:
          json.usage.prompt_tokens_details?.cached_tokens ?? json.usage.prompt_cache_hit_tokens,
        reasoningTokens: json.usage.completion_tokens_details?.reasoning_tokens,
        totalTokens: json.usage.total_tokens,
      });
      totalUsage = addTokenUsage(totalUsage, roundUsage);
    }
    if (typeof json.model === 'string' && json.model.trim()) {
      ctx.onModelActual?.({ model: json.model.trim() });
    }

    const msg = json.choices?.[0]?.message;
    if (!msg) throw new Error('OpenAI API 返回空响应');

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      messages.push({
        role: 'assistant',
        content: msg.content ?? '',
        tool_calls: msg.tool_calls,
      });

      for (const tc of msg.tool_calls) {
        if (tc.function.name === 'exec_guarded') {
          const args = JSON.parse(tc.function.arguments || '{}') as { command?: string; cwd?: string };
          const execResult = await ctx.approvalManager.executeWithGuardrail({
            roomId: ctx.room.id,
            agentId: ctx.agent.id,
            agentName: ctx.agent.name,
            changes: ctx.changes,
            command: args.command || '',
            cwd: args.cwd || ctx.worktreePath,
            allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? ctx.worktreePath : null,
            signal: ctx.signal,
          });
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({
              approved: execResult.approved,
              exitCode: execResult.exitCode,
              output: execResult.output,
              reason: execResult.reason,
            }),
          });
        }
      }
      continue;
    }

    if (hasNonZeroUsage(totalUsage)) {
      ctx.onUsage?.(totalUsage);
    }

    const text = (msg.content ?? '').trim();
    ctx.onChunk(text);
    return text;
  }

  if (hasNonZeroUsage(totalUsage)) {
    ctx.onUsage?.(totalUsage);
  }
  return '已达到单轮工具调用上限，请检查任务进度。[NEED_USER]';
}

async function runGeminiApi(ctx: AdapterContext, prompt: string): Promise<string> {
  const defaults = ctx.appSettings?.apiDefaults;
  const apiKey = ctx.agent.apiKey || defaults?.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    throw new Error(`Agent ${ctx.agent.name} 未配置 Gemini API Key。`);
  }
  const model = ctx.agent.model || defaults?.geminiModel || 'gemini-2.5-pro';
  const baseUrl = (
    ctx.agent.baseUrl ||
    defaults?.geminiBaseUrl ||
    'https://generativelanguage.googleapis.com/v1beta'
  ).replace(/\/+$/, '');

  const contents: Array<Record<string, unknown>> = [{ role: 'user', parts: [{ text: prompt }] }];

  const tools = [
    {
      functionDeclarations: [
        {
          name: 'exec_guarded',
          description: 'Execute a shell command in the assigned git worktree through Ukihashi approval guardrail. For tracked file writes use cat > path <<\'EOF\' with literal contents.',
          parameters: {
            type: 'OBJECT',
            properties: {
              command: { type: 'STRING' },
              cwd: { type: 'STRING' },
            },
            required: ['command'],
          },
        },
      ],
    },
  ];

  let totalUsage: TokenUsageMetrics = emptyTokenUsage();
  for (let round = 0; round < 5; round++) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
    if (round === 0) ctx.onModelRequest?.({ model });
    const res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      signal: ctx.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: `${ctx.agent.systemPrompt || '你是架构与代码评审专家。'}\n工作目录: ${ctx.worktreePath}`,
            },
          ],
        },
        contents,
        tools,
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Gemini API 请求失败：${formatApiErrorBody(res.status, res.statusText, txt)}`);
    }

    const json = (await res.json()) as {
      modelVersion?: string;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
        cachedContentTokenCount?: number;
        thoughtsTokenCount?: number;
      };
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: { command?: string; cwd?: string } };
          }>;
        };
      }>;
    };
    if (json.usageMetadata) {
      const roundUsage = normalizeTokenUsage({
        inputTokens: json.usageMetadata.promptTokenCount,
        outputTokens: json.usageMetadata.candidatesTokenCount,
        cachedInputTokens: json.usageMetadata.cachedContentTokenCount,
        reasoningTokens: json.usageMetadata.thoughtsTokenCount,
        totalTokens: json.usageMetadata.totalTokenCount,
      });
      totalUsage = addTokenUsage(totalUsage, roundUsage);
    }
    if (typeof json.modelVersion === 'string' && json.modelVersion.trim()) {
      ctx.onModelActual?.({ model: json.modelVersion.trim() });
    }

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const fnCallPart = parts.find((p) => p.functionCall);
    if (fnCallPart?.functionCall && fnCallPart.functionCall.name === 'exec_guarded') {
      contents.push({ role: 'model', parts });
      const args = fnCallPart.functionCall.args ?? {};
      const execResult = await ctx.approvalManager.executeWithGuardrail({
        roomId: ctx.room.id,
        agentId: ctx.agent.id,
        agentName: ctx.agent.name,
        changes: ctx.changes,
        command: args.command || '',
        cwd: args.cwd || ctx.worktreePath,
        allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? ctx.worktreePath : null,
        signal: ctx.signal,
      });
      contents.push({
        role: 'function',
        parts: [
          {
            functionResponse: {
              name: 'exec_guarded',
              response: {
                approved: execResult.approved,
                exitCode: execResult.exitCode,
                output: execResult.output,
                reason: execResult.reason,
              },
            },
          },
        ],
      });
      continue;
    }

    if (hasNonZeroUsage(totalUsage)) {
      ctx.onUsage?.(totalUsage);
    }

    const text = parts
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    ctx.onChunk(text);
    return text;
  }

  if (hasNonZeroUsage(totalUsage)) {
    ctx.onUsage?.(totalUsage);
  }
  return '已达到单轮工具调用上限。[NEED_USER]';
}

async function runMockAgent(ctx: AdapterContext): Promise<string> {
  const latest = ctx.unreadMessages[ctx.unreadMessages.length - 1] ?? ctx.recentMessages[ctx.recentMessages.length - 1];
  const input = latest?.body ?? '';
  const peers = ctx.allAgents.filter((a) => a.id !== ctx.agent.id);
  const nextPeer = peers[0];

  const streamText = async (text: string) => {
    for (const part of text.match(/.{1,12}/gs) ?? [text]) {
      if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
      ctx.onChunk(part);
      await new Promise((r) => setTimeout(r, 25));
    }
    return text;
  };

  if (/审批|护栏|rm\s+-rf|force|删库|deploy/i.test(input) && latest?.authorType === 'user') {
    ctx.onChunk('检测到需要高危操作，正在向 Ukihashi 护栏提交执行审批…\n');
    const cmd = /force|deploy/i.test(input)
      ? 'git push --force origin main'
      : 'rm -rf ./tmp-build-cache';
    const res = await ctx.approvalManager.executeWithGuardrail({
      roomId: ctx.room.id,
      agentId: ctx.agent.id,
      agentName: ctx.agent.name,
      command: cmd,
      cwd: ctx.worktreePath,
      allowedWorktreePath: ctx.room.repoPath || ctx.room.scratchPath ? ctx.worktreePath : null,
    });

    if (!res.approved) {
      return streamText(
        `命令 \`${cmd}\` 已被人类审批护栏拦截并拒绝（原因：${res.reason ?? '高危操作'}）。\n我已切换为安全只读方案继续检查，请确认后续步骤。[NEED_USER]`
      );
    }
    return streamText(
      `命令 \`${cmd}\` 已获人类批准并执行完成（exitCode=${res.exitCode}）。${nextPeer ? `\n请 @${nextPeer.name} 复核执行结果。` : '[DONE]'}`
    );
  }

  if (ctx.room.mode === 'coordinator') {
    if (ctx.agent.role === 'lead') {
      if (latest?.authorType === 'user') {
        const worker = peers.find((p) => p.role !== 'lead') ?? peers[0];
        if (worker) {
          return streamText(
            `收到需求，作为主控我先拆解任务并在隔离工作区推进：\n\n[TASK: 在 ${worker.name} 的 Worktree 完成方案实现与自检 | @${worker.name}]\n\n请 @${worker.name} 在你的 Worktree (\`${worker.worktreePath || '当前目录'}\`) 中核对并提交改动。`
          );
        }
        return streamText('当前房间没有可用的 Worker，我已直接完成分析。[DONE]');
      }
      return streamText(
        `已审阅 @${latest?.author} 的汇报与工作区改动，状态符合预期，等待人类在 Worktrees 面板一键合入主分支。[DONE]`
      );
    }

    return streamText(
      `我是 ${ctx.agent.name}，已在隔离目录 \`${ctx.worktreePath}\` 完成检查与任务实现（未触碰主仓库工作区）。请主控审阅。`
    );
  }

  if (latest?.authorType === 'user' && nextPeer) {
    return streamText(
      `[${ctx.agent.name} · Mock] 已收到你的议题「${input.slice(0, 60)}」。\n- 我的工作目录：\`${ctx.worktreePath}\`\n- 初步判断模块边界清晰，建议由 @${nextPeer.name} 补充边界与测试检查。`
    );
  }

  return streamText(
    `[${ctx.agent.name} · Mock] 已阅读 #${latest?.id ?? '?'} 的讨论内容，补充确认无异议，可以进入代码实现或交由你最终拍板。[DONE]`
  );
}

async function runCliDriver(
  driver: CliDriver,
  binary: string,
  prompt: string,
  ctx: AdapterContext
): Promise<string> {
  let selection: ModelSelection | undefined;
  if (driver.provider === 'codex_cli' && !ctx.agent.args.length) {
    if (ctx.agent.model) {
      const row = await checkModelSelection(ctx.agent, ctx.agent, ctx.appSettings, ctx.worktreePath);
      selection = { model: row.id, effort: ctx.agent.effort || row.defaultEffort };
    } else if (ctx.agent.provider === 'codex_cli' && ctx.agent.sessionId) {
      // Older exec-only binaries do not implement config/read.
      selection = await probeCodexCached('defaults', resolveExecutable(binary), [], ctx.worktreePath,
        collectSearchDirs().join(path.delimiter), readCodexDefaults).catch(() => undefined);
    }
    if (selection) ctx.onModelRequest?.(selection);
  }
  const attempt = async (sessionId: string | null) => {
    let nativeAccess = ctx.agent.isRemote || ctx.agent.existingSession ? null : ctx.agent.nativeAccess;
    if (sessionId && driver.provider === 'codex_cli' && !ctx.agent.args.length && nativeAccess === 'default') {
      nativeAccess = (await probeCodexCached('access', resolveExecutable(binary), [], ctx.worktreePath,
        collectSearchDirs().join(path.delimiter), readCodexAccess)).sandbox;
    }
    const inv = driver.buildInvocation({
      worktreePath: ctx.worktreePath,
      prompt,
      sessionId,
      customArgs: ctx.agent.args,
      nativeAccess,
      selection,
      roomName: ctx.room.name,
      agentName: ctx.agent.name,
    });
    return spawnStreamingCli(binary, inv.args, ctx.worktreePath, inv.stdinText, ctx, {
      driver,
      structuredJson: inv.structuredJson,
    });
  };

  if (driver.supportsResume && ctx.agent.sessionId) {
    try {
      return await attempt(ctx.agent.sessionId);
    } catch (err) {
      const classified = classifyAgentError(err);
      if (classified.code === 'session_expired') {
        if (driver.provider === 'codex_cli' || driver.provider === 'claude_cli') {
          throw new Error(`无法恢复历史对话，未启动新会话。请重试或重置会话。
${(err as Error).message}`);
        }
        ctx.onSessionId?.('');
        return attempt(null);
      }
      throw err;
    }
  }
  return attempt(null);
}

export async function runAgentAdapter(ctx: AdapterContext): Promise<string> {
  const { prompt, deferred, formatMsg } = preparePrompt(ctx);
  if (!deferred.size) return runPrompt(ctx, prompt);

  // A managed model may have no MCP tools. Resolve its read inside this turn,
  // without publishing a message, claiming tasks or advancing the room cursor.
  let sessionId = ctx.agent.sessionId;
  let usage = emptyTokenUsage();
  let lastUsageSession: string | null = null;
  const reader: AdapterContext = {
    ...ctx,
    onSessionId: id => {
      sessionId = id;
      ctx.onSessionId?.(id);
    },
    onUsage: next => {
      // Resumed Codex exec and AGY CLI completions carry session totals.
      const cumulative = sessionId && sessionId === lastUsageSession &&
        (ctx.agent.provider === 'codex_cli' || ctx.agent.provider === 'antigravity_cli');
      usage = cumulative ? next : addTokenUsage(usage, next);
      lastUsageSession = sessionId;
      ctx.onUsage?.(usage);
    },
  };
  let text = prompt;
  for (;;) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
    // Hold just the potential control tag, so it never appears as a public
    // answer or gets concatenated with the following review in the stream.
    let pending = '';
    let streaming = false;
    const reply = await runPrompt({
      ...reader,
      agent: { ...ctx.agent, sessionId },
      onChunk: chunk => {
        if (streaming) return ctx.onChunk(chunk);
        pending += chunk;
        const head = pending.trimStart().toUpperCase();
        if ('[READ_REPORT:'.startsWith(head) || head.startsWith('[READ_REPORT:')) return;
        streaming = true;
        ctx.onChunk(pending);
        pending = '';
      },
    }, text);
    const request = /^\[READ_REPORT:\s*([#\d,，\s]+)\]$/i.exec(reply.trim());
    if (!request) {
      if (pending) ctx.onChunk(pending);
      return reply;
    }
    const ids = new Set(request[1].split(/[,，]/).map(s => Number(s.trim().replace(/^#/, ''))));
    const reports: string[] = [];
    for (const id of ids) {
      const report = deferred.get(id);
      if (!report || report.roomId !== ctx.room.id) throw new Error('回报编号不在本轮待取列表中');
      deferred.delete(id);
      reports.push(formatMsg(report));
    }
    // Each iteration consumes at least one ID. Stateless providers still need the brief.
    const canResume = sessionId && !ctx.agent.args.length &&
      ctx.agent.provider !== 'openai_api' && ctx.agent.provider !== 'gemini_api';
    const prefix = canResume ? '' : text + '\n\n';
    text = prefix + '[已取回的完整回报，请继续复核]\n' + reports.join('\n\n---\n\n');
  }
}

async function runPrompt(ctx: AdapterContext, prompt: string): Promise<string> {
  switch (ctx.agent.provider) {
    case 'codex_app_server': {
      const bin =
        ctx.agent.command ||
        ctx.appSettings?.cliOverrides.codex ||
        CLI_DRIVERS.codex_cli.defaultBinary;
      const resolvedBin = resolveExecutable(bin);
      const customArgs = [...ctx.agent.args];
      try {
        return await runCodexAppServerAgent({
          binary: resolvedBin,
          args: customArgs,
          prompt,
          cwd: ctx.worktreePath,
          envPath: collectSearchDirs().join(path.delimiter),
          model: ctx.agent.model || undefined,
          ctx,
        });
      } catch (err) {
        if (err instanceof CodexAppServerUnsupportedError && customArgs.length === 0 && !ctx.agent.model) {
          return runCliDriver(CLI_DRIVERS.codex_cli, bin, prompt, ctx);
        }
        throw err;
      }
    }
    case 'codex_cli': {
      const bin = ctx.agent.command || ctx.appSettings?.cliOverrides.codex || CLI_DRIVERS.codex_cli.defaultBinary;
      return runCliDriver(CLI_DRIVERS.codex_cli, bin, prompt, ctx);
    }
    case 'antigravity_cli': {
      const bin = ctx.agent.command || ctx.appSettings?.cliOverrides.agy || CLI_DRIVERS.antigravity_cli.defaultBinary;
      return withAntigravityMutex(ctx.signal, () =>
        runCliDriver(CLI_DRIVERS.antigravity_cli, bin, prompt, ctx)
      );
    }
    case 'claude_cli': {
      const bin = ctx.agent.command || ctx.appSettings?.cliOverrides.claude || CLI_DRIVERS.claude_cli.defaultBinary;
      return runCliDriver(CLI_DRIVERS.claude_cli, bin, prompt, ctx);
    }
    case 'deepseek_cli': {
      const bin =
        ctx.agent.command ||
        ctx.appSettings?.providerBinaryOverrides?.deepseek ||
        ctx.appSettings?.cliOverrides.deepseek ||
        resolveExecutable(
          fs.existsSync('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
            ? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
            : CLI_DRIVERS.deepseek_cli.defaultBinary
        );
      return runCliDriver(CLI_DRIVERS.deepseek_cli, bin, prompt, ctx);
    }
    case 'acp_cli': {
      const bin = ctx.agent.command.trim();
      if (!bin) {
        throw new Error(`Agent ${ctx.agent.name} 未配置 ACP 可执行命令`);
      }
      const runAcp = () =>
        runAcpStdioAgent({
          binary: resolveExecutable(bin),
          args: [...ctx.agent.args],
          prompt,
          cwd: ctx.worktreePath,
          envPath: collectSearchDirs().join(path.delimiter),
          ctx,
        });
      return isAntigravityBinary(bin)
        ? withAntigravityMutex(ctx.signal, runAcp)
        : runAcp();
    }
    case 'custom_cli': {
      if (!ctx.agent.command.trim()) {
        throw new Error(`Agent ${ctx.agent.name} 未配置自定义 CLI 命令`);
      }
      return runCliDriver(CLI_DRIVERS.custom_cli, ctx.agent.command, prompt, ctx);
    }
    case 'openai_api':
      return runOpenAiCompatible(ctx, prompt);
    case 'gemini_api':
      return runGeminiApi(ctx, prompt);
    case 'mock':
      return runMockAgent(ctx);
    case 'mcp_external':
    default:
      throw new Error(`Agent ${ctx.agent.name} 为外部 MCP 窗口接入模式`);
  }
}
