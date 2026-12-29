// @vitest-environment jsdom
import React, { act, createElement as h, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/renderer/i18n';
import { AttentionCenter } from '../src/renderer/components/AttentionCenter';
import { CommandMenu } from '../src/renderer/components/CommandMenu';
import { FileTreeTab } from '../src/renderer/components/FileTreeTab';
import { ModalBackdrop } from '../src/renderer/components/ModalBackdrop';
import { SurfaceLauncher } from '../src/renderer/components/PaneLauncher';
import { Collapsible } from '../src/renderer/components/MotionPrimitives';
import { confirmAction } from '../src/renderer/utils/confirm';
import { chatFontSize, workspaceLayout } from '../src/renderer/utils/layout';
import { DiffReviewModal } from '../src/renderer/components/DiffReviewModal';
import { TasksTab } from '../src/renderer/components/TasksTab';
import { CreateRoomModal } from '../src/renderer/components/CreateRoomWizard';
import { LocalConnectionSettings } from '../src/renderer/components/LocalConnectionSettings';
import { ErrorBoundary } from '../src/renderer/components/ErrorBoundary';
import { readFileSync } from 'node:fs';
import type { AgentProfile, DiscoveredAgent, PolicyConfig, Room, StorageInfo, TaskItem } from '../src/shared/types';

const room = { id: 'r1', repoPath: '/repo' } as Room;
let root: Root;
const render = (child: React.ReactNode) => act(async () => {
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
});

describe('workspace interaction regressions', () => {
  it('keeps the root and expanded child when refresh returns in reverse order', async () => {
    const pending = new Map<string, (name: string) => void>();
    vi.stubGlobal('ukihashi', {
      listWorkspaceDir: (_room: string, key: string) => new Promise(resolve => {
        pending.set(key, name => resolve({ ok: true, entries: [{
          kind: key ? 'file' : 'dir', name, relativePath: key ? key + '/' + name : name,
        }] }));
      }),
    });
    const finish = (key: string, name: string) => act(async () => { pending.get(key)!(name); });
    await render(h(FileTreeTab, { room, activeFilePath: null, onOpenFile: vi.fn(), onBindRepo: vi.fn(), onOpenPath: vi.fn() }));
    await finish('', 'src');
    const src = Array.from(document.querySelectorAll('button')).find(el => el.textContent === 'src')!;
    await act(async () => src.click());
    await finish('src', 'old.ts');
    expect(document.body.textContent).toContain('old.ts');
    const refresh = document.querySelector<HTMLButtonElement>('button[title="Refresh file tree"]')!;
    await act(async () => refresh.click());
    const stale = pending.get('src')!;
    await act(async () => refresh.click());
    await finish('src', 'fresh.ts');
    await act(async () => stale('stale.ts'));
    await finish('', 'src');
    expect(document.body.textContent).toContain('fresh.ts');
    expect(document.body.textContent).not.toContain('stale.ts');
  });

  it('opens and cancels a draft by clicking the left split context cell', async () => {
    const file = { path: 'src.ts', status: 'modified', additions: 1, deletions: 0 };
    vi.stubGlobal('ukihashi', {
      listWorktreeDiffFiles: async () => ({ files: [file], baseBranch: 'main', branchName: 'worker' }),
      getWorktreeFileDiff: async () => ({ ...file, patch: '@@ -1,1 +1,2 @@\n+new\n context' }),
    });
    const dirty = vi.fn(), close = vi.fn();
    await render(h(DiffReviewModal, { roomId: 'r1', agentId: 'worker', agentName: 'Worker',
      onSendFeedback: vi.fn(), onClose: close, onNotesChange: dirty }));
    const split = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent === 'Split')!;
    await act(async () => split.click());
    const context = Array.from(document.querySelectorAll('span')).find(el => el.textContent === 'context')!;
    await act(async () => context.parentElement!.querySelector('button')!.click());
    expect(document.querySelector('textarea')).not.toBeNull();
    expect(dirty).toHaveBeenLastCalledWith(true);
    const escape = () => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    escape();
    expect(close).not.toHaveBeenCalled();
    expect(dirty).toHaveBeenLastCalledWith(false);
    escape();
    expect(close).toHaveBeenCalledOnce();
  });

  it('renders wizard connection choices and task actions outside their selection buttons', async () => {
    const discovered = { id: 'codex', name: 'Codex', installed: true, binaryPath: '/bin/codex',
      capabilities: { mcpNative: true }, compliance: { level: 'official' } } as DiscoveredAgent;
    await render(h(CreateRoomModal, { discoveredAgents: [discovered], onClose: vi.fn(),
      onCreate: vi.fn(), onPickDirectory: vi.fn() }));
    const buttons = document.querySelectorAll<HTMLButtonElement>('[data-wizard-ignore-enter]');
    await act(async () => buttons[2].click());
    const select = document.querySelector('button[aria-pressed]')!;
    expect(select.parentElement!.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector('button button, button [role=button]')).toBeNull();
    const dispatch = vi.fn();
    await render(h(TasksTab, { room, tasks: [{ id: 'a', title: 'Task', status: 'todo',
      assignedAgentId: 'w', createdAt: new Date().toISOString() } as TaskItem],
      agents: [{ id: 'w', name: 'Worker', provider: 'mock', status: 'idle' } as AgentProfile],
      onCreateTask: vi.fn(), onDeleteTask: vi.fn(), onUpdateTask: vi.fn(), onDispatchTask: dispatch }));
    const send = document.querySelector<HTMLButtonElement>('button:has(.lucide-send)')!;
    await act(async () => send.click());
    expect(dispatch).toHaveBeenCalledOnce();
    expect(document.querySelector('button button, button [role=button]')).toBeNull();
  });

  it('leaves unconfigured clients as secondary actions without a clipped inner grid', async () => {
    vi.stubGlobal('ukihashi', { testMcpConnection: async () => ({ ok: true, checks: [] }) });
    const mcpClients = Array.from({ length: 8 }, (_, i) => ({ id: String(i), label: 'Agent ' + i, status: 'missing' }));
    await render(h(LocalConnectionSettings, { roomId: null, agents: [], mcpTelemetry: [], resolvedDark: true,
      storageInfo: { mcpClients } as StorageInfo }));
    const actions = Array.from(document.querySelectorAll('button')).filter(btn => btn.textContent === 'Configure');
    expect(actions).toHaveLength(8);
    for (const action of actions) {
      expect(action.className).not.toContain('--ag-primary-bg');
      expect(action.closest('.grid')?.className).not.toContain('max-h-');
    }
  });

  it('offers a reload after render failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const Broken = (): never => { throw new Error('test'); };
      await render(h(ErrorBoundary, { children: h(Broken) }));
      expect(document.querySelector('[role=alert] button')?.textContent).toBe('Reload');
    } finally { log.mockRestore(); }
  });

  it('meets AA contrast for muted text across both theme surfaces and for comic ink on paper', () => {
    const css = readFileSync('src/renderer/index.css', 'utf8');
    for (const selector of [':root', 'html.dark']) {
      const theme = css.split(selector + ' {')[1].split('}')[0];
      const luminance = (key: string) => {
        const rgb = theme.split('--ag-' + key + ': #')[1].slice(0, 6).match(/../g)!;
        const [r, g, b] = rgb.map(hex => parseInt(hex, 16) / 255).map(c =>
          c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
        return .2126 * r + .7152 * g + .0722 * b;
      };
      const check = (text: string, bg: string) => {
        const a = luminance(text), b = luminance(bg);
        expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5);
      };
      for (const bg of ['canvas', 'surface', 'elevated', 'subtle']) check('text-muted', bg);
      check('comic-ink', 'comic-paper');
    }
  });

  it.each(['command', 'attention'])('opens and cleans up %s under StrictMode', async kind => {
    const onClose = vi.fn();
    await render(h(StrictMode, null, kind === 'command'
      ? h(CommandMenu, { items: [], onClose })
      : h(AttentionCenter, { items: [], onClose, onVisit: vi.fn(), policy: {} as PolicyConfig })));
    const dialog = document.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    await render(null);
    expect(dialog.open).toBe(false);
  });

  it.each(['empty', 'popover'] as const)('blocks %s launcher shortcuts under modal and closes with Escape', async mode => {
    const open = vi.fn(), close = vi.fn();
    const launcher = h(SurfaceLauncher, { mode, room, agents: [], tasks: [], approvals: [], worktrees: [],
      enableShortcuts: true, onOpenTerminal: open, onOpenSurface: open, onOpenDiff: open });
    await render(h(React.Fragment, null, launcher, h(ModalBackdrop, { onClose: close, children: 'Dialog' })));
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeTruthy();
    const key = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key })); });
    for (const k of 'ftdkr') key(k);
    expect(open).not.toHaveBeenCalled();
    key('Escape');
    expect(close).toHaveBeenCalledOnce();
    await render(launcher);
    key('t');
    expect(open).toHaveBeenCalledOnce();
  });

  it('makes closed sections inert and confirmation opt-in', async () => {
    const section = (open: boolean) => h(Collapsible, { open, children: h('button', null, 'Action') });
    await render(section(false));
    expect(document.querySelector('[inert] button')).toBeTruthy();
    await render(section(true));
    expect(document.querySelector('[inert]')).toBeNull();
    const pending = confirmAction('Full access?');
    document.querySelector('dialog')!.close();
    expect(await pending).toBe(false);
    const accepted = confirmAction('Full access?');
    document.querySelector<HTMLButtonElement>('dialog button:last-child')!.click();
    expect(await accepted).toBe(true);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('preserves room for two panes at minimum width and keeps chat sizing independent', () => {
    for (const sidebar of [196, 232, 360]) {
      const layout = workspaceLayout(820, sidebar, 340, true);
      expect(layout.drawer).toBe(true);
      expect(820 - layout.sidebarWidth).toBeGreaterThanOrEqual(600);
    }
    expect(workspaceLayout(1080, 232, 340, false).drawer).toBe(false);
    expect([chatFontSize('compact'), chatFontSize(), chatFontSize('comfortable')]).toEqual(['13px', '14px', '15px']);
  });
});

