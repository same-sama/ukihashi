import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listApiModels } from '../src/main/a2a/adapters';
import {
  effectiveApiModel,
  formatEffortLabel,
  formatStoredModelLabel,
  modelRequestLabel,
  supportsApiModelSelection,
  supportsCodexSelection,
} from '../src/shared/model-selection';
import { UkihashiStore } from '../src/main/db/store';

describe('Model selection helpers and CLI argument validation', () => {
  it('formats effort labels, stored model labels, and API defaults consistently', () => {
    expect(formatEffortLabel('high')).toBe('高');
    expect(formatEffortLabel('xhigh')).toBe('超高');
    expect(formatEffortLabel('')).toBe('');
    expect(formatStoredModelLabel('gpt-5.4 · high')).toBe('gpt-5.4 · 高');
    expect(formatStoredModelLabel('CLI 默认')).toBe('CLI 默认');

    expect(
      effectiveApiModel(
        { provider: 'gemini_api', model: '' },
        {
          openaiApiKey: '',
          openaiBaseUrl: '',
          openaiModel: 'gpt-4.1',
          geminiApiKey: '',
          geminiBaseUrl: '',
          geminiModel: 'gemini-3-pro-preview',
        }
      )
    ).toBe('gemini-3-pro-preview');

    expect(
      modelRequestLabel({
        provider: 'codex_app_server',
        args: [],
        model: 'gpt-5.4',
        effort: 'medium',
      })
    ).toBe('gpt-5.4 · medium');

    expect(
      modelRequestLabel({
        provider: 'gemini_api',
        args: [],
        model: 'gemini-2.5-pro',
      })
    ).toBe('gemini-2.5-pro');

    expect(supportsCodexSelection({ provider: 'codex_app_server', args: [] })).toBe(true);
    expect(supportsCodexSelection({ provider: 'codex_cli', args: ['--custom'] })).toBe(false);
    expect(supportsApiModelSelection({ provider: 'gemini_api' })).toBe(true);
    expect(supportsApiModelSelection({ provider: 'codex_app_server' })).toBe(false);
  });

  it('persists modelRequest and modelActual on tasks across create and update', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = store.createRoom({ name: 'Task model persistence' });
      const created = store.createTask({
        roomId: room.id,
        title: 'Verify task model fields',
        createdBy: 'Gemini',
        modelRequest: 'gpt-5.4 · high',
      });
      expect(created.modelRequest).toBe('gpt-5.4 · high');
      expect(created.modelActual).toBe('');

      const updated = store.updateTask(created.id, { modelActual: 'gpt-5.4-2026 · high' });
      expect(updated?.modelRequest).toBe('gpt-5.4 · high');
      expect(updated?.modelActual).toBe('gpt-5.4-2026 · high');
    } finally {
      store.close();
    }
  });

  it('validates ukihashi CLI flags for ask', () => {
    const cliPath = path.resolve(process.cwd(), 'scripts/ukihashi.mjs');
    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    expect(helpOut).toContain('ukihashi ask <room name or ID> <agent> <task> [--model ID] [--effort LEVEL]');
    expect(helpOut).toContain('ukihashi models <room name or ID> <agent>');

    expect(() =>
      execFileSync(process.execPath, [cliPath, 'ask', 'r1', 'GPT', 'do work', '--model', ''], {
        encoding: 'utf8',
        stdio: 'pipe',
      })
    ).toThrow(/--model 不能为空/);

    expect(() =>
      execFileSync(process.execPath, [cliPath, 'ask', 'r1', 'GPT', 'do work', '--effort', ''], {
        encoding: 'utf8',
        stdio: 'pipe',
      })
    ).toThrow(/--effort 不能为空/);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches paginated Gemini API models and filters non-generateContent entries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          models: [
            {
              name: 'models/gemini-3.5-pro',
              displayName: 'Gemini 3.5 Pro',
              supportedGenerationMethods: ['generateContent', 'countTokens'],
            },
            {
              name: 'models/text-embedding-004',
              displayName: 'Embedding',
              supportedGenerationMethods: ['embedContent'],
            },
          ],
          nextPageToken: 'p2',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          models: [
            {
              name: 'models/gemini-3.5-flash',
              displayName: 'Gemini 3.5 Flash',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const rows = await listApiModels(
      { provider: 'gemini_api', apiKey: 'test-key', baseUrl: 'https://example.test/v1beta/' },
      undefined
    );
    expect(rows).toEqual([
      { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro (gemini-3.5-pro)' },
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (gemini-3.5-flash)' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://example.test/v1beta/models?');
    expect(String(fetchMock.mock.calls[1][0])).toContain('pageToken=p2');
  });

  it('fetches OpenAI-compatible API models and surfaces HTTP error details', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: 'gpt-5' }, { id: 'gpt-4.1' }] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => '{"error":"bad key"}',
      });
    vi.stubGlobal('fetch', fetchMock);

    const rows = await listApiModels(
      { provider: 'openai_api', apiKey: 'sk-test', baseUrl: 'https://proxy.test/v1' },
      undefined
    );
    expect(rows).toEqual([
      { id: 'gpt-4.1', label: 'gpt-4.1' },
      { id: 'gpt-5', label: 'gpt-5' },
    ]);

    await expect(
      listApiModels(
        { provider: 'openai_api', apiKey: 'sk-bad', baseUrl: 'https://proxy.test/v1' },
        undefined
      )
    ).rejects.toThrow(/401.*bad key/);

    await expect(
      listApiModels(
        {
          provider: 'gemini_api',
          apiKey: 'vertex-key',
          baseUrl: 'https://aiplatform.googleapis.com/v1/publishers/google',
        },
        undefined
      )
    ).rejects.toThrow(/Vertex AI/);
  });
});
