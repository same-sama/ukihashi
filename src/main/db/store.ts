import { nativeOptions, type NativeAccess } from '../../shared/native-access';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { buildRoomScratchPath } from '../scratch';
import { normalizeLanguagePreference } from '../../shared/i18n';
import { getProjectDisplayName, normalizeProjectPath } from '../../shared/project-dir';
import { addTokenUsage, emptyTokenUsage, normalizeTokenUsage } from '../../shared/usage';
import type {
  AgentProfile,
  AgentProvider,
  AgentRole,
  AgentStatus,
  AppSettings,
  ApprovalRequest,
  ApprovalStatus,
  AuthorType,
  CollaborationMode,
  ConsultAgentResult,
  ConsultJobRecord,
  CoordinatorWorkerMode,
  DeliverablePayload,
  MemberUsageSummary,
  Message,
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

function resolveWasmPath(): string {
  const localWasm = path.join(__dirname, 'sql-wasm.wasm');
  if (fs.existsSync(localWasm)) {
    return localWasm;
  }
  const unpacked = localWasm.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) {
    return unpacked;
  }
  return require.resolve('sql.js/dist/sql-wasm.wasm');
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
  private SQL!: SqlJsStatic;
  private db!: Database;
  private readonly dbPath: string | null;
  private readonly writeLock: DbWriteLock | null;
  private readonly exitReleaseHook: (() => void) | null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private secretCodec: SecretCodec | null = null;
  private closed = false;

  private constructor(
    SQL: SqlJsStatic,
    db: Database,
    dbPath: string | null,
    writeLock: DbWriteLock | null
  ) {
    this.SQL = SQL;
    this.db = db;
    this.dbPath = dbPath;
    this.writeLock = writeLock;
    if (writeLock) {
      this.exitReleaseHook = () => writeLock.release();
      process.once('exit', this.exitReleaseHook);
    } else {
      this.exitReleaseHook = null;
    }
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

  static async create(dbPath?: string | null): Promise<UkihashiStore> {
    const writeLock = dbPath ? acquireDbWriteLock(dbPath) : null;
    try {
      const wasmPath = resolveWasmPath();
      const SQL = await initSqlJs({
        locateFile: () => wasmPath,
      });

      let db: Database;
      if (dbPath && fs.existsSync(dbPath)) {
        const buf = fs.readFileSync(dbPath);
        db = new SQL.Database(buf);
      } else {
        db = new SQL.Database();
      }

      const store = new UkihashiStore(SQL, db, dbPath ?? null, writeLock);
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
      if (this.persistTimer) {
        this.flush();
      } else {
        this.flushNow();
      }
      this.db.close();
    } finally {
      if (this.exitReleaseHook) {
        process.removeListener('exit', this.exitReleaseHook);
      }
      this.writeLock?.release();
    }
  }

  flush(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
      this.flushNow();
    }
  }

  private flushNow(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.dbPath) return;
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  transaction<T>(write: () => T): T {
    this.db.run('SAVEPOINT ukihashi_write');
    try {
      const result = write();
      this.db.run('RELEASE ukihashi_write');
      return result;
    } catch (err) {
      this.db.run('ROLLBACK TO ukihashi_write');
      this.db.run('RELEASE ukihashi_write');
      throw err;
    }
  }

  private persist(): void {
    if (!this.dbPath) return;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => this.flushNow(), 250);
    this.persistTimer.unref?.();
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows[0] ?? null;
  }

  private run(sql: string, params: unknown[] = []): void {
    if (this.closed) {
      throw new Error('UkihashiStore is already closed');
    }
    this.db.run(sql, params as (string | number | null | Uint8Array)[]);
  }

  private migrate(): void {
    this.db.run(`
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

      CREATE INDEX IF NOT EXISTS idx_pending_gates ON messages(room_id)
        WHERE json_extract(metadata_json, '$.decisionGate.status') = 'pending';
      CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room_id, id);
      CREATE INDEX IF NOT EXISTS idx_messages_room_author ON messages(room_id, author_type, LOWER(TRIM(author)), id);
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
      this.db.run('ALTER TABLE rooms ADD COLUMN scratch_path TEXT');
    }
    if (!roomCols.some((c) => c.name === 'coordinator_worker_mode')) {
      this.db.run("ALTER TABLE rooms ADD COLUMN coordinator_worker_mode TEXT NOT NULL DEFAULT 'manual'");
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
      this.db.run('ALTER TABLE external_member_sessions ADD COLUMN disconnected INTEGER NOT NULL DEFAULT 0');
    }
    const agentCols = this.queryAll<{ name: string }>('PRAGMA table_info(agents)');
    if (!agentCols.some(c => c.name === 'native_access')) {
      this.db.run('ALTER TABLE agents ADD COLUMN native_access TEXT');
    }
    if (!agentCols.some((c) => c.name === 'effort')) {
      this.db.run("ALTER TABLE agents ADD COLUMN effort TEXT NOT NULL DEFAULT ''");
    }
    if (!agentCols.some((c) => c.name === 'existing_session')) {
      this.db.run('ALTER TABLE agents ADD COLUMN existing_session INTEGER NOT NULL DEFAULT 0');
    }
    if (!agentCols.some((c) => c.name === 'is_remote')) {
      this.db.run('ALTER TABLE agents ADD COLUMN is_remote INTEGER NOT NULL DEFAULT 0');
    }
    if (!agentCols.some((c) => c.name === 'active_worktree_id')) {
      this.db.run('ALTER TABLE agents ADD COLUMN active_worktree_id TEXT');
    }
    const taskCols = this.queryAll<{ name: string }>('PRAGMA table_info(tasks)');
    if (!taskCols.some((c) => c.name === 'model_request')) {
      this.db.run("ALTER TABLE tasks ADD COLUMN model_request TEXT NOT NULL DEFAULT ''");
    }
    if (!taskCols.some((c) => c.name === 'model_actual')) {
      this.db.run("ALTER TABLE tasks ADD COLUMN model_actual TEXT NOT NULL DEFAULT ''");
    }
    if (!taskCols.some((c) => c.name === 'worktree_id')) {
      this.db.run('ALTER TABLE tasks ADD COLUMN worktree_id TEXT');
    }
    if (!taskCols.some((c) => c.name === 'base_branch')) {
      this.db.run('ALTER TABLE tasks ADD COLUMN base_branch TEXT');
    }
    if (!taskCols.some((c) => c.name === 'completed_at')) {
      this.db.run('ALTER TABLE tasks ADD COLUMN completed_at TEXT');
      // Backfill existing done tasks with updated_at as completed_at
      this.db.run("UPDATE tasks SET completed_at = updated_at WHERE status = 'done' AND completed_at IS NULL");
    }
    const approvalCols = this.queryAll<{ name: string }>('PRAGMA table_info(approvals)');
    if (!approvalCols.some((c) => c.name === 'worktree_id')) {
      this.db.run('ALTER TABLE approvals ADD COLUMN worktree_id TEXT');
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
        this.db.run('UPDATE agents SET active_worktree_id = ? WHERE id = ?', [existing.id, agentId]);
        continue;
      }
      const wtId = makeId('wt');
      this.db.run(
        `INSERT INTO worktrees (id, room_id, agent_id, task_id, label, base_branch, branch_name, worktree_path, session_id, status, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [wtId, roomId, agentId, agentName, baseBranch, branchName, worktreePath, sessionId, now, now]
      );
      this.db.run('UPDATE agents SET active_worktree_id = ? WHERE id = ?', [wtId, agentId]);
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

  createMessage(input: CreateMessageInput): Message {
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
    const records = this.listUsageRecords({ roomId });
    const addOpt = (a: number | null, b: number | null): number | null => {
      if (a === null && b === null) return null;
      return Number(((a ?? 0) + (b ?? 0)).toFixed(4));
    };

    let totals = emptyTokenUsage();
    let totalPrimaryDelta: number | null = null;
    let totalSecondaryDelta: number | null = null;
    let totalBalanceDelta: number | null = null;
    let totalBalanceCurrency: string | null = null;

    const byTaskRecords = new Map<string, UsageRecord[]>();
    const unassignedRecords: UsageRecord[] = [];

    for (const rec of records) {
      totals = addTokenUsage(totals, rec);
      totalPrimaryDelta = addOpt(totalPrimaryDelta, rec.quotaPrimaryDeltaPct);
      totalSecondaryDelta = addOpt(totalSecondaryDelta, rec.quotaSecondaryDeltaPct);
      totalBalanceDelta = addOpt(totalBalanceDelta, rec.balanceDelta);
      totalBalanceCurrency = totalBalanceCurrency ?? rec.balanceCurrency;
      if (rec.taskId) {
        const list = byTaskRecords.get(rec.taskId) ?? [];
        list.push(rec);
        byTaskRecords.set(rec.taskId, list);
      } else {
        unassignedRecords.push(rec);
      }
    }

    const byTask: Record<string, TaskUsageSummary> = {};
    for (const [taskId, taskRecs] of byTaskRecords.entries()) {
      let taskTotals = emptyTokenUsage();
      let pDelta: number | null = null;
      let sDelta: number | null = null;
      let bDelta: number | null = null;
      let bCur: string | null = null;
      for (const r of taskRecs) {
        taskTotals = addTokenUsage(taskTotals, r);
        pDelta = addOpt(pDelta, r.quotaPrimaryDeltaPct);
        sDelta = addOpt(sDelta, r.quotaSecondaryDeltaPct);
        bDelta = addOpt(bDelta, r.balanceDelta);
        bCur = bCur ?? r.balanceCurrency;
      }
      byTask[taskId] = {
        ...taskTotals,
        taskId,
        turnCount: taskRecs.length,
        quotaPrimaryDeltaPct: pDelta,
        quotaSecondaryDeltaPct: sDelta,
        balanceDelta: bDelta,
        balanceCurrency: bCur,
        byMember: this.aggregateMembersFromRecords(taskRecs),
      };
    }

    let unassignedTotals = emptyTokenUsage();
    for (const r of unassignedRecords) {
      unassignedTotals = addTokenUsage(unassignedTotals, r);
    }

    return {
      roomId,
      totals: {
        ...totals,
        turnCount: records.length,
        quotaPrimaryDeltaPct: totalPrimaryDelta,
        quotaSecondaryDeltaPct: totalSecondaryDelta,
        balanceDelta: totalBalanceDelta,
        balanceCurrency: totalBalanceCurrency,
      },
      byTask,
      byMember: this.aggregateMembersFromRecords(records),
      unassigned: {
        ...unassignedTotals,
        turnCount: unassignedRecords.length,
        byMember: this.aggregateMembersFromRecords(unassignedRecords),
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
    const buf = fs.readFileSync(sqliteFilePath);
    const legacyDb = new this.SQL.Database(buf);

    try {
      const stmt = legacyDb.prepare('SELECT id, author, body, reply, created FROM messages ORDER BY id ASC');
      const legacyRows: Array<{
        id: number;
        author: string;
        body: string;
        reply: number | null;
        created: string;
      }> = [];
      while (stmt.step()) {
        const obj = stmt.getAsObject();
        legacyRows.push({
          id: Number(obj.id),
          author: String(obj.author),
          body: String(obj.body),
          reply: obj.reply !== null && obj.reply !== undefined ? Number(obj.reply) : null,
          created: String(obj.created),
        });
      }
      stmt.free();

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
