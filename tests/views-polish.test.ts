// @vitest-environment jsdom
import React, { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/renderer/i18n';
import { DiffReviewModal, GIANT_HUNK_LINE_LIMIT } from '../src/renderer/components/DiffReviewModal';
import { FilePreviewPane } from '../src/renderer/components/FilePreviewPane';
import { FileTreeTab } from '../src/renderer/components/FileTreeTab';
import { TasksTab } from '../src/renderer/components/TasksTab';
import { ConnectModal, JoinRemoteModal } from '../src/renderer/components/Modals';
import { CreateProjectModal } from '../src/renderer/components/CreateProjectModal';
import { McpPairingCard } from '../src/renderer/components/McpPairingCard';
import type {
  AgentProfile,
  McpConnectionBundle,
  Room,
  TaskItem,
  TerminalSessionInfo,
  UkihashiEvent,
  WorktreeInfo,
} from '../src/shared/types';

// Mock xterm.js and addon-fit so TerminalPane behavior can be unit-tested in jsdom
const xtermInstances: Array<{
  options: Record<string, unknown>;
  written: string[];
  disposed: boolean;
}> = [];

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    options: Record<string, unknown>;
    cols = 80;
    rows = 24;
    written: string[] = [];
    disposed = false;
    constructor(opts: Record<string, unknown>) {
      this.options = { ...opts };
      xtermInstances.push(this);
    }
    loadAddon() {}
    open() {}
    write(chunk: string) {
      this.written.push(chunk);
    }
    onData() {
      return { dispose() {} };
    }
    focus() {}
    clear() {}
    dispose() {
      this.disposed = true;
    }
  }
  return { Terminal: MockTerminal };
});

vi.mock('@xterm/addon-fit', () => {
  class MockFitAddon {
    fit() {}
  }
  return { FitAddon: MockFitAddon };
});

import { TerminalPane } from '../src/renderer/components/TerminalPane';

let root: Root;
const render = (child: React.ReactNode) =>
  act(async () => {
    root.render(h(I18nProvider, { initialPreference: 'en-US', children: child }));
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  xtermInstances.length = 0;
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('DiffReviewModal Wave 1/2 refinements', () => {
  it('omits fake disabled primary CTA when no notes exist, fixes split scroll & giant hunks, and navigates files', async () => {
    const giantLines = Array.from(
      { length: GIANT_HUNK_LINE_LIMIT + 25 },
      (_, idx) => `+const line_${idx + 1} = ${idx + 1};`
    ).join('\n');
    const files = [
      { path: 'a.ts', status: 'modified' as const, additions: 2, deletions: 1, isBinary: false, tooLarge: false },
      { path: 'big.ts', status: 'added' as const, additions: GIANT_HUNK_LINE_LIMIT + 25, deletions: 0, isBinary: false, tooLarge: false },
    ];
    vi.stubGlobal('ukihashi', {
      listWorktreeDiffFiles: async () => ({
        agentId: 'w1',
        agentName: 'Worker',
        branchName: 'ukihashi/r1/w1',
        baseBranch: 'main',
        files,
        totalAdditions: GIANT_HUNK_LINE_LIMIT + 27,
        totalDeletions: 1,
      }),
      getWorktreeFileDiff: async (_roomId: string, _targetId: string, filePath: string) => ({
        ...(files.find((f) => f.path === filePath) ?? files[0]),
        patch:
          filePath === 'a.ts'
            ? '@@ -1,2 +1,2 @@\n-oldLine\n+newLine\n sameLine'
            : `@@ -0,0 +1,${GIANT_HUNK_LINE_LIMIT + 25} @@\n${giantLines}`,
      }),
    });

    await render(
      h(DiffReviewModal, {
        roomId: 'r1',
        agentId: 'w1',
        agentName: 'Worker',
        onSendFeedback: vi.fn(),
        onClose: vi.fn(),
      })
    );

    // No disabled primary button when annotations.length === 0
    const primaryButtons = Array.from(document.querySelectorAll('button')).filter((b) =>
      b.className.includes('ukihashi-btn-primary')
    );
    expect(primaryButtons).toHaveLength(0);
    expect(document.body.textContent).toContain('Click line to note');

    // Switch to Split view and verify column-level scroll (no per-line overflow-x-auto) and focus-visible on `+`
    const splitBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Split'
    )!;
    await act(async () => splitBtn.click());

    const splitScrollCols = document.querySelectorAll('[data-split-scroll]');
    expect(splitScrollCols.length).toBeGreaterThanOrEqual(2);
    const lineSpansWithScroll = Array.from(document.querySelectorAll('span')).filter((s) =>
      s.className.includes('overflow-x-auto')
    );
    expect(lineSpansWithScroll).toHaveLength(0);

    const plusBtns = Array.from(document.querySelectorAll('[data-split-scroll] button'));
    expect(plusBtns.length).toBeGreaterThan(0);
    for (const btn of plusBtns) {
      expect(btn.className).toContain('focus-visible:opacity-100');
    }

    // Navigate to next file via toolbar button -> big.ts giant hunk should start collapsed
    const nextFileBtn = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Next file (Alt+])"]'
    )!;
    await act(async () => nextFileBtn.click());
    expect(document.body.textContent).toContain(`Expand ${GIANT_HUNK_LINE_LIMIT + 25} lines`);
    expect(document.body.textContent).not.toContain('const line_1 = 1;');

    const expandBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(`Expand ${GIANT_HUNK_LINE_LIMIT + 25} lines`)
    )!;
    await act(async () => expandBtn.click());
    expect(document.body.textContent).toContain('const line_1 = 1;');
  });
});

