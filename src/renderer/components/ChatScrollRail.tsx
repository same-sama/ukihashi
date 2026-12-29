import React, { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Message } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { extractMessageSnippet } from '../utils/timeline';

export const SCROLL_RAIL_MAX_TICKS = 28;
export const SCROLL_RAIL_MIN_WIDTH = 520;
export const SCROLL_RAIL_MIN_OVERFLOW_RATIO = 1.15;

export interface ScrollRailTurn {
  id: number;
  turnNumber: number;
  author: string;
  authorType: Message['authorType'];
  createdAt: string;
  message: Message;
}

/**
 * Selects navigable turns for the Codex-style left scroll rail.
 * Prioritizes user turns when >= 2 exist; falls back to all substantive
 * non-system messages when fewer than 2 user turns are present.
 */
export function selectNavigableTurns(
  messages: Message[],
  messageNumbers?: Map<number, number>
): ScrollRailTurn[] {
  const substantive = messages.filter((m) => m.authorType !== 'system');
  if (substantive.length < 2) return [];

  const userTurns = substantive.filter((m) => m.authorType === 'user');
  const source = userTurns.length >= 2 ? userTurns : substantive;

  return source.map((msg, idx) => ({
    id: msg.id,
    turnNumber: messageNumbers?.get(msg.id) ?? idx + 1,
    author: msg.author,
    authorType: msg.authorType,
    createdAt: msg.createdAt,
    message: msg,
  }));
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
  const tickRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);
  const lastScrubbedIndexRef = useRef<number | null>(null);

  const turns = useMemo(
    () => selectNavigableTurns(messages, messageNumbers),
    [messages, messageNumbers]
  );
  const sampled = useMemo(() => sampleRailTurns(turns, SCROLL_RAIL_MAX_TICKS), [turns]);
  const hasMixedAuthors = useMemo(
    () => sampled.some((entry) => entry.authorType !== 'user'),
    [sampled]
  );

  const [canShow, setCanShow] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const computeActiveIndex = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || sampled.length === 0) return;

    const overflow = container.scrollHeight - container.clientHeight;
    if (overflow <= 0 || overflow - container.scrollTop <= 28) {
      const last = sampled.length - 1;
      setActiveIndex((prev) => (prev === last ? prev : last));
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const anchorY = containerRect.top + Math.min(containerRect.height * 0.35, 220);

    let nextActive = 0;
    for (let i = 0; i < sampled.length; i += 1) {
      const el = document.getElementById(`msg-${sampled[i].id}`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= anchorY) {
        nextActive = i;
      } else {
        break;
      }
    }
    setActiveIndex((prev) => (prev === nextActive ? prev : nextActive));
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
    computeActiveIndex();

    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        measureVisibility();
        computeActiveIndex();
      });
    };

    container.addEventListener('scroll', onScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureVisibility();
        computeActiveIndex();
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
  }, [scrollContainerRef, measureVisibility, computeActiveIndex]);

  // Clamp activeIndex if sampled shrinks
  useEffect(() => {
    if (sampled.length === 0) return;
    setActiveIndex((prev) => (prev >= sampled.length ? sampled.length - 1 : prev));
  }, [sampled.length]);

  const resolveIndexFromClientY = useCallback(
    (clientY: number): number => {
      const rail = railRef.current;
      if (!rail || sampled.length === 0) return 0;
      const rect = rail.getBoundingClientRect();
      if (rect.height <= 0) return 0;
      const ratio = Math.max(0, Math.min(0.9999, (clientY - rect.top) / rect.height));
      return Math.min(sampled.length - 1, Math.max(0, Math.floor(ratio * sampled.length)));
    },
    [sampled.length]
  );

  const previewIndex = hoveredIndex ?? focusedIndex;
  const previewTurn = previewIndex !== null ? sampled[previewIndex] ?? null : null;
  const previewSnippet = useMemo(() => {
    if (!previewTurn) return '';
    return extractMessageSnippet(previewTurn.message, 120, locale);
  }, [previewTurn, locale]);

  if (!canShow || sampled.length < 2) return null;

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const idx = resolveIndexFromClientY(e.clientY);
    scrubbingRef.current = true;
    lastScrubbedIndexRef.current = idx;
    setScrubbing(true);
    setHoveredIndex(idx);
    setActiveIndex(idx);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const entry = sampled[idx];
    if (entry) {
      onJumpToMessage(entry.id, { behavior: 'smooth', highlight: true });
    }
  };

  const handleRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = resolveIndexFromClientY(e.clientY);
    setHoveredIndex((prev) => (prev === idx ? prev : idx));
    if (!scrubbingRef.current) return;
    if (lastScrubbedIndexRef.current !== idx) {
      lastScrubbedIndexRef.current = idx;
      setActiveIndex(idx);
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
  };

  const previewTopPct =
    previewIndex !== null && sampled.length > 1
      ? (previewIndex / (sampled.length - 1)) * 100
      : 50;

  const rovingTabIndex = Math.min(activeIndex, sampled.length - 1);

  return (
    <nav
      role="navigation"
      aria-label={t('scrollRailNavAria')}
      data-chat-scroll-rail=""
      className="pointer-events-auto absolute left-2 top-1/2 z-20 -translate-y-1/2 select-none"
    >
      <div className="relative flex flex-col items-start">
        {hasMoreMessages && (
          <button
            type="button"
            title={t('scrollRailEarlierHint')}
            aria-label={t('scrollRailEarlierHint')}
            onClick={() => void onLoadOlderMessages?.()}
            className="mb-1.5 flex h-2.5 w-5 items-center justify-start focus-visible:outline-none"
          >
            <span className="h-[2px] w-1.5 rounded-full bg-[var(--ag-text-muted)]/45 transition-colors hover:bg-[var(--ag-text)]" />
          </button>
        )}

        <div
          ref={railRef}
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={finishScrub}
          onPointerCancel={finishScrub}
          onPointerLeave={() => {
            if (!scrubbingRef.current) setHoveredIndex(null);
          }}
          className={`flex flex-col items-start py-1 pr-2 ${scrubbing ? 'cursor-grabbing' : 'cursor-pointer'}`}
        >
          {sampled.map((entry, idx) => {
            const isActive = idx === activeIndex;
            const isHovered = idx === previewIndex;
            const dist = previewIndex !== null ? Math.abs(idx - previewIndex) : Infinity;

            let barWidth = hasMixedAuthors && entry.authorType !== 'user' ? 'w-2' : 'w-2.5';
            let barTone =
              hasMixedAuthors && entry.authorType !== 'user'
                ? 'bg-[var(--ag-text-muted)]/25'
                : 'bg-[var(--ag-text-muted)]/35';

            if (isHovered) {
              barWidth = 'w-[18px]';
              barTone = 'bg-[var(--ag-text)]';
            } else if (isActive) {
              barWidth = 'w-4';
              barTone = 'bg-[var(--ag-text)]';
            } else if (dist === 1) {
              barWidth = 'w-[14px]';
              barTone = 'bg-[var(--ag-text-secondary)]/70';
            } else if (dist === 2) {
              barWidth = 'w-3';
              barTone = 'bg-[var(--ag-text-muted)]/55';
            }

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
                data-active={isActive ? 'true' : undefined}
                tabIndex={idx === rovingTabIndex ? 0 : -1}
                aria-current={isActive ? 'location' : undefined}
                aria-label={t('scrollRailTurnAria', {
                  index: entry.turnNumber,
                  author: displayAuthor,
                })}
                onFocus={() => setFocusedIndex(idx)}
                onBlur={() => setFocusedIndex((prev) => (prev === idx ? null : prev))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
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
                    setActiveIndex(idx);
                    onJumpToMessage(entry.id, { behavior: 'smooth', highlight: true });
                  } else if (e.key === 'Escape') {
                    setFocusedIndex(null);
                    setHoveredIndex(null);
                    e.currentTarget.blur();
                  }
                }}
                className="flex h-[9px] w-5 items-center justify-start rounded-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--ag-focus-ring)]"
              >
                <span
                  className={`block h-[2px] rounded-full transition-[width,background-color] duration-100 ${barWidth} ${barTone}`}
                />
              </button>
            );
          })}
        </div>

        {previewTurn && (
          <div
            role="tooltip"
            data-rail-preview=""
            style={{ top: `${previewTopPct}%` }}
            className="ukihashi-floating ukihashi-popover pointer-events-none absolute left-full z-30 ml-2.5 w-60 -translate-y-1/2 rounded-xl px-3 py-2 text-left"
          >
            {hasMoreMessages && previewIndex === 0 && (
              <div className="mb-1 border-b border-[var(--ag-border)] pb-1 text-[10px] text-[var(--ag-text-muted)]">
                {t('scrollRailEarlierHint')}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 font-mono text-[10px] font-medium tabular-nums text-[var(--ag-text-muted)]">
                #{previewTurn.turnNumber}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-[var(--ag-text)]">
                {previewTurn.authorType === 'user' ? t('scrollRailYou') : previewTurn.author}
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                {formatTime(previewTurn.createdAt, { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-[var(--ag-text-secondary)]">
              {previewSnippet}
            </p>
          </div>
        )}
      </div>
    </nav>
  );
});
