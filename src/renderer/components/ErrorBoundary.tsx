import React from 'react';
import { tStatic } from '../i18n';
import { appMessages } from '../i18n/messages/app';

export class ErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="grid h-screen place-content-center gap-4 bg-[var(--ag-canvas)] text-center text-sm text-[var(--ag-text)]">
        <p>{tStatic(appMessages, 'renderFailed')}</p>
        <button className="rounded-md bg-[var(--ag-primary-bg)] p-2 text-[var(--ag-primary-text)]"
          onClick={() => window.location.reload()}>{tStatic(appMessages, 'reloadWindow')}</button>
      </main>
    );
  }
}
