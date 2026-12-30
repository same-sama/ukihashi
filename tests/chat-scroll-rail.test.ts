// @vitest-environment jsdom
import React, { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/renderer/i18n';
import {
  buildRailPreviewContent,
  ChatScrollRail,
  computeWaveTickWidth,
  isInsideSafeAimTriangle,
  sampleRailTurns,
  SCROLL_RAIL_MAX_TICKS,
  selectNavigableTurns,
} from '../src/renderer/components/ChatScrollRail';
import {
  nextJumpPillVisible,
  TIMELINE_JUMP_PILL_THRESHOLD_PX,
  TIMELINE_PIN_THRESHOLD_PX,
  useFollowTimeline,
} from '../src/renderer/components/useFollowTimeline';
import { MediaPreviewLruCache } from '../src/renderer/components/MessageMedia';
import { DecisionGateCard, StepsPlanCard } from '../src/renderer/components/DecisionGateCard';
import { LiveAgentRows } from '../src/renderer/components/LiveAgentRows';
import { AttentionCenter } from '../src/renderer/components/AttentionCenter';
import { ChatPane } from '../src/renderer/components/ChatPane';
import { WorkspaceRunCard } from '../src/renderer/components/WorkspaceRunCard';
import type {
  AgentProfile,
  ApprovalRequest,
  AttentionItem,
  DecisionGatePayload,
  ExecutionPlanPayload,
  Message,
  PolicyConfig,
  Room,
} from '../src/shared/types';

function makeMsg(id: number, authorType: Message['authorType'], body: string, author?: string): Message {
  return {
    id,
    roomId: 'r1',
    author: author ?? (authorType === 'user' ? 'Me' : authorType === 'system' ? 'System' : 'Codex'),
    authorType,
    body,
    replyTo: null,
    mentions: [],
    metadata: {},
    createdAt: `2026-01-01T10:${String(id % 60).padStart(2, '0')}:00.000Z`,
  };
}

let root: Root;
const render = (child: React.ReactNode) =>
  act(async () => {
    root.render(h(I18nProvider, { initialPreference: 'en-US', children: child }));
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ChatScrollRail pure helpers', () => {
  it('includes all substantive non-system messages and pairs user prompts with immediate agent replies', () => {
    const mixed = [
      makeMsg(1, 'system', 'Joined'),
      makeMsg(2, 'user', 'First prompt'),
      makeMsg(3, 'agent', '## Summary\nFirst answer detail'),
      makeMsg(4, 'user', 'Second prompt'),
      makeMsg(5, 'agent', 'Second answer'),
    ];
    const turns = selectNavigableTurns(mixed);
    expect(turns.map((t) => t.id)).toEqual([2, 3, 4, 5]);
    expect(turns[0].replyMessage?.id).toBe(3);

    const preview = buildRailPreviewContent(turns[0], 'en-US');
    expect(preview.headline).toBe('First prompt');
    expect(preview.excerpt).toContain('First answer detail');
    expect(preview.tags).toEqual(['Summary']);

    expect(selectNavigableTurns([makeMsg(1, 'user', 'Lonely')])).toEqual([]);
  });

  it('computes smooth Gaussian-like wave tick widths peaking at 28px and tapering to 7px', () => {
    expect(computeWaveTickWidth(0)).toBe(28);
    expect(computeWaveTickWidth(1)).toBeGreaterThan(18);
    expect(computeWaveTickWidth(1)).toBeLessThan(23);
    expect(computeWaveTickWidth(2)).toBeGreaterThan(11);
    expect(computeWaveTickWidth(2)).toBeLessThan(15);
    expect(computeWaveTickWidth(5)).toBe(7);
  });

  it('computes safe aim triangle corridor between rail exit point and floating preview card', () => {
    const origin = { x: 34, y: 200 };
    const cardRect = { left: 52, top: 150, bottom: 250 };
    // Moving directly or diagonally toward the card stays inside the safe corridor
    expect(isInsideSafeAimTriangle({ x: 44, y: 200 }, origin, cardRect)).toBe(true);
    expect(isInsideSafeAimTriangle({ x: 48, y: 170 }, origin, cardRect)).toBe(true);
    expect(isInsideSafeAimTriangle({ x: 48, y: 235 }, origin, cardRect)).toBe(true);
    // Moving left toward sidebar or far above/below the card exits immediately
    expect(isInsideSafeAimTriangle({ x: 20, y: 200 }, origin, cardRect)).toBe(false);
    expect(isInsideSafeAimTriangle({ x: 44, y: 120 }, origin, cardRect)).toBe(false);
    expect(isInsideSafeAimTriangle({ x: 44, y: 290 }, origin, cardRect)).toBe(false);
  });

  it('samples turns evenly up to maxTicks while always preserving first and last', () => {
    const many = Array.from({ length: 80 }, (_, idx) => makeMsg(idx + 1, 'user', `Turn ${idx + 1}`));
    const turns = selectNavigableTurns(many);
    const sampled = sampleRailTurns(turns, SCROLL_RAIL_MAX_TICKS);
    expect(sampled).toHaveLength(SCROLL_RAIL_MAX_TICKS);
    expect(sampled[0].id).toBe(1);
    expect(sampled[sampled.length - 1].id).toBe(80);
  });
});

describe('ChatScrollRail component behavior', () => {
  it('enforces smart visibility thresholds and supports click/keyboard navigation with popover preview', async () => {
    let triggerResize: () => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          triggerResize = cb;
        }
        observe() {}
        disconnect() {}
      }
    );

    const msgs = [
      makeMsg(10, 'user', 'Design the scroll rail'),
      makeMsg(11, 'agent', 'Sure, implementing it now'),
      makeMsg(12, 'user', 'Add hover preview popover'),
      makeMsg(13, 'agent', 'Done!'),
      makeMsg(14, 'user', 'Verify keyboard accessibility'),
    ];
    const jump = vi.fn();

    let metrics = { clientWidth: 480, clientHeight: 500, scrollHeight: 1200 };

    function Harness({ hasMore = false }: { hasMore?: boolean }) {
      const ref = React.useRef<HTMLDivElement>(null);
      React.useLayoutEffect(() => {
        const el = ref.current!;
        Object.defineProperties(el, {
          clientWidth: { configurable: true, get: () => metrics.clientWidth },
          clientHeight: { configurable: true, get: () => metrics.clientHeight },
          scrollHeight: { configurable: true, get: () => metrics.scrollHeight },
        });
      }, []);
      return h(
        'div',
        { className: 'relative' },
        h(
          'div',
          { ref, id: 'scroller' },
          h(
            'div',
            null,
            msgs.map((m) => h('article', { key: m.id, id: `msg-${m.id}` }, m.body))
          )
        ),
        h(ChatScrollRail, {
          scrollContainerRef: ref,
          messages: msgs,
          hasMoreMessages: hasMore,
          onJumpToMessage: jump,
        })
      );
    }

    // Hidden when clientWidth < 520
    await render(h(Harness, { hasMore: true }));
    expect(document.querySelector('[data-chat-scroll-rail]')).toBeNull();

    // Hidden when wide enough but not scrollable (> 1.15x)
    metrics = { clientWidth: 700, clientHeight: 500, scrollHeight: 550 };
    await act(async () => triggerResize());
    expect(document.querySelector('[data-chat-scroll-rail]')).toBeNull();

    // Visible when clientWidth >= 520 and scrollHeight > clientHeight * 1.15
    metrics = { clientWidth: 700, clientHeight: 500, scrollHeight: 1200 };
    await act(async () => triggerResize());
    const nav = document.querySelector('[data-chat-scroll-rail]');
    expect(nav).not.toBeNull();
    const ticks = document.querySelectorAll<HTMLButtonElement>('[data-rail-tick]');
    expect(ticks).toHaveLength(5); // all 5 substantive turns (user + agent)

    // Focus + keyboard ArrowDown + Enter shows preview popover & jumps
    await act(async () => {
      ticks[0].focus();
    });
    const preview = document.querySelector('[data-rail-preview]');
    expect(preview?.textContent).toContain('Design the scroll rail');
    expect(preview?.textContent).toContain('Sure, implementing it now');
    expect(preview?.textContent).toContain('Earlier messages above');

    await act(async () => {
      ticks[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(ticks[1]);

    await act(async () => {
      ticks[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(jump).toHaveBeenCalledWith(11, { behavior: 'smooth', highlight: true });

    // Drag-scrubbing along the rail invokes jump across turns
    const railList = ticks[0].parentElement!;
    Object.defineProperty(railList, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ top: 100, bottom: 220, height: 120, left: 8, right: 28, width: 20 }),
    });
    jump.mockClear();
    await act(async () => {
      railList.dispatchEvent(new MouseEvent('pointerdown', { clientY: 110, button: 0, bubbles: true }));
    });
    expect(jump).toHaveBeenCalledWith(10, { behavior: 'smooth', highlight: true });
    await act(async () => {
      railList.dispatchEvent(new MouseEvent('pointermove', { clientY: 210, bubbles: true }));
    });
    expect(jump).toHaveBeenCalledWith(14, { behavior: 'auto', highlight: false });
    await act(async () => {
      railList.dispatchEvent(new MouseEvent('pointerup', { clientX: 200, clientY: 210, bubbles: true }));
    });
    expect(jump).toHaveBeenLastCalledWith(14, { behavior: 'auto', highlight: true });
    // Releasing pointer outside rail & preview card immediately dismisses popover
    expect(document.querySelector('[data-rail-preview]')).toBeNull();

    // Hovering a tick -> moving across safe triangle onto preview card keeps it open; clicking card jumps & closes
    jump.mockClear();
    await act(async () => {
      railList.dispatchEvent(new MouseEvent('pointermove', { clientX: 20, clientY: 135, bubbles: true }));
    });
    const card = document.querySelector<HTMLDivElement>('[data-rail-preview]')!;
    expect(card).toBeTruthy();
    Object.defineProperty(card, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 46, right: 358, top: 90, bottom: 180, width: 312, height: 90 }),
    });
    // Cross the gap inside safe aim triangle (x=36, y=135) -> still open!
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 36, clientY: 135, bubbles: true }));
    });
    expect(document.querySelector('[data-rail-preview]')).not.toBeNull();
    // Land on card (x=100, y=135) -> stays open cleanly
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 135, bubbles: true }));
    });
    expect(document.querySelector('[data-rail-preview]')).not.toBeNull();
    // Click card jumps to message and dismisses
    await act(async () => {
      card.click();
    });
    expect(jump).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-rail-preview]')).toBeNull();
  });
});

