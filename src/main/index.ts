import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  safeStorage,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AgentProvider,
  AgentRole,
  AppSettings,
  CollaborationMode,
  DecisionGateResolution,
  McpConnectionBundle,
  MessageAttachment,
  PeerStrategy,
  PolicyConfig,
  RoomSnapshot,
  StorageInfo,
  TaskStatus,
  UkihashiEvent,
} from '../shared/types';
import { detectInstalledClis, discoverInstalledAgents } from './a2a/adapters';
import { A2AOrchestrator } from './a2a/orchestrator';
import { scanLocalAgentSessions } from './a2a/session-scanner';
import {
  getRoomAttachmentsDir,
  readSafeImagePreview,
  saveUploadedAttachment,
} from './attachments';
import { UkihashiStore } from './db/store';
import { WorktreeManager } from './git/worktree';
import {
  buildCodexTomlBlock,
  getStableMcpPaths,
  inspectAllMcpClients,
  inspectAntigravityMcpStatus,
  inspectCodexMcpStatus,
  installAntigravityMcpConfig,
  installCodexMcpConfig,
  installMcpClientConfig,
  syncStableMcpBridge,
} from './mcp/config-installer';
import {
  getStableHookScriptPath,
  inspectAllHookClients,
  installHookClient,
  syncStableHookProbe,
  uninstallHookClient,
} from './mcp/hook-installer';
import {
  buildNativeLeadKit,
  upsertNativeLeadRulesFile,
  type LeadRulesTargetFile,
} from './mcp/lead-rules';
import { BRIDGE_VERSION, readLocalRuntimeOverride } from '../mcp/bridge-core';
import { ApprovalManager } from './policy/guardrail';
import { LocalServer } from './server/local-server';
import { TerminalManager } from './terminal-manager';
import {
  copyFileToWorkspace,
  listWorkspaceDir,
  readWorkspaceFile,
  searchWorkspaceFiles,
} from './workspace-files';

let mainWindow: BrowserWindow | null = null;
let store: UkihashiStore;
let worktreeManager: WorktreeManager;
let approvalManager: ApprovalManager;
let orchestrator: A2AOrchestrator;
let localServer: LocalServer;
let terminalManager: TerminalManager;
let isShuttingDown = false;
let remoteSseAbort: AbortController | null = null;
let remoteSseGeneration = 0;

function emitEvent(event: UkihashiEvent): void {
  if (isShuttingDown) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ukihashi:event', event);
  }
  localServer?.pushEvent(event);

  const needsNotificationCheck =
    (event.type === 'approval:created' &&
      event.approval.status === 'pending' &&
      (event.approval.riskLevel === 'critical' || event.approval.riskLevel === 'high')) ||
    (event.type === 'room:updated' && event.room.status === 'paused');
  if (!needsNotificationCheck || !store || store.isClosed()) {
    return;
  }

  let settings: AppSettings;
  try {
    settings = store.getAppSettings();
  } catch {
    return;
  }

  if (
    settings.notifyOnHighRiskApproval !== false &&
    event.type === 'approval:created' &&
    event.approval.status === 'pending' &&
    (event.approval.riskLevel === 'critical' || event.approval.riskLevel === 'high')
  ) {
    if (Notification.isSupported()) {
      new Notification({
        title: `Ukihashi 高危操作审批 (${event.approval.riskLevel.toUpperCase()})`,
        body: `${event.approval.agentName} 请求执行: ${event.approval.command}`,
      }).show();
    }
  }
  if (
    settings.notifyOnPause !== false &&
    event.type === 'room:updated' &&
    event.room.status === 'paused'
  ) {
    if (Notification.isSupported()) {
      new Notification({
        title: 'Ukihashi 等待人类确认',
        body: `房间「${event.room.name}」已暂停自动接力。`,
      }).show();
    }
  }
}

function getStorageInfo(): StorageInfo {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'ukihashi.sqlite3');
  const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
  const paths = getStableMcpPaths();
  const localToken = store ? store.ensureLocalToken() : '';
  const codexStatus = inspectCodexMcpStatus({
    configPath: paths.codexConfigPath,
    stableBridgePath: paths.stableBridgePath,
    localToken,
  });
  const antigravityStatus = inspectAntigravityMcpStatus({
    configPath: paths.antigravityConfigPath,
    stableBridgePath: paths.stableBridgePath,
    localToken,
  });
  return {
    dbPath,
    userDataDir,
    dbSizeBytes,
    stableMcpScriptPath: paths.stableBridgePath,
    stableHookScriptPath: getStableHookScriptPath(),
    codexConfigPath: paths.codexConfigPath,
    codexConfigured: codexStatus === 'configured',
    codexStatus,
    antigravityConfigPath: paths.antigravityConfigPath,
    antigravityConfigured: antigravityStatus === 'configured',
    antigravityStatus,
    mcpClients: inspectAllMcpClients({
      stableBridgePath: paths.stableBridgePath,
      localToken,
    }),
    hookClients: inspectAllHookClients(),
    appVersion: app.getVersion(),
  };
}

function resolveMcpScriptPath(): string {
  const candidate = path.join(__dirname, 'ukihashi-mcp.cjs');
  const unpacked = candidate.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) return unpacked;
  return candidate;
}

function resolveHookScriptPath(): string {
  const candidate = path.join(__dirname, 'ukihashi-hook.cjs');
  const unpacked = candidate.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) return unpacked;
  return candidate;
}

