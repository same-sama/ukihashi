import { describe, expect, it } from 'vitest';
import type { AgentProfile, Message, Room, TerminalSessionInfo } from '../src/shared/types';
import {
  buildChatTimeline,
  collectActiveOfflineAgents,
  filterMessagesForWorker,
  getLatestDirectUserWorkers,
} from '../src/renderer/utils/timeline';
import {
  advanceDetachHoldState,
  applyDetachHoldToAgents,
  createDetachHoldTrackerState,
} from '../src/renderer/utils/agent-status-stability';
import {
  EMPTY_WORKBENCH_STATE,
  closeSplitPaneInWorkbench,
  closeWorkbenchItem,
  markTerminalExitedInWorkbench,
  moveWorkbenchItem,
  openAgentInWorkbench,
  openDiffInWorkbench,
  openFileInWorkbench,
  openLauncherInWorkbench,
  openRightSurfaceInWorkbench,
  openSurfaceInWorkbench,
  openTerminalInWorkbench,
  replaceFilePathInWorkbench,
  replaceTerminalSessionInWorkbench,
} from '../src/renderer/utils/workbench';

function makeRoom(mode: Room['mode'] = 'coordinator', leadAgentId: string | null = 'lead-1'): Room {
  return {
    id: 'room-1',
    name: 'Demo',
    description: '',
    repoPath: '/tmp/repo',
    scratchPath: null,
    baseBranch: 'main',
    autoWorktree: false,
    mode,
    leadAgentId,
    peerStrategy: 'mention',
    maxAutoTurns: 0,
    autoTurnCount: 0,
    status: 'active',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };
}

function makeAgent(
  id: string,
  name: string,
  role: AgentProfile['role'],
  extra?: Partial<AgentProfile>
): AgentProfile {
  return {
    id,
    roomId: 'room-1',
    name,
    role,
    provider: 'codex_cli',
    command: 'codex',
    args: [],
    model: '',
    apiKey: '',
    baseUrl: '',
    systemPrompt: '',
    color: '#3b82f6',
    status: 'idle',
    lastReadMessageId: 0,
    worktreePath: null,
    branchName: null,
    sessionId: null,
    createdAt: '2026-12-06T00:00:00.000Z',
    ...extra,
  };
}

function makeMsg(
  id: number,
  author: string,
  authorType: Message['authorType'],
  body: string,
  extra?: Partial<Message>
): Message {
  return {
    id,
    roomId: 'room-1',
    author,
    authorType,
    body,
    replyTo: null,
    mentions: [],
    metadata: {},
    createdAt: new Date(Date.UTC(2026, 11, 6, 0, 0, id * 5)).toISOString(),
    ...extra,
  };
}

function makeTerm(id: string, title = 'zsh'): TerminalSessionInfo {
  return {
    id,
    roomId: 'room-1',
    title,
    cwd: '/tmp/repo',
    shell: '/bin/zsh',
    createdAt: '2026-12-06T00:00:00.000Z',
    alive: true,
  };
}

