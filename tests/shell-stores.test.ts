// @vitest-environment jsdom
import React, { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageAttachment } from '../src/shared/types';
import {
  appendRoomDraftToken,
  clearRoomDraftState,
  getDraftStoreSnapshot,
  resetDraftStore,
  setAttachmentPreviews,
  setAttachmentsByRoom,
  setDrafts,
  setReplyToByRoom,
  subscribeDraftStore,
  useDraftStore,
} from '../src/renderer/stores/draftStore';
import {
  clearAgentStream,
  clearRoomStreams,
  getActiveStreamingRoom,
  getRoomStreamingSnapshot,
  getStreamingRoomIdsSnapshot,
  handleAgentStatusForStream,
  handleAgentStream,
  handleAgentsUpdatedForStream,
  resetStreamingStore,
  setActiveStreamingRoom,
  useRoomStreaming,
  useStreamingRoomIds,
} from '../src/renderer/stores/streamingStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeAttachment(id: string, name = `${id}.png`): MessageAttachment {
  return {
    id,
    kind: 'image',
    name,
    path: `.ukihashi/attachments/${name}`,
    mimeType: 'image/png',
    sizeBytes: 1234,
  };
}

describe('draftStore', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    resetDraftStore();
  });

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
    vi.restoreAllMocks();
  });

  it('supports React SetStateAction direct & updater signatures and skips no-op updates', () => {
    const listener = vi.fn();
    const unsub = subscribeDraftStore(listener);

    setDrafts({ r1: 'hello' });
    expect(getDraftStoreSnapshot().drafts).toEqual({ r1: 'hello' });
    expect(listener).toHaveBeenCalledTimes(1);

    setDrafts((prev) => ({ ...prev, r1: `${prev.r1} world` }));
    expect(getDraftStoreSnapshot().drafts).toEqual({ r1: 'hello world' });
    expect(listener).toHaveBeenCalledTimes(2);

    // No-op returning identical reference should not notify listeners
    setDrafts((prev) => prev);
    expect(listener).toHaveBeenCalledTimes(2);

    setReplyToByRoom({ r1: 42 });
    expect(getDraftStoreSnapshot().replyToByRoom).toEqual({ r1: 42 });

    const att = makeAttachment('att-1');
    setAttachmentsByRoom({ r1: [att] });
    setAttachmentPreviews({ 'att-1': 'data:image/png;base64,AAA' });
    expect(getDraftStoreSnapshot().attachmentsByRoom.r1).toEqual([att]);
    expect(getDraftStoreSnapshot().attachmentPreviews['att-1']).toBe('data:image/png;base64,AAA');

    unsub();
  });

  it('appends tokens cleanly with smart spacing via appendRoomDraftToken', () => {
    appendRoomDraftToken('r1', '`src/a.ts`');
    expect(getDraftStoreSnapshot().drafts.r1).toBe('`src/a.ts` ');

    appendRoomDraftToken('r1', '`src/b.ts`');
    expect(getDraftStoreSnapshot().drafts.r1).toBe('`src/a.ts` `src/b.ts` ');

    setDrafts({ r1: 'check' });
    appendRoomDraftToken('r1', '`README.md`');
    expect(getDraftStoreSnapshot().drafts.r1).toBe('check `README.md` ');
  });

  it('clearRoomDraftState prunes room keys, worker-drawer tuple keys, and attachment previews without touching other rooms', () => {
    const origRevoke = URL.revokeObjectURL;
    const revokeSpy = vi.fn();
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeSpy,
    });
    try {
      const workerKey = JSON.stringify(['r1', 'WorkerA']);
      const otherWorkerKey = JSON.stringify(['r2', 'WorkerB']);

      setDrafts({
        r1: 'main draft',
        [workerKey]: 'worker draft',
        r2: 'keep me',
        [otherWorkerKey]: 'keep worker',
      });
      setAttachmentsByRoom({
        r1: [makeAttachment('att-main')],
        [workerKey]: [makeAttachment('att-worker')],
        r2: [makeAttachment('att-other')],
      });
      setAttachmentPreviews({
        'att-main': 'blob:https://ukihashi/main',
        'att-worker': 'ukihashi-media://file?id=worker',
        'att-other': 'blob:https://ukihashi/other',
      });
      setReplyToByRoom({
        r1: 10,
        r2: 20,
      });

      clearRoomDraftState('r1');

      const snap = getDraftStoreSnapshot();
      expect(snap.drafts).toEqual({ r2: 'keep me', [otherWorkerKey]: 'keep worker' });
      expect(Object.keys(snap.attachmentsByRoom)).toEqual(['r2']);
      expect(snap.attachmentPreviews).toEqual({ 'att-other': 'blob:https://ukihashi/other' });
      expect(snap.replyToByRoom).toEqual({ r2: 20 });
      expect(revokeSpy).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith('blob:https://ukihashi/main');
    } finally {
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: origRevoke,
      });
    }
  });

  it('isolates keystroke updates to subscribed composer consumers without re-rendering shell', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    let shellRenders = 0;
    let chatRenders = 0;

    const ConnectedComposer = React.memo(function ConnectedComposer() {
      chatRenders += 1;
      const { drafts } = useDraftStore();
      return h('div', { 'data-testid': 'draft' }, drafts.r1 ?? '');
    });

    function MockShell() {
      shellRenders += 1;
      return h('div', null, h(ConnectedComposer));
    }

    act(() => {
      root!.render(h(MockShell));
    });
    expect(shellRenders).toBe(1);
    expect(chatRenders).toBe(1);

    // Simulate 25 rapid keystrokes
    for (let i = 1; i <= 25; i++) {
      act(() => {
        setDrafts((prev) => ({ ...prev, r1: `${prev.r1 ?? ''}a` }));
      });
    }

    expect(shellRenders).toBe(1); // ZERO shell re-renders!
    expect(chatRenders).toBe(26);
    expect(container.querySelector('[data-testid="draft"]')?.textContent).toBe('a'.repeat(25));
  });
});

