import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AgentHookPhase, NativeAttentionKind } from '../shared/types';
import {
  extractNativeQuestionPreview,
  extractToolActionSummary,
  isFastPermissionToolName,
  isNativeQuestionToolName,
  isPermissionGatedToolName,
  isShellToolName,
} from '../main/mcp/native-attention-monitor';

export interface NormalizedHookPayload {
  sessionKey?: string;
  source: string;
  rawEvent: string;
  phase: AgentHookPhase;
  toolName: string | null;
  toolCallId?: string | null;
  toolActionSummary?: string | null;
  isUkihashiTool?: boolean;
  isUkihashiCliCommand?: boolean;
  permissionLikely?: boolean;
  fastPermissionTool?: boolean;
  attentionKind?: NativeAttentionKind | null;
  attentionPrompt?: string | null;
  attentionOptions?: string[];
  roomId?: string | null;
  transcriptPath?: string | null;
  cwd: string | null;
  sessionId: string | null;
  agentName: string | null;
  detail: string | null;
  timestamp: string;
}

function asString(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

const UKIHASHI_TOOL_RE = /(?:^|[:./_-])ukihashi_[a-z0-9_]+/i;

function tokenizeShellArgs(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < raw.length) {
        current += raw[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

export function extractUkihashiCliInvocation(commandLine: string | null | undefined): {
  subcommand: string;
  roomId: string | null;
  agentName: string | null;
} | null {
  if (!commandLine || !commandLine.includes('ukihashi-cli.cjs')) return null;
  const tokens = tokenizeShellArgs(commandLine);
  const idx = tokens.findIndex((t) => t.includes('ukihashi-cli.cjs'));
  if (idx === -1) return null;
  const after = tokens.slice(idx + 1).filter((t) => !t.startsWith('--'));
  const sub = (after[0] || '').trim().toLowerCase();
  if (!sub) return null;
  const isSubAction = sub === 'task' || sub === 'handoff';
  const roomIdx = isSubAction ? 2 : 1;
  const candidateRoom = after[roomIdx] || null;
  const roomId = candidateRoom && /^room[_-][a-zA-Z0-9_-]+$/.test(candidateRoom) ? candidateRoom : null;
  const commandsWithAgentArg = new Set([
    'join',
    'join-existing',
    'wait',
    'post',
    'worktree',
    'inspect-worktree',
    'inspect',
    'merge-worktree',
    'land',
    'steps',
    'deliverable',
    'ask-user',
  ]);
  const agentName =
    roomId && commandsWithAgentArg.has(sub) && after[roomIdx + 1]
      ? after[roomIdx + 1].trim() || null
      : null;
  return { subcommand: sub, roomId, agentName };
}

export function mapRawEventToPhase(
  rawEvent: string,
  stdinObj?: Record<string, unknown> | null
): AgentHookPhase {
  const lower = rawEvent.trim().toLowerCase();
  if (lower === 'permissionrequest' || lower === 'permission_request') {
    return 'waiting_permission';
  }
  if (lower === 'notification') {
    const nType = (
      asString(stdinObj?.notification_type) ||
      asString(stdinObj?.notificationType) ||
      asString(stdinObj?.type) ||
      ''
    ).toLowerCase();
    if (nType.includes('permission')) return 'waiting_permission';
    if (nType.includes('elicitation') || nType.includes('question') || nType.includes('input')) {
      return 'waiting_user_input';
    }
    return 'idle';
  }
  if (
    lower === 'pretooluse' ||
    lower === 'pre_tool' ||
    lower === 'beforeshellexecution' ||
    lower === 'tool.call' ||
    lower === 'tool_use'
  ) {
    return 'tool_use';
  }
  if (
    lower === 'posttooluse' ||
    lower === 'posttoolusefailure' ||
    lower === 'post_tool' ||
    lower === 'aftershellexecution' ||
    lower === 'tool_done'
  ) {
    return 'tool_done';
  }
  if (
    lower === 'stop' ||
    lower === 'subagentstop' ||
    lower === 'postinvocation' ||
    lower === 'turn_complete' ||
    lower === 'session_end'
  ) {
    return 'stopped';
  }
  if (
    lower === 'preinvocation' ||
    lower === 'userpromptsubmit' ||
    lower === 'thinking' ||
    lower === 'turn_start'
  ) {
    return 'thinking';
  }
  return 'idle';
}

export function normalizeHookPayload(
  source: string,
  cliEvent: string,
  stdinObj: Record<string, unknown> | null,
  fallbackCwd?: string
): NormalizedHookPayload {
  const rawEvent =
    cliEvent ||
    asString(stdinObj?.hookEventName) ||
    asString(stdinObj?.hook_event_name) ||
    asString(stdinObj?.event) ||
    asString(stdinObj?.eventName) ||
    'unknown';

  const toolCallObj =
    asRecord(stdinObj?.toolCall) ||
    asRecord(stdinObj?.tool_call) ||
    asRecord(stdinObj?.tool) ||
    null;

  const rawToolName =
    asString(stdinObj?.tool_name) ||
    asString(stdinObj?.toolName) ||
    asString(toolCallObj?.name) ||
    null;

  const toolCallId =
    asString(toolCallObj?.id) ||
    asString(stdinObj?.tool_use_id) ||
    asString(stdinObj?.toolUseId) ||
    null;

  const toolInput =
    asRecord(stdinObj?.tool_input) ||
    asRecord(stdinObj?.toolInput) ||
    asRecord(stdinObj?.input) ||
    asRecord(stdinObj?.arguments) ||
    asRecord(toolCallObj?.args) ||
    asRecord(toolCallObj?.input) ||
    asRecord(toolCallObj?.arguments) ||
    null;

  // Unwrap lazy MCP proxies such as Antigravity's `call_mcp_tool({ ServerName: 'ukihashi', ToolName, Arguments })`
  let toolName = rawToolName;
  let mcpArgs = toolInput;
  if (rawToolName && /(?:^|[:./_-])call_mcp_tool$/i.test(rawToolName) && toolInput) {
    const serverName =
      asString(toolInput.ServerName) ||
      asString(toolInput.serverName) ||
      asString(toolInput.server_name);
    const innerTool =
      asString(toolInput.ToolName) ||
      asString(toolInput.toolName) ||
      asString(toolInput.tool_name);
    if (
      (serverName && serverName.toLowerCase() === 'ukihashi') ||
      (innerTool && UKIHASHI_TOOL_RE.test(innerTool))
    ) {
      toolName = innerTool || `ukihashi:${rawToolName}`;
      mcpArgs =
        asRecord(toolInput.Arguments) ||
        asRecord(toolInput.arguments) ||
        toolInput;
    }
  }

  // Also parse `ukihashi-cli.cjs` invocations inside shell tools (e.g. Antigravity `run_command` or Claude `Bash`)
  const shellCmd = isShellToolName(rawToolName)
    ? asString(toolInput?.CommandLine) || asString(toolInput?.command) || asString(toolInput?.cmd)
    : null;
  const cliInvoke = extractUkihashiCliInvocation(shellCmd);
  const isUkihashiCliCommand = Boolean(cliInvoke);
  const isUkihashiTool = Boolean((toolName && UKIHASHI_TOOL_RE.test(toolName)) || isUkihashiCliCommand);
  const mcpRoomId = isUkihashiTool
    ? asString(mcpArgs?.roomId) || asString(mcpArgs?.room_id) || cliInvoke?.roomId || null
    : null;
  const mcpAgentName = isUkihashiTool
    ? asString(mcpArgs?.agentName) ||
      asString(mcpArgs?.agent_name) ||
      asString(mcpArgs?.author) ||
      asString(mcpArgs?.coordinatorName) ||
      cliInvoke?.agentName ||
      null
    : null;

  const firstWorkspacePath = Array.isArray(stdinObj?.workspacePaths)
    ? asString(stdinObj.workspacePaths[0])
    : null;
  const cwd =
    asString(stdinObj?.cwd) ||
    asString(stdinObj?.workspace_root) ||
    asString(stdinObj?.workspaceRoot) ||
    asString(stdinObj?.working_directory) ||
    firstWorkspacePath ||
    (fallbackCwd && fallbackCwd.trim() ? fallbackCwd.trim() : null);

  const transcriptPath =
    asString(stdinObj?.transcriptPath) ||
    asString(stdinObj?.transcript_path) ||
    null;

  const sessionId =
    asString(stdinObj?.session_id) ||
    asString(stdinObj?.sessionId) ||
    asString(stdinObj?.conversation_id) ||
    asString(stdinObj?.conversationId) ||
    asString(stdinObj?.thread_id) ||
    null;

  const roomId =
    asString(stdinObj?.room_id) ||
    asString(stdinObj?.roomId) ||
    mcpRoomId ||
    null;

  const agentName =
    asString(stdinObj?.agent_name) ||
    asString(stdinObj?.agentName) ||
    asString(process.env.UKIHASHI_AGENT_NAME) ||
    mcpAgentName ||
    null;

  let phase = mapRawEventToPhase(rawEvent, stdinObj);
  let attentionKind: NativeAttentionKind | null = null;
  let attentionPrompt: string | null = null;
  let attentionOptions: string[] = [];
  const sessionKey = isUkihashiTool
    ? asString(mcpArgs?.sessionKey) ||
      shellCmd?.match(/(?:^|\s)--session(?:=|\s+)["']?(uks_[a-f0-9]{64})\b/)?.[1]
    : undefined;
  const redact = (text: string) => text.replace(/uk[st]_[a-f0-9]{64}/g, '[redacted]');
  const rawSummary = extractToolActionSummary(toolName, toolInput);
  const toolActionSummary = isUkihashiTool
    ? cliInvoke?.subcommand || toolName
    : rawSummary
      ? redact(rawSummary)
      : null;

  if (phase === 'waiting_permission') {
    attentionKind = 'permission';
    attentionPrompt =
      asString(stdinObj?.message) ||
      asString(stdinObj?.title) ||
      toolActionSummary ||
      null;
  } else if (phase === 'waiting_user_input') {
    attentionKind = 'question';
    const preview = extractNativeQuestionPreview(toolInput);
    attentionPrompt =
      preview.prompt || asString(stdinObj?.message) || asString(stdinObj?.title) || null;
    attentionOptions = preview.options;
  } else if (phase === 'tool_use' && isNativeQuestionToolName(toolName)) {
    phase = 'waiting_user_input';
    attentionKind = 'question';
    const preview = extractNativeQuestionPreview(toolInput);
    attentionPrompt = preview.prompt;
    attentionOptions = preview.options;
  }

  const permissionLikely =
    phase === 'tool_use' &&
    isPermissionGatedToolName(rawToolName) &&
    !(toolName && UKIHASHI_TOOL_RE.test(toolName) && !isUkihashiCliCommand);
  const fastPermissionTool =
    permissionLikely && (isUkihashiCliCommand || isFastPermissionToolName(rawToolName));

  const detail =
    phase === 'waiting_user_input'
      ? attentionPrompt
        ? `等待选择：${attentionPrompt}`
        : '正在外部窗口等待你做选择'
      : phase === 'waiting_permission'
        ? attentionPrompt
          ? `等待权限确认：${attentionPrompt}`
          : '正在外部窗口等待权限确认'
        : toolName
          ? `工具: ${toolName}`
          : null;

  return {
    source: source || 'unknown',
    rawEvent,
    phase,
    toolName,
    ...(toolCallId ? { toolCallId } : {}),
    ...(toolActionSummary ? { toolActionSummary } : {}),
    ...(isUkihashiTool ? { isUkihashiTool: true } : {}),
    ...(isUkihashiCliCommand ? { isUkihashiCliCommand: true } : {}),
    ...(permissionLikely ? { permissionLikely: true } : {}),
    ...(fastPermissionTool ? { fastPermissionTool: true } : {}),
    ...(attentionKind ? { attentionKind } : {}),
    ...(attentionPrompt ? { attentionPrompt: redact(attentionPrompt) } : {}),
    ...(sessionKey ? { sessionKey } : {}),
    ...(attentionOptions.length > 0 ? { attentionOptions: attentionOptions.map(redact) } : {}),
    ...(roomId ? { roomId } : {}),
    ...(transcriptPath ? { transcriptPath } : {}),
    cwd,
    sessionId,
    agentName,
    detail: detail ? redact(detail) : null,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Returns the exact safe stdout each client expects so the probe NEVER alters
 * the external agent's tool permission decisions or stops its turn.
 */
export function getClientNoOpStdout(source: string, rawEvent: string): string | null {
  const s = source.trim().toLowerCase();
  const e = rawEvent.trim();
  if (s === 'antigravity') {
    // Empty PreToolUse output leaves decisions to Antigravity; even {} overrides its reviewer.
    if (e === 'PreToolUse') return null;
    if (e === 'Stop') return '{"decision":""}';
    return '{}';
  }
  if (s === 'claude' || s === 'codex' || s === 'cursor') {
    return null;
  }
  return null;
}

function readRuntimeConfig(): { port: number; token: string } | null {
  const runtimePath = path.join(os.homedir(), '.ukihashi', 'runtime.json');
  try {
    if (!fs.existsSync(runtimePath)) return null;
    const raw = JSON.parse(fs.readFileSync(runtimePath, 'utf8')) as {
      port?: number | string;
      token?: string;
    };
    const port = Number(raw.port);
    const token = typeof raw.token === 'string' ? raw.token.trim() : '';
    if (!Number.isFinite(port) || port <= 0 || !token) return null;
    return { port, token };
  } catch {
    return null;
  }
}

function readStdinSafe(timeoutMs = 150): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve(null);
      return;
    }
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null);
      } catch {
        resolve(null);
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

export function formatStopHookContinuationStdout(
  source: string,
  continuationPrompt: string
): string | null {
  const s = source.trim().toLowerCase();
  const text = continuationPrompt.trim();
  if (!text) return null;
  if (s === 'cursor') {
    return JSON.stringify({ followup_message: text });
  }
  if (s === 'qoder' || s === 'qoder-cn' || s === 'qoder-work') {
    return JSON.stringify({ decision: 'deny', reason: text });
  }
  if (
    s === 'claude' ||
    s === 'codex' ||
    s === 'codebuddy' ||
    s === 'workbuddy' ||
    s === 'trae' ||
    s === 'trae-cn' ||
    s === 'qwen' ||
    s === 'devin' ||
    s === 'droid'
  ) {
    return JSON.stringify({ decision: 'block', reason: text });
  }
  return null;
}

function postHookEvent(
  runtime: { port: number; token: string },
  payload: NormalizedHookPayload & { waitSec?: number },
  timeoutMs = 350
): Promise<{ continuationPrompt?: string } | null> {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: runtime.port,
        path: '/api/hooks/agent-event',
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Authorization: `Bearer ${runtime.token}`,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
              resolve(null);
              return;
            }
            const parsed = JSON.parse(raw) as { continuationPrompt?: string };
            resolve(parsed && typeof parsed === 'object' ? parsed : null);
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
    req.write(body);
    req.end();
  });
}

export function parseHookCliArgs(argv: string[]): { source: string; event: string; waitSec: number } {
  let source = 'custom';
  let event = '';
  let waitSec = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source' && argv[i + 1]) {
      source = argv[i + 1];
      i++;
    } else if (argv[i] === '--event' && argv[i + 1]) {
      event = argv[i + 1];
      i++;
    } else if (argv[i] === '--wait-sec' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        waitSec = Math.min(parsed, 300);
      }
      i++;
    }
  }
  return { source, event, waitSec };
}

