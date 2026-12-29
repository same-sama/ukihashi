import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Follow content growth only while pinned. Native scroll anchoring handles history. */
export function useFollowTimeline(ref: RefObject<HTMLElement>, enabled: boolean, scope?: string) {
  const pinned = useRef(true);
  const previous = useRef(scope);
  useLayoutEffect(() => {
    const viewport = ref.current;
    const content = viewport?.firstElementChild;
    if (!enabled || !viewport || !content) return;
    if (previous.current !== scope) {
      previous.current = scope;
      pinned.current = true;
    }
    const track = () => {
      pinned.current = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 4;
    };
    // Native anchoring handles changes inside the scroller. Concurrent controls
    // above it move the viewport itself, so compensate that offset separately.
    let top = viewport.offsetTop;
    const follow = () => {
      if (!viewport.clientHeight) return;
      const next = viewport.offsetTop;
      if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
      else if (next !== top) viewport.scrollTop += next - top;
      top = next;
    };
    follow();
    viewport.addEventListener('scroll', track);
    const observer = new ResizeObserver(follow);
    observer.observe(viewport);
    observer.observe(content);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', track);
    };
  }, [ref, enabled, scope]);
}
