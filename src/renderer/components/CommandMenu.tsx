import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, type LucideIcon } from 'lucide-react';
import { useImeGuard } from '../utils/ime';
import { useT } from '../i18n';
import { navigationMessages } from '../i18n/messages/navigation';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

export function CommandMenu({ items, onClose }: { items: CommandItem[]; onClose: () => void }) {
  const { t } = useT(navigationMessages);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const { compositionProps, isImeEvent } = useImeGuard();

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = items.filter((item) => {
    const text = [item.group, item.label, item.hint].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const index = Math.min(selected, results.length - 1);
  const active = results[index];

  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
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
      className="ukihashi-popover top-[12vh] m-0 mx-auto w-[calc(100%-2rem)] max-w-xl overflow-visible rounded-2xl bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-[2px]"
    >
      <div className="overflow-hidden rounded-2xl border border-[var(--ag-border-strong)]">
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
            }}
            onKeyDown={(event) => {
              if (isImeEvent(event) || !active) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setSelected((index + step + results.length) % results.length);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(active);
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-3.5 text-sm outline-none placeholder:text-[var(--ag-text-muted)]"
          />
          <kbd className="rounded border border-[var(--ag-border)] px-1.5 py-0.5 text-[10px] text-[var(--ag-text-muted)]">Esc</kbd>
        </div>

        <div id="workspace-command-results" role="listbox" aria-label={t('commandResultsAria')} className="max-h-[52vh] overflow-y-auto p-2">
          {results.map((item, row) => {
            const Icon = item.icon;
            const isSelected = row === index;
            return (
              <div key={item.id}>
                {item.group !== results[row - 1]?.group && (
                  <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-[var(--ag-text-muted)]">{item.group}</div>
                )}
                <button
                  ref={isSelected ? activeRow : undefined}
                  id={`workspace-command-${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onClick={() => choose(item)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-100 hover:bg-[var(--ag-hover)] aria-selected:bg-[var(--ag-active)]"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[var(--ag-text-secondary)]" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="shrink-0 text-xs text-[var(--ag-text-muted)]">{item.hint}</span>}
                  {isSelected && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />}
                </button>
              </div>
            );
          })}
          {results.length === 0 && <p role="status" className="p-4 text-sm text-[var(--ag-text-secondary)]">{t('commandEmpty')}</p>}
        </div>
      </div>
    </dialog>
  );
}
