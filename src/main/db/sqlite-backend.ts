import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export type SqliteEngine = 'node:sqlite' | 'sql.js';

export interface SqliteReadOnlyHandle {
  readonly engine: SqliteEngine;
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  close(): void;
}

export interface SqliteBackend {
  readonly engine: SqliteEngine;
  exec(sql: string): void;
  run(sql: string, params?: unknown[]): void;
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): T | null;
  flush(): void;
  schedulePersist(): void;
  incrementalVacuum(pages?: number): void;
  openReadOnly(filePath: string): SqliteReadOnlyHandle;
  close(): void;
}

export interface OpenSqliteOptions {
  engine?: 'auto' | SqliteEngine;
  sqlJsDebounceMs?: number;
}

interface NodeSqliteStatementSync {
  run(...params: unknown[]): unknown;
  all(...params: unknown[]): Array<Record<string, unknown>>;
  get(...params: unknown[]): Record<string, unknown> | undefined;
}

interface NodeSqliteDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatementSync;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (
    location: string,
    options?: { open?: boolean; readOnly?: boolean }
  ) => NodeSqliteDatabaseSync;
}

type SqlJsDatabase = {
  run(sql: string, params?: unknown[]): void;
  prepare(sql: string): {
    bind(params?: unknown[]): void;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): void;
  };
  export(): Uint8Array;
  close(): void;
};

type SqlJsStatic = {
  Database: new (data?: ArrayLike<number> | Buffer | null) => SqlJsDatabase;
};

const DEFAULT_SQLJS_DEBOUNCE_MS = 1000;

let cachedNodeSqlite: NodeSqliteModule | null | undefined;

export function loadNodeSqliteModule(): NodeSqliteModule | null {
  if (cachedNodeSqlite !== undefined) {
    return cachedNodeSqlite;
  }
  try {
    const proc = process as unknown as {
      getBuiltinModule?: (id: string) => unknown;
    };
    const builtin = proc.getBuiltinModule?.('node:sqlite') as NodeSqliteModule | undefined;
    if (builtin && typeof builtin.DatabaseSync === 'function') {
      cachedNodeSqlite = builtin;
      return cachedNodeSqlite;
    }
  } catch {
    // fall through
  }
  try {
    // Indirect module specifier avoids esbuild static resolution on target node20
    const specifier = 'node:sqlite';
    const base = typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json');
    const req = createRequire(base);
    const mod = req(specifier) as NodeSqliteModule | undefined;
    if (mod && typeof mod.DatabaseSync === 'function') {
      cachedNodeSqlite = mod;
      return cachedNodeSqlite;
    }
  } catch {
    // node:sqlite unavailable (e.g. Node 20 CI)
  }
  cachedNodeSqlite = null;
  return null;
}

export function isNodeSqliteAvailable(): boolean {
  return loadNodeSqliteModule() !== null;
}

function normalizeNodeSqliteParams(params: unknown[]): Array<string | number | null | Uint8Array | bigint> {
  if (params.length === 0) return [];
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    return String(value);
  });
}

function toPlainObject<T>(row: Record<string, unknown>): T {
  return Object.assign({}, row) as T;
}

