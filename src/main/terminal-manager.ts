import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type {
  TerminalBufferWithSeq,
  TerminalSessionInfo,
  UkihashiEvent,
} from '../shared/types';

export const MAX_BUFFER_CHARS = 128 * 1024;
const DEFAULT_COALESCE_MS = 32;
const DEFAULT_EXITED_GRACE_MS = 5_000;

// Minimal zero-native-ABI PTY bridge using macOS/Linux built-in python3.
// Reads JSON lines on stdin: {"t":"d","d":"<b64>"} (input) or {"t":"r","c":cols,"r":rows} (resize).
// Writes raw PTY output bytes directly to stdout.
const PYTHON_PTY_BRIDGE = `
import base64, errno, fcntl, json, os, pty, select, signal, struct, sys, termios

shell = sys.argv[1]
cols = int(sys.argv[2]) if len(sys.argv) > 2 else 100
rows = int(sys.argv[3]) if len(sys.argv) > 3 else 28

pid, master_fd = pty.fork()
if pid == 0:
    os.execvp(shell, [shell, "-l"])
    os._exit(127)

def set_size(r, c):
    try:
        fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", max(2, r), max(10, c), 0, 0))
        os.kill(pid, signal.SIGWINCH)
    except Exception:
        pass

set_size(rows, cols)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()
stdin_buf = b""
stdin_open = True
exit_code = 0

try:
    while True:
        rlist = [master_fd]
        if stdin_open:
            rlist.append(stdin_fd)
        try:
            ready, _, _ = select.select(rlist, [], [], 0.25)
        except InterruptedError:
            continue

        if master_fd in ready:
            try:
                data = os.read(master_fd, 8192)
            except OSError as e:
                if e.errno == errno.EIO:
                    break
                raise
            if not data:
                break
            os.write(stdout_fd, data)

        if stdin_open and stdin_fd in ready:
            chunk = os.read(stdin_fd, 8192)
            if not chunk:
                stdin_open = False
                try:
                    os.kill(pid, signal.SIGHUP)
                except Exception:
                    pass
            else:
                stdin_buf += chunk
                while b"\\n" in stdin_buf:
                    line, stdin_buf = stdin_buf.split(b"\\n", 1)
                    if not line:
                        continue
                    try:
                        msg = json.loads(line.decode("utf-8"))
                        t = msg.get("t")
                        if t == "d":
                            raw = base64.b64decode(msg.get("d", ""))
                            if raw:
                                os.write(master_fd, raw)
                        elif t == "r":
                            set_size(int(msg.get("r", 28)), int(msg.get("c", 100)))
                    except Exception:
                        pass

        wpid, status = os.waitpid(pid, os.WNOHANG)
        if wpid == pid:
            exit_code = os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1
            # Drain any trailing output
            while True:
                r2, _, _ = select.select([master_fd], [], [], 0.05)
                if not r2:
                    break
                try:
                    tail = os.read(master_fd, 8192)
                    if not tail:
                        break
                    os.write(stdout_fd, tail)
                except OSError:
                    break
            break
finally:
    try:
        os.close(master_fd)
    except Exception:
        pass
    try:
        os.kill(pid, signal.SIGTERM)
    except Exception:
        pass

sys.exit(exit_code)
`;

interface ManagedTerminal {
  info: TerminalSessionInfo;
  proc: ChildProcessWithoutNullStreams;
  decoder: StringDecoder;
  chunks: string[];
  bufferChars: number;
  seq: number;
  pendingEmitChunks: string[];
  emitTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  closedByUser: boolean;
}

function resolveDefaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC || 'powershell.exe';
  }
  const envShell = process.env.SHELL?.trim();
  if (envShell && fs.existsSync(envShell)) return envShell;
  if (fs.existsSync('/bin/zsh')) return '/bin/zsh';
  return '/bin/sh';
}

