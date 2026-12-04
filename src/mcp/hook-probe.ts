import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AgentHookPhase } from '../shared/types';

export interface NormalizedHookPayload {
  source: string;
  rawEvent: string;
  phase: AgentHookPhase;
  toolName: string | null;
  cwd: string | null;
  sessionId: string | null;
  agentName: string | null;
  detail: string | null;
  timestamp: string;
}

function asString(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

export function mapRawEventToPhase(rawEvent: string): AgentHookPhase {
  const lower = rawEvent.trim().toLowerCase();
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
    asString(stdinObj?.hook_event_name) ||
    asString(stdinObj?.event) ||
    asString(stdinObj?.eventName) ||
    'unknown';

  const toolObj =
    stdinObj?.tool && typeof stdinObj.tool === 'object'
      ? (stdinObj.tool as Record<string, unknown>)
      : null;

  const toolName =
    asString(stdinObj?.tool_name) ||
    asString(stdinObj?.toolName) ||
    asString(toolObj?.name) ||
    null;

  const cwd =
    asString(stdinObj?.cwd) ||
    asString(stdinObj?.workspace_root) ||
    asString(stdinObj?.workspaceRoot) ||
    asString(stdinObj?.working_directory) ||
    (fallbackCwd && fallbackCwd.trim() ? fallbackCwd.trim() : null);

  const sessionId =
    asString(stdinObj?.session_id) ||
    asString(stdinObj?.sessionId) ||
    asString(stdinObj?.conversation_id) ||
    asString(stdinObj?.conversationId) ||
    asString(stdinObj?.thread_id) ||
    null;

  const agentName =
    asString(stdinObj?.agent_name) ||
    asString(stdinObj?.agentName) ||
    asString(process.env.UKIHASHI_AGENT_NAME) ||
    null;

  const phase = mapRawEventToPhase(rawEvent);
  const detail = toolName ? `工具: ${toolName}` : null;

  return {
    source: source || 'unknown',
    rawEvent,
    phase,
    toolName,
    cwd,
    sessionId,
    agentName,
    detail,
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
