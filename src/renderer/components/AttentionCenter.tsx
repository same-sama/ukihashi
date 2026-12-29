import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Inbox,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { AttentionItem, PolicyConfig } from '../../shared/types';
import { attentionMessages } from '../i18n/messages/attention';
import { useT } from '../i18n';
import { ApprovalsTab } from './ApprovalsTab';
import { DecisionGateCard } from './DecisionGateCard';
import { Collapsible } from './MotionPrimitives';
import { FluidHoverList, TahoeButton } from './TahoePrimitives';

export function AttentionCenter({
  items,
  policy,
  onClose,
  onVisit,
}: {
  items: AttentionItem[];
  policy: PolicyConfig;
  onClose: () => void;
  onVisit: (item: AttentionItem) => void;
}) {
  const { t, locale } = useT(attentionMessages);
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const node = dialog.current!;
    if (!node.open) node.showModal();
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearInterval(tick);
      node.close();
    };
  }, []);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  const elapsed = (since: string) => {
    const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
    return minutes >= 1440
      ? relative.format(-Math.floor(minutes / 1440), 'day')
      : minutes >= 60
        ? relative.format(-Math.floor(minutes / 60), 'hour')
        : relative.format(-minutes, 'minute');
  };
  const perform = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      if (!(await fn())) setError(t('stale'));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <dialog
      ref={dialog}
      aria-label={t('title')}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ukihashi-popover ukihashi-floating mx-auto my-auto w-[min(640px,92vw)] overflow-hidden rounded-2xl p-0 text-[var(--ag-text)] backdrop:bg-black/45 backdrop:backdrop-blur-[3px]"
    >
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--ag-border)] px-4 py-3">
          <Inbox size={16} className="text-[var(--ag-text-secondary)]" />
          <h2 className="text-[14px] font-semibold tracking-tight">{t('title')}</h2>
          <span className="rounded-full bg-[var(--ag-subtle)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--ag-text-muted)]">
            {items.length}
          </span>
          <TahoeButton
            variant="ghost"
            size="icon-compact"
            onClick={onClose}
            aria-label={t('close')}
            className="ml-auto"
          >
            <X size={15} />
          </TahoeButton>
        </div>
        {error && (
          <p role="alert" className="break-words bg-red-500/10 px-4 py-2 text-xs text-red-500">
            {error}
          </p>
        )}
        <div className="overflow-y-auto p-1.5">
          {!items.length && (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--ag-text-muted)]">
              <CircleCheck size={16} className="text-emerald-500" />
              {t('empty')}
            </div>
          )}
          {items.length > 0 && (
            <FluidHoverList pillClassName="rounded-xl" className="space-y-1">
              {items.map((item) => {
                const native = item.kind === 'native' ? item.activity : null;
                const label =
                  item.kind === 'native'
                    ? t(
                        item.activity.attentionUncertain
                          ? 'uncertain'
                          : item.activity.phase === 'waiting_permission'
                            ? 'permission'
                            : 'question'
                      )
                    : t(item.kind);
                const title =
                  item.kind === 'approval'
                    ? item.approval.command
                    : item.kind === 'decision'
                      ? item.gate.question
                      : item.kind === 'turnLimit'
                        ? t('limitDetail', { limit: item.limit })
                        : item.kind === 'native'
                          ? item.activity.attentionPrompt || item.activity.detail || t('external')
                          : item.title;
                const Icon =
                  item.kind === 'approval'
                    ? ShieldCheck
                    : 'taskId' in item
                      ? TriangleAlert
                      : CircleHelp;
                const open = expanded === item.id;
                return (
                  <section key={item.id} className="relative z-10 overflow-hidden rounded-xl">
                    <button
                      data-fluid-item=""
                      aria-expanded={open}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors"
                      onClick={() => {
                        setError('');
                        setExpanded(open ? '' : item.id);
                      }}
                    >
                      <Icon size={15} className="shrink-0 text-[var(--ag-text-secondary)]" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[11px] text-[var(--ag-text-secondary)]">
                          <span className="shrink-0 font-medium">{label}</span>
                          <span className={open ? 'min-w-0 break-all' : 'truncate'}>
                            {[item.roomName, item.agentName].filter(Boolean).join(' · ')}
                          </span>
                          <time
                            dateTime={item.since}
                            className="ml-auto shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]"
                          >
                            {elapsed(item.since)}
                          </time>
                        </span>
                        <span
                          className={
                            open
                              ? 'mt-1 block whitespace-pre-wrap break-words text-[13px] text-[var(--ag-text)]'
                              : 'mt-1 block truncate text-[13px] text-[var(--ag-text)]'
                          }
                        >
                          {title}
                        </span>
                      </span>
                      <ChevronRight
                        size={14}
                        className={`shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                          open ? 'rotate-90' : ''
                        }`}
                      />
                    </button>
                    <Collapsible open={open}>
                      <div className="mt-1 rounded-xl bg-[var(--ag-subtle)] px-3.5 py-2.5">
                        <div className="mb-1 flex min-w-0 items-center gap-3 text-xs text-[var(--ag-text-secondary)]">
                          <TahoeButton
                            variant="ghost"
                            size="compact"
                            trailingIcon={<ArrowUpRight size={13} />}
                            className="ml-auto h-6 px-2 text-[11.5px]"
                            onClick={() => onVisit(item)}
                          >
                            {t('taskId' in item ? 'openTask' : 'openRoom')}
                          </TahoeButton>
                        </div>
                        {item.kind === 'approval' ? (
                          <ApprovalsTab
                            pendingOnly
                            flat
                            approvals={[item.approval]}
                            policy={policy}
                            onResolve={(id, decision, options) =>
                              perform(() =>
                                window.ukihashi.resolveApproval(id, decision, options)
                              )
                            }
                          />
                        ) : item.kind === 'decision' ? (
                          <DecisionGateCard
                            flat
                            gate={item.gate}
                            onResolve={(answer) =>
                              perform(() =>
                                window.ukihashi.resolveDecisionGate(
                                  item.roomId,
                                  item.messageId,
                                  answer
                                )
                              )
                            }
                          />
                        ) : null}
                        {native &&
                          (typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? (
                            <TahoeButton
                              variant="primary"
                              size="compact"
                              className="mt-2.5"
                              onClick={() =>
                                void perform(async () => {
                                  const res = await window.ukihashi.focusNativeApp(
                                    item.roomId,
                                    native.agentId
                                  );
                                  if (!res.ok) throw new Error(res.error || t('external'));
                                  return true;
                                })
                              }
                            >
                              {t('openApp')}
                            </TahoeButton>
                          ) : (
                            <p className="mt-2 text-xs text-[var(--ag-text-secondary)]">
                              {t('external')}
                            </p>
                          ))}
                      </div>
                    </Collapsible>
                  </section>
                );
              })}
            </FluidHoverList>
          )}
        </div>
      </div>
    </dialog>
  );
}