async function main(): Promise<void> {
  const { source, event, waitSec } = parseHookCliArgs(process.argv.slice(2));
  const stdinObj = await readStdinSafe(150);
  const payload = normalizeHookPayload(source, event, stdinObj, process.cwd());
  const runtime = readRuntimeConfig();
  let serverReply: { continuationPrompt?: string } | null = null;
  if (runtime) {
    const effectiveWaitSec = payload.phase === 'stopped' ? waitSec : 0;
    const httpTimeoutMs = effectiveWaitSec > 0 ? effectiveWaitSec * 1000 + 3000 : 350;
    serverReply = await postHookEvent(
      runtime,
      effectiveWaitSec > 0 ? { ...payload, waitSec: effectiveWaitSec } : payload,
      httpTimeoutMs
    );
  }
  if (payload.phase === 'stopped' && serverReply?.continuationPrompt) {
    const contOut = formatStopHookContinuationStdout(source, serverReply.continuationPrompt);
    if (contOut !== null) {
      process.stdout.write(`${contOut}\n`);
      return;
    }
  }
  const out = getClientNoOpStdout(source, payload.rawEvent);
  if (out !== null) {
    process.stdout.write(`${out}\n`);
  }
}

if (typeof require !== 'undefined' && require.main === module) {
  void main().finally(() => {
    process.exit(0);
  });
}
