import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { PRESENCE_EXIT_MS, usePresence } from './MotionPrimitives';
import { FluidHoverList, KeyCap } from './TahoePrimitives';

export interface TahoeMenuActionItem {
  type?: 'item';
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  shortcut?: string;
  trailing?: React.ReactNode;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export interface TahoeMenuSeparator {
  type: 'separator';
  id?: string;
}

export interface TahoeMenuLabel {
  type: 'label';
  id?: string;
  label: string;
}

export type TahoeMenuEntry = TahoeMenuActionItem | TahoeMenuSeparator | TahoeMenuLabel;

export interface TahoeMenuProps {
  open: boolean;
  onClose: () => void;
  items: TahoeMenuEntry[];
  triggerRef?: React.RefObject<HTMLElement | null>;
  ariaLabel?: string;
  align?: 'left' | 'right';
  side?: 'bottom' | 'top';
  size?: 'compact' | 'default';
  widthClassName?: string;
  maxHeightClassName?: string;
  closeOnScrollOutside?: boolean;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

function isActionItem(entry: TahoeMenuEntry): entry is TahoeMenuActionItem {
  return entry.type !== 'separator' && entry.type !== 'label';
}

/**
 * Reusable Tahoe floating dropdown menu:
 * - `.ukihashi-floating` Level 2 surface with crisp 70ms exit via `usePresence`
 * - `FluidHoverList` continuous glide with pointer/keyboard mutual-exclusion (`keyboardDriven`)
 * - Valid `role="menu"` / `role="menuitem"` + Up / Down / Home / End / Escape keyboard navigation
 * - Restores focus to trigger on Escape/selection (without stealing focus on outside clicks)
 * - Safe scroll-outside handling (never closes when scrolling inside itself)
 */
export const TahoeMenu: React.FC<TahoeMenuProps> = ({
  open,
  onClose,
  items,
  triggerRef,
  ariaLabel,
  align = 'right',
  side = 'bottom',
  size = 'compact',
  widthClassName = 'w-52',
  maxHeightClassName = 'max-h-[60vh]',
  closeOnScrollOutside = true,
  header,
  footer,
  className = '',
}) => {
  const { mounted, exiting } = usePresence(open, PRESENCE_EXIT_MS.popover);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closeReasonRef = useRef<'escape' | 'select' | 'outside' | 'scroll' | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [activeId, setActiveId] = useState<string | null>(null);
  const [keyboardDriven, setKeyboardDriven] = useState(false);

  const enabledItems = useMemo(
    () => items.filter((entry): entry is TahoeMenuActionItem => isActionItem(entry) && !entry.disabled),
    [items]
  );

  const requestClose = useCallback((reason: 'escape' | 'select' | 'outside' | 'scroll') => {
    closeReasonRef.current = reason;
    onCloseRef.current();
  }, []);

  // Capture trigger/previous focus on open; focus menu container; restore cleanly on close
  useEffect(() => {
    if (open) {
      closeReasonRef.current = null;
      lastPointerRef.current = null;
      setActiveId(null);
      setKeyboardDriven(false);
      previousFocusRef.current =
        triggerRef?.current ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);

      const rafId = window.requestAnimationFrame(() => {
        menuRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    const reason = closeReasonRef.current;
    const returnTarget = triggerRef?.current ?? previousFocusRef.current;
    if (!returnTarget || !returnTarget.isConnected) return;

    if (reason === 'escape') {
      returnTarget.focus({ preventScroll: true });
    } else if (reason === 'select') {
      window.requestAnimationFrame(() => {
        const activeEl = document.activeElement;
        const focusLost =
          !activeEl ||
          activeEl === document.body ||
          (menuRef.current && menuRef.current.contains(activeEl));
        if (focusLost && returnTarget.isConnected) {
          returnTarget.focus({ preventScroll: true });
        }
      });
    }
  }, [open, triggerRef]);

  // Outside pointer-down, global Escape fallback, and safe scroll-outside listener
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      requestClose('outside');
    };

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      requestClose('escape');
    };

    const handleScroll = (e: Event) => {
      if (!closeOnScrollOutside) return;
      const target = e.target;
      // Never close when scrolling inside the menu itself
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      // Close only when an ancestor of the trigger/menu (or document) scrolls
      const anchor = triggerRef?.current ?? menuRef.current;
      const isAncestorScroll =
        target === document || (target instanceof Node && Boolean(anchor && target.contains(anchor)));
      if (isAncestorScroll) {
        requestClose('scroll');
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleWindowKeyDown);
    if (closeOnScrollOutside) {
      window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    }
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
      if (closeOnScrollOutside) {
        window.removeEventListener('scroll', handleScroll, { capture: true });
      }
    };
  }, [open, triggerRef, closeOnScrollOutside, requestClose]);