describe('FilePreviewPane Wave 1/2 refinements', () => {
  it('chunks large files with progressive reveal, supports line click/shift-click range quoting, and Cmd+F find', async () => {
    const bigContent = Array.from({ length: 2150 }, (_, i) =>
      i === 2099 ? 'const needleTarget = 2100;' : `const line${i + 1} = ${i + 1};`
    ).join('\n');
    const onMentionFile = vi.fn();
    vi.stubGlobal('ukihashi', {
      readWorkspaceFile: async () => ({
        ok: true,
        kind: 'code',
        relativePath: 'src/big.ts',
        name: 'big.ts',
        content: bigContent,
        lineCount: 2150,
        sizeBytes: bigContent.length,
      }),
    });

    await render(
      h(FilePreviewPane, {
        roomId: 'r1',
        filePath: 'src/big.ts',
        onMentionFile,
      })
    );

    // Progressive reveal hides lines > 2000 initially
    expect(document.querySelector('[data-line-number="2000"]')).not.toBeNull();
    expect(document.querySelector('[data-line-number="2001"]')).toBeNull();
    expect(document.body.textContent).toContain('Show more lines (150 remaining)');

    // Click line 2, Shift+click line 5 -> triggers L2-L5 quote token
    const line2Btn = document.querySelector<HTMLButtonElement>('[data-line-number="2"] button')!;
    const line5Btn = document.querySelector<HTMLButtonElement>('[data-line-number="5"] button')!;
    await act(async () => line2Btn.click());
    await act(async () => {
      line5Btn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    });
    const mentionBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mention L2-L5')
    )!;
    expect(mentionBtn).toBeTruthy();
    await act(async () => mentionBtn.click());
    expect(onMentionFile).toHaveBeenCalledWith('src/big.ts:L2-L5');

    // Open Find bar via toolbar button and search for line 2100 -> auto-expands beyond 2000
    const findToggle = document.querySelector<HTMLButtonElement>('button[aria-label="Find in file (⌘F)"]')!;
    await act(async () => findToggle.click());
    const findInput = document.querySelector<HTMLInputElement>('input[placeholder="Find in file…"]')!;
    expect(findInput).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(findInput, 'needleTarget');
      findInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.body.textContent).toContain('1/1');
    expect(document.querySelector('[data-line-number="2100"]')).not.toBeNull();
  });

  it('prefers Wave 2 mediaUrl over base64 dataUrl and sets decoding="async"', async () => {
    vi.stubGlobal('ukihashi', {
      readWorkspaceFile: async () => ({
        ok: true,
        kind: 'image',
        relativePath: 'shot.png',
        name: 'shot.png',
        mediaUrl: 'ukihashi-media://file?roomId=r1&path=shot.png',
        dataUrl: 'data:image/png;base64,AAAA',
      }),
    });

    await render(h(FilePreviewPane, { roomId: 'r1', filePath: 'shot.png' }));
    const img = document.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('ukihashi-media://file?roomId=r1&path=shot.png');
    expect(img.getAttribute('decoding')).toBe('async');
  });
});

