import { describe, expect, it } from 'vitest';
import { findMentionRange, insertDictation, insertMention, isSendShortcut } from '../src/renderer/utils/composer';

describe('message composer input', () => {
  it('replaces the partial mention at the caret without deleting the rest of the draft', () => {
    const text = '请 @QA Ag 核对回归';
    const caret = '请 @QA Ag'.length;
    const range = findMentionRange(text, caret, caret);
    expect(range).toEqual({ start: 2, end: caret, query: 'QA Ag' });
    expect(insertMention(text, range!, 'QA Agent')).toEqual({
      text: '请 @QA Agent 核对回归',
      caret: '请 @QA Agent '.length,
    });
  });

  it('inserts a mention at an empty selection while keeping it separated from surrounding words', () => {
    expect(insertMention('前后', { start: 1, end: 1, query: '' }, 'Codex')).toEqual({
      text: '前 @Codex 后',
      caret: '前 @Codex '.length,
    });
    expect(findMentionRange('dev@example.com', 15, 15)).toBeNull();
    expect(findMentionRange('@Codex\n新行', 9, 9)).toBeNull();
  });

  it('honors both send preferences and leaves Shift+Enter for a new line', () => {
    const enter = { key: 'Enter', metaKey: false, ctrlKey: false, shiftKey: false };
    expect(isSendShortcut(enter, 'enter')).toBe(true);
    expect(isSendShortcut({ ...enter, shiftKey: true }, 'enter')).toBe(false);
    expect(isSendShortcut(enter, 'cmd_enter')).toBe(false);
    expect(isSendShortcut({ ...enter, metaKey: true }, 'cmd_enter')).toBe(true);
    expect(isSendShortcut({ ...enter, ctrlKey: true }, 'cmd_enter')).toBe(true);
  });
});

it('inserts dictation at the caret or replaces a selection without changing the surrounding draft', () => {
  expect(insertDictation('前面后面', 2, 2, ' 中间 ')).toEqual({ text: '前面中间后面', caret: 4 });
  expect(insertDictation('fixthis', 3, 3, 'only')).toEqual({ text: 'fix only this', caret: 8 });
  expect(insertDictation('@Codex old\nnext', 7, 10, 'new')).toEqual({ text: '@Codex new\nnext', caret: 10 });
});
