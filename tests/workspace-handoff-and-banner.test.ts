import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UkihashiStore } from '../src/main/db/store';
import { HandoffRegistry } from '../src/main/mcp/handoff';
import {
  applyWorkspaceHandoffToRoom,
  buildWorkspaceHandoffPreview,
} from '../src/main/mcp/workspace-handoff';
import { ensureRoomScratchDir } from '../src/main/scratch';
import { selectComposerBanner } from '../src/renderer/utils/composer-banner';
import {
  isRoomLeadAgent,
  validateAgentDeleteLock,
  validateAgentProviderUpdateLock,
  validateRoomUpdateLock,
} from '../src/shared/room-locks';
import type { AgentProfile, Message, Room, WorkspaceHandoffMetadata } from '../src/shared/types';

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: 'room_1',
    name: '测试工作区',
    description: '',
    repoPath: null,
    scratchPath: null,
    baseBranch: 'main',
    autoWorktree: false,
    mode: 'coordinator',
    coordinatorWorkerMode: 'manual',
    peerStrategy: 'mention',
    leadAgentId: 'lead_1',
    maxAutoTurns: 0,
    autoTurnCount: 0,
    status: 'active',
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
    ...overrides,
  };
}

function makeAgent(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    id: 'agent_1',
    roomId: 'room_1',
    name: 'Antigravity',
    role: 'lead',
    provider: 'mcp_external',
    command: '',
    args: [],
    model: '',
    effort: '',
    apiKey: '',
    baseUrl: '',
    systemPrompt: '',
    color: '#6366F1',
    status: 'idle',
    lastReadMessageId: 0,
    worktreePath: null,
    branchName: null,
    sessionId: null,
    isRemote: false,
    createdAt: '2026-12-08T00:00:00.000Z',
    ...overrides,
  };
}

function makeMsg(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    roomId: 'room_1',
    author: '用户',
    authorType: 'user',
    body: 'hello',
    replyTo: null,
    mentions: [],
    metadata: {},
    createdAt: '2026-12-08T00:00:00.000Z',
    ...overrides,
  };
}

describe('selectComposerBanner', () => {
  it('collapses paused room + folded legacy worker gate + offline listeners into ONE banner', () => {
    const lead = makeAgent({ id: 'lead_1', name: 'Antigravity', role: 'lead' });
    const codex = makeAgent({ id: 'worker_1', name: 'Codex', role: 'worker' });
    const qoder = makeAgent({ id: 'worker_2', name: 'Qoder', role: 'worker' });
    const room = makeRoom({ status: 'paused', mode: 'coordinator', leadAgentId: lead.id });
    const qoderGate = makeMsg({
      id: 42,
      author: 'Qoder',
      authorType: 'agent',
      body: '拍板请求',
      metadata: {
        decisionGate: {
          id: 'gate_1',
          author: 'Qoder',
          summary: '返工稿 K',
          question: '返工稿 K（粗拱主体+冠顶接合白缝）能不能定为浮桥图标形状？',
          options: [
            { id: 'a', label: '可以', whatHappens: '定稿' },
            { id: 'b', label: '继续改', whatHappens: '返工' },
          ],
          status: 'pending',
        },
      },
    });

    const banner = selectComposerBanner({
      room,
      agents: [lead, codex, qoder],
      messages: [qoderGate],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [qoderGate],
      visibleOfflineAgents: [codex, lead],
    });

    expect(banner?.kind).toBe('folded_worker_gate');
    if (banner?.kind === 'folded_worker_gate') {
      expect(banner.gateAuthor).toBe('Qoder');
      expect(banner.leadAgentName).toBe('Antigravity');
      expect(banner.extraCount).toBe(0);
      expect(banner.tooltip).toContain('返工稿 K');
    }
  });

  it('keeps visible decision gate banner concise without dumping full question text', () => {
    const lead = makeAgent({ id: 'lead_1', name: 'Antigravity', role: 'lead' });
    const room = makeRoom({ status: 'paused', mode: 'coordinator', leadAgentId: lead.id });
    const longQuestion =
      '这是一段非常非常长的待拍板问题文本，用来确认提示条本身不会把整句塞进去导致被截断看不清？';
    const leadGate = makeMsg({
      id: 10,
      author: 'Antigravity',
      authorType: 'agent',
      metadata: {
        decisionGate: {
          id: 'gate_lead',
          author: 'Antigravity',
          summary: '总结',
          question: longQuestion,
          options: [{ id: 'a', label: 'A', whatHappens: '执行 A' }],
          status: 'pending',
        },
      },
    });

    const banner = selectComposerBanner({
      room,
      agents: [lead],
      messages: [leadGate],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [lead],
    });

    expect(banner?.kind).toBe('visible_decision_gate');
    if (banner?.kind === 'visible_decision_gate') {
      expect(banner.text).not.toContain(longQuestion);
      expect(banner.text.length).toBeLessThanOrEqual(40);
      expect(banner.tooltip).toBe(longQuestion);
      expect(banner.targetMsgId).toBe(10);
    }
  });

  it('shows offline listeners banner only when no gate or pause takes precedence', () => {
    const lead = makeAgent({ id: 'lead_1', name: 'Antigravity', role: 'lead' });
    const codex = makeAgent({ id: 'worker_1', name: 'Codex', role: 'worker' });

    const pausedBanner = selectComposerBanner({
      room: makeRoom({ status: 'paused' }),
      agents: [lead, codex],
      messages: [
        makeMsg({
          id: 2,
          author: 'Ukihashi',
          authorType: 'system',
          metadata: { gateReason: 'turn_limit' },
        }),
      ],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [codex],
    });
    expect(pausedBanner?.kind).toBe('paused_reason');

    const offlineBanner = selectComposerBanner({
      room: makeRoom({ status: 'active' }),
      agents: [lead, codex],
      messages: [],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [codex, lead],
    });
    expect(offlineBanner).toEqual({
      kind: 'offline_listeners',
      namesText: '@Codex、@Antigravity',
      count: 2,
    });

    const stoppedBanner = selectComposerBanner({
      room: makeRoom({ status: 'stopped' }),
      agents: [lead, codex],
      messages: [],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [codex],
    });
    expect(stoppedBanner).toBeNull();
  });
});

