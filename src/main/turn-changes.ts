import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { applyPatch, parsePatch, reversePatch, structuredPatch, type StructuredPatch } from 'diff';
import { locateNativeTranscriptPath, readIncrementalJsonlLines } from './mcp/native-transcript-mirror';
import type { TurnFile } from '../shared/types';

const MAX_FILE = 1024 * 1024;
const MAX_TURN = 8 * MAX_FILE;
type Text = string | null;
type Edit = { before: Text; after: Text };
type Entry = TurnFile & { endsWithNewline: boolean; patch: StructuredPatch; before: Text; after: Text; mode: number };
export type TurnRecord = { root: string; identity: string; agentId: string; entries: Entry[] };
const hash = (s: Text) => s === null ? null : createHash('sha256').update(s).digest('hex');
function identity(root: string) {
  const stat = fs.statSync(root, { bigint: true });
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/');
}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Turn change conflict');
}

// Reject aliases, links, special files and repository internals on both capture and undo.
function inspect(root: string, relative: string) {
  const file = path.resolve(root, relative);
  const rel = path.relative(root, file);
  check(rel && !path.isAbsolute(rel) && !rel.split(path.sep).some(s => /^(\.\.|\.git|\.env(?:\..*)?)$/i.test(s)));
  check(fs.realpathSync(path.dirname(file)) === path.dirname(file));
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return { file, text: null, mode: 0o600 };
  check(stat.isFile() && stat.nlink === 1 && stat.size <= MAX_FILE && fs.realpathSync(file) === file);
  const bytes = fs.readFileSync(file);
  const text = bytes.toString();
  check(!text.includes('\0') && Buffer.from(text).equals(bytes));
  return { file, text, mode: stat.mode & 0o777 };
}

export function summarize(record: TurnRecord) {
  return { files: record.entries.map(({ path, additions, deletions }) => ({ path, additions, deletions })) };
}

// A recorder belongs to one adapter invocation, never to the room or a Git branch.
export class TurnChanges {
  private edits = new Map<string, Edit>();
  private blocked = new Set<string>();
  private size = 0;
  private root = '';
  private identity = '';
  constructor(root: string, private agentId: string) {
    try {
      this.root = fs.realpathSync(root);
      this.identity = identity(this.root);
    } catch { /* unavailable workspace */ }
  }

  private capture(name: string, source: (current: Text) => Edit | undefined) {
    if (!this.identity || !name || this.edits.size >= 128) return;
    const rel = path.relative(this.root, path.resolve(this.root, name));
    if (this.blocked.has(rel)) return;
    try {
      const { text } = inspect(this.root, rel);
      const edit = source(text);
      if (!edit) return;
      check(edit.after === text && (edit.before === null || (typeof edit.before === 'string' &&
        !edit.before.includes('\0') && edit.before.length <= MAX_FILE)));
      const prev = this.edits.get(rel);
      if (prev && prev.before === edit.before && prev.after === edit.after) return;
      // Another writer between two edits breaks the chain. Never absorb that gap.
      check(!prev || prev.after === edit.before);
      const before = prev ? prev.before : edit.before;
      this.size += (before?.length ?? 0) + (text?.length ?? 0) -
        (prev?.before?.length ?? 0) - (prev?.after?.length ?? 0);
      check(this.size <= MAX_TURN);
      this.edits.set(rel, { before, after: text });
    } catch {
      this.edits.delete(rel);
      this.blocked.add(rel);
    }
  }

  record(file: string, before: Text, after: Text) {
    this.capture(file, () => ({ before, after }));
  }

