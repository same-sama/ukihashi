import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { File, FileCode2, FileText, Image as ImageIcon, X } from 'lucide-react';

const IMAGE_FILE_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
const CODE_FILE_RE =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|css|scss|html|json|yaml|yml|toml|sh|sql)$/i;

/**
 * Shared file-type icon helper for Center, Split, and Inspector workbench tabs.
 */
export function renderWorkbenchFileIcon(
  name: string,
  className = 'h-3.5 w-3.5 shrink-0'
): React.ReactNode {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.mdx') || lower.endsWith('.markdown')) {
    return (
      <FileText
        aria-hidden="true"
        className={`${className} text-[var(--ag-accent)]`}
        strokeWidth={1.65}
      />
    );
  }
  if (IMAGE_FILE_RE.test(lower)) {
    return <ImageIcon aria-hidden="true" className={`${className} opacity-75`} strokeWidth={1.65} />;
  }
  if (CODE_FILE_RE.test(lower)) {
    return <FileCode2 aria-hidden="true" className={`${className} opacity-75`} strokeWidth={1.65} />;
  }
  return <File aria-hidden="true" className={`${className} opacity-65`} strokeWidth={1.65} />;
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

  useEffect(() => {
    updateOverflow();
  }, [items.length, activeId, updateOverflow]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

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
      observer = new ResizeObserver(() => updateOverflow());
      observer.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheel);
      observer?.disconnect();
    };
  }, [updateOverflow]);

  // Keep active tab visible when selection changes programmatically
  useEffect(() => {
    if (activeIndex < 0) return;
    const tabEl = tabRefs.current[activeIndex];
    tabEl?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [activeIndex]);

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
    nextButton?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  };

  return (
    <div className={`no-drag flex min-w-0 items-center gap-1 ${className}`}>
      <div
        ref={scrollRef}
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        style={maskStyle}
        className="ukihashi-no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto"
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
                onClick={() => onSelect(item.id)}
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
