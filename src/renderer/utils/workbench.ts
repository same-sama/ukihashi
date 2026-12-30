import { translateFrom, type ResolvedLocale } from '../../shared/i18n';
import type { TerminalSessionInfo } from '../../shared/types';
import { appMessages } from '../i18n/messages/app';

export type DockLocation = 'right' | 'center-split' | 'center-tab';
export type SplitSide = 'left' | 'right';
export type RightSurfaceKind = 'files' | 'tasks' | 'runs';

export type WorkbenchItem =
  | {
      kind: 'file';
      id: string;
      path: string;
      name: string;
      worktreeId?: string | null;
      dock: DockLocation;
    }
  | {
      kind: 'terminal';
      id: string;
      session: TerminalSessionInfo;
      dock: DockLocation;
    }
  | {
      kind: 'diff';
      id: string;
      targetId: string;
      agentName: string;
      agentColor?: string;
      branchName?: string | null;
      initialFilePath?: string | null;
      focusNonce: number;
      dock: DockLocation;
    }
  | {
      kind: 'surface';
      id: `surface:${RightSurfaceKind}`;
      surface: RightSurfaceKind;
      dock: DockLocation;
    }
  | {
      kind: 'thread';
      id: string;
      rootMessageId: number;
      label: string;
      dock: 'right';
    }
  | {
      kind: 'agent';
      id: string;
      agentName: string;
      dock: 'center-split' | 'center-tab';
    }
  | {
      kind: 'launcher';
      id: string;
      dock: 'center-split' | 'center-tab';
    };

export type RightWorkbenchItem = Extract<
  WorkbenchItem,
  { kind: 'file' | 'terminal' | 'diff' | 'surface' | 'thread' }
>;

export interface RoomWorkbenchState {
  items: WorkbenchItem[];
  activeCenterTabId: string | null;
  activeCenterSplitId: string | null;
  activeRightItemId: string | null;
  activeRightFileId: string | null;
  activeRightTerminalId: string | null;
  splitSide: SplitSide;
}

export const EMPTY_WORKBENCH_STATE: RoomWorkbenchState = {
  items: [],
  activeCenterTabId: null,
  activeCenterSplitId: null,
  activeRightItemId: null,
  activeRightFileId: null,
  activeRightTerminalId: null,
  splitSide: 'right',
};

export const UKIHASHI_FILE_DRAG_MIME = 'application/x-ukihashi-file';
export const UKIHASHI_ITEM_DRAG_MIME = 'application/x-ukihashi-workbench-item';

export interface DraggedWorkbenchPayload {
  source: 'tree' | 'item';
  roomId: string;
  kind: 'file' | 'terminal' | 'diff' | 'surface' | 'agent';
  id?: string;
  path?: string;
  name: string;
  worktreeId?: string | null;
  sourceDock: DockLocation;
}

export function buildFileItemId(rawPath: string, worktreeId?: string | null): string {
  const trimmed = rawPath.trim();
  return worktreeId ? `${worktreeId}:${trimmed}` : trimmed;
}

export function buildSurfaceItemId(surface: RightSurfaceKind): `surface:${RightSurfaceKind}` {
  return `surface:${surface}`;
}

export function buildThreadItemId(rootMessageId: number): string {
  return `thread:${rootMessageId}`;
}

export function getWorkbenchItemLabel(
  item: WorkbenchItem,
  locale: ResolvedLocale = 'zh-CN'
): string {
  if (item.kind === 'file') return item.name;
  if (item.kind === 'terminal') return item.session.title;
  if (item.kind === 'thread') return item.label;
  if (item.kind === 'diff') {
    return translateFrom(appMessages, locale, 'tabDiffLabel', { name: item.agentName });
  }
  if (item.kind === 'surface') {
    if (item.surface === 'files') return translateFrom(appMessages, locale, 'surfaceFiles');
    if (item.surface === 'tasks') return translateFrom(appMessages, locale, 'surfaceTasks');
    return translateFrom(appMessages, locale, 'surfaceRuns');
  }
  if (item.kind === 'agent') return item.agentName;
  return translateFrom(appMessages, locale, 'workbenchNewTab');
}

