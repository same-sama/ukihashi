import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  inspectOrchestrationCoverage,
  installOrchestrationBundle,
} from '../src/main/mcp/orchestration-setup';
import { getStableMcpPaths, installMcpClientConfig } from '../src/main/mcp/config-installer';
import { installHookClient, uninstallHookClient } from '../src/main/mcp/hook-installer';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeFakeScripts(): { mcpScript: string; hookScript: string } {
  const dir = makeTempDir('ukihashi-scripts-');
  const mcpScript = path.join(dir, 'ukihashi-mcp.cjs');
  const hookScript = path.join(dir, 'ukihashi-hook.cjs');
  fs.writeFileSync(mcpScript, '#!/usr/bin/env node\nconsole.log("mcp");\n', 'utf8');
  fs.writeFileSync(hookScript, '#!/usr/bin/env node\nconsole.log("hook");\n', 'utf8');
  return { mcpScript, hookScript };
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Unified Orchestration Setup & Coverage', () => {
  it('merges MCP and Hook statuses across dual, MCP-only, and Hook-only clients', () => {
    const home = makeTempDir('ukihashi-orch-home-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const token = 'uki_test_token_001';
    const paths = getStableMcpPaths(home);

    // Simulate installed client directories
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(home, '.config', 'opencode'), { recursive: true });
    fs.mkdirSync(path.join(home, '.config', 'devin'), { recursive: true });

    // Install only MCP for codex -> partial (missing Hook)
    installMcpClientConfig({
      clientId: 'codex',
      scriptPath: paths.stableBridgePath,
      port: 18761,
      token,
      homeDir: home,
    });

    const initial = inspectOrchestrationCoverage({
      stableBridgePath: paths.stableBridgePath,
      localToken: token,
      homeDir: home,
    });

    const codex = initial.clients.find((c) => c.id === 'codex')!;
    const opencode = initial.clients.find((c) => c.id === 'opencode')!;
    const devin = initial.clients.find((c) => c.id === 'devin')!;
    const antigravity = initial.clients.find((c) => c.id === 'antigravity')!;

    expect(codex.detected).toBe(true);
    expect(codex.mcpStatus).toBe('configured');
    expect(codex.hookStatus).toBe('missing');
    expect(codex.overallStatus).toBe('partial');
    expect(codex.stopHookDelivery).toBe(true);

    expect(opencode.detected).toBe(true);
    expect(opencode.supportsMcp).toBe(true);
    expect(opencode.supportsHook).toBe(false);
    expect(opencode.hookStatus).toBeNull();
    expect(opencode.overallStatus).toBe('missing');

    expect(devin.detected).toBe(true);
    expect(devin.supportsMcp).toBe(false);
    expect(devin.supportsHook).toBe(true);
    expect(devin.mcpStatus).toBeNull();
    expect(devin.overallStatus).toBe('missing');

    expect(antigravity.stopHookDelivery).toBe(false);

    // Install for codex, opencode, devin together
    const installRes = installOrchestrationBundle({
      clientIds: ['codex', 'opencode', 'devin'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 18761,
      token,
      homeDir: home,
    });

    expect(installRes.ok).toBe(true);
    expect(installRes.installedCount).toBe(3);
    expect(installRes.failedCount).toBe(0);

    // Codex MCP should have been skipped (already configured), Hook installed
    const codexItem = installRes.results.find((r) => r.clientId === 'codex')!;
    expect(codexItem.mcp?.skipped).toBe(true);
    expect(codexItem.hook?.ok).toBe(true);
    expect(codexItem.hook?.skipped).toBeFalsy();

    expect(installRes.coverage.clients.find((c) => c.id === 'codex')?.overallStatus).toBe('ready');
    expect(installRes.coverage.clients.find((c) => c.id === 'opencode')?.overallStatus).toBe('ready');
    expect(installRes.coverage.clients.find((c) => c.id === 'devin')?.overallStatus).toBe('ready');

    // Re-running without force is idempotent (skips all)
    const secondRes = installOrchestrationBundle({
      clientIds: ['codex', 'opencode', 'devin'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 18761,
      token,
      homeDir: home,
    });
    expect(secondRes.ok).toBe(true);
    expect(secondRes.installedCount).toBe(0);
    expect(secondRes.skippedCount).toBe(3);

    // Rotating token marks codex as outdated (MCP outdated, Hook still configured)
    const afterRotate = inspectOrchestrationCoverage({
      stableBridgePath: paths.stableBridgePath,
      localToken: 'uki_rotated_token_999',
      homeDir: home,
    });
    expect(afterRotate.clients.find((c) => c.id === 'codex')?.overallStatus).toBe('outdated');
  });

  it('installs both MCP and Hook cleanly into shared Qoder settings.json without losing keys', () => {
    const home = makeTempDir('ukihashi-orch-qoder-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const qoderDir = path.join(home, '.qoder');
    const settingsPath = path.join(qoderDir, 'settings.json');
    fs.mkdirSync(qoderDir, { recursive: true });
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({ theme: 'dark', mcpServers: { existing: { command: 'echo' } } }, null, 2),
      'utf8'
    );

    const res = installOrchestrationBundle({
      clientIds: ['qoder'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19001,
      token: 'uki_qoder_token',
      homeDir: home,
    });

    expect(res.ok).toBe(true);
    expect(res.installedCount).toBe(1);
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as Record<string, unknown>;
    expect(parsed.theme).toBe('dark');
    expect((parsed.mcpServers as Record<string, unknown>).existing).toEqual({ command: 'echo' });
    expect((parsed.mcpServers as Record<string, unknown>).ukihashi).toBeTruthy();
    expect(parsed.hooks).toBeTruthy();

    const qoder = res.coverage.clients.find((c) => c.id === 'qoder')!;
    expect(qoder.mcpStatus).toBe('configured');
    expect(qoder.hookStatus).toBe('configured');
    expect(qoder.overallStatus).toBe('ready');
  });

  it('preserves malformed shared settings.json and isolates per-client failures', () => {
    const home = makeTempDir('ukihashi-orch-bad-');
    const { mcpScript, hookScript } = makeFakeScripts();

    // Corrupt Qoder shared settings.json
    const qoderSettings = path.join(home, '.qoder', 'settings.json');
    fs.mkdirSync(path.dirname(qoderSettings), { recursive: true });
    const rawBroken = '{ "theme": "dark", BROKEN';
    fs.writeFileSync(qoderSettings, rawBroken, 'utf8');

    // Corrupt Claude hook settings.json (while ~/.claude.json is fine)
    const claudeSettings = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
    const rawBrokenClaude = 'not valid json!!!';
    fs.writeFileSync(claudeSettings, rawBrokenClaude, 'utf8');

    // Healthy Codex dir
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });

    const res = installOrchestrationBundle({
      clientIds: ['qoder', 'claude', 'codex', 'nonexistent_client'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19002,
      token: 'uki_isolate_token',
      homeDir: home,
    });

    expect(res.ok).toBe(false);
    expect(res.installedCount).toBe(1); // codex succeeded
    expect(res.failedCount).toBe(3); // qoder, claude hook, unknown

    // Neither broken file was clobbered
    expect(fs.readFileSync(qoderSettings, 'utf8')).toBe(rawBroken);
    expect(fs.readFileSync(claudeSettings, 'utf8')).toBe(rawBrokenClaude);

    // Qoder hook was skipped because shared MCP parse failed
    const qoderItem = res.results.find((r) => r.clientId === 'qoder')!;
    expect(qoderItem.mcp?.ok).toBe(false);
    expect(qoderItem.hook?.skipped).toBe(true);

    // Codex still succeeded in the same batch
    expect(res.coverage.clients.find((c) => c.id === 'codex')?.overallStatus).toBe('ready');
  });

  it('keeps legacy Antigravity mcp_config.json synchronized when present', () => {
    const home = makeTempDir('ukihashi-orch-agy-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const paths = getStableMcpPaths(home);

    fs.mkdirSync(path.dirname(paths.legacyAntigravityConfigPath), { recursive: true });
    fs.writeFileSync(paths.legacyAntigravityConfigPath, JSON.stringify({ mcpServers: {} }), 'utf8');

    const res = installOrchestrationBundle({
      clientIds: ['antigravity'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19003,
      token: 'uki_agy_token',
      homeDir: home,
    });

    expect(res.ok).toBe(true);
    const primary = JSON.parse(fs.readFileSync(paths.antigravityConfigPath, 'utf8')) as {
      mcpServers?: Record<string, unknown>;
    };
    const legacy = JSON.parse(fs.readFileSync(paths.legacyAntigravityConfigPath, 'utf8')) as {
      mcpServers?: Record<string, unknown>;
    };
    expect(primary.mcpServers?.ukihashi).toBeTruthy();
    expect(legacy.mcpServers?.ukihashi).toBeTruthy();
    expect(res.coverage.clients.find((c) => c.id === 'antigravity')?.overallStatus).toBe('ready');
  });

  it('validates JSON before writing .bak and backs up shared config files only once per batch', () => {
    const home = makeTempDir('ukihashi-orch-bak-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const paths = getStableMcpPaths(home);

    // 1. Corrupt Qoder settings.json must NOT overwrite an existing healthy .bak
    const qoderSettings = path.join(home, '.qoder', 'settings.json');
    const qoderBak = `${qoderSettings}.bak`;
    fs.mkdirSync(path.dirname(qoderSettings), { recursive: true });
    const goodBackup = JSON.stringify({ theme: 'light', safe: true }, null, 2);
    fs.writeFileSync(qoderSettings, '{ broken json', 'utf8');
    fs.writeFileSync(qoderBak, goodBackup, 'utf8');

    // 2. Corrupt OpenCode opencode.json must NOT overwrite its healthy .bak
    const opencodeCfg = path.join(home, '.config', 'opencode', 'opencode.json');
    const opencodeBak = `${opencodeCfg}.bak`;
    fs.mkdirSync(path.dirname(opencodeCfg), { recursive: true });
    fs.writeFileSync(opencodeCfg, '[1, 2, 3]', 'utf8');
    fs.writeFileSync(opencodeBak, '{"original":true}', 'utf8');

    // 3. Direct installHookClient / uninstallHookClient on corrupt Claude settings.json must keep .bak
    const claudeSettings = path.join(home, '.claude', 'settings.json');
    const claudeBak = `${claudeSettings}.bak`;
    fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
    fs.writeFileSync(claudeSettings, '{ invalid', 'utf8');
    fs.writeFileSync(claudeBak, '{"claudeGood":true}', 'utf8');

    const batchFail = installOrchestrationBundle({
      clientIds: ['qoder', 'opencode'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19004,
      token: 'uki_bak_token',
      homeDir: home,
    });
    expect(batchFail.ok).toBe(false);
    expect(fs.readFileSync(qoderBak, 'utf8')).toBe(goodBackup);
    expect(fs.readFileSync(opencodeBak, 'utf8')).toBe('{"original":true}');

    const hookInstallFail = installHookClient('claude', home);
    expect(hookInstallFail.ok).toBe(false);
    expect(fs.readFileSync(claudeBak, 'utf8')).toBe('{"claudeGood":true}');

    const hookUninstallFail = uninstallHookClient('claude', home);
    expect(hookUninstallFail.ok).toBe(false);
    expect(fs.readFileSync(claudeBak, 'utf8')).toBe('{"claudeGood":true}');

    // 4. Healthy shared settings.json (Qoder): batch writes MCP then Hook, .bak stays pre-batch original
    const originalQoder = JSON.stringify({ theme: 'dark', plugins: ['a'] }, null, 2);
    fs.writeFileSync(qoderSettings, originalQoder, 'utf8');
    const batchOk = installOrchestrationBundle({
      clientIds: ['qoder'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19004,
      token: 'uki_bak_token',
      homeDir: home,
    });
    expect(batchOk.ok).toBe(true);
    expect(fs.readFileSync(qoderBak, 'utf8')).toBe(originalQoder);
    const updatedQoder = JSON.parse(fs.readFileSync(qoderSettings, 'utf8')) as {
      mcpServers?: Record<string, unknown>;
      hooks?: Record<string, unknown>;
    };
    expect(updatedQoder.mcpServers?.ukihashi).toBeTruthy();
    expect(updatedQoder.hooks).toBeTruthy();
    expect(paths.stableBridgePath).toBeTruthy();
  });

  it('detects outdated/broken legacy Antigravity config even when primary is up to date and surfaces failure', () => {
    const home = makeTempDir('ukihashi-orch-agy-legacy-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const paths = getStableMcpPaths(home);
    const token = 'uki_agy_sync_token';

    // First install clean primary + hooks (no legacy file yet) -> ready
    const first = installOrchestrationBundle({
      clientIds: ['antigravity'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19005,
      token,
      homeDir: home,
    });
    expect(first.ok).toBe(true);
    expect(first.coverage.clients.find((c) => c.id === 'antigravity')?.overallStatus).toBe('ready');

    // Add an outdated legacy config -> coverage must NOT stay 'ready'
    fs.mkdirSync(path.dirname(paths.legacyAntigravityConfigPath), { recursive: true });
    fs.writeFileSync(
      paths.legacyAntigravityConfigPath,
      JSON.stringify({ mcpServers: { ukihashi: { args: ['/old/path'], env: { UKIHASHI_TOKEN: 'old' } } } }),
      'utf8'
    );
    const midCoverage = inspectOrchestrationCoverage({
      stableBridgePath: paths.stableBridgePath,
      localToken: token,
      homeDir: home,
    });
    expect(midCoverage.clients.find((c) => c.id === 'antigravity')?.mcpStatus).toBe('outdated');
    expect(midCoverage.clients.find((c) => c.id === 'antigravity')?.overallStatus).toBe('outdated');

    // Normal (non-force) auto sync picks up antigravity and updates legacy without touching healthy primary
    const primaryBefore = fs.readFileSync(paths.antigravityConfigPath, 'utf8');
    const syncRes = installOrchestrationBundle({
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19005,
      token,
      homeDir: home,
    });
    expect(syncRes.ok).toBe(true);
    const agyAutoItem = syncRes.results.find((r) => r.clientId === 'antigravity');
    expect(agyAutoItem?.ok).toBe(true);
    expect(agyAutoItem?.mcp?.ok).toBe(true);
    expect(agyAutoItem?.mcp?.skipped).toBeFalsy();
    expect(agyAutoItem?.hook?.skipped).toBe(true);
    expect(fs.readFileSync(paths.antigravityConfigPath, 'utf8')).toBe(primaryBefore);
    const syncedLegacy = JSON.parse(fs.readFileSync(paths.legacyAntigravityConfigPath, 'utf8')) as {
      mcpServers?: { ukihashi?: { env?: { UKIHASHI_TOKEN?: string } } };
    };
    expect(syncedLegacy.mcpServers?.ukihashi?.env?.UKIHASHI_TOKEN).toBe(token);
    expect(syncRes.coverage.clients.find((c) => c.id === 'antigravity')?.overallStatus).toBe('ready');

    // Corrupt legacy config with healthy backup -> surfaces failure, keeps backup, not 'ready'
    const legacyBak = `${paths.legacyAntigravityConfigPath}.bak`;
    fs.writeFileSync(legacyBak, '{"legacyGood":true}', 'utf8');
    fs.writeFileSync(paths.legacyAntigravityConfigPath, '{ bad legacy json', 'utf8');

    const failRes = installOrchestrationBundle({
      clientIds: ['antigravity'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19005,
      token,
      homeDir: home,
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.failedCount).toBe(1);
    expect(failRes.results[0].mcp?.ok).toBe(false);
    expect(failRes.results[0].mcp?.message).toContain('旧版配置同步失败');
    expect(fs.readFileSync(legacyBak, 'utf8')).toBe('{"legacyGood":true}');
    expect(failRes.coverage.clients.find((c) => c.id === 'antigravity')?.overallStatus).toBe('outdated');
  });

  it('names the actually installed client when an earlier MCP-only or Hook-only client is skipped', () => {
    const home = makeTempDir('ukihashi-orch-msg-');
    const { mcpScript, hookScript } = makeFakeScripts();
    const token = 'uki_msg_token';

    fs.mkdirSync(path.join(home, '.config', 'opencode'), { recursive: true });
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });

    // Pre-install MCP-only opencode so it will be skipped (r.hook is undefined)
    const pre = installOrchestrationBundle({
      clientIds: ['opencode'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19006,
      token,
      homeDir: home,
    });
    expect(pre.ok).toBe(true);

    // Batch [opencode (skipped), codex (installed)] must report OpenAI Codex, NOT OpenCode
    const batch = installOrchestrationBundle({
      clientIds: ['opencode', 'codex'],
      sourceMcpScriptPath: mcpScript,
      sourceHookScriptPath: hookScript,
      port: 19006,
      token,
      homeDir: home,
    });
    expect(batch.ok).toBe(true);
    expect(batch.installedCount).toBe(1);
    expect(batch.skippedCount).toBe(1);
    expect(batch.message).toBe('已为 Codex 完成编排安装');
    expect(batch.message).not.toContain('OpenCode');
  });
});
