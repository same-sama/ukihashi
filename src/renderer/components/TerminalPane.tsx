import React, { useEffect, useRef, useState } from 'react';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import type { FontSizePreference, TerminalSessionInfo, UkihashiEvent } from '../../shared/types';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

interface TerminalPaneProps {
  session: TerminalSessionInfo;
  visible: boolean;
  resolvedDark: boolean;
  fontSize?: number | FontSizePreference;
  onRestart?: () => Promise<void>;
  onOpenPath?: (p: string) => Promise<void>;
}

type TerminalEvent = Extract<UkihashiEvent, { type: 'terminal:data' | 'terminal:exit' }>;
type TerminalDataEventWithSeq = Extract<UkihashiEvent, { type: 'terminal:data' }> & {
  seq?: number;
};
type TerminalEventHandler = (event: TerminalEvent) => void;
type UkihashiWithSeqBuffer = typeof window.ukihashi & {
  terminalBufferWithSeq?: (sessionId: string) => Promise<{ data: string; seq: number }>;
};

// Module-level shared event dispatcher so N terminals register only 1 global IPC listener.
const terminalListeners = new Map<string, Set<TerminalEventHandler>>();
let globalTerminalEventUnsub: (() => void) | null = null;

function subscribeTerminalSession(sessionId: string, handler: TerminalEventHandler): () => void {
  let handlers = terminalListeners.get(sessionId);
  if (!handlers) {
    handlers = new Set();
    terminalListeners.set(sessionId, handlers);
  }
  handlers.add(handler);

  if (!globalTerminalEventUnsub && window.ukihashi?.onEvent) {
    globalTerminalEventUnsub = window.ukihashi.onEvent((event: UkihashiEvent) => {
      if (event.type !== 'terminal:data' && event.type !== 'terminal:exit') return;
      const targetHandlers = terminalListeners.get(event.sessionId);
      if (!targetHandlers || targetHandlers.size === 0) return;
      for (const fn of targetHandlers) {
        fn(event);
      }
    });
  }

  return () => {
    const current = terminalListeners.get(sessionId);
    if (current) {
      current.delete(handler);
      if (current.size === 0) {
        terminalListeners.delete(sessionId);
      }
    }
    if (terminalListeners.size === 0 && globalTerminalEventUnsub) {
      globalTerminalEventUnsub();
      globalTerminalEventUnsub = null;
    }
  };
}

const DARK_PALETTE: ITheme = {
  background: '#111111',
  foreground: '#ededec',
  cursor: '#ededec',
  cursorAccent: '#111111',
  selectionBackground: 'rgba(255, 255, 255, 0.18)',
  black: '#1f1f1f',
  red: '#f87171',
  green: '#34d399',
  yellow: '#fbbf24',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#ededed',
  brightBlack: '#93969f',
  brightRed: '#fca5a5',
  brightGreen: '#6ee7b7',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#ffffff',
};

const LIGHT_PALETTE: ITheme = {
  background: '#ffffff',
  foreground: '#171717',
  cursor: '#171717',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(0, 0, 0, 0.12)',
  black: '#171717',
  red: '#dc2626',
  green: '#059669',
  yellow: '#d97706',
  blue: '#2563eb',
  magenta: '#9333ea',
  cyan: '#0891b2',
  white: '#f5f5f5',
  brightBlack: '#666666',
  brightRed: '#ef4444',
  brightGreen: '#10b981',
  brightYellow: '#f59e0b',
  brightBlue: '#3b82f6',
  brightMagenta: '#a855f7',
  brightCyan: '#06b6d4',
  brightWhite: '#ffffff',
};

function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  try {
    const val = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  } catch {
    return fallback;
  }
}

function resolveTerminalTheme(resolvedDark: boolean): ITheme {
  const base = resolvedDark ? DARK_PALETTE : LIGHT_PALETTE;
  const background = readCssToken('--ag-canvas', base.background!);
  const foreground = readCssToken('--ag-text', base.foreground!);
  const muted = readCssToken('--ag-text-muted', base.brightBlack!);
  return {
    ...base,
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    brightBlack: muted,
  };
}

