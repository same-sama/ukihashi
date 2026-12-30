import { AttentionMonitor } from './attention';
import { supportsDictation, transcribe } from './dictation';
import {
  buildLocalJoinPrompt,
  buildRemoteJoinPrompt,
  getRemoteMcpPlaceholders,
} from '../shared/connect-modal';
import {
  defineMessages,
  resolveLocale,
  translateFrom,
  type LanguagePreference,
  type ResolvedLocale,
} from '../shared/i18n';
import { modelRequestLabel } from '../shared/model-selection';
import { isSafeProjectDirToTrash, isValidSingleFolderSegment } from '../shared/project-dir';
import {
  validateAgentDeleteLock,
  validateAgentProviderUpdateLock,
  validateRoomUpdateLock,
} from '../shared/room-locks';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type {
  AgentProvider,
  AgentRole,
  AppSettings,
  ApprovalOutputResult,
  CollaborationMode,
  CreateProjectDirResult,
  CreateRoomAgentInput,
  DecisionGateResolution,
  ListMessagesPageOptions,
  McpConnectionBundle,
  MediaPreviewOptions,
  MessageAttachment,
  MessageContextResult,
  MessageSearchHit,
  MessagesPageResult,
  PeerStrategy,
  PolicyConfig,
  ProjectDirInfo,
  ProjectHistorySnapshot,
  PromoteScratchResult,
  RoomLiveSummary,
  RoomSnapshot,
  RoomUsageSummary,
  ScratchDirInfo,
  StorageInfo,
  TaskStatus,
  TerminalBufferWithSeq,
  UkihashiEvent,
  WorkspaceHandoffDraft,
  WorktreeInfo,
} from '../shared/types';
import {
  applyWorkspaceHandoffToRoom,
  buildWorkspaceHandoffPreview,
} from './mcp/workspace-handoff';
import {
  buildRoomScratchPath,
  copyScratchContentsToDir,
  validateScratchCopyTarget,
  ensureRoomScratchDir,
  inspectScratchDir,
  removeScratchDirIfSafe,
} from './scratch';
import { undoTurn, summarize } from './turn-changes';
import { nativeOptions } from '../shared/native-access';
import { checkModelSelection, inspectCodexAccess, listApiModels, listCodexModels, detectInstalledClis, discoverInstalledAgents } from './a2a/adapters';
import { A2AOrchestrator } from './a2a/orchestrator';
import { savedCodexSandbox, scanLocalAgentSessions } from './a2a/session-scanner';
import {
  getGlobalAttachmentsRoot,
  getRoomAttachmentsDir,
  guessMimeType,
  isImageExtension,
  readSafeImagePreview,
  resolveAuthorizedMediaFile,
  saveUploadedAttachment,
} from './attachments';
import { UkihashiStore } from './db/store';
import { initializeProjectGit, WorktreeManager } from './git/worktree';
import {
  buildCodexTomlBlock,
  getStableMcpPaths,
  inspectAllMcpClients,
  inspectAntigravityMcpStatus,
  inspectCodexMcpStatus,
  installAntigravityMcpConfig,
  installCodexMcpConfig,
  installMcpClientConfig,
  syncStableCliScript,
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
import { NativeLeadBridge } from './mcp/native-lead-bridge';
import { resolveNativeAppNameForAgent } from './mcp/native-attention-monitor';
import {
  inspectOrchestrationCoverage,
  installOrchestrationBundle,
} from './mcp/orchestration-setup';
import { BRIDGE_VERSION, readLocalRuntimeOverride } from '../mcp/bridge-core';
import { ApprovalManager } from './policy/guardrail';
import { LocalServer } from './server/local-server';
import { TerminalManager } from './terminal-manager';
import {
  copyFileToWorkspace,
  getKnownAgentArtifactRoots,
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
let nativeLeadBridge: NativeLeadBridge;
let attention: AttentionMonitor | undefined;
let isShuttingDown = false;
let remoteSseAbort: AbortController | null = null;
let remoteSseGeneration = 0;
let blurIdleTimer: ReturnType<typeof setTimeout> | null = null;
let lastMaintenanceAtMs = 0;
const pendingWorktreeRefreshRooms = new Set<string>();
const execFileAsync = promisify(execFile);
const lastNotifiedAttentionSig = new Map<string, string>();

const MEDIA_THUMB_CACHE_MAX_ENTRIES = 48;
const MEDIA_THUMB_CACHE_MAX_BYTES = 24 * 1024 * 1024;
const mediaThumbCache = new Map<string, { buf: Buffer; mime: string }>();
let mediaThumbCacheBytes = 0;

function getCachedMediaThumb(key: string): { buf: Buffer; mime: string } | null {
  const hit = mediaThumbCache.get(key);
  if (!hit) return null;
  mediaThumbCache.delete(key);
  mediaThumbCache.set(key, hit);
  return hit;
}

function setCachedMediaThumb(key: string, value: { buf: Buffer; mime: string }): void {
  const prev = mediaThumbCache.get(key);
  if (prev) {
    mediaThumbCacheBytes -= prev.buf.byteLength;
    mediaThumbCache.delete(key);
  }
  if (value.buf.byteLength > MEDIA_THUMB_CACHE_MAX_BYTES / 2) return;
  mediaThumbCache.set(key, value);
  mediaThumbCacheBytes += value.buf.byteLength;
  while (
    mediaThumbCache.size > MEDIA_THUMB_CACHE_MAX_ENTRIES ||
    mediaThumbCacheBytes > MEDIA_THUMB_CACHE_MAX_BYTES
  ) {
    const oldestKey = mediaThumbCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = mediaThumbCache.get(oldestKey);
    mediaThumbCache.delete(oldestKey);
    if (oldest) mediaThumbCacheBytes -= oldest.buf.byteLength;
  }
}

function clearMediaThumbCache(): void {
  mediaThumbCache.clear();
  mediaThumbCacheBytes = 0;
}

function clearBlurIdleTimer(): void {
  if (blurIdleTimer) {
    clearTimeout(blurIdleTimer);
    blurIdleTimer = null;
  }
}

function runIdleMaintenanceIfDue(): void {
  if (!store || store.isClosed() || isShuttingDown) return;
  const now = Date.now();
  if (now - lastMaintenanceAtMs < 30 * 60_000) return;
  lastMaintenanceAtMs = now;
  try {
    store.runMaintenance();
  } catch {
    // best-effort idle maintenance
  }
}

function collectRoomMediaSearchRoots(roomId: string | null): Array<string | null | undefined> {
  if (!roomId || !store || store.isClosed()) return [];
  const room = store.getRoom(roomId);
  if (!room) return [];
  const agents = store.listAgents(room.id);
  const roomWts = store.listWorktrees(room.id);
  return [
    room.repoPath,
    room.scratchPath,
    getRoomAttachmentsDir(room.id),
    ...agents.map((a) => a.worktreePath),
    ...roomWts.map((w) => w.worktreePath),
  ];
}

function registerMediaProtocol(): void {
  protocol.handle('ukihashi-media', async (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== 'file') {
        return new Response('Bad Request', { status: 400 });
      }
      const roomId = parsed.searchParams.get('roomId');
      const rawPath = parsed.searchParams.get('path');
      if (!rawPath) {
        return new Response('Missing path', { status: 400 });
      }

      const searchRoots = collectRoomMediaSearchRoots(roomId);
      const resolved = resolveAuthorizedMediaFile(
        rawPath,
        searchRoots,
        getKnownAgentArtifactRoots()
      );
      if (!resolved) {
        return new Response('Forbidden', { status: 403 });
      }

      const stat = await fs.promises.stat(resolved).catch(() => null);
      if (!stat || !stat.isFile()) {
        return new Response('Not Found', { status: 404 });
      }

      const ext = path.extname(resolved).toLowerCase();
      const rawWidth = parsed.searchParams.get('w');
      const parsedWidth = rawWidth ? Number.parseInt(rawWidth, 10) : NaN;
      const requestedWidth =
        Number.isFinite(parsedWidth) && parsedWidth > 0
          ? Math.min(Math.max(parsedWidth, 32), 4096)
          : null;

      if (
        requestedWidth !== null &&
        isImageExtension(resolved) &&
        ext !== '.svg' &&
        ext !== '.gif'
      ) {
        const cacheKey = `${resolved}|${stat.mtimeMs}|${stat.size}|${requestedWidth}`;
        const cached = getCachedMediaThumb(cacheKey);
        if (cached) {
          return new Response(new Uint8Array(cached.buf), {
            status: 200,
            headers: {
              'Content-Type': cached.mime,
              'Content-Length': String(cached.buf.byteLength),
              'Cache-Control': 'private, max-age=300',
            },
          });
        }

        const img = nativeImage.createFromPath(resolved);
        if (!img.isEmpty()) {
          const size = img.getSize();
          if (size.width > requestedWidth) {
            const resized = img.resize({ width: requestedWidth, quality: 'good' });
            const encodeJpeg = ext === '.jpg' || ext === '.jpeg' || ext === '.bmp';
            const outBuf = encodeJpeg ? resized.toJPEG(85) : resized.toPNG();
            const outMime = encodeJpeg ? 'image/jpeg' : 'image/png';
            setCachedMediaThumb(cacheKey, { buf: outBuf, mime: outMime });
            return new Response(new Uint8Array(outBuf), {
              status: 200,
              headers: {
                'Content-Type': outMime,
                'Content-Length': String(outBuf.byteLength),
                'Cache-Control': 'private, max-age=300',
              },
            });
          }
        }
      }

      const mime = guessMimeType(resolved);
      const rangeHeader = request.headers.get('range');
      if (rangeHeader && stat.size > 0) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (match) {
          const rawStart = match[1];
          const rawEnd = match[2];
          let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
          let end = rawEnd ? Number.parseInt(rawEnd, 10) : stat.size - 1;
          if (!rawStart && rawEnd) {
            const suffix = Number.parseInt(rawEnd, 10);
            start = Math.max(0, stat.size - suffix);
            end = stat.size - 1;
          }
          if (
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            start < 0 ||
            start >= stat.size ||
            end < start
          ) {
            return new Response('Range Not Satisfiable', {
              status: 416,
              headers: { 'Content-Range': `bytes */${stat.size}` },
            });
          }
          end = Math.min(end, stat.size - 1);
          const chunkSize = end - start + 1;
          const partialStream = Readable.toWeb(
            fs.createReadStream(resolved, { start, end })
          ) as ReadableStream<Uint8Array>;
          return new Response(partialStream, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Accept-Ranges': 'bytes',
              'Content-Range': `bytes ${start}-${end}/${stat.size}`,
              'Content-Length': String(chunkSize),
              'Cache-Control': 'private, max-age=300',
            },
          });
        }
      }

      const stream = Readable.toWeb(fs.createReadStream(resolved)) as ReadableStream<Uint8Array>;
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
          'Cache-Control': 'private, max-age=300',
        },
      });
    } catch {
      return new Response('Internal Error', { status: 500 });
    }
  });
}

const NATIVE_APP_BUNDLES: Record<string, string[]> = {
  Antigravity: ['Antigravity.app'],
  'DeepSeek Harness': ['DeepSeek Harness.app', 'DeepSeek.app', 'DSH.app'],
  Codex: ['Codex.app'],
  Claude: ['Claude.app'],
  Cursor: ['Cursor.app'],
  Qoder: ['Qoder.app', 'QoderWork.app'],
  TRAE: ['TRAE.app', 'Trae.app', 'TRAE CN.app'],
  Windsurf: ['Windsurf.app'],
};

