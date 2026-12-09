import type { AgentCapabilities, AgentCompliancePolicy } from './types';

export interface AgentCatalogEntry {
  id: string;
  name: string;
  /** Extra search keywords / short names (e.g. ['dsh', 'deepseek']) */
  aliases?: string[];
  color: string;
  /** Primary CLI binaries to probe on PATH / common install dirs */
  binaries: string[];
  /** Dedicated ACP adapter binaries if different from primary CLI */
  acpBinaries?: string[];
  /** Extra absolute or ~-relative binary paths to probe (e.g. bundled CLI inside macOS .app) */
  extraBinaryPaths?: string[];
  /** macOS .app bundle names under /Applications or ~/Applications */
  macAppNames?: string[];
  /** Home-relative config directories that indicate desktop client installation */
  configDirHints?: string[];
  capabilities: AgentCapabilities;
  compliance: AgentCompliancePolicy;
}

/**
 * Single declarative catalog of supported Agents & CLIs (inspired by Agent HUD's Agent Contract + T3 Code's ACP registry).
 * Adding a new vendor/harness only requires adding one entry here — discovery, Hook probing, ACP launch, and UI read from this table.
 */
export const AGENT_CATALOG: readonly AgentCatalogEntry[] = [
  {
    id: 'codex',
    name: 'OpenAI Codex',
    aliases: ['codex', 'openai', 'openai codex'],
    color: '#10b981',
    binaries: ['codex'],
    acpBinaries: ['codex-acp'],
    macAppNames: ['Codex.app'],
    configDirHints: ['.codex'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'codex',
      stopHookDelivery: true,
      cliProvider: 'codex_app_server',
      acpCommand: 'codex-acp',
      acpArgs: [],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    aliases: ['agy', 'antigravity', 'google antigravity'],
    color: '#3b82f6',
    binaries: ['agy', 'antigravity'],
    extraBinaryPaths: [
      '~/.gemini/antigravity/bin/agy',
      '~/Library/Application Support/Antigravity/bin/agy',
      '/Applications/Antigravity.app/Contents/Resources/app/bin/agy',
    ],
    macAppNames: ['Antigravity.app'],
    configDirHints: ['.gemini/antigravity'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'antigravity',
      // Strictly keep Antigravity on official MCP + passive Hook probe (never touch private language server)
      stopHookDelivery: false,
      cliProvider: 'antigravity_cli',
      acpCommand: 'agy',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'caution',
      notice: '已内置 agy 单实例串行互斥锁规避 1.5.17+ 并发串台；复用已开桌面窗口可直接用本地命令接入',
    },
  },
  {
    id: 'claude',
    name: 'Claude Code',
    aliases: ['claude', 'claude code', 'anthropic'],
    color: '#d97706',
    binaries: ['claude'],
    acpBinaries: ['claude-agent-acp'],
    macAppNames: ['Claude.app'],
    configDirHints: ['.claude'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'claude',
      stopHookDelivery: true,
      cliProvider: 'claude_cli',
      acpCommand: 'claude-agent-acp',
      acpArgs: [],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    aliases: ['codebuddy', 'codebody'],
    color: '#06b6d4',
    binaries: ['codebuddy', 'codebuddy-cn'],
    macAppNames: ['CodeBuddy.app'],
    configDirHints: ['.codebuddy'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'codebuddy',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'codebuddy',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    aliases: ['workbuddy'],
    color: '#0891b2',
    binaries: ['workbuddy'],
    macAppNames: ['WorkBuddy.app'],
    configDirHints: ['.workbuddy'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'workbuddy',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'workbuddy',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'qoder',
    name: 'Qoder',
    aliases: ['qoder', 'qodercli'],
    color: '#14b8a6',
    binaries: ['qodercli', 'qoder'],
    macAppNames: ['Qoder.app'],
    configDirHints: ['.qoder'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'qoder',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'qodercli',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'qoder-cn',
    name: 'Qoder CN',
    aliases: ['qoder-cn', 'qodercn'],
    color: '#0d9488',
    binaries: ['qoder-cn', 'qodercli'],
    macAppNames: ['Qoder CN.app', 'QoderCN.app'],
    configDirHints: ['.qoder-cn'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'qoder-cn',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'qoder-cn',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'cursor',
    name: 'Cursor',
    aliases: ['cursor', 'cursor-agent'],
    color: '#6366f1',
    binaries: ['cursor-agent', 'agent'],
    macAppNames: ['Cursor.app'],
    configDirHints: ['.cursor'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'cursor',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'cursor-agent',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'trae',
    name: 'TRAE',
    aliases: ['trae'],
    color: '#ef4444',
    binaries: ['trae'],
    macAppNames: ['TRAE.app'],
    configDirHints: ['.trae'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'trae',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'trae',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'trae-cn',
    name: 'TRAE CN',
    aliases: ['trae-cn', 'traecn'],
    color: '#dc2626',
    binaries: ['trae-cn'],
    macAppNames: ['TRAE CN.app', 'TRAECN.app'],
    configDirHints: ['.trae-cn'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'trae-cn',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'trae-cn',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    color: '#0ea5e9',
    binaries: ['kimi'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'kimi',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    color: '#7c3aed',
    binaries: ['qwen'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'qwen',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'qwen',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    color: '#8b5cf6',
    binaries: ['opencode'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'opencode',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'gemini_cli',
    name: 'Gemini CLI',
    color: '#2563eb',
    binaries: ['gemini'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'gemini',
      acpArgs: ['--experimental-acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    color: '#4f46e5',
    binaries: ['copilot'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'copilot',
      acpArgs: ['--acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'grok',
    name: 'Grok CLI',
    color: '#52525b',
    binaries: ['grok'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'grok',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Harness',
    aliases: ['dsh', 'deepseek', 'deepseekharness', 'deepseek harness', 'deepseek cli'],
    color: '#1d4ed8',
    binaries: ['dsh'],
    extraBinaryPaths: [
      '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',
    ],
    macAppNames: ['DeepSeek Harness.app'],
    configDirHints: ['.dsh'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'deepseek_cli',
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'devin',
    name: 'Devin CLI',
    color: '#0284c7',
    binaries: ['devin'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'devin',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'devin',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'droid',
    name: 'Factory Droid',
    color: '#ea580c',
    binaries: ['droid'],
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      hookClientId: 'droid',
      stopHookDelivery: true,
      cliProvider: 'acp_cli',
      acpCommand: 'droid',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'goose',
    name: 'Goose',
    color: '#059669',
    binaries: ['goose'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'goose',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'pi',
    name: 'Pi Agent',
    color: '#db2777',
    binaries: ['pi', 'omp'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'pi',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'kilo',
    name: 'Kilo Code',
    color: '#f59e0b',
    binaries: ['kilo', 'kilocode'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'kilo',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'zcode',
    name: 'ZCode',
    color: '#16a34a',
    binaries: ['zcode'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'zcode',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'cline',
    name: 'Cline CLI',
    color: '#65a30d',
    binaries: ['cline'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'cline',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
  {
    id: 'minimax_code',
    name: 'MiniMax Code',
    color: '#e11d48',
    binaries: ['minimax-code', 'mcode'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'minimax-code',
      acpArgs: ['acp'],
    },
    compliance: {
      level: 'official',
    },
  },
];

export function findCatalogEntry(id: string): AgentCatalogEntry | undefined {
  return AGENT_CATALOG.find((entry) => entry.id === id);
}

const COMPLIANCE_NOTICE_BY_ID: Record<
  string,
  Record<'zh-CN' | 'en-US' | 'ja-JP', string>
> = {
  antigravity: {
    'zh-CN':
      '已内置 agy 单实例串行互斥锁规避 1.5.17+ 并发串台；复用已开桌面窗口可直接用本地命令接入',
    'en-US':
      'Built-in agy single-instance mutex prevents 1.5.17+ cross-talk; reuse an open desktop window via local CLI command.',
    'ja-JP':
      '1.5.17+ の並列混線を防ぐため agy 単一インスタンス排他ロックを内蔵。開いているデスクトップウィンドウはローカルコマンドでそのまま接続できます。',
  },
};

export function getAgentComplianceNotice(
  id: string,
  locale: 'zh-CN' | 'en-US' | 'ja-JP' = 'zh-CN',
  fallback?: string
): string | undefined {
  return COMPLIANCE_NOTICE_BY_ID[id]?.[locale] ?? fallback;
}
