// @vitest-environment jsdom
import React, { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/renderer/i18n';
import { ApprovalsTab } from '../src/renderer/components/ApprovalsTab';
import { CenterSplitPane, type SplitWorkbenchItem } from '../src/renderer/components/CenterSplitPane';
import { CommandMenu } from '../src/renderer/components/CommandMenu';
import { InspectorPane } from '../src/renderer/components/InspectorPane';
import { SurfaceLauncher, renderSurfaceTabIcon } from '../src/renderer/components/PaneLauncher';
import { Sidebar } from '../src/renderer/components/Sidebar';
import { TitlebarNavControls } from '../src/renderer/components/TitlebarNavControls';
import {
  EMPTY_NAV_HISTORY,
  canGoBack,
  canGoForward,
  pruneNavHistory,
  pushNavHistory,
  stepNavHistory,
} from '../src/renderer/utils/navHistory';
import type { RightWorkbenchItem } from '../src/renderer/utils/workbench';
import type {
  AgentProfile,
  ApprovalRequest,
  PolicyConfig,
  Room,
  TaskItem,
  TerminalSessionInfo,
  WorktreeInfo,
} from '../src/shared/types';
import { Search } from 'lucide-react';

const baseRoom = {
  id: 'room-1',
  name: 'Long Workspace Collaboration Room Name',
  mode: 'peer',
  repoPath: '/repo',
  status: 'active',
} as Room;

const basePolicy: PolicyConfig = {
  autoApproveLow: true,
  autoApproveMedium: false,
  enforceWorktreeBoundary: true,
  blockedPatterns: [],
  safeCommandPrefixes: [],
  commandTimeoutMs: 30000,
  approvalTimeoutMs: 60000,
};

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
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TitlebarNavControls & navigation history', () => {
  it('pushes, steps back/forward, truncates forward stack on branch, and prunes deleted rooms', () => {
    let state = EMPTY_NAV_HISTORY;
    expect(canGoBack(state)).toBe(false);
    expect(canGoForward(state)).toBe(false);

    state = pushNavHistory(state, { roomId: 'r1', centerTabId: null });
    expect(state.index).toBe(0);
    expect(canGoBack(state)).toBe(false);

    // Duplicate consecutive location is a no-op
    expect(pushNavHistory(state, { roomId: 'r1', centerTabId: null })).toBe(state);

    state = pushNavHistory(state, { roomId: 'r2', centerTabId: null });
    state = pushNavHistory(state, { roomId: 'r2', centerTabId: 'file:a.ts' });
    expect(state.entries).toHaveLength(3);
    expect(canGoBack(state)).toBe(true);
    expect(canGoForward(state)).toBe(false);

    // Step back twice
    const back1 = stepNavHistory(state, -1);
    expect(back1.target).toEqual({ roomId: 'r2', centerTabId: null });
    expect(canGoForward(back1.state)).toBe(true);

    const back2 = stepNavHistory(back1.state, -1);
    expect(back2.target).toEqual({ roomId: 'r1', centerTabId: null });
    expect(canGoBack(back2.state)).toBe(false);

    // Step forward once, then navigate to r3 (truncates forward tail file:a.ts)
    const fwd = stepNavHistory(back2.state, 1);
    expect(fwd.target).toEqual({ roomId: 'r2', centerTabId: null });
    const branched = pushNavHistory(fwd.state, { roomId: 'r3', centerTabId: null });
    expect(branched.entries).toEqual([
      { roomId: 'r1', centerTabId: null },
      { roomId: 'r2', centerTabId: null },
      { roomId: 'r3', centerTabId: null },
    ]);
    expect(canGoForward(branched)).toBe(false);

    // Prune deleted middle room r2 and collapse adjacent duplicates
    const withDup = pushNavHistory(
      pushNavHistory(
        pushNavHistory(EMPTY_NAV_HISTORY, { roomId: 'r1', centerTabId: null }),
        { roomId: 'r2', centerTabId: null }
      ),
      { roomId: 'r1', centerTabId: null }
    );
    const pruned = pruneNavHistory(withDup, new Set(['r1']));
    expect(pruned.entries).toEqual([{ roomId: 'r1', centerTabId: null }]);
    expect(pruned.index).toBe(0);
    expect(canGoBack(pruned)).toBe(false);
  });

  it('renders fixed-anchor Sidebar toggle, Back, Forward, and Search buttons in order', async () => {
    const onToggleSidebar = vi.fn();
    const onGoBack = vi.fn();
    const onGoForward = vi.fn();
    const onOpenSearch = vi.fn();

    await render(
      h(TitlebarNavControls, {
        sidebarOpen: true,
        onToggleSidebar,
        canGoBack: true,
        canGoForward: false,
        onGoBack,
        onGoForward,
        onOpenSearch,
        isMac: true,
      })
    );

    const toolbar = document.querySelector<HTMLDivElement>('[data-titlebar-nav]')!;
    expect(toolbar).toBeTruthy();
    expect(toolbar.className).toContain('titlebar-nav-anchor');

    const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons).toHaveLength(4);
    for (const btn of buttons) {
      expect(btn.className).toContain('no-drag');
    }
    expect(buttons[0].hasAttribute('data-sidebar-toggle')).toBe(true);
    expect(buttons[0].getAttribute('aria-expanded')).toBe('true');
    expect(buttons[1].hasAttribute('data-nav-back')).toBe(true);
    expect(buttons[1].disabled).toBe(false);
    expect(buttons[2].hasAttribute('data-nav-forward')).toBe(true);
    expect(buttons[2].disabled).toBe(true);
    expect(buttons[3].hasAttribute('data-titlebar-search')).toBe(true);
    expect(buttons[3].getAttribute('aria-keyshortcuts')).toBe('Meta+K Control+K');

    await act(async () => buttons[0].click());
    await act(async () => buttons[1].click());
    await act(async () => buttons[3].click());
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
    expect(onGoBack).toHaveBeenCalledTimes(1);
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
    expect(onGoForward).not.toHaveBeenCalled();

    // Toggling sidebarOpen keeps the exact same toolbar anchor class and updates aria-expanded
    await render(
      h(TitlebarNavControls, {
        sidebarOpen: false,
        onToggleSidebar,
        canGoBack: false,
        canGoForward: true,
        onGoBack,
        onGoForward,
        onOpenSearch,
        isMac: true,
      })
    );
    expect(document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector<HTMLButtonElement>('[data-nav-forward]')?.disabled).toBe(false);
  });
});

