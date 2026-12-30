// @vitest-environment jsdom
import React, { act, createElement as h, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/renderer/i18n';
import { AgentAvatar } from '../src/renderer/components/AgentAvatar';
import {
  ModalSkeleton,
  PaneSkeleton,
  SettingsSkeleton,
  TerminalSkeleton,
  SettingsView,
  TerminalPane,
  DeferredSettingsView,
  DeferredTerminalPane,
  DeferredDiffReviewModal,
  DeferredCreateRoomWizard,
  DeferredCreateProjectModal,
  DeferredRemoteRoomView,
  DeferredWorkspaceHandoffModal,
  DeferredAttentionCenter,
  DeferredCommandMenu,
  DeferredTaskReview,
  DeferredConnectModal,
  DeferredAgentModal,
  DeferredJoinRemoteModal,
  DeferredRoomSettingsModal,
  DeferredDiffModal,
  DeferredPromoteScratchModal,
} from '../src/renderer/components/DeferredPanes';
import {
  LiveElapsedTimer,
  PresenceTransition,
} from '../src/renderer/components/MotionPrimitives';
import { TahoeMenu, type TahoeMenuEntry } from '../src/renderer/components/TahoeMenu';
import {
  FluidHoverList,
  TahoeButton,
  type TahoeButtonVariant,
} from '../src/renderer/components/TahoePrimitives';
import {
  WorkbenchTabBar,
  renderWorkbenchFileIcon,
} from '../src/renderer/components/WorkbenchTabBar';
import { TaskReview } from '../src/renderer/components/Workspace';
import type { RoomSnapshot, TaskItem } from '../src/shared/types';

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
    if (this.open) throw new DOMException('Already open', 'InvalidStateError');
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (result = '') {
    this.returnValue = result;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function luminance(hex: string): number {
  const [r, g, b] = hex
    .replace('#', '')
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function blendRgbaOnHex(rgba: string, bgHex: string): string {
  const match = rgba.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!match) return bgHex;
  const fg = [Number(match[1]), Number(match[2]), Number(match[3])];
  const alpha = match[4] !== undefined ? Number(match[4]) : 1;
  const bg = bgHex
    .replace('#', '')
    .match(/../g)!
    .map((x) => parseInt(x, 16));
  const out = fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)));
  return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('');
}

