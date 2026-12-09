import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  inspectAllMcpClients,
  inspectAntigravityMcpStatus,
  inspectCodexMcpStatus,
  installAntigravityMcpConfig,
  installCodexMcpConfig,
  installMcpClientConfig,
  MCP_CLIENT_REGISTRY,
  syncStableCliScript,
  syncStableMcpBridge,
} from '../src/main/mcp/config-installer';
import { readLocalRuntimeOverride } from '../src/mcp/bridge-core';

describe('Frictionless MCP Bridge & Config Installers', () => {
  it('syncs stable bridge script & runtime.json and upgrades Codex/Antigravity configs safely', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-home-'));
    const fakeBuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-dist-'));
    try {
      const srcScript = path.join(fakeBuildDir, 'ukihashi-mcp.cjs');
      fs.writeFileSync(srcScript, '#!/usr/bin/env node\nconsole.log("v2");\n', 'utf8');
      const srcCli = path.join(fakeBuildDir, 'ukihashi-cli.cjs');
      fs.writeFileSync(srcCli, '#!/usr/bin/env node\nconsole.log("cli-v1");\n', 'utf8');

      // 1. Sync stable bridge + CLI + runtime.json
      const paths = syncStableMcpBridge(
        srcScript,
        { port: 19876, token: 'uki_local_secret_123456' },
        tmpHome
      );
      const syncedCliPath = syncStableCliScript(srcCli, tmpHome);
      expect(syncedCliPath).toBe(paths.stableCliPath);
      expect(fs.existsSync(paths.stableCliPath)).toBe(true);
      expect(fs.readFileSync(paths.stableCliPath, 'utf8')).toContain('cli-v1');
      expect(fs.existsSync(paths.stableBridgePath)).toBe(true);
      expect(fs.readFileSync(paths.stableBridgePath, 'utf8')).toContain('v2');
      const live = readLocalRuntimeOverride(paths.runtimeFilePath);
      expect(live).toEqual({ port: 19876, token: 'uki_local_secret_123456' });

      // 2. Codex config: preserves other sections & upgrades existing old ukihashi block in-place
      fs.mkdirSync(path.dirname(paths.codexConfigPath), { recursive: true });
      fs.writeFileSync(
        paths.codexConfigPath,
        [
          'model = "gpt-5"',
          '',
          '[mcp_servers.other]',
          'command = "echo"',
          '',
          '[mcp_servers.ukihashi]',
          'command = "node"',
          'args = ["/old/path/ukihashi-mcp.cjs"]',
          '',
          '[mcp_servers.ukihashi.env]',
          'UKIHASHI_PORT = "18761"',
          '',
          '[profiles.fast]',
          'approval_policy = "never"',
          '',
        ].join('\n'),
        'utf8'
      );

      expect(
        inspectCodexMcpStatus({
          configPath: paths.codexConfigPath,
          stableBridgePath: paths.stableBridgePath,
          localToken: 'uki_local_secret_123456',
        })
      ).toBe('outdated');

      const codexRes = installCodexMcpConfig({
        configPath: paths.codexConfigPath,
        scriptPath: paths.stableBridgePath,
        port: 19876,
        token: 'uki_local_secret_123456',
      });
      expect(codexRes.ok).toBe(true);
      expect(codexRes.upgraded).toBe(true);
      expect(fs.existsSync(`${paths.codexConfigPath}.bak`)).toBe(true);

      const codexText = fs.readFileSync(paths.codexConfigPath, 'utf8');
      expect(codexText).toContain('[mcp_servers.other]');
      expect(codexText).toContain('[profiles.fast]');
      expect(codexText).toContain('tool_timeout_sec = 86400');
      expect(codexText).toContain('UKIHASHI_WAIT_HOLD_SEC = "0"');
      expect(codexText).toContain(paths.stableBridgePath);
      expect(codexText).not.toContain('/old/path/ukihashi-mcp.cjs');
      expect(
        inspectCodexMcpStatus({
          configPath: paths.codexConfigPath,
          stableBridgePath: paths.stableBridgePath,
          localToken: 'uki_local_secret_123456',
        })
      ).toBe('configured');

      // 3. Antigravity mcp_config.json: merges without losing existing servers
      fs.mkdirSync(path.dirname(paths.antigravityConfigPath), { recursive: true });
      fs.writeFileSync(
        paths.antigravityConfigPath,
        JSON.stringify(
          {
            mcpServers: {
              github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] },
              ukihashi: { command: 'node', args: ['/old/app/ukihashi-mcp.cjs'] },
            },
          },
          null,
          2
        ),
        'utf8'
      );

      expect(
        inspectAntigravityMcpStatus({
          configPath: paths.antigravityConfigPath,
          stableBridgePath: paths.stableBridgePath,
          localToken: 'uki_local_secret_123456',
        })
      ).toBe('outdated');

      const agyRes = installAntigravityMcpConfig({
        configPath: paths.antigravityConfigPath,
        scriptPath: paths.stableBridgePath,
        port: 19876,
        token: 'uki_local_secret_123456',
      });
      expect(agyRes.ok).toBe(true);
      expect(agyRes.upgraded).toBe(true);

      const agyJson = JSON.parse(fs.readFileSync(paths.antigravityConfigPath, 'utf8')) as {
        mcpServers: Record<string, { args?: string[]; env?: Record<string, string> }>;
      };
      expect(agyJson.mcpServers.github).toBeDefined();
      expect(agyJson.mcpServers.ukihashi.args).toEqual([paths.stableBridgePath]);
      expect(agyJson.mcpServers.ukihashi.env?.UKIHASHI_TOKEN).toBe('uki_local_secret_123456');
      expect(
        inspectAntigravityMcpStatus({
          configPath: paths.antigravityConfigPath,
          stableBridgePath: paths.stableBridgePath,
          localToken: 'uki_local_secret_123456',
        })
      ).toBe('configured');

      // 4. Universal multi-client registry: Qoder (preserves existing plugins/hooks), CodeBuddy, OpenCode
      const qoderSettings = path.join(tmpHome, '.qoder', 'settings.json');
      fs.mkdirSync(path.dirname(qoderSettings), { recursive: true });
      fs.writeFileSync(
        qoderSettings,
        JSON.stringify({ enabledPlugins: { 'qoder-memory': true }, hooks: { Stop: [] } }, null, 2),
        'utf8'
      );
      const qoderRes = installMcpClientConfig({
        clientId: 'qoder',
        scriptPath: paths.stableBridgePath,
        port: 19876,
        token: 'uki_local_secret_123456',
        homeDir: tmpHome,
      });
      expect(qoderRes.ok).toBe(true);
      const qoderJson = JSON.parse(fs.readFileSync(qoderSettings, 'utf8')) as {
        enabledPlugins?: Record<string, boolean>;
        hooks?: Record<string, unknown>;
        mcpServers?: Record<string, { env?: Record<string, string> }>;
      };
      expect(qoderJson.enabledPlugins?.['qoder-memory']).toBe(true);
      expect(qoderJson.hooks?.Stop).toEqual([]);
      expect(qoderJson.mcpServers?.ukihashi?.env?.UKIHASHI_WAIT_HOLD_SEC).toBe('0');

      const codebuddyRes = installMcpClientConfig({
        clientId: 'codebuddy',
        scriptPath: paths.stableBridgePath,
        port: 19876,
        token: 'uki_local_secret_123456',
        homeDir: tmpHome,
      });
      expect(codebuddyRes.ok).toBe(true);

      const opencodeRes = installMcpClientConfig({
        clientId: 'opencode',
        scriptPath: paths.stableBridgePath,
        port: 19876,
        token: 'uki_local_secret_123456',
        homeDir: tmpHome,
      });
      expect(opencodeRes.ok).toBe(true);

      const allStatuses = inspectAllMcpClients({
        stableBridgePath: paths.stableBridgePath,
        localToken: 'uki_local_secret_123456',
        homeDir: tmpHome,
      });
      expect(allStatuses.length).toBe(MCP_CLIENT_REGISTRY.length);
      expect(allStatuses.find((s) => s.id === 'qoder')?.status).toBe('configured');
      expect(allStatuses.find((s) => s.id === 'codebuddy')?.status).toBe('configured');
      expect(allStatuses.find((s) => s.id === 'opencode')?.status).toBe('configured');
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
      fs.rmSync(fakeBuildDir, { recursive: true, force: true });
    }
  });
});