describe('useFollowTimeline hysteresis & streaming protection', () => {
  it('applies 28px/72px hysteresis deadband for jump-to-bottom pill', () => {
    expect(nextJumpPillVisible(TIMELINE_PIN_THRESHOLD_PX, true)).toBe(false);
    expect(nextJumpPillVisible(45, false)).toBe(false);
    expect(nextJumpPillVisible(45, true)).toBe(true);
    expect(nextJumpPillVisible(TIMELINE_JUMP_PILL_THRESHOLD_PX + 1, false)).toBe(true);
  });

  it('stays pinned when streaming content grows without upward user scroll, detaches on wheel up', async () => {
    let resize!: () => void;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb;
        }
        observe() {}
        disconnect() {}
      }
    );
    const pinnedChanges: boolean[] = [];

    function StreamThread() {
      const ref = React.useRef<HTMLDivElement>(null);
      useFollowTimeline(ref, true, 'r1', {
        onPinnedChange: (p) => pinnedChanges.push(p),
      });
      return h('div', { ref, id: 'stream-vp' }, h('div'));
    }

    await render(h(StreamThread));
    const vp = document.getElementById('stream-vp')!;
    let height = 1000;
    Object.defineProperties(vp, {
      clientHeight: { value: 400 },
      scrollHeight: { get: () => height },
    });
    resize();
    expect(vp.scrollTop).toBe(1000);

    // Streaming grows scrollHeight BEFORE ResizeObserver fires, and a spurious scroll event occurs
    // while scrollTop stays at 1000 (actually browser clamps scrollTop = 600, here simulate 600 -> height 1100)
    vp.scrollTop = 580; // within 20px of bottom (<= 28px) -> remains pinned!
    vp.dispatchEvent(new Event('scroll'));
    height = 1120;
    // Spurious scroll event at unchanged scrollTop (580) after height grew -> must NOT detach!
    vp.dispatchEvent(new Event('scroll'));
    resize();
    expect(vp.scrollTop).toBe(1120);

    // Explicit user wheel upward detaches cleanly
    vp.dispatchEvent(new WheelEvent('wheel', { deltaY: -80 }));
    vp.scrollTop = 400;
    vp.dispatchEvent(new Event('scroll'));
    height = 1300;
    resize();
    expect(vp.scrollTop).toBe(400);
    expect(pinnedChanges.at(-1)).toBe(false);
  });
});

