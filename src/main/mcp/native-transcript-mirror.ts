import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NativeGuiClientId, TokenUsageMetrics } from '../../shared/types';
import { hasNonZeroUsage, normalizeTokenUsage } from '../../shared/usage';
import { scanLocalAgentSessions } from '../a2a/session-scanner';

export interface ParsedNativeTurn {
  key: string;
  role: 'user' | 'assistant';
  body: string;
  createdAt: string;
  /** True when the underlying transcript line supplied an explicit timestamp. */
  hasExplicitTimestamp: boolean;
  model?: string;
  usage?: TokenUsageMetrics;
  /** Higher priority wins when a client writes both event_msg and response_item for one turn. */
  sourcePriority: number;
}

export interface ParsedNativeUsageEvent {
  key: string;
  usage: TokenUsageMetrics;
  model?: string;
  createdAt: string;
  hasExplicitTimestamp: boolean;
}

export interface LocateTranscriptOptions {
  homeDir?: string;
  codexHome?: string;
}

const MAX_READ_CHUNK_BYTES = 512 * 1024;
export const MAX_INCREMENTAL_RECORD_BYTES = 2 * 1024 * 1024;
const MAX_MIRRORED_BODY_CHARS = 32_000;
const SAFE_SESSION_ID_RE = /^[a-zA-Z0-9._-]{4,128}$/;

export function isSafeSessionId(sessionId: string | null | undefined): sessionId is string {
  if (!sessionId) return false;
  const trimmed = sessionId.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return false;
  }
  return SAFE_SESSION_ID_RE.test(trimmed);
}

export function normalizeForDedupe(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
}

