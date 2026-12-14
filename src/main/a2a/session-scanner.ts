import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalAgentSession } from '../../shared/types';

export interface ScanLocalSessionsOptions {
  homeDir?: string;
  codexHome?: string;
  roomRepoPath?: string | null;
  limit?: number;
}

interface FileCandidate {
  filePath: string;
  mtimeMs: number;
}

const HEAD_READ_BYTES = 32 * 1024;
const MAX_CANDIDATES_PER_CLIENT = 40;

function readFileHead(filePath: string, maxBytes = HEAD_READ_BYTES): string {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(maxBytes);
    const bytesRead = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function normalizePathForCompare(p: string | null | undefined): string | null {
  if (!p || !p.trim()) return null;
  const trimmed = p.trim();
  try {
    return fs.realpathSync(trimmed).replace(/[/\\]+$/, '');
  } catch {
    return path.resolve(trimmed).replace(/[/\\]+$/, '');
  }
}

function pathsMatchProject(cwd: string | null, roomRepo: string | null): boolean {
  if (!cwd || !roomRepo) return false;
  if (cwd === roomRepo) return true;
  return cwd.startsWith(`${roomRepo}${path.sep}`) || roomRepo.startsWith(`${cwd}${path.sep}`);
}

function cleanSnippet(raw: string): string {
  const stripped = raw
    .replace(/<(?:environment_context|local-command-[^>]*|command-[^>]*|system-reminder)[^>]*>[\s\S]*?<\/[^>]+>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  return stripped.length > 76 ? `${stripped.slice(0, 75)}…` : stripped;
}

function isNoisePrompt(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (t.startsWith('# AGENTS.md') || t.startsWith('<environment_context')) return true;
  if (t.startsWith('Caveat: The messages below were generated')) return true;
  return false;
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'tool_result' || b.type === 'tool_use') continue;
      if (typeof b.text === 'string' && b.text.trim()) {
        parts.push(b.text);
      } else if (typeof b.input_text === 'string' && b.input_text.trim()) {
        parts.push(b.input_text);
      }
    }
    return parts.join(' ');
  }
  return '';
}

function collectJsonlFiles(dir: string, maxDepth: number, out: FileCandidate[]): void {
  if (maxDepth < 0 || !fs.existsSync(dir)) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (maxDepth > 0) {
        collectJsonlFiles(full, maxDepth - 1, out);
      }
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      try {
        const stat = fs.statSync(full);
        out.push({ filePath: full, mtimeMs: stat.mtimeMs });
      } catch {
        // ignore unreadable file
      }
    }
  }
}

function loadCodexIndexNames(codexRoot: string): Map<string, string> {
  const map = new Map<string, string>();
  const indexPath = path.join(codexRoot, 'session_index.jsonl');
  if (!fs.existsSync(indexPath)) return map;
  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        const id =
          (typeof obj.id === 'string' && obj.id.trim()) ||
          (typeof obj.thread_id === 'string' && obj.thread_id.trim()) ||
          (typeof obj.session_id === 'string' && obj.session_id.trim()) ||
          '';
        const name =
          (typeof obj.thread_name === 'string' && obj.thread_name.trim()) ||
          (typeof obj.title === 'string' && obj.title.trim()) ||
          '';
        if (id && name) {
          map.set(id, name);
        }
      } catch {
        // ignore malformed index line
      }
    }
  } catch {
    // ignore unreadable index
  }
  return map;
}

