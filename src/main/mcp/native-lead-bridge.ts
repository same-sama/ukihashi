import { TurnChanges } from '../turn-changes';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ResolvedLocale } from '../../shared/i18n';
import type {
  AgentProfile,
  Message,
  NativeGuiClientId,
  NativeGuiTargetInfo,
  NativeLeadTakeoverState,
  OpenNativeLeadResult,
  Room,
  TeamMemberSummary,
  UkihashiEvent,
} from '../../shared/types';
import { isRoomLeadAgent } from '../../shared/room-locks';
import { getAugmentedCliPath, resolveCliBinary } from '../a2a/adapters';
import type { UkihashiStore } from '../db/store';
import { getEffectiveWorkspaceDir } from '../scratch';
import { buildNativeLeadKit } from './lead-rules';
import {
  discoverNewNativeSession,
  inspectFilteredNoiseUserLine,
  locateNativeTranscriptPath,
  normalizeForDedupe,
  parseNativeTranscriptLine,
  parseNativeTranscriptUsageEvent,
  readIncrementalJsonlLines,
} from './native-transcript-mirror';
import { estimateUsageCostUsd } from '../../shared/usage';

const execFileAsync = promisify(execFile);

const GUI_APP_SPECS: Record<
  NativeGuiClientId,
  {
    appName: string;
    bundleNames: string[];
  }
> = {
  antigravity: {
    appName: 'Antigravity',
    bundleNames: ['Antigravity.app'],
  },
  codex: {
    appName: 'Codex',
    bundleNames: ['Codex.app'],
  },
  claude: {
    appName: 'Claude',
    bundleNames: ['Claude.app'],
  },
};

const POLL_INTERVAL_MS = 1500;
const RECENT_DEDUPE_WINDOW = 24;
export const MAX_NATIVE_SEEN_KEYS = 2_000;

export interface NativeGuiLauncher {
  openUrl: (url: string) => Promise<void>;
  openApp: (appNameOrPath: string, workspaceDir: string | null) => Promise<void>;
  spawnClaudeDesktopResume: (sessionId: string, workspaceDir: string | null) => Promise<boolean>;
}

interface WatchEntry {
  changes?: TurnChanges;
  bindingMarker: string | null;
  roomId: string;
  agentId: string;
  agentName: string;
  client: NativeGuiClientId;
  appName: string;
  workspaceDir: string | null;
  openedAt: string;
  openedAtMs: number;
  sessionId: string | null;
  transcriptPath: string | null;
  byteOffset: number;
  lineCounter: number;
  mirrorStatus: NativeLeadTakeoverState['mirrorStatus'];
  mirroredCount: number;
  lastMirroredAt: string | null;
  lastError: string | null;
  promptCopied: boolean;
  seenKeys: Set<string>;
  recentFingerprints: string[];
  lastDirectLeadPostIdAtOpen: number;
  lastDirectLeadPostIdAtUserTurn: number;
  suppressNextAssistantNoise: boolean;
  timer: NodeJS.Timeout | null;
}

/**
 * Maps a Lead agent to its supported native macOS desktop GUI app.
 * Generic CLI (`custom_cli`, `acp_cli`) and pure API (`openai_api`, `gemini_api`) Leads
 * intentionally return `null` — users can open Ukihashi's built-in terminal for pure CLIs.
 */
export function resolveNativeGuiClient(
  agent: Pick<AgentProfile, 'provider' | 'name' | 'command'> | null | undefined
): NativeGuiClientId | null {
  if (!agent) return null;
  switch (agent.provider) {
    case 'antigravity_cli':
      return 'antigravity';
    case 'codex_app_server':
    case 'codex_cli':
      return 'codex';
    case 'claude_cli':
      return 'claude';
    case 'mcp_external': {
      const hint = `${agent.name || ''} ${agent.command || ''}`.toLowerCase();
      if (hint.includes('antigravity') || /\bagy\b/.test(hint)) return 'antigravity';
      if (hint.includes('codex')) return 'codex';
      if (hint.includes('claude')) return 'claude';
      return null;
    }
    default:
      return null;
  }
}