describe('workspace cross-room handoff', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back copied files, room selection, tasks and notices on a late failure and retry', async () => {
    const store = await UkihashiStore.create(null);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-rollback-'));
    tempDirs.push(root);
    const sourceDir = path.join(root, 'source');
    const targetDir = path.join(root, 'target');
    fs.mkdirSync(path.join(sourceDir, 'files'), { recursive: true });
    fs.mkdirSync(targetDir);
    fs.writeFileSync(path.join(sourceDir, 'notes.txt'), 'from source');
    fs.writeFileSync(path.join(sourceDir, 'files', 'draft.txt'), 'draft');
    fs.writeFileSync(path.join(targetDir, 'notes.txt'), 'original');
    const source = store.createRoom({ name: 'Source', scratchPath: sourceDir });
    store.setActiveRoomId(source.id);
    const task = store.createTask({ roomId: source.id, createdBy: 'User', title: 'Deliver' });
    const registry = new HandoffRegistry();
    const createMessage = store.createMessage.bind(store);
    const fail = vi.spyOn(store, 'createMessage').mockImplementation(input => {
      if (input.metadata?.handoffKind === 'workspace_out') throw new Error('Fixture write failure');
      return createMessage(input);
    });
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        let targetId = '';
        expect(() => store.transaction(() => {
          const target = store.createRoom({ name: 'Target', repoPath: targetDir });
          targetId = target.id;
          store.setActiveRoomId(target.id);
          applyWorkspaceHandoffToRoom({ store, targetRoom: target, handoffRegistry: registry, draft: {
            sourceRoomId: source.id, taskIds: [task.id], copyScratchFiles: true,
            markSourceTasksDone: true, summary: 'test', nextSteps: [],
          } });
        })).toThrow('Fixture write failure');
        expect(store.listRooms().map(r => r.id)).toEqual([source.id]);
        expect(store.getActiveRoomId()).toBe(source.id);
        expect(store.getTask(task.id)?.status).toBe('todo');
        expect(store.listMessages(source.id)).toHaveLength(0);
        expect(registry.list(targetId)).toEqual([]);
        expect(fs.readdirSync(targetDir)).toEqual(['notes.txt']);
        expect(fs.readFileSync(path.join(targetDir, 'notes.txt'), 'utf8')).toBe('original');
      }
    } finally { fail.mockRestore(); store.close(); }
  });

  it('previews whole-room context and clones selected tasks, scratch files, and briefing into a new room', async () => {
    const store = await UkihashiStore.create(null);
    const registry = new HandoffRegistry();
    try {
      const sourceRoom = store.createRoom({
        name: '头脑风暴室',
        description: '先讨论图标方向',
        mode: 'peer',
        peerStrategy: 'round_robin',
      });
      store.createAgent({
        roomId: sourceRoom.id,
        name: 'Claude',
        role: 'peer',
        provider: 'mcp_external',
      });
      store.createAgent({
        roomId: sourceRoom.id,
        name: 'Codex',
        role: 'peer',
        provider: 'mcp_external',
      });

      store.createMessage({
        roomId: sourceRoom.id,
        author: '用户',
        authorType: 'user',
        body: '我们要设计一个极简黑白浮桥图标。',
      });
      store.createMessage({
        roomId: sourceRoom.id,
        author: 'Claude',
        authorType: 'agent',
        body: '建议用粗拱桥主体配轻微冠顶留白。',
      });
      store.createMessage({
        roomId: sourceRoom.id,
        author: 'Codex',
        authorType: 'agent',
        body: '同意，16px 小尺寸下对比度最好。',
      });

      const tTodo = store.createTask({
        roomId: sourceRoom.id,
        title: '导出 SVG 与 PNG',
        description: '含 16/32/512 尺寸',
        createdBy: '用户',
      });
      const tProgress = store.createTask({
        roomId: sourceRoom.id,
        title: '精修桥拱曲线',
        description: '对齐像素网格',
        createdBy: '用户',
      });
      store.updateTask(tProgress.id, { status: 'in_progress' });
      const tDone = store.createTask({
        roomId: sourceRoom.id,
        title: '收集竞品参考',
        createdBy: '用户',
      });
      store.updateTask(tDone.id, { status: 'done' });

      // Put a file in the source room's scratch directory
      const srcScratch = ensureRoomScratchDir(sourceRoom)!;
      tempDirs.push(srcScratch);
      fs.writeFileSync(path.join(srcScratch, 'bridge-draft.svg'), '<svg></svg>', 'utf8');

      const preview = buildWorkspaceHandoffPreview(store, sourceRoom.id);
      expect(preview.sourceRoomId).toBe(sourceRoom.id);
      expect(preview.sourceMode).toBe('peer');
      expect(preview.scratchFileCount).toBe(1);
      // Done task excluded; in_progress ranked before todo
      expect(preview.candidateTasks.map((t) => t.id)).toEqual([tProgress.id, tTodo.id]);
      expect(preview.packPromptText).toContain('Claude');
      expect(preview.packPromptText).toContain('Codex');

      // Create new coordinator room and hand off
      const targetRoom = store.createRoom({
        name: '图标落地执行',
        mode: 'coordinator',
        maxAutoTurns: 0,
      });
      if (targetRoom.scratchPath) tempDirs.push(targetRoom.scratchPath);

      const applied = applyWorkspaceHandoffToRoom({
        store,
        targetRoom,
        handoffRegistry: registry,
        draft: {
          sourceRoomId: sourceRoom.id,
          summary: '已敲定极简黑白粗拱桥方向，进入主控落地阶段。',
          nextSteps: ['完成 SVG 像素对齐', '打包 macOS .icns'],
          taskIds: [tProgress.id, tTodo.id],
          copyScratchFiles: true,
          markSourceTasksDone: true,
          includeContextTail: true,
        },
      });

      expect(applied.transferredTasks).toHaveLength(2);
      expect(applied.transferredTasks.every((t) => t.roomId === targetRoom.id)).toBe(true);
      expect(applied.transferredTasks.every((t) => t.status === 'todo')).toBe(true);
      expect(applied.copiedScratchFileCount).toBe(1);
      expect(applied.sourceTasksMarkedDone).toBe(true);

      // Source tasks marked done as requested
      const srcTasksAfter = store.listTasks(sourceRoom.id);
      expect(srcTasksAfter.every((t) => t.status === 'done')).toBe(true);

      // Scratch file copied into target room's scratch dir
      const targetScratch = ensureRoomScratchDir(targetRoom)!;
      expect(fs.existsSync(path.join(targetScratch, 'bridge-draft.svg'))).toBe(true);

      // Briefing message planted in target room with structured metadata & context tail
      const meta = applied.briefingMessage.metadata.workspaceHandoff as WorkspaceHandoffMetadata;
      expect(meta.sourceRoomName).toBe('头脑风暴室');
      expect(meta.sourceMode).toBe('peer');
      expect(meta.targetMode).toBe('coordinator');
      expect(meta.transferredTaskCount).toBe(2);
      expect(meta.copiedScratchFileCount).toBe(1);
      expect(applied.briefingMessage.body).toContain('极简黑白粗拱桥方向');
      expect(applied.briefingMessage.body).toContain('Claude');
      expect(applied.briefingMessage.body).toContain('Codex');

      // Quiet back-reference note posted in source room
      expect(applied.sourceNoticeMessage.roomId).toBe(sourceRoom.id);
      expect(applied.sourceNoticeMessage.body).toContain('图标落地执行');

      // Saved to HandoffRegistry under target room
      expect(registry.list(targetRoom.id)).toHaveLength(1);
    } finally {
      store.close();
    }
  });
});

