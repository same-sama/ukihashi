import { useLayoutEffect, useRef, type RefObject } from 'react';

export const TIMELINE_PIN_THRESHOLD_PX = 28;
export const TIMELINE_JUMP_PILL_THRESHOLD_PX = 72;

export interface FollowTimelineOptions {
  /** Called whenever the pinned state flips (e.g. to sync jump-to-bottom UI). */
  onPinnedChange?: (pinned: boolean) => void;
}

/**
 * Computes next jump-to-bottom pill visibility with hysteresis:
 * - hides when within `TIMELINE_PIN_THRESHOLD_PX` (28px) of bottom
 * - reveals when scrolled further than `TIMELINE_JUMP_PILL_THRESHOLD_PX` (72px) from bottom
 * - preserves previous state inside the deadband (28px..72px) to prevent flicker
 */
export function nextJumpPillVisible(distanceFromBottom: number, currentlyVisible: boolean): boolean {
  if (distanceFromBottom <= TIMELINE_PIN_THRESHOLD_PX) return false;
  if (distanceFromBottom > TIMELINE_JUMP_PILL_THRESHOLD_PX) return true;
  return currentlyVisible;
}

/**
 * Follow content growth only while pinned. Uses 28px hysteresis and tracks
 * explicit user scroll intent (wheel / touch / pointer scrollbar drag / upward
 * scrollTop movement) so streaming content growth never spuriously detaches.
 */
export function useFollowTimeline(
  ref: RefObject<HTMLElement>,
  enabled: boolean,
  scope?: string,
  options?: FollowTimelineOptions
) {
  const pinned = useRef(true);
  const previous = useRef(scope);
  const onPinnedChangeRef = useRef(options?.onPinnedChange);
  onPinnedChangeRef.current = options?.onPinnedChange;

  useLayoutEffect(() => {
    const viewport = ref.current;
    const content = viewport?.firstElementChild;
    if (!enabled || !viewport || !content) return;

    const setPinned = (next: boolean) => {
      if (pinned.current !== next) {
        pinned.current = next;
        onPinnedChangeRef.current?.(next);
      }
    };

    if (previous.current !== scope) {
      previous.current = scope;
      setPinned(true);
    }

    let lastScrollTop = viewport.scrollTop;
    let lastScrollHeight = viewport.scrollHeight;
    let userIntentUntil = 0;
    let pointerDragging = false;
    let programmaticScroll = false;

    const markUserIntent = () => {
      userIntentUntil = Date.now() + 300;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) markUserIntent();
      else if (e.deltaY > 0) {
        const dist = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
        if (dist <= TIMELINE_PIN_THRESHOLD_PX) setPinned(true);
      }
    };

    const onTouchMove = () => {
      markUserIntent();
    };

    const onPointerDown = (e: PointerEvent) => {
      // Detect scrollbar drag near right/left edges or general drag interaction
      const rect = viewport.getBoundingClientRect();
      const nearScrollbar =
        rect.width > 0 && (e.clientX >= rect.right - 20 || e.clientX <= rect.left + 20);
      if (nearScrollbar) {
        pointerDragging = true;
        markUserIntent();
      }
    };

    const onPointerUp = () => {
      if (pointerDragging) {
        pointerDragging = false;
        markUserIntent();
      }
    };

    const track = () => {
      if (programmaticScroll) {
        programmaticScroll = false;
        lastScrollTop = viewport.scrollTop;
        lastScrollHeight = viewport.scrollHeight;
        return;
      }

      const currentTop = viewport.scrollTop;
      const currentHeight = viewport.scrollHeight;
      const distance = currentHeight - viewport.clientHeight - currentTop;

      if (distance <= TIMELINE_PIN_THRESHOLD_PX) {
        setPinned(true);
      } else {
        const hasExplicitIntent = pointerDragging || Date.now() <= userIntentUntil;
        const scrolledUpward = currentTop < lastScrollTop - 1;
        const contentJustGrewWithoutScrollingUp =
          currentHeight > lastScrollHeight && !scrolledUpward && !hasExplicitIntent;

        if (!contentJustGrewWithoutScrollingUp && (hasExplicitIntent || scrolledUpward)) {
          setPinned(false);
        }
      }

      lastScrollTop = currentTop;
      lastScrollHeight = currentHeight;
    };

    // Native anchoring handles changes inside the scroller. Concurrent controls
    // above it move the viewport itself, so compensate that offset separately.
    let top = viewport.offsetTop;
    const follow = () => {
      if (!viewport.clientHeight) return;
      const next = viewport.offsetTop;
      if (pinned.current) {
        programmaticScroll = true;
        viewport.scrollTop = viewport.scrollHeight;
        lastScrollTop = viewport.scrollTop;
        lastScrollHeight = viewport.scrollHeight;
        // Clear programmatic flag asynchronously in case browser didn't fire a sync scroll event
        programmaticScroll = false;
      } else if (next !== top) {
        viewport.scrollTop += next - top;
        lastScrollTop = viewport.scrollTop;
        lastScrollHeight = viewport.scrollHeight;
      }
      top = next;
    };

    follow();
    viewport.addEventListener('scroll', track, { passive: true });
    viewport.addEventListener('wheel', onWheel, { passive: true });
    viewport.addEventListener('touchmove', onTouchMove, { passive: true });
    viewport.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(follow) : null;
    observer?.observe(viewport);
    observer?.observe(content);

    return () => {
      observer?.disconnect();
      viewport.removeEventListener('scroll', track);
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [ref, enabled, scope]);
}
