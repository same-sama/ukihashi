import { useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { MessageAttachment } from '../../shared/types';

export interface DraftStoreState {
  drafts: Record<string, string>;
  attachmentsByRoom: Record<string, MessageAttachment[]>;
  attachmentPreviews: Record<string, string>;
  replyToByRoom: Record<string, number | null>;
}

const EMPTY_STATE: DraftStoreState = {
  drafts: {},
  attachmentsByRoom: {},
  attachmentPreviews: {},
  replyToByRoom: {},
};

let state: DraftStoreState = EMPTY_STATE;

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function resolveAction<T>(prev: T, action: SetStateAction<T>): T {
  return typeof action === 'function' ? (action as (prevState: T) => T)(prev) : action;
}

/**
 * Matches both direct room keys (`roomId`) and worker-drawer tuple keys
 * (`JSON.stringify([roomId, workerName])`).
 */
function keyBelongsToRoom(key: string, roomId: string): boolean {
  if (key === roomId) return true;
  if (!key.startsWith('[')) return false;
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && parsed[0] === roomId;
  } catch {
    return false;
  }
}

export function subscribeDraftStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDraftStoreSnapshot(): DraftStoreState {
  return state;
}

export const setDrafts: Dispatch<SetStateAction<Record<string, string>>> = (action) => {
  const next = resolveAction(state.drafts, action);
  if (Object.is(next, state.drafts)) return;
  state = { ...state, drafts: next };
  emit();
};

export const setAttachmentsByRoom: Dispatch<SetStateAction<Record<string, MessageAttachment[]>>> = (
  action
) => {
  const next = resolveAction(state.attachmentsByRoom, action);
  if (Object.is(next, state.attachmentsByRoom)) return;
  state = { ...state, attachmentsByRoom: next };
  emit();
};

export const setAttachmentPreviews: Dispatch<SetStateAction<Record<string, string>>> = (
  action
) => {
  const next = resolveAction(state.attachmentPreviews, action);
  if (Object.is(next, state.attachmentPreviews)) return;
  state = { ...state, attachmentPreviews: next };
  emit();
};

export const setReplyToByRoom: Dispatch<SetStateAction<Record<string, number | null>>> = (
  action
) => {
  const next = resolveAction(state.replyToByRoom, action);
  if (Object.is(next, state.replyToByRoom)) return;
  state = { ...state, replyToByRoom: next };
  emit();
};

export function appendRoomDraftToken(roomId: string, token: string): void {
  setDrafts((prev) => {
    const curr = prev[roomId] ?? '';
    const sep = curr.length > 0 && !/\s$/.test(curr) ? ' ' : '';
    return { ...prev, [roomId]: `${curr}${sep}${token} ` };
  });
}

export function clearRoomDraftState(roomId: string): void {
  let changed = false;

  let nextDrafts = state.drafts;
  for (const key of Object.keys(state.drafts)) {
    if (keyBelongsToRoom(key, roomId)) {
      if (nextDrafts === state.drafts) nextDrafts = { ...state.drafts };
      delete nextDrafts[key];
      changed = true;
    }
  }

  let nextAttachments = state.attachmentsByRoom;
  const removedAttachmentIds = new Set<string>();
  for (const [key, list] of Object.entries(state.attachmentsByRoom)) {
    if (keyBelongsToRoom(key, roomId)) {
      if (nextAttachments === state.attachmentsByRoom) {
        nextAttachments = { ...state.attachmentsByRoom };
      }
      for (const att of list) {
        if (att?.id) removedAttachmentIds.add(att.id);
      }
      delete nextAttachments[key];
      changed = true;
    }
  }

  let nextPreviews = state.attachmentPreviews;
  if (removedAttachmentIds.size > 0) {
    for (const attId of removedAttachmentIds) {
      if (attId in state.attachmentPreviews) {
        const previewUrl = state.attachmentPreviews[attId];
        if (
          typeof previewUrl === 'string' &&
          previewUrl.startsWith('blob:') &&
          typeof URL !== 'undefined' &&
          typeof URL.revokeObjectURL === 'function'
        ) {
          URL.revokeObjectURL(previewUrl);
        }
        if (nextPreviews === state.attachmentPreviews) {
          nextPreviews = { ...state.attachmentPreviews };
        }
        delete nextPreviews[attId];
        changed = true;
      }
    }
  }

  let nextReplyTo = state.replyToByRoom;
  for (const key of Object.keys(state.replyToByRoom)) {
    if (keyBelongsToRoom(key, roomId)) {
      if (nextReplyTo === state.replyToByRoom) nextReplyTo = { ...state.replyToByRoom };
      delete nextReplyTo[key];
      changed = true;
    }
  }

  if (!changed) return;
  state = {
    drafts: nextDrafts,
    attachmentsByRoom: nextAttachments,
    attachmentPreviews: nextPreviews,
    replyToByRoom: nextReplyTo,
  };
  emit();
}

export function resetDraftStore(): void {
  state = EMPTY_STATE;
  emit();
}

export function useDraftStore(): DraftStoreState {
  return useSyncExternalStore(subscribeDraftStore, getDraftStoreSnapshot, getDraftStoreSnapshot);
}

export function useDrafts(): Record<string, string> {
  return useSyncExternalStore(
    subscribeDraftStore,
    () => state.drafts,
    () => state.drafts
  );
}

export function useRoomDraft(roomId: string | null): string {
  return useSyncExternalStore(
    subscribeDraftStore,
    () => (roomId ? (state.drafts[roomId] ?? '') : ''),
    () => (roomId ? (state.drafts[roomId] ?? '') : '')
  );
}

export function useAttachmentsByRoom(): Record<string, MessageAttachment[]> {
  return useSyncExternalStore(
    subscribeDraftStore,
    () => state.attachmentsByRoom,
    () => state.attachmentsByRoom
  );
}

export function useAttachmentPreviews(): Record<string, string> {
  return useSyncExternalStore(
    subscribeDraftStore,
    () => state.attachmentPreviews,
    () => state.attachmentPreviews
  );
}

export function useReplyToByRoom(): Record<string, number | null> {
  return useSyncExternalStore(
    subscribeDraftStore,
    () => state.replyToByRoom,
    () => state.replyToByRoom
  );
}