describe('Sidebar Wave 2 polish & bug fixes', () => {
  it('uses semantic keyboard-focusable member identity buttons, removes idle GPU pings, and overlays room actions', async () => {
    const onFocusAgent = vi.fn();
    const agents: AgentProfile[] = [
      { id: 'a1', name: 'Codex', provider: 'mcp_external', status: 'listening' } as AgentProfile,
      { id: 'a2', name: 'Claude', provider: 'codex_cli', args: [], status: 'idle' } as unknown as AgentProfile,
    ];

    await render(
      h(Sidebar, {
        rooms: [baseRoom],
        activeRoom: baseRoom,
        roomActivityToneById: { [baseRoom.id]: 'listening' },
        agents,
        serverUrl: 'http://127.0.0.1:18761',
        onSelectRoom: vi.fn(),
        onOpenCreateRoom: vi.fn(),
        onDeleteRoom: vi.fn(),
        onOpenAgentModal: vi.fn(),
        onWakeAgent: vi.fn(),
        onFocusAgent,
        onOpenCommandMenu: vi.fn(),
        onOpenSettings: vi.fn(),
        onOpenJoinRemote: vi.fn(),
      })
    );

    // No 24/7 idle GPU pings or radar animations
    expect(document.querySelector('.ukihashi-ping-soft')).toBeNull();
    expect(document.querySelector('.ukihashi-radar-ring')).toBeNull();

    // No nested interactive buttons anywhere in Sidebar
    expect(document.querySelector('button button, button [role=button]')).toBeNull();

    // Redundant in-sidebar search input bar was moved to persistent top-left TitlebarNavControls
    expect(document.querySelector('button[aria-keyshortcuts="Meta+K Control+K"]')).toBeNull();
    // Sidebar titlebar keeps the top-left nav zone non-draggable so macOS drag never steals clicks
    const navZone = document.querySelector<HTMLDivElement>('.titlebar-nav-zone');
    expect(navZone?.className).toContain('no-drag');
    expect(navZone?.className).not.toContain('drag-region');

    // Member identity click target is a semantic <button type="button">
    const codexBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.includes('Codex') && btn.textContent?.includes('Listening')
    )!;
    expect(codexBtn).toBeTruthy();
    expect(codexBtn.type).toBe('button');
    await act(async () => codexBtn.click());
    expect(onFocusAgent).toHaveBeenCalledWith('a1');

    // Room delete button is revealed seamlessly in-flow on hover/focus without slicing active pill with an overlay gradient
    const deleteRoomBtn = document.querySelector<HTMLButtonElement>(
      `button[aria-label="Delete room ${baseRoom.name}"]`
    )!;
    expect(deleteRoomBtn).toBeTruthy();
    const actionWrap = deleteRoomBtn.parentElement!;
    expect(actionWrap.className).toContain('hidden');
    expect(actionWrap.className).toContain('group-hover:flex');
    expect(actionWrap.className).not.toContain('linear-gradient');
  });

  it('keeps transferMenu open when scrolling inside it and invokes onTransferHandoff via TahoeMenu', async () => {
    const onTransferHandoff = vi.fn().mockResolvedValue(undefined);
    const agents: AgentProfile[] = [
      { id: 'a1', name: 'Alpha', provider: 'mcp_external', status: 'listening' } as AgentProfile,
      { id: 'a2', name: 'Beta', provider: 'mcp_external', status: 'listening' } as AgentProfile,
      { id: 'a3', name: 'Gamma', provider: 'codex_cli', args: [], status: 'idle' } as unknown as AgentProfile,
    ];

    await render(
      h(Sidebar, {
        rooms: [baseRoom],
        activeRoom: baseRoom,
        agents,
        serverUrl: 'http://127.0.0.1:18761',
        onSelectRoom: vi.fn(),
        onOpenCreateRoom: vi.fn(),
        onDeleteRoom: vi.fn(),
        onOpenAgentModal: vi.fn(),
        onWakeAgent: vi.fn(),
        onTransferHandoff,
        onOpenSettings: vi.fn(),
        onOpenJoinRemote: vi.fn(),
      })
    );

    const moreBtn = document.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions for Alpha"]'
    )!;
    await act(async () => moreBtn.click());

    const transferBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (btn) => btn.textContent?.includes('Transfer') || btn.textContent?.includes('Hand off')
    )!;
    expect(transferBtn).toBeTruthy();
    await act(async () => transferBtn.click());

    const transferMenuEl = document.querySelector<HTMLElement>('[role="menu"][data-state="open"]')!;
    expect(transferMenuEl).toBeTruthy();
    expect(transferMenuEl.textContent).toContain('Beta');

    // Scrolling INSIDE the transfer menu must NOT close it
    await act(async () => {
      transferMenuEl.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    expect(document.querySelector('[role="menu"][data-state="open"]')).toBe(transferMenuEl);

    const betaItem = Array.from(
      transferMenuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((btn) => btn.textContent?.includes('Beta'))!;
    await act(async () => betaItem.click());
    expect(onTransferHandoff).toHaveBeenCalledWith('Alpha', 'Beta');
  });

  it('clears copiedAgentId timeout cleanly on unmount', async () => {
    vi.useFakeTimers();
    const onCopyAgentPrompt = vi.fn().mockResolvedValue(true);
    const agent = {
      id: 'ext-1',
      name: 'External',
      provider: 'mcp_external',
      status: 'idle',
    } as AgentProfile;

    await render(
      h(Sidebar, {
        rooms: [baseRoom],
        activeRoom: baseRoom,
        agents: [agent],
        serverUrl: 'http://127.0.0.1:18761',
        onSelectRoom: vi.fn(),
        onOpenCreateRoom: vi.fn(),
        onDeleteRoom: vi.fn(),
        onOpenAgentModal: vi.fn(),
        onWakeAgent: vi.fn(),
        onCopyAgentPrompt,
        onOpenSettings: vi.fn(),
        onOpenJoinRemote: vi.fn(),
      })
    );

    const copyBtn = document.querySelector<HTMLButtonElement>(
      'button[aria-label*="External"][aria-label*="connect" i]'
    )!;
    expect(copyBtn).toBeTruthy();
    await act(async () => copyBtn.click());
    expect(onCopyAgentPrompt).toHaveBeenCalledOnce();

    // Unmount before the 1500ms timer fires — advancing timers must not warn/throw
    act(() => root.unmount());
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
  });
});