export function findInstalledMacApp(
  client: NativeGuiClientId,
  options?: { appSearchDirs?: string[]; homeDir?: string; platform?: NodeJS.Platform }
): string | null {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'darwin') return null;
  const homeDir = options?.homeDir ?? os.homedir();
  const dirs = options?.appSearchDirs ?? ['/Applications', path.join(homeDir, 'Applications')];
  const spec = GUI_APP_SPECS[client];
  for (const dir of dirs) {
    for (const bundle of spec.bundleNames) {
      const full = path.join(dir, bundle);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

export function getRoomLeadForGui(
  room: Room | null | undefined,
  agents: AgentProfile[]
): AgentProfile | null {
  if (!room || room.mode !== 'coordinator') return null;
  return agents.find((a) => isRoomLeadAgent(room, a)) ?? null;
}

export function isNativeGuiLeadConnected(
  lead: Pick<AgentProfile, 'provider' | 'status' | 'sessionId'> | null | undefined
): boolean {
  if (!lead) return false;
  if (lead.provider !== 'mcp_external') return true;
  return (
    lead.status === 'listening' ||
    lead.status === 'working' ||
    lead.status === 'thinking' ||
    Boolean(lead.sessionId?.trim())
  );
}

export function inspectNativeGuiTarget(
  room: Room | null | undefined,
  agents: AgentProfile[],
  options?: {
    homeDir?: string;
    codexHome?: string;
    appSearchDirs?: string[];
    platform?: NodeJS.Platform;
  }
): NativeGuiTargetInfo {
  const lead = getRoomLeadForGui(room, agents);
  const client = resolveNativeGuiClient(lead);
  if (!lead || lead.existingSession || lead.memberBinding === 'disconnected' || !client) {
    return {
      supported: false,
      client: null,
      appName: '',
      installed: false,
      appPath: null,
      sessionId: null,
      canResumeExactSession: false,
      transcriptPath: null,
      leadConnected: false,
    };
  }
  const spec = GUI_APP_SPECS[client];
  const appPath = findInstalledMacApp(client, options);
  const sessionId = lead.sessionId?.trim() || null;
  const transcriptPath = sessionId
    ? locateNativeTranscriptPath(client, sessionId, {
        homeDir: options?.homeDir,
        codexHome: options?.codexHome,
      })
    : null;

  return {
    supported: true,
    client,
    appName: spec.appName,
    installed: Boolean(appPath),
    appPath,
    sessionId,
    canResumeExactSession: Boolean(sessionId && (client === 'codex' || client === 'claude')),
    transcriptPath,
    leadConnected: isNativeGuiLeadConnected(lead),
  };
}

const cachedClaudeDesktopSupport = new Map<string, boolean>();

async function checkClaudeDesktopFlag(claudeBin: string, augmentedPath: string): Promise<boolean> {
  const cached = cachedClaudeDesktopSupport.get(claudeBin);
  if (cached !== undefined) return cached;
  try {
    const { stdout } = await execFileAsync(claudeBin, ['--help'], {
      timeout: 3000,
      env: { ...process.env, PATH: augmentedPath },
    });
    const ok = /\B--desktop\b/.test(stdout);
    cachedClaudeDesktopSupport.set(claudeBin, ok);
    return ok;
  } catch {
    cachedClaudeDesktopSupport.set(claudeBin, false);
    return false;
  }
}

function createDefaultMacLauncher(getClaudeOverride: () => string | undefined): NativeGuiLauncher {
  return {
    openUrl: async (url: string) => {
      await execFileAsync('open', [url], { timeout: 5000 });
    },
    openApp: async (appNameOrPath: string, workspaceDir: string | null) => {
      const args = ['-a', appNameOrPath];
      if (workspaceDir && fs.existsSync(workspaceDir)) {
        args.push(workspaceDir);
      }
      await execFileAsync('open', args, { timeout: 5000 });
    },
    spawnClaudeDesktopResume: async (sessionId: string, workspaceDir: string | null) => {
      const override = getClaudeOverride();
      const claudeBin = resolveCliBinary('claude', override ? { claude: override } : undefined) || 'claude';
      const binDir = path.isAbsolute(claudeBin) ? path.dirname(claudeBin) : null;
      const augmentedPath = getAugmentedCliPath(binDir);
      const supported = await checkClaudeDesktopFlag(claudeBin, augmentedPath);
      if (!supported) return false;
      const cwd = workspaceDir && fs.existsSync(workspaceDir) ? workspaceDir : os.homedir();
      return new Promise<boolean>((resolve) => {
        try {
          const child = spawn(claudeBin, ['--desktop', '--resume', sessionId], {
            cwd,
            env: { ...process.env, PATH: augmentedPath },
            detached: true,
            stdio: 'ignore',
          });
          let settled = false;
          child.once('error', () => {
            if (!settled) {
              settled = true;
              resolve(false);
            }
          });
          child.once('spawn', () => {
            child.unref();
            if (!settled) {
              settled = true;
              resolve(true);
            }
          });
        } catch {
          resolve(false);
        }
      });
    },
  };
}

function toPublicState(entry: WatchEntry): NativeLeadTakeoverState {
  return {
    roomId: entry.roomId,
    agentId: entry.agentId,
    agentName: entry.agentName,
    client: entry.client,
    appName: entry.appName,
    active: true,
    openedAt: entry.openedAt,
    sessionId: entry.sessionId,
    transcriptPath: entry.transcriptPath,
    mirrorStatus: entry.mirrorStatus,
    mirroredCount: entry.mirroredCount,
    lastMirroredAt: entry.lastMirroredAt,
    lastError: entry.lastError,
    promptCopied: entry.promptCopied,
  };
}

function makeRoleFingerprint(role: 'user' | 'assistant', body: string): string {
  return `${role}::${normalizeForDedupe(body)}`;
}

export class NativeLeadBridge {
  private readonly store: UkihashiStore;
  private readonly emitEvent: (event: UkihashiEvent) => void;
  private readonly launcher: NativeGuiLauncher;
  private readonly copyToClipboard: (text: string) => void;
  private readonly getLocale: () => ResolvedLocale;
  private readonly homeDir?: string;
  private readonly codexHome?: string;
  private readonly appSearchDirs?: string[];
  private readonly platform?: NodeJS.Platform;
  private readonly pollIntervalMs: number;
  private readonly activeByRoom = new Map<string, WatchEntry>();

  constructor(params: {
    store: UkihashiStore;
    emitEvent: (event: UkihashiEvent) => void;
    launcher?: NativeGuiLauncher;
    copyToClipboard?: (text: string) => void;
    getLocale?: () => ResolvedLocale;
    homeDir?: string;
    codexHome?: string;
    appSearchDirs?: string[];
    platform?: NodeJS.Platform;
    pollIntervalMs?: number;
  }) {
    this.store = params.store;
    this.emitEvent = params.emitEvent;
    this.launcher =
      params.launcher ??
      createDefaultMacLauncher(() =>
        this.store.isClosed() ? undefined : this.store.getAppSettings().cliOverrides.claude
      );
    this.copyToClipboard = params.copyToClipboard ?? (() => {});
    this.getLocale = params.getLocale ?? (() => 'zh-CN');
    this.homeDir = params.homeDir;
    this.codexHome = params.codexHome;
    this.appSearchDirs = params.appSearchDirs;
    this.platform = params.platform;
    this.pollIntervalMs = params.pollIntervalMs ?? POLL_INTERVAL_MS;
  }

  inspectTarget(room: Room | null | undefined, agents: AgentProfile[]): NativeGuiTargetInfo {
    return inspectNativeGuiTarget(room, agents, {
      homeDir: this.homeDir,
      codexHome: this.codexHome,
      appSearchDirs: this.appSearchDirs,
      platform: this.platform,
    });
  }

  getTakeoverState(roomId: string): NativeLeadTakeoverState | null {
    const entry = this.activeByRoom.get(roomId);
    return entry ? toPublicState(entry) : null;
  }

  isRoomTakenOver(roomId: string): boolean {
    return this.activeByRoom.has(roomId);
  }

  private isMirroringEnabled(): boolean {
    if (this.store.isClosed()) return false;
    return this.store.getAppSettings().orchestration?.mirrorNativeLeadTranscript !== false;
  }

  private rememberSeenKey(entry: WatchEntry, key: string): void {
    if (!key) return;
    if (entry.seenKeys.has(key)) return;
    entry.seenKeys.add(key);
    if (entry.seenKeys.size > MAX_NATIVE_SEEN_KEYS) {
      const excess = entry.seenKeys.size - MAX_NATIVE_SEEN_KEYS;
      let removed = 0;
      for (const oldKey of entry.seenKeys) {
        entry.seenKeys.delete(oldKey);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  private seedDedupeFromStore(roomId: string): {
    seenKeys: Set<string>;
    recentFingerprints: string[];
  } {
    const seenKeys = new Set<string>();
    const messages = this.store.listRecentMessages(roomId, 200);
    for (const msg of messages) {
      const key = msg.metadata?.nativeEventKey;
      if (typeof key === 'string' && key) {
        seenKeys.add(key);
        if (seenKeys.size > MAX_NATIVE_SEEN_KEYS) {
          const oldest = seenKeys.values().next().value;
          if (oldest !== undefined) seenKeys.delete(oldest);
        }
      }
    }
    const recentFingerprints = messages
      .filter((m) => m.authorType === 'user' || m.authorType === 'agent')
      .slice(-RECENT_DEDUPE_WINDOW)
      .map((m) => makeRoleFingerprint(m.authorType === 'user' ? 'user' : 'assistant', m.body));
    return { seenKeys, recentFingerprints };
  }

  private pushFingerprint(entry: WatchEntry, fp: string): void {
    entry.recentFingerprints.push(fp);
    if (entry.recentFingerprints.length > RECENT_DEDUPE_WINDOW) {
      entry.recentFingerprints.splice(0, entry.recentFingerprints.length - RECENT_DEDUPE_WINDOW);
    }
  }

  private collectExcludedSessionIds(currentRoomId: string): Set<string> {
    const excluded = new Set<string>();
    for (const room of this.store.listRooms()) {
      if (room.id === currentRoomId) continue;
      for (const ag of this.store.listAgents(room.id)) {
        if (ag.sessionId?.trim()) excluded.add(ag.sessionId.trim());
      }
    }
    for (const [rId, entry] of this.activeByRoom.entries()) {
      if (rId !== currentRoomId && entry.sessionId) excluded.add(entry.sessionId);
    }
    return excluded;
  }

  private buildTeamSummary(agents: AgentProfile[], leadId: string): TeamMemberSummary[] {
    return agents
      .filter((a) => a.id !== leadId)
      .map((a) => ({
        id: a.id,
        name: a.name,
        role: a.role,
        provider: a.provider,
        model: a.model || '',
        status: a.status,
        isRemote: Boolean(a.isRemote),
        canDirectInvoke: a.provider !== 'mcp_external',
        hasSession: Boolean(a.sessionId?.trim()),
        branchName: a.branchName,
        worktreePath: a.worktreePath,
        systemPrompt: a.systemPrompt,
      }));
  }

  private async launchClient(params: {
    client: NativeGuiClientId;
    appPath: string | null;
    appName: string;
    workspaceDir: string | null;
    sessionId: string | null;
    quickPrompt: string;
  }): Promise<{ launchMethod: OpenNativeLeadResult['launchMethod']; resumedExactSession: boolean }> {
    const { client, appPath, appName, workspaceDir, sessionId, quickPrompt } = params;
    const appTarget = appPath || appName;

    if (client === 'codex') {
      if (sessionId) {
        try {
          await this.launcher.openUrl(`codex://threads/${encodeURIComponent(sessionId)}`);
          return { launchMethod: 'deeplink', resumedExactSession: true };
        } catch {
          // Fallback to opening the app bundle directly
        }
      } else {
        const qs = new URLSearchParams();
        if (workspaceDir) qs.set('path', workspaceDir);
        if (quickPrompt) qs.set('prompt', quickPrompt);
        try {
          await this.launcher.openUrl(`codex://threads/new?${qs.toString()}`);
          return { launchMethod: 'deeplink', resumedExactSession: false };
        } catch {
          // Fallback to opening the app bundle directly
        }
      }
      await this.launcher.openApp(appTarget, workspaceDir);
      return { launchMethod: 'app_open', resumedExactSession: false };
    }

    if (client === 'claude') {
      if (sessionId) {
        const spawned = await this.launcher.spawnClaudeDesktopResume(sessionId, workspaceDir);
        if (spawned) {
          return { launchMethod: 'cli_desktop', resumedExactSession: true };
        }
        try {
          await this.launcher.openUrl('claude://code');
          return { launchMethod: 'deeplink', resumedExactSession: false };
        } catch {
          // Fallback to opening Claude.app
        }
      } else {
        const qs = new URLSearchParams();
        if (workspaceDir) qs.set('folder', workspaceDir);
        if (quickPrompt) qs.set('q', quickPrompt);
        try {
          await this.launcher.openUrl(`claude://code/new?${qs.toString()}`);
          return { launchMethod: 'deeplink', resumedExactSession: false };
        } catch {
          // Fallback to opening Claude.app
        }
      }
      await this.launcher.openApp(appTarget, workspaceDir);
      return { launchMethod: 'app_open', resumedExactSession: false };
    }

    // Antigravity: strictly official `open -a Antigravity [workspaceDir]` (never touch private LS)
    await this.launcher.openApp(appTarget, workspaceDir);
    return { launchMethod: 'app_open', resumedExactSession: false };
  }

  async openNativeLead(roomId: string): Promise<OpenNativeLeadResult> {
    const room = this.store.getRoom(roomId);
    if (!room) throw new Error('找不到目标工作区');
    if (room.status === 'stopped') throw new Error('房间已急停，请先恢复房间。');
    if (room.mode !== 'coordinator') {
      throw new Error('仅主控模式工作区支持切回原生主控应用');
    }
    const agents = this.store.listAgents(roomId);
    const lead = getRoomLeadForGui(room, agents);
    const target = this.inspectTarget(room, agents);
    if (!lead || !target.supported || !target.client) {
      throw new Error('当前主控为纯 CLI 或 API 引擎，请直接在 Ukihashi 内或内置终端对话');
    }

    const platform = this.platform ?? process.platform;
    if (platform === 'darwin' && !target.installed) {
      throw new Error(`NATIVE_APP_NOT_INSTALLED: 未在本机找到 ${target.appName}.app，请先安装桌面应用`);
    }

    const workspaceDir = getEffectiveWorkspaceDir(room);
    const kit = buildNativeLeadKit({
      room,
      members: this.buildTeamSummary(agents, lead.id),
      locale: this.getLocale(),
    });

    const existing = this.activeByRoom.get(roomId);
    const bindingMarker = existing?.bindingMarker ?? (!target.sessionId && target.client !== 'antigravity' ? `[Ukihashi ${room.id} ${randomUUID()}]` : null);
    const quickPrompt = bindingMarker ? `${kit.quickPrompt}\n${bindingMarker}` : kit.quickPrompt;
    if (existing) {
      const launch = await this.launchClient({
        client: target.client,
        appPath: target.appPath,
        appName: target.appName,
        workspaceDir,
        sessionId: existing.sessionId ?? target.sessionId,
        quickPrompt,
      });
      this.syncNow(roomId);
      return {
        ok: true,
        state: toPublicState(existing),
        launchMethod: launch.launchMethod === 'app_open' ? 'refocus' : launch.launchMethod,
        promptCopied: false,
        resumedExactSession: launch.resumedExactSession,
      };
    }

    if (!isNativeGuiLeadConnected(lead)) {
      throw new Error(
        `NATIVE_LEAD_NOT_CONNECTED: 主控 ${lead.name} 尚未接入当前房间，请先完成连接后再在 ${target.appName} 中打开`
      );
    }

    const launch = await this.launchClient({
      client: target.client,
      appPath: target.appPath,
      appName: target.appName,
      workspaceDir,
      sessionId: target.sessionId,
      quickPrompt,
    });

    // Only auto-copy the first-time link prompt when no sessionId is bound yet,
    // so re-opening an already-bound Antigravity/Claude session never clobbers the user's clipboard.
    let promptCopied = false;
    if (!target.sessionId) {
      try {
        this.copyToClipboard(quickPrompt);
        promptCopied = true;
      } catch {
        promptCopied = false;
      }
    }

    const { seenKeys, recentFingerprints } = this.seedDedupeFromStore(roomId);
    let initialOffset = 0;
    if (target.transcriptPath && fs.existsSync(target.transcriptPath)) {
      try {
        initialOffset = fs.statSync(target.transcriptPath).size;
      } catch {
        initialOffset = 0;
      }
    }

    const mirroringEnabled = this.isMirroringEnabled();
    const openedAtMs = Date.now();
    const initialDirectLeadPostId = this.store.latestDirectPostId(roomId, lead.name);
    const entry: WatchEntry = {
      bindingMarker,
      roomId,
      agentId: lead.id,
      agentName: lead.name,
      client: target.client,
      appName: target.appName,
      workspaceDir,
      openedAt: new Date(openedAtMs).toISOString(),
      openedAtMs,
      sessionId: target.sessionId,
      transcriptPath: target.transcriptPath,
      byteOffset: initialOffset,
      lineCounter: 0,
      mirrorStatus: !mirroringEnabled
        ? 'idle'
        : target.transcriptPath
          ? 'watching'
          : 'waiting_session',
      mirroredCount: 0,
      lastMirroredAt: null,
      lastError: null,
      promptCopied,
      seenKeys,
      recentFingerprints,
      lastDirectLeadPostIdAtOpen: initialDirectLeadPostId,
      lastDirectLeadPostIdAtUserTurn: initialDirectLeadPostId,
      suppressNextAssistantNoise: false,
      timer: null,
    };

    entry.timer = setInterval(() => {
      try {
        this.syncNow(roomId);
      } catch (err) {
        entry.mirrorStatus = 'error';
        entry.lastError = (err as Error)?.message || 'sync failed';
        this.emitEvent({
          type: 'native-takeover:updated',
          roomId,
          state: toPublicState(entry),
        });
      }
    }, this.pollIntervalMs);

    this.activeByRoom.set(roomId, entry);
    const state = toPublicState(entry);
    this.emitEvent({ type: 'native-takeover:updated', roomId, state });

    return {
      ok: true,
      state,
      launchMethod: launch.launchMethod,
      promptCopied,
      resumedExactSession: launch.resumedExactSession,
    };
  }

  /**
   * Called when an external hook or adapter learns/updates `agent.sessionId`.
   * Immediately attaches the active mirror watcher if this room is currently in external takeover.
   */
  onAgentSessionUpdated(roomId: string, agentId: string, sessionId: string | null): void {
    const sid = sessionId?.trim() || null;
    if (!sid) return;
    const entry = this.activeByRoom.get(roomId);
    if (!entry || entry.agentId !== agentId || entry.sessionId === sid) return;

    const transcriptPath = locateNativeTranscriptPath(entry.client, sid, {
      homeDir: this.homeDir,
      codexHome: this.codexHome,
    });
    entry.sessionId = sid;
    entry.transcriptPath = transcriptPath;
    entry.lineCounter = 0;

    if (transcriptPath && fs.existsSync(transcriptPath)) {
      try {
        const stat = fs.statSync(transcriptPath);
        // If this transcript was created after takeover began, replay from byte 0 so we don't miss
        // the opening prompt; otherwise tail from EOF to avoid duplicating older history.
        const createdFresh =
          Number.isFinite(stat.birthtimeMs) &&
          stat.birthtimeMs > 0 &&
          stat.birthtimeMs >= entry.openedAtMs - 5000;
        entry.byteOffset = createdFresh ? 0 : stat.size;
      } catch {
        entry.byteOffset = 0;
      }
      entry.mirrorStatus = 'watching';
      this.syncNow(roomId);
    } else {
      entry.byteOffset = 0;
      entry.mirrorStatus = 'waiting_session';
    }

    this.emitEvent({
      type: 'native-takeover:updated',
      roomId,
      state: toPublicState(entry),
    });
  }

  /**
   * Synchronously reads any new complete JSONL lines from the watched native transcript,
   * deduplicates against existing turns, inserts into SQLite, and emits `message:created`.
   */
  syncNow(roomId: string): { syncedCount: number; state: NativeLeadTakeoverState | null } {
    if (this.store.isClosed() || this.store.getRoom(roomId)?.status === 'stopped') {
      return { syncedCount: 0, state: null };
    }
    const entry = this.activeByRoom.get(roomId);
    if (!entry) return { syncedCount: 0, state: null };

    let stateChanged = false;

    if (!this.isMirroringEnabled()) {
      if (entry.transcriptPath && fs.existsSync(entry.transcriptPath)) {
        try {
          entry.byteOffset = fs.statSync(entry.transcriptPath).size;
        } catch {
          // ignore stat errors while paused
        }
      }
      if (entry.mirrorStatus !== 'idle') {
        entry.mirrorStatus = 'idle';
        entry.lastError = null;
        stateChanged = true;
      }
      const pausedState = toPublicState(entry);
      if (stateChanged) {
        this.emitEvent({ type: 'native-takeover:updated', roomId, state: pausedState });
      }
      return { syncedCount: 0, state: pausedState };
    }

    if (entry.mirrorStatus === 'idle') {
      // User re-enabled mirroring while takeover was active: resume from current EOF cleanly
      entry.openedAtMs = Date.now();
      entry.suppressNextAssistantNoise = false;
      const latestDirectId = this.store.latestDirectPostId(roomId, entry.agentName);
      entry.lastDirectLeadPostIdAtOpen = latestDirectId;
      entry.lastDirectLeadPostIdAtUserTurn = latestDirectId;
      if (entry.transcriptPath && fs.existsSync(entry.transcriptPath)) {
        try {
          entry.byteOffset = fs.statSync(entry.transcriptPath).size;
        } catch {
          // ignore
        }
        entry.mirrorStatus = 'watching';
      } else {
        entry.mirrorStatus = 'waiting_session';
      }
      stateChanged = true;
    }

    // 1. If we don't have a transcript path yet, try locating by sessionId or discovering a fresh one
    if (!entry.transcriptPath) {
      if (entry.sessionId) {
        const found = locateNativeTranscriptPath(entry.client, entry.sessionId, {
          homeDir: this.homeDir,
          codexHome: this.codexHome,
        });
        if (found) {
          entry.transcriptPath = found;
          try {
            const stat = fs.statSync(found);
            const createdFresh =
              Number.isFinite(stat.birthtimeMs) &&
              stat.birthtimeMs > 0 &&
              stat.birthtimeMs >= entry.openedAtMs - 5000;
            entry.byteOffset = createdFresh ? 0 : stat.size;
          } catch {
            entry.byteOffset = 0;
          }
          entry.mirrorStatus = 'watching';
          stateChanged = true;
        }
      } else {
        const discovered = discoverNewNativeSession({
          client: entry.client,
          workspaceDir: entry.workspaceDir,
          roomId: entry.roomId,
          openedAtMs: entry.openedAtMs,
          excludedSessionIds: this.collectExcludedSessionIds(roomId),
          bindingMarker: entry.bindingMarker,
          homeDir: this.homeDir,
          codexHome: this.codexHome,
        });
        if (discovered) {
          entry.sessionId = discovered.sessionId;
          entry.transcriptPath = discovered.transcriptPath;
          entry.byteOffset = 0;
          entry.mirrorStatus = 'watching';
          stateChanged = true;

          const currentLead = this.store.getAgent(entry.agentId);
          if (currentLead && !currentLead.sessionId) {
            this.store.updateAgent(currentLead.id, { sessionId: discovered.sessionId });
            this.emitEvent({
              type: 'agents:updated',
              roomId,
              agents: this.store.listAgents(roomId),
            });
          }
        }
      }
    }

    if (!entry.transcriptPath || !entry.sessionId) {
      if (stateChanged) {
        this.emitEvent({
          type: 'native-takeover:updated',
          roomId,
          state: toPublicState(entry),
        });
      }
      return { syncedCount: 0, state: toPublicState(entry) };
    }

    // 2. Read complete incremental JSONL lines by byte offset
    const { lines, nextByteOffset, reset } = readIncrementalJsonlLines(
      entry.transcriptPath,
      entry.byteOffset
    );
    if (reset) {
      entry.changes = undefined;
      entry.lineCounter = 0;
    }
    entry.byteOffset = nextByteOffset;

    let syncedCount = 0;
    let lastInsertedId: number | null = null;
    if (!lines.length) {
      if (entry.mirrorStatus !== 'watching') {
        entry.mirrorStatus = 'watching';
        entry.lastError = null;
        stateChanged = true;
      }
      const state = toPublicState(entry);
      if (stateChanged) this.emitEvent({ type: 'native-takeover:updated', roomId, state });
      return { syncedCount: 0, state };
    }
    let latestRoomMsgMs = Date.parse(this.store.latestMessageTime(roomId) ?? '');
    const latestDirectLeadPostId = this.store.latestDirectPostId(roomId, entry.agentName);
    let usageRecorded = false;
    for (const line of lines) {
      entry.lineCounter += 1;
      const usageEvent = parseNativeTranscriptUsageEvent(
        entry.client,
        entry.sessionId,
        line,
        entry.lineCounter
      );
      if (usageEvent && !entry.seenKeys.has(usageEvent.key)) {
        const uMs = Date.parse(usageEvent.createdAt);
        if (
          !usageEvent.hasExplicitTimestamp ||
          !Number.isFinite(uMs) ||
          uMs >= entry.openedAtMs - 5_000
        ) {
          this.rememberSeenKey(entry, usageEvent.key);
          const leadAgent = this.store.getAgent(entry.agentId);
          const modelName = usageEvent.model || leadAgent?.model || '';
          const assigned = this.store.listTasks(roomId).filter(task => task.assignedAgentId === entry.agentId &&
            (task.status === 'in_progress' || task.status === 'review'));
          const matching = leadAgent?.activeWorktreeId ? assigned.filter(t => t.worktreeId === leadAgent.activeWorktreeId) : [];
          const activeLeadTaskId = matching.length === 1 ? matching[0].id : assigned.length === 1 ? assigned[0].id : null;
          this.store.recordUsage({
            roomId,
            taskId: activeLeadTaskId,
            agentId: entry.agentId,
            agentName: entry.agentName,
            provider: leadAgent?.provider ?? 'mcp_external',
            model: modelName,
            ...usageEvent.usage,
            costUsd: estimateUsageCostUsd(modelName, usageEvent.usage),
            source: 'transcript_mirror',
            createdAt: usageEvent.createdAt,
          });
          usageRecorded = true;
        } else {
          this.rememberSeenKey(entry, usageEvent.key);
        }
      }

      const parsed = parseNativeTranscriptLine(
        entry.client,
        entry.sessionId,
        line,
        entry.lineCounter
      );
      if (!parsed) {
        if (entry.workspaceDir && !entry.suppressNextAssistantNoise) {
          if (entry.client === 'codex' && line.includes('patch_apply_end')) {
            entry.changes ??= new TurnChanges(entry.workspaceDir, entry.agentId);
            entry.changes.transcript([line], entry.openedAtMs);
          } else if (entry.client === 'claude' && (line.includes('tool_use') || line.includes('tool_result'))) {
            entry.changes ??= new TurnChanges(entry.workspaceDir, entry.agentId);
            entry.changes.cli(line);
          }
        }
        const noiseUser = inspectFilteredNoiseUserLine(entry.client, line);
        if (noiseUser?.isNoiseUser) {
          const noiseMs = Date.parse(noiseUser.createdAt);
          if (
            !noiseUser.hasExplicitTimestamp ||
            !Number.isFinite(noiseMs) ||
            noiseMs >= entry.openedAtMs - 5_000
          ) {
            entry.suppressNextAssistantNoise = true;
          }
        }
        continue;
      }
      if (entry.seenKeys.has(parsed.key)) continue;

      const parsedMs = Date.parse(parsed.createdAt);
      // Never backfill historical turns created before takeover started (prevents 1h-old noise & timeline inversion)
      if (parsed.hasExplicitTimestamp && Number.isFinite(parsedMs) && parsedMs < entry.openedAtMs - 5_000) {
        this.rememberSeenKey(entry, parsed.key);
        continue;
      }

      const edits = parsed.role === 'assistant' && !line.includes('"commentary"') ? entry.changes?.finish() : undefined;
      if (parsed.role === 'user' || edits) entry.changes = undefined;
      if (parsed.role === 'user') {
        entry.suppressNextAssistantNoise = false;
        entry.lastDirectLeadPostIdAtUserTurn = latestDirectLeadPostId;
      } else {
        // Suppress local status ack immediately following a filtered Ukihashi join/wait glue prompt
        if (entry.suppressNextAssistantNoise) {
          entry.suppressNextAssistantNoise = false;
          this.rememberSeenKey(entry, parsed.key);
          continue;
        }
        // If Lead already posted directly into this room via CLI/MCP during the current turn
        // (with no newer direct native user message since), suppress the duplicate local confirmation.
        const directPostFloorId = Math.max(
          entry.lastDirectLeadPostIdAtOpen,
          entry.lastDirectLeadPostIdAtUserTurn
        );
        if (latestDirectLeadPostId > directPostFloorId) {
          this.rememberSeenKey(entry, parsed.key);
          continue;
        }
      }

      const fp = makeRoleFingerprint(parsed.role, parsed.body);
      if (entry.recentFingerprints.includes(fp)) {
        this.rememberSeenKey(entry, parsed.key);
        continue;
      }

      this.rememberSeenKey(entry, parsed.key);
      this.pushFingerprint(entry, fp);

      // Keep timeline createdAt monotonic with auto-incrementing message id
      let safeCreatedAt = parsed.createdAt;
      if (Number.isFinite(latestRoomMsgMs) && (!Number.isFinite(parsedMs) || parsedMs < latestRoomMsgMs)) {
        safeCreatedAt = new Date(latestRoomMsgMs).toISOString();
      } else if (Number.isFinite(parsedMs)) {
        latestRoomMsgMs = parsedMs;
      }

      const created: Message = this.store.createMessage({
        roomId,
        author: parsed.role === 'user' ? '用户' : entry.agentName,
        authorType: parsed.role === 'user' ? 'user' : 'agent',
        body: parsed.body,
        createdAt: safeCreatedAt,
        metadata: {
          mirroredFromNative: true,
          nativeClient: entry.client,
          nativeAppName: entry.appName,
          nativeSessionId: entry.sessionId,
          nativeEventKey: parsed.key,
          roomMode: 'coordinator',
          asLead: parsed.role === 'assistant',
          leadAgentId: entry.agentId,
          leadAgentNameAtSend: entry.agentName,
          ...(parsed.model ? { modelActual: parsed.model } : {}),
        },
      }, edits);

      const createdMs = Date.parse(created.createdAt);
      if (Number.isFinite(createdMs)) {
        latestRoomMsgMs = Number.isFinite(latestRoomMsgMs) ? Math.max(latestRoomMsgMs, createdMs) : createdMs;
      }

      lastInsertedId = created.id;
      syncedCount += 1;
      entry.mirroredCount += 1;
      entry.lastMirroredAt = new Date().toISOString();
      stateChanged = true;

      this.emitEvent({ type: 'message:created', roomId, message: created });
    }

    if (lastInsertedId !== null) {
      const lead = this.store.getAgent(entry.agentId);
      if (lead && lead.lastReadMessageId < lastInsertedId) {
        // Never jump Lead's read cursor past unread room messages from other members or system gates
        const unseenBeforeMirrored = this.store
          .listMessages(roomId, lead.lastReadMessageId)
          .some(
            (m) =>
              m.id < lastInsertedId! &&
              m.metadata?.mirroredFromNative !== true &&
              !(m.authorType === 'agent' && m.author.toLowerCase() === lead.name.toLowerCase())
          );
        if (!unseenBeforeMirrored) {
          this.store.updateAgent(lead.id, { lastReadMessageId: lastInsertedId });
        }
      }
    }

    if (usageRecorded) {
      this.emitEvent({
        type: 'usage:updated',
        roomId,
        usage: this.store.getRoomUsageSummary(roomId),
      });
    }

    if (entry.mirrorStatus !== 'watching') {
      entry.mirrorStatus = 'watching';
      entry.lastError = null;
      stateChanged = true;
    }

    const state = toPublicState(entry);
    if (stateChanged) {
      this.emitEvent({ type: 'native-takeover:updated', roomId, state });
    }
    return { syncedCount, state };
  }

  releaseNativeLead(roomId: string): { ok: boolean; syncedCount: number } {
    const entry = this.activeByRoom.get(roomId);
    if (!entry) return { ok: true, syncedCount: 0 };

    let syncedCount = 0;
    try {
      syncedCount = this.syncNow(roomId).syncedCount;
    } catch {
      // ignore flush error on release
    }

    if (entry.timer) {
      clearInterval(entry.timer);
      entry.timer = null;
    }
    this.activeByRoom.delete(roomId);
    this.emitEvent({ type: 'native-takeover:updated', roomId, state: null });
    return { ok: true, syncedCount };
  }

  clearRoom(roomId: string): void {
    const entry = this.activeByRoom.get(roomId);
    if (!entry) return;
    if (entry.timer) {
      clearInterval(entry.timer);
      entry.timer = null;
    }
    this.activeByRoom.delete(roomId);
  }

  dispose(): void {
    for (const entry of this.activeByRoom.values()) {
      if (entry.timer) {
        clearInterval(entry.timer);
        entry.timer = null;
      }
    }
    this.activeByRoom.clear();
  }
}
