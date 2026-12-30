import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Diff, Undo2, X } from 'lucide-react';
import type { Message, TurnFile, TurnSummary } from '../../shared/types';
import { turnChangeMessages as labels } from '../i18n/messages/turnChanges';
import { useT } from '../i18n';
import { FluidHoverList, TahoeButton } from './TahoePrimitives';

function Counts({ additions, deletions }: Pick<TurnFile, 'additions' | 'deletions'>) {
  return <span className="shrink-0 space-x-1 tabular-nums">
    <span className="text-[var(--ag-success-text)]">+{additions}</span>
    <span className="text-[var(--ag-danger-text)]">-{deletions}</span>
  </span>;
}

function Review({ id, files, start, close }: {
  id: number; files: TurnFile[]; start: number; close: () => void;
}) {
  const { t } = useT(labels);
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const [lines, setLines] = useState<string[] | null>();
  const file = files[index];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let stale = false;
    setLines(undefined);
    window.ukihashi.readTurnDiff(id, file.path).then(data => {
      if (!stale) setLines(data);
    }).catch(() => { if (!stale) setLines(null); });
    return () => { stale = true; };
  }, [file.path, id]);
  return <dialog ref={dialog} onCancel={close} aria-label={t('review')}
    className="m-auto w-[90vw] max-w-5xl rounded-2xl bg-[var(--ag-elevated)] text-[var(--ag-text)] shadow-[var(--ag-shadow-floating)]">
    <div className="flex h-10 items-center gap-3 px-3 text-xs">
      <select aria-label={t('review')} value={index} onChange={e => setIndex(Number(e.target.value))}
        className="h-7 min-w-0 flex-1 truncate rounded-md bg-[var(--ag-subtle)] px-2 font-mono">
        {files.map((f, i) => <option key={f.path} value={i}>{f.path}</option>)}
      </select>
      <Counts {...file} />
      <TahoeButton variant="ghost" size="icon-compact" aria-label={t('close')} onClick={close}><X size={15}/></TahoeButton>
    </div>
    <pre key={file.path} className="h-[65vh] overflow-auto bg-[var(--ag-canvas)] py-2 font-mono text-xs leading-5" tabIndex={0}>
      {lines === null ? t('failed') : lines === undefined ? '…' : lines.length === 0 ? '+0 -0' :
        <code className="block min-w-full w-max">{lines.map((line, i) => <span key={i}
          className={'block min-h-5 px-4 ' + (line.startsWith('+') ? 'bg-[var(--ag-success-bg)] text-[var(--ag-success-text)]' :
            line.startsWith('-') ? 'bg-[var(--ag-danger-bg)] text-[var(--ag-danger-text)]' :
            line.startsWith('@') ? 'bg-[var(--ag-subtle)] text-[var(--ag-text-muted)]' : '')}>{line}</span>)}</code>}
    </pre>
  </dialog>;
}

export function TurnChangesCard({ message }: { message: Message }) {
  const { t } = useT(labels);
  const [expanded, setExpanded] = useState(false);
  const [review, setReview] = useState<number>();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const summary = message.metadata.turnChanges as TurnSummary | undefined;
  if (!summary?.files?.length || message.authorType !== 'agent') return null;
  const { files } = summary;
  const undone = summary.undone || state === 'done';
  const total = files.reduce((sum, f) => ({
    additions: sum.additions + f.additions, deletions: sum.deletions + f.deletions,
  }), { additions: 0, deletions: 0 });
  async function undo() {
    setState('busy');
    try { setState(await window.ukihashi.undoTurn(message.id) ? 'done' : 'failed'); }
    catch { setState('failed'); }
  }
  return <section className="mt-3 overflow-hidden rounded-xl border border-[var(--ag-border)] bg-[var(--ag-canvas)] text-[13px] text-[var(--ag-text)]">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ag-border)] px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--ag-subtle)] text-[var(--ag-text-secondary)]"><Diff size={18} className="rounded-[5px] border-[1.5px] border-current"/></span>
        <div className="leading-5"><div className="font-semibold tabular-nums">{t(files.length === 1 ? 'one' : 'edited', { n: files.length })}</div>
          <Counts {...total}/></div>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <TahoeButton variant="ghost" disabled={undone} loading={state === 'busy'} onClick={undo}
          trailingIcon={<Undo2 size={14}/>} className="text-[var(--ag-text-secondary)]">{t(undone ? 'undone' : 'undo')}</TahoeButton>
        <TahoeButton variant="ghost" className="border border-[var(--ag-border)] font-medium" onClick={() => setReview(0)} disabled={!window.ukihashi?.readTurnDiff}>{t('review')}</TahoeButton>
      </div>
    </header>
    {state === 'failed' && !undone && <div role="alert" className="px-3 pt-2 text-xs text-[var(--ag-danger-text)]">{t('conflict')}</div>}
    <FluidHoverList className="p-1" pillClassName="rounded-md">
      {(expanded ? files : files.slice(0, 3)).map((file, i) => {
        const split = Math.max(file.path.lastIndexOf('/'), file.path.lastIndexOf('\\')) + 1;
        return <button key={file.path} type="button" title={file.path} data-fluid-item="" onClick={() => setReview(i)}
          className="relative flex h-9 w-full items-center justify-between gap-3 px-2 text-left">
          <span className="flex min-w-0 font-mono text-xs">
            <span className="truncate text-[var(--ag-text-secondary)]">{file.path.slice(0, split)}</span>
            <span className="shrink-0 max-w-full truncate">{file.path.slice(split)}</span>
          </span>
          <Counts {...file}/>
        </button>;
      })}
    </FluidHoverList>
    {files.length > 3 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}
      className="flex h-9 w-full items-center gap-2 border-t border-[var(--ag-border)] px-3 font-medium tabular-nums hover:bg-[var(--ag-hover)]">
      {t(expanded ? 'less' : files.length === 4 ? 'more' : 'show', { n: files.length - 3 })}
      <ChevronRight size={14} className={expanded ? 'rotate-90' : ''}/>
    </button>}
    {review !== undefined && <Review id={message.id} files={files} start={review} close={() => setReview(undefined)}/>}
  </section>;
}
