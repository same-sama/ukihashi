import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Check,
  FolderGit2,
  LoaderCircle,
  Plus,
  X,
} from 'lucide-react';
import type {
  Room,
  TaskItem,
  WorkspaceHandoffDraft,
  WorkspaceHandoffPreview,
} from '../../shared/types';
import { useT } from '../i18n';
import { creationMessages } from '../i18n/messages/creation';
import { ChessKingIcon } from './ChessKingIcon';

const STATUS_BADGE_KEY: Record<TaskItem['status'], keyof typeof creationMessages> = {
  todo: 'handoff.status.todo',
  queued: 'handoff.status.queued',
  in_progress: 'handoff.status.in_progress',
  review: 'handoff.status.review',
  blocked: 'handoff.status.blocked',
  done: 'handoff.status.done',
};

interface WorkspaceHandoffModalProps {
  room: Room;
  initialDraft?: WorkspaceHandoffDraft | null;
  onLoadPreview: (roomId: string) => Promise<WorkspaceHandoffPreview>;
  onContinue: (payload: {
    preview: WorkspaceHandoffPreview;
    draft: WorkspaceHandoffDraft;
  }) => void;
  onClose: () => void;
}

export const WorkspaceHandoffModal: React.FC<WorkspaceHandoffModalProps> = ({
  room,
  initialDraft = null,
  onLoadPreview,
  onContinue,
  onClose,
}) => {
  const { t } = useT(creationMessages);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<WorkspaceHandoffPreview | null>(null);

  const [summary, setSummary] = useState(initialDraft?.summary ?? '');
  const [nextSteps, setNextSteps] = useState<string[]>(initialDraft?.nextSteps ?? []);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>(initialDraft?.taskIds ?? []);
  const [copyScratchFiles, setCopyScratchFiles] = useState(
    initialDraft?.copyScratchFiles ?? true
  );
  const [markSourceTasksDone, setMarkSourceTasksDone] = useState(
    initialDraft?.markSourceTasksDone ?? false
  );
  const [includeContextTail, setIncludeContextTail] = useState(
    initialDraft?.includeContextTail ?? true
  );

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await onLoadPreview(room.id);
      setPreview(data);
      if (!initialDraft || initialDraft.sourceRoomId !== room.id) {
        setSummary(data.defaultSummary);
        setNextSteps(data.defaultNextSteps);
        setSelectedTaskIds(data.candidateTasks.map((t) => t.id));
        setCopyScratchFiles(!data.repoPath && data.scratchFileCount > 0);
        setMarkSourceTasksDone(false);
        setIncludeContextTail(true);
      }
    } catch (err) {
      setError((err as Error)?.message || t('handoff.errBuildFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleTask = (id: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview) return;
    const cleanedSteps = nextSteps.map((s) => s.trim()).filter(Boolean);
    onContinue({
      preview,
      draft: {
        sourceRoomId: room.id,
        summary: summary.trim() || preview.defaultSummary,
        nextSteps: cleanedSteps,
        taskIds: selectedTaskIds,
        copyScratchFiles: !preview.repoPath && preview.scratchFileCount > 0 && copyScratchFiles,
        markSourceTasksDone: selectedTaskIds.length > 0 && markSourceTasksDone,
        includeContextTail,
      },
    });
  };

  const sourceModeLabel =
    room.mode === 'coordinator' ? t('common.modeCoordinator') : t('common.modePeer');
  const suggestedNextLabel =
    room.mode === 'coordinator' ? t('common.modePeer') : t('common.modeCoordinator');
  const allTasksChecked =
    preview !== null &&
    preview.candidateTasks.length > 0 &&
    selectedTaskIds.length === preview.candidateTasks.length;

  return (
    <div
      className="ukihashi-modal fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleContinue}
        className="ukihashi-floating flex max-h-[88vh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-[var(--ag-border-strong)] text-[var(--ag-text)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--ag-border)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]">
              <ArrowRightLeft className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-[var(--ag-text)]">
                {t('handoff.title')}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ag-text-muted)]">
                <span className="truncate">{t('handoff.sourceRoom', { name: room.name })}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ag-text-secondary)]">
                  {room.mode === 'coordinator' && <ChessKingIcon className="h-2.5 w-2.5" />}
                  {sourceModeLabel}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[12px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-[var(--ag-text-muted)]">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              <span>{t('handoff.loading')}</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl bg-[var(--ag-subtle)] p-6 text-center">
              <AlertTriangle className="h-5 w-5 text-[var(--ag-text-muted)]" />
              <div className="text-[12px] text-[var(--ag-text-secondary)]">{error}</div>
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-lg bg-[var(--ag-elevated)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--ag-text)] ring-1 ring-[var(--ag-border)] transition hover:bg-[var(--ag-hover)]"
              >
                {t('common.retry')}
              </button>
            </div>
          ) : preview ? (
            <>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-[11px] text-[var(--ag-text-secondary)]">
                <span>
                  {t('handoff.introBefore')}
                  <strong className="font-medium text-[var(--ag-text)]">{suggestedNextLabel}</strong>
                  {t('handoff.introAfter')}
                </span>
                {preview.repoPath && (
                  <span
                    title={preview.repoPath}
                    className="inline-flex max-w-[140px] shrink-0 items-center gap-1 truncate rounded-md border border-[var(--ag-border)] px-1.5 py-0.5 text-[10px] text-[var(--ag-text-muted)]"
                  >
                    <FolderGit2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {preview.repoPath.split(/[\\/]/).filter(Boolean).pop() || preview.repoPath}
                    </span>
                  </span>
                )}
              </div>

              {/* Summary */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="handoff-summary"
                    className="font-medium text-[var(--ag-text-secondary)]"
                  >
                    {t('handoff.summaryLabel')}
                  </label>
                  <span className="text-[11px] text-[var(--ag-text-muted)]">
                    {t('handoff.summaryHint')}
                  </span>
                </div>
                <textarea
                  id="handoff-summary"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder={t('handoff.summaryPlaceholder')}
                  className="w-full resize-none rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2 text-[12px] leading-relaxed text-[var(--ag-text)] outline-none transition placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-border-strong)]"
                />
              </div>

              {/* Candidate tasks */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium text-[var(--ag-text-secondary)]">
                    {t('handoff.tasksHeading', {
                      selected: selectedTaskIds.length,
                      total: preview.candidateTasks.length,
                    })}
                  </span>
                  {preview.candidateTasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTaskIds(
                          allTasksChecked ? [] : preview.candidateTasks.map((t) => t.id)
                        )
                      }
                      className="text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                    >
                      {allTasksChecked ? t('handoff.clearSelection') : t('handoff.selectAll')}
                    </button>
                  )}
                </div>
                {preview.candidateTasks.length === 0 ? (
                  <div className="rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-3 py-2.5 text-[11px] text-[var(--ag-text-muted)]">
                    {t('handoff.noTasks')}
                  </div>
                ) : (
                  <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-1.5">
                    {preview.candidateTasks.map((task) => {
                      const checked = selectedTaskIds.includes(task.id);
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                            checked
                              ? 'bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-sm'
                              : 'text-[var(--ag-text-secondary)] hover:bg-[var(--ag-hover)]'
                          }`}
                        >
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition ${
                              checked
                                ? 'border-[var(--ag-primary-bg)] bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
                                : 'border-[var(--ag-border-strong)]'
                            }`}
                          >
                            {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[12px]">{task.title}</span>
                          <span className="shrink-0 rounded bg-[var(--ag-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--ag-text-muted)]">
                            {STATUS_BADGE_KEY[task.status]
                              ? t(STATUS_BADGE_KEY[task.status])
                              : task.status}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Next steps */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium text-[var(--ag-text-secondary)]">
                    {t('handoff.nextStepsLabel')}
                  </span>
                  {nextSteps.length < 8 && (
                    <button
                      type="button"
                      onClick={() => setNextSteps((prev) => [...prev, ''])}
                      className="inline-flex items-center gap-0.5 text-[11px] text-[var(--ag-text-muted)] transition hover:text-[var(--ag-text)]"
                    >
                      <Plus className="h-3 w-3" />
                      {t('handoff.addStep')}
                    </button>
                  )}
                </div>
                {nextSteps.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setNextSteps([''])}
                    className="w-full rounded-xl border border-dashed border-[var(--ag-border)] px-3 py-2 text-left text-[11px] text-[var(--ag-text-muted)] transition hover:border-[var(--ag-border-strong)] hover:text-[var(--ag-text-secondary)]"
                  >
                    {t('handoff.addStepEmpty')}
                  </button>
                ) : (
                  <div className="space-y-1.5">
                    {nextSteps.map((step, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className="w-4 shrink-0 text-center font-mono text-[10.5px] text-[var(--ag-text-muted)]">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={step}
                          onChange={(e) =>
                            setNextSteps((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          placeholder={t('handoff.stepPlaceholder')}
                          className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--ag-border)] bg-[var(--ag-canvas)] px-2.5 text-[12px] text-[var(--ag-text)] outline-none placeholder:text-[var(--ag-text-muted)] focus:border-[var(--ag-border-strong)]"
                        />
                        <button
                          type="button"
                          aria-label={t('handoff.removeStepAria')}
                          onClick={() =>
                            setNextSteps((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ag-text-muted)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Options */}
              <div className="space-y-2 rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] p-3 text-[11.5px] text-[var(--ag-text-secondary)]">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includeContextTail}
                      onChange={(e) => setIncludeContextTail(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--ag-primary-bg)]"
                    />
                    <span>{t('handoff.includeContext')}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ag-text-muted)]">
                    {t('handoff.charCount', { count: preview.charCount })}
                  </span>
                </label>

                {!preview.repoPath && preview.scratchFileCount > 0 && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={copyScratchFiles}
                      onChange={(e) => setCopyScratchFiles(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--ag-primary-bg)]"
                    />
                    <span>
                      {preview.scratchFileCount === 1
                        ? t('handoff.copyScratchOne')
                        : t('handoff.copyScratchMany', { count: preview.scratchFileCount })}
                    </span>
                  </label>
                )}

                {selectedTaskIds.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={markSourceTasksDone}
                      onChange={(e) => setMarkSourceTasksDone(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--ag-primary-bg)]"
                    />
                    <span>{t('handoff.markSourceDone')}</span>
                  </label>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--ag-border)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-[12px] font-medium text-[var(--ag-text-secondary)] transition hover:bg-[var(--ag-hover)] hover:text-[var(--ag-text)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={loading || !preview}
            className="ukihashi-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ag-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--ag-primary-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>{t('handoff.submitNext')}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
};
