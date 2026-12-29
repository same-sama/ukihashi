import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, type LucideIcon } from 'lucide-react';
import { useImeGuard } from '../utils/ime';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';
import { PresenceTransition } from './MotionPrimitives';
import { FluidHoverList, KeyCap } from './TahoePrimitives';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

const CommandMenuInner: React.FC<{ items: CommandItem[]; onClose: () => void }> = ({
  items,
  onClose,
}) => {
  const { t } = useT(navigationMessages);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [keyboardDriven, setKeyboardDriven] = useState(true);
  const { compositionProps, isImeEvent } = useImeGuard();

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = items.filter((item) => {
    const text = [item.group, item.label, item.hint].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const index = Math.min(selected, Math.max(0, results.length - 1));
  const active = results[index];

  useEffect(() => {
    const node = dialog.current!;
    if (!node.open) node.showModal();
    input.current?.focus();
    return () => node.close();
  }, []);

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' });
  }, [active?.id]);

  const choose = (item: CommandItem) => {
    onClose();
    item.run();
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t('commandDialogAria')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="ukihashi-popover ukihashi-floating top-[12vh] m-0 mx-auto w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-2xl p-0 text-[var(--ag-text)] backdrop:bg-[var(--ag-backdrop)] backdrop:backdrop-blur-[3px]"
    >
      <div className="flex items-center gap-3 border-b border-[var(--ag-border)] px-4">
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--ag-text-muted)]" />
        <input
          ref={input}
          role="combobox"
          aria-label={t('commandInputAria')}
          aria-controls="workspace-command-results"
          aria-expanded="true"
          aria-activedescendant={active ? `workspace-command-${active.id}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={t('commandInputPlaceholder')}
          value={query}
          {...compositionProps}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
            setKeyboardDriven(true);
          }}
          onKeyDown={(event) => {
            if (isImeEvent(event) || !active) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setKeyboardDriven(true);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setSelected((index + step + results.length) % results.length);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              choose(active);
            }
          }}
          className="min-w-0 flex-1 bg-transparent py-3.5 text-[13px] leading-5 outline-none placeholder:text-[var(--ag-text-muted)]"
        />
        <KeyCap>Esc</KeyCap>
      </div>

      <div
        id="workspace-command-results"
        role="listbox"
        aria-label={t('commandResultsAria')}
        onPointerMove={(e) => {
          const prev = lastPointerRef.current;
          if (!prev || Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 2) {
            lastPointerRef.current = { x: e.clientX, y: e.clientY };
            if (keyboardDriven) setKeyboardDriven(false);
          }
        }}
        className="max-h-[52vh] overflow-y-auto p-1.5"
      >
        <FluidHoverList
          activeId={active?.id ?? null}
          keyboardDriven={keyboardDriven}
          pillClassName="rounded-lg bg-[var(--ag-active)]"
        >
          {results.map((item, row) => {
            const Icon = item.icon;
            const isSelected = row === index;
            return (
              <div key={item.id}>
                {item.group !== results[row - 1]?.group && (
                  <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-[var(--ag-text-muted)]">
                    {item.group}
                  </div>
                )}
                <button
                  ref={isSelected ? activeRow : undefined}
                  id={`workspace-command-${item.id}`}
                  data-fluid-item=""
                  data-fluid-id={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onPointerEnter={() => {
                    if (!keyboardDriven) setSelected(row);
                  }}
                  onClick={() => choose(item)}
                  className="relative z-10 flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] leading-5 text-[var(--ag-text)] transition-colors duration-75"
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isSelected ? 'text-[var(--ag-text)]' : 'text-[var(--ag-text-secondary)]'
                    }`}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && (
                    <span className="shrink-0 text-xs text-[var(--ag-text-muted)]">{item.hint}</span>
                  )}
                  {isSelected && (
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
                  )}
                </button>
              </div>
            );
          })}
          <PresenceTransition open={results.length === 0} variant="fade">
            <p role="status" className="p-4 text-[13px] text-[var(--ag-text-secondary)]">
              {t('commandEmpty')}
            </p>
          </PresenceTransition>
        </FluidHoverList>
      </div>
    </dialog>
  );
};

export const CommandMenu = React.memo(CommandMenuInner);
CommandMenu.displayName = 'CommandMenu';