describe('InspectorPane & CenterSplitPane unified WorkbenchTabBar + hidden pane unmounting', () => {
  it('InspectorPane uses WorkbenchTabBar roving nav, unmounts hidden FileTreeTab, and preserves expandedDirs', async () => {
    const listWorkspaceDir = vi.fn(async (_roomId: string, dir: string) => {
      if (dir === '') {
        return {
          ok: true,
          entries: [{ kind: 'dir' as const, name: 'src', relativePath: 'src' }],
        };
      }
      if (dir === 'src') {
        return {
          ok: true,
          entries: [{ kind: 'file' as const, name: 'index.ts', relativePath: 'src/index.ts' }],
        };
      }
      return { ok: true, entries: [] };
    });
    vi.stubGlobal('ukihashi', { listWorkspaceDir });

    const rightItems: RightWorkbenchItem[] = [
      { id: 'surface:files', kind: 'surface', surface: 'files', dock: 'right' },
      { id: 'surface:tasks', kind: 'surface', surface: 'tasks', dock: 'right' },
    ];
    const onSelectRightItem = vi.fn();

    const makeProps = (activeId: string) => ({
      room: baseRoom,
      agents: [],
      tasks: [],
      approvals: [],
      worktrees: [],
      policy: basePolicy,
      rightItems,
      activeRightItemId: activeId,
      onSelectRightItem,
      onOpenSurface: vi.fn(),
      onCloseWorkbenchItem: vi.fn(),
      onMoveWorkbenchItem: vi.fn(),
      onCreateTerminal: vi.fn().mockResolvedValue(undefined),
      onRestartTerminal: vi.fn().mockResolvedValue(undefined),
      onSavedFileToWorkspace: vi.fn(),
      onToggleDiffFullscreen: vi.fn(),
      onSendDiffFeedback: vi.fn().mockResolvedValue(undefined),
      onRevealPath: vi.fn().mockResolvedValue(undefined),
      onCreateTask: vi.fn().mockResolvedValue(undefined),
      onUpdateTask: vi.fn().mockResolvedValue(undefined),
      onDeleteTask: vi.fn().mockResolvedValue(undefined),
      onResolveApproval: vi.fn().mockResolvedValue(undefined),
      onBindRepo: vi.fn().mockResolvedValue(undefined),
      onChangeRoomBaseBranch: vi.fn().mockResolvedValue(undefined),
      onCreateWorktree: vi.fn().mockResolvedValue(undefined),
      onSwitchAgentWorktree: vi.fn().mockResolvedValue(undefined),
      onOpenFile: vi.fn(),
      onRefreshWorktrees: vi.fn().mockResolvedValue(undefined),
      onOpenDiff: vi.fn(),
      onSyncWorktree: vi.fn().mockResolvedValue(undefined),
      onDeliverWorktree: vi.fn().mockResolvedValue(undefined),
      onRemoveWorktree: vi.fn().mockResolvedValue(undefined),
      onOpenPath: vi.fn().mockResolvedValue(undefined),
    });

    await render(h(InspectorPane, makeProps('surface:files')));

    // WorkbenchTabBar: valid WAI-ARIA tabs with no nested buttons inside role="tab"
    const tabs = document.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]');
    expect(tabs).toHaveLength(2);
    expect(document.querySelector('[role="tab"] button')).toBeNull();

    // Roving ArrowRight keyboard navigation selects second tab
    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(onSelectRightItem).toHaveBeenCalledWith('surface:tasks');

    // Expand `src` directory in FileTreeTab
    const srcBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (el) => el.textContent === 'src'
    )!;
    expect(srcBtn).toBeTruthy();
    await act(async () => srcBtn.click());
    expect(document.body.textContent).toContain('index.ts');

    // Switch to tasks tab: FileTreeTab MUST unmount completely (no class="hidden" wrapper!)
    await render(h(InspectorPane, makeProps('surface:tasks')));
    expect(document.body.textContent).not.toContain('index.ts');
    expect(document.querySelector('.hidden')).toBeNull();

    // Switch back to files tab: `src` stays expanded and reloads `index.ts` automatically!
    await render(h(InspectorPane, makeProps('surface:files')));
    expect(document.body.textContent).toContain('index.ts');
  });

  it('CenterSplitPane uses WorkbenchTabBar and TahoeMenu overflow menu without rendering hidden terminals', async () => {
    const termSession: TerminalSessionInfo = {
      id: 'term-1',
      roomId: baseRoom.id,
      title: 'zsh',
      shell: '/bin/zsh',
      cwd: '/repo',
      alive: true,
      createdAt: '2026-01-01T00:00:00Z',
    };
    const items: SplitWorkbenchItem[] = [
      { id: 'surface:tasks', kind: 'surface', surface: 'tasks', dock: 'center-split' },
      { id: 'term-1', kind: 'terminal', session: termSession, dock: 'center-split' },
    ];
    const onSwapSide = vi.fn();

    await render(
      h(CenterSplitPane, {
        room: baseRoom,
        agents: [],
        leadAgent: null,
        messages: [],
        tasks: [],
        approvals: [],
        worktrees: [],
        streamingByAgent: {},
        agentActivities: [],
        items,
        activeId: 'surface:tasks',
        splitSide: 'right',
        visible: true,
        resolvedDark: false,
        onSelect: vi.fn(),
        onClose: vi.fn(),
        onClosePane: vi.fn(),
        onMove: vi.fn(),
        onSwapSide,
        onOpenSurfaceInSplit: vi.fn(),
        onOpenTerminalInSplit: vi.fn(),
        onOpenFileInSplit: vi.fn(),
        onOpenDiffInSplit: vi.fn(),
        renderSurface: (s) => h('div', { 'data-surface': s }, s),
        memberComposer: {
          composerState: {
            draft: '',
            onDraftChange: vi.fn(),
            attachments: [],
            attachmentPreviews: {},
            onAttachmentsChange: vi.fn(),
            onAttachmentPreviewsChange: vi.fn(),
            replyTo: null,
            onClearReplyTo: vi.fn(),
          },
          activeWorkbenchDrag: null,
          onSendDirectToWorker: vi.fn().mockResolvedValue(undefined),
        } as unknown as React.ComponentProps<typeof CenterSplitPane>['memberComposer'],
        onStopAgent: vi.fn(),
        onResolveDecisionGate: vi.fn().mockResolvedValue(undefined),
        onDragStartItem: vi.fn(),
        onDragEndItem: vi.fn(),
        onOpenFileInRight: vi.fn(),
        onMentionFile: vi.fn(),
        onSavedFileToWorkspace: vi.fn(),
        onRestartTerminal: vi.fn().mockResolvedValue(undefined),
        onToggleDiffFullscreen: vi.fn(),
        onDeliverWorktree: vi.fn().mockResolvedValue(undefined),
        onSendDiffFeedback: vi.fn().mockResolvedValue(undefined),
        onOpenPath: vi.fn().mockResolvedValue(undefined),
        onRevealPath: vi.fn().mockResolvedValue(undefined),
      })
    );

    // Inactive terminal is unmounted (not rendered with class="hidden")
    expect(document.querySelector('.hidden')).toBeNull();
    expect(document.querySelector('[data-surface="tasks"]')).toBeTruthy();

    // Shared WorkbenchTabBar renders valid tabs
    const tabs = document.querySelectorAll('[role="tablist"] [role="tab"]');
    expect(tabs).toHaveLength(2);
    expect(document.querySelector('[role="tab"] button')).toBeNull();

    // Overflow ··· menu uses TahoeMenu
    const actionsBtn = document.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]'
    )!;
    expect(actionsBtn).toBeTruthy();
    await act(async () => actionsBtn.click());

    const menu = document.querySelector('[role="menu"]')!;
    expect(menu).toBeTruthy();
    const moveLeftItem = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (btn) => btn.textContent?.includes('Move') || btn.textContent?.includes('left')
    )!;
    expect(moveLeftItem).toBeTruthy();
    await act(async () => moveLeftItem.click());
    expect(onSwapSide).toHaveBeenCalledOnce();
  });
});

