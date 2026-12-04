import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileCode2,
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
  onResolve?: (resolution: DecisionGateResolution) => Promise<void>;
}> = ({ gate, disabled = false, onResolve }) => {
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
      <div className="ukihashi-msg-in mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--ag-subtle)]/75 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {isRejected ? (
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          ) : (
            <CheckCircle2 className="ukihashi-check-pop h-3.5 w-3.5 shrink-0 text-emerald-500" />
          )}
          <span className="font-medium text-[var(--ag-text)]">
            {isRejected ? '已打回返工' : `已拍板：${gate.chosenLabel || '已答复'}`}
          </span>
          <span className="truncate text-[var(--ag-text-muted)]">· {gate.question}</span>
        </div>
        {gate.resolutionText && gate.resolutionText !== gate.chosenLabel && (
          <span className="max-w-full truncate text-[11px] text-[var(--ag-text-secondary)]">
            {gate.resolutionText}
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

  return (
    <div className="mt-1.5 rounded-2xl bg-[var(--ag-subtle)]/85 p-4 ring-1 ring-[var(--ag-border)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
          <span className="relative flex h-1.5 w-1.5 items-center justify-center">
            <span className="ukihashi-ping-soft absolute inset-0 rounded-full bg-amber-500" />
            <span className="relative h-1.5 w-1.5 rounded-full bg-amber-500" />
          </span>
          待你拍板
          {isMulti && (
            <span className="rounded bg-[var(--ag-elevated)] px-1.5 py-0.2 text-[10px] text-[var(--ag-text-muted)]">
              可多选
            </span>
          )}
        </div>
      </div>
      <div className="mt-1 text-[14px] font-semibold leading-snug text-[var(--ag-text)]">
        {gate.question}
      </div>
      {gate.summary && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--ag-text-secondary)]">
          {gate.summary}
        </p>
      )}

      {/* Selectable Options (Single or Multi) */}
      <div className="mt-3 space-y-1.5">
        {gate.options.map((opt) => {
          const selected = selectedIds.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              disabled={submitting}
              onClick={() => toggleOption(opt.id)}
              className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                selected
                  ? 'bg-[var(--ag-elevated)] ring-1.5 ring-[var(--ag-text)]'
                  : 'bg-[var(--ag-elevated)]/70 ring-1 ring-[var(--ag-border)] hover:bg-[var(--ag-elevated)]'
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border transition ${
                  isMulti ? 'rounded-[5px]' : 'rounded-full'
                } ${
                  selected
                    ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                    : 'border-[var(--ag-border-strong)] bg-transparent'
                }`}
              >
                {selected && <Check className="ukihashi-check-pop h-2.5 w-2.5" strokeWidth={3} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-medium text-[var(--ag-text)]">{opt.label}</span>
                  {opt.recommended && (
                    <span className="rounded-full bg-emerald-500/12 px-1.5 py-0.2 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      推荐
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs leading-relaxed text-[var(--ag-text-secondary)]">
                  {opt.whatHappens}
                </div>
                {opt.tradeoff && (
                  <div className="mt-0.5 text-[11px] text-[var(--ag-text-muted)]">
                    {opt.tradeoff}
                  </div>
                )}
              </div>
            </button>
          );
        })}

        {/* Dedicated "Other / Custom" option row (Claude / Antigravity style) */}
        <div
          onClick={() => {
            if (!customSelected) selectCustom();
          }}
          className={`flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
            customSelected
              ? 'bg-[var(--ag-elevated)] ring-1.5 ring-[var(--ag-text)]'
              : 'bg-[var(--ag-elevated)]/70 ring-1 ring-[var(--ag-border)] hover:bg-[var(--ag-elevated)]'
          }`}
        >
          <button
            type="button"
            disabled={submitting}
            onClick={(e) => {
              e.stopPropagation();
              selectCustom();
            }}
            aria-label="其他（自定义输入）"
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border transition ${
              isMulti ? 'rounded-[5px]' : 'rounded-full'
            } ${
              customSelected
                ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                : 'border-[var(--ag-border-strong)] bg-transparent'
            }`}
          >
            {customSelected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-[var(--ag-text)]">其他</div>
            {customSelected ? (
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
                placeholder="输入你自己的想法、补充要求或打回理由…"
                className="mt-1.5 h-7 w-full rounded-md bg-[var(--ag-subtle)] px-2 text-xs text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)]"
              />
            ) : (
              <div className="mt-0.5 text-xs text-[var(--ag-text-muted)]">自己输入想法或补充要求</div>
            )}
          </div>
        </div>
      </div>

      {/* Footer: Reject / Confirm */}
      {onResolve && (
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting || disabled}
            onClick={() => void handleReject()}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--ag-text-secondary)] transition hover:bg-red-500/10 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            打回重做
          </button>
          <button
            type="button"
            disabled={submitting || disabled || !canConfirm}
            onClick={() => void handleConfirm()}
            className="ukihashi-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-xs font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? '提交中…' : disabled ? '急停中已锁定' : '确认提交'}
          </button>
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
            {plan.title ? plan.title : allDone ? `耗时 ${elapsed || '片刻'}` : `执行中 ${elapsed}`}
          </span>
          <ChevronRight
            className={`h-3 w-3 opacity-70 transition-transform duration-150 ${
              expanded ? 'rotate-90' : ''
            }`}
          />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ag-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--ag-text)]">
          {inProgressStep ? (
            <OrbitalSpinner className="h-3 w-3 text-[var(--ag-accent)]" />
          ) : allDone ? (
            <CheckCircle2 className="ukihashi-check-pop h-3 w-3 text-emerald-500" />
          ) : (
            <Circle className="h-3 w-3 text-[var(--ag-text-muted)]" />
          )}
          <span className="font-mono tabular-nums">
            {doneCount}/{totalCount} steps
          </span>
        </span>
      </button>

      {/* Expanded Step List Card (smooth collapsible + hairline progress bar) */}
      <Collapsible open={expanded}>
        <div
          className={`relative mt-1.5 overflow-hidden rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-3.5 py-2.5 ${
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
                    <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)]/50" />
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
                  <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--ag-text-muted)]">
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
  return (
    <div className="mt-1.5 rounded-2xl bg-[var(--ag-subtle)]/75 p-3.5 ring-1 ring-[var(--ag-border)]">
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--ag-text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <PackageCheck className="h-3.5 w-3.5 text-emerald-500" />
          阶段交付
        </span>
        {deliverable.filesModified.length > 0 && (
          <span className="font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
            {deliverable.filesModified.length} 个文件
          </span>
        )}
      </div>

      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ag-text)]">
        {deliverable.summary}
      </p>

      {deliverable.filesModified.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {deliverable.filesModified.map((file) =>
            onOpenFile ? (
              <button
                key={file}
                type="button"
                title={`在标签页中预览：${file}`}
                onClick={() => onOpenFile(file)}
                className="inline-flex max-w-[240px] items-center gap-1 rounded-md bg-[var(--ag-elevated)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ag-text-secondary)] ring-1 ring-[var(--ag-border)]/70 transition hover:text-[var(--ag-accent)] hover:ring-[var(--ag-accent)]/50"
              >
                <FileCode2 className="h-3 w-3 shrink-0 opacity-65" />
                <span className="truncate">{file}</span>
              </button>
            ) : (
              <span
                key={file}
                title={file}
                className="inline-flex max-w-[240px] items-center gap-1 rounded-md bg-[var(--ag-elevated)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ag-text-secondary)] ring-1 ring-[var(--ag-border)]/70"
              >
                <FileCode2 className="h-3 w-3 shrink-0 opacity-65" />
                <span className="truncate">{file}</span>
              </span>
            )
          )}
        </div>
      )}

      <div className="mt-2.5 flex items-start gap-1.5 text-xs text-[var(--ag-text-secondary)]">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
        <span className="leading-relaxed">{deliverable.verification}</span>
      </div>

      {deliverable.knownIssues && (
        <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-500/[0.08] px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="leading-relaxed">{deliverable.knownIssues}</span>
        </div>
      )}
    </div>
  );
};
