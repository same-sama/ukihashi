import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LanguageFileIcon } from './FileTypeIcons';

/**
 * Shared file-type icon helper for Center, Split, and Inspector workbench tabs.
 */
export function renderWorkbenchFileIcon(
  name: string,
  className = 'h-3.5 w-3.5 shrink-0'
): React.ReactNode {
  return <LanguageFileIcon nameOrPath={name} className={className} />;
}

export interface WorkbenchTabItem {
  id: string;
  label: string;
  tooltip?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  closable?: boolean;
  closeAriaLabel?: string;
  draggable?: boolean;
  maxWidthClassName?: string;
}

export interface WorkbenchTabBarProps {
  items: WorkbenchTabItem[];
  activeId: string | null;
  ariaLabel: string;
  onSelect: (id: string) => void;
  onClose?: (id: string) => void;
  onDragStart?: (e: React.DragEvent<HTMLElement>, item: WorkbenchTabItem) => void;
  onDragEnd?: (e: React.DragEvent<HTMLElement>, item: WorkbenchTabItem) => void;
  onDragOver?: (e: React.DragEvent<HTMLElement>, item: WorkbenchTabItem) => void;
  onDrop?: (e: React.DragEvent<HTMLElement>, item: WorkbenchTabItem) => void;
  defaultCloseAriaLabel?: (label: string) => string;
  tabMaxWidthClassName?: string;
  className?: string;
  trailing?: React.ReactNode;
}

/**
 * Shared Tahoe-styled tab bar for Center, Split, and Inspector workbench docks:
 * - Unified `ukihashi-tab-active` squircle highlight on the active tab
 * - Horizontal wheel scrolling (`deltaY` -> `scrollLeft`) + smooth CSS `mask-image` overflow fades
 * - Valid WAI-ARIA structure (no `<button>` nested inside `role="tab"`)
 * - Roving `tabIndex` with Left / Right / Home / End keyboard navigation
 * - `group-focus-within:opacity-100` on close buttons & optional drag-and-drop hooks
 */