function resolveTerminalFontSize(fontSize?: number | FontSizePreference): number {
  if (typeof fontSize === 'number' && Number.isFinite(fontSize)) {
    return Math.min(24, Math.max(10, Math.round(fontSize)));
  }
  if (fontSize === 'compact') return 12;
  if (fontSize === 'comfortable') return 14;
  return 13;
}

const TerminalPaneInner: React.FC<TerminalPaneProps> = ({
  session,
  visible,
  resolvedDark,
  fontSize,
  onRestart,
  onOpenPath,
}) => {
  const { t } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const resolvedFontSize = resolveTerminalFontSize(fontSize);
  const resolvedFontSizeRef = useRef(resolvedFontSize);
  resolvedFontSizeRef.current = resolvedFontSize;
  const resolvedDarkRef = useRef(resolvedDark);
  resolvedDarkRef.current = resolvedDark;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [alive, setAlive] = useState(session.alive);
  const [exitCode, setExitCode] = useState<number | null>(session.exitCode ?? null);
  const [windowFocused, setWindowFocused] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hasFocus() : true
  );

  useEffect(() => {
    setAlive(session.alive);
    setExitCode(session.exitCode ?? null);
  }, [session.id, session.alive, session.exitCode]);

  useEffect(() => {
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: visibleRef.current && (typeof document === 'undefined' || document.hasFocus()),
      cursorStyle: 'bar',
      fontSize: resolvedFontSizeRef.current,
      lineHeight: 1.38,
      fontFamily: "'SF Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      scrollback: 1800,
      theme: resolveTerminalTheme(resolvedDarkRef.current),
      macOptionIsMeta: true,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    termRef.current = term;
    fitRef.current = fitAddon;

    let disposed = false;
    let hydrated = false;
    let hydratedSeq: number | null = null;
    const pendingChunks: Array<{ chunk: string; seq?: number }> = [];
    let pendingExit: { exitCode: number | null } | null = null;

    const syncSize = () => {
      if (disposed || !container.offsetWidth || !container.offsetHeight) return;
      try {
        fitAddon.fit();
        if (term.cols > 0 && term.rows > 0) {
          void window.ukihashi.terminalResize(session.id, term.cols, term.rows);
        }
      } catch {
        // ignore layout race
      }
    };

    const writeExitBanner = (code: number | null) => {
      setAlive(false);
      setExitCode(code);
      term.write(
        `\r\n\x1b[90m[${tRef.current('terminalProcessExited', { code: code ?? 0 })}]\x1b[0m\r\n`
      );
    };

    // Subscribe BEFORE hydrating so live chunks emitted during the IPC roundtrip are never lost.
    const unsubEvent = subscribeTerminalSession(session.id, (event) => {
      if (disposed) return;
      if (event.type === 'terminal:data') {
        const dataEvent = event as TerminalDataEventWithSeq;
        if (!hydrated) {
          pendingChunks.push({ chunk: dataEvent.chunk, seq: dataEvent.seq });
          return;
        }
        if (
          hydratedSeq !== null &&
          typeof dataEvent.seq === 'number' &&
          dataEvent.seq <= hydratedSeq
        ) {
          return;
        }
        term.write(dataEvent.chunk);
      } else if (event.type === 'terminal:exit') {
        if (!hydrated) {
          pendingExit = { exitCode: event.exitCode };
          return;
        }
        writeExitBanner(event.exitCode);
      }
    });

    const bridge = window.ukihashi as UkihashiWithSeqBuffer;
    const hydratePromise =
      typeof bridge.terminalBufferWithSeq === 'function'
        ? bridge.terminalBufferWithSeq(session.id).then((res) => ({
            data: res?.data ?? '',
            seq: typeof res?.seq === 'number' ? res.seq : null,
          }))
        : bridge.terminalBuffer(session.id).then((data) => ({
            data: data ?? '',
            seq: null as number | null,
          }));

    void hydratePromise
      .then(({ data, seq }) => {
        if (disposed) return;
        hydratedSeq = seq;
        if (data) term.write(data);
        for (const item of pendingChunks) {
          if (seq !== null && typeof item.seq === 'number' && item.seq <= seq) {
            continue;
          }
          term.write(item.chunk);
        }
        pendingChunks.length = 0;
        hydrated = true;
        if (pendingExit) {
          writeExitBanner(pendingExit.exitCode);
          pendingExit = null;
        }
        requestAnimationFrame(syncSize);
      })
      .catch(() => {
        if (disposed) return;
        for (const item of pendingChunks) {
          term.write(item.chunk);
        }
        pendingChunks.length = 0;
        hydrated = true;
        if (pendingExit) {
          writeExitBanner(pendingExit.exitCode);
          pendingExit = null;
        }
        requestAnimationFrame(syncSize);
      });

    const dataDisposable = term.onData((data) => {
      void window.ukihashi.terminalWrite(session.id, data);
    });

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(syncSize);
    });
    observer.observe(container);
    requestAnimationFrame(() => {
      syncSize();
      if (visibleRef.current) term.focus();
    });

    return () => {
      disposed = true;
      observer.disconnect();
      unsubEvent();
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [session.id]);

  // Live theme switching synced from computed CSS tokens without resetting terminal session
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (termRef.current) {
        termRef.current.options.theme = resolveTerminalTheme(resolvedDark);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [resolvedDark]);

  // Disable cursor blink when hidden or window is blurred to avoid idle GPU repaints
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.cursorBlink = visible && windowFocused;
    }
  }, [visible, windowFocused]);

  // Live font-size sync with app settings
  useEffect(() => {
    const term = termRef.current;
    if (!term || term.options.fontSize === resolvedFontSize) return;
    term.options.fontSize = resolvedFontSize;
    try {
      fitRef.current?.fit();
      if (term.cols > 0 && term.rows > 0) {
        void window.ukihashi.terminalResize(session.id, term.cols, term.rows);
      }
    } catch {
      // ignore layout race
    }
  }, [resolvedFontSize, session.id]);

  // Refit & focus when tab becomes visible
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      try {
        fitRef.current?.fit();
        const term = termRef.current;
        if (term && term.cols > 0 && term.rows > 0) {
          void window.ukihashi.terminalResize(session.id, term.cols, term.rows);
          term.focus();
        }
      } catch {
        // ignore
      }
    }, 20);
    return () => window.clearTimeout(timer);
  }, [visible, session.id]);

  const shortCwd = session.cwd.replace(/^\/Users\/[^/]+/, '~');

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--ag-canvas)]">
      {/* Ultra-light Orca-style terminal info bar */}
      <div className="flex h-[32px] shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)] px-3.5 text-xs select-none">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              alive ? 'bg-emerald-500' : 'bg-[var(--ag-text-muted)]'
            }`}
          />
          <span
            title={session.cwd}
            className="truncate font-mono text-[11px] text-[var(--ag-text-secondary)]"
          >
            {shortCwd}
          </span>
          {!alive && (
            <span className="shrink-0 rounded bg-[var(--ag-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ag-text-muted)]">
              {t('terminalExitedBadge', { code: exitCode ?? 0 })}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            title={t('terminalClearTitle')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Trash2 className="h-3 w-3" />
          </button>
          {onRestart && (
            <button
              type="button"
              onClick={() => void onRestart()}
              title={t('terminalRestartTitle')}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RotateCcw className="h-3 w-3" />
              {!alive && <span>{t('terminalRestart')}</span>}
            </button>
          )}
          {onOpenPath && (
            <button
              type="button"
              onClick={() => void onOpenPath(session.cwd)}
              title={t('openFolderInFinderTitle')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <FolderOpen className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive xterm canvas */}
      <div
        ref={hostRef}
        onClick={() => termRef.current?.focus()}
        className="min-h-0 flex-1 overflow-hidden px-3 py-2"
      />
    </div>
  );
};

export const TerminalPane = React.memo(TerminalPaneInner);