  const moveFocus = useCallback(
    (nextIndex: number) => {
      const target = enabledItems[nextIndex];
      if (!target) return;
      setKeyboardDriven(true);
      setActiveId(target.id);
      const btn = itemRefs.current.get(target.id);
      btn?.focus({ preventScroll: true });
      btn?.scrollIntoView?.({ block: 'nearest' });
    },
    [enabledItems]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      requestClose('escape');
      return;
    }
    if (e.key === 'Tab') {
      requestClose('outside');
      return;
    }
    if (enabledItems.length === 0) return;

    const currentIndex = activeId ? enabledItems.findIndex((item) => item.id === activeId) : -1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = currentIndex < 0 ? 0 : (currentIndex + 1) % enabledItems.length;
      moveFocus(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next =
        currentIndex < 0
          ? enabledItems.length - 1
          : (currentIndex - 1 + enabledItems.length) % enabledItems.length;
      moveFocus(next);
    } else if (e.key === 'Home') {
      e.preventDefault();
      moveFocus(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      moveFocus(enabledItems.length - 1);
    }
  };

  if (!mounted) return null;

  const positionClass = `${align === 'right' ? 'right-0' : 'left-0'} ${
    side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
  }`;
  const animClass = exiting
    ? 'ukihashi-popover-exit'
    : side === 'top'
      ? 'ukihashi-ag-menu-up'
      : 'ukihashi-ag-menu-down';
  const rowHeightClass = size === 'default' ? 'min-h-9 text-[13px]' : 'min-h-7 text-xs';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      tabIndex={-1}
      data-state={exiting ? 'closed' : 'open'}
      onKeyDown={handleKeyDown}
      onPointerMove={(e) => {
        const prev = lastPointerRef.current;
        if (!prev || Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 2) {
          lastPointerRef.current = { x: e.clientX, y: e.clientY };
          if (keyboardDriven) setKeyboardDriven(false);
        }
      }}
      className={`${animClass} ukihashi-floating ukihashi-picker-scroll no-drag absolute z-50 overflow-y-auto rounded-xl p-1 outline-none ${positionClass} ${widthClassName} ${maxHeightClassName} ${className}`}
    >
      {header}
      <FluidHoverList
        activeId={activeId}
        keyboardDriven={keyboardDriven}
        pillClassName="rounded-lg"
      >
        {items.map((entry, idx) => {
          if (entry.type === 'separator') {
            return (
              <div
                key={entry.id ?? `sep-${idx}`}
                role="separator"
                className="my-1 h-px bg-[var(--ag-border)]"
              />
            );
          }

          if (entry.type === 'label') {
            return (
              <div
                key={entry.id ?? `lbl-${idx}`}
                role="presentation"
                className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-[var(--ag-text-muted)]"
              >
                {entry.label}
              </div>
            );
          }

          const isDanger = entry.tone === 'danger';
          return (
            <button
              key={entry.id}
              ref={(el) => {
                if (el) itemRefs.current.set(entry.id, el);
                else itemRefs.current.delete(entry.id);
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={entry.disabled}
              aria-disabled={entry.disabled || undefined}
              data-fluid-item=""
              data-fluid-id={entry.id}
              onPointerEnter={() => {
                if (!keyboardDriven && !entry.disabled) {
                  setActiveId(entry.id);
                }
              }}
              onPointerLeave={() => {
                if (!keyboardDriven && activeId === entry.id) {
                  setActiveId(null);
                }
              }}
              onClick={() => {
                if (entry.disabled) return;
                requestClose('select');
                entry.onSelect();
              }}
              className={`relative z-10 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${rowHeightClass} ${
                isDanger
                  ? 'text-[var(--ag-danger-text)] hover:bg-[var(--ag-danger-bg)]'
                  : 'text-[var(--ag-text)]'
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {entry.icon && (
                  <span
                    className={`shrink-0 ${
                      isDanger ? 'text-[var(--ag-danger-text)]' : 'text-[var(--ag-text-muted)]'
                    }`}
                  >
                    {entry.icon}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{entry.label}</span>
                  {entry.description && (
                    <span className="block truncate text-[11px] text-[var(--ag-text-muted)]">
                      {entry.description}
                    </span>
                  )}
                </span>
              </span>

              <span className="flex shrink-0 items-center gap-1.5">
                {entry.trailing}
                {entry.checked && (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ag-text)]" />
                )}
                {entry.shortcut && <KeyCap>{entry.shortcut}</KeyCap>}
              </span>
            </button>
          );
        })}
      </FluidHoverList>
      {footer}
    </div>
  );
};
