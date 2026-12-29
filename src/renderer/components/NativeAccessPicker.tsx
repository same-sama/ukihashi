import { confirmAction, showError } from '../utils/confirm';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { nativeAccessMessages } from '../i18n/messages/native-access';
import { chatMessages } from '../i18n/messages/chat';
import { isFullAccess, nativeOptions, type NativeAccess } from '../../shared/native-access';
import type { AgentProfile } from '../../shared/types';
import { useT } from '../i18n';
import { FluidHoverList } from './TahoePrimitives';

const MODE_HINT_KEYS: Partial<Record<NativeAccess, keyof typeof chatMessages>> = {
  manual: 'nativeAccessHintManual',
  auto: 'nativeAccessHintAuto',
  dontAsk: 'nativeAccessHintDontAsk',
  'read-only': 'nativeAccessHintReadOnly',
  'workspace-write': 'nativeAccessHintWorkspaceWrite',
  'danger-full-access': 'nativeAccessHintDangerFullAccess',
  plan: 'nativeAccessHintPlan',
  acceptEdits: 'nativeAccessHintAcceptEdits',
  bypassPermissions: 'nativeAccessHintBypassPermissions',
  sandbox: 'nativeAccessHintSandbox',
  turbo: 'nativeAccessHintTurbo',
};

export function NativeAccessPicker({ agent }: { agent: AgentProfile }) {
  const { t } = useT(nativeAccessMessages);
  const { t: tChat } = useT(chatMessages);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardDriven, setKeyboardDriven] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();

  const options = nativeOptions(agent).filter((mode) => mode !== 'default');
  const { id, provider, roomId, sessionId, nativeAccess, worktreePath } = agent;
  const explicit =
    nativeAccess && nativeAccess !== 'default' && options.includes(nativeAccess)
      ? nativeAccess
      : null;
  const probe =
    !explicit &&
    options.length > 0 &&
    (provider === 'codex_cli' || provider === 'codex_app_server');
  const key = JSON.stringify([roomId, id, sessionId, provider, worktreePath, nativeAccess]);
  const [observed, setObserved] = useState<{ key: string; mode: NativeAccess | null }>();

  useEffect(() => {
    if (!probe) return;
    let active = true;
    void window.ukihashi
      .readNativeAccess(roomId, id)
      .catch(() => null)
      .then((mode) => {
        if (active) setObserved({ key, mode });
      });
    return () => {
      active = false;
    };
  }, [probe, roomId, id, key]);

  const current =
    explicit ?? (observed?.key === key && observed.mode !== 'default' ? observed.mode : null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const initialIdx = current ? Math.max(0, options.indexOf(current)) : 0;
    setActiveIndex(initialIdx);
    setKeyboardDriven(false);
    optionRefs.current[initialIdx]?.focus({ preventScroll: true });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!options.length) return null;

  const title = t('title', { name: agent.name });

  async function change(value: NativeAccess) {
    setOpen(false);
    if (saving || value === current || value === 'default') return;
    if (isFullAccess(value) && !(await confirmAction(t('warn', { name: agent.name, mode: t(value) })))) {
      return;
    }
    setSaving(true);
    try {
      await window.ukihashi.setNativeAccess(agent.roomId, agent.id, agent.provider, value);
    } catch (err) {
      await showError(String(err));
    } finally {
      setSaving(false);
    }
  }

  const activeOption = options[Math.min(activeIndex, options.length - 1)];

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={saving}
        onClick={() => setOpen((prev) => !prev)}
        className="ukihashi-picker-control ukihashi-press inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-50 aria-expanded:bg-[var(--ag-active)] aria-expanded:text-[var(--ag-text)]"
      >
        <span>{current ? t(current) : t('permissions')}</span>
        <ChevronDown
          className={`h-3 w-3 opacity-75 transition-transform duration-100 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="listbox"
          aria-label={title}
          onMouseMove={() => {
            if (keyboardDriven) setKeyboardDriven(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setKeyboardDriven(true);
              const step = e.key === 'ArrowDown' ? 1 : -1;
              const next = (activeIndex + step + options.length) % options.length;
              setActiveIndex(next);
              optionRefs.current[next]?.focus({ preventScroll: true });
            } else if (e.key === 'Home' || e.key === 'End') {
              e.preventDefault();
              setKeyboardDriven(true);
              const next = e.key === 'Home' ? 0 : options.length - 1;
              setActiveIndex(next);
              optionRefs.current[next]?.focus({ preventScroll: true });
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              triggerRef.current?.focus({ preventScroll: true });
            }
          }}
          className="ukihashi-popover ukihashi-floating absolute bottom-full left-0 z-30 mb-1.5 w-60 overflow-hidden rounded-xl p-1"
        >
          <FluidHoverList
            activeId={activeOption ?? null}
            keyboardDriven={keyboardDriven}
            pillClassName="rounded-lg bg-[var(--ag-hover)]"
          >
            {options.map((mode, idx) => {
              const selected = mode === current;
              const hintKey = MODE_HINT_KEYS[mode];
              const full = isFullAccess(mode);
              return (
                <button
                  key={mode}
                  ref={(node) => {
                    optionRefs.current[idx] = node;
                  }}
                  type="button"
                  role="option"
                  data-fluid-item=""
                  data-fluid-id={mode}
                  aria-selected={selected}
                  onPointerEnter={() => {
                    if (!keyboardDriven) setActiveIndex(idx);
                  }}
                  onClick={() => {
                    void change(mode);
                    triggerRef.current?.focus({ preventScroll: true });
                  }}
                  className="relative z-10 flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left outline-none"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`truncate text-[12px] font-medium leading-tight ${
                          full ? 'text-red-600 dark:text-red-400' : 'text-[var(--ag-text)]'
                        }`}
                      >
                        {t(mode)}
                      </span>
                    </div>
                    {hintKey && (
                      <div className="mt-0.5 truncate text-[10.5px] leading-snug text-[var(--ag-text-muted)]">
                        {tChat(hintKey)}
                      </div>
                    )}
                  </div>
                  {selected && (
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                  )}
                </button>
              );
            })}
          </FluidHoverList>
        </div>
      )}
    </div>
  );
}