export function isRightFileKind(item: WorkbenchItem): boolean {
  return item.kind === 'file' || item.kind === 'diff';
}

export function serializeDragPayload(
  dataTransfer: DataTransfer,
  payload: DraggedWorkbenchPayload
): void {
  const json = JSON.stringify(payload);
  dataTransfer.setData(
    payload.source === 'tree' ? UKIHASHI_FILE_DRAG_MIME : UKIHASHI_ITEM_DRAG_MIME,
    json
  );
  if (payload.path) {
    dataTransfer.setData('text/plain', payload.path);
  }
  dataTransfer.effectAllowed = payload.source === 'tree' ? 'copyMove' : 'move';
}

export function hasInternalWorkbenchDrag(dataTransfer: DataTransfer | null | undefined): boolean {
  if (!dataTransfer) return false;
  const types = Array.from(dataTransfer.types ?? []);
  return types.includes(UKIHASHI_FILE_DRAG_MIME) || types.includes(UKIHASHI_ITEM_DRAG_MIME);
}

export function parseDragPayload(
  dataTransfer: DataTransfer | null | undefined,
  fallback?: DraggedWorkbenchPayload | null
): DraggedWorkbenchPayload | null {
  if (dataTransfer) {
    const rawItem = dataTransfer.getData(UKIHASHI_ITEM_DRAG_MIME);
    if (rawItem) {
      try {
        return JSON.parse(rawItem) as DraggedWorkbenchPayload;
      } catch {
        // fall through
      }
    }
    const rawFile = dataTransfer.getData(UKIHASHI_FILE_DRAG_MIME);
    if (rawFile) {
      try {
        return JSON.parse(rawFile) as DraggedWorkbenchPayload;
      } catch {
        // fall through
      }
    }
  }
  return fallback ?? null;
}

function reconcileActiveIds(
  state: RoomWorkbenchState,
  items: WorkbenchItem[],
  closedIdx?: number,
  closedRightIdx?: number
): RoomWorkbenchState {
  const pickFallback = (
    list: WorkbenchItem[],
    currentId: string | null,
    preferredIdx?: number
  ): string | null => {
    if (currentId && list.some((t) => t.id === currentId)) return currentId;
    if (list.length === 0) return null;
    if (preferredIdx !== undefined) {
      return list[Math.min(preferredIdx, list.length - 1)]?.id ?? null;
    }
    return list[list.length - 1]?.id ?? null;
  };

  const centerTabs = items.filter((t) => t.dock === 'center-tab');
  const centerSplits = items.filter((t) => t.dock === 'center-split');
  const rightItems = items.filter((t) => t.dock === 'right');
  const rightFiles = items.filter((t) => t.dock === 'right' && isRightFileKind(t));
  const rightTerminals = items.filter((t) => t.dock === 'right' && t.kind === 'terminal');

  return {
    ...state,
    items,
    activeCenterTabId: state.activeCenterTabId
      ? pickFallback(centerTabs, state.activeCenterTabId, closedIdx)
      : null,
    activeCenterSplitId: pickFallback(centerSplits, state.activeCenterSplitId, closedIdx),
    activeRightItemId: pickFallback(
      rightItems,
      state.activeRightItemId,
      closedRightIdx ?? closedIdx
    ),
    activeRightFileId: state.activeRightFileId
      ? pickFallback(rightFiles, state.activeRightFileId, closedIdx)
      : null,
    activeRightTerminalId: pickFallback(rightTerminals, state.activeRightTerminalId, closedIdx),
  };
}

