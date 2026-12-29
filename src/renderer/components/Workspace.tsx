import { confirmAction } from '../utils/confirm';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleCheck } from 'lucide-react';
import type { RoomSnapshot, TaskItem } from '../../shared/types';
import { useT } from '../i18n';
import { workspaceMessages } from '../i18n/messages/workspace';
import { tasksMessages } from '../i18n/messages/tasks';
import { reviewTree, taskCodes, taskMessages } from '../utils/workspace';
import { DiffReviewPane } from './DiffReviewModal';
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
  const tree = reviewTree(task, snapshot.worktrees);
  const agent = snapshot.agents.find((a) => a.id === task.assignedAgentId);
  const linked = taskMessages(task, snapshot.messages);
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
    if (!busy && (!dirty || await confirmAction(t('discard')))) onClose();
  };
  const events = [
    { at: task.createdAt, body: t('created') },
    ...linked.map((m) => ({
      at: m.createdAt,
      body:
        m.authorType === 'user' &&
        typeof m.metadata.targetAgentName === 'string' &&
        m.metadata.dispatchedTaskId === task.id
          ? t('dispatch') + ' · ' + m.metadata.targetAgentName
          : m.author + ' · ' + m.body,
    })),
    { at: task.updatedAt, body: st('statusReview') },
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const timeline = (
    <div
      className={
        tree
          ? 'border-t border-[var(--ag-border)] p-4 text-sm'
          : 'mx-auto w-full max-w-3xl overflow-y-auto p-6 text-sm'
      }
    >
      {!tree && <p className="mb-5 rounded-lg bg-[var(--ag-hover)] p-3">{t('noTree')}</p>}
      {task.description && <p className="mb-5 whitespace-pre-wrap break-words">{task.description}</p>}
      <h3 className="mb-2 font-semibold">{t('evidence')}</h3>
      <p className="mb-6 whitespace-pre-wrap break-words text-[var(--ag-text-secondary)]">
        {(typeof verification === 'string' && verification.trim()) || t('none')}
      </p>
      <h3 className="mb-3 font-semibold">{t('timeline')}</h3>
      <ol className="ml-2 border-l border-[var(--ag-border-strong)]">
        {events.map((event, index) => (
          <li key={index} className="relative pb-5 pl-4">
            <CircleCheck
              size={14}
              className="absolute -left-[7px] top-1 bg-[var(--ag-canvas)] text-[var(--ag-text-secondary)]"
            />
            <time className="text-xs text-[var(--ag-text-secondary)]">
              {formatTime(event.at, { hour: '2-digit', minute: '2-digit' })}
            </time>
            <p className="whitespace-pre-wrap break-words">{event.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <dialog
      ref={ref}
      className="task-review"
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
    >
      <header className="flex items-center gap-3 border-b border-[var(--ag-border)] px-5 py-4">
        <button aria-label={t('close')} disabled={busy} onClick={close}>
          <ArrowLeft size={20} />
        </button>
        <h2 id="review-title" className="truncate text-lg font-semibold">
          {taskCodes(snapshot.tasks).get(task.id)}　{task.title}
        </h2>
        <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-400">
          {st('statusReview')}
        </span>
        <span className="ml-auto truncate text-sm">{agent?.name ?? t('unbound')}</span>
      </header>
      <div className="flex min-h-0 flex-1">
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
      <footer className="flex items-center gap-3 border-t border-[var(--ag-border)] px-5 py-3 text-sm">
        <span role="status" className="mr-auto truncate">
          {error || (dirty ? t('notes') : sent ? t('sent') : '')}
        </span>
        <button
          disabled={busy || dirty}
          className="shrink-0 rounded-lg border border-[var(--ag-border-strong)] px-4 py-2 disabled:opacity-40"
          onClick={() => void decide('todo')}
        >
          {t('back')}
        </button>
        <button
          disabled={busy || dirty || (!!tree && loading)}
          className="shrink-0 rounded-lg bg-[var(--ag-primary-bg)] px-4 py-2 font-medium text-[var(--ag-primary-text)] disabled:opacity-40"
          onClick={() => void decide('done')}
        >
          {t('accept')}
        </button>
      </footer>
    </dialog>
  );
}