describe('coordinator mainline timeline grouping', () => {
  const agents = [
    makeAgent('lead-1', 'Lead', 'lead'),
    makeAgent('w-1', 'Codex', 'worker'),
    makeAgent('w-2', 'Gemini', 'worker'),
  ];

  it('excludes worker replies, directConsult dispatches, intermediate Lead rework, and worker system logs from pure Lead view', () => {
    const room = makeRoom('coordinator', 'lead-1');
    const messages: Message[] = [
      makeMsg(1, 'You', 'user', '重构登录页并补测试'),
      makeMsg(2, 'Lead', 'agent', '好的，我安排 @Codex 改页面、@Gemini 补单测', {
        mentions: ['Codex', 'Gemini'],
      }),
      makeMsg(3, 'Lead', 'agent', '@Codex 请修改 Login.tsx', {
        mentions: ['Codex'],
        metadata: { directConsult: true, jobId: 'j1', targets: ['Codex'] },
      }),
      makeMsg(4, 'Ukihashi', 'system', '已唤醒 Codex'),
      makeMsg(5, 'Codex', 'agent', '已修改 `Login.tsx`', {
        metadata: {
          deliverable: {
            author: 'Codex',
            summary: '完成登录表单重构',
            filesModified: ['src/Login.tsx'],
            artifacts: [],
            verification: 'tsc pass',
          },
        },
      }),
      makeMsg(6, 'Lead', 'agent', '@Codex 第 42 行漏了空校验，请修复', {
        mentions: ['Codex'],
      }),
      makeMsg(7, 'Codex', 'agent', '已补齐空校验'),
      makeMsg(8, 'Gemini', 'agent', '单测全部通过'),
      makeMsg(9, 'Lead', 'agent', '全部验收通过，已完成。\n[DONE]'),
      makeMsg(10, 'Ukihashi', 'system', 'Lead 标记本轮协作完成 ([DONE])。'),
    ];

    const res = buildChatTimeline({ messages, room, agents, viewMode: 'mainline' });
    expect(res.isMainlineActive).toBe(true);
    expect(res.delegationCount).toBe(1);
    expect(res.foldedMessageCount).toBe(5); // msg 3, 5, 6, 7, 8
    expect(res.pendingWorkerGates).toEqual([]);
    expect(res.items.every((item) => item.kind !== 'delegation_group')).toBe(true);
    expect(
      res.items.map((item) => (item.kind === 'message' ? item.message.id : item.kind))
    ).toEqual([1, 2, 9, 10]);
  });

  it('keeps Lead decision gates inline while surfacing pending worker decision gates separately without leaking worker bubbles', () => {
    const room = makeRoom('coordinator', 'lead-1');
    const messages: Message[] = [
      makeMsg(1, 'You', 'user', '开始任务'),
      makeMsg(2, 'Codex', 'agent', '进展 1'),
      makeMsg(3, 'Codex', 'agent', '请拍板配色', {
        metadata: {
          decisionGate: {
            id: 'g1',
            status: 'pending',
            author: 'Codex',
            summary: '',
            question: '选哪个主题？',
            options: [],
          },
        },
      }),
      makeMsg(4, 'Ukihashi', 'system', '@Gemini 尚未挂起监听', {
        metadata: { noticeType: 'agent_offline', agentName: 'Gemini' },
      }),
      makeMsg(5, 'Lead', 'agent', '主控拍板', {
        metadata: {
          decisionGate: {
            id: 'g2',
            status: 'pending',
            author: 'Lead',
            summary: '',
            question: '是否发布？',
            options: [],
          },
        },
      }),
      makeMsg(6, 'Codex', 'agent', '进展 2'),
    ];

    const res = buildChatTimeline({ messages, room, agents, viewMode: 'mainline' });
    expect(
      res.items.map((item) => (item.kind === 'message' ? item.message.id : item.kind))
    ).toEqual([1, 5]);
    expect(res.pendingWorkerGates.map((m) => m.id)).toEqual([3]);

    const offlineBefore = collectActiveOfflineAgents(messages, agents);
    expect(offlineBefore.agents.map((a) => a.name)).toEqual(['Gemini']);
    expect(offlineBefore.latestNoticeId).toBe(4);
    const onlineAgents = agents.map((a) =>
      a.name === 'Gemini' ? { ...a, status: 'listening' as const } : a
    );
    expect(collectActiveOfflineAgents(messages, onlineAgents).agents).toEqual([]);
  });

  it('retains worker mentions composed on the lead page without duplicating worker replies', () => {
    const room = makeRoom('coordinator', 'lead-1');
    const messages = [
      makeMsg(1, 'You', 'user', '请安排 @Codex 复核', { mentions: ['Codex'], metadata: { fromMainChat: true } }),
      makeMsg(2, 'Codex', 'agent', 'OK'),
    ];
    const res = buildChatTimeline({ messages, room, agents, viewMode: 'mainline' });
    expect(res.items.map(i => i.kind === 'message' && i.message.id)).toEqual([1]);
    expect(filterMessagesForWorker(messages, 'Codex').map(m => m.id)).toEqual([1, 2]);
  });

  it('keeps pure direct user @Worker side-chats out of Lead view while preserving them in worker thread filter', () => {
    const room = makeRoom('coordinator', 'lead-1');
    const messages: Message[] = [
      makeMsg(1, 'You', 'user', '你好 Lead'),
      makeMsg(2, 'Lead', 'agent', '你好，有什么任务？'),
      makeMsg(3, 'You', 'user', '@Codex 帮我看一下 package.json', { mentions: ['Codex'] }),
      makeMsg(4, 'Codex', 'agent', '我看完了，版本是 0.1.1'),
    ];

    const res = buildChatTimeline({ messages, room, agents, viewMode: 'mainline' });
    expect(
      res.items.map((item) => (item.kind === 'message' ? item.message.id : item.kind))
    ).toEqual([1, 2]);
    expect(filterMessagesForWorker(messages, 'Codex').map((m) => m.id)).toEqual([3, 4]);
    expect(Array.from(getLatestDirectUserWorkers(messages, agents[0]))).toEqual(['codex']);

    // Even with disableDelegationFolding (e.g. search inside Lead pane), worker replies stay excluded
    const searchRes = buildChatTimeline({
      messages,
      room,
      agents,
      viewMode: 'mainline',
      disableDelegationFolding: true,
    });
    expect(
      searchRes.items.map((item) => (item.kind === 'message' ? item.message.id : item.kind))
    ).toEqual([1, 2]);
  });

  it('returns flat timeline in all mode and peer mode', () => {
    const msgs = [
      makeMsg(1, 'You', 'user', 'hi'),
      makeMsg(2, 'Codex', 'agent', 'worker reply'),
    ];
    const allRes = buildChatTimeline({
      messages: msgs,
      room: makeRoom('coordinator', 'lead-1'),
      agents,
      viewMode: 'all',
    });
    expect(allRes.isMainlineActive).toBe(false);
    expect(allRes.delegationCount).toBe(0);

    const peerRes = buildChatTimeline({
      messages: msgs,
      room: makeRoom('peer', null),
      agents,
      viewMode: 'mainline',
    });
    expect(peerRes.isMainlineActive).toBe(false);
    expect(peerRes.delegationCount).toBe(0);
  });

  it('filters messages for a specific worker sub-session', () => {
    const msgs = [
      makeMsg(1, 'Lead', 'agent', '@Codex 改 API', { mentions: ['Codex'] }),
      makeMsg(2, 'Lead', 'agent', '@Gemini 改 UI', { mentions: ['Gemini'] }),
      makeMsg(3, 'Codex', 'agent', 'API 完成'),
      makeMsg(4, 'Gemini', 'agent', 'UI 完成'),
      makeMsg(5, 'Lead', 'agent', '收到', { replyTo: 3 }),
    ];
    const codexMsgs = filterMessagesForWorker(msgs, 'Codex');
    expect(codexMsgs.map((m) => m.id)).toEqual([1, 3, 5]);
  });
});