describe('layout stability', () => {
  it('keeps uninitialized members in roster order with one action slot across status changes', async () => {
    const { WorkspaceRunsTab } = await import('../src/renderer/components/WorkspaceRunsTab');
    const copyPrompt = vi.fn();
    const view = (status: AgentProfile['status'], firstConnection = false) => h(WorkspaceRunsTab, {
      room, agents: [
        { id: 'a', name: 'Codex', provider: 'codex_cli', status: 'idle' },
        { id: 'b', name: 'Antigravity', provider: 'mcp_external', memberBinding: firstConnection ? undefined : 'disconnected', status },
      ] as AgentProfile[],
      tasks: [], worktrees: [], approvals: [], policy: {} as PolicyConfig, onCopyAgentPrompt: copyPrompt,
      onBindRepo: vi.fn(), onChangeRoomBaseBranch: vi.fn(), onCreateWorktree: vi.fn(),
      onSwitchAgentWorktree: vi.fn(), onRefreshWorktrees: vi.fn(), onOpenDiff: vi.fn(),
      onSyncWorktree: vi.fn(), onDeliverWorktree: vi.fn(), onRemoveWorktree: vi.fn(),
      onOpenPath: vi.fn(), onResolveApproval: vi.fn(), onStopAgent: vi.fn(),
    });
    await render(view('idle', true));
    const cards = () => Array.from(document.querySelectorAll('[data-run-card-id]'));
    const initial = cards();
    expect(initial.map(el => el.getAttribute('data-run-card-id'))).toEqual(['a', 'b']);
    const copy = initial[1].querySelector<HTMLButtonElement>('button[aria-label="Copy connect"]')!;
    expect(copy).toBeTruthy();
    const slot = copy.parentElement!;
    await act(async () => copy.click());
    expect(copyPrompt).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }), false);
    for (const status of ['idle', 'working', 'listening', 'idle'] as const) {
      await render(view(status));
      expect(cards()[1]).toBe(initial[1]);
      expect(initial[1].children).toHaveLength(1);
      expect(initial[1].contains(slot)).toBe(true);
      expect(slot.children.length).toBe(status === 'working' ? 1 : 0);
      expect(initial[1].querySelector('button[aria-label="Copy resume"]')).toBeNull();
    }
  });

  it.each([true, false])('reserves the same image aspect ratio through decode or failure (%s)', async ok => {
    const { MessageAttachmentsStrip } = await import('../src/renderer/components/MessageMedia');
    let finish!: (value: unknown) => void;
    vi.stubGlobal('ukihashi', { readMediaPreview: () => new Promise(resolve => { finish = resolve; }) });
    const path = '/preview-' + ok + '.png';
    await render(h(MessageAttachmentsStrip, {
      roomId: room.id, onZoomImage: vi.fn(),
      message: { id: 1, roomId: room.id, author: 'me', authorType: 'user', replyTo: null,
        mentions: [], createdAt: '2026-01-01', body: '', metadata: { attachments: [{ kind: 'image', path }] } },
    }));
    const frame = () => document.querySelector('.aspect-video')!;
    expect(frame().getAttribute('aria-busy')).toBe('true');
    await act(async () => finish({ ok, dataUrl: ok ? 'data:image/png;base64,AA==' : undefined }));
    expect(frame().classList.contains('w-[460px]')).toBe(true);
    expect(Boolean(frame().querySelector('img'))).toBe(ok);
  });

  it('follows a growing stream at the bottom and releases the viewport when reading history', async () => {
    const { useFollowTimeline } = await import('../src/renderer/components/useFollowTimeline');
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    function Thread() {
      const ref = React.useRef<HTMLDivElement>(null);
      useFollowTimeline(ref, true, 'room');
      return h('div', { ref, id: 'thread' }, h('article'));
    }
    await render(h(Thread));
    const viewport = document.getElementById('thread')!;
    let height = 800;
    Object.defineProperties(viewport, { clientHeight: { value: 400 }, scrollHeight: { get: () => height } });
    resize();
    expect(viewport.scrollTop).toBe(800);
    viewport.scrollTop = 370;
    viewport.dispatchEvent(new Event('scroll'));
    height += 150;
    resize();
    expect(viewport.scrollTop).toBe(370);
    viewport.scrollTop = 550;
    viewport.dispatchEvent(new Event('scroll'));
    height += 25;
    resize();
    expect(viewport.scrollTop).toBe(975);
  });
});
