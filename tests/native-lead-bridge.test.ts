import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UkihashiStore } from '../src/main/db/store';
import {
  NativeLeadBridge,
  resolveNativeGuiClient,
  type NativeGuiLauncher,
} from '../src/main/mcp/native-lead-bridge';
import {
  discoverNewNativeSession,
  parseNativeTranscriptLine,
  readIncrementalJsonlLines,
} from '../src/main/mcp/native-transcript-mirror';
import { selectComposerBanner } from '../src/renderer/utils/composer-banner';
import type { AgentProfile, NativeLeadTakeoverState, Room, UkihashiEvent } from '../src/shared/types';

it.each(['codex', 'claude'] as const)('binds only the marked user turn in an unbound %s window', client => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-binding-'));
  const codexHome = path.join(homeDir, '.codex');
  const folder = client === 'codex' ? path.join(codexHome, 'sessions', '2026', '12', '10') : path.join(homeDir, '.claude', 'projects', 'fixture');
  fs.mkdirSync(folder, { recursive: true });
  const bindingMarker = '[Ukihashi room-fixture opening-unique-to-test]';
  const lookup = () => discoverNewNativeSession({ client, homeDir, codexHome, roomId: 'room-fixture', workspaceDir: homeDir, openedAtMs: Date.now() - 2000, bindingMarker });
  const write = (id: string, body: string, role = 'user') => {
    const rows = client === 'codex' ? [
      { type: 'session_meta', payload: { id, cwd: homeDir } },
      { type: 'event_msg', payload: { type: role === 'user' ? 'user_message' : 'agent_message', message: body } },
    ] : [{ type: role, cwd: homeDir, sessionId: id, message: { role, content: body } }];
    fs.writeFileSync(path.join(folder, id + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  };
  try {
    write('personal', 'ordinary conversation in same project');
    write('reply', bindingMarker, 'assistant');
    expect(lookup()).toBeNull();
    write('connected', 'Connect\n' + bindingMarker);
    expect(lookup()?.sessionId).toBe('connected');
    write('ambiguous', 'Connect\n' + bindingMarker);
    expect(lookup()).toBeNull();
  } finally { fs.rmSync(homeDir, { recursive: true, force: true }); }
});

function makeFakeLauncher(overrides: Partial<NativeGuiLauncher> = {}): NativeGuiLauncher & {
  urls: string[];
  apps: Array<{ target: string; dir: string | null }>;
  claudeResumes: Array<{ sessionId: string; dir: string | null }>;
} {
  const urls: string[] = [];
  const apps: Array<{ target: string; dir: string | null }> = [];
  const claudeResumes: Array<{ sessionId: string; dir: string | null }> = [];
  return {
    urls,
    apps,
    claudeResumes,
    openUrl: overrides.openUrl ?? (async (url) => { urls.push(url); }),
    openApp: overrides.openApp ?? (async (target, dir) => { apps.push({ target, dir }); }),
    spawnClaudeDesktopResume:
      overrides.spawnClaudeDesktopResume ??
      (async (sessionId, dir) => {
        claudeResumes.push({ sessionId, dir });
        return true;
      }),
  };
}

describe('resolveNativeGuiClient', () => {
  it('supports Antigravity, Codex, and Claude GUI leads and excludes pure CLI/API agents', () => {
    expect(resolveNativeGuiClient({ provider: 'antigravity_cli', name: 'Agy', command: '' })).toBe(
      'antigravity'
    );
    expect(resolveNativeGuiClient({ provider: 'codex_app_server', name: 'Codex', command: '' })).toBe(
      'codex'
    );
    expect(resolveNativeGuiClient({ provider: 'claude_cli', name: 'Claude', command: '' })).toBe(
      'claude'
    );
    expect(resolveNativeGuiClient({ provider: 'mcp_external', name: 'Antigravity', command: '' })).toBe(
      'antigravity'
    );
    expect(resolveNativeGuiClient({ provider: 'mcp_external', name: 'My Codex', command: '' })).toBe(
      'codex'
    );
    expect(resolveNativeGuiClient({ provider: 'mcp_external', name: 'Claude Code', command: '' })).toBe(
      'claude'
    );

    // Pure generic CLI / API / mock excluded
    expect(resolveNativeGuiClient({ provider: 'custom_cli', name: 'LocalCLI', command: 'foo' })).toBeNull();
    expect(resolveNativeGuiClient({ provider: 'acp_cli', name: 'Kimi', command: 'kimi' })).toBeNull();
    expect(resolveNativeGuiClient({ provider: 'openai_api', name: 'GPT', command: '' })).toBeNull();
    expect(resolveNativeGuiClient({ provider: 'gemini_api', name: 'Gemini', command: '' })).toBeNull();
    expect(resolveNativeGuiClient({ provider: 'mock', name: 'Mock', command: '' })).toBeNull();
    expect(resolveNativeGuiClient({ provider: 'mcp_external', name: 'CustomBot', command: '' })).toBeNull();
  });
});

describe('parseNativeTranscriptLine & readIncrementalJsonlLines', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses Antigravity USER_INPUT (stripping wrapper) and visible PLANNER_RESPONSE only', () => {
    const userLine = JSON.stringify({
      step_index: 10,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: '2026-12-08T10:00:00Z',
      content:
        '<USER_REQUEST>\n帮我看下按钮样式\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>',
    });
    const parsedUser = parseNativeTranscriptLine('antigravity', 'conv-1', userLine, 1);
    expect(parsedUser).toMatchObject({
      key: 'antigravity:conv-1:u:10',
      role: 'user',
      body: '帮我看下按钮样式',
    });

    const toolOnlyModel = JSON.stringify({
      step_index: 11,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      thinking: 'internal thoughts',
      tool_calls: [{ name: 'read_file' }],
    });
    expect(parseNativeTranscriptLine('antigravity', 'conv-1', toolOnlyModel, 2)).toBeNull();

    const visibleModel = JSON.stringify({
      step_index: 12,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      model: 'gemini-4-pro',
      created_at: '2026-12-08T10:00:05Z',
      content: '按钮圆角已统一改为 8px。',
    });
    expect(parseNativeTranscriptLine('antigravity', 'conv-1', visibleModel, 3)).toMatchObject({
      key: 'antigravity:conv-1:a:12',
      role: 'assistant',
      body: '按钮圆角已统一改为 8px。',
      model: 'gemini-4-pro',
    });
  });

  it('parses Claude JSONL while skipping thinking, tool_use, meta, and sidechain entries', () => {
    const metaLine = JSON.stringify({
      type: 'user',
      isMeta: true,
      uuid: 'u-meta',
      message: { role: 'user', content: 'ignored' },
    });
    expect(parseNativeTranscriptLine('claude', 'sess-1', metaLine, 1)).toBeNull();

    const sidechainLine = JSON.stringify({
      type: 'assistant',
      isSidechain: true,
      uuid: 'a-side',
      message: { role: 'assistant', content: [{ type: 'text', text: 'subagent' }] },
    });
    expect(parseNativeTranscriptLine('claude', 'sess-1', sidechainLine, 2)).toBeNull();

    const assistLine = JSON.stringify({
      type: 'assistant',
      uuid: 'a-1',
      timestamp: '2026-12-08T10:01:00Z',
      message: {
        model: 'claude-sonnet-4-6',
        content: [
          { type: 'thinking', thinking: 'secret' },
          { type: 'text', text: '已修复登录态刷新问题。' },
          { type: 'tool_use', name: 'Bash' },
        ],
      },
    });
    expect(parseNativeTranscriptLine('claude', 'sess-1', assistLine, 3)).toMatchObject({
      key: 'claude:sess-1:a:a-1',
      role: 'assistant',
      body: '已修复登录态刷新问题。',
      model: 'claude-sonnet-4-6',
    });
  });

  it('reads multi-byte UTF-8 JSONL strictly by byte offset and buffers incomplete trailing lines', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-jsonl-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'trace.jsonl');

    const line1 = '{"text":"中文第一行 🎉"}';
    const partial = '{"text":"第二行还没写';
    fs.writeFileSync(file, `${line1}\n${partial}`, 'utf8');

    const r1 = readIncrementalJsonlLines(file, 0);
    expect(r1.lines).toEqual([line1]);
    expect(r1.nextByteOffset).toBe(Buffer.byteLength(`${line1}\n`, 'utf8'));

    // Finish writing line 2
    fs.appendFileSync(file, '完"}\n', 'utf8');
    const r2 = readIncrementalJsonlLines(file, r1.nextByteOffset);
    expect(r2.lines).toEqual(['{"text":"第二行还没写完"}']);
    expect(r2.reset).toBe(false);

    // Truncated / rotated file resets to offset 0
    fs.writeFileSync(file, '{"text":"新"}\n', 'utf8');
    const r3 = readIncrementalJsonlLines(file, r2.nextByteOffset);
    expect(r3.reset).toBe(true);
    expect(r3.lines).toEqual(['{"text":"新"}']);
  });
});