describe('FileTreeTab Wave 1/2 refinements', () => {
  it('preserves controlled expandedDirs across unmount/remount and demotes Scratch promote CTA', async () => {
    const dirCalls: string[] = [];
    vi.stubGlobal('ukihashi', {
      listWorkspaceDir: async (_roomId: string, relDir: string) => {
        dirCalls.push(relDir);
        if (relDir === '') {
          return {
            ok: true,
            entries: [{ kind: 'dir', name: 'src', relativePath: 'src', absolutePath: '/r/src' }],
          };
        }
        return {
          ok: true,
          entries: [{ kind: 'file', name: 'app.ts', relativePath: 'src/app.ts', absolutePath: '/r/src/app.ts' }],
        };
      },
    });

    const onExpandedDirsChange = vi.fn();
    const room = { id: 'r1', repoPath: '/r', baseBranch: 'main' } as Room;
    const worktrees: WorktreeInfo[] = [
      {
        id: 'wt-1',
        agentId: 'a1',
        agentName: 'Codex',
        agentColor: '#10b981',
        baseBranch: 'main',
        worktreePath: '/r/.wt',
        branchName: 'ukihashi/r1/codex',
        exists: true,
        aheadCount: 0,
        changedFiles: [],
        diffStat: '',
        conflictsWith: [],
      },
    ];

    // Mount with externally restored expandedDirs=['src'] -> loads both '' and 'src'
    await render(
      h(FileTreeTab, {
        room,
        worktrees,
        activeFilePath: null,
        expandedDirs: ['src'],
        onExpandedDirsChange,
        selectedWorktreeId: 'wt-1',
        onSelectedWorktreeIdChange: vi.fn(),
        onBindRepo: vi.fn(),
        onOpenFile: vi.fn(),
        onOpenPath: vi.fn(),
      })
    );
    expect(dirCalls).toContain('');
    expect(dirCalls).toContain('src');
    expect(document.body.textContent).toContain('app.ts');
    const select = document.querySelector('select')!;
    expect(select.className).toContain('h-7');

    // Scratch room promote buttons must be secondary, never primary
    const scratchRoom = { id: 'r2', repoPath: null, scratchPath: '/tmp/scratch', baseBranch: 'main' } as Room;
    vi.stubGlobal('ukihashi', {
      listWorkspaceDir: async () => ({ ok: true, entries: [] }),
    });
    await render(
      h(FileTreeTab, {
        room: scratchRoom,
        activeFilePath: null,
        onBindRepo: vi.fn(),
        onPromoteScratch: vi.fn(),
        onOpenFile: vi.fn(),
        onOpenPath: vi.fn(),
      })
    );
    const promoteBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Convert to project')
    )!;
    expect(promoteBtn.className).toContain('ukihashi-btn-secondary');
    expect(promoteBtn.className).not.toContain('ukihashi-btn-primary');
    expect(promoteBtn.className).not.toContain('--ag-primary-bg');
  });
});

