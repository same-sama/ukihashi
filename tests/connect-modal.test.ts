import { describe, expect, it } from 'vitest';
import {
  buildCliModalProviders,
  buildDesktopWindowClients,
  buildLocalJoinPrompt,
  buildRunningCliPrompt,
  buildExistingSessionPrompt,
  buildMemberReconnectPrompt,
  buildLocalMcpPrompt,
  buildRemoteJoinPrompt,
  formatJoinPromptForClient,
  getRemoteMcpPlaceholders,
} from '../src/shared/connect-modal';
import { buildNativeLeadKit, UKIHASHI_TEAM_END, UKIHASHI_TEAM_START } from '../src/main/mcp/lead-rules';
import { isInternalOrNoiseUserPrompt } from '../src/main/mcp/native-transcript-mirror';
import { DEFAULT_APP_SETTINGS } from '../src/main/db/store';
import type { ResolvedLocale } from '../src/shared/i18n';
import type {
  AppSettings,
  DiscoveredAgent,
  Room,
  StorageInfo,
  TeamMemberSummary,
} from '../src/shared/types';

function makeDiscovered(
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

describe('ConnectModal CLI vs Desktop Window partitioning', () => {
  const sampleDiscovered: DiscoveredAgent[] = [
    makeDiscovered({
      id: 'codex',
      name: 'OpenAI Codex',
      installed: true,
      binaryPath: '/usr/local/bin/codex',
      appInstalled: true,
      appPath: null, // CLI-only install on macOS (~/.codex exists, no Codex.app)
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'codex_app_server',
      },
    }),
    makeDiscovered({
      id: 'claude',
      name: 'Claude Code',
      installed: true,
      binaryPath: '/usr/local/bin/claude',
      appInstalled: true,
      appPath: null, // CLI-only install (~/.claude exists, no Claude.app)
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'claude_cli',
      },
    }),
    makeDiscovered({
      id: 'deepseek',
      name: 'DeepSeek Harness',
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
    makeDiscovered({
      id: 'cursor',
      name: 'Cursor',
      installed: false,
      appInstalled: true,
      appPath: '/Applications/Cursor.app',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'acp_cli',
        acpCommand: 'cursor-agent',
        acpArgs: ['acp'],
      },
    }),
    makeDiscovered({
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
    makeDiscovered({
      id: 'antigravity',
      name: 'Google Antigravity',
      installed: true,
      binaryPath: '/Applications/Antigravity.app/Contents/Resources/app/bin/agy',
      appInstalled: true,
      appPath: '/Applications/Antigravity.app',
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: false,
        cliProvider: 'antigravity_cli',
      },
      compliance: { level: 'caution', notice: 'single-instance mutex' },
    }),
    makeDiscovered({
      id: 'trae',
      name: 'TRAE',
      installed: false,
      appInstalled: false,
      appPath: null,
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: true,
        cliProvider: 'acp_cli',
        acpCommand: 'trae',
        acpArgs: ['acp'],
      },
    }),
  ];

  const sampleSettings: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    customProviders: [
      {
        id: 'custom:my-cli',
        name: 'My Custom CLI',
        type: 'cli',
        command: '/usr/local/bin/mycli',
      },
      {
        id: 'custom:my-gui',
        name: 'My External IDE',
        type: 'mcp_window',
      },
      {
        id: 'custom:my-api',
        name: 'My OpenAI Proxy',
        type: 'openai_api',
        baseUrl: 'https://example.com/v1',
        model: 'gpt-4o',
      },
    ],
  };

  it('Tab 1 includes only managed CLI/App Server/ACP transports and excludes GUI-only detections', () => {
    const cliItems = buildCliModalProviders({
      discoveredAgents: sampleDiscovered,
      appSettings: sampleSettings,
    });

    const ids = cliItems.map((i) => i.def.id);
    expect(ids).toContain('custom:my-cli');
    expect(ids).not.toContain('custom:my-gui');
    expect(ids).not.toContain('custom:my-api');

    // No item in Tab 1 ever exposes mcp_window or api transport
    for (const item of cliItems) {
      expect(
        item.cliConnections.every((c) => c.transport !== 'mcp_window' && c.transport !== 'api')
      ).toBe(true);
      expect(item.defaultTransport).not.toBe('mcp_window');
      expect(item.defaultTransport).not.toBe('api');
    }

    const detectedIds = cliItems.filter((i) => i.cliDetected).map((i) => i.def.id);
    expect(detectedIds).toContain('codex');
    expect(detectedIds).toContain('claude');
    expect(detectedIds).toContain('deepseek');
    expect(detectedIds).toContain('antigravity');
    expect(detectedIds).toContain('custom:my-cli');

    // Pure GUI apps without installed CLI binary must NOT appear in Tab 1 detected list
    expect(detectedIds).not.toContain('cursor');
    expect(detectedIds).not.toContain('qoder');

    // Antigravity must select `cli` in Tab 1 (never `mcp_window` despite caution compliance)
    const agyItem = cliItems.find((i) => i.def.id === 'antigravity');
    expect(agyItem?.defaultTransport).toBe('cli');
    expect(agyItem?.cliConnections.map((c) => c.transport)).toEqual(['cli']);

    // Codex keeps both App Server and CLI in Tab 1 (and drops mcp_window)
    const codexItem = cliItems.find((i) => i.def.id === 'codex');
    expect(codexItem?.cliConnections.map((c) => c.transport)).toEqual(['app_server', 'cli']);
    expect(codexItem?.defaultTransport).toBe('app_server');
  });

  it('Tab 2 consolidates detected desktop GUI apps, Windsurf, and custom external windows', () => {
    const storageInfo = {
      mcpClients: [
        {
          id: 'cursor',
          label: 'Cursor',
          configPath: '/Users/test/.cursor/mcp.json',
          status: 'missing',
          detected: true,
        },
        {
          id: 'antigravity',
          label: 'Antigravity',
          configPath: '/Users/test/.gemini/config/mcp_config.json',
          status: 'configured',
          detected: true,
        },
        {
          id: 'qoder',
          label: 'Qoder',
          configPath: '/Users/test/.qoder/settings.json',
          status: 'missing',
          detected: true,
        },
        {
          id: 'windsurf',
          label: 'Windsurf',
          configPath: '/Users/test/.codeium/windsurf/mcp_config.json',
          status: 'missing',
          detected: true,
        },
      ],
    } as StorageInfo;

    const { detected, undetected } = buildDesktopWindowClients({
      discoveredAgents: sampleDiscovered,
      appSettings: sampleSettings,
      storageInfo,
    });

    const detectedIds = detected.map((c) => c.id);
    expect(detectedIds).toContain('cursor');
    for (const client of [...detected, ...undetected]) {
      expect(client).not.toHaveProperty('online');
      expect(client).not.toHaveProperty('mcpStatus');
    }
    expect(detectedIds).toContain('antigravity');
    expect(detectedIds).toContain('qoder');
    expect(detectedIds).toContain('custom:my-gui');
    expect(detectedIds).toContain('mcp:windsurf');
    expect(detectedIds).toContain('deepseek');

    // CLI-only Codex and Claude (no .app bundle and MCP not configured) are not cluttering detected GUI apps
    expect(detectedIds).not.toContain('codex');
    expect(detectedIds).not.toContain('claude');
    expect(undetected.map((c) => c.id)).toContain('codex');
    expect(undetected.map((c) => c.id)).toContain('claude');
    expect(undetected.map((c) => c.id)).toContain('trae');
  });

  it('does not falsely detect Antigravity when it is not installed at all', () => {
    const uninstalledAgy = makeDiscovered({
      id: 'antigravity',
      name: 'Google Antigravity',
      installed: false,
      appInstalled: false,
      appPath: null,
      capabilities: {
        mcpNative: true,
        hookProbe: true,
        stopHookDelivery: false,
        cliProvider: 'antigravity_cli',
      },
      compliance: { level: 'caution', notice: 'single-instance mutex' },
    });

    const { detected, undetected } = buildDesktopWindowClients({
      discoveredAgents: [uninstalledAgy],
    });

    expect(detected.map((c) => c.id)).not.toContain('antigravity');
    expect(undetected.map((c) => c.id)).toContain('antigravity');
  });

  it.each(['zh-CN', 'en-US', 'ja-JP'] as const)('joins from the active CLI without spawning a managed session (%s)', locale => {
    const prompt = buildRunningCliPrompt('room_1', locale, ' Gemini 2 ');
    expect(prompt).toContain('ukihashi-cli.cjs join-existing "room_1" "Gemini 2"');
    expect(prompt).toContain('--session <sessionKey>');
    expect(prompt).not.toMatch(/--progress|ukihashi_join|ukihashi-cli.cjs join /);
    expect(buildRunningCliPrompt('room_1', locale, '测试会话', true)).toContain('post --progress');
  });

  it('rejects unsafe or reserved names before generating a terminal prompt', () => {
    for (const name of ['', '  ', 'User', '系统', 'UKIHASHI', '--ticket', 'x"$HOME', 'x\\y', 'x\ncmd', 'x;cmd', 'x'.repeat(49)]) {
      expect(buildRunningCliPrompt('room_1', 'zh-CN', name)).toBeNull();
    }
  });

  it('personalizes joinPrompt member name cleanly for a selected desktop client', () => {
    const base =
      '接入 Ukihashi 房间「Demo」（roomId: r1，成员名: 你的名字）：\n1) 运行 `node ~/.ukihashi/ukihashi-cli.cjs join "r1" "你的名字"`';
    expect(formatJoinPromptForClient(base, null)).toBe(base);
    expect(formatJoinPromptForClient(base, 'Cursor')).toBe(
      '接入 Ukihashi 房间「Demo」（roomId: r1，成员名: Cursor）：\n1) 运行 `node ~/.ukihashi/ukihashi-cli.cjs join "r1" "Cursor"`'
    );
    expect(formatJoinPromptForClient(base, ' "Antigravity"\n')).toContain('"Antigravity"');
  });

  it('preserves ongoing work across both transports, with progress sharing opt-in only', () => {
    for (const locale of ['zh-CN', 'en-US', 'ja-JP'] as const) {
      for (const native of [false, true]) {
        const prompt = formatJoinPromptForClient(buildExistingSessionPrompt('room_1', locale, native), 'Codex');
        expect(prompt).toContain(native ? '"sessionMode":"existing"' : 'join-existing "room_1" "Codex"');
        expect(prompt).toContain(native ? 'ukihashi_read_messages' : '--session <sessionKey>');
        expect(isInternalOrNoiseUserPrompt(prompt)).toBe(true);
        expect(prompt).not.toMatch(/isProgress|--progress/);
        expect(buildExistingSessionPrompt('room_1', locale, native, true)).toContain(
          native ? 'isProgress: true' : 'post --progress'
        );
      }
      const resume = buildMemberReconnectPrompt({
        roomId: 'room_1', agentName: 'Codex', ticket: 'ukt_test', locale,
        existingSession: true, worktreePath: '/should-not-use',
      });
      expect(resume).not.toContain('/should-not-use');
      expect(resume).not.toMatch(/isProgress|--progress/);
      expect(resume).toContain('ukihashi_read_messages');
    }
  });

  it('localizes external GUI joinPrompt, remoteJoinPrompt, and placeholders across zh-CN / en-US / ja-JP', () => {
    const cjkOrKana = /[\u4e00-\u9fff\u3040-\u30ff]/;

    const enLocal = buildLocalJoinPrompt({ roomId: 'room-1', roomName: 'Demo', locale: 'en-US' });
    expect(enLocal).not.toMatch(cjkOrKana);
    expect(enLocal).toContain('YourName');
    expect(enLocal).toContain('ukihashi-cli.cjs join "room-1" "YourName"');
    expect(formatJoinPromptForClient(enLocal, 'Cursor')).toContain(
      'ukihashi-cli.cjs join "room-1" "Cursor"'
    );
    expect(formatJoinPromptForClient(enLocal, 'Cursor')).not.toContain('YourName');

    const jaLocal = buildLocalJoinPrompt({ roomId: 'room-1', roomName: 'Demo', locale: 'ja-JP' });
    expect(jaLocal).toContain('あなたの名前');
    expect(jaLocal).toContain('ukihashi-cli.cjs join "room-1" "あなたの名前"');
    expect(formatJoinPromptForClient(jaLocal, 'Antigravity')).toContain(
      'ukihashi-cli.cjs join "room-1" "Antigravity"'
    );
    expect(formatJoinPromptForClient(jaLocal, 'Antigravity')).not.toContain('あなたの名前');

    const zhLocal = buildLocalJoinPrompt({ roomId: 'room-1', roomName: 'Demo', locale: 'zh-CN' });
    expect(zhLocal).toContain('你的名字');
    expect(formatJoinPromptForClient(zhLocal, 'Cursor')).not.toContain('你的名字');

    const enRemote = buildRemoteJoinPrompt({ roomId: 'room-1', roomName: 'Demo', locale: 'en-US' });
    expect(enRemote).not.toMatch(cjkOrKana);
    expect(enRemote).toContain('ukihashi_join');
    expect(enRemote).toContain('ukihashi_wait_for_turn');

    const jaRemote = buildRemoteJoinPrompt({ roomId: 'room-1', roomName: 'Demo', locale: 'ja-JP' });
    expect(jaRemote).toContain('ukihashi_join');
    expect(jaRemote).toContain('あなたの名前');

    expect(getRemoteMcpPlaceholders('en-US').scriptPath).not.toMatch(cjkOrKana);
    expect(getRemoteMcpPlaceholders('en-US').hostIp).toBe('<HOST_IP>');
    expect(getRemoteMcpPlaceholders('ja-JP').hostIp).toBe('<ホストIP>');
    expect(getRemoteMcpPlaceholders('zh-CN').hostIp).toBe('<宿主机IP>');
  });

  it('localizes NativeLeadKit quickPrompt & rulesMarkdown and filters all localized prompts in transcript mirror', () => {
    const cjkOrKana = /[\u4e00-\u9fff\u3040-\u30ff]/;
    const room: Room = {
      id: 'room-i18n',
      name: 'Alpha',
      description: '',
      repoPath: null,
      scratchPath: null,
      baseBranch: 'main',
      autoWorktree: true,
      mode: 'coordinator',
      coordinatorWorkerMode: 'auto',
      leadAgentId: null,
      peerStrategy: 'round_robin',
      maxAutoTurns: 4,
      autoTurnCount: 0,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const members: TeamMemberSummary[] = [
      {
        id: 'agent-1',
        name: 'Codex',
        provider: 'codex_app_server',
        role: 'worker',
        status: 'idle',
        model: 'gpt-5',
        systemPrompt: '',
        worktreePath: null,
        branchName: null,
        hasSession: false,
        canDirectInvoke: true,
        isRemote: false,
      },
    ];

    const enKit = buildNativeLeadKit({ room, members, locale: 'en-US' });
    expect(enKit.quickPrompt).not.toMatch(cjkOrKana);
    expect(enKit.rulesMarkdown).not.toMatch(cjkOrKana);
    expect(enKit.rulesMarkdown).toContain(UKIHASHI_TEAM_START);
    expect(enKit.rulesMarkdown).toContain(UKIHASHI_TEAM_END);
    expect(enKit.quickPrompt).toContain('ukihashi_ask_agent');
    expect(enKit.quickPrompt).toContain('ukihashi_handoff');
    expect(enKit.rulesMarkdown).toContain('ukihashi_recruit_agent');

    const jaKit = buildNativeLeadKit({ room, members, locale: 'ja-JP' });
    expect(jaKit.quickPrompt).toContain('Ukihashi のチームメンバー');
    expect(jaKit.rulesMarkdown).toContain('## Ukihashi 協調チーム');
    expect(jaKit.rulesMarkdown).toContain('ukihashi_recruit_agent');

    // Every generated join / remote / lead quick prompt in all 3 locales must be recognized as internal glue
    const locales: ResolvedLocale[] = ['zh-CN', 'en-US', 'ja-JP'];
    for (const locale of locales) {
      const localWithRoom = buildLocalJoinPrompt({ roomId: room.id, roomName: room.name, locale });
      const localNoRoom = buildLocalJoinPrompt({ roomId: null, roomName: null, locale });
      const remoteWithRoom = buildRemoteJoinPrompt({ roomId: room.id, roomName: room.name, locale });
      const remoteNoRoom = buildRemoteJoinPrompt({ roomId: null, roomName: null, locale });
      const leadPrompt = buildNativeLeadKit({ room, members, locale }).quickPrompt;

      expect(isInternalOrNoiseUserPrompt(localWithRoom)).toBe(true);
      expect(isInternalOrNoiseUserPrompt(localNoRoom)).toBe(true);
      expect(isInternalOrNoiseUserPrompt(remoteWithRoom)).toBe(true);
      expect(isInternalOrNoiseUserPrompt(remoteNoRoom)).toBe(true);
      expect(isInternalOrNoiseUserPrompt(leadPrompt)).toBe(true);
    }

    expect(isInternalOrNoiseUserPrompt('Ukihashi のチームメンバーを追加する方法は？')).toBe(false);
    expect(isInternalOrNoiseUserPrompt('How does ukihashi_wait_for_turn work?')).toBe(false);
    expect(isInternalOrNoiseUserPrompt('接入 Ukihashi 后怎样换分支？')).toBe(false);
    expect(enKit.rulesMarkdown).toContain('shared scratch directory');
    const sharedKit = buildNativeLeadKit({
      room: { ...room, repoPath: '/fixture', autoWorktree: false },
      members,
      locale: 'en-US',
    });
    expect(sharedKit.rulesMarkdown).toContain('project directory');
    expect(sharedKit.rulesMarkdown).not.toContain('isolated Git Worktree');

    // Normal user messages in all 3 languages must NOT be filtered out
    expect(isInternalOrNoiseUserPrompt('Please review the login form layout')).toBe(false);
    expect(isInternalOrNoiseUserPrompt('ログイン画面のレイアウトを確認してください')).toBe(false);
    expect(isInternalOrNoiseUserPrompt('帮我看一下登录页的布局')).toBe(false);
  });
});

it.each(['zh-CN', 'en-US', 'ja-JP'] as const)(
  'keeps the local GUI prompt routes distinct in %s',
  (locale) => {
    const native = formatJoinPromptForClient(buildLocalMcpPrompt('room_test', locale), 'Cursor');
    const terminal = formatJoinPromptForClient(
      buildLocalJoinPrompt({ roomId: 'room_test', locale }),
      'Cursor'
    );
    expect(native).toContain('ukihashi_join({"roomId":"room_test","agentName":"Cursor"})');
    expect(native).toContain('ukihashi_post_message');
    expect(native).toContain('ukihashi_wait_for_turn');
    expect(native).not.toContain('ukihashi-cli');
    expect(terminal).toContain('ukihashi-cli.cjs join "room_test" "Cursor"');
    expect(terminal).not.toContain('ukihashi_join(');
  }
);