function createNodeSqliteBackend(
  sqliteMod: NodeSqliteModule,
  dbPath: string | null
): SqliteBackend {
  if (dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new sqliteMod.DatabaseSync(dbPath ?? ':memory:');

  if (dbPath) {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA auto_vacuum = INCREMENTAL;
      PRAGMA cache_size = -4000;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
    `);
  } else {
    db.exec(`
      PRAGMA auto_vacuum = INCREMENTAL;
      PRAGMA cache_size = -4000;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
    `);
  }

  let closed = false;

  const assertOpen = () => {
    if (closed) throw new Error('UkihashiStore is already closed');
  };

  return {
    engine: 'node:sqlite',

    exec(sql: string): void {
      assertOpen();
      db.exec(sql);
    },

    run(sql: string, params: unknown[] = []): void {
      assertOpen();
      if (params.length === 0) {
        db.exec(sql);
        return;
      }
      const stmt = db.prepare(sql);
      stmt.run(...normalizeNodeSqliteParams(params));
    },

    queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
      assertOpen();
      const stmt = db.prepare(sql);
      const rows =
        params.length > 0
          ? stmt.all(...normalizeNodeSqliteParams(params))
          : stmt.all();
      return rows.map((row) => toPlainObject<T>(row));
    },

    queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
      assertOpen();
      const stmt = db.prepare(sql);
      const row =
        params.length > 0
          ? stmt.get(...normalizeNodeSqliteParams(params))
          : stmt.get();
      return row ? toPlainObject<T>(row) : null;
    },

    flush(): void {
      if (closed || !dbPath) return;
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // ignore busy checkpoint errors during transient concurrency
      }
    },

    schedulePersist(): void {
      // node:sqlite persists directly via WAL; no full-DB export timer needed
    },

    incrementalVacuum(pages = 64): void {
      if (closed) return;
      const safePages = Math.max(1, Math.min(4096, Math.round(pages)));
      try {
        db.exec(`PRAGMA incremental_vacuum(${safePages});`);
      } catch {
        // safe no-op if DB auto_vacuum is NONE
      }
    },

    openReadOnly(filePath: string): SqliteReadOnlyHandle {
      const roDb = new sqliteMod.DatabaseSync(filePath, { readOnly: true });
      return {
        engine: 'node:sqlite',
        queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
          const stmt = roDb.prepare(sql);
          const rows =
            params.length > 0
              ? stmt.all(...normalizeNodeSqliteParams(params))
              : stmt.all();
          return rows.map((row) => toPlainObject<T>(row));
        },
        close(): void {
          roDb.close();
        },
      };
    },

    close(): void {
      if (closed) return;
      closed = true;
      try {
        if (dbPath) {
          try {
            db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          } catch {
            // ignore checkpoint failure on shutdown
          }
        }
      } finally {
        db.close();
      }
    },
  };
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
  const base = typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json');
  const req = createRequire(base);
  return req.resolve('sql.js/dist/sql-wasm.wasm');
}

function normalizeSqlJsParams(params: unknown[]): Array<string | number | null | Uint8Array> {
  if (params.length === 0) return [];
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'string' || typeof value === 'number' || value instanceof Uint8Array) {
      return value;
    }
    return String(value);
  });
}

async function createSqlJsBackend(
  dbPath: string | null,
  debounceMs = DEFAULT_SQLJS_DEBOUNCE_MS
): Promise<SqliteBackend> {
  // Lazy dynamic import: Electron 45 / Node 22+ NEVER loads sql.js or allocates WASM heap
  const sqlJsMod = (await import('sql.js')) as {
    default?: (config?: { locateFile?: (file: string) => string }) => Promise<SqlJsStatic>;
  };
  const initSqlJs =
    typeof sqlJsMod.default === 'function'
      ? sqlJsMod.default
      : (sqlJsMod as unknown as (config?: { locateFile?: (file: string) => string }) => Promise<SqlJsStatic>);

  const wasmPath = resolveWasmPath();
  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });

  let db: SqlJsDatabase;
  if (dbPath && fs.existsSync(dbPath)) {
    const buf = fs.readFileSync(dbPath);
    db = new SQL.Database(buf);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON;');

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let closed = false;

  const assertOpen = () => {
    if (closed) throw new Error('UkihashiStore is already closed');
  };

  const writeSnapshotToDisk = () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!dbPath) {
      dirty = false;
      return;
    }
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const data = db.export();
    // Zero-copy Buffer view over the exported Uint8Array
    const view = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const tmpPath = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, view);
    fs.renameSync(tmpPath, dbPath);
    dirty = false;
  };

  const backend: SqliteBackend = {
    engine: 'sql.js',

    exec(sql: string): void {
      assertOpen();
      db.run(sql);
    },

    run(sql: string, params: unknown[] = []): void {
      assertOpen();
      db.run(sql, normalizeSqlJsParams(params));
    },

    queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
      assertOpen();
      const stmt = db.prepare(sql);
      try {
        if (params.length > 0) {
          stmt.bind(normalizeSqlJsParams(params));
        }
        const rows: T[] = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as T);
        }
        return rows;
      } finally {
        stmt.free();
      }
    },

    queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
      const rows = backend.queryAll<T>(sql, params);
      return rows[0] ?? null;
    },

    flush(): void {
      if (closed) return;
      if (persistTimer || dirty || (dbPath && !fs.existsSync(dbPath))) {
        writeSnapshotToDisk();
      }
    },

    schedulePersist(): void {
      if (!dbPath || closed) return;
      dirty = true;
      if (persistTimer) return;
      persistTimer = setTimeout(() => {
        if (!closed) {
          writeSnapshotToDisk();
        }
      }, debounceMs);
      persistTimer.unref?.();
    },

    incrementalVacuum(pages = 64): void {
      if (closed) return;
      const safePages = Math.max(1, Math.min(4096, Math.round(pages)));
      try {
        db.run(`PRAGMA incremental_vacuum(${safePages});`);
      } catch {
        // ignore if auto_vacuum is not incremental
      }
    },

    openReadOnly(filePath: string): SqliteReadOnlyHandle {
      const buf = fs.readFileSync(filePath);
      const roDb = new SQL.Database(buf);
      return {
        engine: 'sql.js',
        queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
          const stmt = roDb.prepare(sql);
          try {
            if (params.length > 0) {
              stmt.bind(normalizeSqlJsParams(params));
            }
            const rows: T[] = [];
            while (stmt.step()) {
              rows.push(stmt.getAsObject() as T);
            }
            return rows;
          } finally {
            stmt.free();
          }
        },
        close(): void {
          roDb.close();
        },
      };
    },

    close(): void {
      if (closed) return;
      closed = true;
      try {
        if (persistTimer || dirty || (dbPath && !fs.existsSync(dbPath))) {
          writeSnapshotToDisk();
        }
      } finally {
        db.close();
      }
    },
  };
  return backend;
}

export async function openSqliteBackend(
  dbPath: string | null,
  options: OpenSqliteOptions = {}
): Promise<SqliteBackend> {
  const requested = options.engine ?? 'auto';
  if (requested !== 'sql.js') {
    const nodeSqlite = loadNodeSqliteModule();
    if (nodeSqlite) {
      return createNodeSqliteBackend(nodeSqlite, dbPath);
    }
    if (requested === 'node:sqlite') {
      throw new Error('node:sqlite is unavailable in this runtime');
    }
  }
  return createSqlJsBackend(dbPath, options.sqlJsDebounceMs ?? DEFAULT_SQLJS_DEBOUNCE_MS);
}
