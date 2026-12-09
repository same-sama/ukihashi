import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { HookClientStatus, McpClientConfigStatus } from '../../shared/types';
import { isStopHookDeliveryAllowed } from './hook-queue';

export interface HookClientSpec {
  id: string;
  label: string;
  getConfigPath: (homeDir: string) => string;
  /** 'antigravity_bundle' writes under top-level `ukihashi-status` key; 'hooks_map' writes under top-level `hooks` key. */
  format: 'antigravity_bundle' | 'hooks_map';
  events: Array<{
    name: string;
    usesToolMatcher: boolean;
  }>;
}

const UKIHASHI_HOOK_MARKER = 'ukihashi-hook.cjs';
const ANTIGRAVITY_BUNDLE_KEY = 'ukihashi-status';

/**
 * Extensible registry of native agent / IDE hook integrations.
 * Adding a new agent client (e.g. OpenCode, Kimi, Qwen, Gemini CLI) only requires adding one entry here.
 */
export const HOOK_CLIENT_REGISTRY: readonly HookClientSpec[] = [
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    getConfigPath: (home) => path.join(home, '.gemini', 'config', 'hooks.json'),
    format: 'antigravity_bundle',
    events: [
      { name: 'PreInvocation', usesToolMatcher: false },
      { name: 'PostInvocation', usesToolMatcher: false },
      { name: 'PreToolUse', usesToolMatcher: true },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'claude',
    label: 'Claude Code',
    getConfigPath: (home) => path.join(home, '.claude', 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PreToolUse', usesToolMatcher: true },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'PermissionRequest', usesToolMatcher: true },
      { name: 'Notification', usesToolMatcher: false },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'codex',
    label: 'OpenAI Codex',
    getConfigPath: (home) => path.join(home, '.codex', 'hooks.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PreToolUse', usesToolMatcher: true },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    getConfigPath: (home) => path.join(home, '.cursor', 'hooks.json'),
    format: 'hooks_map',
    events: [
      { name: 'beforeShellExecution', usesToolMatcher: false },
      { name: 'afterShellExecution', usesToolMatcher: false },
      { name: 'stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'codebuddy',
    label: 'CodeBuddy',
    getConfigPath: (home) =>
      path.join(process.env.CODEBUDDY_CONFIG_DIR?.trim() || path.join(home, '.codebuddy'), 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PreToolUse', usesToolMatcher: true },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'workbuddy',
    label: 'WorkBuddy',
    getConfigPath: (home) => path.join(home, '.workbuddy', 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PreToolUse', usesToolMatcher: true },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'qoder',
    label: 'Qoder',
    getConfigPath: (home) =>
      path.join(process.env.QODER_CONFIG_DIR?.trim() || path.join(home, '.qoder'), 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'qoder-cn',
    label: 'Qoder CN',
    getConfigPath: (home) =>
      path.join(process.env.QODERCN_CONFIG_DIR?.trim() || path.join(home, '.qoder-cn'), 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'trae',
    label: 'TRAE',
    getConfigPath: (home) => path.join(home, '.trae', 'hooks.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'trae-cn',
    label: 'TRAE CN',
    getConfigPath: (home) => path.join(home, '.trae-cn', 'hooks.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'qwen',
    label: 'Qwen Code',
    getConfigPath: (home) =>
      path.join(process.env.QWEN_HOME?.trim() || path.join(home, '.qwen'), 'settings.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'devin',
    label: 'Devin CLI',
    getConfigPath: (home) => path.join(home, '.config', 'devin', 'config.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
  {
    id: 'droid',
    label: 'Factory Droid',
    getConfigPath: (home) => path.join(home, '.factory', 'hooks.json'),
    format: 'hooks_map',
    events: [
      { name: 'UserPromptSubmit', usesToolMatcher: false },
      { name: 'PostToolUse', usesToolMatcher: true },
      { name: 'Stop', usesToolMatcher: false },
    ],
  },
];

export function getStableHookScriptPath(homeDir = os.homedir()): string {
  return path.join(homeDir, '.ukihashi', 'ukihashi-hook.cjs');
}

function writeFileAtomic(targetPath: string, data: Buffer | string, mode?: number): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data, mode !== undefined ? { mode } : undefined);
  if (mode !== undefined) {
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // ignore chmod errors
    }
  }
  fs.renameSync(tmpPath, targetPath);
}

export function syncStableHookProbe(
  sourceScriptPath: string,
  homeDir = os.homedir()
): string {
  const targetPath = getStableHookScriptPath(homeDir);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  if (fs.existsSync(sourceScriptPath)) {
    const srcBuf = fs.readFileSync(sourceScriptPath);
    let needsCopy = true;
    if (fs.existsSync(targetPath)) {
      try {
        if (fs.readFileSync(targetPath).equals(srcBuf)) needsCopy = false;
      } catch {
        needsCopy = true;
      }
    }
    if (needsCopy) {
      writeFileAtomic(targetPath, srcBuf, 0o755);
    }
  }
  return targetPath;
}

const STOP_HOOK_WAIT_SEC = 240;
const STOP_HOOK_TIMEOUT_SEC = 270;

function isStopEventName(eventName: string): boolean {
  return eventName.trim().toLowerCase() === 'stop';
}

function buildHookCommand(scriptPath: string, clientId: string, eventName: string): string {
  const waitSuffix =
    isStopEventName(eventName) && isStopHookDeliveryAllowed(clientId)
      ? ` --wait-sec ${STOP_HOOK_WAIT_SEC}`
      : '';
  return `node ${JSON.stringify(scriptPath)} --source ${clientId} --event ${eventName}${waitSuffix}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function entryHasUkihashiCommand(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  if (typeof entry.command === 'string' && entry.command.includes(UKIHASHI_HOOK_MARKER)) {
    return true;
  }
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some(
      (h) => isRecord(h) && typeof h.command === 'string' && h.command.includes(UKIHASHI_HOOK_MARKER)
    );
  }
  return false;
}

function entryMatchesExactCommand(entry: unknown, expectedCmd: string): boolean {
  if (!isRecord(entry)) return false;
  if (entry.command === expectedCmd) return true;
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some((h) => isRecord(h) && h.command === expectedCmd);
  }
  return false;
}

function buildEventEntry(
  usesToolMatcher: boolean,
  command: string,
  timeoutSec = 5
): Record<string, unknown> {
  if (usesToolMatcher) {
    return {
      matcher: '*',
      hooks: [{ type: 'command', command, timeout: timeoutSec }],
    };
  }
  return {
    type: 'command',
    command,
    timeout: timeoutSec,
  };
}

function readJsonObject(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readJsonObjectStrict(
  filePath: string
):
  | { ok: true; existed: boolean; root: Record<string, unknown> }
  | { ok: false; error: string } {
  if (!fs.existsSync(filePath)) {
    return { ok: true, existed: false, root: {} };
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) {
    return { ok: true, existed: true, root: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) {
      return {
        ok: false,
        error: `${filePath} 根节点不是 JSON 对象，请先手动检查。`,
      };
    }
    return { ok: true, existed: true, root: parsed };
  } catch (err) {
    return {
      ok: false,
      error: `解析 ${filePath} 失败（${(err as Error).message}），请先修正 JSON 语法。`,
    };
  }
}

export function inspectHookClientStatus(
  spec: HookClientSpec,
  homeDir = os.homedir()
): HookClientStatus {
  const configPath = spec.getConfigPath(homeDir);
  const scriptPath = getStableHookScriptPath(homeDir);
  const root = readJsonObject(configPath);
  const container =
    spec.format === 'antigravity_bundle'
      ? isRecord(root[ANTIGRAVITY_BUNDLE_KEY])
        ? (root[ANTIGRAVITY_BUNDLE_KEY] as Record<string, unknown>)
        : {}
      : isRecord(root.hooks)
        ? (root.hooks as Record<string, unknown>)
        : {};

  let anyFound = false;
  let allUpToDate = true;

  for (const ev of spec.events) {
    const list = Array.isArray(container[ev.name]) ? (container[ev.name] as unknown[]) : [];
    const expectedCmd = buildHookCommand(scriptPath, spec.id, ev.name);
    const hasManaged = list.some(entryHasUkihashiCommand);
    const hasExact = list.some((e) => entryMatchesExactCommand(e, expectedCmd));
    if (hasManaged) anyFound = true;
    if (!hasExact) allUpToDate = false;
  }

  let status: McpClientConfigStatus = 'missing';
  if (allUpToDate && spec.events.length > 0) {
    status = 'configured';
  } else if (anyFound) {
    status = 'outdated';
  }

  return {
    id: spec.id,
    label: spec.label,
    configPath,
    status,
    events: spec.events.map((e) => e.name),
  };
}

export function inspectAllHookClients(homeDir = os.homedir()): HookClientStatus[] {
  return HOOK_CLIENT_REGISTRY.map((spec) => inspectHookClientStatus(spec, homeDir));
}

export function installHookClient(
  clientId: string,
  homeDir = os.homedir(),
  options?: { skipBackup?: boolean }
): { ok: boolean; message: string; status: HookClientStatus } {
  const spec = HOOK_CLIENT_REGISTRY.find((c) => c.id === clientId);
  if (!spec) {
    throw new Error(`未支持的 Hook 客户端: ${clientId}`);
  }
  const configPath = spec.getConfigPath(homeDir);
  const scriptPath = getStableHookScriptPath(homeDir);

  const loaded = readJsonObjectStrict(configPath);
  if (!loaded.ok) {
    return {
      ok: false,
      message: loaded.error,
      status: inspectHookClientStatus(spec, homeDir),
    };
  }

  const root = loaded.root;
  const containerKey = spec.format === 'antigravity_bundle' ? ANTIGRAVITY_BUNDLE_KEY : 'hooks';
  const existingContainer = isRecord(root[containerKey])
    ? { ...(root[containerKey] as Record<string, unknown>) }
    : {};

  for (const ev of spec.events) {
    const prev = Array.isArray(existingContainer[ev.name])
      ? (existingContainer[ev.name] as unknown[])
      : [];
    const preserved = prev.filter((item) => !entryHasUkihashiCommand(item));
    const cmd = buildHookCommand(scriptPath, spec.id, ev.name);
    const useMatcher =
      spec.format === 'hooks_map' ? true : ev.usesToolMatcher;
    const timeoutSec =
      isStopEventName(ev.name) && isStopHookDeliveryAllowed(spec.id)
        ? STOP_HOOK_TIMEOUT_SEC
        : 5;
    preserved.push(buildEventEntry(useMatcher, cmd, timeoutSec));
    existingContainer[ev.name] = preserved;
  }

  const nextRoot = { ...root, [containerKey]: existingContainer };
  if (loaded.existed && !options?.skipBackup) {
    fs.copyFileSync(configPath, `${configPath}.bak`);
  }
  writeFileAtomic(configPath, `${JSON.stringify(nextRoot, null, 2)}\n`);
  const status = inspectHookClientStatus(spec, homeDir);
  return {
    ok: true,
    message: `已为 ${spec.label} 启用状态探针 Hook`,
    status,
  };
}

export function uninstallHookClient(
  clientId: string,
  homeDir = os.homedir(),
  options?: { skipBackup?: boolean }
): { ok: boolean; message: string; status: HookClientStatus } {
  const spec = HOOK_CLIENT_REGISTRY.find((c) => c.id === clientId);
  if (!spec) {
    throw new Error(`未支持的 Hook 客户端: ${clientId}`);
  }
  const configPath = spec.getConfigPath(homeDir);
  if (fs.existsSync(configPath)) {
    const loaded = readJsonObjectStrict(configPath);
    if (!loaded.ok) {
      return {
        ok: false,
        message: loaded.error,
        status: inspectHookClientStatus(spec, homeDir),
      };
    }
    const root = loaded.root;
    const containerKey = spec.format === 'antigravity_bundle' ? ANTIGRAVITY_BUNDLE_KEY : 'hooks';
    if (isRecord(root[containerKey])) {
      const container = { ...(root[containerKey] as Record<string, unknown>) };
      for (const [evName, list] of Object.entries(container)) {
        if (!Array.isArray(list)) continue;
        const cleaned = list.filter((item) => !entryHasUkihashiCommand(item));
        if (cleaned.length === 0) delete container[evName];
        else container[evName] = cleaned;
      }
      if (Object.keys(container).length === 0 && spec.format === 'antigravity_bundle') {
        delete root[containerKey];
      } else {
        root[containerKey] = container;
      }
      if (!options?.skipBackup) {
        fs.copyFileSync(configPath, `${configPath}.bak`);
      }
      writeFileAtomic(configPath, `${JSON.stringify(root, null, 2)}\n`);
    }
  }
  const status = inspectHookClientStatus(spec, homeDir);
  return {
    ok: true,
    message: `已移除 ${spec.label} 的状态探针 Hook`,
    status,
  };
}
