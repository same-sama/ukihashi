import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpClientStatus } from '../../shared/types';

export type McpClientConfigStatus = 'configured' | 'outdated' | 'missing';

export interface StableMcpPaths {
  ukihashiDir: string;
  stableBridgePath: string;
  stableCliPath: string;
  runtimeFilePath: string;
  codexConfigPath: string;
  antigravityConfigPath: string;
  legacyAntigravityConfigPath: string;
}

export interface McpClientSpec {
  id: string;
  label: string;
  format: 'codex_toml' | 'json_mcpServers' | 'json_opencode_mcp';
  getConfigPath: (homeDir: string) => string;
  /** Paths (relative to homeDir or absolute like /Applications/*.app) that indicate the client is installed on this machine */
  detectPaths: (homeDir: string) => string[];
}

/**
 * Declarative registry of MCP-capable Agents / IDEs supporting 1-click Ukihashi MCP installation.
 */
export const MCP_CLIENT_REGISTRY: readonly McpClientSpec[] = [
  {
    id: 'codex',
    label: 'Codex',
    format: 'codex_toml',
    getConfigPath: (home) => path.join(process.env.CODEX_HOME?.trim() || path.join(home, '.codex'), 'config.toml'),
    detectPaths: (home) => [path.join(home, '.codex')],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.gemini', 'config', 'mcp_config.json'),
    detectPaths: (home) => [path.join(home, '.gemini'), '/Applications/Antigravity.app'],
  },
  {
    id: 'claude',
    label: 'Claude Code',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.claude.json'),
    detectPaths: (home) => [path.join(home, '.claude'), path.join(home, '.claude.json'), '/Applications/Claude.app'],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.cursor', 'mcp.json'),
    detectPaths: (home) => [path.join(home, '.cursor'), '/Applications/Cursor.app'],
  },
  {
    id: 'qoder',
    label: 'Qoder',
    format: 'json_mcpServers',
    getConfigPath: (home) =>
      path.join(process.env.QODER_CONFIG_DIR?.trim() || path.join(home, '.qoder'), 'settings.json'),
    detectPaths: (home) => [path.join(home, '.qoder'), '/Applications/Qoder.app'],
  },
  {
    id: 'qoder-cn',
    label: 'Qoder CN',
    format: 'json_mcpServers',
    getConfigPath: (home) =>
      path.join(process.env.QODERCN_CONFIG_DIR?.trim() || path.join(home, '.qoder-cn'), 'settings.json'),
    detectPaths: (home) => [path.join(home, '.qoder-cn'), '/Applications/Qoder CN.app', '/Applications/QoderCN.app'],
  },
  {
    id: 'codebuddy',
    label: 'CodeBuddy',
    format: 'json_mcpServers',
    getConfigPath: (home) =>
      path.join(process.env.CODEBUDDY_CONFIG_DIR?.trim() || path.join(home, '.codebuddy'), '.mcp.json'),
    detectPaths: (home) => [path.join(home, '.codebuddy'), '/Applications/CodeBuddy.app'],
  },
  {
    id: 'workbuddy',
    label: 'WorkBuddy',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.workbuddy', '.mcp.json'),
    detectPaths: (home) => [path.join(home, '.workbuddy'), '/Applications/WorkBuddy.app'],
  },
  {
    id: 'trae',
    label: 'TRAE',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.trae', 'mcp.json'),
    detectPaths: (home) => [path.join(home, '.trae'), '/Applications/TRAE.app'],
  },
  {
    id: 'trae-cn',
    label: 'TRAE CN',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.trae-cn', 'mcp.json'),
    detectPaths: (home) => [path.join(home, '.trae-cn'), '/Applications/TRAE CN.app'],
  },
  {
    id: 'qwen',
    label: 'Qwen Code',
    format: 'json_mcpServers',
    getConfigPath: (home) =>
      path.join(process.env.QWEN_HOME?.trim() || path.join(home, '.qwen'), 'settings.json'),
    detectPaths: (home) => [path.join(home, '.qwen')],
  },
  {
    id: 'gemini_cli',
    label: 'Gemini CLI',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.gemini', 'settings.json'),
    detectPaths: (home) => [path.join(home, '.gemini', 'settings.json')],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    format: 'json_opencode_mcp',
    getConfigPath: (home) => path.join(home, '.config', 'opencode', 'opencode.json'),
    detectPaths: (home) => [path.join(home, '.config', 'opencode')],
  },
  {
    id: 'copilot',
    label: 'Copilot CLI',
    format: 'json_mcpServers',
    getConfigPath: (home) =>
      path.join(process.env.COPILOT_HOME?.trim() || path.join(home, '.copilot'), 'mcp-config.json'),
    detectPaths: (home) => [path.join(home, '.copilot')],
  },
  {
    id: 'droid',
    label: 'Factory Droid',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.factory', 'mcp.json'),
    detectPaths: (home) => [path.join(home, '.factory')],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    format: 'json_mcpServers',
    getConfigPath: (home) => path.join(home, '.codeium', 'windsurf', 'mcp_config.json'),
    detectPaths: (home) => [path.join(home, '.codeium', 'windsurf'), '/Applications/Windsurf.app'],
  },
];

