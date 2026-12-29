import React, { useEffect, useState } from 'react';
import { AlertOctagon, Circle, CircleCheck, CircleDashed, Eye } from 'lucide-react';
import type { TaskStatus } from '../../shared/types';

/**
 * Orca / Linear-grade animated status glyph for tasks.
 * - `in_progress`: crisp dual-layer orbital arc ring with subtle breathing core.
 * - `queued`: gently rotating amber dashed ring.
 * - `review`: amber eye/focus glyph with calm pulse when live.
 * - `done`: emerald check circle with micro pop-in.
 */
export const TaskStatusGlyph: React.FC<{
  status: TaskStatus;
  live?: boolean;
  className?: string;
}> = ({ status, live = false, className = 'h-3.5 w-3.5' }) => {
  if (status === 'in_progress') {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center text-[var(--ag-accent)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" fill="none" className="h-full w-full overflow-visible">
          {/* Subtle track ring */}
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="1.75"
          />
          {/* Smoothly orbiting active arc */}
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="15 24"
            className="ukihashi-orbit-ring"
          />
          {/* Breathing live core */}
          <circle
            cx="8"
            cy="8"
            r={live ? '2.2' : '1.75'}
            fill="currentColor"
            className={live ? 'ukihashi-breathe-core' : 'opacity-75'}
          />
        </svg>
      </span>
    );
  }

  if (status === 'queued') {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center text-[var(--ag-text-secondary)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" fill="none" className="h-full w-full">
          <circle
            cx="8"
            cy="8"
            r="5.75"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="3.2 3.2"
            className="ukihashi-spin-slow"
          />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" opacity="0.85" />
        </svg>
      </span>
    );
  }

  if (status === 'done') {
    return (
      <CircleCheck
        aria-hidden="true"
        className={`ukihashi-check-pop shrink-0 text-emerald-500 ${className}`}
      />
    );
  }

  if (status === 'blocked') {
    return <AlertOctagon aria-hidden="true" className={`shrink-0 text-red-500 ${className}`} />;
  }

  if (status === 'review') {
    return <Eye aria-hidden="true" className={`shrink-0 text-[var(--ag-text-secondary)] ${className}`} />;
  }

  if (status === 'todo') {
    return (
      <CircleDashed
        aria-hidden="true"
        className={`shrink-0 text-[var(--ag-text-muted)] ${className}`}
      />
    );
  }

  return <Circle aria-hidden="true" className={`shrink-0 text-[var(--ag-text-muted)] ${className}`} />;
};

/**
 * Miniature Orca-style 3-bar harmonic live activity equalizer (for "执行中" pills & running states).
 * Animates via compositor-only `scaleY` transforms.
 */
export const LiveEqualizer: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex h-2.5 items-end gap-[1.5px] ${className}`}
  >
    <span className="ukihashi-eq-bar ukihashi-eq-1 h-full w-[1.75px] origin-bottom rounded-full bg-current" />
    <span className="ukihashi-eq-bar ukihashi-eq-2 h-full w-[1.75px] origin-bottom rounded-full bg-current" />
    <span className="ukihashi-eq-bar ukihashi-eq-3 h-full w-[1.75px] origin-bottom rounded-full bg-current" />
  </span>
);

/**
 * Calm 3-dot harmonic thinking wave (used in chat live working row).
 */
export const ThinkingDots: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span aria-hidden="true" className={`inline-flex items-center gap-[3px] ${className}`}>
    <span className="ukihashi-wave-dot ukihashi-wave-1 h-1 w-1 rounded-full bg-current" />
    <span className="ukihashi-wave-dot ukihashi-wave-2 h-1 w-1 rounded-full bg-current" />
    <span className="ukihashi-wave-dot ukihashi-wave-3 h-1 w-1 rounded-full bg-current" />
  </span>
);

/**
 * Calm emerald sonar/radar pulse indicating an external agent has finished work
 * and is actively holding a background wait listener (`后台挂载监听中`).
 */
export const ListeningRadar: React.FC<{ className?: string; size?: 'xs' | 'sm' }> = ({
  className = '',
  size = 'sm',
}) => {
  const outer = size === 'xs' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  const inner = size === 'xs' ? 'h-1.5 w-1.5' : 'h-[7px] w-[7px]';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center ${outer} ${className}`}
    >
      <span className="ukihashi-radar-ring absolute inset-0 rounded-full bg-emerald-500/45" />
      <span className={`relative rounded-full bg-emerald-500 ${inner}`} />
    </span>
  );
};

/**
 * Quiet monochrome pulsing indicator for native choice / permission prompts awaiting user action.
 */
