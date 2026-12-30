import { summarize, type TurnRecord } from '../turn-changes';
import { nativeOptions, type NativeAccess } from '../../shared/native-access';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildRoomScratchPath } from '../scratch';
import { normalizeLanguagePreference } from '../../shared/i18n';
import { getProjectDisplayName, normalizeProjectPath } from '../../shared/project-dir';
import { addTokenUsage, emptyTokenUsage, normalizeTokenUsage } from '../../shared/usage';
import {
  openSqliteBackend,
  type OpenSqliteOptions,
  type SqliteBackend,
  type SqliteEngine,
} from './sqlite-backend';
import type {
  AgentProfile,
  AgentProvider,
  AgentRole,
  AgentStatus,
  AppSettings,
  ApprovalOutputResult,
  ApprovalRequest,
  ApprovalStatus,
  AuthorType,
  CollaborationMode,
  ConsultAgentResult,
  ConsultJobRecord,
  CoordinatorWorkerMode,
  DeliverablePayload,
  ListMessagesPageOptions,
  MemberUsageSummary,
  Message,
  MessageContextResult,
  MessageSearchHit,
  MessagesPageResult,
  PeerStrategy,
  PolicyConfig,
  ProjectHistorySnapshot,
  ProjectHistoryTaskEntry,
  RiskLevel,
  Room,
  RoomStatus,
  RoomUsageSummary,
  TaskHistoryDeliverable,
  TaskHistoryRelatedMessage,
  TaskItem,
  TaskStatus,
  TaskUsageSummary,
  UsageRecord,
  UsageSource,
  WorktreeRecord,
  WorktreeStatus,
} from '../../shared/types';

// Include legacy text-form markers as well as Unicode emoji sequences.
const SYSTEM_MESSAGE_EMOJI = new RegExp(
  String.raw`^(?:\p{RGI_Emoji}|[⏸⚠])+[ \t]*|\p{RGI_Emoji}|[⏸⚠]`,
  'gvm'
);

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  language: 'system',
  fontSize: 'default',
  sendShortcut: 'enter',
  notifyOnHighRiskApproval: true,
  notifyOnPause: true,
  keepAwakeWhileWorking: true,
  notifyOnStall: true,
  defaultMode: 'peer',
  defaultPeerStrategy: 'mention',
  defaultMaxAutoTurns: 12,
  defaultMergeStrategy: 'squash',
  autoCreateWorktrees: true,
  localBridgePort: 18761,
  cliOverrides: {
    codex: '',
    agy: '',
    claude: '',
    gemini: '',
    deepseek: '',
  },
  providerBinaryOverrides: {},
  providerPreferences: {},
  customProviders: [],
  apiDefaults: {
    openaiApiKey: '',
    openaiBaseUrl: 'https://api.openai.com/v1',
    openaiModel: 'gpt-4.1',
    geminiApiKey: '',
    geminiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    geminiModel: 'gemini-2.5-pro',
  },
  apiProviders: {},
  remoteBridge: {
    enabled: false,
    token: '',
    allowRemoteExec: false,
    publicUrl: '',
  },
  orchestration: {
    maxKeepaliveRenewals: 4,
    maxKeepaliveWaitSec: 1200,
    notifyOnWorkerDisconnect: true,
    maxDelegationDepth: 2,
    autoCloseCompletedWorkers: true,
    workerAutoCloseMinutes: 2,
    allowCoordinatorApprove: false,
    mirrorNativeLeadTranscript: true,
  },
};

export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  autoApproveLow: true,
  autoApproveMedium: false,
  enforceWorktreeBoundary: true,
  safeCommandPrefixes: [
    'git status',
    'git diff',
    'git log',
    'git branch',
    'git show',
    'ls',
    'pwd',
    'cat',
    'head',
    'tail',
    'rg',
    'grep',
    'find',
    'wc',
    'which',
    'echo',
    'node -v',
    'python3 --version',
  ],
  blockedPatterns: [],
  commandTimeoutMs: 60_000,
  approvalTimeoutMs: 10 * 60_000,
};

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function buildSearchSnippet(body: string, query: string, maxLen = 160): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  const idx = flat.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return `${flat.slice(0, maxLen - 1)}…`;
  const lead = Math.max(0, idx - Math.floor(maxLen / 3));
  const slice = flat.slice(lead, lead + maxLen);
  const prefix = lead > 0 ? '…' : '';
  const suffix = lead + maxLen < flat.length ? '…' : '';
  return `${prefix}${slice}${suffix}`;
}

export interface CreateRoomInput {
  name: string;
  description?: string;
  repoPath?: string | null;
  scratchPath?: string | null;
  baseBranch?: string;
  autoWorktree?: boolean;
  mode?: CollaborationMode;
  coordinatorWorkerMode?: CoordinatorWorkerMode;
  peerStrategy?: PeerStrategy;
  maxAutoTurns?: number;
}

export interface CreateAgentInput {
  roomId: string;
  name: string;
  role?: AgentRole;
  provider: AgentProvider;
  command?: string;
  args?: string[];
  model?: string;
  effort?: string;
  apiKey?: string;
  baseUrl?: string;
  systemPrompt?: string;
  color?: string;
  sessionId?: string | null;
  isRemote?: boolean;
  existingSession?: boolean;
}

export interface CreateMessageInput {
  roomId: string;
  author: string;
  authorType: AuthorType;
  body: string;
  replyTo?: number | null;
  mentions?: string[];
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export interface CreateApprovalInput {
  roomId: string;
  agentId: string | null;
  agentName: string;
  worktreeId?: string | null;
  command: string;
  cwd: string;
  actionType: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  status?: ApprovalStatus;
}

export interface CreateWorktreeRecordInput {
  roomId: string;
  agentId?: string | null;
  taskId?: string | null;
  label?: string;
  baseBranch: string;
  branchName: string;
  worktreePath: string;
  sessionId?: string | null;
  status?: WorktreeStatus;
}

export interface SecretCodec {
  encrypt: (plain: string) => string;
  decrypt: (stored: string) => string;
}

const SECRET_PREFIX = 'enc:v1:';
const activeLockTokens = new Set<string>();

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

interface DbWriteLock {
  lockPath: string;
  token: string;
  release: () => void;
}

function acquireDbWriteLock(dbPath: string): DbWriteLock {
  const resolved = path.resolve(dbPath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });
  const lockPath = `${resolved}.lock`;
  const token = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const payload = JSON.stringify({
    pid: process.pid,
    token,
    startedAt: new Date().toISOString(),
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, payload, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      activeLockTokens.add(token);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        activeLockTokens.delete(token);
        try {
          if (fs.existsSync(lockPath)) {
            const raw = fs.readFileSync(lockPath, 'utf8');
            const parsed = JSON.parse(raw) as { token?: string };
            if (parsed.token === token) {
              fs.unlinkSync(lockPath);
            }
          }
        } catch {
          // ignore cleanup errors on shutdown
        }
      };
      return { lockPath, token, release };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') {
        throw err;
      }
      let holderPid = 0;
      let holderToken = '';
      try {
        const raw = fs.readFileSync(lockPath, 'utf8');
        const parsed = JSON.parse(raw) as { pid?: number; token?: string };
        holderPid = Number(parsed.pid ?? 0);
        holderToken = String(parsed.token ?? '');
      } catch {
        // corrupt lockfile -> treat as stale on first attempt
      }
      const heldByCurrentProcess = holderPid === process.pid && activeLockTokens.has(holderToken);
      const heldByOtherAliveProcess = holderPid > 0 && holderPid !== process.pid && isProcessAlive(holderPid);
      if (heldByCurrentProcess || heldByOtherAliveProcess) {
        const lockErr = new Error(
          `DB_LOCKED_BY_OTHER_PROCESS: 数据目录已被另一 Ukihashi 进程 (PID ${holderPid}) 占用，已阻止并发写入以防覆盖消息。`
        );
        (lockErr as NodeJS.ErrnoException).code = 'DB_LOCKED_BY_OTHER_PROCESS';
        throw lockErr;
      }
      // Stale lock from an exited/crashed process -> remove and retry once
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore race
      }
    }
  }

  const fallbackErr = new Error(
    `DB_LOCKED_BY_OTHER_PROCESS: 无法获取数据库写入锁 (${lockPath})。`
  );
  (fallbackErr as NodeJS.ErrnoException).code = 'DB_LOCKED_BY_OTHER_PROCESS';
  throw fallbackErr;
}

export class UkihashiStore {
  private readonly backend: SqliteBackend;
  private readonly dbPath: string | null;
  private readonly writeLock: DbWriteLock | null;
  private readonly exitReleaseHook: (() => void) | null;
  private secretCodec: SecretCodec | null = null;
  private closed = false;

  private constructor(
    backend: SqliteBackend,
    dbPath: string | null,
    writeLock: DbWriteLock | null
  ) {
    this.backend = backend;
    this.dbPath = dbPath;
    this.writeLock = writeLock;
    if (writeLock) {
      this.exitReleaseHook = () => writeLock.release();
      process.once('exit', this.exitReleaseHook);
    } else {
      this.exitReleaseHook = null;
    }
  }

  get backendEngine(): SqliteEngine {
    return this.backend.engine;
  }

  setSecretCodec(codec: SecretCodec | null): void {
    this.secretCodec = codec;
  }

