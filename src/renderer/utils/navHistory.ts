export interface NavLocation {
  roomId: string;
  centerTabId: string | null;
}

export interface NavHistoryState {
  entries: NavLocation[];
  index: number;
}

export const EMPTY_NAV_HISTORY: NavHistoryState = {
  entries: [],
  index: -1,
};

export const MAX_NAV_HISTORY_ENTRIES = 50;

export function sameNavLocation(
  a: NavLocation | undefined | null,
  b: NavLocation | undefined | null
): boolean {
  return Boolean(a && b && a.roomId === b.roomId && a.centerTabId === b.centerTabId);
}

export function canGoBack(state: NavHistoryState): boolean {
  return state.index > 0;
}

export function canGoForward(state: NavHistoryState): boolean {
  return state.index >= 0 && state.index < state.entries.length - 1;
}

export function pushNavHistory(
  state: NavHistoryState,
  location: NavLocation,
  maxEntries = MAX_NAV_HISTORY_ENTRIES
): NavHistoryState {
  if (state.index >= 0 && sameNavLocation(state.entries[state.index], location)) {
    return state;
  }
  const base = state.index >= 0 ? state.entries.slice(0, state.index + 1) : [];
  const next = [...base, location];
  const trimmed = next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
  return {
    entries: trimmed,
    index: trimmed.length - 1,
  };
}

export function stepNavHistory(
  state: NavHistoryState,
  delta: -1 | 1
): { state: NavHistoryState; target: NavLocation | null } {
  const nextIndex = state.index + delta;
  if (nextIndex < 0 || nextIndex >= state.entries.length) {
    return { state, target: null };
  }
  return {
    state: {
      entries: state.entries,
      index: nextIndex,
    },
    target: state.entries[nextIndex],
  };
}

export function pruneNavHistory(
  state: NavHistoryState,
  validRoomIds: ReadonlySet<string>
): NavHistoryState {
  if (state.entries.length === 0) return state;

  let changed = false;
  const kept: NavLocation[] = [];
  let nextIndex = -1;

  for (let i = 0; i < state.entries.length; i += 1) {
    const entry = state.entries[i];
    if (!validRoomIds.has(entry.roomId)) {
      changed = true;
      continue;
    }
    const prev = kept[kept.length - 1];
    if (sameNavLocation(prev, entry)) {
      changed = true;
      if (i === state.index) {
        nextIndex = kept.length - 1;
      }
      continue;
    }
    kept.push(entry);
    if (i <= state.index) {
      nextIndex = kept.length - 1;
    }
  }

  if (!changed) return state;
  if (kept.length === 0) return EMPTY_NAV_HISTORY;
  if (nextIndex < 0) nextIndex = 0;

  return {
    entries: kept,
    index: Math.min(nextIndex, kept.length - 1),
  };
}