export const AttentionPulseDot: React.FC<{ className?: string; size?: 'xs' | 'sm' }> = ({
  className = '',
  size = 'sm',
}) => {
  const outer = size === 'xs' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  const inner = size === 'xs' ? 'h-1.5 w-1.5' : 'h-[6px] w-[6px]';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center ${outer} ${className}`}
    >
      <span className="ukihashi-attention-ring absolute inset-0 rounded-full bg-[var(--ag-text)]/35" />
      <span className={`relative rounded-full bg-[var(--ag-text)] ${inner}`} />
    </span>
  );
};

/**
 * Precision tiny orbital spinner (replaces harsh generic spinners on avatars, tabs, steps).
 */
export const OrbitalSpinner: React.FC<{ className?: string }> = ({ className = 'h-3 w-3' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <circle
      cx="8"
      cy="8"
      r="6"
      stroke="currentColor"
      strokeOpacity="0.2"
      strokeWidth="2"
    />
    <circle
      cx="8"
      cy="8"
      r="6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeDasharray="14 25"
      className="ukihashi-orbit-ring"
    />
  </svg>
);

/**
 * Smooth grid-row collapsible container (macOS / Orca-style silky accordion).
 */
export const Collapsible: React.FC<{
  open: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ open, className = '', children }) => (
  <div
    aria-hidden={!open}
    {...(!open ? { inert: '' } : {})}
    className={`ukihashi-collapsible ${open ? 'ukihashi-collapsible-open' : ''} ${className}`}
  >
    <div className="min-h-0 overflow-hidden">{children}</div>
  </div>
);

export type PresenceVariant = 'popover' | 'modal' | 'drawer' | 'drawer-left' | 'toast' | 'fade';

export const PRESENCE_EXIT_MS: Record<PresenceVariant, number> = {
  popover: 70,
  modal: 120,
  drawer: 120,
  'drawer-left': 120,
  toast: 160,
  fade: 70,
};

const PRESENCE_CLASSES: Record<PresenceVariant, { enter: string; exit: string }> = {
  popover: { enter: 'ukihashi-popover', exit: 'ukihashi-popover-exit' },
  modal: { enter: 'ukihashi-modal', exit: 'ukihashi-modal-exit' },
  drawer: { enter: 'ukihashi-detail-panel', exit: 'ukihashi-drawer-exit' },
  'drawer-left': { enter: 'ukihashi-sidebar-in', exit: 'ukihashi-drawer-left-exit' },
  toast: { enter: 'ukihashi-toast-in', exit: 'ukihashi-toast-exit' },
  fade: { enter: 'ukihashi-tab-panel-in', exit: 'ukihashi-fade-exit' },
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Lightweight mount/unmount presence hook that keeps an overlay mounted through its
 * crisp asymmetric exit transition (70ms popovers, 120ms modals/drawers, 160ms toasts).
 */
export function usePresence(
  open: boolean,
  exitDurationMs = PRESENCE_EXIT_MS.popover
): { mounted: boolean; exiting: boolean; state: 'open' | 'exiting' | 'closed' } {
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setExiting(false);
      return;
    }
    if (!mounted) return;
    if (exitDurationMs <= 0 || prefersReducedMotion()) {
      setExiting(false);
      setMounted(false);
      return;
    }
    setExiting(true);
    const timer = window.setTimeout(() => {
      setExiting(false);
      setMounted(false);
    }, exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitDurationMs]);

  return {
    mounted: open || mounted,
    exiting: !open && exiting,
    state: open ? 'open' : exiting ? 'exiting' : 'closed',
  };
}

export interface PresenceTransitionProps {
  open: boolean;
  variant?: PresenceVariant;
  durationMs?: number;
  className?: string;
  children:
    | React.ReactNode
    | ((args: { exiting: boolean; className: string }) => React.ReactNode);
}

/**
 * Presence wrapper applying Tahoe three-tier enter & crisp exit animations.
 * Accepts either plain JSX or a render function `{({ exiting, className }) => ...}`.
 */
export const PresenceTransition: React.FC<PresenceTransitionProps> = ({
  open,
  variant = 'popover',
  durationMs,
  className = '',
  children,
}) => {
  const exitMs = durationMs ?? PRESENCE_EXIT_MS[variant];
  const { mounted, exiting } = usePresence(open, exitMs);
  if (!mounted) return null;

  const animClass = exiting ? PRESENCE_CLASSES[variant].exit : PRESENCE_CLASSES[variant].enter;
  if (typeof children === 'function') {
    return <>{children({ exiting, className: animClass })}</>;
  }
  return (
    <div data-state={exiting ? 'closed' : 'open'} className={`${animClass} ${className}`}>
      {children}
    </div>
  );
};

// Shared module-level 1s ticker so N mounted LiveElapsedTimers share a single setInterval.
const elapsedListeners = new Set<() => void>();
let elapsedNow = Date.now();
let elapsedIntervalId: number | null = null;

function subscribeElapsedTicker(listener: () => void): () => void {
  elapsedListeners.add(listener);
  if (elapsedIntervalId === null) {
    elapsedNow = Date.now();
    elapsedIntervalId = window.setInterval(() => {
      elapsedNow = Date.now();
      elapsedListeners.forEach((fn) => fn());
    }, 1000);
  }
  return () => {
    elapsedListeners.delete(listener);
    if (elapsedListeners.size === 0 && elapsedIntervalId !== null) {
      window.clearInterval(elapsedIntervalId);
      elapsedIntervalId = null;
    }
  };
}

/**
 * Live elapsed seconds counter (`0s`, `1m 12s`) for active agent work.
 * Shares a single module-level 1s interval across all mounted instances.
 */
export const LiveElapsedTimer: React.FC<{ since?: string | number | null; className?: string }> = ({
  since,
  className = '',
}) => {
  const [fallbackStart] = useState(() => Date.now());
  const startMs = (() => {
    if (typeof since === 'number' && Number.isFinite(since)) return since;
    if (typeof since === 'string') {
      const parsed = new Date(since).getTime();
      if (Number.isFinite(parsed)) return parsed;
    }
    return fallbackStart;
  })();

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    return subscribeElapsedTicker(() => setNow(elapsedNow));
  }, []);

  const secs = Math.max(0, Math.floor((now - startMs) / 1000));
  const label =
    secs < 60
      ? `${secs}s`
      : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;

  return <span className={`font-mono tabular-nums ${className}`}>{label}</span>;
};