  // Only literal destinations with predictable output. Never run the command
  // again or infer authorship from timestamps, dirty files or a directory scan.
  shell(command: string, cwd: string): (() => void) | undefined {
    if (!this.identity || command.length > MAX_FILE || process.platform === 'win32') return;
    const literal = /^(echo|printf)\s+(?:'([^']*)'|"([^"$\x60\\]*)"|([\w./-]+))\s*(>>?)\s*([^\s;&|<>]+)$/.exec(command.trim());
    const heredoc = /^cat\s*(>>?)\s*([^\s;&|<>]+)\s*<<\s*'(\w+)'\n([\s\S]*\n)\3\s*$/.exec(command.trim());
    if (!literal && !heredoc) return;
    const target = literal ? literal[6] : heredoc![2];
    const append = (literal ? literal[5] : heredoc![1]) === '>>';
    const value = literal ? (literal[2] ?? literal[3] ?? literal[4]) + (literal[1] === 'echo' ? '\n' : '') : heredoc![4];
    if (!/^[\p{L}\p{N}._/+-]+$/u.test(target)) return;
    try {
      const name = path.resolve(cwd, target);
      const { text } = inspect(this.root, name);
      const expected = (append ? text ?? '' : '') + value;
      return () => this.record(name, text, expected);
    } catch { return; }
  }

  private lastDiff = '';
  updateDiff(diff: string) {
    this.lastDiff = diff.length <= MAX_TURN ? diff : '';
  }

  private recoverTurnDiff() {
    if (!this.lastDiff) return;
    try {
      for (const patch of parsePatch(this.lastDiff)) {
        const old = patch.oldFileName, next = patch.newFileName;
        if (!old || !next || !patch.hunks.length) continue;
        const name = next === '/dev/null' ? old.replace(/^a\//, '') : next.replace(/^b\//, '');
        if (old !== '/dev/null' && old.replace(/^a\//, '') !== name) continue;
        if (this.edits.has(name)) continue;
        this.capture(name, after => {
          check((next === '/dev/null') === (after === null));
          const before = applyPatch(after ?? '', reversePatch(patch));
          check(typeof before === 'string' && applyPatch(before, patch) === (after ?? ''));
          check(old !== '/dev/null' || before === '');
          return { before: old === '/dev/null' ? null : before, after };
        });
      }
    } catch { /* unsupported diff format */ }
  }

  private readonly started = Date.now();
  private session = '';
  private paths = new Set<string>();

  codex(item: Record<string, unknown>) {
    if ((item.type !== 'fileChange' && item.type !== 'file_change') || item.status !== 'completed' ||
        !Array.isArray(item.changes)) return;
    for (const change of item.changes) {
      if (typeof change?.path !== 'string' || change.kind?.move_path || change.kind?.movePath) continue;
      const kind = change.kind?.type ?? change.kind;
      if (typeof change.diff !== 'string') {
        if (item.type === 'file_change') this.paths.add(path.resolve(this.root, change.path));
        continue;
      }
      this.capture(change.path, after => this.decode(kind, change.diff, after));
    }
  }

  private decode(kind: string, diff: string, after: Text): Edit {
    check(typeof diff === 'string' && diff.length <= MAX_FILE * 2);
    if (kind === 'add') {
      check(diff === after);
      return { before: null, after };
    }
    if (kind === 'delete') {
      check(after === null);
      return { before: diff, after };
    }
    check(kind === 'update' && after !== null);
    const patches = parsePatch(diff);
    check(patches.length === 1 && patches[0].hunks.length);
    const before = applyPatch(after, reversePatch(patches[0]));
    check(typeof before === 'string' && applyPatch(before, patches[0]) === after);
    return { before, after };
  }

  // CLI exec sometimes reports paths only. Pair them with successful patches
  // from this invocation's own transcript, never with a workspace-wide diff.
  private recoverCliPatches() {
    if (!this.paths.size || !this.session) return;
    try {
      const file = locateNativeTranscriptPath('codex', this.session);
      if (!file) return;
      const end = fs.statSync(file).size;
      let offset = Math.max(0, end - MAX_TURN);
      const lines: string[] = [];
      while (offset < end) {
        const page = readIncrementalJsonlLines(file, offset);
        if (page.reset || page.nextByteOffset <= offset) break;
        for (const line of page.lines) if (line.includes('patch_apply_end')) lines.push(line);
        offset = page.nextByteOffset;
      }
      this.transcript(lines, this.started, this.paths);
    } catch { /* a missing/private transcript cannot establish ownership */ }
    this.paths.clear();
  }

  transcript(lines: string[], since: number, allowed?: Set<string>) {
    const groups = new Map<string, { type: string; diff: string }[]>();
    for (const line of lines) {
      if (!line.includes('patch_apply_end')) continue;
      try {
        const { timestamp, type, payload } = JSON.parse(line);
        if (!(Date.parse(timestamp) >= since) || type !== 'event_msg' ||
            payload?.type !== 'patch_apply_end' || !payload.success) continue;
        for (const name of Object.keys(payload.changes)) {
          if (allowed && !allowed.has(path.resolve(this.root, name))) continue;
          const change = payload.changes[name];
          if (change.move_path) continue;
          const list = groups.get(name) ?? [];
          list.push({ type: change.type, diff: change.unified_diff ?? change.content });
          groups.set(name, list);
        }
      } catch { /* incomplete protocol line */ }
    }
    for (const [name, patches] of groups) {
      this.capture(name, after => {
        let before = after;
        for (const patch of patches.reverse()) before = this.decode(patch.type, patch.diff, before).before;
        return { before, after };
      });
    }
  }

  private tools = new Map<string, Record<string, string>>();
  cli(line: string) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') this.session = event.thread_id;
      if (event.type === 'item.completed' && event.item) this.codex(event.item);
      if (event.type === 'assistant') {
        for (const block of event.message.content) {
          if (block.type === 'tool_use' && ['Edit', 'Write'].includes(block.name) && this.tools.size < 100)
            this.tools.set(block.id, block.input);
        }
      }
      if (event.type !== 'user') return;
      for (const result of event.message.content) {
        const input = this.tools.get(result.tool_use_id);
        this.tools.delete(result.tool_use_id);
        if (!input || result.is_error || typeof input.file_path !== 'string') continue;
        const tool = event.tool_use_result ?? event.toolUseResult;
        const before = tool?.type === 'create' ? null : tool?.originalFile;
        if (typeof before === 'string' && input.old_string && typeof input.new_string === 'string') {
          const after = input.replace_all ? before.split(input.old_string).join(input.new_string)
            : before.replace(input.old_string, () => input.new_string);
          this.record(input.file_path, before, after);
        } else if ((before === null || typeof before === 'string') && typeof input.content === 'string') {
          this.record(input.file_path, before, input.content);
        }
      }
    } catch { /* non-JSON output or unrecognized provider event */ }
  }

  finish(): TurnRecord | undefined {
    this.recoverCliPatches();
    this.recoverTurnDiff();
    const entries: Entry[] = [];
    for (const [name, { before, after }] of this.edits) {
      if (before === after) continue;
      try {
        const patch = structuredPatch('', '', before ?? '', after ?? '', '', '', { context: 3, timeout: 80 });
        if (!patch) continue;
        let additions = 0, deletions = 0;
        for (const h of patch.hunks) for (const line of h.lines) {
          if (line.startsWith('+')) additions++;
          if (line.startsWith('-')) deletions++;
        }
        entries.push({ path: name, additions, deletions, patch, endsWithNewline: !!after?.endsWith('\n'), before: hash(before), after: hash(after),
          mode: inspect(this.root, name).mode });
      } catch { /* unavailable file */ }
    }
    if (entries.length) return { root: this.root, identity: this.identity, agentId: this.agentId, entries };
  }
}

