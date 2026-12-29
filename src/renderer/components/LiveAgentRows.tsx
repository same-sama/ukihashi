import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, Square } from 'lucide-react';
import type { AgentActivitySnapshot, AgentProfile } from '../../shared/types';
import { useT } from '../i18n';
import { chatMessages } from '../i18n/messages/chat';
import { AgentAvatar } from './AgentAvatar';
import { LiveElapsedTimer } from './MotionPrimitives';

import { runsMessages } from '../i18n/messages/runs';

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
  const [expanded, setExpanded] = useState<string | null>(null);
  if (!agents.length) return null;
  const activity = new Map(agentActivities.map(a => [a.agentId, a]));
  // Keep controls in roster order, independent of token arrival and output length.
  const detail = agents.length === 1 ? agents[0] : agents.find(a => a.id === expanded);
  const text = detail && streamingByAgent[detail.id]?.text;
  return (
    <div className="min-w-0">
      {agents.map(agent => {
        const act = activity.get(agent.id);
        const stream = streamingByAgent[agent.id];
        const busy = stream || agent.status === 'working' || agent.status === 'thinking';
        const stop = t('stopAgentTitle', { name: agent.name });
        const status = !busy ? run(agent.status === 'error' ? 'statusError'
          : agent.status === 'waiting_approval' ? 'statusPendingApproval'
          : agent.status === 'offline' ? 'statusDisconnected'
          : agent.status === 'listening' ? 'statusListening' : 'statusIdle') : stream ? t('statusStreaming') : act?.phase === 'tool_use' && act.toolName
          ? t('statusCallingTool', { tool: act.toolName })
          : agent.status === 'thinking' ? t('statusThinking') : t('statusWorking');
        return (
          <div key={agent.id} data-live-agent={agent.id} className="flex h-9 min-w-0 items-center gap-2 text-xs text-[var(--ag-text-muted)]">
            <AgentAvatar name={agent.name} provider={agent.provider} command={agent.command} color={agent.color}
              size={20} dark={resolvedDark} status={busy ? 'working' : 'none'} ringClass="ring-[var(--ag-canvas)]" />
            <span title={agent.name} className="max-w-[40%] truncate text-[13px] font-medium text-[var(--ag-text)]">{agent.name}</span>
            {stream && agents.length > 1 ? (
              <button type="button" aria-expanded={detail === agent} aria-label={agent.name + ' · ' + status}
                onClick={() => setExpanded(detail === agent ? null : agent.id)}
                className="flex h-7 min-w-0 flex-1 items-center rounded hover:bg-[var(--ag-hover)]">
                <ChevronRight className={`h-3 w-3 shrink-0 ${detail === agent ? 'rotate-90' : ''}`} />
                <span className="truncate">{stream.text.slice(-120) || status}</span>
              </button>
            ) : <span title={status} className="min-w-0 flex-1 truncate">{status}</span>}
            {busy && <LiveElapsedTimer since={act?.updatedAt} className="shrink-0 text-[10.5px]" />}
            {busy && agent.provider !== 'mcp_external' && onStopAgent && (
              <button type="button" data-stop-agent="" title={stop} aria-label={stop} onClick={() => onStopAgent(agent.id)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-[var(--ag-hover)] hover:text-red-500">
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            )}
          </div>
        );
      })}
      {text && <pre className="whitespace-pre-wrap break-words font-sans text-sm text-[var(--ag-text)]">{text}</pre>}
    </div>
  );
}
