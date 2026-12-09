import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Globe, LogOut, RefreshCw, Users, X } from 'lucide-react';
import type {
  AgentProfile,
  AgentRole,
  AgentStatus,
  DecisionGatePayload,
  DeliverablePayload,
  ExecutionPlanPayload,
  Message,
  Room,
  RoomStatus,
  SendShortcut,
  UkihashiEvent,
} from '../../shared/types';
import { DecisionGateCard, DeliverableCard, StepsPlanCard } from './DecisionGateCard';
import { MessageComposer } from './MessageComposer';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';
import { useStabilizedDisplayAgents } from '../utils/agent-status-stability';

const ROLE_KEY: Record<AgentRole, keyof typeof toolsMessages> = {
  lead: 'roleLead',
  worker: 'roleWorker',
  peer: 'rolePeer',
};

const AGENT_STATUS_KEY: Record<AgentStatus, keyof typeof toolsMessages> = {
  idle: 'agentStatusIdle',
  listening: 'agentStatusListening',
  thinking: 'agentStatusThinking',
  working: 'agentStatusWorking',
  waiting_approval: 'agentStatusWaitingApproval',
  error: 'agentStatusError',
  offline: 'agentStatusOffline',
};

const ROOM_STATUS_KEY: Record<RoomStatus, keyof typeof toolsMessages> = {
  active: 'roomStatusActive',
  paused: 'roomStatusPaused',
  stopped: 'roomStatusStopped',
};

export interface RemoteSession {
  baseUrl: string;
  token: string;
  authorName: string;
  rooms: Array<Room & { agents: AgentProfile[] }>;
  activeRoomId: string;
}

interface RemoteRoomViewProps {
  session: RemoteSession;
  sendShortcut?: SendShortcut;
  onSelectRoom: (roomId: string) => void;
  onDisconnect: () => void;
}

