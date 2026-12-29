import fs from 'node:fs';
import type { AgentProfile, NativeAttentionKind } from '../../shared/types';

export interface NativeQuestionPreview {
  prompt: string | null;
  options: string[];
}

export interface PendingTranscriptAttention {
  kind: NativeAttentionKind;
  toolName: string;
  prompt: string | null;
  options: string[];
  startedAtMs: number;
  isUkihashiCli: boolean;
  isFastTool: boolean;
}

const QUESTION_TOOL_RE =
  /(?:^|[:./_-])(ask_question|askuserquestion|ask_user_question|request_user_input|ask_followup_question|notify_user)$/i;

const UKIHASHI_ASK_USER_RE = /(?:^|[:./_-])ukihashi_ask_user$/i;

const SHELL_TOOL_RE =
  /(?:^|[:./_-])(run_command|bash|shell|execute_command|exec_command|run_shell_command|terminal)$/i;

const WRITE_EDIT_TOOL_RE =
  /(?:^|[:./_-])(write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content|delete_file|write|edit|notebookedit|apply_patch|create_file|patch_file)$/i;

/**
 * Local filesystem read/search tools normally complete in <200ms, so if one stays pending
 * past the fast threshold it is almost certainly paused on a path-access permission dialog
 * (e.g. Antigravity's "Allow read access to this path?" when reading `.ukihashi/worktrees/...`
 * or paths outside the active workspace).
 */
const FILE_READ_TOOL_RE =
  /(?:^|[:./_-])(read_file|view_file|view_file_outline|view_code_item|read|glob|grep|grep_search|find_by_name|list_dir|ls)$/i;

const NETWORK_READ_TOOL_RE = /(?:^|[:./_-])(read_url_content|fetch_url|web_fetch)$/i;

const MCP_CALL_TOOL_RE = /(?:^|[:./_-])(call_mcp_tool|mcp__.*)$/i;

const INTERNAL_NON_GATED_TOOL_RE =
  /(?:^|[:./_-])(update_focus|update_steps|manage_task|list_resources|read_resource|todo_write|todowrite|search_web)$/i;

function asString(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function stripWrappedQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    try {
      if (trimmed.startsWith('"')) {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === 'string') return parsed.trim();
      }
    } catch {
      // fall back to simple strip
    }
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function tryParseMaybeJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed) return val;
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return stripWrappedQuotes(trimmed);
    }
  }
  return trimmed;
}

export function isNativeQuestionToolName(toolName: string | null | undefined): boolean {
  if (!toolName || !toolName.trim()) return false;
  const t = toolName.trim();
  if (UKIHASHI_ASK_USER_RE.test(t)) return false;
  return QUESTION_TOOL_RE.test(t);
}

export function isShellToolName(toolName: string | null | undefined): boolean {
  if (!toolName || !toolName.trim()) return false;
  return SHELL_TOOL_RE.test(toolName.trim());
}

export function isFastPermissionToolName(toolName: string | null | undefined): boolean {
  if (!toolName || !toolName.trim()) return false;
  const t = toolName.trim();
  return WRITE_EDIT_TOOL_RE.test(t) || FILE_READ_TOOL_RE.test(t);
}

export function isPermissionGatedToolName(toolName: string | null | undefined): boolean {
  if (!toolName || !toolName.trim()) return false;
  const t = toolName.trim();
  if (INTERNAL_NON_GATED_TOOL_RE.test(t)) return false;
  if (isNativeQuestionToolName(t)) return false;
  return (
    SHELL_TOOL_RE.test(t) ||
    WRITE_EDIT_TOOL_RE.test(t) ||
    FILE_READ_TOOL_RE.test(t) ||
    NETWORK_READ_TOOL_RE.test(t) ||
    MCP_CALL_TOOL_RE.test(t)
  );
}

