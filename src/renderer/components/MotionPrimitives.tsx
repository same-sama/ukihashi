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
 */
export const LiveEqualizer: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex h-2.5 items-end gap-[1.5px] ${className}`}
  >
    <span className="ukihashi-eq-bar ukihashi-eq-1 w-[1.75px] rounded-full bg-current" />
    <span className="ukihashi-eq-bar ukihashi-eq-2 w-[1.75px] rounded-full bg-current" />
    <span className="ukihashi-eq-bar ukihashi-eq-3 w-[1.75px] rounded-full bg-current" />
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

/**
 * Live elapsed seconds counter (`0:04`, `1m 12s`) for active agent work.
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
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const secs = Math.max(0, Math.floor((now - startMs) / 1000));
  const label =
    secs < 60
      ? `${secs}s`
      : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;

  return <span className={`font-mono tabular-nums ${className}`}>{label}</span>;
};