describe('workbench multi-dock state machine', () => {
  it('opens files, diffs, and terminals in the right sidebar by default without hiding chat', () => {
    const r1 = openFileInWorkbench(EMPTY_WORKBENCH_STATE, { path: 'src/App.tsx' });
    expect(r1.targetDock).toBe('right');
    expect(r1.state.activeRightFileId).toBe('src/App.tsx');
    expect(r1.state.activeCenterTabId).toBeNull();

    const r2 = openDiffInWorkbench(r1.state, {
      targetId: 'wt-1',
      agentName: 'Codex',
      focusNonce: 1,
    });
    expect(r2.targetDock).toBe('right');
    expect(r2.state.activeRightFileId).toBe('diff:wt-1');
    expect(r2.state.activeCenterTabId).toBeNull();

    const r3 = openTerminalInWorkbench(r2.state, makeTerm('term-1'));
    expect(r3.activeRightTerminalId).toBe('term-1');
    expect(r3.activeCenterTabId).toBeNull();
  });

  it('moves items smoothly across right <-> center-split <-> center-tab and supports splitSide', () => {
    let s = openFileInWorkbench(EMPTY_WORKBENCH_STATE, { path: 'README.md' }).state;

    // Drag to left side of center canvas -> split preview alongside chat
    s = moveWorkbenchItem(s, 'README.md', 'center-split', 'left').state;
    expect(s.activeCenterSplitId).toBe('README.md');
    expect(s.activeCenterTabId).toBeNull();
    expect(s.activeRightFileId).toBeNull();
    expect(s.splitSide).toBe('left');

    // Re-opening without explicit dock preserves its current center-split dock
    const reopened = openFileInWorkbench(s, { path: 'README.md' });
    expect(reopened.targetDock).toBe('center-split');

    // Drag to center top tab bar -> full-width center tab
    s = moveWorkbenchItem(s, 'README.md', 'center-tab').state;
    expect(s.activeCenterTabId).toBe('README.md');
    expect(s.activeCenterSplitId).toBeNull();

    // Drag back to right sidebar -> restores chat and focuses file in right workbench
    s = moveWorkbenchItem(s, 'README.md', 'right').state;
    expect(s.activeCenterTabId).toBeNull();
    expect(s.activeRightFileId).toBe('README.md');
  });

  it('falls back cleanly when closing right-docked files', () => {
    let s = openFileInWorkbench(EMPTY_WORKBENCH_STATE, { path: 'a.ts', dock: 'right' }).state;
    s = openFileInWorkbench(s, { path: 'b.ts', dock: 'right' }).state;
    expect(s.activeRightFileId).toBe('b.ts');

    s = closeWorkbenchItem(s, 'b.ts').state;
    expect(s.activeRightFileId).toBe('a.ts');

    s = closeWorkbenchItem(s, 'a.ts').state;
    expect(s.activeRightFileId).toBeNull();
  });

  it('replaces saved file paths and restarts/exits terminals in place', () => {
    let s = openFileInWorkbench(EMPTY_WORKBENCH_STATE, {
      path: '/tmp/external.md',
      dock: 'center-split',
    }).state;
    s = replaceFilePathInWorkbench(s, '/tmp/external.md', 'docs/external.md', 'external.md');
    expect(s.activeCenterSplitId).toBe('docs/external.md');
    expect(s.items[0].dock).toBe('center-split');

    s = openTerminalInWorkbench(s, makeTerm('t1', 'zsh 1'), 'right');
    s = markTerminalExitedInWorkbench(s, 't1', 130);
    const exited = s.items.find((i) => i.id === 't1');
    expect(exited?.kind === 'terminal' && exited.session.alive).toBe(false);
    expect(exited?.kind === 'terminal' && exited.session.exitCode).toBe(130);

    s = replaceTerminalSessionInWorkbench(s, 't1', makeTerm('t2', 'zsh 2'));
    expect(s.activeRightTerminalId).toBe('t2');
    expect(s.items.some((i) => i.id === 't1')).toBe(false);
  });

  it('replaces bare split launcher when opening/dropping items, blocks docking agent right, and returns closed split terminals', () => {
    let s = openLauncherInWorkbench(EMPTY_WORKBENCH_STATE, 'center-split', 'right');
    expect(s.activeCenterSplitId).toBe('launcher:center-split');
    expect(s.items).toHaveLength(1);

    // Dropping/opening a file onto bare split launcher cleanly replaces the launcher
    s = openFileInWorkbench(s, { path: 'src/index.ts', dock: 'center-split' }).state;
    expect(s.items.some((i) => i.kind === 'launcher')).toBe(false);
    expect(s.activeCenterSplitId).toBe('src/index.ts');

    // Open an agent tab inside split -> cannot move to right sidebar, can move to center-tab
    s = openAgentInWorkbench(s, { agentName: 'Codex', dock: 'center-split' });
    expect(s.activeCenterSplitId).toBe('agent:codex');
    expect(moveWorkbenchItem(s, 'agent:codex', 'right').moved).toBeNull();
    s = moveWorkbenchItem(s, 'agent:codex', 'center-tab').state;
    expect(s.activeCenterTabId).toBe('agent:codex');

    // Closing the entire split pane reports all terminal IDs inside split for PTY cleanup
    s = openTerminalInWorkbench(s, makeTerm('split-t1', 'zsh'), 'center-split');
    const closed = closeSplitPaneInWorkbench(s);
    expect(closed.closedTerminals).toEqual(['split-t1']);
    expect(closed.state.activeCenterSplitId).toBeNull();
    expect(closed.state.items.some((i) => i.dock === 'center-split')).toBe(false);
    expect(closed.state.activeCenterTabId).toBe('agent:codex');
  });

  it('manages dynamic surfaces across right, center-split, and center-tab as singletons, allows multi-terminals, and returns to empty launcher when all closed', () => {
    let s = EMPTY_WORKBENCH_STATE;
    expect(s.activeRightItemId).toBeNull();

    // Open singleton surfaces (files, tasks, runs) without duplicating
    s = openRightSurfaceInWorkbench(s, 'files');
    expect(s.activeRightItemId).toBe('surface:files');
    s = openRightSurfaceInWorkbench(s, 'tasks');
    expect(s.activeRightItemId).toBe('surface:tasks');
    s = openRightSurfaceInWorkbench(s, 'files');
    expect(s.activeRightItemId).toBe('surface:files');
    expect(s.items.filter((i) => i.kind === 'surface')).toHaveLength(2);

    // Open a file + two terminals in the unified right tab strip
    s = openFileInWorkbench(s, { path: 'src/App.tsx', dock: 'right' }).state;
    expect(s.activeRightItemId).toBe('src/App.tsx');
    expect(s.activeRightFileId).toBe('src/App.tsx');

    // Surface tabs move freely across right -> center-split -> center-tab -> right without polluting activeRightFileId
    const movedToSplit = moveWorkbenchItem(s, 'surface:files', 'center-split');
    expect(movedToSplit.moved?.dock).toBe('center-split');
    s = movedToSplit.state;
    expect(s.activeCenterSplitId).toBe('surface:files');
    expect(s.items.filter((i) => i.id === 'surface:files')).toHaveLength(1);

    const movedToCenterTab = moveWorkbenchItem(s, 'surface:files', 'center-tab');
    expect(movedToCenterTab.moved?.dock).toBe('center-tab');
    s = movedToCenterTab.state;
    expect(s.activeCenterTabId).toBe('surface:files');
    expect(s.activeCenterSplitId).toBeNull();

    const movedBackRight = moveWorkbenchItem(s, 'surface:files', 'right');
    expect(movedBackRight.moved?.dock).toBe('right');
    s = movedBackRight.state;
    expect(s.activeRightItemId).toBe('surface:files');
    expect(s.activeRightFileId).toBe('src/App.tsx');
    expect(s.activeCenterTabId).toBeNull();

    // Opening a surface inside a bare split launcher replaces the launcher and deduplicates across docks
    s = openLauncherInWorkbench(s, 'center-split', 'right');
    expect(s.activeCenterSplitId).toBe('launcher:center-split');
    s = openSurfaceInWorkbench(s, 'runs', { dock: 'center-split' });
    expect(s.activeCenterSplitId).toBe('surface:runs');
    expect(s.items.some((i) => i.kind === 'launcher')).toBe(false);
    // Re-opening the same surface in center-tab moves the singleton from center-split
    s = openSurfaceInWorkbench(s, 'runs', { dock: 'center-tab' });
    expect(s.activeCenterTabId).toBe('surface:runs');
    expect(s.activeCenterSplitId).toBeNull();
    expect(s.items.filter((i) => i.id === 'surface:runs')).toHaveLength(1);
    s = closeWorkbenchItem(s, 'surface:runs').state;

    s = openTerminalInWorkbench(s, makeTerm('term-a', 'zsh'), 'right');
    s = openTerminalInWorkbench(s, makeTerm('term-b', 'zsh'), 'right');
    expect(s.activeRightItemId).toBe('term-b');
    expect(s.items.filter((i) => i.dock === 'right' && i.kind === 'terminal')).toHaveLength(2);

    // Moving active terminal to center-split falls back cleanly to another right tab
    s = moveWorkbenchItem(s, 'term-b', 'center-split').state;
    expect(s.activeCenterSplitId).toBe('term-b');
    expect(s.activeRightItemId).toBe('term-a');

    // Dragging it back focuses it inside right pane again
    s = moveWorkbenchItem(s, 'term-b', 'right').state;
    expect(s.activeRightItemId).toBe('term-b');

    // Closing all right tabs returns activeRightItemId to null (empty launcher)
    for (const id of ['term-b', 'term-a', 'src/App.tsx', 'surface:tasks', 'surface:files']) {
      s = closeWorkbenchItem(s, id).state;
    }
    expect(s.items.filter((i) => i.dock === 'right')).toHaveLength(0);
    expect(s.activeRightItemId).toBeNull();
  });

  it('clears resolved offline notices once the agent replies later and surfaces only newer unresolved notices', () => {
    const dsh = makeAgent('dsh-1', 'DeepSeek CLI (dsh)', 'lead', {
      provider: 'mcp_external',
      status: 'idle',
    });
    const resolvedHistory: Message[] = [
      makeMsg(1, 'You', 'user', '开始检查'),
      makeMsg(2, 'Ukihashi', 'system', '@DeepSeek CLI (dsh) 尚未挂起监听', {
        metadata: { noticeType: 'agent_offline', agentId: dsh.id, agentName: dsh.name },
      }),
      makeMsg(3, 'DeepSeek CLI (dsh)', 'agent', '已完成检查 [DONE]'),
      makeMsg(4, 'Ukihashi', 'system', 'DeepSeek CLI (dsh) 标记本轮协作完成 ([DONE])。', {
        metadata: { gateReason: 'done' },
      }),
    ];

    expect(collectActiveOfflineAgents(resolvedHistory, [dsh])).toEqual({
      agents: [],
      latestNoticeId: 0,
    });

    // A brand-new offline notice after the agent's latest reply surfaces immediately when idle
    const withNewNotice: Message[] = [
      ...resolvedHistory,
      makeMsg(5, 'You', 'user', '@DeepSeek CLI (dsh) 再看一处'),
      makeMsg(6, 'Ukihashi', 'system', '@DeepSeek CLI (dsh) 尚未挂起监听', {
        metadata: { noticeType: 'agent_offline', agentId: dsh.id, agentName: dsh.name },
      }),
    ];
    const active = collectActiveOfflineAgents(withNewNotice, [dsh]);
    expect(active.agents.map((a) => a.id)).toEqual([dsh.id]);
    expect(active.latestNoticeId).toBe(6);
  });

  it('holds transient external listening -> idle blips in UI without delaying initial idle, room switch, or emergency stop', () => {
    const extIdle = makeAgent('ext-1', 'DeepSeek CLI (dsh)', 'lead', {
      provider: 'mcp_external',
      status: 'idle',
    });
    const extListening = makeAgent('ext-1', 'DeepSeek CLI (dsh)', 'lead', {
      provider: 'mcp_external',
      status: 'listening',
    });
    const cliIdle = makeAgent('cli-1', 'Codex', 'worker', {
      provider: 'codex_cli',
      status: 'idle',
    });

    // 1. Initial load with idle external agent shows idle immediately (no delay)
    let tracker = createDetachHoldTrackerState();
    let step = advanceDetachHoldState(tracker, 'room-1', 'active', [extIdle, cliIdle], 1000, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 1000)[0].status).toBe(
      'idle'
    );

    // 2. Agent comes online -> listening immediately
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extListening, cliIdle], 2000, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();

    // Explicit disconnect must bypass the reconnect grace window.
    const unplugged = { ...extIdle, memberBinding: 'disconnected' as const };
    expect(advanceDetachHoldState(tracker, 'room-1', 'active', [unplugged], 2500).nextExpiryMs).toBeNull();

    // 3. Transient drop listening -> idle holds displayed status as listening
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extIdle, cliIdle], 3000, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBe(4800);
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 3000)[0].status).toBe(
      'listening'
    );

    // 4. Unrelated re-render at 3500ms keeps same expiry without extending it
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extIdle, cliIdle], 3500, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBe(4800);
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 3500)[0].status).toBe(
      'listening'
    );

    // 5. Reconnect before expiry clears hold with zero idle flash
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extListening, cliIdle], 3600, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();

    // 6. Genuine disconnect past graceMs cleanly transitions to idle
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extIdle, cliIdle], 5000, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBe(6800);
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extIdle, cliIdle], 6800, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 6800)[0].status).toBe(
      'idle'
    );

    // 7. Emergency stop immediately drops any active hold
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extListening, cliIdle], 7000, 1800);
    tracker = step.state;
    step = advanceDetachHoldState(tracker, 'room-1', 'stopped', [extIdle, cliIdle], 7100, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 7100)[0].status).toBe(
      'idle'
    );

    // 8. Room switch immediately drops any active hold
    step = advanceDetachHoldState(tracker, 'room-1', 'active', [extListening, cliIdle], 8000, 1800);
    tracker = step.state;
    step = advanceDetachHoldState(tracker, 'room-2', 'active', [extIdle, cliIdle], 8100, 1800);
    tracker = step.state;
    expect(step.nextExpiryMs).toBeNull();
    expect(applyDetachHoldToAgents([extIdle, cliIdle], tracker.holdUntilByAgentId, 8100)[0].status).toBe(
      'idle'
    );
  });
});

