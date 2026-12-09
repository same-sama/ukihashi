import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  FileCode2,
  PackageCheck,
  Square,
} from 'lucide-react';
import type { AgentActivitySnapshot, AgentProfile } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { formatDurationCompact, type DelegationGroup } from '../utils/timeline';
import { AgentAvatar } from './AgentAvatar';
import {
  Collapsible,
  LiveElapsedTimer,
  LiveEqualizer,
  OrbitalSpinner,
  ThinkingDots,
} from './MotionPrimitives';

interface DelegationRunCardProps {
  group: DelegationGroup;
  agents: AgentProfile[];
  resolvedDark?: boolean;
  onOpenSubsession: (groupId: string, workerName: string | null) => void;
}

export const DelegationRunCard: React.FC<DelegationRunCardProps> = ({
  group,
  agents,
  resolvedDark = false,
  onOpenSubsession,
}) => {
  const { t } = useT(chatMessages);
  const [expanded, setExpanded] = useState(group.workerSummaries.length <= 3);
  const agentByName = new Map(agents.map((a) => [a.name.trim().toLowerCase(), a]));
  const duration = formatDurationCompact(group.startedAt, group.endedAt);
  const hasAnyError = group.workerSummaries.some((w) => w.hasError);
  const totalFiles = new Set(group.workerSummaries.flatMap((w) => w.filesModified)).size;
  const isSingle = group.workerSummaries.length === 1;

  // Ultra-compact single-worker delegation row (Orca / Alma sub-agent step feel)
  if (isSingle) {
    const worker = group.workerSummaries[0];
    const profile = agentByName.get(worker.agentName.trim().toLowerCase());
    return (
      <button
        type="button"
        onClick={() => onOpenSubsession(group.id, worker.agentName)}
        className="group/dlg flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-left transition hover:border-[var(--ag-border-strong)] hover:bg-[var(--ag-hover)]"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AgentAvatar
            name={worker.agentName}
            provider={profile?.provider}
            command={profile?.command}
            color={profile?.color}
            size={20}
            dark={resolvedDark}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="truncate font-medium text-[var(--ag-text)]">
                {worker.agentName}
              </span>
              {worker.hasError ? (
                <AlertCircle className="h-3 w-3 shrink-0 text-red-500" />
              ) : worker.deliverableCount > 0 ? (
                <PackageCheck className="h-3 w-3 shrink-0 text-emerald-500" />
              ) : worker.messageCount > 0 ? (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500/80" />
              ) : null}
              <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
                {t(
                  group.totalAgentMessages === 1
                    ? 'delegationRecordCountSingle'
                    : 'delegationRecordCountPlural',
                  { count: group.totalAgentMessages }
                )}
                {duration ? ` · ${duration}` : ''}
              </span>
              {totalFiles > 0 && (
                <span className="hidden shrink-0 items-center gap-0.5 font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)] sm:inline-flex">
                  · <FileCode2 className="h-2.5 w-2.5" />
                  {totalFiles}
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate text-[11.5px] text-[var(--ag-text-secondary)]">
              {worker.latestSnippet}
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-[var(--ag-text-muted)] transition group-hover/dlg:text-[var(--ag-text)]">
          <span className="hidden sm:inline">{t('commonDetails')}</span>
          <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover/dlg:translate-x-0.5" />
        </span>
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-2">
      {/* Compact Group Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronRight
            className={`h-3 w-3 shrink-0 text-[var(--ag-text-muted)] transition-transform duration-150 ${
              expanded ? 'rotate-90' : ''
            }`}
          />
          <div className="flex shrink-0 items-center -space-x-1.5">
            {group.workerSummaries.slice(0, 4).map((w) => {
              const profile = agentByName.get(w.agentName.trim().toLowerCase());
              return (
                <span
                  key={w.agentName}
                  className="inline-flex rounded-full ring-[1.5px] ring-[var(--ag-canvas)]"
                >
                  <AgentAvatar
                    name={w.agentName}
                    provider={profile?.provider}
                    command={profile?.command}
                    color={profile?.color}
                    size={16}
                    dark={resolvedDark}
                  />
                </span>
              );
            })}
          </div>
          <span className="truncate text-xs font-medium text-[var(--ag-text)]">
            {t('delegationMembersCollab', { count: group.workerSummaries.length })}
          </span>
          {hasAnyError ? (
            <AlertCircle className="h-3 w-3 shrink-0 text-red-500" />
          ) : group.hasDeliverable ? (
            <PackageCheck className="h-3 w-3 shrink-0 text-emerald-500" />
          ) : (
            <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500/80" />
          )}
          <span className="truncate font-mono text-[10.5px] tabular-nums text-[var(--ag-text-muted)]">
            {t(group.totalAgentMessages === 1 ? 'countShortSingle' : 'countShortPlural', {
              count: group.totalAgentMessages,
            })}
            {duration ? ` · ${duration}` : ''}
            {totalFiles > 0
              ? ` · ${t(totalFiles === 1 ? 'fileCountShortSingle' : 'fileCountShortPlural', {
                  count: totalFiles,
                })}`
              : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenSubsession(group.id, null)}
          className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
        >
          {t('delegationFullLog')}
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* Per-Worker Clickable Sub-Session Rows */}
      <Collapsible open={expanded}>
        <div className="mt-1.5 space-y-0.5 pl-4">
          {group.workerSummaries.map((worker) => {
            const profile = agentByName.get(worker.agentName.trim().toLowerCase());
            return (
              <button
                key={worker.agentName}
                type="button"
                onClick={() => onOpenSubsession(group.id, worker.agentName)}
                className="group/row flex h-7 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition hover:bg-[var(--ag-hover)]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <AgentAvatar
                    name={worker.agentName}
                    provider={profile?.provider}
                    command={profile?.command}
                    color={profile?.color}
                    size={16}
                    dark={resolvedDark}
                  />
                  <span className="shrink-0 font-medium text-[var(--ag-text)]">
                    {worker.agentName}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--ag-text-secondary)]">
                    {worker.latestSnippet}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ag-text-muted)]">
                  {worker.filesModified.length > 0 && (
                    <span className="hidden items-center gap-0.5 sm:inline-flex">
                      <FileCode2 className="h-2.5 w-2.5" />
                      {worker.filesModified.length}
                    </span>
                  )}
                  {worker.messageCount > 0 && (
                    <span>
                      {t(worker.messageCount === 1 ? 'countShortSingle' : 'countShortPlural', {
                        count: worker.messageCount,
                      })}
                    </span>
                  )}
                  {worker.hasError && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
                  {!worker.hasError && worker.deliverableCount > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  )}
                  <ChevronRight className="h-3 w-3 opacity-50 transition group-hover/row:translate-x-0.5 group-hover/row:opacity-100" />
                </div>
              </button>
            );
          })}
        </div>
      </Collapsible>
    </div>
  );
};

