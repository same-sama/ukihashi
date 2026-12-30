import React, { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { DeliverablePayload, DecisionGatePayload, Message, ResolvedLocale } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { extractMessageSnippet } from '../utils/timeline';

export const SCROLL_RAIL_MAX_TICKS = 36;
export const SCROLL_RAIL_MIN_WIDTH = 520;
export const SCROLL_RAIL_MIN_OVERFLOW_RATIO = 1.15;
export const SCROLL_RAIL_TRIANGLE_IDLE_MS = 240;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Geometric 2D point-in-triangle test (inclusive of edges) for the hover safe aim corridor
 * between a rail tick exit point and the floating preview card's left edge.
 */
export function isPointInTriangle(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const sign = (p1: Point2D, p2: Point2D, p3: Point2D) =>
    (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Checks whether a pointer coordinate lies inside the safe aim triangle bridging
 * the rail exit point `origin` to the left edge of `cardRect` (with vertical forgiveness).
 */
export function isInsideSafeAimTriangle(
  point: Point2D,
  origin: Point2D,
  cardRect: { left: number; top: number; bottom: number },
  verticalPad = 10
): boolean {
  const targetX = Math.max(origin.x + 1, cardRect.left + 4);
  if (point.x < origin.x - 2 || point.x > targetX) return false;
  const a: Point2D = { x: origin.x - 2, y: origin.y };
  const b: Point2D = { x: targetX, y: cardRect.top - verticalPad };
  const c: Point2D = { x: targetX, y: cardRect.bottom + verticalPad };
  return isPointInTriangle(point, a, b, c);
}

const REST_TICK_WIDTH = 10;
const HOVER_FAR_WIDTH = 7;
const HOVER_PEAK_WIDTH = 28;

export interface ScrollRailTurn {
  id: number;
  turnNumber: number;
  author: string;
  authorType: Message['authorType'];
  createdAt: string;
  message: Message;
  /** Optional paired immediate follow-up agent reply when this turn is a short user prompt. */
  replyMessage?: Message | null;
}

export interface ScrollRailPreviewContent {
  headline: string;
  excerpt: string;
  tags: string[];
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>\d.]+\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSectionTags(message: Message, replyMessage?: Message | null): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const pushTag = (raw: string) => {
    const clean = stripInlineMarkdown(raw).slice(0, 14).trim();
    if (!clean || clean.length < 2 || seen.has(clean)) return;
    seen.add(clean);
    tags.push(clean);
  };

  const sources = [message, replyMessage].filter(Boolean) as Message[];
  for (const src of sources) {
    const deliverable = src.metadata?.deliverable as DeliverablePayload | undefined;
    if (deliverable?.filesModified?.length) {
      for (const file of deliverable.filesModified) {
        const base = file.split('/').pop() || file;
        pushTag(base);
        if (tags.length >= 3) return tags;
      }
    }
    const lines = src.body.split('\n');
    for (const line of lines) {
      const m = line.match(/^\s*#{1,4}\s+(.+)$/);
      if (m) {
        pushTag(m[1]);
        if (tags.length >= 3) return tags;
      }
    }
  }
  return tags;
}

export function buildRailPreviewContent(
  turn: ScrollRailTurn,
  locale?: ResolvedLocale
): ScrollRailPreviewContent {
  const msg = turn.message;
  const gate = msg.metadata?.decisionGate as DecisionGatePayload | undefined;
  const deliverable = msg.metadata?.deliverable as DeliverablePayload | undefined;

  if (gate) {
    return {
      headline: stripInlineMarkdown(gate.question || gate.summary) || extractMessageSnippet(msg, 80, locale),
      excerpt: stripInlineMarkdown(gate.summary || gate.options.map((o) => o.label).join(' · ')),
      tags: gate.options.slice(0, 3).map((o) => o.label.slice(0, 12)),
    };
  }

  if (deliverable) {
    return {
      headline: stripInlineMarkdown(deliverable.summary) || extractMessageSnippet(msg, 80, locale),
      excerpt: stripInlineMarkdown(deliverable.verification || msg.body),
      tags: extractSectionTags(msg, null),
    };
  }

  const rawLines = msg.body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('```') && !/^[-=_*]{3,}$/.test(l));

  const firstClean = rawLines.length > 0 ? stripInlineMarkdown(rawLines[0]) : '';
  const headline = firstClean || extractMessageSnippet(msg, 80, locale);

  let excerpt = '';
  if (rawLines.length > 1) {
    excerpt = stripInlineMarkdown(rawLines.slice(1, 5).join(' '));
  } else if (turn.replyMessage) {
    excerpt = stripInlineMarkdown(turn.replyMessage.body);
  } else if (headline.length > 48) {
    excerpt = headline;
  }

  if (excerpt === headline) {
    excerpt = turn.replyMessage ? stripInlineMarkdown(turn.replyMessage.body) : '';
  }

  return {
    headline: headline.slice(0, 96),
    excerpt: excerpt.slice(0, 140),
    tags: extractSectionTags(msg, turn.replyMessage),
  };
}

/**
 * Computes smooth flared wave width for a tick based on continuous distance from the pointer.
 * Matches Codex's left-aligned delicate pyramid wave (7px distant -> ~13px -> ~20px -> 28px peak).
 */
export function computeWaveTickWidth(distance: number): number {
  if (!Number.isFinite(distance)) return REST_TICK_WIDTH;
  if (distance >= 4.5) return HOVER_FAR_WIDTH;
  const factor = Math.exp(-Math.pow(Math.max(0, distance), 1.5) / 2.2);
  return Math.round((HOVER_FAR_WIDTH + (HOVER_PEAK_WIDTH - HOVER_FAR_WIDTH) * factor) * 10) / 10;
}

/**
 * Selects navigable turns for the Codex-style left scroll rail.
 * Includes every substantive non-system message (both user prompts and agent turns)
 * so long multi-agent conversations display a complete vertical ladder instead of 2 sparse bars.
 */
export function selectNavigableTurns(
  messages: Message[],
  messageNumbers?: Map<number, number>
): ScrollRailTurn[] {
  const substantive = messages.filter((m) => m.authorType !== 'system');
  if (substantive.length < 2) return [];

  return substantive.map((msg, idx) => {
    const next = substantive[idx + 1];
    const replyMessage =
      msg.authorType === 'user' && next && next.authorType === 'agent' ? next : null;
    return {
      id: msg.id,
      turnNumber: messageNumbers?.get(msg.id) ?? idx + 1,
      author: msg.author,
      authorType: msg.authorType,
      createdAt: msg.createdAt,
      message: msg,
      replyMessage,
    };
  });
}

/**
 * Evenly samples turns down to `maxTicks`, always preserving the first and last turns.
 */
export function sampleRailTurns(
  turns: ScrollRailTurn[],
  maxTicks = SCROLL_RAIL_MAX_TICKS
): ScrollRailTurn[] {
  if (turns.length <= maxTicks) return turns;
  if (maxTicks <= 1) return turns.slice(0, 1);

  const sampled: ScrollRailTurn[] = [];
  let lastIdx = -1;
  for (let i = 0; i < maxTicks; i += 1) {
    const idx = Math.round((i * (turns.length - 1)) / (maxTicks - 1));
    if (idx !== lastIdx) {
      sampled.push(turns[idx]);
      lastIdx = idx;
    }
  }
  return sampled;
}

export interface ChatScrollRailProps {
  scrollContainerRef: RefObject<HTMLDivElement>;
  messages: Message[];
  messageNumbers?: Map<number, number>;
  hasMoreMessages?: boolean;
  onJumpToMessage: (
    messageId: number,
    options?: { behavior?: ScrollBehavior; highlight?: boolean }
  ) => void;
  onLoadOlderMessages?: () => Promise<void> | void;
}

export const ChatScrollRail = React.memo(function ChatScrollRail({
  scrollContainerRef,
  messages,
  messageNumbers,
  hasMoreMessages = false,
  onJumpToMessage,
  onLoadOlderMessages,
}: ChatScrollRailProps) {
  const { t, locale, formatTime } = useT(chatMessages);
  const railRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const tickRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);
  const pointerInteractingRef = useRef(false);
  const lastScrubbedIndexRef = useRef<number | null>(null);
  const lastRailPointRef = useRef<Point2D | null>(null);
  const hoverCardActiveRef = useRef(false);
  const aimIdleTimerRef = useRef<number | null>(null);

  const turns = useMemo(
    () => selectNavigableTurns(messages, messageNumbers),
    [messages, messageNumbers]
  );
  const sampled = useMemo(() => sampleRailTurns(turns, SCROLL_RAIL_MAX_TICKS), [turns]);

  const [canShow, setCanShow] = useState(false);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([0, 0]);
  const [pointerFloat, setPointerFloat] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const activeIndex = visibleRange[1];

  const computeVisibleRange = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || sampled.length === 0) return;

    const overflow = container.scrollHeight - container.clientHeight;
    const containerRect = container.getBoundingClientRect();

    let firstVis = -1;
    let lastVis = -1;
    for (let i = 0; i < sampled.length; i += 1) {
      const el = document.getElementById(`msg-${sampled[i].id}`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) continue;
      if (rect.bottom > containerRect.top + 8 && rect.top < containerRect.bottom - 8) {
        if (firstVis === -1) firstVis = i;
        lastVis = i;
      }
    }

    if (firstVis === -1) {
      if (overflow <= 0 || overflow - container.scrollTop <= 28) {
        const last = sampled.length - 1;
        firstVis = Math.max(0, last - 1);
        lastVis = last;
      } else {
        const anchorY = containerRect.top + Math.min(containerRect.height * 0.35, 220);
        let fallback = 0;
        for (let i = 0; i < sampled.length; i += 1) {
          const el = document.getElementById(`msg-${sampled[i].id}`);
          if (!el) continue;
          if (el.getBoundingClientRect().top <= anchorY) {
            fallback = i;
          } else {
            break;
          }
        }
        firstVis = fallback;
        lastVis = fallback;
      }
    }

    setVisibleRange((prev) =>
      prev[0] === firstVis && prev[1] === lastVis ? prev : [firstVis, lastVis]
    );
  }, [scrollContainerRef, sampled]);

  const measureVisibility = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || sampled.length < 2) {
      setCanShow((prev) => (prev ? false : prev));
      return;
    }
    const { clientWidth, clientHeight, scrollHeight } = container;
    const next =
      clientWidth >= SCROLL_RAIL_MIN_WIDTH &&
      clientHeight > 0 &&
      scrollHeight > clientHeight * SCROLL_RAIL_MIN_OVERFLOW_RATIO;
    setCanShow((prev) => (prev === next ? prev : next));
  }, [scrollContainerRef, sampled.length]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    measureVisibility();
    computeVisibleRange();

    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        measureVisibility();
        computeVisibleRange();
      });
    };

    container.addEventListener('scroll', onScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureVisibility();
        computeVisibleRange();
      });
      observer.observe(container);
      if (container.firstElementChild) {
        observer.observe(container.firstElementChild);
      }
    }

    return () => {
      container.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scrollContainerRef, measureVisibility, computeVisibleRange]);

  useEffect(() => {
    if (sampled.length === 0) return;
    const maxIdx = sampled.length - 1;
    setVisibleRange((prev) =>
      prev[0] > maxIdx || prev[1] > maxIdx
        ? [Math.min(prev[0], maxIdx), Math.min(prev[1], maxIdx)]
        : prev
    );
  }, [sampled.length]);

  const resolveFloatAndIndex = useCallback(
    (clientY: number): { floatIdx: number; idx: number } => {
      const rail = railRef.current;
      if (!rail || sampled.length === 0) return { floatIdx: 0, idx: 0 };
      const rect = rail.getBoundingClientRect();
      const padY = 4; // matches py-1
      const innerH = Math.max(1, rect.height - padY * 2);
      const ratio = Math.max(0, Math.min(0.9999, (clientY - rect.top - padY) / innerH));
      const floatIdx = ratio * sampled.length - 0.5;
      const idx = Math.min(sampled.length - 1, Math.max(0, Math.floor(ratio * sampled.length)));
      return { floatIdx: Math.max(0, Math.min(sampled.length - 1, floatIdx)), idx };
    },
    [sampled.length]
  );

  const cancelAimTimer = useCallback(() => {
    if (aimIdleTimerRef.current !== null) {
      window.clearTimeout(aimIdleTimerRef.current);
      aimIdleTimerRef.current = null;
    }
  }, []);

  const clearInteraction = useCallback(() => {
    cancelAimTimer();
    lastRailPointRef.current = null;
    hoverCardActiveRef.current = false;
    setHoveredIndex(null);
    setPointerFloat(null);
    setFocusedIndex(null);
  }, [cancelAimTimer]);

  const isPointerInsideRect = useCallback(
    (rect: DOMRect | undefined | null, clientX: number, clientY: number, pad = 0): boolean => {
      if (!rect || (rect.width === 0 && rect.height === 0)) return false;
      return (
        clientX >= rect.left - pad &&
        clientX <= rect.right + pad &&
        clientY >= rect.top - pad &&
        clientY <= rect.bottom + pad
      );
    },
    []
  );

  const isPointerInsideRail = useCallback(
    (clientX: number, clientY: number): boolean =>
      isPointerInsideRect(railRef.current?.getBoundingClientRect(), clientX, clientY, 0),
    [isPointerInsideRect]
  );

  const isPointerInsidePreview = useCallback(
    (clientX: number, clientY: number): boolean =>
      isPointerInsideRect(previewRef.current?.getBoundingClientRect(), clientX, clientY, 2),
    [isPointerInsideRect]
  );

  const evaluatePointerExit = useCallback(
    (clientX: number, clientY: number) => {
      if (scrubbingRef.current) return;
      if (isPointerInsideRail(clientX, clientY)) {
        cancelAimTimer();
        hoverCardActiveRef.current = false;
        lastRailPointRef.current = { x: clientX, y: clientY };
        return;
      }
      if (isPointerInsidePreview(clientX, clientY)) {
        cancelAimTimer();
        hoverCardActiveRef.current = true;
        return;
      }
      // If pointer already visited the preview card and now left both card and rail, dismiss immediately
      if (hoverCardActiveRef.current) {
        clearInteraction();
        return;
      }
      // Check geometric safe aim triangle bridging last rail point -> preview card left edge
      const origin = lastRailPointRef.current;
      const cardRect = previewRef.current?.getBoundingClientRect();
      if (
        origin &&
        cardRect &&
        cardRect.width > 0 &&
        isInsideSafeAimTriangle({ x: clientX, y: clientY }, origin, cardRect)
      ) {
        cancelAimTimer();
        aimIdleTimerRef.current = window.setTimeout(() => {
          aimIdleTimerRef.current = null;
          clearInteraction();
        }, SCROLL_RAIL_TRIANGLE_IDLE_MS);
        return;
      }
      clearInteraction();
    },
    [cancelAimTimer, clearInteraction, isPointerInsidePreview, isPointerInsideRail]
  );

  useEffect(() => {
    if (hoveredIndex === null && pointerFloat === null) return;

    const handleWindowPointerMove = (e: PointerEvent) => {
      evaluatePointerExit(e.clientX, e.clientY);
    };
    const handleWindowLeaveOrBlur = () => {
      if (!scrubbingRef.current) {
        clearInteraction();
      }
    };
    const handleTimelineWheel = () => {
      if (!scrubbingRef.current && !hoverCardActiveRef.current) {
        clearInteraction();
      }
    };

    const container = scrollContainerRef.current;
    window.addEventListener('pointermove', handleWindowPointerMove, { passive: true });
    window.addEventListener('blur', handleWindowLeaveOrBlur);
    document.addEventListener('mouseleave', handleWindowLeaveOrBlur);
    container?.addEventListener('wheel', handleTimelineWheel, { passive: true });

    return () => {
      cancelAimTimer();
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('blur', handleWindowLeaveOrBlur);
      document.removeEventListener('mouseleave', handleWindowLeaveOrBlur);
      container?.removeEventListener('wheel', handleTimelineWheel);
    };
  }, [
    hoveredIndex,
    pointerFloat,
    evaluatePointerExit,
    clearInteraction,
    cancelAimTimer,
    scrollContainerRef,
  ]);

  const previewIndex = hoveredIndex ?? focusedIndex;
  const activeWaveFloat = pointerFloat ?? (focusedIndex !== null ? focusedIndex : null);
  const previewTurn = previewIndex !== null ? sampled[previewIndex] ?? null : null;

  const previewContent = useMemo(() => {
    if (!previewTurn) return null;
    return buildRailPreviewContent(previewTurn, locale);
  }, [previewTurn, locale]);

  if (!canShow || sampled.length < 2) return null;

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (previewRef.current?.contains(e.target as Node)) return;
    pointerInteractingRef.current = true;
    hoverCardActiveRef.current = false;
    cancelAimTimer();
    lastRailPointRef.current = { x: e.clientX, y: e.clientY };
    const { floatIdx, idx } = resolveFloatAndIndex(e.clientY);
    scrubbingRef.current = true;
    lastScrubbedIndexRef.current = idx;
    setScrubbing(true);
    setFocusedIndex(null);
    setPointerFloat(floatIdx);
    setHoveredIndex(idx);
    setVisibleRange([idx, idx]);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const entry = sampled[idx];
    if (entry) {
      onJumpToMessage(entry.id, { behavior: 'smooth', highlight: true });
    }
  };

  const handleRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current && previewRef.current?.contains(e.target as Node)) return;
    if (!scrubbingRef.current) {
      hoverCardActiveRef.current = false;
      cancelAimTimer();
      lastRailPointRef.current = { x: e.clientX, y: e.clientY };
    }
    const { floatIdx, idx } = resolveFloatAndIndex(e.clientY);
    setPointerFloat(floatIdx);
    setHoveredIndex((prev) => (prev === idx ? prev : idx));
    if (!scrubbingRef.current) return;
    if (lastScrubbedIndexRef.current !== idx) {
      lastScrubbedIndexRef.current = idx;
      setVisibleRange([idx, idx]);
      const entry = sampled[idx];
      if (entry) {
        onJumpToMessage(entry.id, { behavior: 'auto', highlight: false });
      }
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubbing(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const idx = lastScrubbedIndexRef.current;
    lastScrubbedIndexRef.current = null;
    if (idx !== null && sampled[idx]) {
      onJumpToMessage(sampled[idx].id, { behavior: 'auto', highlight: true });
    }
    // Never leave focus or hover stuck after clicking/releasing outside the rail & preview card
    if (document.activeElement instanceof HTMLElement && railRef.current?.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    if (e.type === 'pointercancel') {
      clearInteraction();
    } else if (!isPointerInsideRail(e.clientX, e.clientY) && !isPointerInsidePreview(e.clientX, e.clientY)) {
      clearInteraction();
    }
    queueMicrotask(() => {
      pointerInteractingRef.current = false;
    });
  };

  const rowHeightPx = sampled.length > 26 ? 10 : 12;
  const totalRailH = sampled.length * rowHeightPx;
  const rawTopPx =
    previewIndex !== null ? 4 + previewIndex * rowHeightPx + rowHeightPx / 2 : 0;
  const previewTopPx = Math.max(
    Math.min(44, totalRailH / 2 + 4),
    Math.min(rawTopPx, Math.max(totalRailH - 36, totalRailH / 2 + 4))
  );

  const rovingTabIndex = Math.min(activeIndex, sampled.length - 1);
  const isInteracting = activeWaveFloat !== null;

  return (
    <nav
      role="navigation"
      aria-label={t('scrollRailNavAria')}
      data-chat-scroll-rail=""
      className="pointer-events-auto absolute left-3.5 top-1/2 z-20 -translate-y-1/2 select-none"
    >
      <div className="relative flex flex-col items-start">
        {hasMoreMessages && (
          <button
            type="button"
            title={t('scrollRailEarlierHint')}
            aria-label={t('scrollRailEarlierHint')}
            onClick={() => void onLoadOlderMessages?.()}
            className="mb-1.5 flex h-2.5 w-8 items-center justify-start focus-visible:outline-none"
          >
            <span className="h-[1.5px] w-1.5 rounded-full bg-[var(--ag-text)] opacity-30 transition-opacity hover:opacity-80" />
          </button>
        )}

        <div
          ref={railRef}
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={finishScrub}
          onPointerCancel={finishScrub}
          onPointerLeave={(e) => {
            evaluatePointerExit(e.clientX, e.clientY);
          }}
          className={`relative flex flex-col items-start py-1 pr-1.5 ${
            scrubbing ? 'cursor-grabbing' : 'cursor-pointer'
          }`}
        >
          {sampled.map((entry, idx) => {
            const isInViewport = idx >= visibleRange[0] && idx <= visibleRange[1];
            const isPeak = idx === previewIndex;
            const dist = activeWaveFloat !== null ? Math.abs(idx - activeWaveFloat) : Infinity;

            const widthPx = isInteracting
              ? computeWaveTickWidth(dist)
              : REST_TICK_WIDTH;

            const opacity = isPeak
              ? 0.96
              : isInteracting
                ? dist <= 2.5
                  ? Number((0.18 + 0.18 * Math.exp(-dist / 1.4)).toFixed(2))
                  : isInViewport
                    ? 0.36
                    : 0.16
                : isInViewport
                  ? 0.56
                  : 0.17;

            const heightPx = isPeak ? 2 : isInteracting ? 1.5 : 2;
            const displayAuthor =
              entry.authorType === 'user' ? t('scrollRailYou') : entry.author;

            return (
              <button
                key={entry.id}
                ref={(node) => {
                  tickRefs.current[idx] = node;
                }}
                type="button"
                data-rail-tick={entry.id}
                data-active={isInViewport ? 'true' : undefined}
                tabIndex={idx === rovingTabIndex ? 0 : -1}
                aria-current={idx === activeIndex ? 'location' : undefined}
                aria-label={t('scrollRailTurnAria', {
                  index: entry.turnNumber,
                  author: displayAuthor,
                })}
                style={{ height: `${rowHeightPx}px` }}
                onMouseDown={(e) => e.preventDefault()}
                onFocus={() => {
                  if (!pointerInteractingRef.current) {
                    setFocusedIndex(idx);
                  }
                }}
                onBlur={() => setFocusedIndex((prev) => (prev === idx ? null : prev))}
                onKeyDown={(e) => {
                  if (
                    e.key === 'ArrowDown' ||
                    e.key === 'ArrowUp' ||
                    e.key === 'Home' ||
                    e.key === 'End'
                  ) {
                    e.preventDefault();
                    const nextIdx =
                      e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? sampled.length - 1
                          : (idx + (e.key === 'ArrowDown' ? 1 : -1) + sampled.length) %
                            sampled.length;
                    setFocusedIndex(nextIdx);
                    tickRefs.current[nextIdx]?.focus();
                  } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setVisibleRange([idx, idx]);
                    onJumpToMessage(entry.id, { behavior: 'smooth', highlight: true });
                  } else if (e.key === 'Escape') {
                    clearInteraction();
                    e.currentTarget.blur();
                  }
                }}
                className="flex w-7 items-center justify-start rounded-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--ag-focus-ring)]"
              >
                <span
                  style={{
                    width: `${widthPx}px`,
                    height: `${heightPx}px`,
                    opacity,
                  }}
                  className="block rounded-full bg-[var(--ag-text)] transition-[width,opacity,height] duration-75 ease-out motion-reduce:transition-none"
                />
              </button>
            );
          })}

          {previewTurn && previewContent && (
            <div
              ref={previewRef}
              role="dialog"
              aria-label={previewContent.headline}
              data-rail-preview=""
              style={{ top: `${previewTopPx}px` }}
              onPointerEnter={() => {
                cancelAimTimer();
                hoverCardActiveRef.current = true;
              }}
              onPointerLeave={(e) => {
                evaluatePointerExit(e.clientX, e.clientY);
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (window.getSelection()?.toString().trim()) return;
                onJumpToMessage(previewTurn.id, { behavior: 'smooth', highlight: true });
                clearInteraction();
              }}
              className="ukihashi-floating ukihashi-popover pointer-events-auto absolute left-[38px] z-30 w-[312px] max-w-[min(312px,calc(100vw-116px))] -translate-y-1/2 cursor-pointer rounded-2xl px-4 py-3 text-left select-text transition-colors hover:bg-[var(--ag-elevated)]"
            >
              {hasMoreMessages && previewIndex === 0 && (
                <div className="mb-1.5 border-b border-[var(--ag-border)] pb-1 text-[10px] text-[var(--ag-text-muted)]">
                  {t('scrollRailEarlierHint')}
                </div>
              )}

              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-snug text-[var(--ag-text)]">
                  {previewContent.headline}
                </div>
                <span className="mt-0.5 shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                  {formatTime(previewTurn.createdAt, { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              {previewContent.excerpt && (
                <p className="mt-1.5 line-clamp-2 text-[12px] leading-[1.55] text-[var(--ag-text-secondary)]">
                  {previewContent.excerpt}
                </p>
              )}

              <div className="mt-2 flex items-center gap-3.5 overflow-hidden text-[11px] text-[var(--ag-text-muted)]">
                {previewContent.tags.length > 0 ? (
                  previewContent.tags.map((tag) => (
                    <span key={tag} className="truncate">
                      {tag}
                    </span>
                  ))
                ) : (
                  <>
                    <span className="truncate">
                      {previewTurn.authorType === 'user'
                        ? t('scrollRailYou')
                        : previewTurn.author}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums">
                      #{previewTurn.turnNumber}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
});
