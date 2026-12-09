import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type {
  AgentProfile,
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
  supportsApiModelSelection,
  supportsCodexSelection,
} from '../../shared/model-selection';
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
  const [models, setModels] = useState<CodexModel[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  const queryKey = useMemo(
    () =>
      JSON.stringify(
        query ?? (agentId ? { agentId } : {})
      ),
    [agentId, query]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setModels([]);
    setError('');
    const parsedQuery = JSON.parse(queryKey) as CodexModelsQuery;
    window.ukihashi.codexModels(parsedQuery).then(
      (rows) => {
        if (!active) return;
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

  const selected = models.find((m) => m.id === value.model);
  const defaultModel = models.find((m) => m.isDefault);
  const effortSource = selected ?? (!value.model ? defaultModel : undefined);
  const effortOptions = effortSource?.efforts ?? [];
  const effortMissingInOptions =
    Boolean(value.effort) && !effortOptions.includes(value.effort!);
  const effortDisabled = disabled || effortOptions.length === 0;
  const style =
    'mt-1 h-8 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-xs text-[var(--ag-text)] disabled:opacity-55';

  const formatEffortOption = (level: string) => {
    const label = formatEffortLabel(level, locale);
    return label.toLowerCase() === level.toLowerCase() ? label : `${label} · ${level}`;
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)_28px] items-end gap-2 text-xs text-[var(--ag-text-secondary)]">
        <label className="min-w-0">
          {t('modelLabel')}
          <select
            className={style}
            aria-label={t('codexModelAria')}
            disabled={disabled}
            value={value.model}
            onChange={(event) => {
              const nextModelId = event.target.value;
              const nextModel = models.find((m) => m.id === nextModelId);
              const keepEffort =
                value.effort && nextModel?.efforts.includes(value.effort)
                  ? value.effort
                  : '';
              onChange({ model: nextModelId, effort: keepEffort || undefined });
            }}
          >
            <option value="">
              {temporary ? t('modelUseMemberSetting') : t('modelFollowCliDefault')}
            </option>
            {value.model && !selected && (
              <option disabled value={value.model}>
                {value.model}
              </option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.isDefault ? t('modelOptionDefault', { label: m.label }) : m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          {t('effortLabel')}
          <select
            className={style}
            aria-label={t('codexEffortAria')}
            value={value.effort || ''}
            disabled={effortDisabled}
            onChange={(event) =>
              onChange({
                model: value.model || effortSource?.id || '',
                effort: event.target.value || undefined,
              })
            }
          >
            <option value="">
              {effortSource?.defaultEffort
                ? t('effortDefaultWithLevel', {
                    level: formatEffortLabel(effortSource.defaultEffort, locale),
                  })
                : t('effortDefault')}
            </option>
            {effortMissingInOptions && value.effort && (
              <option disabled value={value.effort}>
                {formatEffortOption(value.effort)}
              </option>
            )}
            {effortOptions.map((level) => (
              <option key={level} value={level}>
                {formatEffortOption(level)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label={t('refreshModelList')}
          title={t('refreshModelList')}
          disabled={loading}
          onClick={() => setRevision((n) => n + 1)}
          className="flex h-8 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-45"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {error ? (
        <p role="alert" className="break-words text-xs text-red-500">
          {error}
        </p>
      ) : loading ? (
        <p className="text-[11px] text-[var(--ag-text-muted)]">{t('codexModelsLoading')}</p>
      ) : value.model && !selected ? (
        <p className="text-[11px] text-[var(--ag-text-secondary)]">{t('codexModelUnavailable')}</p>
      ) : null}
    </div>
  );
}

export function CodexModelPicker({
  agent,
  isLead = false,
  override,
  onChange,
  onSaveDefault,
  onConfigureAgent,
}: {
  agent: AgentProfile;
  isLead?: boolean;
  override?: Partial<ModelSelection>;
  onChange: (selection?: Partial<ModelSelection>) => void;
  onSaveDefault?: (patch: { model: string; effort?: string }) => Promise<void>;
  onConfigureAgent?: (agent: AgentProfile) => void;
}) {
  const { t, locale } = useT(toolsMessages);
  const [open, setOpen] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [saveError, setSaveError] = useState('');
  const root = useRef<HTMLDivElement>(null);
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
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const handleSaveAsDefault = async () => {
    if (!onSaveDefault) return;
    setSavingDefault(true);
    setSaveError('');
    try {
      await onSaveDefault({
        model: effectiveValue.model || '',
        effort: effectiveValue.effort || '',
      });
      onChange(undefined);
      setOpen(false);
    } catch (err) {
      setSaveError((err as Error)?.message || t('saveMemberDefaultFailed'));
    } finally {
      setSavingDefault(false);
    }
  };

  const labelEffort = formatEffortLabel(effectiveValue.effort, locale) || t('defaultEffortLabel');
  const displayAgentName = isLead ? t('agentWithLead', { name: agent.name }) : agent.name;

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
        onClick={() => {
          setSaveError('');
          setOpen(!open);
        }}
        className={`flex h-7 max-w-full items-center gap-1 rounded-md px-1.5 text-xs transition hover:bg-[var(--ag-hover)] ${
          hasDiffFromMember
            ? 'bg-[var(--ag-accent-soft)] text-[var(--ag-accent)]'
            : 'text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]'
        }`}
      >
        <span className="truncate">
          {displayAgentName} · {effectiveValue.model || t('cliDefaultLabel')} · {labelEffort}
          {hasDiffFromMember ? ` · ${t('thisTaskShort')}` : ''}
        </span>
        <ChevronDown className="h-3 w-3 shrink-0" />
      </button>
      {open && (
        <div className="ukihashi-popover ukihashi-floating absolute bottom-full left-0 z-30 mb-2 w-[328px] rounded-xl p-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="truncate text-[var(--ag-text)]">
              {t('thisTaskOnlyTitle', { name: agent.name })}
            </strong>
            <button
              type="button"
              onClick={() => onChange(undefined)}
              disabled={!hasDiffFromMember}
              className="shrink-0 text-[var(--ag-accent)] disabled:opacity-40"
            >
              {t('resetToMemberSetting')}
            </button>
          </div>
          {busy && (
            <p className="mb-2 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--ag-text-secondary)]">
              {t('agentBusyModelNotice', { name: agent.name })}
            </p>
          )}
          <CodexModelFields
            agentId={agent.id}
            temporary
            disabled={busy}
            value={effectiveValue}
            onChange={(v) => {
              const sameAsMember =
                (v.model || '') === (agent.model || '') &&
                (v.effort || '') === (agent.effort || '');
              if (sameAsMember || (!v.model && !v.effort)) {
                onChange(undefined);
              } else {
                onChange(v);
              }
            }}
          />
          {saveError && (
            <p role="alert" className="mt-1.5 break-words text-[11px] text-red-500">
              {saveError}
            </p>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--ag-border)] pt-2">
            <span className="text-[11px] text-[var(--ag-text-muted)]">
              {t('memberDefaultKeptHint')}
            </span>
            <div className="flex items-center gap-2">
              {onSaveDefault && hasDiffFromMember && (
                <button
                  type="button"
                  disabled={savingDefault}
                  onClick={() => void handleSaveAsDefault()}
                  className="rounded-md bg-[var(--ag-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--ag-text)] transition hover:bg-[var(--ag-hover)] disabled:opacity-45"
                >
                  {savingDefault ? t('savingEllipsis') : t('saveAsMemberDefault')}
                </button>
              )}
              {onConfigureAgent && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onConfigureAgent(agent);
                  }}
                  className="text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
                >
                  {t('moreSettings')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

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
  const inList = models.some((m) => m.id === trimmed);
  const style =
    'mt-1 h-8 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 text-xs text-[var(--ag-text)] disabled:opacity-55';

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_28px] items-end gap-2 text-xs text-[var(--ag-text-secondary)]">
        <label className="min-w-0">
          {t('apiAvailableModels')}
          <select
            className={style}
            aria-label={t('apiAvailableModels')}
            disabled={disabled || (loading && models.length === 0)}
            value={trimmed}
            onChange={(event) => {
              const next = event.target.value;
              onChange(next);
              onSelectModel?.(next);
            }}
          >
            <option value="">
              {defaultHint
                ? t('followGlobalDefaultWithHint', { hint: defaultHint })
                : t('followGlobalDefault')}
            </option>
            {trimmed && !inList && (
              <option value={trimmed}>
                {trimmed}
              </option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label={t('refreshApiModelsAria')}
          title={t('refreshApiModelsTitle')}
          disabled={loading}
          onClick={() => setRevision((n) => n + 1)}
          className="flex h-8 w-7 items-center justify-center rounded-md text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:opacity-45"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {error ? (
        <p role="alert" className="break-words text-[11px] text-[var(--ag-text-secondary)]">
          {t('apiModelsErrorWithHint', { error })}
        </p>
      ) : loading ? (
        <p className="text-[11px] text-[var(--ag-text-muted)]">{t('apiModelsLoading')}</p>
      ) : (
        <p className="text-[11px] text-[var(--ag-text-muted)]">
          {models.length === 1
            ? t('apiModelsLoadedOne')
            : t('apiModelsLoadedCount', { count: models.length })}
        </p>
      )}
    </div>
  );
}

export function ApiModelPicker({
  agent,
  isLead = false,
  apiDefaults,
  onSaveModel,
  onConfigureAgent,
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

  const displayAgentName = isLead ? t('agentWithLead', { name: agent.name }) : agent.name;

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
      onConfigureAgent?.(agent);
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
        onClick={() => setOpen(!open)}
        className="flex h-7 max-w-full items-center gap-1 rounded-md px-1.5 text-xs text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
      >
        <span className="truncate">
          {displayAgentName} · {effective || t('defaultModelLabel')}
        </span>
        <ChevronDown className="h-3 w-3 shrink-0" />
      </button>

      {open && (
        <div className="ukihashi-popover ukihashi-floating absolute bottom-full left-0 z-30 mb-2 w-[328px] rounded-xl border border-[var(--ag-border)] p-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="truncate text-[var(--ag-text)]">
              {t('switchModelTitle', { name: displayAgentName })}
            </strong>
            {agent.model && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void applyModel('')}
                className="shrink-0 text-[11px] text-[var(--ag-accent)] hover:underline disabled:opacity-45"
              >
                {t('useGlobalDefault')}
              </button>
            )}
          </div>

          <ApiModelFields
            query={apiQuery}
            value={draftModel}
            defaultHint={globalDefault}
            disabled={saving}
            onChange={(next) => setDraftModel(next)}
            onSelectModel={(next) => void applyModel(next)}
          />

          <div className="mt-2.5 flex items-center gap-1.5">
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
              className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 font-mono text-[11.5px] text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void applyModel(draftModel)}
              className="h-8 shrink-0 rounded-lg bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-45"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-1.5 break-words text-[11px] text-red-500">
              {error}
            </p>
          )}

          {onConfigureAgent && (
            <div className="mt-2.5 flex items-center justify-between border-t border-[var(--ag-border)] pt-2">
              <span className="text-[11px] text-[var(--ag-text-muted)]">
                {t('onlyUpdatesAgentHint', { name: agent.name })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onConfigureAgent(agent);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                {t('fullSettings')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MemberModelQuickPicker({
  agent,
  apiDefaults,
  onSave,
  onOpenFullModal,
}: {
  agent: AgentProfile;
  apiDefaults?: ApiDefaults;
  onSave: (patch: { model: string; effort?: string }) => Promise<void>;
  onOpenFullModal?: () => void;
}) {
  const { t, locale } = useT(toolsMessages);
  const isCodex = supportsCodexSelection(agent);
  const isApi = supportsApiModelSelection(agent);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [draft, setDraft] = useState<ModelSelection>({
    model: agent.model || '',
    effort: agent.effort || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDraft({ model: agent.model || '', effort: agent.effort || '' });
      setError('');
    }
  }, [open, agent.model, agent.effort]);

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      const target = e.target as Node;
      if (
        !popoverRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    function onResize() {
      setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !popoverRef.current) return;
    const popRect = popoverRef.current.getBoundingClientRect();
    const maxTop = Math.max(12, window.innerHeight - popRect.height - 12);
    const maxLeft = Math.max(12, window.innerWidth - popRect.width - 12);
    if (pos.top > maxTop || pos.left > maxLeft) {
      setPos({
        top: Math.min(pos.top, maxTop),
        left: Math.min(pos.left, maxLeft),
      });
    }
  }, [open, pos.top, pos.left, error]);

  const memberApiQuery = useMemo<ApiModelsQuery>(
    () => ({
      agentId: agent.id,
      provider: agent.provider === 'gemini_api' ? 'gemini_api' : 'openai_api',
    }),
    [agent.id, agent.provider]
  );

  if (!isCodex && !isApi) return null;

  const summary = isCodex
    ? [
        agent.model || t('cliDefaultLabel'),
        formatEffortLabel(agent.effort, locale) || t('defaultEffortLabel'),
      ].join(' · ')
    : effectiveApiModel(agent, apiDefaults) || t('defaultModelLabel');

  const globalApiDefault = isApi
    ? effectiveApiModel({ provider: agent.provider, model: '' }, apiDefaults)
    : '';

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const asideRect = triggerRef.current.closest('aside')?.getBoundingClientRect();
      const popWidth = 336;
      const popHeight = 220;
      const anchorLeft = (asideRect ? asideRect.right : rect.right) + 8;
      const left = Math.min(
        Math.max(12, anchorLeft),
        Math.max(12, window.innerWidth - popWidth - 12)
      );
      const top = Math.min(
        Math.max(12, rect.top - 16),
        Math.max(12, window.innerHeight - popHeight - 12)
      );
      setPos({ top, left });
    }
    setOpen((prev) => !prev);
  };

  const submit = async (next: { model: string; effort?: string }) => {
    setSaving(true);
    setError('');
    try {
      await onSave({
        model: next.model.trim(),
        effort: isCodex ? (next.effort?.trim() || '') : '',
      });
      setOpen(false);
    } catch (err) {
      setError((err as Error)?.message || t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        title={
          isCodex
            ? t('memberQuickPickerCodexTitle', { name: agent.name })
            : t('memberQuickPickerApiTitle', { name: agent.name })
        }
        className="-ml-1 mt-0.5 inline-flex max-w-[calc(100%+4px)] items-center gap-1 rounded px-1 py-0.5 text-[10px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-active)] hover:text-[var(--ag-text)]"
      >
        <span className="truncate font-mono">{summary}</span>
        <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: pos.top, left: pos.left }}
            onClick={(e) => e.stopPropagation()}
            className="ukihashi-popover ukihashi-floating fixed z-[60] w-[336px] rounded-xl border border-[var(--ag-border)] p-3 text-xs select-text"
          >
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="truncate text-[var(--ag-text)]">
              {t('memberDefaultConfigTitle', { name: agent.name })}
            </strong>
            {onOpenFullModal && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenFullModal();
                }}
                className="shrink-0 text-[11px] text-[var(--ag-text-secondary)] hover:text-[var(--ag-text)]"
              >
                {t('fullSettings')}
              </button>
            )}
          </div>

          {isCodex ? (
            <>
              <CodexModelFields
                agentId={agent.id}
                value={draft}
                onChange={(next) => setDraft(next)}
              />
              {error && (
                <p role="alert" className="mt-1.5 break-words text-[11px] text-red-500">
                  {error}
                </p>
              )}
              <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-[var(--ag-border)] pt-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-7 rounded-md px-2 text-[11px] text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submit(draft)}
                  className="h-7 rounded-md bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-45"
                >
                  {saving ? t('savingEllipsis') : t('saveDefault')}
                </button>
              </div>
            </>
          ) : (
            <>
              <ApiModelFields
                query={memberApiQuery}
                value={draft.model}
                defaultHint={globalApiDefault}
                disabled={saving}
                onChange={(next) => setDraft({ model: next })}
              />
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  aria-label={t('agentModelIdAria', { name: agent.name })}
                  value={draft.model}
                  onChange={(e) => setDraft({ model: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void submit(draft);
                    }
                  }}
                  placeholder={t('manualModelIdPlaceholder', { model: globalApiDefault })}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 font-mono text-[11.5px] text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submit(draft)}
                  className="h-8 shrink-0 rounded-lg bg-[var(--ag-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--ag-primary-text)] hover:opacity-90 disabled:opacity-45"
                >
                  {saving ? t('saving') : t('save')}
                </button>
              </div>
              {error && (
                <p role="alert" className="mt-1.5 break-words text-[11px] text-red-500">
                  {error}
                </p>
              )}
            </>
          )}
          </div>,
          document.body
        )}
    </>
  );
}