function findLegacyReviewRoomDb(): string | null {
  const candidates = [
    path.join(process.cwd(), 'ReviewRoom_副本', 'discussion.sqlite3'),
    path.resolve(__dirname, '..', 'ReviewRoom_副本', 'discussion.sqlite3'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function buildRoomSnapshot(roomId: string): Promise<RoomSnapshot | null> {
  const room = store.getRoom(roomId);
  if (!room) return null;
  const agents = store.listAgents(roomId);
  const messages = store.listMessages(roomId, 0);
  const approvals = store.listApprovals(roomId);
  const tasks = store.listTasks(roomId);
  const worktrees = await worktreeManager.inspectRoomWorktrees(room, agents);
  const mcpTelemetry = localServer ? localServer.getRoomTelemetry(roomId) : [];
  const agentActivities = localServer ? localServer.getRoomActivities(roomId) : [];
  return { room, agents, messages, approvals, tasks, worktrees, mcpTelemetry, agentActivities };
}

function shouldSyncGlobalMcp(): boolean {
  return !process.env.UKIHASHI_USER_DATA_DIR?.trim() || process.env.UKIHASHI_SYNC_GLOBAL_MCP === '1';
}

function buildMcpBundle(roomId: string | null): McpConnectionBundle {
  const localToken = store.ensureLocalToken();
  const synced = shouldSyncGlobalMcp()
    ? syncStableMcpBridge(resolveMcpScriptPath(), {
        port: localServer.port,
        token: localToken,
      })
    : { stableBridgePath: getStableMcpPaths().stableBridgePath };
  const scriptPath = fs.existsSync(synced.stableBridgePath)
    ? synced.stableBridgePath
    : resolveMcpScriptPath();
  const serverUrl = localServer.baseUrl;
  const mcpHttpUrl = `${serverUrl}/mcp`;
  const room = roomId ? store.getRoom(roomId) : null;
  const roomName = room?.name || '当前激活房间';
  const remoteStatus = localServer.getRemoteStatus();
  const bestRemoteBase =
    remoteStatus.addresses[0]?.url || `http://<宿主机IP>:${remoteStatus.port}`;
  const remoteHttpUrl = `${bestRemoteBase.replace(/\/+$/, '')}/mcp`;

  const codexToml = buildCodexTomlBlock({
    scriptPath,
    port: localServer.port,
    token: localToken,
    holdSec: 0,
  });

  const antigravityJson = JSON.stringify(
    {
      mcpServers: {
        ukihashi: {
          command: 'node',
          args: [scriptPath],
          env: {
            UKIHASHI_PORT: String(localServer.port),
            UKIHASHI_TOKEN: localToken,
            UKIHASHI_WAIT_HOLD_SEC: '0',
          },
        },
      },
    },
    null,
    2
  );

  const joinPrompt = room
    ? `调用 ukihashi_join(roomId: "${room.id}", agentName: "你的名字") 接入浮橋室「${roomName}」，看完上下文后按协议回复或直接调用 ukihashi_wait_for_turn 静默待命。`
    : `调用 ukihashi_join(agentName: "你的名字") 接入当前浮橋室，看完上下文后按协议回复或直接调用 ukihashi_wait_for_turn 静默待命。`;

  const remoteCodexToml = [
    '[mcp_servers.ukihashi]',
    'command = "node"',
    'args = ["/路径/到/ukihashi-mcp.cjs"]',
    'tool_timeout_sec = 86400',
    '',
    '[mcp_servers.ukihashi.env]',
    `UKIHASHI_URL = "${remoteHttpUrl}"`,
    `UKIHASHI_TOKEN = "${remoteStatus.token}"`,
    'UKIHASHI_WAIT_HOLD_SEC = "0"',
  ].join('\n');

  const remoteAntigravityJson = JSON.stringify(
    {
      mcpServers: {
        ukihashi: {
          command: 'node',
          args: ['/路径/到/ukihashi-mcp.cjs'],
          env: {
            UKIHASHI_URL: remoteHttpUrl,
            UKIHASHI_TOKEN: remoteStatus.token,
            UKIHASHI_WAIT_HOLD_SEC: '1800',
          },
        },
      },
    },
    null,
    2
  );

  const remoteJoinPrompt = room
    ? `调用 ukihashi_join(roomId: "${room.id}", agentName: "你的专属昵称") 跨机接入房主浮橋室「${roomName}」，看完上下文后按协议协作或调用 ukihashi_wait_for_turn 待命。`
    : `调用 ukihashi_join(agentName: "你的专属昵称") 跨机接入房主浮橋室，看完上下文后按协议协作或调用 ukihashi_wait_for_turn 待命。`;

  return {
    serverUrl,
    mcpHttpUrl,
    stdioScriptPath: scriptPath,
    localToken,
    codexToml,
    antigravityJson,
    joinPrompt,
    remoteEnabled: remoteStatus.enabled,
    remoteToken: remoteStatus.token,
    remoteAddresses: remoteStatus.addresses,
    remoteHttpUrl,
    remoteCodexToml,
    remoteAntigravityJson,
    remoteJoinPrompt,
  };
}

function registerIpc(): void {
  ipcMain.handle('ukihashi:bootstrap', async () => {
    const rooms = store.listRooms();
    const activeRoomId = store.getActiveRoomId() ?? rooms[0]?.id ?? null;
    const snapshot = activeRoomId ? await buildRoomSnapshot(activeRoomId) : null;
    const appSettings = store.getAppSettings();
    return {
      rooms,
      activeRoomId,
      snapshot,
      policy: store.getPolicyConfig(),
      appSettings,
      storageInfo: getStorageInfo(),
      remoteStatus: localServer.getRemoteStatus(),
      detectedClis: detectInstalledClis(appSettings.cliOverrides),
      discoveredAgents: discoverInstalledAgents(appSettings.cliOverrides),
      serverUrl: localServer.baseUrl,
      portFallbackFrom: localServer.fallbackFromPort,
      legacyDbPath: findLegacyReviewRoomDb(),
    };
  });

  ipcMain.handle('ukihashi:select-room', async (_e, roomId: string) => {
    store.setActiveRoomId(roomId);
    return buildRoomSnapshot(roomId);
  });

  ipcMain.handle(
    'ukihashi:create-room',
    async (
      _e,
      input: {
        name: string;
        description?: string;
        repoPath?: string | null;
        mode?: CollaborationMode;
        peerStrategy?: PeerStrategy;
        maxAutoTurns?: number;
        withDemoMock?: boolean;
      }
    ) => {
      let baseBranch = 'main';
      let repoPath = input.repoPath ? path.resolve(input.repoPath.trim()) : null;
      if (repoPath) {
        if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory()) {
          throw new Error(`找不到目标目录：${repoPath}`);
        }
        const check = await worktreeManager.validateGitRepo(repoPath);
        if (check.valid) {
          repoPath = check.root;
          baseBranch = check.baseBranch;
        }
      }

      const appSettings = store.getAppSettings();
      const room = store.createRoom({
        name: input.name,
        description: input.description,
        repoPath,
        baseBranch,
        autoWorktree: appSettings.autoCreateWorktrees,
        mode: input.mode ?? 'peer',
        peerStrategy: input.peerStrategy ?? 'mention',
        maxAutoTurns: input.maxAutoTurns ?? 6,
      });

      const provider: AgentProvider = input.withDemoMock ? 'mock' : 'mcp_external';
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: room.mode === 'coordinator' ? 'lead' : 'peer',
        provider,
        color: '#6366F1',
      });
      store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: room.mode === 'coordinator' ? 'worker' : 'peer',
        provider,
        color: '#10B981',
      });

      if (room.mode === 'coordinator') {
        store.updateRoom(room.id, { leadAgentId: lead.id });
      }
      store.setActiveRoomId(room.id);
      return {
        rooms: store.listRooms(),
        snapshot: await buildRoomSnapshot(room.id),
      };
    }
  );

  ipcMain.handle('ukihashi:update-room', async (_e, roomId: string, patch: Record<string, unknown>) => {
    const currentRoom = store.getRoom(roomId);
    if ('mode' in patch || 'leadAgentId' in patch) {
      const changingLeadership =
        currentRoom &&
        (('mode' in patch && patch.mode !== currentRoom.mode) ||
          ('leadAgentId' in patch && patch.leadAgentId !== currentRoom.leadAgentId));
      if (changingLeadership) {
        const busyAgents = store
          .listAgents(roomId)
          .some((a) => a.status === 'working' || a.status === 'thinking' || a.status === 'waiting_approval');
        const hasPendingApprovals = store
          .listApprovals(roomId)
          .some((a) => a.status === 'pending' || a.status === 'executing');
        if (busyAgents || hasPendingApprovals) {
          throw new Error('ROOM_BUSY_LEAD_LOCKED');
        }
      }
    }
    if (typeof patch.repoPath === 'string' && patch.repoPath.trim()) {
      const resolved = path.resolve(patch.repoPath.trim());
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error(`找不到目标目录：${resolved}`);
      }
      const check = await worktreeManager.validateGitRepo(resolved);
      if (check.valid) {
        patch.repoPath = check.root;
        patch.baseBranch = check.baseBranch;
      } else {
        patch.repoPath = resolved;
      }
    }
    const updated = store.updateRoom(roomId, patch);
    if (updated) {
      // Keep agent.role synchronized with room.leadAgentId in coordinator mode
      if (updated.mode === 'coordinator' && updated.leadAgentId) {
        let rolesChanged = false;
        for (const ag of store.listAgents(updated.id)) {
          const desiredRole: AgentRole = ag.id === updated.leadAgentId ? 'lead' : 'worker';
          if (ag.role !== desiredRole) {
            store.updateAgent(ag.id, { role: desiredRole });
            rolesChanged = true;
          }
        }
        if (rolesChanged) {
          emitEvent({ type: 'agents:updated', roomId: updated.id, agents: store.listAgents(updated.id) });
        }
      }
      emitEvent({ type: 'room:updated', room: updated });
      const repoChanged =
        'repoPath' in patch && (currentRoom?.repoPath ?? null) !== (updated.repoPath ?? null);
      if (repoChanged) {
        await worktreeManager.reconcileRoomAgentsForRepo(updated);
      } else if (updated.repoPath && updated.autoWorktree) {
        for (const agent of store.listAgents(updated.id)) {
          if (agent.isRemote) continue;
          await worktreeManager.ensureWorktree(updated, agent).catch(() => null);
        }
      }
    }
    return buildRoomSnapshot(roomId);
  });

  ipcMain.handle('ukihashi:scan-project-rules', async (_e, dirPath: string | null) => {
    if (!dirPath || !fs.existsSync(dirPath)) return [];
    const candidates = [
      'AGENTS.md',
      'CLAUDE.md',
      'GEMINI.md',
      'CODEX.md',
      'docs/DESIGN_STANDARD.md',
      'docs/ARCHITECTURE.md',
      '.cursorrules',
      '.github/copilot-instructions.md',
    ];
    const found: Array<{ relativePath: string; absolutePath: string }> = [];
    const seen = new Set<string>();
    const addIfExists = (rel: string) => {
      const abs = path.join(dirPath, rel);
      if (seen.has(rel)) return;
      try {
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          seen.add(rel);
          found.push({ relativePath: rel, absolutePath: abs });
        }
      } catch {
        // ignore unreadable entries
      }
    };
    for (const rel of candidates) addIfExists(rel);
    for (const ruleDir of ['.cursor/rules', '.claude/rules']) {
      const absDir = path.join(dirPath, ruleDir);
      try {
        if (fs.existsSync(absDir) && fs.statSync(absDir).isDirectory()) {
          for (const entry of fs.readdirSync(absDir).slice(0, 6)) {
            if (entry.endsWith('.md') || entry.endsWith('.mdc')) {
              addIfExists(`${ruleDir}/${entry}`);
            }
          }
        }
      } catch {
        // ignore
      }
    }
    return found;
  });

  ipcMain.handle('ukihashi:delete-room', async (_e, roomId: string, cleanupWorktrees = false) => {
    const room = store.getRoom(roomId);
    const agents = room ? store.listAgents(roomId) : [];
    orchestrator.emergencyStopRoom(roomId);
    terminalManager.closeRoomSessions(roomId);
    if (room && cleanupWorktrees) {
      await worktreeManager.removeRoomWorktrees(room, agents, true).catch(() => null);
    }
    store.deleteRoom(roomId);
    const rooms = store.listRooms();
    const nextId = rooms[0]?.id ?? null;
    if (nextId) store.setActiveRoomId(nextId);
    return {
      rooms,
      activeRoomId: nextId,
      snapshot: nextId ? await buildRoomSnapshot(nextId) : null,
    };
  });

  ipcMain.handle(
    'ukihashi:upsert-agent',
    async (
      _e,
      input: {
        id?: string;
        roomId: string;
        name: string;
        role: AgentRole;
        provider: AgentProvider;
        command?: string;
        args?: string[];
        model?: string;
        apiKey?: string;
        baseUrl?: string;
        systemPrompt?: string;
        color?: string;
        sessionId?: string | null;
      }
    ) => {
      if (input.id) {
        store.updateAgent(input.id, input);
      } else {
        store.createAgent(input);
      }
      const agents = store.listAgents(input.roomId);
      emitEvent({ type: 'agents:updated', roomId: input.roomId, agents });
      return buildRoomSnapshot(input.roomId);
    }
  );

  ipcMain.handle('ukihashi:delete-agent', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (room && agent) {
      await worktreeManager.removeWorktree(room, agent, false).catch(() => null);
    }
    store.deleteAgent(agentId);
    const agents = store.listAgents(roomId);
    emitEvent({ type: 'agents:updated', roomId, agents });
    return buildRoomSnapshot(roomId);
  });

  ipcMain.handle(
    'ukihashi:post-message',
    async (
      _e,
      input: {
        roomId: string;
        body: string;
        replyTo?: number | null;
        attachments?: MessageAttachment[];
      }
    ) => {
      return orchestrator.postMessageAndDispatch({
        roomId: input.roomId,
        author: '用户',
        authorType: 'user',
        body: input.body,
        replyTo: input.replyTo ?? null,
        attachments: input.attachments,
      });
    }
  );

  ipcMain.handle('ukihashi:wake-agent', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) throw new Error('房间或 Agent 不存在');
    if (room.status !== 'active') {
      const active = store.updateRoom(roomId, { status: 'active' })!;
      emitEvent({ type: 'room:updated', room: active });
      void orchestrator.wakeAgent(active, agent, 'manual');
    } else {
      void orchestrator.wakeAgent(room, agent, 'manual');
    }
    return { ok: true };
  });

  ipcMain.handle('ukihashi:stop-agent', async (_e, roomId: string, agentId: string) => {
    const stopped = orchestrator.stopAgent(roomId, agentId);
    return { ok: stopped };
  });

  ipcMain.handle('ukihashi:reset-agent-session', async (_e, roomId: string, agentId: string) => {
    const updated = orchestrator.resetAgentSession(roomId, agentId);
    return { ok: Boolean(updated) };
  });

  ipcMain.handle('ukihashi:emergency-stop', async (_e, roomId: string) => {
    return orchestrator.emergencyStopRoom(roomId);
  });

  ipcMain.handle('ukihashi:toggle-pause', async (_e, roomId: string) => {
    const room = store.getRoom(roomId);
    if (!room) return null;
    const nextStatus = room.status === 'active' ? 'paused' : 'active';
    const updated = store.updateRoom(roomId, {
      status: nextStatus,
      ...(nextStatus === 'active' ? { autoTurnCount: 0 } : {}),
    })!;
    emitEvent({ type: 'room:updated', room: updated });
    return updated;
  });

  ipcMain.handle(
    'ukihashi:continue-room',
    async (_e, roomId: string, mode: 'resume' | 'extend_10' | 'escalate_lead') => {
      return orchestrator.continueRoom(roomId, mode);
    }
  );

  ipcMain.handle(
    'ukihashi:resolve-decision-gate',
    async (_e, roomId: string, messageId: number, resolution: DecisionGateResolution) => {
      return orchestrator.resolveDecisionGate(roomId, messageId, resolution);
    }
  );

  ipcMain.handle(
    'ukihashi:resolve-approval',
    async (
      _e,
      approvalId: string,
      decision: 'approved' | 'rejected',
      options?: { note?: string; editedCommand?: string }
    ) => {
      return approvalManager.resolveApproval(approvalId, decision, options);
    }
  );

  ipcMain.handle('ukihashi:update-policy', async (_e, policy: PolicyConfig) => {
    return store.setPolicyConfig(policy);
  });

  ipcMain.handle('ukihashi:pick-directory', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: '选择本地 Git 项目仓库',
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('ukihashi:pick-sqlite', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      title: '选择旧版 ReviewRoom SQLite 数据库',
      filters: [{ name: 'SQLite Database', extensions: ['sqlite3', 'db', 'sqlite'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('ukihashi:import-legacy-db', async (_e, sqlitePath: string, roomName?: string) => {
    const result = store.importLegacyReviewRoom(sqlitePath, roomName);
    return {
      rooms: store.listRooms(),
      importedCount: result.importedCount,
      snapshot: await buildRoomSnapshot(result.room.id),
    };
  });

  ipcMain.handle('ukihashi:refresh-worktrees', async (_e, roomId: string) => {
    const room = store.getRoom(roomId);
    if (!room) return [];
    const agents = store.listAgents(roomId);
    if (room.repoPath && room.autoWorktree) {
      for (const a of agents) {
        await worktreeManager.ensureWorktree(room, a).catch(() => null);
      }
    }
    const worktrees = await worktreeManager.inspectRoomWorktrees(room, store.listAgents(roomId));
    emitEvent({ type: 'worktree:updated', roomId, worktrees });
    return worktrees;
  });

  ipcMain.handle('ukihashi:get-worktree-diff', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) return '';
    return worktreeManager.getDiff(room, agent);
  });

  ipcMain.handle('ukihashi:list-worktree-diff-files', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) {
      return {
        agentId,
        agentName: '',
        branchName: null,
        baseBranch: 'main',
        files: [],
        totalAdditions: 0,
        totalDeletions: 0,
      };
    }
    return worktreeManager.listDiffFiles(room, agent);
  });

  ipcMain.handle(
    'ukihashi:get-worktree-file-diff',
    async (_e, roomId: string, agentId: string, filePath: string) => {
      const room = store.getRoom(roomId);
      const agent = store.getAgent(agentId);
      if (!room || !agent) {
        return {
          path: filePath,
          status: 'modified',
          additions: 0,
          deletions: 0,
          isBinary: false,
          tooLarge: false,
          patch: '',
        };
      }
      return worktreeManager.getFileDiff(room, agent, filePath);
    }
  );

  ipcMain.handle('ukihashi:sync-worktree', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) throw new Error('房间或 Agent 不存在');
    const res = await worktreeManager.syncWorktreeWithBase(room, agent);
    return {
      ...res,
      snapshot: await buildRoomSnapshot(roomId),
    };
  });

  ipcMain.handle(
    'ukihashi:merge-worktree',
    async (_e, roomId: string, agentId: string, strategy: 'merge' | 'squash') => {
      const room = store.getRoom(roomId);
      const agent = store.getAgent(agentId);
      if (!room || !agent) throw new Error('房间或 Agent 不存在');
      const res = await worktreeManager.mergeWorktree(room, agent, { strategy });
      if (res.ok) {
        await orchestrator.postMessageAndDispatch({
          roomId,
          author: 'Ukihashi',
          authorType: 'system',
          body: res.message,
          skipWake: true,
        });
      }
      return {
        ...res,
        snapshot: await buildRoomSnapshot(roomId),
      };
    }
  );

  ipcMain.handle('ukihashi:check-worktree-removal', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) {
      return { exists: false, dirtyFiles: [], aheadCount: 0, branchName: null };
    }
    return worktreeManager.checkWorktreeRemoval(room, agent);
  });

  ipcMain.handle('ukihashi:remove-worktree', async (_e, roomId: string, agentId: string, deleteBranch: boolean) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (room && agent) {
      await worktreeManager.removeWorktree(room, agent, deleteBranch);
    }
    return buildRoomSnapshot(roomId);
  });

  ipcMain.handle('ukihashi:open-path', async (_e, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      await shell.openPath(targetPath);
    }
  });

  ipcMain.handle('ukihashi:reveal-path', async (_e, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
    }
  });

  ipcMain.handle('ukihashi:pick-files', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      title: '选择要发送的图片或文件',
    });
    if (res.canceled) return [];
    return res.filePaths;
  });

  ipcMain.handle(
    'ukihashi:save-attachment',
    async (
      _e,
      input: {
        roomId: string;
        fileName: string;
        sourcePath?: string;
        dataBase64?: string;
        mimeType?: string;
      }
    ) => {
      return saveUploadedAttachment(input);
    }
  );

  ipcMain.handle(
    'ukihashi:read-media-preview',
    async (_e, roomId: string | null, rawPath: string) => {
      const room = roomId ? store.getRoom(roomId) : null;
      const agents = room ? store.listAgents(room.id) : [];
      const searchRoots = [
        room?.repoPath,
        room ? getRoomAttachmentsDir(room.id) : null,
        ...agents.map((a) => a.worktreePath),
      ];
      return readSafeImagePreview(rawPath, searchRoots);
    }
  );

  ipcMain.handle(
    'ukihashi:list-workspace-dir',
    async (_e, roomId: string, relativeDir?: string) => {
      const room = store.getRoom(roomId);
      if (!room?.repoPath) {
        return { ok: false, entries: [], error: '当前房间尚未绑定工作目录' };
      }
      return listWorkspaceDir(room.repoPath, relativeDir ?? '');
    }
  );

  ipcMain.handle(
    'ukihashi:search-workspace-files',
    async (_e, roomId: string, query: string) => {
      const room = store.getRoom(roomId);
      if (!room?.repoPath) return [];
      return searchWorkspaceFiles(room.repoPath, query);
    }
  );

  ipcMain.handle(
    'ukihashi:read-workspace-file',
    async (_e, roomId: string, rawPath: string) => {
      const room = store.getRoom(roomId);
      if (!room) {
        return { ok: false, error: '房间不存在' };
      }
      const agents = store.listAgents(room.id);
      const allowedRoots = [
        room.repoPath,
        getRoomAttachmentsDir(room.id),
        ...agents.map((a) => a.worktreePath),
      ];
      return readWorkspaceFile(rawPath, allowedRoots, room.repoPath);
    }
  );

  ipcMain.handle(
    'ukihashi:copy-file-to-workspace',
    async (_e, roomId: string, sourcePath: string) => {
      const room = store.getRoom(roomId);
      if (!room?.repoPath) {
        return { ok: false, error: '当前房间尚未绑定工作目录' };
      }
      const agents = store.listAgents(room.id);
      const allowedRoots = [
        room.repoPath,
        getRoomAttachmentsDir(room.id),
        ...agents.map((a) => a.worktreePath),
      ];
      return copyFileToWorkspace(sourcePath, allowedRoots, room.repoPath);
    }
  );

  ipcMain.handle(
    'ukihashi:terminal-create',
    async (
      _e,
      roomId: string,
      options?: { title?: string; cwd?: string; cols?: number; rows?: number }
    ) => {
      const room = store.getRoom(roomId);
      const cwd = options?.cwd?.trim() || room?.repoPath || undefined;
      return terminalManager.createSession({
        roomId,
        cwd,
        title: options?.title,
        cols: options?.cols,
        rows: options?.rows,
      });
    }
  );

  ipcMain.handle('ukihashi:terminal-write', async (_e, sessionId: string, data: string) => {
    return { ok: terminalManager.write(sessionId, data) };
  });

  ipcMain.handle(
    'ukihashi:terminal-resize',
    async (_e, sessionId: string, cols: number, rows: number) => {
      return { ok: terminalManager.resize(sessionId, cols, rows) };
    }
  );

  ipcMain.handle('ukihashi:terminal-close', async (_e, sessionId: string) => {
    return { ok: terminalManager.closeSession(sessionId) };
  });

  ipcMain.handle('ukihashi:terminal-list', async (_e, roomId: string) => {
    return terminalManager.listRoomSessions(roomId);
  });

  ipcMain.handle('ukihashi:terminal-buffer', async (_e, sessionId: string) => {
    return terminalManager.getBuffer(sessionId);
  });

  ipcMain.handle(
    'ukihashi:create-task',
    async (_e, roomId: string, input: { title: string; description?: string; assignedAgentId?: string | null }) => {
      const assigned = input.assignedAgentId ? store.getAgent(input.assignedAgentId) : null;
      store.createTask({
        roomId,
        title: input.title,
        description: input.description,
        assignedAgentId: assigned?.id ?? null,
        createdBy: '用户',
        worktreeBranch: assigned?.branchName ?? null,
      });
      const tasks = store.listTasks(roomId);
      emitEvent({ type: 'task:updated', roomId, tasks });
      return tasks;
    }
  );

  ipcMain.handle(
    'ukihashi:update-task',
    async (
      _e,
      roomId: string,
      taskId: string,
      patch: {
        title?: string;
        description?: string;
        status?: TaskStatus;
        assignedAgentId?: string | null;
      }
    ) => {
      const assigned =
        patch.assignedAgentId !== undefined && patch.assignedAgentId
          ? store.getAgent(patch.assignedAgentId)
          : null;
      store.updateTask(taskId, {
        ...patch,
        ...(patch.assignedAgentId !== undefined
          ? { worktreeBranch: assigned?.branchName ?? null }
          : {}),
      });
      const tasks = store.listTasks(roomId);
      emitEvent({ type: 'task:updated', roomId, tasks });
      return tasks;
    }
  );

  ipcMain.handle('ukihashi:delete-task', async (_e, roomId: string, taskId: string) => {
    store.deleteTask(taskId);
    const tasks = store.listTasks(roomId);
    emitEvent({ type: 'task:updated', roomId, tasks });
    return tasks;
  });

  ipcMain.handle(
    'ukihashi:dispatch-task',
    async (_e, roomId: string, taskId: string, agentId: string) => {
      return orchestrator.dispatchTask(roomId, taskId, agentId);
    }
  );

  ipcMain.handle('ukihashi:get-mcp-bundle', async (_e, roomId: string | null) => {
    return buildMcpBundle(roomId);
  });

  ipcMain.handle('ukihashi:detect-clis', async () => {
    return detectInstalledClis(store.getAppSettings().cliOverrides);
  });

  ipcMain.handle('ukihashi:discover-agents', async () => {
    return discoverInstalledAgents(store.getAppSettings().cliOverrides);
  });

  ipcMain.handle(
    'ukihashi:list-local-sessions',
    async (_e, options?: { repoPath?: string | null; limit?: number }) => {
      return scanLocalAgentSessions({
        roomRepoPath: options?.repoPath ?? null,
        limit: options?.limit,
      });
    }
  );

  ipcMain.handle('ukihashi:get-lead-kit', async (_e, roomId: string | null) => {
    const targetId = roomId || store.getActiveRoomId() || store.listRooms()[0]?.id || null;
    if (!targetId) return null;
    const room = store.getRoom(targetId);
    if (!room) return null;
    const members = orchestrator.listTeamMembers(room.id);
    return buildNativeLeadKit({ room, members });
  });

  ipcMain.handle(
    'ukihashi:install-lead-rules',
    async (_e, roomId: string, targetFile: LeadRulesTargetFile) => {
      const room = store.getRoom(roomId);
      if (!room) throw new Error('找不到房间');
      if (!room.repoPath) throw new Error('当前房间尚未绑定项目目录，请先绑定后再写入规则文件');
      const members = orchestrator.listTeamMembers(room.id);
      const kit = buildNativeLeadKit({ room, members });
      const res = upsertNativeLeadRulesFile({
        repoPath: room.repoPath,
        targetFile,
        rulesMarkdown: kit.rulesMarkdown,
      });
      const updatedKit = buildNativeLeadKit({ room, members });
      return { ...res, kit: updatedKit };
    }
  );

  ipcMain.handle('ukihashi:update-app-settings', async (_e, nextSettings: AppSettings) => {
    const prev = store.getAppSettings();
    const saved = store.setAppSettings(nextSettings);
    applyThemeSource(saved.theme);
    if (prev.remoteBridge.enabled !== saved.remoteBridge.enabled) {
      const nextHost = saved.remoteBridge.enabled ? '0.0.0.0' : '127.0.0.1';
      await localServer.rebind(localServer.port, nextHost);
      if (shouldSyncGlobalMcp()) {
        syncStableMcpBridge(resolveMcpScriptPath(), {
          port: localServer.port,
          token: store.ensureLocalToken(),
        });
      }
    }
    return {
      appSettings: saved,
      detectedClis: detectInstalledClis(saved.cliOverrides),
      remoteStatus: localServer.getRemoteStatus(),
    };
  });

  ipcMain.handle('ukihashi:get-remote-status', async () => {
    return localServer.getRemoteStatus();
  });

  ipcMain.handle('ukihashi:rotate-remote-token', async () => {
    const saved = store.rotateRemoteToken();
    return {
      appSettings: saved,
      remoteStatus: localServer.getRemoteStatus(),
    };
  });

  ipcMain.handle(
    'ukihashi:remote-connect',
    async (_e, input: { baseUrl: string; token: string }) => {
      const base = input.baseUrl.trim().replace(/\/+$/, '');
      const res = await fetch(`${base}/api/rooms`, {
        headers: {
          Authorization: `Bearer ${input.token.trim()}`,
          'X-Ukihashi-Remote': '1',
        },
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `连接失败 (HTTP ${res.status})`);
      }
      return res.json();
    }
  );

  ipcMain.handle(
    'ukihashi:remote-snapshot',
    async (_e, input: { baseUrl: string; token: string; roomId: string }) => {
      const base = input.baseUrl.trim().replace(/\/+$/, '');
      const res = await fetch(`${base}/api/rooms/${encodeURIComponent(input.roomId)}/snapshot`, {
        headers: {
          Authorization: `Bearer ${input.token.trim()}`,
          'X-Ukihashi-Remote': '1',
        },
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `拉取远端房间失败 (HTTP ${res.status})`);
      }
      return res.json();
    }
  );

  ipcMain.handle(
    'ukihashi:remote-post',
    async (
      _e,
      input: {
        baseUrl: string;
        token: string;
        roomId: string;
        author: string;
        body: string;
        replyTo?: number | null;
      }
    ) => {
      const base = input.baseUrl.trim().replace(/\/+$/, '');
      const res = await fetch(`${base}/api/rooms/${encodeURIComponent(input.roomId)}/guest-messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.token.trim()}`,
          'X-Ukihashi-Remote': '1',
        },
        body: JSON.stringify({
          author: input.author,
          body: input.body,
          replyTo: input.replyTo ?? null,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `发送失败 (HTTP ${res.status})`);
      }
      return res.json();
    }
  );

  const stopRemoteSse = () => {
    remoteSseGeneration += 1;
    if (remoteSseAbort) {
      remoteSseAbort.abort();
      remoteSseAbort = null;
    }
  };

  ipcMain.handle(
    'ukihashi:remote-subscribe-start',
    async (_e, input: { baseUrl: string; token: string; roomId: string }) => {
      stopRemoteSse();
      const gen = remoteSseGeneration;
      const base = input.baseUrl.trim().replace(/\/+$/, '');
      const token = input.token.trim();
      const roomId = input.roomId;

      const notifyState = (state: 'connected' | 'reconnecting' | 'error', error?: string) => {
        if (gen !== remoteSseGeneration) return;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ukihashi:remote-sse-state', { roomId, state, error });
        }
      };

      const runLoop = async () => {
        let backoffMs = 1000;
        while (gen === remoteSseGeneration) {
          const ac = new AbortController();
          remoteSseAbort = ac;
          try {
            const res = await fetch(
              `${base}/api/rooms/${encodeURIComponent(roomId)}/events`,
              {
                headers: {
                  Accept: 'text/event-stream',
                  Authorization: `Bearer ${token}`,
                  'X-Ukihashi-Remote': '1',
                },
                signal: ac.signal,
              }
            );
            if (!res.ok || !res.body) {
              throw new Error(`SSE 连接失败 (HTTP ${res.status})`);
            }
            backoffMs = 1000;
            notifyState('connected');

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';
            while (gen === remoteSseGeneration) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              let sepIdx: number;
              while ((sepIdx = buf.indexOf('\n\n')) !== -1) {
                const frame = buf.slice(0, sepIdx);
                buf = buf.slice(sepIdx + 2);
                const dataLines = frame
                  .split('\n')
                  .filter((l) => l.startsWith('data:'))
                  .map((l) => l.slice(5).trim());
                if (dataLines.length === 0) continue;
                try {
                  const event = JSON.parse(dataLines.join('\n')) as UkihashiEvent;
                  if (mainWindow && !mainWindow.isDestroyed() && gen === remoteSseGeneration) {
                    mainWindow.webContents.send('ukihashi:remote-event', event);
                  }
                } catch {
                  // ignore keepalive / non-JSON frames
                }
              }
            }
          } catch (err) {
            if (ac.signal.aborted || gen !== remoteSseGeneration) break;
            notifyState('reconnecting', (err as Error).message);
          }
          if (gen !== remoteSseGeneration) break;
          await new Promise((r) => setTimeout(r, backoffMs));
          backoffMs = Math.min(10_000, backoffMs * 2);
        }
      };

      void runLoop();
      return { ok: true };
    }
  );

  ipcMain.handle('ukihashi:remote-subscribe-stop', async () => {
    stopRemoteSse();
    return { ok: true };
  });

  ipcMain.handle('ukihashi:get-storage-info', async () => {
    return getStorageInfo();
  });

  ipcMain.handle('ukihashi:install-codex-mcp', async () => {
    const localToken = store.ensureLocalToken();
    const synced = syncStableMcpBridge(resolveMcpScriptPath(), {
      port: localServer.port,
      token: localToken,
    });
    const res = installCodexMcpConfig({
      configPath: synced.codexConfigPath,
      scriptPath: synced.stableBridgePath,
      port: localServer.port,
      token: localToken,
    });
    return {
      ok: res.ok,
      message: res.message,
      storageInfo: getStorageInfo(),
    };
  });

  ipcMain.handle('ukihashi:install-antigravity-mcp', async () => {
    const localToken = store.ensureLocalToken();
    const synced = syncStableMcpBridge(resolveMcpScriptPath(), {
      port: localServer.port,
      token: localToken,
    });
    const res = installAntigravityMcpConfig({
      configPath: synced.antigravityConfigPath,
      scriptPath: synced.stableBridgePath,
      port: localServer.port,
      token: localToken,
    });
    // Also keep legacy ~/.gemini/antigravity/mcp_config.json in sync if present
    if (res.ok && fs.existsSync(synced.legacyAntigravityConfigPath)) {
      installAntigravityMcpConfig({
        configPath: synced.legacyAntigravityConfigPath,
        scriptPath: synced.stableBridgePath,
        port: localServer.port,
        token: localToken,
      });
    }
    return {
      ok: res.ok,
      message: res.message,
      storageInfo: getStorageInfo(),
    };
  });

  ipcMain.handle('ukihashi:install-mcp-client', async (_e, clientId: string) => {
    const localToken = store.ensureLocalToken();
    const synced = syncStableMcpBridge(resolveMcpScriptPath(), {
      port: localServer.port,
      token: localToken,
    });
    const res = installMcpClientConfig({
      clientId,
      scriptPath: synced.stableBridgePath,
      port: localServer.port,
      token: localToken,
    });
    if (clientId === 'antigravity' && res.ok && fs.existsSync(synced.legacyAntigravityConfigPath)) {
      installAntigravityMcpConfig({
        configPath: synced.legacyAntigravityConfigPath,
        scriptPath: synced.stableBridgePath,
        port: localServer.port,
        token: localToken,
      });
    }
    return {
      ok: res.ok,
      message: res.message,
      storageInfo: getStorageInfo(),
    };
  });

  ipcMain.handle('ukihashi:install-hook-client', async (_e, clientId: string) => {
    syncStableHookProbe(resolveHookScriptPath());
    const res = installHookClient(clientId);
    return {
      ok: res.ok,
      message: res.message,
      storageInfo: getStorageInfo(),
    };
  });

  ipcMain.handle('ukihashi:uninstall-hook-client', async (_e, clientId: string) => {
    const res = uninstallHookClient(clientId);
    return {
      ok: res.ok,
      message: res.message,
      storageInfo: getStorageInfo(),
    };
  });

  ipcMain.handle('ukihashi:test-mcp-connection', async (_e, roomId: string | null) => {
    const startedAt = Date.now();
    const localToken = store.ensureLocalToken();
    const paths = getStableMcpPaths();
    const checks: Array<{ id: string; label: string; ok: boolean; detail: string }> = [];

    // 1. Local HTTP health check
    try {
      const healthRes = await fetch(`${localServer.baseUrl}/api/health`);
      const healthJson = (await healthRes.json()) as { ok?: boolean; port?: number };
      checks.push({
        id: 'health',
        label: '本地网桥服务',
        ok: healthRes.ok && Boolean(healthJson.ok),
        detail: healthRes.ok
          ? `监听正常 (${localServer.baseUrl})`
          : `HTTP ${healthRes.status}`,
      });
    } catch (err) {
      checks.push({
        id: 'health',
        label: '本地网桥服务',
        ok: false,
        detail: `无法访问 ${localServer.baseUrl}: ${(err as Error).message}`,
      });
    }

    // 2. MCP JSON-RPC auth + latest tools/list check
    try {
      const mcpRes = await fetch(`${localServer.baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localToken}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'selftest', method: 'tools/list' }),
      });
      if (!mcpRes.ok) {
        checks.push({
          id: 'mcp_rpc',
          label: 'MCP 鉴权与工具表',
          ok: false,
          detail: `鉴权失败 (HTTP ${mcpRes.status})`,
        });
      } else {
        const rpcJson = (await mcpRes.json()) as {
          result?: { tools?: Array<{ name: string }> };
        };
        const toolNames = (rpcJson.result?.tools ?? []).map((t) => t.name);
        const hasLatestTools =
          toolNames.includes('ukihashi_join') && toolNames.includes('ukihashi_wait_for_turn');
        checks.push({
          id: 'mcp_rpc',
          label: 'MCP 鉴权与工具表',
          ok: hasLatestTools,
          detail: hasLatestTools
            ? `Token 有效，已暴露 ${toolNames.length} 个工具（含 ukihashi_join / 静默长持）`
            : `缺少最新工具（当前：${toolNames.join(', ')}）`,
        });
      }
    } catch (err) {
      checks.push({
        id: 'mcp_rpc',
        label: 'MCP 鉴权与工具表',
        ok: false,
        detail: `调用失败: ${(err as Error).message}`,
      });
    }

    // 3. Stable bridge binary & runtime.json sync check
    const bridgeExists = fs.existsSync(paths.stableBridgePath);
    const liveRuntime = readLocalRuntimeOverride(paths.runtimeFilePath);
    const runtimeMatched =
      liveRuntime?.port === localServer.port && liveRuntime?.token === localToken;
    checks.push({
      id: 'stable_bridge',
      label: '固定桥接与运行时同步',
      ok: bridgeExists && runtimeMatched,
      detail:
        bridgeExists && runtimeMatched
          ? `~/.ukihashi/ukihashi-mcp.cjs (v${BRIDGE_VERSION}) 与 runtime.json 端口/密钥一致`
          : !bridgeExists
            ? '缺少 ~/.ukihashi/ukihashi-mcp.cjs'
            : `runtime.json 与当前端口 (${localServer.port}) 不同步`,
    });

    // 4. Client config checks
    const info = getStorageInfo();
    checks.push({
      id: 'codex_cfg',
      label: 'Codex 客户端配置',
      ok: info.codexStatus === 'configured',
      detail:
        info.codexStatus === 'configured'
          ? '已指向固定桥接且已配 tool_timeout_sec = 3600'
          : info.codexStatus === 'outdated'
            ? '检测到旧版配置，建议点击「一键升级」'
            : '尚未配置（如使用 Codex 可点击一键写入）',
    });
    checks.push({
      id: 'agy_cfg',
      label: 'Antigravity 客户端配置',
      ok: info.antigravityStatus === 'configured',
      detail:
        info.antigravityStatus === 'configured'
          ? '~/.gemini/config/mcp_config.json 已指向固定桥接且 Token 最新'
          : info.antigravityStatus === 'outdated'
            ? '检测到 ~/.gemini/config/mcp_config.json 为旧版配置，建议点击「一键升级」'
            : '尚未配置（如使用 Antigravity 可点击一键写入）',
    });

    const targetRoomId = roomId || store.getActiveRoomId();
    const connectedAgents = targetRoomId ? localServer.getRoomTelemetry(targetRoomId) : [];
    const coreOk = checks.slice(0, 3).every((c) => c.ok);
    return {
      ok: coreOk,
      latencyMs: Date.now() - startedAt,
      serverUrl: localServer.baseUrl,
      expectedBridgeVersion: BRIDGE_VERSION,
      checks,
      connectedAgents,
    };
  });

  ipcMain.handle('ukihashi:ping-mcp-agent', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent) {
      return { ok: false, message: '房间或 Agent 不存在' };
    }
    const telemetry = localServer
      .getRoomTelemetry(roomId)
      .find((t) => t.agentName.toLowerCase() === agent.name.toLowerCase());

    if (!orchestrator.isAgentWaiting(roomId, agent.name)) {
      if (telemetry && !telemetry.isLatestBridge) {
        return {
          ok: false,
          message: `${agent.name} 上次连入的是旧版 MCP，且当前未挂起监听。请先在外部窗口刷新 MCP 后再发一句话接入。`,
        };
      }
      return {
        ok: false,
        message: `${agent.name} 当前未挂起 ukihashi_wait_for_turn，无法立即唤醒测试。请先在外部窗口发送接入指令。`,
      };
    }

    const woken = await orchestrator.wakeAgent(
      room,
      agent,
      'manual',
      '这是一次 Ukihashi 连通性测试：说明你的 MCP 静默监听链路已打通！请直接调用 ukihashi_post_message 简短回复「收到，MCP 连通正常」，然后立即再次调用 ukihashi_wait_for_turn 保持待命。'
    );
    if (!woken) {
      return { ok: false, message: `${agent.name} 唤醒失败，监听连接可能刚断开。` };
    }
    const verLabel = telemetry?.bridgeVersion ? `v${telemetry.bridgeVersion}` : '旧版 MCP';
    return {
      ok: true,
      message: `已向 ${agent.name} (${verLabel}) 发送唤醒测试，请留意聊天室回复。`,
    };
  });
}

const APP_DISPLAY_NAME = 'Ukihashi';
const APP_ID = 'dev.ukihashi.app';

function applyThemeSource(theme?: AppSettings['theme']): void {
  if (theme === 'light' || theme === 'dark' || theme === 'system') {
    nativeTheme.themeSource = theme;
  } else {
    nativeTheme.themeSource = 'dark';
  }
}

function sendMenuAction(action: 'open-settings' | 'new-room' | 'open-command'): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('ukihashi:menu-action', action);
}

function setupApplicationMenu(iconPath: string): void {
  const isMac = process.platform === 'darwin';
  const isDev = Boolean(process.env.UKIHASHI_DEV_URL);

  app.setAboutPanelOptions({
    applicationName: APP_DISPLAY_NAME,
    applicationVersion: app.getVersion(),
    version: '',
    copyright: 'Copyright © 2026 Ukihashi Contributors',
    credits: 'Ukihashi (浮橋) — Lightweight Multi-Agent A2A Workspace',
    iconPath,
  });

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_DISPLAY_NAME,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendMenuAction('open-settings'),
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Room',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('new-room'),
        },
        ...(!isMac
          ? [
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendMenuAction('open-settings'),
              },
            ]
          : []),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [{ role: 'pasteAndMatchStyle' as const }] : []),
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Command Palette…',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendMenuAction('open-command'),
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        ...(isDev ? [{ role: 'toggleDevTools' as const }] : []),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [
              { type: 'separator' as const },
              { role: 'front' as const },
            ]
          : [{ role: 'close' as const }]),
      ],
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'Command Palette…',
          click: () => sendMenuAction('open-command'),
        },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              {
                label: `About ${APP_DISPLAY_NAME}`,
                click: () => app.showAboutPanel(),
              },
            ]
          : []),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(theme?: AppSettings['theme']): void {
  const icon = path.join(__dirname, 'icon.png');
  if (process.platform === 'darwin') app.dock?.setIcon(icon);
  const useDarkBg =
    theme === 'light'
      ? false
      : theme === 'system'
        ? nativeTheme.shouldUseDarkColors
        : true;
  mainWindow = new BrowserWindow({
    title: APP_DISPLAY_NAME,
    icon,
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 15 },
    backgroundColor: useDarkBg ? '#101113' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: 'undo', enabled: params.editFlags.canUndo },
        { role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText.trim().length > 0) {
      items.push(
        { role: 'copy' },
        { role: 'selectAll' }
      );
    }
    if (items.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      Menu.buildFromTemplate(items).popup({ window: mainWindow });
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.UKIHASHI_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    const htmlPath = path.join(__dirname, '..', 'dist', 'index.html');
    void mainWindow.loadFile(htmlPath);
  }
}

app.setName(APP_DISPLAY_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

if (process.env.UKIHASHI_USER_DATA_DIR?.trim()) {
  app.setPath('userData', path.resolve(process.env.UKIHASHI_USER_DATA_DIR.trim()));
} else if (process.platform === 'linux') {
  // Preserve lowercase userData folder on case-sensitive Linux if it already exists
  const legacyLower = path.join(app.getPath('appData'), 'ukihashi');
  if (fs.existsSync(legacyLower)) {
    app.setPath('userData', legacyLower);
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    const userDataDir = app.getPath('userData');
    const dbPath = path.join(userDataDir, 'ukihashi.sqlite3');

    try {
      store = await UkihashiStore.create(dbPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'DB_LOCKED_BY_OTHER_PROCESS') {
        console.error((err as Error).message);
        app.quit();
        return;
      }
      throw err;
    }
  if (safeStorage.isEncryptionAvailable()) {
    store.setSecretCodec({
      encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
      decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64')),
    });
  }
  store.resetStaleAgentStatuses();
  store.markInterruptedConsultJobsOnStartup();
  worktreeManager = new WorktreeManager(store, emitEvent);
  await worktreeManager.reconcileAllRooms();
  approvalManager = new ApprovalManager(store, emitEvent);
  approvalManager.expireOrphanedApprovals();
  orchestrator = new A2AOrchestrator(store, worktreeManager, approvalManager, emitEvent);
  localServer = new LocalServer({
    store,
    orchestrator,
    worktreeManager,
    approvalManager,
    emitEvent,
  });
  terminalManager = new TerminalManager(emitEvent);

  store.ensureLocalToken();
  store.ensureRemoteToken();
  const initialSettings = store.getAppSettings();
  applyThemeSource(initialSettings.theme);
  const envPort = process.env.UKIHASHI_PORT ? Number.parseInt(process.env.UKIHASHI_PORT, 10) : NaN;
  const preferredPort =
    Number.isFinite(envPort) && envPort > 0
      ? envPort
      : initialSettings.localBridgePort || 18761;
  const bindHost = initialSettings.remoteBridge.enabled ? '0.0.0.0' : '127.0.0.1';
  await localServer.start(preferredPort, bindHost);
  if (shouldSyncGlobalMcp()) {
    syncStableMcpBridge(resolveMcpScriptPath(), {
      port: localServer.port,
      token: store.ensureLocalToken(),
    });
    syncStableHookProbe(resolveHookScriptPath());
  }

  registerIpc();
  setupApplicationMenu(path.join(__dirname, 'icon.png'));
  createWindow(initialSettings.theme);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(store?.getAppSettings().theme);
      }
    });
  });
}

app.on('before-quit', () => {
  isShuttingDown = true;
  terminalManager?.disposeAll();
  orchestrator?.dispose();
  void localServer?.stop();
  store?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