function resolvePythonBin(): string | null {
  for (const candidate of ['/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'python3';
}

export class TerminalManager {
  private sessions = new Map<string, ManagedTerminal>();
  private disposed = false;
  private readonly coalesceMs: number;
  private readonly exitedGraceMs: number;

  constructor(
    private readonly emitEvent: (event: UkihashiEvent) => void,
    options?: { coalesceMs?: number; exitedGraceMs?: number }
  ) {
    this.coalesceMs =
      typeof options?.coalesceMs === 'number' && options.coalesceMs >= 0
        ? options.coalesceMs
        : DEFAULT_COALESCE_MS;
    this.exitedGraceMs =
      typeof options?.exitedGraceMs === 'number' && options.exitedGraceMs >= 0
        ? options.exitedGraceMs
        : DEFAULT_EXITED_GRACE_MS;
  }

  private appendToRingBuffer(managed: ManagedTerminal, chunk: string): void {
    if (!chunk) return;
    if (chunk.length >= MAX_BUFFER_CHARS) {
      managed.chunks = [chunk.slice(chunk.length - MAX_BUFFER_CHARS)];
      managed.bufferChars = MAX_BUFFER_CHARS;
      return;
    }
    managed.chunks.push(chunk);
    managed.bufferChars += chunk.length;
    while (managed.bufferChars > MAX_BUFFER_CHARS && managed.chunks.length > 0) {
      const overflow = managed.bufferChars - MAX_BUFFER_CHARS;
      const head = managed.chunks[0];
      if (head.length <= overflow) {
        managed.chunks.shift();
        managed.bufferChars -= head.length;
      } else {
        managed.chunks[0] = head.slice(overflow);
        managed.bufferChars -= overflow;
        break;
      }
    }
  }

  private flushEmit(managed: ManagedTerminal, emit = true): void {
    if (managed.emitTimer) {
      clearTimeout(managed.emitTimer);
      managed.emitTimer = null;
    }
    if (managed.pendingEmitChunks.length === 0) return;
    const combined =
      managed.pendingEmitChunks.length === 1
        ? managed.pendingEmitChunks[0]
        : managed.pendingEmitChunks.join('');
    managed.pendingEmitChunks.length = 0;
    if (!combined) return;
    this.appendToRingBuffer(managed, combined);
    managed.seq += 1;
    if (emit && !this.disposed && !managed.closedByUser) {
      this.emitEvent({
        type: 'terminal:data',
        sessionId: managed.info.id,
        roomId: managed.info.roomId,
        chunk: combined,
        seq: managed.seq,
      });
    }
  }

  private scheduleExitedCleanup(id: string, managed: ManagedTerminal): void {
    if (managed.cleanupTimer) {
      clearTimeout(managed.cleanupTimer);
      managed.cleanupTimer = null;
    }
    const prune = () => {
      managed.cleanupTimer = null;
      if (this.sessions.get(id) === managed) {
        managed.chunks = [];
        managed.bufferChars = 0;
        managed.pendingEmitChunks = [];
        this.sessions.delete(id);
      }
    };
    if (this.exitedGraceMs <= 0) {
      prune();
      return;
    }
    managed.cleanupTimer = setTimeout(prune, this.exitedGraceMs);
    managed.cleanupTimer.unref?.();
  }

  createSession(params: {
    roomId: string;
    cwd?: string | null;
    title?: string;
    cols?: number;
    rows?: number;
  }): TerminalSessionInfo {
    const id = `term_${crypto.randomBytes(5).toString('hex')}`;
    const shell = resolveDefaultShell();
    const rawCwd = params.cwd?.trim();
    const cwd = rawCwd && fs.existsSync(rawCwd) ? path.resolve(rawCwd) : os.homedir();
    const cols = Math.max(20, Math.min(400, Math.round(params.cols ?? 100)));
    const rows = Math.max(5, Math.min(120, Math.round(params.rows ?? 28)));

    const roomExistingCount = Array.from(this.sessions.values()).filter(
      (s) => s.info.roomId === params.roomId
    ).length;
    const shellName = path.basename(shell);
    const title =
      params.title?.trim() ||
      (roomExistingCount === 0 ? shellName : `${shellName} ${roomExistingCount + 1}`);

    const pythonBin = resolvePythonBin();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'Ukihashi',
      LANG: process.env.LANG || 'en_US.UTF-8',
    };

    const proc =
      process.platform !== 'win32' && pythonBin
        ? spawn(pythonBin, ['-u', '-c', PYTHON_PTY_BRIDGE, shell, String(cols), String(rows)], {
            cwd,
            env,
            stdio: ['pipe', 'pipe', 'pipe'],
          })
        : spawn(shell, [], {
            cwd,
            env,
            stdio: ['pipe', 'pipe', 'pipe'],
          });

    const info: TerminalSessionInfo = {
      id,
      roomId: params.roomId,
      title,
      cwd,
      shell,
      createdAt: new Date().toISOString(),
      alive: true,
      exitCode: null,
    };

    const managed: ManagedTerminal = {
      info,
      proc,
      decoder: new StringDecoder('utf8'),
      chunks: [],
      bufferChars: 0,
      seq: 0,
      pendingEmitChunks: [],
      emitTimer: null,
      cleanupTimer: null,
      closedByUser: false,
    };
    this.sessions.set(id, managed);

    const queueChunk = (chunk: string) => {
      if (!chunk || this.disposed || managed.closedByUser) return;
      managed.pendingEmitChunks.push(chunk);
      if (this.coalesceMs <= 0) {
        this.flushEmit(managed, true);
        return;
      }
      if (!managed.emitTimer) {
        managed.emitTimer = setTimeout(() => {
          this.flushEmit(managed, true);
        }, this.coalesceMs);
        managed.emitTimer.unref?.();
      }
    };

    const pushChunk = (raw: Buffer) => {
      if (this.disposed || managed.closedByUser) return;
      const chunk = managed.decoder.write(raw);
      if (!chunk) return;
      queueChunk(chunk);
    };

    // Writes and resizes can race with PTY shutdown. Exit owns final cleanup.
    proc.stdin.on('error', () => {
      if (!managed.closedByUser && !this.disposed) proc.kill();
    });
    proc.stdout.on('data', pushChunk);
    proc.stderr.on('data', pushChunk);

    proc.on('exit', (code) => {
      const shouldEmit = !this.disposed && !managed.closedByUser;
      const tail = managed.decoder.end();
      if (tail && shouldEmit) {
        managed.pendingEmitChunks.push(tail);
      }
      this.flushEmit(managed, shouldEmit);
      managed.info = {
        ...managed.info,
        alive: false,
        exitCode: code ?? null,
      };
      if (shouldEmit) {
        this.emitEvent({
          type: 'terminal:exit',
          sessionId: id,
          roomId: params.roomId,
          exitCode: code ?? null,
        });
      }
      if (managed.closedByUser || this.disposed) {
        if (managed.cleanupTimer) {
          clearTimeout(managed.cleanupTimer);
          managed.cleanupTimer = null;
        }
        managed.chunks = [];
        managed.bufferChars = 0;
        this.sessions.delete(id);
      } else {
        this.scheduleExitedCleanup(id, managed);
      }
    });

    proc.on('error', (err) => {
      if (this.disposed || managed.closedByUser) return;
      const text = `\r\n[终端启动失败: ${err.message}]\r\n`;
      managed.pendingEmitChunks.push(text);
      this.flushEmit(managed, true);
      managed.info = { ...managed.info, alive: false, exitCode: 1 };
      this.emitEvent({
        type: 'terminal:exit',
        sessionId: id,
        roomId: params.roomId,
        exitCode: 1,
      });
      this.scheduleExitedCleanup(id, managed);
    });

    return { ...info };
  }

  write(sessionId: string, data: string): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed || !managed.info.alive || !managed.proc.stdin.writable) return false;
    if (process.platform !== 'win32') {
      const payload = JSON.stringify({
        t: 'd',
        d: Buffer.from(data, 'utf8').toString('base64'),
      });
      managed.proc.stdin.write(`${payload}\n`);
    } else {
      managed.proc.stdin.write(data);
    }
    return true;
  }

  resize(sessionId: string, cols: number, rows: number): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed || !managed.info.alive || !managed.proc.stdin.writable) return false;
    if (process.platform !== 'win32') {
      const payload = JSON.stringify({
        t: 'r',
        c: Math.max(10, Math.min(400, Math.round(cols))),
        r: Math.max(2, Math.min(120, Math.round(rows))),
      });
      managed.proc.stdin.write(`${payload}\n`);
    }
    return true;
  }

  getBufferWithSeq(sessionId: string): TerminalBufferWithSeq {
    const managed = this.sessions.get(sessionId);
    if (!managed) return { data: '', seq: 0 };
    // Flush any queued coalesced bytes synchronously so returned seq aligns atomically with emitted events
    this.flushEmit(managed, true);
    return {
      data: managed.chunks.length === 1 ? managed.chunks[0] : managed.chunks.join(''),
      seq: managed.seq,
    };
  }

  getBuffer(sessionId: string): string {
    return this.getBufferWithSeq(sessionId).data;
  }

  listRoomSessions(roomId: string): TerminalSessionInfo[] {
    return Array.from(this.sessions.values())
      .filter((s) => s.info.roomId === roomId)
      .map((s) => ({ ...s.info }));
  }

  closeSession(sessionId: string): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed) return false;
    managed.closedByUser = true;
    if (managed.emitTimer) {
      clearTimeout(managed.emitTimer);
      managed.emitTimer = null;
    }
    if (managed.cleanupTimer) {
      clearTimeout(managed.cleanupTimer);
      managed.cleanupTimer = null;
    }
    managed.chunks = [];
    managed.bufferChars = 0;
    managed.pendingEmitChunks = [];
    try {
      managed.proc.stdin.end();
      managed.proc.kill('SIGTERM');
    } catch {
      // ignore
    }
    this.sessions.delete(sessionId);
    return true;
  }

  closeRoomSessions(roomId: string): void {
    for (const [id, s] of this.sessions.entries()) {
      if (s.info.roomId === roomId) {
        this.closeSession(id);
      }
    }
  }

  disposeAll(): void {
    this.disposed = true;
    for (const id of Array.from(this.sessions.keys())) {
      this.closeSession(id);
    }
  }
}
