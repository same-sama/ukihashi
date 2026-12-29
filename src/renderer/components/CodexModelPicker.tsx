import { StableLabel } from './StableLabel';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  AgentProvider,
  ApiDefaults,
  ApiModel,
  ApiModelsQuery,
  CodexModel,
  CodexModelsQuery,
  ModelSelection,
} from '../../shared/types';
import {
  effectiveApiModel,
  formatEffortLabel,
} from '../../shared/model-selection';
import { resolveAgentBrand } from './AgentAvatar';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

function cleanErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const stripped = raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim();
  return stripped || fallback;
}

function isAgentBusy(agent: AgentProfile): boolean {
  return (
    agent.status === 'working' ||
    agent.status === 'thinking' ||
    agent.status === 'waiting_approval'
  );
}

const codexModelsCache = new Map<string, CodexModel[]>();

const MODEL_BRAND_RULES: Array<{
  test: RegExp;
  file?: string;
  template?: boolean;
  geminiStar?: boolean;
}> = [
  { test: /(?:^|[\s/_-])(gpt|o[134](?:$|[-.])|chatgpt|codex|openai)/i, file: 'chatgpt', template: true },
  { test: /(?:^|[\s/_-])(claude|anthropic|opus|sonnet|haiku)/i, file: 'claude' },
  { test: /(?:^|[\s/_-])(gemini|gemma)/i, geminiStar: true },
  { test: /(?:^|[\s/_-])deepseek/i, file: 'deepseek' },
  { test: /(?:^|[\s/_-])(qwen|qwq)/i, file: 'qwen' },
  { test: /(?:^|[\s/_-])(kimi|moonshot)/i, file: 'kimi', template: true },
  { test: /(?:^|[\s/_-])grok/i, file: 'grok', template: true },
  { test: /(?:^|[\s/_-])(glm|chatglm)/i, file: 'glm' },
  { test: /(?:^|[\s/_-])(minimax|abab)/i, file: 'minimax' },
];

function ModelBrandIcon({
  modelId,
  label,
  provider,
  size = 15,
}: {
  modelId?: string;
  label?: string;
  provider?: AgentProvider | string;
  size?: number;
}) {
  const haystack = `${modelId || ''} ${label || ''}`.trim();
  for (const rule of MODEL_BRAND_RULES) {
    if (rule.test.test(haystack)) {
      if (rule.geminiStar) {
        return (
          <svg
            aria-hidden="true"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            className="shrink-0"
          >
            <defs>
              <linearGradient id="ukihashi-gemini-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#4285F4" />
                <stop offset="45%" stopColor="#9B72CB" />
                <stop offset="100%" stopColor="#D96570" />
              </linearGradient>
            </defs>
            <path
              fill="url(#ukihashi-gemini-grad)"
              d="M12 2C12.7 7.6 16.4 11.3 22 12C16.4 12.7 12.7 16.4 12 22C11.3 16.4 7.6 12.7 2 12C7.6 11.3 11.3 7.6 12 2Z"
            />
          </svg>
        );
      }
      if (rule.file) {
        const src = `./agent-icons/${rule.file}.png`;
        return (
          <img
            src={src}
            alt=""
            aria-hidden="true"
            width={size}
            height={size}
            draggable={false}
            className={`shrink-0 select-none object-contain ${
              rule.template ? 'opacity-85 dark:invert' : ''
            }`}
            style={{ width: size, height: size }}
          />
        );
      }
    }
  }

  if (provider === 'gemini_api') {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="shrink-0">
        <path
          fill="#4285F4"
          d="M12 2C12.7 7.6 16.4 11.3 22 12C16.4 12.7 12.7 16.4 12 22C11.3 16.4 7.6 12.7 2 12C7.6 11.3 11.3 7.6 12 2Z"
        />
      </svg>
    );
  }

  const fallback = resolveAgentBrand({ provider });
  if (!fallback) return null;
  const src = `./agent-icons/${fallback.file}.png`;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className={`shrink-0 select-none object-contain ${
        fallback.template ? 'opacity-85 dark:invert' : ''
      }`}
      style={{ width: size, height: size }}
    />
  );
}

function MenuRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-1.5 px-2 py-1.5" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="ukihashi-skeleton h-3.5 rounded-md"
          style={{ width: i === 0 ? '72%' : i === 1 ? '86%' : '62%' }}
        />
      ))}
    </div>
  );
}

/**
 * Antigravity-style inline model & reasoning effort dropdown fields for AgentConfigModal (`...` -> Edit Member).
 */
export function CodexModelFields({
  agentId,
  query,
  value,
  onChange,
  temporary = false,
  disabled = false,
}: {
  agentId?: string;
  query?: CodexModelsQuery;
  value: ModelSelection;
  onChange: (value: ModelSelection) => void;
  temporary?: boolean;
  disabled?: boolean;
}) {
  const { t, locale } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const queryKey = useMemo(
    () => JSON.stringify(query ?? (agentId ? { agentId } : {})),
    [agentId, query]
  );

  const [models, setModels] = useState<CodexModel[]>(() => codexModelsCache.get(queryKey) ?? []);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(() => !codexModelsCache.has(queryKey));
  const [revision, setRevision] = useState(0);
  const [openMenu, setOpenMenu] = useState<'model' | 'effort' | null>(null);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const cached = codexModelsCache.get(queryKey);
    if (cached) {
      setModels(cached);
      setLoading(false);
      setError('');
      return () => {
        active = false;
      };
    }
    setLoading(true);
    setError('');
    const parsedQuery = JSON.parse(queryKey) as CodexModelsQuery;
    window.ukihashi.codexModels(parsedQuery).then(
      (rows) => {
        if (!active) return;
        codexModelsCache.set(queryKey, rows);
        setModels(rows);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setError(cleanErrorMessage(err, tRef.current('codexModelsLoadFailed')));
        setLoading(false);
      }
    );
    return () => {
      active = false;
    };
  }, [queryKey, revision]);

  useEffect(() => {
    if (!openMenu) return;
    function onOutside(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [openMenu]);

  const selected = models.find((m) => m.id === value.model);
  const defaultModel = models.find((m) => m.isDefault);
  const effortSource = selected ?? (!value.model ? defaultModel : undefined);
  const effortOptions = effortSource?.efforts ?? [];
  const effortMissingInOptions =
    !loading && Boolean(value.effort) && !effortOptions.includes(value.effort!);
  const effortDisabled = disabled || (effortOptions.length === 0 && !effortMissingInOptions);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
  }, [models, search]);

  const activeModelLabel =
    selected?.label ||
    value.model ||
    (defaultModel
      ? `${temporary ? t('modelUseMemberSetting') : t('modelFollowCliDefault')} · ${defaultModel.label}`
      : temporary
        ? t('modelUseMemberSetting')
        : t('modelFollowCliDefault'));

  const activeEffortLabel = value.effort
    ? formatEffortLabel(value.effort, locale)
    : effortSource?.defaultEffort
      ? t('effortDefaultWithLevel', {
          level: formatEffortLabel(effortSource.defaultEffort, locale),
        })
      : t('effortDefault');

  const selectModel = (nextModelId: string) => {
    if (disabled) return;
    const nextModel = models.find((m) => m.id === nextModelId);
    const keepEffort =
      value.effort && nextModel?.efforts.includes(value.effort) ? value.effort : '';
    onChange({ model: nextModelId, effort: keepEffort || undefined });
    setOpenMenu(null);
    setSearch('');
  };

  const selectEffort = (nextEffort: string) => {
    if (disabled) return;
    onChange({
      model: value.model || effortSource?.id || '',
      effort: nextEffort || undefined,
    });
    setOpenMenu(null);
  };

  return (
    <div
      ref={containerRef}
      className="space-y-1.5"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && openMenu) {
          e.stopPropagation();
          setOpenMenu(null);
        }
      }}
    >
      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-2.5">
        {/* Model Dropdown */}
        <div className="relative min-w-0">
          <div className="mb-1.5 flex items-center justify-between gap-1">
            <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
              {t('modelLabel')}
            </span>
            <button
              type="button"
              aria-label={t('refreshModelList')}
              title={t('refreshModelList')}
              disabled={loading}
              onClick={() => {
                codexModelsCache.delete(queryKey);
                setRevision((n) => n + 1);
              }}
              className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <button
            type="button"
            disabled={disabled}
            aria-expanded={openMenu === 'model'}
            aria-label={t('codexModelAria')}
            onClick={() => {
              setSearch('');
              setOpenMenu((prev) => (prev === 'model' ? null : 'model'));
            }}
            className="ukihashi-picker-control flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-left text-[12.5px] tracking-[-0.01em] text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)] disabled:opacity-50"
          >
            <span className="truncate">{activeModelLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                openMenu === 'model' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openMenu === 'model' && (
            <div className="ukihashi-ag-menu ukihashi-ag-menu-down absolute left-0 top-full z-40 mt-1.5 w-full min-w-[220px] rounded-xl p-1.5 text-xs">
              {models.length > 15 && (
                <div className="relative mb-1.5">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--ag-text-muted)]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('modelSearchPlaceholder')}
                    aria-label={t('modelSearchPlaceholder')}
                    className="h-7 w-full rounded-lg bg-[var(--ag-subtle)] pl-7 pr-6 text-[11.5px] text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              {loading && models.length === 0 ? (
                <MenuRowsSkeleton />
              ) : (
                <div
                  role="listbox"
                  aria-label={t('codexModelAria')}
                  className="ukihashi-picker-scroll max-h-[210px] space-y-[1px] overflow-y-auto"
                >
                  {!search.trim() && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={!value.model}
                      onClick={() => selectModel('')}
                      className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                        !value.model
                          ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                          : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                      }`}
                    >
                      <span className="truncate">
                        {temporary ? t('modelUseMemberSetting') : t('modelFollowCliDefault')}
                      </span>
                      {!value.model && (
                        <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                      )}
                    </button>
                  )}

                  {filteredModels.map((m) => {
                    const isSelected = value.model === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => selectModel(m.id)}
                        className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                          isSelected
                            ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                            : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <ModelBrandIcon
                            modelId={m.id}
                            label={m.label}
                            provider={query?.provider || 'codex_app_server'}
                            size={14}
                          />
                          <span className="truncate">{m.label}</span>
                          {m.isDefault && (
                            <span className="shrink-0 text-[10.5px] font-normal text-[var(--ag-text-muted)]">
                              {t('modelBadgeDefault')}
                            </span>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                        )}
                      </button>
                    );
                  })}

                  {search.trim() && filteredModels.length === 0 && (
                    <p className="py-3 text-center text-[11.5px] text-[var(--ag-text-muted)]">
                      {t('modelNoSearchMatch')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Reasoning Effort Dropdown */}
        <div className="relative min-w-0">
          <div className="mb-1.5 flex h-5 items-center">
            <span className="text-[12px] font-medium text-[var(--ag-text-secondary)]">
              {t('effortLabel')}
            </span>
          </div>
          <button
            type="button"
            disabled={effortDisabled}
            aria-expanded={openMenu === 'effort'}
            aria-label={t('codexEffortAria')}
            onClick={() => setOpenMenu((prev) => (prev === 'effort' ? null : 'effort'))}
            className="ukihashi-picker-control flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-left text-[12.5px] tracking-[-0.01em] text-[var(--ag-text)] transition hover:border-[var(--ag-border-strong)] disabled:opacity-50"
          >
            <span className="truncate">{activeEffortLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                openMenu === 'effort' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openMenu === 'effort' && (
            <div className="ukihashi-ag-menu ukihashi-ag-menu-down absolute right-0 top-full z-40 mt-1.5 w-full min-w-[152px] rounded-xl p-1.5 text-xs">
              <div
                role="listbox"
                aria-label={t('codexEffortAria')}
                className="ukihashi-picker-scroll max-h-[210px] space-y-[1px] overflow-y-auto"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={!value.effort}
                  onClick={() => selectEffort('')}
                  className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                    !value.effort
                      ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                      : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
                  }`}
                >
                  <span className="truncate">
                    {effortSource?.defaultEffort
                      ? t('effortDefaultWithLevel', {
                          level: formatEffortLabel(effortSource.defaultEffort, locale),
                        })
                      : t('effortDefault')}
                  </span>
                  {!value.effort && (
                    <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                  )}
                </button>

                {effortMissingInOptions && value.effort && (
                  <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-[var(--ag-text-muted)] opacity-65">
                    <span className="truncate">{formatEffortLabel(value.effort, locale)}</span>
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  </div>
                )}

                {effortOptions.map((level) => {
                  const isSelected = value.effort === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => selectEffort(level)}
                      className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                        isSelected
                          ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                          : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                      }`}
                    >
                      <span className="truncate">{formatEffortLabel(level, locale)}</span>
                      {isSelected && (
                        <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" className="break-words text-[11px] text-red-500">
          {error}
        </p>
      ) : loading && models.length === 0 ? (
        <p className="text-[11px] text-[var(--ag-text-muted)]">{t('codexModelsLoading')}</p>
      ) : value.model && !selected ? (
        <p className="text-[11px] text-[var(--ag-text-secondary)]">{t('codexModelUnavailable')}</p>
      ) : null}
    </div>
  );
}

/**
 * Antigravity-style single inline trigger + cascading Model menu with hover Thinking Effort flyout.
 */
export function CodexModelPicker({
  agent,
  override,
  onChange,
}: {
  agent: AgentProfile;
  isLead?: boolean;
  override?: Partial<ModelSelection>;
  onChange: (selection?: Partial<ModelSelection>) => void;
  onSaveDefault?: (patch: { model: string; effort?: string }) => Promise<void>;
  onConfigureAgent?: (agent: AgentProfile) => void;
}) {
  const { t, locale } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const pickerQueryKey = useMemo(() => JSON.stringify({ agentId: agent.id }), [agent.id]);
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<CodexModel[]>(() => codexModelsCache.get(pickerQueryKey) ?? []);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null);
  const [submenuTop, setSubmenuTop] = useState<number | null>(0);
  const [submenuSide, setSubmenuSide] = useState<'right' | 'left'>('right');
  const root = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const busy = isAgentBusy(agent);

  const effectiveValue: ModelSelection = {
    model: override?.model !== undefined ? override.model : agent.model,
    effort: override !== undefined ? override.effort : agent.effort || undefined,
  };

  const hasDiffFromMember =
    Boolean(override) &&
    ((effectiveValue.model || '') !== (agent.model || '') ||
      (effectiveValue.effort || '') !== (agent.effort || ''));

  useEffect(() => {
    if (!open) return;
    let active = true;
    const cached = codexModelsCache.get(pickerQueryKey);
    if (cached) {
      setModels(cached);
      setLoading(false);
      setLoadError('');
      return () => {
        active = false;
      };
    }
    setLoading(true);
    setLoadError('');
    window.ukihashi.codexModels({ agentId: agent.id }).then(
      (rows) => {
        if (!active) return;
        codexModelsCache.set(pickerQueryKey, rows);
        setModels(rows);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setLoadError(cleanErrorMessage(err, tRef.current('codexModelsLoadFailed')));
        setLoading(false);
      }
    );
    return () => {
      active = false;
    };
  }, [open, agent.id, pickerQueryKey, revision]);

  useEffect(() => {
    if (!open) {
      setHoveredModelId(null);
      return;
    }
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const selectedModel = models.find((m) => m.id === effectiveValue.model);
  const defaultModel = models.find((m) => m.isDefault);
  const activeModel = selectedModel ?? (!effectiveValue.model ? defaultModel : undefined);

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const menuEl = menuRef.current;
    const menuRect = menuEl.getBoundingClientRect();
    const shouldFlipLeft = menuRect.right + 168 > window.innerWidth && menuRect.left > 168;
    setSubmenuSide(shouldFlipLeft ? 'left' : 'right');

    if (hoveredModelId) {
      const rowEl = rowRefs.current[hoveredModelId];
      const subHeight = submenuRef.current?.offsetHeight ?? 0;
      const menuHeight = menuEl.offsetHeight;
      if (subHeight > 0 && subHeight >= menuHeight) {
        setSubmenuTop(null);
      } else if (rowEl) {
        const rowRect = rowEl.getBoundingClientRect();
        const desiredTop = Math.round(rowRect.top - menuRect.top - 32);
        const maxTop = subHeight > 0 ? Math.max(0, menuHeight - subHeight) : Math.max(0, desiredTop);
        setSubmenuTop(Math.max(0, Math.min(desiredTop, maxTop)));
      }
    }
  }, [open, hoveredModelId, models.length]);

  const hoveredModel = models.find((m) => m.id === hoveredModelId) ?? null;
  const showSubmenu = open && Boolean(hoveredModel && hoveredModel.efforts.length > 0);

  const displayModelName =
    selectedModel?.label || effectiveValue.model || defaultModel?.label || t('cliDefaultLabel');
  const resolvedActiveEffort = effectiveValue.effort || activeModel?.defaultEffort || '';
  const displayEffortName = resolvedActiveEffort
    ? formatEffortLabel(resolvedActiveEffort, locale)
    : '';

  const applySelection = (next: ModelSelection) => {
    const sameAsMember =
      (next.model || '') === (agent.model || '') &&
      (next.effort || '') === (agent.effort || '');
    if (sameAsMember || (!next.model && !next.effort)) {
      onChange(undefined);
    } else {
      onChange(next);
    }
  };

  const selectModelOnly = (model: CodexModel) => {
    if (busy) return;
    const keepEffort =
      effectiveValue.effort && model.efforts.includes(effectiveValue.effort)
        ? effectiveValue.effort
        : '';
    applySelection({ model: model.id, effort: keepEffort || undefined });
    setOpen(false);
  };

  const selectModelAndEffort = (model: CodexModel, effort: string) => {
    if (busy) return;
    applySelection({
      model: model.id,
      effort: effort || undefined,
    });
    setOpen(false);
  };

  const focusRow = (modelId: string) => {
    setHoveredModelId(modelId);
    const menuEl = menuRef.current;
    const rowEl = rowRefs.current[modelId];
    if (menuEl && rowEl) {
      const subHeight = submenuRef.current?.offsetHeight ?? 0;
      const menuHeight = menuEl.offsetHeight;
      if (subHeight > 0 && subHeight >= menuHeight) {
        setSubmenuTop(null);
      } else {
        const desiredTop = Math.round(
          rowEl.getBoundingClientRect().top - menuEl.getBoundingClientRect().top - 32
        );
        const maxTop = subHeight > 0 ? Math.max(0, menuHeight - subHeight) : Math.max(0, desiredTop);
        setSubmenuTop(Math.max(0, Math.min(desiredTop, maxTop)));
      }
    }
  };

  return (
    <div
      ref={root}
      className="relative min-w-0"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {/* Single clean Antigravity trigger: [LLM Icon] Model Effort ⌄ */}
      <button
        type="button"
        disabled={busy}
        aria-expanded={open}
        aria-label={t('codexModelAria')}
        title={busy ? t('agentBusyModelNotice', { name: agent.name }) : t('codexModelAria')}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              const cached = codexModelsCache.get(pickerQueryKey);
              if (cached) {
                setModels(cached);
                setLoading(false);
              } else {
                setLoading(true);
              }
            }
            return next;
          });
        }}
        className="ukihashi-picker-control ukihashi-press group flex h-7 max-w-full items-center gap-1.5 rounded-lg px-2 text-[12.5px] tracking-[-0.01em] transition-colors duration-150 hover:bg-[var(--ag-hover)] disabled:cursor-not-allowed disabled:opacity-45"
      >
        <ModelBrandIcon
          modelId={activeModel?.id || effectiveValue.model}
          label={displayModelName}
          provider={agent.provider}
          size={14}
        />
        <span className="truncate font-medium text-[var(--ag-text)]">{displayModelName}</span>
        {displayEffortName && (
          <span className="shrink-0 font-normal text-[var(--ag-text-muted)]">
            {displayEffortName}
          </span>
        )}
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-65 transition-transform duration-150 group-hover:opacity-95 ${
            open ? 'rotate-180 opacity-95' : ''
          }`}
        />
      </button>

      {/* Main Model Panel + Hover Thinking Effort Flyout */}
      {open && (
        <div
          ref={menuRef}
          onMouseLeave={() => setHoveredModelId(null)}
          className="ukihashi-ag-menu ukihashi-ag-menu-up absolute bottom-full left-0 z-30 mb-2 w-[256px] max-w-[calc(100vw-24px)] rounded-[16px] p-1.5 text-xs"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-1">
            <span className="text-[12px] font-normal text-[var(--ag-text-muted)]">
              {t('modelLabel')}
            </span>
            <button
              type="button"
              disabled={loading}
              title={t('refreshModelList')}
              aria-label={t('refreshModelList')}
              onClick={() => {
                codexModelsCache.delete(pickerQueryKey);
                setRevision((n) => n + 1);
              }}
              className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loading && models.length === 0 ? (
            <MenuRowsSkeleton rows={4} />
          ) : (
            <div
              ref={listRef}
              role="listbox"
              aria-label={t('codexModelAria')}
              onScroll={() => {
                if (hoveredModelId) focusRow(hoveredModelId);
              }}
              className="ukihashi-picker-scroll max-h-[304px] space-y-[1px] overflow-y-auto"
            >
              {models.map((m) => {
                const isSelected = activeModel?.id === m.id;
                const isHovered = hoveredModelId === m.id;

                return (
                  <button
                    key={m.id}
                    ref={(el) => {
                      rowRefs.current[m.id] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => focusRow(m.id)}
                    onFocus={() => focusRow(m.id)}
                    onClick={() => selectModelOnly(m)}
                    className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-[7px] text-left text-[13px] tracking-[-0.01em] transition-colors duration-100 ${
                      isHovered
                        ? 'bg-[var(--ag-hover)] text-[var(--ag-text)]'
                        : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ModelBrandIcon
                        modelId={m.id}
                        label={m.label}
                        provider={agent.provider}
                        size={15}
                      />
                      <span className={`truncate ${isSelected ? 'font-medium' : 'font-normal'}`}>
                        {m.label}
                      </span>
                      {m.isDefault && (
                        <span className="shrink-0 rounded-full bg-[var(--ag-subtle)] px-1.5 py-[1px] text-[10.5px] font-normal text-[var(--ag-text-secondary)]">
                          {t('modelBadgeDefault')}
                        </span>
                      )}
                    </div>
                    {isSelected ? (
                      <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                    ) : m.efforts.length > 0 ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-55" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {loadError && (
            <p role="alert" className="mt-1 px-2.5 break-words text-[11px] text-red-500">
              {loadError}
            </p>
          )}

          {hasDiffFromMember && (
            <div className="mt-1 border-t border-[var(--ag-border)] pt-1">
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className="ukihashi-picker-control flex w-full items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-[12px] text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('resetToMemberSetting')}</span>
              </button>
            </div>
          )}

          {/* Cascading Thinking Effort Flyout Submenu */}
          {showSubmenu && hoveredModel && (
            <div
              ref={submenuRef}
              key={hoveredModel.id}
              style={submenuTop === null ? { bottom: 0 } : { top: `${submenuTop}px` }}
              className={`absolute z-40 ${
                submenuSide === 'right' ? 'left-full pl-1.5' : 'right-full pr-1.5'
              }`}
            >
              <div
                className={`ukihashi-ag-menu w-[152px] rounded-[16px] p-1.5 text-xs ${
                  submenuSide === 'right'
                    ? 'ukihashi-ag-submenu-right'
                    : 'ukihashi-ag-submenu-left'
                }`}
              >
                <div className="px-2.5 pb-1 pt-1">
                  <span className="text-[12px] font-normal text-[var(--ag-text-muted)]">
                    {t('effortLabel')}
                  </span>
                </div>
                <div
                  role="listbox"
                  aria-label={t('codexEffortAria')}
                  className="ukihashi-picker-scroll max-h-[280px] space-y-[1px] overflow-y-auto"
                >
                  {hoveredModel.efforts.map((level) => {
                    const isActiveForModel =
                      activeModel?.id === hoveredModel.id &&
                      (effectiveValue.effort
                        ? effectiveValue.effort === level
                        : hoveredModel.defaultEffort === level);
                    return (
                      <button
                        key={level}
                        type="button"
                        role="option"
                        aria-selected={isActiveForModel}
                        onClick={() => selectModelAndEffort(hoveredModel, level)}
                        className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-[7px] text-left text-[13px] tracking-[-0.01em] transition-colors duration-100 hover:bg-[var(--ag-hover)] ${
                          isActiveForModel
                            ? 'font-medium text-[var(--ag-text)]'
                            : 'font-normal text-[var(--ag-text)]'
                        }`}
                      >
                        <span className="truncate">{formatEffortLabel(level, locale)}</span>
                        {isActiveForModel && (
                          <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Antigravity-style API model dropdown for AgentConfigModal (`...` -> Edit Member) & ApiModelPicker.
 */
export function ApiModelFields({
  query,
  value,
  defaultHint,
  onChange,
  onSelectModel,
  disabled = false,
}: {
  query: ApiModelsQuery;
  value: string;
  defaultHint?: string;
  onChange: (model: string) => void;
  onSelectModel?: (model: string) => void;
  disabled?: boolean;
}) {
  const { t } = useT(toolsMessages);
  const tRef = useRef(t);
  tRef.current = t;
  const [models, setModels] = useState<ApiModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');

  const queryKey = useMemo(() => JSON.stringify(query), [query]);
  const mountedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const isInitial = !mountedRef.current;
    mountedRef.current = true;
    const delayMs = isInitial ? 0 : 350;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      const parsed = JSON.parse(queryKey) as ApiModelsQuery;
      window.ukihashi.apiModels(parsed).then(
        (rows) => {
          if (!active) return;
          setModels(rows);
          setLoading(false);
        },
        (err) => {
          if (!active) return;
          setModels([]);
          setError(cleanErrorMessage(err, tRef.current('apiModelsLoadFailed')));
          setLoading(false);
        }
      );
    }, delayMs);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [queryKey, revision]);

  const trimmed = value.trim();
  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
  }, [models, search]);

  const handleChoose = (next: string) => {
    if (disabled) return;
    onChange(next);
    onSelectModel?.(next);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-medium text-[var(--ag-text-muted)]">
          {t('apiAvailableModels')}
        </span>
        <button
          type="button"
          aria-label={t('refreshApiModelsAria')}
          title={t('refreshApiModelsTitle')}
          disabled={loading}
          onClick={() => setRevision((n) => n + 1)}
          className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-45"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {models.length > 15 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--ag-text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('modelSearchPlaceholder')}
            aria-label={t('modelSearchPlaceholder')}
            className="h-7 w-full rounded-lg bg-[var(--ag-subtle)] pl-7 pr-6 text-[11.5px] text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {loading && models.length === 0 ? (
        <MenuRowsSkeleton />
      ) : (
        <div
          role="listbox"
          aria-label={t('apiAvailableModels')}
          className="ukihashi-picker-scroll max-h-[184px] space-y-[1px] overflow-y-auto"
        >
          {!search.trim() && (
            <button
              type="button"
              role="option"
              aria-selected={!trimmed}
              disabled={disabled}
              onClick={() => handleChoose('')}
              className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                !trimmed
                  ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                  : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]'
              }`}
            >
              <span className="truncate">
                {defaultHint
                  ? t('followGlobalDefaultWithHint', { hint: defaultHint })
                  : t('followGlobalDefault')}
              </span>
              {!trimmed && (
                <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
              )}
            </button>
          )}

          {filteredModels.map((m) => {
            const isSelected = trimmed === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={disabled}
                onClick={() => handleChoose(m.id)}
                className={`ukihashi-picker-control flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] tracking-[-0.01em] transition-colors ${
                  isSelected
                    ? 'bg-[var(--ag-hover)] font-medium text-[var(--ag-text)]'
                    : 'text-[var(--ag-text)] hover:bg-[var(--ag-hover)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ModelBrandIcon
                    modelId={m.id}
                    label={m.label}
                    provider={query.provider}
                    size={14}
                  />
                  <span className="truncate">{m.label}</span>
                </div>
                {isSelected && (
                  <Check className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text)]" />
                )}
              </button>
            );
          })}

          {search.trim() && filteredModels.length === 0 && (
            <p className="py-2 text-center text-[11.5px] text-[var(--ag-text-muted)]">
              {t('modelNoSearchMatch')}
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="px-1 break-words text-[11px] text-[var(--ag-text-secondary)]">
          {t('apiModelsErrorWithHint', { error })}
        </p>
      )}
    </div>
  );
}

/**
 * Antigravity-style borderless inline API model dropdown for the Composer bar.
 */
export function ApiModelPicker({
  agent,
  apiDefaults,
  onSaveModel,
}: {
  agent: AgentProfile;
  isLead?: boolean;
  apiDefaults?: ApiDefaults;
  onSaveModel?: (model: string) => Promise<void>;
  onConfigureAgent?: (agent: AgentProfile) => void;
}) {
  const { t } = useT(toolsMessages);
  const [open, setOpen] = useState(false);
  const [draftModel, setDraftModel] = useState(agent.model || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);

  const effective = effectiveApiModel(agent, apiDefaults);
  const globalDefault = effectiveApiModel({ provider: agent.provider, model: '' }, apiDefaults);
  const apiQuery = useMemo<ApiModelsQuery>(
    () => ({
      agentId: agent.id,
      provider: agent.provider === 'gemini_api' ? 'gemini_api' : 'openai_api',
    }),
    [agent.id, agent.provider]
  );

  useEffect(() => {
    if (open) {
      setDraftModel(agent.model || '');
      setError('');
    }
  }, [open, agent.model]);

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const applyModel = async (nextModel: string) => {
    if (!onSaveModel) {
      setOpen(false);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSaveModel(nextModel.trim());
      setOpen(false);
    } catch (err) {
      setError((err as Error)?.message || t('saveModelFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={root}
      className="relative min-w-0"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="ukihashi-picker-control ukihashi-press group flex h-7 max-w-full items-center gap-1.5 rounded-lg px-2 text-[12.5px] tracking-[-0.01em] transition-colors duration-150 hover:bg-[var(--ag-hover)]"
      >
        <ModelBrandIcon
          modelId={effective}
          label={effective}
          provider={agent.provider}
          size={14}
        />
        <span className="truncate font-medium text-[var(--ag-text)]">
          {effective || t('defaultModelLabel')}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-65 transition-transform duration-150 group-hover:opacity-95 ${
            open ? 'rotate-180 opacity-95' : ''
          }`}
        />
      </button>

      {open && (
        <div className="ukihashi-ag-menu ukihashi-ag-menu-up absolute bottom-full left-0 z-30 mb-2 w-[260px] max-w-[calc(100vw-24px)] rounded-[16px] p-1.5 text-xs">
          {agent.model && (
            <div className="mb-1 flex items-center justify-between gap-1 px-2 pt-0.5">
              <span className="text-[12px] font-normal text-[var(--ag-text-muted)]">
                {t('modelLabel')}
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void applyModel('')}
                className="ukihashi-press rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
              >
                {t('useGlobalDefault')}
              </button>
            </div>
          )}

          <ApiModelFields
            query={apiQuery}
            value={draftModel}
            defaultHint={globalDefault}
            disabled={saving}
            onChange={(next) => setDraftModel(next)}
            onSelectModel={(next) => void applyModel(next)}
          />

          <div className="mt-1.5 flex items-center gap-1.5 border-t border-[var(--ag-border)] px-1 pt-1.5">
            <input
              aria-label={t('customModelIdAria')}
              value={draftModel}
              onChange={(e) => setDraftModel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void applyModel(draftModel);
                }
              }}
              placeholder={t('manualModelIdPlaceholder', { model: globalDefault })}
              className="h-7 min-w-0 flex-1 rounded-lg bg-[var(--ag-subtle)] px-2 font-mono text-[11px] text-[var(--ag-text)] placeholder:text-[var(--ag-text-muted)] outline-none"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void applyModel(draftModel)}
              className="ukihashi-press h-7 shrink-0 rounded-lg bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-45"
            >
              <StableLabel labels={[t('save'), t('saving')]} index={saving ? 1 : 0} />
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-1 px-1 break-words text-[11px] text-red-500">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