function parseCodexSessionFile(
  filePath: string,
  mtimeMs: number,
  indexNames: Map<string, string>,
  normRepo: string | null
): LocalAgentSession | null {
  const head = readFileHead(filePath);
  if (!head) return null;
  const lines = head.split('\n');

  let sessionId = '';
  let cwd: string | null = null;
  let gitBranch: string | null = null;
  let timestamp = new Date(mtimeMs).toISOString();
  let title = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('{')) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    const type = typeof obj.type === 'string' ? obj.type : '';
    const payload =
      obj.payload && typeof obj.payload === 'object'
        ? (obj.payload as Record<string, unknown>)
        : null;

    if (type === 'session_meta' && payload) {
      sessionId =
        (typeof payload.id === 'string' && payload.id.trim()) ||
        (typeof payload.session_id === 'string' && payload.session_id.trim()) ||
        (typeof payload.thread_id === 'string' && payload.thread_id.trim()) ||
        sessionId;
      if (typeof payload.cwd === 'string' && payload.cwd.trim()) {
        cwd = payload.cwd.trim();
      }
      if (payload.git && typeof payload.git === 'object') {
        const g = payload.git as Record<string, unknown>;
        if (typeof g.branch === 'string' && g.branch.trim()) {
          gitBranch = g.branch.trim();
        }
      }
      if (typeof obj.timestamp === 'string' && obj.timestamp.trim()) {
        timestamp = obj.timestamp.trim();
      }
      continue;
    }

    if (!title && type === 'event_msg' && payload && payload.type === 'user_message') {
      const text =
        (typeof payload.message === 'string' && payload.message) ||
        (typeof payload.text === 'string' && payload.text) ||
        '';
      if (!isNoisePrompt(text)) {
        title = cleanSnippet(text);
      }
    } else if (!title && type === 'response_item' && payload && payload.role === 'user') {
      const text = extractTextFromContent(payload.content);
      if (!isNoisePrompt(text)) {
        title = cleanSnippet(text);
      }
    }

    if (sessionId && title) break;
  }

  if (!sessionId) {
    // Fallback: extract UUID from rollout-<timestamp>-<uuid>.jsonl
    const base = path.basename(filePath, '.jsonl');
    const uuidMatch = base.match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
    );
    if (uuidMatch) {
      sessionId = uuidMatch[1];
    }
  }
  if (!sessionId) return null;

  const indexedTitle = indexNames.get(sessionId);
  const finalTitle =
    cleanSnippet(indexedTitle || '') ||
    title ||
    (cwd ? `${path.basename(cwd)} 会话` : `Codex ${sessionId.slice(0, 8)}`);

  const normCwd = normalizePathForCompare(cwd);
  return {
    id: sessionId,
    client: 'codex',
    provider: 'codex_app_server',
    title: finalTitle,
    cwd,
    gitBranch,
    updatedAt: new Date(mtimeMs).toISOString() || timestamp,
    matchesRoomRepo: pathsMatchProject(normCwd, normRepo),
    sourcePath: filePath,
  };
}

function parseClaudeSessionFile(
  filePath: string,
  mtimeMs: number,
  normRepo: string | null
): LocalAgentSession | null {
  const baseName = path.basename(filePath, '.jsonl');
  // Skip Claude internal subagent transcripts (agent-*.jsonl)
  if (baseName.startsWith('agent-')) return null;

  const head = readFileHead(filePath);
  if (!head) return null;
  const lines = head.split('\n');

  let sessionId = baseName;
  let cwd: string | null = null;
  let gitBranch: string | null = null;
  let customTitle = '';
  let firstUserPrompt = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('{')) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (typeof obj.sessionId === 'string' && obj.sessionId.trim()) {
      sessionId = obj.sessionId.trim();
    }
    if (!cwd && typeof obj.cwd === 'string' && obj.cwd.trim()) {
      cwd = obj.cwd.trim();
    }
    if (!gitBranch && typeof obj.gitBranch === 'string' && obj.gitBranch.trim()) {
      gitBranch = obj.gitBranch.trim();
    }

    const type = typeof obj.type === 'string' ? obj.type : '';
    if (type === 'custom-title' && typeof obj.customTitle === 'string' && obj.customTitle.trim()) {
      customTitle = obj.customTitle.trim();
    } else if (!firstUserPrompt && type === 'user' && !obj.isMeta) {
      const msg =
        obj.message && typeof obj.message === 'object'
          ? (obj.message as Record<string, unknown>)
          : null;
      const rawText = extractTextFromContent(msg?.content);
      if (!isNoisePrompt(rawText)) {
        firstUserPrompt = cleanSnippet(rawText);
      }
    }

    if (cwd && (customTitle || firstUserPrompt)) break;
  }

  if (!sessionId) return null;
  const finalTitle =
    cleanSnippet(customTitle) ||
    firstUserPrompt ||
    (cwd ? `${path.basename(cwd)} 会话` : `Claude ${sessionId.slice(0, 8)}`);

  const normCwd = normalizePathForCompare(cwd);
  return {
    id: sessionId,
    client: 'claude',
    provider: 'claude_cli',
    title: finalTitle,
    cwd,
    gitBranch,
    updatedAt: new Date(mtimeMs).toISOString(),
    matchesRoomRepo: pathsMatchProject(normCwd, normRepo),
    sourcePath: filePath,
  };
}