interface LiveWorkerRun {
  agent: AgentProfile;
  streamText?: string;
  activity?: AgentActivitySnapshot;
}

interface LiveDelegationCardProps {
  runs: LiveWorkerRun[];
  resolvedDark?: boolean;
  onOpenWorkerLive: (agentName: string) => void;
  onStopAgent?: (agentId: string) => void;
}

function tailLine(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const last = lines[lines.length - 1] ?? '';
  return last.length > 72 ? `${last.slice(0, 71)}…` : last;
}

export const LiveDelegationCard: React.FC<LiveDelegationCardProps> = ({
  runs,
  resolvedDark = false,
  onOpenWorkerLive,
  onStopAgent,
}) => {
  const { t } = useT(chatMessages);
  if (runs.length === 0) return null;

  return (
    <div className="ukihashi-msg-in ukihashi-live-sheen ukihashi-live-card rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 py-2">
      <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[11px] text-[var(--ag-text-secondary)]">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <OrbitalSpinner className="h-3 w-3 text-[var(--ag-accent)]" />
          <span className="ukihashi-shimmer-text">
            {runs.length === 1
              ? t('liveWorkerRunning', { name: runs[0].agent.name })
              : t('liveWorkersParallel', { count: runs.length })}
          </span>
        </span>
        <span className="text-[10.5px] text-[var(--ag-text-muted)]">
          {t('liveClickToViewSubsession')}
        </span>
      </div>

      <div className="space-y-0.5">
        {runs.map(({ agent, streamText, activity }) => {
          const preview = streamText ? tailLine(streamText) : '';
          const statusLabel = preview
            ? preview
            : activity?.toolName
              ? t('liveCallingToolShort', { tool: activity.toolName })
              : agent.status === 'thinking'
                ? t('statusThinking')
                : t('statusWorking');

          return (
            <div
              key={agent.id}
              className="group/live flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition hover:bg-[var(--ag-hover)]"
            >
              <button
                type="button"
                onClick={() => onOpenWorkerLive(agent.name)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <AgentAvatar
                  name={agent.name}
                  provider={agent.provider}
                  command={agent.command}
                  color={agent.color}
                  size={18}
                  dark={resolvedDark}
                  status="working"
                  ringClass="ring-[var(--ag-canvas)]"
                />
                <span className="shrink-0 font-medium text-[var(--ag-text)]">{agent.name}</span>
                {streamText ? (
                  <LiveEqualizer className="shrink-0 text-[var(--ag-accent)]" />
                ) : (
                  <ThinkingDots className="shrink-0 text-[var(--ag-accent)]" />
                )}
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--ag-text-secondary)]">
                  {statusLabel}
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <LiveElapsedTimer
                  since={activity?.updatedAt}
                  className="text-[10px] text-[var(--ag-text-muted)]"
                />
                {agent.provider !== 'mcp_external' && onStopAgent && (
                  <button
                    type="button"
                    onClick={() => onStopAgent(agent.id)}
                    title={t('stopAgentTitle', { name: agent.name })}
                    className="ukihashi-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenWorkerLive(agent.name)}
                  aria-label={t('viewAgentLiveOutputAria', { name: agent.name })}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ag-text-muted)] transition group-hover/live:text-[var(--ag-text)]"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
