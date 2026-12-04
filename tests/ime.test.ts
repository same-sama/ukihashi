import { describe, expect, it } from 'vitest';
import { shouldBlockImeKeyDown } from '../src/renderer/utils/ime';

describe('IME keydown guard', () => {
  it('blocks when nativeEvent.isComposing is true', () => {
    expect(
      shouldBlockImeKeyDown({
        isComposing: true,
        keyCode: 13,
        composingFlag: false,
        lastCompositionEndAt: 0,
        now: 1000,
      })
    ).toBe(true);
  });

  it('blocks when keyCode is 229 (IME process key)', () => {
    expect(
      shouldBlockImeKeyDown({
        isComposing: false,
        keyCode: 229,
        composingFlag: false,
        lastCompositionEndAt: 0,
        now: 1000,
      })
    ).toBe(true);
  });

  it('blocks when composingFlag is true', () => {
    expect(
      shouldBlockImeKeyDown({
        isComposing: false,
        keyCode: 13,
        composingFlag: true,
        lastCompositionEndAt: 0,
        now: 1000,
      })
    ).toBe(true);
  });

  it('blocks Enter within macOS compositionend grace window', () => {
    expect(
      shouldBlockImeKeyDown({
        isComposing: false,
        keyCode: 13,
        composingFlag: false,
        lastCompositionEndAt: 1000,
        now: 1045,
        graceMs: 80,
      })
    ).toBe(true);
  });

  it('allows normal Enter after compositionend grace window or without composition', () => {
    expect(
      shouldBlockImeKeyDown({
        isComposing: false,
        keyCode: 13,
        composingFlag: false,
        lastCompositionEndAt: 1000,
        now: 1100,
        graceMs: 80,
      })
    ).toBe(false);

    expect(
      shouldBlockImeKeyDown({
        isComposing: false,
        keyCode: 13,
        composingFlag: false,
        lastCompositionEndAt: 0,
        now: 1000,
      })
    ).toBe(false);
  });
});