  private encryptSecret(value: string): string {
    if (!value || !this.secretCodec) return value;
    if (value.startsWith(SECRET_PREFIX)) return value;
    try {
      return `${SECRET_PREFIX}${this.secretCodec.encrypt(value)}`;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `SECRET_STORAGE_UNAVAILABLE: 系统安全凭据存储不可用，已拒绝明文保存 API Key (${detail})`
      );
    }
  }

  private decryptSecret(stored: string): string {
    if (!stored || !stored.startsWith(SECRET_PREFIX)) return stored;
    if (!this.secretCodec) return '';
    try {
      return this.secretCodec.decrypt(stored.slice(SECRET_PREFIX.length));
    } catch {
      return '';
    }
  }

  resetStaleAgentStatuses(): number {
    const stale = this.queryAll(
      `SELECT id FROM agents WHERE status IN ('listening', 'working', 'thinking', 'waiting_approval')`
    );
    if (stale.length === 0) return 0;
    this.run(
      `UPDATE agents SET status = 'idle' WHERE status IN ('listening', 'working', 'thinking', 'waiting_approval')`
    );
    this.persist();
    return stale.length;
  }

  static async create(
    dbPath?: string | null,
    options?: OpenSqliteOptions
  ): Promise<UkihashiStore> {
    const writeLock = dbPath ? acquireDbWriteLock(dbPath) : null;
    try {
      const backend = await openSqliteBackend(dbPath ?? null, options);
      const store = new UkihashiStore(backend, dbPath ?? null, writeLock);
      store.migrate();
      return store;
    } catch (err) {
      writeLock?.release();
      throw err;
    }
  }

  isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.backend.close();
    } finally {
      if (this.exitReleaseHook) {
        process.removeListener('exit', this.exitReleaseHook);
      }
      this.writeLock?.release();
    }
  }

  flush(): void {
    if (this.closed) return;
    this.backend.flush();
  }

  private flushNow(): void {
    if (this.closed) return;
    this.backend.flush();
  }

  transaction<T>(write: () => T): T {
    this.exec('SAVEPOINT ukihashi_write');
    try {
      const result = write();
      this.exec('RELEASE ukihashi_write');
      return result;
    } catch (err) {
      this.exec('ROLLBACK TO ukihashi_write');
      this.exec('RELEASE ukihashi_write');
      throw err;
    }
  }

  private persist(): void {
    if (!this.dbPath || this.closed) return;
    this.backend.schedulePersist();
  }

  private exec(sql: string): void {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    this.backend.exec(sql);
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    return this.backend.queryAll<T>(sql, params);
  }

  private queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    return this.backend.queryOne<T>(sql, params);
  }

  private run(sql: string, params: unknown[] = []): void {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    this.backend.run(sql, params);
  }

  /**
   * Startup / idle lightweight maintenance:
   * - Caps stored finished `consult_jobs` to 50 rows (never pruning running jobs).
   * - Trims resolved `approvals.output` > 4 KB older than 7 days.
   * - Runs `PRAGMA incremental_vacuum(64)`.
   */
  runMaintenance(options?: {
    maxFinishedConsultJobs?: number;
    approvalOutputMaxChars?: number;
    approvalMaxAgeDays?: number;
    vacuumPages?: number;
  }): { prunedConsultJobs: number; trimmedApprovals: number } {
    if (this.closed) {
      return { prunedConsultJobs: 0, trimmedApprovals: 0 };
    }
    const maxJobs = Math.max(1, Math.round(options?.maxFinishedConsultJobs ?? 50));
    const maxOutputChars = Math.max(256, Math.round(options?.approvalOutputMaxChars ?? 4096));
    const maxAgeDays = Math.max(0, options?.approvalMaxAgeDays ?? 7);
    const vacuumPages = Math.max(1, Math.round(options?.vacuumPages ?? 64));

    const beforeJobs = this.queryOne<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM consult_jobs WHERE status != 'running'"
    )?.cnt ?? 0;
    let prunedConsultJobs = 0;
    if (beforeJobs > maxJobs) {
      this.run(
        `DELETE FROM consult_jobs
         WHERE status != 'running'
           AND job_id NOT IN (
             SELECT job_id FROM consult_jobs
             WHERE status != 'running'
             ORDER BY updated_at DESC
             LIMIT ?
           )`,
        [maxJobs]
      );
      const afterJobs = this.queryOne<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM consult_jobs WHERE status != 'running'"
      )?.cnt ?? 0;
      prunedConsultJobs = Math.max(0, beforeJobs - afterJobs);
    }

    const cutoffIso = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();
    const toTrim = this.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM approvals
       WHERE status NOT IN ('pending', 'executing')
         AND resolved_at IS NOT NULL
         AND resolved_at < ?
         AND output IS NOT NULL
         AND length(output) > ?`,
      [cutoffIso, maxOutputChars]
    )?.cnt ?? 0;

    if (toTrim > 0) {
      this.run(
        `UPDATE approvals
         SET output = substr(output, 1, ?) || char(10) || '…(已归档截断)'
         WHERE status NOT IN ('pending', 'executing')
           AND resolved_at IS NOT NULL
           AND resolved_at < ?
           AND output IS NOT NULL
           AND length(output) > ?`,
        [maxOutputChars, cutoffIso, maxOutputChars]
      );
    }

    this.backend.incrementalVacuum(vacuumPages);
    if (prunedConsultJobs > 0 || toTrim > 0) {
      this.persist();
    }
    return { prunedConsultJobs, trimmedApprovals: toTrim };
  }

  private migrate(): void {
    this.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        repo_path TEXT,
        scratch_path TEXT,
        base_branch TEXT NOT NULL DEFAULT 'main',
        auto_worktree INTEGER NOT NULL DEFAULT 1,
        mode TEXT NOT NULL DEFAULT 'peer',
        lead_agent_id TEXT,
        coordinator_worker_mode TEXT NOT NULL DEFAULT 'manual',
        peer_strategy TEXT NOT NULL DEFAULT 'mention',
        max_auto_turns INTEGER NOT NULL DEFAULT 6,
        auto_turn_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'peer',
        provider TEXT NOT NULL DEFAULT 'mcp_external',
        command TEXT NOT NULL DEFAULT '',
        args_json TEXT NOT NULL DEFAULT '[]',
        model TEXT NOT NULL DEFAULT '',
        api_key TEXT NOT NULL DEFAULT '',
        base_url TEXT NOT NULL DEFAULT '',
        system_prompt TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#6366F1',
        status TEXT NOT NULL DEFAULT 'idle',
        last_read_message_id INTEGER NOT NULL DEFAULT 0,
        worktree_path TEXT,
        branch_name TEXT,
        session_id TEXT,
        is_remote INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        author TEXT NOT NULL,
        author_type TEXT NOT NULL,
        body TEXT NOT NULL,
        reply_to INTEGER REFERENCES messages(id) ON DELETE SET NULL,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS turn_changes (
        message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
        record_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pending_gates ON messages(room_id)
        WHERE json_extract(metadata_json, '$.decisionGate.status') = 'pending';
      CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room_id, id);
      CREATE INDEX IF NOT EXISTS idx_messages_room_author ON messages(room_id, author_type, LOWER(TRIM(author)), id);
      CREATE INDEX IF NOT EXISTS idx_messages_room_reply_to ON messages(room_id, reply_to)
        WHERE reply_to IS NOT NULL;
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        agent_id TEXT,
        agent_name TEXT NOT NULL,
        command TEXT NOT NULL,
        cwd TEXT NOT NULL,
        action_type TEXT NOT NULL DEFAULT 'shell',
        risk_level TEXT NOT NULL,
        risk_reasons_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        output TEXT,
        exit_code INTEGER,
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_approvals_room_status_created
        ON approvals(room_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        assigned_agent_id TEXT,
        created_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'todo',
        worktree_branch TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS external_member_sessions (
        agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
        digest TEXT NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS consult_jobs (
        job_id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        caller TEXT NOT NULL,
        targets_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'running',
        results_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_consult_jobs_room_updated
        ON consult_jobs(room_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS worktrees (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        label TEXT NOT NULL DEFAULT '',
        base_branch TEXT NOT NULL DEFAULT 'main',
        branch_name TEXT NOT NULL,
        worktree_path TEXT NOT NULL,
        session_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_worktrees_room_status
        ON worktrees(room_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS usage_records (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        agent_name TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cached_input_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        reasoning_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL,
        quota_primary_delta_pct REAL,
        quota_secondary_delta_pct REAL,
        balance_delta REAL,
        balance_currency TEXT,
        duration_ms INTEGER,
        source TEXT NOT NULL DEFAULT 'adapter',
        message_id INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_records_room
        ON usage_records(room_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_usage_records_task
        ON usage_records(task_id);
      CREATE INDEX IF NOT EXISTS idx_usage_records_agent
        ON usage_records(agent_id);
    `);
    const roomCols = this.queryAll<{ name: string }>('PRAGMA table_info(rooms)');
    if (!roomCols.some((c) => c.name === 'scratch_path')) {
      this.exec('ALTER TABLE rooms ADD COLUMN scratch_path TEXT');
    }
    if (!roomCols.some((c) => c.name === 'coordinator_worker_mode')) {
      this.exec("ALTER TABLE rooms ADD COLUMN coordinator_worker_mode TEXT NOT NULL DEFAULT 'manual'");
    }
    const legacyScratchRooms = this.queryAll<{ id: string; name: string; created_at: string }>(
      `SELECT id, name, created_at FROM rooms
       WHERE (repo_path IS NULL OR trim(repo_path) = '')
         AND (scratch_path IS NULL OR trim(scratch_path) = '')`
    );
    for (const row of legacyScratchRooms) {
      const assigned = buildRoomScratchPath({
        id: String(row.id),
        name: String(row.name ?? ''),
        createdAt: String(row.created_at ?? ''),
      });
      this.run('UPDATE rooms SET scratch_path = ? WHERE id = ?', [assigned, row.id]);
    }
    const sessionCols = this.queryAll<{ name: string }>('PRAGMA table_info(external_member_sessions)');
    if (!sessionCols.some(c => c.name === 'disconnected')) {
      this.exec('ALTER TABLE external_member_sessions ADD COLUMN disconnected INTEGER NOT NULL DEFAULT 0');
    }
    const agentCols = this.queryAll<{ name: string }>('PRAGMA table_info(agents)');
    if (!agentCols.some(c => c.name === 'native_access')) {
      this.exec('ALTER TABLE agents ADD COLUMN native_access TEXT');
    }
    if (!agentCols.some((c) => c.name === 'effort')) {
      this.exec("ALTER TABLE agents ADD COLUMN effort TEXT NOT NULL DEFAULT ''");
    }
    if (!agentCols.some((c) => c.name === 'existing_session')) {
      this.exec('ALTER TABLE agents ADD COLUMN existing_session INTEGER NOT NULL DEFAULT 0');
    }
    if (!agentCols.some((c) => c.name === 'is_remote')) {
      this.exec('ALTER TABLE agents ADD COLUMN is_remote INTEGER NOT NULL DEFAULT 0');
    }
    if (!agentCols.some((c) => c.name === 'active_worktree_id')) {
      this.exec('ALTER TABLE agents ADD COLUMN active_worktree_id TEXT');
    }
    const taskCols = this.queryAll<{ name: string }>('PRAGMA table_info(tasks)');
    if (!taskCols.some((c) => c.name === 'model_request')) {
      this.exec("ALTER TABLE tasks ADD COLUMN model_request TEXT NOT NULL DEFAULT ''");
    }
    if (!taskCols.some((c) => c.name === 'model_actual')) {
      this.exec("ALTER TABLE tasks ADD COLUMN model_actual TEXT NOT NULL DEFAULT ''");
    }
    if (!taskCols.some((c) => c.name === 'worktree_id')) {
      this.exec('ALTER TABLE tasks ADD COLUMN worktree_id TEXT');
    }
    if (!taskCols.some((c) => c.name === 'base_branch')) {
      this.exec('ALTER TABLE tasks ADD COLUMN base_branch TEXT');
    }
    if (!taskCols.some((c) => c.name === 'completed_at')) {
      this.exec('ALTER TABLE tasks ADD COLUMN completed_at TEXT');
      // Backfill existing done tasks with updated_at as completed_at
      this.exec("UPDATE tasks SET completed_at = updated_at WHERE status = 'done' AND completed_at IS NULL");
    }
    const approvalCols = this.queryAll<{ name: string }>('PRAGMA table_info(approvals)');
    if (!approvalCols.some((c) => c.name === 'worktree_id')) {
      this.exec('ALTER TABLE approvals ADD COLUMN worktree_id TEXT');
    }
    // Old API and external GUI rows do not record their wire format. The
    // current endpoint or model cannot establish how an old row was metered.
    if (!this.queryOne("SELECT key FROM settings WHERE key = 'anthropic_input_v1'")) {
      this.transaction(() => {
        this.run(`UPDATE usage_records
          SET input_tokens = input_tokens + cached_input_tokens + cache_write_tokens,
              total_tokens = MAX(total_tokens, input_tokens + output_tokens + cached_input_tokens + cache_write_tokens)
          WHERE cached_input_tokens + cache_write_tokens > 0
            AND provider = 'claude_cli' AND source IN ('adapter', 'consult', 'transcript_mirror')`);
        this.run("INSERT INTO settings(key, value_json) VALUES ('anthropic_input_v1', 'true')");
      });
    }
    this.backfillLegacyAgentWorktrees();
    this.flushNow();
  }

  private backfillLegacyAgentWorktrees(): void {
    const legacyAgents = this.queryAll<Record<string, unknown>>(
      `SELECT a.id, a.room_id, a.name, a.worktree_path, a.branch_name, a.session_id, r.base_branch
       FROM agents a
       INNER JOIN rooms r ON r.id = a.room_id
       WHERE a.worktree_path IS NOT NULL
         AND trim(a.worktree_path) != ''
         AND (a.active_worktree_id IS NULL OR trim(a.active_worktree_id) = '')`
    );
    if (legacyAgents.length === 0) return;
    const now = nowIso();
    for (const row of legacyAgents) {
      const agentId = String(row.id);
      const roomId = String(row.room_id);
      const agentName = String(row.name ?? '');
      const worktreePath = String(row.worktree_path);
      const branchName = row.branch_name ? String(row.branch_name) : '';
      const sessionId = row.session_id ? String(row.session_id) : null;
      const baseBranch = row.base_branch ? String(row.base_branch) : 'main';

      const existing = this.queryOne<{ id: string }>(
        'SELECT id FROM worktrees WHERE room_id = ? AND worktree_path = ? LIMIT 1',
        [roomId, worktreePath]
      );
      if (existing) {
        this.run('UPDATE agents SET active_worktree_id = ? WHERE id = ?', [existing.id, agentId]);
        continue;
      }
      const wtId = makeId('wt');
      this.run(
        `INSERT INTO worktrees (id, room_id, agent_id, task_id, label, base_branch, branch_name, worktree_path, session_id, status, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [wtId, roomId, agentId, agentName, baseBranch, branchName, worktreePath, sessionId, now, now]
      );
      this.run('UPDATE agents SET active_worktree_id = ? WHERE id = ?', [wtId, agentId]);
    }
  }

  private mapRoom(row: Record<string, unknown>): Room {
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description ?? ''),
      repoPath: row.repo_path ? String(row.repo_path) : null,
      scratchPath: row.scratch_path ? String(row.scratch_path) : null,
      baseBranch: String(row.base_branch ?? 'main'),
      autoWorktree: Boolean(Number(row.auto_worktree ?? 1)),
      mode: (row.mode as CollaborationMode) ?? 'peer',
      leadAgentId: row.lead_agent_id ? String(row.lead_agent_id) : null,
      coordinatorWorkerMode:
        row.coordinator_worker_mode === 'auto' ? 'auto' : 'manual',
      peerStrategy: (row.peer_strategy as PeerStrategy) ?? 'mention',
      maxAutoTurns: Number(row.max_auto_turns ?? 6),
      autoTurnCount: Number(row.auto_turn_count ?? 0),
      status: (row.status as RoomStatus) ?? 'active',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapAgent(row: Record<string, unknown>): AgentProfile {
    return {
      id: String(row.id),
      roomId: String(row.room_id),
      name: String(row.name),
      role: (row.role as AgentRole) ?? 'peer',
      nativeAccess: (row.native_access as NativeAccess | null) ?? null,
      provider: (row.provider as AgentProvider) ?? 'mcp_external',
      command: String(row.command ?? ''),
      args: JSON.parse(String(row.args_json ?? '[]')),
      model: String(row.model ?? ''),
      effort: String(row.effort ?? ''),
      apiKey: this.decryptSecret(String(row.api_key ?? '')),
      baseUrl: String(row.base_url ?? ''),
      systemPrompt: String(row.system_prompt ?? ''),
      color: String(row.color ?? '#6366F1'),
      status: (row.status as AgentStatus) ?? 'idle',
      lastReadMessageId: Number(row.last_read_message_id ?? 0),
      worktreePath: row.worktree_path ? String(row.worktree_path) : null,
      branchName: row.branch_name ? String(row.branch_name) : null,
      activeWorktreeId: row.active_worktree_id ? String(row.active_worktree_id) : null,
      sessionId: row.session_id ? String(row.session_id) : null,
      isRemote: Boolean(Number(row.is_remote ?? 0)),
      memberBinding: row.provider !== 'mcp_external' || row.disconnected == null
        ? undefined : Number(row.disconnected) ? 'disconnected' : 'bound',
      existingSession: row.provider === 'mcp_external' && Boolean(Number(row.existing_session ?? 0)),
      createdAt: String(row.created_at),
    };
  }

  private mapWorktree(row: Record<string, unknown>): WorktreeRecord {
    const rawStatus = String(row.status ?? 'active');
    const status: WorktreeStatus =
      rawStatus === 'merged' || rawStatus === 'archived' ? rawStatus : 'active';
    return {
      id: String(row.id),
      roomId: String(row.room_id),
      agentId: row.agent_id ? String(row.agent_id) : null,
      taskId: row.task_id ? String(row.task_id) : null,
      label: String(row.label ?? ''),
      baseBranch: String(row.base_branch ?? 'main'),
      branchName: String(row.branch_name ?? ''),
      worktreePath: String(row.worktree_path ?? ''),
      sessionId: row.session_id ? String(row.session_id) : null,
      status,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapMessage(row: Record<string, unknown>): Message {
    const authorType = (row.author_type as AuthorType) ?? 'user';
    const body = String(row.body);
    return {
      id: Number(row.id),
      roomId: String(row.room_id),
      author: String(row.author),
      authorType,
      body: authorType === 'system' ? body.replace(SYSTEM_MESSAGE_EMOJI, '') : body,
      replyTo: row.reply_to !== null && row.reply_to !== undefined ? Number(row.reply_to) : null,
      mentions: JSON.parse(String(row.mentions_json ?? '[]')),
      metadata: JSON.parse(String(row.metadata_json ?? '{}')),
      createdAt: String(row.created_at),
    };
  }

  private mapApproval(row: Record<string, unknown>): ApprovalRequest {
    const truncatedFlag = Boolean(Number(row.output_truncated ?? 0));
    return {
      id: String(row.id),
      roomId: String(row.room_id),
      agentId: row.agent_id ? String(row.agent_id) : null,
      agentName: String(row.agent_name),
      worktreeId: row.worktree_id ? String(row.worktree_id) : null,
      command: String(row.command),
      cwd: String(row.cwd),
      actionType: String(row.action_type ?? 'shell'),
      riskLevel: (row.risk_level as RiskLevel) ?? 'medium',
      riskReasons: JSON.parse(String(row.risk_reasons_json ?? '[]')),
      status: (row.status as ApprovalStatus) ?? 'pending',
      decisionNote: row.decision_note ? String(row.decision_note) : null,
      output: row.output !== null && row.output !== undefined ? String(row.output) : null,
      ...(truncatedFlag ? { outputTruncated: true } : {}),
      exitCode: row.exit_code !== null && row.exit_code !== undefined ? Number(row.exit_code) : null,
      createdAt: String(row.created_at),
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    };
  }

  private mapTask(row: Record<string, unknown>): TaskItem {
    return {
      id: String(row.id),
      roomId: String(row.room_id),
      title: String(row.title),
      description: String(row.description ?? ''),
      modelRequest: String(row.model_request ?? ''),
      modelActual: String(row.model_actual ?? ''),
      assignedAgentId: row.assigned_agent_id ? String(row.assigned_agent_id) : null,
      createdBy: String(row.created_by),
      status: (row.status as TaskStatus) ?? 'todo',
      worktreeBranch: row.worktree_branch ? String(row.worktree_branch) : null,
      worktreeId: row.worktree_id ? String(row.worktree_id) : null,
      baseBranch: row.base_branch ? String(row.base_branch) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
    };
  }

  private mapUsageRecord(row: Record<string, unknown>): UsageRecord {
    const parseOptNum = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const rawSource = String(row.source ?? 'adapter');
    const source: UsageSource =
      rawSource === 'consult' || rawSource === 'transcript_mirror' || rawSource === 'manual'
        ? rawSource
        : 'adapter';
    return {
      id: String(row.id),
      roomId: String(row.room_id),
      taskId: row.task_id ? String(row.task_id) : null,
      agentId: row.agent_id ? String(row.agent_id) : null,
      agentName: String(row.agent_name ?? ''),
      provider: String(row.provider ?? ''),
      model: String(row.model ?? ''),
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      cachedInputTokens: Number(row.cached_input_tokens ?? 0),
      cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
      reasoningTokens: Number(row.reasoning_tokens ?? 0),
      totalTokens: Number(row.total_tokens ?? 0),
      costUsd: parseOptNum(row.cost_usd),
      quotaPrimaryDeltaPct: parseOptNum(row.quota_primary_delta_pct),
      quotaSecondaryDeltaPct: parseOptNum(row.quota_secondary_delta_pct),
      balanceDelta: parseOptNum(row.balance_delta),
      balanceCurrency: row.balance_currency ? String(row.balance_currency) : null,
      durationMs: parseOptNum(row.duration_ms),
      source,
      messageId: parseOptNum(row.message_id),
      createdAt: String(row.created_at),
    };
  }

  // ---------- Rooms ----------
  listRooms(): Room[] {
    return this.queryAll('SELECT * FROM rooms ORDER BY updated_at DESC').map((r) => this.mapRoom(r));
  }

  /**
   * Fast room live summaries for bootstrap without decrypting agent API keys
   * or loading full approval output blobs.
   */
  getRoomSummaries(): Record<
    string,
    { roomId: string; agentStatuses: Record<string, AgentStatus>; pendingApprovalsCount: number }
  > {
    const summaries: Record<
      string,
      { roomId: string; agentStatuses: Record<string, AgentStatus>; pendingApprovalsCount: number }
    > = {};
    const roomRows = this.queryAll<{ id: string }>('SELECT id FROM rooms');
    for (const r of roomRows) {
      summaries[r.id] = {
        roomId: r.id,
        agentStatuses: {},
        pendingApprovalsCount: 0,
      };
    }
    const agentRows = this.queryAll<{ room_id: string; id: string; status: AgentStatus }>(
      'SELECT room_id, id, status FROM agents'
    );
    for (const ag of agentRows) {
      const entry = summaries[ag.room_id];
      if (entry) {
        entry.agentStatuses[ag.id] = (ag.status as AgentStatus) ?? 'idle';
      }
    }
    const approvalRows = this.queryAll<{ room_id: string; cnt: number }>(
      "SELECT room_id, COUNT(*) AS cnt FROM approvals WHERE status = 'pending' GROUP BY room_id"
    );
    for (const row of approvalRows) {
      const entry = summaries[row.room_id];
      if (entry) {
        entry.pendingApprovalsCount = Number(row.cnt ?? 0);
      }
    }
    return summaries;
  }

  /**
   * Lightweight check used by background pollers without decrypting credentials.
   */
  hasActiveExternalAgents(): boolean {
    const row = this.queryOne<{ hit: number }>(
      `SELECT 1 AS hit
       FROM agents a
       INNER JOIN rooms r ON r.id = a.room_id
       LEFT JOIN external_member_sessions s ON s.agent_id = a.id
       WHERE r.status != 'stopped'
         AND a.provider = 'mcp_external'
         AND a.is_remote = 0
         AND a.existing_session = 0
         AND COALESCE(s.disconnected, 0) = 0
         AND a.status IN ('working', 'thinking', 'waiting_approval')
       LIMIT 1`
    );
    return Boolean(row?.hit);
  }

  getRoom(roomId: string): Room | null {
    const row = this.queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
    return row ? this.mapRoom(row) : null;
  }

  createRoom(input: CreateRoomInput): Room {
    const id = makeId('room');
    const now = nowIso();
    const repoPath = input.repoPath ?? null;
    const trimmedName = input.name.trim();
    const scratchPath = repoPath
      ? null
      : (input.scratchPath?.trim() || buildRoomScratchPath({ id, name: trimmedName, createdAt: now }));
    this.run(
      `INSERT INTO rooms (id, name, description, repo_path, scratch_path, base_branch, auto_worktree, mode, lead_agent_id, coordinator_worker_mode, peer_strategy, max_auto_turns, auto_turn_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, 'active', ?, ?)`,
      [
        id,
        trimmedName,
        input.description ?? '',
        repoPath,
        scratchPath,
        input.baseBranch ?? 'main',
        input.autoWorktree === false ? 0 : 1,
        input.mode ?? 'peer',
        input.coordinatorWorkerMode === 'auto' ? 'auto' : 'manual',
        input.peerStrategy ?? 'mention',
        input.maxAutoTurns ?? (input.mode === 'coordinator' ? 16 : 12),
        now,
        now,
      ]
    );
    this.persist();
    return this.getRoom(id)!;
  }

  updateRoom(
    roomId: string,
    patch: Partial<{
      name: string;
      description: string;
      repoPath: string | null;
      scratchPath: string | null;
      baseBranch: string;
      autoWorktree: boolean;
      mode: CollaborationMode;
      leadAgentId: string | null;
      coordinatorWorkerMode: CoordinatorWorkerMode;
      peerStrategy: PeerStrategy;
      maxAutoTurns: number;
      autoTurnCount: number;
      status: RoomStatus;
    }>
  ): Room | null {
    const current = this.getRoom(roomId);
    if (!current) return null;
    const nextRepoPath = patch.repoPath !== undefined ? patch.repoPath : current.repoPath;
    let nextScratchPath =
      patch.scratchPath !== undefined ? patch.scratchPath : current.scratchPath;
    if (patch.scratchPath === undefined) {
      if (nextRepoPath) {
        nextScratchPath = null;
      } else if (!nextScratchPath) {
        nextScratchPath = buildRoomScratchPath({
          id: current.id,
          name: patch.name ?? current.name,
          createdAt: current.createdAt,
        });
      }
    }
    const updated: Room = {
      ...current,
      ...patch,
      coordinatorWorkerMode:
        patch.coordinatorWorkerMode !== undefined
          ? patch.coordinatorWorkerMode === 'auto'
            ? 'auto'
            : 'manual'
          : (current.coordinatorWorkerMode ?? 'manual'),
      repoPath: nextRepoPath,
      scratchPath: nextScratchPath,
      updatedAt: nowIso(),
    };
    this.run(
      `UPDATE rooms SET name=?, description=?, repo_path=?, scratch_path=?, base_branch=?, auto_worktree=?, mode=?, lead_agent_id=?, coordinator_worker_mode=?, peer_strategy=?, max_auto_turns=?, auto_turn_count=?, status=?, updated_at=? WHERE id=?`,
      [
        updated.name,
        updated.description,
        updated.repoPath,
        updated.scratchPath,
        updated.baseBranch,
        updated.autoWorktree ? 1 : 0,
        updated.mode,
        updated.leadAgentId,
        updated.coordinatorWorkerMode ?? 'manual',
        updated.peerStrategy,
        updated.maxAutoTurns,
        updated.autoTurnCount,
        updated.status,
        updated.updatedAt,
        roomId,
      ]
    );
    this.persist();
    return this.getRoom(roomId);
  }

  deleteRoom(roomId: string): void {
    this.run('DELETE FROM rooms WHERE id = ?', [roomId]);
    this.persist();
  }

  // ---------- Agents ----------
  private readonly agentQuery =
    'SELECT a.*, s.disconnected FROM agents a LEFT JOIN external_member_sessions s ON s.agent_id = a.id';

  listAgents(roomId: string): AgentProfile[] {
    return this.queryAll(this.agentQuery + ' WHERE a.room_id = ? ORDER BY a.created_at ASC', [roomId]).map((r) =>
      this.mapAgent(r)
    );
  }

  getAgent(agentId: string): AgentProfile | null {
    const row = this.queryOne(this.agentQuery + ' WHERE a.id = ?', [agentId]);
    return row ? this.mapAgent(row) : null;
  }

  findAgentByName(roomId: string, name: string): AgentProfile | null {
    const agents = this.listAgents(roomId);
    const lower = name.trim().toLowerCase();
    return agents.find((a) => a.name.toLowerCase() === lower) ?? null;
  }

  // A different room or an inactive member workspace may still own this conversation.
  boundSessionIds(): Set<string> {
    return new Set(this.queryAll(
      `SELECT session_id FROM agents WHERE session_id IS NOT NULL
       UNION SELECT session_id FROM worktrees WHERE agent_id IS NOT NULL AND session_id IS NOT NULL`
    ).map(row => String(row.session_id)));
  }

  createAgent(input: CreateAgentInput): AgentProfile {
    const id = makeId('agent');
    const now = nowIso();
    this.run(
      `INSERT INTO agents (id, room_id, name, role, provider, command, args_json, model, effort, api_key, base_url, system_prompt, color, status, last_read_message_id, worktree_path, branch_name, session_id, is_remote, existing_session, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', 0, NULL, NULL, ?, ?, ?, ?)`,
      [
        id,
        input.roomId,
        input.name.trim(),
        input.role ?? 'peer',
        input.provider,
        input.command ?? '',
        JSON.stringify(input.args ?? []),
        input.model ?? '',
        input.effort ?? '',
        this.encryptSecret(input.apiKey ?? ''),
        input.baseUrl ?? '',
        input.systemPrompt ?? '',
        input.color ?? '#6366F1',
        input.sessionId?.trim() || null,
        input.isRemote ? 1 : 0,
        input.existingSession ? 1 : 0,
        now,
      ]
    );
    this.persist();
    return this.getAgent(id)!;
  }

  setNativeAccess(roomId: string, agentId: string, provider: AgentProvider, access: NativeAccess | null) {
    const agent = this.getAgent(agentId);
    if (!agent || agent.roomId !== roomId || agent.provider !== provider) throw new Error('成员已变更，请重新选择');
    const options = nativeOptions(agent);
    if (!options.length || (access !== null && !options.includes(access))) throw new Error('当前接入方式不支持该权限');
    // Distinguish explicit reset from untouched sessions, which inherit their native state.
    const reset = provider === 'codex_app_server' || provider === 'codex_cli';
    this.run('UPDATE agents SET native_access=? WHERE id=?', [access ?? (reset ? 'default' : null), agentId]);
    this.persist();
  }

  updateAgent(
    agentId: string,
    patch: Partial<{
      name: string;
      role: AgentRole;
      provider: AgentProvider;
      command: string;
      args: string[];
      model: string;
      effort: string;
      apiKey: string;
      baseUrl: string;
      systemPrompt: string;
      color: string;
      status: AgentStatus;
      lastReadMessageId: number;
      worktreePath: string | null;
      branchName: string | null;
      activeWorktreeId: string | null;
      sessionId: string | null;
      isRemote: boolean;
    }>
  ): AgentProfile | null {
    const current = this.getAgent(agentId);
    if (!current) return null;
    const next: AgentProfile = { ...current, ...patch };
    // Never carry a grant across a provider, executable or argument change.
    const retainAccess = next.provider === current.provider && next.command === current.command &&
      nativeOptions(next).length > 0;
    this.run(
      `UPDATE agents SET native_access=?, name=?, role=?, provider=?, command=?, args_json=?, model=?, effort=?, ${patch.apiKey === undefined ? '' : 'api_key=?, '}base_url=?, system_prompt=?, color=?, status=?, last_read_message_id=?, worktree_path=?, branch_name=?, active_worktree_id=?, session_id=?, is_remote=? WHERE id=?`,
      [
        retainAccess ? current.nativeAccess ?? null : null,
        next.name,
        next.role,
        next.provider,
        next.command,
        JSON.stringify(next.args),
        next.model,
        next.effort ?? '',
        ...(patch.apiKey === undefined ? [] : [this.encryptSecret(patch.apiKey)]),
        next.baseUrl,
        next.systemPrompt,
        next.color,
        next.status,
        next.lastReadMessageId,
        next.worktreePath,
        next.branchName,
        next.activeWorktreeId ?? null,
        next.sessionId,
        next.isRemote ? 1 : 0,
        agentId,
      ]
    );
    if (
      patch.sessionId !== undefined &&
      patch.activeWorktreeId === undefined &&
      next.activeWorktreeId
    ) {
      this.run('UPDATE worktrees SET session_id = ?, updated_at = ? WHERE id = ?', [
        next.sessionId,
        nowIso(),
        next.activeWorktreeId,
      ]);
    }
    this.persist();
    return this.getAgent(agentId);
  }

  // Keep connection material out of AgentProfile / room snapshots, exports and telemetry.
  memberDigest(agentId: string): string | null {
    const row = this.queryOne<{ digest: string }>(
      'SELECT digest FROM external_member_sessions WHERE agent_id = ?', [agentId]
    );
    return row?.digest ?? null;
  }

  memberByDigest(digest: string): AgentProfile | null {
    const row = this.queryOne<{ agent_id: string }>(
      'SELECT agent_id FROM external_member_sessions WHERE digest = ? AND disconnected = 0', [digest]
    );
    return row ? this.getAgent(row.agent_id) : null;
  }

  bindMember(agentId: string, digest: string, disconnected = false): void {
    // Keep a revoked binding so old, name-only clients cannot silently reconnect.
    this.run('INSERT OR REPLACE INTO external_member_sessions (agent_id, digest, disconnected) VALUES (?, ?, ?)', [
      agentId, digest, disconnected ? 1 : 0,
    ]);
    if (disconnected) this.run("UPDATE agents SET status = 'idle' WHERE id = ?", [agentId]);
    this.persist();
  }

  deleteAgent(agentId: string): void {
    this.run('DELETE FROM agents WHERE id = ?', [agentId]);
    this.persist();
  }

  // ---------- Worktrees ----------
  listWorktrees(roomId: string, options?: { includeArchived?: boolean }): WorktreeRecord[] {
    if (options?.includeArchived) {
      return this.queryAll(
        'SELECT * FROM worktrees WHERE room_id = ? ORDER BY created_at ASC',
        [roomId]
      ).map((r) => this.mapWorktree(r));
    }
    return this.queryAll(
      "SELECT * FROM worktrees WHERE room_id = ? AND status != 'archived' ORDER BY created_at ASC",
      [roomId]
    ).map((r) => this.mapWorktree(r));
  }

  getWorktree(worktreeId: string): WorktreeRecord | null {
    const row = this.queryOne('SELECT * FROM worktrees WHERE id = ?', [worktreeId]);
    return row ? this.mapWorktree(row) : null;
  }

  findWorktreeByPath(roomId: string, worktreePath: string): WorktreeRecord | null {
    const row = this.queryOne(
      'SELECT * FROM worktrees WHERE room_id = ? AND worktree_path = ? ORDER BY updated_at DESC LIMIT 1',
      [roomId, worktreePath]
    );
    return row ? this.mapWorktree(row) : null;
  }

  findWorktreeByBranch(roomId: string, branchName: string): WorktreeRecord | null {
    const row = this.queryOne(
      "SELECT * FROM worktrees WHERE room_id = ? AND branch_name = ? AND status != 'archived' ORDER BY updated_at DESC LIMIT 1",
      [roomId, branchName]
    );
    return row ? this.mapWorktree(row) : null;
  }

  findWorktreeByTask(taskId: string): WorktreeRecord | null {
    const row = this.queryOne(
      "SELECT * FROM worktrees WHERE task_id = ? AND status != 'archived' ORDER BY updated_at DESC LIMIT 1",
      [taskId]
    );
    return row ? this.mapWorktree(row) : null;
  }

  createWorktreeRecord(input: CreateWorktreeRecordInput): WorktreeRecord {
    const id = makeId('wt');
    const now = nowIso();
    this.run(
      `INSERT INTO worktrees (id, room_id, agent_id, task_id, label, base_branch, branch_name, worktree_path, session_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.roomId,
        input.agentId ?? null,
        input.taskId ?? null,
        (input.label ?? '').trim(),
        input.baseBranch.trim() || 'main',
        input.branchName.trim(),
        input.worktreePath,
        input.sessionId ?? null,
        input.status ?? 'active',
        now,
        now,
      ]
    );
    this.persist();
    return this.getWorktree(id)!;
  }

  updateWorktreeRecord(
    worktreeId: string,
    patch: Partial<{
      agentId: string | null;
      taskId: string | null;
      label: string;
      baseBranch: string;
      branchName: string;
      worktreePath: string;
      sessionId: string | null;
      status: WorktreeStatus;
    }>
  ): WorktreeRecord | null {
    const current = this.getWorktree(worktreeId);
    if (!current) return null;
    const next: WorktreeRecord = {
      ...current,
      ...patch,
      updatedAt: nowIso(),
    };
    this.run(
      `UPDATE worktrees SET agent_id=?, task_id=?, label=?, base_branch=?, branch_name=?, worktree_path=?, session_id=?, status=?, updated_at=? WHERE id=?`,
      [
        next.agentId,
        next.taskId,
        next.label,
        next.baseBranch,
        next.branchName,
        next.worktreePath,
        next.sessionId,
        next.status,
        next.updatedAt,
        worktreeId,
      ]
    );
    this.persist();
    return this.getWorktree(worktreeId);
  }

  deleteWorktreeRecord(worktreeId: string): void {
    this.run(
      'UPDATE agents SET active_worktree_id = NULL, worktree_path = NULL, branch_name = NULL WHERE active_worktree_id = ?',
      [worktreeId]
    );
    this.run('UPDATE tasks SET worktree_id = NULL WHERE worktree_id = ?', [worktreeId]);
    this.run('DELETE FROM worktrees WHERE id = ?', [worktreeId]);
    this.persist();
  }

  // ---------- Messages ----------
  listMessages(roomId: string, afterId = 0): Message[] {
    return this.queryAll(
      'SELECT * FROM messages WHERE room_id = ? AND id > ? ORDER BY id ASC',
      [roomId, afterId]
    ).map((r) => this.mapMessage(r));
  }

  listPendingDecisionGates(roomId: string): Message[] {
    return this.queryAll(
      "SELECT * FROM messages WHERE room_id = ? AND json_extract(metadata_json, '$.decisionGate.status') = 'pending' ORDER BY id ASC",
      [roomId]
    ).map((r) => this.mapMessage(r));
  }

  listRecentMessages(roomId: string, limit = 100): Message[] {
    const safeLimit = Math.min(Math.max(Math.round(limit), 1), 1000);
    return this.queryAll(
      'SELECT * FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT ?',
      [roomId, safeLimit]
    )
      .reverse()
      .map((r) => this.mapMessage(r));
  }

  /**
   * Loads bounded context + all unread messages after `afterId` without full-room scans.
   */
  getTurnHistoryMessages(roomId: string, afterId: number, tailCount = 60): Message[] {
    const recent = this.listRecentMessages(roomId, Math.max(tailCount, afterId <= 0 ? 120 : tailCount));
    if (recent.length === 0 || afterId <= 0) {
      return recent;
    }
    const oldestRecentId = recent[0].id;
    if (afterId >= oldestRecentId - 1) {
      return recent;
    }
    return this.listMessages(roomId, afterId);
  }

  /**
   * Loads the initial user goal (if older than tail) plus the recent tail for handoff synthesis.
   */
  getHandoffContextMessages(roomId: string, tailCount = 80): Message[] {
    const recent = this.listRecentMessages(roomId, tailCount);
    if (recent.length < tailCount) return recent;
    const firstUserRow = this.queryOne(
      "SELECT * FROM messages WHERE room_id = ? AND author_type = 'user' ORDER BY id ASC LIMIT 1",
      [roomId]
    );
    if (!firstUserRow) return recent;
    const firstUser = this.mapMessage(firstUserRow);
    if (recent.some((m) => m.id === firstUser.id)) return recent;
    return [firstUser, ...recent];
  }

  countReplyCountsForMessages(roomId: string, messageIds: number[]): Record<number, number> {
    if (messageIds.length === 0) return {};
    const uniqueIds = Array.from(new Set(messageIds.filter((id) => Number.isInteger(id) && id > 0)));
    if (uniqueIds.length === 0) return {};
    const counts: Record<number, number> = {};
    // Chunk IN clauses to stay safely below SQLite parameter limit
    const chunkSize = 400;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.queryAll<{ reply_to: number; cnt: number }>(
        `SELECT reply_to, COUNT(*) AS cnt
         FROM messages
         WHERE room_id = ? AND reply_to IN (${placeholders})
         GROUP BY reply_to`,
        [roomId, ...chunk]
      );
      for (const row of rows) {
        const replyTo = Number(row.reply_to);
        const cnt = Number(row.cnt ?? 0);
        if (cnt > 0) counts[replyTo] = cnt;
      }
    }
    return counts;
  }

  listMessagesPage(roomId: string, options: ListMessagesPageOptions = {}): MessagesPageResult {
    const limit = Math.min(Math.max(Math.round(options.limit ?? 100), 1), 500);
    const scope = options.scope ?? 'all';
    const workerName = options.workerName?.trim() ?? '';
    const beforeId =
      typeof options.beforeId === 'number' && Number.isFinite(options.beforeId) && options.beforeId > 0
        ? Math.floor(options.beforeId)
        : null;

    const baseClauses: string[] = ['room_id = ?'];
    const baseParams: unknown[] = [roomId];

    if (scope === 'worker' && workerName) {
      baseClauses.push("author_type != 'system'");
      baseClauses.push(
        `(LOWER(TRIM(author)) = LOWER(?)
          OR EXISTS (
            SELECT 1 FROM json_each(mentions_json)
            WHERE LOWER(TRIM(CAST(value AS TEXT))) = LOWER(?)
          )
          OR EXISTS (
            SELECT 1 FROM json_each(
              CASE
                WHEN json_type(metadata_json, '$.targets') = 'array'
                THEN json_extract(metadata_json, '$.targets')
                ELSE '[]'
              END
            )
            WHERE LOWER(TRIM(CAST(value AS TEXT))) = LOWER(?)
          )
          OR reply_to IN (
            SELECT id FROM messages
            WHERE room_id = ? AND author_type = 'agent' AND LOWER(TRIM(author)) = LOWER(?)
          ))`
      );
      baseParams.push(workerName, workerName, workerName, roomId, workerName);
    } else if (scope === 'mainline') {
      baseClauses.push("COALESCE(json_extract(metadata_json, '$.directConsult'), 0) != 1");
      baseClauses.push("COALESCE(json_extract(metadata_json, '$.directConsultReply'), 0) != 1");
      const room = this.getRoom(roomId);
      if (room?.mode === 'coordinator') {
        const leadRow = room.leadAgentId
          ? this.queryOne<{ name: string }>('SELECT name FROM agents WHERE id = ?', [room.leadAgentId])
          : this.queryOne<{ name: string }>(
              "SELECT name FROM agents WHERE room_id = ? AND role = 'lead' ORDER BY created_at ASC LIMIT 1",
              [roomId]
            );
        const leadName = leadRow?.name?.trim() ?? '';
        if (leadName) {
          baseClauses.push(
            `NOT (
              author_type = 'agent'
              AND COALESCE(json_extract(metadata_json, '$.roomMode'), 'coordinator') = 'coordinator'
              AND json_extract(metadata_json, '$.decisionGate') IS NULL
              AND (
                json_extract(metadata_json, '$.asLead') = 0
                OR (
                  json_extract(metadata_json, '$.asLead') IS NULL
                  AND LOWER(TRIM(author)) != LOWER(COALESCE(NULLIF(TRIM(CAST(json_extract(metadata_json, '$.leadAgentName') AS TEXT)), ''), ?))
                )
              )
            )`
          );
          baseParams.push(leadName);
        }
      }
    }

    const countRow = this.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM messages WHERE ${baseClauses.join(' AND ')}`,
      baseParams
    );
    const totalCount = Number(countRow?.cnt ?? 0);

    const pageClauses = [...baseClauses];
    const pageParams = [...baseParams];
    if (beforeId !== null) {
      pageClauses.push('id < ?');
      pageParams.push(beforeId);
    }
    pageParams.push(limit + 1);

    const fetched = this.queryAll(
      `SELECT * FROM messages WHERE ${pageClauses.join(' AND ')} ORDER BY id DESC LIMIT ?`,
      pageParams
    );
    const hasMore = fetched.length > limit;
    const pageRows = (hasMore ? fetched.slice(0, limit) : fetched).reverse();
    const messages = pageRows.map((r) => this.mapMessage(r));
    const oldestMessageId = messages.length > 0 ? messages[0].id : null;
    const replyCounts = this.countReplyCountsForMessages(
      roomId,
      messages.map((m) => m.id)
    );

    return {
      messages,
      hasMore,
      oldestMessageId,
      totalCount,
      replyCounts,
    };
  }

  getMessageContext(
    roomId: string,
    messageId: number,
    windowSize = 25
  ): MessageContextResult | null {
    const targetRow = this.queryOne('SELECT * FROM messages WHERE room_id = ? AND id = ?', [
      roomId,
      messageId,
    ]);
    if (!targetRow) return null;
    const target = this.mapMessage(targetRow);
    const half = Math.min(Math.max(Math.round(windowSize), 1), 100);

    const beforeRows = this.queryAll(
      'SELECT * FROM messages WHERE room_id = ? AND id < ? ORDER BY id DESC LIMIT ?',
      [roomId, messageId, half + 1]
    );
    const hasMoreBefore = beforeRows.length > half;
    const before = (hasMoreBefore ? beforeRows.slice(0, half) : beforeRows)
      .reverse()
      .map((r) => this.mapMessage(r));

    const afterRows = this.queryAll(
      'SELECT * FROM messages WHERE room_id = ? AND id > ? ORDER BY id ASC LIMIT ?',
      [roomId, messageId, half + 1]
    );
    const hasMoreAfter = afterRows.length > half;
    const after = (hasMoreAfter ? afterRows.slice(0, half) : afterRows).map((r) =>
      this.mapMessage(r)
    );

    const messages = [...before, target, ...after];
    const replyCounts = this.countReplyCountsForMessages(
      roomId,
      messages.map((m) => m.id)
    );
    return {
      messages,
      targetMessageId: target.id,
      hasMoreBefore,
      hasMoreAfter,
      replyCounts,
    };
  }

  getThreadMessages(roomId: string, rootId: number): Message[] {
    const rows = this.queryAll(
      `WITH RECURSIVE thread(id, depth) AS (
         SELECT id, 0 FROM messages WHERE room_id = ? AND id = ?
         UNION ALL
         SELECT m.id, t.depth + 1
         FROM messages m
         INNER JOIN thread t ON m.reply_to = t.id
         WHERE m.room_id = ? AND t.depth < 64
       )
       SELECT m.*
       FROM messages m
       INNER JOIN thread t ON m.id = t.id
       ORDER BY m.id ASC
       LIMIT 500`,
      [roomId, rootId, roomId]
    );
    return rows.map((r) => this.mapMessage(r));
  }

  searchRoomMessages(roomId: string, query: string, limit = 50): MessageSearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const safeLimit = Math.min(Math.max(Math.round(limit), 1), 200);
    const pattern = `%${escapeSqlLike(trimmed)}%`;
    const rows = this.queryAll<Record<string, unknown>>(
      `SELECT *
       FROM messages
       WHERE room_id = ?
         AND (
           LOWER(body) LIKE LOWER(?) ESCAPE '\\'
           OR LOWER(author) LIKE LOWER(?) ESCAPE '\\'
         )
       ORDER BY id DESC
       LIMIT ?`,
      [roomId, pattern, pattern, safeLimit]
    );
    return rows.map((row) => {
      const msg = this.mapMessage(row);
      return {
        ...msg,
        snippet: buildSearchSnippet(msg.body, trimmed),
      };
    });
  }

  // The global attention queue must not load chat history or decrypt agent credentials.
  getAttentionState(roomId: string) {
    const agents = this.queryAll<{ id: string; name: string; status: AgentStatus; remote: number; disconnected: number }>(
      'SELECT a.id, a.name, a.status, a.is_remote AS remote, COALESCE(s.disconnected, 0) AS disconnected ' +
      'FROM agents a LEFT JOIN external_member_sessions s ON s.agent_id = a.id WHERE a.room_id = ?', [roomId]);
    const gates = this.queryAll(
      "SELECT * FROM messages WHERE room_id = ? AND json_extract(metadata_json, '$.decisionGate.status') = 'pending'",
      [roomId]).map(row => this.mapMessage(row));
    const approvals = this.queryAll("SELECT * FROM approvals WHERE room_id = ? AND status = 'pending'",
      [roomId]).map(row => this.mapApproval(row));
    const tasks = this.queryAll("SELECT * FROM tasks WHERE room_id = ? AND status IN ('queued','in_progress','blocked') ORDER BY updated_at",
      [roomId]).map(row => this.mapTask(row));
    return { agents, gates, approvals, tasks };
  }

  latestMessageId(roomId: string): number {
    const row = this.queryOne<{ last_id: number | null }>(
      'SELECT MAX(id) AS last_id FROM messages WHERE room_id = ?', [roomId]
    );
    return row?.last_id ?? 0;
  }

  latestMessageTime(roomId: string): string | null {
    return this.queryOne<{ created_at: string }>('SELECT created_at FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT 1', [roomId])?.created_at ?? null;
  }

  latestDirectPostId(roomId: string, author: string): number {
    return this.queryOne<{ id: number }>(
      `SELECT id FROM messages WHERE room_id = ? AND author_type = 'agent' AND LOWER(TRIM(author)) = LOWER(TRIM(?))
       AND COALESCE(json_extract(metadata_json, '$.mirroredFromNative'), 0) != 1 ORDER BY id DESC LIMIT 1`,
      [roomId, author]
    )?.id ?? 0;
  }

  getMessage(id: number): Message | null {
    const row = this.queryOne('SELECT * FROM messages WHERE id = ?', [id]);
    return row ? this.mapMessage(row) : null;
  }

  getTurnChanges(id: number): TurnRecord | undefined {
    const row = this.queryOne<{ record_json: string }>('SELECT record_json FROM turn_changes WHERE message_id = ?', [id]);
    return row ? JSON.parse(row.record_json) : undefined;
  }

  createMessage(input: CreateMessageInput, changes?: TurnRecord): Message {
    const metadata = { ...input.metadata };
    delete metadata.turnChanges;
    if (!changes) return this.insertMessage({ ...input, metadata });
    return this.transaction(() => {
      const message = this.insertMessage({ ...input, metadata: { ...metadata, turnChanges: summarize(changes) } });
      this.run('INSERT INTO turn_changes(message_id, record_json) VALUES (?, ?)', [message.id, JSON.stringify(changes)]);
      return message;
    });
  }

  private insertMessage(input: CreateMessageInput): Message {
    const createdAt = input.createdAt ?? nowIso();
    const body = input.authorType === 'system' ? input.body.replace(SYSTEM_MESSAGE_EMOJI, '') : input.body;
    this.run(
      `INSERT INTO messages (room_id, author, author_type, body, reply_to, mentions_json, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.roomId,
        input.author,
        input.authorType,
        body,
        input.replyTo ?? null,
        JSON.stringify(input.mentions ?? []),
        JSON.stringify(input.metadata ?? {}),
        createdAt,
      ]
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    this.run('UPDATE rooms SET updated_at = ? WHERE id = ?', [nowIso(), input.roomId]);
    this.persist();
    return this.getMessage(Number(idRow!.id))!;
  }

  updateMessageMetadata(
    id: number,
    metadata: Record<string, unknown>,
    body?: string
  ): Message | null {
    const existing = this.getMessage(id);
    if (!existing) return null;
    if (typeof body === 'string') {
      this.run('UPDATE messages SET body = ?, metadata_json = ? WHERE id = ?', [
        body,
        JSON.stringify(metadata),
        id,
      ]);
    } else {
      this.run('UPDATE messages SET metadata_json = ? WHERE id = ?', [
        JSON.stringify(metadata),
        id,
      ]);
    }
    this.persist();
    return this.getMessage(id);
  }

  // ---------- Approvals ----------
  listApprovals(roomId: string): ApprovalRequest[] {
    return this.queryAll('SELECT * FROM approvals WHERE room_id = ? ORDER BY created_at DESC', [roomId]).map(
      (r) => this.mapApproval(r)
    );
  }

  /**
   * Lightweight approvals list for room snapshots: returns all pending/executing items
   * plus the latest `resolvedLimit` resolved items, with `output` truncated to 512 chars.
   */
  listApprovalsSummary(roomId: string, resolvedLimit = 30): ApprovalRequest[] {
    const safeLimit = Math.min(Math.max(Math.round(resolvedLimit), 0), 200);
    const selectCols = `
      id, room_id, agent_id, agent_name, worktree_id, command, cwd, action_type,
      risk_level, risk_reasons_json, status, decision_note, exit_code, created_at, resolved_at,
      CASE WHEN output IS NOT NULL AND length(output) > 512 THEN substr(output, 1, 512) ELSE output END AS output,
      CASE WHEN output IS NOT NULL AND length(output) > 512 THEN 1 ELSE 0 END AS output_truncated
    `;
    const activeRows = this.queryAll(
      `SELECT ${selectCols}
       FROM approvals
       WHERE room_id = ? AND status IN ('pending', 'executing')
       ORDER BY created_at DESC`,
      [roomId]
    );
    const resolvedRows =
      safeLimit > 0
        ? this.queryAll(
            `SELECT ${selectCols}
             FROM approvals
             WHERE room_id = ? AND status NOT IN ('pending', 'executing')
             ORDER BY COALESCE(resolved_at, created_at) DESC, created_at DESC
             LIMIT ?`,
            [roomId, safeLimit]
          )
        : [];
    return [...activeRows, ...resolvedRows]
      .map((r) => this.mapApproval(r))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  }

  getApprovalOutput(approvalId: string): ApprovalOutputResult | null {
    const row = this.queryOne<{ id: string; output: string | null }>(
      'SELECT id, output FROM approvals WHERE id = ?',
      [approvalId]
    );
    if (!row) return null;
    const output = row.output !== null && row.output !== undefined ? String(row.output) : null;
    return {
      approvalId: String(row.id),
      output,
      truncated: Boolean(output && output.endsWith('…(已归档截断)')),
    };
  }

  getApproval(approvalId: string): ApprovalRequest | null {
    const row = this.queryOne('SELECT * FROM approvals WHERE id = ?', [approvalId]);
    return row ? this.mapApproval(row) : null;
  }

  createApproval(input: CreateApprovalInput): ApprovalRequest {
    const id = makeId('appr');
    const now = nowIso();
    const status = input.status ?? 'pending';
    let worktreeId = input.worktreeId ?? null;
    if (!worktreeId && input.cwd) {
      const normalizedCwd = path.resolve(input.cwd);
      const roomWts = this.listWorktrees(input.roomId);
      const matched = roomWts.find((w) => {
        if (!w.worktreePath) return false;
        const wtResolved = path.resolve(w.worktreePath);
        return normalizedCwd === wtResolved || normalizedCwd.startsWith(`${wtResolved}${path.sep}`);
      });
      if (matched) worktreeId = matched.id;
    }
    if (!worktreeId && input.agentId) {
      worktreeId = this.getAgent(input.agentId)?.activeWorktreeId ?? null;
    }
    this.run(
      `INSERT INTO approvals (id, room_id, agent_id, agent_name, worktree_id, command, cwd, action_type, risk_level, risk_reasons_json, status, decision_note, output, exit_code, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
      [
        id,
        input.roomId,
        input.agentId,
        input.agentName,
        worktreeId,
        input.command,
        input.cwd,
        input.actionType,
        input.riskLevel,
        JSON.stringify(input.riskReasons),
        status,
        now,
        status === 'pending' ? null : now,
      ]
    );
    this.persist();
    return this.getApproval(id)!;
  }

  updateApproval(
    approvalId: string,
    patch: Partial<{
      command: string;
      status: ApprovalStatus;
      decisionNote: string | null;
      output: string | null;
      exitCode: number | null;
      resolvedAt: string | null;
    }>
  ): ApprovalRequest | null {
    const current = this.getApproval(approvalId);
    if (!current) return null;
    const next: ApprovalRequest = { ...current, ...patch };
    this.run(
      `UPDATE approvals SET command=?, status=?, decision_note=?, output=?, exit_code=?, resolved_at=? WHERE id=?`,
      [
        next.command,
        next.status,
        next.decisionNote,
        next.output,
        next.exitCode,
        next.resolvedAt,
        approvalId,
      ]
    );
    this.persist();
    return this.getApproval(approvalId);
  }

  // ---------- Tasks ----------
  listTasks(roomId: string): TaskItem[] {
    return this.queryAll('SELECT * FROM tasks WHERE room_id = ? ORDER BY created_at ASC', [roomId]).map((r) =>
      this.mapTask(r)
    );
  }

  getTask(taskId: string): TaskItem | null {
    const row = this.queryOne('SELECT * FROM tasks WHERE id = ?', [taskId]);
    return row ? this.mapTask(row) : null;
  }

  createTask(input: {
    roomId: string;
    title: string;
    description?: string;
    modelRequest?: string;
    modelActual?: string;
    assignedAgentId?: string | null;
    createdBy: string;
    worktreeBranch?: string | null;
    worktreeId?: string | null;
    baseBranch?: string | null;
  }): TaskItem {
    const id = makeId('task');
    const now = nowIso();
    this.run(
      `INSERT INTO tasks (id, room_id, title, description, assigned_agent_id, model_request, model_actual, created_by, status, worktree_branch, worktree_id, base_branch, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?)`,
      [
        id,
        input.roomId,
        input.title.trim(),
        input.description ?? '',
        input.assignedAgentId ?? null,
        input.modelRequest ?? '',
        input.modelActual ?? '',
        input.createdBy,
        input.worktreeBranch ?? null,
        input.worktreeId ?? null,
        input.baseBranch ?? null,
        now,
        now,
      ]
    );
    this.persist();
    const row = this.queryOne('SELECT * FROM tasks WHERE id = ?', [id]);
    return this.mapTask(row!);
  }

  updateTask(
    taskId: string,
    patch: Partial<{
      title: string;
      description: string;
      modelRequest: string;
      modelActual: string;
      assignedAgentId: string | null;
      status: TaskStatus;
      worktreeBranch: string | null;
      worktreeId: string | null;
      baseBranch: string | null;
    }>
  ): TaskItem | null {
    const row = this.queryOne('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (!row) return null;
    const current = this.mapTask(row);
    const definedPatch = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined)
    ) as typeof patch;
    // A same-millisecond manual change must invalidate an outstanding delivery receipt.
    const now = new Date(Math.max(Date.now(), (Date.parse(current.updatedAt) || 0) + 1)).toISOString();
    const nextStatus = definedPatch.status ?? current.status;
    const completedAt =
      nextStatus === 'done'
        ? current.status === 'done'
          ? (current.completedAt ?? now)
          : now
        : null;
    const next: TaskItem = {
      ...current,
      ...definedPatch,
      completedAt,
      updatedAt: now,
    };
    this.run(
      `UPDATE tasks SET title=?, description=?, assigned_agent_id=?, model_request=?, model_actual=?, status=?, worktree_branch=?, worktree_id=?, base_branch=?, completed_at=?, updated_at=? WHERE id=?`,
      [
        next.title,
        next.description,
        next.assignedAgentId,
        next.modelRequest ?? '',
        next.modelActual ?? '',
        next.status,
        next.worktreeBranch,
        next.worktreeId ?? null,
        next.baseBranch ?? null,
        next.completedAt ?? null,
        next.updatedAt,
        taskId,
      ]
    );
    this.persist();
    const updated = this.queryOne('SELECT * FROM tasks WHERE id = ?', [taskId]);
    return updated ? this.mapTask(updated) : null;
  }

  deleteTask(taskId: string): void {
    this.run('DELETE FROM tasks WHERE id = ?', [taskId]);
    this.persist();
  }

  // ---------- Usage Records & Project History ----------
  recordUsage(input: {
    roomId: string;
    taskId?: string | null;
    agentId?: string | null;
    agentName: string;
    provider?: string;
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
    reasoningTokens?: number;
    totalTokens?: number;
    costUsd?: number | null;
    quotaPrimaryDeltaPct?: number | null;
    quotaSecondaryDeltaPct?: number | null;
    balanceDelta?: number | null;
    balanceCurrency?: string | null;
    durationMs?: number | null;
    source?: UsageSource;
    messageId?: number | null;
    createdAt?: string;
  }): UsageRecord {
    const id = makeId('usg');
    const createdAt = input.createdAt ?? nowIso();
    const norm = normalizeTokenUsage({
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      cachedInputTokens: input.cachedInputTokens,
      cacheWriteTokens: input.cacheWriteTokens,
      reasoningTokens: input.reasoningTokens,
      totalTokens: input.totalTokens,
      costUsd: input.costUsd,
    });
    const safeDelta = (v: number | null | undefined): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(4)) : null;
    const safeDuration =
      typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) && input.durationMs >= 0
        ? Math.round(input.durationMs)
        : null;
    // Validate optional foreign keys so stale IDs never violate FK constraints
    const validTaskId =
      input.taskId && this.queryOne('SELECT id FROM tasks WHERE id = ?', [input.taskId])
        ? input.taskId
        : null;
    const validAgentId =
      input.agentId && this.queryOne('SELECT id FROM agents WHERE id = ?', [input.agentId])
        ? input.agentId
        : null;

    this.run(
      `INSERT INTO usage_records (
         id, room_id, task_id, agent_id, agent_name, provider, model,
         input_tokens, output_tokens, cached_input_tokens, cache_write_tokens, reasoning_tokens, total_tokens,
         cost_usd, quota_primary_delta_pct, quota_secondary_delta_pct, balance_delta, balance_currency,
         duration_ms, source, message_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.roomId,
        validTaskId,
        validAgentId,
        input.agentName.trim() || 'Agent',
        input.provider ?? '',
        input.model ?? '',
        norm.inputTokens,
        norm.outputTokens,
        norm.cachedInputTokens,
        norm.cacheWriteTokens,
        norm.reasoningTokens,
        norm.totalTokens,
        norm.costUsd ?? null,
        safeDelta(input.quotaPrimaryDeltaPct),
        safeDelta(input.quotaSecondaryDeltaPct),
        safeDelta(input.balanceDelta),
        input.balanceCurrency ?? null,
        safeDuration,
        input.source ?? 'adapter',
        input.messageId ?? null,
        createdAt,
      ]
    );
    this.persist();
    const row = this.queryOne('SELECT * FROM usage_records WHERE id = ?', [id]);
    return this.mapUsageRecord(row!);
  }

  listUsageRecords(options: {
    roomId?: string;
    roomIds?: string[];
    taskId?: string;
    agentId?: string;
    sinceIso?: string;
    limit?: number;
  } = {}): UsageRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (options.roomId) {
      clauses.push('room_id = ?');
      params.push(options.roomId);
    } else if (options.roomIds && options.roomIds.length > 0) {
      clauses.push(`room_id IN (${options.roomIds.map(() => '?').join(', ')})`);
      params.push(...options.roomIds);
    }
    if (options.taskId) {
      clauses.push('task_id = ?');
      params.push(options.taskId);
    }
    if (options.agentId) {
      clauses.push('agent_id = ?');
      params.push(options.agentId);
    }
    if (options.sinceIso) {
      clauses.push('created_at >= ?');
      params.push(options.sinceIso);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql =
      typeof options.limit === 'number' && options.limit > 0
        ? `LIMIT ${Math.min(Math.round(options.limit), 5000)}`
        : '';
    return this.queryAll(
      `SELECT * FROM usage_records ${where} ORDER BY created_at DESC ${limitSql}`,
      params
    ).map((r) => this.mapUsageRecord(r));
  }

  private aggregateMembersFromRecords(records: UsageRecord[]): MemberUsageSummary[] {
    const map = new Map<
      string,
      {
        summary: MemberUsageSummary;
        taskIds: Set<string>;
      }
    >();
    const addOpt = (a: number | null, b: number | null): number | null => {
      if (a === null && b === null) return null;
      return Number(((a ?? 0) + (b ?? 0)).toFixed(4));
    };

    for (const rec of records) {
      const key = (rec.agentName || rec.agentId || 'unknown').trim().toLowerCase();
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          summary: {
            ...emptyTokenUsage(),
            agentId: rec.agentId,
            agentName: rec.agentName,
            provider: rec.provider,
            turnCount: 0,
            taskCount: 0,
            quotaPrimaryDeltaPct: null,
            quotaSecondaryDeltaPct: null,
            balanceDelta: null,
            balanceCurrency: null,
            lastModel: rec.model,
            lastUsedAt: rec.createdAt,
          },
          taskIds: new Set<string>(),
        };
        map.set(key, bucket);
      }
      const combined = addTokenUsage(bucket.summary, rec);
      bucket.summary = {
        ...bucket.summary,
        ...combined,
        agentId: bucket.summary.agentId ?? rec.agentId,
        provider: bucket.summary.provider || rec.provider,
        turnCount: bucket.summary.turnCount + 1,
        quotaPrimaryDeltaPct: addOpt(bucket.summary.quotaPrimaryDeltaPct, rec.quotaPrimaryDeltaPct),
        quotaSecondaryDeltaPct: addOpt(bucket.summary.quotaSecondaryDeltaPct, rec.quotaSecondaryDeltaPct),
        balanceDelta: addOpt(bucket.summary.balanceDelta, rec.balanceDelta),
        balanceCurrency: bucket.summary.balanceCurrency ?? rec.balanceCurrency,
        lastModel:
          !bucket.summary.lastUsedAt || rec.createdAt >= bucket.summary.lastUsedAt
            ? rec.model || bucket.summary.lastModel
            : bucket.summary.lastModel,
        lastUsedAt:
          !bucket.summary.lastUsedAt || rec.createdAt >= bucket.summary.lastUsedAt
            ? rec.createdAt
            : bucket.summary.lastUsedAt,
      };
      if (rec.taskId) {
        bucket.taskIds.add(rec.taskId);
      }
    }

    return Array.from(map.values())
      .map((entry) => ({
        ...entry.summary,
        taskCount: entry.taskIds.size,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.turnCount - a.turnCount);
  }

  getRoomUsageSummary(roomId: string): RoomUsageSummary {
    const addOpt = (a: number | null, b: number | null): number | null => {
      if (a === null && b === null) return null;
      return Number(((a ?? 0) + (b ?? 0)).toFixed(4));
    };
    const parseOptNum = (v: unknown, decimals?: number): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return decimals !== undefined ? Number(n.toFixed(decimals)) : n;
    };

    const groupedRows = this.queryAll<{
      task_id: string | null;
      member_key: string;
      agent_id: string | null;
      agent_name: string | null;
      provider: string | null;
      turn_count: number;
      input_tokens: number;
      output_tokens: number;
      cached_input_tokens: number;
      cache_write_tokens: number;
      reasoning_tokens: number;
      total_tokens: number;
      cost_usd: number | null;
      quota_primary_delta_pct: number | null;
      quota_secondary_delta_pct: number | null;
      balance_delta: number | null;
      balance_currency: string | null;
      last_used_at: string | null;
      last_model: string | null;
    }>(
      `SELECT
         u.task_id AS task_id,
         LOWER(TRIM(COALESCE(NULLIF(u.agent_name, ''), NULLIF(u.agent_id, ''), 'unknown'))) AS member_key,
         MAX(u.agent_id) AS agent_id,
         COALESCE(
           (SELECT u2.agent_name FROM usage_records u2
            WHERE u2.room_id = u.room_id
              AND ((u2.task_id IS NULL AND u.task_id IS NULL) OR u2.task_id = u.task_id)
              AND LOWER(TRIM(COALESCE(NULLIF(u2.agent_name, ''), NULLIF(u2.agent_id, ''), 'unknown'))) =
                  LOWER(TRIM(COALESCE(NULLIF(u.agent_name, ''), NULLIF(u.agent_id, ''), 'unknown')))
            ORDER BY u2.created_at DESC LIMIT 1),
           MAX(u.agent_name)
         ) AS agent_name,
         MAX(NULLIF(u.provider, '')) AS provider,
         COUNT(*) AS turn_count,
         COALESCE(SUM(u.input_tokens), 0) AS input_tokens,
         COALESCE(SUM(u.output_tokens), 0) AS output_tokens,
         COALESCE(SUM(u.cached_input_tokens), 0) AS cached_input_tokens,
         COALESCE(SUM(u.cache_write_tokens), 0) AS cache_write_tokens,
         COALESCE(SUM(u.reasoning_tokens), 0) AS reasoning_tokens,
         COALESCE(SUM(u.total_tokens), 0) AS total_tokens,
         SUM(u.cost_usd) AS cost_usd,
         SUM(u.quota_primary_delta_pct) AS quota_primary_delta_pct,
         SUM(u.quota_secondary_delta_pct) AS quota_secondary_delta_pct,
         SUM(u.balance_delta) AS balance_delta,
         MAX(u.balance_currency) AS balance_currency,
         MAX(u.created_at) AS last_used_at,
         (SELECT u2.model FROM usage_records u2
          WHERE u2.room_id = u.room_id
            AND ((u2.task_id IS NULL AND u.task_id IS NULL) OR u2.task_id = u.task_id)
            AND LOWER(TRIM(COALESCE(NULLIF(u2.agent_name, ''), NULLIF(u2.agent_id, ''), 'unknown'))) =
                LOWER(TRIM(COALESCE(NULLIF(u.agent_name, ''), NULLIF(u.agent_id, ''), 'unknown')))
            AND u2.model != ''
          ORDER BY u2.created_at DESC LIMIT 1) AS last_model
       FROM usage_records u
       WHERE u.room_id = ?
       GROUP BY u.task_id, member_key`,
      [roomId]
    );

    let totals = emptyTokenUsage();
    let totalTurnCount = 0;
    let totalPrimaryDelta: number | null = null;
    let totalSecondaryDelta: number | null = null;
    let totalBalanceDelta: number | null = null;
    let totalBalanceCurrency: string | null = null;

    let unassignedTotals = emptyTokenUsage();
    let unassignedTurnCount = 0;
    const unassignedMembers: MemberUsageSummary[] = [];

    const roomMemberMap = new Map<string, MemberUsageSummary>();
    const byTask: Record<string, TaskUsageSummary> = {};

    for (const row of groupedRows) {
      const tokens = {
        inputTokens: Number(row.input_tokens ?? 0),
        outputTokens: Number(row.output_tokens ?? 0),
        cachedInputTokens: Number(row.cached_input_tokens ?? 0),
        cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
        reasoningTokens: Number(row.reasoning_tokens ?? 0),
        totalTokens: Number(row.total_tokens ?? 0),
        costUsd: parseOptNum(row.cost_usd, 6),
      };
      const turnCount = Number(row.turn_count ?? 0);
      const pDelta = parseOptNum(row.quota_primary_delta_pct, 4);
      const sDelta = parseOptNum(row.quota_secondary_delta_pct, 4);
      const bDelta = parseOptNum(row.balance_delta, 4);
      const bCur = row.balance_currency ? String(row.balance_currency) : null;
      const lastUsedAt = row.last_used_at ? String(row.last_used_at) : null;
      const lastModel = row.last_model ? String(row.last_model) : '';
      const taskId = row.task_id ? String(row.task_id) : null;

      const memberEntry: MemberUsageSummary = {
        ...tokens,
        agentId: row.agent_id ? String(row.agent_id) : null,
        agentName: String(row.agent_name ?? ''),
        provider: String(row.provider ?? ''),
        turnCount,
        taskCount: taskId ? 1 : 0,
        quotaPrimaryDeltaPct: pDelta,
        quotaSecondaryDeltaPct: sDelta,
        balanceDelta: bDelta,
        balanceCurrency: bCur,
        lastModel,
        lastUsedAt,
      };

      // Room totals
      totals = addTokenUsage(totals, tokens);
      totalTurnCount += turnCount;
      totalPrimaryDelta = addOpt(totalPrimaryDelta, pDelta);
      totalSecondaryDelta = addOpt(totalSecondaryDelta, sDelta);
      totalBalanceDelta = addOpt(totalBalanceDelta, bDelta);
      totalBalanceCurrency = totalBalanceCurrency ?? bCur;

      // Room-wide member summary
      const existingMember = roomMemberMap.get(row.member_key);
      if (!existingMember) {
        roomMemberMap.set(row.member_key, { ...memberEntry });
      } else {
        const combined = addTokenUsage(existingMember, tokens);
        const isNewer =
          Boolean(lastUsedAt) &&
          (!existingMember.lastUsedAt || lastUsedAt! >= existingMember.lastUsedAt);
        roomMemberMap.set(row.member_key, {
          ...existingMember,
          ...combined,
          agentId: existingMember.agentId ?? memberEntry.agentId,
          provider: existingMember.provider || memberEntry.provider,
          turnCount: existingMember.turnCount + turnCount,
          taskCount: existingMember.taskCount + (taskId ? 1 : 0),
          quotaPrimaryDeltaPct: addOpt(existingMember.quotaPrimaryDeltaPct, pDelta),
          quotaSecondaryDeltaPct: addOpt(existingMember.quotaSecondaryDeltaPct, sDelta),
          balanceDelta: addOpt(existingMember.balanceDelta, bDelta),
          balanceCurrency: existingMember.balanceCurrency ?? bCur,
          lastModel: isNewer && lastModel ? lastModel : existingMember.lastModel || lastModel,
          lastUsedAt: isNewer ? lastUsedAt : existingMember.lastUsedAt,
        });
      }

      if (taskId) {
        const existingTask = byTask[taskId];
        if (!existingTask) {
          byTask[taskId] = {
            ...tokens,
            taskId,
            turnCount,
            quotaPrimaryDeltaPct: pDelta,
            quotaSecondaryDeltaPct: sDelta,
            balanceDelta: bDelta,
            balanceCurrency: bCur,
            byMember: [memberEntry],
          };
        } else {
          const combined = addTokenUsage(existingTask, tokens);
          byTask[taskId] = {
            ...existingTask,
            ...combined,
            turnCount: existingTask.turnCount + turnCount,
            quotaPrimaryDeltaPct: addOpt(existingTask.quotaPrimaryDeltaPct, pDelta),
            quotaSecondaryDeltaPct: addOpt(existingTask.quotaSecondaryDeltaPct, sDelta),
            balanceDelta: addOpt(existingTask.balanceDelta, bDelta),
            balanceCurrency: existingTask.balanceCurrency ?? bCur,
            byMember: [...existingTask.byMember, memberEntry],
          };
        }
      } else {
        unassignedTotals = addTokenUsage(unassignedTotals, tokens);
        unassignedTurnCount += turnCount;
        unassignedMembers.push(memberEntry);
      }
    }

    const sortMembers = (list: MemberUsageSummary[]) =>
      list.sort((a, b) => b.totalTokens - a.totalTokens || b.turnCount - a.turnCount);

    for (const taskSummary of Object.values(byTask)) {
      sortMembers(taskSummary.byMember);
    }

    return {
      roomId,
      totals: {
        ...totals,
        turnCount: totalTurnCount,
        quotaPrimaryDeltaPct: totalPrimaryDelta,
        quotaSecondaryDeltaPct: totalSecondaryDelta,
        balanceDelta: totalBalanceDelta,
        balanceCurrency: totalBalanceCurrency,
      },
      byTask,
      byMember: sortMembers(Array.from(roomMemberMap.values())),
      unassigned: {
        ...unassignedTotals,
        turnCount: unassignedTurnCount,
        byMember: sortMembers(unassignedMembers),
      },
    };
  }

  getProjectRoomsForRoom(roomId: string): Room[] {
    const current = this.getRoom(roomId);
    if (!current) return [];
    const norm = current.repoPath ? normalizeProjectPath(current.repoPath) : '';
    if (!norm) return [current];
    const all = this.listRooms();
    const matched = all.filter(
      (r) => r.repoPath && normalizeProjectPath(r.repoPath) === norm
    );
    return matched.length > 0 ? matched : [current];
  }

  getProjectHistory(roomId: string, scope: 'project' | 'room'): ProjectHistorySnapshot | null {
    const currentRoom = this.getRoom(roomId);
    if (!currentRoom) return null;
    const projectRooms =
      scope === 'project' ? this.getProjectRoomsForRoom(roomId) : [currentRoom];
    const projectPath = currentRoom.repoPath ? normalizeProjectPath(currentRoom.repoPath) : null;
    const projectName = projectPath ? getProjectDisplayName(projectPath) : currentRoom.name;

    const addOpt = (a: number | null, b: number | null): number | null => {
      if (a === null && b === null) return null;
      return Number(((a ?? 0) + (b ?? 0)).toFixed(4));
    };

    const allRecords: UsageRecord[] = [];
    const entries: ProjectHistoryTaskEntry[] = [];
    const standaloneDeliverables: ProjectHistorySnapshot['standaloneDeliverables'] = [];
    const roomSummaries: ProjectHistorySnapshot['rooms'] = [];
    let totalTaskCount = 0;
    let totalDoneCount = 0;

    for (const r of projectRooms) {
      const agents = this.listAgents(r.id);
      const agentById = new Map(agents.map((a) => [a.id, a]));
      const tasks = this.listTasks(r.id);
      const messages = this.listMessages(r.id, 0);
      const roomUsage = this.getRoomUsageSummary(r.id);
      const roomRecords = this.listUsageRecords({ roomId: r.id });
      allRecords.push(...roomRecords);

      const sortedForCodes = [...tasks].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const codeByTaskId = new Map<string, string>();
      sortedForCodes.forEach((t, idx) => codeByTaskId.set(t.id, `T-${idx + 1}`));

      const matchedDeliverableMsgIds = new Set<number>();

      for (const task of tasks) {
        totalTaskCount += 1;
        if (task.status === 'done') totalDoneCount += 1;

        const assignee = task.assignedAgentId ? (agentById.get(task.assignedAgentId) ?? null) : null;
        const createdMs = Date.parse(task.createdAt);
        const endIso = task.completedAt || task.updatedAt;
        const endMs = Date.parse(endIso);
        const durationMs =
          task.status === 'done' && Number.isFinite(createdMs) && Number.isFinite(endMs)
            ? Math.max(0, endMs - createdMs)
            : null;

        const titleNeedle = task.title.trim();
        const taskDeliverables: TaskHistoryDeliverable[] = [];
        const relatedMessages: TaskHistoryRelatedMessage[] = [];

        for (const msg of messages) {
          if (msg.authorType === 'system') continue;
          const meta = msg.metadata ?? {};
          const explicitMatch =
            meta.dispatchedTaskId === task.id ||
            meta.taskId === task.id ||
            (Array.isArray(meta.dispatchedTaskIds) && meta.dispatchedTaskIds.includes(task.id));
          const hasTaskLink = [meta.dispatchedTaskId, meta.taskId, ...(Array.isArray(meta.dispatchedTaskIds) ? meta.dispatchedTaskIds : [])]
            .some(id => typeof id === 'string' && id.trim().length > 0);
          if (hasTaskLink && !explicitMatch) continue;
          const titleMatch = titleNeedle.length >= 3 && msg.body.includes(titleNeedle);

          const rawDeliverable =
            meta.deliverable && typeof meta.deliverable === 'object'
              ? (meta.deliverable as DeliverablePayload)
              : null;

          let windowDeliverableMatch = false;
          if (rawDeliverable && assignee && !explicitMatch) {
            const msgMs = Date.parse(msg.createdAt);
            const authorLow = msg.author.trim().toLowerCase();
            if (
              authorLow === assignee.name.trim().toLowerCase() &&
              Number.isFinite(msgMs) &&
              Number.isFinite(createdMs) &&
              msgMs >= createdMs - 60_000 &&
              (!Number.isFinite(endMs) || msgMs <= endMs + 5 * 60_000)
            ) {
              windowDeliverableMatch = true;
            }
          }

          if (!explicitMatch && !titleMatch && !windowDeliverableMatch) continue;

          if (rawDeliverable) {
            matchedDeliverableMsgIds.add(msg.id);
            taskDeliverables.push({
              messageId: msg.id,
              author: rawDeliverable.author || msg.author,
              summary: rawDeliverable.summary || '',
              filesModified: Array.isArray(rawDeliverable.filesModified)
                ? rawDeliverable.filesModified
                : [],
              artifacts: Array.isArray(rawDeliverable.artifacts) ? rawDeliverable.artifacts : [],
              verification: rawDeliverable.verification || '',
              knownIssues: rawDeliverable.knownIssues ?? null,
              createdAt: msg.createdAt,
            });
          }

          const cleanSnippet = msg.body.replace(/\s+/g, ' ').trim();
          relatedMessages.push({
            id: msg.id,
            author: msg.author,
            authorType: msg.authorType,
            snippet: cleanSnippet.length > 160 ? `${cleanSnippet.slice(0, 159)}…` : cleanSnippet,
            createdAt: msg.createdAt,
            isDeliverable: Boolean(rawDeliverable),
          });
        }

        entries.push({
          task,
          taskCode: codeByTaskId.get(task.id) ?? 'T-?',
          roomId: r.id,
          roomName: r.name,
          isCurrentRoom: r.id === roomId,
          assigneeName: assignee?.name ?? null,
          assigneeColor: assignee?.color ?? null,
          assigneeProvider: assignee?.provider ?? null,
          durationMs,
          deliverables: taskDeliverables.slice(-4),
          relatedMessages: relatedMessages.slice(-6).reverse(),
          usage: roomUsage.byTask[task.id] ?? null,
        });
      }

      for (const msg of messages) {
        if (matchedDeliverableMsgIds.has(msg.id)) continue;
        const rawDeliverable =
          msg.metadata?.deliverable && typeof msg.metadata.deliverable === 'object'
            ? (msg.metadata.deliverable as DeliverablePayload)
            : null;
        if (!rawDeliverable) continue;
        standaloneDeliverables.push({
          messageId: msg.id,
          roomId: r.id,
          roomName: r.name,
          author: rawDeliverable.author || msg.author,
          deliverable: rawDeliverable,
          createdAt: msg.createdAt,
        });
      }

      roomSummaries.push({
        id: r.id,
        name: r.name,
        status: r.status,
        taskCount: tasks.length,
        doneCount: tasks.filter((t) => t.status === 'done').length,
        totalTokens: roomUsage.totals.totalTokens,
      });
    }

    entries.sort((a, b) => {
      const timeA = Date.parse(a.task.completedAt || a.task.updatedAt || a.task.createdAt) || 0;
      const timeB = Date.parse(b.task.completedAt || b.task.updatedAt || b.task.createdAt) || 0;
      return timeB - timeA;
    });

    standaloneDeliverables.sort(
      (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
    );

    let totals = emptyTokenUsage();
    let totalPrimaryDelta: number | null = null;
    let totalSecondaryDelta: number | null = null;
    let totalBalanceDelta: number | null = null;
    let totalBalanceCurrency: string | null = null;
    let unassignedTotals = emptyTokenUsage();
    let unassignedTurns = 0;

    for (const rec of allRecords) {
      totals = addTokenUsage(totals, rec);
      totalPrimaryDelta = addOpt(totalPrimaryDelta, rec.quotaPrimaryDeltaPct);
      totalSecondaryDelta = addOpt(totalSecondaryDelta, rec.quotaSecondaryDeltaPct);
      totalBalanceDelta = addOpt(totalBalanceDelta, rec.balanceDelta);
      totalBalanceCurrency = totalBalanceCurrency ?? rec.balanceCurrency;
      if (!rec.taskId) {
        unassignedTotals = addTokenUsage(unassignedTotals, rec);
        unassignedTurns += 1;
      }
    }

    return {
      scope: scope === 'project' && Boolean(projectPath) ? 'project' : 'room',
      projectPath,
      projectName,
      roomCount: projectRooms.length,
      rooms: roomSummaries,
      entries,
      standaloneDeliverables: standaloneDeliverables.slice(0, 30),
      usageTotals: {
        ...totals,
        turnCount: allRecords.length,
        taskCount: totalTaskCount,
        doneCount: totalDoneCount,
        quotaPrimaryDeltaPct: totalPrimaryDelta,
        quotaSecondaryDeltaPct: totalSecondaryDelta,
        balanceDelta: totalBalanceDelta,
        balanceCurrency: totalBalanceCurrency,
      },
      memberBreakdown: this.aggregateMembersFromRecords(allRecords),
      unassignedUsage: {
        ...unassignedTotals,
        turnCount: unassignedTurns,
      },
    };
  }

  // ---------- Consult Jobs ----------
  private mapConsultJob(row: Record<string, unknown>): ConsultJobRecord {
    let targets: string[] = [];
    let results: ConsultAgentResult[] = [];
    try {
      const parsed = JSON.parse(String(row.targets_json ?? '[]'));
      if (Array.isArray(parsed)) targets = parsed.map((v) => String(v));
    } catch {
      targets = [];
    }
    try {
      const parsed = JSON.parse(String(row.results_json ?? '[]'));
      if (Array.isArray(parsed)) results = parsed as ConsultAgentResult[];
    } catch {
      results = [];
    }
    const rawStatus = String(row.status ?? 'running');
    const status: ConsultJobRecord['status'] =
      rawStatus === 'completed' || rawStatus === 'partial_error' || rawStatus === 'error'
        ? rawStatus
        : 'running';
    return {
      jobId: String(row.job_id),
      roomId: String(row.room_id),
      caller: String(row.caller),
      targets,
      status,
      results,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  upsertConsultJob(job: ConsultJobRecord): ConsultJobRecord {
    this.run(
      `INSERT INTO consult_jobs (job_id, room_id, caller, targets_json, status, results_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(job_id) DO UPDATE SET
         status = excluded.status,
         results_json = excluded.results_json,
         updated_at = excluded.updated_at`,
      [
        job.jobId,
        job.roomId,
        job.caller,
        JSON.stringify(job.targets),
        job.status,
        JSON.stringify(job.results),
        job.createdAt,
        job.updatedAt,
      ]
    );
    // Keep SQLite bounded for historical finished jobs while NEVER pruning running jobs
    if (job.status !== 'running') {
      this.run(
        `DELETE FROM consult_jobs
         WHERE status != 'running'
           AND job_id NOT IN (
             SELECT job_id FROM consult_jobs
             WHERE status != 'running'
             ORDER BY updated_at DESC
             LIMIT 500
           )`
      );
    }
    this.persist();
    return this.getConsultJob(job.jobId) ?? job;
  }

  getConsultJob(jobId: string): ConsultJobRecord | null {
    const row = this.queryOne('SELECT * FROM consult_jobs WHERE job_id = ?', [jobId.trim()]);
    return row ? this.mapConsultJob(row) : null;
  }

  listConsultJobs(roomId?: string, limit = 50): ConsultJobRecord[] {
    const capped = Math.min(Math.max(limit, 1), 200);
    if (roomId) {
      return this.queryAll(
        'SELECT * FROM consult_jobs WHERE room_id = ? ORDER BY updated_at DESC LIMIT ?',
        [roomId, capped]
      ).map((r) => this.mapConsultJob(r));
    }
    return this.queryAll(
      'SELECT * FROM consult_jobs ORDER BY updated_at DESC LIMIT ?',
      [capped]
    ).map((r) => this.mapConsultJob(r));
  }

  markInterruptedConsultJobsOnStartup(): number {
    const runningRows = this.queryAll(
      "SELECT * FROM consult_jobs WHERE status = 'running'"
    );
    if (runningRows.length === 0) return 0;
    const now = nowIso();
    let updatedCount = 0;
    for (const row of runningRows) {
      const job = this.mapConsultJob(row);
      const agentsByName = new Map(
        this.listAgents(job.roomId).map((a) => [a.name.toLowerCase(), a])
      );
      const nextResults: ConsultAgentResult[] = job.results.map((r) => {
        const latestAgent = agentsByName.get(r.agentName.toLowerCase());
        if (r.status !== 'running') {
          return {
            ...r,
            sessionId: latestAgent?.sessionId ?? r.sessionId ?? null,
            worktreePath: latestAgent?.worktreePath ?? r.worktreePath ?? null,
            branchName: latestAgent?.branchName ?? r.branchName ?? null,
          };
        }
        return {
          ...r,
          status: 'error',
          error:
            r.error ||
            'Ukihashi 在任务执行期间重启，后台执行已中断（队员会话 ID 已保留，可重新调用 ukihashi_ask_agent 续接上下文）。',
          sessionId: latestAgent?.sessionId ?? r.sessionId ?? null,
          worktreePath: latestAgent?.worktreePath ?? r.worktreePath ?? null,
          branchName: latestAgent?.branchName ?? r.branchName ?? null,
        };
      });
      const completedCount = nextResults.filter((r) => r.status === 'completed').length;
      const nextStatus: ConsultJobRecord['status'] =
        completedCount > 0 ? 'partial_error' : 'error';
      this.run(
        'UPDATE consult_jobs SET status = ?, results_json = ?, updated_at = ? WHERE job_id = ?',
        [nextStatus, JSON.stringify(nextResults), now, job.jobId]
      );
      updatedCount += 1;
    }
    this.flushNow();
    return updatedCount;
  }

  // ---------- Settings / Policy ----------
  getPolicyConfig(): PolicyConfig {
    const row = this.queryOne<{ value_json: string }>('SELECT value_json FROM settings WHERE key = ?', [
      'policy_config',
    ]);
    if (!row) return { ...DEFAULT_POLICY_CONFIG };
    try {
      return { ...DEFAULT_POLICY_CONFIG, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_POLICY_CONFIG };
    }
  }

  setPolicyConfig(policy: PolicyConfig): PolicyConfig {
    this.run('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)', [
      'policy_config',
      JSON.stringify(policy),
    ]);
    this.persist();
    return this.getPolicyConfig();
  }

  // An IPC save may carry empty placeholders from an earlier failed read,
  // even when a later read (e.g. the pre-save settings comparison) succeeds.
  private unreadableSettingsKeys = new Set<string>();

  private readSettingsKey(stored: string): string {
    const value = this.decryptSecret(stored);
    if (!value && stored.startsWith(SECRET_PREFIX)) this.unreadableSettingsKeys.add(stored);
    return value;
  }

  getAppSettings(): AppSettings {
    const row = this.queryOne<{ value_json: string }>('SELECT value_json FROM settings WHERE key = ?', [
      'app_settings',
    ]);
    if (!row) {
      return {
        ...DEFAULT_APP_SETTINGS,
        cliOverrides: { ...DEFAULT_APP_SETTINGS.cliOverrides },
        providerBinaryOverrides: {},
        providerPreferences: {},
        customProviders: [],
        apiDefaults: { ...DEFAULT_APP_SETTINGS.apiDefaults },
        apiProviders: {},
        remoteBridge: { ...DEFAULT_APP_SETTINGS.remoteBridge },
        orchestration: { ...DEFAULT_APP_SETTINGS.orchestration },
      };
    }
    try {
      const parsed = JSON.parse(row.value_json) as Partial<AppSettings>;
      return {
        ...DEFAULT_APP_SETTINGS,
        ...parsed,
        language: normalizeLanguagePreference(parsed.language),
        cliOverrides: {
          ...DEFAULT_APP_SETTINGS.cliOverrides,
          ...(parsed.cliOverrides ?? {}),
        },
        providerBinaryOverrides: { ...(parsed.providerBinaryOverrides ?? {}) },
        providerPreferences: { ...(parsed.providerPreferences ?? {}) },
        customProviders: Array.isArray(parsed.customProviders)
          ? parsed.customProviders.map((cp) => ({
              ...cp,
              apiKey: cp.apiKey ? this.readSettingsKey(cp.apiKey) : '',
            }))
          : [],
        apiDefaults: {
          ...DEFAULT_APP_SETTINGS.apiDefaults,
          ...(parsed.apiDefaults ?? {}),
          openaiApiKey: this.readSettingsKey(parsed.apiDefaults?.openaiApiKey ?? ''),
          geminiApiKey: this.readSettingsKey(parsed.apiDefaults?.geminiApiKey ?? ''),
        },
        apiProviders: Object.fromEntries(
          Object.entries(parsed.apiProviders ?? {}).map(([k, v]) => [
            k,
            {
              apiKey: this.readSettingsKey(v?.apiKey ?? ''),
              baseUrl: v?.baseUrl ?? '',
              model: v?.model ?? '',
            },
          ])
        ),
        remoteBridge: {
          ...DEFAULT_APP_SETTINGS.remoteBridge,
          ...(parsed.remoteBridge ?? {}),
        },
        orchestration: {
          ...DEFAULT_APP_SETTINGS.orchestration,
          ...(parsed.orchestration ?? {}),
        },
      };
    } catch {
      return {
        ...DEFAULT_APP_SETTINGS,
        cliOverrides: { ...DEFAULT_APP_SETTINGS.cliOverrides },
        providerBinaryOverrides: {},
        providerPreferences: {},
        customProviders: [],
        apiDefaults: { ...DEFAULT_APP_SETTINGS.apiDefaults },
        apiProviders: {},
        remoteBridge: { ...DEFAULT_APP_SETTINGS.remoteBridge },
        orchestration: { ...DEFAULT_APP_SETTINGS.orchestration },
      };
    }
  }

  setAppSettings(next: AppSettings): AppSettings {
    const normalized: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      ...next,
      language: normalizeLanguagePreference(next.language),
      cliOverrides: {
        ...DEFAULT_APP_SETTINGS.cliOverrides,
        ...(next.cliOverrides ?? {}),
      },
      providerBinaryOverrides: { ...(next.providerBinaryOverrides ?? {}) },
      providerPreferences: { ...(next.providerPreferences ?? {}) },
      customProviders: Array.isArray(next.customProviders) ? next.customProviders : [],
      apiDefaults: {
        ...DEFAULT_APP_SETTINGS.apiDefaults,
        ...(next.apiDefaults ?? {}),
      },
      apiProviders: { ...(next.apiProviders ?? {}) },
      remoteBridge: {
        ...DEFAULT_APP_SETTINGS.remoteBridge,
        ...(next.remoteBridge ?? {}),
      },
      orchestration: {
        ...DEFAULT_APP_SETTINGS.orchestration,
        ...(next.orchestration ?? {}),
      },
    };
    const row = this.queryOne<{ value_json: string }>('SELECT value_json FROM settings WHERE key = ?', [
      'app_settings',
    ]);
    const previous: Partial<AppSettings> = row ? JSON.parse(row.value_json) : {};
    const saveKey = (value: string | undefined, original?: string) => {
      if (original?.startsWith(SECRET_PREFIX)) {
        if (!value && this.unreadableSettingsKeys.has(original)) return original;
        const plain = this.decryptSecret(original);
        if ((!value && !plain) || value === plain) return original;
      }
      return this.encryptSecret(value ?? '');
    };
    const stored: AppSettings = {
      ...normalized,
      customProviders: (normalized.customProviders ?? []).map((cp) => ({
        ...cp,
        apiKey: saveKey(cp.apiKey, previous.customProviders?.find((item) => item.id === cp.id)?.apiKey),
      })),
      apiDefaults: {
        ...normalized.apiDefaults,
        openaiApiKey: saveKey(normalized.apiDefaults.openaiApiKey, previous.apiDefaults?.openaiApiKey),
        geminiApiKey: saveKey(normalized.apiDefaults.geminiApiKey, previous.apiDefaults?.geminiApiKey),
      },
      apiProviders: Object.fromEntries(
        Object.entries(normalized.apiProviders ?? {}).map(([k, v]) => [
          k,
          {
            apiKey: saveKey(v?.apiKey, previous.apiProviders?.[k]?.apiKey),
            baseUrl: v?.baseUrl ?? '',
            model: v?.model ?? '',
          },
        ])
      ),
    };
    this.run('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)', [
      'app_settings',
      JSON.stringify(stored),
    ]);
    this.persist();
    this.unreadableSettingsKeys.clear();
    return this.getAppSettings();
  }

  ensureRemoteToken(): string {
    const current = this.getAppSettings();
    if (current.remoteBridge.token && current.remoteBridge.token.trim().length >= 16) {
      return current.remoteBridge.token;
    }
    const token = `uki_${crypto.randomBytes(16).toString('hex')}`;
    this.setAppSettings({
      ...current,
      remoteBridge: {
        ...current.remoteBridge,
        token,
      },
    });
    return token;
  }

  rotateRemoteToken(): AppSettings {
    const current = this.getAppSettings();
    const token = `uki_${crypto.randomBytes(16).toString('hex')}`;
    return this.setAppSettings({
      ...current,
      remoteBridge: {
        ...current.remoteBridge,
        token,
      },
    });
  }

  getPairedTokens<T = unknown>(): T[] {
    const row = this.queryOne<{ value_json: string }>(
      'SELECT value_json FROM settings WHERE key = ?',
      ['mcp_paired_tokens']
    );
    if (!row) return [];
    try {
      const parsed = JSON.parse(row.value_json);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  setPairedTokens(tokens: unknown[]): void {
    this.run('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)', [
      'mcp_paired_tokens',
      JSON.stringify(tokens),
    ]);
    this.persist();
  }

  ensureLocalToken(): string {
    const row = this.queryOne<{ value_json: string }>('SELECT value_json FROM settings WHERE key = ?', [
      'local_bridge_token',
    ]);
    if (row) {
      try {
        const existing = JSON.parse(row.value_json) as unknown;
        if (typeof existing === 'string' && existing.trim().length >= 16) {
          return existing;
        }
      } catch {
        // regenerate below
      }
    }
    return this.rotateLocalToken();
  }

  rotateLocalToken(): string {
    const token = `uki_local_${crypto.randomBytes(24).toString('hex')}`;
    this.run('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)', [
      'local_bridge_token',
      JSON.stringify(token),
    ]);
    this.persist();
    return token;
  }

  getActiveRoomId(): string | null {
    const row = this.queryOne<{ value_json: string }>('SELECT value_json FROM settings WHERE key = ?', [
      'active_room_id',
    ]);
    if (row) {
      const id = JSON.parse(row.value_json) as string;
      if (this.getRoom(id)) return id;
    }
    return this.listRooms()[0]?.id ?? null;
  }

  setActiveRoomId(roomId: string | null): void {
    if (!roomId) {
      this.run('DELETE FROM settings WHERE key = ?', ['active_room_id']);
      this.persist();
      return;
    }
    this.run('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)', [
      'active_room_id',
      JSON.stringify(roomId),
    ]);
    this.persist();
  }

  // ---------- Legacy ReviewRoom Importer ----------
  importLegacyReviewRoom(sqliteFilePath: string, roomName?: string): { room: Room; importedCount: number } {
    if (!fs.existsSync(sqliteFilePath)) {
      throw new Error(`找不到 SQLite 文件: ${sqliteFilePath}`);
    }
    const legacyDb = this.backend.openReadOnly(sqliteFilePath);

    try {
      const legacyRows = legacyDb
        .queryAll<Record<string, unknown>>(
          'SELECT id, author, body, reply, created FROM messages ORDER BY id ASC'
        )
        .map((obj) => ({
          id: Number(obj.id),
          author: String(obj.author),
          body: String(obj.body),
          reply: obj.reply !== null && obj.reply !== undefined ? Number(obj.reply) : null,
          created: String(obj.created),
        }));

      const room = this.createRoom({
        name: roomName?.trim() || `导入评审室 · ${path.basename(path.dirname(sqliteFilePath))}`,
        description: `从 ${sqliteFilePath} 导入 (${legacyRows.length} 条记录)`,
        mode: 'peer',
        peerStrategy: 'mention',
        maxAutoTurns: 12,
      });

      const palette = ['#10B981', '#6366F1', '#F59E0B', '#EC4899'];
      const uniqueAuthors = Array.from(
        new Set(legacyRows.map((r) => r.author).filter((a) => a !== '用户' && a !== 'User'))
      );

      uniqueAuthors.forEach((author, idx) => {
        this.createAgent({
          roomId: room.id,
          name: author,
          role: 'peer',
          provider: 'mcp_external',
          color: palette[idx % palette.length],
          systemPrompt: `导入自旧评审室的 ${author} 角色。`,
        });
      });

      const idMap = new Map<number, number>();
      let maxMsgId = 0;

      for (const row of legacyRows) {
        const isUser = row.author === '用户' || row.author.toLowerCase() === 'user';
        const mappedReply = row.reply !== null ? (idMap.get(row.reply) ?? null) : null;
        const inserted = this.createMessage({
          roomId: room.id,
          author: row.author,
          authorType: isUser ? 'user' : 'agent',
          body: row.body,
          replyTo: mappedReply,
          mentions: [],
          metadata: { importedFromId: row.id },
          createdAt: row.created,
        });
        idMap.set(row.id, inserted.id);
        maxMsgId = inserted.id;
      }

      for (const agent of this.listAgents(room.id)) {
        this.updateAgent(agent.id, { lastReadMessageId: maxMsgId });
      }

      this.setActiveRoomId(room.id);
      this.flushNow();
      return { room, importedCount: legacyRows.length };
    } finally {
      legacyDb.close();
    }
  }
}
