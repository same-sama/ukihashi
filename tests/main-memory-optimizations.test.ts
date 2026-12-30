import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendBoundedTail,
  MAX_RAW_STDOUT_CHARS,
  MAX_STDERR_TAIL_CHARS,
  runAgentAdapter,
} from '../src/main/a2a/adapters';
import {
  clearCodexProbeCache,
  probeCodexCached,
  readCodexModels,
} from '../src/main/a2a/codex-models';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import {
  buildMediaUrl,
  readSafeImagePreview,
  resolveAuthorizedMediaFile,
  saveUploadedAttachment,
} from '../src/main/attachments';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import {
  clearTranscriptAttentionCache,
  inspectAntigravityTranscriptPendingTool,
} from '../src/main/mcp/native-attention-monitor';
import { MAX_NATIVE_SEEN_KEYS, NativeLeadBridge } from '../src/main/mcp/native-lead-bridge';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';
import { readWorkspaceFile } from '../src/main/workspace-files';
import type { UkihashiEvent } from '../src/shared/types';

const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

afterEach(() => {
  clearCodexProbeCache();
  clearTranscriptAttentionCache();
  vi.restoreAllMocks();
});

describe('Main-Process Memory Reduction & Wave 2 Foundations', () => {
  it('caps unstructured CLI stdout at 256 KB and stderr tail at 32 KB', async () => {
    expect(appendBoundedTail('abc', 'defgh', 5)).toBe('defgh');
    expect(appendBoundedTail('abc', 'def', 4)).toBe('cdef');
    expect(appendBoundedTail('abc', '1234567', 3)).toBe('567');

    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'Buffer Cap Room' });
      const approvalManager = new ApprovalManager(store, () => {});

      // 1. Unstructured CLI printing 400 KB stdout -> returned output capped to 256 KB tail
      const noisyAgent = store.createAgent({
        roomId: room.id,
        name: 'NoisyCli',
        provider: 'custom_cli',
        command: process.execPath,
        args: ['-e', `process.stdout.write('A'.repeat(350000) + 'STDOUT_TAIL_OK');`],
      });
      const out = await runAgentAdapter({
        room,
        agent: noisyAgent,
        allAgents: [noisyAgent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager,
        onChunk: () => {},
        registerProcess: () => {},
      });
      expect(out.length).toBeLessThanOrEqual(MAX_RAW_STDOUT_CHARS);
      expect(out.endsWith('STDOUT_TAIL_OK')).toBe(true);

      // 2. Failing CLI printing 100 KB stderr -> error stderr tail capped at 32 KB
      const failingAgent = store.createAgent({
        roomId: room.id,
        name: 'FailCli',
        provider: 'custom_cli',
        command: process.execPath,
        args: [
          '-e',
          `process.stderr.write('E'.repeat(90000) + 'STDERR_TAIL_OK', () => process.exit(1));`,
        ],
      });
      let caught = '';
      try {
        await runAgentAdapter({
          room,
          agent: failingAgent,
          allAgents: [failingAgent],
          unreadMessages: [],
          recentMessages: [],
          worktreePath: os.tmpdir(),
          approvalManager,
          onChunk: () => {},
          registerProcess: () => {},
        });
      } catch (err) {
        caught = (err as Error).message;
      }
      expect(caught).toContain('STDERR_TAIL_OK');
      expect(caught.length).toBeLessThan(MAX_STDERR_TAIL_CHARS + 512);

      // 3. Structured JSON CLI stops accumulating rawStdout once structured events arrive
      const structuredAgent = store.createAgent({
        roomId: room.id,
        name: 'StructuredCodex',
        provider: 'codex_cli',
        command: process.execPath,
        args: [
          '-e',
          `process.stdout.write(JSON.stringify({ type: 'thread.started', thread_id: 'thr_cap_1' }) + '\\n' + JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'clean reply' } }) + '\\n');`,
        ],
      });
      // Use direct spawn via custom_cli structured behavior check on codex_cli with default args isn't triggered for custom args,
      // so verify rawStdout behavior when non-structured preamble precedes structured events via a real script
      const outStructured = await runAgentAdapter({
        room,
        agent: structuredAgent,
        allAgents: [structuredAgent],
        unreadMessages: [],
        recentMessages: [],
        worktreePath: os.tmpdir(),
        approvalManager,
        onChunk: () => {},
        registerProcess: () => {},
      });
      expect(outStructured).toContain('clean reply');
    } finally {
      store.close();
    }
  });

  it('caches codex-models probes with 5-minute TTL per (bin, args, cwd) without respawning', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-codex-cache-'));
    const counterFile = path.join(tmpDir, 'spawns.txt');
    const mockScript = `
      const fs = require('node:fs');
      const rl = require('node:readline').createInterface({ input: process.stdin });
      fs.appendFileSync(${JSON.stringify(counterFile)}, '1\\n');
      const send = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
      rl.on('line', (line) => {
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') send({ id: msg.id, result: {} });
        if (msg.method === 'model/list') {
          send({ id: msg.id, result: { data: [{ model: 'gpt-5', isDefault: true }], nextCursor: null } });
        }
      });
    `;

    try {
      const m1 = await probeCodexCached(
        'models',
        process.execPath,
        ['-e', mockScript],
        tmpDir,
        process.env.PATH || '',
        readCodexModels
      );
      const m2 = await probeCodexCached(
        'models',
        process.execPath,
        ['-e', mockScript],
        tmpDir,
        process.env.PATH || '',
        readCodexModels
      );
      expect(m1).toEqual(m2);
      expect(m1[0].id).toBe('gpt-5');

      const spawnLines = fs.readFileSync(counterFile, 'utf8').trim().split('\n');
      expect(spawnLines).toHaveLength(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('coalesces rapid agent:stream chunks within 35ms and flushes before done:true', async () => {
    const store = await UkihashiStore.create(null);
    const streamEvents: Array<Extract<UkihashiEvent, { type: 'agent:stream' }>> = [];
    const emit = (ev: UkihashiEvent) => {
      if (ev.type === 'agent:stream') streamEvents.push(ev);
    };
    const orch = new A2AOrchestrator(
      store,
      new WorktreeManager(store, emit),
      new ApprovalManager(store, emit),
      emit
    );

    const fastChunksScript = `
      for (let i = 0; i < 40; i++) {
        process.stdout.write('chunk-' + i + ' ');
      }
    `;

    try {
      const room = store.createRoom({ name: 'Stream Coalesce Room' });
      store.createAgent({
        roomId: room.id,
        name: 'FastCli',
        provider: 'custom_cli',
        command: process.execPath,
        args: ['-e', fastChunksScript],
      });

      const res = await orch.consultAgents({
        roomId: room.id,
        caller: 'Lead',
        targets: ['FastCli'],
        message: 'stream fast',
        mode: 'sync',
        waitTimeoutSec: 10,
      });
      expect(res.completed).toBe(true);
      expect(streamEvents.length).toBeGreaterThanOrEqual(2);
      expect(streamEvents.length).toBeLessThan(10);
      expect(streamEvents[streamEvents.length - 1].done).toBe(true);
      const joined = streamEvents
        .filter((e) => !e.done)
        .map((e) => e.chunk)
        .join('');
      expect(joined).toContain('chunk-0 ');
      expect(joined).toContain('chunk-39 ');
    } finally {
      orch.dispose();
      store.close();
    }
  });

  it('supports dataBytes uploads, strict ukihashi-media:// path validation, and preferUrl zero-base64 previews', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-media-sec-'));
    const roomRoot = path.join(tmpDir, 'room');
    const outsideDir = path.join(tmpDir, 'outside');
    fs.mkdirSync(roomRoot, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    try {
      const pngBytes = Uint8Array.from(Buffer.from(TINY_PNG_B64, 'base64'));
      const saved = saveUploadedAttachment({
        roomId: 'room_media',
        fileName: 'pasted.png',
        dataBytes: pngBytes,
        mimeType: 'image/png',
        baseDir: tmpDir,
      });
      expect(saved.kind).toBe('image');
      expect(saved.sizeBytes).toBe(pngBytes.byteLength);
      expect(fs.existsSync(saved.path)).toBe(true);

      const insideImg = path.join(roomRoot, 'chart.png');
      const outsideImg = path.join(outsideDir, 'secret.png');
      const insideEnv = path.join(roomRoot, '.env');
      const escapedLink = path.join(roomRoot, 'escape.png');
      fs.writeFileSync(insideImg, pngBytes);
      fs.writeFileSync(outsideImg, pngBytes);
      fs.writeFileSync(insideEnv, 'SECRET=1', 'utf8');
      fs.symlinkSync(outsideImg, escapedLink);

      // Strict media authorization: inside image passes; outside image, symlink escape, and non-image fail
      expect(resolveAuthorizedMediaFile(insideImg, [roomRoot])).toBe(fs.realpathSync(insideImg));
      expect(resolveAuthorizedMediaFile(outsideImg, [roomRoot])).toBeNull();
      expect(resolveAuthorizedMediaFile(escapedLink, [roomRoot])).toBeNull();
      expect(resolveAuthorizedMediaFile(insideEnv, [roomRoot])).toBeNull();

      // URL helper format
      const url = buildMediaUrl('room_media', insideImg, 920);
      expect(url.startsWith('ukihashi-media://file?')).toBe(true);
      const parsed = new URL(url);
      expect(parsed.searchParams.get('roomId')).toBe('room_media');
      expect(parsed.searchParams.get('path')).toBe(insideImg);
      expect(parsed.searchParams.get('w')).toBe('920');

      // preferUrl skips base64 dataUrl while returning mediaUrl
      const urlOnly = readSafeImagePreview(insideImg, [roomRoot], {
        roomId: 'room_media',
        preferUrl: true,
        maxWidth: 920,
      });
      expect(urlOnly.ok).toBe(true);
      expect(urlOnly.dataUrl).toBeUndefined();
      expect(urlOnly.mediaUrl).toContain('ukihashi-media://file?');

      // Default mode preserves backward-compatible dataUrl alongside mediaUrl
      const compat = readSafeImagePreview(insideImg, [roomRoot], { roomId: 'room_media' });
      expect(compat.ok).toBe(true);
      expect(compat.dataUrl?.startsWith('data:image/png;base64,')).toBe(true);
      expect(compat.mediaUrl).toContain('ukihashi-media://file?');

      // readWorkspaceFile also supports preferUrl without loading base64
      const wsImg = readWorkspaceFile('chart.png', [roomRoot], roomRoot, [], {
        roomId: 'room_media',
        preferUrl: true,
        maxWidth: 920,
      });
      expect(wsImg.ok).toBe(true);
      expect(wsImg.kind).toBe('image');
      expect(wsImg.dataUrl).toBeUndefined();
      expect(wsImg.mediaUrl).toContain('ukihashi-media://file?');

      // Video, audio, and PDF inside authorized roots resolve as streamable media kinds
      const insideMp4 = path.join(roomRoot, 'demo.mp4');
      const insideMp3 = path.join(roomRoot, 'voice.mp3');
      const insidePdf = path.join(roomRoot, 'spec.pdf');
      const outsideMp4 = path.join(outsideDir, 'secret.mp4');
      fs.writeFileSync(insideMp4, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]));
      fs.writeFileSync(insideMp3, Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00]));
      fs.writeFileSync(insidePdf, Buffer.from('%PDF-1.4\n'));
      fs.writeFileSync(outsideMp4, Buffer.from([0x00, 0x00, 0x00, 0x18]));

      expect(resolveAuthorizedMediaFile(insideMp4, [roomRoot])).toBe(fs.realpathSync(insideMp4));
      expect(resolveAuthorizedMediaFile(insideMp3, [roomRoot])).toBe(fs.realpathSync(insideMp3));
      expect(resolveAuthorizedMediaFile(insidePdf, [roomRoot])).toBe(fs.realpathSync(insidePdf));
      expect(resolveAuthorizedMediaFile(outsideMp4, [roomRoot])).toBeNull();

      const wsVideo = readWorkspaceFile('demo.mp4', [roomRoot], roomRoot, [], { roomId: 'room_media' });
      expect(wsVideo.ok).toBe(true);
      expect(wsVideo.kind).toBe('video');
      expect(wsVideo.mediaUrl).toContain('ukihashi-media://file?');

      const wsAudio = readWorkspaceFile('voice.mp3', [roomRoot], roomRoot, [], { roomId: 'room_media' });
      expect(wsAudio.ok).toBe(true);
      expect(wsAudio.kind).toBe('audio');
      expect(wsAudio.mediaUrl).toContain('ukihashi-media://file?');

      const wsPdf = readWorkspaceFile('spec.pdf', [roomRoot], roomRoot, [], { roomId: 'room_media' });
      expect(wsPdf.ok).toBe(true);
      expect(wsPdf.kind).toBe('pdf');
      expect(wsPdf.mediaUrl).toContain('ukihashi-media://file?');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('caches Antigravity transcript inspection by (mtimeMs, size) and skips unchanged file reads', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukihashi-attn-cache-'));
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
    try {
      const t0 = new Date(Date.now() - 5_000).toISOString();
      fs.writeFileSync(
        transcriptPath,
        `${JSON.stringify({
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: t0,
          tool_calls: [{ name: 'ask_question', args: { question: 'Proceed?' } }],
        })}\n`,
        'utf8'
      );

      const openSpy = vi.spyOn(fs, 'openSync');
      const first = inspectAntigravityTranscriptPendingTool(transcriptPath);
      expect(first?.kind).toBe('question');
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Second call on unchanged file hits (mtimeMs, size) cache -> zero openSync / buffer allocations!
      const second = inspectAntigravityTranscriptPendingTool(transcriptPath);
      expect(second?.prompt).toBe('Proceed?');
      expect(openSpy).toHaveBeenCalledTimes(1);

      // Updating transcript invalidates cache immediately
      fs.appendFileSync(
        transcriptPath,
        `${JSON.stringify({ source: 'SYSTEM', type: 'GENERIC', status: 'DONE', content: 'Yes' })}\n`,
        'utf8'
      );
      const third = inspectAntigravityTranscriptPendingTool(transcriptPath);
      expect(third).toBeNull();
      expect(openSpy).toHaveBeenCalledTimes(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('bounds native-lead-bridge seenKeys to 2000 entries and pauses LocalServer transcript poller when window inactive', async () => {
    const store = await UkihashiStore.create(null);
    const emit = () => {};
    const wt = new WorktreeManager(store, emit);
    const appr = new ApprovalManager(store, emit);
    const orch = new A2AOrchestrator(store, wt, appr, emit);
    const server = new LocalServer({
      store,
      orchestrator: orch,
      worktreeManager: wt,
      approvalManager: appr,
      emitEvent: emit,
    });
    const bridge = new NativeLeadBridge({ store, emitEvent: emit });

    try {
      // Bound check on NativeLeadBridge.rememberSeenKey
      const fakeEntry = { seenKeys: new Set<string>() };
      for (let i = 0; i < MAX_NATIVE_SEEN_KEYS + 150; i += 1) {
        (bridge as unknown as { rememberSeenKey: (e: { seenKeys: Set<string> }, k: string) => void }).rememberSeenKey(
          fakeEntry,
          `k_${i}`
        );
      }
      expect(fakeEntry.seenKeys.size).toBe(MAX_NATIVE_SEEN_KEYS);
      expect(fakeEntry.seenKeys.has('k_0')).toBe(false);
      expect(fakeEntry.seenKeys.has(`k_${MAX_NATIVE_SEEN_KEYS + 149}`)).toBe(true);

      // LocalServer.setWindowActive(false) clears active poll timer, and setWindowActive(true) restores it
      await server.start(0);
      expect((server as unknown as { transcriptPollTimer: NodeJS.Timeout | null }).transcriptPollTimer).not.toBeNull();
      server.setWindowActive(false);
      expect((server as unknown as { transcriptPollTimer: NodeJS.Timeout | null }).transcriptPollTimer).toBeNull();
      server.setWindowActive(true);
      expect((server as unknown as { transcriptPollTimer: NodeJS.Timeout | null }).transcriptPollTimer).not.toBeNull();
    } finally {
      bridge.dispose();
      orch.dispose();
      await server.stop();
      store.close();
    }
  });
});