export const WorkbenchTabBar: React.FC<WorkbenchTabBarProps> = ({
  items,
  activeId,
  ariaLabel,
  onSelect,
  onClose,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  defaultCloseAriaLabel,
  tabMaxWidthClassName = 'max-w-[172px]',
  className = '',
  trailing,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [overflow, setOverflow] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const activeIndex = useMemo(
    () => items.findIndex((item) => item.id === activeId),
    [items, activeId]
  );
  const focusableIndex = activeIndex >= 0 ? activeIndex : 0;

  const updateOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const ensureTabVisible = useCallback(
    (index: number) => {
      const container = scrollRef.current;
      const tabWrap = tabItemRefs.current[index];
      if (!container || !tabWrap) return;

      const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
      if (maxScroll <= 0) {
        updateOverflow();
        return;
      }

      if (index === items.length - 1) {
        // Flush-scroll to the very end so the rightmost tab and its × close button sit clear of any right fade mask
        container.scrollLeft = maxScroll;
        updateOverflow();
        return;
      }

      if (index === 0) {
        container.scrollLeft = 0;
        updateOverflow();
        return;
      }

      const itemWidth = tabWrap.offsetWidth;
      if (itemWidth > 0) {
        const edgePad = 24;
        const itemLeft = tabWrap.offsetLeft;
        const itemRight = itemLeft + itemWidth;
        const viewLeft = container.scrollLeft;
        const viewRight = viewLeft + container.clientWidth;

        if (itemRight > viewRight - edgePad) {
          container.scrollLeft = Math.min(maxScroll, itemRight - container.clientWidth + edgePad);
        } else if (itemLeft < viewLeft + edgePad) {
          container.scrollLeft = Math.max(0, itemLeft - edgePad);
        }
      } else {
        tabWrap.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
      }
      updateOverflow();
    },
    [items.length, updateOverflow]
  );

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const ensureTabVisibleRef = useRef(ensureTabVisible);
  ensureTabVisibleRef.current = ensureTabVisible;

  useEffect(() => {
    updateOverflow();
  }, [items.length, activeId, updateOverflow]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let lastClientWidth = el.clientWidth;
    const handleScroll = () => updateOverflow();
    const handleWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (el.clientWidth !== lastClientWidth) {
          lastClientWidth = el.clientWidth;
          if (activeIndexRef.current >= 0) {
            ensureTabVisibleRef.current(activeIndexRef.current);
            return;
          }
        }
        updateOverflow();
      });
      observer.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheel);
      observer?.disconnect();
    };
  }, [updateOverflow]);

  // Keep active tab (including its × close button) fully visible before paint and clear of overflow fade masks
  useLayoutEffect(() => {
    if (activeIndex < 0) return;
    ensureTabVisible(activeIndex);
  }, [activeIndex, activeId, items.length, ensureTabVisible]);

  const maskStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!overflow.left && !overflow.right) return undefined;
    const gradient =
      overflow.left && overflow.right
        ? 'linear-gradient(to right, transparent 0%, black 18px, black calc(100% - 18px), transparent 100%)'
        : overflow.left
          ? 'linear-gradient(to right, transparent 0%, black 18px, black 100%)'
          : 'linear-gradient(to right, black 0%, black calc(100% - 18px), transparent 100%)';
    return {
      maskImage: gradient,
      WebkitMaskImage: gradient,
    };
  }, [overflow.left, overflow.right]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length === 0) return;
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (index + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const targetItem = items[nextIndex];
    if (!targetItem) return;
    onSelect(targetItem.id);
    const nextButton = tabRefs.current[nextIndex];
    nextButton?.focus();
    ensureTabVisible(nextIndex);
  };

  return (
    <div className={`no-drag flex min-w-0 items-center gap-1 ${className}`}>
      <div
        ref={scrollRef}
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        style={maskStyle}
        className="ukihashi-no-scrollbar relative flex min-w-0 items-center gap-1 overflow-x-auto px-0.5 py-0.5"
      >
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          const canClose = Boolean(onClose) && item.closable !== false;
          const canDrag = Boolean(item.draggable);
          const closeLabel =
            item.closeAriaLabel ??
            (defaultCloseAriaLabel ? defaultCloseAriaLabel(item.label) : `Close ${item.label}`);

          return (
            <div
              key={item.id}
              ref={(el) => {
                tabItemRefs.current[idx] = el;
              }}
              role="presentation"
              draggable={canDrag}
              onDragStart={canDrag && onDragStart ? (e) => onDragStart(e, item) : undefined}
              onDragEnd={canDrag && onDragEnd ? (e) => onDragEnd(e, item) : undefined}
              onDragOver={onDragOver ? (e) => onDragOver(e, item) : undefined}
              onDrop={onDrop ? (e) => onDrop(e, item) : undefined}
              onMouseDown={(e) => {
                if (e.button === 1 && canClose) {
                  e.preventDefault();
                  onClose?.(item.id);
                }
              }}
              className={`group flex h-7 shrink-0 items-center rounded-md text-xs transition-colors ${
                item.maxWidthClassName ?? tabMaxWidthClassName
              } ${canDrag ? 'cursor-grab active:cursor-grabbing' : ''} ${
                isActive
                  ? 'ukihashi-tab-active font-medium'
                  : 'text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <button
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={idx === focusableIndex ? 0 : -1}
                title={item.tooltip ?? item.label}
                onClick={() => {
                  onSelect(item.id);
                  ensureTabVisible(idx);
                }}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md text-left ${
                  canClose ? 'pl-2 pr-1' : 'px-2'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.badge}
              </button>

              {canClose && (
                <button
                  type="button"
                  tabIndex={isActive ? 0 : -1}
                  aria-label={closeLabel}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose?.(item.id);
                  }}
                  className={`mr-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-opacity hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)] ${
                    isActive
                      ? 'text-[var(--ag-text-muted)] opacity-100'
                      : 'text-[var(--ag-text-muted)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {trailing}
    </div>
  );
};