export function openSurfaceInWorkbench(
  prev: RoomWorkbenchState,
  surface: RightSurfaceKind,
  options?: {
    dock?: DockLocation;
    splitSide?: SplitSide;
    replaceLauncherId?: string | null;
  }
): RoomWorkbenchState {
  const id = buildSurfaceItemId(surface);
  const targetDock: DockLocation = options?.dock ?? 'right';
  const existing = prev.items.some((t) => t.id === id && t.kind === 'surface');
  const baseItems = stripLauncherInDock(prev.items, targetDock, options?.replaceLauncherId);
  const nextItems: WorkbenchItem[] = existing
    ? baseItems.map((t) =>
        t.id === id && t.kind === 'surface' ? { ...t, dock: targetDock } : t
      )
    : [...baseItems, { kind: 'surface', id, surface, dock: targetDock }];

  const next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: options?.splitSide ?? prev.splitSide,
  };

  if (targetDock === 'right') {
    next.activeRightItemId = id;
    if (prev.activeCenterTabId === id) next.activeCenterTabId = null;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
  } else if (targetDock === 'center-split') {
    if (prev.activeCenterTabId === id || prev.activeCenterTabId === '__board__') {
      next.activeCenterTabId = null;
    }
    next.activeCenterSplitId = id;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
  } else {
    next.activeCenterTabId = id;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
  }

  return reconcileActiveIds(next, nextItems);
}

export function openRightSurfaceInWorkbench(
  prev: RoomWorkbenchState,
  surface: RightSurfaceKind
): RoomWorkbenchState {
  return openSurfaceInWorkbench(prev, surface, { dock: 'right' });
}

function stripLauncherInDock(
  items: WorkbenchItem[],
  dock: DockLocation,
  replaceLauncherId?: string | null
): WorkbenchItem[] {
  if (replaceLauncherId) {
    return items.filter((t) => t.id !== replaceLauncherId);
  }
  if (dock === 'center-split') {
    const splitItems = items.filter((t) => t.dock === 'center-split');
    if (splitItems.length === 1 && splitItems[0].kind === 'launcher') {
      return items.filter((t) => t.id !== splitItems[0].id);
    }
  }
  return items;
}

export function openThreadInWorkbench(
  prev: RoomWorkbenchState,
  input: { rootMessageId: number; label: string }
): { state: RoomWorkbenchState; itemId: string } {
  const id = buildThreadItemId(input.rootMessageId);
  const existing = prev.items.find((t) => t.id === id && t.kind === 'thread');
  const nextItems: WorkbenchItem[] = existing
    ? prev.items.map((t) =>
        t.id === id && t.kind === 'thread' ? { ...t, label: input.label } : t
      )
    : [
        ...prev.items,
        {
          kind: 'thread',
          id,
          rootMessageId: input.rootMessageId,
          label: input.label,
          dock: 'right',
        },
      ];
  return {
    state: reconcileActiveIds(
      {
        ...prev,
        items: nextItems,
        activeRightItemId: id,
      },
      nextItems
    ),
    itemId: id,
  };
}

export function openFileInWorkbench(
  prev: RoomWorkbenchState,
  input: {
    path: string;
    name?: string;
    worktreeId?: string | null;
    dock?: DockLocation;
    splitSide?: SplitSide;
    preserveExistingDock?: boolean;
    replaceLauncherId?: string | null;
  }
): { state: RoomWorkbenchState; itemId: string; targetDock: DockLocation } {
  const trimmed = input.path.trim();
  const id = buildFileItemId(trimmed, input.worktreeId);
  const name = input.name?.trim() || trimmed.split(/[/\\]/).filter(Boolean).pop() || trimmed;
  const existing = prev.items.find((t) => t.id === id);
  const targetDock: DockLocation =
    existing && input.preserveExistingDock !== false && !input.dock
      ? existing.dock
      : (input.dock ?? 'right');

  const baseItems = stripLauncherInDock(prev.items, targetDock, input.replaceLauncherId);
  const nextItems: WorkbenchItem[] = existing
    ? baseItems.map((t) =>
        t.id === id && t.kind === 'file' ? { ...t, dock: targetDock, name } : t
      )
    : [
        ...baseItems,
        {
          kind: 'file',
          id,
          path: trimmed,
          name,
          worktreeId: input.worktreeId ?? null,
          dock: targetDock,
        },
      ];

  let next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: input.splitSide ?? prev.splitSide,
  };

  if (targetDock === 'right') {
    next.activeRightItemId = id;
    next.activeRightFileId = id;
    if (prev.activeCenterTabId === id) next.activeCenterTabId = null;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
  } else if (targetDock === 'center-split') {
    if (prev.activeCenterTabId === id || prev.activeCenterTabId === '__board__') {
      next.activeCenterTabId = null;
    }
    next.activeCenterSplitId = id;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
    if (prev.activeRightFileId === id) next.activeRightFileId = null;
  } else {
    next.activeCenterTabId = id;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
    if (prev.activeRightFileId === id) next.activeRightFileId = null;
  }

  next = reconcileActiveIds(next, nextItems);
  return { state: next, itemId: id, targetDock };
}