function clampText(text: string, maxLen = 120): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1)}…`;
}

function clampPathTail(rawPath: string, maxLen = 120): string {
  const singleLine = rawPath.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `…${singleLine.slice(-(maxLen - 1))}`;
}

export function extractNativeQuestionPreview(rawArgs: unknown): NativeQuestionPreview {
  const parsed = tryParseMaybeJson(rawArgs);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { prompt: null, options: [] };
  }
  const args = parsed as Record<string, unknown>;
  const options: string[] = [];
  let prompt: string | null = null;

  const rawQuestions = tryParseMaybeJson(args.questions ?? args.Questions);
  if (Array.isArray(rawQuestions) && rawQuestions.length > 0) {
    const first = tryParseMaybeJson(rawQuestions[0]);
    if (first && typeof first === 'object' && !Array.isArray(first)) {
      const qObj = first as Record<string, unknown>;
      const qText = asString(qObj.question) || asString(qObj.prompt) || asString(qObj.header);
      if (qText) prompt = clampText(stripWrappedQuotes(qText), 140);
      const opts = tryParseMaybeJson(qObj.options);
      if (Array.isArray(opts)) {
        for (const opt of opts.slice(0, 4)) {
          if (typeof opt === 'string' && opt.trim()) {
            options.push(clampText(stripWrappedQuotes(opt), 42));
          } else if (opt && typeof opt === 'object' && !Array.isArray(opt)) {
            const label =
              asString((opt as Record<string, unknown>).label) ||
              asString((opt as Record<string, unknown>).title) ||
              asString((opt as Record<string, unknown>).text);
            if (label) options.push(clampText(stripWrappedQuotes(label), 42));
          }
        }
      }
    }
  }

  if (!prompt) {
    const direct =
      asString(args.question) ||
      asString(args.Question) ||
      asString(args.Message) ||
      asString(args.message) ||
      asString(args.prompt) ||
      asString(args.Prompt);
    if (direct) prompt = clampText(stripWrappedQuotes(direct), 140);
  }

  if (options.length === 0) {
    const directOpts = tryParseMaybeJson(args.options ?? args.Options);
    if (Array.isArray(directOpts)) {
      for (const opt of directOpts.slice(0, 4)) {
        if (typeof opt === 'string' && opt.trim()) {
          options.push(clampText(stripWrappedQuotes(opt), 42));
        } else if (opt && typeof opt === 'object' && !Array.isArray(opt)) {
          const label = asString((opt as Record<string, unknown>).label);
          if (label) options.push(clampText(stripWrappedQuotes(label), 42));
        }
      }
    }
  }

  return { prompt, options };
}

export function extractToolActionSummary(
  toolName: string | null | undefined,
  rawArgs: unknown
): string | null {
  const parsed = tryParseMaybeJson(rawArgs);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return toolName ? toolName.trim() : null;
  }
  const args = parsed as Record<string, unknown>;
  const cmdRaw =
    asString(args.CommandLine) ||
    asString(args.command) ||
    asString(args.cmd) ||
    asString(args.Command);
  if (cmdRaw) {
    return clampText(stripWrappedQuotes(cmdRaw), 100);
  }
  const pathRaw =
    asString(args.Path) ||
    asString(args.TargetFile) ||
    asString(args.file_path) ||
    asString(args.filePath) ||
    asString(args.path);
  if (pathRaw) {
    return clampPathTail(stripWrappedQuotes(pathRaw), 120);
  }
  const mcpTool = asString(args.ToolName) || asString(args.toolName);
  if (mcpTool) {
    return clampText(stripWrappedQuotes(mcpTool), 80);
  }
  const summaryRaw = asString(args.toolSummary) || asString(args.description);
  if (summaryRaw) {
    return clampText(stripWrappedQuotes(summaryRaw), 100);
  }
  return toolName ? toolName.trim() : null;
}

export function resolveNativeAppNameForAgent(
  agent: Pick<AgentProfile, 'name' | 'provider' | 'command'> | null | undefined,
  sourceHint?: string | null
): string | null {
  const haystack = `${sourceHint || ''} ${agent?.name || ''} ${agent?.provider || ''} ${agent?.command || ''}`.toLowerCase();
  if (haystack.includes('antigravity') || /\bagy\b/.test(haystack)) return 'Antigravity';
  if (haystack.includes('deepseek') || /\bdsh\b/.test(haystack)) return 'DeepSeek Harness';
  if (haystack.includes('codex')) return 'Codex';
  if (haystack.includes('claude')) return 'Claude';
  if (haystack.includes('cursor')) return 'Cursor';
  if (haystack.includes('qoder')) return 'Qoder';
  if (haystack.includes('trae')) return 'TRAE';
  if (haystack.includes('windsurf')) return 'Windsurf';
  return null;
}

interface TranscriptInspectCacheEntry {
  mtimeMs: number;
  size: number;
  parsed: PendingTranscriptAttention | null;
}

const TRANSCRIPT_CACHE_MAX_ENTRIES = 32;
const transcriptInspectCache = new Map<string, TranscriptInspectCacheEntry>();

export function clearTranscriptAttentionCache(): void {
  transcriptInspectCache.clear();
}

function cacheTranscriptInspection(
  transcriptPath: string,
  entry: TranscriptInspectCacheEntry
): void {
  transcriptInspectCache.delete(transcriptPath);
  transcriptInspectCache.set(transcriptPath, entry);
  while (transcriptInspectCache.size > TRANSCRIPT_CACHE_MAX_ENTRIES) {
    const oldest = transcriptInspectCache.keys().next().value;
    if (oldest === undefined) break;
    transcriptInspectCache.delete(oldest);
  }
}

function clonePendingAttention(
  parsed: PendingTranscriptAttention | null
): PendingTranscriptAttention | null {
  if (!parsed) return null;
  return { ...parsed, options: [...parsed.options] };
}

function parseAntigravityTranscriptTail(
  tail: string,
  fallbackMtimeMs: number
): PendingTranscriptAttention | null {
  const lines = tail
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') && l.endsWith('}'));
  if (lines.length === 0) return null;

  // Walk backward from the latest entry, counting completed `GENERIC` tool results
  // after the last `PLANNER_RESPONSE` so parallel tool batches (where 1 tool finished
  // while another is still blocked on a permission dialog) are detected accurately.
  let completedGenericDoneCount = 0;
  const doneGenericContents: string[] = [];
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 24); i -= 1) {
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(lines[i]) as Record<string, unknown>;
    } catch {
      continue;
    }
    const source = typeof obj.source === 'string' ? obj.source : '';
    const type = typeof obj.type === 'string' ? obj.type : '';
    const status = typeof obj.status === 'string' ? obj.status : '';

    if (type === 'USER_INPUT' || type === 'ERROR_MESSAGE') {
      return null;
    }
    if (type === 'GENERIC') {
      if (status === 'DONE') {
        completedGenericDoneCount += 1;
        if (typeof obj.content === 'string' && obj.content.trim()) {
          doneGenericContents.push(obj.content.slice(0, 600));
        }
      }
      continue;
    }

    if (source === 'MODEL' && type === 'PLANNER_RESPONSE') {
      const toolCalls = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
      if (toolCalls.length === 0) return null;
      if (completedGenericDoneCount >= toolCalls.length) return null;

      const parsedTs =
        typeof obj.created_at === 'string' && obj.created_at.trim()
          ? Date.parse(obj.created_at)
          : Number.NaN;
      const startedAtMs = Number.isFinite(parsedTs) ? parsedTs : fallbackMtimeMs;

      // Priority 1: Native user question tool (`ask_question`, etc.)
      for (const tc of toolCalls) {
        if (!tc || typeof tc !== 'object') continue;
        const call = tc as Record<string, unknown>;
        const name = asString(call.name);
        if (isNativeQuestionToolName(name)) {
          const preview = extractNativeQuestionPreview(call.args);
          return {
            kind: 'question',
            toolName: name!,
            prompt: preview.prompt,
            options: preview.options,
            startedAtMs,
            isUkihashiCli: false,
            isFastTool: true,
          };
        }
      }

      // Priority 2: Permission-gated tool (shell command / file read / file edit / MCP call)
      const candidates: PendingTranscriptAttention[] = [];
      for (const tc of toolCalls) {
        if (!tc || typeof tc !== 'object') continue;
        const call = tc as Record<string, unknown>;
        const name = asString(call.name);
        if (!isPermissionGatedToolName(name)) continue;
        const summary = extractToolActionSummary(name, call.args);
        const isUkihashiCli = Boolean(summary && summary.includes('ukihashi-cli.cjs'));
        candidates.push({
          kind: 'permission',
          toolName: name!,
          prompt: summary,
          options: [],
          startedAtMs,
          isUkihashiCli,
          isFastTool: isUkihashiCli || isFastPermissionToolName(name),
        });
      }
      if (candidates.length === 0) return null;
      if (candidates.length === 1) return candidates[0];

      // For parallel batches where some tools already finished, prefer a candidate whose
      // path/summary was not already echoed in a completed GENERIC result (or points to a dot-dir like `.ukihashi`).
      const unmatched = candidates.filter(
        (c) =>
          !c.prompt ||
          !doneGenericContents.some((content) => content.includes(c.prompt!))
      );
      const pool = unmatched.length > 0 ? unmatched : candidates;
      const dotDirMatch = pool.find((c) => Boolean(c.prompt && /\/\.[^/\s]+/.test(c.prompt)));
      return dotDirMatch ?? pool[0];
    }
  }

  return null;
}

/**
 * Passive, read-only tail check on an Antigravity `transcript.jsonl` / `transcript_full.jsonl`
 * to detect an unanswered native `ask_question` or stalled permission-gated tool call even when
 * lifecycle hooks are not installed. Uses an `(mtimeMs, size)` cache so unchanged transcripts
 * avoid repeated 256 KB buffer allocations on every poll tick.
 */
export function inspectAntigravityTranscriptPendingTool(
  transcriptPath: string,
  options?: { nowMs?: number; maxStaleMs?: number }
): PendingTranscriptAttention | null {
  if (!transcriptPath) return null;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    transcriptInspectCache.delete(transcriptPath);
    return null;
  }
  if (stat.size <= 0) return null;

  const nowMs = options?.nowMs ?? Date.now();
  const maxStaleMs = options?.maxStaleMs ?? 15 * 60_000;
  if (nowMs - stat.mtimeMs > maxStaleMs) return null;

  const cached = transcriptInspectCache.get(transcriptPath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    if (!cached.parsed || nowMs - cached.parsed.startedAtMs > maxStaleMs) return null;
    return clonePendingAttention(cached.parsed);
  }

  const readSize = Math.min(stat.size, 256 * 1024);
  const start = Math.max(0, stat.size - readSize);
  let tail = '';
  let fd: number | null = null;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.allocUnsafe(readSize);
    const bytes = fs.readSync(fd, buf, 0, readSize, start);
    tail = buf.subarray(0, bytes).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }

  const parsed = parseAntigravityTranscriptTail(tail, stat.mtimeMs);
  cacheTranscriptInspection(transcriptPath, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    parsed,
  });
  if (!parsed || nowMs - parsed.startedAtMs > maxStaleMs) return null;
  return clonePendingAttention(parsed);
}

export async function inspectAntigravityTranscriptPendingToolAsync(
  transcriptPath: string,
  options?: { nowMs?: number; maxStaleMs?: number }
): Promise<PendingTranscriptAttention | null> {
  if (!transcriptPath) return null;
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(transcriptPath);
  } catch {
    transcriptInspectCache.delete(transcriptPath);
    return null;
  }
  if (stat.size <= 0) return null;

  const nowMs = options?.nowMs ?? Date.now();
  const maxStaleMs = options?.maxStaleMs ?? 15 * 60_000;
  if (nowMs - stat.mtimeMs > maxStaleMs) return null;

  const cached = transcriptInspectCache.get(transcriptPath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    if (!cached.parsed || nowMs - cached.parsed.startedAtMs > maxStaleMs) return null;
    return clonePendingAttention(cached.parsed);
  }

  const readSize = Math.min(stat.size, 256 * 1024);
  const start = Math.max(0, stat.size - readSize);
  let tail = '';
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(transcriptPath, 'r');
    const buf = Buffer.allocUnsafe(readSize);
    const { bytesRead } = await fh.read(buf, 0, readSize, start);
    tail = buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fh !== null) {
      await fh.close().catch(() => {});
    }
  }

  const parsed = parseAntigravityTranscriptTail(tail, stat.mtimeMs);
  cacheTranscriptInspection(transcriptPath, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    parsed,
  });
  if (!parsed || nowMs - parsed.startedAtMs > maxStaleMs) return null;
  return clonePendingAttention(parsed);
}
