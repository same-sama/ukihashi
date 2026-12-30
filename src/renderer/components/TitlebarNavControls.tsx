import React from 'react';
import { ArrowLeft, ArrowRight, Search } from 'lucide-react';
import { useT } from '../i18n';
import { appMessages } from '../i18n/messages/app';

export interface TitlebarNavControlsProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onOpenSearch: () => void;
  isMac?: boolean;
}

export const SidebarToggleIcon: React.FC<{ open: boolean; className?: string }> = ({
  open,
  className = 'h-4 w-4',
}) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect
      x="1.5"
      y="1.5"
      width="13"
      height="13"
      rx="1.65"
      stroke="currentColor"
      strokeWidth="1.4"
    />
    {open ? (
      <path
        d="M3.15 1.5H5.7V14.5H3.15C2.24 14.5 1.5 13.76 1.5 12.85V3.15C1.5 2.24 2.24 1.5 3.15 1.5Z"
        fill="currentColor"
      />
    ) : (
      <line
        x1="5.7"
        y1="1.5"
        x2="5.7"
        y2="14.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    )}
  </svg>
);

export const TitlebarNavControls: React.FC<TitlebarNavControlsProps> = ({
  sidebarOpen,
  onToggleSidebar,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onOpenSearch,
  isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac'),
}) => {
  const { t } = useT(appMessages);
  const backShortcut = isMac ? '⌘[' : 'Ctrl+[';
  const forwardShortcut = isMac ? '⌘]' : 'Ctrl+]';
  const toggleLabel = sidebarOpen ? t('collapseSidebarTitle') : t('expandSidebarTitle');

  return (
    <div
      role="toolbar"
      aria-label={t('titlebarNavAria')}
      data-titlebar-nav=""
      className="titlebar-nav-anchor no-drag absolute top-0 z-[25] flex h-10 items-center gap-1 select-none"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label={toggleLabel}
        aria-expanded={sidebarOpen}
        title={toggleLabel}
        data-sidebar-toggle=""
        className="no-drag ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
      >
        <SidebarToggleIcon open={sidebarOpen} className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onGoBack}
        disabled={!canGoBack}
        aria-label={t('navBackAria')}
        aria-keyshortcuts={isMac ? 'Meta+[' : 'Control+['}
        title={t('navBackTitle', { shortcut: backShortcut })}
        data-nav-back=""
        className="no-drag ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:pointer-events-none disabled:opacity-35"
      >
        <ArrowLeft className="h-[17px] w-[17px]" strokeWidth={1.6} />
      </button>

      <button
        type="button"
        onClick={onGoForward}
        disabled={!canGoForward}
        aria-label={t('navForwardAria')}
        aria-keyshortcuts={isMac ? 'Meta+]' : 'Control+]'}
        title={t('navForwardTitle', { shortcut: forwardShortcut })}
        data-nav-forward=""
        className="no-drag ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:pointer-events-none disabled:opacity-35"
      >
        <ArrowRight className="h-[17px] w-[17px]" strokeWidth={1.6} />
      </button>

      <button
        type="button"
        onClick={onOpenSearch}
        aria-label={t('searchShortcutTitle')}
        aria-keyshortcuts="Meta+K Control+K"
        title={t('searchShortcutTitle')}
        data-titlebar-search=""
        className="no-drag ukihashi-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
      >
        <Search className="h-[15px] w-[15px]" strokeWidth={1.6} />
      </button>
    </div>
  );
};