export function openDiffInWorkbench(
  prev: RoomWorkbenchState,
  input: {
    targetId: string;
    agentName: string;
    agentColor?: string;
    branchName?: string | null;
    initialFilePath?: string | null;
    focusNonce: number;
    dock?: DockLocation;
    splitSide?: SplitSide;
    replaceLauncherId?: string | null;
  }
): { state: RoomWorkbenchState; itemId: string; targetDock: DockLocation } {
  const id = `diff:${input.targetId}`;
  const existing = prev.items.find((t) => t.id === id && t.kind === 'diff');
  const targetDock: DockLocation = input.dock ?? existing?.dock ?? 'right';

  const baseItems = stripLauncherInDock(prev.items, targetDock, input.replaceLauncherId);
  const nextItems: WorkbenchItem[] = existing
    ? baseItems.map((t) =>
        t.id === id && t.kind === 'diff'
          ? {
              ...t,
              agentName: input.agentName,
              agentColor: input.agentColor ?? t.agentColor,
              branchName: input.branchName !== undefined ? input.branchName : t.branchName,
              initialFilePath:
                input.initialFilePath !== undefined ? input.initialFilePath : t.initialFilePath,
              focusNonce: input.focusNonce,
              dock: targetDock,
            }
          : t
      )
    : [
        ...baseItems,
        {
          kind: 'diff',
          id,
          targetId: input.targetId,
          agentName: input.agentName,
          agentColor: input.agentColor,
          branchName: input.branchName ?? null,
          initialFilePath: input.initialFilePath ?? null,
          focusNonce: input.focusNonce,
          dock: targetDock,
        },
      ];

  let next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: input.splitSide ?? prev.splitSide,
  };

  if (targetDock === 'right') {
    next.activeRightItemId = id;
    next.activeRightFileId = id;
    if (prev.activeCenterTabId === id) next.activeCenterTabId = null;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
  } else if (targetDock === 'center-split') {
    if (prev.activeCenterTabId === id || prev.activeCenterTabId === '__board__') {
      next.activeCenterTabId = null;
    }
    next.activeCenterSplitId = id;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
    if (prev.activeRightFileId === id) next.activeRightFileId = null;
  } else {
    next.activeCenterTabId = id;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
    if (prev.activeRightItemId === id) next.activeRightItemId = null;
    if (prev.activeRightFileId === id) next.activeRightFileId = null;
  }

  next = reconcileActiveIds(next, nextItems);
  return { state: next, itemId: id, targetDock };
}

export function openTerminalInWorkbench(
  prev: RoomWorkbenchState,
  session: TerminalSessionInfo,
  dock: DockLocation = 'right',
  replaceLauncherId?: string | null
): RoomWorkbenchState {
  const baseItems = stripLauncherInDock(prev.items, dock, replaceLauncherId);
  const nextItems: WorkbenchItem[] = [
    ...baseItems,
    { kind: 'terminal', id: session.id, session, dock },
  ];
  const next: RoomWorkbenchState = { ...prev, items: nextItems };
  if (dock === 'right') {
    next.activeRightItemId = session.id;
    next.activeRightTerminalId = session.id;
  } else if (dock === 'center-split') {
    if (prev.activeCenterTabId === '__board__') next.activeCenterTabId = null;
    next.activeCenterSplitId = session.id;
  } else {
    next.activeCenterTabId = session.id;
  }
  return reconcileActiveIds(next, nextItems);
}