describe('TasksTab One Light, inline edit, and 2-step delete confirmation', () => {
  it('enforces single OneLightDot on active task, inline edits title/desc, and requires 2-step delete confirm', async () => {
    const onUpdateTask = vi.fn().mockResolvedValue(undefined);
    const onDeleteTask = vi.fn().mockResolvedValue(undefined);
    const room = { id: 'r1', repoPath: '/r', status: 'active' } as Room;
    const task: TaskItem = {
      id: 't1',
      roomId: 'r1',
      title: 'Initial Title',
      description: 'Initial desc',
      assignedAgentId: 'a1',
      createdBy: 'You',
      status: 'in_progress',
      worktreeBranch: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const agent: AgentProfile = {
      id: 'a1',
      roomId: 'r1',
      name: 'Codex',
      role: 'worker',
      provider: 'codex_cli',
      command: 'codex',
      args: [],
      model: '',
      apiKey: '',
      baseUrl: '',
      systemPrompt: '',
      color: '#10b981',
      status: 'working',
      lastReadMessageId: 0,
      worktreePath: null,
      branchName: null,
      sessionId: null,
      createdAt: new Date().toISOString(),
    };

    await render(
      h(TasksTab, {
        room,
        tasks: [task],
        agents: [agent],
        onCreateTask: vi.fn(),
        onUpdateTask,
        onDeleteTask,
      })
    );

    // Strict One Light: exactly 1 breathing dot, 0 sheen, 0 orbit rings, 0 shimmer text
    expect(document.querySelectorAll('.ukihashi-one-light')).toHaveLength(1);
    expect(document.querySelectorAll('.ukihashi-live-sheen')).toHaveLength(0);
    expect(document.querySelectorAll('.ukihashi-orbit-ring')).toHaveLength(0);
    expect(document.querySelectorAll('.ukihashi-shimmer-text')).toHaveLength(0);

    // Expand task card
    const summaryBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Initial Title')
    )!;
    await act(async () => summaryBtn.click());

    // Inline edit flow
    const editBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Edit'
    )!;
    await act(async () => editBtn.click());

    const titleInput = document.querySelector<HTMLInputElement>('input[aria-label="Edit task title"]')!;
    const descInput = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit task description"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        titleInput,
        'Updated Title'
      );
      titleInput.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        descInput,
        'Updated desc'
      );
      descInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save'
    )!;
    await act(async () => saveBtn.click());
    expect(onUpdateTask).toHaveBeenCalledWith('t1', {
      title: 'Updated Title',
      description: 'Updated desc',
    });

    // 2-step delete confirmation
    const deleteBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Delete'
    )!;
    await act(async () => deleteBtn.click());
    expect(onDeleteTask).not.toHaveBeenCalled();

    const confirmBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Confirm delete'
    )!;
    expect(confirmBtn).toBeTruthy();
    await act(async () => confirmBtn.click());
    expect(onDeleteTask).toHaveBeenCalledWith('t1');
  });
});

describe('TerminalPane shared event dispatcher, seq hydration & scrollback', () => {
  it('registers 1 shared onEvent listener for N terminals, lowers scrollback to 1800, and deduplicates seq <= snapshot', async () => {
    let eventCallback: ((ev: UkihashiEvent) => void) | null = null;
    const unsub = vi.fn();
    const onEvent = vi.fn((cb: (ev: UkihashiEvent) => void) => {
      eventCallback = cb;
      return unsub;
    });

    let resolveBufferA!: (val: { data: string; seq: number }) => void;
    vi.stubGlobal('ukihashi', {
      onEvent,
      terminalBufferWithSeq: (id: string) =>
        id === 'tA'
          ? new Promise((resolve) => {
              resolveBufferA = resolve;
            })
          : Promise.resolve({ data: 'init-B', seq: 1 }),
      terminalBuffer: vi.fn().mockResolvedValue(''),
      terminalWrite: vi.fn().mockResolvedValue({ ok: true }),
      terminalResize: vi.fn().mockResolvedValue({ ok: true }),
    });

    const sessionA: TerminalSessionInfo = {
      id: 'tA',
      roomId: 'r1',
      title: 'zsh A',
      cwd: '/repo',
      shell: '/bin/zsh',
      createdAt: '2026-01-01',
      alive: true,
    };
    const sessionB: TerminalSessionInfo = {
      ...sessionA,
      id: 'tB',
      title: 'zsh B',
    };

    await render(
      h(
        React.Fragment,
        null,
        h(TerminalPane, { session: sessionA, visible: true, resolvedDark: true, fontSize: 'comfortable' }),
        h(TerminalPane, { session: sessionB, visible: false, resolvedDark: true, fontSize: 'compact' })
      )
    );

    // Shared dispatcher: 2 terminals -> only 1 global onEvent subscription
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(xtermInstances).toHaveLength(2);
    expect(xtermInstances[0].options.scrollback).toBe(1800);
    expect(xtermInstances[0].options.fontSize).toBe(14);
    expect(xtermInstances[1].options.fontSize).toBe(12);
    expect(xtermInstances[1].options.cursorBlink).toBe(false);

    // Emit chunks during hydration: seq=5 (stale) and seq=6 (new)
    act(() => {
      eventCallback?.({ type: 'terminal:data', sessionId: 'tA', roomId: 'r1', chunk: 'dup-5', seq: 5 } as UkihashiEvent);
      eventCallback?.({ type: 'terminal:data', sessionId: 'tA', roomId: 'r1', chunk: 'live-6', seq: 6 } as UkihashiEvent);
    });
    await act(async () => {
      resolveBufferA({ data: 'snap-1..5', seq: 5 });
    });

    expect(xtermInstances[0].written).toEqual(['snap-1..5', 'live-6']);

    // Window blur disables cursorBlink on visible terminal
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(xtermInstances[0].options.cursorBlink).toBe(false);

    // Unmounting all terminals cleans up the global subscription
    await render(null);
    expect(unsub).toHaveBeenCalledTimes(1);
  });
});

