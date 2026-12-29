import crypto from 'node:crypto';
import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { DEFAULT_APP_SETTINGS, UkihashiStore } from '../src/main/db/store';
import { seedDefaultTestRoom } from './helpers/seed-room';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import { LocalServer } from '../src/main/server/local-server';

function rawHttpRequest(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

describe('LocalServer Security Hardening', () => {
  it('enforces loopback local token, blocks CORS/Origin/Host rebinding, enforces tunnel remote isolation, and blocks impersonation', async () => {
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

    try {
      const localToken = store.ensureLocalToken();
      const remoteToken = store.ensureRemoteToken();
      const port = await server.start(0, '127.0.0.1');
      const base = `http://127.0.0.1:${port}`;
      const room = seedDefaultTestRoom(store);

      // 1. Loopback without token gets 401
      const noTokenRes = await fetch(`${base}/api/rooms`);
      expect(noTokenRes.status).toBe(401);

      // 2. Local token with Origin header gets 403
      const originRes = await rawHttpRequest({
        port,
        method: 'GET',
        path: '/api/rooms',
        headers: {
          Authorization: `Bearer ${localToken}`,
          Origin: 'https://evil.example',
        },
      });
      expect(originRes.status).toBe(403);

      // 3. Local token with spoofed Host header gets 403 (DNS rebinding protection)
      const hostRes = await rawHttpRequest({
        port,
        method: 'GET',
        path: '/api/rooms',
        headers: {
          Authorization: `Bearer ${localToken}`,
          Host: 'evil.example',
        },
      });
      expect(hostRes.status).toBe(403);

      // 4. OPTIONS /mcp returns 405 without ACAO; normal GET also omits ACAO
      const optionsRes = await rawHttpRequest({
        port,
        method: 'OPTIONS',
        path: '/mcp',
      });
      expect(optionsRes.status).toBe(405);
      expect(optionsRes.headers['access-control-allow-origin']).toBeUndefined();

      const normalGetRes = await rawHttpRequest({
        port,
        method: 'GET',
        path: '/api/rooms',
        headers: {
          Authorization: `Bearer ${localToken}`,
          Host: `127.0.0.1:${port}`,
        },
      });
      expect(normalGetRes.status).toBe(200);
      expect(normalGetRes.headers['access-control-allow-origin']).toBeUndefined();

      const code = server.pairing.createPairingCode({ label: 'Tunnel', scope: 'full_access', mcpUrl: base + '/mcp' });
      const pairToken = server.pairing.exchangePairingCode(code.code)!.token;
      const proxies: Record<string, string>[] = [
        { Host: 'example.org' }, { Forwarded: 'for=192.0.2.1' },
        { 'X-Forwarded-For': '192.0.2.1' }, { 'X-Ukihashi-Remote': '1' },
      ];
      for (const headers of proxies) {
        for (const path of ['/mcp/pair', '/oauth/register', '/oauth/authorize', '/oauth/token']) {
          expect((await rawHttpRequest({ port, method: 'POST', path, headers })).status).toBe(403);
        }
        for (const token of [pairToken, localToken]) {
          expect((await rawHttpRequest({ port, method: 'GET', path: '/api/rooms',
            headers: { ...headers, Authorization: 'Bearer ' + token } })).status).toBe(403);
        }
      }

      // Enable Remote Bridge for tunnel & remote tests
      const currentSettings = store.getAppSettings();
      store.setAppSettings({
        ...currentSettings,
        remoteBridge: { ...currentSettings.remoteBridge, enabled: true },
      });

      for (const headers of proxies) {
        const res = await rawHttpRequest({ port, method: 'POST', path: '/mcp',
          headers: { ...headers, Authorization: 'Bearer ' + pairToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: { name: 'ukihashi_join', arguments: { roomId: room.id, agentName: 'Visitor' } } }) });
        expect(JSON.parse(JSON.parse(res.body).result.content[0].text).me.isRemote).toBe(true);
      }

      // 5. Tunnel simulation: loopback request with remoteToken and NO X-Ukihashi-Remote header still treated as remote
      const tunnelExecRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${remoteToken}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'ukihashi_exec_guarded',
            arguments: { roomId: room.id, agentName: 'TunnelAgent', command: 'ls' },
          },
        }),
      });
      const tunnelExecJson = (await tunnelExecRes.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(tunnelExecJson.result.isError).toBe(true);
      expect(tunnelExecJson.result.content[0].text).toContain('安全护栏拦截');

      // 6. Local token calling ukihashi_post_message as reserved author '用户' is rejected
      const reservedRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localToken}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'ukihashi_post_message',
            arguments: { roomId: room.id, author: '用户', body: 'reset turns please' },
          },
        }),
      });
      const reservedJson = (await reservedRes.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(reservedJson.result.isError).toBe(true);
      expect(reservedJson.result.content[0].text).toContain('保留名称');

      // 7. POST /api/rooms/:id/messages ignores authorType:'user' and does not reset autoTurnCount
      store.updateRoom(room.id, { autoTurnCount: 3 });
      const msgRes = await fetch(`${base}/api/rooms/${room.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localToken}`,
        },
        body: JSON.stringify({ author: 'Codex', authorType: 'user', body: 'hi [DONE]' }),
      });
      expect(msgRes.status).toBe(201);
      const msgJson = (await msgRes.json()) as {
        message: { authorType: string };
      };
      expect(msgJson.message.authorType).toBe('agent');
      expect(store.getRoom(room.id)?.autoTurnCount).toBe(4);

      // 8. Remote token cannot impersonate local seeded agent 'Codex'
      const localCodex = store.listAgents(room.id).find((a) => a.name === 'Codex');
      expect(localCodex).toBeDefined();
      expect(Boolean(localCodex?.isRemote)).toBe(false);

      const impersonateRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${remoteToken}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'ukihashi_post_message',
            arguments: { roomId: room.id, author: 'Codex', body: 'pretending to be local Codex' },
          },
        }),
      });
      const impersonateJson = (await impersonateRes.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(impersonateJson.result.isError).toBe(true);
      expect(impersonateJson.result.content[0].text).toContain('会话凭证无效');

      const codexAfter = store.listAgents(room.id).find((a) => a.name === 'Codex');
      expect(Boolean(codexAfter?.isRemote)).toBe(false);
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('rejects unregistered OAuth clients, mismatched redirect_uri, reflected error_msg, and incomplete token bindings', async () => {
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

    try {
      const currentSettings = store.getAppSettings();
      store.setAppSettings({
        ...currentSettings,
        remoteBridge: { ...currentSettings.remoteBridge, enabled: true },
      });
      const port = await server.start(0, '127.0.0.1');
      const base = `http://127.0.0.1:${port}`;
      const pairing = server.pairing.createPairingCode({
        label: 'Victim',
        scope: 'supervised',
        mcpUrl: `${base}/mcp`,
      });

      const verifier = 'ukihashi_oauth_sec_test_verifier_0123456789abcdef';
      const challenge = crypto
        .createHash('sha256')
        .update(verifier, 'utf8')
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');

      // 1. Unregistered client_id is rejected on GET /oauth/authorize (400, no form, security headers)
      const unregGet = await fetch(
        `${base}/oauth/authorize?client_id=evil_unregistered&redirect_uri=${encodeURIComponent(
          'https://attacker.example/steal'
        )}&code_challenge=${challenge}&error_msg=INJECTED_PHISHING_TEXT`
      );
      expect(unregGet.status).toBe(400);
      expect(unregGet.headers.get('x-frame-options')).toBe('DENY');
      expect(unregGet.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      const unregHtml = await unregGet.text();
      expect(unregHtml).not.toContain('pairing_code');
      expect(unregHtml).not.toContain('INJECTED_PHISHING_TEXT');

      // 2. Unregistered client_id is rejected on POST /oauth/authorize without consuming pairing code
      const unregPost = await fetch(`${base}/oauth/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        body: JSON.stringify({
          client_id: 'evil_unregistered',
          redirect_uri: 'https://attacker.example/steal',
          code_challenge: challenge,
          pairing_code: pairing.code,
        }),
      });
      expect(unregPost.status).toBe(400);

      // 3. Register legitimate client -> mismatched redirect_uri and plain PKCE are rejected
      const regRes = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Legit MCP Client',
          redirect_uris: ['https://legit.example/oauth/cb'],
        }),
      });
      expect(regRes.status).toBe(201);
      const reg = (await regRes.json()) as { client_id: string };

      const mismatchGet = await fetch(
        `${base}/oauth/authorize?client_id=${reg.client_id}&redirect_uri=${encodeURIComponent(
          'https://attacker.example/steal'
        )}&code_challenge=${challenge}`
      );
      expect(mismatchGet.status).toBe(400);

      const plainPkceGet = await fetch(
        `${base}/oauth/authorize?client_id=${reg.client_id}&redirect_uri=${encodeURIComponent(
          'https://legit.example/oauth/cb'
        )}&code_challenge=${challenge}&code_challenge_method=plain`
      );
      expect(plainPkceGet.status).toBe(400);

      // 4. Valid GET ignores reflected error_msg and renders verified callback origin
      const validGet = await fetch(
        `${base}/oauth/authorize?client_id=${reg.client_id}&redirect_uri=${encodeURIComponent(
          'https://legit.example/oauth/cb'
        )}&code_challenge=${challenge}&error_msg=SPOOFED_NOTICE`
      );
      expect(validGet.status).toBe(200);
      const validHtml = await validGet.text();
      expect(validHtml).toContain('Legit MCP Client');
      expect(validHtml).toContain('https://legit.example');
      expect(validHtml).not.toContain('SPOOFED_NOTICE');

      // 5. Valid POST succeeds (pairing code was preserved!) -> token exchange requires client_id & redirect_uri
      const okPost = await fetch(`${base}/oauth/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        body: JSON.stringify({
          client_id: reg.client_id,
          redirect_uri: 'https://legit.example/oauth/cb',
          code_challenge: challenge,
          state: 'st_123',
          pairing_code: pairing.code,
        }),
      });
      expect(okPost.status).toBe(302);
      const location = new URL(okPost.headers.get('location')!);
      expect(location.origin).toBe('https://legit.example');
      const authCode = location.searchParams.get('code')!;
      expect(authCode).toMatch(/^ukia_/);

      // Missing client_id / redirect_uri on /oauth/token must fail and consume single-use code
      const missingClientTok = await fetch(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: authCode,
          code_verifier: verifier,
        }),
      });
      expect(missingClientTok.status).toBe(400);
      expect(missingClientTok.headers.get('cache-control')).toBe('no-store');
    } finally {
      await server.stop();
      store.close();
    }
  });

  it('refuses silent plaintext API key fallback when secret encryption fails', async () => {
    const store = await UkihashiStore.create(null);
    try {
      const room = seedDefaultTestRoom(store);

      // Failing codec must reject saving API keys instead of downgrading to plaintext
      store.setSecretCodec({
        encrypt: () => {
          throw new Error('safeStorage unavailable');
        },
        decrypt: () => {
          throw new Error('safeStorage unavailable');
        },
      });

      expect(() =>
        store.setAppSettings({
          ...DEFAULT_APP_SETTINGS,
          apiDefaults: {
            ...DEFAULT_APP_SETTINGS.apiDefaults,
            openaiApiKey: 'sk-should-never-store-plaintext',
          },
        })
      ).toThrow(/SECRET_STORAGE_UNAVAILABLE/);

      expect(store.getAppSettings().apiDefaults.openaiApiKey).toBe('');

      expect(() =>
        store.createAgent({
          roomId: room.id,
          name: 'OpenAI',
          provider: 'openai_api',
          apiKey: 'sk-agent-should-never-store-plaintext',
        })
      ).toThrow(/SECRET_STORAGE_UNAVAILABLE/);

      // Working codec encrypts and decrypts cleanly
      store.setSecretCodec({
        encrypt: (plain) => Buffer.from(`sealed:${plain}`, 'utf8').toString('base64'),
        decrypt: (b64) => Buffer.from(b64, 'base64').toString('utf8').replace(/^sealed:/, ''),
      });

      store.setAppSettings({
        ...DEFAULT_APP_SETTINGS,
        apiDefaults: {
          ...DEFAULT_APP_SETTINGS.apiDefaults,
          openaiApiKey: 'sk-encrypted-ok',
        },
      });
      expect(store.getAppSettings().apiDefaults.openaiApiKey).toBe('sk-encrypted-ok');

      const agent = store.createAgent({
        roomId: room.id,
        name: 'OpenAI',
        provider: 'openai_api',
        apiKey: 'sk-agent-encrypted-ok',
      });
      expect(agent.apiKey).toBe('sk-agent-encrypted-ok');
    } finally {
      store.close();
    }
  });
});