export function openAgentInWorkbench(
  prev: RoomWorkbenchState,
  input: {
    agentName: string;
    dock: 'center-split' | 'center-tab';
    splitSide?: SplitSide;
    replaceLauncherId?: string | null;
  }
): RoomWorkbenchState {
  const id = `agent:${input.agentName.trim().toLowerCase()}`;
  const existing = prev.items.find((t) => t.id === id && t.kind === 'agent');
  const baseItems = stripLauncherInDock(prev.items, input.dock, input.replaceLauncherId);
  const nextItems: WorkbenchItem[] = existing
    ? baseItems.map((t) =>
        t.id === id && t.kind === 'agent'
          ? { ...t, agentName: input.agentName, dock: input.dock }
          : t
      )
    : [...baseItems, { kind: 'agent', id, agentName: input.agentName, dock: input.dock }];

  const next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: input.splitSide ?? prev.splitSide,
  };
  if (input.dock === 'center-split') {
    if (prev.activeCenterTabId === id || prev.activeCenterTabId === '__board__') {
      next.activeCenterTabId = null;
    }
    next.activeCenterSplitId = id;
  } else {
    next.activeCenterTabId = id;
    if (prev.activeCenterSplitId === id) next.activeCenterSplitId = null;
  }
  return reconcileActiveIds(next, nextItems);
}

export function openLauncherInWorkbench(
  prev: RoomWorkbenchState,
  dock: 'center-split' | 'center-tab',
  splitSide?: SplitSide
): RoomWorkbenchState {
  const id = `launcher:${dock}`;
  const existing = prev.items.find((t) => t.id === id && t.kind === 'launcher');
  const nextItems: WorkbenchItem[] = existing
    ? prev.items
    : [...prev.items, { kind: 'launcher', id, dock }];
  const next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: splitSide ?? prev.splitSide,
  };
  if (dock === 'center-split') {
    if (prev.activeCenterTabId === '__board__') next.activeCenterTabId = null;
    next.activeCenterSplitId = id;
  } else {
    next.activeCenterTabId = id;
  }
  return reconcileActiveIds(next, nextItems);
}

export function closeSplitPaneInWorkbench(prev: RoomWorkbenchState): {
  state: RoomWorkbenchState;
  closedTerminals: string[];
} {
  const closedTerminals = prev.items
    .filter((t) => t.dock === 'center-split' && t.kind === 'terminal')
    .map((t) => t.id);
  const nextItems = prev.items.filter((t) => t.dock !== 'center-split');
  return {
    state: reconcileActiveIds({ ...prev, activeCenterSplitId: null }, nextItems),
    closedTerminals,
  };
}

export function moveWorkbenchItem(
  prev: RoomWorkbenchState,
  itemId: string,
  targetDock: DockLocation,
  splitSide?: SplitSide
): { state: RoomWorkbenchState; moved: WorkbenchItem | null } {
  const existing = prev.items.find((t) => t.id === itemId);
  if (!existing || existing.kind === 'launcher') {
    return { state: prev, moved: null };
  }
  if (existing.kind === 'agent' && targetDock === 'right') {
    return { state: prev, moved: null };
  }

  const baseItems = stripLauncherInDock(prev.items, targetDock);
  const nextItems: WorkbenchItem[] = baseItems.map((t) => {
    if (t.id !== itemId || t.kind === 'launcher' || t.kind === 'thread') return t;
    if (t.kind === 'agent') {
      return { ...t, dock: targetDock as 'center-split' | 'center-tab' };
    }
    return { ...t, dock: targetDock };
  });

  const moved = nextItems.find((t) => t.id === itemId) ?? null;
  const next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    splitSide: splitSide ?? prev.splitSide,
  };

  if (prev.activeCenterTabId === itemId && targetDock !== 'center-tab') {
    next.activeCenterTabId = null;
  }
  if (prev.activeCenterSplitId === itemId && targetDock !== 'center-split') {
    next.activeCenterSplitId = null;
  }
  if (prev.activeRightItemId === itemId && targetDock !== 'right') {
    next.activeRightItemId = null;
  }
  if (prev.activeRightFileId === itemId && targetDock !== 'right') {
    next.activeRightFileId = null;
  }
  if (prev.activeRightTerminalId === itemId && targetDock !== 'right') {
    next.activeRightTerminalId = null;
  }

  if (targetDock === 'right') {
    next.activeRightItemId = itemId;
    if (existing.kind === 'terminal') {
      next.activeRightTerminalId = itemId;
    } else if (existing.kind !== 'surface') {
      next.activeRightFileId = itemId;
    }
  } else if (targetDock === 'center-split') {
    if (prev.activeCenterTabId === '__board__') next.activeCenterTabId = null;
    next.activeCenterSplitId = itemId;
  } else {
    next.activeCenterTabId = itemId;
  }

  return { state: reconcileActiveIds(next, nextItems), moved };
}

