import { describe, expect, it } from 'vitest';
import { CLI_DRIVERS, parseDeepSeekJsonLine } from '../src/main/a2a/cli-drivers';
import { DEFAULT_APP_SETTINGS, UkihashiStore } from '../src/main/db/store';
import {
  buildProviderDefinitions,
  deriveAgentProviderFromTransport,
  matchesProviderQuery,
  MODEL_API_CATALOG,
  resolveProviderForAgent,
} from '../src/shared/providers';
import type { AppSettings, DiscoveredAgent } from '../src/shared/types';
import { buildWizardAgentOptions } from '../src/renderer/utils/room-wizard';

function makeAgent(
  overrides: Partial<DiscoveredAgent> & Pick<DiscoveredAgent, 'id' | 'name'>
): DiscoveredAgent {
  return {
    color: '#6366f1',
    installed: false,
    binaryPath: null,
    acpAvailable: false,
    acpBinaryPath: null,
    appInstalled: false,
    appPath: null,
    capabilities: {
      mcpNative: true,
      hookProbe: false,
      stopHookDelivery: false,
    },
    compliance: { level: 'official' },
    ...overrides,
  };
}

describe('Unified Provider & Transport model', () => {
  const sampleDiscovered: DiscoveredAgent[] = [
    makeAgent({
      id: 'codex',
      name: 'OpenAI Codex',
      installed: true,
      binaryPath: '/usr/local/bin/codex',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'codex_app_server',
      },
    }),
    makeAgent({
      id: 'deepseek',
      name: 'DeepSeek Harness',
      aliases: ['dsh', 'deepseekharness'],
      installed: true,
      binaryPath: '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',
      appInstalled: true,
      appPath: '/Applications/DeepSeek Harness.app',
      capabilities: {
        mcpNative: true,
        hookProbe: false,
        stopHookDelivery: false,
        cliProvider: 'deepseek_cli',
      },
    }),
    makeAgent({
      id: 'antigravity',
      name: 'Google Antigravity',
      installed: true,
      binaryPath: '/usr/local/bin/agy',
      appInstalled: true,
      appPath: '/Applications/Antigravity.app',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: false,
        cliProvider: 'antigravity_cli',
      },
      compliance: { level: 'caution', notice: 'prefer desktop window' },
    }),
    makeAgent({
      id: 'qoder',
      name: 'Qoder',
      installed: false,
      appInstalled: true,
      appPath: '/Applications/Qoder.app',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'acp_cli',
        acpCommand: 'qodercli',
        acpArgs: ['--acp'],
      },
    }),
  ];

  it('builds per-Provider transport lists, auto-selects highest priority, and respects user overrides', () => {
    const settings: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      providerPreferences: { codex: 'cli' },
      apiDefaults: {
        ...DEFAULT_APP_SETTINGS.apiDefaults,
        openaiApiKey: 'sk-test-123',
      },
      customProviders: [
        {
          id: 'custom:ollama:1',
          name: 'Local Ollama',
          type: 'openai_api',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'qwen2.5-coder',
        },
      ],
    };

    const { toolProviders, apiProviders, customProviders, allProviders } =
      buildProviderDefinitions({
        discoveredAgents: sampleDiscovered,
        appSettings: settings,
      });

    const codex = toolProviders.find((p) => p.id === 'codex')!;
    expect(codex.connections.map((c) => c.transport)).toEqual([
      'app_server',
      'cli',
      'mcp_window',
    ]);
    expect(codex.autoTransport).toBe('app_server');
    expect(codex.activeTransport).toBe('cli');
    expect(deriveAgentProviderFromTransport(codex)).toMatchObject({
      provider: 'codex_cli',
      command: '/usr/local/bin/codex',
    });

    const dsh = toolProviders.find((p) => p.id === 'deepseek')!;
    expect(dsh.autoTransport).toBe('cli');
    expect(deriveAgentProviderFromTransport(dsh)).toMatchObject({
      provider: 'deepseek_cli',
      command: '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',
    });
    expect(matchesProviderQuery(dsh, 'dsh')).toBe(true);

    const agy = toolProviders.find((p) => p.id === 'antigravity')!;
    expect(agy.autoTransport).toBe('mcp_window');

    const qoder = toolProviders.find((p) => p.id === 'qoder')!;
    expect(qoder.detected).toBe(true);
    expect(qoder.autoTransport).toBe('mcp_window');

    expect(apiProviders.length).toBe(MODEL_API_CATALOG.length);
    expect(apiProviders.length).toBeGreaterThanOrEqual(10);
    expect(apiProviders.some((p) => p.id === 'anthropic_api')).toBe(true);
    expect(apiProviders.some((p) => p.id === 'deepseek_api')).toBe(true);
    expect(apiProviders.some((p) => p.id === 'kimi_api')).toBe(true);
    expect(apiProviders.some((p) => p.id === 'openrouter_api')).toBe(true);
    expect(apiProviders.some((p) => p.id === 'qwen_api')).toBe(true);
    expect(apiProviders.some((p) => p.id === 'ollama_api')).toBe(true);
    expect(apiProviders.find((p) => p.id === 'openai_api')?.detected).toBe(true);
    expect(apiProviders.find((p) => p.id === 'gemini_api')?.detected).toBe(false);
    expect(customProviders).toHaveLength(1);
    expect(deriveAgentProviderFromTransport(customProviders[0])).toMatchObject({
      provider: 'openai_api',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5-coder',
    });

    const resolved = resolveProviderForAgent(
      { provider: 'deepseek_cli', name: 'DeepSeek Harness', command: '' },
      allProviders
    );
    expect(resolved.definition?.id).toBe('deepseek');
    expect(resolved.transport).toBe('cli');
  });

  it('propagates providerPreferences and customProviders into CreateRoomWizard options', () => {
    const settings: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      providerPreferences: { codex: 'cli', deepseek: 'mcp_window' },
      customProviders: [
        {
          id: 'custom:kimi:1',
          name: 'Kimi Custom',
          type: 'acp',
          command: 'kimi',
          args: ['acp'],
        },
      ],
    };

    const opts = buildWizardAgentOptions(sampleDiscovered, 'zh-CN', settings);
    const codex = opts.find((o) => o.catalogId === 'codex')!;
    expect(codex.managedProvider).toBe('codex_cli');
    expect(codex.managedLabel).toBe('CLI exec');
    expect(codex.defaultConnection).toBe('managed');

    const dsh = opts.find((o) => o.catalogId === 'deepseek')!;
    expect(dsh.managedProvider).toBe('deepseek_cli');
    expect(dsh.defaultConnection).toBe('mcp');

    const custom = opts.find((o) => o.catalogId === 'custom:kimi:1')!;
    expect(custom.detected).toBe(true);
    expect(custom.managedProvider).toBe('acp_cli');
    expect(custom.command).toBe('kimi');
    expect(custom.args).toEqual(['acp']);
  });

  it('builds and parses DeepSeek Harness headless CLI invocations and JSON events', () => {
    const fresh = CLI_DRIVERS.deepseek_cli.buildInvocation({
      worktreePath: '/tmp/repo',
      prompt: 'Fix the bug',
      sessionId: null,
      customArgs: [],
      roomName: 'Room',
      agentName: 'DeepSeek',
    });
    expect(fresh.args).toEqual(['--profile', 'headless', '--json', '-']);
    expect(fresh.stdinText).toBe('Fix the bug');
    expect(fresh.structuredJson).toBe(true);

    const resumed = CLI_DRIVERS.deepseek_cli.buildInvocation({
      worktreePath: '/tmp/repo',
      prompt: 'Continue',
      sessionId: 'session-abc',
      customArgs: [],
      roomName: 'Room',
      agentName: 'DeepSeek',
    });
    expect(resumed.args).toEqual([
      '--profile',
      'headless',
      '--json',
      '--session-id',
      'session-abc',
      '-',
    ]);

    expect(
      parseDeepSeekJsonLine(
        JSON.stringify({ session_id: 'session-abc', type: 'delta', delta: 'Hello ' })
      )
    ).toEqual({ sessionId: 'session-abc', textDelta: 'Hello ' });

    expect(
      parseDeepSeekJsonLine(
        JSON.stringify({ type: 'result', result: 'Done!', tool_name: 'bash' })
      )
    ).toEqual({ finalText: 'Done!', toolName: 'bash' });
  });

  it('persists providerPreferences, providerBinaryOverrides, and encrypted customProviders in store', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const saved = store.setAppSettings({
        ...DEFAULT_APP_SETTINGS,
        providerPreferences: { codex: 'cli', deepseek: 'cli' },
        providerBinaryOverrides: { deepseek: '/opt/bin/dsh' },
        apiProviders: {
          deepseek_api: {
            apiKey: 'sk-ds-secret',
            baseUrl: 'https://api.deepseek.com/v1',
            model: 'deepseek-chat',
          },
          anthropic_api: {
            apiKey: 'sk-ant-secret',
            baseUrl: 'https://api.anthropic.com/v1',
            model: 'claude-sonnet-4-5',
          },
        },
        customProviders: [
          {
            id: 'custom:ds-api',
            name: 'DeepSeek API',
            type: 'openai_api',
            baseUrl: 'https://api.deepseek.com/v1',
            apiKey: 'sk-super-secret',
            model: 'deepseek-chat',
          },
        ],
      });
      expect(saved.providerPreferences).toEqual({ codex: 'cli', deepseek: 'cli' });
      expect(saved.providerBinaryOverrides).toEqual({ deepseek: '/opt/bin/dsh' });
      expect(saved.apiProviders?.deepseek_api.apiKey).toBe('sk-ds-secret');
      expect(saved.apiProviders?.anthropic_api.apiKey).toBe('sk-ant-secret');
      expect(saved.customProviders?.[0].apiKey).toBe('sk-super-secret');
    } finally {
      store.close();
    }
  });
});
