import { getAgentComplianceNotice } from '../../shared/agent-catalog';
import { translateFrom, type ResolvedLocale } from '../../shared/i18n';
import { getApiProviderCredential, MODEL_API_CATALOG } from '../../shared/providers';
import type {
  AgentProvider,
  AppSettings,
  CollaborationMode,
  CreateRoomAgentInput,
  DiscoveredAgent,
  PeerStrategy,
} from '../../shared/types';
import { creationMessages } from '../i18n/messages/creation';

export type WizardConnectionKind = 'managed' | 'mcp';

export interface WizardAgentOption {
  key: string;
  catalogId: string;
  name: string;
  aliases: string[];
  color: string;
  installed: boolean;
  appInstalled: boolean;
  appPath?: string | null;
  /** True when either a runnable CLI/ACP binary or a desktop app was detected on this machine (or user-added custom) */
  detected: boolean;
  canManage: boolean;
  managedProvider: Exclude<AgentProvider, 'mcp_external' | 'mock'> | null;
  managedLabel: string;
  command: string;
  args: string[];
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  defaultConnection: WizardConnectionKind;
  notice?: string;
  isCustom?: boolean;
}

export interface CoordinatorDraftOptions {
  leadKey: string | null;
  workerKeys: string[];
  soloLead: boolean;
  /** When 'auto', Lead starts solo (unless user explicitly keeps pre-selected workers) and may recruit local agents on demand. */
  workerMode?: 'manual' | 'auto';
  connectionByKey: Record<string, WizardConnectionKind>;
}

export interface PeerDraftOptions {
  memberKeys: string[];
  connectionByKey: Record<string, WizardConnectionKind>;
}

const FALLBACK_CANDIDATES: WizardAgentOption[] = [
  {
    key: 'antigravity',
    catalogId: 'antigravity',
    name: 'Antigravity',
    aliases: ['agy', 'antigravity', 'google antigravity'],
    color: '#3b82f6',
    installed: false,
    appInstalled: false,
    detected: false,
    canManage: true,
    managedProvider: 'antigravity_cli',
    managedLabel: 'CLI',
    command: '',
    args: [],
    defaultConnection: 'mcp',
  },
  {
    key: 'claude',
    catalogId: 'claude',
    name: 'Claude',
    aliases: ['claude', 'claude code', 'anthropic'],
    color: '#d97706',
    installed: false,
    appInstalled: false,
    detected: false,
    canManage: true,
    managedProvider: 'claude_cli',
    managedLabel: 'CLI',
    command: '',
    args: [],
    defaultConnection: 'mcp',
  },
  {
    key: 'codex',
    catalogId: 'codex',
    name: 'Codex',
    aliases: ['codex', 'openai', 'openai codex'],
    color: '#10b981',
    installed: false,
    appInstalled: false,
    detected: false,
    canManage: true,
    managedProvider: 'codex_app_server',
    managedLabel: 'App Server',
    command: '',
    args: [],
    defaultConnection: 'mcp',
  },
];

const FEATURED_ORDER = [
  'antigravity',
  'claude',
  'codex',
  'deepseek',
  'qoder',
  'cursor',
  'codebuddy',
];
const CUSTOM_PALETTE = ['#6366f1', '#10b981', '#d97706', '#ec4899', '#06b6d4', '#8b5cf6'];

export function shortCatalogAgentName(entry: Pick<DiscoveredAgent, 'id' | 'name'>): string {
  if (entry.id === 'antigravity') return 'Antigravity';
  if (entry.id === 'claude') return 'Claude';
  if (entry.id === 'codex') return 'Codex';
  return entry.name.replace(/^(OpenAI|Google|Anthropic)\s+/i, '').trim() || entry.name;
}

export function matchesWizardOptionQuery(option: WizardAgentOption, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (option.name.toLowerCase().includes(q)) return true;
  if (option.catalogId.toLowerCase().includes(q)) return true;
  return option.aliases.some((alias) => alias.toLowerCase().includes(q));
}

/**
 * Normalize discovered local CLIs and desktop apps into wizard options, prioritizing:
 * 1. Core trio (Antigravity, Claude, Codex) always reachable at top
 * 2. Other detected providers (runnable CLI first, then detected desktop apps)
 * 3. Remaining catalog providers after
 */
