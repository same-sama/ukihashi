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
import { Collapsible, OrbitalSpinner } from './MotionPrimitives';

interface ApprovalsTabProps {
  approvals: ApprovalRequest[];
  policy: PolicyConfig;
  onResolve: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    options?: { note?: string; editedCommand?: string }
  ) => Promise<void>;
  onOpenGlobalPolicySettings?: () => void;
}

const RISK_STYLE: Record<RiskLevel, string> = {
  critical: 'bg-red-500/12 text-red-500 border-red-500/30',
  high: 'bg-orange-500/12 text-orange-500 border-orange-500/30',
  medium: 'bg-amber-500/12 text-amber-500 border-amber-500/30',
  low: 'bg-emerald-500/12 text-emerald-500 border-emerald-500/30',
};

export const ApprovalsTab: React.FC<ApprovalsTabProps> = ({
  approvals,
  policy,
  onResolve,
  onOpenGlobalPolicySettings,
}) => {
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
    <div className="space-y-4 p-3.5 text-xs">
      {/* Pending Queue */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--ag-text)]">
            <ShieldAlert className="h-4 w-4 text-[var(--ag-text-secondary)]" />
            待审批队列 ({pending.length})
          </span>
        </div>

        {pending.length === 0 ? (
          <div className="rounded-xl bg-[var(--ag-hover)]/60 py-6 text-center text-[var(--ag-text-muted)]">
            <ShieldCheck className="mx-auto mb-1.5 h-5 w-5 opacity-70" />
            暂无待审批命令
          </div>
        ) : (
          <div className="space-y-2.5">
            {pending.map((item) => (
              <div
                key={item.id}
                className={`ukihashi-msg-in rounded-xl border border-red-500/30 bg-red-500/[0.04] p-3 ${
                  item.status === 'executing' ? 'ukihashi-live-sheen' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ag-text)]">{item.agentName}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${RISK_STYLE[item.riskLevel]}`}
                  >
                    {item.riskLevel}
                  </span>
                </div>

                <div className="mt-2">
                  <label className="mb-1 block text-[10px] text-[var(--ag-text-muted)]">
                    待执行命令（可直接微调后批准）：
                  </label>
                  <input
                    type="text"
                    value={editedCommands[item.id] ?? item.command}
                    onChange={(e) =>
                      setEditedCommands((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[var(--ag-border-strong)] bg-[var(--ag-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ag-text)] outline-none focus:border-[var(--ag-accent)]"
                  />
                </div>

                <div
                  className="mt-1.5 truncate font-mono text-[10px] text-[var(--ag-text-muted)]"
                  title={item.cwd}
                >
                  目录: {item.cwd}
                </div>

                {item.riskReasons.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-[11px] text-red-500">
                    {item.riskReasons.map((r, i) => (
                      <li key={i}>• {r}</li>
                    ))}
                  </ul>
                )}

                <input
                  type="text"
                  placeholder="可选审批备注 / 拒绝原因（将回传给 Agent）"
                  value={rejectNotes[item.id] ?? ''}
                  onChange={(e) =>
                    setRejectNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className="mt-2 w-full rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2 py-1 text-[11px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-accent)]"
                />

                <div className="mt-2.5 flex items-center gap-2">
                  {item.status === 'executing' ? (
                    <div className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 font-medium text-blue-600 dark:text-blue-300">
                      <OrbitalSpinner className="h-3.5 w-3.5" />
                      <span className="ukihashi-shimmer-text">命令执行中…</span>
                    </div>
                  ) : (
                    <>
                      <button
                        disabled={Boolean(submittingIds[item.id])}
                        onClick={() =>
                          void handleDecision(item.id, 'approved', {
                            editedCommand: editedCommands[item.id],
                            note: rejectNotes[item.id],
                          })
                        }
                        className="ukihashi-press inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--ag-primary-bg)] px-2.5 py-1.5 font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:opacity-45"
                      >
                        <Check className="h-3.5 w-3.5" />
                        批准并执行
                      </button>
                      <button
                        disabled={Boolean(submittingIds[item.id])}
                        onClick={() =>
                          void handleDecision(item.id, 'rejected', {
                            note: rejectNotes[item.id] || '人工审批拦截拒绝',
                          })
                        }
                        className="ukihashi-press inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-red-500/35 px-2.5 py-1.5 font-medium text-red-500 transition hover:bg-red-500/10 disabled:opacity-45"
                      >
                        <X className="h-3.5 w-3.5" />
                        拒绝
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Global Guardrail Policy Summary (Read-only summary + explicit jump to Global Settings) */}
      <div className="rounded-xl bg-[var(--ag-elevated)] p-3 ring-1 ring-[var(--ag-border)]/80">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ag-text)]">
            <Shield className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
            全局护栏策略
          </span>
          {onOpenGlobalPolicySettings && (
            <button
              type="button"
              onClick={onOpenGlobalPolicySettings}
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
            >
              前往全局设置
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.autoApproveLow ? '只读命令自动放行' : '只读命令需审批'}
          </span>
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.autoApproveMedium ? '普通写操作自动放行' : '写操作需审批'}
          </span>
          <span className="rounded-md bg-[var(--ag-subtle)] px-2 py-0.5">
            {policy.enforceWorktreeBoundary ? 'Worktree 越界拦截开启' : '越界检查关闭'}
          </span>
          {policy.blockedPatterns.length > 0 && (
            <span className="rounded-md bg-red-500/10 px-2 py-0.5 text-red-500">
              {policy.blockedPatterns.length} 条自定义拦截
            </span>
          )}
        </div>
      </div>

      {/* Audit Log */}
      <div>
        <div className="mb-2 font-semibold text-[var(--ag-text-secondary)]">
          审计历史 ({history.length})
        </div>
        <div className="space-y-1.5">
          {history.slice(0, 30).map((item) => {
            const expanded = Boolean(expandedIds[item.id]);
            return (
              <div
                key={item.id}
                className="rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-2"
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
                        ? `退出 ${item.exitCode}`
                        : '已执行'
                      : item.status === 'rejected'
                        ? '已拒绝'
                        : '已过期'}
                  </span>
                </div>
                <Collapsible open={expanded}>
                  <div className="mt-2 space-y-1 border-t border-[var(--ag-border)] pt-2 text-[11px]">
                    {item.decisionNote && (
                      <div className="text-[var(--ag-text-secondary)]">备注: {item.decisionNote}</div>
                    )}
                    {item.output !== null && (
                      <pre className="max-h-36 overflow-auto rounded border border-[var(--ag-border)] bg-[var(--ag-pre-bg)] p-2 font-mono text-[10px] text-[var(--ag-text)]">
                        {item.output || '(无输出)'}
                      </pre>
                    )}
                  </div>
                </Collapsible>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