describe('streamingStore', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    resetStreamingStore();
  });

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  });

  it('accumulates full text ONLY for activeRoomId and keeps background rooms lightweight', () => {
    setActiveStreamingRoom('r1');
    expect(getActiveStreamingRoom()).toBe('r1');

    // Active room accumulates chunks
    handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'Codex', chunk: 'Hello ' });
    handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'Codex', chunk: 'world' });
    expect(getRoomStreamingSnapshot('r1')).toEqual({
      a1: { agentName: 'Codex', text: 'Hello world' },
    });

    // Background room stores lightweight indicator with empty text
    handleAgentStream({ roomId: 'r2', agentId: 'a2', agentName: 'Claude', chunk: 'Huge chunk 1' });
    handleAgentStream({ roomId: 'r2', agentId: 'a2', agentName: 'Claude', chunk: 'Huge chunk 2' });
    expect(getRoomStreamingSnapshot('r2')).toEqual({
      a2: { agentName: 'Claude', text: '' },
    });
    expect(Array.from(getStreamingRoomIdsSnapshot()).sort()).toEqual(['r1', 'r2']);

    // Switching active room strips accumulated text from previously active room
    setActiveStreamingRoom('r2');
    expect(getRoomStreamingSnapshot('r1')).toEqual({
      a1: { agentName: 'Codex', text: '' },
    });

    // Newly active room now accumulates text
    handleAgentStream({ roomId: 'r2', agentId: 'a2', agentName: 'Claude', chunk: 'Fresh text' });
    expect(getRoomStreamingSnapshot('r2')).toEqual({
      a2: { agentName: 'Claude', text: 'Fresh text' },
    });

    // done: true clears entry and removes room from streamingRoomIds
    handleAgentStream({ roomId: 'r2', agentId: 'a2', agentName: 'Claude', chunk: '', done: true });
    expect(getRoomStreamingSnapshot('r2')).toEqual({});
    expect(Array.from(getStreamingRoomIdsSnapshot())).toEqual(['r1']);
  });

  it('clears stale streams on terminal agent status, agents:updated deletion, stop, and room clear', () => {
    setActiveStreamingRoom('r1');
    handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'A1', chunk: 'working...' });
    handleAgentStream({ roomId: 'r1', agentId: 'a2', agentName: 'A2', chunk: 'also working' });
    handleAgentStream({ roomId: 'r1', agentId: 'a3', agentName: 'A3', chunk: 'third' });

    // Non-terminal status preserves stream
    handleAgentStatusForStream('r1', 'a1', 'working');
    expect(getRoomStreamingSnapshot('r1').a1?.text).toBe('working...');

    // Error / idle clears stream
    handleAgentStatusForStream('r1', 'a1', 'error');
    expect(getRoomStreamingSnapshot('r1').a1).toBeUndefined();

    // agents:updated removes deleted agent (a3 missing) and idle agent, keeps working a2
    handleAgentsUpdatedForStream('r1', [{ id: 'a2', status: 'working' }]);
    expect(Object.keys(getRoomStreamingSnapshot('r1'))).toEqual(['a2']);

    // Manual clearAgentStream (stop/deleteAgent)
    clearAgentStream('r1', 'a2');
    expect(getRoomStreamingSnapshot('r1')).toEqual({});
    expect(getStreamingRoomIdsSnapshot().size).toBe(0);

    // clearRoomStreams (emergencyStop / deleteRoom)
    handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'A1', chunk: 'x' });
    handleAgentStream({ roomId: 'r1', agentId: 'a2', agentName: 'A2', chunk: 'y' });
    clearRoomStreams('r1');
    expect(getRoomStreamingSnapshot('r1')).toEqual({});
    expect(getStreamingRoomIdsSnapshot().size).toBe(0);
  });

  it('isolates 30Hz stream chunks from shell (useStreamingRoomIds) and sibling rooms', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    setActiveStreamingRoom('r1');

    let shellRenders = 0;
    let r1ChatRenders = 0;
    let r2ChatRenders = 0;

    const Room1Chat = React.memo(function Room1Chat() {
      r1ChatRenders += 1;
      const streams = useRoomStreaming('r1');
      return h('div', { 'data-testid': 'r1' }, streams.a1?.text ?? '');
    });

    const Room2Chat = React.memo(function Room2Chat() {
      r2ChatRenders += 1;
      const streams = useRoomStreaming('r2');
      return h('div', { 'data-testid': 'r2' }, streams.a2?.text ?? '');
    });

    function MockShell() {
      shellRenders += 1;
      const activeIds = useStreamingRoomIds();
      return h(
        'div',
        { 'data-streaming-count': activeIds.size },
        h(Room1Chat),
        h(Room2Chat)
      );
    }

    act(() => {
      root!.render(h(MockShell));
    });
    expect(shellRenders).toBe(1);
    expect(r1ChatRenders).toBe(1);
    expect(r2ChatRenders).toBe(1);

    // Emit 30 high-frequency chunks into active room r1
    for (let i = 0; i < 30; i++) {
      act(() => {
        handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'Codex', chunk: 'x' });
      });
    }

    // Shell only re-rendered ONCE (when r1 transitioned from idle -> streaming)!
    expect(shellRenders).toBe(2);
    // Sibling Room2Chat never re-rendered!
    expect(r2ChatRenders).toBe(1);
    // Active Room1Chat received all 30 chunks
    expect(r1ChatRenders).toBe(31);
    expect(container.querySelector('[data-testid="r1"]')?.textContent).toBe('x'.repeat(30));

    // Finishing the stream updates shell once more (streaming -> idle)
    act(() => {
      handleAgentStream({ roomId: 'r1', agentId: 'a1', agentName: 'Codex', chunk: '', done: true });
    });
    expect(shellRenders).toBe(3);
    expect(r2ChatRenders).toBe(1);
    expect(container.querySelector('[data-testid="r1"]')?.textContent).toBe('');
  });
});