function findMacAppBundleByName(appName: string): string | null {
  if (process.platform !== 'darwin') return null;
  const candidates = NATIVE_APP_BUNDLES[appName] ?? [`${appName}.app`];
  const dirs = ['/Applications', path.join(os.homedir(), 'Applications')];
  for (const dir of dirs) {
    for (const bundle of candidates) {
      const full = path.join(dir, bundle);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

async function focusNativeAppByName(appName: string): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'darwin') {
    return { ok: false, error: '当前仅在 macOS 上支持一键切回外部客户端窗口' };
  }
  const target = findMacAppBundleByName(appName) ?? appName;
  try {
    await execFileAsync('open', ['-a', target]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

function emitEvent(event: UkihashiEvent): void {
  if (isShuttingDown) return;
  attention?.observe(event);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ukihashi:event', event);
  }
  if (event.type === 'room:updated' && event.room.status === 'stopped') {
    nativeLeadBridge?.clearRoom(event.room.id);
  }
  localServer?.pushEvent(event);

  if (event.type === 'agent:activity') {
    const activeAttentionKeys = new Set<string>();
    for (const act of event.activities) {
      if (act.phase === 'waiting_user_input' || act.phase === 'waiting_permission') {
        activeAttentionKeys.add(`${event.roomId}:${act.agentId}`);
      }
    }
    for (const existingKey of Array.from(lastNotifiedAttentionSig.keys())) {
      if (existingKey.startsWith(`${event.roomId}:`) && !activeAttentionKeys.has(existingKey)) {
        lastNotifiedAttentionSig.delete(existingKey);
      }
    }
  }

  const hasNativeAttention =
    event.type === 'agent:activity' &&
    event.activities.some(
      (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
    );

  const needsNotificationCheck =
    (event.type === 'approval:created' &&
      event.approval.status === 'pending' &&
      (event.approval.riskLevel === 'critical' || event.approval.riskLevel === 'high')) ||
    (event.type === 'room:updated' && event.room.status === 'paused') ||
    hasNativeAttention;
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
  if (event.type === 'agent:activity' && Notification.isSupported()) {
    for (const act of event.activities) {
      if (act.phase !== 'waiting_user_input' && act.phase !== 'waiting_permission') continue;
      if (act.phase === 'waiting_user_input' && settings.notifyOnPause === false) continue;
      if (act.phase === 'waiting_permission' && settings.notifyOnHighRiskApproval === false) continue;
      const key = `${event.roomId}:${act.agentId}`;
      const sig = `${act.phase}:${act.toolName || ''}:${act.attentionPrompt || ''}:${act.updatedAt}`;
      if (lastNotifiedAttentionSig.get(key) === sig) continue;
      lastNotifiedAttentionSig.set(key, sig);

      const appLabel = act.nativeAppName || act.agentName;
      const title =
        act.phase === 'waiting_user_input'
          ? `${act.agentName} 正在 ${appLabel} 等待你做选择`
          : `${act.agentName} 正在 ${appLabel} 等待权限确认`;
      const body = act.attentionPrompt
        ? `${act.attentionPrompt}（点击切到 ${appLabel}）`
        : `点击此通知切到 ${appLabel} 处理后将继续自动协作。`;
      const n = new Notification({ title, body });
      n.on('click', () => {
        if (act.nativeAppName) {
          void focusNativeAppByName(act.nativeAppName);
        } else if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
      n.show();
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

function resolveCliScriptPath(): string {
  const candidate = path.join(__dirname, 'ukihashi-cli.cjs');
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

function buildFastWorktreesFromDb(
  room: import('../shared/types').Room,
  agents: import('../shared/types').AgentProfile[]
): WorktreeInfo[] {
  if (!room.repoPath) return [];
  const records = store.listWorktrees(room.id);
  const agentById = new Map(agents.map((a) => [a.id, a]));
  const seenAgentIds = new Set<string>();
  const list: WorktreeInfo[] = [];

  for (const rec of records) {
    const ag = rec.agentId ? (agentById.get(rec.agentId) ?? null) : null;
    if (ag) seenAgentIds.add(ag.id);
    const exists = Boolean(rec.worktreePath && fs.existsSync(rec.worktreePath));
    list.push({
      id: rec.id,
      agentId: ag?.id ?? rec.agentId ?? '',
      agentName: ag?.name ?? (rec.label || rec.branchName || 'Worktree'),
      agentColor: ag?.color ?? '#6366F1',
      label: rec.label || undefined,
      baseBranch: rec.baseBranch || room.baseBranch,
      taskId: rec.taskId,
      sessionId: rec.sessionId,
      isActiveForAgent: Boolean(ag && ag.activeWorktreeId === rec.id),
      status: rec.status,
      worktreePath: rec.worktreePath || null,
      branchName: rec.branchName || null,
      exists,
      aheadCount: 0,
      behindCount: 0,
      changedFiles: [],
      dirtyFiles: [],
      committedFiles: [],
      diffStat: '',
      conflictsWith: [],
    });
  }

  for (const ag of agents) {
    if (ag.isRemote || ag.existingSession || seenAgentIds.has(ag.id)) continue;
    const exists = Boolean(ag.worktreePath && fs.existsSync(ag.worktreePath));
    list.push({
      id: ag.activeWorktreeId || `placeholder:${ag.id}`,
      agentId: ag.id,
      agentName: ag.name,
      agentColor: ag.color,
      baseBranch: room.baseBranch,
      isActiveForAgent: true,
      worktreePath: ag.worktreePath,
      branchName: ag.branchName,
      exists,
      aheadCount: 0,
      behindCount: 0,
      changedFiles: [],
      dirtyFiles: [],
      committedFiles: [],
      diffStat: '',
      conflictsWith: [],
    });
  }

  return list;
}

function scheduleBackgroundWorktreeInspect(roomId: string): void {
  if (pendingWorktreeRefreshRooms.has(roomId) || isShuttingDown) return;
  pendingWorktreeRefreshRooms.add(roomId);
  void (async () => {
    try {
      if (!store || store.isClosed() || isShuttingDown) return;
      const room = store.getRoom(roomId);
      if (!room?.repoPath) return;
      const agents = store.listAgents(roomId);
      const worktrees = await worktreeManager.inspectRoomWorktrees(room, agents);
      if (!store || store.isClosed() || isShuttingDown) return;
      emitEvent({ type: 'worktree:updated', roomId, worktrees });
    } catch {
      // best-effort background refresh
    } finally {
      pendingWorktreeRefreshRooms.delete(roomId);
    }
  })();
}

async function buildRoomSnapshot(
  roomId: string,
  options?: { messageLimit?: number; skipWorktreeInspect?: boolean }
): Promise<RoomSnapshot | null> {
  const room = store.getRoom(roomId);
  if (!room) return null;
  const agents = store.listAgents(roomId);
  const messageLimit = options?.messageLimit ?? 500;
  const page = store.listMessagesPage(roomId, { limit: messageLimit });
  const pendingDecisionGateMessages = store.listPendingDecisionGates(roomId);
  const approvals = store.listApprovalsSummary(roomId, 30);
  const tasks = store.listTasks(roomId);
  let worktrees: WorktreeInfo[];
  if (options?.skipWorktreeInspect) {
    worktrees = buildFastWorktreesFromDb(room, agents);
    if (room.repoPath) {
      scheduleBackgroundWorktreeInspect(roomId);
    }
  } else {
    worktrees = await worktreeManager.inspectRoomWorktrees(room, agents);
  }
  const usage = store.getRoomUsageSummary(roomId);
  const mcpTelemetry = localServer ? localServer.getRoomTelemetry(roomId) : [];
  const agentActivities = localServer ? localServer.getRoomActivities(roomId) : [];
  const nativeLeadTarget = nativeLeadBridge ? nativeLeadBridge.inspectTarget(room, agents) : null;
  const nativeTakeover = nativeLeadBridge ? nativeLeadBridge.getTakeoverState(roomId) : null;
  return {
    room,
    agents,
    messages: page.messages,
    approvals,
    tasks,
    worktrees,
    usage,
    mcpTelemetry,
    agentActivities,
    nativeLeadTarget,
    nativeTakeover,
    hasMoreMessages: page.hasMore,
    oldestMessageId: page.oldestMessageId,
    totalMessageCount: page.totalCount,
    pendingDecisionGateMessages,
    replyCountsByMessageId: page.replyCounts,
  };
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
  if (shouldSyncGlobalMcp()) {
    syncStableCliScript(resolveCliScriptPath());
  }
  const scriptPath = fs.existsSync(synced.stableBridgePath)
    ? synced.stableBridgePath
    : resolveMcpScriptPath();
  const serverUrl = localServer.baseUrl;
  const mcpHttpUrl = `${serverUrl}/mcp`;
  const locale = getResolvedAppLocale();
  const placeholders = getRemoteMcpPlaceholders(locale);
  const room = roomId ? store.getRoom(roomId) : null;
  const remoteStatus = localServer.getRemoteStatus();
  const bestRemoteBase =
    remoteStatus.addresses[0]?.url || `http://${placeholders.hostIp}:${remoteStatus.port}`;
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

  const joinPrompt = buildLocalJoinPrompt({
    roomId: room?.id ?? null,
    roomName: room?.name ?? null,
    locale,
  });

  const remoteCodexToml = [
    '[mcp_servers.ukihashi]',
    'command = "node"',
    `args = ["${placeholders.scriptPath}"]`,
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
          args: [placeholders.scriptPath],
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

  const remoteJoinPrompt = buildRemoteJoinPrompt({
    roomId: room?.id ?? null,
    roomName: room?.name ?? null,
    locale,
  });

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
  ipcMain.handle('ukihashi:get-attention', () => {
    attention?.flush();
    return attention?.items ?? [];
  });
  ipcMain.handle('ukihashi:dictate', (event, pcm: ArrayBuffer, locale: string) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Unknown dictation caller');
    }
    return transcribe(pcm, locale);
  });

  ipcMain.handle('ukihashi:bootstrap', async () => {
    const rooms = store.listRooms();
    const activeRoomId = store.getActiveRoomId() ?? rooms[0]?.id ?? null;
    const snapshot = activeRoomId
      ? await buildRoomSnapshot(activeRoomId, { messageLimit: 100, skipWorktreeInspect: true })
      : null;
    const baseSummaries = store.getRoomSummaries();
    const roomSummaries: Record<string, RoomLiveSummary> = {};
    for (const r of rooms) {
      const base = baseSummaries[r.id] ?? {
        roomId: r.id,
        agentStatuses: {},
        pendingApprovalsCount: 0,
      };
      const activities = localServer ? localServer.getRoomActivities(r.id) : [];
      const hasNativeAttention = activities.some(
        (act) => act.phase === 'waiting_user_input' || act.phase === 'waiting_permission'
      );
      roomSummaries[r.id] = {
        ...base,
        hasNativeAttention,
      };
    }
    const appSettings = store.getAppSettings();
    return {
      rooms,
      activeRoomId,
      snapshot,
      roomSummaries,
      policy: store.getPolicyConfig(),
      appSettings,
      storageInfo: getStorageInfo(),
      remoteStatus: localServer.getRemoteStatus(),
      detectedClis: detectInstalledClis(appSettings.cliOverrides),
      discoveredAgents: discoverInstalledAgents(
        appSettings.cliOverrides,
        appSettings.providerBinaryOverrides
      ),
      serverUrl: localServer.baseUrl,
      portFallbackFrom: localServer.fallbackFromPort,
      legacyDbPath: findLegacyReviewRoomDb(),
    };
  });

  ipcMain.handle('ukihashi:select-room', async (_e, roomId: string) => {
    store.setActiveRoomId(roomId);
    return buildRoomSnapshot(roomId, { messageLimit: 100, skipWorktreeInspect: true });
  });

  ipcMain.handle(
    'ukihashi:list-messages-page',
    async (_e, roomId: string, options?: ListMessagesPageOptions): Promise<MessagesPageResult> => {
      return store.listMessagesPage(roomId, options);
    }
  );

  ipcMain.handle(
    'ukihashi:get-message-context',
    async (
      _e,
      roomId: string,
      messageId: number,
      windowSize?: number
    ): Promise<MessageContextResult | null> => {
      return store.getMessageContext(roomId, messageId, windowSize);
    }
  );

  ipcMain.handle(
    'ukihashi:get-thread-messages',
    async (_e, roomId: string, rootId: number) => {
      return store.getThreadMessages(roomId, rootId);
    }
  );

  ipcMain.handle(
    'ukihashi:search-room-messages',
    async (_e, roomId: string, query: string, limit?: number): Promise<MessageSearchHit[]> => {
      return store.searchRoomMessages(roomId, query, limit);
    }
  );

  ipcMain.handle(
    'ukihashi:get-approval-output',
    async (_e, approvalId: string): Promise<ApprovalOutputResult | null> => {
      return store.getApprovalOutput(approvalId);
    }
  );

  ipcMain.handle(
    'ukihashi:create-room',
    async (
      _e,
      input: {
        name: string;
        description?: string;
        repoPath?: string | null;
        mode?: CollaborationMode;
        coordinatorWorkerMode?: import('../shared/types').CoordinatorWorkerMode;
        peerStrategy?: PeerStrategy;
        maxAutoTurns?: number;
        withDemoMock?: boolean;
        agents?: CreateRoomAgentInput[];
        handoff?: WorkspaceHandoffDraft | null;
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

      if (input.handoff?.sourceRoomId) {
        const source = store.getRoom(input.handoff.sourceRoomId);
        if (!source) throw new Error(`找不到源工作区：${input.handoff.sourceRoomId}`);
        if (input.handoff.copyScratchFiles && source.scratchPath && !source.repoPath && repoPath) {
          validateScratchCopyTarget(source.scratchPath, repoPath);
        }
      }

      const appSettings = store.getAppSettings();
      const resolvedMode = input.mode ?? 'peer';
      const defaultTurns =
        resolvedMode === 'coordinator'
          ? Math.max(appSettings.defaultMaxAutoTurns || 12, 16)
          : (appSettings.defaultMaxAutoTurns || 12);
      const { room, applied } = store.transaction(() => {
        const room = store.createRoom({
          name: input.name,
          description: input.description,
          repoPath,
          baseBranch,
          autoWorktree: appSettings.autoCreateWorktrees,
          mode: resolvedMode,
          coordinatorWorkerMode: input.coordinatorWorkerMode ?? 'manual',
          peerStrategy: input.peerStrategy ?? 'mention',
          maxAutoTurns: input.maxAutoTurns ?? defaultTurns,
        });

        const defaultProvider: AgentProvider = input.withDemoMock ? 'mock' : 'mcp_external';
        if (Array.isArray(input.agents)) {
          const usedNames = new Set<string>();
          const normalized = input.agents
            .map((item) => ({
              ...item,
              name: item.name.trim(),
            }))
            .filter((item) => item.name.length > 0);
          const explicitLeadIndex =
            room.mode === 'coordinator'
              ? normalized.findIndex((item) => item.role === 'lead')
              : -1;
          const resolvedLeadIndex =
            room.mode === 'coordinator' && normalized.length > 0
              ? explicitLeadIndex >= 0
                ? explicitLeadIndex
                : 0
              : -1;
          let leadAgentId: string | null = null;
          const palette = ['#3B82F6', '#D97706', '#10B981', '#8B5CF6', '#EC4899', '#06B6D4'];

          normalized.forEach((draft, idx) => {
            let uniqueName = draft.name;
            let suffix = 2;
            while (usedNames.has(uniqueName.toLowerCase())) {
              uniqueName = `${draft.name} ${suffix}`;
              suffix += 1;
            }
            usedNames.add(uniqueName.toLowerCase());

            const isLead = room.mode === 'coordinator' && idx === resolvedLeadIndex;
            const role: AgentRole =
              room.mode === 'coordinator' ? (isLead ? 'lead' : 'worker') : 'peer';
            const created = store.createAgent({
              roomId: room.id,
              name: uniqueName,
              role,
              provider: input.withDemoMock ? 'mock' : (draft.provider ?? defaultProvider),
              command: draft.command ?? '',
              args: Array.isArray(draft.args) ? draft.args : [],
              model: draft.model ?? '',
              effort: draft.effort ?? '',
              apiKey: draft.apiKey ?? '',
              baseUrl: draft.baseUrl ?? '',
              color: draft.color || palette[idx % palette.length],
            });
            if (isLead) {
              leadAgentId = created.id;
            }
          });
          if (room.mode === 'coordinator' && leadAgentId) {
            store.updateRoom(room.id, { leadAgentId });
          }
        } else {
          const lead = store.createAgent({
            roomId: room.id,
            name: 'Antigravity',
            role: room.mode === 'coordinator' ? 'lead' : 'peer',
            provider: defaultProvider,
            color: '#6366F1',
          });
          store.createAgent({
            roomId: room.id,
            name: 'Codex',
            role: room.mode === 'coordinator' ? 'worker' : 'peer',
            provider: defaultProvider,
            color: '#10B981',
          });

          if (room.mode === 'coordinator') {
            store.updateRoom(room.id, { leadAgentId: lead.id });
          }
        }
        store.setActiveRoomId(room.id);
        const applied = input.handoff?.sourceRoomId ? applyWorkspaceHandoffToRoom({
          store,
          targetRoom: store.getRoom(room.id) ?? room,
          draft: input.handoff,
          handoffRegistry: localServer?.handoffs ?? null,
        }) : null;
        return { room, applied };
      });
      if (applied) {
        emitEvent({
          type: 'message:created',
          roomId: applied.sourceRoom.id,
          message: applied.sourceNoticeMessage,
        });
        if (applied.sourceTasksMarkedDone) {
          emitEvent({
            type: 'task:updated',
            roomId: applied.sourceRoom.id,
            tasks: store.listTasks(applied.sourceRoom.id),
          });
        }
      }
      return {
        rooms: store.listRooms(),
        snapshot: await buildRoomSnapshot(room.id),
      };
    }
  );

  ipcMain.handle('ukihashi:update-room', async (_e, roomId: string, patch: Record<string, unknown>) => {
    const currentRoom = store.getRoom(roomId);
    if (currentRoom) {
      validateRoomUpdateLock(currentRoom, patch, store.listAgents(roomId).length);
    }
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
      const roomAgents = store.listAgents(updated.id);
      if (updated.mode === 'coordinator' && updated.leadAgentId) {
        let rolesChanged = false;
        for (const ag of roomAgents) {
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
      if (currentRoom) {
        orchestrator.recordRoomLeadershipChange({
          roomId: updated.id,
          prevMode: currentRoom.mode,
          prevLeadAgentId: currentRoom.leadAgentId,
          nextMode: updated.mode,
          nextLeadAgentId: updated.leadAgentId,
          agents: roomAgents,
        });
      }
      emitEvent({ type: 'room:updated', room: updated });
      const repoChanged =
        'repoPath' in patch && (currentRoom?.repoPath ?? null) !== (updated.repoPath ?? null);
      const baseBranchChanged =
        'baseBranch' in patch && (currentRoom?.baseBranch ?? '') !== updated.baseBranch;
      if (repoChanged) {
        await worktreeManager.reconcileRoomAgentsForRepo(updated);
      } else if (baseBranchChanged && updated.repoPath) {
        const worktrees = await worktreeManager.inspectRoomWorktrees(
          updated,
          store.listAgents(updated.id)
        );
        emitEvent({ type: 'worktree:updated', roomId: updated.id, worktrees });
      } else if (updated.repoPath && updated.autoWorktree) {
        for (const agent of store.listAgents(updated.id)) {
          if (agent.isRemote || agent.existingSession) continue;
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

  ipcMain.handle('ukihashi:inspect-scratch-dir', async (_e, roomId: string): Promise<ScratchDirInfo> => {
    const room = store.getRoom(roomId);
    if (!room || room.repoPath) {
      return { scratchPath: null, exists: false, fileCount: 0, nonEmpty: false };
    }
    return inspectScratchDir(room.scratchPath);
  });

  ipcMain.handle(
    'ukihashi:promote-scratch-room',
    async (
      _e,
      roomId: string,
      options?: {
        mode?: 'in_place' | 'target_dir';
        initGit?: boolean;
        targetDir?: string;
        copyFiles?: boolean;
      }
    ): Promise<PromoteScratchResult> => {
      const room = store.getRoom(roomId);
      if (!room) throw new Error('房间不存在');
      const mode = options?.mode ?? 'in_place';

      let finalDir: string;
      let copiedCount = 0;
      let skippedCount = 0;
      let gitInitialized = false;

      if (mode === 'target_dir') {
        const rawTarget = options?.targetDir?.trim();
        if (!rawTarget) throw new Error('请选择目标项目目录');
        const resolved = path.resolve(rawTarget);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
          throw new Error(`找不到目标目录：${resolved}`);
        }
        if (options?.copyFiles !== false && !room.repoPath && room.scratchPath && fs.existsSync(room.scratchPath)) {
          const copied = copyScratchContentsToDir(room.scratchPath, resolved);
          copiedCount = copied.copiedCount;
          skippedCount = copied.skippedCount;
        }
        finalDir = resolved;
      } else {
        const scratchDir = room.repoPath || ensureRoomScratchDir(room);
        if (!scratchDir) throw new Error('当前房间没有可用的临时工作区目录');
        finalDir = path.resolve(scratchDir);
      }

      if (options?.initGit && !fs.existsSync(path.join(finalDir, '.git'))) {
        await initializeProjectGit(finalDir);
        gitInitialized = true;
      }

      let repoPath = finalDir;
      let baseBranch = room.baseBranch || 'main';
      const gitCheck = await worktreeManager.validateGitRepo(finalDir);
      if (gitCheck.valid) {
        if (mode === 'target_dir' || path.resolve(gitCheck.root) === finalDir) {
          repoPath = gitCheck.root;
          baseBranch = gitCheck.baseBranch;
        }
      }

      const updated = store.updateRoom(roomId, {
        repoPath,
        scratchPath: null,
        baseBranch,
      });
      if (updated) {
        emitEvent({ type: 'room:updated', room: updated });
        await worktreeManager.reconcileRoomAgentsForRepo(updated);
      }

      return {
        ok: true,
        repoPath,
        gitInitialized,
        copiedCount,
        skippedCount,
        rooms: store.listRooms(),
        snapshot: await buildRoomSnapshot(roomId),
      };
    }
  );

  ipcMain.handle(
    'ukihashi:delete-room',
    async (_e, roomId: string, cleanupWorktrees = false, cleanupScratch = false) => {
      const room = store.getRoom(roomId);
      const stopRoom = () => {
        orchestrator.emergencyStopRoom(roomId);
        nativeLeadBridge?.clearRoom(roomId);
        terminalManager.closeRoomSessions(roomId);
      };
      if (room && cleanupWorktrees) {
        await worktreeManager.removeRoomWorktrees(room, true, stopRoom);
      } else {
        stopRoom();
      }
      if (room && cleanupScratch && !room.repoPath && room.scratchPath) {
        removeScratchDirIfSafe(room.scratchPath);
      }
      orchestrator.clearRoomState(roomId);
      localServer?.clearRoomState(roomId);
      for (const key of Array.from(lastNotifiedAttentionSig.keys())) {
        if (key.startsWith(`${roomId}:`)) {
          lastNotifiedAttentionSig.delete(key);
        }
      }
      store.deleteRoom(roomId);
      attention?.invalidate(roomId);
      const rooms = store.listRooms();
      const nextId = rooms[0]?.id ?? null;
      store.setActiveRoomId(nextId);
      return {
        rooms,
        activeRoomId: nextId,
        snapshot: nextId ? await buildRoomSnapshot(nextId, { messageLimit: 100, skipWorktreeInspect: true }) : null,
      };
    }
  );

  ipcMain.handle('ukihashi:read-native-access', async (_e, roomId: string, agentId: string) => {
    const agent = store.getAgent(agentId);
    if (!agent || agent.roomId !== roomId || !nativeOptions(agent).length ||
        (agent.provider !== 'codex_cli' && agent.provider !== 'codex_app_server')) return null;
    if (agent.nativeAccess && agent.nativeAccess !== 'default') return agent.nativeAccess;
    if (agent.sessionId && !agent.nativeAccess) return savedCodexSandbox(agent.sessionId);
    const room = store.getRoom(roomId);
    return inspectCodexAccess(agent, store.getAppSettings(), agent.worktreePath || room?.repoPath || room?.scratchPath);
  });

  ipcMain.handle('ukihashi:set-native-access', (_e, roomId: string, agentId: string, provider: AgentProvider,
    access: import('../shared/native-access').NativeAccess | null) => {
    store.setNativeAccess(roomId, agentId, provider, access);
    emitEvent({ type: 'agents:updated', roomId, agents: store.listAgents(roomId) });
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
        effort?: string;
        apiKey?: string;
        baseUrl?: string;
        systemPrompt?: string;
        color?: string;
        sessionId?: string | null;
      }
    ) => {
      const targetRoom = store.getRoom(input.roomId);
      const existingAgent = input.id ? store.getAgent(input.id) : null;
      if (existingAgent) {
        validateAgentProviderUpdateLock(targetRoom, existingAgent, input.provider);
      }
      if (input.provider === 'codex_app_server' || input.provider === 'codex_cli') {
        const existing = existingAgent;
        const nextModel = input.model?.trim() ?? '';
        const nextEffort = input.effort?.trim() ?? '';
        const nextCommand = input.command ?? existing?.command ?? '';
        const nextArgs = input.args ?? existing?.args ?? [];
        if (nextEffort && !nextModel) throw new Error('请先选择模型');
        if (
          nextModel &&
          (!existing ||
            existing.model !== nextModel ||
            (existing.effort ?? '') !== nextEffort ||
            existing.command !== nextCommand ||
            JSON.stringify(existing.args) !== JSON.stringify(nextArgs))
        ) {
          const modelRoom = store.getRoom(input.roomId);
          await checkModelSelection(
            { provider: input.provider, command: nextCommand, args: nextArgs },
            { model: nextModel, effort: nextEffort || undefined },
            store.getAppSettings(),
            modelRoom?.repoPath ?? modelRoom?.scratchPath
          );
        }
      }
      if (input.id) {
        const existingBeforeUpdate = existingAgent;
        let nextInput = input;
        if (targetRoom?.mode === 'peer') {
          nextInput = { ...nextInput, role: 'peer' };
        } else if (targetRoom?.mode === 'coordinator' && targetRoom.leadAgentId) {
          nextInput = {
            ...nextInput,
            role: targetRoom.leadAgentId === input.id ? 'lead' : 'worker',
          };
        }
        if (existingBeforeUpdate && existingBeforeUpdate.provider !== input.provider) {
          const change = orchestrator.recordAgentProviderChange({
            agentId: existingBeforeUpdate.id,
            roomId: existingBeforeUpdate.roomId,
            prevProvider: existingBeforeUpdate.provider,
            prevModel: existingBeforeUpdate.model,
            prevSessionId: existingBeforeUpdate.sessionId,
            nextProvider: input.provider,
          });
          if (change.cancelled) {
            nextInput = { ...nextInput, sessionId: change.restoredSessionId ?? null };
          } else if (
            input.sessionId === undefined ||
            input.sessionId === existingBeforeUpdate.sessionId
          ) {
            // Clear incompatible sessionId immediately for restart safety while keeping origin stashed in memory
            nextInput = { ...nextInput, sessionId: null };
          }
        }
        store.updateAgent(input.id, nextInput);
        if (nextInput.sessionId?.trim()) {
          nativeLeadBridge?.onAgentSessionUpdated(
            input.roomId,
            input.id,
            nextInput.sessionId.trim()
          );
        }
      } else {
        const shouldPromoteToLead =
          targetRoom?.mode === 'coordinator' && !targetRoom.leadAgentId;
        const normalizedRole: AgentRole =
          targetRoom?.mode === 'peer'
            ? 'peer'
            : targetRoom?.mode === 'coordinator'
              ? shouldPromoteToLead
                ? 'lead'
                : 'worker'
              : (input.role ?? 'worker');
        // Check again at insertion: another window may have claimed a scanned session.
        if (input.sessionId?.trim() && store.boundSessionIds().has(input.sessionId.trim())) {
          throw new Error('这段对话已绑定其他成员，请刷新历史列表。');
        }
        const created = store.createAgent({ ...input, role: normalizedRole });
        if (shouldPromoteToLead && targetRoom) {
          const updatedRoom = store.updateRoom(targetRoom.id, { leadAgentId: created.id });
          if (updatedRoom) {
            emitEvent({ type: 'room:updated', room: updatedRoom });
          }
        }
      }
      const agents = store.listAgents(input.roomId);
      emitEvent({ type: 'agents:updated', roomId: input.roomId, agents });
      return buildRoomSnapshot(input.roomId);
    }
  );

  ipcMain.handle('ukihashi:delete-agent', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    validateAgentDeleteLock(room, agent);
    if (room && agent) {
      await worktreeManager.removeWorktree(room, agent, false).catch(() => null);
    }
    orchestrator.clearAgentState(roomId, agentId, agent?.name);
    localServer?.clearAgentState(roomId, agentId, agent?.name);
    lastNotifiedAttentionSig.delete(`${roomId}:${agentId}`);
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
        fromMainChat?: boolean;
        replyTo?: number | null;
        selection?: Partial<import('../shared/types').ModelSelection> & { agentId: string };
        attachments?: MessageAttachment[];
      }
    ) => {
      const takeover = nativeLeadBridge?.getTakeoverState(input.roomId);
      if (takeover?.active) {
        const roomAgents = store.listAgents(input.roomId);
        const bodyLow = input.body.toLowerCase();
        const mentionedAgents = roomAgents.filter((ag) => {
          const needle = `@${ag.name.trim().toLowerCase()}`;
          return needle.length > 1 && bodyLow.includes(needle);
        });
        const targetsOnlyWorkers =
          mentionedAgents.length > 0 &&
          mentionedAgents.every((ag) => ag.id !== takeover.agentId);
        if (!targetsOnlyWorkers) {
          throw new Error(
            `NATIVE_TAKEOVER_ACTIVE: 主控已在 ${takeover.appName} 中接管，请先点击「收回 Ukihashi」再在此发消息`
          );
        }
      }
      return orchestrator.postMessageAndDispatch({
        roomId: input.roomId,
        author: '用户',
        authorType: 'user',
        body: input.body,
        replyTo: input.replyTo ?? null,
        selection: input.selection,
        metadata: input.fromMainChat ? { fromMainChat: true } : undefined,
        attachments: input.attachments,
      });
    }
  );

  ipcMain.handle('ukihashi:wake-agent', async (_e, roomId: string, agentId: string) => {
    const room = store.getRoom(roomId);
    const agent = store.getAgent(agentId);
    if (!room || !agent || agent.roomId !== roomId) throw new Error('房间或 Agent 不存在');
    if (room.status === 'stopped') throw new Error('房间已急停，请先显式恢复房间。');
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
    if (room.status === 'stopped') return room;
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
      const pending = store.getApproval(approvalId);
      if (!pending || pending.status !== 'pending' || store.getRoom(pending.roomId)?.status === 'stopped') {
        return null;
      }
      return approvalManager.resolveApproval(approvalId, decision, options);
    }
  );

  ipcMain.handle('ukihashi:update-policy', async (_e, policy: PolicyConfig) => {
    return store.setPolicyConfig(policy);
  });

  ipcMain.handle('ukihashi:pick-directory', async (_e, options?: { title?: string }) => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: options?.title?.trim() || '选择本地项目文件夹',
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle(
    'ukihashi:inspect-project-dir',
    async (_e, dirPath: string, options?: { initGit?: boolean }): Promise<ProjectDirInfo> => {
      const raw = dirPath?.trim();
      if (!raw) {
        return {
          path: '',
          exists: false,
          isDirectory: false,
          isGit: false,
          gitRoot: null,
          baseBranch: null,
        };
      }
      const resolved = path.resolve(raw);
      if (!fs.existsSync(resolved)) {
        return {
          path: resolved,
          exists: false,
          isDirectory: false,
          isGit: false,
          gitRoot: null,
          baseBranch: null,
        };
      }
      const isDirectory = fs.statSync(resolved).isDirectory();
      if (!isDirectory) {
        return {
          path: resolved,
          exists: true,
          isDirectory: false,
          isGit: false,
          gitRoot: null,
          baseBranch: null,
        };
      }
      let gitInitialized = false;
      const beforeCheck = await worktreeManager.validateGitRepo(resolved);
      const isSelfOrChildGit = beforeCheck.valid;
      if (options?.initGit && !isSelfOrChildGit && !fs.existsSync(path.join(resolved, '.git'))) {
        await initializeProjectGit(resolved);
        gitInitialized = true;
      }
      const check = gitInitialized ? await worktreeManager.validateGitRepo(resolved) : beforeCheck;
      const stats = inspectScratchDir(resolved);
      const protectedPaths = [app.getPath('userData'), app.getAppPath(), process.cwd()];
      let realResolved = resolved;
      try {
        realResolved = fs.realpathSync(resolved);
      } catch {
        // keep resolved
      }
      const safetyA = isSafeProjectDirToTrash(resolved, { homeDir: os.homedir(), protectedPaths });
      const safetyB = isSafeProjectDirToTrash(realResolved, {
        homeDir: os.homedir(),
        protectedPaths,
      });
      const canTrash = safetyA.safe && safetyB.safe;
      const trashBlockedReason = safetyA.reason ?? safetyB.reason;
      return {
        path: resolved,
        exists: true,
        isDirectory: true,
        isGit: check.valid,
        gitRoot: check.valid ? check.root : null,
        baseBranch: check.valid ? check.baseBranch : null,
        fileCount: stats.fileCount,
        nonEmpty: stats.nonEmpty,
        truncated: stats.truncated,
        canTrash,
        ...(trashBlockedReason ? { trashBlockedReason } : {}),
        ...(gitInitialized ? { gitInitialized: true } : {}),
      };
    }
  );

  ipcMain.handle(
    'ukihashi:trash-project-dir',
    async (_e, dirPath: string): Promise<{ ok: boolean; trashed: boolean; path: string }> => {
      const raw = dirPath?.trim();
      if (!raw) throw new Error('无效的项目路径');
      const resolved = path.resolve(raw);
      if (!fs.existsSync(resolved)) {
        return { ok: true, trashed: false, path: resolved };
      }
      if (!fs.statSync(resolved).isDirectory()) {
        throw new Error('目标不是文件夹，已取消移到废纸篓');
      }
      const protectedPaths = [app.getPath('userData'), app.getAppPath(), process.cwd()];
      let realResolved = resolved;
      try {
        realResolved = fs.realpathSync(resolved);
      } catch {
        // keep resolved
      }
      const safetyA = isSafeProjectDirToTrash(resolved, { homeDir: os.homedir(), protectedPaths });
      const safetyB = isSafeProjectDirToTrash(realResolved, {
        homeDir: os.homedir(),
        protectedPaths,
      });
      if (!safetyA.safe || !safetyB.safe) {
        throw new Error('受保护的系统或用户根目录不支持移到废纸篓，仅可从列表移除');
      }
      const stillReferenced = store.listRooms().some((r) => {
        if (!r.repoPath) return false;
        try {
          return fs.realpathSync(path.resolve(r.repoPath)) === realResolved;
        } catch {
          return path.resolve(r.repoPath) === resolved;
        }
      });
      if (stillReferenced) {
        throw new Error('仍有协作工作区绑定此目录，请先删除对应工作区后再移到废纸篓');
      }
      await shell.trashItem(resolved);
      return { ok: true, trashed: true, path: resolved };
    }
  );

  ipcMain.handle(
    'ukihashi:create-project-dir',
    async (
      _e,
      input: { parentDir: string; folderName: string; initGit?: boolean }
    ): Promise<CreateProjectDirResult> => {
      const rawParent = input.parentDir?.trim();
      if (!rawParent) {
        throw new Error('请先选择项目存放位置');
      }
      const resolvedParent = path.resolve(rawParent);
      if (!fs.existsSync(resolvedParent) || !fs.statSync(resolvedParent).isDirectory()) {
        throw new Error(`找不到父目录：${resolvedParent}`);
      }
      const cleanFolder = input.folderName?.trim() ?? '';
      if (!isValidSingleFolderSegment(cleanFolder)) {
        throw new Error('文件夹名称无效（不能包含路径分隔符或系统保留字符）');
      }
      const targetPath = path.resolve(resolvedParent, cleanFolder);
      if (path.dirname(targetPath) !== resolvedParent) {
        throw new Error('文件夹名称不能跳出选定的父目录');
      }
      if (fs.existsSync(targetPath)) {
        const existingIsDir = fs.statSync(targetPath).isDirectory();
        throw new Error(
          existingIsDir
            ? `该目录下已存在同名文件夹「${cleanFolder}」，请改名或切换为「导入已有文件夹」`
            : `该目录下已存在同名文件「${cleanFolder}」，请更换文件夹名称`
        );
      }

      fs.mkdirSync(targetPath, { recursive: false, mode: 0o755 });

      let gitInitialized = false;
      if (input.initGit) {
        try {
          await initializeProjectGit(targetPath);
          gitInitialized = true;
        } catch (err) {
          throw new Error(
            `已创建文件夹「${cleanFolder}」，但执行 git init 失败：${(err as Error).message}`
          );
        }
      }

      const check = await worktreeManager.validateGitRepo(targetPath);
      const isOwnGit = check.valid && path.resolve(check.root) === targetPath;
      return {
        path: targetPath,
        isGit: isOwnGit || gitInitialized,
        baseBranch: isOwnGit ? check.baseBranch : gitInitialized ? 'main' : null,
        gitInitialized,
      };
    }
  );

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

  const resolveWtTarget = (roomId: string, targetId: string) => {
    const byWt = store.getWorktree(targetId);
    if (byWt && byWt.roomId === roomId) return byWt;
    if (targetId.startsWith('placeholder:')) {
      const ag = store.getAgent(targetId.slice('placeholder:'.length));
      if (ag && ag.roomId === roomId) return ag;
    }
    const byAgent = store.getAgent(targetId);
    if (byAgent && byAgent.roomId === roomId) return byAgent;
    return null;
  };

  const resolveWorkspaceRoot = (room: import('../shared/types').Room, worktreeId?: string | null) => {
    if (!room.repoPath) {
      return !worktreeId ? room.scratchPath : null;
    }
    if (!worktreeId) return room.repoPath;
    const rec = store.getWorktree(worktreeId);
    if (
      rec &&
      rec.roomId === room.id &&
      rec.status !== 'archived' &&
      rec.worktreePath &&
      worktreeManager.isWorktreeValidForRoomSync(room, rec.worktreePath)
    ) {
      return rec.worktreePath;
    }
    return null;
  };

  ipcMain.handle('ukihashi:git-list-branches', async (_e, roomId: string) => {
    const room = store.getRoom(roomId);
    if (!room?.repoPath) return [];
    return worktreeManager.listBranches(room.repoPath);
  });

  ipcMain.handle(
    'ukihashi:worktree-create',
    async (
      _e,
      roomId: string,
      input: {
        agentId?: string | null;
        taskId?: string | null;
        baseBranch?: string;
        branchName?: string;
        label?: string;
        activate?: boolean;
      }
    ) => {
      const room = store.getRoom(roomId);
      if (!room) throw new Error('房间不存在');
      const record = await worktreeManager.createWorktree(room, input);
      return {
        record,
        snapshot: await buildRoomSnapshot(roomId),
      };
    }
  );

  ipcMain.handle(
    'ukihashi:worktree-switch',
    async (_e, roomId: string, agentId: string, worktreeId: string) => {
      const room = store.getRoom(roomId);
      if (!room) throw new Error('房间不存在');
      const result = await worktreeManager.switchAgentWorktree(room, agentId, worktreeId);
      return {
        ...result,
        snapshot: await buildRoomSnapshot(roomId),
      };
    }
  );

  ipcMain.handle('ukihashi:refresh-worktrees', async (_e, roomId: string) => {
    const room = store.getRoom(roomId);
    if (!room) return [];
    const agents = store.listAgents(roomId);
    if (room.repoPath && room.autoWorktree) {
      for (const a of agents) {
        if (a.isRemote || a.existingSession) continue;
        await worktreeManager.ensureWorktree(room, a).catch(() => null);
      }
    }
    const worktrees = await worktreeManager.inspectRoomWorktrees(room, store.listAgents(roomId));
    emitEvent({ type: 'worktree:updated', roomId, worktrees });
    return worktrees;
  });

  ipcMain.handle('ukihashi:read-turn-diff', (_event, id: number, file: string) => {
    if (!Number.isSafeInteger(id)) return [];
    const entry = store.getTurnChanges(id)?.entries.find(e => e.path === file);
    return entry?.patch.hunks.flatMap(h => [
      `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines,
    ]) ?? [];
  });

  ipcMain.handle('ukihashi:undo-turn', (_event, id: number) => {
    if (!Number.isSafeInteger(id)) return false;
    const message = store.getMessage(id);
    const record = store.getTurnChanges(id);
    if (!record || !message || (message.metadata.turnChanges as { undone?: boolean })?.undone) return false;
    const agent = store.getAgent(record.agentId);
    const room = store.getRoom(message.roomId);
    if (!room || agent?.roomId !== room.id || agent.name !== message.author) return false;
    const workspace = room.repoPath && agent.worktreePath &&
      worktreeManager.isWorktreeValidForRoomSync(room, agent.worktreePath)
      ? agent.worktreePath : room.repoPath || room.scratchPath || buildRoomScratchPath(room);
    try {
      undoTurn(record, workspace, () => {
        if (!store.updateMessageMetadata(id, {
          ...message.metadata, turnChanges: { ...summarize(record), undone: true },
        })) throw new Error('Message removed');
      });
    } catch { return false; }
    emitEvent({ type: 'message:updated', roomId: room.id, message: store.getMessage(id)! });
    return true;
  });

  ipcMain.handle('ukihashi:get-worktree-diff', async (_e, roomId: string, targetId: string) => {
    const room = store.getRoom(roomId);
    const target = room ? resolveWtTarget(roomId, targetId) : null;
    if (!room || !target) return '';
    return worktreeManager.getDiff(room, target);
  });

  ipcMain.handle('ukihashi:list-worktree-diff-files', async (_e, roomId: string, targetId: string) => {
    const room = store.getRoom(roomId);
    const target = room ? resolveWtTarget(roomId, targetId) : null;
    if (!room || !target) {
      return {
        worktreeId: null,
        agentId: targetId,
        agentName: '',
        branchName: null,
        baseBranch: room?.baseBranch ?? 'main',
        files: [],
        totalAdditions: 0,
        totalDeletions: 0,
      };
    }
    return worktreeManager.listDiffFiles(room, target);
  });

  ipcMain.handle(
    'ukihashi:get-worktree-file-diff',
    async (_e, roomId: string, targetId: string, filePath: string) => {
      const room = store.getRoom(roomId);
      const target = room ? resolveWtTarget(roomId, targetId) : null;
      if (!room || !target) {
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
      return worktreeManager.getFileDiff(room, target, filePath);
    }
  );

  ipcMain.handle('ukihashi:sync-worktree', async (_e, roomId: string, targetId: string) => {
    const room = store.getRoom(roomId);
    const target = room ? resolveWtTarget(roomId, targetId) : null;
    if (!room || !target) throw new Error('房间或 Worktree 不存在');
    const res = await worktreeManager.syncWorktreeWithBase(room, target);
    return {
      ...res,
      snapshot: await buildRoomSnapshot(roomId),
    };
  });

  ipcMain.handle(
    'ukihashi:worktree-commit',
    async (_e, roomId: string, targetId: string, commitMessage?: string) => {
      const room = store.getRoom(roomId);
      const target = room ? resolveWtTarget(roomId, targetId) : null;
      if (!room || !target) throw new Error('房间或 Worktree 不存在');
      const res = await worktreeManager.commitWorktree(room, target, commitMessage);
      return {
        ...res,
        snapshot: await buildRoomSnapshot(roomId),
      };
    }
  );

  ipcMain.handle(
    'ukihashi:worktree-push',
    async (_e, roomId: string, targetId: string, options?: { autoCommitMessage?: string }) => {
      const room = store.getRoom(roomId);
      const target = room ? resolveWtTarget(roomId, targetId) : null;
      if (!room || !target) throw new Error('房间或 Worktree 不存在');
      const res = await worktreeManager.pushWorktree(room, target, options);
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

  ipcMain.handle(
    'ukihashi:worktree-create-pr',
    async (
      _e,
      roomId: string,
      targetId: string,
      input?: { title?: string; body?: string; draft?: boolean }
    ) => {
      const room = store.getRoom(roomId);
      const target = room ? resolveWtTarget(roomId, targetId) : null;
      if (!room || !target) throw new Error('房间或 Worktree 不存在');
      const res = await worktreeManager.createPullRequest(room, target, input ?? {});
      if (res.ok && res.url && res.mode === 'compare_url') {
        try {
          const parsed = new URL(res.url);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            await shell.openExternal(parsed.toString());
          }
        } catch {
          // ignore malformed url
        }
      }
      if (res.ok && res.mode === 'gh') {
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

  ipcMain.handle(
    'ukihashi:merge-worktree',
    async (
      _e,
      roomId: string,
      targetId: string,
      strategy: 'merge' | 'squash',
      options?: { commitMessage?: string }
    ) => {
      const room = store.getRoom(roomId);
      const target = room ? resolveWtTarget(roomId, targetId) : null;
      if (!room || !target) throw new Error('房间或 Worktree 不存在');
      const res = await worktreeManager.mergeWorktree(room, target, {
        strategy,
        commitMessage: options?.commitMessage,
      });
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

  ipcMain.handle('ukihashi:check-worktree-removal', async (_e, roomId: string, targetId: string) => {
    const room = store.getRoom(roomId);
    const target = room ? resolveWtTarget(roomId, targetId) : null;
    if (!room || !target) {
      return { worktreeId: null, exists: false, dirtyFiles: [], aheadCount: 0, branchName: null };
    }
    return worktreeManager.checkWorktreeRemoval(room, target);
  });

  ipcMain.handle('ukihashi:remove-worktree', async (_e, roomId: string, targetId: string, deleteBranch: boolean) => {
    const room = store.getRoom(roomId);
    const target = room ? resolveWtTarget(roomId, targetId) : null;
    if (room && target) {
      await worktreeManager.removeWorktree(room, target, deleteBranch);
    }
    return buildRoomSnapshot(roomId);
  });

  ipcMain.handle('ukihashi:open-external', async (_e, rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await shell.openExternal(parsed.toString());
        return { ok: true };
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('ukihashi:open-path', async (_e, targetPath: string) => {
    if (!targetPath) return;
    if (!fs.existsSync(targetPath)) {
      const normalized = path.resolve(targetPath);
      const owner = store
        .listRooms()
        .find((r) => !r.repoPath && r.scratchPath && path.resolve(r.scratchPath) === normalized);
      if (owner) {
        ensureRoomScratchDir(owner);
      }
    }
    if (fs.existsSync(targetPath)) {
      await shell.openPath(targetPath);
    }
  });

  ipcMain.handle('ukihashi:reveal-path', async (_e, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
    }
  });

  ipcMain.handle(
    'ukihashi:pick-files',
    async (
      _e,
      options?: { roomId?: string | null; defaultPath?: string | null; mode?: 'any' | 'file' | 'folder' }
    ) => {
      const targetRoomId = options?.roomId ?? store.getActiveRoomId();
      const room = targetRoomId ? store.getRoom(targetRoomId) : null;
      const candidates = [
        options?.defaultPath,
        room?.repoPath,
        room?.scratchPath,
        os.homedir(),
      ];
      let defaultPath: string | undefined;
      for (const cand of candidates) {
        if (typeof cand === 'string' && cand.trim() && fs.existsSync(cand.trim())) {
          defaultPath = cand.trim();
          break;
        }
      }
      const mode = options?.mode ?? 'any';
      const properties: Array<'openFile' | 'openDirectory' | 'multiSelections'> =
        mode === 'folder'
          ? ['openDirectory', 'multiSelections']
          : mode === 'file' || process.platform !== 'darwin'
            ? ['openFile', 'multiSelections']
            : ['openFile', 'openDirectory', 'multiSelections'];
      const res = await dialog.showOpenDialog({
        ...(defaultPath ? { defaultPath } : {}),
        properties,
        title: mode === 'folder' ? '选择文件夹' : '选择文件或文件夹',
      });
      if (res.canceled) return [];
      return res.filePaths;
    }
  );

  ipcMain.handle(
    'ukihashi:save-attachment',
    async (
      _e,
      input: {
        roomId: string;
        fileName: string;
        sourcePath?: string;
        dataBase64?: string;
        dataBytes?: Uint8Array | ArrayBuffer;
        mimeType?: string;
      }
    ) => {
      return saveUploadedAttachment(input);
    }
  );

  ipcMain.handle(
    'ukihashi:read-media-preview',
    async (_e, roomId: string | null, rawPath: string, options?: MediaPreviewOptions) => {
      const searchRoots = collectRoomMediaSearchRoots(roomId);
      return readSafeImagePreview(rawPath, searchRoots, { ...options, roomId });
    }
  );

  ipcMain.handle(
    'ukihashi:list-workspace-dir',
    async (_e, roomId: string, relativeDir?: string, worktreeId?: string | null) => {
      const room = store.getRoom(roomId);
      if (!room || (!room.repoPath && !room.scratchPath)) {
        return { ok: false, entries: [], error: '当前房间尚未绑定工作目录' };
      }
      const rootDir = resolveWorkspaceRoot(room, worktreeId);
      if (!rootDir) {
        return { ok: false, entries: [], error: '目标 Worktree 目录无效或不属于当前仓库' };
      }
      // Scratch directories are lazily materialized on disk; an absent root is simply empty.
      if (!room.repoPath && !fs.existsSync(rootDir)) {
        return { ok: true, entries: [] };
      }
      return listWorkspaceDir(rootDir, relativeDir ?? '');
    }
  );

  ipcMain.handle(
    'ukihashi:search-workspace-files',
    async (_e, roomId: string, query: string, worktreeId?: string | null) => {
      const room = store.getRoom(roomId);
      if (!room || (!room.repoPath && !room.scratchPath)) return [];
      const rootDir = resolveWorkspaceRoot(room, worktreeId);
      if (!rootDir || !fs.existsSync(rootDir)) return [];
      return searchWorkspaceFiles(rootDir, query);
    }
  );

  ipcMain.handle(
    'ukihashi:read-workspace-file',
    async (
      _e,
      roomId: string,
      rawPath: string,
      worktreeId?: string | null,
      options?: MediaPreviewOptions
    ) => {
      const room = store.getRoom(roomId);
      if (!room) {
        return { ok: false, error: '房间不存在' };
      }
      const primaryRoot = worktreeId
        ? resolveWorkspaceRoot(room, worktreeId)
        : (room.repoPath ?? room.scratchPath);
      if (worktreeId && !primaryRoot) {
        return { ok: false, error: '目标 Worktree 目录无效或不属于当前仓库' };
      }
      const agents = store.listAgents(room.id);
      const roomWts = store.listWorktrees(room.id);
      const allowedRoots = [
        room.repoPath,
        room.scratchPath,
        getRoomAttachmentsDir(room.id),
        getGlobalAttachmentsRoot(),
        ...agents.map((a) => a.worktreePath),
        ...roomWts.map((w) => w.worktreePath),
      ];
      return readWorkspaceFile(rawPath, allowedRoots, primaryRoot, undefined, {
        ...options,
        roomId: room.id,
      });
    }
  );

  ipcMain.handle(
    'ukihashi:copy-file-to-workspace',
    async (_e, roomId: string, sourcePath: string) => {
      const room = store.getRoom(roomId);
      if (!room) {
        return { ok: false, error: '房间不存在' };
      }
      const targetDir = room.repoPath || ensureRoomScratchDir(room);
      if (!targetDir) {
        return { ok: false, error: '当前房间尚未绑定工作目录' };
      }
      const agents = store.listAgents(room.id);
      const allowedRoots = [
        room.repoPath,
        room.scratchPath,
        getRoomAttachmentsDir(room.id),
        ...agents.map((a) => a.worktreePath),
      ];
      return copyFileToWorkspace(sourcePath, allowedRoots, targetDir);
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
      const cwd =
        options?.cwd?.trim() ||
        room?.repoPath ||
        (room ? ensureRoomScratchDir(room) : null) ||
        undefined;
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
    'ukihashi:terminal-buffer-with-seq',
    async (_e, sessionId: string): Promise<TerminalBufferWithSeq> => {
      return terminalManager.getBufferWithSeq(sessionId);
    }
  );

  ipcMain.handle(
    'ukihashi:create-task',
    async (
      _e,
      roomId: string,
      input: {
        title: string;
        description?: string;
        assignedAgentId?: string | null;
        baseBranch?: string | null;
        isolatedWorktree?: boolean;
        branchName?: string;
      }
    ) => {
      const room = store.getRoom(roomId);
      const assigned = input.assignedAgentId ? store.getAgent(input.assignedAgentId) : null;
      if (input.isolatedWorktree && assigned?.existingSession) {
        throw new Error('已有会话保留原工作区，请取消独立分支选项。');
      }
      const created = store.createTask({
        roomId,
        title: input.title,
        description: input.description,
        assignedAgentId: assigned?.id ?? null,
        modelRequest: modelRequestLabel(assigned, store.getAppSettings().apiDefaults),
        createdBy: '用户',
        worktreeBranch: input.isolatedWorktree ? null : (assigned?.branchName ?? null),
        baseBranch: input.baseBranch?.trim() || null,
      });
      if (input.isolatedWorktree && room?.repoPath && !assigned?.isRemote) {
        try {
          await worktreeManager.createWorktree(room, {
            agentId: assigned?.id ?? null,
            taskId: created.id,
            baseBranch: input.baseBranch?.trim() || room.baseBranch,
            branchName: input.branchName?.trim() || undefined,
            label: created.title,
            activate: Boolean(
              assigned && assigned.status !== 'working' && assigned.status !== 'thinking'
            ),
          });
        } catch (err) {
          store.deleteTask(created.id);
          throw err;
        }
      }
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
        baseBranch?: string | null;
        worktreeId?: string | null;
      }
    ) => {
      const existingTask = store.getTask(taskId);
      const isLockedDone =
        existingTask?.status === 'done' && (patch.status === undefined || patch.status === 'done');
      const effectivePatch = isLockedDone
        ? { ...patch, assignedAgentId: undefined }
        : patch;
      const assigned =
        effectivePatch.assignedAgentId !== undefined && effectivePatch.assignedAgentId
          ? store.getAgent(effectivePatch.assignedAgentId)
          : null;
      const keepDedicatedBranch = Boolean(
        existingTask?.worktreeId && effectivePatch.worktreeId === undefined
      );
      store.updateTask(taskId, {
        ...effectivePatch,
        ...(effectivePatch.assignedAgentId !== undefined
          ? {
              ...(keepDedicatedBranch ? {} : { worktreeBranch: assigned?.branchName ?? null }),
              modelRequest: modelRequestLabel(assigned, store.getAppSettings().apiDefaults),
              modelActual: '',
            }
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
    'ukihashi:get-room-usage',
    async (_e, roomId: string): Promise<RoomUsageSummary> => {
      return store.getRoomUsageSummary(roomId);
    }
  );

  ipcMain.handle(
    'ukihashi:get-project-history',
    async (
      _e,
      roomId: string,
      scope: 'project' | 'room' = 'project'
    ): Promise<ProjectHistorySnapshot | null> => {
      return store.getProjectHistory(roomId, scope);
    }
  );

  ipcMain.handle(
    'ukihashi:dispatch-task',
    async (
      _e,
      roomId: string,
      taskId: string,
      agentId: string,
      options?: { isolatedWorktree?: boolean; baseBranch?: string; worktreeId?: string }
    ) => {
      return orchestrator.dispatchTask(roomId, taskId, agentId, options);
    }
  );

  ipcMain.handle('ukihashi:get-mcp-bundle', async (_e, roomId: string | null) => {
    return buildMcpBundle(roomId);
  });

  ipcMain.handle(
    'ukihashi:codex-models',
    async (_event, query?: string | import('../shared/types').CodexModelsQuery) => {
      const opts = typeof query === 'string' ? { agentId: query } : (query ?? {});
      const agent = opts.agentId ? store.getAgent(opts.agentId) : null;
      if (opts.agentId && !agent) throw new Error('成员不存在');
      const target = {
        provider: opts.provider ?? agent?.provider ?? 'codex_app_server',
        command: opts.command !== undefined ? opts.command : (agent?.command ?? ''),
        args: opts.args !== undefined ? opts.args : (agent?.args ?? []),
      };
      const roomId = opts.roomId ?? agent?.roomId;
      return listCodexModels(
        target,
        store.getAppSettings(),
        roomId ? store.getRoom(roomId)?.repoPath : null
      );
    }
  );

  ipcMain.handle(
    'ukihashi:api-models',
    async (_event, query?: import('../shared/types').ApiModelsQuery) => {
      const opts = query ?? {};
      const agent = opts.agentId ? store.getAgent(opts.agentId) : null;
      if (opts.agentId && !agent) throw new Error('成员不存在');
      const provider = opts.provider ?? agent?.provider;
      if (provider !== 'gemini_api' && provider !== 'openai_api') {
        throw new Error('该成员不支持 API 模型列表拉取');
      }
      return listApiModels(
        {
          provider,
          apiKey: opts.apiKey !== undefined ? opts.apiKey : (agent?.apiKey ?? ''),
          baseUrl: opts.baseUrl !== undefined ? opts.baseUrl : (agent?.baseUrl ?? ''),
        },
        store.getAppSettings()
      );
    }
  );

  ipcMain.handle('ukihashi:detect-clis', async () => {
    return detectInstalledClis(store.getAppSettings().cliOverrides);
  });

  ipcMain.handle('ukihashi:discover-agents', async () => {
    const settings = store.getAppSettings();
    return discoverInstalledAgents(settings.cliOverrides, settings.providerBinaryOverrides);
  });

  ipcMain.handle(
    'ukihashi:list-local-sessions',
    async (_e, options?: { repoPath?: string | null; limit?: number }) => {
      const bound = store.boundSessionIds();
      return scanLocalAgentSessions({
        roomRepoPath: options?.repoPath ?? null,
        limit: options?.limit,
      }).map(session => ({ ...session, alreadyBound: bound.has(session.id) }));
    }
  );

  ipcMain.handle('ukihashi:get-lead-kit', async (_e, roomId: string | null) => {
    const targetId = roomId || store.getActiveRoomId() || store.listRooms()[0]?.id || null;
    if (!targetId) return null;
    const room = store.getRoom(targetId);
    if (!room) return null;
    const members = orchestrator.listTeamMembers(room.id);
    return buildNativeLeadKit({ room, members, locale: getResolvedAppLocale() });
  });

  ipcMain.handle(
    'ukihashi:install-lead-rules',
    async (_e, roomId: string, targetFile: LeadRulesTargetFile) => {
      const room = store.getRoom(roomId);
      if (!room) throw new Error('找不到房间');
      if (!room.repoPath) throw new Error('当前房间尚未绑定项目目录，请先绑定后再写入规则文件');
      const locale = getResolvedAppLocale();
      const members = orchestrator.listTeamMembers(room.id);
      const kit = buildNativeLeadKit({ room, members, locale });
      const res = upsertNativeLeadRulesFile({
        repoPath: room.repoPath,
        targetFile,
        rulesMarkdown: kit.rulesMarkdown,
        locale,
      });
      const updatedKit = buildNativeLeadKit({ room, members, locale });
      return { ...res, kit: updatedKit };
    }
  );

  ipcMain.handle('ukihashi:update-app-settings', async (_e, nextSettings: AppSettings) => {
    const prev = store.getAppSettings();
    const saved = store.setAppSettings(nextSettings);
    attention?.configure(saved);
    applyThemeSource(saved.theme);
    if (prev.language !== saved.language) {
      setupApplicationMenu(path.join(__dirname, 'icon.png'), saved.language);
    }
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
    let ok = res.ok;
    let message = res.message;
    if (res.ok && fs.existsSync(synced.legacyAntigravityConfigPath)) {
      const legacyRes = installAntigravityMcpConfig({
        configPath: synced.legacyAntigravityConfigPath,
        scriptPath: synced.stableBridgePath,
        port: localServer.port,
        token: localToken,
      });
      if (!legacyRes.ok) {
        ok = false;
        message = `主配置已更新，但旧版配置同步失败：${legacyRes.message}`;
      }
    }
    return {
      ok,
      message,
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
    let ok = res.ok;
    let message = res.message;
    if (clientId === 'antigravity' && res.ok && fs.existsSync(synced.legacyAntigravityConfigPath)) {
      const legacyRes = installAntigravityMcpConfig({
        configPath: synced.legacyAntigravityConfigPath,
        scriptPath: synced.stableBridgePath,
        port: localServer.port,
        token: localToken,
      });
      if (!legacyRes.ok) {
        ok = false;
        message = `主配置已更新，但旧版配置同步失败：${legacyRes.message}`;
      }
    }
    return {
      ok,
      message,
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

  ipcMain.handle('ukihashi:get-orchestration-coverage', async (_e, roomId?: string | null) => {
    const paths = getStableMcpPaths();
    const localToken = store.ensureLocalToken();
    const coverage = inspectOrchestrationCoverage({
      stableBridgePath: paths.stableBridgePath,
      localToken,
    });
    const room = roomId ? store.getRoom(roomId) : null;
    const locale = getResolvedAppLocale();
    const leadKit = room
      ? buildNativeLeadKit({ room, members: orchestrator.listTeamMembers(room.id), locale })
      : null;
    return {
      coverage,
      storageInfo: getStorageInfo(),
      leadKit,
    };
  });

  ipcMain.handle(
    'ukihashi:install-orchestration',
    async (
      _e,
      options?: {
        clientIds?: string[];
        roomId?: string | null;
        includeMcp?: boolean;
        includeHook?: boolean;
        syncLeadRules?: boolean;
        force?: boolean;
      }
    ) => {
      const localToken = store.ensureLocalToken();
      const bundleRes = installOrchestrationBundle({
        clientIds: options?.clientIds,
        includeMcp: options?.includeMcp,
        includeHook: options?.includeHook,
        force: options?.force,
        sourceMcpScriptPath: resolveMcpScriptPath(),
        sourceHookScriptPath: resolveHookScriptPath(),
        port: localServer.port,
        token: localToken,
      });

      const rulesUpdated: Array<{ targetFile: LeadRulesTargetFile; ok: boolean; message: string }> = [];
      const room = options?.roomId ? store.getRoom(options.roomId) : null;
      const locale = getResolvedAppLocale();
      if (options?.syncLeadRules && room?.repoPath) {
        const members = orchestrator.listTeamMembers(room.id);
        const kit = buildNativeLeadKit({ room, members, locale });
        const claudeTargeted =
          bundleRes.coverage.clients.some((c) => c.id === 'claude' && c.detected) ||
          Boolean(options.clientIds?.includes('claude'));
        const targetFiles: LeadRulesTargetFile[] = claudeTargeted
          ? ['AGENTS.md', 'CLAUDE.md']
          : ['AGENTS.md'];
        for (const targetFile of targetFiles) {
          try {
            const ruleRes = upsertNativeLeadRulesFile({
              repoPath: room.repoPath,
              targetFile,
              rulesMarkdown: kit.rulesMarkdown,
              locale,
            });
            rulesUpdated.push({ targetFile, ok: ruleRes.ok, message: ruleRes.message });
          } catch (err) {
            rulesUpdated.push({ targetFile, ok: false, message: (err as Error).message });
          }
        }
      }

      const leadKit = room
        ? buildNativeLeadKit({ room, members: orchestrator.listTeamMembers(room.id), locale })
        : null;
      const rulesFailed = rulesUpdated.some((r) => !r.ok);
      const finalMessage =
        rulesFailed && bundleRes.ok
          ? `${bundleRes.message}；部分规则文件写入失败`
          : bundleRes.message;

      return {
        ...bundleRes,
        ok: bundleRes.ok && !rulesFailed,
        message: finalMessage,
        ...(rulesUpdated.length > 0 ? { rulesUpdated } : {}),
        storageInfo: getStorageInfo(),
        leadKit,
      };
    }
  );

  ipcMain.handle(
    'ukihashi:build-handoff',
    async (
      _e,
      input: {
        roomId: string;
        fromAgent: string;
        toAgent?: string | null;
        taskId?: string | null;
        summary?: string | null;
        nextSteps?: string[] | null;
        notifyRoom?: boolean;
      }
    ) => {
      return localServer.createHandoffPack({
        roomId: input.roomId,
        fromAgent: input.fromAgent,
        toAgent: input.toAgent ?? null,
        taskId: input.taskId ?? null,
        summary: input.summary ?? null,
        nextSteps: input.nextSteps ?? null,
        notifyRoom: Boolean(input.notifyRoom),
        isRemote: false,
      });
    }
  );

  ipcMain.handle(
    'ukihashi:transfer-handoff',
    async (
      _e,
      input: {
        roomId: string;
        fromAgent: string;
        toAgent: string;
        taskId?: string | null;
        summary?: string | null;
        nextSteps?: string[] | null;
        wakeTarget?: boolean;
      }
    ) => {
      return localServer.transferHandoff(input);
    }
  );

  ipcMain.handle('ukihashi:list-handoffs', async (_e, roomId: string, toAgent?: string | null) => {
    return localServer.handoffs.list(roomId, toAgent ?? null);
  });

  ipcMain.handle('ukihashi:preview-workspace-handoff', async (_e, sourceRoomId: string) => {
    return buildWorkspaceHandoffPreview(store, sourceRoomId);
  });

  ipcMain.handle('ukihashi:open-native-lead', async (_e, roomId: string) => {
    return nativeLeadBridge.openNativeLead(roomId);
  });

  ipcMain.handle('ukihashi:release-native-lead', async (_e, roomId: string) => {
    return nativeLeadBridge.releaseNativeLead(roomId);
  });

  ipcMain.handle('ukihashi:sync-native-lead', async (_e, roomId: string) => {
    const res = nativeLeadBridge.syncNow(roomId);
    return { ok: true, ...res };
  });

  ipcMain.handle(
    'ukihashi:focus-native-app',
    async (_e, roomId: string, agentId?: string | null) => {
      const room = store.getRoom(roomId);
      if (!room) {
        return { ok: false, appName: null, error: '找不到对应房间' };
      }
      const agents = store.listAgents(roomId);
      const target = agentId
        ? agents.find((a) => a.id === agentId) ?? null
        : agents.find((a) => a.id === room.leadAgentId) ??
          agents.find((a) => a.role === 'lead') ??
          agents[0] ??
          null;
      const activity = target
        ? localServer?.getRoomActivities(roomId).find((act) => act.agentId === target.id) ?? null
        : null;
      const appName =
        activity?.nativeAppName ||
        resolveNativeAppNameForAgent(target, activity?.source) ||
        null;
      if (!appName) {
        return { ok: false, appName: null, error: '未能识别对应的外部客户端应用' };
      }
      const res = await focusNativeAppByName(appName);
      return { ok: res.ok, appName, ...(res.error ? { error: res.error } : {}) };
    }
  );

  ipcMain.handle(
    'ukihashi:dismiss-native-attention',
    async (_e, roomId: string, agentId: string) => {
      const ok = localServer ? localServer.dismissNativeAttention(roomId, agentId) : false;
      return { ok };
    }
  );

  ipcMain.handle(
    'ukihashi:set-worker-keep-open',
    async (_e, roomId: string, agentId: string, keepOpen: boolean) => {
      orchestrator.setWorkerKeepOpen(roomId, agentId, Boolean(keepOpen));
      return {
        keepOpen: orchestrator.isWorkerKeepOpen(roomId, agentId),
        keepOpenAgentIds: orchestrator.listKeepOpenAgentIds(roomId),
      };
    }
  );

  ipcMain.handle('ukihashi:list-keep-open-workers', async (_e, roomId: string) => {
    return orchestrator.listKeepOpenAgentIds(roomId);
  });

  const resolvePairingMcpUrls = () => {
    const status = localServer.getRemoteStatus();
    const localMcpUrl = `http://127.0.0.1:${localServer.port}/mcp`;
    const remoteBase =
      status.publicUrl?.trim().replace(/\/+$/, '') ||
      status.addresses.find((a) => a.kind === 'custom')?.url ||
      status.addresses.find((a) => a.kind === 'tailscale')?.url ||
      status.addresses[0]?.url ||
      '';
    const remoteMcpUrl = status.enabled && remoteBase ? `${remoteBase.replace(/\/+$/, '')}/mcp` : null;
    return { localMcpUrl, remoteMcpUrl };
  };

  ipcMain.handle('ukihashi:list-pairing-state', async () => {
    const { localMcpUrl, remoteMcpUrl } = resolvePairingMcpUrls();
    return {
      codes: localServer.pairing.listActivePairingCodes(),
      tokens: localServer.pairing.listTokens(),
      localMcpUrl,
      remoteMcpUrl,
    };
  });

  ipcMain.handle(
    'ukihashi:create-pairing-code',
    async (_e, input?: { label?: string; scope?: 'read_only' | 'supervised' | 'full_access' }) => {
      const { localMcpUrl, remoteMcpUrl } = resolvePairingMcpUrls();
      const created = localServer.pairing.createPairingCode({
        label: input?.label,
        scope: input?.scope,
        mcpUrl: remoteMcpUrl ?? localMcpUrl,
      });
      return {
        created,
        codes: localServer.pairing.listActivePairingCodes(),
        tokens: localServer.pairing.listTokens(),
        localMcpUrl,
        remoteMcpUrl,
      };
    }
  );

  ipcMain.handle('ukihashi:revoke-pairing-code', async (_e, code: string) => {
    localServer.pairing.revokePairingCode(code);
    return {
      codes: localServer.pairing.listActivePairingCodes(),
      tokens: localServer.pairing.listTokens(),
    };
  });

  ipcMain.handle('ukihashi:revoke-paired-token', async (_e, id: string) => {
    localServer.pairing.revokeToken(id);
    return {
      codes: localServer.pairing.listActivePairingCodes(),
      tokens: localServer.pairing.listTokens(),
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

  ipcMain.handle('ukihashi:disconnect-member', (_e, roomId: string, agentId: string, confirmedBusy: boolean) => {
    if (nativeLeadBridge?.getTakeoverState(roomId)?.agentId === agentId) {
      throw new Error('请先结束原生窗口接管。');
    }
    return localServer.disconnectMember(roomId, agentId, confirmedBusy === true);
  });

  ipcMain.handle('ukihashi:issue-session-ticket', (_e, roomId: string, agentId: string, takeover: boolean) => {
    if (nativeLeadBridge?.getTakeoverState(roomId)?.agentId === agentId) {
      throw new Error('请先结束原生窗口接管。');
    }
    return localServer.issueSessionTicket(roomId, agentId, takeover === true);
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

function sendMenuAction(action: 'open-settings' | 'new-room' | 'open-command' | 'open-attention'): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  const contents = mainWindow.webContents;
  const send = () => contents.send('ukihashi:menu-action', action);
  if (contents.isLoading()) contents.once('did-finish-load', send);
  else send();
}

const NATIVE_MENU_MESSAGES = defineMessages({
  stall: { 'zh-CN': '协作停滞', 'en-US': 'Work has stalled', 'ja-JP': '作業が停滞しています' },
  credits: {
    'zh-CN': 'Ukihashi (浮橋) — 轻量级多智能体 A2A 协作桌面端',
    'en-US': 'Ukihashi (浮橋) — Lightweight Multi-Agent A2A Collaboration App',
    'ja-JP': 'Ukihashi (浮橋) — 軽量マルチエージェント A2A 協調アプリ',
  },
  about: {
    'zh-CN': '关于 {app}',
    'en-US': 'About {app}',
    'ja-JP': '{app} について',
  },
  settings: {
    'zh-CN': '设置…',
    'en-US': 'Settings…',
    'ja-JP': '設定…',
  },
  services: {
    'zh-CN': '服务',
    'en-US': 'Services',
    'ja-JP': 'サービス',
  },
  hide: {
    'zh-CN': '隐藏 {app}',
    'en-US': 'Hide {app}',
    'ja-JP': '{app} を非表示',
  },
  hideOthers: {
    'zh-CN': '隐藏其他',
    'en-US': 'Hide Others',
    'ja-JP': 'ほかを非表示',
  },
  unhide: {
    'zh-CN': '全部显示',
    'en-US': 'Show All',
    'ja-JP': 'すべてを表示',
  },
  quit: {
    'zh-CN': '退出 {app}',
    'en-US': 'Quit {app}',
    'ja-JP': '{app} を終了',
  },
  file: {
    'zh-CN': '文件',
    'en-US': 'File',
    'ja-JP': 'ファイル',
  },
  newRoom: {
    'zh-CN': '新建房间',
    'en-US': 'New Room',
    'ja-JP': '新規ルーム',
  },
  closeWindow: {
    'zh-CN': '关闭窗口',
    'en-US': 'Close Window',
    'ja-JP': 'ウィンドウを閉じる',
  },
  edit: {
    'zh-CN': '编辑',
    'en-US': 'Edit',
    'ja-JP': '編集',
  },
  undo: {
    'zh-CN': '撤销',
    'en-US': 'Undo',
    'ja-JP': '取り消す',
  },
  redo: {
    'zh-CN': '重做',
    'en-US': 'Redo',
    'ja-JP': 'やり直す',
  },
  cut: {
    'zh-CN': '剪切',
    'en-US': 'Cut',
    'ja-JP': '切り取り',
  },
  copy: {
    'zh-CN': '复制',
    'en-US': 'Copy',
    'ja-JP': 'コピー',
  },
  paste: {
    'zh-CN': '粘贴',
    'en-US': 'Paste',
    'ja-JP': 'ペースト',
  },
  pasteAndMatchStyle: {
    'zh-CN': '粘贴并匹配样式',
    'en-US': 'Paste and Match Style',
    'ja-JP': 'ペーストしてスタイルを合わせる',
  },
  delete: {
    'zh-CN': '删除',
    'en-US': 'Delete',
    'ja-JP': '削除',
  },
  selectAll: {
    'zh-CN': '全选',
    'en-US': 'Select All',
    'ja-JP': 'すべてを選択',
  },
  view: {
    'zh-CN': '视图',
    'en-US': 'View',
    'ja-JP': '表示',
  },
  commandPalette: {
    'zh-CN': '命令面板…',
    'en-US': 'Command Palette…',
    'ja-JP': 'コマンドパレット…',
  },
  reload: {
    'zh-CN': '重新加载',
    'en-US': 'Reload',
    'ja-JP': '再読み込み',
  },
  forceReload: {
    'zh-CN': '强制重新加载',
    'en-US': 'Force Reload',
    'ja-JP': '強制再読み込み',
  },
  toggleDevTools: {
    'zh-CN': '开发者工具',
    'en-US': 'Toggle Developer Tools',
    'ja-JP': 'デベロッパーツール',
  },
  resetZoom: {
    'zh-CN': '实际大小',
    'en-US': 'Actual Size',
    'ja-JP': '実際のサイズ',
  },
  zoomIn: {
    'zh-CN': '放大',
    'en-US': 'Zoom In',
    'ja-JP': '拡大',
  },
  zoomOut: {
    'zh-CN': '缩小',
    'en-US': 'Zoom Out',
    'ja-JP': '縮小',
  },
  toggleFullscreen: {
    'zh-CN': '切换全屏',
    'en-US': 'Toggle Full Screen',
    'ja-JP': 'フルスクリーン切替',
  },
  window: {
    'zh-CN': '窗口',
    'en-US': 'Window',
    'ja-JP': 'ウィンドウ',
  },
  minimize: {
    'zh-CN': '最小化',
    'en-US': 'Minimize',
    'ja-JP': 'しまう',
  },
  zoom: {
    'zh-CN': '缩放',
    'en-US': 'Zoom',
    'ja-JP': '拡大／縮小',
  },
  front: {
    'zh-CN': '前置全部窗口',
    'en-US': 'Bring All to Front',
    'ja-JP': 'すべてを手前に移動',
  },
  help: {
    'zh-CN': '帮助',
    'en-US': 'Help',
    'ja-JP': 'ヘルプ',
  },
});

function getResolvedAppLocale(pref?: LanguagePreference): ResolvedLocale {
  const target = pref ?? store?.getAppSettings().language ?? 'system';
  return resolveLocale(target, app.getLocale());
}

function setupApplicationMenu(iconPath: string, languagePreference?: LanguagePreference): void {
  const isMac = process.platform === 'darwin';
  const isDev = Boolean(process.env.UKIHASHI_DEV_URL);
  const locale = getResolvedAppLocale(languagePreference);
  const m = (
    key: keyof typeof NATIVE_MENU_MESSAGES,
    params?: Record<string, string | number>
  ) => translateFrom(NATIVE_MENU_MESSAGES, locale, key, params);

  app.setAboutPanelOptions({
    applicationName: APP_DISPLAY_NAME,
    applicationVersion: app.getVersion(),
    version: '',
    copyright: 'Copyright © 2026 Ukihashi Contributors',
    credits: m('credits'),
    iconPath,
  });

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_DISPLAY_NAME,
            submenu: [
              { role: 'about' as const, label: m('about', { app: APP_DISPLAY_NAME }) },
              { type: 'separator' as const },
              {
                label: m('settings'),
                accelerator: 'CmdOrCtrl+,',
                click: () => sendMenuAction('open-settings'),
              },
              { type: 'separator' as const },
              { role: 'services' as const, label: m('services') },
              { type: 'separator' as const },
              { role: 'hide' as const, label: m('hide', { app: APP_DISPLAY_NAME }) },
              { role: 'hideOthers' as const, label: m('hideOthers') },
              { role: 'unhide' as const, label: m('unhide') },
              { type: 'separator' as const },
              { role: 'quit' as const, label: m('quit', { app: APP_DISPLAY_NAME }) },
            ],
          },
        ]
      : []),
    {
      label: m('file'),
      submenu: [
        {
          label: m('newRoom'),
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('new-room'),
        },
        ...(!isMac
          ? [
              {
                label: m('settings'),
                accelerator: 'CmdOrCtrl+,',
                click: () => sendMenuAction('open-settings'),
              },
            ]
          : []),
        { type: 'separator' },
        isMac
          ? { role: 'close', label: m('closeWindow') }
          : { role: 'quit', label: m('quit', { app: APP_DISPLAY_NAME }) },
      ],
    },
    {
      label: m('edit'),
      submenu: [
        { role: 'undo', label: m('undo') },
        { role: 'redo', label: m('redo') },
        { type: 'separator' },
        { role: 'cut', label: m('cut') },
        { role: 'copy', label: m('copy') },
        { role: 'paste', label: m('paste') },
        ...(isMac
          ? [{ role: 'pasteAndMatchStyle' as const, label: m('pasteAndMatchStyle') }]
          : []),
        { role: 'delete', label: m('delete') },
        { role: 'selectAll', label: m('selectAll') },
      ],
    },
    {
      label: m('view'),
      submenu: [
        {
          label: m('commandPalette'),
          accelerator: 'CmdOrCtrl+K',
          click: () => sendMenuAction('open-command'),
        },
        { type: 'separator' },
        { role: 'reload', label: m('reload') },
        { role: 'forceReload', label: m('forceReload') },
        ...(isDev
          ? [{ role: 'toggleDevTools' as const, label: m('toggleDevTools') }]
          : []),
        { type: 'separator' },
        { role: 'resetZoom', label: m('resetZoom') },
        { role: 'zoomIn', label: m('zoomIn') },
        { role: 'zoomOut', label: m('zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: m('toggleFullscreen') },
      ],
    },
    {
      label: m('window'),
      submenu: [
        { role: 'minimize', label: m('minimize') },
        { role: 'zoom', label: m('zoom') },
        ...(isMac
          ? [
              { type: 'separator' as const },
              { role: 'front' as const, label: m('front') },
            ]
          : [{ role: 'close' as const, label: m('closeWindow') }]),
      ],
    },
    {
      role: 'help',
      label: m('help'),
      submenu: [
        {
          label: m('commandPalette'),
          click: () => sendMenuAction('open-command'),
        },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              {
                label: m('about', { app: APP_DISPLAY_NAME }),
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
  const workArea = screen.getPrimaryDisplay().workArea;
  const minWidth = Math.min(820, workArea.width);
  const minHeight = Math.min(520, workArea.height);
  const width = Math.min(1440, Math.max(minWidth, workArea.width - 48));
  const height = Math.min(920, Math.max(minHeight, workArea.height - 48));
  const x = workArea.x + Math.round((workArea.width - width) / 2);
  const y = workArea.y + Math.round((workArea.height - height) / 2);

  const resolvedInitialTheme: 'dark' | 'light' = useDarkBg ? 'dark' : 'light';
  const additionalArguments = [
    ...(supportsDictation() ? ['--ukihashi-dictation'] : []),
    `--ukihashi-theme=${resolvedInitialTheme}`,
  ];

  mainWindow = new BrowserWindow({
    title: APP_DISPLAY_NAME,
    icon,
    x,
    y,
    width,
    height,
    minWidth,
    minHeight,
    show: false,
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hidden' as const,
      trafficLightPosition: { x: 16, y: 13 },
    } : {}),
    backgroundColor: useDarkBg ? '#111111' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  const markWindowActive = () => {
    clearBlurIdleTimer();
    localServer?.setWindowActive(true);
  };

  const markWindowInactive = () => {
    clearBlurIdleTimer();
    localServer?.setWindowActive(false);
    runIdleMaintenanceIfDue();
  };

  mainWindow.on('show', markWindowActive);
  mainWindow.on('restore', markWindowActive);
  mainWindow.on('focus', markWindowActive);
  mainWindow.on('hide', markWindowInactive);
  mainWindow.on('minimize', markWindowInactive);
  mainWindow.on('blur', () => {
    clearBlurIdleTimer();
    blurIdleTimer = setTimeout(() => {
      blurIdleTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isFocused()) {
        localServer?.setWindowActive(false);
        runIdleMaintenanceIfDue();
      }
    }, 60_000);
    blurIdleTimer.unref?.();
  });
  mainWindow.on('closed', () => {
    clearBlurIdleTimer();
    mainWindow = null;
    localServer?.setWindowActive(false);
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const locale = getResolvedAppLocale();
    const m = (key: keyof typeof NATIVE_MENU_MESSAGES) =>
      translateFrom(NATIVE_MENU_MESSAGES, locale, key);
    const items: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: 'undo', label: m('undo'), enabled: params.editFlags.canUndo },
        { role: 'redo', label: m('redo'), enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: m('cut'), enabled: params.editFlags.canCut },
        { role: 'copy', label: m('copy'), enabled: params.editFlags.canCopy },
        { role: 'paste', label: m('paste'), enabled: params.editFlags.canPaste },
        { role: 'selectAll', label: m('selectAll'), enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText.trim().length > 0) {
      items.push(
        { role: 'copy', label: m('copy') },
        { role: 'selectAll', label: m('selectAll') }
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

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  const devUrl = process.env.UKIHASHI_DEV_URL;
  const htmlPath = path.join(__dirname, '..', 'dist', 'index.html');
  const expectedProdUrl = pathToFileURL(htmlPath);

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (devUrl) {
        if (parsed.origin === new URL(devUrl).origin) return;
      } else if (parsed.protocol === 'file:' && parsed.pathname === expectedProdUrl.pathname) {
        return;
      }
    } catch {
      // malformed URL -> deny
    }
    event.preventDefault();
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(htmlPath);
  }
}

app.setName(APP_DISPLAY_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// Cap Chromium HTTP disk cache and register custom ukihashi-media:// scheme before app.whenReady()
app.commandLine.appendSwitch('disk-cache-size', String(32 * 1024 * 1024));
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ukihashi-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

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
  // Lazy safeStorage codec: avoid touching macOS Keychain on startup when no encrypted API keys exist.
  store.setSecretCodec({
    encrypt: (plain) => {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('safeStorage unavailable');
      }
      return safeStorage.encryptString(plain).toString('base64');
    },
    decrypt: (b64) => {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('safeStorage unavailable');
      }
      return safeStorage.decryptString(Buffer.from(b64, 'base64'));
    },
  });
  store.resetStaleAgentStatuses();
  store.markInterruptedConsultJobsOnStartup();
  store.runMaintenance();
  lastMaintenanceAtMs = Date.now();
  registerMediaProtocol();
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
  nativeLeadBridge = new NativeLeadBridge({
    store,
    emitEvent,
    copyToClipboard: (text) => clipboard.writeText(text),
    getLocale: () => getResolvedAppLocale(),
  });
  localServer.setHookSessionBoundHandler(({ roomId, agentId, sessionId }) => {
    if (!store || store.isClosed()) return;
    const agent = store.getAgent(agentId);
    if (!agent) return;
    if ((agent.provider === 'mcp_external' || !agent.sessionId) && agent.sessionId !== sessionId) {
      store.updateAgent(agentId, { sessionId });
      emitEvent({ type: 'agents:updated', roomId, agents: store.listAgents(roomId) });
    }
    nativeLeadBridge.onAgentSessionUpdated(roomId, agentId, sessionId);
  });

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
    syncStableCliScript(resolveCliScriptPath());
    syncStableHookProbe(resolveHookScriptPath());
  }

  attention = new AttentionMonitor(store, id => localServer.getRoomActivities(id), powerSaveBlocker,
    items => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ukihashi:attention', items);
    },
    item => {
      if (!Notification.isSupported()) return;
      const label = translateFrom(NATIVE_MENU_MESSAGES, getResolvedAppLocale(), 'stall');
      const note = new Notification({ title: item.roomName, body: label + ('title' in item ? ' · ' + item.title : '') });
      note.on('click', () => sendMenuAction('open-attention'));
      note.show();
    });
  attention.configure(initialSettings);
  attention.start();
  registerIpc();
  setupApplicationMenu(path.join(__dirname, 'icon.png'), initialSettings.language);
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
  clearBlurIdleTimer();
  clearMediaThumbCache();
  attention?.dispose();
  localServer?.markShuttingDown();
  nativeLeadBridge?.dispose();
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
