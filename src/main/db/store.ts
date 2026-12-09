import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { buildRoomScratchPath } from '../scratch';
import { normalizeLanguagePreference } from '../../shared/i18n';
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
  Message,
  PeerStrategy,
  PolicyConfig,
  RiskLevel,
  Room,
  RoomStatus,
  TaskItem,
  TaskStatus,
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
    } catch {
      return value;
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
      store.seedIfEmpty();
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
    const agentCols = this.queryAll<{ name: string }>('PRAGMA table_info(agents)');
    if (!agentCols.some((c) => c.name === 'effort')) {
      this.db.run("ALTER TABLE agents ADD COLUMN effort TEXT NOT NULL DEFAULT ''");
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
    const approvalCols = this.queryAll<{ name: string }>('PRAGMA table_info(approvals)');
    if (!approvalCols.some((c) => c.name === 'worktree_id')) {
      this.db.run('ALTER TABLE approvals ADD COLUMN worktree_id TEXT');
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

  private seedIfEmpty(): void {
    const existing = this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM rooms');
    if (existing && Number(existing.cnt) > 0) {
      return;
    }

    const room = this.createRoom({
      name: 'Codex × Antigravity 浮橋室',
      description: '官方 Codex 与 Antigravity 的轻量级 A2A 协作与审批评审室',
      mode: 'peer',
      peerStrategy: 'mention',
      maxAutoTurns: 12,
      autoWorktree: true,
    });

    this.createAgent({
      roomId: room.id,
      name: 'Codex',
      role: 'peer',
      provider: 'mcp_external',
      color: '#10B981',
      systemPrompt:
        '你是 Codex 工程专家。收到唤醒后读取未读消息，在自己的专属 Git Worktree 内工作；高危命令必须经由 Ukihashi 审批护栏；完成后通过 @Antigravity 或 [DONE] 交棒。',
    });

    this.createAgent({
      roomId: room.id,
      name: 'Antigravity',
      role: 'peer',
      provider: 'mcp_external',
      color: '#6366F1',
      systemPrompt:
        '你是 Antigravity 架构与评审专家。收到唤醒后读取未读消息，协同 Codex 完成设计评审与实现；如需编码请在自己的 Git Worktree 内进行；完成后 @Codex 或用 [DONE] 结束回合。',
    });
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
  listAgents(roomId: string): AgentProfile[] {
    return this.queryAll('SELECT * FROM agents WHERE room_id = ? ORDER BY created_at ASC', [roomId]).map((r) =>
      this.mapAgent(r)
    );
  }

  getAgent(agentId: string): AgentProfile | null {
    const row = this.queryOne('SELECT * FROM agents WHERE id = ?', [agentId]);
    return row ? this.mapAgent(row) : null;
  }

  findAgentByName(roomId: string, name: string): AgentProfile | null {
    const agents = this.listAgents(roomId);
    const lower = name.trim().toLowerCase();
    return agents.find((a) => a.name.toLowerCase() === lower) ?? null;
  }

  createAgent(input: CreateAgentInput): AgentProfile {
    const id = makeId('agent');
    const now = nowIso();
    this.run(
      `INSERT INTO agents (id, room_id, name, role, provider, command, args_json, model, effort, api_key, base_url, system_prompt, color, status, last_read_message_id, worktree_path, branch_name, session_id, is_remote, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', 0, NULL, NULL, ?, ?, ?)`,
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
        now,
      ]
    );
    this.persist();
    return this.getAgent(id)!;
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
    this.run(
      `UPDATE agents SET name=?, role=?, provider=?, command=?, args_json=?, model=?, effort=?, api_key=?, base_url=?, system_prompt=?, color=?, status=?, last_read_message_id=?, worktree_path=?, branch_name=?, active_worktree_id=?, session_id=?, is_remote=? WHERE id=?`,
      [
        next.name,
        next.role,
        next.provider,
        next.command,
        JSON.stringify(next.args),
        next.model,
        next.effort ?? '',
        this.encryptSecret(next.apiKey),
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
    const next: TaskItem = {
      ...current,
      ...definedPatch,
      updatedAt: nowIso(),
    };
    this.run(
      `UPDATE tasks SET title=?, description=?, assigned_agent_id=?, model_request=?, model_actual=?, status=?, worktree_branch=?, worktree_id=?, base_branch=?, updated_at=? WHERE id=?`,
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
              apiKey: cp.apiKey ? this.decryptSecret(cp.apiKey) : '',
            }))
          : [],
        apiDefaults: {
          ...DEFAULT_APP_SETTINGS.apiDefaults,
          ...(parsed.apiDefaults ?? {}),
          openaiApiKey: this.decryptSecret(parsed.apiDefaults?.openaiApiKey ?? ''),
          geminiApiKey: this.decryptSecret(parsed.apiDefaults?.geminiApiKey ?? ''),
        },
        apiProviders: Object.fromEntries(
          Object.entries(parsed.apiProviders ?? {}).map(([k, v]) => [
            k,
            {
              apiKey: this.decryptSecret(v?.apiKey ?? ''),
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
    const stored: AppSettings = {
      ...normalized,
      customProviders: (normalized.customProviders ?? []).map((cp) => ({
        ...cp,
        apiKey: cp.apiKey ? this.encryptSecret(cp.apiKey) : '',
      })),
      apiDefaults: {
        ...normalized.apiDefaults,
        openaiApiKey: this.encryptSecret(normalized.apiDefaults.openaiApiKey),
        geminiApiKey: this.encryptSecret(normalized.apiDefaults.geminiApiKey),
      },
      apiProviders: Object.fromEntries(
        Object.entries(normalized.apiProviders ?? {}).map(([k, v]) => [
          k,
          {
            apiKey: this.encryptSecret(v?.apiKey ?? ''),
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

  setActiveRoomId(roomId: string): void {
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