describe('App.tsx Wave 2 shell decoupling & design-system guardrails', () => {
  const appSource = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8');

  it('lazy-loads heavy modals/overlays via DeferredPanes including CreateRoomWizard', () => {
    expect(appSource).toContain('DeferredCreateRoomWizard');
    expect(appSource).toContain('DeferredCreateProjectModal');
    expect(appSource).toContain('DeferredDiffReviewModal');
    expect(appSource).toContain('DeferredRemoteRoomView');
    expect(appSource).toContain('DeferredWorkspaceHandoffModal');
    expect(appSource).toContain('DeferredAttentionCenter');
    expect(appSource).toContain('DeferredCommandMenu');
    expect(appSource).toContain('DeferredTaskReview');
    expect(appSource).toContain('DeferredConnectModal');
    expect(appSource).not.toMatch(/^import\s+\{[^}]*CreateRoomModal[^}]*\}\s+from\s+['"]\.\/components\/Modals['"]/m);
    expect(appSource).not.toMatch(/^import\s+\{[^}]*AttentionCenter[^}]*\}\s+from\s+['"]\.\/components\/AttentionCenter['"]/m);
    expect(appSource).not.toMatch(/^import\s+\{[^}]*DiffReviewModal[^}]*\}\s+from\s+['"]\.\/components\/DiffReviewModal['"]/m);
  });

  it('uses shared WorkbenchTabBar, TahoeMenu, StableLabel, and external stores', () => {
    expect(appSource).toContain('<WorkbenchTabBar');
    expect(appSource).toContain('<TahoeMenu');
    expect(appSource).toContain('<StableLabel');
    expect(appSource).toContain("from './stores/draftStore'");
    expect(appSource).toContain("from './stores/streamingStore'");
  });

  it('uses CSS-variable pointer-capture drag resize, visibility sync, and theme persistence', () => {
    expect(appSource).toContain('--ag-sidebar-w');
    expect(appSource).toContain('--ag-inspector-w');
    expect(appSource).toContain('--ag-split-w');
    expect(appSource).toContain('setPointerCapture');
    expect(appSource).toContain('ukihashi-window-hidden');
    expect(appSource).toContain("localStorage.setItem('ukihashi:theme'");
  });

  it('eliminates rogue shadows, raw red/emerald/hex colors, and off-ladder font sizes', () => {
    expect(appSource).not.toContain('shadow-sm');
    expect(appSource).not.toContain('shadow-xl');
    expect(appSource).not.toContain('text-red-500');
    expect(appSource).not.toContain('text-emerald-600');
    expect(appSource).not.toContain('#10B981');
    expect(appSource).not.toContain('text-[10.5px]');
    expect(appSource).not.toContain('text-[11.5px]');
    expect(appSource).not.toContain('text-[12.5px]');
  });
});
