import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { beforeEach, afterEach, expect, it } from 'vitest';
import { TurnChanges, undoTurn, summarize } from '../src/main/turn-changes';
import { createSeededStore } from './helpers/seed-room';

let root: string;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uki-turn-'))); });
afterEach(() => { fs.rmSync(root, { force: true, recursive: true }); });
const write = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');
function change(turn: TurnChanges, name: string, before: string | null, after: string) {
  write(name, after);
  turn.record(name, before, after);
}
const commit = () => {};

it('keeps independent agents, baseline edits and later changes in the same file', () => {
  const a = new TurnChanges(root, 'a'), b = new TurnChanges(root, 'b');
  const original = 'dirty\n2\n3\n4\n5\n6\n7\n8\n9\n';
  const first = original.replace('2', 'A');
  change(a, 'shared', original, first);
  change(b, 'shared', first, first.replace('8', 'B'));
  change(b, 'other', null, 'B');
  const turn = a.finish()!;
  expect(summarize(turn).files).toEqual([{path: 'shared', additions: 1, deletions: 1}]);
  expect(b.finish()!.entries.length).toBe(2);
  undoTurn(turn, root, commit);
  expect(read('shared')).toBe(original.replace('8', 'B'));
  expect(read('other')).toBe('B');
  expect(() => undoTurn(turn, root, commit)).toThrow();
});

it('preflights all paths and rolls back failed commits', () => {
  const a = new TurnChanges(root, 'a');
  change(a, 'new', null, 'new');
  change(a, 'existing', 'x', 'y');
  const turn = a.finish()!;
  write('existing', 'later');
  expect(() => undoTurn(turn, root, commit)).toThrow();
  expect(read('new')).toBe('new');
  expect(read('existing')).toBe('later');
  write('existing', 'y');
  expect(() => undoTurn(turn, root, () => { throw Error('db'); })).toThrow('db');
  expect(read('new')).toBe('new');
  expect(read('existing')).toBe('y');
  undoTurn(turn, root, commit);
  expect(read('existing')).toBe('x');
  expect(fs.existsSync(path.join(root, 'new'))).toBe(false);
});

it('rejects aliases, interrupted edit chains, and replacement symlinks', () => {
  const a = new TurnChanges(root, 'a');
  change(a, 'one', 'before', 'first');
  change(a, 'one', 'other', 'last');
  a.record('../outside', 'x', null);
  expect(a.finish()).toBeUndefined();
  change(a, 'two', 'x', 'y');
  const turn = a.finish()!;
  fs.unlinkSync(path.join(root, 'two'));
  fs.symlinkSync('one', path.join(root, 'two'));
  expect(() => undoTurn(turn, root, commit)).toThrow();
  expect(read('one')).toBe('last');
});

it('stores only statistics in messages and retains the original patch after reopening', async () => {
  const db = path.join(root, 'data.sqlite');
  const store = await createSeededStore(db);
  const roomId = store.listRooms()[0].id;
  const input = { roomId, authorType: 'agent' as const, author: 'Codex', body: 'done' };
  const a = new TurnChanges(root, 'a');
  write('a.ts','changed\n');
  a.codex({ type: 'fileChange', status: 'completed', changes: [
    {path: 'a.ts', kind: {type:'update'}, diff:'@@ -1 +1 @@\n-old\n+changed\n'},
    {path: 'gone', kind: {type:'delete'}, diff:'deleted\n'},
  ]});
  const message = store.createMessage(input, a.finish());
  expect(JSON.stringify(message.metadata)).not.toContain('changed');
  expect(store.createMessage({...input, metadata: message.metadata}).metadata.turnChanges).toBeUndefined();
  store.close();
  const reopened = await createSeededStore(db);
  try {
    const record = reopened.getTurnChanges(message.id)!;
    expect(record.entries).toHaveLength(2);
    expect(record.entries[0].patch.hunks[0].lines).toContain('+changed');
    undoTurn(record, root, commit);
    expect(read('a.ts')).toBe('old\n');
    expect(read('gone')).toBe('deleted\n');
  } finally { reopened.close(); }
});

it('attributes successful Claude edits and folds repeated changes', () => {
  const a = new TurnChanges(root, 'claude');
  write('x', 'two');
  a.cli(JSON.stringify({type:'assistant', message:{content:[{type:'tool_use',id:'edit',name:'Edit',
    input:{file_path:'x',old_string:'one',new_string:'two'}}]}}));
  a.cli(JSON.stringify({type:'user',message:{content:[{tool_use_id:'edit'}]},tool_use_result:{originalFile:'one'}}));
  change(a,'x','two','three');
  undoTurn(a.finish()!,root,commit);
  expect(read('x')).toBe('one');
});

it('uses the last per-turn diff and ignores unrelated workspace changes', () => {
  const a = new TurnChanges(root, 'a');
  write('main', 'final\n');
  write('unrelated', 'other');
  a.updateDiff('--- a/main\n+++ b/main\n@@ -1 +1 @@\n-start\n+middle\n');
  a.updateDiff('--- a/main\n+++ b/main\n@@ -1 +1 @@\n-start\n+final\n');
  undoTurn(a.finish()!,root,commit);
  expect(read('main')).toBe('start\n');
  expect(read('unrelated')).toBe('other');
});

it('recovers only matching, successful, in-turn CLI patches', () => {
  const a = new TurnChanges(root, 'a');
  const timestamp = new Date().toISOString();
  const line = (file: string, content: string) => JSON.stringify({
    timestamp, type: 'event_msg', payload: { type: 'patch_apply_end', success: true,
      changes: { [file]: {type: 'add', content} } },
  });
  write('main','new');
  write('other','other');
  a.transcript([line('other','other'),line('main','new')], Date.parse(timestamp), new Set([path.join(root,'main')]));
  expect(a.finish()!.entries.map(e => e.path)).toEqual(['main']);
});

it('tracks literal guarded writes without claiming unrelated shell side effects', () => {
  const a = new TurnChanges(root, 'api');
  write('main','initial');
  const done = a.shell("cat > main <<'EOF'\nnew\nEOF",root);
  write('other','other');
  write('main','new\n');
  done?.();
  expect(a.shell('node build.js',root)).toBeUndefined();
  undoTurn(a.finish()!,root,commit);
  expect(read('main')).toBe('initial');
  expect(read('other')).toBe('other');
});
