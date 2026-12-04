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
} from '../../shared/types';
import { AGENT_CATALOG } from '../../shared/agent-catalog';
import type { ApprovalManager } from '../policy/guardrail';
import { runAcpStdioAgent } from './acp-driver';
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
  room: Room;
  agent: AgentProfile;
  allAgents: AgentProfile[];
  unreadMessages: Message[];
  recentMessages: Message[];
  worktreePath: string;
  approvalManager: ApprovalManager;
  appSettings?: AppSettings;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  onChunk: (chunk: string) => void;
  onSessionId?: (sessionId: string) => void;
  onPlanUpdate?: (update: { title?: string; steps: PlanStep[] }) => void;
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
    path.join(home, '.antigravity/bin'),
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
  cliOverrides?: Partial<AppSettings['cliOverrides']>
): DiscoveredAgent[] {
  const dirs = collectSearchDirs();
  const overrideMap: Record<string, string | undefined> = {
    codex: cliOverrides?.codex,
    antigravity: cliOverrides?.agy,
    claude: cliOverrides?.claude,
    gemini_cli: cliOverrides?.gemini,
  };

  const findBinary = (names: string[], override?: string): string | null => {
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
    return null;
  };

  return AGENT_CATALOG.map((entry) => {
    const binaryPath = findBinary(entry.binaries, overrideMap[entry.id]);
    const acpBinaryPath = entry.acpBinaries
      ? findBinary(entry.acpBinaries)
      : entry.capabilities.acpCommand
        ? findBinary([entry.capabilities.acpCommand], overrideMap[entry.id])
        : null;
    return {
      id: entry.id,
      name: entry.name,
      color: entry.color,
      installed: Boolean(binaryPath || acpBinaryPath),
      binaryPath,
      acpAvailable: Boolean(acpBinaryPath),
      acpBinaryPath,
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

export function buildAgentPrompt(ctx: AdapterContext): string {
  const peers = ctx.allAgents
    .filter((a) => a.id !== ctx.agent.id)
    .map((a) => `@${a.name} (${a.role === 'lead' ? '主控' : a.role === 'worker' ? 'Worker' : '平级'})`)
    .join('、');

  const isLead = ctx.agent.id === ctx.room.leadAgentId || ctx.agent.role === 'lead';
  const roleGuide =
    ctx.room.mode === 'coordinator'
      ? isLead
        ? '你是当前房间的严格主控 (Lead)。拆解需求并写清验收标准，用 `[TASK: 任务标题 | @Worker名称]` + `@Worker名称` 派工；收到汇报必须亲自核查真实产物/代码/图片，只要粗糙或未达标立刻列问题打回 `@Worker` 返工，严禁敷衍放行；全部达标回复 `[DONE]`；发 `[NEED_USER]` 请人类拍板时必须用通俗大白话说明现状、每个选项的直观区别与利弊、以及你的明确推荐项（禁止行话）；无需对方回复带 `[NO_ACTION]`。'
        : `你是当前房间的执行者 (Worker)。请按主控验收标准高标准交付，修改只发生在你的工作目录 (${ctx.worktreePath})；完成后汇报改动与验证结果，仅确认无需回复时带 [NO_ACTION]。`
      : `你是平级协作成员。如果需要下一位同事继续，请在结尾明确写上 @对方名称；达成一致带 [DONE]，需人类拍板带 [NEED_USER]（用大白话写清各选项结果、利弊与推荐项），无需对方再回复带 [NO_ACTION] 避免客套循环。`;

  const formatMsg = (m: Message) => {
    const atts = Array.isArray(m.metadata?.attachments)
      ? (m.metadata.attachments as Array<{ name?: string; path?: string; kind?: string }>)
      : [];
    const attLines =
      atts.length > 0
        ? `\n${atts.map((a) => `[附件${a.kind === 'image' ? '·图片' : ''}]: ${a.path || a.name}`).join('\n')}`
        : '';
    return `[#${m.id} ${m.author} (${m.authorType})]:\n${m.body}${attLines}`;
  };

  const historyText = ctx.recentMessages.slice(-12).map(formatMsg).join('\n\n---\n\n');
  const unreadText = ctx.unreadMessages.map(formatMsg).join('\n\n---\n\n');

  return [
    `[Ukihashi A2A 房间]: ${ctx.room.name}`,
    `[你的身份]: ${ctx.agent.name}`,
    `[协作模式]: ${ctx.room.mode === 'coordinator' ? '主控模式 (Coordinator)' : '平级模式 (Peer)'}`,
    `[同房间协作者]: ${peers || '无'}`,
    `[分配给你的工作目录 (Worktree)]: ${ctx.worktreePath}`,
    ctx.room.description?.trim() ? `[房间验收铁律（必须遵守）]: ${ctx.room.description.trim()}` : '',
    ctx.agent.systemPrompt ? `[角色设定]: ${ctx.agent.systemPrompt}` : '',
    `[协作协议]: ${roleGuide}`,
    historyText ? `\n[近期上下文]\n${historyText}` : '',
    unreadText ? `\n[最新未读消息（请重点响应）]\n${unreadText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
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
        const parsed = options.driver.parseJsonLine(trimmed);
        if (parsed) {
          sawStructuredEvent = true;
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
          if (parsed.finalText) {
            finalStructuredText = parsed.finalText;
          }
          return;
        }
        // Ignore pure JSON protocol frames we don't need to print raw
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          sawStructuredEvent = true;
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
      rawStdout += text;
      if (options?.structuredJson && options.driver?.parseJsonLine) {
        lineBuffer += text;
        let idx: number;
        while ((idx = lineBuffer.indexOf('\n')) !== -1) {
          const line = lineBuffer.slice(0, idx);
          lineBuffer = lineBuffer.slice(idx + 1);
          processLine(line);
        }
      } else {
        ctx.onChunk(text);
      }
    });

    proc.stderr.on('data', (buf: Buffer) => {
      resetIdleTimer();
      stderr += buf.toString('utf8');
    });

    if (stdinText !== null) {
      proc.stdin.write(stdinText);
      proc.stdin.end();
    } else {
      proc.stdin.end();
    }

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

      if (abortReason) {
        reject(new Error(abortReason));
        return;
      }

      const structuredOut = (finalStructuredText || parsedText).trim();
      const cleanOut = sawStructuredEvent ? structuredOut : rawStdout.trim();
      if (code !== 0 && !cleanOut) {
        reject(new Error(`CLI (${executable}) 退出码 ${code}: ${stderr.trim() || '无输出'}`));
        return;
      }
      resolve(cleanOut || stderr.trim());
    });
  });
}

async function runOpenAiCompatible(ctx: AdapterContext, prompt: string): Promise<string> {
  const defaults = ctx.appSettings?.apiDefaults;
  const apiKey = ctx.agent.apiKey || defaults?.openaiApiKey || process.env.OPENAI_API_KEY || '';
  if (!apiKey) {
    throw new Error(`Agent ${ctx.agent.name} 未配置 OpenAI API Key。`);
  }
  const baseUrl = (
    ctx.agent.baseUrl ||
    defaults?.openaiBaseUrl ||
    'https://api.openai.com/v1'
  ).replace(/\/+$/, '');
  const model = ctx.agent.model || defaults?.openaiModel || 'gpt-4.1';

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
        description: 'Run a shell command inside the agent worktree through the Ukihashi approval guardrail.',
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

  for (let round = 0; round < 5; round++) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: ctx.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, tools }),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`OpenAI API 请求失败 (${res.status}): ${txt.slice(0, 400)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
    };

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
            command: args.command || '',
            cwd: args.cwd || ctx.worktreePath,
            allowedWorktreePath: ctx.room.repoPath ? ctx.worktreePath : null,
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

    const text = (msg.content ?? '').trim();
    ctx.onChunk(text);
    return text;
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
          description: 'Execute a shell command in the assigned git worktree through Ukihashi approval guardrail.',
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

  for (let round = 0; round < 5; round++) {
    if (ctx.signal?.aborted) throw new Error('Agent 已手动停止');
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
      throw new Error(`Gemini API 请求失败 (${res.status}): ${txt.slice(0, 400)}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: { command?: string; cwd?: string } };
          }>;
        };
      }>;
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const fnCallPart = parts.find((p) => p.functionCall);
    if (fnCallPart?.functionCall && fnCallPart.functionCall.name === 'exec_guarded') {
      contents.push({ role: 'model', parts });
      const args = fnCallPart.functionCall.args ?? {};
      const execResult = await ctx.approvalManager.executeWithGuardrail({
        roomId: ctx.room.id,
        agentId: ctx.agent.id,
        agentName: ctx.agent.name,
        command: args.command || '',
        cwd: args.cwd || ctx.worktreePath,
        allowedWorktreePath: ctx.room.repoPath ? ctx.worktreePath : null,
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

    const text = parts
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    ctx.onChunk(text);
    return text;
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
      allowedWorktreePath: ctx.room.repoPath ? ctx.worktreePath : null,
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
  const attempt = async (sessionId: string | null) => {
    const inv = driver.buildInvocation({
      worktreePath: ctx.worktreePath,
      prompt,
      sessionId,
      customArgs: ctx.agent.args,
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
        ctx.onSessionId?.('');
        return attempt(null);
      }
      throw err;
    }
  }
  return attempt(null);
}

export async function runAgentAdapter(ctx: AdapterContext): Promise<string> {
  const prompt = buildAgentPrompt(ctx);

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
        if (err instanceof CodexAppServerUnsupportedError && customArgs.length === 0) {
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
