import { describe, expect, it } from 'vitest';
import type { DiscoveredAgent } from '../src/shared/types';
import {
  buildCreateRoomAgentsPayload,
  buildWizardAgentOptions,
  createCustomWizardOption,
  matchesWizardOptionQuery,
  pickDefaultLeadKey,
  pickDefaultPeerKeys,
  pickDefaultWorkerKeys,
} from '../src/renderer/utils/room-wizard';

function makeDiscovered(overrides: Partial<DiscoveredAgent> & Pick<DiscoveredAgent, 'id' | 'name'>): DiscoveredAgent {
  return {
    color: '#6366f1',
    installed: false,
    binaryPath: null,
    acpAvailable: false,
    acpBinaryPath: null,
    capabilities: {
      mcpNative: true,
      hookProbe: true,
      stopHookDelivery: false,
    },
    compliance: {
      level: 'official',
    },
    ...overrides,
  };
}

describe('CreateRoomWizard helpers', () => {
  const sampleCatalog: DiscoveredAgent[] = [
    makeDiscovered({
      id: 'qoder',
      name: 'Qoder',
      installed: true,
      acpAvailable: true,
      acpBinaryPath: '/usr/local/bin/qodercli',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'acp_cli',
        acpCommand: 'qodercli',
        acpArgs: ['--acp'],
      },
    }),
    makeDiscovered({
      id: 'codex',
      name: 'OpenAI Codex',
      color: '#10b981',
      installed: true,
      binaryPath: '/usr/local/bin/codex',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'codex_app_server',
      },
    }),
    makeDiscovered({
      id: 'antigravity',
      name: 'Google Antigravity',
      color: '#3b82f6',
      installed: true,
      binaryPath: '/usr/local/bin/agy',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: false,
        cliProvider: 'antigravity_cli',
      },
      compliance: {
        level: 'caution',
        notice: 'reuse open desktop window via MCP',
      },
    }),
    makeDiscovered({
      id: 'claude',
      name: 'Claude Code',
      color: '#d97706',
      installed: false,
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'claude_cli',
      },
    }),
  ];

  it('orders the comic trio (Antigravity, Claude, Codex) first, then installed agents', () => {
    const opts = buildWizardAgentOptions(sampleCatalog);
    expect(opts.map((o) => o.catalogId)).toEqual(['antigravity', 'claude', 'codex', 'qoder']);
    // Antigravity keeps MCP as default due to caution compliance while still allowing managed toggle
    expect(opts[0].canManage).toBe(true);
    expect(opts[0].defaultConnection).toBe('mcp');
    // Installed official Codex defaults to managed App Server
    expect(opts[2].canManage).toBe(true);
    expect(opts[2].defaultConnection).toBe('managed');
    expect(opts[2].managedLabel).toBe('App Server');
    // Uninstalled Claude stays MCP-only
    expect(opts[1].canManage).toBe(false);
    expect(opts[1].defaultConnection).toBe('mcp');
  });

  it('provides the core trio fallback when discovery array is empty', () => {
    const opts = buildWizardAgentOptions([]);
    expect(opts.map((o) => o.name)).toEqual(['Antigravity', 'Claude', 'Codex']);
    expect(pickDefaultLeadKey(opts)).toBe('antigravity');
    expect(pickDefaultWorkerKeys(opts, 'antigravity')).toEqual(['claude', 'codex']);
    expect(pickDefaultPeerKeys(opts)).toEqual(['antigravity', 'codex']);
  });

  it('builds coordinator payload for full squad and solo-lead modes, skipping duplicate lead in workers', () => {
    const opts = buildWizardAgentOptions(sampleCatalog);
    const full = buildCreateRoomAgentsPayload(
      'coordinator',
      opts,
      {
        leadKey: 'antigravity',
        workerKeys: ['antigravity', 'codex', 'qoder'],
        soloLead: false,
        connectionByKey: { antigravity: 'managed', codex: 'mcp' },
      },
      { memberKeys: [], connectionByKey: {} }
    );
    expect(full).toEqual([
      {
        name: 'Antigravity',
        role: 'lead',
        provider: 'antigravity_cli',
        command: '/usr/local/bin/agy',
        args: [],
        color: '#3b82f6',
      },
      {
        name: 'Codex',
        role: 'worker',
        provider: 'mcp_external',
        command: '',
        args: [],
        color: '#10b981',
      },
      {
        name: 'Qoder',
        role: 'worker',
        provider: 'acp_cli',
        command: '/usr/local/bin/qodercli',
        args: ['--acp'],
        color: '#6366f1',
      },
    ]);

    const solo = buildCreateRoomAgentsPayload(
      'coordinator',
      opts,
      {
        leadKey: 'antigravity',
        workerKeys: ['codex', 'claude'],
        soloLead: true,
        connectionByKey: {},
      },
      { memberKeys: [], connectionByKey: {} }
    );
    expect(solo).toHaveLength(1);
    expect(solo[0]).toMatchObject({
      name: 'Antigravity',
      role: 'lead',
      provider: 'mcp_external',
    });
  });

  it('builds prompt-free peer payloads supporting empty rooms, deduplication, and custom agents', () => {
    const base = buildWizardAgentOptions(sampleCatalog);
    const custom = createCustomWizardOption('DesignBot', 0);
    const all = [...base, custom];

    const empty = buildCreateRoomAgentsPayload(
      'peer',
      all,
      { leadKey: null, workerKeys: [], soloLead: false, connectionByKey: {} },
      { memberKeys: [], connectionByKey: {} }
    );
    expect(empty).toEqual([]);

    const peers = buildCreateRoomAgentsPayload(
      'peer',
      all,
      { leadKey: null, workerKeys: [], soloLead: false, connectionByKey: {} },
      { memberKeys: ['claude', 'codex', 'claude', custom.key], connectionByKey: {} }
    );
    expect(peers.map((p) => ({ name: p.name, role: p.role, provider: p.provider }))).toEqual([
      { name: 'Claude', role: 'peer', provider: 'mcp_external' },
      { name: 'Codex', role: 'peer', provider: 'codex_app_server' },
      { name: 'DesignBot', role: 'peer', provider: 'mcp_external' },
    ]);
    for (const p of peers) {
      expect('systemPrompt' in p).toBe(false);
    }
  });

  it('starts lead-only when coordinator workerMode is auto even if default workerKeys are populated', () => {
    const opts = buildWizardAgentOptions(sampleCatalog);
    const autoPayload = buildCreateRoomAgentsPayload(
      'coordinator',
      opts,
      {
        leadKey: 'antigravity',
        workerKeys: ['codex', 'qoder'],
        soloLead: false,
        workerMode: 'auto',
        connectionByKey: {},
      },
      { memberKeys: [], connectionByKey: {} }
    );
    expect(autoPayload).toHaveLength(1);
    expect(autoPayload[0]).toMatchObject({ name: 'Antigravity', role: 'lead' });
  });

  it('marks desktop apps as detected and matches Provider aliases like dsh / deepseekharness', () => {
    const desktopCatalog: DiscoveredAgent[] = [
      makeDiscovered({
        id: 'deepseek',
        name: 'DeepSeek Harness',
        aliases: ['dsh', 'deepseek', 'deepseekharness', 'deepseek harness'],
        installed: false,
        appInstalled: true,
        appPath: '/Applications/DeepSeek Harness.app',
      }),
      makeDiscovered({
        id: 'cline',
        name: 'Cline CLI',
        installed: false,
        appInstalled: false,
      }),
    ];
    const opts = buildWizardAgentOptions(desktopCatalog);
    const dsh = opts.find((o) => o.catalogId === 'deepseek')!;
    const cline = opts.find((o) => o.catalogId === 'cline')!;
    expect(dsh.detected).toBe(true);
    expect(dsh.appInstalled).toBe(true);
    expect(cline.detected).toBe(false);
    expect(matchesWizardOptionQuery(dsh, 'dsh')).toBe(true);
    expect(matchesWizardOptionQuery(dsh, 'deepseekharness')).toBe(true);
    expect(matchesWizardOptionQuery(dsh, 'DeepSeek Harness')).toBe(true);
    expect(matchesWizardOptionQuery(cline, 'dsh')).toBe(false);
  });
});