it('keeps only the latest consecutive Lead quota retry in the main view and preserves full history', () => {
  const agents = [makeAgent('lead-1', 'Codex', 'lead'), makeAgent('worker', 'Antigravity', 'worker')];
  const failure = (id: number, body = "You've hit your usage limit") =>
    makeMsg(id, 'Ukihashi', 'system', body, { metadata: { retryAgentId: 'lead-1', retryable: true } });
  const messages = [
    failure(1),
    makeMsg(2, 'You', 'user', '@Antigravity 改一下', { mentions: ['Antigravity'] }),
    makeMsg(3, 'Antigravity', 'agent', '改好了', { replyTo: 2 }),
    failure(4, "Error running remote compaction: You've hit your usage limit"),
    failure(5, 'thread already has an active writer'),
    failure(6, 'thread already has an active writer'),
    failure(7),
  ];
  const options = { room: makeRoom(), agents, messages };
  expect(buildChatTimeline({ ...options, viewMode: 'mainline' }).items.map(i =>
    i.kind === 'message' ? i.message.id : i.kind)).toEqual([4, 6, 7]);
  expect(buildChatTimeline({ ...options, viewMode: 'all' }).items).toHaveLength(7);
});

it.each(['peer', 'coordinator'] as const)('keeps one notice with all diagnostics in %s', mode => {
  const agents = [makeAgent('lead-1', 'Codex', 'lead')];
  const fail = (id: number, errorCode: string, body: string) =>
    makeMsg(id, 'Ukihashi', 'system', body, {
      metadata: { retryAgentId: 'lead-1', retryable: true, errorCode },
    });
  const messages = [
    fail(1, 'timeout', 'timeout A'),
    fail(2, 'timeout', 'timeout B'),
    fail(3, 'unknown', "You've hit your usage limit"),
    makeMsg(4, 'Ukihashi', 'system', 'paused', { metadata: { gateReason: 'circuit_broken' } }),
  ];
  const options = { room: makeRoom(mode), agents, messages, viewMode: 'mainline' as const };
  expect(buildChatTimeline(options).items).toEqual([
    { kind: 'message', message: messages[2], failures: messages.slice(0, 3), pause: messages[3] },
  ]);
  expect(buildChatTimeline({ ...options, disableDelegationFolding: true }).items).toHaveLength(4);
});

it('respects agent, stop and user turn boundaries when summarizing failures', () => {
  const fail = (id: number, retryAgentId: string, errorCode = 'timeout') =>
    makeMsg(id, 'Ukihashi', 'system', errorCode, { metadata: { retryAgentId, errorCode } });
  const messages = [
    fail(1, 'a'), fail(2, 'b'), fail(3, 'b', 'aborted'), fail(4, 'b'),
    makeMsg(5, 'You', 'user', 'again'), fail(6, 'b'),
  ];
  expect(buildChatTimeline({ room: makeRoom('peer'), agents: [], messages, viewMode: 'all' }).items).toHaveLength(6);
});
