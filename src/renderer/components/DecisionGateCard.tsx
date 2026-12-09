import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CornerDownLeft,
  HelpCircle,
  PackageCheck,
  RotateCcw,
  SkipForward,
  XCircle,
} from 'lucide-react';
import type {
  DecisionGatePayload,
  DecisionGateResolution,
  DeliverablePayload,
  ExecutionPlanPayload,
} from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { FileTypeIcon, splitFilePath } from './MessageMedia';
import { Collapsible, OrbitalSpinner } from './MotionPrimitives';

function formatElapsed(startedAt: string, updatedAt: string, allDone: boolean): string {
  const start = new Date(startedAt).getTime();
  const end = allDone ? new Date(updatedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return '';
  const secs = Math.max(1, Math.round((end - start) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 && mins < 10 ? `${mins}m ${rem}s` : `${mins}m`;
}

export const DecisionGateCard: React.FC<{
  gate: DecisionGatePayload;
  disabled?: boolean;
  docked?: boolean;
  queueBadge?: string | null;
  escalateLeadName?: string | null;
  onResolve?: (resolution: DecisionGateResolution) => Promise<void>;
}> = ({
  gate,
  disabled = false,
  docked = false,
  queueBadge = null,
  escalateLeadName = null,
  onResolve,
}) => {
  const { t } = useT(chatMessages);
  const isMulti = Boolean(gate.multiSelect);
  const defaultRecommended =
    gate.options.find((o) => o.recommended)?.id ?? gate.options[0]?.id ?? '';
  const [selectedIds, setSelectedIds] = useState<string[]>(
    !isMulti && defaultRecommended ? [defaultRecommended] : []
  );
  const [customSelected, setCustomSelected] = useState(false);
  const [customText, setCustomText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const customInputRef = useRef<HTMLInputElement>(null);

  if (gate.status !== 'pending') {
    const isRejected = gate.status === 'rejected';
    return (
      <div className="ukihashi-msg-in mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-[var(--ag-text-secondary)]">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {isRejected ? (
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
          ) : (
            <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
          )}
          <span className="font-medium text-[var(--ag-text)]">
            {isRejected
              ? t('gateRejected')
              : t('gateDecided', { label: gate.chosenLabel || t('gateAnsweredFallback') })}
          </span>
        </span>
        <span className="truncate text-[12px] text-[var(--ag-text-muted)]">· {gate.question}</span>
        {gate.resolutionText && gate.resolutionText !== gate.chosenLabel && (
          <span className="max-w-full truncate text-[11.5px] text-[var(--ag-text-secondary)]">
            ({gate.resolutionText})
          </span>
        )}
      </div>
    );
  }

  const toggleOption = (id: string) => {
    if (isMulti) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      );
    } else {
      setCustomSelected(false);
      setSelectedIds([id]);
    }
  };

  const selectCustom = () => {
    if (isMulti) {
      setCustomSelected((v) => !v);
    } else {
      setSelectedIds([]);
      setCustomSelected(true);
    }
    requestAnimationFrame(() => customInputRef.current?.focus());
  };

  const canConfirm =
    selectedIds.length > 0 || (customSelected && Boolean(customText.trim()));

  const handleConfirm = async () => {
    if (disabled || !onResolve || submitting || !canConfirm) return;
    setSubmitting(true);
    try {
      const trimmedNote = customText.trim();
      if (selectedIds.length > 0) {
        await onResolve({
          kind: 'option',
          optionId: selectedIds[0],
          optionIds: selectedIds,
          note: customSelected && trimmedNote ? trimmedNote : undefined,
        });
      } else if (trimmedNote) {
        await onResolve({ kind: 'custom', text: trimmedNote });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (disabled || !onResolve || submitting) return;
    setSubmitting(true);
    try {
      await onResolve({
        kind: 'reject',
        reason: customText.trim() || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEscalateLead = async () => {
    if (disabled || !onResolve || submitting || !escalateLeadName) return;
    setSubmitting(true);
    try {
      await onResolve({
        kind: 'escalate_lead',
        note: customText.trim() || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      tabIndex={-1}
      onKeyDown={(e) => {
        if (submitting || disabled) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        if (/^[1-9]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < gate.options.length) {
            e.preventDefault();
            toggleOption(gate.options[idx].id);
          } else if (idx === gate.options.length) {
            e.preventDefault();
            selectCustom();
          }
        } else if (e.key === 'Enter' && !e.shiftKey && canConfirm) {
          e.preventDefault();
          void handleConfirm();
        }
      }}
      className={`${
        docked ? 'ukihashi-banner-in mb-2' : 'mt-1.5'
      } rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3 py-2.5 shadow-[0_2px_10px_rgba(0,0,0,0.045)] outline-none dark:shadow-[0_4px_16px_rgba(0,0,0,0.34)]`}
    >
      {/* Antigravity-style compact prompt header */}
      <div className="flex items-start justify-between gap-2 px-1">
        <div className="flex min-w-0 items-start gap-2">
          <HelpCircle
            aria-hidden="true"
            className="mt-[2px] h-3.5 w-3.5 shrink-0 text-[var(--ag-text-secondary)]"
            strokeWidth={1.85}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] font-semibold leading-snug text-[var(--ag-text)]">
                {gate.question}
              </span>
              {isMulti && (
                <span className="text-[11px] font-normal text-[var(--ag-text-muted)]">
                  ({t('gateMultiSelect')})
                </span>
              )}
            </div>
          </div>
        </div>
        {queueBadge && (
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
            {queueBadge}
          </span>
        )}
      </div>

      {gate.summary && (
        <div className="mt-1.5 rounded-lg bg-[var(--ag-surface)] px-2.5 py-1.5 text-[12px] leading-snug text-[var(--ag-text-secondary)]">
          {gate.summary}
        </div>
      )}

      {/* Antigravity-style tight borderless numbered option rows */}
      <div className="mt-2 space-y-0.5">
        {gate.options.map((opt, idx) => {
          const selected = selectedIds.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              disabled={submitting}
              onClick={() => toggleOption(opt.id)}
              className={`group/opt flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                selected
                  ? 'bg-black/[0.045] dark:bg-white/[0.075]'
                  : 'bg-transparent hover:bg-[var(--ag-hover)]'
              }`}
            >
              <span
                className={`mt-[1px] inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border font-mono text-[10.5px] font-medium tabular-nums transition ${
                  selected
                    ? 'border-[var(--ag-send-bg)]/45 bg-[var(--ag-send-bg)]/10 text-[var(--ag-send-bg)]'
                    : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] group-hover/opt:border-[var(--ag-border-strong)]'
                }`}
              >
                {isMulti && selected ? (
                  <Check className="ukihashi-check-pop h-2.5 w-2.5" strokeWidth={2.75} />
                ) : (
                  idx + 1
                )}
              </span>
              <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
                <span className={selected ? 'font-medium text-[var(--ag-text)]' : 'text-[var(--ag-text)]'}>
                  {opt.label}
                </span>
                {opt.recommended && (
                  <span className="ml-1 text-[11px] text-[var(--ag-text-muted)]">
                    ({t('gateRecommended')})
                  </span>
                )}
                {opt.whatHappens && opt.whatHappens !== opt.label && (
                  <span className="ml-1.5 text-[11.5px] text-[var(--ag-text-secondary)]">
                    — {opt.whatHappens}
                  </span>
                )}
                {opt.tradeoff && (
                  <span className="ml-1.5 text-[11px] text-[var(--ag-text-muted)]">
                    ({opt.tradeoff})
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {/* Numbered "Other / Custom" row matching Antigravity's final option */}
        <div
          onClick={() => {
            if (!customSelected) selectCustom();
          }}
          className={`group/opt flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
            customSelected
              ? 'bg-black/[0.045] dark:bg-white/[0.075]'
              : 'bg-transparent hover:bg-[var(--ag-hover)]'
          }`}
        >
          <button
            type="button"
            disabled={submitting}
            onClick={(e) => {
              e.stopPropagation();
              selectCustom();
            }}
            aria-label={t('gateOtherAria')}
            className={`mt-[1px] inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border font-mono text-[10.5px] font-medium tabular-nums transition ${
              customSelected
                ? 'border-[var(--ag-send-bg)]/45 bg-[var(--ag-send-bg)]/10 text-[var(--ag-send-bg)]'
                : 'border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)] group-hover/opt:border-[var(--ag-border-strong)]'
            }`}
          >
            {isMulti && customSelected ? (
              <Check className="h-2.5 w-2.5" strokeWidth={2.75} />
            ) : (
              gate.options.length + 1
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] leading-snug text-[var(--ag-text)]">
              {t('gateOther')}
              {!customSelected && (
                <span className="ml-1.5 text-[11.5px] text-[var(--ag-text-muted)]">
                  ({t('gateOtherHint')})
                </span>
              )}
            </div>
            {customSelected && (
              <input
                ref={customInputRef}
                type="text"
                value={customText}
                disabled={submitting}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setCustomText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && canConfirm) {
                    e.preventDefault();
                    void handleConfirm();
                  }
                }}
                placeholder={t('gateOtherPlaceholder')}
                className="mt-1.5 h-7 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-send-bg)]/60"
              />
            )}
          </div>
        </div>
      </div>

      {/* Tight Antigravity-style bottom action bar */}
      {onResolve && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            {escalateLeadName && (
              <button
                type="button"
                disabled={submitting || disabled}
                onClick={() => void handleEscalateLead()}
                title={t('gateEscalateLeadTitle', { name: escalateLeadName })}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowRightLeft className="h-3 w-3" />
                {t('gateEscalateLead', { name: escalateLeadName })}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={submitting || disabled}
              onClick={() => void handleReject()}
              className="inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t('gateRejectButton')}
            </button>
            <button
              type="button"
              disabled={submitting || disabled || !canConfirm}
              onClick={() => void handleConfirm()}
              className="ukihashi-press inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--ag-send-bg)] px-3.5 text-[12px] font-medium text-white transition hover:bg-[var(--ag-send-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>
                {submitting
                  ? t('gateSubmitting')
                  : disabled
                    ? t('gateLockedStopped')
                    : t('gateConfirmSubmit')}
              </span>
              {!submitting && !disabled && (
                <CornerDownLeft aria-hidden="true" className="h-3 w-3 opacity-85" strokeWidth={2.25} />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Antigravity-inspired ultra-clean collapsible live steps checklist (`2/4 steps`).
 */
export const StepsPlanCard: React.FC<{
  plan: ExecutionPlanPayload;
}> = ({ plan }) => {
  const { t } = useT(chatMessages);
  const doneCount = plan.steps.filter((s) => s.status === 'done').length;
  const totalCount = plan.steps.length;
  const inProgressStep = plan.steps.find((s) => s.status === 'in_progress');
  const allDone = totalCount > 0 && doneCount === totalCount;
  const [expanded, setExpanded] = useState(!allDone);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (allDone) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [allDone]);

  // Reference nowTick to keep elapsed duration fresh while running
  void nowTick;
  const elapsed = formatElapsed(plan.startedAt, plan.updatedAt, allDone);

  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="mt-1">
      {/* Compact Pill Header (matches screenshot aesthetic: quiet elapsed + x/y steps pill) */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="ukihashi-press inline-flex items-center gap-2 rounded-full py-0.5 text-xs text-[var(--ag-text-secondary)] transition hover:text-[var(--ag-text)]"
      >
        <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--ag-text-muted)]">
          <span className={inProgressStep ? 'ukihashi-shimmer-text' : ''}>
            {plan.title
              ? plan.title
              : allDone
                ? t('planElapsedDone', { elapsed: elapsed || t('planElapsedMoment') })
                : elapsed
                  ? t('planRunningElapsed', { elapsed })
                  : t('planRunning')}
          </span>
          <ChevronRight
            className={`h-3 w-3 opacity-70 transition-transform duration-150 ${
              expanded ? 'rotate-90' : ''
            }`}
          />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--ag-text)]">
          {inProgressStep ? (
            <OrbitalSpinner className="h-3 w-3 text-[var(--ag-accent)]" />
          ) : allDone ? (
            <CheckCircle2 className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
          ) : (
            <Circle className="h-3 w-3 text-[var(--ag-text-muted)]" />
          )}
          <span className="font-mono tabular-nums">
            {t(totalCount === 1 ? 'planStepCountSingle' : 'planStepsCount', {
              done: doneCount,
              total: totalCount,
            })}
          </span>
        </span>
      </button>

      {/* Expanded Step List Card (smooth collapsible + hairline progress bar) */}
      <Collapsible open={expanded}>
        <div
          className={`relative mt-1.5 overflow-hidden rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3.5 py-2.5 ${
            inProgressStep ? 'ukihashi-live-sheen' : ''
          }`}
        >
          {/* Thin animated completion progress bar */}
          {totalCount > 0 && (
            <div className="mb-2.5 h-[2px] w-full overflow-hidden rounded-full bg-[var(--ag-border)]">
              <div
                className={`h-full rounded-full transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  allDone ? 'bg-emerald-500' : 'bg-[var(--ag-accent)]'
                }`}
                style={{ width: `${Math.max(progressPct, inProgressStep ? 8 : 0)}%` }}
              />
            </div>
          )}
          <ul className="space-y-1.5">
            {plan.steps.map((step, idx) => (
              <li
                key={`${idx}:${step.title}`}
                className="flex items-center justify-between gap-2 text-[12.5px] leading-snug"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {step.status === 'done' ? (
                    <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-emerald-500/80" />
                  ) : step.status === 'in_progress' ? (
                    <OrbitalSpinner className="h-3.5 w-3.5 text-[var(--ag-accent)]" />
                  ) : step.status === 'failed' ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                  ) : step.status === 'skipped' ? (
                    <SkipForward className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-60" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] opacity-50" />
                  )}
                  <span
                    className={
                      step.status === 'in_progress'
                        ? 'ukihashi-shimmer-text font-medium'
                        : step.status === 'done'
                          ? 'text-[var(--ag-text-secondary)]'
                          : step.status === 'failed'
                            ? 'text-red-500'
                            : 'text-[var(--ag-text-muted)]'
                    }
                  >
                    {step.title}
                  </span>
                </span>
                {step.owner && (
                  <span className="shrink-0 font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                    @{step.owner}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </Collapsible>
    </div>
  );
};

export const DeliverableCard: React.FC<{
  deliverable: DeliverablePayload;
  onOpenFile?: (filePath: string) => void;
}> = ({ deliverable, onOpenFile }) => {
  const { t } = useT(chatMessages);
  const [filesExpanded, setFilesExpanded] = useState(false);
  const totalFiles = deliverable.filesModified.length;
  const visibleFiles = filesExpanded
    ? deliverable.filesModified
    : deliverable.filesModified.slice(0, 6);
  const hiddenCount = Math.max(0, totalFiles - visibleFiles.length);

  return (
    <div className="mt-1.5 rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3.5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--ag-text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <PackageCheck className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
          {t('deliverableHeading')}
        </span>
        {totalFiles > 0 && (
          <span className="font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
            {t(totalFiles === 1 ? 'fileCountSingle' : 'fileCountPlural', { count: totalFiles })}
          </span>
        )}
      </div>

      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ag-text)]">
        {deliverable.summary}
      </p>

      {totalFiles > 0 && (
        <div className="mt-2.5 overflow-hidden rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] divide-y divide-[var(--ag-border)]">
          {visibleFiles.map((file) => {
            const { name, dir } = splitFilePath(file);
            const rowContent = (
              <>
                <FileTypeIcon
                  nameOrPath={file}
                  className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]"
                />
                <span className="shrink-0 max-w-[55%] truncate text-[12px] font-medium text-[var(--ag-text)]">
                  {name}
                </span>
                {dir && (
                  <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                    {dir}
                  </span>
                )}
              </>
            );
            return onOpenFile ? (
              <button
                key={file}
                type="button"
                title={t('clickToPreviewFile', { path: file })}
                onClick={() => onOpenFile(file)}
                className="flex h-8 w-full items-center gap-2 px-2.5 text-left transition hover:bg-[var(--ag-hover)]"
              >
                {rowContent}
              </button>
            ) : (
              <div
                key={file}
                title={file}
                className="flex h-8 w-full items-center gap-2 px-2.5"
              >
                {rowContent}
              </div>
            );
          })}
          {totalFiles > 6 && (
            <button
              type="button"
              onClick={() => setFilesExpanded((v) => !v)}
              className="flex h-7 w-full items-center justify-center text-[11px] text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {filesExpanded
                ? t('deliverableCollapseFiles')
                : t(hiddenCount === 1 ? 'deliverableExpandFilesSingle' : 'deliverableExpandFilesPlural', {
                    count: hiddenCount,
                  })}
            </button>
          )}
        </div>
      )}

      <div className="mt-2.5 flex items-start gap-2 text-xs text-[var(--ag-text-secondary)]">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
        <span className="leading-relaxed">{deliverable.verification}</span>
      </div>

      {deliverable.knownIssues && (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]" />
          <div className="min-w-0 flex-1 leading-relaxed">
            <span className="mr-1.5 font-medium text-[var(--ag-text)]">{t('deliverableNotice')}</span>
            {deliverable.knownIssues}
          </div>
        </div>
      )}
    </div>
  );
};
