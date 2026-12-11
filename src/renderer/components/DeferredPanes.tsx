import React, { lazy, Suspense, type ComponentProps } from 'react';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

const Settings = lazy(() => import('./SettingsView').then(module => ({ default: module.SettingsView })));
const Terminal = lazy(() => import('./TerminalPane').then(module => ({ default: module.TerminalPane })));

function LoadingPane() {
  const { t } = useT(toolsMessages);
  return <div role="status" className="p-3 text-xs text-[var(--ag-text-muted)]">{t('loadingEllipsis')}</div>;
}

export function SettingsView(props: ComponentProps<typeof Settings>) {
  return <Suspense fallback={<LoadingPane />}><Settings {...props} /></Suspense>;
}

export function TerminalPane(props: ComponentProps<typeof Terminal>) {
  return <Suspense fallback={<LoadingPane />}><Terminal {...props} /></Suspense>;
}
