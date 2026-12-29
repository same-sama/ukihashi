import React, {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { OrbitalSpinner } from './MotionPrimitives';

export type TahoeButtonVariant =
  | 'primary'
  | 'solid'
  | 'secondary'
  | 'tertiary'
  | 'ghost'
  | 'destructive';

export type TahoeButtonSize = 'compact' | 'default' | 'icon-compact' | 'icon';

const VARIANT_CLASSES: Record<TahoeButtonVariant, string> = {
  primary: 'ukihashi-btn-primary font-medium',
  solid: 'ukihashi-btn-solid font-medium',
  secondary: 'ukihashi-btn-secondary font-medium',
  tertiary: 'ukihashi-btn-tertiary font-medium',
  ghost:
    'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:not-aria-busy:opacity-45',
  destructive: 'ukihashi-btn-destructive font-medium',
};

const SIZE_CLASSES: Record<TahoeButtonSize, string> = {
  compact: 'h-7 px-3 text-xs leading-[18px] gap-1.5 rounded-lg',
  default: 'h-9 px-4 text-[13px] leading-5 gap-1.5 rounded-[10px]',
  'icon-compact': 'h-7 w-7 p-0 rounded-md',
  icon: 'h-9 w-9 p-0 rounded-lg',
};

export interface TahoeButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: TahoeButtonVariant;
  size?: TahoeButtonSize;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

/**
 * Tahoe-aligned button primitive adhering to DESIGN_STANDARD.md §6.2:
 * - Two-step control ladder (28px compact / 36px default)
 * - Optical icon padding (-4px on the icon side so icons never look inset)
 * - Loading state stays full-strength opaque under `aria-busy="true"`
 */
export const TahoeButton = forwardRef<HTMLButtonElement, TahoeButtonProps>(function TahoeButton(
  {
    variant = 'secondary',
    size = 'compact',
    loading = false,
    leadingIcon,
    trailingIcon,
    disabled,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref
) {
  const isTextSize = size === 'compact' || size === 'default';
  const opticalLeft = isTextSize && leadingIcon ? (size === 'compact' ? 'pl-2' : 'pl-3') : '';
  const opticalRight = isTextSize && trailingIcon ? (size === 'compact' ? 'pr-2' : 'pr-3') : '';

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`ukihashi-press inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap outline-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${opticalLeft} ${opticalRight} ${className}`}
      {...rest}
    >
      {leadingIcon && (loading ? <OrbitalSpinner className="h-3 w-3" /> : leadingIcon)}
      {!leadingIcon && !trailingIcon ? (
        <span className="relative inline-grid place-items-center">
          <span className={loading ? 'opacity-0' : ''}>{children}</span>
          {loading && <OrbitalSpinner className="absolute h-3.5 w-3.5" />}
        </span>
      ) : children}
      {trailingIcon && (loading && !leadingIcon ? <OrbitalSpinner className="h-3 w-3" /> : trailingIcon)}
    </button>
  );
});

/**
 * Tahoe "One Light": calm 8px breathing lake-blue dot beside the single active
 * running step in a thread or card.
 */
export const OneLightDot: React.FC<{ className?: string; title?: string }> = ({
  className = '',
  title,
}) => (
  <span
    aria-hidden={title ? undefined : true}
    title={title}
    className={`ukihashi-one-light ${className}`}
  />
);

/**
 * Sculpted keyboard shortcut cap (`⌘K`, `Esc`, `F`, `T`, etc.).
 */