describe('Design tokens, Light/Dark parity & CSS hygiene', () => {
  const css = readFileSync('src/renderer/index.css', 'utf8');

  it('restores neutral zero-blue Light surface ladder and removes Light inspector flattening override', () => {
    const lightBlock = css.split(':root {')[1].split('}')[0];
    expect(lightBlock).toContain('--ag-surface: #fbfbfb;');
    expect(lightBlock).toContain('--ag-canvas: #ffffff;');
    expect(lightBlock).toContain('--ag-subtle: #f3f3f3;');
    expect(lightBlock).toContain('--ag-elevated: #ffffff;');
    expect(lightBlock).toContain('accent-color: var(--ag-highlight);');
    expect(css).not.toMatch(/html:not\(\.dark\)\s*\.ukihashi-inspector-in\s*\{[^}]*--ag-surface/);
    expect(css).not.toContain('#3b82f6');
    for (const selector of [':root', 'html.dark']) {
      const theme = css.split(selector + ' {')[1].split('}')[0];
      for (const token of ['canvas', 'surface', 'subtle', 'elevated', 'floating']) {
        const hex = theme.match(new RegExp(`--ag-${token}:\\s*(#[0-9a-fA-F]{6});`))?.[1];
        expect(hex).toBeTruthy();
        const r = parseInt(hex!.slice(1, 3), 16);
        const b = parseInt(hex!.slice(5, 7), 16);
        expect(b).toBeLessThanOrEqual(r);
      }
    }
  });

  it('meets WCAG AA (>= 4.5:1) for semantic status tokens across all Light & Dark surfaces', () => {
    for (const selector of [':root', 'html.dark']) {
      const theme = css.split(selector + ' {')[1].split('}')[0];
      const getToken = (name: string) =>
        theme.match(new RegExp(`--ag-${name}:\\s*([^;]+);`))?.[1]?.trim() ?? '';

      expect(getToken('backdrop')).toMatch(/^rgba\(/);
      const surfaces = ['canvas', 'surface', 'subtle', 'elevated', 'floating'].map(getToken);
      for (const role of ['danger', 'success', 'warning'] as const) {
        const fg = getToken(`${role}-text`);
        const bgTint = getToken(`${role}-bg`);
        expect(fg).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(bgTint).toMatch(/^rgba\(/);
        for (const surface of surfaces) {
          expect(contrastRatio(fg, surface)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(fg, blendRgbaOnHex(bgTint, surface))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('defines consistent disabled/aria-busy rules for all 6 button roles and gates fluid-pill will-change', () => {
    for (const role of ['primary', 'destructive', 'secondary', 'tertiary', 'solid', 'ghost']) {
      expect(css).toContain(`.ukihashi-btn-${role}:disabled:not([aria-busy='true'])`);
      expect(css).toContain(`.ukihashi-btn-${role}[aria-busy='true']`);
    }
    expect(css).not.toContain('will-change: transform, width, height, opacity');
    expect(css).toContain(".ukihashi-fluid-pill[data-visible='true']");
    expect(css).toContain('will-change: transform, opacity');
    expect(css).toContain('html.ukihashi-window-hidden');
  });

  it('includes a synchronous anti-flash theme script in index.html', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('window.ukihashi.initialTheme');
    expect(html).toContain("localStorage.getItem('ukihashi:theme')");
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain("documentElement.classList.toggle('dark'");
  });
});

describe('TahoeButton & FluidHoverList', () => {
  it('omits ukihashi-press, uses ukihashi-btn-ghost, and preserves aria-busy opacity semantics', async () => {
    const variants: TahoeButtonVariant[] = [
      'primary',
      'solid',
      'secondary',
      'tertiary',
      'ghost',
      'destructive',
    ];
    await render(
      h(
        'div',
        null,
        variants.map((variant) =>
          h(TahoeButton, { key: variant, variant, loading: variant === 'ghost' }, variant)
        )
      )
    );
    const buttons = Array.from(document.querySelectorAll('button'));
    expect(buttons).toHaveLength(6);
    for (let i = 0; i < variants.length; i++) {
      expect(buttons[i].className).not.toContain('ukihashi-press');
      expect(buttons[i].className).not.toContain('disabled:not-aria-busy');
      expect(buttons[i].className).toContain(`ukihashi-btn-${variants[i]}`);
    }
    const ghost = buttons[4];
    expect(ghost.disabled).toBe(true);
    expect(ghost.getAttribute('aria-busy')).toBe('true');
  });

  it('glides smoothly across controlled activeId updates without 1-rAF snap abort and clears on ancestor scroll', async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    function ControlledDemo({ activeId }: { activeId: string }) {
      return h(FluidHoverList, {
        activeId,
        children: [
          h('button', { key: 'a', 'data-fluid-item': '', 'data-fluid-id': 'a' }, 'A'),
          h('button', { key: 'b', 'data-fluid-item': '', 'data-fluid-id': 'b' }, 'B'),
        ],
      });
    }

    const mockRect = (y: number) =>
      ({
        left: 0,
        top: y,
        width: 120,
        height: 32,
        right: 120,
        bottom: y + 32,
        x: 0,
        y,
        toJSON: () => ({}),
      }) as DOMRect;

    await render(h(ControlledDemo, { activeId: 'a' }));
    const container = document.querySelector<HTMLElement>('.relative')!;
    const btnA = document.querySelector<HTMLElement>('[data-fluid-id="a"]')!;
    const btnB = document.querySelector<HTMLElement>('[data-fluid-id="b"]')!;
    container.getBoundingClientRect = () => mockRect(0);
    btnA.getBoundingClientRect = () => mockRect(0);
    btnB.getBoundingClientRect = () => mockRect(36);

    // Flush initial rAF (since jsdom initial rect was 0 before mock)
    await act(async () => {
      while (rafCallbacks.length) rafCallbacks.shift()!(16);
    });

    const pill = document.querySelector<HTMLElement>('.ukihashi-fluid-pill')!;
    expect(pill.getAttribute('data-visible')).toBe('true');
    expect(pill.getAttribute('data-snap')).toBe('true');

    // Switch activeId from 'a' -> 'b': should glide (data-snap="false") and NOT schedule a snap rAF
    await render(h(ControlledDemo, { activeId: 'b' }));
    expect(pill.getAttribute('data-snap')).toBe('false');
    expect(rafCallbacks).toHaveLength(0);

    // Uncontrolled mode clears hovered pill when an ancestor scrolls
    await render(
      h(
        'div',
        { id: 'scroll-parent' },
        h(FluidHoverList, {
          children: h('button', { 'data-fluid-item': '', 'data-fluid-id': 'row' }, 'Row'),
        })
      )
    );
    const parent = document.getElementById('scroll-parent')!;
    const uncContainer = parent.querySelector<HTMLElement>('.relative')!;
    const row = parent.querySelector<HTMLElement>('[data-fluid-id="row"]')!;
    uncContainer.getBoundingClientRect = () => mockRect(0);
    row.getBoundingClientRect = () => mockRect(0);

    await act(async () => {
      row.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    });
    const uncPill = parent.querySelector<HTMLElement>('.ukihashi-fluid-pill')!;
    expect(uncPill.getAttribute('data-visible')).toBe('true');

    await act(async () => {
      parent.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    expect(uncPill.getAttribute('data-visible')).toBe('false');
  });
});

describe('MotionPrimitives & AgentAvatar', () => {
  it('keeps PresenceTransition mounted during crisp exit and unmounts afterwards', async () => {
    vi.useFakeTimers();
    await render(h(PresenceTransition, { open: true, variant: 'popover', children: h('span', null, 'Hi') }));
    expect(document.body.textContent).toContain('Hi');
    expect(document.querySelector('.ukihashi-popover')).toBeTruthy();

    await render(h(PresenceTransition, { open: false, variant: 'popover', children: h('span', null, 'Hi') }));
    expect(document.querySelector('.ukihashi-popover-exit')).toBeTruthy();
    expect(document.body.textContent).toContain('Hi');

    await act(async () => {
      vi.advanceTimersByTime(70);
    });
    expect(document.body.textContent).not.toContain('Hi');
  });

  it('shares a single 1s interval across multiple LiveElapsedTimer instances', async () => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const now = Date.now();

    await render(
      h(
        'div',
        null,
        h(LiveElapsedTimer, { since: now - 5000 }),
        h(LiveElapsedTimer, { since: now - 65000 }),
        h(LiveElapsedTimer, { since: now - 1000 })
      )
    );
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('5s');
    expect(document.body.textContent).toContain('1m 05s');

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(document.body.textContent).toContain('7s');
    expect(document.body.textContent).toContain('1m 07s');

    await render(null);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  });

  it('renders AgentAvatar with semantic fallback, calm listening dot, and quiet working mode', async () => {
    await render(
      h(
        'div',
        null,
        h(AgentAvatar, { name: 'Alpha', status: 'listening' }),
        h(AgentAvatar, { name: 'Beta', status: 'working' }),
        h(AgentAvatar, { name: 'Gamma', status: 'working', quiet: true })
      )
    );
    expect(document.body.innerHTML).not.toContain('#525252');
    expect(document.querySelector('.ukihashi-ping-soft')).toBeNull();
    expect(document.querySelector('.ukihashi-avatar-working')).toBeNull();
    // Non-quiet working shows single OneLight breathing dot; quiet working suppresses animation
    expect(document.querySelectorAll('.ukihashi-one-light')).toHaveLength(1);
  });
});

describe('WorkbenchTabBar', () => {
  it('renders valid ARIA without nested buttons, supports roving keyboard nav, wheel scroll, and close actions', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const items = [
      { id: 'chat', label: 'Discussion', closable: false, icon: renderWorkbenchFileIcon('README.md') },
      { id: 'file', label: 'index.ts', closable: true, icon: renderWorkbenchFileIcon('index.ts') },
      { id: 'img', label: 'hero.png', closable: true, icon: renderWorkbenchFileIcon('hero.png') },
    ];

    await render(
      h(WorkbenchTabBar, {
        items,
        activeId: 'chat',
        ariaLabel: 'Workbench tabs',
        onSelect,
        onClose,
      })
    );

    const tablist = document.querySelector('[role="tablist"]') as HTMLElement;
    expect(tablist).toBeTruthy();
    // Zero nested buttons inside role="tab"
    expect(document.querySelector('[role="tab"] button, button button')).toBeNull();

    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expect(tabs[0].tabIndex).toBe(0);
    expect(tabs[1].tabIndex).toBe(-1);

    // Roving keyboard nav: ArrowRight -> file, End -> img, ArrowLeft -> file, Home -> chat
    await act(async () => {
      tabs[0].focus();
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(onSelect).toHaveBeenLastCalledWith('file');

    await act(async () => {
      tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(onSelect).toHaveBeenLastCalledWith('img');

    await act(async () => {
      tabs[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(onSelect).toHaveBeenLastCalledWith('chat');

    // Close button uses group-focus-within:opacity-100
    const closeFile = document.querySelector<HTMLButtonElement>('button[aria-label="Close index.ts"]')!;
    expect(closeFile.className).toContain('group-focus-within:opacity-100');
    await act(async () => closeFile.click());
    expect(onClose).toHaveBeenCalledWith('file');

    // Horizontal wheel scrolling converts deltaY -> scrollLeft when overflowing
    Object.defineProperties(tablist, {
      scrollWidth: { value: 600, configurable: true },
      clientWidth: { value: 200, configurable: true },
    });
    tablist.scrollLeft = 0;
    await act(async () => {
      tablist.dispatchEvent(new WheelEvent('wheel', { deltaY: 48, cancelable: true }));
    });
    expect(tablist.scrollLeft).toBe(48);

    // Activating the rightmost tab flushes scrollLeft to maxScroll so its × close button is never clipped/masked
    await render(
      h(WorkbenchTabBar, {
        items,
        activeId: 'img',
        ariaLabel: 'Workbench tabs',
        onSelect,
        onClose,
      })
    );
    expect(tablist.scrollLeft).toBe(400);
    expect(tablist.style.maskImage).not.toContain('calc(100% - 18px)');
  });
});

describe('TahoeMenu', () => {
  it('supports keyboard nav skipping disabled items, returns focus on Escape, and ignores internal scroll', async () => {
    const onAlpha = vi.fn();
    const onDanger = vi.fn();

    function MenuHarness() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement | null>(null);
      const items: TahoeMenuEntry[] = [
        { id: 'alpha', label: 'Alpha', shortcut: '⌘A', onSelect: onAlpha },
        { id: 'disabled', label: 'Disabled', disabled: true, onSelect: vi.fn() },
        { type: 'separator' },
        { id: 'danger', label: 'Delete', tone: 'danger', onSelect: onDanger },
      ];
      return h(
        'div',
        { id: 'outer-scroll' },
        h(
          'button',
          { ref: triggerRef, id: 'trigger', onClick: () => setOpen((v) => !v) },
          'Open'
        ),
        h(TahoeMenu, {
          open,
          onClose: () => setOpen(false),
          triggerRef,
          items,
          ariaLabel: 'Actions',
        })
      );
    }

    vi.useFakeTimers();
    await render(h(MenuHarness));
    const trigger = document.getElementById('trigger') as HTMLButtonElement;
    await act(async () => trigger.click());

    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).toBeTruthy();
    const menuItems = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(menuItems).toHaveLength(3);

    // ArrowDown focuses Alpha; second ArrowDown skips Disabled and focuses Delete
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(menuItems[0]);

    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(menuItems[2]);

    // Scrolling inside the menu MUST NOT close it
    await act(async () => {
      menu.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    expect(menu.getAttribute('data-state')).toBe('open');

    // Escape closes menu and returns focus to trigger
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.activeElement).toBe(trigger);
    await act(async () => {
      vi.advanceTimersByTime(75);
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();

    // Reopen and verify scrolling ancestor container closes menu
    await act(async () => trigger.click());
    expect(document.querySelector('[role="menu"]')?.getAttribute('data-state')).toBe('open');
    await act(async () => {
      document.getElementById('outer-scroll')!.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    expect(document.querySelector('[role="menu"]')?.getAttribute('data-state')).toBe('closed');
  });
});

describe('TaskReview & DeferredPanes', () => {
  it('renders TaskReview with Tahoe floating dialog, semantic tokens, and no ideographic space', async () => {
    const task = {
      id: 't1',
      roomId: 'r1',
      title: 'Polish review dialog',
      description: 'Verify Tahoe upgrade',
      status: 'review',
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:30:00Z',
    } as TaskItem;
    const snapshot = {
      tasks: [task],
      agents: [],
      worktrees: [],
      messages: [],
    } as unknown as RoomSnapshot;

    let finishUpdate!: () => void;
    vi.stubGlobal('ukihashi', {
      updateTask: () => new Promise<void>((resolve) => {
        finishUpdate = resolve;
      }),
    });

    const onClose = vi.fn();
    await render(h(TaskReview, { snapshot, task, onClose }));

    const dialog = document.querySelector('dialog.task-review')!;
    expect(dialog.className).toContain('ukihashi-floating');
    expect(dialog.className).toContain('ukihashi-popover');
    expect(dialog.className).toContain('rounded-2xl');
    expect(document.getElementById('review-title')!.textContent).not.toContain('\u3000');
    expect(dialog.innerHTML).not.toContain('bg-amber-500/10');
    expect(dialog.innerHTML).toContain('var(--ag-warning-bg)');

    const acceptBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Accept')
    )!;
    expect(acceptBtn.className).toContain('ukihashi-btn-primary');

    // Trigger accept and verify aria-busy loading state stays set while in-flight
    await act(async () => acceptBtn.click());
    expect(acceptBtn.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      finishUpdate();
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('exports geometry-matched skeleton fallbacks and all lazy DeferredPanes wrappers', async () => {
    await render(
      h(
        'div',
        null,
        h(PaneSkeleton),
        h(SettingsSkeleton),
        h(TerminalSkeleton),
        h(ModalSkeleton, { size: 'wide' })
      )
    );
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(4);
    expect(document.querySelectorAll('.ukihashi-skeleton').length).toBeGreaterThanOrEqual(12);

    // Verify all backward-compatible & expanded exports are functions
    for (const fn of [
      SettingsView,
      TerminalPane,
      DeferredSettingsView,
      DeferredTerminalPane,
      DeferredDiffReviewModal,
      DeferredCreateRoomWizard,
      DeferredCreateProjectModal,
      DeferredRemoteRoomView,
      DeferredWorkspaceHandoffModal,
      DeferredAttentionCenter,
      DeferredCommandMenu,
      DeferredTaskReview,
      DeferredConnectModal,
      DeferredAgentModal,
      DeferredJoinRemoteModal,
      DeferredRoomSettingsModal,
      DeferredDiffModal,
      DeferredPromoteScratchModal,
    ]) {
      expect(typeof fn).toBe('function');
    }
  });
});