export function buildWizardAgentOptions(
  discoveredAgents: DiscoveredAgent[],
  locale: ResolvedLocale = 'zh-CN',
  appSettings?: AppSettings | null
): WizardAgentOption[] {
  if (!discoveredAgents || discoveredAgents.length === 0) {
    return FALLBACK_CANDIDATES.map((item) => ({
      ...item,
      aliases: [...item.aliases],
      args: [...item.args],
    }));
  }

  const prefs = appSettings?.providerPreferences ?? {};

  const mapped: WizardAgentOption[] = discoveredAgents.map((entry) => {
    const baseCliProvider = entry.capabilities.cliProvider ?? null;
    const pref = prefs[entry.id];
    const cliProvider =
      entry.id === 'codex' && pref === 'cli'
        ? 'codex_cli'
        : baseCliProvider;
    const isAcp = cliProvider === 'acp_cli';
    const isAppServer = cliProvider === 'codex_app_server';
    const canManage = Boolean(cliProvider && (isAcp ? entry.acpAvailable || entry.installed : entry.installed));
    const appInstalled = Boolean(entry.appInstalled);
    const detected = Boolean(entry.installed || appInstalled);
    // Antigravity recommends external desktop window when reusing an open window (compliance caution),
    // while official installed CLI harnesses default to managed execution unless user pinned a preference.
    let defaultConnection: WizardConnectionKind =
      canManage && entry.compliance.level !== 'caution' ? 'managed' : 'mcp';
    if (pref === 'mcp_window') {
      defaultConnection = 'mcp';
    } else if ((pref === 'app_server' || pref === 'acp' || pref === 'cli') && canManage) {
      defaultConnection = 'managed';
    }

    const managedLabel = isAppServer
      ? 'App Server'
      : isAcp
        ? 'ACP'
        : cliProvider === 'codex_cli'
          ? 'CLI exec'
          : cliProvider === 'deepseek_cli'
            ? 'Headless CLI'
            : 'CLI';

    return {
      key: entry.id,
      catalogId: entry.id,
      name: shortCatalogAgentName(entry),
      aliases: Array.isArray(entry.aliases) ? [...entry.aliases] : [],
      color: entry.color || '#6366f1',
      installed: entry.installed,
      appInstalled,
      appPath: entry.appPath ?? null,
      detected,
      canManage,
      managedProvider: cliProvider,
      managedLabel,
      command: isAcp
        ? (entry.acpBinaryPath || entry.capabilities.acpCommand || '')
        : (entry.binaryPath || ''),
      args: isAcp ? [...(entry.capabilities.acpArgs ?? [])] : [],
      defaultConnection,
      notice: getAgentComplianceNotice(entry.id, locale, entry.compliance.notice),
    };
  });

  // Include configured Model API providers from Settings as ready options
  if (appSettings) {
    for (const preset of MODEL_API_CATALOG) {
      const cred = getApiProviderCredential(preset, appSettings);
      const configured =
        Boolean(cred.apiKey.trim()) ||
        (preset.requiresKey === false && Boolean(appSettings.apiProviders?.[preset.id]));
      if (!configured) continue;
      mapped.push({
        key: preset.id,
        catalogId: preset.id,
        name: preset.shortName,
        aliases: [...preset.aliases],
        color: preset.color,
        installed: true,
        appInstalled: false,
        detected: true,
        canManage: true,
        managedProvider: preset.derivedProvider,
        managedLabel: 'API',
        command: '',
        args: [],
        model: cred.model,
        apiKey: cred.apiKey,
        baseUrl: cred.baseUrl,
        defaultConnection: 'managed',
      });
    }
  }

  // Include user-saved custom Providers from Settings as detected options
  for (const cp of appSettings?.customProviders ?? []) {
    const managedProvider: Exclude<AgentProvider, 'mcp_external' | 'mock'> | null =
      cp.type === 'acp'
        ? 'acp_cli'
        : cp.type === 'cli'
          ? 'custom_cli'
          : cp.type === 'openai_api'
            ? 'openai_api'
            : null;
    const canManage = managedProvider !== null;
    mapped.push({
      key: cp.id,
      catalogId: cp.id,
      name: cp.name,
      aliases: [cp.name.toLowerCase(), cp.command?.toLowerCase() ?? ''].filter(Boolean),
      color: cp.color || '#6366f1',
      installed: canManage,
      appInstalled: !canManage,
      detected: true,
      canManage,
      managedProvider,
      managedLabel:
        cp.type === 'acp'
          ? 'ACP'
          : cp.type === 'openai_api'
            ? 'API'
            : cp.type === 'cli'
              ? 'CLI'
              : 'Direct',
      command: cp.command ?? '',
      args: cp.args ? [...cp.args] : [],
      model: cp.model,
      apiKey: cp.apiKey,
      baseUrl: cp.baseUrl,
      defaultConnection: canManage ? 'managed' : 'mcp',
      isCustom: true,
    });
  }

  // Ensure the trio shown in the comic is always reachable even on partial discovery arrays
  const existingKeys = new Set(mapped.map((m) => m.key));
  for (const fallback of FALLBACK_CANDIDATES) {
    if (!existingKeys.has(fallback.key)) {
      mapped.push({
        ...fallback,
        aliases: [...fallback.aliases],
        args: [...fallback.args],
      });
    }
  }

  return mapped.sort((a, b) => {
    const aFeatured = FEATURED_ORDER.indexOf(a.catalogId);
    const bFeatured = FEATURED_ORDER.indexOf(b.catalogId);
    const aTrio = aFeatured >= 0 && aFeatured < 3;
    const bTrio = bFeatured >= 0 && bFeatured < 3;
    if (aTrio && bTrio) return aFeatured - bFeatured;
    if (aTrio) return -1;
    if (bTrio) return 1;
    if (a.detected !== b.detected) return a.detected ? -1 : 1;
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    if (aFeatured >= 0 && bFeatured >= 0) return aFeatured - bFeatured;
    if (aFeatured >= 0) return -1;
    if (bFeatured >= 0) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function createCustomWizardOption(name: string, index: number): WizardAgentOption {
  const trimmed = name.trim();
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return {
    key: `custom:${slug || 'agent'}:${index}`,
    catalogId: slug || trimmed.toLowerCase(),
    name: trimmed,
    aliases: [],
    color: CUSTOM_PALETTE[index % CUSTOM_PALETTE.length],
    installed: false,
    appInstalled: false,
    detected: true,
    canManage: false,
    managedProvider: null,
    managedLabel: 'Direct',
    command: '',
    args: [],
    defaultConnection: 'mcp',
    isCustom: true,
  };
}

export function pickDefaultLeadKey(options: WizardAgentOption[]): string | null {
  const agy = options.find((o) => o.catalogId === 'antigravity' && o.detected);
  if (agy) return agy.key;
  const anyAgy = options.find((o) => o.catalogId === 'antigravity');
  const installed = options.find((o) => o.installed);
  if (anyAgy && !installed) return anyAgy.key;
  return anyAgy?.key ?? installed?.key ?? options.find((o) => o.detected)?.key ?? options[0]?.key ?? null;
}

export function pickDefaultWorkerKeys(
  options: WizardAgentOption[],
  leadKey: string | null
): string[] {
  const others = options.filter((o) => o.key !== leadKey);
  const detectedOthers = others.filter((o) => o.installed || o.appInstalled);
  if (detectedOthers.length > 0) {
    return detectedOthers.slice(0, 2).map((o) => o.key);
  }
  const preferred = ['claude', 'codex']
    .map((id) => others.find((o) => o.catalogId === id))
    .filter((o): o is WizardAgentOption => Boolean(o));
  if (preferred.length > 0) return preferred.map((o) => o.key);
  return others.slice(0, 1).map((o) => o.key);
}

export function pickDefaultPeerKeys(options: WizardAgentOption[]): string[] {
  const detected = options.filter((o) => o.installed || o.appInstalled);
  if (detected.length >= 2) {
    return detected.slice(0, 2).map((o) => o.key);
  }
  const preferred = ['antigravity', 'codex', 'claude']
    .map((id) => options.find((o) => o.catalogId === id))
    .filter((o): o is WizardAgentOption => Boolean(o));
  const merged: string[] = [];
  for (const item of [...detected, ...preferred, ...options]) {
    if (!merged.includes(item.key)) merged.push(item.key);
    if (merged.length >= 2) break;
  }
  return merged;
}

function toAgentInput(
  option: WizardAgentOption,
  role: 'lead' | 'worker' | 'peer',
  connectionByKey: Record<string, WizardConnectionKind>
): CreateRoomAgentInput {
  const conn = connectionByKey[option.key] ?? option.defaultConnection;
  const useManaged = conn === 'managed' && option.canManage && option.managedProvider !== null;
  return {
    name: option.name,
    role,
    provider: useManaged ? option.managedProvider! : 'mcp_external',
    command: useManaged ? option.command : '',
    args: useManaged ? [...option.args] : [],
    color: option.color,
    ...(useManaged && option.model ? { model: option.model } : {}),
    ...(useManaged && option.apiKey ? { apiKey: option.apiKey } : {}),
    ...(useManaged && option.baseUrl ? { baseUrl: option.baseUrl } : {}),
  };
}

/**
 * Convert wizard selections into clean CreateRoomAgentInput[] payload.
 * Never injects opinionated role system prompts so every peer/agent stays flexible.
 */
export function buildCreateRoomAgentsPayload(
  mode: CollaborationMode,
  options: WizardAgentOption[],
  coordinator: CoordinatorDraftOptions,
  peer: PeerDraftOptions
): CreateRoomAgentInput[] {
  const byKey = new Map(options.map((o) => [o.key, o]));

  if (mode === 'coordinator') {
    const out: CreateRoomAgentInput[] = [];
    const lead = coordinator.leadKey ? byKey.get(coordinator.leadKey) : undefined;
    if (lead) {
      out.push(toAgentInput(lead, 'lead', coordinator.connectionByKey));
    }
    if (!coordinator.soloLead && coordinator.workerMode !== 'auto') {
      for (const wk of coordinator.workerKeys) {
        if (wk === coordinator.leadKey) continue;
        const worker = byKey.get(wk);
        if (worker) {
          out.push(toAgentInput(worker, 'worker', coordinator.connectionByKey));
        }
      }
    }
    return out;
  }

  const out: CreateRoomAgentInput[] = [];
  const seen = new Set<string>();
  for (const mk of peer.memberKeys) {
    if (seen.has(mk)) continue;
    const member = byKey.get(mk);
    if (member) {
      seen.add(mk);
      out.push(toAgentInput(member, 'peer', peer.connectionByKey));
    }
  }
  return out;
}

export function getPeerStrategyMeta(locale: ResolvedLocale = 'zh-CN'): ReadonlyArray<{
  id: PeerStrategy;
  label: string;
  hint: string;
}> {
  return [
    {
      id: 'mention',
      label: translateFrom(creationMessages, locale, 'peerStrategy.mention.label'),
      hint: translateFrom(creationMessages, locale, 'peerStrategy.mention.hint'),
    },
    {
      id: 'round_robin',
      label: translateFrom(creationMessages, locale, 'peerStrategy.roundRobin.label'),
      hint: translateFrom(creationMessages, locale, 'peerStrategy.roundRobin.hint'),
    },
    {
      id: 'broadcast',
      label: translateFrom(creationMessages, locale, 'peerStrategy.broadcast.label'),
      hint: translateFrom(creationMessages, locale, 'peerStrategy.broadcast.hint'),
    },
  ];
}

export function getTurnBudgetPresets(locale: ResolvedLocale = 'zh-CN'): ReadonlyArray<{
  value: number;
  label: string;
}> {
  return [
    { value: 6, label: translateFrom(creationMessages, locale, 'turnBudget.turns', { count: 6 }) },
    { value: 12, label: translateFrom(creationMessages, locale, 'turnBudget.turns', { count: 12 }) },
    { value: 16, label: translateFrom(creationMessages, locale, 'turnBudget.turns', { count: 16 }) },
    { value: 0, label: translateFrom(creationMessages, locale, 'turnBudget.unlimited') },
  ];
}

export const PEER_STRATEGY_META: ReadonlyArray<{
  id: PeerStrategy;
  label: string;
  hint: string;
}> = getPeerStrategyMeta('zh-CN');

export const TURN_BUDGET_PRESETS: ReadonlyArray<{
  value: number;
  label: string;
}> = getTurnBudgetPresets('zh-CN');
