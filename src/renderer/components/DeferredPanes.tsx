import React, { lazy, Suspense, type ComponentProps } from 'react';
import { useT } from '../i18n';
import { toolsMessages } from '../i18n/messages/tools';

// ── Geometry-matched skeleton fallbacks ─────────────────────────────────────

export const PaneSkeleton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { t } = useT(toolsMessages);
  return (
    <div
      role="status"
      aria-label={t('loadingEllipsis')}
      className={`flex h-full min-h-0 flex-col gap-3 bg-[var(--ag-canvas)] p-4 ${className}`}
    >
      <div className="flex items-center gap-2">
        <div className="ukihashi-skeleton h-5 w-32 rounded-md" />
        <div className="ukihashi-skeleton ml-auto h-5 w-16 rounded-md" />
      </div>
      <div className="ukihashi-skeleton h-20 w-full rounded-xl" />
      <div className="space-y-2">
        <div className="ukihashi-skeleton h-3.5 w-3/4 rounded" />
        <div className="ukihashi-skeleton h-3.5 w-1/2 rounded" />
        <div className="ukihashi-skeleton h-3.5 w-2/3 rounded" />
      </div>
      <span className="sr-only">{t('loadingEllipsis')}</span>
    </div>
  );
};

export const SettingsSkeleton: React.FC = () => {
  const { t } = useT(toolsMessages);
  return (
    <div
      role="status"
      aria-label={t('loadingEllipsis')}
      className="flex h-full min-h-0 w-full bg-[var(--ag-canvas)]"
    >
      <div className="hidden w-52 shrink-0 flex-col gap-2 border-r border-[var(--ag-border)] bg-[var(--ag-surface)] p-3 sm:flex">
        <div className="ukihashi-skeleton mb-2 h-6 w-24 rounded-md" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="ukihashi-skeleton h-7 w-full rounded-md" />
        ))}
      </div>
      <div className="min-w-0 flex-1 space-y-5 p-6">
        <div className="space-y-2">
          <div className="ukihashi-skeleton h-5 w-36 rounded-md" />
          <div className="ukihashi-skeleton h-3.5 w-64 rounded" />
        </div>
        <div className="space-y-3">
          <div className="ukihashi-skeleton h-16 w-full max-w-2xl rounded-xl" />
          <div className="ukihashi-skeleton h-16 w-full max-w-2xl rounded-xl" />
          <div className="ukihashi-skeleton h-24 w-full max-w-2xl rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t('loadingEllipsis')}</span>
    </div>
  );
};

export const TerminalSkeleton: React.FC = () => {
  const { t } = useT(toolsMessages);
  return (
    <div
      role="status"
      aria-label={t('loadingEllipsis')}
      className="flex h-full min-h-0 flex-col gap-2 bg-[var(--ag-canvas)] p-3.5 font-mono"
    >
      <div className="ukihashi-skeleton h-3.5 w-48 rounded" />
      <div className="ukihashi-skeleton h-3.5 w-72 rounded" />
      <div className="ukihashi-skeleton h-3.5 w-40 rounded" />
      <span className="sr-only">{t('loadingEllipsis')}</span>
    </div>
  );
};

export const ModalSkeleton: React.FC<{ size?: 'compact' | 'default' | 'wide' }> = ({
  size = 'default',
}) => {
  const { t } = useT(toolsMessages);
  const widthClass =
    size === 'wide' ? 'max-w-4xl' : size === 'compact' ? 'max-w-lg' : 'max-w-xl';
  return (
    <div
      role="status"
      aria-label={t('loadingEllipsis')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ag-backdrop)] p-4 backdrop-blur-[3px]"
    >
      <div className={`ukihashi-floating w-full rounded-2xl p-5 ${widthClass}`}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="ukihashi-skeleton h-5 w-40 rounded-md" />
          <div className="ukihashi-skeleton h-7 w-7 rounded-md" />
        </div>
        <div className="space-y-3">
          <div className="ukihashi-skeleton h-10 w-full rounded-lg" />
          <div className="ukihashi-skeleton h-24 w-full rounded-xl" />
          <div className="ukihashi-skeleton h-10 w-2/3 rounded-lg" />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <div className="ukihashi-skeleton h-7 w-16 rounded-lg" />
          <div className="ukihashi-skeleton h-7 w-20 rounded-lg" />
        </div>
      </div>
      <span className="sr-only">{t('loadingEllipsis')}</span>
    </div>
  );
};

// ── Lazy chunks (named exports resolved via `.then`) ────────────────────────

const LazySettingsView = lazy(() =>
  import('./SettingsView').then((m) => ({ default: m.SettingsView }))
);
const LazyTerminalPane = lazy(() =>
  import('./TerminalPane').then((m) => ({ default: m.TerminalPane }))
);
const LazyDiffReviewModal = lazy(() =>
  import('./DiffReviewModal').then((m) => ({ default: m.DiffReviewModal }))
);
const LazyDiffReviewPane = lazy(() =>
  import('./DiffReviewModal').then((m) => ({ default: m.DiffReviewPane }))
);
const LazyProviderModeHoverTrigger = lazy(() =>
  import('./ProviderModeHoverPreview').then((m) => ({ default: m.ProviderModeHoverTrigger }))
);
const LazyCreateRoomModal = lazy(() =>
  import('./CreateRoomWizard').then((m) => ({ default: m.CreateRoomModal }))
);
const LazyCreateProjectModal = lazy(() =>
  import('./CreateProjectModal').then((m) => ({ default: m.CreateProjectModal }))
);
const LazyRemoteRoomView = lazy(() =>
  import('./RemoteRoomView').then((m) => ({ default: m.RemoteRoomView }))
);
const LazyWorkspaceHandoffModal = lazy(() =>
  import('./WorkspaceHandoffModal').then((m) => ({ default: m.WorkspaceHandoffModal }))
);
const LazyAttentionCenter = lazy(() =>
  import('./AttentionCenter').then((m) => ({ default: m.AttentionCenter }))
);
const LazyCommandMenu = lazy(() =>
  import('./CommandMenu').then((m) => ({ default: m.CommandMenu }))
);
const LazyTaskReview = lazy(() =>
  import('./TaskReviewDialog').then((m) => ({ default: m.TaskReview }))
);
const LazyConnectModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.ConnectModal }))
);
const LazyJoinRemoteModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.JoinRemoteModal }))
);
const LazyAgentModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.AgentModal }))
);
const LazyRoomSettingsModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.RoomSettingsModal }))
);
const LazyDiffModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.DiffModal }))
);
const LazyPromoteScratchModal = lazy(() =>
  import('./Modals').then((m) => ({ default: m.PromoteScratchModal }))
);
const LazyCustomProviderModal = lazy(() =>
  import('./CustomProviderModal').then((m) => ({ default: m.CustomProviderModal }))
);