/**
 * Scans local Codex (`~/.codex/sessions`) and Claude Code (`~/.claude/projects`) session transcripts
 * so users can attach an existing local conversation directly into a Ukihashi room with 1 click
 * instead of manually copying/pasting join prompts into external windows.
 */
export function scanLocalAgentSessions(options: ScanLocalSessionsOptions = {}): LocalAgentSession[] {
  const homeDir = options.homeDir ?? os.homedir();
  const codexRoot =
    options.codexHome?.trim() ||
    process.env.CODEX_HOME?.trim() ||
    path.join(homeDir, '.codex');
  const claudeProjectsDir = path.join(homeDir, '.claude', 'projects');
  const normRepo = normalizePathForCompare(options.roomRepoPath);
  const limit = Math.min(Math.max(options.limit ?? 24, 1), 100);

  const results: LocalAgentSession[] = [];
  const seen = new Set<string>();

  // 1. Scan Codex rollout JSONL sessions
  const codexSessionsDir = path.join(codexRoot, 'sessions');
  const codexCandidates: FileCandidate[] = [];
  collectJsonlFiles(codexSessionsDir, 4, codexCandidates);
  codexCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const codexIndexNames = codexCandidates.length > 0 ? loadCodexIndexNames(codexRoot) : new Map<string, string>();
  for (const cand of codexCandidates.slice(0, MAX_CANDIDATES_PER_CLIENT)) {
    const parsed = parseCodexSessionFile(cand.filePath, cand.mtimeMs, codexIndexNames, normRepo);
    if (!parsed) continue;
    const key = `codex:${parsed.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }

  // 2. Scan Claude Code project JSONL sessions
  const claudeCandidates: FileCandidate[] = [];
  collectJsonlFiles(claudeProjectsDir, 2, claudeCandidates);
  claudeCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const cand of claudeCandidates.slice(0, MAX_CANDIDATES_PER_CLIENT)) {
    const parsed = parseClaudeSessionFile(cand.filePath, cand.mtimeMs, normRepo);
    if (!parsed) continue;
    const key = `claude:${parsed.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }

  // Prioritize sessions belonging to the current room's bound repo, then newest first
  results.sort((a, b) => {
    if (a.matchesRoomRepo !== b.matchesRoomRepo) {
      return a.matchesRoomRepo ? -1 : 1;
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return results.slice(0, limit);
}

// Read the most recent saved turn without resuming or waking the conversation.
export async function savedCodexSandbox(sessionId: string, codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  if (!/^[a-zA-Z0-9-]+$/.test(sessionId)) return null;
  const root = path.join(codexHome, 'sessions');
  const entries = await fs.promises.readdir(root, { recursive: true, withFileTypes: true });
  const entry = entries.find(e => e.isFile() && e.name.endsWith('-' + sessionId + '.jsonl'));
  if (!entry) return null;
  const handle = await fs.promises.open(path.join(entry.parentPath, entry.name), 'r');
  try {
    // Read backwards so a long conversation usually costs only one block.
    const buf = Buffer.alloc(64 * 1024);
    let suffix = '';
    let end = (await handle.stat()).size;
    while (end > 0) {
      const start = Math.max(0, end - buf.length);
      const { bytesRead } = await handle.read(buf, 0, end - start, start);
      const lines = (buf.toString('latin1', 0, bytesRead) + suffix).split('\n');
      suffix = start ? lines.shift()!.slice(0, 65536) : '';
      for (const line of lines.reverse()) {
        if (!line.includes('"turn_context"')) continue;
        try {
          const event = JSON.parse(line);
          if (event?.type !== 'turn_context') continue;
          const mode = event.payload?.sandbox_policy?.type;
          return mode === 'read-only' || mode === 'workspace-write' || mode === 'danger-full-access' ? mode as import('../../shared/native-access').NativeAccess : null;
        } catch { /* Ignore a partial trailing record. */ }
      }
      end = start;
    }
    return null;
  } finally {
    await handle.close();
  }
}
