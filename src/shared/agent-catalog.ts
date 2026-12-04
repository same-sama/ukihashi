import type { AgentCapabilities, AgentCompliancePolicy } from './types';

export interface AgentCatalogEntry {
  id: string;
  name: string;
  color: string;
  /** Primary CLI binaries to probe on PATH / common install dirs */
  binaries: string[];
  /** Dedicated ACP adapter binaries if different from primary CLI */
  acpBinaries?: string[];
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
    color: '#10b981',
    binaries: ['codex'],
    acpBinaries: ['codex-acp'],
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
    color: '#3b82f6',
    binaries: ['agy', 'antigravity'],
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
      notice: '已内置 agy 单实例串行互斥锁规避 1.5.17+ 并发串台；复用已开桌面窗口请走官方 MCP 静默桥接（绝不调用私有 Language Server）',
    },
  },
  {
    id: 'claude',
    name: 'Claude Code',
    color: '#d97706',
    binaries: ['claude'],
    acpBinaries: ['claude-agent-acp'],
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
    color: '#06b6d4',
    binaries: ['codebuddy', 'codebuddy-cn'],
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
    color: '#0891b2',
    binaries: ['workbuddy'],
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
    color: '#14b8a6',
    binaries: ['qodercli', 'qoder'],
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
    color: '#0d9488',
    binaries: ['qoder-cn', 'qodercli'],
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
    color: '#6366f1',
    binaries: ['cursor-agent', 'agent'],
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
    color: '#ef4444',
    binaries: ['trae'],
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
    color: '#dc2626',
    binaries: ['trae-cn'],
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
    name: 'DeepSeek CLI (dsh)',
    color: '#1d4ed8',
    binaries: ['dsh'],
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
      cliProvider: 'acp_cli',
      acpCommand: 'dsh',
      acpArgs: ['acp'],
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
