import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import type { TerminalSessionInfo, UkihashiEvent } from '../../shared/types';

interface TerminalPaneProps {
  session: TerminalSessionInfo;
  visible: boolean;
  resolvedDark: boolean;
  onRestart?: () => Promise<void>;
  onOpenPath?: (p: string) => Promise<void>;
}

const DARK_THEME = {
  background: '#101113',
  foreground: '#e6e8ec',
  cursor: '#5b9bff',
  cursorAccent: '#101113',
  selectionBackground: 'rgba(91, 155, 255, 0.28)',
  black: '#1c1e24',
  red: '#f87171',
  green: '#34d399',
  yellow: '#fbbf24',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#e6e8ec',
  brightBlack: '#686e7a',
  brightRed: '#fca5a5',
  brightGreen: '#6ee7b7',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#ffffff',
};

const LIGHT_THEME = {
  background: '#ffffff',
  foreground: '#16171a',
  cursor: '#1a73e8',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(26, 115, 232, 0.18)',
  black: '#16171a',
  red: '#dc2626',
  green: '#059669',
  yellow: '#d97706',
  blue: '#2563eb',
  magenta: '#9333ea',
  cyan: '#0891b2',
  white: '#f4f5f6',
  brightBlack: '#6b7280',
  brightRed: '#ef4444',
  brightGreen: '#10b981',
  brightYellow: '#f59e0b',
  brightBlue: '#3b82f6',
  brightMagenta: '#a855f7',
  brightCyan: '#06b6d4',
  brightWhite: '#ffffff',
};

export const TerminalPane: React.FC<TerminalPaneProps> = ({
  session,
  visible,
  resolvedDark,
  onRestart,
  onOpenPath,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [alive, setAlive] = useState(session.alive);
  const [exitCode, setExitCode] = useState<number | null>(session.exitCode ?? null);

  useEffect(() => {
    setAlive(session.alive);
    setExitCode(session.exitCode ?? null);
  }, [session.id, session.alive, session.exitCode]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontSize: 13,
      lineHeight: 1.38,
      fontFamily: "'SF Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      scrollback: 5000,
      theme: resolvedDark ? DARK_THEME : LIGHT_THEME,
      macOptionIsMeta: true,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    termRef.current = term;
    fitRef.current = fitAddon;

    let disposed = false;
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

    // Replay existing buffer then subscribe to live stream
    void window.ukihashi.terminalBuffer(session.id).then((buf) => {
      if (disposed) return;
      if (buf) term.write(buf);
      requestAnimationFrame(syncSize);
    });

    const dataDisposable = term.onData((data) => {
      void window.ukihashi.terminalWrite(session.id, data);
    });

    const unsubEvent = window.ukihashi.onEvent((event: UkihashiEvent) => {
      if (disposed) return;
      if (event.type === 'terminal:data' && event.sessionId === session.id) {
        term.write(event.chunk);
      } else if (event.type === 'terminal:exit' && event.sessionId === session.id) {
        setAlive(false);
        setExitCode(event.exitCode);
        term.write(`\r\n\x1b[90m[进程已结束，退出码 ${event.exitCode ?? 0}]\x1b[0m\r\n`);
      }
    });

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(syncSize);
    });
    observer.observe(container);
    requestAnimationFrame(() => {
      syncSize();
      if (visible) term.focus();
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

  // Live theme switching without resetting terminal session
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = resolvedDark ? DARK_THEME : LIGHT_THEME;
    }
  }, [resolvedDark]);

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
      <div className="flex h-[32px] shrink-0 items-center justify-between gap-2 border-b border-[var(--ag-border)]/70 px-3.5 text-xs select-none">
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
            <span className="shrink-0 rounded bg-[var(--ag-hover)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--ag-text-muted)]">
              已退出 ({exitCode ?? 0})
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            title="清屏"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <Trash2 className="h-3 w-3" />
          </button>
          {onRestart && (
            <button
              type="button"
              onClick={() => void onRestart()}
              title="重开终端会话"
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              <RotateCcw className="h-3 w-3" />
              {!alive && <span>重启</span>}
            </button>
          )}
          {onOpenPath && (
            <button
              type="button"
              onClick={() => void onOpenPath(session.cwd)}
              title="在 Finder 中打开目录"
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