export function getStableMcpPaths(homeDir = os.homedir()): StableMcpPaths {
  const ukihashiDir = path.join(homeDir, '.ukihashi');
  return {
    ukihashiDir,
    stableBridgePath: path.join(ukihashiDir, 'ukihashi-mcp.cjs'),
    stableCliPath: path.join(ukihashiDir, 'ukihashi-cli.cjs'),
    runtimeFilePath: path.join(ukihashiDir, 'runtime.json'),
    codexConfigPath: path.join(homeDir, '.codex', 'config.toml'),
    // Antigravity 2.0 global MCP config lives at ~/.gemini/config/mcp_config.json
    antigravityConfigPath: path.join(homeDir, '.gemini', 'config', 'mcp_config.json'),
    legacyAntigravityConfigPath: path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
  };
}

function writeFileAtomic(targetPath: string, data: Buffer | string, mode?: number): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data, mode !== undefined ? { mode } : undefined);
  if (mode !== undefined) {
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // ignore chmod errors on unsupported filesystems
    }
  }
  fs.renameSync(tmpPath, targetPath);
}

export function syncStableMcpBridge(
  sourceScriptPath: string,
  runtime: { port: number; token: string },
  homeDir = os.homedir()
): StableMcpPaths {
  const paths = getStableMcpPaths(homeDir);
  fs.mkdirSync(paths.ukihashiDir, { recursive: true, mode: 0o700 });

  if (fs.existsSync(sourceScriptPath)) {
    const srcBuf = fs.readFileSync(sourceScriptPath);
    let needsCopy = true;
    if (fs.existsSync(paths.stableBridgePath)) {
      try {
        const curBuf = fs.readFileSync(paths.stableBridgePath);
        if (curBuf.equals(srcBuf)) {
          needsCopy = false;
        }
      } catch {
        needsCopy = true;
      }
    }
    if (needsCopy) {
      writeFileAtomic(paths.stableBridgePath, srcBuf, 0o755);
    }
  }

  const runtimeJson = JSON.stringify(
    {
      port: runtime.port,
      token: runtime.token,
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
  writeFileAtomic(paths.runtimeFilePath, `${runtimeJson}\n`, 0o600);
  return paths;
}

export function syncStableCliScript(
  sourceCliScriptPath: string,
  homeDir = os.homedir()
): string {
  const paths = getStableMcpPaths(homeDir);
  fs.mkdirSync(paths.ukihashiDir, { recursive: true, mode: 0o700 });
  if (fs.existsSync(sourceCliScriptPath)) {
    const srcBuf = fs.readFileSync(sourceCliScriptPath);
    let needsCopy = true;
    if (fs.existsSync(paths.stableCliPath)) {
      try {
        if (fs.readFileSync(paths.stableCliPath).equals(srcBuf)) {
          needsCopy = false;
        }
      } catch {
        needsCopy = true;
      }
    }
    if (needsCopy) {
      writeFileAtomic(paths.stableCliPath, srcBuf, 0o755);
    }
  }
  return paths.stableCliPath;
}

export function buildCodexTomlBlock(params: {
  scriptPath: string;
  port: number;
  token: string;
  holdSec?: number;
}): string {
  const holdSec = params.holdSec ?? 0;
  return [
    '[mcp_servers.ukihashi]',
    'command = "node"',
    `args = [${JSON.stringify(params.scriptPath)}]`,
    'tool_timeout_sec = 86400',
    '',
    '[mcp_servers.ukihashi.env]',
    `UKIHASHI_PORT = "${params.port}"`,
    `UKIHASHI_TOKEN = "${params.token}"`,
    `UKIHASHI_WAIT_HOLD_SEC = "${holdSec}"`,
  ].join('\n');
}

function stripTomlSections(content: string, sectionNames: Set<string>): string {
  const lines = content.split(/\r?\n/);
  const kept: string[] = [];
  let skipping = false;

  for (const line of lines) {
    const headerMatch = line.match(/^\s*\[([^\]]+)\]\s*(?:#.*)?$/);
    if (headerMatch) {
      const name = headerMatch[1].trim();
      skipping = sectionNames.has(name);
      if (skipping) continue;
    }
    if (!skipping) {
      kept.push(line);
    }
  }

  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

export function installCodexMcpConfig(params: {
  configPath: string;
  scriptPath: string;
  port: number;
  token: string;
}): { ok: boolean; upgraded: boolean; message: string } {
  fs.mkdirSync(path.dirname(params.configPath), { recursive: true });
  const block = buildCodexTomlBlock(params);

  if (fs.existsSync(params.configPath)) {
    const existing = fs.readFileSync(params.configPath, 'utf8');
    const hadSection = /^\s*\[mcp_servers\.ukihashi\]/m.test(existing);
    fs.copyFileSync(params.configPath, `${params.configPath}.bak`);

    const cleaned = hadSection
      ? stripTomlSections(existing, new Set(['mcp_servers.ukihashi', 'mcp_servers.ukihashi.env']))
      : existing.trimEnd();
    const next = cleaned ? `${cleaned}\n\n${block}\n` : `${block}\n`;
    writeFileAtomic(params.configPath, next);
    return {
      ok: true,
      upgraded: hadSection,
      message: hadSection
        ? `已升级 ${params.configPath} 中的 [mcp_servers.ukihashi]（持续静默保活，原文件已备份为 .bak）`
        : `已写入 ${params.configPath}（原文件已备份为 .bak）`,
    };
  }

  writeFileAtomic(params.configPath, `${block}\n`);
  return {
    ok: true,
    upgraded: false,
    message: `已创建并写入 ${params.configPath}`,
  };
}

export function installAntigravityMcpConfig(params: {
  configPath: string;
  scriptPath: string;
  port: number;
  token: string;
  holdSec?: number;
  skipBackup?: boolean;
}): { ok: boolean; upgraded: boolean; message: string } {
  fs.mkdirSync(path.dirname(params.configPath), { recursive: true });
  let rootObj: Record<string, unknown> = {};
  let hadEntry = false;
  const fileExisted = fs.existsSync(params.configPath);

  if (fileExisted) {
    const raw = fs.readFileSync(params.configPath, 'utf8').trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          rootObj = parsed as Record<string, unknown>;
        } else {
          return {
            ok: false,
            upgraded: false,
            message: `${params.configPath} 根节点不是 JSON 对象，请手动检查后再试。`,
          };
        }
      } catch (err) {
        return {
          ok: false,
          upgraded: false,
          message: `解析 ${params.configPath} 失败（${(err as Error).message}），请先修正 JSON 语法。`,
        };
      }
    }
  }

  const existingServers =
    rootObj.mcpServers &&
    typeof rootObj.mcpServers === 'object' &&
    !Array.isArray(rootObj.mcpServers)
      ? ({ ...(rootObj.mcpServers as Record<string, unknown>) } as Record<string, unknown>)
      : {};

  hadEntry = Boolean(existingServers.ukihashi);
  existingServers.ukihashi = {
    command: 'node',
    args: [params.scriptPath],
    env: {
      UKIHASHI_PORT: String(params.port),
      UKIHASHI_TOKEN: params.token,
      UKIHASHI_WAIT_HOLD_SEC: String(params.holdSec ?? 0),
    },
  };

  rootObj.mcpServers = existingServers;
  if (fileExisted && !params.skipBackup) {
    fs.copyFileSync(params.configPath, `${params.configPath}.bak`);
  }
  writeFileAtomic(params.configPath, `${JSON.stringify(rootObj, null, 2)}\n`);

  return {
    ok: true,
    upgraded: hadEntry,
    message: hadEntry
      ? `已升级 ${params.configPath} 中的 ukihashi MCP 配置（持续静默保活，原文件已备份为 .bak）`
      : `已写入 ${params.configPath}`,
  };
}

function installOpenCodeMcpConfig(params: {
  configPath: string;
  scriptPath: string;
  port: number;
  token: string;
  holdSec?: number;
  skipBackup?: boolean;
}): { ok: boolean; upgraded: boolean; message: string } {
  fs.mkdirSync(path.dirname(params.configPath), { recursive: true });
  let rootObj: Record<string, unknown> = {};
  const fileExisted = fs.existsSync(params.configPath);

  if (fileExisted) {
    const raw = fs.readFileSync(params.configPath, 'utf8').trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          rootObj = parsed as Record<string, unknown>;
        } else {
          return {
            ok: false,
            upgraded: false,
            message: `${params.configPath} 根节点不是 JSON 对象，请手动检查后再试。`,
          };
        }
      } catch (err) {
        return {
          ok: false,
          upgraded: false,
          message: `解析 ${params.configPath} 失败（${(err as Error).message}），请先修正 JSON 语法。`,
        };
      }
    }
  }

  const existingMcp =
    rootObj.mcp && typeof rootObj.mcp === 'object' && !Array.isArray(rootObj.mcp)
      ? ({ ...(rootObj.mcp as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const hadEntry = Boolean(existingMcp.ukihashi);
  existingMcp.ukihashi = {
    type: 'local',
    command: ['node', params.scriptPath],
    enabled: true,
    environment: {
      UKIHASHI_PORT: String(params.port),
      UKIHASHI_TOKEN: params.token,
      UKIHASHI_WAIT_HOLD_SEC: String(params.holdSec ?? 0),
    },
  };
  rootObj.mcp = existingMcp;
  if (fileExisted && !params.skipBackup) {
    fs.copyFileSync(params.configPath, `${params.configPath}.bak`);
  }
  writeFileAtomic(params.configPath, `${JSON.stringify(rootObj, null, 2)}\n`);

  return {
    ok: true,
    upgraded: hadEntry,
    message: hadEntry ? `已升级 ${params.configPath} 中的 OpenCode MCP 配置` : `已写入 ${params.configPath}`,
  };
}

export function inspectCodexMcpStatus(params: {
  configPath: string;
  stableBridgePath: string;
  localToken: string;
}): McpClientConfigStatus {
  if (!fs.existsSync(params.configPath)) return 'missing';
  try {
    const content = fs.readFileSync(params.configPath, 'utf8');
    if (!/^\s*\[mcp_servers\.ukihashi\]/m.test(content)) return 'missing';
    const hasStablePath = content.includes(params.stableBridgePath);
    const hasToken = !params.localToken || content.includes(params.localToken);
    const hasTimeout = /tool_timeout_sec\s*=\s*\d+/.test(content);
    return hasStablePath && hasToken && hasTimeout ? 'configured' : 'outdated';
  } catch {
    return 'missing';
  }
}

export function inspectAntigravityMcpStatus(params: {
  configPath: string;
  stableBridgePath: string;
  localToken: string;
}): McpClientConfigStatus {
  if (!fs.existsSync(params.configPath)) return 'missing';
  try {
    const parsed = JSON.parse(fs.readFileSync(params.configPath, 'utf8')) as {
      mcpServers?: Record<string, { args?: unknown[]; env?: Record<string, unknown> }>;
    };
    const entry = parsed.mcpServers?.ukihashi;
    if (!entry) return 'missing';
    const hasStablePath =
      Array.isArray(entry.args) && entry.args.includes(params.stableBridgePath);
    const hasToken =
      !params.localToken || entry.env?.UKIHASHI_TOKEN === params.localToken;
    return hasStablePath && hasToken ? 'configured' : 'outdated';
  } catch {
    return 'missing';
  }
}

function inspectOpenCodeMcpStatus(params: {
  configPath: string;
  stableBridgePath: string;
  localToken: string;
}): McpClientConfigStatus {
  if (!fs.existsSync(params.configPath)) return 'missing';
  try {
    const parsed = JSON.parse(fs.readFileSync(params.configPath, 'utf8')) as {
      mcp?: Record<string, { command?: unknown[]; environment?: Record<string, unknown> }>;
    };
    const entry = parsed.mcp?.ukihashi;
    if (!entry) return 'missing';
    const hasStablePath =
      Array.isArray(entry.command) && entry.command.includes(params.stableBridgePath);
    const hasToken =
      !params.localToken || entry.environment?.UKIHASHI_TOKEN === params.localToken;
    return hasStablePath && hasToken ? 'configured' : 'outdated';
  } catch {
    return 'missing';
  }
}

export function inspectAllMcpClients(params: {
  stableBridgePath: string;
  localToken: string;
  homeDir?: string;
}): McpClientStatus[] {
  const homeDir = params.homeDir ?? os.homedir();
  return MCP_CLIENT_REGISTRY.map((spec) => {
    const configPath = spec.getConfigPath(homeDir);
    let status: McpClientConfigStatus;
    if (spec.format === 'codex_toml') {
      status = inspectCodexMcpStatus({
        configPath,
        stableBridgePath: params.stableBridgePath,
        localToken: params.localToken,
      });
    } else if (spec.format === 'json_opencode_mcp') {
      status = inspectOpenCodeMcpStatus({
        configPath,
        stableBridgePath: params.stableBridgePath,
        localToken: params.localToken,
      });
    } else {
      status = inspectAntigravityMcpStatus({
        configPath,
        stableBridgePath: params.stableBridgePath,
        localToken: params.localToken,
      });
    }
    const detected =
      status !== 'missing' ||
      spec.detectPaths(homeDir).some((p) => {
        try {
          return fs.existsSync(p);
        } catch {
          return false;
        }
      });
    return {
      id: spec.id,
      label: spec.label,
      configPath,
      status,
      detected,
    };
  });
}

export function installMcpClientConfig(params: {
  clientId: string;
  scriptPath: string;
  port: number;
  token: string;
  homeDir?: string;
  skipBackup?: boolean;
}): { ok: boolean; upgraded: boolean; message: string } {
  const spec = MCP_CLIENT_REGISTRY.find((c) => c.id === params.clientId);
  if (!spec) {
    return { ok: false, upgraded: false, message: `未知 MCP 客户端：${params.clientId}` };
  }
  const configPath = spec.getConfigPath(params.homeDir ?? os.homedir());
  if (spec.format === 'codex_toml') {
    return installCodexMcpConfig({
      configPath,
      scriptPath: params.scriptPath,
      port: params.port,
      token: params.token,
    });
  }
  if (spec.format === 'json_opencode_mcp') {
    return installOpenCodeMcpConfig({
      configPath,
      scriptPath: params.scriptPath,
      port: params.port,
      token: params.token,
      skipBackup: params.skipBackup,
    });
  }
  return installAntigravityMcpConfig({
    configPath,
    scriptPath: params.scriptPath,
    port: params.port,
    token: params.token,
    skipBackup: params.skipBackup,
  });
}