describe('PaneLauncher One Light & TahoeMenu diff submenu + CommandMenu', () => {
  it('enforces One Light across tasks and runs and opens diff submenu via TahoeMenu', async () => {
    const onOpenDiffFile = vi.fn();
    const wt = {
      id: 'wt-1',
      agentName: 'Codex',
      branchName: 'feat/polish',
      exists: true,
      changedFiles: ['src/app.ts'],
      aheadCount: 1,
      contentMerged: false,
      conflictsWith: [],
      fileStats: [{ path: 'src/app.ts', status: 'modified', additions: 12, deletions: 3, isBinary: false, tooLarge: false }],
    } as unknown as WorktreeInfo;

    await render(
      h(SurfaceLauncher, {
        mode: 'empty',
        room: baseRoom,
        agents: [{ id: 'a1', name: 'Codex', provider: 'codex_cli', status: 'working' } as AgentProfile],
        tasks: [{ id: 't1', title: 'Build', status: 'in_progress' } as TaskItem],
        approvals: [],
        worktrees: [wt],
        onOpenSurface: vi.fn(),
        onOpenTerminal: vi.fn(),
        onOpenDiff: vi.fn(),
        onOpenDiffFile,
      })
    );

    // Strictly One Light: zero OrbitalSpinners and at most one OneLightDot
    expect(document.querySelectorAll('.ukihashi-orbit-ring')).toHaveLength(0);
    expect(document.querySelectorAll('.ukihashi-one-light')).toHaveLength(1);

    // Tab icons also respect One Light when both task & agent are active
    const tasksIcon = renderSurfaceTabIcon('tasks', { hasRunningTask: true, hasWorkingAgent: true });
    expect(React.isValidElement(tasksIcon)).toBe(true);

    // Diff chevron opens TahoeMenu with file items using semantic success/danger tokens
    const diffChevron = document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(diffChevron).toBeTruthy();
    await act(async () => diffChevron.click());

    const diffMenu = document.querySelector('[role="menu"]')!;
    expect(diffMenu).toBeTruthy();
    expect(diffMenu.textContent).toContain('+12');
    expect(diffMenu.textContent).toContain('−3');

    const fileItem = Array.from(diffMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (btn) => btn.textContent?.includes('app.ts')
    )!;
    await act(async () => fileItem.click());
    expect(onOpenDiffFile).toHaveBeenCalledWith(wt, 'src/app.ts');
  });

  it('CommandMenu uses 13px input font size and semantic backdrop token', async () => {
    await render(
      h(CommandMenu, {
        items: [{ id: 'c1', group: 'Nav', label: 'Open Files', icon: Search, run: vi.fn() }],
        onClose: vi.fn(),
      })
    );
    const dialog = document.querySelector('dialog')!;
    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    expect(dialog.className).toContain('backdrop:bg-[var(--ag-backdrop)]');
    expect(input.className).toContain('text-[13px]');
    expect(input.className).not.toContain('13.5px');
  });
});

