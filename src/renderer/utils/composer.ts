import type { SendShortcut } from '../../shared/types';

export interface MentionRange {
  start: number;
  end: number;
  query: string;
}

export function findMentionRange(text: string, start: number, end: number): MentionRange | null {
  if (start !== end) return null;
  const match = text.slice(0, start).match(/(?:^|[\s(（【"'：:])@([^@\r\n]*)$/);
  if (!match) return null;
  const query = match[1];
  return { start: start - query.length - 1, end, query };
}

export function insertMention(text: string, range: MentionRange, name: string) {
  const before = text.slice(0, range.start);
  const after = text.slice(range.end);
  const leading = before && !/[\s(（【"'：:]$/.test(before) ? ' ' : '';
  const trailing = /^(?:\s|[,，。.!！?？)）】"':：])/.test(after) ? '' : ' ';
  const insertion = `${before}${leading}@${name}${trailing}`;
  return { text: insertion + after, caret: insertion.length + (after.startsWith(' ') ? 1 : 0) };
}

export function isSendShortcut(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>,
  shortcut: SendShortcut
): boolean {
  if (event.key !== 'Enter') return false;
  if (event.metaKey || event.ctrlKey) return true;
  return shortcut === 'enter' && !event.shiftKey;
}

export function insertDictation(draft: string, start: number, end: number, transcript: string) {
  const left = draft.slice(0, start);
  const right = draft.slice(end);
  const text = transcript.trim();
  const prefix = /[a-z0-9]$/i.test(left) && /^[a-z0-9]/i.test(text) ? ' ' : '';
  const suffix = /[a-z0-9.!?]$/i.test(text) && /^[a-z0-9]/i.test(right) ? ' ' : '';
  return { text: left + prefix + text + suffix + right, caret: left.length + prefix.length + text.length };
}