describe('Modals, CreateProjectModal & McpPairingCard consistency', () => {
  it('collapses Remote MCP config code blocks in ConnectModal and keeps JoinRemoteModal cancel borderless', async () => {
    const bundle: McpConnectionBundle = {
      serverUrl: 'http://127.0.0.1:18761',
      mcpHttpUrl: 'http://127.0.0.1:18761/mcp',
      stdioScriptPath: '/path/mcp.cjs',
      localToken: 'tok_local',
      codexToml: '[mcp_servers.ukihashi]',
      antigravityJson: '{"mcpServers":{}}',
      joinPrompt: 'join local',
      remoteEnabled: true,
      remoteToken: 'tok_remote',
      remoteAddresses: [],
      remoteHttpUrl: 'http://100.1.2.3:18761/mcp',
      remoteCodexToml: '[remote_codex]',
      remoteAntigravityJson: '{"remote":true}',
      remoteJoinPrompt: 'join remote',
    };
    vi.stubGlobal('ukihashi', {
      getLeadKit: async () => null,
      getMcpBundle: async () => bundle,
    });

    await render(
      h(ConnectModal, {
        roomId: 'r1',
        roomName: 'Demo',
        onAddManagedAgent: vi.fn(),
        onClose: vi.fn(),
      })
    );
    expect(document.querySelector('.ukihashi-floating')?.className).toContain('max-h-[86vh]');
    expect(document.querySelector('.ukihashi-floating')?.className).not.toContain('h-[min(86vh,620px)]');

    const desktopTab = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Desktop & Window')
    )!;
    await act(async () => desktopTab.click());
    const remoteTab = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remote link')
    )!;
    await act(async () => remoteTab.click());

    // Disclosure closed by default, keeping the 3 config code blocks inert
    const disclosure = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('View config files')
    )!;
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[inert] pre')).not.toBeNull();

    // JoinRemoteModal cancel is borderless ghost TahoeButton
    await render(h(JoinRemoteModal, { onConnected: vi.fn(), onClose: vi.fn() }));
    const cancelBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel'
    )!;
    expect(cancelBtn.className).not.toContain('border ');
  });

  it('keeps CreateProjectModal loading submit button opaque under aria-busy="true" and demotes McpPairingCard generate button', async () => {
    let finishCreate!: () => void;
    const onCreateProjectDir = vi.fn(
      () =>
        new Promise<{ path: string; isGit: boolean; baseBranch: string | null; gitInitialized: boolean }>(
          (resolve) => {
            finishCreate = () =>
              resolve({ path: '/projects/demo', isGit: true, baseBranch: 'main', gitInitialized: true });
          }
        )
    );

    await render(
      h(CreateProjectModal, {
        existingProjects: [],
        defaultParentDir: '/projects',
        onPickDirectory: vi.fn(),
        onInspectProjectDir: vi.fn(),
        onCreateProjectDir,
        onComplete: vi.fn(),
        onClose: vi.fn(),
      })
    );

    const nameInput = document.querySelector<HTMLInputElement>('#create-project-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, 'demo');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => submitBtn.click());
    expect(submitBtn.getAttribute('aria-busy')).toBe('true');
    expect(submitBtn.className).toContain('ukihashi-btn-primary');
    await act(async () => finishCreate());

    // McpPairingCard generate button is secondary on h-7 compact ladder
    vi.stubGlobal('ukihashi', {
      listPairingState: async () => ({
        codes: [],
        tokens: [],
        localMcpUrl: 'http://127.0.0.1:18761/mcp',
        remoteMcpUrl: null,
      }),
    });
    await render(h(McpPairingCard, { remoteEnabled: false }));
    const genBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Generate code')
    )!;
    expect(genBtn.className).toContain('ukihashi-btn-secondary');
    expect(genBtn.className).toContain('h-7');
  });
});
