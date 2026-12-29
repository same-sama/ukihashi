import { translateFrom, type ResolvedLocale } from '../../shared/i18n';
import { appMessages } from '../i18n/messages/app';

export type DiffLineKind = 'hunk' | 'context' | 'add' | 'del';

export interface ParsedDiffLine {
  key: string;
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface SplitDiffRow {
  key: string;
  hunkHeader?: string;
  left: ParsedDiffLine | null;
  right: ParsedDiffLine | null;
}

export interface DiffAnnotation {
  id: string;
  filePath: string;
  lineNumber: number;
  side: 'old' | 'new';
  codeSnippet: string;
  body: string;
}

const HUNK_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/;

export function parseUnifiedPatch(patch: string): ParsedDiffLine[] {
  if (!patch.trim()) return [];
  const rawLines = patch.split('\n');
  const result: ParsedDiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (
      !inHunk &&
      (line.startsWith('diff --git ') ||
        line.startsWith('index ') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('new file mode') ||
        line.startsWith('deleted file mode') ||
        line.startsWith('old mode') ||
        line.startsWith('new mode') ||
        line.startsWith('rename from') ||
        line.startsWith('rename to') ||
        line.startsWith('similarity index'))
    ) {
      continue;
    }

    const hunk = line.match(HUNK_RE);
    if (hunk) {
      inHunk = true;
      oldLine = Number.parseInt(hunk[1], 10) || 1;
      newLine = Number.parseInt(hunk[2], 10) || 1;
      result.push({
        key: `hunk-${i}`,
        kind: 'hunk',
        oldLine: null,
        newLine: null,
        text: line,
      });
      continue;
    }

    if (!inHunk) continue;
    if (line.startsWith('\\ No newline at end of file')) continue;

    if (line.startsWith('+')) {
      result.push({
        key: `add-${i}-${newLine}`,
        kind: 'add',
        oldLine: null,
        newLine,
        text: line.slice(1),
      });
      newLine += 1;
    } else if (line.startsWith('-')) {
      result.push({
        key: `del-${i}-${oldLine}`,
        kind: 'del',
        oldLine,
        newLine: null,
        text: line.slice(1),
      });
      oldLine += 1;
    } else if (line.startsWith(' ') || line === '') {
      result.push({
        key: `ctx-${i}-${oldLine}-${newLine}`,
        kind: 'context',
        oldLine,
        newLine,
        text: line.startsWith(' ') ? line.slice(1) : '',
      });
      oldLine += 1;
      newLine += 1;
    }
  }

  return result;
}

// Both cells of a context row share the single inline editor on the new side.
export function diffAnchor(line: ParsedDiffLine) {
  return line.kind === 'del'
    ? { side: 'old' as const, lineNumber: line.oldLine ?? 1 }
    : { side: 'new' as const, lineNumber: line.newLine ?? line.oldLine ?? 1 };
}

export function buildSplitRows(lines: ParsedDiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === 'hunk') {
      rows.push({ key: line.key, hunkHeader: line.text, left: null, right: null });
      i += 1;
      continue;
    }
    if (line.kind === 'context') {
      rows.push({ key: line.key, left: line, right: line });
      i += 1;
      continue;
    }
    // Pair consecutive deletion and addition blocks side by side
    const dels: ParsedDiffLine[] = [];
    const adds: ParsedDiffLine[] = [];
    while (i < lines.length && (lines[i].kind === 'del' || lines[i].kind === 'add')) {
      if (lines[i].kind === 'del') dels.push(lines[i]);
      else adds.push(lines[i]);
      i += 1;
    }
    const maxLen = Math.max(dels.length, adds.length);
    for (let k = 0; k < maxLen; k++) {
      const left = dels[k] ?? null;
      const right = adds[k] ?? null;
      rows.push({
        key: `split-${left?.key ?? 'x'}-${right?.key ?? 'y'}-${k}`,
        left,
        right,
      });
    }
  }
  return rows;
}

export function formatDiffFeedbackMessage(
  agentName: string,
  branchName: string | null,
  annotations: DiffAnnotation[],
  locale: ResolvedLocale = 'zh-CN'
): string {
  const byFile = new Map<string, DiffAnnotation[]>();
  for (const note of annotations) {
    const list = byFile.get(note.filePath) ?? [];
    list.push(note);
    byFile.set(note.filePath, list);
  }

  const header = branchName
    ? translateFrom(appMessages, locale, 'diffFeedbackHeaderWithBranch', { agentName, branchName })
    : translateFrom(appMessages, locale, 'diffFeedbackHeader', { agentName });
  const lines: string[] = [header, ''];

  const oldLinePrefix = translateFrom(appMessages, locale, 'diffFeedbackOldLinePrefix');
  let idx = 1;
  for (const [filePath, notes] of byFile.entries()) {
    const sorted = [...notes].sort((a, b) => a.lineNumber - b.lineNumber);
    for (const note of sorted) {
      const sideLabel = note.side === 'old' ? oldLinePrefix : 'L';
      lines.push(`${idx}. **\`${filePath}:${sideLabel}${note.lineNumber}\`**`);
      if (note.codeSnippet.trim()) {
        lines.push(`   > \`${note.codeSnippet.trim().slice(0, 140)}\``);
      }
      lines.push(`   ${note.body.trim()}`);
      lines.push('');
      idx += 1;
    }
  }

  return lines.join('\n').trim();
}