describe('MediaPreviewLruCache', () => {
  it('bounds entries and byte budget and evicts least-recently-used items', () => {
    const cache = new MediaPreviewLruCache(3, 1000);
    cache.set('a', { ok: true, dataUrl: 'x'.repeat(300) });
    cache.set('b', { ok: true, dataUrl: 'y'.repeat(300) });
    cache.set('c', { ok: true, dataUrl: 'z'.repeat(300) });
    expect(cache.size).toBe(3);

    // Touch 'a' so 'b' becomes LRU
    expect(cache.get('a')?.ok).toBe(true);
    cache.set('d', { ok: true, dataUrl: 'w'.repeat(300) });
    expect(cache.size).toBe(3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBeDefined();

    // Byte budget eviction
    cache.set('big', { ok: true, dataUrl: 'm'.repeat(800) });
    expect(cache.bytes).toBeLessThanOrEqual(1000);
    expect(cache.size).toBe(1);
  });
});

describe('DecisionGateCard, StepsPlanCard, LiveAgentRows, AttentionCenter, ChatPane & WorkspaceRunCard polish', () => {
  it('handles 1-9 hotkeys globally on pending DecisionGateCard without clicking first', async () => {
    const onResolve = vi.fn().mockResolvedValue(undefined);
    const gate: DecisionGatePayload = {
      id: 'g1',
      status: 'pending',
      author: 'Codex',
      summary: '',
      question: 'Pick a strategy',
      options: [
        { id: 'opt1', label: 'Fast', whatHappens: 'Ship quickly', recommended: true },
        { id: 'opt2', label: 'Safe', whatHappens: 'Add tests first' },
      ],
    };

    await render(
      h(
        'div',
        null,
        h('input', { id: 'unrelated-input', type: 'text' }),
        h(DecisionGateCard, { gate, onResolve })
      )
    );

    // Pressing '2' without focusing the card selects option 2, then Enter confirms
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(onResolve).toHaveBeenCalledWith({
      kind: 'option',
      optionId: 'opt2',
      optionIds: ['opt2'],
      note: undefined,
    });

    // While an input is focused, pressing '1' is ignored
    onResolve.mockClear();
    const input = document.getElementById('unrelated-input') as HTMLInputElement;
    input.focus();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('prevents StepsPlanCard interval leak on non-running plans and enforces One Light', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const failedPlan: ExecutionPlanPayload = {
      id: 'p1',
      author: 'Codex',
      steps: [{ title: 'Step 1', status: 'failed' }],
      startedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:05.000Z',
    };

    await render(h(StepsPlanCard, { plan: failedPlan }));
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const dualRunningPlan: ExecutionPlanPayload = {
      id: 'p2',
      author: 'Codex',
      steps: [
        { title: 'Alpha', status: 'in_progress' },
        { title: 'Beta', status: 'in_progress' },
      ],
      startedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:05.000Z',
    };
    await render(h(StepsPlanCard, { plan: dualRunningPlan }));
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.ukihashi-one-light')).toHaveLength(1);
    // Header shouldn't double-shimmer when expanded
    expect(document.querySelectorAll('.ukihashi-shimmer-text')).toHaveLength(1);
    setIntervalSpy.mockRestore();
  });

  it('enforces One Light and per-agent expandable max-h-56 streaming output in LiveAgentRows', async () => {
    const agents = [
      { id: 'a1', name: 'Codex', provider: 'codex_app_server', status: 'working' },
      { id: 'a2', name: 'Claude', provider: 'claude_cli', status: 'thinking' },
    ] as AgentProfile[];

    await render(
      h(LiveAgentRows, {
        agents,
        streamingByAgent: {
          a1: { agentName: 'Codex', text: 'stream-alpha' },
          a2: { agentName: 'Claude', text: 'stream-beta' },
        },
        agentActivities: [
          {
            roomId: 'r1',
            agentId: 'a1',
            agentName: 'Codex',
            source: 'cli',
            phase: 'tool_use',
            toolName: 'bash',
            detail: null,
            updatedAt: new Date().toISOString(),
          },
        ],
        resolvedDark: false,
      })
    );

    expect(document.querySelectorAll('.ukihashi-one-light')).toHaveLength(1);
    expect(document.querySelectorAll('.ukihashi-avatar-working')).toHaveLength(0);
    expect(document.querySelector('[data-lifecycle="running"]')?.textContent).toContain('bash');
    const toggle = document.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.max-h-56 pre')?.textContent).toBe('stream-alpha');
  });

  it('flattens nested ukihashi-card inside AttentionCenter approval drawer', async () => {
    const item: AttentionItem = {
      id: 'att-1',
      kind: 'approval',
      roomId: 'r1',
      roomName: 'Main',
      agentName: 'Codex',
      since: new Date().toISOString(),
      approval: {
        id: 'appr-1',
        roomId: 'r1',
        agentId: 'a1',
        agentName: 'Codex',
        command: 'rm -rf dist',
        cwd: '/repo',
        actionType: 'shell',
        riskLevel: 'high',
        riskReasons: ['Destructive'],
        status: 'pending',
        decisionNote: null,
        output: null,
        exitCode: null,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      },
    };

    await render(
      h(AttentionCenter, {
        items: [item],
        policy: {
          autoApproveLow: true,
          autoApproveMedium: false,
          enforceWorktreeBoundary: true,
          safeCommandPrefixes: [],
          blockedPatterns: [],
          commandTimeoutMs: 30000,
          approvalTimeoutMs: 60000,
        } as PolicyConfig,
        onClose: vi.fn(),
        onVisit: vi.fn(),
      })
    );

    const rowBtn = document.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    await act(async () => rowBtn.click());
    expect(document.querySelector('dialog .ukihashi-card')).toBeNull();
  });

  it('resets hideSystem on search bar close and shows numeric approval badge on WorkspaceRunCard', async () => {
    const room = { id: 'r1', name: 'Project', mode: 'peer', status: 'active' } as Room;
    const msgs = [makeMsg(1, 'user', 'Hello'), makeMsg(2, 'system', 'Sys note')];
    const loadOlder = vi.fn();

    await render(
      h(ChatPane, {
        room,
        agents: [],
        messages: msgs,
        pendingApprovals: [],
        streamingByAgent: {},
        openSearchNonce: 1,
        hasMoreMessages: true,
        onLoadOlderMessages: loadOlder,
        onSendMessage: vi.fn(),
        onQuickApprove: vi.fn(),
        onQuickReject: vi.fn(),
        onJumpToApprovals: vi.fn(),
      })
    );

    // Toggle Hide system on, then click X close button -> bar must close cleanly!
    const hideSysBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Hide system')
    )!;
    await act(async () => hideSysBtn.click());
    const closeBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Close filters"]')!;
    await act(async () => closeBtn.click());
    expect(document.querySelector('input[aria-label="Search room messages"]')).toBeNull();

    // No manual "Load earlier messages" barrier button; scrolling near top triggers seamless auto-load
    const loadBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load earlier messages')
    );
    expect(loadBtn).toBeUndefined();

    const scroller = document.querySelector<HTMLDivElement>('.ukihashi-timeline')!;
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1600 },
      scrollTop: { configurable: true, writable: true, value: 260 },
    });
    scroller.scrollTo = vi.fn();
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(loadOlder).toHaveBeenCalledOnce();

    // Floating scroll-to-top and scroll-to-bottom buttons both appear when scrolled mid-timeline
    const topBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Scroll to top"]')!;
    const bottomBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Scroll to bottom"]')!;
    expect(topBtn).toBeTruthy();
    expect(bottomBtn).toBeTruthy();
    await act(async () => topBtn.click());
    expect(scroller.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    // Scrolling to the very top hides Scroll to top while keeping Scroll to bottom
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(document.querySelector('button[aria-label="Scroll to top"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Scroll to bottom"]')).not.toBeNull();

    // Clicking Scroll to bottom hides both floating buttons immediately
    await act(async () => bottomBtn.click());
    expect(scroller.scrollTo).toHaveBeenCalledWith({ top: 1600, behavior: 'smooth' });
    expect(document.querySelector('button[aria-label="Scroll to top"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Scroll to bottom"]')).toBeNull();

    // Even when at the very bottom of a long timeline, Scroll to top stays hidden
    scroller.scrollTop = 1200;
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(document.querySelector('button[aria-label="Scroll to top"]')).toBeNull();
    expect(document.querySelector('button[aria-label="Scroll to bottom"]')).toBeNull();

    // WorkspaceRunCard displays numeric badge beside ShieldAlert when pendingApprovals.length > 0
    await render(
      h(WorkspaceRunCard, {
        worktree: null,
        agent: { id: 'a1', name: 'Codex', provider: 'codex_cli', status: 'waiting_approval' } as AgentProfile,
        pendingApprovals: [
          {
            id: 'p1',
            roomId: 'r1',
            agentId: 'a1',
            agentName: 'Codex',
            command: 'ls',
            cwd: '/repo',
            actionType: 'shell',
            riskLevel: 'medium',
            riskReasons: [],
            status: 'pending',
            decisionNote: null,
            output: null,
            exitCode: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            resolvedAt: null,
          },
          {
            id: 'p2',
            roomId: 'r1',
            agentId: 'a1',
            agentName: 'Codex',
            command: 'pwd',
            cwd: '/repo',
            actionType: 'shell',
            riskLevel: 'low',
            riskReasons: [],
            status: 'pending',
            decisionNote: null,
            output: null,
            exitCode: null,
            createdAt: '2026-01-01T00:00:01.000Z',
            resolvedAt: null,
          },
        ],
        hasRepo: false,
        onOpenDiff: vi.fn(),
        onOpenPath: vi.fn(),
        onResolveApproval: vi.fn(),
      })
    );
    const toggle = document.querySelector<HTMLButtonElement>('[data-approval-toggle]')!;
    expect(toggle.textContent?.trim()).toBe('2');
  });

  it('prevents rapid double-click approval from bleeding across queued approvals', async () => {
    const room = { id: 'r1', name: 'Project', mode: 'peer', status: 'active' } as Room;
    const codex = { id: 'a1', name: 'Codex', provider: 'codex_cli', status: 'waiting_approval' } as AgentProfile;
    let resolveFirst!: () => void;
    const onQuickApprove = vi.fn(
      () => new Promise<void>((resolve) => { resolveFirst = resolve; })
    );
    const approval: ApprovalRequest = {
      id: 'appr-1',
      roomId: 'r1',
      agentId: 'a1',
      agentName: 'Codex',
      command: 'npm test',
      cwd: '/repo',
      actionType: 'shell',
      riskLevel: 'medium',
      riskReasons: [],
      status: 'pending',
      decisionNote: null,
      output: null,
      exitCode: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      resolvedAt: null,
    };

    await render(
      h(ChatPane, {
        room,
        agents: [codex],
        messages: [],
        pendingApprovals: [approval],
        streamingByAgent: {},
        onSendMessage: vi.fn(),
        onQuickApprove,
        onQuickReject: vi.fn(),
        onJumpToApprovals: vi.fn(),
      })
    );

    const approveBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Approve')
    )!;
    await act(async () => {
      approveBtn.click();
    });
    expect(approveBtn.getAttribute('aria-busy')).toBe('true');
    expect(approveBtn.disabled).toBe(true);
    await act(async () => {
      approveBtn.click();
    });
    expect(onQuickApprove).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst();
    });
  });
});
