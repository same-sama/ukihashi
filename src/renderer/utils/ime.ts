import { useCallback, useRef } from 'react';
import type React from 'react';

export interface ImeCheckParams {
  isComposing?: boolean;
  keyCode?: number;
  composingFlag: boolean;
  lastCompositionEndAt: number;
  now: number;
  graceMs?: number;
}

/**
 * Determine whether a keydown event belongs to an active IME composition
 * or the brief post-compositionend window on macOS Electron/Chromium.
 */
export function shouldBlockImeKeyDown({
  isComposing,
  keyCode,
  composingFlag,
  lastCompositionEndAt,
  now,
  graceMs = 80,
}: ImeCheckParams): boolean {
  if (isComposing || keyCode === 229 || composingFlag) {
    return true;
  }
  if (lastCompositionEndAt > 0 && now - lastCompositionEndAt < graceMs) {
    return true;
  }
  return false;
}

/**
 * Guard keyboard Enter/Tab submission against IME candidate confirmation.
 */
export function useImeGuard(graceMs = 80) {
  const composingRef = useRef(false);
  const lastEndAtRef = useRef(0);

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  const onCompositionEnd = useCallback(() => {
    composingRef.current = false;
    lastEndAtRef.current = Date.now();
  }, []);

  const isImeEvent = useCallback(
    (e: React.KeyboardEvent) => {
      const native = e.nativeEvent as KeyboardEvent | undefined;
      return shouldBlockImeKeyDown({
        isComposing: native?.isComposing,
        keyCode: native?.keyCode ?? e.keyCode,
        composingFlag: composingRef.current,
        lastCompositionEndAt: lastEndAtRef.current,
        now: Date.now(),
        graceMs,
      });
    },
    [graceMs]
  );

  return {
    compositionProps: {
      onCompositionStart,
      onCompositionEnd,
    },
    isImeEvent,
  };
}