function reverse(entry: Entry, current: Text): Text {
  const exact = hash(current) === entry.after;
  const patch = reversePatch(entry.patch);
  if (!exact) {
    check(current !== null && entry.before !== null && entry.after !== null);
    // Never let a fuzzy matcher relocate a change to similar code elsewhere.
    check(current.endsWith('\n') === entry.endsWithNewline);
    const lines = current.split('\n');
    for (const h of patch.hunks) {
      const anchor = h.lines.filter(l => l[0] === ' ' || l[0] === '-').map(l => l.slice(1));
      check(anchor.length && anchor.every((l, i) => lines[h.oldStart - 1 + i] === l));
      const needle = '\n' + anchor.join('\n') + '\n';
      const haystack = '\n' + current + '\n';
      check(haystack.indexOf(needle) === haystack.lastIndexOf(needle));
    }
  }
  const next = applyPatch(current ?? '', patch, { autoConvertLineEndings: false });
  check(typeof next === 'string' && applyPatch(next, entry.patch, { autoConvertLineEndings: false }) === (current ?? ''));
  const restored = entry.before === null ? null : next;
  check(!exact || hash(restored) === entry.before);
  return restored;
}

export function undoTurn(record: TurnRecord, workspace: string, commit: () => void) {
  const { root } = record;
  check(fs.realpathSync(workspace) === root && identity(root) === record.identity);
  const plans = record.entries.map(entry => {
    const state = inspect(root, entry.path);
    check(state.mode === entry.mode);
    return { ...state, next: reverse(entry, state.text), name: entry.path };
  });
  const rollback: (() => void)[] = [];
  const backups: { backup: string; text: string }[] = [];
  try {
    for (const plan of plans) {
      const { file, text, next, mode } = plan;
      const latest = inspect(root, plan.name);
      check(latest.text === text && latest.mode === mode);
      if (text !== null) {
        const backup = path.join(path.dirname(file), '.ukihashi-' + randomUUID());
        fs.renameSync(file, backup);
        backups.push({ backup, text });
        rollback.push(() => { fs.linkSync(backup, file); fs.unlinkSync(backup); });
        check(fs.lstatSync(backup).isFile() && fs.readFileSync(backup).equals(Buffer.from(text)));
      }
      if (next !== null) {
        const temp = path.join(path.dirname(file), '.ukihashi-' + randomUUID());
        const fd = fs.openSync(temp, 'wx', mode);
        try {
          fs.writeFileSync(fd, next);
          fs.fchmodSync(fd, mode);
          fs.linkSync(temp, file); // publish complete content without clobbering a racing save
          rollback.push(() => { if (inspect(root, plan.name).text === next) fs.unlinkSync(file); });
        } finally {
          fs.closeSync(fd);
          fs.unlinkSync(temp);
        }
      }
    }
    for (const { name, next } of plans) check(inspect(root, name).text === next);
    for (const { backup, text } of backups) check(fs.readFileSync(backup).equals(Buffer.from(text)));
    commit();
  } catch (error) {
    for (const restore of rollback.reverse()) {
      try { restore(); } catch { /* preserve backup if a concurrent writer owns the path */ }
    }
    throw error;
  }
  for (const { backup, text } of backups) {
    try { if (fs.readFileSync(backup).equals(Buffer.from(text))) fs.unlinkSync(backup); } catch { /* retain on cleanup failure */ }
  }
}