function clampBody(text: string): string {
  const trimmed = text.trim().replace(/uk[st]_[a-f0-9]{64}/g, '[redacted]');
  if (trimmed.length <= MAX_MIRRORED_BODY_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_MIRRORED_BODY_CHARS)}\n\n…(已截断)`;
}

export function isInternalOrNoiseUserPrompt(raw: string): boolean {
  const t = raw.trim();
  if (!t) return true;
  if (/uk[st]_[a-f0-9]{64}/.test(t)) return true;
  if (t.includes('me.name') && t.includes('sessionKey') &&
      (t.includes('ukihashi-cli.cjs ') || t.includes('ukihashi_join('))) return true;
  if (
    t.startsWith('# AGENTS.md') ||
    t.startsWith('<environment_context') ||
    t.startsWith('<INSTRUCTIONS') ||
    t.startsWith('<turn_aborted') ||
    t.startsWith('<CONTEXT_SUMMARY') ||
    t.startsWith('Caveat: The messages below were generated') ||
    t.startsWith('<local-command-') ||
    t.startsWith('<command-name>') ||
    t.startsWith('<system-reminder>')
  ) {
    return true;
  }
  if (t.startsWith('你正在 Ukihashi') || t.startsWith('【Ukihashi') || t.startsWith('You are participating in a Ukihashi')) return true;
  const leadIntro = /^(?:你已接入 Ukihashi 协作成员（|You are connected to Ukihashi teammates \(|Ukihashi のチームメンバー（)/;
  if (leadIntro.test(t) && t.includes('roomId: "') && t.includes('ukihashi_ask_agent') && t.includes('ukihashi_inspect_worktree')) return true;
  const localJoin = /^(?:接入 Ukihashi |Join (?:the current )?Ukihashi room|Ukihashi (?:ルーム|の現在のルーム))/;
  if (localJoin.test(t) && t.includes('ukihashi-cli.cjs ')) return true;
  const remoteJoin = /^(?:调用 |Call )?ukihashi_join\(/;
  if (remoteJoin.test(t) && t.includes('ukihashi_wait_for_turn')) return true;
  if (/^(?:node\s+[^\n]*ukihashi-cli\.cjs\s+(?:join|wait)\b|ukihashi_wait_for_turn\s*\()/.test(t)) return true;
  return false;
}

function stripAntigravityUserWrapper(raw: string): string {
  const trimmed = raw.trim();
  const reqMatch = trimmed.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (reqMatch) {
    return reqMatch[1].trim();
  }
  return trimmed
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/g, '')
    .trim();
}

function stripClaudeNoiseTags(raw: string): string {
  return raw
    .replace(/<(?:system-reminder|environment_context|local-command-[^>]*|command-[^>]*)>[\s\S]*?<\/[^>]+>/gi, '')
    .trim();
}

function extractTextBlocks(
  content: unknown,
  role: 'user' | 'assistant'
): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const block = item as Record<string, unknown>;
    const blockType = typeof block.type === 'string' ? block.type : '';
    if (
      blockType === 'thinking' ||
      blockType === 'reasoning' ||
      blockType === 'redacted_thinking' ||
      blockType === 'tool_use' ||
      blockType === 'tool_result' ||
      blockType === 'function_call' ||
      blockType === 'function_call_output'
    ) {
      continue;
    }
    if (typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim());
    } else if (role === 'user' && typeof block.input_text === 'string' && block.input_text.trim()) {
      parts.push(block.input_text.trim());
    } else if (
      role === 'assistant' &&
      typeof block.output_text === 'string' &&
      block.output_text.trim()
    ) {
      parts.push(block.output_text.trim());
    }
  }
  return parts.join('\n\n').trim();
}

function resolveIsoTime(raw: unknown): { iso: string; explicit: boolean } {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return { iso: new Date(ms).toISOString(), explicit: true };
  }
  return { iso: new Date().toISOString(), explicit: false };
}

/**
 * Returns true if the transcript line represents a user prompt that was intentionally
 * filtered out as Ukihashi join/resume glue or internal wrapper noise, along with its timestamp.
 */
export function inspectFilteredNoiseUserLine(
  client: NativeGuiClientId,
  rawLine: string
): { isNoiseUser: boolean; createdAt: string; hasExplicitTimestamp: boolean } | null {
  const line = rawLine.trim();
  if (!line.startsWith('{') || !line.endsWith('}')) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (client === 'antigravity') {
    const source = typeof obj.source === 'string' ? obj.source : '';
    const type = typeof obj.type === 'string' ? obj.type : '';
    const status = typeof obj.status === 'string' ? obj.status : '';
    if (status && status !== 'DONE') return null;
    if (source === 'USER_EXPLICIT' && type === 'USER_INPUT' && typeof obj.content === 'string') {
      const cleaned = stripAntigravityUserWrapper(obj.content);
      if (isInternalOrNoiseUserPrompt(cleaned)) {
        const ts = resolveIsoTime(obj.created_at);
        return { isNoiseUser: true, createdAt: ts.iso, hasExplicitTimestamp: ts.explicit };
      }
    }
    return null;
  }

  if (client === 'codex') {
    const type = typeof obj.type === 'string' ? obj.type : '';
    const payload =
      obj.payload && typeof obj.payload === 'object'
        ? (obj.payload as Record<string, unknown>)
        : null;
    if (!payload) return null;
    const ts = resolveIsoTime(obj.timestamp);
    if (type === 'event_msg' && payload.type === 'user_message') {
      const text =
        (typeof payload.message === 'string' && payload.message) ||
        (typeof payload.text === 'string' && payload.text) ||
        '';
      if (isInternalOrNoiseUserPrompt(text)) {
        return { isNoiseUser: true, createdAt: ts.iso, hasExplicitTimestamp: ts.explicit };
      }
    }
    if (type === 'response_item' && payload.role === 'user') {
      const text = extractTextBlocks(payload.content, 'user');
      if (isInternalOrNoiseUserPrompt(text)) {
        return { isNoiseUser: true, createdAt: ts.iso, hasExplicitTimestamp: ts.explicit };
      }
    }
    return null;
  }

  if (obj.isMeta === true || obj.isSidechain === true) return null;
  const msg =
    obj.message && typeof obj.message === 'object'
      ? (obj.message as Record<string, unknown>)
      : null;
  if (obj.type === 'user' && msg) {
    const cleaned = stripClaudeNoiseTags(extractTextBlocks(msg.content, 'user'));
    if (isInternalOrNoiseUserPrompt(cleaned)) {
      const ts = resolveIsoTime(obj.timestamp);
      return { isNoiseUser: true, createdAt: ts.iso, hasExplicitTimestamp: ts.explicit };
    }
  }
  return null;
}

/**
 * Parses a single JSONL line from a native GUI agent's local transcript into a visible
 * user/assistant chat turn (or `null` for internal tool calls, thinking traces, and noise).
 */
export function parseNativeTranscriptLine(
  client: NativeGuiClientId,
  sessionId: string,
  rawLine: string,
  fallbackIndex: number
): ParsedNativeTurn | null {
  const line = rawLine.trim();
  if (!line.startsWith('{') || !line.endsWith('}')) return null;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (client === 'antigravity') {
    const source = typeof obj.source === 'string' ? obj.source : '';
    const type = typeof obj.type === 'string' ? obj.type : '';
    const status = typeof obj.status === 'string' ? obj.status : '';
    if (status && status !== 'DONE') return null;

    const stepId =
      typeof obj.step_index === 'number' || typeof obj.step_index === 'string'
        ? String(obj.step_index)
        : String(fallbackIndex);
    const ts = resolveIsoTime(obj.created_at);

    if (source === 'USER_EXPLICIT' && type === 'USER_INPUT' && typeof obj.content === 'string') {
      const cleaned = stripAntigravityUserWrapper(obj.content);
      if (isInternalOrNoiseUserPrompt(cleaned)) return null;
      return {
        key: `antigravity:${sessionId}:u:${stepId}`,
        role: 'user',
        body: clampBody(cleaned),
        createdAt: ts.iso,
        hasExplicitTimestamp: ts.explicit,
        sourcePriority: 2,
      };
    }

    if (source === 'MODEL' && type === 'PLANNER_RESPONSE' && typeof obj.content === 'string') {
      const text = obj.content.trim();
      if (!text) return null;
      const model = typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : undefined;
      const rawUsage = normalizeTokenUsage({
        inputTokens: obj.input_tokens,
        outputTokens: obj.output_tokens,
        cachedInputTokens: obj.cache_read_tokens,
      });
      return {
        key: `antigravity:${sessionId}:a:${stepId}`,
        role: 'assistant',
        body: clampBody(text),
        createdAt: ts.iso,
        hasExplicitTimestamp: ts.explicit,
        model,
        ...(hasNonZeroUsage(rawUsage) ? { usage: rawUsage } : {}),
        sourcePriority: 2,
      };
    }

    return null;
  }

  if (client === 'codex') {
    const type = typeof obj.type === 'string' ? obj.type : '';
    const payload =
      obj.payload && typeof obj.payload === 'object'
        ? (obj.payload as Record<string, unknown>)
        : null;
    if (!payload) return null;

    const ts = resolveIsoTime(obj.timestamp);
    const itemId =
      (typeof payload.id === 'string' && payload.id.trim()) ||
      (typeof obj.id === 'string' && obj.id.trim()) ||
      String(fallbackIndex);

    if (type === 'event_msg') {
      const evType = typeof payload.type === 'string' ? payload.type : '';
      if (evType === 'user_message') {
        const text =
          (typeof payload.message === 'string' && payload.message) ||
          (typeof payload.text === 'string' && payload.text) ||
          '';
        if (isInternalOrNoiseUserPrompt(text)) return null;
        return {
          key: `codex:${sessionId}:ev_u:${itemId}`,
          role: 'user',
          body: clampBody(text),
          createdAt: ts.iso,
          hasExplicitTimestamp: ts.explicit,
          sourcePriority: 2,
        };
      }
      if (evType === 'agent_message') {
        const text =
          (typeof payload.message === 'string' && payload.message) ||
          (typeof payload.text === 'string' && payload.text) ||
          '';
        if (!text.trim()) return null;
        return {
          key: `codex:${sessionId}:ev_a:${itemId}`,
          role: 'assistant',
          body: clampBody(text),
          createdAt: ts.iso,
          hasExplicitTimestamp: ts.explicit,
          sourcePriority: 2,
        };
      }
      return null;
    }

    if (type === 'response_item') {
      const pType = typeof payload.type === 'string' ? payload.type : '';
      if (pType && pType !== 'message') return null;
      const role = typeof payload.role === 'string' ? payload.role : '';
      if (role === 'user') {
        const text = extractTextBlocks(payload.content, 'user');
        if (isInternalOrNoiseUserPrompt(text)) return null;
        return {
          key: `codex:${sessionId}:ri_u:${itemId}`,
          role: 'user',
          body: clampBody(text),
          createdAt: ts.iso,
          hasExplicitTimestamp: ts.explicit,
          sourcePriority: 1,
        };
      }
      if (role === 'assistant') {
        const text = extractTextBlocks(payload.content, 'assistant');
        if (!text) return null;
        return {
          key: `codex:${sessionId}:ri_a:${itemId}`,
          role: 'assistant',
          body: clampBody(text),
          createdAt: ts.iso,
          hasExplicitTimestamp: ts.explicit,
          sourcePriority: 1,
        };
      }
    }

    return null;
  }

  // Claude Code / Claude Desktop JSONL (`~/.claude/projects/<slug>/<sessionId>.jsonl`)
  if (obj.isMeta === true || obj.isSidechain === true) return null;
  const type = typeof obj.type === 'string' ? obj.type : '';
  const msg =
    obj.message && typeof obj.message === 'object'
      ? (obj.message as Record<string, unknown>)
      : null;
  if (!msg) return null;

  const ts = resolveIsoTime(obj.timestamp);
  const uuid =
    (typeof obj.uuid === 'string' && obj.uuid.trim()) ||
    (typeof msg.id === 'string' && msg.id.trim() ? `${msg.id.trim()}:${fallbackIndex}` : '') ||
    String(fallbackIndex);

  if (type === 'user') {
    const rawText = extractTextBlocks(msg.content, 'user');
    const cleaned = stripClaudeNoiseTags(rawText);
    if (isInternalOrNoiseUserPrompt(cleaned)) return null;
    return {
      key: `claude:${sessionId}:u:${uuid}`,
      role: 'user',
      body: clampBody(cleaned),
      createdAt: ts.iso,
      hasExplicitTimestamp: ts.explicit,
      sourcePriority: 2,
    };
  }

  if (type === 'assistant') {
    const text = extractTextBlocks(msg.content, 'assistant');
    if (!text) return null;
    const model = typeof msg.model === 'string' && msg.model.trim() ? msg.model.trim() : undefined;
    const uObj =
      msg.usage && typeof msg.usage === 'object' ? (msg.usage as Record<string, unknown>) : null;
    const rawUsage = uObj
      ? normalizeTokenUsage({
          inputTokens: uObj.input_tokens,
          outputTokens: uObj.output_tokens,
          cachedInputTokens: uObj.cache_read_input_tokens,
          cacheWriteTokens: uObj.cache_creation_input_tokens,
        }, 'anthropic')
      : null;
    return {
      key: `claude:${sessionId}:a:${uuid}`,
      role: 'assistant',
      body: clampBody(text),
      createdAt: ts.iso,
      hasExplicitTimestamp: ts.explicit,
      model,
      ...(rawUsage && hasNonZeroUsage(rawUsage) ? { usage: rawUsage } : {}),
      sourcePriority: 2,
    };
  }

  return null;
}

/**
 * Extracts standalone token usage events from native transcripts (e.g. Codex `token_count`
 * or Antigravity/Claude tool-only planner turns without visible assistant text).
 */
export function parseNativeTranscriptUsageEvent(
  client: NativeGuiClientId,
  sessionId: string,
  rawLine: string,
  fallbackIndex: number
): ParsedNativeUsageEvent | null {
  const line = rawLine.trim();
  if (!line.startsWith('{') || !line.endsWith('}')) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (client === 'codex') {
    if (obj.type !== 'event_msg' || !obj.payload || typeof obj.payload !== 'object') return null;
    const payload = obj.payload as Record<string, unknown>;
    if (payload.type !== 'token_count') return null;
    const info =
      payload.info && typeof payload.info === 'object'
        ? (payload.info as Record<string, unknown>)
        : null;
    const last =
      info?.last_token_usage && typeof info.last_token_usage === 'object'
        ? (info.last_token_usage as Record<string, unknown>)
        : null;
    if (!last) return null;
    const usage = normalizeTokenUsage({
      inputTokens: last.input_tokens,
      outputTokens: last.output_tokens,
      cachedInputTokens: last.cached_input_tokens,
      cacheWriteTokens: last.cache_write_input_tokens,
      reasoningTokens: last.reasoning_output_tokens,
      totalTokens: last.total_tokens,
    });
    if (!hasNonZeroUsage(usage)) return null;
    const ts = resolveIsoTime(obj.timestamp);
    return {
      key: `codex:${sessionId}:tok:${ts.iso}:${usage.totalTokens}:${fallbackIndex}`,
      usage,
      createdAt: ts.iso,
      hasExplicitTimestamp: ts.explicit,
    };
  }

  if (client === 'antigravity') {
    if (obj.source !== 'MODEL' || obj.type !== 'PLANNER_RESPONSE') return null;
    if (typeof obj.status === 'string' && obj.status && obj.status !== 'DONE') return null;
    const usage = normalizeTokenUsage({
      inputTokens: obj.input_tokens,
      outputTokens: obj.output_tokens,
      cachedInputTokens: obj.cache_read_tokens,
    });
    if (!hasNonZeroUsage(usage)) return null;
    const stepId =
      typeof obj.step_index === 'number' || typeof obj.step_index === 'string'
        ? String(obj.step_index)
        : String(fallbackIndex);
    const ts = resolveIsoTime(obj.created_at);
    const model = typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : undefined;
    return {
      key: `antigravity:${sessionId}:tok:${stepId}`,
      usage,
      model,
      createdAt: ts.iso,
      hasExplicitTimestamp: ts.explicit,
    };
  }

  if (client === 'claude') {
    if (obj.isMeta === true || obj.isSidechain === true || obj.type !== 'assistant') return null;
    const msg =
      obj.message && typeof obj.message === 'object'
        ? (obj.message as Record<string, unknown>)
        : null;
    const uObj =
      msg?.usage && typeof msg.usage === 'object' ? (msg.usage as Record<string, unknown>) : null;
    if (!uObj) return null;
    const usage = normalizeTokenUsage({
      inputTokens: uObj.input_tokens,
      outputTokens: uObj.output_tokens,
      cachedInputTokens: uObj.cache_read_input_tokens,
      cacheWriteTokens: uObj.cache_creation_input_tokens,
    }, 'anthropic');
    if (!hasNonZeroUsage(usage)) return null;
    const ts = resolveIsoTime(obj.timestamp);
    const uuid =
      (typeof obj.uuid === 'string' && obj.uuid.trim()) ||
      (typeof msg?.id === 'string' && msg.id.trim() ? `${msg.id.trim()}:${fallbackIndex}` : '') ||
      String(fallbackIndex);
    const model = typeof msg?.model === 'string' && msg.model.trim() ? msg.model.trim() : undefined;
    return {
      key: `claude:${sessionId}:tok:${uuid}`,
      usage,
      model,
      createdAt: ts.iso,
      hasExplicitTimestamp: ts.explicit,
    };
  }

  return null;
}

function findFileRecursive(
  dir: string,
  maxDepth: number,
  predicate: (fileName: string, fullPath: string) => boolean
): string | null {
  if (maxDepth < 0 || !fs.existsSync(dir)) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && predicate(entry.name, full)) {
      return full;
    }
  }
  if (maxDepth > 0) {
    // Visit newest-named date directories first (e.g. 2026/12/08 before 2025/01/01)
    const dirs = entries
      .filter((e) => e.isDirectory())
      .sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const entry of dirs) {
      const found = findFileRecursive(path.join(dir, entry.name), maxDepth - 1, predicate);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Passive, read-only lookup for the local JSONL transcript corresponding to `(client, sessionId)`.
 */
export function locateNativeTranscriptPath(
  client: NativeGuiClientId,
  sessionId: string | null | undefined,
  options: LocateTranscriptOptions = {}
): string | null {
  if (!isSafeSessionId(sessionId)) return null;
  const sid = sessionId.trim();
  const homeDir = options.homeDir ?? os.homedir();

  if (client === 'antigravity') {
    const roots = [
      path.join(homeDir, '.gemini', 'antigravity', 'brain', sid, '.system_generated', 'logs'),
      path.join(homeDir, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs'),
    ];
    for (const logsDir of roots) {
      const fullPath = path.join(logsDir, 'transcript_full.jsonl');
      if (fs.existsSync(fullPath)) return fullPath;
      const compactPath = path.join(logsDir, 'transcript.jsonl');
      if (fs.existsSync(compactPath)) return compactPath;
    }
    return null;
  }

  if (client === 'codex') {
    const codexRoot =
      options.codexHome?.trim() ||
      process.env.CODEX_HOME?.trim() ||
      path.join(homeDir, '.codex');
    const sessionsDir = path.join(codexRoot, 'sessions');
    const suffix = `${sid}.jsonl`;
    const direct = findFileRecursive(
      sessionsDir,
      4,
      (name) => name.endsWith(suffix) || name === `${sid}.jsonl`
    );
    if (direct) return direct;

    // Fallback via session scanner metadata match
    const scanned = scanLocalAgentSessions({ homeDir, codexHome: codexRoot, limit: 60 });
    return scanned.find((s) => s.client === 'codex' && s.id === sid)?.sourcePath ?? null;
  }

  // Claude Code / Claude Desktop
  const claudeProjectsDir = path.join(homeDir, '.claude', 'projects');
  const direct = findFileRecursive(
    claudeProjectsDir,
    2,
    (name) => !name.startsWith('agent-') && name === `${sid}.jsonl`
  );
  if (direct) return direct;

  const scanned = scanLocalAgentSessions({ homeDir, limit: 60 });
  return scanned.find((s) => s.client === 'claude' && s.id === sid)?.sourcePath ?? null;
}

function containsUserBinding(file: string, client: 'codex' | 'claude', marker: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, 256 * 1024);
    const buffer = Buffer.alloc(length);
    for (const offset of new Set([0, size - length])) {
      const count = fs.readSync(fd, buffer, 0, length, offset);
      for (const line of buffer.toString('utf8', 0, count).split('\n')) {
        if (!line.includes(marker)) continue;
        try {
          const row = JSON.parse(line);
          const p = row.payload;
          const userText = client === 'claude' && row.type === 'user' && !row.isSidechain
            ? extractTextBlocks(row.message?.content, 'user')
            : client === 'codex' && row.type === 'event_msg' && p?.type === 'user_message'
              ? (p.message ?? p.text)
              : client === 'codex' && row.type === 'response_item' && p?.role === 'user'
                ? extractTextBlocks(p.content, 'user') : null;
          if (typeof userText === 'string' && userText.trimEnd().endsWith(marker)) return true;
        } catch { /* A boundary may fall in the middle of a record. */ }
      }
    }
  } catch { /* A session can disappear during discovery. */ }
  finally { if (fd !== undefined) fs.closeSync(fd); }
  return false;
}

/**
 * Discovers a newly active local transcript opened after `openedAtMs` when the Lead had no
 * `sessionId` bound yet. Antigravity requires an explicit `roomId` mention in the transcript so
 * unrelated conversations are never auto-attached by mistake.
 */
export function discoverNewNativeSession(params: {
  client: NativeGuiClientId;
  workspaceDir: string | null;
  roomId: string;
  openedAtMs: number;
  excludedSessionIds?: Set<string>;
  bindingMarker?: string | null;
  homeDir?: string;
  codexHome?: string;
}): { sessionId: string; transcriptPath: string } | null {
  const homeDir = params.homeDir ?? os.homedir();
  const excluded = params.excludedSessionIds ?? new Set<string>();
  const cutoffMs = params.openedAtMs - 1500;

  if (params.client === 'antigravity') {
    const brainDirs = [
      path.join(homeDir, '.gemini', 'antigravity', 'brain'),
      path.join(homeDir, '.gemini', 'antigravity-cli', 'brain'),
    ];
    const candidates: Array<{ id: string; transcriptPath: string; mtimeMs: number }> = [];
    for (const brainDir of brainDirs) {
      if (!fs.existsSync(brainDir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(brainDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || !isSafeSessionId(entry.name) || excluded.has(entry.name)) {
          continue;
        }
        const logsDir = path.join(brainDir, entry.name, '.system_generated', 'logs');
        const fullPath = path.join(logsDir, 'transcript_full.jsonl');
        const compactPath = path.join(logsDir, 'transcript.jsonl');
        const target = fs.existsSync(fullPath)
          ? fullPath
          : fs.existsSync(compactPath)
            ? compactPath
            : null;
        if (!target) continue;
        try {
          const stat = fs.statSync(target);
          if (stat.mtimeMs >= cutoffMs) {
            candidates.push({ id: entry.name, transcriptPath: target, mtimeMs: stat.mtimeMs });
          }
        } catch {
          // ignore unreadable candidate
        }
      }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const cand of candidates.slice(0, 12)) {
      try {
        const stat = fs.statSync(cand.transcriptPath);
        const readSize = Math.min(stat.size, 256 * 1024);
        const start = Math.max(0, stat.size - readSize);
        const fd = fs.openSync(cand.transcriptPath, 'r');
        try {
          const buf = Buffer.allocUnsafe(readSize);
          const bytes = fs.readSync(fd, buf, 0, readSize, start);
          const tail = buf.subarray(0, bytes).toString('utf8');
          if (tail.includes(params.roomId)) {
            return { sessionId: cand.id, transcriptPath: cand.transcriptPath };
          }
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        // ignore read errors
      }
    }
    return null;
  }

  if (!params.bindingMarker) return null;
  let match: { sessionId: string; transcriptPath: string } | null = null;
  const sessions = scanLocalAgentSessions({
    homeDir,
    codexHome: params.codexHome,
    roomRepoPath: params.workspaceDir,
    limit: 30,
  });

  for (const s of sessions) {
    if (s.client !== params.client) continue;
    if (excluded.has(s.id)) continue;
    if (params.workspaceDir && !s.matchesRoomRepo) continue;
    const updatedMs = Date.parse(s.updatedAt);
    if (!Number.isFinite(updatedMs) || updatedMs < cutoffMs) continue;
    if (!containsUserBinding(s.sourcePath, params.client, params.bindingMarker)) continue;
    if (match) return null;
    match = { sessionId: s.id, transcriptPath: s.sourcePath };
  }

  return match;
}

/**
 * Incrementally reads complete newline-terminated UTF-8 JSONL lines starting from `byteOffset`.
 * Leaves any trailing partial line unread so concurrent writers never split UTF-8 or JSON.
 */
export function readIncrementalJsonlLines(
  filePath: string,
  byteOffset: number
): { lines: string[]; nextByteOffset: number; reset: boolean } {
  if (!fs.existsSync(filePath)) {
    return { lines: [], nextByteOffset: byteOffset, reset: false };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { lines: [], nextByteOffset: byteOffset, reset: false };
  }

  let start = Math.max(0, byteOffset);
  let reset = false;
  if (stat.size < start) {
    // File was truncated or rotated
    start = 0;
    reset = true;
  }
  if (stat.size === start) {
    return { lines: [], nextByteOffset: start, reset };
  }

  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const previousByte = Buffer.alloc(1);
    const continuingOversize = start > 0 && fs.readSync(fd, previousByte, 0, 1, start - 1) === 1 && previousByte[0] !== 0x0a;
    const parts: Buffer[] = [];
    let position = start;
    let discard = continuingOversize;
    // Cap per-poll memory & work at 2 MB even for oversized image-bearing records.
    const maxRecordBytes = MAX_INCREMENTAL_RECORD_BYTES;
    while (position < stat.size && position - start < maxRecordBytes) {
      const chunk = Buffer.allocUnsafe(Math.min(stat.size - position, MAX_READ_CHUNK_BYTES));
      const count = fs.readSync(fd, chunk, 0, chunk.length, position);
      if (!count) break;
      const bytes = chunk.subarray(0, count);
      position += count;
      let from = 0;
      if (discard) {
        const end = bytes.indexOf(0x0a);
        if (end < 0) continue;
        from = end + 1;
        discard = false;
        start = position - count + from;
      }
      const end = bytes.lastIndexOf(0x0a);
      if (end >= from) {
        parts.push(bytes.subarray(from, end));
        const lines = Buffer.concat(parts).toString('utf8').split('\n').map(line => line.replace(/\r$/, '')).filter(line => line.trim());
        return { lines, nextByteOffset: position - count + end + 1, reset };
      }
      parts.push(bytes.subarray(from));
    }
    // Once the cap is reached, advance through this one record until its newline.
    // For smaller unfinished records retain the start so UTF-8 split across writes remains intact.
    return { lines: [], nextByteOffset: discard || position - start >= maxRecordBytes ? position : start, reset };
  } catch {
    return { lines: [], nextByteOffset: start, reset };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