export function closeWorkbenchItem(
  prev: RoomWorkbenchState,
  itemId: string
): { state: RoomWorkbenchState; closed: WorkbenchItem | null } {
  const target = prev.items.find((t) => t.id === itemId) ?? null;
  if (!target) return { state: prev, closed: null };

  const rightItems = prev.items.filter((t) => t.dock === 'right');
  const closedRightIdx =
    target.dock === 'right' ? Math.max(0, rightItems.findIndex((t) => t.id === itemId)) : undefined;
  const sameBucket = prev.items.filter((t) => {
    if (t.dock !== target.dock) return false;
    if (target.dock === 'right') {
      return target.kind === 'terminal' ? t.kind === 'terminal' : isRightFileKind(t);
    }
    return true;
  });
  const closedIdx = sameBucket.findIndex((t) => t.id === itemId);
  const nextItems = prev.items.filter((t) => t.id !== itemId);

  return {
    state: reconcileActiveIds(prev, nextItems, Math.max(0, closedIdx), closedRightIdx),
    closed: target,
  };
}

export function replaceFilePathInWorkbench(
  prev: RoomWorkbenchState,
  oldId: string,
  relativePath: string,
  name: string
): RoomWorkbenchState {
  const old = prev.items.find((t) => t.id === oldId);
  const dock: DockLocation = old ? old.dock : 'right';
  const deduped = prev.items.filter((t) => t.id !== oldId && t.id !== relativePath);
  const nextItems: WorkbenchItem[] = [
    ...deduped,
    { kind: 'file', id: relativePath, path: relativePath, name, worktreeId: null, dock },
  ];
  const next: RoomWorkbenchState = {
    ...prev,
    items: nextItems,
    activeCenterTabId: prev.activeCenterTabId === oldId ? relativePath : prev.activeCenterTabId,
    activeCenterSplitId:
      prev.activeCenterSplitId === oldId ? relativePath : prev.activeCenterSplitId,
    activeRightItemId: prev.activeRightItemId === oldId ? relativePath : prev.activeRightItemId,
    activeRightFileId: prev.activeRightFileId === oldId ? relativePath : prev.activeRightFileId,
  };
  return reconcileActiveIds(next, nextItems);
}

export function replaceTerminalSessionInWorkbench(
  prev: RoomWorkbenchState,
  oldSessionId: string,
  fresh: TerminalSessionInfo
): RoomWorkbenchState {
  const nextItems: WorkbenchItem[] = prev.items.map((t) =>
    t.kind === 'terminal' && t.id === oldSessionId
      ? { kind: 'terminal', id: fresh.id, session: fresh, dock: t.dock }
      : t
  );
  return {
    ...prev,
    items: nextItems,
    activeCenterTabId: prev.activeCenterTabId === oldSessionId ? fresh.id : prev.activeCenterTabId,
    activeCenterSplitId:
      prev.activeCenterSplitId === oldSessionId ? fresh.id : prev.activeCenterSplitId,
    activeRightItemId:
      prev.activeRightItemId === oldSessionId ? fresh.id : prev.activeRightItemId,
    activeRightTerminalId:
      prev.activeRightTerminalId === oldSessionId ? fresh.id : prev.activeRightTerminalId,
  };
}

export function markTerminalExitedInWorkbench(
  prev: RoomWorkbenchState,
  sessionId: string,
  exitCode: number | null
): RoomWorkbenchState {
  if (!prev.items.some((t) => t.kind === 'terminal' && t.id === sessionId)) return prev;
  return {
    ...prev,
    items: prev.items.map((t) =>
      t.kind === 'terminal' && t.id === sessionId
        ? { ...t, session: { ...t.session, alive: false, exitCode } }
        : t
    ),
  };
}