describe('room mode, lead identity, and lead provider locks', () => {
  it('locks room mode and existing coordinator leadAgentId while allowing non-mode updates', () => {
    const coordRoom = makeRoom({ mode: 'coordinator', leadAgentId: 'lead_1' });
    const peerRoom = makeRoom({ mode: 'peer', leadAgentId: null });

    expect(() => validateRoomUpdateLock(coordRoom, { mode: 'peer' }, 2)).toThrow(/ROOM_MODE_LOCKED/);
    expect(() => validateRoomUpdateLock(peerRoom, { mode: 'coordinator' }, 2)).toThrow(
      /ROOM_MODE_LOCKED/
    );
    expect(() => validateRoomUpdateLock(peerRoom, { leadAgentId: 'agent_1' }, 2)).toThrow(
      /ROOM_MODE_LOCKED/
    );
    expect(() => validateRoomUpdateLock(coordRoom, { leadAgentId: 'worker_1' }, 2)).toThrow(
      /ROOM_LEAD_LOCKED/
    );
    expect(() => validateRoomUpdateLock(coordRoom, { leadAgentId: null }, 2)).toThrow(
      /ROOM_LEAD_LOCKED/
    );

    // Same mode / same lead / unrelated settings remain allowed
    expect(() =>
      validateRoomUpdateLock(coordRoom, { name: '新名称', leadAgentId: 'lead_1' }, 2)
    ).not.toThrow();
    // Initial recovery assignment when coordinator room has no lead yet is allowed
    expect(() =>
      validateRoomUpdateLock(
        makeRoom({ mode: 'coordinator', leadAgentId: null }),
        { leadAgentId: 'lead_1' },
        1
      )
    ).not.toThrow();
  });

  it('locks Lead provider and deletion while allowing Lead model changes and worker/peer edits', () => {
    const coordRoom = makeRoom({ mode: 'coordinator', leadAgentId: 'lead_1' });
    const peerRoom = makeRoom({ mode: 'peer', leadAgentId: null });
    const lead = makeAgent({ id: 'lead_1', role: 'lead', provider: 'codex_app_server' });
    const worker = makeAgent({ id: 'worker_1', role: 'worker', provider: 'claude_cli' });
    const peer = makeAgent({ id: 'peer_1', role: 'peer', provider: 'claude_cli' });

    expect(isRoomLeadAgent(coordRoom, lead)).toBe(true);
    expect(isRoomLeadAgent(coordRoom, worker)).toBe(false);
    expect(isRoomLeadAgent(peerRoom, peer)).toBe(false);

    // Lead provider change rejected; same provider (e.g. changing model/effort) allowed
    expect(() => validateAgentProviderUpdateLock(coordRoom, lead, 'claude_cli')).toThrow(
      /ROOM_LEAD_PROVIDER_LOCKED/
    );
    expect(() =>
      validateAgentProviderUpdateLock(coordRoom, lead, 'codex_app_server')
    ).not.toThrow();

    // Worker and peer provider changes remain allowed
    expect(() =>
      validateAgentProviderUpdateLock(coordRoom, worker, 'codex_app_server')
    ).not.toThrow();
    expect(() =>
      validateAgentProviderUpdateLock(peerRoom, peer, 'codex_app_server')
    ).not.toThrow();

    // Lead deletion rejected; worker and peer deletion remain allowed
    expect(() => validateAgentDeleteLock(coordRoom, lead)).toThrow(/ROOM_LEAD_LOCKED/);
    expect(() => validateAgentDeleteLock(coordRoom, worker)).not.toThrow();
    expect(() => validateAgentDeleteLock(peerRoom, peer)).not.toThrow();
  });
});