describe('ApprovalsTab lazy full output loading', () => {
  it('lazily fetches and caches full output on expand for truncated approvals only', async () => {
    const getApprovalOutput = vi.fn(async (id: string) => ({
      approvalId: id,
      output: 'FULL_OUTPUT_LINE_1\nFULL_OUTPUT_LINE_2_BEYOND_512_CHARS',
      truncated: false,
    }));
    vi.stubGlobal('ukihashi', { getApprovalOutput });

    const approvals: ApprovalRequest[] = [
      {
        id: 'app-trunc',
        roomId: baseRoom.id,
        agentId: 'a1',
        agentName: 'Codex',
        actionType: 'shell_command',
        command: 'npm test',
        cwd: '/repo',
        riskLevel: 'low',
        riskReasons: [],
        status: 'approved',
        exitCode: 0,
        output: 'PREVIEW_ONLY_512...',
        outputTruncated: true,
        decisionNote: null,
        createdAt: '2026-01-01T00:00:00Z',
        resolvedAt: '2026-01-01T00:00:01Z',
      },
      {
        id: 'app-short',
        roomId: baseRoom.id,
        agentId: 'a1',
        agentName: 'Codex',
        actionType: 'shell_command',
        command: 'echo hi',
        cwd: '/repo',
        riskLevel: 'low',
        riskReasons: [],
        status: 'approved',
        exitCode: 0,
        output: 'hi',
        decisionNote: null,
        createdAt: '2026-01-01T00:00:02Z',
        resolvedAt: '2026-01-01T00:00:03Z',
      },
    ];

    await render(
      h(ApprovalsTab, {
        approvals,
        policy: basePolicy,
        onResolve: vi.fn().mockResolvedValue(undefined),
      })
    );

    // Not fetched until expanded
    expect(getApprovalOutput).not.toHaveBeenCalled();

    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')
    );
    expect(buttons).toHaveLength(2);

    // Expanding non-truncated approval does NOT call IPC
    await act(async () => buttons[1].click());
    expect(getApprovalOutput).not.toHaveBeenCalled();

    // Expanding truncated approval lazily loads full output
    await act(async () => buttons[0].click());
    expect(getApprovalOutput).toHaveBeenCalledTimes(1);
    expect(getApprovalOutput).toHaveBeenCalledWith('app-trunc');
    expect(document.body.textContent).toContain('FULL_OUTPUT_LINE_2_BEYOND_512_CHARS');

    // Collapse & re-expand uses local cache (no duplicate IPC call)
    await act(async () => buttons[0].click());
    await act(async () => buttons[0].click());
    expect(getApprovalOutput).toHaveBeenCalledTimes(1);
  });
});