export const KeyCap: React.FC<{ children: ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <kbd className={`ukihashi-keycap ${className}`}>{children}</kbd>;

interface FluidRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isDisabledFluidRow(el: HTMLElement): boolean {
  return (
    el.hasAttribute('disabled') ||
    el.getAttribute('aria-disabled') === 'true' ||
    el.hasAttribute('data-disabled')
  );
}

function measureFluidItem(container: HTMLElement, item: HTMLElement): FluidRect {
  const containerRect = container.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  return {
    x: itemRect.left - containerRect.left + container.scrollLeft,
    y: itemRect.top - containerRect.top + container.scrollTop,
    width: itemRect.width,
    height: itemRect.height,
  };
}

export interface FluidHoverListProps extends HTMLAttributes<HTMLDivElement> {
  /** Radius class for the gliding highlight pill (e.g. `rounded-lg`, `rounded-md`). */
  pillClassName?: string;
  /** Optional controlled item identifier matching `data-fluid-id` (for keyboard-driven menus). */
  activeId?: string | null;
  /** Keep keyboard navigation immune to stationary pointer hovers. */
  keyboardDriven?: boolean;
  children: ReactNode;
}

/**
 * Tahoe-adapted Fluid Hover container:
 * Renders one GPU-accelerated highlight layer gliding smoothly across `[data-fluid-item]`
 * rows. On fresh pointer entry the highlight fades in on target instead of flying across
 * the list; disabled rows are automatically skipped.
 */
export const FluidHoverList: React.FC<FluidHoverListProps> = ({
  pillClassName = 'rounded-lg',
  activeId,
  keyboardDriven = false,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastHoveredElRef = useRef<HTMLElement | null>(null);
  const activeIdRef = useRef<string | null | undefined>(activeId);
  activeIdRef.current = activeId;
  const hasVisibleRectRef = useRef(false);
  const [rect, setRect] = useState<FluidRect | null>(null);
  const [snap, setSnap] = useState(true);

  const updateTarget = useCallback((item: HTMLElement | null, forceSnap = false) => {
    const container = containerRef.current;
    if (!container || !item || isDisabledFluidRow(item)) {
      hasVisibleRectRef.current = false;
      lastHoveredElRef.current = null;
      setRect(null);
      return;
    }
    const next = measureFluidItem(container, item);
    if (next.width === 0 || next.height === 0) return;
    const fresh = forceSnap || !hasVisibleRectRef.current;
    hasVisibleRectRef.current = true;
    lastHoveredElRef.current = item;
    setSnap(fresh);
    setRect(next);
  }, []);

  const syncControlledActiveId = useCallback(
    (forceSnap = false) => {
      const id = activeIdRef.current;
      if (id === undefined) return;
      const container = containerRef.current;
      if (!container) return;
      if (!id) {
        updateTarget(null);
        return;
      }
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(id)
          : id.replace(/"/g, '\\"');
      const target = container.querySelector<HTMLElement>(`[data-fluid-id="${escaped}"]`);
      updateTarget(target, forceSnap);
    },
    [updateTarget]
  );

  // Controlled activeId support (e.g. CommandMenu keyboard arrows & initial <dialog> open)
  useLayoutEffect(() => {
    if (activeId === undefined) return;
    syncControlledActiveId(false);
    const rafId = window.requestAnimationFrame(() => syncControlledActiveId(true));
    return () => window.cancelAnimationFrame(rafId);
  }, [activeId, syncControlledActiveId]);

  // Keep active highlight synced on resize (including when a <dialog> transitions from closed to open)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (activeIdRef.current !== undefined) {
        syncControlledActiveId(true);
      } else if (lastHoveredElRef.current && container.contains(lastHoveredElRef.current)) {
        const next = measureFluidItem(container, lastHoveredElRef.current);
        if (next.width > 0 && next.height > 0) {
          setSnap(true);
          setRect(next);
        }
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [syncControlledActiveId]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
    if (keyboardDriven) return;
    const container = containerRef.current;
    if (!container) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-fluid-item]');
    if (!target || !container.contains(target) || isDisabledFluidRow(target)) {
      if (hasVisibleRectRef.current) updateTarget(null);
      return;
    }
    if (target === lastHoveredElRef.current && hasVisibleRectRef.current) return;
    updateTarget(target);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e);
    if (keyboardDriven) return;
    updateTarget(null);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative ${className}`}
      {...rest}
    >
      <div
        aria-hidden="true"
        data-snap={snap ? 'true' : 'false'}
        className={`ukihashi-fluid-pill z-0 ${pillClassName}`}
        style={{
          opacity: rect ? 1 : 0,
          transform: rect ? `translate3d(${rect.x}px, ${rect.y}px, 0)` : 'translate3d(0, 0, 0)',
          width: rect ? `${rect.width}px` : 0,
          height: rect ? `${rect.height}px` : 0,
        }}
      />
      {children}
    </div>
  );
};
