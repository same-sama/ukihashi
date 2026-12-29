import { confirmAction, showError } from '../utils/confirm';
import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { nativeAccessMessages } from '../i18n/messages/native-access';
import { isFullAccess, nativeOptions, type NativeAccess } from '../../shared/native-access';
import type { AgentProfile } from '../../shared/types';
import { useT } from '../i18n';

export function NativeAccessPicker({ agent }: { agent: AgentProfile }) {
  const { t } = useT(nativeAccessMessages);
  const [saving, setSaving] = useState(false);
  const options = nativeOptions(agent).filter(mode => mode !== 'default');
  const { id, provider, roomId, sessionId, nativeAccess, worktreePath } = agent;
  const explicit = nativeAccess && nativeAccess !== 'default' && options.includes(nativeAccess) ? nativeAccess : null;
  const probe = !explicit && options.length > 0 && (provider === 'codex_cli' || provider === 'codex_app_server');
  const key = JSON.stringify([roomId, id, sessionId, provider, worktreePath, nativeAccess]);
  const [observed, setObserved] = useState<{ key: string; mode: NativeAccess | null }>();
  useEffect(() => {
    if (!probe) return;
    let active = true;
    void window.ukihashi.readNativeAccess(roomId, id).catch(() => null).then(mode => {
      if (active) setObserved({ key, mode });
    });
    return () => { active = false; };
  }, [probe, roomId, id, key]);
  if (!options.length) return null;
  const current = explicit ?? (observed?.key === key && observed.mode !== 'default' ? observed.mode : null);
  const title = t('title', { name: agent.name });
  async function change(value: NativeAccess) {
    if (saving || value === current || value === 'default') return;
    if (isFullAccess(value) && !(await confirmAction(t('warn', { name: agent.name, mode: t(value) })))) return;
    setSaving(true);
    try {
      await window.ukihashi.setNativeAccess(agent.roomId, agent.id, agent.provider, value);
    } catch (err) {
      await showError(String(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <label title={title} className="relative inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-[var(--ag-text-muted)] hover:bg-[var(--ag-hover)] focus-within:ring-1 focus-within:ring-[var(--ag-focus-ring)]">
      <span>{current ? t(current) : t('permissions')}</span>
      <ChevronDown className="h-3 w-3" />
      <select aria-label={title} disabled={saving}
        ref={node => { if (node) node.selectedIndex = current ? options.indexOf(current) : -1; }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        onChange={event => {
          const choice = event.currentTarget.value as NativeAccess;
          event.currentTarget.selectedIndex = current ? options.indexOf(current) : -1;
          void change(choice);
        }}>
        {options.map(mode => <option key={mode} value={mode}>{t(mode)}</option>)}
      </select>
    </label>
  );
}
