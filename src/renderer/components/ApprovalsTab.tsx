import React, { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ApprovalRequest, PolicyConfig, RiskLevel } from '../../shared/types';
import { useT } from '../i18n';
import { tasksMessages } from '../i18n/messages/tasks';
import { Collapsible } from './MotionPrimitives';
import { OneLightDot, TahoeButton } from './TahoePrimitives';

interface ApprovalsTabProps {
  approvals: ApprovalRequest[];
  policy: PolicyConfig;
  pendingOnly?: boolean;
  flat?: boolean;
  onResolve: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onOpenGlobalPolicySettings?: () => void;
}

const RISK_STYLE: Record<RiskLevel, string> = {
  critical: 'bg-red-500/12 text-red-500',
  high: 'bg-[var(--ag-subtle)] text-[var(--ag-text)]',
  medium: 'bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]',
  low: 'bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]',
};

export const ApprovalsTab: React.FC<ApprovalsTabProps> = ({
  approvals,
  policy,
  pendingOnly = false,
  flat = false,
  onResolve,
  onOpenGlobalPolicySettings,
}) => {
  const { t } = useT(tasksMessages);
  const [editedCommands, setEditedCommands] = useState<Record<string, string>>({});
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [submittingIds, setSubmittingIds] = useState<Record<string, boolean>>({});

  const pending = approvals.filter((a) => a.status === 'pending' || a.status === 'executing');
  const history = approvals.filter((a) => a.status !== 'pending' && a.status !== 'executing');

  const handleDecision = async (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => {
    setSubmittingIds((prev) => ({ ...prev, [approvalId]: true }));
    try {
      await onResolve(approvalId, decision, options);
    } finally {
      setSubmittingIds((prev) => {
        const copy = { ...prev };
        delete copy[approvalId];
        return copy;
      });
    }
  };

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className={pendingOnly ? 'text-xs' : 'space-y-4 p-3.5 text-xs'}>
      {/* Pending Queue */}
      <div>
        {!pendingOnly && <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--ag-text)]">
            <ShieldAlert className="h-4 w-4 text-[var(--ag-text-secondary)]" />
            {t('approvalsPendingQueue', { count: pending.length })}
          </span>
        </div>}

        {pending.length === 0 ? (
          <div className="rounded-xl bg-[var(--ag-subtle)] py-6 text-center text-[var(--ag-text-muted)]">
            <ShieldCheck className="mx-auto mb-1.5 h-5 w-5 opacity-70" />
            {t('approvalsEmpty')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {pending.map((item) => (
              <div
                key={item.id}
                className={flat ? 'ukihashi-msg-in pt-1' : 'ukihashi-msg-in ukihashi-card rounded-2xl p-3.5'}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ag-text)]">{item.agentName}</span>
                  {item.actionType !== 'acp_tool' && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${RISK_STYLE[item.riskLevel]}`}
                    >
                      {item.riskLevel}
                    </span>
                  )}
                </div>

                <div className="mt-2">
                  <label className="mb-1 block text-[10px] text-[var(--ag-text-muted)]">
                    {t('approvalCommandLabel')}
                  </label>
                  <textarea
                    rows={Math.min(8, Math.max(1, (editedCommands[item.id] ?? item.command).split('\n').reduce((n, s) => n + Math.max(1, Math.ceil(s.length / 68)), 0)))}
                    readOnly={item.actionType === 'acp_tool'}
                    value={editedCommands[item.id] ?? item.command}
                    onChange={(e) =>
                      setEditedCommands((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    className={`w-full rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-[var(--ag-text)] shadow-[inset_0_0_0_1px_var(--ag-border)] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--ag-focus-ring)] ${
                      flat ? 'bg-[var(--ag-canvas)]' : 'bg-[var(--ag-subtle)]'
                    }`}
                  />
                </div>

                <div
                  className="mt-1.5 truncate font-mono text-[10px] text-[var(--ag-text-muted)]"
                  title={item.cwd}
                >
                  {t('approvalCwd', { cwd: item.cwd })}
                </div>

                {item.riskReasons.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-[11px] text-[var(--ag-text-secondary)]">
                    {item.riskReasons.map((r, i) => (
                      <li key={i}>• {r}</li>
                    ))}
                  </ul>
                )}

                <input
                  type="text"
                  placeholder={t('approvalNotePlaceholder')}
                  value={rejectNotes[item.id] ?? ''}
                  onChange={(e) =>
                    setRejectNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className={`mt-2 h-7 w-full rounded-lg px-2.5 text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--ag-focus-ring)] ${
                    flat ? 'bg-[var(--ag-canvas)]' : 'bg-[var(--ag-subtle)]'
                  }`}
                />

                <div className="mt-3 flex items-center gap-2">
                  {item.status === 'executing' ? (
                    <div className="inline-flex h-7 flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--ag-subtle)] px-2.5 font-medium text-[var(--ag-text-secondary)]">
                      <OneLightDot />
                      <span className="ukihashi-shimmer-text">{t('approvalExecuting')}</span>
                    </div>
                  ) : (
                    <>
                      <TahoeButton
                        variant="primary"
                        size="compact"
                        loading={Boolean(submittingIds[item.id])}
                        leadingIcon={<Check className="h-3 w-3" />}
                        onClick={() =>
                          void handleDecision(item.id, 'approved', {
                            editedCommand: editedCommands[item.id],
                            note: rejectNotes[item.id],
                          })
                        }
                        className="flex-1"
                      >
                        {t('approveAndRun')}
                      </TahoeButton>
                      <TahoeButton
                        variant="ghost"
                        size="compact"
                        disabled={Boolean(submittingIds[item.id])}
                        leadingIcon={<X className="h-3.5 w-3.5" />}
                        onClick={() =>
                          void handleDecision(item.id, 'rejected', {
                            note: rejectNotes[item.id] || t('approvalDefaultRejectNote'),
                          })
                        }
                        className="flex-1 text-red-500 hover:bg-red-500/10 hover:text-red-500"
                      >
                        {t('reject')}
                      </TahoeButton>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {!pendingOnly && <>
      {/* Global Guardrail Policy Summary (Anti-border-hell soft surface) */}
      <div className="rounded-xl bg-[var(--ag-subtle)] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ag-text)]">
            <Shield className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
            {t('globalGuardrailPolicy')}
          </span>
          {onOpenGlobalPolicySettings && (
            <button
              type="button"
              onClick={onOpenGlobalPolicySettings}
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              {t('openGlobalSettings')}
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.autoApproveLow ? t('policyReadOnlyAuto') : t('policyReadOnlyApproval')}
          </span>
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.autoApproveMedium ? t('policyWritesAuto') : t('policyWritesApproval')}
          </span>
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.enforceWorktreeBoundary ? t('policyBoundaryOn') : t('policyBoundaryOff')}
          </span>
          {policy.blockedPatterns.length > 0 && (
            <span className="rounded-md bg-red-500/10 px-2 py-0.5 text-red-500">
              {t(
                policy.blockedPatterns.length === 1
                  ? 'policyBlockedPatternsOne'
                  : 'policyBlockedPatternsMany',
                { count: policy.blockedPatterns.length }
              )}
            </span>
          )}
        </div>
      </div>

      {/* Audit Log */}
      <div>
        <div className="mb-2 font-semibold text-[var(--ag-text-secondary)]">
          {t('auditHistory', { count: history.length })}
        </div>
        <div className="space-y-1.5">
          {history.slice(0, 30).map((item) => {
            const expanded = Boolean(expandedIds[item.id]);
            return (
              <div
                key={item.id}
                className="ukihashi-card rounded-xl p-2"
              >
                <div
                  onClick={() => toggleExpand(item.id)}
                  className="flex cursor-pointer items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
                        expanded ? 'rotate-90' : ''
                      }`}
                    />
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        item.status === 'approved' ? 'bg-emerald-500' : 'bg-red-500'
                      }`}
                    />
                    <span className="font-medium text-[var(--ag-text)]">{item.agentName}</span>
                    <code className="truncate font-mono text-[11px] text-[var(--ag-text-secondary)]">
                      {item.command}
                    </code>
                  </div>
                  <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${RISK_STYLE[item.riskLevel]}`}>
                    {item.status === 'approved'
                      ? item.exitCode !== null && item.exitCode !== 0
                        ? t('approvalExitCode', { code: item.exitCode })
                        : t('approvalExecuted')
                      : item.status === 'rejected'
                        ? t('approvalRejected')
                        : t('approvalExpired')}
                  </span>
                </div>
                <Collapsible open={expanded}>
                  <div className="mt-2 space-y-1 border-t border-[var(--ag-border)] pt-2 text-[11px]">
                    {item.decisionNote && (
                      <div className="text-[var(--ag-text-secondary)]">
                        {t('approvalDecisionNote', { note: item.decisionNote })}
                      </div>
                    )}
                    {item.output !== null && (
                      <pre className="max-h-36 overflow-auto rounded border border-[var(--ag-border)] bg-[var(--ag-pre-bg)] p-2 font-mono text-[10px] text-[var(--ag-text)]">
                        {item.output || t('approvalNoOutput')}
                      </pre>
                    )}
                  </div>
                </Collapsible>
              </div>
            );
          })}
        </div>
      </div>
      </>}
    </div>
  );
};
