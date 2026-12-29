import { describe, expect, it } from 'vitest';
import {
  buildSplitRows,
  diffAnchor,
  formatDiffFeedbackMessage,
  parseUnifiedPatch,
} from '../src/renderer/utils/diff';
import {
  DIFF_FILE_CACHE_MAX,
  touchLruDiffCache,
} from '../src/renderer/components/DiffReviewModal';

const SAMPLE_PATCH = `diff --git a/src/foo.ts b/src/foo.ts
index 1111111..2222222 100644
--- a/src/foo.ts
+++ b/src/foo.ts
@@ -1,4 +1,5 @@
 export function greet(name: string) {
-  return 'hi ' + name;
+  const clean = name.trim();
+  return \`hello \${clean}\`;
 }
 // end`;

describe('Diff Parser & Review Feedback Formatter', () => {
  it('anchors both split context cells at the visible new line after additions', () => {
    const rows = buildSplitRows(parseUnifiedPatch(SAMPLE_PATCH));
    const shifted = rows.find(row => row.left?.kind === 'context' && row.left.oldLine === 3)!;
    expect(diffAnchor(shifted.left!)).toEqual({ side: 'new', lineNumber: 4 });
    expect(diffAnchor(shifted.left!)).toEqual(diffAnchor(shifted.right!));
    expect(diffAnchor(rows.find(row => row.left?.kind === 'del')!.left!).side).toBe('old');
  });

  it('parses unified diff hunks with accurate old/new line numbers and kinds', () => {
    const lines = parseUnifiedPatch(SAMPLE_PATCH);
    expect(lines.map((l) => l.kind)).toEqual([
      'hunk',
      'context',
      'del',
      'add',
      'add',
      'context',
      'context',
    ]);
    expect(lines[0].text).toBe('@@ -1,4 +1,5 @@');
    expect(lines[2]).toMatchObject({
      kind: 'del',
      oldLine: 2,
      newLine: null,
      text: "  return 'hi ' + name;",
    });
    expect(lines[3]).toMatchObject({
      kind: 'add',
      oldLine: null,
      newLine: 2,
      text: '  const clean = name.trim();',
    });
    expect(lines[4]).toMatchObject({
      kind: 'add',
      oldLine: null,
      newLine: 3,
      text: '  return `hello ${clean}`;',
    });
  });

  it('pairs consecutive deletions and additions into side-by-side split rows', () => {
    const lines = parseUnifiedPatch(SAMPLE_PATCH);
    const rows = buildSplitRows(lines);

    expect(rows).toHaveLength(6);
    expect(rows[0].hunkHeader).toBe('@@ -1,4 +1,5 @@');
    expect(rows[1].left?.kind).toBe('context');
    expect(rows[1].right?.kind).toBe('context');
    // 1 deletion paired with first addition
    expect(rows[2].left?.kind).toBe('del');
    expect(rows[2].right?.kind).toBe('add');
    // second addition has empty left side
    expect(rows[3].left).toBeNull();
    expect(rows[3].right?.kind).toBe('add');
    expect(rows[4].left?.text).toBe('}');
    expect(rows[5].right?.text).toBe('// end');
  });

  it('formats structured review annotations grouped by file with @mention and branch name', () => {
    const msg = formatDiffFeedbackMessage('Codex', 'ukihashi/r1/codex', [
      {
        id: 'a1',
        filePath: 'src/foo.ts',
        lineNumber: 2,
        side: 'new',
        codeSnippet: '  const clean = name.trim();',
        body: '空字符串时应该 fallback 到默认值',
      },
      {
        id: 'a2',
        filePath: 'src/bar.ts',
        lineNumber: 14,
        side: 'old',
        codeSnippet: '  oldHelper();',
        body: '确认这里删掉后不会影响旧调用方',
      },
    ]);

    expect(msg).toContain('@Codex');
    expect(msg).toContain('`ukihashi/r1/codex`');
    expect(msg).toContain('`src/foo.ts:L2`');
    expect(msg).toContain('空字符串时应该 fallback 到默认值');
    expect(msg).toContain('`src/bar.ts:旧行 14`');
    expect(msg).toContain('确认这里删掉后不会影响旧调用方');
  });

  it('caps diff file cache to a 10-file LRU and refreshes MRU entries on touch', () => {
    let cache = new Map<string, string>();
    for (let i = 1; i <= 12; i++) {
      cache = touchLruDiffCache(cache, `file-${i}.ts`, `patch-${i}`);
    }
    expect(cache.size).toBe(DIFF_FILE_CACHE_MAX);
    expect(cache.has('file-1.ts')).toBe(false);
    expect(cache.has('file-2.ts')).toBe(false);
    expect(cache.has('file-3.ts')).toBe(true);

    // Touch oldest surviving entry so it becomes MRU and is not evicted next
    cache = touchLruDiffCache(cache, 'file-3.ts', 'patch-3');
    cache = touchLruDiffCache(cache, 'file-13.ts', 'patch-13');
    expect(cache.size).toBe(DIFF_FILE_CACHE_MAX);
    expect(cache.has('file-3.ts')).toBe(true);
    expect(cache.has('file-4.ts')).toBe(false);
    expect(Array.from(cache.keys()).slice(-2)).toEqual(['file-3.ts', 'file-13.ts']);
  });
});