export const RemoteRoomView: React.FC<RemoteRoomViewProps> = ({
  session,
  sendShortcut,
  onSelectRoom,
  onDisconnect,
}) => {
  const { t, formatTime } = useT(toolsMessages);
  const [room, setRoom] = useState<Room | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const roomId = session.activeRoomId;
  const displayAgents = useStabilizedDisplayAgents(roomId, room?.status, agents);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[roomId] ?? '';
  const [reply, setReply] = useState<{ roomId: string; messageId: number } | null>(null);
  const replyTo = reply?.roomId === roomId ? reply.messageId : null;
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{ roomId: string; message: string } | null>(null);
  const sendInFlight = useRef(false);
  const liveRoom = useRef(roomId);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sseState, setSseState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);

  const loadSnapshot = async () => {
    try {
      const snap = await window.ukihashi.remoteSnapshot({
        baseUrl: session.baseUrl,
        token: session.token,
        roomId: session.activeRoomId,
      });
      if (liveRoom.current !== roomId) return;
      setRoom(snap.room);
      setAgents(snap.agents);
      setMessages(snap.messages);
      setSyncError(null);
    } catch (err) {
      if (liveRoom.current === roomId) setSyncError((err as Error).message);
    }
  };

  useEffect(() => {
    liveRoom.current = roomId;
    setSseState('connecting');
    void loadSnapshot();
    void window.ukihashi.remoteSubscribeStart({
      baseUrl: session.baseUrl,
      token: session.token,
      roomId,
    });

    const offEvent = window.ukihashi.onRemoteEvent((event: UkihashiEvent) => {
      if (liveRoom.current !== roomId) return;
      switch (event.type) {
        case 'message:created':
          if (event.roomId !== roomId) return;
          setMessages((prev) =>
            prev.some((m) => m.id === event.message.id) ? prev : [...prev, event.message]
          );
          break;
        case 'message:updated':
          if (event.roomId !== roomId) return;
          setMessages((prev) =>
            prev.some((m) => m.id === event.message.id)
              ? prev.map((m) => (m.id === event.message.id ? event.message : m))
              : [...prev, event.message]
          );
          break;
        case 'agent:status':
          if (event.roomId !== roomId) return;
          setAgents((prev) =>
            prev.map((a) => (a.id === event.agentId ? { ...a, status: event.status } : a))
          );
          break;
        case 'agents:updated':
          if (event.roomId !== roomId) return;
          setAgents(event.agents);
          break;
        case 'room:updated':
          if (event.room.id !== roomId) return;
          setRoom(event.room);
          break;
        default:
          break;
      }
    });

    const offState = window.ukihashi.onRemoteSseState((payload) => {
      if (payload.roomId !== roomId) return;
      if (payload.state === 'connected') {
        setSseState('connected');
        setSyncError(null);
        // Catch up any missed messages on reconnect
        void loadSnapshot();
      } else {
        setSseState('reconnecting');
        if (payload.error) setSyncError(payload.error);
      }
    });

    // Gentle 30s fallback resync only if SSE is not currently connected
    const safetyTimer = setInterval(() => {
      setSseState((curr) => {
        if (curr !== 'connected') void loadSnapshot();
        return curr;
      });
    }, 30_000);

    return () => {
      offEvent();
      offState();
      clearInterval(safetyTimer);
      void window.ukihashi.remoteSubscribeStop();
    };
  }, [session.baseUrl, session.token, roomId]);

  useEffect(() => {
    if (isNearBottom) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isNearBottom]);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sendInFlight.current) return;
    sendInFlight.current = true;
    setSending(true);
    setSendError(null);
    try {
      await window.ukihashi.remotePost({
        baseUrl: session.baseUrl,
        token: session.token,
        roomId: session.activeRoomId,
        author: session.authorName || t('remoteGuestAuthor'),
        body: text,
        replyTo,
      });
      setDrafts((current) => current[roomId] === draft ? { ...current, [roomId]: '' } : current);
      setReply((current) => current === reply ? null : current);
      if (liveRoom.current === roomId) {
        await loadSnapshot();
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    } catch (err) {
      setSendError({ roomId, message: (err as Error).message });
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--ag-canvas)] text-[var(--ag-text)]">
      {/* Remote Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] bg-[var(--ag-surface)] px-4 py-2 text-xs">
        <div className="flex items-center gap-2 text-[var(--ag-text-secondary)]">
          <span
            className={`h-2 w-2 rounded-full ${
              sseState === 'connected'
                ? 'bg-emerald-500'
                : 'animate-pulse bg-[var(--ag-text-muted)]'
            }`}
          />
          <Globe className="h-3.5 w-3.5 text-[var(--ag-text-secondary)]" />
          <span className="font-semibold text-[var(--ag-text)]">{t('remoteBannerTitle')}</span>
          <span className="text-[11px] text-[var(--ag-text-muted)]">
            {sseState === 'connected' ? t('remoteStatusLive') : t('remoteStatusReconnecting')}
          </span>
          <code className="rounded border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--ag-text)]">
            {session.baseUrl}
          </code>
          <span>{t('remoteAuthorLabel', { name: session.authorName })}</span>
          {syncError && <span className="text-red-500">({syncError})</span>}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={session.activeRoomId}
            onChange={(e) => onSelectRoom(e.target.value)}
            className="rounded-lg border border-[var(--ag-border)] bg-[var(--ag-elevated)] px-2 py-1 text-xs text-[var(--ag-text)]"
          >
            {session.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="rounded-lg border border-[var(--ag-border)] p-1.5 text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]"
            title={t('remoteRefreshNow')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onDisconnect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 px-2.5 py-1 font-medium text-red-500 hover:bg-red-500/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t('remoteDisconnect')}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Remote Room Members */}
        <aside className="w-[240px] shrink-0 overflow-y-auto border-r border-[var(--ag-border)] bg-[var(--ag-surface)] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ag-text-muted)]">
            <Users className="h-3.5 w-3.5" />
            {t('remoteRoomMembersCount', { count: displayAgents.length })}
          </div>
          <div className="space-y-2">
            {displayAgents.map((a) => {
              const roleKey = ROLE_KEY[a.role];
              const statusKey = AGENT_STATUS_KEY[a.status];
              return (
                <div
                  key={a.id}
                  className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--ag-text)]">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.color }} />
                      <span>{a.name}</span>
                    </div>
                    {a.isRemote && (
                      <span className="rounded border border-[var(--ag-border)] px-1.5 py-0.5 text-[10px] text-emerald-500">
                        {t('remoteBadge')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--ag-text-muted)]">
                    <span>{roleKey ? t(roleKey) : a.role}</span>
                    <span>{statusKey ? t(statusKey) : a.status}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {room && (
            <div className="mt-4 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-elevated)] p-2.5 text-[11px] text-[var(--ag-text-secondary)]">
              <div>
                {t('remoteRoomMode', {
                  mode: room.mode === 'coordinator' ? t('modeCoordinator') : t('modePeer'),
                })}
              </div>
              <div className="mt-1">
                {t('remoteRoomStatus', {
                  status: ROOM_STATUS_KEY[room.status]
                    ? t(ROOM_STATUS_KEY[room.status])
                    : room.status,
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Remote Chat Timeline + Composer */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={() => {
              const el = scrollRef.current;
              if (!el) return;
              setIsNearBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
            }}
            className="flex-1 space-y-3 overflow-y-auto px-5 py-4"
          >
            <div className="mx-auto flex w-full max-w-3xl flex-col space-y-3">
              {messages.map((msg) => (
                <article
                  key={msg.id}
                  className="rounded-2xl border border-[var(--ag-border)] bg-[var(--ag-surface)] p-4"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--ag-text)]">{msg.author}</span>
                      <span className="font-mono text-[11px] text-[var(--ag-text-muted)]">#{msg.id}</span>
                      <span className="text-[11px] text-[var(--ag-text-muted)]">
                        {formatTime(msg.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReply({ roomId, messageId: msg.id });
                        textareaRef.current?.focus({ preventScroll: true });
                      }}
                      className="text-[var(--ag-text-muted)] hover:text-[var(--ag-text)]"
                    >
                      {t('reply')}
                    </button>
                  </div>
                  <div className="mt-2 text-sm">
                    {msg.metadata?.executionPlan ? (
                      <StepsPlanCard plan={msg.metadata.executionPlan as ExecutionPlanPayload} />
                    ) : msg.metadata?.decisionGate ? (
                      <DecisionGateCard gate={msg.metadata.decisionGate as DecisionGatePayload} />
                    ) : msg.metadata?.deliverable ? (
                      <DeliverableCard deliverable={msg.metadata.deliverable as DeliverablePayload} />
                    ) : (
                      <div className="prose-ukihashi">
                        <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>
                          {msg.body}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                </article>
              ))}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className="shrink-0 px-4 pb-3 pt-1.5">
            <div className="mx-auto w-full max-w-3xl">
              {sendError?.roomId === roomId && (
                <div role="alert" className="mb-1.5 flex items-center justify-between gap-2 rounded-md border border-red-500/30 px-2.5 py-1 text-xs text-red-500">
                  <span>{t('remoteSendFailed', { message: sendError.message })}</span>
                  <button
                    type="button"
                    aria-label={t('remoteDismissSendErrorAria')}
                    onClick={() => setSendError(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <MessageComposer
                key={roomId}
                inputRef={textareaRef}
                agents={room?.id === roomId ? agents : []}
                draft={draft}
                onDraftChange={(value) => setDrafts((current) => ({ ...current, [roomId]: value }))}
                onSend={() => void handleSend()}
                sendShortcut={sendShortcut}
                sending={sending}
                disabled={room?.id !== roomId}
                placeholder={
                  replyTo === null ? t('remoteMessagePlaceholder') : t('remoteReplyPlaceholder')
                }
                replyLabel={replyTo === null ? undefined : t('remoteReplyLabel', { id: replyTo })}
                onCancelReply={replyTo === null ? undefined : () => setReply(null)}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