// ── Public wrappers (100% backward-compatible + full Deferred* suite) ───────

export function DeferredSettingsView(props: ComponentProps<typeof LazySettingsView>) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <LazySettingsView {...props} />
    </Suspense>
  );
}

export function DeferredTerminalPane(props: ComponentProps<typeof LazyTerminalPane>) {
  return (
    <Suspense fallback={<TerminalSkeleton />}>
      <LazyTerminalPane {...props} />
    </Suspense>
  );
}

export const SettingsView = DeferredSettingsView;
export const TerminalPane = DeferredTerminalPane;

export function DeferredDiffReviewModal(props: ComponentProps<typeof LazyDiffReviewModal>) {
  return (
    <Suspense fallback={<ModalSkeleton size="wide" />}>
      <LazyDiffReviewModal {...props} />
    </Suspense>
  );
}

export function DeferredDiffReviewPane(props: ComponentProps<typeof LazyDiffReviewPane>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <LazyDiffReviewPane {...props} />
    </Suspense>
  );
}

export function DeferredProviderModeHoverTrigger(
  props: ComponentProps<typeof LazyProviderModeHoverTrigger>
) {
  return (
    <Suspense fallback={<div className={props.className}>{props.children}</div>}>
      <LazyProviderModeHoverTrigger {...props} />
    </Suspense>
  );
}

export function DeferredCreateRoomWizard(props: ComponentProps<typeof LazyCreateRoomModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyCreateRoomModal {...props} />
    </Suspense>
  );
}

export const DeferredCreateRoomModal = DeferredCreateRoomWizard;

export function DeferredCreateProjectModal(props: ComponentProps<typeof LazyCreateProjectModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyCreateProjectModal {...props} />
    </Suspense>
  );
}

export function DeferredRemoteRoomView(props: ComponentProps<typeof LazyRemoteRoomView>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <LazyRemoteRoomView {...props} />
    </Suspense>
  );
}

export function DeferredWorkspaceHandoffModal(
  props: ComponentProps<typeof LazyWorkspaceHandoffModal>
) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyWorkspaceHandoffModal {...props} />
    </Suspense>
  );
}

export function DeferredAttentionCenter(props: ComponentProps<typeof LazyAttentionCenter>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyAttentionCenter {...props} />
    </Suspense>
  );
}

export function DeferredCommandMenu(props: ComponentProps<typeof LazyCommandMenu>) {
  return (
    <Suspense fallback={<ModalSkeleton size="compact" />}>
      <LazyCommandMenu {...props} />
    </Suspense>
  );
}

export function DeferredTaskReview(props: ComponentProps<typeof LazyTaskReview>) {
  return (
    <Suspense fallback={<ModalSkeleton size="wide" />}>
      <LazyTaskReview {...props} />
    </Suspense>
  );
}

export function DeferredConnectModal(props: ComponentProps<typeof LazyConnectModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyConnectModal {...props} />
    </Suspense>
  );
}

export function DeferredJoinRemoteModal(props: ComponentProps<typeof LazyJoinRemoteModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyJoinRemoteModal {...props} />
    </Suspense>
  );
}

export function DeferredAgentModal(props: ComponentProps<typeof LazyAgentModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyAgentModal {...props} />
    </Suspense>
  );
}

export function DeferredRoomSettingsModal(props: ComponentProps<typeof LazyRoomSettingsModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyRoomSettingsModal {...props} />
    </Suspense>
  );
}

export function DeferredDiffModal(props: ComponentProps<typeof LazyDiffModal>) {
  return (
    <Suspense fallback={<ModalSkeleton size="wide" />}>
      <LazyDiffModal {...props} />
    </Suspense>
  );
}

export function DeferredPromoteScratchModal(props: ComponentProps<typeof LazyPromoteScratchModal>) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyPromoteScratchModal {...props} />
    </Suspense>
  );
}

export function DeferredCustomProviderModal(
  props: ComponentProps<typeof LazyCustomProviderModal>
) {
  return (
    <Suspense fallback={<ModalSkeleton />}>
      <LazyCustomProviderModal {...props} />
    </Suspense>
  );
}

// Convenient non-prefixed aliases for lazy Modals imports
export const ConnectModal = DeferredConnectModal;
export const JoinRemoteModal = DeferredJoinRemoteModal;
export const AgentModal = DeferredAgentModal;
export const RoomSettingsModal = DeferredRoomSettingsModal;
export const DiffModal = DeferredDiffModal;
export const PromoteScratchModal = DeferredPromoteScratchModal;
export const CustomProviderModal = DeferredCustomProviderModal;
