import { confirmAction } from '../utils/confirm';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CircleCheck } from 'lucide-react';
import type { RoomSnapshot, TaskItem } from '../../shared/types';
import { useT } from '../i18n';
import { workspaceMessages } from '../i18n/messages/workspace';
import { tasksMessages } from '../i18n/messages/tasks';
import { reviewTree, taskCodes, taskMessages } from '../utils/workspace';
import { DiffReviewPane } from './DiffReviewModal';
import { StableLabel } from './StableLabel';
import { TahoeButton } from './TahoePrimitives';
import './Workspace.css';

export const WorkspaceActions = React.createContext<{
  tasks: TaskItem[];
  codes: Map<string, string>;
  open: (task: TaskItem) => void;
} | null>(null);

export function TaskReview({
  snapshot,
  task,
  onClose,
}: {
  snapshot: RoomSnapshot;
  task: TaskItem;
  onClose: () => void;
}) {
  const { t, formatTime } = useT(workspaceMessages);
  const { t: st } = useT(tasksMessages);
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const codes = useMemo(() => taskCodes(snapshot.tasks), [snapshot.tasks]);
  const taskCode = codes.get(task.id);
  const tree = reviewTree(task, snapshot.worktrees);
  const agent = snapshot.agents.find((a) => a.id === task.assignedAgentId);
  const linked = useMemo(() => taskMessages(task, snapshot.messages), [task, snapshot.messages]);
  const report = linked.filter((m) => m.authorType === 'agent' && m.metadata.deliverable).at(-1);
  const verification = (report?.metadata.deliverable as { verification?: unknown })?.verification;

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  async function decide(status: 'todo' | 'done') {
    if (busy || dirty) return;
    setBusy(true);
    try {
      await window.ukihashi.updateTask(task.roomId, task.id, { status });
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  const close = async () => {
    if (!busy && (!dirty || (await confirmAction(t('discard'))))) onClose();
  };

  const events = useMemo(
    () =>
      [
        { at: task.createdAt, body: t('created') },
        ...linked.map((m) => ({
          at: m.createdAt,
          body:
            m.authorType === 'user' &&
            typeof m.metadata.targetAgentName === 'string' &&
            m.metadata.dispatchedTaskId === task.id
              ? `${t('dispatch')} · ${m.metadata.targetAgentName}`
              : `${m.author} · ${m.body}`,
        })),
        { at: task.updatedAt, body: st('statusReview') },
      ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    [task.createdAt, task.updatedAt, task.id, linked, t, st]
  );

  const timeline = (
    <div
      className={
        tree
          ? 'border-t border-[var(--ag-border)] p-4 text-[13px] leading-5'
          : 'mx-auto w-full max-w-3xl overflow-y-auto p-6 text-[13px] leading-5'
      }
    >
      {!tree && (
        <p className="mb-4 rounded-lg bg-[var(--ag-subtle)] px-3 py-2 text-xs text-[var(--ag-text-secondary)]">
          {t('noTree')}
        </p>
      )}
      {task.description && (
        <p className="mb-5 whitespace-pre-wrap break-words text-[13px] text-[var(--ag-text)]">
          {task.description}
        </p>
      )}
      <h3 className="mb-1.5 text-xs font-semibold text-[var(--ag-text)]">{t('evidence')}</h3>
      <p className="mb-6 whitespace-pre-wrap break-words text-[13px] text-[var(--ag-text-secondary)]">
        {(typeof verification === 'string' && verification.trim()) || t('none')}
      </p>
      <h3 className="mb-3 text-xs font-semibold text-[var(--ag-text)]">{t('timeline')}</h3>
      <ol className="ml-2 border-l border-[var(--ag-border-strong)]">
        {events.map((event, index) => (
          <li key={index} className="relative pb-4 pl-4 last:pb-0">
            <CircleCheck
              size={14}
              aria-hidden="true"
              className="absolute -left-[7px] top-0.5 bg-[var(--ag-floating)] text-[var(--ag-text-muted)]"
            />
            <time className="block text-[11px] tabular-nums text-[var(--ag-text-muted)]">
              {formatTime(event.at, { hour: '2-digit', minute: '2-digit' })}
            </time>
            <p className="whitespace-pre-wrap break-words text-[13px] text-[var(--ag-text)]">
              {event.body}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <dialog
      ref={ref}
      className="task-review ukihashi-floating ukihashi-popover rounded-2xl"
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
    >
      <header className="flex items-center gap-2.5 border-b border-[var(--ag-border)] px-4 py-3">
        <TahoeButton
          variant="ghost"
          size="icon-compact"
          aria-label={t('close')}
          disabled={busy}
          onClick={() => void close()}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </TahoeButton>
        <h2
          id="review-title"
          className="flex min-w-0 items-center gap-2 truncate text-[13px] font-semibold leading-5 text-[var(--ag-text)]"
        >
          {taskCode && (
            <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-[var(--ag-text-muted)]">
              {taskCode}
            </span>
          )}
          <span className="truncate">{task.title}</span>
        </h2>
        <span className="shrink-0 rounded-full bg-[var(--ag-warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--ag-warning-text)]">
          {st('statusReview')}
        </span>
        <span className="ml-auto truncate text-xs text-[var(--ag-text-secondary)]">
          {agent?.name ?? t('unbound')}
        </span>
      </header>
      <div className="flex min-h-0 flex-1 bg-[var(--ag-canvas)]">
        {tree && (
          <div className="review-diff min-w-0 flex-1">
            <DiffReviewPane
              key={tree.id}
              embedded
              roomId={task.roomId}
              agentId={tree.agentId}
              targetId={tree.id}
              agentName={tree.agentName}
              agentColor={tree.agentColor}
              onClose={onClose}
              reviewDetails={timeline}
              onNotesChange={setDirty}
              onLoadState={setLoading}
              onSendFeedback={async (body) => {
                await window.ukihashi.postMessage({ roomId: task.roomId, body });
                setSent(true);
              }}
            />
          </div>
        )}
        {!tree && timeline}
      </div>
      <footer className="flex items-center gap-2 border-t border-[var(--ag-border)] px-4 py-3 text-xs">
        <span
          role="status"
          className={`mr-auto truncate text-xs ${
            error
              ? 'text-[var(--ag-danger-text)]'
              : sent
                ? 'text-[var(--ag-success-text)]'
                : 'text-[var(--ag-text-secondary)]'
          }`}
        >
          {error || (dirty ? t('notes') : sent ? t('sent') : '')}
        </span>
        <TahoeButton
          variant="ghost"
          size="compact"
          disabled={busy || dirty}
          onClick={() => void decide('todo')}
        >
          {t('back')}
        </TahoeButton>
        <TahoeButton
          variant="primary"
          size="compact"
          loading={busy}
          disabled={dirty || (!!tree && loading)}
          onClick={() => void decide('done')}
        >
          <StableLabel labels={[t('accept')]} index={0} />
        </TahoeButton>
      </footer>
    </dialog>
  );
}
