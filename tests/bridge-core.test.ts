import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createBridgeRuntime } from '../src/mcp/bridge-core';

describe('MCP Stdio Bridge Zero-Pollution Wait Loop', () => {
  it('silently re-polls across server timeout chunks and emits only one final wake response', async () => {
    let clock = 1_000_000;
    const out: unknown[] = [];
    const seenPayloads: Array<{ timeoutSec?: number; _silentPoll?: boolean }> = [];
    let callCount = 0;

    const runtime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        defaultHoldSec: 1800,
        chunkSec: 25,
        now: () => clock,
        postMcp: async (payload) => {
          callCount += 1;
          const p = payload as { params?: { arguments?: { timeoutSec?: number; _silentPoll?: boolean } } };
          seenPayloads.push({
            timeoutSec: p.params?.arguments?.timeoutSec,
            _silentPoll: p.params?.arguments?._silentPoll,
          });
          clock += 25_000;
          if (callCount < 4) {
            return {
              status: 200,
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 7,
                result: {
                  content: [{ type: 'text', text: JSON.stringify({ woken: false, reason: 'timeout' }) }],
                },
              }),
            };
          }
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 7,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      woken: true,
                      reason: 'message',
                      unreadMessages: [{ id: 42, author: '用户', body: '@Codex 请看下' }],
                    }),
                  },
                ],
              },
            }),
          };
        },
      },
      (msg) => out.push(msg),
      (raw) => out.push(JSON.parse(raw))
    );

    await runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { agentName: 'Codex', timeoutSec: 600 },
          _meta: { progressToken: 'tok-7' },
        },
      })
    );

    expect(callCount).toBe(4);
    expect(seenPayloads.every((p) => p.timeoutSec === 25 && p._silentPoll === true)).toBe(true);

    const progressMsgs = out.filter(
      (m) => (m as { method?: string }).method === 'notifications/progress'
    );
    const responseMsgs = out.filter((m) => (m as { id?: unknown }).id === 7);

    // 3 silent timeout ticks emitted progress keepalives; only 1 final response returned to LLM!
    expect(progressMsgs).toHaveLength(3);
    expect(responseMsgs).toHaveLength(1);
    const finalText = (
      responseMsgs[0] as { result: { content: Array<{ text: string }> } }
    ).result.content[0].text;
    expect(JSON.parse(finalText).woken).toBe(true);
  });

  it('aborts in-flight wait immediately on notifications/cancelled', async () => {
    const out: unknown[] = [];
    let aborted = false;

    const runtime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        postMcp: (_payload, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('Request aborted'));
            });
          }),
      },
      (msg) => out.push(msg)
    );

    const waitTask = runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 99,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { agentName: 'Codex' },
        },
      })
    );

    await new Promise((r) => setTimeout(r, 15));
    expect(runtime.activeRequestCount()).toBe(1);

    await runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 99 },
      })
    );

    await waitTask;
    expect(aborted).toBe(true);
    expect(runtime.activeRequestCount()).toBe(0);
    expect(out).toHaveLength(0);
  });

  it('silently retries transient ECONNRESET during wait without polluting LLM context', async () => {
    let clock = 1_000_000;
    let attempts = 0;
    const out: unknown[] = [];

    const runtime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
        postMcp: async () => {
          attempts += 1;
          if (attempts <= 2) {
            const err = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
            throw err;
          }
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 12,
              result: {
                content: [{ type: 'text', text: JSON.stringify({ woken: true, reason: 'manual' }) }],
              },
            }),
          };
        },
      },
      (msg) => out.push(msg),
      (raw) => out.push(JSON.parse(raw))
    );

    await runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { agentName: 'Antigravity', timeoutSec: 300 },
        },
      })
    );

    expect(attempts).toBe(3);
    expect(out).toHaveLength(1);
    const parsed = JSON.parse(
      (out[0] as { result: { content: Array<{ text: string }> } }).result.content[0].text
    );
    expect(parsed.woken).toBe(true);
  });

  it('defaults to continuous silent hold (0 empty turns even past 30 minutes)', async () => {
    let clock = 1_000_000;
    let calls = 0;
    const out: unknown[] = [];

    const runtime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        chunkSec: 25,
        now: () => clock,
        postMcp: async () => {
          calls += 1;
          // Jump 15 minutes per chunk -> 3 chunks = 45 minutes (> 30 min old limit!)
          clock += 15 * 60 * 1000;
          if (calls < 4) {
            return {
              status: 200,
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 88,
                result: {
                  content: [{ type: 'text', text: JSON.stringify({ woken: false, reason: 'timeout' }) }],
                },
              }),
            };
          }
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 88,
              result: {
                content: [{ type: 'text', text: JSON.stringify({ woken: true, reason: 'message' }) }],
              },
            }),
          };
        },
      },
      (msg) => out.push(msg),
      (raw) => out.push(JSON.parse(raw))
    );

    await runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 88,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { agentName: 'Qoder' },
        },
      })
    );

    expect(calls).toBe(4);
    expect(out).toHaveLength(1);
    const finalText = (out[0] as { result: { content: Array<{ text: string }> } }).result.content[0].text;
    expect(JSON.parse(finalText).woken).toBe(true);
  });

  it('silently auto-reconnects across host shutdown/503 responses while still stopping on room emergency stop', async () => {
    let clock = 1_000_000;
    let calls = 0;
    const out: unknown[] = [];

    const runtime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
        postMcp: async () => {
          calls += 1;
          if (calls === 1) {
            // Host shutdown race: waiter resolved with "Ukihashi 正在退出。"
            return {
              status: 200,
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 55,
                result: {
                  content: [
                    {
                      type: 'text',
                      text: JSON.stringify({
                        woken: false,
                        reason: 'stopped',
                        instructions: 'Ukihashi 正在退出。',
                      }),
                    },
                  ],
                },
              }),
            };
          }
          if (calls === 2) {
            return { status: 503, body: JSON.stringify({ error: 'Ukihashi 正在退出。' }) };
          }
          if (calls === 3) {
            return {
              status: 200,
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 55,
                result: {
                  isError: true,
                  content: [{ type: 'text', text: 'Ukihashi 正在退出。' }],
                },
              }),
            };
          }
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 55,
              result: {
                content: [{ type: 'text', text: JSON.stringify({ woken: true, reason: 'message' }) }],
              },
            }),
          };
        },
      },
      (msg) => out.push(msg),
      (raw) => out.push(JSON.parse(raw))
    );

    await runtime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 55,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { roomId: 'room-2', agentName: 'Antigravity' },
        },
      })
    );

    expect(calls).toBe(4);
    expect(out).toHaveLength(1);
    const parsed = JSON.parse(
      (out[0] as { result: { content: Array<{ text: string }> } }).result.content[0].text
    );
    expect(parsed.woken).toBe(true);

    // Genuine room emergency stop MUST still return immediately without retrying
    const stopOut: unknown[] = [];
    let stopCalls = 0;
    const stopRuntime = createBridgeRuntime(
      {
        targetUrl: new URL('http://127.0.0.1:18761/mcp'),
        token: 'uki_local_test',
        isRemoteTarget: false,
        postMcp: async () => {
          stopCalls += 1;
          return {
            status: 200,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 56,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      woken: false,
                      reason: 'stopped',
                      instructions: '房间已触发急停。',
                    }),
                  },
                ],
              },
            }),
          };
        },
      },
      (msg) => stopOut.push(msg),
      (raw) => stopOut.push(JSON.parse(raw))
    );

    await stopRuntime.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 56,
        method: 'tools/call',
        params: {
          name: 'ukihashi_wait_for_turn',
          arguments: { roomId: 'room-2', agentName: 'Antigravity' },
        },
      })
    );
    expect(stopCalls).toBe(1);
    expect(stopOut).toHaveLength(1);
    const stopParsed = JSON.parse(
      (stopOut[0] as { result: { content: Array<{ text: string }> } }).result.content[0].text
    );
    expect(stopParsed.reason).toBe('stopped');
  });
});