it('continues after a large JSONL record, an oversized record, and a split UTF-8 write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-large-record-'));
  const file = path.join(dir, 'session.jsonl');
  try {
    // Spans multiple 512 KB chunks while staying under the 2 MB per-poll record cap
    const image = JSON.stringify({ image: 'x'.repeat(1024 * 1024 + 5) });
    const next = JSON.stringify({ text: '通常の回答' });
    fs.writeFileSync(file, image + '\n' + next + '\n');
    const result = readIncrementalJsonlLines(file, 0);
    expect(result.lines).toEqual([image, next]);
    // Oversized > 2 MB single record is skipped cleanly without spiking memory
    fs.appendFileSync(file, 'x'.repeat(3 * 1024 * 1024));
    const skipped = readIncrementalJsonlLines(file, result.nextByteOffset);
    expect(skipped.nextByteOffset).toBeGreaterThan(result.nextByteOffset);
    expect(skipped.lines).toEqual([]);
    fs.appendFileSync(file, '\n' + next + '\n');
    const resumed = readIncrementalJsonlLines(file, skipped.nextByteOffset);
    expect(resumed.lines).toEqual([next]);
    const bytes = Buffer.from(next + '\n');
    fs.appendFileSync(file, bytes.subarray(0, 12));
    expect(readIncrementalJsonlLines(file, resumed.nextByteOffset).nextByteOffset).toBe(resumed.nextByteOffset);
    fs.appendFileSync(file, bytes.subarray(12));
    expect(readIncrementalJsonlLines(file, resumed.nextByteOffset).lines).toEqual([next]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

describe('NativeLeadBridge', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createFakeApps(root: string, bundles: string[]): string {
    const appsDir = path.join(root, 'Applications');
    fs.mkdirSync(appsDir, { recursive: true });
    for (const b of bundles) {
      fs.mkdirSync(path.join(appsDir, b), { recursive: true });
    }
    return appsDir;
  }

  it('opens Codex via codex://threads/<id>, mirrors new turns from EOF, deduplicates response_item/event_msg, and flushes on release', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-bridge-codex-'));
    tempDirs.push(tmp);
    const appsDir = createFakeApps(tmp, ['Codex.app']);
    const codexHome = path.join(tmp, '.codex');
    const sid = '11111111-2222-3333-4444-555555555555';
    const dayDir = path.join(codexHome, 'sessions', '2026', '12', '08');
    fs.mkdirSync(dayDir, { recursive: true });
    const rollout = path.join(dayDir, `rollout-2026-12-08T10-00-00-${sid}.jsonl`);
    fs.writeFileSync(
      rollout,
      `${JSON.stringify({ type: 'session_meta', payload: { id: sid, cwd: tmp } })}\n` +
        `${JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: '旧消息不要重复同步' } })}\n`,
      'utf8'
    );

    const store = await UkihashiStore.create(null);
    const events: UkihashiEvent[] = [];
    const launcher = makeFakeLauncher();
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: (e) => events.push(e),
      launcher,
      homeDir: tmp,
      codexHome,
      appSearchDirs: [appsDir],
      platform: 'darwin',
      pollIntervalMs: 60_000,
    });

    try {
      const room = store.createRoom({ name: 'Codex Room', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Codex',
        role: 'lead',
        provider: 'codex_app_server',
        sessionId: sid,
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const opened = await bridge.openNativeLead(room.id);
      expect(opened.ok).toBe(true);
      expect(opened.launchMethod).toBe('deeplink');
      expect(opened.resumedExactSession).toBe(true);
      expect(opened.promptCopied).toBe(false);
      expect(opened.state.mirrorStatus).toBe('watching');
      expect(launcher.urls).toEqual([`codex://threads/${sid}`]);

      // Pre-existing turn was NOT imported
      expect(store.listMessages(room.id, 0)).toHaveLength(0);

      // Append duplicate user turn (both response_item & event_msg) + assistant reply
      fs.appendFileSync(
        rollout,
        `${JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '把顶栏间距调紧凑一点' }] } })}\n` +
          `${JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: '把顶栏间距调紧凑一点' } })}\n` +
          `${JSON.stringify({ type: 'event_msg', payload: { type: 'agent_message', message: '好的，已将 padding 调为 8px。' } })}\n`,
        'utf8'
      );

      const syncRes = bridge.syncNow(room.id);
      expect(syncRes.syncedCount).toBe(2);
      const msgs = store.listMessages(room.id, 0);
      expect(msgs).toHaveLength(2);
      expect(msgs[0]).toMatchObject({ author: '用户', authorType: 'user', body: '把顶栏间距调紧凑一点' });
      expect(msgs[0].metadata.mirroredFromNative).toBe(true);
      expect(msgs[1]).toMatchObject({ author: 'Codex', authorType: 'agent', body: '好的，已将 padding 调为 8px。' });
      expect(msgs[1].metadata.asLead).toBe(true);
      expect(store.getAgent(lead.id)?.lastReadMessageId).toBe(msgs[1].id);

      // Append one more message just before clicking release -> flushed automatically on release
      fs.appendFileSync(
        rollout,
        `${JSON.stringify({ type: 'event_msg', payload: { type: 'agent_message', message: '顺便跑完了 typecheck。' } })}\n`,
        'utf8'
      );
      const rel = bridge.releaseNativeLead(room.id);
      expect(rel).toEqual({ ok: true, syncedCount: 1 });
      expect(bridge.isRoomTakenOver(room.id)).toBe(false);
      expect(store.listMessages(room.id, 0)).toHaveLength(3);
    } finally {
      bridge.dispose();
      store.close();
    }
  });

  it('mirrors Japanese conversation, skips idle scans, and charges only an unambiguous lead task', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-lead-usage-'));
    tempDirs.push(tmp);
    const codexHome = path.join(tmp, '.codex');
    const folder = path.join(codexHome, 'sessions', '2026', '12', '11');
    fs.mkdirSync(folder, { recursive: true });
    const sid = '11111111-2222-3333-4444-666666666666';
    const file = path.join(folder, `rollout-2026-12-11T10-00-00-${sid}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id: sid, cwd: tmp } }) + '\n');
    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({ store, emitEvent: () => {}, launcher: makeFakeLauncher(),
      platform: 'linux', homeDir: tmp, codexHome, pollIntervalMs: 60_000 });
    try {
      const room = store.createRoom({ name: 'Lead usage', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({ roomId: room.id, name: 'Codex', role: 'lead', provider: 'codex_app_server', sessionId: sid });
      store.updateRoom(room.id, { leadAgentId: lead.id });
      await bridge.openNativeLead(room.id);
      const reads = vi.spyOn(store, 'listMessages');
      const tasks = vi.spyOn(store, 'listTasks');
      expect(bridge.syncNow(room.id).syncedCount).toBe(0);
      expect(reads).not.toHaveBeenCalled();
      expect(tasks).not.toHaveBeenCalled();
      const append = (payload: object) => fs.appendFileSync(file, JSON.stringify({ type: 'event_msg', payload }) + '\n');
      append({ type: 'user_message', message: 'Ukihashi のチームメンバーを追加する方法は？' });
      append({ type: 'agent_message', message: '設定から追加できます。' });
      expect(bridge.syncNow(room.id).syncedCount).toBe(2);
      expect(store.listMessages(room.id).map(m => m.body)).toEqual(['Ukihashi のチームメンバーを追加する方法は？', '設定から追加できます。']);
      const worker = store.createAgent({ roomId: room.id, name: 'Worker', role: 'worker', provider: 'mock' });
      const startTask = (id: string, title: string) => {
        const task = store.createTask({ roomId: room.id, title, assignedAgentId: id, createdBy: 'User' });
        return store.updateTask(task.id, { status: 'in_progress' })!;
      };
      const recordUsage = (input: number) => {
        append({ type: 'token_count', info: { last_token_usage: { input_tokens: input, output_tokens: 10 } } });
        bridge.syncNow(room.id);
        return store.listUsageRecords({ roomId: room.id }).find(r => r.inputTokens === input);
      };
      startTask(worker.id, 'Worker task');
      expect(recordUsage(100)).toMatchObject({ agentId: lead.id, taskId: null, totalTokens: 110 });
      const first = startTask(lead.id, 'Lead task');
      expect(recordUsage(200)?.taskId).toBe(first.id);
      startTask(lead.id, 'Second lead task');
      expect(recordUsage(300)?.taskId).toBeNull();
    } finally { bridge.dispose(); store.close(); }
  });

  it('opens Antigravity via official open -a, ignores unrelated transcripts, and attaches only on roomId match', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-bridge-agy-'));
    tempDirs.push(tmp);
    const appsDir = createFakeApps(tmp, ['Antigravity.app']);
    const copiedTexts: string[] = [];
    const launcher = makeFakeLauncher();
    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: () => {},
      launcher,
      copyToClipboard: (t) => copiedTexts.push(t),
      homeDir: tmp,
      appSearchDirs: [appsDir],
      platform: 'darwin',
      pollIntervalMs: 60_000,
    });

    try {
      const room = store.createRoom({ name: 'Agy Room', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'mcp_external',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      // Must block jumping to Antigravity before the external Lead has actually connected
      expect(bridge.inspectTarget(room, [lead]).leadConnected).toBe(false);
      await expect(bridge.openNativeLead(room.id)).rejects.toThrow(/NATIVE_LEAD_NOT_CONNECTED/);
      expect(launcher.apps).toHaveLength(0);

      // Once Antigravity connects (listening), inspectTarget marks leadConnected and openNativeLead works
      const listeningLead = store.updateAgent(lead.id, { status: 'listening' })!;
      expect(bridge.inspectTarget(room, [listeningLead]).leadConnected).toBe(true);

      const opened = await bridge.openNativeLead(room.id);
      expect(opened.launchMethod).toBe('app_open');
      expect(opened.promptCopied).toBe(true);
      expect(copiedTexts[0]).toContain(room.id);
      expect(opened.state.mirrorStatus).toBe('waiting_session');
      expect(launcher.apps[0].dir).toBe(tmp);

      // Create an UNRELATED Antigravity conversation -> must NOT be attached!
      const unrelatedDir = path.join(tmp, '.gemini', 'antigravity', 'brain', 'unrelated-conv-99', '.system_generated', 'logs');
      fs.mkdirSync(unrelatedDir, { recursive: true });
      fs.writeFileSync(
        path.join(unrelatedDir, 'transcript.jsonl'),
        `${JSON.stringify({ step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: '私密无关对话' })}\n`,
        'utf8'
      );
      expect(bridge.syncNow(room.id).syncedCount).toBe(0);
      expect(bridge.getTakeoverState(room.id)?.sessionId).toBeNull();

      // Create a MATCHING Antigravity conversation mentioning room.id -> auto-attaches & mirrors!
      const matchDir = path.join(tmp, '.gemini', 'antigravity', 'brain', 'matched-conv-01', '.system_generated', 'logs');
      fs.mkdirSync(matchDir, { recursive: true });
      fs.writeFileSync(
        path.join(matchDir, 'transcript.jsonl'),
        `${JSON.stringify({ step_index: 1, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: `<USER_REQUEST>\n接入 ${room.id} 并检查构建\n</USER_REQUEST>` })}\n` +
          `${JSON.stringify({ step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: '已接入房间并完成构建检查。' })}\n`,
        'utf8'
      );

      const synced = bridge.syncNow(room.id);
      expect(synced.syncedCount).toBe(2);
      expect(synced.state?.sessionId).toBe('matched-conv-01');
      expect(synced.state?.mirrorStatus).toBe('watching');
      expect(store.getAgent(lead.id)?.sessionId).toBe('matched-conv-01');

      // Re-opening after release with an ALREADY-BOUND sessionId (even when idle) works and must NOT overwrite clipboard
      bridge.releaseNativeLead(room.id);
      store.updateAgent(lead.id, { status: 'idle' });
      copiedTexts.length = 0;
      const reopened = await bridge.openNativeLead(room.id);
      expect(reopened.promptCopied).toBe(false);
      expect(copiedTexts).toHaveLength(0);
    } finally {
      bridge.dispose();
      store.close();
    }
  });

  it('locates antigravity-cli transcripts under ~/.gemini/antigravity-cli/brain', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-bridge-agycli-'));
    tempDirs.push(tmp);
    const appsDir = createFakeApps(tmp, ['Antigravity.app']);
    const cliLogsDir = path.join(
      tmp,
      '.gemini',
      'antigravity-cli',
      'brain',
      'cli-conv-77',
      '.system_generated',
      'logs'
    );
    fs.mkdirSync(cliLogsDir, { recursive: true });
    const transcriptFile = path.join(cliLogsDir, 'transcript.jsonl');
    fs.writeFileSync(transcriptFile, '', 'utf8');

    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: () => {},
      launcher: makeFakeLauncher(),
      homeDir: tmp,
      appSearchDirs: [appsDir],
      platform: 'darwin',
      pollIntervalMs: 60_000,
    });

    try {
      const room = store.createRoom({ name: 'Agy CLI Room', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Antigravity',
        role: 'lead',
        provider: 'antigravity_cli',
        sessionId: 'cli-conv-77',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const target = bridge.inspectTarget(room, [lead]);
      expect(target.transcriptPath).toBe(transcriptFile);
    } finally {
      bridge.dispose();
      store.close();
    }
  });

  it('tries claude --desktop --resume first and falls back to claude://code when unsupported', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-bridge-claude-'));
    tempDirs.push(tmp);
    const appsDir = createFakeApps(tmp, ['Claude.app']);
    const launcher = makeFakeLauncher({
      spawnClaudeDesktopResume: vi.fn(async () => false),
    });
    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: () => {},
      launcher,
      homeDir: tmp,
      appSearchDirs: [appsDir],
      platform: 'darwin',
      pollIntervalMs: 60_000,
    });

    try {
      const room = store.createRoom({ name: 'Claude Room', mode: 'coordinator', repoPath: tmp });
      const lead = store.createAgent({
        roomId: room.id,
        name: 'Claude',
        role: 'lead',
        provider: 'claude_cli',
        sessionId: 'aaaa1111-bbbb-cccc-dddd-eeee22222222',
      });
      store.updateRoom(room.id, { leadAgentId: lead.id });

      const res = await bridge.openNativeLead(room.id);
      expect(res.launchMethod).toBe('deeplink');
      expect(res.resumedExactSession).toBe(false);
      expect(launcher.urls).toEqual(['claude://code']);
    } finally {
      bridge.dispose();
      store.close();
    }
  });

  it('rejects peer rooms, pure CLI leads, and missing desktop apps cleanly', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-bridge-err-'));
    tempDirs.push(tmp);
    const emptyApps = path.join(tmp, 'EmptyApps');
    fs.mkdirSync(emptyApps, { recursive: true });
    const store = await UkihashiStore.create(null);
    const bridge = new NativeLeadBridge({
      store,
      emitEvent: () => {},
      launcher: makeFakeLauncher(),
      homeDir: tmp,
      appSearchDirs: [emptyApps],
      platform: 'darwin',
    });

    try {
      const peerRoom = store.createRoom({ name: 'Peer', mode: 'peer' });
      await expect(bridge.openNativeLead(peerRoom.id)).rejects.toThrow(/主控模式/);

      const cliRoom = store.createRoom({ name: 'CLI', mode: 'coordinator' });
      const cliLead = store.createAgent({
        roomId: cliRoom.id,
        name: 'Kimi',
        role: 'lead',
        provider: 'acp_cli',
        command: 'kimi',
      });
      store.updateRoom(cliRoom.id, { leadAgentId: cliLead.id });
      await expect(bridge.openNativeLead(cliRoom.id)).rejects.toThrow(/纯 CLI/);

      const missingAppRoom = store.createRoom({ name: 'Codex Missing', mode: 'coordinator' });
      const codexLead = store.createAgent({
        roomId: missingAppRoom.id,
        name: 'Codex',
        role: 'lead',
        provider: 'codex_app_server',
      });
      store.updateRoom(missingAppRoom.id, { leadAgentId: codexLead.id });
      await expect(bridge.openNativeLead(missingAppRoom.id)).rejects.toThrow(
        /NATIVE_APP_NOT_INSTALLED/
      );
    } finally {
      bridge.dispose();
      store.close();
    }
  });
});

describe('selectComposerBanner native_takeover priority', () => {
  const room: Room = {
    id: 'r1',
    name: 'Room',
    description: '',
    repoPath: null,
    scratchPath: null,
    baseBranch: 'main',
    autoWorktree: false,
    mode: 'coordinator',
    coordinatorWorkerMode: 'manual',
    peerStrategy: 'mention',
    leadAgentId: 'a1',
    maxAutoTurns: 0,
    autoTurnCount: 0,
    status: 'active',
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
  };
  const lead: AgentProfile = {
    id: 'a1',
    roomId: 'r1',
    name: 'Antigravity',
    role: 'lead',
    provider: 'mcp_external',
    command: '',
    args: [],
    model: '',
    effort: '',
    apiKey: '',
    baseUrl: '',
    systemPrompt: '',
    color: '#3b82f6',
    status: 'idle',
    lastReadMessageId: 0,
    worktreePath: null,
    branchName: null,
    sessionId: null,
    isRemote: false,
    createdAt: '2026-12-08T00:00:00Z',
  };
  const takeover: NativeLeadTakeoverState = {
    roomId: 'r1',
    agentId: 'a1',
    agentName: 'Antigravity',
    client: 'antigravity',
    appName: 'Antigravity',
    active: true,
    openedAt: '2026-12-08T00:00:00Z',
    sessionId: 'conv-1',
    transcriptPath: '/tmp/transcript.jsonl',
    mirrorStatus: 'watching',
    mirroredCount: 3,
    lastMirroredAt: '2026-12-08T00:01:00Z',
  };

  it('suppresses offline_listeners during active native takeover without hiding paused banner', () => {
    const activeBanner = selectComposerBanner({
      room,
      agents: [lead],
      messages: [],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [lead],
      nativeTakeover: takeover,
    });
    expect(activeBanner).toBeNull();

    const pausedBanner = selectComposerBanner({
      room: { ...room, status: 'paused' },
      agents: [lead],
      messages: [],
      replyTo: null,
      isPureLeadMode: true,
      pendingWorkerGates: [],
      visibleOfflineAgents: [lead],
      nativeTakeover: takeover,
    });
    expect(pausedBanner?.kind).toBe('paused_reason');
  });
});
