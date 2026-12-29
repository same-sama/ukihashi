import { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Square } from 'lucide-react';
import type { AgentActivitySnapshot, AgentProfile } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { runsMessages } from '../i18n/messages/runs';
import { AgentAvatar } from './AgentAvatar';
import { Collapsible, LiveElapsedTimer } from './MotionPrimitives';
import { OneLightDot } from './TahoePrimitives';

type LifecyclePhase = 'inputting' | 'running' | 'waiting_approval' | 'done' | 'failed';

function resolveLifecyclePhase(
  agent: AgentProfile,
  hasStream: boolean,
  act?: AgentActivitySnapshot
): LifecyclePhase {
  if (agent.status === 'error') return 'failed';
  if (
    agent.status === 'waiting_approval' ||
    act?.phase === 'waiting_permission' ||
    act?.phase === 'waiting_user_input'
  ) {
    return 'waiting_approval';
  }
  if (act?.phase === 'tool_use') return 'running';
  if (hasStream || agent.status === 'thinking' || act?.phase === 'thinking') {
    return hasStream ? 'running' : 'inputting';
  }
  if (agent.status === 'working') return 'running';
  return 'done';
}

// A completed peer retains its slot until the concurrent batch drains.
// Late joiners append so a stop button never changes its target mid-click.
export function useConcurrentRows(agents: AgentProfile[], live: AgentProfile[], scope: string) {
  const previous = useRef({ scope, ids: [] as string[] });
  const ids = previous.current.scope === scope && live.length
    ? previous.current.ids.filter(id => agents.some(a => a.id === id)) : [];
  for (const a of live) if (!ids.includes(a.id)) ids.push(a.id);
  useLayoutEffect(() => { previous.current = { scope, ids }; });
  return ids.length > 1 ? ids.map(id => agents.find(a => a.id === id)!) : [];
}

export function LiveAgentRows({ agents, streamingByAgent, agentActivities, resolvedDark, onStopAgent }: {
  agents: AgentProfile[];
  streamingByAgent: Record<string, { agentName: string; text: string }>;
  agentActivities: AgentActivitySnapshot[];
  resolvedDark: boolean;
  onStopAgent?: (id: string) => void;
}) {
  const { t } = useT(chatMessages);
  const { t: run } = useT(runsMessages);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});

  if (!agents.length) return null;

  const activity = new Map(agentActivities.map(a => [a.agentId, a]));
  const isSingle = agents.length === 1;

  // Enforce strict One Light: only one busy row illuminates OneLightDot at a time.
  const isBusyAgent = (agent: AgentProfile) =>
    Boolean(streamingByAgent[agent.id] || agent.status === 'working' || agent.status === 'thinking');
  const activeLightAgentId =
    agents.find(a => isBusyAgent(a) && expandedMap[a.id])?.id ??
    agents.find(a => isBusyAgent(a))?.id ??
    null;

  const toggleExpand = (agentId: string, currentlyExpanded: boolean) => {
    setExpandedMap(prev => ({ ...prev, [agentId]: !currentlyExpanded }));
  };

  return (
    <div className="min-w-0 space-y-1">
      {agents.map(agent => {
        const act = activity.get(agent.id);
        const stream = streamingByAgent[agent.id];
        const streamText = stream?.text ?? '';
        const busy = isBusyAgent(agent);
        const stop = t('stopAgentTitle', { name: agent.name });
        const phase = resolveLifecyclePhase(agent, Boolean(stream), act);
        const isOneLight = busy && agent.id === activeLightAgentId;

        const isExpanded =
          agent.id in expandedMap
            ? Boolean(expandedMap[agent.id])
            : isSingle && Boolean(streamText);

        const status = !busy
          ? run(
              agent.status === 'error'
                ? 'statusError'
                : agent.status === 'waiting_approval'
                  ? 'statusPendingApproval'
                  : agent.status === 'offline'
                    ? 'statusDisconnected'
                    : agent.status === 'listening'
                      ? 'statusListening'
                      : 'statusIdle'
            )
          : act?.phase === 'tool_use' && act.toolName
            ? t('statusCallingTool', { tool: act.toolName })
            : stream
              ? t('statusStreaming')
              : agent.status === 'thinking'
                ? t('statusThinking')
                : t('statusWorking');

        const lifecycleLabel =
          phase === 'inputting'
            ? t('liveLifecycleInputting')
            : phase === 'running'
              ? act?.phase === 'tool_use' && act.toolName
                ? act.toolName
                : t('liveLifecycleRunning')
              : phase === 'waiting_approval'
                ? t('liveLifecycleWaitingApproval')
                : phase === 'failed'
                  ? t('liveLifecycleFailed')
                  : t('liveLifecycleDone');

        const lifecycleTone =
          phase === 'failed'
            ? 'bg-red-500/10 text-red-500'
            : phase === 'done'
              ? 'bg-[var(--ag-subtle)] text-emerald-600 dark:text-emerald-400'
              : phase === 'waiting_approval'
                ? 'bg-[var(--ag-active)] text-[var(--ag-text)]'
                : 'bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]';

        return (
          <div key={agent.id} data-live-agent={agent.id} className="min-w-0">
            <div className="flex h-9 min-w-0 items-center gap-2 text-xs text-[var(--ag-text-muted)]">
              {/* Quiet avatar state: activity light is handled strictly by OneLightDot */}
              <AgentAvatar
                name={agent.name}
                provider={agent.provider}
                command={agent.command}
                color={agent.color}
                size={20}
                dark={resolvedDark}
                status="none"
                ringClass="ring-[var(--ag-canvas)]"
              />
              <span
                title={agent.name}
                className="max-w-[36%] truncate text-[13px] font-medium text-[var(--ag-text)]"
              >
                {agent.name}
              </span>

              <span
                data-lifecycle={phase}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium leading-none tabular-nums ${lifecycleTone}`}
              >
                {isOneLight ? (
                  <OneLightDot />
                ) : busy ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--ag-text-muted)]/60" />
                ) : phase === 'done' ? (
                  <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                ) : null}
                <span className="max-w-[110px] truncate">{lifecycleLabel}</span>
              </span>

              {streamText ? (
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-label={t(isExpanded ? 'liveOutputCollapseAria' : 'liveOutputExpandAria', {
                    name: agent.name,
                  })}
                  onClick={() => toggleExpand(agent.id, isExpanded)}
                  className="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 text-left transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                >
                  <ChevronRight
                    className={`h-3 w-3 shrink-0 transition-transform duration-100 ${
                      isExpanded ? 'rotate-90' : ''
                    }`}
                  />
                  <span className="truncate">{streamText.slice(-120) || status}</span>
                </button>
              ) : (
                <span title={status} className="min-w-0 flex-1 truncate">
                  {status}
                </span>
              )}

              {busy && <LiveElapsedTimer since={act?.updatedAt} className="shrink-0 text-[10.5px]" />}
              {busy && agent.provider !== 'mcp_external' && onStopAgent && (
                <button
                  type="button"
                  data-stop-agent=""
                  title={stop}
                  aria-label={stop}
                  onClick={() => onStopAgent(agent.id)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition hover:bg-[var(--ag-hover)] hover:text-red-500"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              )}
            </div>

            {streamText && (
              <Collapsible open={isExpanded}>
                <div className="mb-1.5 ml-7 max-h-56 overflow-y-auto overscroll-contain rounded-xl bg-[var(--ag-subtle)] px-3 py-2">
                  <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-[var(--ag-text)]">
                    {streamText}
                  </pre>
                </div>
              </Collapsible>
            )}
          </div>
        );
      })}
    </div>
  );
}
